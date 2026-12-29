// 手机长程面桥（身体 B5）：把「长任务」以配对手机可消费的形
// 状接到设备通道——两个既有事实源的投影，不建第二套任务账：
// ① 目标账本 GoalBook（跨天/跨会话的长程目标：子步进度、检查
//    点、会话足迹）——接续点由此派生：最近检查点＋最近会话＋
//    首个未完子步三元组，手机端据此经既有 /v1/command 带
//    sessionId 续聊，不新造续跑端点；
// ② 在飞 run（事件日志 foldRunFacts 折叠＋可选的活控制事实）：
//    状态/步时/暂停时长/未决中断数/终局检查点。
// 控制（pause/resume/cancel）经装配注入的 PhoneRunControl 面
// 落到协议面的 RunPauseGate/取消面：已配对设备签名＝主人本人
// 指令（与 /v1/command 同级授权），不叠审批票；每次控制落
// phone/task-control 审计（只记 deviceId/动作/目标，不记正
// 文）。未注入控制面时 control 响亮回 run-control-not-
// configured（501），不许假装控制已生效。
// revision 计数与 B4 审批桥同构：订阅事件日志的相关事件追加
// 即 bump，供通道 watch 长轮询做「有变化才回」的游标。

import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { foldRunFacts } from "../protocol/run-view.js";
import type { GoalBook, GoalRecord } from "./goals.js";
import { PhoneRevision } from "./phone-revision.js";
import { errorMessage } from "./value-checks.js"; /* D184 */
import { objectKeyCount } from "./object-key-count.js"; /* D206 */

/** 手机目标视图：字段集钉死如上，新增字段须先过消毒评审。 */
export interface PhoneGoalView {
  id: string;
  title: string;
  status: GoalRecord["status"];
  progress: { done: number; total: number; failed: number };
  steps: { id: string; title: string; status: string; checkpointId?: string }[];
  /** 接续点：最近会话＋最近检查点＋首个未完子步（皆缺时缺席）。 */
  continuation?: { sessionId?: string; checkpointId?: string; stepId?: string };
  createdAt: number;
  closedAt?: number;
  closeSummary?: string;
}

/** 手机 run 视图（事件折叠投影，非第二事实源）。 */
export interface PhoneRunView {
  sessionId: string;
  status: "running" | "pausing" | "paused" | "finished" | "idle";
  runStatus?: string;
  summary?: string;
  startedAt?: number;
  elapsedMs: number;
  pausedMs: number;
  pendingInterrupts: number;
  lastEventAt?: number;
  checkpointIds?: string[];
}

export interface PhoneTaskListView {
  goals: PhoneGoalView[];
  runs: PhoneRunView[];
}

export type PhoneTaskControlAction = "pause" | "resume" | "cancel";
export const PHONE_TASK_CONTROL_ACTIONS: readonly PhoneTaskControlAction[] = ["pause", "resume", "cancel"];

/**
 * 活 run 控制面（装配注入）：协议面持 RunPauseGate 与取消通
 * 道，桥只转手。目标 run 不存在/已终局由实现抛 PhoneTaskError
 * 同形 {code} 或 Error——桥统一映射（见 control）。
 */
export interface PhoneRunControl {
  control(input: { sessionId: string; action: PhoneTaskControlAction }): Promise<{ ok: true }> | { ok: true };
}

export class PhoneTaskError extends Error {
  readonly code: "run-control-not-configured" | "run-not-found" | "run-not-active" | "invalid-action" | "run-control-failed";
  constructor(code: PhoneTaskError["code"], message: string) {
    super(message);
    this.name = "PhoneTaskError";
    this.code = code;
  }
}

/** 通道层消费的桥面（结构化接口，通道不直接依赖实现）。 */
export interface PhoneTaskBridge {
  revision(): number;
  list(): PhoneTaskListView;
  /** 主人设备对活 run 的控制：落审计后转控制面；失败抛 PhoneTaskError。 */
  control(input: { sessionId: string; action: PhoneTaskControlAction; deviceId: string }): Promise<{ ok: true }>;
  subscribe(listener: () => void): () => void;
}

