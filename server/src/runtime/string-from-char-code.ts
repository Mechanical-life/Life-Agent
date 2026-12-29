// string-from-char-code 共享叶（D238 去重）：UTF-16 码元成串函数
// String.fromCharCode(...codes) 变参固定形内联原在 stage 内
// 一面一处代码（analysis/office 1：colLetter 由余数 rem
// 算列字母 65+rem，恰单实参，实参表达式原样留在调用点
// 恰求值一次）。现收口本叶单本体，该面加一条边到本零
// import 叶（../runtime 一条，该面原已有 runtime 边三
// 条），调用结构与该面导出面零改，签名
// (...codes: number[]): string 与原 lib 型逐字一致。
// 口径逐字保留不借去重收紧：由同一成员调用逐参做
// ToUint16 后按 UTF-16 码元成串（不校验入参——除该调用
// 本身，同一实参值、同一顺序原样传入）；展开传参逐字
// 保留 argc，叶调用到达本体仍为同 argc，被 patch 的
// 成员照常以 this 为 String、同 argc、同实参被调用，
// 返回与抛错全同。零实参得空串、码元截断取整后模
// 65536（负数回绕、超界回绕、NaN/±Infinity 得
// U+0000）、孤代理码元 D800-DFFF 原样保留成孤代理、
// 数字字符串/true/null/[] 强制转换、Symbol/BigInt 抛
// TypeError、valueOf/Symbol.toPrimitive 照原样按序被
// ToNumber 调用，全原样透传。
// 选形登记（统计先行，loop281 stage 复算，stats282.txt，
// 承 D237 登记邻形，本轮取变参固定形；并避开并行路大
// 概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n 与 analysis/chart 已动面）：
// 二处以上候选皆不干净——Math.sqrt 二面四处、Math.log
// 二面二处、Date.UTC 二面十二处皆含 tools/personal；
// Object.defineProperty 代码一面二处加 set-own 叶本体
// 一处（三实参形，且 D133 set-own 头注已登记 analysis
// 内联形留原面）；Reflect.apply 一面二处异质
// （persist-guard 叶内）；Buffer.byteLength 代码一面
// 一处加 utf8-byte-length 叶三处。邻形登记不取
// （Object.hasOwn 一面一处，承 D201 has-own 异形登记
// 不并；Uint8Array.from、atob 各一面一处同在
// skills/doc）；定时器/全局形带异质（setTimeout
// 15/28、clearTimeout 10/22、setInterval 7/11、
// clearInterval 5/9、decodeURIComponent 7/89、fetch
// 5/9、randomUUID 10/16 import 名形），登记不取；
// 更大形超干净单批（Buffer.from 21/73 多重载、
// Math.round 24/61、JSON.parse 38/94、Math.min
// 45/97、JSON.stringify 49/130、Math.floor 50/129、
// Date.now 54/168、Array.isArray 78/381），巨面形
// （Object.assign 125/1575、Math.ceil 129/257、
// Math.abs 131/144、Object.fromEntries 131/136、
// Number.isInteger 150/189、Object.entries 152/310、
// Object.keys 153/190、Math.max 186/409、
// Number.isFinite 198/392）非干净单批，登记不取。
// 异形不并：String.fromCodePoint 码点形已收口 D214
// 叶（码点口径不同）；未入 stage 面同成员内联九处
// （六面：access/tool-args-repair 一处、browser/
// session 一处、tools/capability50 一处、
// capability59 二处、capability62 一处、tools/media
// 三处），留原面登记；sites JS 一文件三处，未碰
// sites。
// 零 import（String 全局）、不进 runtime/index 公共面
// （同 D237 口径）。

export function stringFromCharCode(...codes: number[]): string {
  return String.fromCharCode(...codes);
}
