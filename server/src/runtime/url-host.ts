// url-host 共享叶（D140 去重）：URL 主机名提取 safeHost 原在
// access/http（导出，解析失败回 "(invalid-url)"）与 runtime/
// scorecard（私有，解析失败回 null）各一份，体逐字同
// `try { return new URL(url).host; } catch { … }`，仅回退值异。
// 现收口本叶单本体 urlHostOrNull（失败回 null）：http 原名
// 导出包装以 ?? "(invalid-url)" 保原回退（host 为空串时 ??
// 不触发，空串原样，与原体全等），scorecard 原名 alias
// import，调用点零改、两面导出面零改。口径逐字保留：WHATWG
// URL 解析的 .host（含显式端口、IDN punycode、IPv6 方括号、
// 大小写归一），不修剪不补协议，file:/data: 等无 host 形回
// 空串，解析失败回 null。异形不并：kernel/egress
// normalizeEgressHost（hostname+尾点+空 host 回退）、tools/
// aux-platforms hostOf（补协议/协议与凭据校验/hostname）、
// tools/mcp-run hostOf（委托 egress、回退 "invalid"）、access/
// provider-logo originOf（origin+回环拒绝）、skills/teach
// originOf（正则形）。零 import、不进 runtime/index 公共面
// （内部接缝，同 D123 day-key 口径）。

export function urlHostOrNull(url: string): string | null {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
}
