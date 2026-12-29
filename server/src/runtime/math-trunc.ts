// math-trunc 共享叶（D211 去重）：向零截断
// Math.trunc(EXPR) 内联原在 stage 内八面十一处各一份
// （tools/personal 3、kernel/automations 2、
// runtime/vision-evidence 1、kernel/egress 1、
// kernel/outbox 1、kernel/loop/context-health 1、
// kernel/loop/emotion 1、analysis/office 1；EXPR 含
// 局部/形参 dueAt/v/value/raw/d/limit/n、成员读
// options.limit/hit.count/input.limit、空合并
// options.limit ?? EVIDENCE_LIST_DEFAULT_LIMIT、
// tools/personal 两处三元式，十一处皆单实参、无零实参/
// 多实参形，新旧两形 EXPR 恰求值一次、Math 全局与其
// trunc 属性各恰读一次、皆以 Math 为 this 的成员调用，
// 续接 Math.max/Math.min 嵌套 / 三元分支 / 对象属性 /
// 赋值原样保留）。现收口本叶单本体，八面各加一条边到
// 本零 import 叶（./ 1、../runtime 5、../../runtime 2），
// 调用结构与八面导出面零改，签名 (value: number): number，
// 与原 lib 型一致。口径逐字保留不借去重收紧：向零截断，
// 由同一调用做 ToNumber 强制转换（小数部丢弃、-0.5 得
// -0、NaN/±Infinity 原样、数字字符串/null/true/[] 强制
// 转换、{}/undefined 得 NaN、Symbol/BigInt 抛 TypeError、
// valueOf/Symbol.toPrimitive 照原样被 ToNumber 调用）；
// 不校验入参（除该调用本身）。
// 异形不并：注释中裸提及（runtime/int-option 一面一处，
// stage/全量树皆然，非调用）；Math.floor/Math.ceil
// 舍入形（方向不同）；未入 stage 面同式内联二十四处
// （十二面：tools/capability59 5、kernel/loop/condenser 3、
// tools/capability49 3、tools/output-vault 3、
// protocol/faces 2、tools/capability55 2、kernel/index 1、
// memory/document-ingest 1、runtime/image-decode 1、
// tools/capability108 1、tools/capability114 1、
// tools/media 1），留原面登记；sites JS 零处，未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D210 口径）。

export function mathTrunc(value: number): number {
  return Math.trunc(value);
}
