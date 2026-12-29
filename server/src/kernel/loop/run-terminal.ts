// run 终态原因码（T-84 第二波批二冻结，W2-02 与 W2-17 共用一份
// schema；docs/protocol.md §15 成文）：loop/finished 恒带 reasonCode，
// 消费方（回放/成本台/执行舱）据码区分终局成因，不许读 summary 人
// 话猜。纪律：
// - 只增不改：新成因加新码，既有码不改名不改义。
// - 单向不变量：budget-circuit-break 只由框架熔断产生；泛 failed
//   只由非熔断故障产生（引擎/工具异常——哪怕该 run 预算已激活，
//   真故障就是真故障，不许为了「整齐」篡改成因）。
import type { LoopCapKind, LoopRunStatus, RunReasonCode } from "./types.js";

/**
 * 由终局状态（＋触发的顶）派生原因码。refused 的两个成因（准入/
 * 罢工）与 budget 两码不在此派生——它们在 finish 调用点显式传码；
 * 此处 refused 的回落值 refused-admission 只是防御缺省，正常路径
 * 不应命中（两处 refused 调用点都已显式传码，见 agent-loop）。
 */
export function reasonCodeForStatus(status: LoopRunStatus, cap?: LoopCapKind): RunReasonCode {
  switch (status) {
    case "completed":
      return "completed";
    case "capped":
      switch (cap) {
        case "calls":
          return "cap-calls";
        case "time":
          return "cap-time";
        case "steps":
          return "cap-steps";
        case "money":
        default:
          return "cap-money";
      }
    case "stalled":
      return "stalled";
    case "cancelled":
      return "cancelled";
    case "refused":
      return "refused-admission";
    case "failed":
    default:
      return "failed";
  }
}
