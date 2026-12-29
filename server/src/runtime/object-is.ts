// object-is 共享叶（D231 去重）：SameValue 同值判定
// Object.is(value1, value2) 双实参固定形内联原在 stage
// 内一面三处代码各一份（tools/validate 3：enumEquals77
// 同值快路、mergeSubsetSchemas 的 enum 交集成员判定、
// stableStringify 的 -0 标记，皆恰双实参，两实参表达式
// 原样留在调用点自左至右恰求值一次）。现收口本叶单
// 本体，该面加一条边到本零 import 叶（../runtime/
// 一条），调用结构与该面导出面零改，签名 (value1: any,
// value2: any): boolean 与原 lib 型逐字一致。
// 口径逐字保留不借去重收紧：由同一成员调用判 SameValue
// （不校验入参——除该调用本身，同一两实参值原样传入）；
// argc 逐字保留，叶调用到达本体仍为 argc=2，被 patch
// 的成员照常以 this 为 Object、同 argc、同实参被调用，
// 返回与抛错全同。NaN 与 NaN 同值、+0 与 -0 异值、
// 其余严格相等、无强制转换、对象/函数按引用、
// Symbol/BigInt 按成员原口径，全原样透传。
// 选形登记（统计先行，loop274 stage 复算，承 D230 登
// 记邻形，本轮取双实参固定形；并避开并行路大概率改动
// 面 tools/personal、tools/builtins、tool-catalog、
// registry 等）：邻形登记不取（Math.sqrt 二面四处、
// Math.log 二面二处、Date.UTC 二面十二处皆集中
// tools/personal；Object.defineProperty 代码一面二处
// 加 set-own 叶本体一处；Math.sin/Math.cos 各一面
// 二处、Math.imul 一面二处、Reflect.apply 一面二处
// 异质、Buffer.byteLength 代码一面一处；Math.sign、
// String.fromCharCode、Object.hasOwn、Uint8Array.from、
// Math.log2、Math.log10、atob 各一面一处）；定时器/
// 全局形带异质（setTimeout 15/28、clearTimeout 10/22、
// setInterval 7/11、clearInterval 5/9、
// decodeURIComponent 7/89、fetch 6/12、randomUUID
// 10/16 import 名形），登记不取；更大形超干净单批
// （Buffer.from 21/73 多重载、Math.round 24/61、
// JSON.parse 38/94、Math.min 45/97、JSON.stringify
// 49/130、Math.floor 50/129、Date.now 54/168、
// Array.isArray 78/381），巨面形（Object.assign
// 118/1484、Math.ceil 122/243、Math.abs 124/137、
// Object.fromEntries 124/129、Number.isInteger
// 143/182、Object.entries 145/296、Object.keys
// 146/183、Math.max 179/395、Number.isFinite
// 191/385）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联一处（一面：
// kernel/loop/answer-cache），留原面登记；sites JS
// 零处，未碰 sites。
// 零 import（Object 全局）、不进 runtime/index 公共面
// （同 D230 口径）。

export function objectIs(value1: any, value2: any): boolean {
  return Object.is(value1, value2);
}
