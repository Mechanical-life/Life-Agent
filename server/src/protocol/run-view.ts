// 执行舱读面组装（T-84 批四，P-肢04）：run 进度快照与时间线回放
// 的纯折叠层。数据源只有三处既有事实——投影状态（bridge.state）、
// 内核事件日志（log）、在飞控制柄（server runControls）——本模块
// 不持有任何状态、不另起平行状态机：同一日志在任何进程折叠出
// 同一快照（与投影器/桥的确定性纪律同款）。
import { EventTypes, turnStartIndex, type SessionEvent } from "../kernel/events.js"; /* D173 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import type { RunChecklist } from "../kernel/loop/types.js";
import type { SharedState, UsageView } from "./state.js";

/**
 * 四段清单同账视图（T-84 第二波批七）：字段与 loop/finished 的
 * checklist 账同形，终局时整块取 finished 的同账块（派生在
 * run-checklist.ts，run-view 只折叠不重算）。
 */
export type RunChecklistView = RunChecklist;

export type RunCockpitStatus =
  | "running"
  | "pausing"
  | "paused"
  | "waiting"
  | "finished"
  | "idle";

/**
 * 预算同账视图（T-84 第二波批二）：字段与 loop/finished 的 budget
 * 块同形（只增不改）。在飞时由 estimated/reserved 事件＋当前
 * usage 折叠（spentUsd＝已花、deviationRatio 终局才有）；终局时
 * 整块取 finished 的 budget 账。
 */
export interface RunBudgetView {
  expectedUsd?: number;
  lowUsd?: number;
  highUsd?: number;
  basis?: string;
  reservedUsd?: number;
  reserveSource?: string;
  spentUsd: number;
  deviationRatio?: number;
}

/**
 * 计划同账视图（T-84 第二波批三）：字段与 loop/finished 的 plan
 * 块同形（只增不改）。在飞时由 plan-started/step/offscript/
 * deviation 事件折叠；终局时整块取 finished 的 plan 账——计数与
 * 事件出自循环同一游标计数器，两读数不跳变。
 */
export interface RunPlanView {
  planId: string;
  totalSteps: number;
  effectSteps: number;
  consumedSteps: number;
  offscriptReads: number;
  deviation?: { kind: string; stepId?: string; tool?: string; code?: string };
}

export interface RunSnapshotView {
  sessionId: string;
  /** 服务端控制面 runId（仅在飞时有——控制端点认它与 turnRunId 两形）。 */
  runId?: string;
  /** 事件面 runId（桥形 run-<turn/start 全局 seq>，有 turn 即有，重启可重建）。 */
  turnRunId?: string;
  status: RunCockpitStatus;
  /** 终局状态词（loop/finished.status；进程中断呈 interrupted，见组装裁定）。 */
  runStatus?: string;
  summary?: string;
  cap?: string;
  taskKind?: string;
  /** 当前步（投影口径，与 loop/step 折叠一致）。 */
  step: number;
  startedAt?: number;
  /** 已用时（墙钟，毫秒）；终局为 turn 全程时长。 */
  elapsedMs: number;
  /** 累计暂停时长（含当前未闭合暂停段，毫秒）。 */
  pausedMs: number;
  usage: UsageView;
  /** 预算同账（第二波批二）：本 turn 激活过预算段才有。 */
  budget?: RunBudgetView;
  /** 计划同账（第二波批三）：本 turn 带已批准计划才有。 */
  plan?: RunPlanView;
  /** 四段清单同账（第二波批七）：终局且装配注入了清单提供者才有。 */
  checklist?: RunChecklistView;
  /** 清单派生失败的留痕（终局载荷 checklistError 原样）。 */
  checklistError?: string;
  pendingInterrupts: number;
  lastEvent?: { type: string; at: number };
  /** 终局检查点（loop/finished 载荷，回放深链回滚面用）。 */
  checkpointIds?: string[];
}

export interface RunControlFacts {
  active: boolean;
  runId?: string;
  pauseRequested?: boolean;
}

interface FinishedFacts {
  status: string;
  summary?: string;
  cap?: string;
  steps?: number;
  usage?: UsageView;
  checkpointIds?: string[];
  budget?: RunBudgetView;
  plan?: RunPlanView;
  checklist?: RunChecklistView;
  checklistError?: string;
  at: number;
}

