// 审计/日志单行清洗叶（D114）：kernel/event-log cleanLogText 与
// plugins/manifest cleanPluginText 原各一份逐字同体副本（String
// 化、控制符串→单空格、trim、超帽 slice+…），仅默认帽异
// （160/120）。现收口本叶单本体，帽为必填参（同 D55 口径），
// 两面各留一行原名绑定钉死自家默认帽，调用点/导出面零改。
// 口径逐字保留不借去重收紧：内部空格不折叠、C1/bidi/零宽
// 留存、slice 可劈代理对、null/undefined 回空串、其余 String()
// 化原样（无 toString 对象抛错原样）。异形不并：tools/types
// toolCleanLine（多剥 C1/bidi、空白折叠、截断回退孤高代理）、
// toolCleanLine85（多剥 bidi、空白折叠）、phone-clean-text
// （非字符串回 undefined、按码点截断无省略号）。零 import、
// 不进 runtime/index 公共面（同 D75/D76/D109 口径）。

/** Single-line, length-capped rendering of untrusted text for reasons/audit. */
export function cleanAuditText(value: unknown, max: number): string {
  const s = String(value ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim();
  return s.length > max ? `${s.slice(0, max)}…` : s;
}
