// Async tool task state machine (feature 1 of 4, 2026-12-14).
//
// Problem: ToolPipeline.invoke() is awaited inline by the agent loop
// (kernel/loop/agent-loop.ts dispatch loop), so one slow tool (shell,
// code_run, video_parse, MCP call, approval card left unanswered)
// freezes the whole run: no model progress, no other tool calls, the
// UI card just spins.
//
// Design (minimal, contract-preserving):
// - Every model tool_use MUST still get exactly one tool_result in the
//   next turn (Anthropic/OpenAI both reject a missing or duplicated
//   tool_result for a tool_use id). So a slow call's tool_result is a
//   "running" receipt carrying taskId + the original tool_use id; the
//   model can then do other work, or explicitly wait/poll/cancel via
//   the `tool_task` meta-tool. The late final outcome is delivered
//   under the SAME taskId/tool_use id through tool_task wait/poll, or
//   pushed once via drainUndelivered() at the next step/run boundary.
//   It is never fabricated as a second tool_result for the same id.
// - Detach wraps the WHOLE pipeline invoke (validation -> approval ->
//   ledger -> execution -> guardrails -> shaping -> finish/event), so
//   no stage is skipped or reordered; approval waiting also detaches
//   (phase is reported as "awaiting-approval"). Fast calls settle
//   before the soft deadline and behave byte-identically to today.
// - Cancellation/timeout abort an AbortSignal threaded into the
//   executor context. Executors that ignore the signal keep running;
//   the task still reaches a terminal state after a grace period and
//   the eventual late settle is recorded (lateSettle) and surfaced as
//   a may-have-taken-effect warning, never silently dropped and never
//   re-delivered as success. This mirrors the action ledger's
//   unknown-state discipline (protocol/action-ledger.ts).
// - Idempotency: taskId is derived from (sessionId, idempotencyKey);
//   the loop passes the model tool_use id as the key, so a replayed /
//   re-dispatched call reattaches to the existing task instead of
//   executing twice. Same key + different args digest = loud conflict.
// - Persistence: records (incl. capped outcome text) go through an
//   injected store; FileAsyncToolTaskStore is the atomic JSON file
//   implementation (same tmp+rename discipline as kernel/inbox.ts).
//   On restart, non-terminal tasks become failed/process-restart and
//   are NOT re-run (the executor died with the old process; pretending
//   otherwise would lie). Completed-but-undelivered outcomes survive
//   and are still delivered exactly once.
//
// This file is self-contained (node builtins only) and written in
// erasable TypeScript so `node --test` can import it directly on
// Node >= 23.6 type stripping, and `tsc` builds it unchanged when it
// lands in botwork-src/tools/async-tool-tasks.ts.

import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";

export type AsyncToolTaskState =
  | "queued"
  | "running"
  | "cancel-requested"
  | "completed"
  | "failed"
  | "denied"
  | "cancelled"
  | "timed-out";

export type AsyncToolTaskPhase = "validating" | "awaiting-approval" | "executing" | "finishing";

export const ASYNC_TERMINAL_STATES: ReadonlySet<AsyncToolTaskState> = new Set([
  "completed",
  "failed",
  "denied",
  "cancelled",
  "timed-out",
]);

/** Minimal structural view of tools/types.ts ToolOutcome (no import: self-contained). */
export interface AsyncOutcomeLike {
  status: "ok" | "error" | "denied";
  tool: string;
  callId: string;
  text: string;
  code?: string;
  durationMs?: number;
  clientSummary?: string;
}

export interface AsyncToolTaskRecord {
  taskId: string;
  sessionId: string;
  runId?: string;
  tool: string;
  /** Model-side tool_use id (call.id in the loop); correlation key for late delivery. */
  modelToolCallId?: string;
  /** Pipeline-side callId, known once the outcome settles (or via notePipelineCallId). */
  pipelineCallId?: string;
  argsDigest: string;
  idempotencyKey: string;
  state: AsyncToolTaskState;
  phase: AsyncToolTaskPhase;
  createdAt: number;
  updatedAt: number;
  /** When the soft deadline passed and the running receipt was returned. */
  detachedAt?: number;
  finishedAt?: number;
  softDeadlineMs: number;
  hardTimeoutMs: number;
  /** Terminal outcome (text capped at maxOutcomeChars; see outcomeTruncated). */
  outcome?: { status: string; code?: string; text: string; clientSummary?: string };
  outcomeTruncated?: boolean;
  /** Set once the terminal outcome was pushed to the model (drain) — push is exactly-once. */
  deliveredAt?: number;
  cancelReason?: string;
  /** Executor settled after the task was already terminal (cancel/timeout/restart). */
  lateSettle?: { status: string; code?: string; at: number };
}

export interface AsyncToolTaskStore {
  load(): AsyncToolTaskRecord[];
  saveAll(records: readonly AsyncToolTaskRecord[]): void;
}

export type AsyncToolTaskEventKind =
  | "submitted"
  | "detached"
  | "phase"
  | "settled"
  | "cancel-requested"
  | "cancelled"
  | "timed-out"
  | "late-settle"
  | "delivered"
  | "recovered-failed";

export interface AsyncToolTaskEvent {
  kind: AsyncToolTaskEventKind;
  task: AsyncToolTaskRecord;
}

