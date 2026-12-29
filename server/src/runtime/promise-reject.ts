// promise-reject 共享叶（D224 去重）：已拒绝 promise
// Promise.reject(EXPR) 内联原在 stage 内四面五处代码各
// 一份（runtime/relay 1、runtime/channel 1、tools/
// aux-batch 2、protocol/marathon 1；实参表达式原样留
// 在调用点恰求值一次、顺序不变）。现收口本叶单本体，
// 四面各加一条边到本零 import 叶（runtime 内 ./ 二
// 条、../runtime 二条），调用结构与四面导出面零改，
// 签名逐字镜像 lib（<T = never>(reason?: any):
// Promise<T>），stage 五处调用的推断型与原成员调用全
// 同，实现签名不进公共面。
// 口径逐字保留不借去重收紧：由同一成员调用拒绝（不
// 包裹、不加 .then/.catch、不校验入参——除该调用本
// 身）；argc 逐字保留，一实参调用点到达
// Promise.reject(reason) 仍为 argc=1 且同一 reason 引
// 用，零实参叶调用到达 Promise.reject() 仍为 argc=0；
// 被 patch 的成员照常以 this 为 Promise、同 argc 被调
// 用，返回与抛错全同。返回 promise 已以同一 reason 引
// 用拒绝（Error/TypeError/普通值/undefined/thenable/
// 原生 promise 作 reason 全原样透传，reason 永不被收
// 养）。
// 选形登记（统计先行，loop267 stage 复算）：同等干净
// 的确定性邻形更小或异形（Array.from stage 七面十处
// 二实参 mapFn 形、Promise.allSettled 三面三处、
// Object.getPrototypeOf 三面三处、Math.pow 代码二面
// 二处加叶头注一处、Math.sqrt 二面四处、Promise.all
// 二面三处、Math.log 二面二处），登记不取；定时器/
// 全局形带返回型或 import 形异质（setTimeout 15/28、
// clearTimeout 10/22、randomUUID import 名形、
// setInterval 7/11、decodeURIComponent 7/89、fetch
// 5/9、clearInterval 5/9），登记不取；更大形超干净
// 单批（Math.round stage 24/61、Buffer.from 21/73 多
// 重载、JSON.parse 38/94、Math.min 45/97、
// JSON.stringify 49/130、Math.floor 50/129、Date.now
// 54/168、Array.isArray 78/381），巨面形（Math.ceil
// 115/229、Math.abs 117/130、Object.fromEntries
// 117/122、Object.assign 111/1393、Number.isInteger
// 136/175、Object.keys 139/176、Object.entries
// 138/282、Math.max 171/380、Number.isFinite
// 184/378）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联七处（七面：
// tools/async-tool-tasks 1、tools/lsp 1、runtime/
// phone-actions 1、browser/cdp 1、dispatch/
// persistent-runtime 1、dispatch/runtime 1、kernel/
// jobs 1），留原面登记；该成员的非调用提及为
// buffer-alloc、promise-race 与 promise-resolve 叶头
// 注各一处（stage 与全量树）；其余 Promise 成员为异
// 形（stage/全量 代码面/处：resolve 1/6 叶头加叶体、
// 9/20；all 2/3、7/11；allSettled 3/3、6/6；any
// 0/0、0/0；race 1/2 叶头加叶体、12/18）；sites JS
// 三处（public/agent-chat.js 1、public/v2.js 2），未
// 碰 sites。
// 零 import（Promise 全局）、不进 runtime/index 公共
// 面（同 D223 口径）。

export function promiseReject<T = never>(reason?: any): Promise<T>;
export function promiseReject(
  ...args: [reason?: unknown]
): Promise<never> {
  return args.length === 0 ? Promise.reject() : Promise.reject(args[0]);
}
