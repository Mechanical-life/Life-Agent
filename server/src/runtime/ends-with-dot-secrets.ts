// ends-with-dot-secrets 共享叶（D292 去重，统计先行
// 核实）：字符串以 ".secrets" 结尾判定一实参字面固定
// 形 `EXPR.endsWith(".secrets")` 内联原在 stage 内非
// 并行非叶两面两处代码（packages/agent-package 1：
// isSensitiveEntryPath 中 `base.endsWith(".secrets")`
// 判包条目基名为敏感名拒入包，位于
// base.includes("credential") 与 D291
// endsWithDotSecret(base, ".secret") 之后同一短路或
// 链末位，base 为 rel.split("/") 末段
// (parts[parts.length-1]||"") toLowerCase 派生串；
// runtime/eco 1：isSensitiveFile 中
// `base.endsWith(".secrets")` 判导入文件基名为敏感
// 名封禁，位于同一 includes("credential") 与 D291
// endsWithDotSecret(base, ".secret") 之后同一短路或
// 链末位，base 为 String(rel).split("/") 末段
// (parts[parts.length-1]||"") toLowerCase 派生串；
// 两处接收者皆字符串、恰一实参且为字面量
// ".secrets"、无实参求值副作用，周围短路/分支与后
// 续判定原样保留）。现收口本叶单本体，两面各加一条
// 边到本零 import 叶（agent-package 为 ../runtime/
// 跨目录、eco 为 ./ 同目录；两面原皆已有 runtime
// 边），调用结构与两面导出面零改。签名接收者首参 +
// 元组 rest 镜像 TS lib
// String.endsWith(searchString: string, endPosition?:
// number): boolean 的一实参固定形（searchString 收
// 窄为字面 ".secrets"，单签名无重载，同 D277/D283/
// D285/D289/D290/D291 形），两处推断型与原成员调用
// 全同（皆 boolean）。元组 rest 展开传参逐字保留
// argc 不可省：一实参到达成员调用仍为一 argc；JS
// 侧多余实参原形透传本体（第二实参即原成员调用的
// endPosition 位，同原形口径）；被 patch 的
// String.prototype.endsWith 照常以成员调用语义被调
// 用（this 为接收者串本身、同原形）、同 argc、同实
// 参身份，返回值与同步抛错身份全同，接收者
// endsWith 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面实参
// 无求值副作用，属性读与实参求值次序差不可观察，
// 两处接收者皆普通变量）。口径逐字保留不借去重收
// 紧：由同一成员调用判串是否恰以 ".secrets" 结尾
// （".secrets" 与 "a.secrets" 回 true，"secrets"、
// "a.secret"、"A.SECRETS" 大小写敏感、"a.secrets "
// 尾空格、"" 皆回 false，两面 toLowerCase/取末段预
// 处理在调用点原样保留、不下沉本叶）；不校验入参
// （除该成员调用本身）。异形不并：.endsWith 其他字
// 面/变量实参形（同链相邻 D291 ".secret"、同函数
// includes("credential")/startsWith(".env.") 等皆非
// 本固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何
// 抽叶皆然，消息首行与调用点帧仍在，两面无 stack
// 解析依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 base），两处接收者恒为字符
// 串、不可达。
// 选形登记（统计先行，loop336 基线 stage 409 ts 与
// 全量 framework 770 ts 以 TS AST 复算，明细
// stats336.txt，本轮取 D291 登记首选一实参字面实例
// 方法形，stage 非并行非叶两面两处全收、全量亦两面
// 两处残留零；并避开并行面 server-main、tools/
// personal、tools/builtins、tool-catalog、registry
// 系、capability 系、tools/team、agent-chat.js、
// pages-app.js）：下一候选登记 endsWith("_calc")
// stage 两面两处（kernel/loop/calc-intent、tools/
// arg-repair，全量亦两面两处残留零，同本形元组 rest
// 可收）；次选登记 startsWith("utm_") stage 两面两
// 处（runtime/social-research、tools/aux-fetch，全
// 量两面两处）、includes("credential") 与
// startsWith(".env.") 各 stage 两面两处（同
// packages/agent-package、runtime/eco，全量各两面
// 两处）、includes("://") stage 两面两处（kernel/
// egress、plugins/manifest，全量四面四处残留
// access/domain-allowlist、tools/aux-platforms），
// startsWith("fe80:") stage 一面一处（runtime/
// volunteer，全量三面三处残留 kernel/redact、
// tools/osint）、endsWith(".intranet")/endsWith(
// ".corp") stage 各一面一处（tools/aux-fetch，全量
// 各两面两处残留 browser/session），单面不足两面不
// 取。既有叶扩展登记不取：Buffer.from 一实参 stage
// 非叶十一面十四处、Object.freeze 一实参非叶两面八
// 处含并行面 tools/team、Promise.all 一实参非叶仅
// 并行面 tools/team 三处、Date.parse 一实参非叶四
// 面六处（kernel/loop/golden308、tools/aux-fetch、
// tools/capability55、tools/evidence311）、new
// TextDecoder 一实参非叶两面七处含 capability 系、
// new TextDecoder 零实参 stage 零处全量三面三处未
// 入 stage；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify 一实
// 参、Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参，明细 stats336.txt）；sites JS 未
// 碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D277/D283/D285/D289/D290/D291 口径）。

export function endsWithDotSecrets(
  text: string,
  ...args: [searchString: ".secrets"]
): boolean {
  return text.endsWith(...args);
}
