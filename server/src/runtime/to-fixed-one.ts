// to-fixed-one 共享叶（D310 去重，统计先行核实）：
// 数字保留一位小数转串一实参字面固定形
// `EXPR.toFixed(1)` 内联原在 stage 内非并行非叶
// 三面十七处代码（analysis/chart 14：轴标签 x
// cx 1、柱 rect x/y/width/height 四处
// （cx - barW / 2、y0、barW、barH）、折线点串
// xOf(point, i) 与 yOf(point.value) 两处、折线
// 圆 cx/cy 两处（x 与 yOf(point.value)）、饼扇
// path 起止点 x1/y1/x2/y2 四处、图例百分比
// pctValue 1（<0.05 的 "<0.1" 分支照常）；
// protocol/server 2：超限图片注记两分支各一处
// bytes.length / 1048576 的 MB 数（workspacePath
// 有无两文案照常）；tools/aux-video-parse 1：
// formatMb 的 safe / (1024 * 1024)（safe 非有限/
// 非正归 0 照常、" MB" 后缀照常）；十七处接收者
// 皆 number（chart 坐标/尺寸/百分比皆算术或
// (v: number) => number 的 yOf/xOf 返回、cx 为
// axisLabel 的 number 形参；server 为 Buffer
// bytes.length 除常数；aux 为 number safe 除
// 常数）、恰一实参且为字面量 1、无实参求值副作
// 用，周围模板串/判定/后缀原样保留，三面其余差
// 异不下沉本叶）。现收口本叶单本体，三面各加一
// 条边到本零 import 叶（三面皆 ../runtime/ 跨目
// 录、三面原皆已有 runtime 边、chart 十四处与
// server 两处各共一条边），调用结构与三面导出面
// 零改。签名接收者首参 + 元组 rest 镜像 TS lib
// Number.toFixed(fractionDigits?: number): string
// 的一实参固定形（fractionDigits 收窄为字面 1、
// 单签名无重载，同 D275/D276/D277/D283/D285/
// D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302/D303/D304/
// D305/D306/D307/D308/D309 字面形），十七处推断
// 型与原成员调用全同（皆 string）。元组 rest 展
// 开传参逐字保留 argc 不可省：一实参到达成员调
// 用仍为一 argc；JS 侧多余实参原形透传本体（第
// 二实参同原形口径）；被 patch 的
// Number.prototype.toFixed 照常以成员调用语义被
// 调用（this 为接收者数字本身、同原形）、同
// argc、同实参身份，返回值与同步抛错身份全同，
// 接收者 toFixed 属性每调用恰读一次同原形
// （import 后 patch、接收者自有属性照常生效，不
// 缓存；字面实参无求值副作用，属性读与实参求值
// 次序差不可观察，十七处接收者表达式求值次数同
// 原形）。口径逐字保留不借去重收紧：由同一成员
// 调用按一位小数定点转串（0 回 "0.0"、整数补
// ".0"、四舍五入/进位/负零/极小负数回 "-0.0"
// 等皆同原形、NaN/Infinity/-Infinity 回
// "NaN"/"Infinity"/"-Infinity" 同原形、
// >=1e21 回指数串同原形，三面差异在调用点原样
// 保留、不下沉本叶）；不校验入参（除该成员调用
// 本身）。异形不并：.toFixed 其他字面/变量实参
// 形（toFixed(2)/toFixed(3)/toFixed(4)/
// toFixed(6) 等皆非本固定形）、非数字接收者同
// 字面形不并本数字叶；全量另有两面两处同字面形
// 未入 stage（runtime/universality-suite 1：
// (r * 100) 百分比、tools/osint 1：ms / 1000），
// 留原面登记、收口后全量残留恰此两面两处。唯一
// 可见差：同步抛错的 stack 串多一帧本叶（任何抽
// 叶皆然，消息首行与调用点帧仍在，三面无 stack
// 解析依赖）；接收者非数字的 JS 侧误用抛错消息
// 中变量名异（value 与原 cx/bytes.length 等
// 链），十七处接收者恒为数字、不可达。
// 选形登记（统计先行，loop353 基线 stage 427 ts
// 与全量 framework 788 ts 以 TS AST 复算，明细
// stats354.txt/scan354.txt，本轮取 D309 登记首选
// 一实参字面实例方法形、接收者逐处核为 number，
// stage 非并行非叶三面十七处全收、全量五面十九
// 处残留未入 stage 两面两处；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记——本轮通用字面形
// AST 扫描（scan354，files>=3、occ<=20；occ<=30
// 宽扫复核同）CLEAN 仅本形，收口后无 CLEAN 字
// 面形候选，次轮须换形族扫描（如标识符调用/new
// 形/零实参成员形）再登记；次选登记不取：
// slice(0, 40) stage 十一面十九处含并行面
// tools/capability55 两处、toFixed(4) stage 五
// 面十四处含并行面 tools/team 三处、
// toString("hex") stage 八面十六处含并行面
// tools/capability61 两处。既有叶扩展登记不取
// （同 D309 登记口径）：Buffer.from/
// Object.freeze/Promise.all/Date.parse 一实参、
// new TextDecoder 一/零实参等；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray、new Set/Map 零实参）；sites JS
// 未碰。
// 零 import（Number 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/
// D296/D297/D298/D299/D300/D301/D302/D303/
// D304/D305/D306/D307/D308/D309 口径）。

export function toFixedOne(
  value: number,
  ...args: [fractionDigits: 1]
): string {
  return value.toFixed(...args);
}
