// ends-with-dot-home 共享叶（D286 去重，统计先行
// 核实）：字符串以 ".home" 结尾判定一实参字面固定
// 形 `EXPR.endsWith(".home")` 内联原在 stage 内非并
// 行非叶两面两处代码（runtime/shelf 1：
// classifyShelfEndpoint 中 `host.endsWith(".home")`
// 判自备端点主机为私网入 private scope，位于
// host==="localhost"/endsWithDotLocalhost/
// endsWithDotLocal/.internal/endsWithDotLan 之后同一
// 短路或链末位，host 为 url.hostname toLowerCase 后
// 剥一尾点/方括号派生串；tools/aux-fetch 1：
// isNonPublicHost 中 `host.endsWith(".home")` 判取
// 页目标主机非公网，位于 endsWithDotLocal(host,
// ".local")/endsWithDotLan(host, ".lan") 之后、
// .internal/.intranet/.corp 判定之前同一短路或链，
// host 为 hostnameRaw toLowerCase 后剥全部尾点/方括
// 号派生串；两处接收者皆字符串、恰一实参且为字面
// 量 ".home"、无实参求值副作用，周围短路/分支与后
// 续判定原样保留）。现收口本叶单本体，两面各加一条
// 边到本零 import 叶（shelf 为 ./、aux-fetch 为
// ../runtime；两面原皆已有 runtime 边），调用结构
// 与两面导出面零改。签名接收者首参 + 元组 rest 镜像
// TS lib String.endsWith(searchString: string,
// endPosition?: number): boolean 的一实参固定形
// （searchString 收窄为字面 ".home"，单签名无重
// 载，同 D277/D283/D285 形），两处推断型与原成员调
// 用全同（皆 boolean）。元组 rest 展开传参逐字保留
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
// 紧：由同一成员调用判串是否恰以 ".home" 结尾
// （"x.home" 与裸 ".home" 回 true，"home" 无前导
// 点、"x.home." 尾点、"x.HOME" 大小写敏感、
// "x.homes" 皆回 false，两面 toLowerCase/剥尾点预
// 处理在调用点原样保留、不下沉本叶）；不校验入参
// （除该成员调用本身）。异形不并：.endsWith 其他字
// 面/变量实参形（.internal 同链相邻形、.intranet/
// .corp 等皆非本固定形）不并，.local/.localhost/
// .lan 已各有叶。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何
// 抽叶皆然，消息首行与调用点帧仍在，两面无 stack
// 解析依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 host），两处接收者恒为字符
// 串、不可达。
// 选形登记（统计先行，loop330 stage 403 ts 与全量
// framework 764 ts 以 TS AST 复算，明细
// stats330.txt，本轮取 D285 登记首选一实参字面实例
// 方法形，stage 非并行非叶两面两处全收；并避开并行
// 面 server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：未入
// stage 面同式内联非并行两面两处（browser/session
// 1、kernel/redact 1）留原面登记，全量收口后残留
// 恰此两处（叶本体同式一处不计）。下一候选登记
// .endsWith(".internal") stage 两面两处（同本轮两
// 面 runtime/shelf、tools/aux-fetch；全量五面五处
// 残留 browser/session、kernel/redact、
// tools/osint），同本形元组 rest 可收；次选
// .digest() 零实参 stage 两面两处（plugins/
// entitlement、protocol/hosted-ticket 验签侧，全量
// 四面四处残留 tools/capability115、
// tools/mcp-elicitation，结构型回 Buffer 需零
// import 承接）；再登记 startsWith("fc") stage 两面
// 两处（runtime/shelf、runtime/volunteer，全量五面
// 五处残留 browser/session、kernel/redact、
// tools/osint）。既有叶扩展登记不取：Buffer.from 一
// 实参 stage 非叶十一面十四处、Object.freeze 一实
// 参非叶两面八处含并行面 tools/team、Promise.all
// 一实参非叶仅并行面 tools/team 两处、Date.parse
// 一实参非叶三面五处（kernel/loop/golden308、
// tools/capability55、tools/evidence311）、new
// TextDecoder 一实参非叶两面七处含 capability 系、
// new TextDecoder 零实参 stage 零处全量三面三处未
// 入 stage；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify 一
// 实参、Math.floor、Date.now、Array.isArray、new
// Set/Map 零实参，明细 stats330.txt）；sites JS 未
// 碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D277/D283/D285 口径）。

export function endsWithDotHome(
  text: string,
  ...args: [searchString: ".home"]
): boolean {
  return text.endsWith(...args);
}
