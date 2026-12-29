// 目标账本（批 12 · 段 A）：长程目标的声明/子步/检查点/结账全程记账。
// 语义：一个目标＝一条长程任务线（标题＋可选任务类型＋有序子步清单），
// 子步从 pending 经 active 到 done/failed 终局，过程可挂接检查点 id
// （回滚点进账本），终局以 completed/failed 结账并留摘要。
// 单一事实源纪律：账本状态不落独立字段文件——全部状态由事件日志折叠
// 推导（goal/declared、goal/step、goal/checkpoint、goal/closed 四类
// 事件），跨会话/跨重启可查、可重折叠；本类内存 Map 只是日志的投影。
// 落账会话口径：目标事件一律落系统会话（sessionId 缺省 "runtime"，
// 与 runtime.ts 的 RUNTIME_SESSION_ID 同值）——系统会话永不入轨迹，
// 与批 11 档位事件同口径；本文件不 import runtime.ts（防循环依赖），
// 故以缺省参数＋本注释钉死同值口径，装配侧如改系统会话 id 须同步改此缺省。
// 写侧纪律（对齐 iteration.ts）：全部变更方法先校验、后 append、再
// 重折叠，校验不过不产生任何落盘副作用（零副作用失败）；错误信息
// 写明 from→to（仿 FileIterationLedger 的 cannot move 句式）。

import type { EventLog } from "../kernel/event-log.js";
import { EventTypes, type SessionEvent } from "../kernel/events.js";

export type GoalStatus = "open" | "active" | "completed" | "failed";
export type GoalStepStatus = "pending" | "active" | "done" | "failed";

export interface GoalStepInput {
  id?: string;
  title: string;
  /**
   * 子目标自派（身体接续批，P-肢12）：本步拟派给的 agent
   * （botId 或注册名，与 delegate_to_agent 的 target 同口径）。
   * 只是计划元数据——真派发走 goal_dispatch_step、经与
   * delegate_to_agent 完全同源的调度器与发起门，不另立账。
   */
  assignee?: string;
  /** 派发时的任务正文（缺省用步骤标题）。 */
  task?: string;
}

export interface GoalStepRecord {
  id: string;
  title: string;
  status: GoalStepStatus;
  checkpointId?: string;
  note?: string;
  /** 自派计划元数据（见 GoalStepInput）；随 declared 事件折叠。 */
  assignee?: string;
  task?: string;
}

export interface GoalRecord {
  id: string;
  title: string;
  taskType?: string;
  status: GoalStatus;
  steps: GoalStepRecord[];
  sessionIds: string[];
  checkpointIds: string[];
  createdAt: number;
  closedAt?: number;
  closeSummary?: string;
}

/** setStep 允许的目标状态（pending 不是写侧可达状态，只由 declared 产生）。 */
type GoalStepWriteStatus = "active" | "done" | "failed";
/** close 允许的结账结果（与 GoalStatus 的终局两值同名同义）。 */
type GoalCloseOutcome = "completed" | "failed";

// —— 事件 data 形状（与 events.ts 批 12 注释一一对应，折叠与写入共用） ——

interface GoalDeclaredData {
  goalId: string;
  title: string;
  taskType?: string;
  sessionId?: string;
  steps: { id: string; title: string; assignee?: string; task?: string }[];
}

interface GoalStepData {
  goalId: string;
  stepId: string;
  status: GoalStepStatus;
  note?: string;
  checkpointId?: string;
  sessionId?: string;
}

interface GoalCheckpointData {
  goalId: string;
  checkpointId: string;
  stepId?: string;
}

interface GoalClosedData {
  goalId: string;
  outcome: GoalCloseOutcome;
  summary?: string;
}

const GOAL_EVENT_TYPES: ReadonlySet<string> = new Set([
  EventTypes.GoalDeclared,
  EventTypes.GoalStep,
  EventTypes.GoalCheckpoint,
  EventTypes.GoalClosed,
]);

/**
 * 子步状态迁移表（钉死）：pending→active、pending→failed、
 * active→done、active→failed；done/failed 为终局，其余迁移一律非法。
 */
const STEP_TRANSITIONS: Readonly<Record<GoalStepStatus, readonly GoalStepWriteStatus[]>> = {
  pending: ["active", "failed"],
  active: ["done", "failed"],
  done: [],
  failed: [],
};

const STEP_WRITE_STATUSES: ReadonlySet<string> = new Set(["active", "done", "failed"]);

