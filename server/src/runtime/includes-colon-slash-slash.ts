// includes-colon-slash-slash 共享叶（D297 去重，统计先
// 行核实）：字符串含 "://" 子串判定一实参字面固定形
// `EXPR.includes("://")` 内联原在 stage 内非并行非叶两
// 面两处代码（kernel/egress 1：hostKey 取 raw: string
// 后 `raw.includes("://") ? raw : https:// 前缀补全` 判
// 裸 host 是否已带 scheme 再交 normalizeEgressHost；
// plugins/manifest 1：validateManifest 内 ui 条目
// plugin-page 目标取 pagePath（reqString 校验后
// string）后与 startsWith("/") 取反、includes("..")、
// includes("\\") 同一短路或链判页面路径不得带 scheme；
// 两处接收者皆字符串、恰一实参且为字面量 "://"、无实
// 参求值副作用，周围三元/短路与前后判定原样保留，两面
// 其余差异（egress 补 https 前缀、manifest 同链其余三
// 判定与报错文案）不下沉本叶）。现收口本叶单本体，两面
// 各加一条边到本零 import 叶（两面皆 ../runtime/ 跨目
// 录、原皆已有 runtime 边），调用结构与两面导出面零
// 改。签名接收者首参 + 元组 rest 镜像 TS lib
// String.includes(searchString: string, position?:
// number): boolean 的一实参固定形（searchString 收窄
// 为字面 "://"、单签名无重载，同 D276/D277/D283/D285/
// D289/D290/D291/D292/D293/D294/D295/D296 字面形），
// 两处推断型与原成员调用全同（皆 boolean）。元组 rest
// 展开传参逐字保留 argc 不可省：一实参到达成员调用仍
// 为一 argc；JS 侧多余实参原形透传本体（第二实参即原
// 成员调用的 position 位，同原形口径）；被 patch 的
// String.prototype.includes 照常以成员调用语义被调用
// （this 为接收者串本身、同原形）、同 argc、同实参身
// 份，返回值与同步抛错身份全同，接收者 includes 属性
// 每调用恰读一次同原形（import 后 patch、接收者自有
// 属性照常生效，不缓存；字面实参无求值副作用，属性读
// 与实参求值次序差不可观察，两处接收者皆普通变量）。
// 口径逐字保留不借去重收紧：由同一成员调用判串是否含
// "://"（"https://example.com"、"a://b"、"://" 本身
// 回 true，"example.com"、"https:example.com"、
// "a:/b"、":/"、"//"、"" 回 false，任意位置命中皆
// true、不校验 scheme 合法性）；不校验入参（除该成员
// 调用本身）。
// 异形不并：.includes 其他字面/变量实参形（同面
// includes("..")/includes("\\")、startsWith("/") 等皆
// 非本固定形）不并；全量残留两面两处同形未入 stage
// 不在本批（access/domain-allowlist 1、
// tools/aux-platforms 1，合并全量时同叶可收）。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何抽
// 叶皆然，消息首行与调用点帧仍在，两面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中变量名
// 异（text 与原 raw/pagePath），两处接收者恒为字符
// 串、不可达。
// 选形登记（统计先行，loop341 基线 stage 414 ts 与全
// 量 framework 775 ts 以 TS AST 复算，明细
// stats341.txt，本轮取 D296 登记首选一实参字面实例方
// 法形，stage 非并行非叶两面两处全收、全量四面四处残
// 留 access/domain-allowlist、tools/aux-platforms 两
// 面两处；并避开并行面 server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// capability 系、tools/team、agent-chat.js、
// pages-app.js）：下一候选登记 startsWith("data:")
// stage 两面两处（tools/mcp、tools/rich-card，全量七
// 面八处残留 access 系五面六处，同本形元组 rest 可
// 收）；次选登记 includes("\n") stage 两面两处
// （access/http、kernel/loop/agent-loop，全量三面三
// 处残留 kernel/loop/intent）、startsWith(".") stage
// 两面两处（skills/reference-files、tools/github-pr，
// 全量五面五处含 registry 系）、
// startsWith("/api/personal/") stage 两面两处含并行面
// tools/personal 不取、startsWith("\\")/startsWith("#")
// stage 各两面两处含 capability 系不取。既有叶扩展登
// 记不取：Buffer.from 一实参 stage 非叶十一面十四
// 处、Object.freeze 一实参非叶两面八处含并行面
// tools/team、Promise.all 一实参非叶仅并行面
// tools/team 三处、Date.parse 一实参非叶四面六处
// （kernel/loop/golden308、tools/aux-fetch、tools/
// capability55、tools/evidence311）、new TextDecoder
// 一实参非叶两面七处含 capability 系、new
// TextDecoder 零实参 stage 零处全量三面三处未入
// stage；更大形超干净单批（Math.round、JSON.parse、
// Math.min 二实参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray、new Set/Map 零实参，明细
// stats341.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D276/D277/D283/D285/D289/D290/D291/D292/
// D293/D294/D295/D296 口径）。

export function includesColonSlashSlash(
  text: string,
  ...args: [searchString: "://"]
): boolean {
  return text.includes(...args);
}