export interface AsyncToolTaskManagerOptions {
  store?: AsyncToolTaskStore;
  now?: () => number;
  /** Default soft deadline: settle within this = inline, else running receipt. */
  softDeadlineMs?: number;
  /** Default hard timeout from submit; 0 = no hard timeout. */
  hardTimeoutMs?: number;
  /** Grace after cancel/timeout abort before forcing terminal state. */
  cancelGraceMs?: number;
  /** Max simultaneously detached (running) tasks per session; beyond = await inline. */
  maxDetachedPerSession?: number;
  maxOutcomeChars?: number;
  /** Retained terminal records cap (oldest pruned first). */
  maxRetainedRecords?: number;
  onEvent?: (event: AsyncToolTaskEvent) => void;
}

export interface SubmitSpec {
  sessionId: string;
  runId?: string;
  tool: string;
  modelToolCallId?: string;
  argsDigest: string;
  /** Defaults to modelToolCallId, else a random key (no dedupe). */
  idempotencyKey?: string;
  softDeadlineMs?: number;
  hardTimeoutMs?: number;
}

export type SubmitResult<O extends AsyncOutcomeLike> =
  | { kind: "settled"; task: AsyncToolTaskRecord; outcome: O; reattached: boolean }
  | { kind: "running"; task: AsyncToolTaskRecord; reattached: boolean };

export class AsyncToolTaskError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "AsyncToolTaskError";
    this.code = code;
  }
}

const DEFAULTS = {
  softDeadlineMs: 20_000,
  hardTimeoutMs: 30 * 60_000,
  cancelGraceMs: 10_000,
  maxDetachedPerSession: 4,
  maxOutcomeChars: 32_768,
  maxRetainedRecords: 1_000,
} as const;

interface LiveTask {
  record: AsyncToolTaskRecord;
  controller: AbortController;
  settled: Promise<AsyncOutcomeLike>;
  waiters: Set<() => void>;
  timers: ReturnType<typeof setTimeout>[];
  /* loop80: detach slot reserved at race start, so N concurrent
     submits cannot all observe "0 detached" and all detach past
     maxDetachedPerSession. */
  detachReserved?: boolean;
}

/* loop80: option/spec numbers are sanitised — NaN soft deadline
   detached instantly with a TimeoutNaNWarning, negative
   maxOutcomeChars produced slice-from-the-end text, NaN
   maxDetachedPerSession silently disabled detaching. */
function saneMs80(v: unknown, fallback: number, allowZero: boolean): number {
  return typeof v === "number" && Number.isFinite(v) && (allowZero ? v >= 0 : v > 0) ? v : fallback;
}
function saneCap80(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.floor(v) : fallback;
}
const cleanLine80 = (v: unknown, cap: number): string =>
  String(v ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]+/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, cap);
function normalizeOutcome80(raw: unknown, tool: string, fallbackCallId: string): AsyncOutcomeLike {
  /* loop80: a malformed executor outcome (null, text:123, missing
     text) crashed onSettle/submit with a raw TypeError and left the
     task non-terminal; it now settles as a loud error outcome. */
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const status = o.status === "ok" || o.status === "denied" ? o.status : "error";
  return {
    status,
    tool: typeof o.tool === "string" && o.tool ? o.tool : tool,
    callId: typeof o.callId === "string" && o.callId ? o.callId : fallbackCallId,
    text: typeof o.text === "string" ? o.text
      : status === "error" && raw !== o
        ? `Tool error (execution-failed): executor returned a malformed outcome`
        : String(o.text ?? ""),
    ...(typeof o.code === "string" && o.code ? { code: o.code } : {}),
    ...(typeof o.clientSummary === "string" ? { clientSummary: o.clientSummary } : {}),
  };
}

function taskIdFor(sessionId: string, idempotencyKey: string): string {
  /* loop80: length-prefixed — "a\0b"+"c" and "a"+"b\0c" used to
     hash to the same taskId and reattach across sessions. NOTE:
     taskIds change vs loop79; recovered records keep their stored
     id (drain/wait by id unaffected), only a replayed tool_use
     after restart computes a fresh id. */
  const hash = createHash("sha256")
    .update(`${sessionId.length}\0${sessionId}\0${idempotencyKey}`).digest("hex");
  return `atask-${hash.slice(0, 24)}`;
}

function stateForOutcome(status: string): AsyncToolTaskState {
  if (status === "ok") return "completed";
  if (status === "denied") return "denied";
  return "failed";
}

export class AsyncToolTaskManager {
  private readonly store: AsyncToolTaskStore | undefined;
  private readonly now: () => number;
  private readonly softDeadlineMs: number;
  private readonly hardTimeoutMs: number;
  private readonly cancelGraceMs: number;
  private readonly maxDetachedPerSession: number;
  private readonly maxOutcomeChars: number;
  private readonly maxRetainedRecords: number;
  private readonly onEvent: ((event: AsyncToolTaskEvent) => void) | undefined;
  private readonly records = new Map<string, AsyncToolTaskRecord>();
  private readonly live = new Map<string, LiveTask>();
  private closed = false;

  constructor(options: AsyncToolTaskManagerOptions = {}) {
    this.store = options.store;
    this.now = options.now ?? Date.now;
    this.softDeadlineMs = saneMs80(options.softDeadlineMs, DEFAULTS.softDeadlineMs, true);
    this.hardTimeoutMs = saneMs80(options.hardTimeoutMs, DEFAULTS.hardTimeoutMs, true);
    this.cancelGraceMs = saneMs80(options.cancelGraceMs, DEFAULTS.cancelGraceMs, true);
    this.maxDetachedPerSession =
      saneCap80(options.maxDetachedPerSession, DEFAULTS.maxDetachedPerSession);
    this.maxOutcomeChars = saneCap80(options.maxOutcomeChars, DEFAULTS.maxOutcomeChars);
    this.maxRetainedRecords = saneCap80(options.maxRetainedRecords, DEFAULTS.maxRetainedRecords);
    this.onEvent = options.onEvent;
    if (this.store) this.recover();
  }

