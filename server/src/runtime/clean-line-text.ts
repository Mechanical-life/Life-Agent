// 单行清洗叶（D134）：同一 cleanLine 本体原在四处逐字同体——
// tools/aux-fetch cleanAuxLine82（导出，aux-search/aux-social
// 共用）、tools/github-pr cleanGhLine81、tools/shop
// cleanShopText81、tools/trend-hot cleanTrendText80（后三私有，
// 签名/体逐字全等）。现收口本叶单本体，四面改名 import 回原名
// （aux-fetch 原名再导出），调用点/导出面零改。口径逐字保留不
// 借去重收紧：非字符串回 ""（不 String() 强转）；C0 控制符/
// DEL/bidi 嵌入与隔离符逐字换单空格（非 + 串），再 \s+ 折叠、
// trim、按 UTF-16 slice(0, cap) 截断（可劈代理对、cap 负/NaN/
// 小数走 slice 原样语义）。异形不并：cleanAuxLine83(OrNull)
// （+ 串、空回 null、孤高代理回退）、clean-audit-text（String
// 化、控制符串、超帽省略号）、toolCleanLine/toolCleanLine85
// （多剥 C1/零宽等）、phone-clean-text（非串回 undefined、按
// 码点截断）。D192 起仅 import collapse-whitespace 叶、不进 runtime/index 公共面（同
// D114/D122/D133 口径）。
import { collapseWhitespace } from "./collapse-whitespace.js"; /* D192 */

/** One-line, control/bidi-free, capped text; non-strings become "". */
export function cleanLineText(v: unknown, cap: number): string {
  return typeof v === "string"
    ? collapseWhitespace(v.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ")) /* D192 */.trim().slice(0, cap)
    : "";
}