export interface PhoneTasksOptions {
  /** 在飞 run 的会话枚举（装配侧知道活会话；缺省只从目标账本的会话足迹取）。 */
  listSessionIds?: () => string[];
  /** 活控制事实（pauseRequested 等）：注入后 run 视图区分 pausing。 */
  controlFacts?: (sessionId: string) => { active: boolean; pauseRequested?: boolean } | undefined;
  /** 未决中断计数（注入 hub 的 pendingDetails 时给真数；缺省 0）。 */
  pendingInterrupts?: (sessionId: string) => number;
  /** 活 run 控制面；缺省不装配——control 响亮回 501 口径错误码。 */
  control?: PhoneRunControl;
  /** 时钟注入（测试用）；缺省 Date.now。 */
  now?: () => number;
}

/** 与长程面相关的事件类型集（revision bump 的订阅过滤）。 */
const TASK_EVENT_TYPES: ReadonlySet<string> = new Set([
  EventTypes.TurnStart,
  EventTypes.TurnEnd,
  EventTypes.LoopStep,
  EventTypes.LoopPaused,
  EventTypes.LoopResumed,
  EventTypes.LoopFinished,
  EventTypes.GoalDeclared,
  EventTypes.GoalStep,
  EventTypes.GoalCheckpoint,
  EventTypes.GoalClosed,
  EventTypes.ProtocolInterrupt,
  EventTypes.ProtocolResume,
  EventTypes.PhoneAction,
  EventTypes.PhoneTaskControl,
]);

export class PhoneTasks implements PhoneTaskBridge {
  private readonly log: EventLog;
  private readonly goals: GoalBook;
  private readonly options: PhoneTasksOptions;
  private readonly revisions = new PhoneRevision();
  private readonly unsubscribeLog: () => void;

  constructor(log: EventLog, goals: GoalBook, options: PhoneTasksOptions = {}) {
    this.log = log;
    this.goals = goals;
    this.options = options;
    this.unsubscribeLog = log.subscribe((event: SessionEvent) => {
      if (!TASK_EVENT_TYPES.has(event.type)) return;
      this.revisions.bump();
    });
  }

  revision(): number {
    return this.revisions.revision();
  }

  subscribe(listener: () => void): () => void {
    return this.revisions.subscribe(listener);
  }

  dispose(): void {
    this.revisions.dispose(this.unsubscribeLog); /* D150 */
  }

  private goalView(goal: GoalRecord): PhoneGoalView {
    const done = goal.steps.filter((step) => step.status === "done").length;
    const failed = goal.steps.filter((step) => step.status === "failed").length;
    const firstOpen = goal.steps.find((step) => step.status !== "done" && step.status !== "failed");
    const continuation: PhoneGoalView["continuation"] = {};
    const lastSession = goal.sessionIds[goal.sessionIds.length - 1];
    if (lastSession) continuation.sessionId = lastSession;
    const lastCheckpoint = goal.checkpointIds[goal.checkpointIds.length - 1];
    if (lastCheckpoint) continuation.checkpointId = lastCheckpoint;
    if (firstOpen) continuation.stepId = firstOpen.id;
    return {
      id: goal.id,
      title: goal.title,
      status: goal.status,
      progress: { done, total: goal.steps.length, failed },
      steps: goal.steps.map((step) => ({
        id: step.id,
        title: step.title,
        status: step.status,
        ...(step.checkpointId ? { checkpointId: step.checkpointId } : {}),
      })),
      ...(objectKeyCount(continuation) > 0 ? { continuation } : {}),
      createdAt: goal.createdAt,
      ...(goal.closedAt !== undefined ? { closedAt: goal.closedAt } : {}),
      ...(goal.closeSummary !== undefined ? { closeSummary: goal.closeSummary } : {}),
    };
  }

