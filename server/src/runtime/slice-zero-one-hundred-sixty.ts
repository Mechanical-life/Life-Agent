// slice-zero-one-hundred-sixty 共享叶（D305 去重，统计
// 先行核实）：字符串截前 160 字二实参字面固定形
// `EXPR.slice(0, 160)` 内联原在 stage 内非并行非叶
// 三面三处代码（skills/reference-files 1：
// referenceInjectionText 参考文件名先 String(… ?? "")
// 并把控制字符换空格后截前 160 字、空回落 "reference"
// 照常，防伪造 reference 块口径不动；skills/store 1：
// skillsSystemText 目录行（catalogue39）技能描述
// e.desc 非空时截前 160 字照常、空描述不带破折号照
// 常；skills/task-draft309 1：
// taskDraftStarterEvalQueries324 适用时机声明剥模板
// 提示语、trim、去尾句号后截前 160 字照常、空回
// undefined 照常；三处接收者皆字符串、恰二实参且为
// 字面量 0 与 160、无实参求值副作用，周围净化与前
// 后判定原样保留，三面其余差异不下沉本叶）。现收口
// 本叶单本体，三面各加一条边到本零 import 叶（三面
// 皆 ../runtime/ 跨目录，reference-files/store 原皆
// 已有 runtime 边、task-draft309 原无 runtime 边本轮
// 首加），调用结构与三面导出面零改。签名接收者首参
// + 元组 rest 镜像 TS lib String.slice(
// start?: number, end?: number): string 的二实参
// 固定形（start 收窄为字面 0、end 收窄为字面
// 160、单签名无重载，同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302/D303/D304 字面
// 形），三处推断型与原成员调用全同（皆 string）。
// 元组 rest 展开传参逐字保留 argc 不可省：二实参到
// 达成员调用仍为二 argc；JS 侧多余实参原形透传本
// 体（第三实参同原形口径）；被 patch 的
// String.prototype.slice 照常以成员调用语义被调
// 用（this 为接收者串本身、同原形）、同 argc、同
// 实参身份，返回值与同步抛错身份全同，接收者
// slice 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面实
// 参无求值副作用，属性读与实参求值次序差不可观
// 察，三处接收者皆普通表达式串、属性读次数同原
// 形）。口径逐字保留不借去重收紧：由同一成员调
// 用取下标 [0,160) 子串（"" 回 ""、短串原样、恰
// 160 字原样、161 字截尾一字、长串回前 160 字，
// UTF-16 码元口径同原形——代理对在界上照常劈
// 开、三面差异在调用点原样保留、不下沉本叶）；不
// 校验入参（除该成员调用本身）。异形不并：
// .slice 其他字面/变量实参形（slice(0,48)/
// slice(0,20) 等皆非本固定形）、substring/
// substr 形不并；全量另有 skills/step-executor 1
// 同形未入 stage，留原面登记、收口后全量残留恰此
// 一面一处。唯一可见差：同步抛错的 stack 串多一
// 帧本叶（任何抽叶皆然，消息首行与调用点帧仍
// 在，三面无 stack 解析依赖）；接收者非字符串的
// JS 侧误用抛错消息中变量名异（text 与原
// String(…)/e.desc/declared 链），三处接收者恒为
// 字符串、不可达。
// 选形登记（统计先行，loop349 基线 stage 422 ts
// 与全量 framework 783 ts 以 TS AST 复算，明细
// stats349.txt/scan349.txt，本轮取 D304 登记首选
// 二实参字面实例方法形，stage 非并行非叶三面三
// 处全收、全量四面四处残留未入 stage 一面一处；
// 并避开并行面 agent-chat、hosted、i18n、
// capability 系、tools/team、server-main、
// tools/personal、tools/builtins、tool-catalog、
// registry 系、pages-app.js）：下一候选登记
// get("sessionId") 一实参字面形 stage 三面五处
// （protocol/faces 3、runtime/channel 1、
// runtime/runtime 1，接收者皆 url.searchParams，
// 全量同三面五处，scan349 通用字面形扫描复核）；
// 次选登记 slice(0,20) stage 五面六处、
// slice(0,16) stage 六面七处含 runtime 叶本体
// 面、toString("36") stage 六面十六处、
// toFixed("1") stage 三面十七处。既有叶扩展登记
// 不取（明细 stats349.txt）：Buffer.from/
// Object.freeze/Promise.all/Date.parse 一实参、
// new TextDecoder 一/零实参等同 D304 登记口径；
// 更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、
// Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参）；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302/D303/D304 口
// 径）。

export function sliceZeroOneHundredSixty(
  text: string,
  ...args: [start: 0, end: 160]
): string {
  return text.slice(...args);
}