  /** Restart recovery: terminal records as-is; non-terminal -> failed/process-restart. */
  private recover(): void {
    let changed = false;
    for (const record of this.store!.load()) {
      /* loop80: shape-validate recovered records — a record missing
         sessionId/tool/digest was retained forever yet invisible to
         list/drain/prune, a duplicate taskId silently overwrote the
         first, and a terminal record without outcome made submit
         throw task-not-live on reattach. */
      if (!record || typeof record.taskId !== "string" || !record.taskId) continue;
      if (this.records.has(record.taskId)) { changed = true; continue; }
      if (typeof record.sessionId !== "string" || typeof record.tool !== "string"
        || typeof record.argsDigest !== "string"
        || typeof record.idempotencyKey !== "string") { changed = true; continue; }
      if (!Number.isFinite(record.createdAt)) record.createdAt = this.now();
      if (!Number.isFinite(record.updatedAt)) record.updatedAt = record.createdAt;
      if (ASYNC_TERMINAL_STATES.has(record.state)
        && (!record.outcome || typeof record.outcome.text !== "string")) {
        record.state = "failed";
        record.finishedAt = Number.isFinite(record.finishedAt) ? (record.finishedAt as number) : this.now();
        record.outcome = {
          status: "error", code: "process-restart",
          text: `Tool task ${record.taskId} (${record.tool}) was recovered without a recorded outcome; ` +
            `it was not re-run. Verify current state before retrying.`,
        };
        changed = true;
        this.records.set(record.taskId, record);
        this.emit("recovered-failed", record);
        continue;
      }
      if (record.outcome && typeof record.outcome.text === "string") {
        const st = record.outcome.status;
        record.outcome = {
          status: st === "ok" || st === "denied" ? st : "error",
          ...(typeof record.outcome.code === "string" ? { code: record.outcome.code } : {}),
          text: record.outcome.text,
          ...(typeof record.outcome.clientSummary === "string"
            ? { clientSummary: record.outcome.clientSummary } : {}),
        };
      }
      if (!ASYNC_TERMINAL_STATES.has(record.state)) {
        record.state = "failed";
        record.finishedAt = this.now();
        record.updatedAt = record.finishedAt;
        record.outcome = {
          status: "error",
          code: "process-restart",
          text:
            `Tool task ${record.taskId} (${record.tool}) was interrupted by a process restart ` +
            `before it settled; it was not re-run. If the tool has side effects, it may or may ` +
            `not have taken effect — verify current state before retrying.`,
        };
        changed = true;
        this.records.set(record.taskId, record);
        this.emit("recovered-failed", record);
      } else {
        this.records.set(record.taskId, record);
      }
    }
    if (changed) this.persist();
  }

  private emit(kind: AsyncToolTaskEventKind, record: AsyncToolTaskRecord): void {
    try {
      this.onEvent?.({ kind, task: { ...record } });
    } catch {
      // Event sink failure must never break tool execution.
    }
  }

  private persist(): void {
    /* loop80: prune even without a store (in-memory managers grew
       unbounded), and prune inline-settled records too — they were
       never marked delivered (drain only covers detached), so every
       slow-tool call that settled inline was retained forever in
       memory and in the persisted file. Detached-but-undelivered
       records are still never pruned (exactly-once push). */
    this.prune();
    if (!this.store) return;
    try {
      this.store.saveAll([...this.records.values()]);
    } catch {
      // Persistence failure: in-memory state remains authoritative for
      // this process; wiring layer logs via its own store wrapper if
      // it wants noise. Never fail a tool call over bookkeeping.
    }
  }

  private prune(): void {
    if (this.records.size <= this.maxRetainedRecords) return;
    const terminal = [...this.records.values()]
      .filter((r) => ASYNC_TERMINAL_STATES.has(r.state)
        && (r.deliveredAt !== undefined || r.detachedAt === undefined))
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    for (const record of terminal) {
      if (this.records.size <= this.maxRetainedRecords) break;
      this.records.delete(record.taskId);
    }
  }

  private touch(record: AsyncToolTaskRecord): void {
    record.updatedAt = this.now();
    this.persist();
  }

  private wake(taskId: string): void {
    const live = this.live.get(taskId);
    if (!live) return;
    for (const resolve of [...live.waiters]) resolve();
    live.waiters.clear();
  }