interface RunFoldFacts {
  hasTurn: boolean;
  turnStartSeq?: number | undefined;
  turnStartAt?: number | undefined;
  taskKind?: string | undefined;
  finished?: FinishedFacts | undefined;
  /** 已闭合暂停段累计（loop/resumed 的 pausedMs 求和）。 */
  pausedMsClosed: number;
  /** 预算事件折叠（第二波批二）：estimated/reserved 两事件的账。 */
  budgetEstimate?: { expectedUsd?: number; lowUsd?: number; highUsd?: number; basis?: string } | undefined;
  budgetReserved?: { reservedUsd: number; source?: string } | undefined;
  /** 计划事件折叠（第二波批三）：started/step/offscript/deviation 的账。 */
  planLive?: {
    planId: string;
    totalSteps: number;
    effectSteps: number;
    consumedSteps: number;
    offscriptReads: number;
    deviation?: { kind: string; stepId?: string; tool?: string; code?: string };
  } | undefined;
  /** 未闭合暂停的起点（loop/paused 后无 resumed/finished）。 */
  openPausedAt?: number | undefined;
  lastEvent?: { type: string; at: number } | undefined;
}

/** 终局用量账归一（D62 双站收口）：只留七字段逐个 `?? 0`，其余
 * 字段（F1 归因/marathon 等）同旧双副本不带入；usage 缺省时两站
 * 仍各自真值判断整块缺省，本函数只在有 usage 时调用。 */
function finishedUsageView(usage: UsageView): UsageView {
  return {
    modelCalls: usage.modelCalls ?? 0,
    inputTokens: usage.inputTokens ?? 0,
    outputTokens: usage.outputTokens ?? 0,
    cachedInputTokens: usage.cachedInputTokens ?? 0,
    cacheWriteInputTokens: usage.cacheWriteInputTokens ?? 0,
    costUsd: usage.costUsd ?? 0,
    videoParseCount: usage.videoParseCount ?? 0,
  };
}

/** D63 双站收口（均不导出）：判断/字段序/读次与旧双副本逐字同。 */
function checkpointIdsView(data: Record<string, unknown>) {
  return Array.isArray(data.checkpointIds) ? { checkpointIds: (data.checkpointIds as unknown[]).filter((id): id is string => typeof id === "string") } : {};
}
function planDeviationView(raw: Record<string, unknown>): NonNullable<RunPlanView["deviation"]> {
  return {
    kind: raw.kind as string,
    ...(typeof raw.stepId === "string" ? { stepId: raw.stepId } : {}),
    ...(typeof raw.tool === "string" ? { tool: raw.tool } : {}),
    ...(typeof raw.code === "string" ? { code: raw.code } : {}),
  };
}
function budgetEstimateView(raw: Record<string, unknown>) {
  return {
    ...(typeof raw.expectedUsd === "number" ? { expectedUsd: raw.expectedUsd } : {}),
    ...(typeof raw.lowUsd === "number" ? { lowUsd: raw.lowUsd } : {}),
    ...(typeof raw.highUsd === "number" ? { highUsd: raw.highUsd } : {}),
    ...(typeof raw.basis === "string" ? { basis: raw.basis } : {}),
  };
}
/* D173: turnStartIndex 收口 kernel/events（同名导入，调用点零改）。 */

