// range-error 共享叶（D243 去重）：范围错误构造
// new RangeError(EXPR) 单实参固定形内联原在 stage
// 内二面二处代码（kernel/goal-judge 1：
// createModelGoalJudge excerptChars<1 时 throw 模板串
// 消息；kernel/scheduler 1：Scheduler.every
// intervalMs<1 时 throw 模板串消息；二处 EXPR 恰求
// 值一次、throw 续接原样保留）。现收口本叶单本体，
// 二面各加一条边到本零 import 叶（../runtime 各一
// 条，goal-judge 原已有 runtime 边二条、scheduler
// 原已有 runtime 边一条），调用结构与二面导出面零
// 改，签名镜像 lib 构造签名（message 可选、options
// 可选 ErrorOptions，同 ES2022 lib 声明），stage 二
// 处调用的推断型与原构造表达式全同。元组 rest 展
// 开传参逐字保留 argc 不可省：单实参到达本体仍为
// 单 argc；JS 侧零实参/多余实参原形透传本体（本
// 体口径同原构造表达式）；被 patch 的全局构造器照
// 常以 new、同 argc、同实参被调用，返回与抛错全
// 同。本叶是普通函数非构造器（调用点原为构造表达
// 式、现为函数调用，不可再 new 本叶，stage 内无此
// 用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建错
// 误对象（不包裹、不缓存、不校验——除该构造本
// 身）；name/message/cause、instanceof
// RangeError/Error 关系、原型链、own 属性形、每次
// 调用新建实例全原样透传。唯一可见差：stack 串多
// 一帧本叶（任何抽叶皆然，消息首行与调用点帧仍
// 在，二面均无 stack 解析依赖）。
// 选形登记（统计先行，loop287 base stage 328 ts 与
// 全量 framework 693 ts 复算，剥注释代码口径，承
// D242 登记下一邻形，本轮取单实参固定形，stage 二
// 面二处收尽；全量代码十面十五处，其余八面十三处
// 不在 stage 子集，登记残留不并；并避开并行路大
// 概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、
// pages-auth、agent-chat.js、i18n）：二处以上候选
// 皆不干净——Math.log stage 二面二处、Math.sqrt
// 二面四处、Date.UTC 二面十二处皆含 tools/
// personal（或 capability 系）；new TextDecoder
// stage 四面五处实参异质；Buffer.byteLength 单实
// 参形 gateway/inbound 一处与 utf8-byte-length 叶
// 二实参形异形（该叶注释已登记留原面）。邻形登记
// 不取（Object.hasOwn 一面一处 packages/store、全
// 量五面八处，承 D201 has-own 异形登记不并；
// Object.defineProperty 非叶一面二处 analysis/
// stats、全量五面七处，descriptor 形同 set-own 叶
// 管线但 D133 已登记异形，留作下一邻形再判）。
// 异形不并：TypeError 构造 new TypeError stage
// 十面三十一处异构造器不碰；sites JS 未碰。零
// import（RangeError 全局）、不进 runtime/index
// 公共面（同 D242 口径）。

export function newRangeError(
  ...args: [message?: string, options?: ErrorOptions]
): RangeError {
  return new RangeError(...args);
}
