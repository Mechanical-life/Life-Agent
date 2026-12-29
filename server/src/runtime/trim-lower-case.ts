// trim-lower-case 共享叶（D195 去重）：去首尾空白后转小写
// EXPR.trim().toLowerCase() 内联原在 stage 内九面十三处各一份
// （runtime/connector 1、runtime/relay 2、tools/mcp 2、
// tools/trend-hot 2、tools/download-link 2、access/http 1、
// protocol/server 1、memory/mirror 1、skills/store 1；
// 操作数皆字符串值表达式且新旧两形都恰求值一次（局部
// raw/trafficClass/value/field、属性读 frame.trafficClass/
// args.action/c.label、String() 强转两处、line.slice(3)），
// 调用点 typeof 守卫原样保留）。现收口本叶单本体，九面各加
// 一条边到本零 import 叶，调用结构与九面导出面零改。口径
// 逐字保留不借去重收紧：先 trim（JS 空白全集，含 NBSP、
// BOM、全角空格）后 toLowerCase（Unicode 默认小写映射，非
// toLocaleLowerCase，不随语言环境漂移），顺序不变；串内
// 空白不动、不折叠、不 NFKC，空串/纯空白回 ""。异形不并：
// 可选链形（skills/store filter.q?.trim().toLowerCase()、
// tools/builtins str97(...)?.trim().toLowerCase()，undefined
// 传播而非回字符串）、stage 内其余同式内联三十三处、未入
// stage 面同式内联一百六十处，留原面登记。零 import、
// 不进 runtime/index 公共面（同 D194 口径）。
// D245 再收五面八处同式内联（runtime/eco 1、runtime/
// scorecard 1 皆 String() 强转形，kernel/loop/interview
// 4、skills/doc 1 皆 normalize("NFKC") 续接形，kernel/
// team-dispatch 1 为 normalize+零宽/bidi replace 续接形；
// 操作数皆字符串值表达式、恰求值一次，五面各加一条边
// 到本叶，调用结构与五面导出面零改）；stage 内余下普通
// 形内联二十一处与可选链二处、未入 stage 面同式内联
// 仍留登记。本体零改。

export function trimLowerCase(value: string): string {
  return value.trim().toLowerCase();
}
