// MCP Tasks alignment (isolated module, feature 4).
// States are exactly the MCP Tasks vocabulary. No BotWork-internal
// status words leak onto the wire, and terminal states are immutable.

import { createHash, randomUUID } from "node:crypto";

export type McpTaskStatus =
  | "working"
  | "input_required"
  | "completed"
  | "failed"
  | "cancelled";

export const MCP_TASK_STATUSES: readonly McpTaskStatus[] = [
  "working", "input_required", "completed", "failed", "cancelled",
];

export const TERMINAL_TASK_STATUSES: ReadonlySet<McpTaskStatus> =
  new Set(["completed", "failed", "cancelled"]);

/**
 * Legal transitions. Deliberately strict:
 * - a task must resume to `working` before it can complete/fail
 *   (input_required -> completed would skip the resumed execution);
 * - cancellation is legal from either non-terminal state;
 * - terminal states have no outgoing edges (no resurrection, ever);
 * - same-state "transition" is not a transition (use touch()).
 */
export const TASK_TRANSITIONS: Readonly<Record<McpTaskStatus, readonly McpTaskStatus[]>> = {
  working: ["input_required", "completed", "failed", "cancelled"],
  input_required: ["working", "cancelled"],
  completed: [],
  failed: [],
  cancelled: [],
};

export function isTerminal(status: McpTaskStatus): boolean {
  return TERMINAL_TASK_STATUSES.has(status);
}
export function canTransition(from: McpTaskStatus, to: McpTaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}

/** Caller identity: who asked, on whose behalf, via which connection.
 *  Mirrors kernel ActorRef {userId, botId} and adds run/session/server
 *  attribution. NEVER carries credentials — see auditFields(). */
export interface CallerIdentity {
  userId?: string;
  botId?: string;
  sessionId: string;
  runId?: string;
  /** Run-level MCP connection id (access/mcp-servers.ts RunMcpServer.id). */
  connectionId: string;
  /** Server-side tool name (not the mcp.<id>.<tool> registry name). */
  tool: string;
}

/** Ownership key: a task is visible only to the same user (or, for
 *  user-less local runs, the same session) on the same connection.
 *  Cross-caller lookups answer "not found", never "forbidden", so task
 *  ids cannot be probed across tenants. */
export function ownerKey(caller: CallerIdentity): string {
  const principal = caller.userId ? `user:${caller.userId}` : `session:${caller.sessionId}`;
  return `${principal}|conn:${caller.connectionId}`;
}

export interface McpTaskRecord {
  taskId: string;
  status: McpTaskStatus;
  statusMessage?: string | undefined;
  createdAt: number;      // epoch ms
  lastUpdatedAt: number;  // epoch ms
  /** Retention after terminal state (ms); null = no expiry. Wire: ttl. */
  ttlMs: number | null;
  pollIntervalMs?: number;
  caller: CallerIdentity;
  owner: string;
  /** Optimistic-concurrency version, bumped on every write. */
  version: number;
  /** Why input is required (approval / elicitation), when parked. */
  inputRequest?: TaskInputRequest | undefined;
  result?: unknown;
  error?: { code: string; message: string } | undefined;
}

export type TaskInputRequest =
  | { kind: "approval"; summary: string; argsDigest: string }
  | { kind: "elicitation-url"; elicitationId: string; message: string; urlHost: string };

export class McpTaskError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "McpTaskError";
    this.code = code;
  }
}

/**
 * Persistence seam. Production binds this to ProtocolStore/SQLite;
 * the in-memory implementation below is the reference semantics.
 * `update` is compare-and-swap on `version`: a stale writer loses
 * loudly (version-conflict) instead of silently overwriting a
 * transition another writer already made.
 */
export interface McpTaskStore {
  create(record: McpTaskRecord): Promise<McpTaskRecord>;
  get(taskId: string): Promise<McpTaskRecord | undefined>;
  /** CAS write: succeeds only if stored version === expectedVersion. */
  update(record: McpTaskRecord, expectedVersion: number): Promise<McpTaskRecord>;
  listByOwner(owner: string): Promise<McpTaskRecord[]>;
  delete(taskId: string): Promise<boolean>;
}

