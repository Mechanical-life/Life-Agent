// new-map 共享叶（D258 去重，承 D257 登记下一
// 候选）：条目可迭代入参建表
// `new Map(EXPR)` 一实参固定形内联原在 stage 内
// 十六面三十二处代码（memory/mirror、skills/
// store 各 4；kernel/loop/checkpoints、packages/
// agent-package、packages/store 各 3；gateway/
// platform、kernel/event-log、protocol/server、
// tools/mcp 各 2；kernel/loop/agent-loop、
// kernel/loop/interview、kernel/loop/prompt-
// versions、kernel/team-dispatch、protocol/
// briefing、skills/teach、tools/aux-video 各 1；
// 三十二处皆恰一实参、EXPR 恰求值一次、续接
// 原样保留，其中 skills/teach 一处带显式类型
// 实参 <string, TeachCardSectionKey>，其余靠
// 条目推断 K/V）。现收口本叶单本体，十六面各
// 加一条边到本零 import 叶（../runtime 十二条、
// ../../runtime 四条；十六面原皆已有 runtime
// 边），调用结构与十六面导出面零改，签名镜像
// lib MapConstructor 的一实参双重载（条目数组
// readonly (readonly [K, V])[] 与可迭代
// Iterable<readonly [K, V]>，皆可 null、返回
// Map<K, V>），三十二处调用的推断型与原内联
// 全同。元组 rest 展开传参逐字保留 argc 不可
// 省：一实参到达本体仍为一 argc；JS 侧零/多余
// 实参原形透传本体（本体口径同原内联，零实参
// 得空表、多余实参忽略照常）；被 patch 的全局
// Map 照常以同 argc、同实参被 new 调用，返回
// 身份与抛错本体全同。
// 口径逐字保留不借去重收紧：由同一构造器按条
// 目迭代建表（入参 null/undefined 得空表、迭代
// 顺序即插入顺序、同键后值覆盖且位置不移、键
// 按 SameValueZero 比较（NaN 同键、+0/-0 同键
// 且键归一 +0）、条目非对象抛 TypeError、不可
// 迭代入参抛 TypeError、迭代中途抛错原样上
// 抛）；不校验入参、不预清洗、不 catch（除该
// 调用本身）；回全新 Map（instanceof Map、原
// 型链同原内联，与入参表互不共享条目存储，
// 键/值身份透传）。唯一可见差：抛错 stack 串
// 多一帧本叶（任何抽叶皆然，消息首行与调用点
// 帧仍在，十六面均无 stack 解析依赖）。
// 选形登记（统计先行，loop301 stage 356 ts 与
// 全量 framework 725 ts 以 TS AST 复算，明细
// stats302.txt，本轮取一实参条目形，stage 十九
// 面三十六处收十六面三十二处；全量三十六面六
// 十二处，其余二十面三十处不在 stage 子集或属
// 并行面，登记残留不并；并避开并行路大概率改
// 动面 server-main（2 处）、tools/pipeline
// （1 处）、tools/registry-meta（1 处）、
// tools/personal、tools/builtins、tool-catalog、
// capability 系、pages-auth、agent-chat.js、
// i18n）：异形不并——new Map 零实参空表形
// stage 六十五面二百一十八处、全量一百七十六
// 面四百五十处，登记残留；其余 Map 成员为实例
// 方法异形；更大形超干净单批（Math.round
// 24/61、JSON.parse 39/95、Math.min 二实参
// 43/81、JSON.stringify 46/123、Math.floor
// 46/123、Date.now 53/167、Array.isArray
// 80/382），巨面形（Math.ceil 145/289、Math.
// abs 147/160、Object.fromEntries 147/152、
// Object.entries 169/344、Object.keys
// 169/202、Number.isInteger 167/206、Math.max
// 二实参 200/422、Number.isFinite 215/412、
// Object.assign 二实参 141/1783）非干净单批，
// 登记不取；new Promise 一实参 17/35、fetch
// 二实参 5/8 含 server-main，登记下一候选；
// sites JS 未碰。零 import（Map 全局）、不进
// runtime/index 公共面（同 D257 口径）。

export function newMap<K, V>(
  ...args: [entries: readonly (readonly [K, V])[] | null]
): Map<K, V>;
export function newMap<K, V>(
  ...args: [iterable: Iterable<readonly [K, V]> | null]
): Map<K, V>;
export function newMap(
  ...args: [entries: Iterable<readonly [unknown, unknown]> | null]
): Map<unknown, unknown> {
  return new Map(...args);
}
