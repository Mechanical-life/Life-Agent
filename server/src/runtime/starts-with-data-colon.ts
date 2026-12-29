// starts-with-data-colon 共享叶（D298 去重，统计先
// 行核实）：字符串以 "data:" 开头判定一实参字面固定形
// `EXPR.startsWith("data:")` 内联原在 stage 内非并行非
// 叶两面两处代码（tools/mcp 1：
// ModernHttpMcpTransport.deliver 的 SSE 应答分支逐行
// trim 后取 trimmed（string）后取反判非 data: 行跳过、
// data: 行再 slice("data:".length) 取 payload（slice
// 字面原样保留在调用点）；tools/rich-card 1：
// checkRefId 内 att/file 引用 id 取 v（typeof string、
// 非空、长度上限校验后 string）后与 /\s/ 空白判定、
// 控制字符判定同一短路或链判引用 id 不得为 data: 内嵌
// 载荷；两处接收者皆字符串、恰一实参且为字面量
// "data:"、无实参求值副作用，周围取反/短路与前后判定
// 原样保留，两面其余差异（mcp 的 payload 切取与
// [DONE]/JSON 解析、rich-card 同链其余两判定与报错文
// 案）不下沉本叶）。现收口本叶单本体，两面各加一条边
// 到本零 import 叶（两面皆 ../runtime/ 跨目录、原皆已
// 有 runtime 边），调用结构与两面导出面零改。签名接
// 收者首参 + 元组 rest 镜像 TS lib
// String.startsWith(searchString: string, position?:
// number): boolean 的一实参固定形（searchString 收窄
// 为字面 "data:"、单签名无重载，同 D276/D277/D283/
// D285/D289/D290/D291/D292/D293/D294/D295/D296/D297
// 字面形），两处推断型与原成员调用全同（皆
// boolean）。元组 rest 展开传参逐字保留 argc 不可
// 省：一实参到达成员调用仍为一 argc；JS 侧多余实参原
// 形透传本体（第二实参即原成员调用的 position 位，
// 同原形口径）；被 patch 的 String.prototype.startsWith
// 照常以成员调用语义被调用（this 为接收者串本身、同
// 原形）、同 argc、同实参身份，返回值与同步抛错身份
// 全同，接收者 startsWith 属性每调用恰读一次同原形
// （import 后 patch、接收者自有属性照常生效，不缓
// 存；字面实参无求值副作用，属性读与实参求值次序差
// 不可观察，两处接收者皆普通变量）。口径逐字保留不
// 借去重收紧：由同一成员调用判串是否恰以 "data:" 开
// 头（"data:"、"data: {\"x\":1}"、"data:text/plain;base64,AA"
// 回 true，"DATA:" 大小写敏感、"data"、" data:" 前空
// 格、"xdata:"、"" 皆回 false，mcp 面先 trim 故行首
// 空格照常命中、rich-card 面不 trim 且空白本身同链先
// 拒，两面差异在调用点原样保留、不下沉本叶）；不校验
// 入参（除该成员调用本身）。
// 异形不并：.startsWith 其他字面/变量实参形（同面
// slice("data:".length)、includes("text/event-stream")
// 等皆非本固定形）不并；全量残留五面六处同形未入
// stage 不在本批（access/anthropic 1、access/gemini
// 1、access/image-refs 1、access/openai-compatible
// 2、access/qwen-responses 1，合并全量时同叶可收）。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何抽
// 叶皆然，消息首行与调用点帧仍在，两面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中变量名
// 异（text 与原 trimmed/v），两处接收者恒为字符串、
// 不可达。
// 选形登记（统计先行，loop342 基线 stage 415 ts 与全
// 量 framework 776 ts 以 TS AST 复算，明细
// stats342.txt，本轮取 D297 登记首选一实参字面实例方
// 法形，stage 非并行非叶两面两处全收、全量七面八处残
// 留 access 系五面六处；并避开并行面 server-main、
// tools/personal、tools/builtins、tool-catalog、
// registry 系、capability 系、tools/team、
// agent-chat.js、pages-app.js）：下一候选登记
// includes("\n") stage 两面两处（access/http、
// kernel/loop/agent-loop，全量三面三处残留
// kernel/loop/intent，同本形元组 rest 可收）；次选登
// 记 startsWith(".") stage 两面两处（skills/
// reference-files、tools/github-pr，全量五面五处含
// registry 系）、startsWith("/api/personal/") stage
// 两面两处含并行面 tools/personal 不取、
// startsWith("\\")/startsWith("#") stage 各两面两处
// 含 capability 系不取。既有叶扩展登记不取：
// Buffer.from 一实参 stage 非叶十一面十四处、
// Object.freeze 一实参非叶两面八处含并行面
// tools/team、Promise.all 一实参非叶仅并行面
// tools/team 三处、Date.parse 一实参非叶四面六处
// （kernel/loop/golden308、tools/aux-fetch、tools/
// capability55、tools/evidence311）、new TextDecoder
// 一实参非叶两面七处含 capability 系、new
// TextDecoder 零实参 stage 零处全量三面三处未入
// stage；更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray、new Set/Map 零实参，明细
// stats342.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D276/D277/D283/D285/D289/D290/D291/D292/
// D293/D294/D295/D296/D297 口径）。

export function startsWithDataColon(
  text: string,
  ...args: [searchString: "data:"]
): boolean {
  return text.startsWith(...args);
}
