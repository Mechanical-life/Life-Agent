// digest-base64url 共享叶（D284 去重，统计先行
// 核实）：哈希/HMAC 摘要以 "base64url" 编码取串一
// 实参字面固定形 `EXPR.digest("base64url")` 内联原
// 在 stage 内非并行非叶两面两处代码（plugins/
// entitlement 1：signEntitlementAssertion 中
// createHmac("sha256", key).update(载荷串) 链尾
// `.digest("base64url")` 取权益断言 sig；protocol/
// hosted-ticket 1：signHostedTicket 中
// createHmac("sha256", secret).update(segment) 链尾
// `.digest("base64url")` 取票据 signature；两处接收
// 者皆 node:crypto Hmac（update 返回自身）、恰一实
// 参且为字面量 "base64url"、无实参求值副作用，链
// 上 createHmac/update 与后续拼串/回对象原样保
// 留）。现收口本叶单本体，两面各加一条边到本零
// import 叶（皆 ../runtime；两面原皆已有 runtime
// 边），调用结构与两面导出面零改。签名接收者首参
// 结构型 { digest(...args: [encoding: "base64url"]):
// string } + 元组 rest 镜像 @types/node Hash/Hmac
// digest(encoding: BinaryToTextEncoding): string
// 的一实参固定形（encoding 收窄为字面
// "base64url"，单签名无重载，零 import 故不引
// node:crypto 类型、结构型承接 Hmac，两处推断型
// 与原成员调用全同，皆 string）。元组 rest 展开
// 传参逐字保留 argc 不可省：一实参到达成员调用仍
// 为一 argc；JS 侧多余实参原形透传本体（同原形口
// 径，node digest 忽略多余实参）；接收者 digest 属
// 性每调用恰读一次同原形（自有属性/原型 patch 照
// 常生效，不缓存；字面实参无求值副作用，属性读与
// 实参求值次序差不可观察，两处接收者皆链式表达
// 式、求值次序同原形在属性读之前），this 为接收
// 者本身、同 argc、同实参身份，返回值与同步抛错
// 身份全同。口径逐字保留不借去重收紧：由同一成
// 员调用取摘要的 base64url 串（无填充、-/_ 字母
// 表，node:crypto 口径原样），不校验入参（除该成
// 员调用本身）；同面 digest() 零实参形（两面验签
// 侧各一处取 Buffer 比对）与 .digest("hex") /
// .toString("base64url") 等异形不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任
// 何抽叶皆然，消息首行与调用点帧仍在，两面无
// stack 解析依赖）；接收者非 Hmac 的 JS 侧误用抛
// 错消息中变量名异（hash 与原链式表达式），两处
// 接收者恒为 Hmac、不可达。
// 选形登记（统计先行，loop328 stage 400 ts 与全
// 量 framework 762 ts 以 TS AST 复算，明细
// stats328.txt，本轮取 D283 登记首选一实参字面实
// 例方法形，stage 非并行非叶两面两处全收、stage
// =全量收口后双图残留零；并避开并行面 server-
// main、tools/personal、tools/builtins、tool-
// catalog、registry 系、capability 系、tools/
// team、agent-chat.js、pages-app.js）。下一候选
// 登记 .endsWith(".lan") / .endsWith(".home") /
// .endsWith(".internal") 各 stage 两面两处
// （runtime/shelf、tools/aux-fetch；全量 .lan/
// .home 各四面四处残留 browser/session、kernel/
// redact，.internal 五面五处残留另加 tools/
// osint），同 D283 形元组 rest 可收；次选
// .digest() 零实参 stage 两面两处（同本轮两面验
// 签侧，全量四面四处残留 tools/capability115、
// tools/mcp-elicitation，结构型回 Buffer 需零
// import 承接）。既有叶扩展登记不取：Buffer.from
// 一实参 stage 非叶十一面十四处、Object.freeze
// 一实参非叶两面八处含并行面 tools/team、
// Promise.all 一实参非叶仅并行面 tools/team 两
// 处、Date.parse 一实参非叶三面五处（kernel/loop/
// golden308、tools/capability55、tools/
// evidence311）、new TextDecoder 一实参非叶两面
// 七处含 capability 系、new TextDecoder 零实参
// stage 零处全量三面三处未入 stage；更大形超干净
// 单批（Math.round stage 28/78、JSON.parse
// 43/101、Math.min 二实参 49/99、JSON.stringify
// 一实参 52/134、Math.floor 50/137、Date.now
// 58/191、Array.isArray、new Set/Map 零实参，明
// 细 stats328.txt）；sites JS 未碰。
// 零 import（结构型签名）、不进 runtime/index
// 公共面（同 D283 口径）。

export function digestBase64url(
  hash: { digest(...args: [encoding: "base64url"]): string },
  ...args: [encoding: "base64url"]
): string {
  return hash.digest(...args);
}
