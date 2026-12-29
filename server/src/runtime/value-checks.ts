// value-checks 共享叶（D120 去重）：unknown 值谓词三对同体副本收口——
// isPositiveFinite 原在 runtime/guard、runtime/models 各一份；
// isNonEmptyString 原在 runtime/models、runtime/probe 各一份；
// isNonNegativeFinite 原在 runtime/guard 一份、kernel/loop/
// context-health 以异名 isSaneNum 一份（体逐字同）。probe 单份
// isFiniteNumber 同族一并入叶。各模块原名 import（context-health
// 改名回 isSaneNum），调用点零改、导出面零改（原定义均未导出），
// 类型谓词签名逐字保留。D121 再收两组同体副本：值或零消毒
// saneNum（context-health）/saneNonNeg（cost-estimate）/
// saneTokens（pricing）三份逐字同体 -> positiveFiniteOrZero
// （有限正数原样、其余 0；旧注「非负」与体 >0 不符，0 映射
// 0 结果同，叶名按体正名）；有界非空串 boundedString
// （runtime/connector）/isBoundedId（kernel/outbox）两份
// 逐字同体 -> isBoundedString。各面原名 alias import，调用点
// 零改。异形不并：kernel/outbox isFiniteTime 带时间上界，
// 留原面。零依赖，不进 runtime/index.ts
// 公共面（内部接缝，同 D75 is-plain-object 口径）。

/** D190 再收 stage 内八面十三处同式内联（kernel/automations 1
 * （带上界续接）、kernel/loop/canvas 1、kernel/team-dispatch 1、
 * memory/dreaming 1（带上界续接）、runtime/relay 1、server-main
 * 6、tools/aux-video-parse 1、tools/trend-hot 1（带上界续接）；
 * 操作数皆局部变量/形参）：canvas/relay/trend-hot 各加一条边到
 * 本零 import 叶，automations 原已 import 本名零改，余四面同行
 * 加名零新边，调用结构与八面导出面零改，stage 内普通形内联
 * 至此收尽（残留仅叶本体与 positiveFiniteOrZero 本体）；异形
 * 不并：属性形（hit.count/raw.attempts/config.timeoutMs/x.heat
 * 等，属性读多次 getter 语义异）、无 typeof 形（Number.isFinite
 * (X) && X > 0）、未入 stage 面八处同式内联，留原面登记。 */
export function isPositiveFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

export function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

export function positiveFiniteOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0;
}

export function isBoundedString(value: unknown, max: number): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= max;
}

/** D130 同体收口：有限数或回退 finiteOr 原在 protocol/queue 一份、
 * memory/pack 以异名 num 一份，两体逐字全等（有限 number 原样、
 * 其余一律 fallback，含 NaN/±Infinity/非 number；fallback 本身
 * 不校验，NaN 回退照传）。两面原名 import（pack 改名回 num），
 * 调用点零改、两面导出面零改（原定义均未导出）。异形不并：
 * tools/aux-video clampFinite 多钳位、eye/run-review 固定回退 0
 * 的局部 num、personal 回退 null 形，留原面。 */
