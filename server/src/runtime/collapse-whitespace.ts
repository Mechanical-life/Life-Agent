// collapse-whitespace 共享叶（D192 去重）：空白串折叠单空格
// 的 replace 内联原在 stage 内十七面三十处各一份（runtime/
// clean-line-text 1、runtime/one-line-text 2、tools/aux-fetch
// 1、tools/peer-fetch 4、tools/personal 6、tools/aux-video 2、
// tools/rich-card 2、tools/goals 1、tools/types 2、kernel/loop/
// agent-loop 2、kernel/team-dispatch 1、kernel/goal-judge 1、
// protocol/marathon 1、skills/save-scan 1、skills/doc 1、
// analysis/chart 1、analysis/office 1；操作数皆字符串值表达
// 式且新旧两形都恰求值一次（局部/形参、属性读、String() 强
// 转、模板串、strip95/decodeSubtitleEntities 调用、先行
// replace/trim/toLowerCase 链、三目强转）。现收口本叶单本体，
// 十七面各加一条边到本零 import 叶，调用结构与十七面导出面
// 零改（clean-line-text/one-line-text 头注零 import 口径同批
// 更正为仅 import 本叶）。口径逐字保留不借去重收紧：JS 空白
// 全集（空格/制表/换行/回车/垂直制表/换页、NBSP、U+1680、
// U+2000-200A、U+2028/2029、U+202F、U+205F、U+3000、U+FEFF）
// 连续串折叠为一个 ASCII 空格，不 trim（首尾空白串各成一空
// 格）、空串回空串、零宽 U+200B 等非空白字符原样、不 NFKC。
// 异形不并：analysis/chart 可选链 spec.title?. 形（undefined
// 传播、非字符串操作数）、未入 stage 面同式内联三十八处，留
// 原面登记。零 import、不进 runtime/index 公共面（同 D191
// 口径）。

export function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ");
}
