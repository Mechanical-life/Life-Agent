// 轨迹清单与任务类型分类（批 12）：把已封存轨迹按内容签名盘点成
// 任务类型分布，供一期总验收判据核对「轨迹攒够没有、类型全不全」。
// 分类口径：据轨迹内容签名判定、非声明自报——只看轨迹行里真实发生
// 过的事件类型与工具名（回滚事件、步数、工具调用数、写类工具），
// header/声明里写了什么一律不算数，防止自报注水。多重命中：一台
// 轨迹可同时命中多个签名类（长程的编码任务完全可能中途回滚过），
// byType 按多重计数；general 是兜底类，只在零签名时出现，不与
// 签名类并列。

import { EventTypes } from "../kernel/events.js";
import type { TrajectoryEventLine, TrajectoryStore } from "./trajectory.js";

export type TrajectoryTaskType =
  | "long-horizon"
  | "tool-intensive"
  | "failure-rollback"
  | "coding"
  | "general";

/** 全部任务类型（分类返回序与 uncovered 序的单一口径）。 */
export const TRAJECTORY_TASK_TYPES: readonly TrajectoryTaskType[] = [
  "long-horizon",
  "tool-intensive",
  "failure-rollback",
  "coding",
  "general",
];

/** 长程签名门槛：loop/step 事件达到此数才算长程。 */
export const LONG_HORIZON_MIN_STEPS = 12;

/** 工具密集签名门槛：tool/invoke 事件达到此数才算工具密集。 */
export const TOOL_INTENSIVE_MIN_INVOKES = 8;

/** 编码签名工具：写类工具（与 src/tools/builtins.ts 的 file_write/file_edit 对齐）。 */
export const CODING_TOOL_NAMES: ReadonlySet<string> = new Set(["file_write", "file_edit"]);

/**
 * 单条轨迹分类（纯函数）：按内容签名判定、可多重命中，返回顺序
 * 按 TRAJECTORY_TASK_TYPES 序；零签名返回 ["general"] 兜底。
 * 签名：任一行 loop/rollback → failure-rollback；loop/step 计数
 * ≥ LONG_HORIZON_MIN_STEPS → long-horizon；tool/invoke 计数
 * ≥ TOOL_INTENSIVE_MIN_INVOKES → tool-intensive；任一 tool/invoke
 * 行的 data.tool ∈ CODING_TOOL_NAMES → coding。
 */
export function classifyTrajectory(
  lines: readonly TrajectoryEventLine[],
): TrajectoryTaskType[] {
  let hasRollback = false;
  let stepCount = 0;
  let invokeCount = 0;
  let hasCoding = false;
  for (const line of lines) {
    if (line.type === EventTypes.LoopRollback) hasRollback = true;
    if (line.type === EventTypes.LoopStep) stepCount++;
    if (line.type === EventTypes.ToolInvoke) {
      invokeCount++;
      // data 口径见工具管线：ToolInvoke 的 data 含 tool（工具名
      // 字符串）；形状不对（非对象/无 tool/非字符串）不算编码签名。
      const data: unknown = line.data;
      if (data !== null && typeof data === "object" && "tool" in data) {
        const tool = (data as { tool?: unknown }).tool;
        if (typeof tool === "string" && CODING_TOOL_NAMES.has(tool)) hasCoding = true;
      }
    }
  }
  const matched = new Set<TrajectoryTaskType>();
  if (stepCount >= LONG_HORIZON_MIN_STEPS) matched.add("long-horizon");
  if (invokeCount >= TOOL_INTENSIVE_MIN_INVOKES) matched.add("tool-intensive");
  if (hasRollback) matched.add("failure-rollback");
  if (hasCoding) matched.add("coding");
  if (matched.size === 0) return ["general"];
  return TRAJECTORY_TASK_TYPES.filter((type) => matched.has(type));
}

export interface TrajectoryInventory {
  total: number;
  byType: Record<TrajectoryTaskType, number>;
  uncoveredTypes: TrajectoryTaskType[];
  generalOnly: number;
}

/**
 * 盘点一个轨迹存储的全部已封存轨迹：逐条 read → classify，
 * byType 多重计数（一台多命中的轨迹在每个命中类各 +1）；
 * uncoveredTypes 为计数为 0 的类型（按 TRAJECTORY_TASK_TYPES 序）；
 * generalOnly 为只分到 general 的条数（零签名轨迹占比的观测口）。
 */
export function inventoryTrajectories(store: TrajectoryStore): TrajectoryInventory {
  const sealed = store.listSealed();
  const byType: Record<TrajectoryTaskType, number> = {
    "long-horizon": 0,
    "tool-intensive": 0,
    "failure-rollback": 0,
    coding: 0,
    general: 0,
  };
  let generalOnly = 0;
  for (const sessionId of sealed) {
    const trajectory = store.read(sessionId);
    if (trajectory === null) continue; // list 与 read 之间文件消失：跳过，不凭空计数
    const types = classifyTrajectory(trajectory.lines);
    for (const type of types) byType[type]++;
    if (types.length === 1 && types[0] === "general") generalOnly++;
  }
  const uncoveredTypes = TRAJECTORY_TASK_TYPES.filter((type) => byType[type] === 0);
  return { total: sealed.length, byType, uncoveredTypes, generalOnly };
}

/**
 * 一期总验收判据 ⑤ 的量化口径：轨迹 ≥200 条、≥5 类且含长程/
 * 工具密集/失败回滚。requiredTypes 是判据点名的必含类，实际核对
 * 比它更严（见 checkTrajectoryGate：五类全覆盖才算 typesOk）。
 */
export const PHASE1_TRAJECTORY_GATE = {
  minTotal: 200,
  requiredTypes: ["long-horizon", "tool-intensive", "failure-rollback"] as readonly TrajectoryTaskType[],
} as const;

/**
 * 判据 ⑤ 的量化核函数：totalOk 看总量是否达到 minTotal；typesOk
 * 看五类是否全覆盖（uncoveredTypes 为空——requiredTypes 已含在
 * 五类之内，全覆盖自动蕴含必含类达标，故不单列一档）；missingTypes
 * 即 uncoveredTypes，读报告的人直接知道还缺哪几类料。
 */
export function checkTrajectoryGate(inv: TrajectoryInventory): {
  ok: boolean;
  totalOk: boolean;
  typesOk: boolean;
  missingTypes: TrajectoryTaskType[];
} {
  const totalOk = inv.total >= PHASE1_TRAJECTORY_GATE.minTotal;
  const typesOk = inv.uncoveredTypes.length === 0;
  const missingTypes: TrajectoryTaskType[] = [...inv.uncoveredTypes];
  return { ok: totalOk && typesOk, totalOk, typesOk, missingTypes };
}