export function finiteOr(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** D131 同体收口：字符串或空串 asString 原在
 * runtime/vision-evidence 一份、skills/teach-autofeed 以异名
 * str 一份，两体逐字全等（string 原样含空串、其余一律 ""，
 * 不 trim、不 String() 强转）。两面原名 import（teach 改名回
 * str），调用点零改、两面导出面零改（原定义均未导出）。
 * 异形不并：tools/aux-video asString 非空才留、回退 null；
 * plugins/external-manifest str trim+清洗+回退 undefined；
 * protocol/decision-map、run-review 局部 str 回退 undefined，
 * 留原面。 */
export function asString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** D146 同体收口：有限非负数或 null nonNegativeFiniteOrNull 原在
 * gateway/budget 以 private static amount（value: number）一份、
 * tools/aux-video 以异名 finiteNonNeg（value: unknown）一份，两体
 * 逐字全等（有限非负 number 原样含 -0，余一律 null：负数/NaN/
 * ±Infinity/非 number 含数字串，不强转、不取整）。budget 留原名
 * static 包装委托、aux-video 原名 alias import，调用点零改、两面
 * 导出面零改（原定义均未导出）。异形不并：aux-video-parse
 * duration 内联同式（非函数、字段位）与 view/like 的 Math.floor
 * 形、shop 取整形、aux-video clampFinite 钳位形、本叶
 * positiveFiniteOrZero 回退 0 形与 isNonNegativeFinite 谓词形，
 * 留原面登记。 */
export function nonNegativeFiniteOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** D162 同体收口：有限数或零 finiteOrZero 原在 memory/dreaming
 * 以异名 count (value: number) 一份、protocol/run-review 与
 * tools/eye (两处局部) 以异名 num (value: unknown) 三份，
 * 四体逐字全等（有限 number 原样含 -0 与负数，余一律 0：
 * NaN/±Infinity/非 number 含数字串，不强转、不取整；D130
 * 登记 eye/run-review 固定回退 0 留原面，本片收口）。三面
 * 原名 alias 赋值委托，调用点零改、三面导出面零改（原定义
 * 均未导出）。异形不并：dreaming created 回退 +Infinity、
 * 本叶 positiveFiniteOrZero 多 >0 门、finiteOr 双参回退形、
 * protocol/events 与 server 非负或零内联形，留原面登记。 */
export function finiteOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** D163 同体收口：空/点路径段谓词 isEmptyOrDotPathSegment 原在
 * tools/download-link 与 tools/rich-card 以匿名 some 回调
 * (seg === ".." || seg === "." || seg === "") 两份、
 * tools/file-snapshots 匿名 some 回调与 packages/agent-package、
 * skills/reference-files 循环内 if 以
 * (seg === "" || seg === "." || seg === "..") 三份，五体仅
 * || 顺序异、纯 === 谓词无副作用，语义逐字等价（恰空串/单点/
 * 双点为 true，余一律 false：不 trim、不解码、不认 "..."/".git"
 * /带空白形，非 string 亦 false）。五面 import 叶函数替换内联
 * 谓词，调用结构与五面导出面零改。异形不并：tools/aux-archive
 * 缺单点形、skills/auto-apply 缺空段形、tools/zip 带下标条件形、
 * personal/builtins/data-analysis 文件名形（无空段、另带长度/
 * 扩展名门），留原面登记。 */
export function isEmptyOrDotPathSegment(value: unknown): boolean {
  return value === "" || value === "." || value === "..";
}

/** D164 同体收口：非负有限数或零 nonNegativeFiniteOrZero 原在
 * protocol/events 两处局部 num 与 protocol/server 一处局部 num，
 * 三体逐字全等（有限非负 number 原样含 -0 与小数，余一律 0：
 * 负数/NaN/±Infinity/非 number 含数字串，不强转、不取整；
 * D162 登记 events/server 非负或零内联形留原面，本片收口）。
 * 两面原名 alias 赋值委托，调用点零改、两面导出面零改（原定义
 * 均未导出）。异形不并：runtime/platform-facts 取整回退
 * undefined 形、tools/async-tool-tasks saneCap80 下限 1+取整+
 * 参数回退形、tools/aux-fetch 与 kernel/automations 取整/截断
 * 形、本叶 positiveFiniteOrZero 多 >0 门（0 亦回 0 但正门异）、
 * nonNegativeFiniteOrNull 回退 null 形，留原面登记。 */
export function nonNegativeFiniteOrZero(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

/** D167 同体收口：字符串序比较 compareStrings 原在
 * tools/personal、tools/aux-fetch、runtime/update、
 * kernel/automations、memory/dreaming 五处以匿名 sort 回调
 * ([a], [b]) => (a < b ? -1 : a > b ? 1 : 0) 内联、plugins/
 * sidebar 以局部 byText (x, y) 一份，六体逐字全等（JS 字符串
 * 关系比较序，即 UTF-16 码元序：a<b -> -1、a>b -> 1、等 -> 0；
 * 不用 localeCompare，不随 ICU/语言环境漂移，不做码点/规范化
 * 处理）。五处键序 sort 改委托、sidebar byText 改 alias 赋值，
 * 调用点与六面导出面零改（原比较均内联/局部未导出）。异形
 * 不并：a.time 差值混合形、localeCompare 形，留原面登记。
 * D168 再收字段形 21 处（a.id/a.name/a.host 等十四面同式
 * 内联比较改委托本函数，X/Y 均为 string，语义逐字同）。 */
export function compareStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** D169 同体收口：七字段零用量 zeroUsageTotals 原在
 * protocol/marathon emptyUsageTotals、protocol/state emptyUsage
 * 两导出函数各一份、kernel/loop/agent-loop run 起始 totals
 * 内联一份，三处字段集/键序/零值逐字全等（modelCalls/
 * inputTokens/outputTokens/cachedInputTokens/
 * cacheWriteInputTokens/costUsd/videoParseCount 恒 0，每次
 * 新对象、调用方改字段互不串扰）。两导出面留原名原签名包装
 * 委托、agent-loop 内联改调用，调用点与导出面零改。异形
 * 不并：gateway/billing NormalizedUsage 零值（reasoning/
 * total/search/malformed 字段集异）、protocol/server 四字段
 * 零 usage 载荷（缺缓存/视频字段，事件载荷形异），留原面。 */
export interface ZeroUsageTotals {
  modelCalls: number;
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  cacheWriteInputTokens: number;
  costUsd: number;
  videoParseCount: number;
}

export function zeroUsageTotals(): ZeroUsageTotals {
  return {
    modelCalls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    costUsd: 0,
    videoParseCount: 0,
  };
}

/** D178 同体收口：错误消息提取 errorMessage 原在八面以
 * `error instanceof Error ? error.message : String(error)` 内联
 * 24 处逐字同形（tools/aux-fetch 4、tools/mcp 5、kernel/loop/
 * agent-loop 5、runtime/update 3、tools/aux-video 2、protocol/
 * server 2、packages/agent-package 2（操作数 err）、runtime/
 * vision-evidence 1），现收口本叶单本体，八面原已 import 本叶
 * 同行加名，零新边，调用结构与八面导出面零改。口径逐字保留
 * 不借去重收紧：Error（含子类）回 message 原样（含空串，不
 * trim、不截断、不拼 name），其余一律 String() 强转（null 回
 * "null"、undefined 回 "undefined"、Symbol 回 "Symbol(...)"、
 * 对象走 toString/valueOf 原样，抛错原样）。异形不并：带
 * slice 续接形、name+message 形、固定文案回退形、?.message ??
 * 形，及未 import 本叶面内的同式内联（收口需加新边）与
 * runtime/update-fetch 私有同名同体一份（未 import 本叶），
 * 留原面登记。D184 再收五面十处同式内联（runtime/channel 2、
 * runtime/phone-tasks 2、runtime/persist-guard 2、tools/
 * aux-archive 2、tools/builtins 2，操作数 cause/error 皆局部
 * 变量），五面各加一条边到本零 import 叶，调用结构与导出面
 * 零改；其余未 import 面内联与 update-fetch 私有份仍留登记。
 * D185 再收五面二十三处同式内联（tools/aux-batch 5、tools/
 * goals 4、browser/remote 3、tools/aux-video-parse 4、
 * kernel/team-dispatch 7，操作数 error/lastError 皆局部
 * 变量），五面各加一条边到本零 import 叶，调用结构与导出
 * 面零改；属性形（outcome.error）/throw 形/&& 守卫形异形
 * 原样保留，其余未 import 面内联与 update-fetch 私有份仍
 * 留登记。D187 再收五面十三处同式内联（tools/pipeline 8、
 * browser/manager 2、access/http 1、kernel/loop/relay 1、
 * gateway/inbound 1，操作数 error 皆局部变量），五面各加
 * 一条边到本零 import 叶，调用结构与五面导出面零改；
 * 属性形/rethrow 形/&& 守卫形异形原样保留，其余未
 * import 面内联（server-main 18、tools/types、runtime/
 * shelf、browser/png、tools/github-pr、tools/plugin-
 * market、tools/skill-load 及未入 stage 面）与
 * update-fetch 私有份仍留登记。D188 再收 stage 内
 * 余下七面二十二处同式内联（server-main 16（error
 * 15、e 1）、runtime/shelf 1、tools/types 1、browser/
 * png 1、tools/github-pr 1、tools/plugin-market 1、
 * tools/skill-load 1（e），操作数皆局部变量），七面
 * 各加一条边到本零 import 叶，调用结构与七面导出面
 * 零改，stage 内普通形内联至此收尽；异形原样保留
 * （server-main slice 续接形 2、tools/aux-batch 属性
 * 形 outcome.error 1），未入 stage 面内联与 update-
 * fetch 私有份仍留登记。零 import、不进 runtime/
 * index 公共面。 */
export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** D179 同体收口：空值归一强转 stringOrEmpty 原在七面以
 * `String(X ?? "")` 内联 12 处逐字同形（tools/personal 3
 * （actionIn78）、tools/aux-fetch 3（raw 2/html）、tools/
 * aux-video 2（content/stderr）、kernel/automations 1（text）、
 * kernel/loop/interview 1（text）、packages/manifest 1
 * （readme）、skills/reference-files 1（raw）；操作数皆局部
 * 变量），现收口本叶单本体，七面原已 import 本叶同行加名，
 * 零新边，调用结构与七面导出面零改。口径逐字保留不借去重
 * 收紧：null/undefined 回 ""，其余一律 String() 强转（string
 * 原样含空串不 trim、数字/布尔/BigInt 照转、Symbol 回
 * "Symbol(...)"、对象走 toString/valueOf 原样，抛错原样；
 * 与 asString 的非 string 一律回 "" 异，不互替）。异形不并：
 * 属性形 String(r.note ?? "") 等、String(X ?? 非空回退) 形、
 * String(X || "") 形，及未 import 本叶面内的同式内联（收口
 * 需加新边），留原面登记。零 import、不进 runtime/index
 * 公共面。 */
export function stringOrEmpty(value: unknown): string {
  return String(value ?? "");
}

/** D180 同体收口：数组或空数组 arrayOrEmpty 原在四面以
 * `Array.isArray(X) ? X : []` 内联 4 处逐字同形（tools/
 * aux-video 1（cues）、skills/reference-files 1（input）、
 * packages/manifest 1（files）、kernel/loop/cost-estimate 1
 * （samples）；操作数皆局部变量），现收口本叶单本体，四面
 * 原已 import 本叶同行加名，零新边，调用结构与四面导出面
 * 零改。口径逐字保留不借去重收紧：数组原样回同一引用
 * （不拷贝、不冻结、元素不校验，readonly 入参同回），
 * 其余一律回新空数组（null/undefined/对象/字符串/类数组
 * 对象皆然，不强转、不展开）；每次非数组调用回各自新 []
 * 互不串扰。异形不并：属性形 Array.isArray(r.x) ? r.x : []
 * （属性读两次、getter 语义异）、带 slice/map 续接形、
 * Array.isArray(X) ? X : [X] 形，及未 import 本叶面内的
 * 同式内联（收口需加新边），留原面登记。D186 再收三面
 * 六处同式内联（tools/peer-fetch 1、plugins/manifest 1、
 * kernel/team-dispatch 4，操作数 siblings/tools/bots/
 * speakers/targets/rawTargets 皆局部变量/形参）：前两面
 * 各加一条边到本零 import 叶，team-dispatch 原已 import
 * 本叶（D185）同行加名零新边，调用结构与三面导出面零
 * 改；属性形/续接形/[X] 形与未入 stage 面（protocol/
 * faces、protocol/run-checklist、kernel/loop/history）
 * 同式内联仍留登记。零 import、不进 runtime/index
 * 公共面。 */
export function arrayOrEmpty<T>(value: readonly T[] | null | undefined): readonly T[];
export function arrayOrEmpty(value: unknown): unknown[];
export function arrayOrEmpty(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** D181 同体收口：对象或空对象 objectOrEmpty 原在 tools/
 * aux-video 一面以 `X && typeof X === "object" ? X : {}`
 * 内联 4 处逐字同形（config 1、info 3；操作数皆局部变量），
 * 现收口本叶单本体，该面原已 import 本叶同行加名，零新边，
 * 调用结构与该面导出面零改。口径逐字保留不借去重收紧：
 * 真值且 typeof 为 object 者原样回同一引用（不拷贝、不冻结、
 * 字段不校验；数组/Date/Map 等 typeof object 者同回，不排除
 * 数组），其余一律回新空对象（null/undefined/0/""/false/
 * 字符串/数字/函数皆然，不强转、不展开）；每次非对象调用回
 * 各自新 {} 互不串扰。异形不并：带 !Array.isArray(X) 的
 * 排除数组形（同面 normalizeAuxVideoInfo 一处）、属性形
 * r.x && typeof r.x === "object" ? r.x : {}（属性读两次、
 * getter 语义异）、带 as 断言续接形，及未 import 本叶面内
 * 的同式内联（收口需加新边），留原面登记。零 import、不进
 * runtime/index 公共面。 */
export function objectOrEmpty<T extends object>(value: T | null | undefined): T;
export function objectOrEmpty(value: unknown): Record<string, unknown>;
export function objectOrEmpty(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

/** D182 同体收口：分隔拆分去空白去空 splitTrimmedNonEmpty 原在
 * tools/personal 三处以
 * `String(X ?? "").split(",").map((x) => x.trim()).filter(Boolean)`
 * 与 tools/aux-video 一处以
 * `block.split("\n").map((line) => line.trim()).filter(Boolean)`
 * 内联 4 处同形（仅分隔符字面量异：逗号 3、换行 1），现收口
 * 本叶单本体，两面原已 import 本叶同行加名，零新边，调用结构
 * 与两面导出面零改（personal 的 String(X ?? "") 强转仍留调用
 * 点原样）。口径逐字保留不借去重收紧：按字符串分隔符原样
 * split（分隔符为空串时逐码元拆、为整串时回整串一段，皆
 * String.split 原义，不转正则、不限段数），每段 trim（JS
 * trim 全空白集，含全角空格/NBSP/BOM），trim 后为空串者
 * filter(Boolean) 剔除，其余原序保留、不去重、不排序、段内
 * 空白不动；每次回新数组。异形不并：正则分隔形（goals/
 * tasks/analysis-table/memory-mirror 与 capability 诸面，
 * 且多未 import 本叶）、plugin 环境变量属性形（未 import
 * 本叶）、split+trim 无 filter 形、split+trim+toLowerCase
 * 形、filter 后 join 续接形，留原面登记。零 import、不进
 * runtime/index 公共面。 */
export function splitTrimmedNonEmpty(value: string, separator: string): string[] {
  return value.split(separator).map((part) => part.trim()).filter(Boolean);
}
