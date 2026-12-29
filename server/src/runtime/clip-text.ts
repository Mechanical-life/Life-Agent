// clip-text 共享叶（D122 去重）：超帽截断加省略号原在 tools/
// peer-fetch clipText、tools/mcp short106、access/http truncate
// 三处各一份逐字同体副本，仅 short106 带默认帽 64。现收口本叶
// 单本体，帽为必填参（同 D114 clean-audit-text 口径），mcp 留
// 一行原名绑定钉死默认帽 64，另两面改名 import 回原名，调用点/
// 导出面零改（原定义均未导出）。口径逐字保留不借去重收紧：按
// UTF-16 length/slice 计、slice 可劈代理对、max 为负/NaN/小数
// 时 slice 原样语义、不 trim 不清洗。异形不并：clean-audit-text
// （String 化+控制符清洗+trim 后截断）、toolCleanLine85（清洗+
// 空白折叠）、toolCleanLine（多剥 C1/bidi+截断回退孤高代理）、
// phone-clean-text（非字符串回 undefined、按码点截断无省略号）。
// 零 import、不进 runtime/index 公共面（同 D114/D121 口径）。

export function clipText(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}
