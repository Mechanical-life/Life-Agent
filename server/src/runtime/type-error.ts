// type-error 共享叶（D255 去重，承 D254 登记下一
// 候选、D243 range-error 同族）：类型错误构造
// new TypeError(EXPR) 单实参固定形内联原在 stage
// 内十面三十一处代码（gateway/budget 3：BudgetGate
// 数值/windowMs/now 校验 throw；kernel/egress 1：
// summarizeEgress events 非数组 throw；kernel/
// event-log 7：sessionId/turnIndex/events/非序列化
// 事件/audit query 校验 throw；kernel/goal-judge
// 1：model 非函数 throw，与 D243 range-error 同面；
// kernel/scheduler 5：option/时间/时钟/id/callback
// 校验 throw，与 D243/D251/D254 同面；protocol/
// briefing 2：corrupt briefing 文件/记录 throw；
// protocol/queue 3：now/hangingAfterMs/approve
// 入参校验 throw；runtime/models 5：catalog/fitTier
// ramGB 与 totalRamGB/planLocalModels snapshot 与
// bestFor cat 校验 throw；runtime/probe 2：machine
// snapshot 形状校验 throw；tools/aux-batch 2：
// tasks 非数组 promiseReject 实参 + schedule task
// 无 run() throw，与 D251/D254 同面；三十一处 EXPR
// 皆 string 字面量或模板串、恰求值一次，三十处
// throw 续接、一处 reject 续接原样保留）。现收口
// 本叶单本体，十面各加一条边到本零 import 叶
// （../runtime 八条、runtime 内 ./ 二条），调用结构
// 与十面导出面零改，签名镜像 lib 构造签名（message
// 可选、options 可选 ErrorOptions，同 ES2022 lib
// 声明），三十一处调用的推断型与原构造表达式全
// 同。元组 rest 展开传参逐字保留 argc 不可省：单
// 实参到达本体仍为单 argc；JS 侧零实参/多余实参
// 原形透传本体（本体口径同原构造表达式，options
// cause 照常生效）；被 patch 的全局构造器照常以
// new、同 argc、同实参被调用，返回与抛错全同。
// 本叶是普通函数非构造器（调用点原为构造表达式、
// 现为函数调用，不可再 new 本叶，stage 内无此用
// 法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建错
// 误对象（不包裹、不缓存、不校验——除该构造本
// 身）；name/message/cause、instanceof
// TypeError/Error 关系、原型链、own 属性形、每次
// 调用新建实例全原样透传。唯一可见差：stack 串多
// 一帧本叶（任何抽叶皆然，消息首行与调用点帧仍
// 在，十面均无 stack 解析依赖）。
// 选形登记（统计先行，loop298 stage 350 ts 与全量
// framework 719 ts 复算，raw 文本口径、三十一处
// 逐处核为代码行，明细 stats299.txt，承 D254 登
// 记下一候选，本轮取单实参固定形，stage 十面三
// 十一处收尽；全量二十三面七十三处，其余十三面
// 四十二处不在 stage 子集，登记残留不并；并避开
// 并行路大概率改动面 tools/personal、tools/
// builtins、tool-catalog、registry、capability
// 系、pages-auth、agent-chat.js、i18n、
// server-main）：二处以上候选皆不干净——
// decodeURIComponent 七面八十九处集中 protocol/
// server 八十三处登记下一候选；new Promise 十三
// 面十六处含 personal/server-main、fetch 五面九
// 处含 server-main 二处、randomUUID 十面十六处含
// server-main、new Map 二十三面四十六处、方法形
// .localeCompare 十面十六处含 builtins/registry-
// meta、.toUpperCase() 十一面十六处含 server-
// main/personal 皆超单批、异形或非全局函数。异形
// 不并：RangeError 构造已 D243、new Error 四十九
// 面二百九十八处超单批不碰；sites JS 未碰。零
// import（TypeError 全局）、不进 runtime/index
// 公共面（同 D243 口径）。

export function newTypeError(
  ...args: [message?: string, options?: ErrorOptions]
): TypeError {
  return new TypeError(...args);
}
