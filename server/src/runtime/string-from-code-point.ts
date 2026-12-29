// string-from-code-point 共享叶（D214 去重）：单码点转字符串
// String.fromCodePoint(EXPR) 内联原在 stage 内五面七处各一份
// （tools/aux-fetch 1、tools/aux-video 1、tools/personal 2、
// protocol/server 2、skills/doc 1；七处皆恰单实参，无零实参/
// 多实参形，EXPR 含局部 n/cp/code、Number(n)/Number(d) 强制
// 转换与 parseIntValue(h, 16)，新旧两形 EXPR 恰求值一次、
// String 全局与其成员恰读一次、皆为 this 为 String 的成员
// 调用，续接三元分支与 replace 回调返回原样保留）。现收口
// 本叶单本体，五面各加一条边到本零 import 叶（../runtime
// 五条），调用结构与五面导出面零改，签名保留 lib 可变参形
// (...codePoints: number[]): string，单实参调用到达成员时
// 仍恰一实参。口径逐字保留不借去重收紧：由同一成员调用做
// 码点转换（实参经 ToNumber 强制转换、valueOf 与
// Symbol.toPrimitive 照原样被调用、非整数 / 负数 / 大于
// 0x10FFFF / NaN / Infinity 抛 RangeError、代理码点
// D800-DFFF 得孤代理、NUL 与星平面码点保留）；不校验入参
// （除该调用本身）。
// 异形不并：String.fromCharCode UTF-16 码元形（stage 一面
// 一处 / 全量树七面十处，码元口径不同）；未入 stage 面同式
// 内联十三处（七面：tools/capability50 3、
// tools/capability55 3、tools/capability61 2、
// access/wire-names 2、tools/capability49 1、
// tools/capability62 1、tools/og-preview 1），留原面登记；
// parse-int-value 叶头注提及本形一次（注释非调用，未动）；
// sites JS 一处一文件，未碰 sites。
// 零 import（String 全局）、不进 runtime/index 公共面
// （同 D213 口径）。

export function stringFromCodePoint(...codePoints: number[]): string {
  return String.fromCodePoint(...codePoints);
}