export class InMemoryMcpTaskStore implements McpTaskStore {
  private readonly rows = new Map<string, McpTaskRecord>();
  async create(record: McpTaskRecord): Promise<McpTaskRecord> {
    if (this.rows.has(record.taskId)) {
      throw new McpTaskError("task-exists", `task ${record.taskId} already exists`);
    }
    this.rows.set(record.taskId, structuredClone(record));
    return structuredClone(record);
  }
  async get(taskId: string): Promise<McpTaskRecord | undefined> {
    const row = this.rows.get(taskId);
    return row ? structuredClone(row) : undefined;
  }
  async update(record: McpTaskRecord, expectedVersion: number): Promise<McpTaskRecord> {
    const row = this.rows.get(record.taskId);
    if (!row) throw new McpTaskError("task-not-found", `task ${record.taskId} not found`);
    if (row.version !== expectedVersion) {
      throw new McpTaskError(
        "version-conflict",
        `task ${record.taskId} is at version ${row.version}, writer expected ${expectedVersion}; re-read and retry`,
      );
    }
    const next = { ...structuredClone(record), version: expectedVersion + 1 };
    this.rows.set(record.taskId, next);
    return structuredClone(next);
  }
  async listByOwner(owner: string): Promise<McpTaskRecord[]> {
    return [...this.rows.values()]
      .filter((r) => r.owner === owner)
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((r) => structuredClone(r));
  }
  async delete(taskId: string): Promise<boolean> {
    return this.rows.delete(taskId);
  }
}

export interface CreateTaskOptions {
  caller: CallerIdentity;
  ttlMs?: number | null;
  pollIntervalMs?: number;
  statusMessage?: string | undefined;
  taskId?: string;
  now?: number;
}

export const DEFAULT_TASK_TTL_MS = 3_600_000; // 1h retention after terminal
export const DEFAULT_POLL_INTERVAL_MS = 2_000;

export class McpTaskService {
  private readonly store: McpTaskStore;
  private readonly now: () => number;
  constructor(store: McpTaskStore, options: { now?: () => number } = {}) {
    this.store = store;
    this.now = options.now ?? Date.now;
  }

  async create(options: CreateTaskOptions): Promise<McpTaskRecord> {
    const now = options.now ?? this.now();
    const ttlMs = options.ttlMs === undefined ? DEFAULT_TASK_TTL_MS : options.ttlMs;
    if (ttlMs !== null && (!Number.isFinite(ttlMs) || ttlMs < 0)) {
      throw new McpTaskError("invalid-ttl", "ttl must be a non-negative number of milliseconds or null");
    }
    return this.store.create({
      taskId: options.taskId ?? `task-${randomUUID()}`,
      status: "working",
      ...(options.statusMessage ? { statusMessage: options.statusMessage } : {}),
      createdAt: now,
      lastUpdatedAt: now,
      ttlMs,
      pollIntervalMs: options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS,
      caller: { ...options.caller },
      owner: ownerKey(options.caller),
      version: 1,
    });
  }

  /** Owner-scoped read. Expired terminal tasks read as not-found and
   *  are swept. Foreign tasks also read as not-found (no probing). */
  async get(taskId: string, caller: CallerIdentity): Promise<McpTaskRecord> {
    const record = await this.store.get(taskId);
    if (!record || record.owner !== ownerKey(caller) || (await this.sweepIfExpired(record))) {
      throw new McpTaskError("task-not-found", `task ${taskId} not found`);
    }
    return record;
  }

  async list(caller: CallerIdentity): Promise<McpTaskRecord[]> {
    const rows = await this.store.listByOwner(ownerKey(caller));
    const live: McpTaskRecord[] = [];
    for (const row of rows) if (!(await this.sweepIfExpired(row))) live.push(row);
    return live;
  }

  private async sweepIfExpired(record: McpTaskRecord): Promise<boolean> {
    if (!isTerminal(record.status) || record.ttlMs === null) return false;
    if (this.now() - record.lastUpdatedAt < record.ttlMs) return false;
    await this.store.delete(record.taskId);
    return true;
  }

  /** The one door for status changes: validates the edge, stamps time,
   *  CAS-writes. Every caller (methods, approval, elicitation) goes
   *  through here so the machine cannot be bypassed. */
  async transition(
    taskId: string,
    caller: CallerIdentity,
    to: McpTaskStatus,
    patch: {
      statusMessage?: string | undefined;
      inputRequest?: TaskInputRequest | undefined;
      result?: unknown;
      error?: { code: string; message: string } | undefined;
    } = {},
  ): Promise<McpTaskRecord> {
    const record = await this.get(taskId, caller);
    if (!canTransition(record.status, to)) {
      throw new McpTaskError(
        "invalid-transition",
        `task ${taskId} cannot move ${record.status} -> ${to}` +
          (isTerminal(record.status) ? " (terminal states are immutable)" : ""),
      );
    }
    const next: McpTaskRecord = {
      ...record,
      status: to,
      lastUpdatedAt: this.now(),
      ...(patch.statusMessage !== undefined ? { statusMessage: patch.statusMessage } : {}),
      // Parking records why; resuming/terminating clears the park reason.
      ...(to === "input_required"
        ? { inputRequest: patch.inputRequest }
        : { inputRequest: undefined }),
      ...(patch.result !== undefined ? { result: patch.result } : {}),
      ...(patch.error !== undefined ? { error: patch.error } : {}),
    };
    if (to === "input_required" && !next.inputRequest) {
      throw new McpTaskError(
        "input-request-required",
        "moving to input_required must say what input is needed (approval or elicitation-url)",
      );
    }
    return this.store.update(next, record.version);
  }

