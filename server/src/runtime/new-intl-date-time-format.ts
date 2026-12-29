// new-intl-date-time-format 共享叶（D265 去重，
// 承 D264 登记下一候选、统计先行取最高频未收口
// 干净形）：Intl 日期时间格式构造器二实参固定形
// 内联原在 stage 内三面五处代码（kernel/loop/
// agent-loop 2：时区校验试构造后丢弃、sv-SE 拼
// 当前时刻墙钟串；tools/arg-repair 2：en-US 取
// formatToParts 墙钟分量、时区校验试构造后回
// trim 串；gateway/platform 1：en-CA 取
// formatToParts 日键，选项含条件 timeZone 展开；
// 五处皆恰二实参、无 spread 实参、两实参各恰
// 求值一次且序不变、续接原样保留——try/catch、
// .format、.formatToParts、赋值皆不改）。现收口
// 本叶单本体，三面各加一条边到本零 import 叶
// （agent-loop ../../runtime、余二面 ../runtime；
// 三面原皆已有 runtime 边），调用结构与三面导出
// 面零改，签名元组 rest [locales?:
// Intl.LocalesArgument, options?:
// Intl.DateTimeFormatOptions] 与返回
// Intl.DateTimeFormat 逐字镜像 TS lib
// DateTimeFormatConstructor 构造签名，五处推断型
// 与原构造调用全同。元组 rest 展开传参逐字保留
// argc 不可省：二实参到达构造调用仍为二 argc；
// JS 侧零/一/多余实参原形透传本体（本体按同一
// 口径解释——零/一实参同原构造、多余实参本体
// 忽略）；被 patch 的 Intl.DateTimeFormat 照常以
// new 语义被调用（this 为以其 prototype 为原型
// 的新对象、同原形）、同 argc、同实参身份，返回
// 对象身份与同步抛错全同，Intl 全局绑定与
// DateTimeFormat 属性每调用各恰读一次同原形
// （import 后 patch 照常生效）。
// 口径逐字保留不借去重收紧：构造由同一构造调用
// 做（locales 串/数组/Locale 身份原样、options
// 对象身份原样且其 getter 由本体按原序读取、
// timeZone/hourCycle/分量选项语义全同、非法
// locale/时区/选项得同一抛错）；不包裹、不缓存、
// 不校验入参、不预读 options（除该调用本身）。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，三面
// 均无 stack 解析依赖）。
// 选形登记（统计先行，loop308 stage 373 ts 与
// 全量 framework 737 ts 以 TS AST 复算，明细
// stats309.txt，本轮取二实参构造器形，stage 非
// 并行非叶三面五处全收；本形残留 stage 并行面
// tools/personal 11 与 capability 系 8、全量另
// tools/tz-format 1 不在 stage 子集与 capability
// 系另 5，登记残留不并；并避开并行路大概率改动
// 面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、
// capability 系、pages-auth、agent-chat.js、
// i18n、cap 的 kernel/loop/golden 新文件）：
// Buffer.from 一实参 stage 9/10 含 buffer-from
// 既有叶本体 spread（残留八面九处属既有叶扩展
// 非新建）、Math.max 一实参 stage 4/5 与
// Math.min 一实参 3/4 皆全 spread 形非固定实参、
// Object.freeze 一实参 stage 2/5 含 object-freeze
// 既有叶本体（残留属既有叶扩展）、Date.UTC 三
// 实参 stage 1/5（单面），皆登记不取；new Array
// 一实参 stage 3/4 登记下一候选；更大形超干净
// 单批（Math.round、JSON.parse、Math.min 二实
// 参、JSON.stringify、Math.floor、Date.now、
// Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、Object.assign、new
// Set/Map 零实参等）非干净单批；sites JS 未碰。
// 零 import（Intl 全局）、不进 runtime/index
// 公共面（同 D264 口径）。

export function newIntlDateTimeFormat(
  ...args: [locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions]
): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(...args);
}
