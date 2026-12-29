// math-random 共享叶（D219 去重）：[0, 1) 均匀随机数
// Math.random() 内联原在 stage 内三面六处代码各一份
// （protocol/server 4、kernel/event-log 1、
// runtime/volunteer 1；六处皆恰零实参、皆续接
// .toString(36).slice(...) 取随机后缀——server 四处
// slice(2, 8)、event-log 与 volunteer 各一处
// slice(2, 10)，新旧两形皆无实参求值、Math 全局与其
// random 成员恰读一次、皆为 this 为 Math 且实参个数
// 为零的成员调用，续接与周围模板串/拼接原样保留）。
// 现收口本叶单本体，三面各加一条边到本零 import 叶
// （../runtime 二条、runtime 内 ./ 一条），调用结构与
// 三面导出面零改，签名 (): number 与原 lib 型一致。
// 口径逐字保留不借去重收紧：由同一成员调用取数（不播
// 种、不做范围校验、不校验入参——除该调用本身）；被
// patch 的成员照常以 this 为 Math、零实参被调用，返回
// 与抛错全同。选形登记（统计先行）：同等干净的确定性
// 邻形更小或单面（Math.sqrt stage 二面四处、Math.sign
// 一面一处、String.fromCharCode 一面一处），登记不取。
// 异形不并：该函数作默认参数引用传递（全量树
// gateway/gateway 一处 rand = Math.random，未入
// stage，该处不调用）；未入 stage 面同式内联二处
// （二面：kernel/loop/edit 1、
// skills/official-pack-files 1），留原面登记；其余
// Math 成员为异形、实参形各异（stage/全量 面/处：
// floor 50/129、128/313；ceil 110/219、139/287；
// round 24/61、75/266；abs 112/125、166/368；max
// 166/370、269/681；min 45/97、127/289；pow 3/3 含
// clamp-zero-cap 叶头注一处、15/43；sqrt 2/4、
// 15/54；sign 1/1、6/9；trunc 已是 D211 叶
// runtime/math-trunc，stage 残留一面二处即叶头加
// 本体）；sites JS 一面十五处（public/agent-chat.js），
// 未碰 sites。
// 零 import（Math 全局）、不进 runtime/index 公共面
// （同 D218 口径）。

export function mathRandom(): number {
  return Math.random();
}
