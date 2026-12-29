// math-log10 共享叶（D235 去重）：以十为底对数函数
// Math.log10(x) 单实参固定形内联原在 stage 内一面
// 一处代码（analysis/chart 1：niceCeil 轴刻度上界的
// 十进制指数，恰单实参，实参表达式原样留在调用点恰
// 求值一次）。现收口本叶单本体，该面加一条边到本零
// import 叶（../runtime/ 一条，该面原已有 runtime
// 边四条），调用结构与该面导出面零改，签名
// (x: number): number 与原 lib 型逐字一致。口径逐字
// 保留不借去重收紧：由同一成员调用做 ToNumber 后取
// 以十为底对数（不校验入参——除该调用本身，同一实
// 参值原样传入）；argc 逐字保留，叶调用到达本体仍
// 为 argc=1，被 patch 的成员照常以 this 为 Math、
// 同 argc、同实参被调用，返回与抛错全同。NaN/负数/
// -Infinity 得 NaN、±0 得 -Infinity、+Infinity 得
// +Infinity、1 得 0、数字字符串/true/null/[] 强制
// 转换、Symbol/BigInt 抛 TypeError、valueOf/
// Symbol.toPrimitive 照原样被 ToNumber 调用，全原样
// 透传。
// 选形登记（统计先行，loop278 stage 复算，stats279.txt，
// 承 D234 登记邻形，本轮取同面单实参固定形；并避开并
// 行路大概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n）：二处以上候选皆不干净——
// Math.sqrt 二面四处、Math.log 二面二处、Date.UTC
// 二面十二处皆含 tools/personal；Object.defineProperty
// 代码一面二处加 set-own 叶本体一处（三实参形，且
// D133 set-own 头注已登记 analysis 内联形留原面）；
// Reflect.apply 一面二处异质（persist-guard 叶内）；
// Buffer.byteLength 代码一面一处加 utf8-byte-length
// 叶三处。邻形登记不取（Math.sign、
// String.fromCharCode、Object.hasOwn、
// Uint8Array.from、Math.log2、atob 各一面一处）；
// 定时器/全局形带异质（setTimeout 15/28、
// clearTimeout 10/22、setInterval 7/11、
// clearInterval 5/9、decodeURIComponent 7/89、
// fetch 5/9、randomUUID 10/16 import 名形），登记
// 不取；更大形超干净单批（Buffer.from 21/73 多重载、
// Math.round 24/61、JSON.parse 38/94、Math.min
// 45/97、JSON.stringify 49/130、Math.floor
// 50/129、Date.now 54/168、Array.isArray
// 78/381），巨面形（Object.assign 122/1536、
// Math.ceil 126/251、Math.abs 128/141、
// Object.fromEntries 128/133、Number.isInteger
// 147/186、Object.entries 149/304、Object.keys
// 150/187、Math.max 183/403、Number.isFinite
// 195/389）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联七处（四面：
// tools/capability134 三处、capability132 二处、
// capability131 与 capability114 各一处），留原面
// 登记；sites JS 零面零处，未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D234 口径）。

export function mathLog10(x: number): number {
  return Math.log10(x);
}
