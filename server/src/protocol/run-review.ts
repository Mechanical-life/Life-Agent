// 复盘读面组装（T-84 第二波批十七，W2-17 / P-马07）：全量回放折叠
// 与成本台聚合。数据源只有既有事实——内核事件日志（loop/finished
// 同账块、budget/cache/context 事件）——本模块不持有状态、不重算
// 任何已入账的派生（四段清单/budget 块整块透传，见 W2-07 冻结口
// 径）；同一日志在任何进程折出同一结果（与 run-view 同纪律）。
import { EventTypes, turnStartIndex, type SessionEvent } from "../kernel/events.js"; /* D173 */
import type { RunReasonCode } from "../kernel/loop/types.js";
import { percentileNearestRank, summarizeCalibration } from "../kernel/loop/cost-estimate.js";
import { finiteOrZero } from "../runtime/value-checks.js"; /* D162 */

/* —— 全量回放（复盘） —— */

export type RunReviewKind =
  | "start"
  | "step"
  | "message"
  | "tool"
  | "tool-result"
  | "approval-open"
  | "approval-resolved"
  | "checkpoint"
  | "rollback"
  | "condensed"
  | "paused"
  | "resumed"
  | "cancel-requested"
  | "cap"
  | "stall"
  | "admission"
  | "budget-estimated"
  | "budget-reserved"
  | "budget-break"
  | "plan-proposed"
  | "plan-edited"
  | "plan-approved"
  | "plan-rejected"
  | "plan-started"
  | "plan-step"
  | "plan-offscript"
  | "plan-deviation"
  | "interview"
  | "behavior"
  | "scope"
  | "canvas"
  | "context"
  | "handoff"
  | "cache-hit"
  | "cache-stored"
  | "cache-failed"
  | "bypass"
  | "retrieved"
  | "prompt-applied"
  | "sealed"
  | "review-note"
  | "finished"
  | "end"
  | "other";

export interface RunReviewEntry {
  at: number;
  sessionSeq: number;
  kind: RunReviewKind;
  step?: number;
  tool?: string;
  status?: string;
  summary?: string;
}

/** loop/finished 同账块的整块投影（字段与载荷同形，只透传不重算）。 */
export interface RunReviewTerminal {
  status: string;
  reasonCode?: RunReasonCode | string;
  summary?: string;
  steps?: number;
  usage?: Record<string, unknown>;
  cap?: string;
  outcome?: string;
  deniedCalls?: number;
  budget?: Record<string, unknown>;
  plan?: Record<string, unknown>;
  checklist?: Record<string, unknown>;
  checklistError?: string;
  contextPeak?: Record<string, unknown>;
  cache?: Record<string, unknown>;
  checkpointIds?: string[];
}

export interface RunReviewNoteRef {
  noteId: string;
  reviewerModel: string;
  verdict: string;
  at: number;
}

export interface RunReviewFacts {
  taskKind?: string;
  modelKey?: string;
  /** behavior-applied 账面原样；无该事件＝null（未判定，不事后补判）。 */
  reviewTask: boolean | null;
  antiSycophancy: boolean | null;
  assemblyDigest?: string;
  /** 窗口内节食账（§28 同字段折叠）；无旁路事件整键缺省。 */
  outputDiet?: {
    bypassedCount: number;
    totalChars: number;
    previewChars: number;
    savedTokens: number;
    retrievedCount: number;
    retrievedChars: number;
    deniedCount: number;
    evictedCount: number;
  };
}

export interface RunReview {
  turnRunId: string;
  /** turn 窗口闭合（见到 finished）与否——在飞/中断如实 false。 */
  complete: boolean;
  entries: RunReviewEntry[];
  terminal?: RunReviewTerminal;
  facts: RunReviewFacts;
  /** 本 turn 的复核注记索引（注记在 turn 结束后产生，按 turnRunId
   * 全日志匹配，不在 entries 计数内）。 */
  reviewNotes: RunReviewNoteRef[];
}

const str = (v: unknown): string | undefined => (typeof v === "string" && v ? v : undefined);
const num = finiteOrZero; /* D162 */

/**
 * 折叠指定 turn 的全量回放（纯函数）：turnStartSeq 为 turn/start
 * 事件的全局 seq（即 turnRunId 的数字部分）。找不到该 turn 返回
 * undefined。entries 与窗口内事件逐条对位（未识别型落 other 带原
 * 型名），条数恒等于窗口事件数——回放不许静默丢事件。
 */