  /**
   * Run `run(signal)` under the state machine. Settles within the soft
   * deadline -> {kind:"settled"} with the real outcome (today's
   * behaviour). Otherwise -> {kind:"running"} and the work continues
   * in the background; the outcome lands on the same taskId.
   * Same (sessionId, idempotencyKey) reattaches instead of re-running.
   */
  async submit<O extends AsyncOutcomeLike>(
    spec: SubmitSpec,
    run: (signal: AbortSignal) => Promise<O>,
  ): Promise<SubmitResult<O>> {
    if (this.closed) throw new AsyncToolTaskError("manager-closed", "async tool task manager is closed");
    const idempotencyKey =
      spec.idempotencyKey ?? spec.modelToolCallId ?? randomBytes(12).toString("hex");
    const taskId = taskIdFor(spec.sessionId, idempotencyKey);
    const existing = this.records.get(taskId);
    if (existing) {
      /* loop80: ownership — a hash collision must never hand one
         session another session's outcome. */
      if (existing.sessionId !== spec.sessionId) {
        throw new AsyncToolTaskError(
          "idempotency-conflict",
          `tool task ${taskId} already exists for a different session; refusing to reattach`,
        );
      }
      if (existing.argsDigest !== spec.argsDigest || existing.tool !== spec.tool) {
        throw new AsyncToolTaskError(
          "idempotency-conflict",
          `tool task ${taskId} already exists for tool "${existing.tool}" with different arguments; refusing to execute under a recycled id`,
        );
      }
      // Reattach: terminal -> hand back the recorded outcome; live ->
      // race the same soft deadline against the in-flight work.
      if (ASYNC_TERMINAL_STATES.has(existing.state) && existing.outcome) {
        return {
          kind: "settled",
          task: { ...existing },
          outcome: this.outcomeOf(existing) as O,
          reattached: true,
        };
      }
      const live = this.live.get(taskId);
      if (live) return this.raceSoftDeadline<O>(existing, live, true);
      // Non-terminal but not live can only be a recovered record, which
      // recover() already forced terminal; treat defensively as failed.
      throw new AsyncToolTaskError("task-not-live", `tool task ${taskId} is ${existing.state} but not running`);
    }

    const softDeadlineMs = saneMs80(spec.softDeadlineMs, this.softDeadlineMs, true);
    const hardTimeoutMs = saneMs80(spec.hardTimeoutMs, this.hardTimeoutMs, true);
    const record: AsyncToolTaskRecord = {
      taskId,
      sessionId: spec.sessionId,
      ...(spec.runId !== undefined ? { runId: spec.runId } : {}),
      tool: spec.tool,
      ...(spec.modelToolCallId !== undefined ? { modelToolCallId: spec.modelToolCallId } : {}),
      argsDigest: spec.argsDigest,
      idempotencyKey,
      state: "running",
      phase: "validating",
      createdAt: this.now(),
      updatedAt: this.now(),
      softDeadlineMs,
      hardTimeoutMs,
    };
    this.records.set(taskId, record);
    const controller = new AbortController();
    const live: LiveTask = {
      record,
      controller,
      // Placeholder, replaced synchronously below before any await.
      settled: Promise.resolve(undefined as unknown as AsyncOutcomeLike),
      waiters: new Set(),
      timers: [],
    };
    this.live.set(taskId, live);
    this.persist();
    this.emit("submitted", record);

    let runPromise: Promise<O>;
    try {
      runPromise = Promise.resolve(run(controller.signal));
    } catch (error) {
      runPromise = Promise.reject(error);
    }
    live.settled = runPromise.then(
      (rawOutcome) => {
        const outcome = normalizeOutcome80(rawOutcome, record.tool, record.taskId);
        this.onSettle(record, outcome);
        return outcome;
      },
      (error: unknown) => {
        // Pipeline invoke() is designed to return denied/error outcomes
        // rather than throw; a throw here is a framework bug, but the
        // task must still reach a terminal state with a loud outcome.
        const outcome: AsyncOutcomeLike = {
          status: "error",
          tool: record.tool,
          callId: record.pipelineCallId ?? record.taskId,
          code: "execution-failed",
          text: `Tool error (execution-failed): ${error instanceof Error ? error.message : String(error)}`,
        };
        this.onSettle(record, outcome);
        return outcome;
      },
    );
    // Background continuation must never surface as unhandled rejection.
    void live.settled.catch(() => undefined);

    if (hardTimeoutMs > 0) {
      const timer = setTimeout(() => this.onHardTimeout(record), hardTimeoutMs);
      timer.unref?.();
      live.timers.push(timer);
    }
    return this.raceSoftDeadline<O>(record, live, false);
  }

  private async raceSoftDeadline<O extends AsyncOutcomeLike>(
    record: AsyncToolTaskRecord,
    live: LiveTask,
    reattached: boolean,
  ): Promise<SubmitResult<O>> {
    /* loop80: count detached + reserved-by-concurrent-races; the
       reservation is taken synchronously here, before any await, so
       a burst of submits cannot all slip past the cap. A reattach
       of an already-detached/reserved task does not double-count. */
    const selfCounted = record.detachedAt !== undefined || live.detachReserved === true;
    const detachedCount = [...this.records.values()].filter(
      (r) => r.sessionId === record.sessionId && r.taskId !== record.taskId
        && !ASYNC_TERMINAL_STATES.has(r.state)
        && (r.detachedAt !== undefined || this.live.get(r.taskId)?.detachReserved === true),
    ).length;
    const mayDetach = selfCounted || detachedCount < this.maxDetachedPerSession;
    if (!mayDetach) {
      // Cap reached: fall back to today's inline await (bounded freeze,
      // semantics preserved) instead of rejecting the call.
      const outcome = (await live.settled) as O;
      return { kind: "settled", task: { ...record }, outcome, reattached };
    }
    live.detachReserved = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const soft = new Promise<"soft">((resolve) => {
      timer = setTimeout(() => resolve("soft"), record.softDeadlineMs);
      timer.unref?.();
    });
    const winner = await Promise.race([
      live.settled.then((outcome) => ({ outcome: outcome as O })),
      soft,
    ]);
    if (timer) clearTimeout(timer);
    if (winner !== "soft") {
      live.detachReserved = false;
      return { kind: "settled", task: { ...record }, outcome: winner.outcome, reattached };
    }
    if (record.detachedAt === undefined) {
      record.detachedAt = this.now();
      this.touch(record);
      this.emit("detached", record);
    }
    return { kind: "running", task: { ...record }, reattached };
  }

