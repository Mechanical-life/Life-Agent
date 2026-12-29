// parse-int-value 共享叶（D213 去重）：显式进制整数前缀解析
// parseInt(EXPR, radix) 内联原在 stage 内四面六处各一份
// （tools/aux-fetch 1、tools/aux-video 2、
// protocol/server 1、skills/doc 2；六处皆恰双实参、进制
// 皆字面量 16 四处 / 10 两处，无零实参/单实参/多实参形，
// EXPR 含局部 h/body 与切片 body.slice(2)/body.slice(1)/
// body，新旧两形 EXPR 恰求值一次、parseInt 全局恰读一次、
// 皆为 this 为 undefined 的普通调用，续接
// safeCodePoint82(...) 实参 / 三元分支赋 cp/code /
// String.fromCodePoint(...) 实参原样保留）。现收口本叶单
// 本体，四面各加一条边到本零 import 叶（../runtime 四
// 条），调用结构与四面导出面零改，签名
// (string: string, radix?: number): number，与原 lib 型
// 一致。口径逐字保留不借去重收紧：由同一调用做整数前缀
// 解析（跳前导空白与符号、0x 前缀仅进制 16 或省略/0 时
// 认、进制出 2..36 得 NaN、首个非法数字处停、空/非法得
// NaN、-0 保留、字符串实参经 ToString 强制转换、进制经
// ToInt32 强制转换、toString/Symbol.toPrimitive 与进制
// valueOf 照原样被调用、Symbol/BigInt 字符串实参抛
// TypeError）；不校验入参（除该调用本身）。
// 异形不并：Number.parseInt 成员形（stage 零处 / 全量树
// 两面两处，读 Number 成员）；parseFloat 浮点形（stage
// 零处 / 全量树一面一处，文法不同）；未入 stage 面同式
// 内联五十一次（十三面：tools/capability49 14、
// tools/capability62 9、tools/capability50 7、
// tools/capability61 5、skills/official-pack-files 4、
// sandbox/runner 3、tools/capability55 2、
// access/wire-names 2、tools/og-preview 1、
// tools/capability113 1、access/ssrf-pin 1、
// access/tool-args-repair 1、kernel/redact 1），留原面
// 登记；sites JS 二十二处四文件，未碰 sites。
// 零 import（parseInt 全局）、不进 runtime/index 公共面
// （同 D212 口径）。

export function parseIntValue(string: string, radix?: number): number {
  return parseInt(string, radix);
}