  private runView(sessionId: string, now: number): PhoneRunView | undefined {
    let events;
    try {
      events = this.log.readSession(sessionId);
    } catch {
      return undefined;
    }
    if (events.length === 0) return undefined;
    const facts = foldRunFacts(events);
    if (!facts.hasTurn) return undefined;
    const factsControl = this.options.controlFacts?.(sessionId);
    let status: PhoneRunView["status"];
    if (facts.finished) status = "finished";
    else if (facts.openPausedAt !== undefined) status = "paused";
    else if (factsControl?.pauseRequested) status = "pausing";
    else status = "running";
    const pausedMs =
      facts.pausedMsClosed + (facts.openPausedAt !== undefined ? Math.max(0, now - facts.openPausedAt) : 0);
    const elapsedMs =
      facts.turnStartAt !== undefined
        ? Math.max(0, (facts.finished ? facts.finished.at : now) - facts.turnStartAt - pausedMs)
        : 0;
    return {
      sessionId,
      status,
      ...(facts.finished?.status ? { runStatus: facts.finished.status } : {}),
      ...(facts.finished?.summary ? { summary: facts.finished.summary } : {}),
      ...(facts.turnStartAt !== undefined ? { startedAt: facts.turnStartAt } : {}),
      elapsedMs,
      pausedMs,
      pendingInterrupts: this.options.pendingInterrupts?.(sessionId) ?? 0,
      ...(facts.lastEvent ? { lastEventAt: facts.lastEvent.at } : {}),
      ...(facts.finished?.checkpointIds ? { checkpointIds: facts.finished.checkpointIds } : {}),
    };
  }

  list(): PhoneTaskListView {
    const now = this.options.now?.() ?? Date.now();
    const goals = this.goals.list().map((goal) => this.goalView(goal));
    const sessionIds = new Set<string>();
    if (this.options.listSessionIds) {
      for (const id of this.options.listSessionIds()) sessionIds.add(id);
    }
    for (const goal of this.goals.list()) {
      for (const id of goal.sessionIds) sessionIds.add(id);
    }
    const runs: PhoneRunView[] = [];
    for (const sessionId of sessionIds) {
      const view = this.runView(sessionId, now);
      if (view) runs.push(view);
    }
    // 在飞在前（startedAt 升序），终局随后（同 B4 列表的呈现纪律）。
    runs.sort((a, b) => {
      const rank = (view: PhoneRunView) => (view.status === "finished" || view.status === "idle" ? 1 : 0);
      return rank(a) - rank(b) || (a.startedAt ?? 0) - (b.startedAt ?? 0);
    });
    return { goals, runs };
  }

  async control(input: { sessionId: string; action: PhoneTaskControlAction; deviceId: string }): Promise<{ ok: true }> {
    if (!(PHONE_TASK_CONTROL_ACTIONS as readonly string[]).includes(input.action)) {
      throw new PhoneTaskError("invalid-action", `unknown task control action ${String(input.action)}`);
    }
    const control = this.options.control;
    if (!control) {
      throw new PhoneTaskError(
        "run-control-not-configured",
        "this runtime has no live run control assembled; task control cannot take effect",
      );
    }
    const view = this.runView(input.sessionId, this.options.now?.() ?? Date.now());
    if (!view) {
      throw new PhoneTaskError("run-not-found", `no run found for session ${input.sessionId}`);
    }
    if (view.status === "finished" || view.status === "idle") {
      throw new PhoneTaskError("run-not-active", `run for session ${input.sessionId} is already ${view.status}`);
    }
    if (input.action === "resume" && view.status !== "paused" && view.status !== "pausing") {
      throw new PhoneTaskError("run-not-active", `run for session ${input.sessionId} is not paused`);
    }
    if (input.action === "pause" && view.status === "paused") {
      throw new PhoneTaskError("run-not-active", `run for session ${input.sessionId} is already paused`);
    }
    try {
      await control.control({ sessionId: input.sessionId, action: input.action });
    } catch (cause) {
      // 桥统一映射（合并批 Fable P2-1）：适配抛 PhoneTaskError
      // 原样透传；抛带已知 code 的同形错误转成 PhoneTaskError；
      // 其余失败收进 run-control-failed——不许漏到通道层兜底成
      // 500，错码词汇表必须封闭。
      if (cause instanceof PhoneTaskError) throw cause;
      const code = (cause as { code?: unknown } | null)?.code;
      if (code === "run-not-found" || code === "run-not-active" || code === "run-control-not-configured") {
        throw new PhoneTaskError(code, errorMessage(cause)); /* D184 */
      }
      throw new PhoneTaskError(
        "run-control-failed",
        `run control ${input.action} for session ${input.sessionId} failed: ${errorMessage(cause)}`, /* D184 */
      );
    }
    this.log.append(input.sessionId, EventTypes.PhoneTaskControl, {
      action: input.action,
      deviceId: input.deviceId,
    });
    return { ok: true };
  }
}
