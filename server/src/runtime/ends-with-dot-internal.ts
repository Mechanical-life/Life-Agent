// ends-with-dot-internal 共享叶（D287 去重，统计先行
// 核实）：字符串以 ".internal" 结尾判定一实参字面固定
// 形 `EXPR.endsWith(".internal")` 内联原在 stage 内非并
// 行非叶两面两处代码（runtime/shelf 1：
// classifyShelfEndpoint 中 `host.endsWith(".internal")`
// 判自备端点主机为私网入 private scope，位于
// host==="localhost"/endsWithDotLocalhost/
// endsWithDotLocal 之后、endsWithDotLan/
// endsWithDotHome 之前同一短路或链（链外更早有
// host==="metadata.google.internal" 元数据硬拒精确
// 判定，原样保留在调用点之前），host 为 url.hostname
// toLowerCase 后剥一尾点/方括号派生串；
// tools/aux-fetch 1：isNonPublicHost 中
// `host.endsWith(".internal")` 判取页目标主机非公网，
// 位于 endsWithDotLocal(host, ".local")/
// endsWithDotLan(host, ".lan")/endsWithDotHome(host,
// ".home") 判定行之后同一短路或链首位、
// .intranet/.corp 判定之前，host 为 hostnameRaw
// toLowerCase 后剥全部尾点/方括号派生串；两处接收者
// 皆字符串、恰一实参且为字面量 ".internal"、无实参
// 求值副作用，周围短路/分支与后续判定原样保留）。现
// 收口本叶单本体，两面各加一条边到本零 import 叶
// （shelf 为 ./、aux-fetch 为 ../runtime；两面原皆已
// 有 runtime 边），调用结构与两面导出面零改。签名接
// 收者首参 + 元组 rest 镜像 TS lib
// String.endsWith(searchString: string,
// endPosition?: number): boolean 的一实参固定形
// （searchString 收窄为字面 ".internal"，单签名无重
// 载，同 D277/D283/D285/D286 形），两处推断型与原成
// 员调用全同（皆 boolean）。元组 rest 展开传参逐字
// 保留 argc 不可省：一实参到达成员调用仍为一 argc；
// JS 侧多余实参原形透传本体（第二实参即原成员调用
// 的 endPosition 位，同原形口径）；被 patch 的
// String.prototype.endsWith 照常以成员调用语义被调
// 用（this 为接收者串本身、同原形）、同 argc、同实
// 参身份，返回值与同步抛错身份全同，接收者
// endsWith 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面实参
// 无求值副作用，属性读与实参求值次序差不可观察，
// 两处接收者皆普通变量）。口径逐字保留不借去重收
// 紧：由同一成员调用判串是否恰以 ".internal" 结尾
// （"x.internal" 与裸 ".internal" 回 true，
// "internal" 无前导点、"x.internal." 尾点、
// "x.INTERNAL" 大小写敏感、"x.internals" 皆回
// false，两面 toLowerCase/剥尾点预处理与 shelf 元
// 数据精确判定在调用点原样保留、不下沉本叶）；不校
// 验入参（除该成员调用本身）。异形不并：.endsWith
// 其他字面/变量实参形（.intranet/.corp 同链相邻形
// 等皆非本固定形）不并，.local/.localhost/.lan/
// .home 已各有叶。
// 唯一可见差：同步抛错的 stack 串多一帧本叶（任何
// 抽叶皆然，消息首行与调用点帧仍在，两面无 stack
// 解析依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 host），两处接收者恒为字符
// 串、不可达。
// 选形登记（统计先行，loop331 stage 404 ts 与全量
// framework 765 ts 以 TS AST 复算，明细
// stats331.txt，本轮取 D286 登记首选一实参字面实例
// 方法形，stage 非并行非叶两面两处全收；并避开并行
// 面 server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：未入
// stage 面同式内联非并行三面三处（browser/session
// 1、kernel/redact 1、tools/osint 1）留原面登记，
// 全量收口后残留恰此三处（叶本体同式一处不计）。
// 下一候选登记 .digest() 零实参 stage 两面两处
// （plugins/entitlement、protocol/hosted-ticket 验
// 签侧，全量四面四处残留 tools/capability115、
// tools/mcp-elicitation，结构型回 Buffer 需零
// import 承接）；次选 startsWith("fc") stage 两面
// 两处（runtime/shelf、runtime/volunteer，全量五面
// 五处残留 browser/session、kernel/redact、
// tools/osint），同本形元组 rest 可收；再登记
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
// 细 stats331.txt）；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D277/D283/D285/D286 口
// 径）。

export function endsWithDotInternal(
  text: string,
  ...args: [searchString: ".internal"]
): boolean {
  return text.endsWith(...args);
}
