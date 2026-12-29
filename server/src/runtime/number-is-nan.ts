// number-is-nan 共享叶（D210 去重）：非强制转换 NaN 判定
// Number.isNaN(EXPR) 内联原在 stage 内七面十五处各一份
// （tools/aux-batch 5、kernel/team-dispatch 4、
// protocol/jsonpatch 2、access/http 1、gateway/budget 1、
// memory/retrieve 1、packages/agent-package 1；EXPR 含
// 局部/形参 value/at/ageMs/a/b/fed/parallelism/rawWait、
// 成员读 layer.perPlatformConcurrency/globalConcurrency/
// intervalMs、索引读 args[field] as number、调用
// Date.parse(raw.createdAt)，十五处皆单实参、无零实参/
// 多实参形，新旧两形 EXPR 恰求值一次、Number 全局与其
// isNaN 属性各恰读一次、皆以 Number 为 this 的成员调用，
// 续接 ! 取反 / || / && / 条件位原样保留）。现收口本叶
// 单本体，七面各加一条边到本零 import 叶，调用结构与
// 七面导出面零改，签名 (value: unknown): boolean，与
// 原 lib 型一致。本叶不是类型守卫、不新增窄化：原调用
// 点周围的 typeof 检查原样保留。口径逐字保留不借去重
// 收紧：仅数值 NaN 本身为 true，不做强制转换
// （undefined/null/"NaN"/""/0/false/0n/[]/{}/无效 Date/
// Symbol/BigInt/带 valueOf 的对象——不调用它——皆
// false）；不校验入参（除该调用本身）。
// 异形不并：该函数作回调引用传递（全量树
// access/ssrf-pin 一处、未入 stage，回调收
// (value, index, array)）；强制转换的全局 isNaN 形
// （stage/全量 src 零处，sites agent-chat.js 二处，语义
// 不同）；未入 stage 面同式内联十二处（九面：
// tools/capability50 3、kernel/loop/answer-cache 2、
// gateway/ratelimit 1、kernel/loop/history 1、
// kernel/redact 1、sandbox/runner 1、tools/aux-search 1、
// tools/capability61 1、tools/capability114 1），留原面
// 登记；sites JS 有该调用形一面一处，未碰 sites。
// 零 import（Number 全局）、不进 runtime/index 公共面
// （同 D209 口径）。

export function numberIsNaN(value: unknown): boolean {
  return Number.isNaN(value);
}
