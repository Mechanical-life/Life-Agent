// starts-with-fd 共享叶（D290 去重，统计先行核
// 实）：字符串以 "fd" 开头判定一实参字面固定形
// `EXPR.startsWith("fd")` 内联原在 stage 内非并行
// 非叶两面两处代码（runtime/shelf 1：
// classifyShelfEndpoint 中 `host.startsWith("fd")`
// 判自备端点 IPv6 主机为 ULA 私网入 private
// scope，位于 includesColon(host, ":") 分支内
// host==="::1"/startsWithFc(host, "fc") 之后同一
// 短路或链末位，host 为 url.hostname toLowerCase
// 后剥一尾点/方括号派生串；runtime/volunteer 1：
// isPrivateHost 中 `h.startsWith("fd")` 判字面主机
// 私网拒，位于 h==="::1"/h.startsWith("fe80:")/
// startsWithFc(h, "fc") 之后同一短路或链末位，h 为
// String(hostname||"") toLowerCase 后剥方括号派生
// 串；两处接收者皆字符串、恰一实参且为字面量
// "fd"、无实参求值副作用，周围短路/分支与后续判
// 定原样保留）。现收口本叶单本体，两面各加一条边
// 到本零 import 叶（皆 ./ 同目录；两面原皆已有
// runtime 边），调用结构与两面导出面零改。签名接
// 收者首参 + 元组 rest 镜像 TS lib
// String.startsWith(searchString: string, position?:
// number): boolean 的一实参固定形（searchString
// 收窄为字面 "fd"，单签名无重载，同 D277/D283/
// D285/D289 形），两处推断型与原成员调用全同（皆
// boolean）。元组 rest 展开传参逐字保留 argc 不可
// 省：一实参到达成员调用仍为一 argc；JS 侧多余实
// 参原形透传本体（第二实参即原成员调用的
// position 位，同原形口径）；被 patch 的
// String.prototype.startsWith 照常以成员调用语义
// 被调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// startsWith 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面实
// 参无求值副作用，属性读与实参求值次序差不可观
// 察，两处接收者皆普通变量）。口径逐字保留不借去
// 重收紧：由同一成员调用判串是否恰以 "fd" 开头
// （"fd" 与 "fd00::1" 回 true，"f"、"fc00::1"、
// "FD00::1" 大小写敏感、" fd"、"" 皆回 false，两
// 面 toLowerCase/剥方括号预处理在调用点原样保
// 留、不下沉本叶）；不校验入参（除该成员调用本
// 身）。异形不并：.startsWith 其他字面/变量实参形
// （同链相邻 "fe80:" 等皆非本固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任
// 何抽叶皆然，消息首行与调用点帧仍在，两面无
// stack 解析依赖）；接收者非字符串的 JS 侧误用抛
// 错消息中变量名异（text 与原 host/h），两处接收
// 者恒为字符串、不可达。
// 选形登记（统计先行，loop334 基线 stage 407 ts
// 与全量 framework 768 ts 以 TS AST 复算，明细
// stats334.txt，本轮取 D289 登记首选一实参字面实
// 例方法形，stage 非并行非叶两面两处全收；并避开
// 并行面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、capability
// 系、tools/team、agent-chat.js、pages-app.js）：
// 未入 stage 面同式内联非并行三面三处（browser/
// session 1、kernel/redact 1、tools/osint 1）留原
// 面登记，全量收口后残留恰此三处（叶本体同式一处
// 不计）。下一候选登记 endsWith(".secret") stage
// 两面两处（packages/agent-package、runtime/eco，
// 全量亦两面两处残留零，同本形元组 rest 可收，
// base 接收者待逐处核）；次选登记 endsWith(
// ".secrets") 同两面两处全量两面两处、endsWith(
// "_calc") stage 两面两处（kernel/loop/calc-intent、
// tools/arg-repair，全量两面两处）、startsWith(
// "utm_") stage 两面两处（runtime/social-research、
// tools/aux-fetch，全量两面两处），startsWith(
// "fe80:") stage 一面一处（runtime/volunteer，全量
// 三面三处残留 kernel/redact、tools/osint）、
// .endsWith(".intranet")/.endsWith(".corp") stage
// 各一面一处（tools/aux-fetch，全量各两面两处残
// 留 browser/session），单面不足两面不取。既有叶
// 扩展登记不取：Buffer.from 一实参 stage 非叶十一
// 面十四处、Object.freeze 一实参非叶两面八处含并
// 行面 tools/team、Promise.all 一实参非叶仅并行
// 面 tools/team 三处、Date.parse 一实参非叶四面六
// 处（kernel/loop/golden308、tools/aux-fetch、
// tools/capability55、tools/evidence311）、new
// TextDecoder 一实参非叶两面七处含 capability 系、
// new TextDecoder 零实参 stage 零处全量三面三处未
// 入 stage；更大形超干净单批（Math.round stage
// 29/80、JSON.parse 43/101、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray、new Set/Map 零实参，明细
// stats334.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D277/D283/D285/D289
// 口径）。

export function startsWithFd(
  text: string,
  ...args: [searchString: "fd"]
): boolean {
  return text.startsWith(...args);
}
