// slice-zero-sixteen 共享叶（D308 去重，统计先行
// 核实）：字符串截前 16 字二实参字面固定形
// `EXPR.slice(0, 16)` 内联原在 stage 内非并行非叶
// 六面七处代码（kernel/loop/agent-loop 2：动作轨迹
// 条目 argsDigest 与审批前 argsDigest 皆
// createHash("sha256").update(stableStringify(
// call.arguments)).digest("hex") 截前 16 字照常；
// kernel/loop/interview 1：answersDigest 排序后
// stableStringify 哈希 hex 截前 16 字照常；
// runtime/research 1：参考文献节 pin.contentHash
// 截前 16 字照常；runtime/sha256-hex 1：
// sha256Hex16 本体 sha256Hex(text) 截前 16 字照常
// （本面为既有叶本体面、原仅 node:crypto，现加一
// 条边到本零 import 叶、其头注同步改口径）；
// runtime/social-research 1：参考文献节
// pin.textHash 截前 16 字照常；tools/peer-fetch
// 1：formatSessionList 的 isoFromMs(meta.lastTime)
// 截前 16 字再 replace("T", " ")、lastTime 判定与
// "unknown time" 回落照常；七处接收者皆字符串
// （digest("hex")/contentHash/textHash/isoFromMs
// 返回皆 string）、恰二实参且为字面量 0 与 16、无
// 实参求值副作用，周围哈希/判定/replace 原样保
// 留，六面其余差异不下沉本叶）。现收口本叶单本
// 体，六面各加一条边到本零 import 叶（agent-loop/
// interview 为 ../../runtime/、peer-fetch 为
// ../runtime/ 跨目录，research/sha256-hex/social-
// research 为 ./ 同目录，六面原皆已有 runtime
// 边、agent-loop 两处共一条边），调用结构与六面
// 导出面零改。签名接收者首参 + 元组 rest 镜像 TS
// lib String.slice(start?: number, end?: number):
// string 的二实参固定形（start 收窄为字面 0、end
// 收窄为字面 16、单签名无重载，同 D275/D276/
// D277/D283/D285/D289/D290/D291/D292/D293/D294/
// D295/D296/D297/D298/D299/D300/D301/D302/D303/
// D304/D305/D306/D307 字面形），七处推断型与原成
// 员调用全同（皆 string）。元组 rest 展开传参逐字
// 保留 argc 不可省：二实参到达成员调用仍为二
// argc；JS 侧多余实参原形透传本体（第三实参同原
// 形口径）；被 patch 的 String.prototype.slice 照
// 常以成员调用语义被调用（this 为接收者串本身、
// 同原形）、同 argc、同实参身份，返回值与同步抛
// 错身份全同，接收者 slice 属性每调用恰读一次同
// 原形（import 后 patch、接收者自有属性照常生
// 效，不缓存；字面实参无求值副作用，属性读与实
// 参求值次序差不可观察，七处接收者表达式求值次
// 数同原形）。口径逐字保留不借去重收紧：由同一
// 成员调用取下标 [0,16) 子串（"" 回 ""、短串原
// 样、恰 16 字原样、17 字截尾一字、长串回前 16
// 字，UTF-16 码元口径同原形——代理对在界上照常
// 劈开、六面差异在调用点原样保留、不下沉本
// 叶）；不校验入参（除该成员调用本身）。异形不
// 并：.slice 其他字面/变量实参形（slice(0,10)/
// slice(0,20) 等皆非本固定形）、数组接收者同字面
// 形不并本字符串叶、substring/substr 形不并；全
// 量另有十一面十一处同字面形未入 stage（access/
// provider-logo 1、kernel/loop/behavior 1、
// kernel/loop/deduction 1、kernel/loop/plan 1、
// memory/admission 1、memory/service 1、runtime/
// identity 1、tools/capability116 1、tools/ext-
// apps 1、tools/mcp-tasks 1、tools/output-vault
// 1，含 capability 并行面），留原面登记、收口后
// 全量残留恰此十一面十一处。唯一可见差：同步抛
// 错的 stack 串多一帧本叶（任何抽叶皆然，消息首
// 行与调用点帧仍在，六面无 stack 解析依赖）；接
// 收者非字符串的 JS 侧误用抛错消息中变量名异
// （text 与原 digest("hex")/pin.contentHash 等
// 链），七处接收者恒为字符串、不可达。
// 选形登记（统计先行，loop351 基线 stage 425 ts
// 与全量 framework 786 ts 以 TS AST 复算，明细
// stats352.txt/scan352.txt，本轮取 D307 登记首选
// 二实参字面实例方法形，stage 非并行非叶六面七
// 处全收、全量十七面十八处残留未入 stage 十一面
// 十一处；并避开并行面 agent-chat、hosted、
// i18n、capability 系、tools/team、server-main、
// tools/personal、tools/builtins、tool-catalog、
// registry 系、pages-app.js）：下一候选登记
// toString("36") 一实参字面形 stage 六面十六处
// （kernel/event-log 1、protocol/server 10、
// runtime/runtime 1、runtime/volunteer 2、tools/
// aux-archive 1、tools/file-snapshots 1，scan352
// 通用字面形扫描复核 CLEAN，接收者型待逐处核、
// protocol/server 十处须逐处核接收者）；次选登记
// toFixed("1") stage 三面十七处。既有叶扩展登记
// 不取（同 D307 登记口径）：Buffer.from/Object.
// freeze/Promise.all/Date.parse 一实参、new
// TextDecoder 一/零实参等；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray、new Set/Map 零实参）；sites JS
// 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302/D303/D304/D305/
// D306/D307 口径）。

export function sliceZeroSixteen(
  text: string,
  ...args: [start: 0, end: 16]
): string {
  return text.slice(...args);
}
