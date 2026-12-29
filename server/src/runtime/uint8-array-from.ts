// uint8-array-from 共享叶（D240 去重）：字节数组构造
// Uint8Array.from 二实参固定形内联原在 stage 内一面
// 一处代码（skills/doc 1：decodeBlobsForScan 对
// atobValue 解出的二进制串 bin 以 charCodeAt 映射成
// 字节数组，两实参表达式原样留在调用点恰求值一次、
// 顺序不变，外层 try/catch 与后续 TextDecoder 解码
// 链原样保留）。现收口本叶单本体，该面加一条边到本
// 零 import 叶（../runtime 一条，该面原已有 runtime
// 边九条），调用结构与该面导出面零改，签名逐字镜像
// lib 四重载（ES2022 口径：ArrayLike 与 Iterable 两
// 入口各一无映射形、一映射形，映射形带可选 thisArg），
// stage 一处调用的推断型与原成员调用全同，实现签名
// 不进公共面。元组 rest 展开传参逐字保留 argc 不可
// 省：零实参原形抛 TypeError、显式 undefined 映射
// 参走无映射口径、多余实参原形忽略，展开使叶调用
// 到达本体仍为同 argc、同实参引用与顺序；被 patch
// 的成员照常以 this 为 Uint8Array、同 argc、同实参
// 被调用，返回与抛错全同（实现内类型断言仅为让
// rest 元组过 tsc，emit 后即同一成员调用形）。
// 口径逐字保留不借去重收紧：由同一成员调用建字节
// 数组（不包裹、不校验入参——除该调用本身）；
// mapFn 由成员本身以同 (value, index) 对与 thisArg
// 口径调用，可迭代/array-like 转换、length 强转、
// 元素 ToNumber 与模 256 截断、抛错全原样透传。
// 选形登记（统计先行，loop283 stage 与全量 690
// 复算，承 D239 登记下一邻形，本轮取 Uint8Array.from
// 固定形，stage 与全量皆一面一处收尽，残留仅本叶
// 本体一处；并避开并行路大概率改动面 tools/personal、
// tools/builtins、tool-catalog、registry、capability
// 系、pages-auth、agent-chat.js、i18n）：btoa 编码
// 方向 stage 与全量皆零处无内联可收；二处以上候选
// 皆不干净——Math.log stage 二面二处、Math.sqrt
// 二面四处、Date.UTC 二面十二处皆含 tools/personal
// （或 capability 系）；Object.defineProperty 代码
// 一面二处加 set-own 叶本体一处（三实参形，D133
// 已登记留原面）；Reflect.apply 一面二处异质
// （persist-guard 叶内）；Buffer.byteLength 代码
// 一面一处加 utf8-byte-length 叶三处。邻形登记不取
// （Object.hasOwn 一面一处 packages/store、全量
// 五面八处，承 D201 has-own 异形登记不并；
// new TextEncoder 构造器形代码一面一处
// tools/rich-card，留作下一邻形）。
// 异形不并：其余定型数组 from 成员（Int32Array 等）
// stage 与全量皆零处、异成员不碰；Array.from 已由
// D225 array-from 叶收口；sites JS 该形零处，未碰
// sites。零 import（Uint8Array 全局）、不进
// runtime/index 公共面（同 D239 口径）。

export function uint8ArrayFrom(
  arrayLike: ArrayLike<number>,
): Uint8Array<ArrayBuffer>;
export function uint8ArrayFrom<T>(
  arrayLike: ArrayLike<T>,
  mapfn: (v: T, k: number) => number,
  thisArg?: any,
): Uint8Array<ArrayBuffer>;
export function uint8ArrayFrom(
  elements: Iterable<number>,
): Uint8Array<ArrayBuffer>;
export function uint8ArrayFrom<T>(
  elements: Iterable<T>,
  mapfn?: (v: T, k: number) => number,
  thisArg?: any,
): Uint8Array<ArrayBuffer>;
export function uint8ArrayFrom(
  ...args: [
    elements: Iterable<unknown> | ArrayLike<unknown>,
    mapfn?: ((v: unknown, k: number) => number) | undefined,
    thisArg?: unknown,
  ]
): Uint8Array<ArrayBuffer> {
  return (Uint8Array.from as (...a: unknown[]) => Uint8Array<ArrayBuffer>)(
    ...args,
  );
}
