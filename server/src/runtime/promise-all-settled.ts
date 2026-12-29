// promise-all-settled 共享叶（D226 去重）：全落定
// Promise.allSettled(EXPR) 单实参内联原在 stage 内
// 三面三处代码各一份（tools/tool-probe 1 数组字面
// 量、protocol/server 1 展开数组字面量、protocol/
// marathon 1 runs 数组；三处皆恰单实参，实参表达式
// 原样留在调用点恰求值一次）。现收口本叶单本体，三
// 面各加一条边到本零 import 叶（../runtime 三条），
// 调用结构与三面导出面零改，签名逐字镜像 lib 双重
// 载（ES2020 口径、lib 序、ES2022 lib 内含：元组形
// <T extends readonly unknown[] | []>(values: T):
// Promise<{ -readonly [P in keyof T]:
// PromiseSettledResult<Awaited<T[P]>>; }> 与可迭代形
// <T>(values: Iterable<T | PromiseLike<T>>):
// Promise<PromiseSettledResult<Awaited<T>>[]>），
// stage 三处调用的推断型与原成员调用全同，实现签名
// 不进公共面。
// 口径逐字保留不借去重收紧：由同一成员调用等全落
// 定（不包裹、不加 .then、不校验入参——除该调用本
// 身，同一实参引用原样传入）；argc 逐字保留，叶调
// 用到达 Promise.allSettled(values) 仍为 argc=1，
// 被 patch 的成员照常以 this 为 Promise、同 argc、
// 同一实参被调用，返回与抛错全同。结果序同输入
// 序、拒绝 reason 同一性、非 promise 入参原样
// fulfilled、空可迭代 fulfilled 空数组、非可迭代/
// 迭代器抛错保持原生拒绝 promise 行为，成员不因入
// 参拒绝而拒绝，全原样透传。
// 选形登记（统计先行，loop269 stage 复算）：同等干
// 净的确定性邻形并列或更小（Object.getPrototypeOf
// 三面三处并列、登记次取；Math.sqrt 二面四处面更
// 少、Promise.all 二面三处、Math.pow 代码二面二处
// 加 clamp-zero-cap 叶头注一处、Math.log 二面二
// 处、Date.UTC 二面十二处集中 tools/personal、
// Math.log1p 一面三处、Object.is 一面三处），登记
// 不取；定时器/全局形带返回型或 import 形异质
// （setTimeout 15/28、clearTimeout 10/22、
// randomUUID 10/16 import 名形、setInterval 7/11、
// decodeURIComponent 7/89、fetch 5/9、
// clearInterval 5/9），登记不取；更大形超干净单批
// （Buffer.from 21/73 多重载、Math.round 24/61、
// JSON.parse 38/94、Math.min 45/97、
// JSON.stringify 49/130、Math.floor 50/129、
// Date.now 54/168、Array.isArray 78/381），巨面形
// （Object.assign 113/1419、Math.ceil 117/233、
// Math.abs 119/132、Object.fromEntries 119/124、
// Number.isInteger 138/177、Object.entries
// 140/286、Object.keys 141/178、Math.max 173/384、
// Number.isFinite 186/380）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联三处（三面：
// tools/aux-social 1、tools/mcp-run 1、kernel/host
// 1），留原面登记；其余 Promise 成员为异形
// （stage/全量 代码面/处：resolve 1/6 仅叶、9/20；
// reject 1/5 仅叶、8/12；race 1/2 仅叶、12/18；
// all 2/3、7/11；any 0/0、0/0）；sites JS 零处，
// 未碰 sites。
// 零 import（Promise 全局）、不进 runtime/index 公
// 共面（同 D225 口径）。

export function promiseAllSettled<T extends readonly unknown[] | []>(
  values: T,
): Promise<{ -readonly [P in keyof T]: PromiseSettledResult<Awaited<T[P]>>; }>;
export function promiseAllSettled<T>(
  values: Iterable<T | PromiseLike<T>>,
): Promise<PromiseSettledResult<Awaited<T>>[]>;
export function promiseAllSettled(
  values: Iterable<unknown>,
): Promise<PromiseSettledResult<unknown>[]> {
  return Promise.allSettled(values);
}
