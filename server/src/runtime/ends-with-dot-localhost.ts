// ends-with-dot-localhost 共享叶（D283 去重，统计
// 先行核实）：字符串以 ".localhost" 结尾判定一实参
// 字面固定形 `EXPR.endsWith(".localhost")` 内联原在
// stage 内非并行非叶三面三处代码（kernel/egress 1：
// isLoopbackEgressHost 中 `bare.endsWith(".localhost")`
// 判回环主机，位于 bare==="localhost" 之后同一短路
// 或链，bare 为 coerceTrimmedString(host) toLowerCase
// 后剥方括号/端口/一尾点派生串；runtime/shelf 1：
// classifyShelfEndpoint 中 `host.endsWith(".localhost")`
// 判自备端点主机为回环入 private scope，位于
// host==="localhost" 之后、endsWithDotLocal 之前同一
// 短路或链，host 为 url.hostname toLowerCase 后剥一
// 尾点/方括号派生串；tools/aux-fetch 1：
// isNonPublicHost 中 `host.endsWith(".localhost")` 判
// 取页目标主机非公网，位于 host==="localhost" 之后
// 同一短路或链、endsWithDotLocal 判定之前，host 为
// hostnameRaw toLowerCase 后剥全部尾点/方括号派生
// 串；三处接收者皆字符串、恰一实参且为字面量
// ".localhost"、无实参求值副作用，周围短路/分支与
// 后续判定原样保留）。现收口本叶单本体，三面各加
// 一条边到本零 import 叶（egress/aux-fetch 为
// ../runtime、shelf 为 ./；三面原皆已有 runtime
// 边），调用结构与三面导出面零改。签名接收者首参
// + 元组 rest 镜像 TS lib String.endsWith(
// searchString: string, endPosition?: number):
// boolean 的一实参固定形（searchString 收窄为字面
// ".localhost"，单签名无重载，同 D277
// endsWithDotLocal 形），三处推断型与原成员调用全
// 同（皆 boolean）。元组 rest 展开传参逐字保留
// argc 不可省：一实参到达成员调用仍为一 argc；JS
// 侧多余实参原形透传本体（第二实参即原成员调用的
// endPosition 位，同原形口径）；被 patch 的
// String.prototype.endsWith 照常以成员调用语义被
// 调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// endsWith 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面
// 实参无求值副作用，属性读与实参求值次序差
// 不可观察，三处接收者皆普通变量）。口径逐字
// 保留不借去重收紧：由同一成员调用判串是否恰以
// ".localhost" 结尾（"x.localhost" 与裸
// ".localhost" 回 true，"localhost" 无前导点、
// "x.localhost." 尾点、"x.LOCALHOST" 大小写敏感、
// "x.localhosts" 皆回 false，三面 toLowerCase/剥
// 尾点预处理在调用点原样保留、不下沉本叶）；
// 不校验入参（除该成员调用本身）。异形不并：
// .endsWith 其他字面/变量实参形（.local/.internal/
// .lan/.home/.intranet/.corp 等相邻同链形皆非本
// 固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，三面
// 无 stack 解析依赖）；接收者非字符串的 JS 侧
// 误用抛错消息中变量名异（text 与原 bare/host），
// 三处接收者恒为字符串、不可达。
// 选形登记（统计先行，loop327 stage 399 ts 与
// 全量 framework 761 ts 以 TS AST 复算，明细
// stats327.txt，本轮取 D282 登记首选一实参字面
// 实例方法形，stage 非并行非叶三面三处全收；并
// 避开并行面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、capability
// 系、tools/team、agent-chat.js、pages-app.js）：
// 未入 stage 面同式内联非并行三面三处（access/
// domain-allowlist 1、browser/session 1、tools/
// osint 1）留原面登记，全量收口后残留恰此三处
// （叶本体同式一处不计）。下一候选登记
// .digest("base64url") 两面两处（plugins/
// entitlement、protocol/hosted-ticket，stage=全量，
// 接收者 node:crypto Hash/Hmac，零 import 叶需
// 结构型签名）；次选 .endsWith(".lan") /
// .endsWith(".home") / .endsWith(".internal") 各
// stage 两面两处（runtime/shelf、tools/aux-fetch；
// 全量 .lan/.home 各四面四处残留 browser/session、
// kernel/redact，.internal 五面五处残留另加
// tools/osint），同本形元组 rest 可收。既有叶扩展
// 登记不取：Buffer.from 一实参 stage 非叶十一面
// 十四处、Object.freeze 一实参非叶两面八处含并行
// 面 tools/team、Promise.all 一实参非叶仅并行面
// tools/team 两处、Date.parse 一实参非叶三面五处
// （kernel/loop/golden308、tools/capability55、
// tools/evidence311）、new TextDecoder 一实参非叶
// 两面七处含 capability 系、new TextDecoder 零
// 实参 stage 零处全量三面三处未入 stage；更大形
// 超干净单批（Math.round、JSON.parse、Math.min
// 二实参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray、new Set/Map 零实参，
// 明细 stats327.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D277/D282 口径）。

export function endsWithDotLocalhost(
  text: string,
  ...args: [searchString: ".localhost"]
): boolean {
  return text.endsWith(...args);
}