/** 目标 id 自增序（模块级：同进程内跨 GoalBook 实例也不重复）。 */
let goalAutoSeq = 0;

function nextAutoGoalId(existing: ReadonlyMap<string, GoalRecord>): string {
  let candidate: string;
  do {
    goalAutoSeq += 1;
    candidate = `goal-${Date.now().toString(36)}-${goalAutoSeq}`;
  } while (existing.has(candidate));
  return candidate;
}

/** 去重保序并入：已在数组内则不动，不在则追加到尾部。 */
function pushUnique(list: string[], value: string): void {
  if (!list.includes(value)) list.push(value);
}

function cloneStep(step: GoalStepRecord): GoalStepRecord {
  const cloned: GoalStepRecord = { id: step.id, title: step.title, status: step.status };
  if (step.checkpointId !== undefined) cloned.checkpointId = step.checkpointId;
  if (step.note !== undefined) cloned.note = step.note;
  if (step.assignee !== undefined) cloned.assignee = step.assignee;
  if (step.task !== undefined) cloned.task = step.task;
  return cloned;
}

/** 深克隆：get/list 与变更方法的返回值一律克隆，防外部改内存状态。 */
function cloneGoal(goal: GoalRecord): GoalRecord {
  const cloned: GoalRecord = {
    id: goal.id,
    title: goal.title,
    status: goal.status,
    steps: goal.steps.map(cloneStep),
    sessionIds: [...goal.sessionIds],
    checkpointIds: [...goal.checkpointIds],
    createdAt: goal.createdAt,
  };
  if (goal.taskType !== undefined) cloned.taskType = goal.taskType;
  if (goal.closedAt !== undefined) cloned.closedAt = goal.closedAt;
  if (goal.closeSummary !== undefined) cloned.closeSummary = goal.closeSummary;
  return cloned;
}

function isClosed(goal: GoalRecord): boolean {
  return goal.status === "completed" || goal.status === "failed";
}

export class GoalBook {
  private readonly log: EventLog;
  private readonly sessionId: string;
  /** 日志折叠投影，键为目标 id；Map 保持声明插入序（list 的输出序）。 */
  private readonly goals = new Map<string, GoalRecord>();

  /**
   * 只存引用不查询：日志可能尚未 init()，构造期碰日志必抛错；状态由
   * sync() 或首个变更方法触发折叠后才建立。
   */
  constructor(log: EventLog, sessionId: string = "runtime") {
    this.log = log;
    this.sessionId = sessionId;
  }

  /**
   * 从日志全量重折叠（幂等，可反复调）：只折叠本账本会话内的四种
   * goal 事件（queryAudit 按会话过滤后按 type 过滤、seq 序折叠）。
   * 折叠规则（钉死）：
   * - declared 建目标（status=open、steps 全 pending、createdAt 取
   *   事件 envelope time、declared.sessionId 为 sessionIds 首元）；
   * - 任一 step/checkpoint 事件使未结账目标转 active；
   * - step 事件写子步状态/note/checkpointId，其 sessionId 并入目标
   *   sessionIds（去重保序），其 checkpointId 并入目标 checkpointIds；
   * - checkpoint 事件的 checkpointId 并入目标 checkpointIds，带
   *   stepId 时同时写该 step 的 checkpointId；
   * - closed 置 completed/failed＋closedAt（事件 time）＋closeSummary。
   * 引用未知目标/未知子步的事件在折叠期忽略（写侧已拦，不凭空造账）。
   */
  sync(): void {
    const events = this.log
      .queryAudit({ sessionId: this.sessionId })
      .filter((event) => GOAL_EVENT_TYPES.has(event.type))
      .sort((a, b) => a.seq - b.seq);
    this.goals.clear();
    for (const event of events) this.fold(event);
  }

