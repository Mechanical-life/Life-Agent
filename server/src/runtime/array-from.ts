// array-from 共享叶（D225 去重）：Array.from({ length },
// mapFn) 二实参内联原在 stage 内七面十处代码各一份
// （runtime/eco-growth 1、tools/mcp 1、tools/builtins
// 1、tools/personal 2、kernel/automations 2、kernel/
// loop/prompt-versions 1、analysis/office 2；两实参表
// 达式原样留在调用点恰求值一次、顺序不变）。现收口本
// 叶单本体，七面各加一条边到本零 import 叶（runtime
// 内 ./ 一条、../runtime 五条、../../runtime 一
// 条），调用结构与七面导出面零改，签名逐字镜像 lib
// 双重载（ES2022 口径、lib 序：<T>(iterable:
// Iterable<T> | ArrayLike<T>): T[] 与 <T, U>(iterable:
// Iterable<T> | ArrayLike<T>, mapfn: (v: T, k: number)
// => U, thisArg?: any): U[]），stage 十处调用的推断型
// 与原成员调用全同，实现签名不进公共面。
// 口径逐字保留不借去重收紧：由同一成员调用建数组（不
// 包裹、不校验入参——除该调用本身）；argc 逐字保留，
// 一实参叶调用到达 Array.from(iterable) 仍为 argc=1、
// 二实参到达 Array.from(iterable, mapfn) 仍为 argc=2、
// 三实参到达 Array.from(iterable, mapfn, thisArg) 仍为
// argc=3，实参引用同一；被 patch 的成员照常以 this 为
// Array、同 argc 被调用，返回与抛错全同。mapFn 由成员
// 本身以同 (value, index) 对与 thisArg 口径调用，可迭
// 代/array-like 转换、空洞、length 强转与抛错全原样透
// 传。定型数组的 from 成员（如 tools/personal 的
// Float32Array.from）为异成员不碰（lookbehind 守卫）。
// 选形登记（统计先行，loop268 stage 复算）：同等干净
// 的确定性邻形更小（Promise.allSettled 三面三处、
// Object.getPrototypeOf 三面三处、Math.pow 代码二面
// 二处加 clamp-zero-cap 叶头注一处、Promise.all 二面
// 三处、Math.sqrt 二面四处、Math.log 二面二处、
// Date.UTC 二面十二处集中 tools/personal），登记不
// 取；定时器/全局形带返回型或 import 形异质
// （setTimeout 15/28、clearTimeout 10/22、randomUUID
// 10/16 import 名形、setInterval 7/11、
// decodeURIComponent 7/89、fetch 5/9、clearInterval
// 5/9），登记不取；更大形超干净单批（Buffer.from
// 21/73 多重载、Math.round 24/61、JSON.parse 38/94、
// Math.min 45/97、JSON.stringify 49/130、Math.floor
// 50/129、Date.now 54/168、Array.isArray 78/381），巨
// 面形（Object.assign 112/1406、Math.ceil 116/231、
// Math.abs 118/131、Object.fromEntries 118/123、
// Number.isInteger 137/176、Object.entries 139/284、
// Object.keys 140/177、Math.max 172/382、
// Number.isFinite 185/379）非干净单批，登记不取。
// 异形不并：未入 stage 面同成员内联三十六处（十六
// 面：browser/session 2、kernel/chain-limits 1、
// runtime/uploads 2、tools/capability56 10、tools/
// capability59 3、tools/capability61 1、tools/
// capability112 2、tools/capability114 1、tools/
// capability115 4、tools/capability131 1、tools/
// capability135 3、tools/capability136 1、tools/
// capability157 1、tools/capability158 1、tools/media
// 1、tools/osint 2），留原面登记；其余 Array 成员为异
// 形（stage/全量 代码面/处：isArray 78/381、230/901；
// of 0/0、0/0）；sites JS 二十四处七面，未碰 sites。
// 零 import（Array 全局）、不进 runtime/index 公共面
// （同 D224 口径）。

export function arrayFrom<T>(iterable: Iterable<T> | ArrayLike<T>): T[];
export function arrayFrom<T, U>(
  iterable: Iterable<T> | ArrayLike<T>,
  mapfn: (v: T, k: number) => U,
  thisArg?: any,
): U[];
export function arrayFrom(
  ...args: [
    iterable: Iterable<unknown> | ArrayLike<unknown>,
    mapfn?: (v: unknown, k: number) => unknown,
    thisArg?: unknown,
  ]
): unknown[] {
  if (args.length === 1) return Array.from(args[0]);
  if (args.length === 2) return Array.from(args[0], args[1]!);
  return Array.from(args[0], args[1]!, args[2]);
}
