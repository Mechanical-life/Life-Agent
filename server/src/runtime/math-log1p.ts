// math-log1p 共享叶（D230 去重）：ln(1+x)
// Math.log1p(EXPR) 单实参固定形内联原在 stage 内一面
// 三处代码各一份（runtime/social-research 3，冻结热度
// 公式 socialHeat 三项，皆 log1p(Math.max(0,
// engagement.<计数>)) 恰单实参，实参表达式原样留在
// 调用点恰求值一次）。现收口本叶单本体，该面加一条边
// 到本零 import 叶（./ 一条），调用结构与该面导出面
// 零改，签名 (x: number): number 与原 lib 型一致。
// 口径逐字保留不借去重收紧：由同一成员调用求 ln(1+x)
// （不校验入参——除该调用本身，同一实参值原样传入）；
// argc 逐字保留，叶调用到达本体仍为 argc=1，被 patch
// 的成员照常以 this 为 Math、同 argc、同实参被调用，
// 返回与抛错全同。ToNumber 强制转换、NaN 传播、带符
// 零（log1p(-0) 得 -0）、log1p(-1) 得 -Infinity、
// x<-1 得 NaN、无穷、Symbol/BigInt 抛 TypeError、
// valueOf/Symbol.toPrimitive，全原样透传。
// 选形登记（统计先行，loop273 stage 复算，承 D229 登
// 记邻形，本轮取单实参固定形；并避开并行路大概率改动
// 面 tools/personal、tools/builtins、tool-catalog、
// registry 等）：邻形登记不取（Math.sqrt 二面四处、
// Math.log 二面二处、Date.UTC 二面十二处皆集中
// tools/personal；Object.defineProperty 代码一面二处
// 加 set-own 叶本体一处；Object.is 一面三处、
// Math.sin/Math.cos 各一面二处、Math.imul 一面二处、
// Reflect.apply 一面二处异质、Buffer.byteLength 代码
// 一面一处；Math.sign、String.fromCharCode、
// Object.hasOwn、Uint8Array.from、Math.log2、
// Math.log10、atob 各一面一处）；定时器/全局形带异质
// （setTimeout 15/28、clearTimeout 10/22、
// setInterval 7/11、clearInterval 5/9、
// decodeURIComponent 7/89、fetch 6/12、randomUUID
// 10/16 import 名形），登记不取；更大形超干净单批
// （Buffer.from 21/73 多重载、Math.round 24/61、
// JSON.parse 38/94、Math.min 45/97、JSON.stringify
// 49/130、Math.floor 50/129、Date.now 54/168、
// Array.isArray 78/381），巨面形（Object.assign
// 117/1471、Math.ceil 121/241、Math.abs 123/136、
// Object.fromEntries 123/128、Number.isInteger
// 142/181、Object.entries 144/294、Object.keys
// 145/182、Math.max 177/392、Number.isFinite
// 190/384）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联四处（一面：
// tools/capability134），留原面登记；sites JS 零处，
// 未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D229 口径）。

export function mathLog1p(x: number): number {
  return Math.log1p(x);
}