  private onSettle(record: AsyncToolTaskRecord, outcome: AsyncOutcomeLike): void {
    const live = this.live.get(record.taskId);
    if (live) for (const t of live.timers) clearTimeout(t);
    if (ASYNC_TERMINAL_STATES.has(record.state)) {
      // Already cancelled/timed-out: record the truth, do not resurrect.
      record.lateSettle = {
        status: outcome.status,
        ...(outcome.code !== undefined ? { code: outcome.code } : {}),
        at: this.now(),
      };
      if (outcome.callId) record.pipelineCallId = outcome.callId;
      this.touch(record);
      this.emit("late-settle", record);
      this.wake(record.taskId);
      return;
    }
    record.state =
      record.state === "cancel-requested" ? "cancelled" : stateForOutcome(outcome.status);
    record.phase = "finishing";
    record.finishedAt = this.now();
    if (outcome.callId) record.pipelineCallId = outcome.callId;
    const capped = this.capText(outcome.text);
    record.outcome =
      record.state === "cancelled"
        ? {
            status: "error",
            code: "cancelled",
            text:
              `Tool task ${record.taskId} (${record.tool}) was cancelled` +
              (record.cancelReason ? ` (${record.cancelReason})` : "") +
              `. The executor stopped with status "${outcome.status}"; if it had side effects, ` +
              `verify current state before retrying.`,
          }
        : {
            status: outcome.status,
            ...(outcome.code !== undefined ? { code: outcome.code } : {}),
            text: capped.text,
            ...(outcome.clientSummary !== undefined
              ? { clientSummary: outcome.clientSummary }
              : {}),
          };
    if (capped.truncated) record.outcomeTruncated = true;
    this.touch(record);
    this.emit("settled", record);
    this.wake(record.taskId);
  }

  private onHardTimeout(record: AsyncToolTaskRecord): void {
    if (ASYNC_TERMINAL_STATES.has(record.state)) return;
    const live = this.live.get(record.taskId);
    live?.controller.abort(new Error("hard timeout"));
    record.state = "timed-out";
    record.finishedAt = this.now();
    record.outcome = {
      status: "error",
      code: "tool-task-timeout",
      text:
        `Tool task ${record.taskId} (${record.tool}) exceeded its hard timeout of ` +
        `${record.hardTimeoutMs}ms and was aborted. It may or may not have taken effect — ` +
        `verify current state before retrying; do not blindly re-run it.`,
    };
    this.touch(record);
    this.emit("timed-out", record);
    this.wake(record.taskId);
  }

  private capText(text: string): { text: string; truncated: boolean } {
    if (text.length <= this.maxOutcomeChars) return { text, truncated: false };
    /* loop80: never split a surrogate pair at the cap. */
    let cut = this.maxOutcomeChars;
    const code = text.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
    return {
      text:
        text.slice(0, cut) +
        `\n[async tool task outcome truncated at ${this.maxOutcomeChars} chars for storage]`,
      truncated: true,
    };
  }

  private outcomeOf(record: AsyncToolTaskRecord): AsyncOutcomeLike {
    const outcome = record.outcome!;
    return {
      status: outcome.status === "ok" ? "ok" : outcome.status === "denied" ? "denied" : "error",
      tool: record.tool,
      callId: record.pipelineCallId ?? record.taskId,
      text: outcome.text,
      ...(outcome.code !== undefined ? { code: outcome.code } : {}),
      ...(outcome.clientSummary !== undefined ? { clientSummary: outcome.clientSummary } : {}),
    };
  }

  /**
   * Phase hook addressed by (sessionId, idempotencyKey=model tool_use
   * id), for callers that start work before submit() returns the
   * taskId. No-op when the task does not exist (yet/anymore).
   */
  notePhaseFor(
    sessionId: string,
    idempotencyKey: string | undefined,
    phase: AsyncToolTaskPhase,
    pipelineCallId?: string,
  ): void {
    if (!idempotencyKey) return;
    this.notePhase(taskIdFor(sessionId, idempotencyKey), phase, pipelineCallId);
  }

  /** Pipeline phase hook (approval opened / execution started). */
  notePhase(taskId: string, phase: AsyncToolTaskPhase, pipelineCallId?: string): void {
    const record = this.records.get(taskId);
    if (!record || ASYNC_TERMINAL_STATES.has(record.state)) return;
    record.phase = phase;
    if (pipelineCallId) record.pipelineCallId = pipelineCallId;
    this.touch(record);
    this.emit("phase", record);
  }

  /** Ownership-checked lookup: wrong session looks exactly like not-found. */
  get(taskId: string, sessionId: string): AsyncToolTaskRecord | undefined {
    const record = this.records.get(taskId);
    if (!record || record.sessionId !== sessionId) return undefined;
    return { ...record };
  }

