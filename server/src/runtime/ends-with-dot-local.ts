// ends-with-dot-local 共享叶（D277 去重，统计先行
// 核实）：字符串以 ".local" 结尾判定一实参字面固定
// 形 `EXPR.endsWith(".local")` 内联原在 stage 内
// 非并行非叶三面三处代码（runtime/shelf 1：
// classifyShelfEndpoint 中 `host.endsWith(".local")`
// 判自备端点主机为 mDNS/本地域名入 private scope，
// 位于 localhost/.localhost 之后、.internal/.lan/
// .home 之前同一短路或链；runtime/volunteer 1：
// isPrivateHost 中 `h.endsWith(".local")` 判字面
// 主机私网一律拒，位于 !h 与 h==="localhost" 之后
// 同一短路或链；tools/aux-fetch 1：isNonPublicHost
// 中 `host.endsWith(".local")` 判取页目标主机非
// 公网，位于 .lan/.home 之前同一短路或链；三处
// 接收者皆字符串（shelf host 为 url.hostname
// toLowerCase 后剥一尾点/方括号派生串、volunteer
// h 为 String(hostname||"") toLowerCase 后剥方括号
// 派生串、aux-fetch host 为 hostnameRaw toLowerCase
// 后剥全部尾点/方括号派生串）、恰一实参且为字面量
// ".local"、无实参求值副作用，周围短路/分支与
// 后续判定原样保留）。现收口本叶单本体，三面各加
// 一条边到本零 import 叶（shelf/volunteer 为
// ./、aux-fetch 为 ../runtime；三面原皆已有
// runtime 边），调用结构与三面导出面零改。签名
// 接收者首参 + 元组 rest 镜像 TS lib
// String.endsWith(searchString: string,
// endPosition?: number): boolean 的一实参固定形
// （searchString 收窄为字面 ".local"，单签名
// 无重载），三处推断型与原成员调用全同（皆
// boolean）。元组 rest 展开传参逐字保留 argc
// 不可省：一实参到达成员调用仍为一 argc；JS 侧
// 多余实参原形透传本体（第二实参即原成员调用的
// endPosition 位，同原形口径）；被 patch 的
// String.prototype.endsWith 照常以成员调用语义被
// 调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// endsWith 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面
// 实参无求值副作用，属性读与实参求值次序差
// 不可观察，三处接收者皆普通变量）。口径逐字
// 保留不借去重收紧：由同一成员调用判串是否恰以
// ".local" 结尾（"x.local" 与裸 ".local" 回
// true，"local" 无前导点、"x.localhost"、
// "x.local." 尾点、"x.LOCAL" 大小写敏感皆回
// false，三面 toLowerCase/剥尾点预处理在调用点
// 原样保留、不下沉本叶）；不校验入参（除该成员
// 调用本身）。异形不并：.endsWith 其他字面/变量
// 实参形（.localhost/.internal/.lan/.home 等
// 相邻同链形皆非本固定形）不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，三面
// 无 stack 解析依赖）；接收者非字符串的 JS 侧
// 误用抛错消息中变量名异（text 与原 host/h），
// 三处接收者恒为字符串、不可达。
// 选形登记（统计先行，loop321 stage 393 ts 与
// 全量 framework 755 ts 以 TS AST 复算，明细
// stats321.txt，本轮取一实参字面实例方法形，
// stage 非并行非叶三面三处全收；并避开并行面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：
// 未入 stage 面同式内联非并行三面三处（browser/
// session 1、kernel/redact 1、tools/osint 1）
// 留原面登记。下一候选登记 .unshift 一实参 stage
// 三面三处（kernel/delegation-view、kernel/loop/
// prompt-versions、runtime/connector，接收者
// 数组形须另核）、.at(-1) stage 两面两处（access/
// compat、kernel/loop/agent-loop，接收者数组形
// 须另核）、TextDecoder .decode() stage 两面
// 两处（access/http、tools/aux-fetch，接收者
// 解码器形须另核）、.decode 二实参 stage 两面
// 四处（同二面 stream 形）；Buffer.from 一实参、
// Object.freeze 一实参、Promise.all 一实参、
// Date.parse 一实参、new TextDecoder 一实参
// 残留属既有叶扩展，Math.max/min 一实参皆全
// spread 形，皆登记不取；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、new Set/Map 零
// 实参等）非干净单批；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D276 口径）。

export function endsWithDotLocal(
  text: string,
  ...args: [searchString: ".local"]
): boolean {
  return text.endsWith(...args);
}
