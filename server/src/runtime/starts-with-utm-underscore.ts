// starts-with-utm-underscore 共享叶（D294 去重，统计
// 先行核实）：字符串以 "utm_" 开头判定一实参字面固定
// 形 `EXPR.startsWith("utm_")` 内联原在 stage 内非并行
// 非叶两面两处代码（runtime/social-research 1：
// canonicalSocialUrl 遍历 searchParams 键时
// `key.startsWith("utm_")` 与 fbclid/gclid 同一短路或链
// 判追踪参数删除，key 为 URLSearchParams 键字符串、大小
// 写敏感不预处理；tools/aux-fetch 1：normalizeAuxUrl
// 遍历 searchParams 条目时
// `key.toLowerCase().startsWith("utm_")` 与
// TRACKING_PARAMS.has(key.toLowerCase()) 同一短路或链
// 判跟踪参数跳过，接收者为 key 小写化结果字符串、小写
// 化在调用点原样保留且短路后第二处 toLowerCase 求值次
// 数不变；两处接收者皆字符串、恰一实参且为字面量
// "utm_"、无实参求值副作用，周围短路/分支与后续判定
// 原样保留）。现收口本叶单本体，两面各加一条边到本零
// import 叶（social-research 为 ./ 同目录、aux-fetch
// 为 ../runtime/ 跨目录；两面原皆已有 runtime 边），调
// 用结构与两面导出面零改。签名接收者首参 + 元组 rest
// 镜像 TS lib
// String.startsWith(searchString: string, position?:
// number): boolean 的一实参固定形（searchString 收窄
// 为字面 "utm_"，单签名无重载，同 D277/D283/D285/
// D289/D290/D291/D292/D293 形），两处推断型与原成员调
// 用全同（皆 boolean）。元组 rest 展开传参逐字保留
// argc 不可省：一实参到达成员调用仍为一 argc；JS 侧多
// 余实参原形透传本体（第二实参即原成员调用的
// position 位，同原形口径）；被 patch 的
// String.prototype.startsWith 照常以成员调用语义被调
// 用（this 为接收者串本身、同原形）、同 argc、同实参
// 身份，返回值与同步抛错身份全同，接收者 startsWith
// 属性每调用恰读一次同原形（import 后 patch、接收者
// 自有属性照常生效，不缓存；字面实参无求值副作用，属
// 性读与实参求值次序差不可观察，两处接收者皆普通变
// 量/小写化结果）。口径逐字保留不借去重收紧：由同一
// 成员调用判串是否恰以 "utm_" 开头（"utm_" 与
// "utm_source" 回 true，"UTM_source" 大小写敏感、
// "utm"、" utm_source" 前空格、"xutm_source"、"" 皆
// 回 false；aux-fetch 面先小写化故大写键照常命中、
// social-research 面不小写化故大写键保留，两面差异在
// 调用点原样保留、不下沉本叶）；不校验入参（除该成员
// 调用本身）。异形不并：.startsWith 其他字面/变量实
// 参形（同面 fbclid/gclid 等值判定、TRACKING_PARAMS
// 集合判定等皆非本固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何抽
// 叶皆然，消息首行与调用点帧仍在，两面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中变量名
// 异（text 与原 key/key.toLowerCase()），两处接收者恒
// 为字符串、不可达。
// 选形登记（统计先行，loop338 基线 stage 411 ts 与全
// 量 framework 772 ts 以 TS AST 复算，明细
// stats338.txt，本轮取 D293 登记首选一实参字面实例方
// 法形，stage 非并行非叶两面两处全收、全量亦两面两处
// 残留零；并避开并行面 server-main、tools/personal、
// tools/builtins、tool-catalog、registry 系、
// capability 系、tools/team、agent-chat.js、
// pages-app.js）：下一候选登记 includes("credential")
// stage 两面两处（packages/agent-package、
// runtime/eco，全量亦两面两处残留零，同本形元组 rest
// 可收）；次选登记 startsWith(".env.") stage 两面两处
// （同 packages/agent-package、runtime/eco，全量亦两
// 面两处）、includes("://") stage 两面两处（kernel/
// egress、plugins/manifest，全量四面四处残留
// access/domain-allowlist、tools/aux-platforms）、
// startsWith("data:") stage 两面两处（tools/mcp、
// tools/rich-card，全量七面八处残留 access 系五面六
// 处）、includes("\n") stage 两面两处（access/http、
// kernel/loop/agent-loop，全量三面三处残留 kernel/
// loop/intent）、startsWith(".") stage 两面两处
// （skills/reference-files、tools/github-pr，全量五面
// 五处含 registry 系），
// startsWith("/api/personal/") stage 两面两处含并行面
// tools/personal 不取、startsWith("\\")/startsWith("#")
// stage 各两面两处含 capability 系不取。既有叶扩展登
// 记不取：Buffer.from 一实参 stage 非叶十一面十四处、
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
// stats338.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D277/D283/D285/D289/D290/D291/D292/D293
// 口径）。

export function startsWithUtmUnderscore(
  text: string,
  ...args: [searchString: "utm_"]
): boolean {
  return text.startsWith(...args);
}