  list(sessionId: string, options: { includeTerminal?: boolean } = {}): AsyncToolTaskRecord[] {
    return [...this.records.values()]
      .filter((r) => r.sessionId === sessionId)
      .filter((r) => options.includeTerminal || !ASYNC_TERMINAL_STATES.has(r.state))
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => ({ ...r }));
  }

  /**
   * Wait up to timeoutMs for a terminal state. Returns the record
   * either way (still-running is a normal result, not an error).
   * Reading a terminal outcome via wait/poll is idempotent; the
   * exactly-once guarantee applies to drainUndelivered() pushes.
   */
  async wait(
    taskId: string,
    sessionId: string,
    timeoutMs: number,
  ): Promise<AsyncToolTaskRecord | undefined> {
    const record = this.records.get(taskId);
    if (!record || record.sessionId !== sessionId) return undefined;
    const waitMs = typeof timeoutMs === "number" && Number.isFinite(timeoutMs)
      ? Math.max(0, timeoutMs) : 0;
    if (ASYNC_TERMINAL_STATES.has(record.state) || waitMs <= 0) return { ...record };
    const live = this.live.get(taskId);
    if (!live) return { ...record };
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, waitMs);
      timer.unref?.();
      live.waiters.add(() => {
        clearTimeout(timer);
        resolve();
      });
    });
    return { ...record };
  }

  /**
   * Request cancellation: abort the signal; cooperative executors
   * settle promptly (-> cancelled). Uncooperative ones get the grace
   * period, then the task is forced terminal-cancelled and any later
   * settle lands in lateSettle with a may-have-taken-effect warning.
   */
  cancel(
    taskId: string,
    sessionId: string,
    reason?: string,
  ): AsyncToolTaskRecord | undefined {
    const record = this.records.get(taskId);
    if (!record || record.sessionId !== sessionId) return undefined;
    if (ASYNC_TERMINAL_STATES.has(record.state)) return { ...record };
    if (record.state !== "cancel-requested") {
      record.state = "cancel-requested";
      /* loop80: reason is model text rendered back into notes —
         collapse newlines/control and cap it. */
      if (reason) record.cancelReason = cleanLine80(reason, 500);
      this.touch(record);
      this.emit("cancel-requested", record);
      const live = this.live.get(taskId);
      live?.controller.abort(new Error(reason ?? "cancelled by request"));
      const timer = setTimeout(() => {
        if (ASYNC_TERMINAL_STATES.has(record.state)) return;
        record.state = "cancelled";
        record.finishedAt = this.now();
        record.outcome = {
          status: "error",
          code: "cancelled",
          text:
            `Tool task ${record.taskId} (${record.tool}) was cancelled` +
            (record.cancelReason ? ` (${record.cancelReason})` : "") +
            `, but the executor did not stop within the grace period. It may still complete ` +
            `in the background and may have taken effect — verify current state before retrying.`,
        };
        this.touch(record);
        this.emit("cancelled", record);
        this.wake(record.taskId);
      }, this.cancelGraceMs);
      timer.unref?.();
      live?.timers.push(timer);
    }
    return { ...record };
  }

  /**
   * Push-delivery queue: terminal, detached, not-yet-delivered tasks
   * for a session. Marks delivered (exactly-once) unless told not to.
   * The loop calls this at step boundaries / run start and injects
   * renderLateResultText() as a user-role note (never a second
   * tool_result for the original tool_use id).
   */
  drainUndelivered(
    sessionId: string,
    options: { markDelivered?: boolean } = {},
  ): AsyncToolTaskRecord[] {
    const due = [...this.records.values()]
      .filter(
        (r) =>
          r.sessionId === sessionId &&
          r.detachedAt !== undefined &&
          ASYNC_TERMINAL_STATES.has(r.state) &&
          r.deliveredAt === undefined,
      )
      .sort((a, b) => (a.finishedAt ?? 0) - (b.finishedAt ?? 0));
    if (options.markDelivered !== false && due.length) {
      for (const record of due) {
        record.deliveredAt = this.now();
        this.emit("delivered", record);
      }
      this.persist();
    }
    return due.map((r) => ({ ...r }));
  }

  /** loop80: mark a detached terminal outcome as delivered after a
   * wait/status read, so drainUndelivered does not push it a second
   * time and prune can retire it. Ownership-checked. */
  markDelivered(taskId: string, sessionId: string): void {
    const record = this.records.get(taskId);
    if (!record || record.sessionId !== sessionId) return;
    if (!ASYNC_TERMINAL_STATES.has(record.state) || record.deliveredAt !== undefined) return;
    record.deliveredAt = this.now();
    this.persist();
  }

  close(): void {
    this.closed = true;
    for (const live of this.live.values()) {
      for (const t of live.timers) clearTimeout(t);
      /* loop80: wake waiters and abort executors — close() used to
         leave wait() promises hanging until their own timeout. */
      try { live.controller.abort(new Error("async tool task manager closed")); } catch { /* noop */ }
      for (const resolve of [...live.waiters]) resolve();
      live.waiters.clear();
    }
    this.persist();
  }
}