/** 折叠一个会话日志中「最后一个 turn」的 run 事实（纯函数）。 */
export function foldRunFacts(events: readonly SessionEvent[]): RunFoldFacts {
  const facts: RunFoldFacts = { hasTurn: false, pausedMsClosed: 0 };
  let inTurn = false;
  for (const event of events) {
    const data = (event.data ?? {}) as Record<string, unknown>;
    switch (event.type) {
      case EventTypes.TurnStart: {
        facts.hasTurn = true;
        inTurn = true;
        facts.turnStartSeq = event.seq;
        facts.turnStartAt = event.time;
        facts.taskKind = typeof data.taskKind === "string" ? data.taskKind : undefined;
        facts.finished = undefined;
        facts.pausedMsClosed = 0;
        facts.openPausedAt = undefined;
        facts.budgetEstimate = undefined;
        facts.budgetReserved = undefined;
        facts.planLive = undefined;
        break;
      }
      case EventTypes.LoopPlanStarted: {
        if (facts.hasTurn && !facts.finished && typeof data.planId === "string") {
          facts.planLive = {
            planId: data.planId,
            totalSteps: typeof data.totalSteps === "number" ? data.totalSteps : 0,
            effectSteps: typeof data.effectSteps === "number" ? data.effectSteps : 0,
            consumedSteps: 0,
            offscriptReads: 0,
          };
        }
        break;
      }
      case EventTypes.LoopPlanStep: {
        if (facts.hasTurn && !facts.finished && facts.planLive) {
          facts.planLive.consumedSteps++;
        }
        break;
      }
      case EventTypes.LoopPlanOffscript: {
        if (facts.hasTurn && !facts.finished && facts.planLive) {
          facts.planLive.offscriptReads++;
        }
        break;
      }
      case EventTypes.LoopPlanDeviation: {
        if (facts.hasTurn && !facts.finished && facts.planLive && typeof data.kind === "string") {
          facts.planLive.deviation = planDeviationView(data);
        }
        break;
      }
      case EventTypes.LoopBudgetEstimated: {
        if (facts.hasTurn && !facts.finished) {
          facts.budgetEstimate = budgetEstimateView(data);
        }
        break;
      }
      case EventTypes.LoopBudgetReserved: {
        if (facts.hasTurn && !facts.finished && typeof data.reservedUsd === "number") {
          facts.budgetReserved = {
            reservedUsd: data.reservedUsd,
            ...(typeof data.source === "string" ? { source: data.source } : {}),
          };
        }
        break;
      }
      case EventTypes.TurnEnd: {
        inTurn = false;
        break;
      }
      case EventTypes.LoopPaused: {
        if (facts.hasTurn && !facts.finished) facts.openPausedAt = event.time;
        break;
      }
      case EventTypes.LoopResumed: {
        if (facts.hasTurn && !facts.finished) {
          facts.pausedMsClosed +=
            typeof data.pausedMs === "number"
              ? data.pausedMs
              : facts.openPausedAt !== undefined
                ? Math.max(0, event.time - facts.openPausedAt)
                : 0;
          facts.openPausedAt = undefined;
        }
        break;
      }
      case EventTypes.LoopFinished: {
        if (facts.hasTurn) {
          const usage = data.usage as UsageView | undefined;
          const budgetRaw = data.budget as Record<string, unknown> | undefined;
          const budget: RunBudgetView | undefined =
            budgetRaw && typeof budgetRaw.spentUsd === "number"
              ? {
                  ...budgetEstimateView(budgetRaw),
                  ...(typeof budgetRaw.reservedUsd === "number" ? { reservedUsd: budgetRaw.reservedUsd } : {}),
                  ...(typeof budgetRaw.reserveSource === "string" ? { reserveSource: budgetRaw.reserveSource } : {}),
                  spentUsd: budgetRaw.spentUsd,
                  ...(typeof budgetRaw.deviationRatio === "number" ? { deviationRatio: budgetRaw.deviationRatio } : {}),
                }
              : undefined;
          const planRaw = data.plan as Record<string, unknown> | undefined;
          const planDeviationRaw = planRaw?.deviation as Record<string, unknown> | undefined;
          const plan: RunPlanView | undefined =
            planRaw && typeof planRaw.planId === "string"
              ? {
                  planId: planRaw.planId,
                  totalSteps: typeof planRaw.totalSteps === "number" ? planRaw.totalSteps : 0,
                  effectSteps: typeof planRaw.effectSteps === "number" ? planRaw.effectSteps : 0,
                  consumedSteps: typeof planRaw.consumedSteps === "number" ? planRaw.consumedSteps : 0,
                  offscriptReads: typeof planRaw.offscriptReads === "number" ? planRaw.offscriptReads : 0,
                  ...(planDeviationRaw && typeof planDeviationRaw.kind === "string"
                    ? { deviation: planDeviationView(planDeviationRaw) }
                    : {}),
                }
              : undefined;
          const checklistRaw = data.checklist as RunChecklistView | undefined;
          const checklist: RunChecklistView | undefined =
            checklistRaw &&
            typeof checklistRaw === "object" &&
            checklistRaw.done &&
            checklistRaw.answered &&
            checklistRaw.toSend &&
            checklistRaw.hanging
              ? checklistRaw
              : undefined;
          facts.finished = {
            status: typeof data.status === "string" ? data.status : "completed",
            ...(typeof data.summary === "string" ? { summary: data.summary } : {}),
            ...(typeof data.cap === "string" ? { cap: data.cap } : {}),
            ...(typeof data.steps === "number" ? { steps: data.steps } : {}),
            ...(budget ? { budget } : {}),
            ...(plan ? { plan } : {}),
            ...(checklist ? { checklist } : {}),
            ...(typeof data.checklistError === "string"
              ? { checklistError: data.checklistError }
              : {}),
            ...(usage ? { usage: finishedUsageView(usage) } : {}),
            ...checkpointIdsView(data),
            at: event.time,
          };
          facts.openPausedAt = undefined;
        }
        break;
      }
      default:
        break;
    }
    if (inTurn) facts.lastEvent = { type: event.type, at: event.time };
  }
  return facts;
}