  private fold(event: SessionEvent): void {
    switch (event.type) {
      case EventTypes.GoalDeclared: {
        const data = event.data as GoalDeclaredData | null;
        if (!data || typeof data.goalId !== "string" || !data.goalId) return;
        if (this.goals.has(data.goalId)) return; // 重复声明以首条为准（写侧已拦重复 id）
        /* loop79: one malformed declared event (null step, numeric
           title) crashed sync() and bricked the whole book; fold is
           a replay of possibly-legacy/corrupt logs, so it validates
           shapes and skips what it cannot honour. Duplicate step
           ids keep the first (setStep would be ambiguous). */
        if (typeof data.title !== "string" || !data.title.trim()) return;
        const seen79 = new Set<string>();
        const steps79: GoalStepRecord[] = [];
        for (const step of Array.isArray(data.steps) ? data.steps : []) {
          if (!step || typeof step !== "object") continue;
          if (typeof step.id !== "string" || !step.id || seen79.has(step.id)) continue;
          if (typeof step.title !== "string" || !step.title.trim()) continue;
          seen79.add(step.id);
          steps79.push({
            id: step.id,
            title: step.title,
            status: "pending" as GoalStepStatus,
            ...(typeof step.assignee === "string" && step.assignee ? { assignee: step.assignee } : {}),
            ...(typeof step.task === "string" && step.task ? { task: step.task } : {}),
          });
          if (steps79.length >= 1000) break;
        }
        const goal: GoalRecord = {
          id: data.goalId,
          title: data.title,
          status: "open",
          steps: steps79,
          sessionIds: [],
          checkpointIds: [],
          createdAt: event.time,
        };
        if (typeof data.taskType === "string" && data.taskType) goal.taskType = data.taskType;
        if (typeof data.sessionId === "string" && data.sessionId) pushUnique(goal.sessionIds, data.sessionId);
        this.goals.set(goal.id, goal);
        break;
      }
      case EventTypes.GoalStep: {
        const data = event.data as GoalStepData | null;
        if (!data || typeof data.goalId !== "string") return;
        const goal = this.goals.get(data.goalId);
        if (!goal || isClosed(goal)) return;
        const step = goal.steps.find((candidate) => candidate.id === data.stepId);
        if (!step) return;
        /* loop79: fold accepted illegal transitions (done->pending
           resurrecting a finished step) and bogus statuses. Replay
           honours the same transition table as the write side. */
        if (!STEP_WRITE_STATUSES.has(data.status)) return;
        if (!STEP_TRANSITIONS[step.status].includes(data.status as GoalStepWriteStatus)) return;
        step.status = data.status;
        if (typeof data.note === "string") step.note = data.note;
        if (typeof data.checkpointId === "string" && data.checkpointId) {
          step.checkpointId = data.checkpointId;
          pushUnique(goal.checkpointIds, data.checkpointId);
        }
        if (typeof data.sessionId === "string" && data.sessionId) pushUnique(goal.sessionIds, data.sessionId);
        if (goal.status === "open") goal.status = "active";
        break;
      }
      case EventTypes.GoalCheckpoint: {
        const data = event.data as GoalCheckpointData | null;
        if (!data || typeof data.goalId !== "string" || typeof data.checkpointId !== "string") return;
        const goal = this.goals.get(data.goalId);
        if (!goal || isClosed(goal)) return;
        if (!data.checkpointId) return;
        pushUnique(goal.checkpointIds, data.checkpointId);
        if (typeof data.stepId === "string" && data.stepId) {
          const step = goal.steps.find((candidate) => candidate.id === data.stepId);
          if (step) step.checkpointId = data.checkpointId;
        }
        if (goal.status === "open") goal.status = "active";
        break;
      }
      case EventTypes.GoalClosed: {
        const data = event.data as GoalClosedData | null;
        if (!data || typeof data.goalId !== "string") return;
        const goal = this.goals.get(data.goalId);
        if (!goal || isClosed(goal)) return;
        /* loop79: outcome "banana" became the goal status verbatim. */
        if (data.outcome !== "completed" && data.outcome !== "failed") return;
        goal.status = data.outcome;
        goal.closedAt = event.time;
        if (typeof data.summary === "string") goal.closeSummary = data.summary;
        break;
      }
    }
  }

  /** 取目标或抛错：错误信息写明 from→to（not-found 视为 from）。 */
  private requireGoal(goalId: string, context: string, to: string): GoalRecord {
    const goal = this.goals.get(goalId);
    if (!goal) {
      throw new Error(`GoalBook: cannot ${context} ${goalId}: not-found -> ${to} (no such goal)`);
    }
    return goal;
  }

  /** 折叠后取回并克隆（变更方法 append＋sync 后的统一出口）。 */
  private refolded(goalId: string): GoalRecord {
    const goal = this.goals.get(goalId);
    if (!goal) throw new Error(`GoalBook: internal error: goal "${goalId}" missing after refold`);
    return cloneGoal(goal);
  }

  // ---- 变更方法（先校验、后 append、再全量重折叠） ----

