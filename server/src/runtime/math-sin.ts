// math-sin 共享叶（D233 去重）：正弦函数
// Math.sin(x) 单实参固定形内联原在 stage 内一面
// 两处代码各一份（analysis/chart 2：pieBody 饼图
// 切片两端点的 y 坐标，皆恰单实参，实参表达式原样
// 留在调用点恰求值一次）。现收口本叶单本体，该面
// 加一条边到本零 import 叶（../runtime/ 一条，该面
// 原已有 runtime 边两条），调用结构与该面导出面
// 零改，签名 (x: number): number 与原 lib 型逐字
// 一致。口径逐字保留不借去重收紧：由同一成员调用
// 做 ToNumber 后取正弦（不校验入参——除该调用本
// 身，同一实参值原样传入）；argc 逐字保留，叶调用
// 到达本体仍为 argc=1，被 patch 的成员照常以 this
// 为 Math、同 argc、同实参被调用，返回与抛错全同。
// NaN/±Infinity 得 NaN、±0 得 ±0、数字字符串/true/
// null/[] 强制转换、Symbol/BigInt 抛 TypeError、
// valueOf/Symbol.toPrimitive 照原样被 ToNumber
// 调用，全原样透传。
// 选形登记（统计先行，loop276 stage 复算，承 D232 登
// 记邻形，本轮取单实参固定形；并避开并行路大概率改动
// 面 tools/personal、tools/builtins、tool-catalog、
// registry 等）：邻形登记不取（Math.cos 同面一面二处、
// Math.sqrt 二面四处、Math.log 二面二处、Date.UTC
// 二面十二处皆集中 tools/personal；
// Object.defineProperty 代码一面二处加 set-own 叶
// 本体一处；Reflect.apply 一面二处异质；Math.sign、
// String.fromCharCode、Object.hasOwn、
// Uint8Array.from、Math.log2、Math.log10、atob 各
// 一面一处）；定时器/全局形带异质（setTimeout
// 15/28、clearTimeout 10/22、setInterval 7/11、
// clearInterval 5/9、decodeURIComponent 7/89、
// fetch 5/9、randomUUID 10/16 import 名形），登记
// 不取；更大形超干净单批（Buffer.from 21/73 多重
// 载、Math.round 24/61、JSON.parse 38/94、
// Math.min 45/97、JSON.stringify 49/130、
// Math.floor 50/129、Date.now 54/168、
// Array.isArray 78/381），巨面形（Object.assign
// 120/1510、Math.ceil 124/247、Math.abs 126/139、
// Object.fromEntries 126/131、Number.isInteger
// 145/184、Object.entries 147/300、Object.keys
// 148/185、Math.max 181/399、Number.isFinite
// 193/387）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联五十七处（十二
// 面，皆 tools/capability 系），留原面登记；sites
// JS 一面三处（public/agent-chat.js），未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D232 口径）。

export function mathSin(x: number): number {
  return Math.sin(x);
}