/**
 * 组装一个会话的 run 快照（纯函数）。
 * 状态派生（设计 D1/D6＋推演 9）：
 * - 有在飞控制柄：已落 paused 事件＝paused；gate 已置位未落＝pausing；
 *   投影 waiting＝waiting；其余 running。
 * - 无在飞控制柄：有终局账＝finished（runStatus 取终局词）；有 turn
 *   无终局账＝进程曾中断，呈 finished＋runStatus "interrupted"
 *   （不假装 completed）；无 turn＝idle。
 */
export function assembleRunSnapshot(args: {
  sessionId: string;
  state: SharedState;
  events: readonly SessionEvent[];
  control?: RunControlFacts;
  now?: number;
}): RunSnapshotView {
  const now = args.now ?? Date.now();
  const facts = foldRunFacts(args.events);
  const pendingInterrupts = objectValues(args.state.interrupts).filter(
    (view) => view.status === "pending",
  ).length;
  // 预算视图（第二波批二）：终局整块取 finished 的同账块；在飞
  // 由 estimated/reserved 事件＋投影 usage 折叠（偏差终局才有）。
  const budgetView: RunBudgetView | undefined = facts.finished?.budget
    ? facts.finished.budget
    : facts.budgetEstimate
      ? {
          ...facts.budgetEstimate,
          ...(facts.budgetReserved
            ? {
                reservedUsd: facts.budgetReserved.reservedUsd,
                ...(facts.budgetReserved.source
                  ? { reserveSource: facts.budgetReserved.source }
                  : {}),
              }
            : {}),
          spentUsd: args.state.run.usage.costUsd ?? 0,
        }
      : undefined;
  // 计划视图（第二波批三）：终局整块取 finished 的同账块；在飞
  // 由 plan 事件折叠（计数同源，不跳变）。
  const planView: RunPlanView | undefined = facts.finished?.plan
    ? facts.finished.plan
    : facts.planLive
      ? {
          planId: facts.planLive.planId,
          totalSteps: facts.planLive.totalSteps,
          effectSteps: facts.planLive.effectSteps,
          consumedSteps: facts.planLive.consumedSteps,
          offscriptReads: facts.planLive.offscriptReads,
          ...(facts.planLive.deviation ? { deviation: facts.planLive.deviation } : {}),
        }
      : undefined;
  const base: RunSnapshotView = {
    sessionId: args.sessionId,
    status: "idle",
    step: args.state.run.steps,
    elapsedMs: 0,
    pausedMs: facts.pausedMsClosed,
    usage: args.state.run.usage,
    ...(budgetView ? { budget: budgetView } : {}),
    ...(planView ? { plan: planView } : {}),
    ...(facts.finished?.checklist ? { checklist: facts.finished.checklist } : {}),
    ...(facts.finished?.checklistError !== undefined
      ? { checklistError: facts.finished.checklistError }
      : {}),
    pendingInterrupts,
    ...(facts.turnStartSeq !== undefined
      ? { turnRunId: `run-${facts.turnStartSeq}` }
      : {}),
    ...(facts.turnStartAt !== undefined ? { startedAt: facts.turnStartAt } : {}),
    ...(facts.taskKind !== undefined ? { taskKind: facts.taskKind } : {}),
    ...(facts.lastEvent ? { lastEvent: facts.lastEvent } : {}),
  };
  if (!facts.hasTurn) return base;

  if (args.control?.active) {
    const status: RunCockpitStatus =
      facts.openPausedAt !== undefined
        ? "paused"
        : args.control.pauseRequested
          ? "pausing"
          : args.state.session.status === "waiting"
            ? "waiting"
            : "running";
    return {
      ...base,
      status,
      ...(args.control.runId ? { runId: args.control.runId } : {}),
      elapsedMs:
        facts.turnStartAt !== undefined ? Math.max(0, now - facts.turnStartAt) : 0,
      pausedMs:
        facts.pausedMsClosed +
        (facts.openPausedAt !== undefined ? Math.max(0, now - facts.openPausedAt) : 0),
    };
  }

  if (facts.finished) {
    return {
      ...base,
      status: "finished",
      runStatus: facts.finished.status,
      ...(facts.finished.summary !== undefined ? { summary: facts.finished.summary } : {}),
      ...(facts.finished.cap !== undefined ? { cap: facts.finished.cap } : {}),
      step: facts.finished.steps ?? base.step,
      usage: facts.finished.usage ?? base.usage,
      elapsedMs:
        facts.turnStartAt !== undefined
          ? Math.max(0, facts.finished.at - facts.turnStartAt)
          : 0,
      ...(facts.finished.checkpointIds !== undefined
        ? { checkpointIds: facts.finished.checkpointIds }
        : {}),
    };
  }

  // 有 turn、无终局账、无在飞控制柄：进程在 run 中途消亡（含死于
  // 暂停期间）——呈中断，不假装完成（设计推演 9）。
  return {
    ...base,
    status: "finished",
    runStatus: "interrupted",
    elapsedMs:
      facts.turnStartAt !== undefined && facts.lastEvent
        ? Math.max(0, facts.lastEvent.at - facts.turnStartAt)
        : 0,
    pausedMs:
      facts.pausedMsClosed +
      (facts.openPausedAt !== undefined && facts.lastEvent
        ? Math.max(0, facts.lastEvent.at - facts.openPausedAt)
        : 0),
  };
}

