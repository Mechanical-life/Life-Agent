// 不可见字符剥除叶（D135）：同一 strip 本体原在两处逐字同体
// 私有副本——tools/aux-fetch stripAux98、tools/builtins
// strip96（签名/体逐字全等）；tools/personal strip95 首段
// 亦同一正则，后接一段 C0 控制符剥除（异形第二段保留原面，
// 改为组合本叶）。现收口本叶单本体，两面改名 import 回原名、
// personal 以原名 strip95 组合，调用点/导出面零改。口径逐字
// 保留不借去重收紧：只剥零宽/方向标记（U+200B–U+200F）、
// bidi 嵌入与隔离符（U+202A–U+202E、U+2066–U+2069）、
// word joiner 等（U+2060–U+2064）、BOM（U+FEFF）、阿拉伯
// 字母标记（U+061C），整串删除不换空格、不 trim、不 NFKC；
// C0/C1 控制符、软连字符、普通空白一律留存（各调用面自行
// 后处理）。异形不并：personal visible78（多剥控制符+trim）、
// media strip104（缺 U+061C 且带引号剥除）、choice
// INVISIBLE77 / chain-limits / team-dispatch 等各异字符集。
// 零 import、不进 runtime/index 公共面（同 D114/D122/D134
// 口径）。

/** Strip zero-width/bidi/BOM invisibles; everything else verbatim. */
export function stripInvisibleText(v: string): string {
  return v.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u2066-\u2069\u061c]/g, "");
}
