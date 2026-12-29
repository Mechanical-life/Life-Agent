// date-parse 共享叶（D215 去重）：日期字符串解析为纪元毫秒
// Date.parse(EXPR) 内联原在 stage 内六面七处各一份
// （access/http 1、memory/mirror 1、packages/agent-package 1、
// runtime/eco 2、runtime/eco-growth 1、tools/aux-archive 1；
// 七处皆恰单实参，无零实参/多实参形，EXPR 含局部 raw 两处、
// m.at、at as string、row.expiresAt、match[3]!、
// raw.createdAt，新旧两形 EXPR 恰求值一次、Date 全局与其
// parse 成员恰读一次、皆为 this 为 Date 的成员调用，续接
// 与当前时刻的 </<= 比较、numberIsNaN 包裹、
// Number.isFinite 判定与 && / || 守卫原样保留）。现收口
// 本叶单本体，六面各加一条边到本零 import 叶（../runtime
// 四条、runtime 内两面 ./ 两条），调用结构与六面导出面
// 零改，签名 (value: string): number 与原 lib 型一致，
// 单实参调用到达成员时仍恰一实参。口径逐字保留不借去重
// 收紧：由同一成员调用做解析（实参经 ToString 强制转换、
// 对象 toString 与 Symbol.toPrimitive 照原样被调用、
// Symbol 实参抛 TypeError、不可解析输入得 NaN、ISO 与
// 实现定义格式走同一引擎路径）；不校验入参（除该调用
// 本身）。
// 异形不并：new Date(EXPR) 构造形（stage 十五面五十
// 一处 / 全量树四十七面一百五十四处，返回 Date 对象且
// 零/多实参形并存）；Date.UTC 分量形（stage 二面十二处 /
// 全量十六面八十二处）；Date.now 时钟形（stage 五十四面
// 一百六十八处 / 全量一百二十四面三百四十处）；
// .getTime() 方法形（stage 七面十一处 / 全量十三面
// 十九处）；未入 stage 面同式内联二十处（十面：
// tools/capability119 7、tools/capability55 3、
// tools/capability62 3、tools/aux-social 1、
// tools/capability50 1、tools/capability116 1、
// tools/capability120 1、access/capabilities 1、
// access/capability-runtime 1、kernel/router 1），留原面
// 登记；number-is-nan 叶头注提及本形一次（注释非调用，
// 未动）；sites JS 一处一文件，未碰 sites。
// 零 import（Date 全局）、不进 runtime/index 公共面
// （同 D214 口径）。

export function dateParse(value: string): number {
  return Date.parse(value);
}