export function foldRunReview(
  events: readonly SessionEvent[],
  turnStartSeq: number,
): RunReview | undefined {
  const startIdx = turnStartIndex(events, turnStartSeq); /* D173 */
  if (startIdx < 0) return undefined;
  const turnRunId = `run-${turnStartSeq}`;
  const entries: RunReviewEntry[] = [];
  let terminal: RunReviewTerminal | undefined;
  const facts: RunReviewFacts = { reviewTask: null, antiSycophancy: null };
  const diet = {
    bypassedCount: 0,
    totalChars: 0,
    previewChars: 0,
    savedTokens: 0,
    retrievedCount: 0,
    retrievedChars: 0,
    deniedCount: 0,
    evictedCount: 0,
  };
  let sawBypass = false;
  for (let i = startIdx; i < events.length; i++) {
    const event = events[i]!;
    const data = (event.data ?? {}) as Record<string, unknown>;
    const base = { at: event.time, sessionSeq: event.sessionSeq };
    const push = (
      kind: RunReviewKind,
      extra?: { step?: number; tool?: string | undefined; status?: string | undefined; summary?: string | undefined },
    ) => {
      const entry: RunReviewEntry = { ...base, kind };
      if (extra?.step !== undefined) entry.step = extra.step;
      if (extra?.tool !== undefined) entry.tool = extra.tool;
      if (extra?.status !== undefined) entry.status = extra.status;
      if (extra?.summary !== undefined) entry.summary = extra.summary;
      entries.push(entry);
    };
    switch (event.type) {
      case EventTypes.TurnStart: {
        const kind = str(data.taskKind);
        if (kind) facts.taskKind = kind;
        push("start");
        break;
      }
        break;
      case EventTypes.LoopStep:
        push("step", typeof data.step === "number" ? { step: data.step } : {});
        break;
      case EventTypes.LoopMessage:
        push("message", { status: str(data.role) });
        break;
      case EventTypes.ToolInvoke:
        push("tool", { tool: str(data.tool) });
        break;
      case EventTypes.ToolResult:
        push("tool-result", { status: str(data.status) });
        break;
      case EventTypes.ProtocolInterrupt:
        push("approval-open", { status: str(data.kind) });
        break;
      case EventTypes.ProtocolResume:
        push("approval-resolved", { status: str(data.decision) });
        break;
      case EventTypes.LoopCheckpoint:
        push("checkpoint");
        break;
      case EventTypes.LoopRollback:
        push("rollback");
        break;
      case EventTypes.LoopCondensed:
        push("condensed");
        break;
      case EventTypes.LoopPaused:
        push("paused");
        break;
      case EventTypes.LoopResumed:
        push("resumed");
        break;
      case EventTypes.LoopCancelRequested:
        push("cancel-requested");
        break;
      case EventTypes.LoopCap:
        push("cap", { status: str(data.kind) });
        break;
      case EventTypes.LoopStall:
        push("stall");
        break;
      case EventTypes.LoopAdmission: {
        const mk = str(data.modelKey);
        if (mk && !facts.modelKey) facts.modelKey = mk;
        push("admission", { status: str(data.decision) });
        break;
      }
      case EventTypes.LoopBudgetEstimated: {
        const mk = str(data.modelKey);
        if (mk && !facts.modelKey) facts.modelKey = mk;
        push("budget-estimated");
        break;
      }
      case EventTypes.LoopBudgetReserved:
        push("budget-reserved");
        break;
      case EventTypes.LoopBudgetBreak:
        push("budget-break", { summary: str(data.summary) });
        break;
      case EventTypes.LoopPlanProposed:
        push("plan-proposed");
        break;
      case EventTypes.LoopPlanEdited:
        push("plan-edited");
        break;
      case EventTypes.LoopPlanApproved:
        push("plan-approved");
        break;
      case EventTypes.LoopPlanRejected:
        push("plan-rejected");
        break;
      case EventTypes.LoopPlanStarted:
        push("plan-started");
        break;
      case EventTypes.LoopPlanStep:
        push("plan-step", { status: str(data.stepId) });
        break;
      case EventTypes.LoopPlanOffscript:
        push("plan-offscript", { tool: str(data.tool) });
        break;
      case EventTypes.LoopPlanDeviation:
        push("plan-deviation", { tool: str(data.tool), summary: str(data.summary) });
        break;
      case EventTypes.LoopInterviewGate:
        push("interview", { status: "gate" });
        break;
      case EventTypes.LoopInterviewStarted:
        push("interview", { status: "started" });
        break;
      case EventTypes.LoopInterviewAnswered:
        push("interview", { status: "answered" });
        break;
      case EventTypes.LoopInterviewSkipped:
        push("interview", { status: "skipped" });
        break;
      case EventTypes.LoopInterviewCompleted:
        push("interview", { status: "completed" });
        break;
      case EventTypes.LoopBehaviorApplied:
        facts.reviewTask = typeof data.reviewTask === "boolean" ? data.reviewTask : null;
        facts.antiSycophancy =
          typeof data.antiSycophancy === "boolean" ? data.antiSycophancy : null;
        push("behavior");
        break;
      case EventTypes.LoopBehaviorFailed:
        push("behavior", { status: "failed" });
        break;
      case EventTypes.LoopScopeGranted:
        push("scope", { status: "granted" });
        break;
      case EventTypes.LoopScopeDenied:
        push("scope", { status: "denied" });
        break;
      case EventTypes.CanvasOpened:
        push("canvas", { status: "opened", summary: str(data.path) });
        break;
      case EventTypes.CanvasEdited:
        push("canvas", { status: "edited", summary: str(data.path) });
        break;
      case EventTypes.CanvasUpdated:
        push("canvas", { status: "updated", summary: str(data.path) });
        break;
      case EventTypes.CanvasConflict:
        push("canvas", { status: "conflict", summary: str(data.path) });
        break;
      case EventTypes.LoopContextAssembly:
        push("context", { status: "assembly" });
        break;
      case EventTypes.LoopContextWarning:
        push("context", { status: str(data.level) ?? "warning" });
        break;
      case EventTypes.LoopHandoffPrepared:
        push("handoff", { status: "prepared" });
        break;
      case EventTypes.LoopHandoff:
        push("handoff", { status: "committed" });
        break;
      case EventTypes.LoopHandoffDiscarded:
        push("handoff", { status: "discarded" });
        break;
      case EventTypes.LoopCacheHit:
        push("cache-hit");
        break;
      case EventTypes.LoopCacheStored:
        push("cache-stored");
        break;
      case EventTypes.LoopCacheFailed:
        push("cache-failed", { status: str(data.phase) });
        break;
      case EventTypes.ToolOutputBypassed:
        sawBypass = true;
        diet.bypassedCount++;
        diet.totalChars += num(data.totalChars);
        diet.previewChars += num(data.previewChars);
        diet.savedTokens += num(data.savedTokens);
        diet.evictedCount += num(data.evicted);
        push("bypass");
        break;
      case EventTypes.ToolOutputRetrieved:
        if (typeof data.code === "string") diet.deniedCount++;
        else {
          diet.retrievedCount++;
          diet.retrievedChars += num(data.returnedChars);
        }
        push("retrieved", { status: str(data.code) });
        break;
      case EventTypes.LoopPromptVersionsApplied: {
        const digest = str(data.assemblyDigest);
        if (digest) facts.assemblyDigest = digest;
        push("prompt-applied");
        break;
      }
      case EventTypes.LoopSealedRefusal:
        push("sealed");
        break;
      case EventTypes.LoopReviewNote:
        push("review-note", { status: str(data.verdict) });
        break;
      case EventTypes.LoopFinished: {
        const term: RunReviewTerminal = { status: str(data.status) ?? "unknown" };
        const reasonCode = str(data.reasonCode);
        if (reasonCode) term.reasonCode = reasonCode;
        const summary = str(data.summary);
        if (summary) term.summary = summary;
        if (typeof data.steps === "number") term.steps = data.steps;
        if (data.usage && typeof data.usage === "object") {
          term.usage = data.usage as Record<string, unknown>;
        }
        const cap = str(data.cap);
        if (cap) term.cap = cap;
        const outcome = str(data.outcome);
        if (outcome) term.outcome = outcome;
        if (typeof data.deniedCalls === "number") term.deniedCalls = data.deniedCalls;
        if (data.budget && typeof data.budget === "object") {
          term.budget = data.budget as Record<string, unknown>;
        }
        if (data.plan && typeof data.plan === "object") {
          term.plan = data.plan as Record<string, unknown>;
        }
        if (data.checklist && typeof data.checklist === "object") {
          term.checklist = data.checklist as Record<string, unknown>;
        }
        const checklistError = str(data.checklistError);
        if (checklistError) term.checklistError = checklistError;
        if (data.contextPeak && typeof data.contextPeak === "object") {
          term.contextPeak = data.contextPeak as Record<string, unknown>;
        }
        if (data.cache && typeof data.cache === "object") {
          term.cache = data.cache as Record<string, unknown>;
        }
        if (Array.isArray(data.checkpointIds)) {
          term.checkpointIds = data.checkpointIds.filter(
            (x): x is string => typeof x === "string",
          );
        }
        terminal = term;
        push("finished", { status: term.status, summary });
        break;
      }
      case EventTypes.TurnEnd:
        push("end", { status: str(data.status) });
        break;
      default:
        push("other", { status: event.type });
        break;
    }
    if (event.type === EventTypes.TurnEnd) break;
  }
  if (sawBypass || diet.retrievedCount > 0 || diet.deniedCount > 0) facts.outputDiet = diet;
  // 复核注记在 turn 结束后才产生：按事件里的 turnRunId 全日志挂回。
  const reviewNotes: RunReviewNoteRef[] = [];
  for (const event of events) {
    if (event.type !== EventTypes.LoopReviewNote) continue;
    const data = (event.data ?? {}) as Record<string, unknown>;
    if (data.turnRunId !== turnRunId) continue;
    const noteId = str(data.noteId);
    if (!noteId) continue;
    reviewNotes.push({
      noteId,
      reviewerModel: str(data.reviewerModel) ?? "",
      verdict: str(data.verdict) ?? "",
      at: event.time,
    });
  }
  return {
    turnRunId,
    complete: terminal !== undefined,
    entries,
    ...(terminal ? { terminal } : {}),
    facts,
    reviewNotes,
  };
}

