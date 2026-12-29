// new-date 共享叶（D248 去重）：当前时刻 Date 构造
// new Date() 零实参固定形内联原在 stage 内非叶四面七处
// 代码（gateway/platform 4：dayKey/periodInfo/
// evaluatePool/poolGateFor 四处 now 缺省参，缺省求值时
// 机原样——仅调用方未传或传 undefined 时现取时钟、每
// 次调用新建；kernel/loop/agent-loop 1：
// Intl.DateTimeFormat format 实参现取当前时刻拼 time
// fact；packages/agent-package 1：options.now ?? 缺省，
// 注入在场不构造；runtime/vision-evidence 1：
// deps.nowIso ?? 缺省箭头内 .toISOString() 续接，注入
// 形原样保留、仅构造收口）。现收口本叶单本体，四面各
// 加一条边到本零 import 叶（gateway/packages
// ../runtime 两条、kernel/loop ../../runtime 一条、
// runtime 内 ./ 一条，四面原皆已有 runtime 边），调用
// 结构与四面导出面零改，签名镜像 lib 构造签名（本形无
// 构造实参；返回型以 InstanceType<typeof Date> 表同
// 一实例型，承 D241/D246/D247 构造器叶口径），七处调
// 用的推断型与原构造表达式全同。元组 rest 展开传参逐
// 字保留 argc 不可省：零实参到达本体仍为零 argc；JS
// 侧多余实参原形透传本体（本体按构造器语义解释——单
// 实参即毫秒/解析/拷贝形、多实参即分量形，同原构造表
// 达式口径）；被 patch 的全局构造器照常以 new、同
// argc、同实参被调用，返回与抛错全同。本叶是普通函数
// 非构造器（调用点原为构造表达式、现为函数调用，不可
// 再 new 本叶，stage 内无此用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器现取系统
// 时钟建 Date（不包裹、不缓存、不校验——除该构造本
// 身）；每次调用新建实例，getTime/toISOString/本地分
// 量读法、instanceof 关系、抛错全原样透传（单例与否
// 由调用点决定，同原形；缺省参/注入缺省的求值时机在
// 调用点原样，不提前不延后）。
// 选形登记（统计先行，loop291 stage 336 ts 与全量
// framework 705 ts 复算，TS AST 代码口径，承 D247 登
// 记邻形与候选，本轮取零实参固定形，stage 非叶四面七
// 处收尽，另 runtime/now-iso 叶本体一处留原叶——该叶
// 零 import 本体即此形，改走本叶将破其零 import 口
// 径，登记叶本体残留；全量零实参形十面十四处，另五面
// 六处在 access/probe-suite 1、tools/capability61 2、
// tools/capability108 1、tools/image-gen 1、tools/
// zip 1 不在 stage 子集，登记残留不并；并避开并行路
// 大概率改动面 tools/personal、tools/builtins、
// tool-catalog、registry、capability 系、pages-auth、
// agent-chat.js、i18n、server-main）：二处以上候选皆
// 不干净——Math.log stage 二面二处、Math.sqrt 二面四
// 处、Date.UTC 二面十二处皆含 tools/personal（或
// capability 系）；new URL 二实参形八面十处两子形异质
// （哑基址请求解析与重定向 location 解析、基址型
// string/URL 异）留作下一邻形，单实参形三十面四十七
// 处超干净单批；new TypeError 单实参形十面三十一处超
// 干净单批；new RegExp 二实参形七面十二处含
// tools/builtins 与 tools/personal；randomUUID 为
// node:crypto 具名导入名形 stage 十面十六处含
// server-main、非全局构造形；Buffer.byteLength 单实
// 参形 gateway/inbound 一处与 utf8-byte-length 叶二实
// 参形异形；clearTimeout stage 十面二十二处定时器句
// 柄型异质；decodeURIComponent stage 七面八十九处集
// 中 protocol/server 单面八十三处超干净单批；
// .trim().toLowerCase() stage 十三面二十四处含叶本
// 体、server-main 与并行面多处。邻形登记不取
// （.codePointAt(0) 二面二处 skills/reference-files
// 与 analysis/chart 承 D247 登记仍留下一邻形，方法形
// 非构造器，本轮取构造器形；Object.hasOwn 一面一处
// packages/store，承 D201 has-own 异形登记不并）。异
// 形不并：单实参构造形 stage 十一面三十七处（含
// tools/personal 二十二处与 day-key/iso-from-ms 叶本
// 体）实参异质（毫秒/字符串/Date 拷贝）不碰；多实参
// 分量形 kernel/automations 二处；Date.now 时钟毫秒
// 形 stage 五十二面一百六十六处、Date.parse 解析形
// （D215 date-parse 叶）、零参 .toISOString() 串形
// （D129 now-iso 叶）皆异投影不碰。零 import（Date
// 全局）、不进 runtime/index 公共面（同 D247 口径）。

export function newDate(
  ...args: []
): InstanceType<typeof Date> {
  return new Date(...args);
}