/* —— 逐 run 结果（待框架清单 #2，MCP 二期 2C） —— */

/**
 * 单个 run 的结果视图：按 turn 窗（turn/start 的全局 seq 起、
 * turn/end 止）从事件账折出，供「逐 ask 独立结果」按 runId 取
 * 单个 run 的终局/等待态——不依赖会话当前状态投影（投影只折
 * 最后一个 turn 且混着会话级状态，逐 ask 归档要的是窗内自足的
 * 结果）。纯函数：同一日志在任何进程折出同一结果。
 */
export interface RunResultView {
  sessionId: string;
  /** 桥形 runId（run-<turn/start 全局 seq>），与请求归一后的 id 同值。 */
  runId: string;
  /**
   * 状态词：终局取 loop/finished.status 原词；未终局时——窗内有
   * 未决中断＝"waiting"，turn 仍在飞＝"running"，turn 已收尾/被
   * 后一 turn 顶掉却无终局账＝"interrupted"（进程中途消亡，不
   * 假装 completed，与快照组装同一裁定）。
   */
  status: string;
  /** 是否已终局（有终局账，或已判定 interrupted）。 */
  final: boolean;
  /** run 的收尾正文：窗内最后一条 assistant 纯文本消息。 */
  finalText?: string;
  /** 终局摘要（loop/finished.summary）。 */
  summary?: string;
  /** 终局用量账（loop/finished.usage，权威整表）。 */
  usage?: UsageView;
  /** 终局检查点（loop/finished.checkpointIds）。 */
  checkpointIds?: string[];
  /** 窗内未决中断数（waiting 的派生依据）。 */
  pendingInterrupts: number;
  /** 窗内未决中断的种类（如 approval/input/choice）。 */
  pendingKinds: string[];
  startedAt: number;
  finishedAt?: number;
}

