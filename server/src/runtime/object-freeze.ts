// object-freeze 共享叶（D220 去重）：浅冻结并原样返回同一
// 引用 Object.freeze(EXPR) 内联原在 stage 内八面三十二处
// 代码各一份（runtime/models 12、runtime/guard 6、
// runtime/probe 4、tools/aux-video 3、tools/aux-batch 2、
// server-main 2、kernel/egress 2、tools/aux-fetch 1；
// 三十二处皆恰单实参、皆对象/数组实参，实参表达式原样
// 留在调用点恰求值一次）。现收口本叶单本体，八面各加
// 一条边到本零 import 叶（runtime 内 ./ 三条、
// ../runtime 四条、./runtime 一条），调用结构与八面
// 导出面零改，签名 <T>(value: T): Readonly<T> 与原 lib
// 主重载一致（stage 无函数实参调用，lib 函数重载未被
// 触及）。
// 口径逐字保留不借去重收紧：由同一成员调用浅冻结（不
// 深冻结、不拷贝、不校验入参——除该调用本身）；被
// patch 的成员照常以 this 为 Object、单实参被调用，
// 返回与抛错全同，原始值透传、已冻结与嵌套值保持原生
// 浅层行为。选形登记（统计先行）：同等干净的确定性
// 邻形更小或单面（Math.sqrt stage 二面四处、Math.sign
// 一面一处、String.fromCharCode 一面一处、Math.log
// 二面二处、Math.pow 代码二面二处加叶头注一处、
// Promise.allSettled 三面三处且元组泛型形），登记不
// 取；巨面形（Number.isFinite stage 180/374、
// Number.isInteger 132/171、Object.keys 135/172、
// Object.entries 134/274、Object.assign 107/1341、
// Object.fromEntries 113/118）非干净单批，登记不取。
// 异形不并：未入 stage 面同式内联三十九处（十一面：
// tools/subagent-presets 6、tools/platform-info 6、
// tools/aux-platforms 6、protocol/assembly 6、
// runtime/speculation 5、tools/aux-social 3、
// runtime/policy 3、sandbox/workspace 1、
// runtime/model-catalog-additions 1、kernel/services
// 1、access/vendors 1），留原面登记；stage 与全量树皆
// 无该成员的非调用引用；其余 Object 成员为异形
// （stage/全量 面/处：keys 135/172、230/320；entries
// 134/274、221/425；assign 107/1341、137/1573；
// fromEntries 113/118、174/188；is 1/3、2/4；
// defineProperty 2/3、5/7；create 0/0、4/7；seal 与
// preventExtensions 皆 0/0；values 与 hasOwn 已是叶
// runtime/object-values 与 runtime/has-own）；sites
// JS 零处，未碰 sites。
// 零 import（Object 全局）、不进 runtime/index 公共面
// （同 D219 口径）。

export function objectFreeze<T>(value: T): Readonly<T> {
  return Object.freeze(value);
}