/** Atomic JSON file store (tmp + rename, 0600 — outcomes can carry tool output). */
export class FileAsyncToolTaskStore implements AsyncToolTaskStore {
  private readonly path: string;
  constructor(path: string) {
    this.path = path;
  }
  load(): AsyncToolTaskRecord[] {
    if (!existsSync(this.path)) return [];
    let parsed: { version?: unknown; records?: unknown };
    try {
      parsed = JSON.parse(readFileSync(this.path, "utf8")) as typeof parsed;
    } catch {
      /* loop80: name the file instead of a bare SyntaxError. */
      throw new Error(`async tool task store at ${this.path} is not valid JSON; refusing to start on corrupt state`);
    }
    if (parsed.version !== 1 || !Array.isArray(parsed.records)) {
      throw new Error(`async tool task store at ${this.path} has an unrecognised shape; refusing to start on corrupt state`);
    }
    return parsed.records as AsyncToolTaskRecord[];
  }
  saveAll(records: readonly AsyncToolTaskRecord[]): void {
    mkdirSync(dirname(this.path), { recursive: true });
    const tmp = `${this.path}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify({ version: 1, records }), { mode: 0o600 });
    /* loop80: mode only applies on create — a pre-existing tmp file
       (crash leftover / planted) kept its 0644 through the rename,
       exposing stored tool output. Force 0600 before rename. */
    try { chmodSync(tmp, 0o600); } catch { /* best effort on exotic fs */ }
    renameSync(tmp, this.path);
  }
}

// ---------------------------------------------------------------------------
// Which tools may detach
// ---------------------------------------------------------------------------

export interface AsyncDetachPolicy {
  detach: boolean;
  softDeadlineMs?: number;
  hardTimeoutMs?: number;
}

export interface AsyncPolicyConfig {
  /** Global kill switch (wiring reads env BOTWORK_ASYNC_TOOLS=0). */
  enabled?: boolean;
  /** Per-tool overrides by exact registered name. */
  overrides?: Readonly<Record<string, AsyncDetachPolicy>>;
  softDeadlineMs?: number;
  hardTimeoutMs?: number;
}

/**
 * Never detach: interactive (ask_choice waits for the human by design),
 * presentation (speak/present_card must land in-turn), and meta tools.
 * Everything else that is plausibly slow detaches by default: exec,
 * external, MCP and plugin tools, plus named slow builtins. Fast
 * read/write builtins stay inline (they settle in ms; detaching them
 * only adds a running-receipt round trip when the disk is slow).
 */
export const ASYNC_NEVER_DETACH: ReadonlySet<string> = new Set([
  "ask_choice",
  "speak",
  "present_card",
  "update_tasks",
  "tool_task",
  "tool_search",
  "deduction_record",
  "suggest_followups",
]);

export const ASYNC_SLOW_BUILTINS: ReadonlySet<string> = new Set([
  "shell_exec",
  "code_run",
  "video_parse",
  "video_info",
  "web_fetch",
  "web_search",
  "image_generate",
  "delegate_to_agent",
  "ask_teammate",
]);

export function resolveAsyncPolicy(
  def: { name: string; riskClass?: string; source?: string; asyncDetach?: boolean },
  config: AsyncPolicyConfig = {},
): AsyncDetachPolicy {
  if (config.enabled === false) return { detach: false };
  /* loop80: never-detach wins over overrides — an override used to
     re-enable detaching for ask_choice/present_card, whose whole
     point is landing in-turn. Override deadlines are sanitised. */
  if (def.asyncDetach === false || ASYNC_NEVER_DETACH.has(def.name)) return { detach: false };
  const override = config.overrides?.[def.name];
  if (override) {
    return {
      detach: override.detach === true,
      ...(override.softDeadlineMs !== undefined
        ? { softDeadlineMs: saneMs80(override.softDeadlineMs, DEFAULTS.softDeadlineMs, true) } : {}),
      ...(override.hardTimeoutMs !== undefined
        ? { hardTimeoutMs: saneMs80(override.hardTimeoutMs, DEFAULTS.hardTimeoutMs, true) } : {}),
    };
  }
  const source = typeof def.source === "string" ? def.source.trim().toLowerCase() : "";
  const risk = typeof def.riskClass === "string" ? def.riskClass.trim().toLowerCase() : "";
  const detach =
    def.asyncDetach === true ||
    ASYNC_SLOW_BUILTINS.has(def.name) ||
    source === "mcp" ||
    source === "plugin" ||
    risk === "exec" ||
    risk === "external";
  return {
    detach,
    ...(config.softDeadlineMs !== undefined ? { softDeadlineMs: config.softDeadlineMs } : {}),
    ...(config.hardTimeoutMs !== undefined ? { hardTimeoutMs: config.hardTimeoutMs } : {}),
  };
}

// ---------------------------------------------------------------------------
// Model-facing rendering
// ---------------------------------------------------------------------------

/** The running receipt that occupies the original tool_result slot. */
export function renderRunningText(task: AsyncToolTaskRecord): string {
  /* loop80: tool/tool_use ids are collapsed to one line — a newline
     in either forged a fake "[tool-task completed]" line in the
     model-facing note. */
  const lines = [
    `[tool-task running] ${cleanLine80(task.tool, 120)} did not finish within ${task.softDeadlineMs}ms and is continuing in the background.`,
    `task_id: ${task.taskId}`,
  ];
  if (task.modelToolCallId) lines.push(`tool_use_id: ${cleanLine80(task.modelToolCallId, 120)}`);
  lines.push(
    `phase: ${task.phase}`,
    "This is NOT the tool result — do not assume success or failure, and do not re-run the same call.",
    "You may continue with independent work now. To get the final result, call tool_task with",
    `{"action":"wait","task_id":"${task.taskId}"} (blocks until done or wait_ms elapses),`,
    `{"action":"status","task_id":"${task.taskId}"} (non-blocking), or`,
    `{"action":"cancel","task_id":"${task.taskId}"}. If you finish your turn first, the result`,
    "will be delivered to you under the same task_id/tool_use_id when it lands.",
  );
  return lines.join("\n");
}

/** Terminal outcome rendered for wait/status delivery (same ids as the receipt). */
export function renderTaskOutcomeText(task: AsyncToolTaskRecord): string {
  const head = `[tool-task ${task.state}] ${cleanLine80(task.tool, 120)} task_id: ${task.taskId}` +
    (task.modelToolCallId ? ` tool_use_id: ${cleanLine80(task.modelToolCallId, 120)}` : "");
  if (!ASYNC_TERMINAL_STATES.has(task.state)) {
    return `${head}\nphase: ${task.phase}\nStill running. Wait again or continue with independent work; do not re-run the original call.`;
  }
  const body = task.outcome?.text ?? "(no outcome recorded)";
  const late = task.lateSettle
    ? `\n[note] The executor eventually settled with status "${task.lateSettle.status}" after this task was already ${task.state}; verify current state before retrying.`
    : "";
  return `${head}\n${body}${late}`;
}

/** Push-injection text for drainUndelivered() at a step/run boundary. */
export function renderLateResultText(task: AsyncToolTaskRecord): string {
  return (
    `[async tool result delivered] The background tool call below has finished. ` +
    `It is the final result for the earlier running receipt with the same ids — ` +
    `treat it as that tool call's outcome.\n${renderTaskOutcomeText(task)}`
  );
}