/**
 * 折叠指定 turn 的结果（纯函数）。turnStartSeq 为 turn/start 事件
 * 的全局 seq。找不到该 turn 返回 undefined。activeInFlight＝调用
 * 方（server）确认本 turn 正是在飞的那一轮（有控制柄）——只影
 * 响未终局时的 running/interrupted 判定，终局账在时不看它。
 */
export function foldRunResult(
  events: readonly SessionEvent[],
  sessionId: string,
  turnStartSeq: number,
  activeInFlight = false,
): RunResultView | undefined {
  const startIdx = turnStartIndex(events, turnStartSeq);
  if (startIdx < 0) return undefined;
  const start = events[startIdx]!;
  let finished: FinishedFacts | undefined;
  let finalText: string | undefined;
  let turnClosed = false;
  let superseded = false;
  const openInterrupts = new Map<string, string>();
  for (let i = startIdx + 1; i < events.length; i++) {
    const event = events[i]!;
    const data = (event.data ?? {}) as Record<string, unknown>;
    switch (event.type) {
      case EventTypes.TurnStart:
        superseded = true;
        break;
      case EventTypes.TurnEnd:
        turnClosed = true;
        break;
      case EventTypes.LoopMessage: {
        if (data.role === "assistant" && typeof data.content === "string" && data.content) {
          finalText = data.content;
        }
        break;
      }
      case EventTypes.ProtocolInterrupt: {
        const interruptId = String(data.interruptId ?? "");
        if (interruptId) {
          openInterrupts.set(interruptId, typeof data.kind === "string" ? data.kind : "unknown");
        }
        break;
      }
      case EventTypes.ProtocolResume: {
        const interruptId = String(data.interruptId ?? "");
        if (interruptId) openInterrupts.delete(interruptId);
        break;
      }
      case EventTypes.LoopFinished: {
        const usage = data.usage as UsageView | undefined;
        finished = {
          status: typeof data.status === "string" ? data.status : "completed",
          ...(typeof data.summary === "string" ? { summary: data.summary } : {}),
          ...(usage ? { usage: finishedUsageView(usage) } : {}),
          ...checkpointIdsView(data),
          at: event.time,
        };
        break;
      }
      default:
        break;
    }
    if (turnClosed || superseded) break;
  }
  const pendingKinds = [...openInterrupts.values()];
  const base: RunResultView = {
    sessionId,
    runId: `run-${turnStartSeq}`,
    status: "running",
    final: false,
    ...(finalText !== undefined ? { finalText } : {}),
    pendingInterrupts: openInterrupts.size,
    pendingKinds,
    startedAt: start.time,
  };
  if (finished) {
    return {
      ...base,
      status: finished.status,
      final: true,
      ...(finished.summary !== undefined ? { summary: finished.summary } : {}),
      ...(finished.usage ? { usage: finished.usage } : {}),
      ...(finished.checkpointIds ? { checkpointIds: finished.checkpointIds } : {}),
      finishedAt: finished.at,
    };
  }
  if (activeInFlight && !turnClosed && !superseded) {
    return { ...base, status: openInterrupts.size > 0 ? "waiting" : "running" };
  }
  // 无终局账且已不在飞：进程曾在 run 中途消亡——呈 interrupted。
  return { ...base, status: "interrupted", final: true };
}

/* —— 时间线（回放） —— */

export type RunTimelineKind =
  | "start"
  | "step"
  | "tool"
  | "tool-result"
  | "approval-open"
  | "approval-resolved"
  | "checkpoint"
  | "condensed"
  | "paused"
  | "resumed"
  | "cancel-requested"
  | "budget-break"
  | "plan-step"
  | "plan-deviation"
  | "plan-offscript"
  | "relay"
  | "finished";

export interface RunTimelineEntry {
  at: number;
  sessionSeq: number;
  kind: RunTimelineKind;
  step?: number;
  tool?: string;
  status?: string;
  summary?: string;
}

/**
 * 折叠指定 turn 的时间线（纯函数）：turnStartSeq 为 turn/start 事件
 * 的全局 seq（即 turnRunId 的数字部分）。找不到该 turn 返回
 * undefined。条目只取计数字段与工具名/状态——不带工具参数、消息
 * 正文（回放是轨迹面，不是内容面）。
 */
