// strip-trailing-slashes 共享叶（D191 去重）：尾部斜杠串剥除原在
// stage 内十二面十九处各一份内联 `EXPR.replace(/\/+$/, "")`
// （runtime/social-research 1、runtime/connector 1、runtime/relay
// 1、server-main 7、tools/tool-probe 1、tools/github-pr 1、
// tools/shop 1、tools/trend-hot 1、tools/download-link 1、
// browser/remote 2、access/connect 1、protocol/server 1
// （raw.baseUrl.trim() 链）；操作数皆字符串值表达式且新旧两形
// 都恰求值一次（局部/形参、属性读、??/|| 回退、String() 强转、
// .trim() 链、resolveSitesBaseUrl(env) 调用）。现收口本叶单
// 本体，十二面各加一条边到本零 import 叶，调用结构与十二面
// 导出面零改。口径逐字保留不借去重收紧：只剥尾部 ASCII "/"
// 连续串，不 trim、不护 scheme（"https://" -> "https:"）、
// 全斜杠/空串 -> ""、首部与内部斜杠原样、尾部空白使斜杠非
// 尾部而不剥。异形不并：单斜杠 replace(/\/$/, "") 形（只剥
// 一根，语义异）、未入 stage 面同式内联三十四处，留原面登记。
// 零 import、不进 runtime/index 公共面（同 D114/D121 口径）。

export function stripTrailingSlashes(value: string): string {
  return value.replace(/\/+$/, "");
}
