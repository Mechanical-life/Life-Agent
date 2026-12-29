// 「可能已成功」失败码公共叶（D24 自 tools/pipeline.ts 逐字迁出）：
// UNKNOWN_FAILURE_CODES 是三态收尾的 unknown 分类口径，管线账本
// 收尾（markUnknown）与 trust 证据折叠/incident 反应必须同源判定，
// 故归 protocol 层共用；此前 trust 为此常量 runtime-import
// tools/pipeline，与 pipeline→trust 构成运行时环（全图 6 环枢纽边，
// 断后 6→2、运行时环只剩 sandbox 一对）。叶零 import；pipeline
// 仍 re-export 此名，导出面与 Set 单例身份不变，存量消费者零改。

/**
 * 「可能已成功」的失败码（T-84 批二，C-10 三态）：超时/断连类——
 * 请求可能已送达并生效，只是回执丢了。这类失败落 unknown，绝不
 * 当作普通失败，更不许自动重试。其余码一律视为执行器明确失败。
 */
export const UNKNOWN_FAILURE_CODES: ReadonlySet<string> = new Set([
  "timeout",
  "timed-out",
  "request-timeout",
  "network-timeout",
  "connection-lost",
  "connection-reset",
  "etimedout",
  "econnreset",
  // loopcont26: 执行器已跑完却回畸形结果（null/非串 text）——
  // 副作用可能已发生，账本落 unknown 只许探查/人工，不落 not-done。
  "malformed-result",
]);
