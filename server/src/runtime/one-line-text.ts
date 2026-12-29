// 单行回显叶（D136）：同一 oneLine 本体原在两处逐字同体
// 私有副本——tools/team oneLine（ask_teammate 帧回显）、
// kernel/team-dispatch oneLine（名册/拒绝/结果帧回显），
// 签名 (s: unknown, max: number): string 与体逐字全等。现
// 收口本叶单本体，两面改名 import 回原名，调用点/导出面
// 零改。口径逐字保留不借去重收紧：null/undefined 回 ""、
// 其余 String() 强转（数字/布尔/对象 toString 照旧），
// \s+ 折叠单空格（JS \s 全集，含 NBSP/U+2028/U+3000/
// U+FEFF 等）、trim、按 UTF-16 slice(0, max) 截断（可劈
// 代理对；max 负/NaN/小数/±Infinity 走 slice 原样语义）；
// 不剥零宽/bidi/控制符（非 \s 者留存），不 NFKC。异形不
// 并：clean-line-text（非串回 ""、控制/bidi 换空格）、
// memory/distill oneLine（string 入参、无 ?? 强转）、
// kernel/goal-judge oneLine94（先剥控制符串）、intent/
// team-file/goals/capability55/plan 各异折叠集。D192 起仅
// import collapse-whitespace 叶、
// 不进 runtime/index 公共面（同 D134/D135 口径）。
import { collapseWhitespace } from "./collapse-whitespace.js"; /* D192 */

/** String-coerce, fold whitespace runs, trim, cap by UTF-16 slice. */
export function oneLineText(s: unknown, max: number): string {
  return collapseWhitespace(String(s ?? "")) /* D192 */.trim().slice(0, max);
}

/** D170 同体收口：控制符剥除单行清洗 cleanOneLineText 原在
 * kernel/goal-judge 以私有 oneLine94 (v, max) 一份（D136 登记
 * 异形留原面）、runtime/projects 以导出 cleanProjectName (raw)
 * 一份（帽钉 PROJECT_NAME_MAX_CHARS=80），两体管线逐字全等
 * （String(v ?? "") 强转、C0/DEL 控制符串换单空格、\s+ 折叠、
 * trim、UTF-16 slice(0, max) 截断可劈代理对，max 负/NaN/小数/
 * ±Infinity 走 slice 原样语义；不剥 bidi/零宽/C1，不 NFKC）。
 * goal-judge 改名 import 回 oneLine94、projects 留原名原签名
 * 包装委托，调用点与两面导出面零改。异形不并：本叶 oneLineText
 * 不剥控制符、clean-line-text 非串回 "" 且多剥 bidi、
 * clean-audit-text 不折叠内部空格且超帽加省略号、tools/
 * async-tool-tasks 多剥 bidi、tools/present-card 按码点截断、
 * goal-judge reason 内联形无 String 强转/无截断，留原面。 */
export function cleanOneLineText(v: unknown, max: number): string {
  return collapseWhitespace(String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ")) /* D192 */.trim().slice(0, max);
}
