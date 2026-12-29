// 限额接力派发面（T-84 第二波批二十八，W2-28；设计正本
// goals/agent/hidden_files/t84-wave2-batch28-quota-relay-design-
// 2026-11-19.md §五/§六；protocol §41）。协议层只持接口与纯判
// 定：名单现读、目标可用性预检由装配侧（server-main）实现注入；
// 未注入 ⇒ 接力整段不存在，run 收尾与未接线逐字一致。
import type { ActorRef } from "../kernel/events.js";
import type { RelayWallSignal } from "../kernel/loop/relay.js";

/** 接力拒绝原因（冻结集，protocol §41）：只增不改义。 */
export type RelayRefusalReason =
  | "hosted"
  | "cred-pinned"
  | "mode-run"
  | "no-checkpoint"
  | "depth-exceeded"
  | "no-approved-target"
  | "target-unavailable"
  | "session-busy";

/** 装配侧接力派发面（协议层咨询口）。 */
export interface RelayDispatcher {
  /**
   * 现读该 bot 的接力名单（档案 relay.targets 原文序）；未配置
   * （档案无此 bot/名单缺省/为空）回空数组——空名单＝接力未配
   * 置，协议层零事件零派发。
   */
  targetsFor(botId: string | undefined): string[];
  /**
   * 目标可用性预检：vendor 在册等装配级事实。false ⇒ 该目标跳
   * 过试下一条；模型级可用性不在此预判（由续跑自身响亮暴露）。
   */
  targetAvailable(targetModelKey: string): boolean;
  /**
   * 工具分类（变更日志构建器注入面）：装配侧以工具注册表
   * riskClass 经 planEffectOf 供给；未知工具保守归 "effect"
   * （不许把没见过的工具写进「已读」段）。
   */
  classifyTool(tool: string): "read" | "effect";
}

/** 派发判定入参（协议层从 run 收尾现场组装）。 */
export interface RelayEvaluationInput {
  /** 档案名单（targetsFor 原文，未过滤）。 */
  targets: readonly string[];
  /** 原 run 的模型键（过滤同模型目标用）。 */
  fromModelKey: string;
  hosted: boolean;
  credPinned: boolean;
  modeRun: boolean;
  /** 跨度内 ≥1 条 assistant 消息（relayResumable）。 */
  resumable: boolean;
  /** 本 run 本身即接力续跑（wasRelayDispatched）。 */
  depthUsed: boolean;
  /** 会话当前已有在飞 run（续跑派发会撞 run-active）。 */
  sessionBusy: boolean;
  /** 目标可用性预检（targetAvailable 的注入形态，便于纯测）。 */
  targetAvailable: (targetModelKey: string) => boolean;
}

export type RelayEvaluation =
  | { kind: "not-configured" }
  | { kind: "refused"; reason: RelayRefusalReason }
  | { kind: "dispatch"; targetModelKey: string };

/**
 * 派发判定（纯函数，判定序冻结——设计 §五/§六）：
 * 未配置（名单空）→ hosted → cred-pinned → mode-run →
 * no-checkpoint → depth-exceeded → 名单过滤（剔同模型后为空＝
 * no-approved-target）→ 逐目标预检（全败＝target-unavailable）
 * → session-busy → dispatch（首个可用目标）。
 * session-busy 置于目标选定之后：忙不是目标的问题，结论事件里
 * 仍带选中的目标口径由调用方自理（本函数只回 reason）。
 */
export function evaluateRelay(input: RelayEvaluationInput): RelayEvaluation {
  if (!input.targets.length) return { kind: "not-configured" };
  if (input.hosted) return { kind: "refused", reason: "hosted" };
  if (input.credPinned) return { kind: "refused", reason: "cred-pinned" };
  if (input.modeRun) return { kind: "refused", reason: "mode-run" };
  if (!input.resumable) return { kind: "refused", reason: "no-checkpoint" };
  if (input.depthUsed) return { kind: "refused", reason: "depth-exceeded" };
  const candidates = input.targets.filter((target) => target !== input.fromModelKey);
  if (!candidates.length) return { kind: "refused", reason: "no-approved-target" };
  const target = candidates.find((candidate) => input.targetAvailable(candidate));
  if (!target) return { kind: "refused", reason: "target-unavailable" };
  if (input.sessionBusy) return { kind: "refused", reason: "session-busy" };
  return { kind: "dispatch", targetModelKey: target };
}

/** 派发咨询上下文（协议层传给装配无关的纯判定之前组装）。 */
export interface RelayRunContext {
  sessionId: string;
  actor: ActorRef;
  signal: RelayWallSignal;
}
