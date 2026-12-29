// math-cos 共享叶（D234 去重）：余弦函数
// Math.cos(x) 单实参固定形内联原在 stage 内一面
// 两处代码各一份（analysis/chart 2：pieBody 饼图
// 切片两端点的 x 坐标，皆恰单实参，实参表达式原样
// 留在调用点恰求值一次）。现收口本叶单本体，该面
// 加一条边到本零 import 叶（../runtime/ 一条，该面
// 原已有 runtime 边三条），调用结构与该面导出面
// 零改，签名 (x: number): number 与原 lib 型逐字
// 一致。口径逐字保留不借去重收紧：由同一成员调用
// 做 ToNumber 后取余弦（不校验入参——除该调用本
// 身，同一实参值原样传入）；argc 逐字保留，叶调用
// 到达本体仍为 argc=1，被 patch 的成员照常以 this
// 为 Math、同 argc、同实参被调用，返回与抛错全同。
// NaN/±Infinity 得 NaN、±0 得 1、数字字符串/true/
// null/[] 强制转换、Symbol/BigInt 抛 TypeError、
// valueOf/Symbol.toPrimitive 照原样被 ToNumber
// 调用，全原样透传。
// 选形登记（统计先行，loop277 stage 复算，承 D233 登
// 记邻形，本轮取同面单实参固定形；并避开并行路大概率
// 改动面 tools/personal、tools/builtins、tool-catalog、
// registry 等）：邻形登记不取（Math.sqrt 二面四处、
// Math.log 二面二处、Date.UTC 二面十二处皆集中
// tools/personal；Object.defineProperty 代码一面
// 二处加 set-own 叶本体一处；Reflect.apply 一面
// 二处异质；Math.sign、String.fromCharCode、
// Object.hasOwn、Uint8Array.from、Math.log2、
// Math.log10、atob 各一面一处）；定时器/全局形带异质
// （setTimeout 15/28、clearTimeout 10/22、
// setInterval 7/11、clearInterval 5/9、
// decodeURIComponent 7/89、fetch 5/9、
// randomUUID 10/16 import 名形），登记不取；更大形
// 超干净单批（Buffer.from 21/73 多重载、Math.round
// 24/61、JSON.parse 38/94、Math.min 45/97、
// JSON.stringify 49/130、Math.floor 50/129、
// Date.now 54/168、Array.isArray 78/381），巨面形
// （Object.assign 121/1523、Math.ceil 125/249、
// Math.abs 127/140、Object.fromEntries 127/132、
// Number.isInteger 146/185、Object.entries
// 148/302、Object.keys 149/186、Math.max
// 182/401、Number.isFinite 194/388）非干净单批，
// 登记不取。
// 异形不并：未入 stage 面同成员内联四十五处（十
// 面：九 tools/capability 系加 runtime/image-decode
// 一面一处），留原面登记；sites
// JS 一面二处（public/agent-chat.js），未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D233 口径）。

export function mathCos(x: number): number {
  return Math.cos(x);
}
