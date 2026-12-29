// object-from-entries 共享叶（D262 去重，承 D261 登记
// 下一候选、统计先行取最高频干净形）：条目迭代建对象
// `Object.fromEntries(EXPR)` 一实参固定形内联原在 stage
// 内八面十三处代码（skills/store 6：版本正文表
// byVersion map 后 String(v) 键、assignments map 后
// rows 拷贝、testRuns/triggerEvals 两 Map 直传、
// autoApplyByBot map 加嵌套 rows 内层一处；gateway/
// platform、kernel/automations、kernel/loop/emotion、
// memory/dreaming、packages/store、runtime/
// bot-profiles、runtime/eco 各 1：平台 KV map 直传后
// prettyJson、statsById map 后 stats 拷贝、states
// Map 直传后 JSON.stringify、entries 排序 map 后
// 递归 sorted 规范化、enablement map 后 rows 拷贝、
// profiles/mail 两 Map 直传；十三处皆恰一实参、EXPR
// 恰求值一次、续接原样保留——赋值、属性值、return、
// prettyJson/JSON.stringify/structuredCloneValue
// 实参、嵌套内层调用皆不改）。现收口本叶单本体，八面
// 各加一条边到本零 import 叶（../runtime 五条、
// ../../runtime 一条、runtime 内 ./ 二条；八面原皆
// 已有 runtime 边），调用结构与八面导出面零改，签名
// 逐字镜像 lib 双重载（ES2019 口径、lib 序：
// <T = any>(entries: Iterable<readonly [PropertyKey,
// T]>) 回 { [k: string]: T } 与 (entries:
// Iterable<readonly any[]>) 回 any），十三处调用的
// 推断型与原成员调用全同，实现签名不进公共面。元组
// rest 展开传参逐字保留 argc 不可省：一实参到达成员
// 调用仍为一 argc；JS 侧零/多余实参原形透传成员
// （本体按同一口径解释——零实参同原调用抛错、多余
// 实参本体忽略）；被 patch 的成员照常以 this 为
// Object、同 argc、同实参被调用，返回与抛错全同，
// 成员属性每调用恰读一次同原形。
// 口径逐字保留不借去重收紧：由同一成员调用建对象
// （不包裹、不缓存、不校验——除该调用本身）；结果为
// 原型 Object.prototype 的新普通对象，自有可枚举、
// 可写、可配置属性，键经 ToPropertyKey 强转（数字键
// 转字符串、Symbol 键保留、对象键走
// Symbol.toPrimitive/valueOf/toString）、
// "__proto__" 建自有属性不改原型（automations 既有
// 注释口径）、重复键后值胜出、键序整数样键升序后
// 插入序；迭代器协议、条目 "0"/"1" 读取、getter/
// Proxy/生成器抛错与迭代器关闭全原样透传；
// null/undefined/非可迭代、条目非对象抛同一
// TypeError。唯一可见差：抛错时 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，八面均无
// stack 解析依赖）。
// 选形登记（统计先行，loop305 stage 362 ts 与全量
// framework 731 ts 以 TS AST 复算，明细
// stats306.txt，本轮取一实参成员形，stage 非并行非
// 叶八面十三处全收；本形残留 stage 并行面 139 处
// （capability 系为主）、全量非并行非叶另五面六处
// 不在 stage 子集（tools/create-document 2、
// kernel/loop/answer-cache、protocol/audit、tools/
// media、tools/output-tools 各 1），登记残留不并；
// 并避开并行路大概率改动面 server-main、tools/
// personal、tools/builtins、tool-catalog、registry
// 系、capability 系、pages-auth、agent-chat.js、
// i18n）：Math.ceil 8/10、Buffer.from 一实参 9/10
// 含 buffer-from 叶本体、fetch 二实参 4/7、Date.UTC
// 三实参 stage 1/5、new Intl.DateTimeFormat 二实参
// stage 3/5，登记下一候选不碰；更大形超干净单批
// （Math.round 21/56、JSON.parse 36/83、Math.min
// 二实参 42/72、JSON.stringify 43/117、Math.floor
// 45/121、Date.now 50/147、Array.isArray 78/360），
// 巨面形（Object.entries/keys、Number.isInteger/
// isFinite、Object.assign、new Set/Map 零实参等）
// 非干净单批；sites JS 未碰。零 import（Object
// 全局）、不进 runtime/index 公共面（同 D261 口径）。

export function objectFromEntries<T = any>(
  entries: Iterable<readonly [PropertyKey, T]>,
): { [k: string]: T };
export function objectFromEntries(entries: Iterable<readonly any[]>): any;
export function objectFromEntries(
  ...args: [entries: Iterable<readonly any[]>]
): any {
  return Object.fromEntries(...args);
}