/* —— 成本台聚合 —— */

export interface CostLedgerCalibration {
  taskKind: string;
  sampleCount: number;
  medianCalls: number;
  p25Calls: number;
  p90Calls: number;
  medianOutputTokensPerCall: number;
  /** 同口径截断组样本数：只计数、不入任何中位数（取样纪律同源）。 */
  truncatedSamples: number;
}

export interface CostLedger {
  runs: number;
  spentUsd: number;
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  byStatus: Record<string, number>;
  /** RunReasonCode 冻结词表逐码计数；账面无码或未知码落 unknown。 */
  byReason: Record<string, number>;
  budget: {
    runs: number;
    expectedUsd: number;
    /** deviationRatio 有定义者的中位数；无样本整键缺省。 */
    medianDeviationRatio?: number;
    byBasis: Record<string, { runs: number; medianDeviationRatio?: number }>;
  };
  /** 答复缓存 served 回合：单列计数，排除出一切成本均值/偏差分母。 */
  cacheServedRuns: number;
  truncated: {
    count: number;
    /** 截断 run 已花金额合计＝其真实成本的下限带（设计 §五裁定）。 */
    spentUsdLowerBound: number;
    share: number;
    biasRisk?: "high";
  };
  calibration: CostLedgerCalibration[];
  cache: {
    served: number;
    stored: number;
    failed: number;
    hitRate?: number;
    ageMs?: { median: number; p90: number; max: number };
  };
}

