// alias-canon 共享叶（D165 去重）：别名冲突规范化 canon 原在
// tools/goals alias94 与 tools/types toolAliasFolded 各一份内联
// 逐字同体——字符串 trim、余 JSON.stringify(v) ?? ""。现收口
// 本叶 aliasCanonTrimmed，两面 import 后作 canon: 委托，调用
// 点与导出面零改（原 canon 均内联未导出）。口径逐字保留不借
// 去重收紧：字符串只 trim（不 NFKC、不折叠内空白）；非字符串
// 走 JSON.stringify 原样（undefined/function/Symbol 回
// undefined 再 ?? ""，BigInt/循环引用抛错原样，toJSON 照常咨
// 询；数字/布尔/null 带 JSON 形 "1"/"true"/"null"，与字符串
// "1" trim 后同值——冲突判定同原义）。异形不并：tools/aux-fetch
// auxAlias98 NFKC+数/布 String 形、tools/builtins present97
// 字符串不 trim 形、tools/output-tools alias93 默认纯 JSON 形、
// tools/tasks alias92 JSON.stringify 无 ?? 形、tools/types
// toolAliasChecked 缺省纯 JSON 形，留原面登记。零 import、不进
// tools/index 公共面（内部接缝，同 D78 credential-field 口径）。

/** Alias-conflict canon: trimmed string, else JSON text or "". */
export function aliasCanonTrimmed(v: unknown): string {
  return typeof v === "string" ? v.trim() : JSON.stringify(v) ?? "";
}