export function foldRunTimeline(
  events: readonly SessionEvent[],
  turnStartSeq: number,
): RunTimelineEntry[] | undefined {
  const startIdx = turnStartIndex(events, turnStartSeq);
  if (startIdx < 0) return undefined;
  const entries: RunTimelineEntry[] = [];
  for (let i = startIdx; i < events.length; i++) {
    const event = events[i]!;
    const data = (event.data ?? {}) as Record<string, unknown>;
    const base = { at: event.time, sessionSeq: event.sessionSeq };
    switch (event.type) {
      case EventTypes.TurnStart:
        entries.push({ ...base, kind: "start" });
        break;
      case EventTypes.LoopStep:
        entries.push({
          ...base,
          kind: "step",
          ...(typeof data.step === "number" ? { step: data.step } : {}),
        });
        break;
      case EventTypes.ToolInvoke:
        entries.push({
          ...base,
          kind: "tool",
          ...(typeof data.tool === "string" ? { tool: data.tool } : {}),
        });
        break;
      case EventTypes.ToolResult:
        entries.push({
          ...base,
          kind: "tool-result",
          ...(typeof data.status === "string" ? { status: data.status } : {}),
        });
        break;
      case EventTypes.ProtocolInterrupt:
        entries.push({
          ...base,
          kind: "approval-open",
          ...(typeof data.kind === "string" ? { status: data.kind } : {}),
        });
        break;
      case EventTypes.ProtocolResume:
        entries.push({
          ...base,
          kind: "approval-resolved",
          ...(typeof data.decision === "string" ? { status: data.decision } : {}),
        });
        break;
      case EventTypes.LoopCheckpoint:
        entries.push({ ...base, kind: "checkpoint" });
        break;
      case EventTypes.LoopCondensed:
        entries.push({ ...base, kind: "condensed" });
        break;
      case EventTypes.LoopPaused:
        entries.push({ ...base, kind: "paused" });
        break;
      case EventTypes.LoopResumed:
        entries.push({ ...base, kind: "resumed" });
        break;
      case EventTypes.LoopCancelRequested:
        entries.push({ ...base, kind: "cancel-requested" });
        break;
      case EventTypes.LoopBudgetBreak:
        entries.push({
          ...base,
          kind: "budget-break",
          ...(typeof data.summary === "string" ? { summary: data.summary } : {}),
        });
        break;
      case EventTypes.LoopPlanStep:
        entries.push({
          ...base,
          kind: "plan-step",
          ...(typeof data.stepId === "string" ? { status: data.stepId } : {}),
        });
        break;
      case EventTypes.LoopPlanDeviation:
        entries.push({
          ...base,
          kind: "plan-deviation",
          ...(typeof data.tool === "string" ? { tool: data.tool } : {}),
          ...(typeof data.summary === "string" ? { summary: data.summary } : {}),
        });
        break;
      case EventTypes.LoopPlanOffscript:
        entries.push({
          ...base,
          kind: "plan-offscript",
          ...(typeof data.tool === "string" ? { tool: data.tool } : {}),
        });
        break;
      case EventTypes.LoopRelayDispatched:
        // 接力派发（W2-28）：只带模型键/信号/摘要指纹，变更日志
        // 本体不进时间线（与事件纪律一致）。
        entries.push({
          ...base,
          kind: "relay",
          ...(typeof data.toModelKey === "string" ? { summary: `relay → ${data.toModelKey}` } : {}),
        });
        break;
      case EventTypes.LoopRelayRefused:
        entries.push({
          ...base,
          kind: "relay",
          ...(typeof data.reason === "string" ? { summary: `relay refused: ${data.reason}` } : {}),
        });
        break;
      case EventTypes.LoopFinished:
        entries.push({
          ...base,
          kind: "finished",
          ...(typeof data.status === "string" ? { status: data.status } : {}),
          ...(typeof data.summary === "string" ? { summary: data.summary } : {}),
        });
        break;
      case EventTypes.TurnEnd:
        return entries;
      default:
        break;
    }
  }
  return entries;
}