const round8 = (v: number): number => Math.round(v * 1e8) / 1e8;

function medianOf(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * 成本台聚合（纯函数）：入参为逐会话的完整事件日志（端点按 actor
 * 可见性过滤后传入）。原料只有 loop/finished 的 usage/budget/cache
 * 同账块与 cache 三事件——与 W2-02 预估账同表，不另立账。
 * W2-19 起可选 window：给定时只计 event.time 落 [sinceMs, untilMs)
 * 的 finished/缓存事件（turnKind 仍全程追踪，窗界跨界轮的口径与
 * 全量折叠一致）；不给时行为与旧版逐字一致——成本台端点不传参。
 */
export function foldCostLedger(
  perSessionEvents: readonly (readonly SessionEvent[])[],
  window?: { sinceMs?: number; untilMs?: number },
): CostLedger {
  const inWindow = (time: number): boolean =>
    (window?.sinceMs === undefined || time >= window.sinceMs) &&
    (window?.untilMs === undefined || time < window.untilMs);
  let runs = 0;
  let spentUsd = 0;
  let modelCalls = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  const byStatus: Record<string, number> = {};
  const byReason: Record<string, number> = {};
  let budgetRuns = 0;
  let budgetExpected = 0;
  const deviations: number[] = [];
  const basisDeviations = new Map<string, number[]>();
  const basisRuns = new Map<string, number>();
  let cacheServedRuns = 0;
  let truncatedCount = 0;
  let truncatedSpent = 0;
  const calibSamples = new Map<string, { modelCalls: number; outputTokens: number }[]>();
  const calibTruncated = new Map<string, number>();
  let cacheServed = 0;
  let cacheStored = 0;
  let cacheFailed = 0;
  const cacheAges: number[] = [];

  for (const events of perSessionEvents) {
    let turnKind = "general";
    for (const event of events) {
      const data = (event.data ?? {}) as Record<string, unknown>;
      switch (event.type) {
        case EventTypes.TurnStart:
          turnKind = data.taskKind === "coding" ? "coding" : "general";
          break;
        case EventTypes.LoopCacheHit:
          if (!inWindow(event.time)) break;
          cacheServed++;
          if (typeof data.ageMs === "number") cacheAges.push(data.ageMs);
          break;
        case EventTypes.LoopCacheStored:
          if (!inWindow(event.time)) break;
          cacheStored++;
          break;
        case EventTypes.LoopCacheFailed:
          if (!inWindow(event.time)) break;
          cacheFailed++;
          break;
        case EventTypes.LoopFinished: {
          if (!inWindow(event.time)) break;
          runs++;
          const status = str(data.status) ?? "unknown";
          byStatus[status] = (byStatus[status] ?? 0) + 1;
          const reason = str(data.reasonCode) ?? "unknown";
          byReason[reason] = (byReason[reason] ?? 0) + 1;
          const usage = (data.usage ?? {}) as Record<string, unknown>;
          const cost = num(usage.costUsd);
          spentUsd += cost;
          modelCalls += num(usage.modelCalls);
          inputTokens += num(usage.inputTokens);
          outputTokens += num(usage.outputTokens);
          const cache = (data.cache ?? {}) as Record<string, unknown>;
          const served = cache.served === true;
          if (served) cacheServedRuns++;
          const budget = (data.budget ?? undefined) as Record<string, unknown> | undefined;
          if (budget && !served) {
            budgetRuns++;
            budgetExpected += num(budget.expectedUsd);
            const basis = str(budget.basis) ?? "unknown";
            basisRuns.set(basis, (basisRuns.get(basis) ?? 0) + 1);
            if (typeof budget.deviationRatio === "number") {
              deviations.push(budget.deviationRatio);
              const list = basisDeviations.get(basis) ?? [];
              list.push(budget.deviationRatio);
              basisDeviations.set(basis, list);
            }
          }
          const isTruncated = status === "capped" || reason === "budget-circuit-break";
          if (isTruncated) {
            truncatedCount++;
            truncatedSpent += cost;
            calibTruncated.set(turnKind, (calibTruncated.get(turnKind) ?? 0) + 1);
          } else if (status === "completed" && !served && budget?.frugal !== true) {
            const list = calibSamples.get(turnKind) ?? [];
            list.push({ modelCalls: num(usage.modelCalls), outputTokens: num(usage.outputTokens) });
            calibSamples.set(turnKind, list);
          }
          break;
        }
        default:
          break;
      }
    }
  }

  const calibration: CostLedgerCalibration[] = [];
  for (const [taskKind, samples] of [...calibSamples.entries()].sort()) {
    const summary = summarizeCalibration(samples.slice(-20));
    if (!summary) continue;
    calibration.push({
      taskKind,
      sampleCount: summary.sampleCount,
      medianCalls: summary.calls,
      p25Calls: summary.p25Calls,
      p90Calls: summary.p90Calls,
      medianOutputTokensPerCall: summary.outputTokensPerCall,
      truncatedSamples: calibTruncated.get(taskKind) ?? 0,
    });
  }

  const byBasis: CostLedger["budget"]["byBasis"] = {};
  for (const [basis, count] of [...basisRuns.entries()].sort()) {
    const median = medianOf(basisDeviations.get(basis) ?? []);
    byBasis[basis] = { runs: count, ...(median !== undefined ? { medianDeviationRatio: median } : {}) };
  }
  const medianDeviation = medianOf(deviations);
  const share = runs > 0 ? truncatedCount / runs : 0;
  const hitDenominator = cacheServed + cacheStored;
  return {
    runs,
    spentUsd: round8(spentUsd),
    modelCalls,
    inputTokens,
    outputTokens,
    byStatus,
    byReason,
    budget: {
      runs: budgetRuns,
      expectedUsd: round8(budgetExpected),
      ...(medianDeviation !== undefined ? { medianDeviationRatio: medianDeviation } : {}),
      byBasis,
    },
    cacheServedRuns,
    truncated: {
      count: truncatedCount,
      spentUsdLowerBound: round8(truncatedSpent),
      share: Math.round(share * 10000) / 10000,
      ...(share > 0.3 ? { biasRisk: "high" as const } : {}),
    },
    calibration,
    cache: {
      served: cacheServed,
      stored: cacheStored,
      failed: cacheFailed,
      ...(hitDenominator > 0 ? { hitRate: Math.round((cacheServed / hitDenominator) * 10000) / 10000 } : {}),
      ...(cacheAges.length
        ? {
            ageMs: {
              median: medianOf(cacheAges)!,
              p90: percentileNearestRank([...cacheAges].sort((a, b) => a - b), 90),
              max: Math.max(...cacheAges),
            },
          }
        : {}),
    },
  };
}
