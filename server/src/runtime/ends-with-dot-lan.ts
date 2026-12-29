// ends-with-dot-lan 共享叶（D285 去重，统计先行
// 核实）：字符串以 ".lan" 结尾判定一实参字面固定
// 形 `EXPR.endsWith(".lan")` 内联原在 stage 内非并
// 行非叶两面两处代码（runtime/shelf 1：
// classifyShelfEndpoint 中 `host.endsWith(".lan")`
// 判自备端点主机为私网入 private scope，位于
// host==="localhost"/endsWithDotLocalhost/
// endsWithDotLocal/.internal 之后、.home 之前同一短
// 路或链，host 为 url.hostname toLowerCase 后剥一
// 尾点/方括号派生串；tools/aux-fetch 1：
// isNonPublicHost 中 `host.endsWith(".lan")` 判取
// 页目标主机非公网，位于 endsWithDotLocal(host,
// ".local") 之后、host.endsWith(".home") 之前同一
// 短路或链，host 为 hostnameRaw toLowerCase 后剥全
// 部尾点/方括号派生串；两处接收者皆字符串、恰一
// 实参且为字面量 ".lan"、无实参求值副作用，周围
// 短路/分支与后续判定原样保留）。现收口本叶单本
// 体，两面各加一条边到本零 import 叶（shelf 为
// ./、aux-fetch 为 ../runtime；两面原皆已有
// runtime 边），调用结构与两面导出面零改。签名接
// 收者首参 + 元组 rest 镜像 TS lib String.endsWith(
// searchString: string, endPosition?: number):
// boolean 的一实参固定形（searchString 收窄为字面
// ".lan"，单签名无重载，同 D277/D283 形），两处
// 推断型与原成员调用全同（皆 boolean）。元组 rest
// 展开传参逐字保留 argc 不可省：一实参到达成员调
// 用仍为一 argc；JS 侧多余实参原形透传本体（第二
// 实参即原成员调用的 endPosition 位，同原形口
// 径）；被 patch 的 String.prototype.endsWith 照
// 常以成员调用语义被调用（this 为接收者串本身、同
// 原形）、同 argc、同实参身份，返回值与同步抛错
// 身份全同，接收者 endsWith 属性每调用恰读一次同
// 原形（import 后 patch、接收者自有属性照常生效，
// 不缓存；字面实参无求值副作用，属性读与实参求
// 值次序差不可观察，两处接收者皆普通变量）。口径
// 逐字保留不借去重收紧：由同一成员调用判串是否恰
// 以 ".lan" 结尾（"x.lan" 与裸 ".lan" 回 true，
// "lan" 无前导点、"x.lan." 尾点、"x.LAN" 大小写
// 敏感、"x.lans" 皆回 false，两面 toLowerCase/剥
// 尾点预处理在调用点原样保留、不下沉本叶）；不校
// 验入参（除该成员调用本身）。异形不并：.endsWith
// 其他字面/变量实参形（.home/.internal 同链相邻
// 形、.intranet/.corp 等皆非本固定形）不并，
// .local/.localhost 已各有叶。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任
// 何抽叶皆然，消息首行与调用点帧仍在，两面无
// stack 解析依赖）；接收者非字符串的 JS 侧误用抛
// 错消息中变量名异（text 与原 host），两处接收者
// 恒为字符串、不可达。
// 选形登记（统计先行，loop329 stage 402 ts 与全
// 量 framework 763 ts 以 TS AST 复算，明细
// stats329.txt，本轮取 D284 登记首选一实参字面实
// 例方法形，stage 非并行非叶两面两处全收；并避开
// 并行面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、capability
// 系、tools/team、agent-chat.js、pages-app.js）：
// 未入 stage 面同式内联非并行两面两处（browser/
// session 1、kernel/redact 1）留原面登记，全量收
// 口后残留恰此两处（叶本体同式一处不计）。下一候
// 选登记 .endsWith(".home") / .endsWith(
// ".internal") 各 stage 两面两处（同本轮两面；全
// 量 .home 四面四处残留 browser/session、kernel/
// redact，.internal 五面五处残留另加 tools/
// osint），同本形元组 rest 可收；次选 .digest() 零
// 实参 stage 两面两处（plugins/entitlement、
// protocol/hosted-ticket 验签侧，全量四面四处残留
// tools/capability115、tools/mcp-elicitation，结
// 构型回 Buffer 需零 import 承接）；再登记
// startsWith("fc") stage 两面两处（runtime/
// shelf、runtime/volunteer，全量五面五处残留
// browser/session、kernel/redact、tools/osint）。
// 既有叶扩展登记不取：Buffer.from 一实参 stage 非
// 叶十一面十四处、Object.freeze 一实参非叶两面八
// 处含并行面 tools/team、Promise.all 一实参非叶
// 仅并行面 tools/team 两处、Date.parse 一实参非
// 叶三面五处（kernel/loop/golden308、tools/
// capability55、tools/evidence311）、new
// TextDecoder 一实参非叶两面七处含 capability
// 系、new TextDecoder 零实参 stage 零处全量三面
// 三处未入 stage；更大形超干净单批（Math.round
// stage 29/80、JSON.parse 43/101、Math.min 二实
// 参 50/100、JSON.stringify 一实参 52/134、
// Math.floor 51/138、Date.now 59/195、
// Array.isArray 94/450、new Set/Map 零实参，明细
// stats329.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D277/D283 口径）。

export function endsWithDotLan(
  text: string,
  ...args: [searchString: ".lan"]
): boolean {
  return text.endsWith(...args);
}
