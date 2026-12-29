// digest-buffer 共享叶（D288 去重，统计先行核
// 实）：哈希/HMAC 摘要零实参取 Buffer 固定形
// `EXPR.digest()` 内联原在 stage 内非并行非叶两面
// 两处代码（plugins/entitlement 1：
// verifyEntitlementAssertion 验签侧
// createHmac("sha256", keyBytes(secret)).update(载
// 荷串) 链尾 `.digest()` 取 expectedSig 与给定 sig
// 解码 Buffer 等长 timingSafeEqual 比对；protocol/
// hosted-ticket 1：verifyHostedTicket 验票侧
// createHmac("sha256", secret).update(segment) 链
// 尾 `.digest()` 取 expected 与票面 signature 解码
// Buffer 等长 timingSafeEqual 比对；两处接收者皆
// node:crypto Hmac（update 返回自身）、恰零实参、
// 无实参求值副作用，链上 createHmac/update 与后续
// 解码/等长/恒时比对/分支原样保留）。现收口本叶单
// 本体，两面各加一条边到本零 import 叶（皆
// ../runtime；两面原皆已有 runtime 边，含同面签发
// 侧 D284 digest-base64url 边），调用结构与两面导
// 出面零改。签名接收者首参结构型
// { digest(...args: []): Buffer } + 空元组 rest 镜
// 像 @types/node Hash/Hmac digest(): Buffer 的零实
// 参固定形（单签名无重载，零 import 故不引
// node:crypto 类型、结构型承接 Hmac，Buffer 为全
// 局类型，两处推断型与原成员调用全同，皆
// Buffer）。空元组 rest 展开传参逐字保留 argc 不
// 可省：零实参到达成员调用仍为零 argc；JS 侧多余
// 实参原形透传本体（同原形口径，如误传编码串即原
// 成员调用的 encoding 位）；接收者 digest 属性每
// 调用恰读一次同原形（自有属性/原型 patch 照常生
// 效，不缓存；无实参求值，属性读与实参求值次序差
// 不可观察，两处接收者皆链式表达式、求值次序同原
// 形在属性读之前），this 为接收者本身、同 argc、
// 同实参身份，返回值（同一 Buffer 引用）与同步抛
// 错身份全同。口径逐字保留不借去重收紧：由同一成
// 员调用取摘要原始字节 Buffer（node:crypto 口径
// 原样，sha256 恒 32 字节由调用点算法决定、不下沉
// 本叶），不校验入参（除该成员调用本身）；同面签发
// 侧 .digest("base64url") 已有 D284 叶、
// .digest("hex") / .toString("base64url") 等异形
// 不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何
// 抽叶皆然，消息首行与调用点帧仍在，两面无 stack
// 解析依赖）；接收者非 Hmac 的 JS 侧误用抛错消息中
// 变量名异（hash 与原链式表达式），两处接收者恒为
// Hmac、不可达。
// 选形登记（统计先行，loop332 基线 stage 405 ts
// 与全量 framework 766 ts 以 TS AST 复算，明细
// stats332.txt，本轮取 D287 登记首选零实参实例方
// 法形，stage 非并行非叶两面两处全收；并避开并行
// 面 server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、tools/
// team、agent-chat.js、pages-app.js）：未入 stage
// 面同式内联两面两处（tools/capability115 1、
// tools/mcp-elicitation 1，后者为并行面）留原面登
// 记，全量收口后残留恰此两处（叶本体同式一处不
// 计）。下一候选登记 startsWith("fc") stage 两面两
// 处（runtime/shelf、runtime/volunteer，全量五面五
// 处残留 browser/session、kernel/redact、tools/
// osint），同 endsWith 字面形元组 rest 可收；次选
// startsWith("fd") stage 两面两处（同两面，全量五
// 面五处残留同上三面）；再登记
// .endsWith(".intranet")/.endsWith(".corp") stage
// 各一面一处（tools/aux-fetch，全量各两面两处残留
// browser/session），单面不足两面不取。既有叶扩展
// 登记不取：Buffer.from 一实参 stage 非叶十一面十
// 四处、Object.freeze 一实参非叶两面八处含并行面
// tools/team、Promise.all 一实参非叶仅并行面
// tools/team 三处、Date.parse 一实参非叶三面五处
// （kernel/loop/golden308、tools/capability55、
// tools/evidence311）、new TextDecoder 一实参非叶
// 两面七处含 capability 系、new TextDecoder 零实
// 参 stage 零处全量三面三处未入 stage；更大形超干
// 净单批（Math.round、JSON.parse、Math.min 二实
// 参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray、new Set/Map 零实参，明
// 细 stats332.txt）；sites JS 未碰。
// 零 import（结构型签名 + Buffer 全局类型）、不进
// runtime/index 公共面（同 D284 口径）。

export function digestBuffer(
  hash: { digest(...args: []): Buffer },
  ...args: []
): Buffer {
  return hash.digest(...args);
}
