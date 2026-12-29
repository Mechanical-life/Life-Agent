// starts-with-dot-env-dot 共享叶（D296 去重，统计先行核
// 实）：字符串以 ".env." 前缀判定一实参字面固定形
// `EXPR.startsWith(".env.")` 内联原在 stage 内非并行非
// 叶两面两处代码（packages/agent-package 1：
// isSensitiveEntryPath 取路径末段小写化为 base 后
// `base.startsWith(".env.")` 与同链 base === ".env" /
// base === ".envrc" 等值判定同一短路或链判敏感文件名
// 封禁；runtime/eco 1：isSensitiveFile 同形取末段小写
// 化为 base 后同一短路或链同判；两处接收者皆小写化末
// 段字符串、恰一实参且为字面量 ".env."、无实参求值副
// 作用，周围短路/分支与前后判定原样保留，两面其余差
// 异（如 credentials.json 等值、credentials/ 段判定）
// 不下沉本叶）。现收口本叶单本体，两面各加一条边到本
// 零 import 叶（agent-package 为 ../runtime/ 跨目录、
// eco 为 ./ 同目录；两面原皆已有 runtime 边），调用结
// 构与两面导出面零改。签名接收者首参 + 元组 rest 镜像
// TS lib String.startsWith(searchString: string,
// position?: number): boolean 的一实参固定形
// （searchString 收窄为字面 ".env."，单签名无重载，同
// D277/D283/D285/D289/D290/D291/D292/D293/D294/D295
// 形），两处推断型与原成员调用全同（皆 boolean）。元
// 组 rest 展开传参逐字保留 argc 不可省：一实参到达成
// 员调用仍为一 argc；JS 侧多余实参原形透传本体（第二
// 实参即原成员调用的 position 位，同原形口径）；被
// patch 的 String.prototype.startsWith 照常以成员调用
// 语义被调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// startsWith 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面实参无
// 求值副作用，属性读与实参求值次序差不可观察，两处接
// 收者皆普通变量）。口径逐字保留不借去重收紧：由同一
// 成员调用判串是否以 ".env." 开头（".env.local" 与
// ".env."/".env.production"/".env.x" 回 true，
// ".env"（无尾点、由同链等值判定另封）、".envrc"
// （同链等值另封）、"x.env.local"/".ENV.local" 大小写
// 敏感、".en"/"" 皆回 false；两面接收者先小写化故大
// 写文件名照常命中，小写化在调用点原样保留、不下沉本
// 叶）；不校验入参（除该成员调用本身）。
// 异形不并：.startsWith 其他字面/变量实参形（同面
// .env/.envrc 等值判定、includesCredential /
// endsWith .secret/.secrets 叶调用等皆非本固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何抽
// 叶皆然，消息首行与调用点帧仍在，两面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中变量名
// 异（text 与原 base），两处接收者恒为字符串、不可
// 达。
// 选形登记（统计先行，loop340 基线 stage 413 ts 与全
// 量 framework 774 ts 以 TS AST 复算，明细
// stats340.txt，本轮取 D295 登记首选一实参字面实例方
// 法形，stage 非并行非叶两面两处全收、全量亦两面两处
// 残留零；并避开并行面 server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// capability 系、tools/team、agent-chat.js、
// pages-app.js）：下一候选登记 includes("://")
// stage 两面两处（kernel/egress、plugins/manifest，
// 全量四面四处残留 access/domain-allowlist、tools/
// aux-platforms，同本形元组 rest 可收）；次选登记
// startsWith("data:") stage 两面两处（tools/mcp、
// tools/rich-card，全量七面八处残留 access 系五面六
// 处）、includes("\n") stage 两面两处（access/http、
// kernel/loop/agent-loop，全量三面三处残留 kernel/
// loop/intent）、startsWith(".") stage 两面两处
// （skills/reference-files、tools/github-pr，全量五
// 面五处含 registry 系）、startsWith("/api/personal/")
// stage 两面两处含并行面 tools/personal 不取、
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
// stats340.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D277/D283/D285/D289/D290/D291/D292/D293/
// D294/D295 口径）。

export function startsWithDotEnvDot(
  text: string,
  ...args: [searchString: ".env."]
): boolean {
  return text.startsWith(...args);
}
