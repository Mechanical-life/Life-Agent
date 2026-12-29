// atob-value 共享叶（D239 去重）：forgiving-base64 解码函数
// atob(data) 单参固定形内联原在 stage 内一面一处代码
// （skills/doc 1：decodeBlobsForScan 对正则命中的
// base64 blob m[0] 解码成二进制串，实参表达式原样留在
// 调用点恰求值一次，外层 try/catch 与后续
// Uint8Array.from/TextDecoder 链原样保留）。现收口本叶
// 单本体，该面加一条边到本零 import 叶（../runtime
// 一条，该面原已有 runtime 边八条），调用结构与该面
// 导出面零改，签名 (...args: [data: string]): string
// 与原 lib 型 (data: string) => string 等价。元组 rest
// 逐字保留 argc 不可省：零实参原形抛 TypeError（必填
// 参缺失），显式传 undefined 则先 ToString 成
// "undefined" 再解码抛 InvalidCharacterError，两者
// 异型异讯；多余实参原形忽略。展开传参使叶调用到达
// 本体仍为同 argc、同实参，被 patch 的全局 atob 照常
// 以 this 为 undefined（全局函数调用形）、同 argc、
// 同实参被调用，返回与抛错全同。
// 口径逐字保留不借去重收紧：由同一全局调用做
// forgiving-base64 解码（不校验入参——除该调用本身，
// 同一实参值原样传入）：先 ToString 强制转换（数字/
// true/null/BigInt/数组/toString 对象照原样，Symbol
// 抛 TypeError），剥 ASCII 空白，尾部 padding 可省
// 可全（YWI 与 YWI= 同得 "ab"、YQ 与 YQ== 同得
// "a"），长度模 4 为 1、含非法字符（含 URL-safe 的
// - 与 _、非 ASCII）抛 InvalidCharacterError
// DOMException，结果为二进制串（每码元即一字节值
// 0-255），空串得空串，全原样透传。
// 选形登记（统计先行，loop282 stage 复算，
// stats283.txt，承 D238 登记邻形，本轮取 atob 单参
// 固定形，stage 与全量树皆一面一处收尽；并避开并行
// 路大概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n 与 analysis/office 已动面）：
// 二处以上候选皆不干净——Math.log 二面二处、Math.sqrt
// 二面四处、Date.UTC 二面十二处皆含 tools/personal
// （或 capability 系）；Object.defineProperty 代码
// 一面二处加 set-own 叶本体一处（三实参形，且 D133
// set-own 头注已登记 analysis 内联形留原面）；
// Reflect.apply 一面二处异质（persist-guard 叶内）；
// Buffer.byteLength 代码一面一处加 utf8-byte-length
// 叶三处。邻形登记不取（Uint8Array.from 一面一处同
// 在 skills/doc 相邻行，全量亦一面一处，但重载加
// mapFn/thisArg 形异质，留作下一邻形；Object.hasOwn
// 一面一处 packages/store，全量五面八处，承 D201
// has-own 异形登记不并；new TextEncoder( 一面一处
// tools/rich-card 构造器形）；定时器/全局形带异质
// （setTimeout 15/28、clearTimeout 10/22、
// setInterval 7/11、clearInterval 5/9、
// decodeURIComponent 7/89、fetch 5/9、randomUUID
// 10/16 import 名形），登记不取；更大形超干净单批
// （Buffer.from 21/73 多重载、Math.round 24/61、
// JSON.parse 38/94、Math.min 45/97、JSON.stringify
// 49/130、Math.floor 50/129、Date.now 54/168、
// Array.isArray 78/381），巨面形（Object.assign
// 126/1588、Math.ceil 130/259、Math.abs 132/145、
// Object.fromEntries 132/137、Number.isInteger
// 151/190、Object.entries 153/312、Object.keys
// 154/191、Math.max 187/411、Number.isFinite
// 199/393）非干净单批，登记不取。
// 异形不并：btoa 编码方向 stage 与全量皆零处，无内联
// 可收；Buffer.from(x, "base64") 多重载形含在
// Buffer.from 21/73 内，口径不同不并；sites JS
// atob 一文件三处（public/agent-chat.js），未碰
// sites。
// 零 import（atob 全局）、不进 runtime/index 公共面
// （同 D238 口径）。

export function atobValue(...args: [data: string]): string {
  return atob(...args);
}
