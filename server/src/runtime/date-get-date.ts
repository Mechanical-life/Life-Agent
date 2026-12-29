// date-get-date 共享叶（D311 去重，统计先行核实）：
// 本地日历日（月内第几日）零实参成员固定形
// `EXPR.getDate()` 内联原在 stage 内非并行五面
// 十二处代码（gateway/platform 2：周一锚点
// cursor.setDate(dateGetDate(cursor) - dow) 与逐日
// 推进 cursor.setDate(dateGetDate(cursor) + 1)、
// cursor 为 newDateValue(now) 的 Date；kernel/
// automations 7：cronMatches 的 hit(c.dom,
// dateGetDate(d))（d: Date 形参）、daily 推进
// d.setDate(dateGetDate(d) + 1)、按日推进构造
// new Date(base 年/月, dateGetDate(base) + offset)、
// dom 命中判定 c.dom.has(dateGetDate(day))、候选
// 构造 new Date(day 年/月, dateGetDate(day), h,
// mi, 0, 0)、DST 字段复核 dateGetDate(cand) !==
// dateGetDate(day) 两处，base/day/cand 皆 Date
// 构造或 newDateValue 返回；kernel/outbox 1：
// atLocalMinute 的 d.setDate(dateGetDate(d) +
// dayOffset)；protocol/briefing 1：nextFireAt 的
// d.setDate(dateGetDate(d) + 1)；runtime/day-key
// 1：dayKeyOf 的 padTwo(dateGetDate(d))，d 为
// new Date(ms)；十二处接收者皆 Date、恰零实参、
// 返回 number 十二处同用，周围 setDate 推进/判定/
// 构造/padTwo 原样保留，三面其余差异不下沉本叶）。
// 现收口本叶单本体，五面各加一条边到本零 import
// 叶（四面 ../runtime/ 跨目录、day-key 同目录 ./，
// 五面原皆已有 runtime 边、automations 七处与
// platform 两处各共一条边），调用结构与五面导出面
// 零改。签名接收者首参 + 空元组 rest 镜像 TS lib
// Date.getDate(): number 的零实参固定形（单签名无
// 重载，同 D275/D283/D310 字面/零实参形与
// trim-end/digest-buffer 零实参成员形），十二处推
// 断型与原成员调用全同（皆 number）。空元组 rest
// 展开传参逐字保留 argc 不可省：零实参到达成员调
// 用仍为零 argc；JS 侧多余实参原形透传本体（同原
// 形口径）；被 patch 的 Date.prototype.getDate 照
// 常以成员调用语义被调用（this 为接收者 Date 本
// 身、同原形）、同 argc、同实参身份，返回值与同
// 步抛错身份全同，接收者 getDate 属性每调用恰读
// 一次同原形（import 后 patch、接收者自有属性照
// 常生效，不缓存；零实参无求值副作用，属性读与实
// 参求值次序差不可观察，十二处接收者表达式求值次
// 数同原形）。口径逐字保留不借去重收紧：由同一成
// 员调用按本地时区取月内日（1-31、闰年 2 月 29
// 日、月末日、Invalid Date 回 NaN 不抛、负年/超
// 范围同原形，五面差异在调用点原样保留、不下沉本
// 叶）；不校验入参（除该成员调用本身）。异形不并：
// .getDay/.getMonth/.getFullYear/.getHours 等其
// 他 Date 零实参成员形、setDate 一实参形、非
// Date 接收者同字面形不并本 Date 叶；全量另有两
// 面两处同字面形未入 stage（tools/zip 1：DOS 时
// 间日字段 date.getDate() & 0x1f、tools/
// capability108 1：年月日对象形 n.getDate()，且
// capability 系为并行面），留原面登记、收口后全量
// 残留恰此两面两处。唯一可见差：同步抛错的 stack
// 串多一帧本叶（任何抽叶皆然，消息首行与调用点帧
// 仍在，五面无 stack 解析依赖）；接收者非 Date 的
// JS 侧误用抛错消息中变量名异（value 与原 cursor/
// d/day 等链），十二处接收者恒为 Date、不可达。
// 选形登记（统计先行，loop354 基线 stage 428 ts
// 与全量 framework 789 ts 以 TS AST 复算，明细
// stats355.txt/scan355.txt，本轮按 D310 登记换形
// 族扫描标识符调用/new 形/零实参成员形，取零实参
// 成员形首选、接收者逐处核为 Date，stage 非并行
// 五面十二处全收、全量七面十四处残留未入 stage
// 两面两处；并避开并行面 agent-chat、hosted、
// i18n、capability 系、tools/team、server-main、
// tools/personal、tools/builtins、tool-catalog、
// registry 系、pages-app.js）：下一候选登记——
// scan355 零实参成员 CLEAN 余项 .reverse() stage
// 五面十处（数组接收者逐处核型后可取）、.text()
// stage 七面八处、.getHours() 四面六处、
// .getMinutes() 四面五处；.abort() 十一处含
// ?.abort() 可选链异形三处不整形、.clear() 九面
// 十五处接收者 Map/Set 混形须逐处核；次选登记不
// 取 slice(0, 40)/toFixed(4)/toString("hex")（含
// 并行面，同 D310 登记）。既有叶扩展登记不取（同
// D310 口径）：Buffer.from/Object.freeze/
// Promise.all/Date.parse 一实参、new TextDecoder
// 一/零实参等；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify
// 一实参、Math.floor、Date.now、Array.isArray、
// new Set/Map 零实参）；sites JS 未碰。
// 零 import（Date 原型成员）、不进 runtime/index
// 公共面（同 D275/D283/D310 口径）。

export function dateGetDate(value: Date, ...args: []): number {
  return value.getDate(...args);
}
