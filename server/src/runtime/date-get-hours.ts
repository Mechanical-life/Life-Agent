// date-get-hours 共享叶（D314 去重，统计先行核实）：
// 本地小时（0-23）零实参成员固定形
// `EXPR.getHours()` 内联原在 stage 内非并行四面
// 六处代码（kernel/automations 2：cronMatches 的
// hit(c.hour, d.getHours())（d: Date 形参）、按日
// 推进候选 DST 字段复核 cand.getHours() !== h，
// cand 为 new Date(day 年/月, dateGetDate(day), h,
// mi, 0, 0) 构造；kernel/loop/emotion 2：
// clockOf 的 padTwo(d.getHours())（d 为
// newDateValue(at) 返回的 Date）、深夜判定
// newDateValue(now).getHours()；kernel/outbox 1：
// localMinutesOfDay 的 d.getHours() * 60 +
// d.getMinutes()（d 为 newDateValue(now)）；
// protocol/briefing 1：localTimeString 的
// pad2(d.getHours())（d 为 newDateValue(ms)）；
// 六处接收者皆 Date、恰零实参、返回 number 六处
// 同用，周围 hit 判定/DST 复核/padTwo·pad2 格式化/
// 分钟换算/深夜区间判定原样保留，四面其余差异不
// 下沉本叶）。现收口本叶单本体，四面各加一条边到
// 本零 import 叶（emotion ../../runtime/、其余三面
// ../runtime/ 跨目录，四面原皆已有 runtime 边、
// automations 与 emotion 两处各共一条边），调用
// 结构与四面导出面零改。签名接收者首参 + 空元组
// rest 镜像 TS lib Date.getHours(): number 的零实
// 参固定形（单签名无重载，同 D275/D283/D310 字
// 面/零实参形与 D311/D312/D313 零实参成员形），六
// 处推断型与原成员调用全同（皆 number）。空元组
// rest 展开传参逐字保留 argc 不可省：零实参到达成
// 员调用仍为零 argc；JS 侧多余实参原形透传本体
// （同原形口径）；被 patch 的
// Date.prototype.getHours 照常以成员调用语义被调
// 用（this 为接收者 Date 本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// getHours 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；零实参
// 无求值副作用，属性读与实参求值次序差不可观察，
// 六处接收者表达式求值次数同原形）。口径逐字保留
// 不借去重收紧：由同一成员调用按本地时区取小时
// （0-23、午夜 0、正午 12、DST 跳变日不存在/重叠
// 小时同原形、Invalid Date 回 NaN 不抛、负年/超范
// 围同原形，四面差异在调用点原样保留、不下沉本
// 叶）；不校验入参（除该成员调用本身）。异形不
// 并：.getMinutes/.getSeconds/.getDate/.getDay/
// .getMonth/.getFullYear 等其他 Date 零实参成员
// 形、setHours 多实参形、非 Date 接收者同字面形
// 不并本 Date 叶；全量另有一面一处同字面形未入
// stage（tools/zip 1：DOS 时间小时字段
// date.getHours() & 0x1f），留原面登记、收口后全
// 量残留恰此一面一处。唯一可见差：同步抛错的
// stack 串多一帧本叶（任何抽叶皆然，消息首行与调
// 用点帧仍在，四面无 stack 解析依赖）；接收者非
// Date 的 JS 侧误用抛错消息中变量名异（value 与原
// d/cand/newDateValue(now) 链），六处接收者恒为
// Date、不可达。
// 选形登记（统计先行，loop357 基线 stage 431 ts
// 与全量 framework 792 ts 以 TS AST 复算，明细
// stats358.txt/scan358.txt，本轮按 D313 登记取零
// 实参成员首选 .getHours()、接收者逐处核为
// Date，stage 非并行四面六处全收、全量五面七处
// 残留未入 stage 一面一处；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记——scan358 零实参
// 成员 CLEAN 余项 .getMinutes() stage 四面五处
// （Date 接收者逐处核型）、.shift() 五面六处（数
// 组接收者逐处核）、.getReader()/.read() 各五面
// 五处（流接收者逐处核）；.abort() 六面十一处含
// ?.abort() 可选链异形不整形、.clear() 九面十
// 五处接收者 Map/Set 混形须逐处核；次选与既有叶
// 扩展登记不取同 D313 口径（slice(0, 40)/
// toFixed(4)/toString("hex") 含并行面、
// Buffer.from/Object.freeze/Promise.all/
// Date.parse 一实参、new TextDecoder 等）；更大
// 形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、
// Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参）；sites JS 未碰。
// 零 import（Date 原型成员）、不进 runtime/index
// 公共面（同 D275/D283/D310/D311/D312/D313 口
// 径）。

export function dateGetHours(value: Date, ...args: []): number {
  return value.getHours(...args);
}
