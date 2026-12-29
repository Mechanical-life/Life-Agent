// promise-all 共享叶（D228 去重）：全完成
// Promise.all(EXPR) 单实参内联原在 stage 内二面三处
// 代码各一份（tools/builtins 1 arrayFrom worker 数组、
// tools/personal 2 arrayFrom worker 数组；三处皆恰单
// 实参、皆 await 有界并行 worker 完成且结果值不用，
// 实参表达式原样留在调用点恰求值一次）。现收口本叶
// 单本体，二面各加一条边到本零 import 叶（../runtime
// 二条），调用结构与二面导出面零改，签名逐字镜像 lib
// 双重载（ES2015 口径、lib 序、ES2022 lib 内含：元组
// 形 <T extends readonly unknown[] | []>(values: T):
// Promise<{ -readonly [P in keyof T]: Awaited<T[P]>; }>
// 与可迭代形 <T>(values: Iterable<T | PromiseLike<T>>):
// Promise<Awaited<T>[]>），stage 三处调用的推断型与原
// 成员调用全同，实现签名不进公共面。
// 口径逐字保留不借去重收紧：由同一成员调用等全完成
// （不包裹、不加 .then、不校验入参——除该调用本身，
// 同一实参引用原样传入）；argc 逐字保留，叶调用到达
// Promise.all(values) 仍为 argc=1，被 patch 的成员照
// 常以 this 为 Promise、同 argc、同一实参被调用，返回
// 与抛错全同。结果序同输入序、首个拒绝 reason 同一
// 性胜出、非 promise 入参原样 fulfilled、空可迭代
// fulfilled 空数组、非可迭代/迭代器抛错保持原生拒绝
// promise 行为，全原样透传。
// 选形登记（统计先行，loop271 stage 复算，承 D227 登
// 记次取，Math.pow 为双实参形不在单实参轮内）：同等
// 干净的确定性邻形登记不取（Math.pow 代码二面二处加
// clamp-zero-cap 叶头注一处、Math.sqrt 二面四处、
// Math.log 二面二处、Object.defineProperty 二面三处
// 含 set-own 叶头注一处、Date.UTC 二面十二处集中
// tools/personal、Math.log1p 一面三处、Object.is 一
// 面三处）；定时器/全局形带返回型或 import 形异质
// （setTimeout 15/28、clearTimeout 10/22、randomUUID
// 10/16 import 名形、setInterval 7/11、
// decodeURIComponent 7/89、fetch 5/9、clearInterval
// 5/9），登记不取；更大形超干净单批（Buffer.from
// 21/73 多重载、Math.round 24/61、JSON.parse 38/94、
// Math.min 45/97、JSON.stringify 49/130、Math.floor
// 50/129、Date.now 54/168、Array.isArray 78/381），
// 巨面形（Object.assign 115/1445、Math.ceil 119/237、
// Math.abs 121/134、Object.fromEntries 121/126、
// Number.isInteger 140/179、Object.entries 142/290、
// Object.keys 143/180、Math.max 175/388、
// Number.isFinite 188/382）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联八处（五面：
// tools/osint 2、runtime/universality-suite 2、
// protocol/push 1、kernel/fiber 1、kernel/loop/
// benchmark 2），留原面登记；其余 Promise 成员为异形
// （stage/全量 代码面/处：resolve 1/6 仅叶、9/20；
// reject 1/5 仅叶、8/12；race 1/2 仅叶、12/18；
// allSettled 1/3 仅叶、4/6；any 0/0、0/0）；sites
// JS 二面六处（public/agent-chat.js 4、public/sw.js
// 2），未碰 sites。
// 零 import（Promise 全局）、不进 runtime/index 公共
// 面（同 D227 口径）。

export function promiseAll<T extends readonly unknown[] | []>(
  values: T,
): Promise<{ -readonly [P in keyof T]: Awaited<T[P]>; }>;
export function promiseAll<T>(
  values: Iterable<T | PromiseLike<T>>,
): Promise<Awaited<T>[]>;
export function promiseAll(
  values: Iterable<unknown>,
): Promise<unknown[]> {
  return Promise.all(values);
}
