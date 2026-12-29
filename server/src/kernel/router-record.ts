// Router 裁决记录 + 失败诊断形状叶（D28 分层解耦）：原 failure-
// diagnosis.ts 的 Failure* 五型与 router.ts 的 RouterDecision/
// RouterRecord/RouterJudgeTrail 逐字迁入本叶，断 failure-
// diagnosis↔router 类型环（router 运行时 import diagnoseFailure、
// failure-diagnosis 只为 Pick<RouterRecord> 反向 type import）。
// 纪律随迁不改一字：诊断形状 docs §22 冻结只增不改；记录非失败
// 形状恒缺省 diagnosis/judge；判噪 drop 不挂 diagnosis。两原文件
// re-export 原名，存量消费者（kernel/index、protocol faces/
// briefing/faces-views）零改。本叶只 type import RunReasonCode。

import type { RunReasonCode } from "./loop/types.js";

/* ---------------- shapes (docs §22 冻结，只增不改) ---------------- */

export type FailureCategory =
  | "environment"
  | "credential"
  | "quota"
  | "target-unreachable"
  | "internal"
  | "unknown";

export type FailureDiagnosisCode =
  | "daily-trigger-limit"
  | "automation-disabled"
  | "budget-circuit-break"
  | "budget-quote-required"
  | "run-cap-money"
  | "provider-quota-suspect"
  | "credential-suspect"
  | "watch-target-auth"
  | "watch-target-http"
  | "watch-target-unreachable"
  | "provider-unreachable-suspect"
  | "watch-target-missing"
  | "watch-probe-unavailable"
  | "watch-target-too-large"
  | "watch-probe-error"
  | "runtime-interrupted"
  | "local-environment-suspect"
  | "run-cap"
  | "run-stalled"
  | "plan-deviation"
  | "preapproval-unconfirmed"
  | "governance-refused"
  | "run-cancelled"
  | "unknown";

export type FailureRepairAction = "rerun-original" | "rerun-current" | "enable-automation";

export type FailureEvidence =
  | { kind: "record"; recordId: string }
  | { kind: "reason-code"; code: string }
  | { kind: "text-pattern"; patternId: string; excerpt: string }
  | { kind: "job"; jobId: string }
  | { kind: "order"; orderId: string }
  | { kind: "event"; eventId: string }
  | { kind: "quota"; automationId: string; used: number; limit: number }
  | { kind: "automation-state"; automationId: string; enabled: boolean; definitionVersion: number }
  | { kind: "watch-stats"; automationId: string; polls: number; errors: number; consecutiveErrors: number };

export interface FailureDiagnosis {
  /** 诊断 schema 版本（词表/规则升级只增本号，旧记录不回溯）。 */
  v: 1;
  category: FailureCategory;
  code: FailureDiagnosisCode;
  evidence: FailureEvidence[];
  /** 一键修复清单（按 code 定）：可为空——已诊断但无一键可修，
   * 与「无诊断」（本字段整体缺省）严格区分。 */
  repairs: FailureRepairAction[];
}

/* ---------------- records ---------------- */

export type RouterDecision =
  | "dispatched"
  | "dropped"
  | "awaiting-approval"
  | "reported"
  | "silent"
  | "failed";

export interface RouterRecord {
  id: string;
  at: number;
  origin: "schedule" | "event" | "channel" | "watch";
  automationId?: string;
  botId?: string;
  userId?: string;
  decision: RouterDecision;
  reason: string;
  orderId?: string;
  jobId?: string;
  eventIds?: string[];
  /**
   * 触发当时所用定义的版本（T-84 批二十二，FM-13 版本锚）：
   * 分派路径在自动化在手处打版；无自动化在手的记录（如预过滤
   * 丢弃）不打。重跑绑「原始版本」按它回名册快照取定义；缺失
   * 即如实报 version-unavailable，不许拿现行定义冒充。
   */
  definitionVersion?: number;
  /**
   * Worker 终态原因码（T-84 第二波批九，W2-09）：只在 settle
   * 的 worker 结果失败分支落（作业状态失败分支无结果、不
   * 落），与 loop/finished 的 reasonCode 同值同源（补传点在
   * 装配 routerDispatch）。诊断证据与 W2-17 回放对位都读它，
   * 不必回查会话事件。
   */
  reasonCode?: RunReasonCode;
  /**
   * 失败自诊断（T-84 第二波批九，W2-09 / P-肢24）：落账时由
   * record() 中央计算（纯函数 failure-diagnosis.ts），只挂
   * failed 与两类失败型 dropped（quota:/watch-probe-error:）
   * 记录；非失败记录恒缺省——旧记录与新记录的非失败形状逐字
   * 不变。形状与纪律见 docs §22。
   */
  diagnosis?: FailureDiagnosis;
  /**
   * 判噪留痕（T-84 第二波批二十九，W2-29）：只在判噪层实际
   * 介入过的记录上出现（判噪 drop 的 dropped 记录、判过后仍
   * 分派的 dispatched/awaiting 记录）；未注入判官/未设 goal/
   * schedule 路的记录恒缺省，旧形状不变。诊断适用门不因此
   * 扩大：判噪 drop 不是失败、恒不挂 diagnosis。形状与口径
   * 见 docs/protocol.md §42。
   */
  judge?: RouterJudgeTrail;
}

/**
 * 一次判噪的留痕（W2-29）：layer 区分确定性格式层与目标判官
 * 层；goal 是判词所依据的目标摘要（截 200 字符——完整当时
 * 目标经 definitionVersion 回定义版本快照取）；degraded 标记
 * 判官降级（watch 面 fail-open 照常分派时为 true）；verdicts
 * 是本记录所承载的逐条判词。
 */
export interface RouterJudgeTrail {
  layer: "goal" | "format";
  goal?: string;
  degraded?: boolean;
  verdicts: { ref: string; relevant: boolean; reason: string }[];
}