  /** Progress heartbeat without a status change (statusMessage only). */
  async touch(taskId: string, caller: CallerIdentity, statusMessage?: string): Promise<McpTaskRecord> {
    const record = await this.get(taskId, caller);
    if (isTerminal(record.status)) {
      throw new McpTaskError("invalid-transition", `task ${taskId} is ${record.status}; terminal tasks do not accept updates`);
    }
    return this.store.update(
      { ...record, lastUpdatedAt: this.now(), ...(statusMessage ? { statusMessage } : {}) },
      record.version,
    );
  }

  cancel(taskId: string, caller: CallerIdentity, reason?: string): Promise<McpTaskRecord> {
    return this.transition(taskId, caller, "cancelled", {
      statusMessage: reason ?? "cancelled by caller",
    });
  }
  complete(taskId: string, caller: CallerIdentity, result: unknown): Promise<McpTaskRecord> {
    return this.transition(taskId, caller, "completed", { result, statusMessage: "completed" });
  }
  fail(taskId: string, caller: CallerIdentity, error: { code: string; message: string }): Promise<McpTaskRecord> {
    return this.transition(taskId, caller, "failed", { error, statusMessage: error.message });
  }
}

/** Wire shape of a task (MCP Tasks): ISO timestamps, ttl/pollInterval
 *  in ms. Internal fields (owner, caller, version) never go on wire. */
export interface McpTaskWire {
  taskId: string;
  status: McpTaskStatus;
  statusMessage?: string | undefined;
  createdAt: string;
  lastUpdatedAt: string;
  ttl: number | null;
  pollInterval?: number;
}

export function toWireTask(record: McpTaskRecord): McpTaskWire {
  return {
    taskId: record.taskId,
    status: record.status,
    ...(record.statusMessage ? { statusMessage: record.statusMessage } : {}),
    createdAt: new Date(record.createdAt).toISOString(),
    lastUpdatedAt: new Date(record.lastUpdatedAt).toISOString(),
    ttl: record.ttlMs,
    ...(record.pollIntervalMs !== undefined ? { pollInterval: record.pollIntervalMs } : {}),
  };
}

/** Parse/validate an untrusted wire task (server response side). */
export function parseWireTask(raw: unknown): McpTaskWire {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new McpTaskError("invalid-task", "task must be an object");
  }
  const r = raw as Record<string, unknown>;
  if (typeof r.taskId !== "string" || !r.taskId) throw new McpTaskError("invalid-task", "task.taskId is required");
  if (!MCP_TASK_STATUSES.includes(r.status as McpTaskStatus)) {
    throw new McpTaskError("invalid-task", `task.status "${String(r.status)}" is not a known MCP task state`);
  }
  return {
    taskId: r.taskId,
    status: r.status as McpTaskStatus,
    ...(typeof r.statusMessage === "string" ? { statusMessage: r.statusMessage } : {}),
    createdAt: typeof r.createdAt === "string" ? r.createdAt : new Date(0).toISOString(),
    lastUpdatedAt: typeof r.lastUpdatedAt === "string" ? r.lastUpdatedAt : new Date(0).toISOString(),
    ttl: typeof r.ttl === "number" ? r.ttl : null,
    ...(typeof r.pollInterval === "number" ? { pollInterval: r.pollInterval } : {}),
  };
}

/**
 * Audit fields for the event log. Identity + attribution only:
 * ids, connection, tool, digests. Credential-shaped keys are dropped
 * by construction (allowlist), and the owner key is hashed so raw
 * user ids need not be duplicated into every event beyond ActorRef.
 */
export function auditFields(
  record: McpTaskRecord,
  event: string,
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const { caller } = record;
  return {
    event,
    taskId: record.taskId,
    status: record.status,
    connectionId: caller.connectionId,
    tool: caller.tool,
    sessionId: caller.sessionId,
    ...(caller.runId ? { runId: caller.runId } : {}),
    actor: {
      ...(caller.userId ? { userId: caller.userId } : {}),
      ...(caller.botId ? { botId: caller.botId } : {}),
    },
    ownerHash: createHash("sha256").update(record.owner).digest("hex").slice(0, 16),
    version: record.version,
    ...sanitizeAuditExtra(extra),
  };
}

const AUDIT_DENY = /credential|password|secret|token|authorization|api[-_]?key|cookie/i;
export function sanitizeAuditExtra(extra: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(extra)) {
    if (AUDIT_DENY.test(key)) continue;
    out[key] = value;
  }
  return out;
}
