// math-imul 共享叶（D232 去重）：32 位整数乘法
// Math.imul(x, y) 双实参固定形内联原在 stage 内一面
// 两处代码各一份（skills/trigger-eval 2：mulberry32
// 种子 PRNG 的两步混洗，皆恰双实参，两实参表达式原样
// 留在调用点自左至右恰求值一次）。现收口本叶单本体，
// 该面加一条边到本零 import 叶（../runtime/ 一条，
// 该面原零 import），调用结构与该面导出面零改，签名
// (x: number, y: number): number 与原 lib 型逐字一致。
// 口径逐字保留不借去重收紧：由同一成员调用做 ToInt32
// 双入参后 32 位有符号乘法回绕（不校验入参——除该调用
// 本身，同一两实参值原样传入）；argc 逐字保留，叶调用
// 到达本体仍为 argc=2，被 patch 的成员照常以 this 为
// Math、同 argc、同实参被调用，返回与抛错全同。小数
// 向零截断后取模、NaN/±Infinity/null/undefined 得 0、
// 数字字符串/true/[] 强制转换、Symbol/BigInt 抛
// TypeError、valueOf/Symbol.toPrimitive 照原样被
// ToNumber 调用，全原样透传。
// 选形登记（统计先行，loop275 stage 复算，承 D231 登
// 记邻形，本轮取双实参固定形；并避开并行路大概率改动
// 面 tools/personal、tools/builtins、tool-catalog、
// registry 等）：邻形登记不取（Math.sqrt 二面四处、
// Math.log 二面二处、Date.UTC 二面十二处皆集中
// tools/personal；Object.defineProperty 代码一面二处
// 加 set-own 叶本体一处、Buffer.byteLength 代码一面
// 一处加 utf8-byte-length 叶三处；Math.sin/Math.cos
// 各一面二处、Reflect.apply 一面二处异质；Math.sign、
// String.fromCharCode、Object.hasOwn、Uint8Array.from、
// Math.log2、Math.log10、atob 各一面一处）；定时器/
// 全局形带异质（setTimeout 15/28、clearTimeout 10/22、
// setInterval 7/11、clearInterval 5/9、
// decodeURIComponent 7/89、fetch 5/9、randomUUID
// 10/16 import 名形），登记不取；更大形超干净单批
// （Buffer.from 21/73 多重载、Math.round 24/61、
// JSON.parse 38/94、Math.min 45/97、JSON.stringify
// 49/130、Math.floor 50/129、Date.now 54/168、
// Array.isArray 78/381），巨面形（Object.assign
// 119/1497、Math.ceil 123/245、Math.abs 125/138、
// Object.fromEntries 125/130、Number.isInteger
// 144/183、Object.entries 146/298、Object.keys
// 147/184、Math.max 180/397、Number.isFinite
// 192/386）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联两处（两面：
// runtime/image-decode、runtime/training-upload），
// 留原面登记；sites JS 零处，未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D231 口径）。

export function mathImul(x: number, y: number): number {
  return Math.imul(x, y);
}
