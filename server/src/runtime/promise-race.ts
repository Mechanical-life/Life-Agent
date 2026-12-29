// promise-race 共享叶（D222 去重）：先落定者胜
// Promise.race(EXPR) 内联原在 stage 内七面十二处代码
// 各一份（runtime/connector 3、runtime/relay 2、
// tools/tool-probe 2、tools/personal 2、server-main 1、
// access/http 1、protocol/marathon 1；十二处皆恰单
// 实参、实参皆数组字面量，数组及其元素（含 promise/
// 超时构造）原样留在调用点恰求值一次、顺序不变）。
// 现收口本叶单本体，七面各加一条边到本零 import 叶
// （runtime 内 ./ 二条、./runtime 一条、../runtime
// 四条），调用结构与七面导出面零改，签名逐字镜像
// lib 双重载（元组形 <T extends readonly unknown[]
// | []>(values: T): Promise<Awaited<T[number]>> 与
// 可迭代形 <T>(values: Iterable<T | PromiseLike<T>>):
// Promise<Awaited<T>>），stage 十二处数组字面量调用
// 的推断型与原成员调用全同，实现签名不进公共面。
// 口径逐字保留不借去重收紧：由同一成员调用竞速（不
// 包裹、不加 .then、不校验入参——除该调用本身，同一
// 数组引用原样传入）；被 patch 的成员照常以 this 为
// Promise、单实参被调用，返回与抛错全同，先落定的
// 输入落定结果、其后落定由原生机制忽略，空可迭代
// 保持 pending，非可迭代/迭代器抛错保持原生拒绝
// promise 行为。选形登记（统计先行，loop265 stage
// 复算）：同等干净的确定性邻形更小或异形
// （Promise.resolve stage 七面十处零/一实参混形、
// Array.from 七面十处二实参 mapFn 形、Promise.reject
// 四面五处、Promise.allSettled 三面三处、
// Object.getPrototypeOf 三面三处、Math.pow 三面三处、
// Math.sqrt 二面四处、Promise.all 二面三处、
// Math.log 二面二处），登记不取；更大形超干净单批
// （Math.round stage 24/61、Buffer.from 21/73 多
// 重载、JSON.parse 38/94、Math.min 45/97、
// JSON.stringify 49/130、Math.floor 50/129、
// Date.now 54/168、Array.isArray 78/381），巨面形
// （Math.ceil 113/225、Math.abs 115/128、
// Object.fromEntries 115/120、Object.assign
// 109/1367、Number.isInteger 134/173、Object.keys
// 137/174、Object.entries 136/278、Math.max
// 169/376、Number.isFinite 182/376）非干净单批，
// 登记不取。
// 异形不并：未入 stage 面同成员内联十六处（十一面：
// gateway/gateway 5、tools/team-delegate 2、tools/
// async-tool-tasks 1、tools/lsp 1、tools/mcp-run 1、
// protocol/tool-invocations 1、kernel/fiber 1、
// kernel/loop/intent 1、memory/provider 1、memory/
// service 1、sandbox/windows-job 1），留原面登记；
// 该成员的非调用提及为 buffer-alloc 叶头注一处
// （stage 与全量树）加 kernel/loop/intent 注释一处
// （仅全量树）；其余 Promise 成员为异形（stage/全量
// 代码 面/处：resolve 7/10、15/24 零/一实参混形；
// reject 4/5、11/12；all 2/3、7/11；allSettled
// 3/3、6/6；any 0/0、0/0）；sites JS 一处
// （public/agent-chat.js），未碰 sites。
// 零 import（Promise 全局）、不进 runtime/index 公共面
// （同 D221 口径）。

export function promiseRace<T extends readonly unknown[] | []>(
  values: T,
): Promise<Awaited<T[number]>>;
export function promiseRace<T>(
  values: Iterable<T | PromiseLike<T>>,
): Promise<Awaited<T>>;
export function promiseRace(
  values: Iterable<unknown>,
): Promise<unknown> {
  return Promise.race(values);
}
