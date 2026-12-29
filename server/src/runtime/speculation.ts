// 投机执行类别定义（T-31 F8，随 F6 策略层同批；缺省关）：
// 「投机任务」= 在结果出来前先并行试跑一遍低风险、可回滚的活，
// 成了把成果端给用户、败了当无事发生。**本批只落类别定义**：
// 启用与调度接线等分派运行时成熟后再议，治理旋钮
// speculativeExecution 两轨预置均为 "off"。
// 类别纪律（定义即口径，启用时照此执行、不许现场放宽）：
//   1. 动作集只含低风险可回滚动作：read 类天然可回滚；write 类
//      必须有快照/回滚路径才算可回滚；exec 与 external 永不入集
//      （不可回滚或外溢效应不可收回）；
//   2. 可见性：投机 run **只在成功时**产出用户可见事件；失败
//      （含超时、被取消）只入运行轨迹与迭代账本，不打扰用户、
//      不留半成品；
//   3. 投机不是绕审批：入集动作仍逐项过既有工具管线与审批，
//      类别只决定「何时可以先跑」与「结果何时可见」，不降安全档。

import type { RiskClass } from "../sandbox/policy.js";
import type { GovernancePolicy } from "./policy.js";

/** 投机类别的动作准入形状（工具管线按 RiskClass＋可回滚性判定）。 */
export interface SpeculativeActionShape {
  riskClass: RiskClass;
  /** 是否有快照/回滚路径（read 类不需要，天然无副作用）。 */
  reversible: boolean;
}

/** 类别定义常量（钉版：改集合＝改类别，须走裁定）。 */
export const SPECULATIVE_EXECUTION_CATEGORY = Object.freeze({
  id: "speculative-execution",
  /** 天然入集的风险类（只读，无副作用）。 */
  inherentlyEligibleRiskClasses: Object.freeze(["read"] as const),
  /** 条件入集：write 类须 reversible=true。 */
  conditionallyEligibleRiskClasses: Object.freeze(["write"] as const),
  /** 永不入集：exec（不可回滚）与 external（外溢不可收回）。 */
  neverEligibleRiskClasses: Object.freeze(["exec", "external"] as const),
  /** 可见性规则：成功才可见，失败只入轨迹与账本。 */
  visibility: Object.freeze({
    onSuccess: "user-visible",
    onFailure: "trajectory-and-ledger-only",
  } as const),
});

/** 动作是否属于投机类别（纯函数；类别关着时也照此判定形状）。 */
export function isSpeculativeActionEligible(action: SpeculativeActionShape): boolean {
  switch (action.riskClass) {
    case "read":
      return true;
    case "write":
      return action.reversible;
    default:
      return false;
  }
}

/** 类别是否启用：只看治理旋钮（缺省 off，两轨预置均 off）。 */
export function speculativeExecutionEnabled(policy: GovernancePolicy): boolean {
  return policy.speculativeExecution === "on";
}

export type SpeculativeEventVisibility =
  | "user-visible"
  | "trajectory-and-ledger-only"
  | "category-disabled";

/**
 * 一次投机 run 的结果该以什么可见性落地：类别没开 → 不是投机
 * run（调用方走常规路径）；开了 → 成功可见、失败只入轨迹账本。
 */
export function speculativeEventVisibility(
  policy: GovernancePolicy,
  outcome: "succeeded" | "failed",
): SpeculativeEventVisibility {
  if (!speculativeExecutionEnabled(policy)) return "category-disabled";
  return outcome === "succeeded" ? "user-visible" : "trajectory-and-ledger-only";
}
