// date-utc 共享叶（D267 去重，承 D266 登记下一
// 候选、统计先行核实）：UTC 分量转纪元毫秒
// `Date.UTC(y, m, d)` 三实参固定形内联原在
// stage 内单面五处代码（tools/arg-repair 5：
// 周X 形以 wall 年/月-1/日建 UTC 午夜取
// getUTCDay、X月X日形 explicit 与 wall 两
// UTC 午夜比较定顺延一年、相对日形 wall 日
// +dayOffset 与周X 已过形 wall 日+7 两处建
// target Date；五处皆恰三实参、无 spread
// 实参、实参皆 number 且恰求值一次、续接原样
// 保留——newDateValue 包裹、getUTCDay、<
// 比较与 explicit.y+=1 皆不改）。现收口本叶
// 单本体，单面加一条边到本零 import 叶
// （../runtime；该面原已有 runtime 边），调用
// 结构与导出面零改，签名元组 rest
// [year: number, monthIndex: number,
// date: number] 与返回 number 逐字镜像 TS lib
// DateConstructor.UTC 三实参形（UTC(year:
// number, monthIndex: number, date?: number,
// ...): number），五处推断型与原成员调用全同。
// 元组 rest 展开传参逐字保留 argc 不可省：
// 三实参到达成员调用仍为三 argc；JS 侧零/一/
// 二/多余实参原形透传成员（本体按同一口径
// 解释——缺省分量按 0/1 补、多余实参本体
// 照常解释时分秒毫秒）；被 patch 的成员照常
// 以 this 为 Date、同 argc、同实参身份被
// 调用，返回与同步抛错全同，Date 全局绑定与
// UTC 成员每调用各恰读一次同原形（import 后
// patch 照常生效）。
// 口径逐字保留不借去重收紧：UTC 换算由同一
// 成员调用做 ToNumber/ToIntegerOrInfinity
// 强制转换（0–99 年映射 1900–1999、月/日
// 越界归一含日 0 上月末与月 12 次年、小数
// 截断、NaN/±Infinity 得 NaN、数字字符串/
// null/true/false/[]/[x] 强制转换、对象
// valueOf/Symbol.toPrimitive 照原样被调用
// 且抛错身份透传、Symbol/BigInt 抛
// TypeError）；不包裹、不缓存、不校验入参、
// 不预读实参（除该调用本身）。唯一可见差：
// 同步抛错的 stack 串多一帧本叶（任何抽叶
// 皆然，消息首行与调用点帧仍在，该面无 stack
// 解析依赖）。
// 选形登记（统计先行，loop310 stage 377 ts
// 与全量 framework 741 ts 以 TS AST 复算，
// 明细 stats311.txt，本轮取三实参成员形，
// stage 非并行非叶单面五处全收；本形残留
// stage 并行面 22 处（capability49 14、
// tools/personal 6、capability161 1、
// capability61 1）、全量非并行非叶另 kernel/
// outbound-guard 1 不在 stage 子集，登记
// 残留不并；同面 naiveIso 的 Date.UTC 六
// 实参形 1 处元数不同不并；并避开并行路
// 大概率改动面 server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// capability 系、pages-auth、agent-chat.js、
// i18n、golden 系）：Buffer.from 一实参
// stage 9/10 含 buffer-from 既有叶本体
// spread（残留八面九处属既有叶扩展非新建）、
// Math.max 一实参 stage 4/5 与 Math.min
// 一实参 3/4 皆全 spread 形非固定实参、
// Object.freeze 一实参 stage 2/5 含
// object-freeze 既有叶本体（残留
// defaults307 四处属既有叶扩展）、new Date
// 一实参 stage 4/4 含两既有叶本体 spread，
// 皆登记不取；下一候选登记 new Uint8Array
// 一实参 stage 1/3（tools/aux-video-parse
// 单面三处、全量 filt 2/8 含 runtime/
// image-decode 7 非 stage 子集）；更大形超
// 干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify、
// Math.floor、Date.now、Array.isArray），
// 巨面形（Object.entries/keys、
// Number.isInteger/isFinite、Object.assign、
// new Set/Map 零实参等）非干净单批；sites
// JS 未碰。
// 零 import（Date 全局）、不进 runtime/index
// 公共面（同 D266 口径）。

export function dateUtc(
  ...args: [year: number, monthIndex: number, date: number]
): number {
  return Date.UTC(...args);
}