export function renderTaskListText(tasks: readonly AsyncToolTaskRecord[]): string {
  if (!tasks.length) return "No background tool tasks for this session.";
  return tasks
    .map(
      (t) =>
        `- ${t.taskId} ${cleanLine80(t.tool, 120)} state=${t.state} phase=${t.phase}` +
        (t.modelToolCallId ? ` tool_use_id=${cleanLine80(t.modelToolCallId, 120)}` : ""),
    )
    .join("\n");
}

// ---------------------------------------------------------------------------
// tool_task meta-tool (loop-injected like tool_search; not in the registry,
// no approval surface of its own — it only reads/cancels the caller's own
// session tasks, ownership enforced in the manager)
// ---------------------------------------------------------------------------

export const TOOL_TASK_NAME = "tool_task";

export const TOOL_TASK_DEF = {
  name: TOOL_TASK_NAME,
  description:
    "Inspect, wait for, or cancel a background tool task. When a slow tool call returns a " +
    "[tool-task running] receipt with a task_id instead of a final result, the work is still " +
    "running. Use action=wait to block for its final result (same task_id/tool_use_id), " +
    "action=status for a non-blocking check, action=cancel to abort it, or action=list to " +
    "see this session's background tasks. Never re-run the original tool call while its task " +
    "is running.",
  parameters: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["wait", "status", "cancel", "list"] },
      task_id: { type: "string", description: "task_id from the running receipt" },
      wait_ms: {
        type: "number",
        description: "For action=wait: max milliseconds to block (default 120000, max 600000)",
      },
      reason: { type: "string", description: "For action=cancel: why" },
    },
    required: ["action"],
    additionalProperties: false,
  },
} as const;

export const TOOL_TASK_WAIT_DEFAULT_MS = 120_000;
export const TOOL_TASK_WAIT_MAX_MS = 600_000;

export async function handleToolTaskCall(
  manager: AsyncToolTaskManager,
  args: Record<string, unknown>,
  sessionId: string,
): Promise<{ text: string; isError: boolean }> {
  /* loop80: action case/space normalised ("WAIT" used to be an
     unknown action), wait_ms accepts numeric strings and NaN falls
     back to the default instead of returning instantly as
     still-running, cancelled/timed-out read as errors, and a
     terminal outcome read via wait/status is marked delivered so
     the drain push does not deliver it twice. */
  const action = typeof args.action === "string" ? args.action.trim().toLowerCase() : "";
  if (action === "list") {
    return { text: renderTaskListText(manager.list(sessionId, { includeTerminal: true })), isError: false };
  }
  const taskId = typeof args.task_id === "string" ? args.task_id.trim().slice(0, 200) : "";
  if (!taskId) return { text: `tool_task ${action || "?"} requires task_id`, isError: true };
  const terminalError = (t: AsyncToolTaskRecord): boolean =>
    t.state === "failed" || t.state === "denied"
    || t.state === "cancelled" || t.state === "timed-out";
  if (action === "status") {
    const task = manager.get(taskId, sessionId);
    if (!task) return { text: `No tool task "${taskId}" in this session.`, isError: true };
    if (ASYNC_TERMINAL_STATES.has(task.state)) manager.markDelivered(taskId, sessionId);
    return { text: renderTaskOutcomeText(task), isError: terminalError(task) };
  }
  if (action === "wait") {
    const rawWait = typeof args.wait_ms === "number" || typeof args.wait_ms === "string"
      ? Number(args.wait_ms) : NaN;
    const requested = Number.isFinite(rawWait) ? rawWait : TOOL_TASK_WAIT_DEFAULT_MS;
    const waitMs = Math.max(0, Math.min(TOOL_TASK_WAIT_MAX_MS, requested));
    const task = await manager.wait(taskId, sessionId, waitMs);
    if (!task) return { text: `No tool task "${taskId}" in this session.`, isError: true };
    if (ASYNC_TERMINAL_STATES.has(task.state)) manager.markDelivered(taskId, sessionId);
    return { text: renderTaskOutcomeText(task), isError: terminalError(task) };
  }
  if (action === "cancel") {
    const task = manager.cancel(taskId, sessionId, typeof args.reason === "string" ? args.reason : undefined);
    if (!task) return { text: `No tool task "${taskId}" in this session.`, isError: true };
    return {
      text:
        task.state === "cancel-requested"
          ? `[tool-task cancel-requested] ${cleanLine80(task.tool, 120)} task_id: ${task.taskId} — abort signalled; use action=wait to confirm the final state.`
          : renderTaskOutcomeText(task),
      isError: terminalError(task),
    };
  }
  return { text: `Unknown tool_task action "${cleanLine80(action, 60)}"; expected wait/status/cancel/list.`, isError: true };
}
