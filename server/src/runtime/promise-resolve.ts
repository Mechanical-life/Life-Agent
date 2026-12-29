// promise-resolve 共享叶（D223 去重）：已落定 promise
// Promise.resolve() 与 Promise.resolve(EXPR) 内联原在
// stage 内七面十处代码各一份（零实参六处：server-main
// 2、browser/manager 2、runtime/http-server-shared 1、
// kernel/loop/checkpoints 1；一实参四处：tools/
// aux-batch 2、tools/mcp 1、protocol/marathon 1；实参
// 表达式原样留在调用点恰求值一次、顺序不变）。现收口
// 本叶单本体，七面各加一条边到本零 import 叶（runtime
// 内 ./ 一条、./runtime 一条、../runtime 四条、
// ../../runtime 一条），调用结构与七面导出面零改，签名
// 逐字镜像 lib 三重载（零实参 (): Promise<void>、
// <T>(value: T): Promise<Awaited<T>>、<T>(value: T |
// PromiseLike<T>): Promise<Awaited<T>>，序同 lib），
// stage 十处调用的推断型与原成员调用全同，实现签名不
// 进公共面。
// 口径逐字保留不借去重收紧：由同一成员调用落定（不
// 包裹、不加 .then、不校验入参——除该调用本身）；
// argc 逐字保留，零实参调用点到达 Promise.resolve()
// 仍为 argc=0，一实参到达 Promise.resolve(value) 仍为
// argc=1 且同一值引用；被 patch 的成员照常以 this 为
// Promise、同 argc 被调用，返回与抛错全同。零实参
// resolve undefined，普通值 resolve 自身，thenable 由
// 原生机制收养（then 异步调用，then getter/then 调用
// 抛错转拒绝），原生 promise 入参由原生调用原样返回。
// 选形登记（统计先行，loop266 stage 复算）：同等干净
// 的确定性邻形更小或异形（Array.from stage 七面十处
// 二实参 mapFn 形、Promise.reject 四面五处、
// Promise.allSettled 三面三处、Object.getPrototypeOf
// 三面三处、Math.pow 三面三处、Math.sqrt 二面四处、
// Promise.all 二面三处、Math.log 二面二处），登记不
// 取；定时器/全局形带返回型或 import 形异质
// （setTimeout 15/28、clearTimeout 10/22、randomUUID
// 10/16 import 名形、setInterval 7/11、
// decodeURIComponent 7/89、fetch 6/12、clearInterval
// 5/9），登记不取；更大形超干净单批（Math.round
// stage 24/61、Buffer.from 21/73 多重载、JSON.parse
// 38/94、Math.min 45/97、JSON.stringify 49/130、
// Math.floor 50/129、Date.now 54/168、Array.isArray
// 78/381），巨面形（Math.ceil 114/227、Math.abs
// 116/129、Object.fromEntries 116/121、Object.assign
// 110/1380、Number.isInteger 135/174、Object.keys
// 138/175、Object.entries 137/280、Math.max 170/378、
// Number.isFinite 183/377）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联十四处（八面：
// kernel/fiber 6、tools/async-tool-tasks 2、runtime/
// phone-actions 1、protocol/run-control 1、gateway/
// gateway 1、kernel/host 1、kernel/jobs 1、memory/
// service 1），留原面登记；该成员的非调用提及为
// buffer-alloc 与 promise-race 叶头注各一处（stage 与
// 全量树）；其余 Promise 成员为异形（stage/全量 代码
// 面/处：reject 4/5、11/12；all 2/3、7/11；
// allSettled 3/3、6/6；any 0/0、0/0；race 1/2 叶头加
// 叶体、12/18）；sites JS 二十四处
// （public/agent-chat.js 15、public/v2.js 9），未碰
// sites。
// 零 import（Promise 全局）、不进 runtime/index 公共面
// （同 D222 口径）。

export function promiseResolve(): Promise<void>;
export function promiseResolve<T>(value: T): Promise<Awaited<T>>;
export function promiseResolve<T>(
  value: T | PromiseLike<T>,
): Promise<Awaited<T>>;
export function promiseResolve(
  ...args: [value?: unknown]
): Promise<unknown> {
  return args.length === 0 ? Promise.resolve() : Promise.resolve(args[0]);
}
