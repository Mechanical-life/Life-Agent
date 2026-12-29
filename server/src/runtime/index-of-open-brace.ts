// index-of-open-brace 共享叶（D303 去重，统计先行
// 核实）：字符串找首个 "{" 位置一实参字面固定形
// `EXPR.indexOf("{")` 内联原在 stage 内非并行非叶
// 三面四处代码（protocol/review-notes 1：
// parseReviewReply 中 reply（string）找首个 "{" 得
// start，其后 lastIndexOf("}") 与 start<0||end<=start
// 抛 review-unparseable、slice(start,end+1) 解析照
// 常；tools/aux-video 2：expandAuxPlaylistEntries 中
// outcome.stdout（RunOutcome 的 string）在超时/截断/
// exitCode 检查之后找首个 "{" 得 jsonStart，其后
// jsonStart<0/解析/对象形检查同抛 extract-failed
// （playlist 文档）照常；fetchAuxVideoInfo 中
// infoOutcome.stdout（同 string）在超时/截断/
// exitCode（带 Cookie 失败归类）检查之后找首个
// "{" 得 jsonStart，其后 jsonStart<0/解析/对象形检
// 查同抛 extract-failed（metadata 文档）照常；
// tools/aux-video-parse 1：registerAuxVideoParseTools
// 的 executor 中 infoOutcome.stdout（同 string）在
// 超时/截断/exitCode（unsupported/login 归类）检查
// 之后找首个 "{" 得 jsonStart，其后 jsonStart<0/解
// 析同抛 extract-failed、直播检查在后照常；四处接
// 收者皆字符串、恰一实参且为字面量 "{"、无实参求
// 值副作用，周围检查与前后判定原样保留，三面其余
// 差异（各面解析口径与抛错码）不下沉本叶）。现收
// 口本叶单本体，三面各加一条边到本零 import 叶
// （三面皆 ../runtime/ 跨目录、三面原皆已有 runtime
// 边），调用结构与三面导出面零改。签名接收者首参
// + 元组 rest 镜像 TS lib String.indexOf(
// searchString: string, position?: number): number
// 的一实参固定形（searchString 收窄为字面 "{"、单
// 签名无重载，同 D275/D276/D277/D283/D285/D289/
// D290/D291/D292/D293/D294/D295/D296/D297/D298/
// D299/D300/D301/D302 字面形），四处推断型与原成
// 员调用全同（皆 number）。元组 rest 展开传参逐字
// 保留 argc 不可省：一实参到达成员调用仍为一
// argc；JS 侧多余实参原形透传本体（第二实参即原
// 成员调用的 position 位，同原形口径）；被 patch
// 的 String.prototype.indexOf 照常以成员调用语义被
// 调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// indexOf 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面实
// 参无求值副作用，属性读与实参求值次序差不可观
// 察，四处接收者皆普通变量/属性串、属性读次数同
// 原形）。口径逐字保留不借去重收紧：由同一成员调
// 用找首个 ASCII "{" U+007B 的下标（"{" 回 0、
// "a{b" 回 1、"xx{\"a\":1}" 回 2、"{{" 回 0；
// ""/"abc"/"}" 全角"｛"/"a｛b" 皆回 -1，仅 ASCII
// 左花括号命中，三面差异在调用点原样保留、不下沉
// 本叶）；不校验入参（除该成员调用本身）。异形不
// 并：.indexOf 其他字面/变量实参形（indexOf("\n")
// 等皆非本固定形）、lastIndexOf("}") 形、
// startsWith("{")/includes("{") 形不并；全量同三
// 面四处无残留。唯一可见差：同步抛错的 stack 串多
// 一帧本叶（任何抽叶皆然，消息首行与调用点帧仍
// 在，三面无 stack 解析依赖）；接收者非字符串的
// JS 侧误用抛错消息中变量名异（text 与原 reply/
// outcome.stdout/infoOutcome.stdout），四处接收者恒
// 为字符串、不可达。
// 选形登记（统计先行，loop347 基线 stage 420 ts
// 与全量 framework 781 ts 以 TS AST 复算，明细
// stats347.txt/scan347.txt，本轮取 D302 登记首选
// 一实参字面实例方法形，stage 非并行非叶三面四处
// 全收、全量同三面四处无残留；并避开并行面
// agent-chat、hosted、i18n、capability 系、
// tools/team、server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// pages-app.js）：下一候选登记 slice(0,48) 二实参
// 字面形 stage 三面三处（browser/manager 1、
// kernel/loop/agent-loop 1、protocol/server 1，接
// 收者皆字符串，全量五面五处残留 kernel/source-pin
// 1、plugins/host 1 未入 stage，同本形元组 rest 可
// 收，scan347 通用字面形扫描新核）；次选登记
// slice(0,160) stage 三面三处、get("sessionId")
// stage 三面五处（url.searchParams 接收者）、
// startsWith("/api/personal/") stage 两面两处含并
// 行面 tools/personal 不取、startsWith("\\")/
// startsWith("#") stage 各两面两处含 capability 系
// 不取、endsWith("\n") stage 三面五处含 capability
// 系不取、endsWith("/") stage 六面八处含
// capability 系不取、includes("..") stage 七面十
// 一处含 capability 系不取。既有叶扩展登记不取：
// Buffer.from 一实参 stage 非叶十一面十四处、
// Object.freeze 一实参非叶两面八处含并行面
// tools/team、Promise.all 一实参非叶仅并行面
// tools/team 三处、Date.parse 一实参非叶四面六处
// （kernel/loop/golden308、tools/aux-fetch、
// tools/capability55、tools/evidence311）、new
// TextDecoder 一实参非叶两面七处含 capability 系、
// new TextDecoder 零实参 stage 零处全量三面三处未
// 入 stage；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify 一
// 实参、Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参，明细 stats347.txt）；sites JS 未
// 碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D275/D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/
// D297/D298/D299/D300/D301/D302 口径）。

export function indexOfOpenBrace(
  text: string,
  ...args: [searchString: "{"]
): number {
  return text.indexOf(...args);
}
