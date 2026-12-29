// math-pow 共享叶（D229 去重）：幂
// Math.pow(BASE, EXPONENT) 双实参固定形内联原在 stage
// 内二面二处代码各一份（kernel/loop/emotion 1 半衰期
// 衰减因子、memory/retrieve 1 半衰期衰减因子内嵌
// clampZeroCap；二处底数皆字面量 0.5、指数皆商式、皆
// 恰双实参，实参表达式原样留在调用点自左至右恰求值
// 一次）。现收口本叶单本体，二面各加一条边到本零
// import 叶（../../runtime 一条、../runtime 一条），
// 调用结构与二面导出面零改，签名 (base: number,
// exponent: number): number 与原 lib 型一致。
// 口径逐字保留不借去重收紧：由同一成员调用求幂（不
// 校验入参——除该调用本身，同一实参值原样传入）；
// argc 逐字保留，叶调用到达本体仍为 argc=2，被 patch
// 的成员照常以 this 为 Math、同 argc、同实参被调用，
// 返回与抛错全同。ToNumber 强制转换、NaN 传播、带符
// 零、无穷、负底分数指数、Symbol/BigInt 抛 TypeError、
// valueOf/Symbol.toPrimitive 顺序，全原样透传。
// 选形登记（统计先行，loop272 stage 复算，承 D228 登
// 记次取，本轮取固定双实参形；并避开并行 test/silly/
// cap 路大概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry 等）：邻形登记不取（Math.sqrt
// 二面四处、Math.log 二面二处、Date.UTC 二面十二处皆
// 集中 tools/personal；Object.defineProperty 代码一面
// 二处加 set-own 叶头注一处；Math.log1p 一面三处、
// Object.is 一面三处、Math.sin/Math.cos 各一面二处；
// Math.sign、String.fromCharCode、Object.hasOwn、
// Uint8Array.from、Math.log2、Math.log10 各一面一处）；
// 定时器/全局形带异质（setTimeout 15/28、
// clearTimeout 10/22、setInterval 7/11、clearInterval
// 5/9、decodeURIComponent 7/89、fetch 6/12、
// randomUUID 10/16 import 名形），登记不取；更大形超
// 干净单批（Buffer.from 21/73 多重载、Math.round
// 24/61、JSON.parse 38/94、Math.min 45/97、
// JSON.stringify 49/130、Math.floor 50/129、Date.now
// 54/168、Array.isArray 78/381），巨面形（Object.assign
// 116/1458、Math.ceil 120/239、Math.abs 122/135、
// Object.fromEntries 122/127、Number.isInteger
// 141/180、Object.entries 143/292、Object.keys
// 144/181、Math.max 176/390、Number.isFinite 189/383）
// 非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联四十处（十二面：
// tools/capability62/111/126/127/129/130/131/132/136/
// 151/152、skills/official-pack-files，另 stage 内
// clamp-zero-cap 叶头注一处），留原面登记；sites JS
// 一面三处（public/agent-chat.js），未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D228 口径）。

export function mathPow(base: number, exponent: number): number {
  return Math.pow(base, exponent);
}