  declare(input: {
    id?: string;
    title: string;
    taskType?: string;
    sessionId?: string;
    steps?: readonly GoalStepInput[];
  }): GoalRecord {
    this.sync(); // 先同步最新折叠，重复 id 校验才对得上全量日志
    // 校验：标题非空、显式 id 非空且不重复、子步标题非空、子步 id 不重复。
    if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 10000) {
      throw new Error("GoalBook: cannot declare: title must be a non-empty string (up to 10000 chars)");
    }
    if (input.taskType !== undefined && (typeof input.taskType !== "string" || !input.taskType)) {
      throw new Error("GoalBook: cannot declare: taskType must be a non-empty string when present");
    }
    if (input.sessionId !== undefined && (typeof input.sessionId !== "string" || !input.sessionId)) {
      throw new Error("GoalBook: cannot declare: sessionId must be a non-empty string when present");
    }
    /* loop79: ids with spaces/control chars made goals unaddressable
       from the tool surface (which trims). */
    if (input.id !== undefined && (typeof input.id !== "string" || !input.id.trim()
      || /[\s\u0000-\u001f\u007f]/.test(input.id) || input.id.length > 128)) {
      throw new Error("GoalBook: cannot declare: id must be a short string without spaces when present");
    }
    const id = input.id ?? nextAutoGoalId(this.goals);
    const existing = this.goals.get(id);
    if (existing) {
      throw new Error(`GoalBook: cannot declare ${id}: ${existing.status} -> open (duplicate goal id)`);
    }
    const rawSteps = input.steps ?? [];
    if (!Array.isArray(rawSteps) || rawSteps.length > 1000) {
      throw new Error(`GoalBook: cannot declare ${id}: (none) -> open (steps must be an array of at most 1000)`);
    }
    // 子步 id 缺省按 s1、s2… 顺序生成（按清单位次，与显式 id 混排同序）。
    const steps: { id: string; title: string; assignee?: string; task?: string }[] = [];
    const seenStepIds = new Set<string>();
    rawSteps.forEach((raw, index) => {
      if (!raw || typeof raw.title !== "string" || !raw.title.trim()) {
        throw new Error(
          `GoalBook: cannot declare ${id}: (none) -> open (steps[${index}].title must be a non-empty string)`,
        );
      }
      if (raw.id !== undefined && (typeof raw.id !== "string" || !raw.id.trim()
        || /[\s\u0000-\u001f\u007f]/.test(raw.id) || raw.id.length > 128)) {
        throw new Error(
          `GoalBook: cannot declare ${id}: (none) -> open (steps[${index}].id must be a non-empty string when present)`,
        );
      }
      if (raw.assignee !== undefined && (typeof raw.assignee !== "string" || !raw.assignee.trim())) {
        throw new Error(
          `GoalBook: cannot declare ${id}: (none) -> open (steps[${index}].assignee must be a non-empty string when present)`,
        );
      }
      if (raw.task !== undefined && (typeof raw.task !== "string" || !raw.task.trim())) {
        throw new Error(
          `GoalBook: cannot declare ${id}: (none) -> open (steps[${index}].task must be a non-empty string when present)`,
        );
      }
      const stepId = raw.id ?? `s${index + 1}`;
      if (seenStepIds.has(stepId)) {
        throw new Error(
          `GoalBook: cannot declare ${id}: (none) -> open (duplicate step id "${stepId}")`,
        );
      }
      seenStepIds.add(stepId);
      steps.push({
        id: stepId,
        title: raw.title,
        ...(raw.assignee !== undefined ? { assignee: raw.assignee } : {}),
        ...(raw.task !== undefined ? { task: raw.task } : {}),
      });
    });
    const data: GoalDeclaredData = { goalId: id, title: input.title.trim(), steps };
    if (input.taskType !== undefined) data.taskType = input.taskType.trim();
    if (input.sessionId !== undefined) data.sessionId = input.sessionId;
    this.log.append(this.sessionId, EventTypes.GoalDeclared, data);
    // 最小形：append 后直接全量重折叠，不做增量优化（日志即事实源）。
    this.sync();
    return this.refolded(id);
  }

  setStep(
    goalId: string,
    stepId: string,
    status: GoalStepWriteStatus,
    opts?: { note?: string; checkpointId?: string; sessionId?: string },
  ): GoalRecord {
    this.sync();
    if (!STEP_WRITE_STATUSES.has(status)) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: (unknown) -> ${String(status)} (status must be "active", "done" or "failed")`,
      );
    }
    const found = this.goals.get(goalId);
    if (!found) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: not-found -> ${status} (no such goal)`,
      );
    }
    const goal: GoalRecord = found;
    if (isClosed(goal)) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: ${goal.status} -> ${status} (goal already closed)`,
      );
    }
    const step = goal.steps.find((candidate) => candidate.id === stepId);
    if (!step) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: not-found -> ${status} (no such step)`,
      );
    }
    if (!STEP_TRANSITIONS[step.status].includes(status)) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: ${step.status} -> ${status} (illegal transition)`,
      );
    }
    if (opts?.note !== undefined && typeof opts.note !== "string") {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: ${step.status} -> ${status} (note must be a string when present)`,
      );
    }
    if (opts?.checkpointId !== undefined && (typeof opts.checkpointId !== "string" || !opts.checkpointId)) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: ${step.status} -> ${status} (checkpointId must be a non-empty string when present)`,
      );
    }
    if (opts?.sessionId !== undefined && (typeof opts.sessionId !== "string" || !opts.sessionId)) {
      throw new Error(
        `GoalBook: cannot move ${goalId}/${stepId}: ${step.status} -> ${status} (sessionId must be a non-empty string when present)`,
      );
    }
    const data: GoalStepData = { goalId, stepId, status };
    if (opts?.note !== undefined) data.note = opts.note;
    if (opts?.checkpointId !== undefined) data.checkpointId = opts.checkpointId;
    if (opts?.sessionId !== undefined) data.sessionId = opts.sessionId;
    this.log.append(this.sessionId, EventTypes.GoalStep, data);
    this.sync();
    return this.refolded(goalId);
  }

  linkCheckpoint(goalId: string, checkpointId: string, stepId?: string): GoalRecord {
    this.sync();
    if (typeof checkpointId !== "string" || !checkpointId) {
      throw new Error(`GoalBook: cannot link checkpoint to ${goalId}: checkpointId must be a non-empty string`);
    }
    const goal = this.requireGoal(goalId, "link checkpoint to", "checkpoint");
    if (isClosed(goal)) {
      throw new Error(
        `GoalBook: cannot link checkpoint ${checkpointId} to ${goalId}: ${goal.status} -> checkpoint (goal already closed)`,
      );
    }
    if (stepId !== undefined && !goal.steps.some((candidate) => candidate.id === stepId)) {
      throw new Error(
        `GoalBook: cannot link checkpoint ${checkpointId} to ${goalId}/${stepId}: checkpoint -> not-found (no such step)`,
      );
    }
    const data: GoalCheckpointData = { goalId, checkpointId };
    if (stepId !== undefined) data.stepId = stepId;
    this.log.append(this.sessionId, EventTypes.GoalCheckpoint, data);
    this.sync();
    return this.refolded(goalId);
  }

  close(goalId: string, outcome: GoalCloseOutcome, summary?: string): GoalRecord {
    this.sync();
    if (outcome !== "completed" && outcome !== "failed") {
      throw new Error(
        `GoalBook: cannot close ${goalId}: (unknown) -> ${String(outcome)} (outcome must be "completed" or "failed")`,
      );
    }
    const goal = this.requireGoal(goalId, "close", outcome);
    // 仅 open/active 可结账：已结账（completed/failed）再 close 抛错。
    if (isClosed(goal)) {
      throw new Error(
        `GoalBook: cannot close ${goalId}: ${goal.status} -> ${outcome} (goal already closed)`,
      );
    }
    if (summary !== undefined && typeof summary !== "string") {
      throw new Error(
        `GoalBook: cannot close ${goalId}: ${goal.status} -> ${outcome} (summary must be a string when present)`,
      );
    }
    const data: GoalClosedData = { goalId, outcome };
    if (summary !== undefined) data.summary = summary;
    this.log.append(this.sessionId, EventTypes.GoalClosed, data);
    this.sync();
    return this.refolded(goalId);
  }

  // ---- 查询（读内存投影，返回深克隆） ----

  get(goalId: string): GoalRecord | null {
    const goal = this.goals.get(goalId);
    return goal ? cloneGoal(goal) : null;
  }

  list(filter?: { status?: GoalStatus; taskType?: string }): GoalRecord[] {
    const out: GoalRecord[] = [];
    for (const goal of this.goals.values()) {
      if (filter?.status !== undefined && goal.status !== filter.status) continue;
      if (filter?.taskType !== undefined && goal.taskType !== filter.taskType) continue;
      out.push(cloneGoal(goal));
    }
    return out;
  }
}
