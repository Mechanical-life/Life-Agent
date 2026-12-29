// strip-www-prefix 共享叶（D282 去重，统计先行
// 核实）：主机名去 www. 前缀形
// `EXPR.replace(/^www\./, "")` 内联原在 stage
// 内非并行非叶四面四处代码（skills/save-scan 1：
// parsed.hostname.toLowerCase() 后的 host 查
// SHORTENERS 短链集、tools/aux-batch 1：
// new URL(rawUrl).hostname 作平台 key、
// tools/aux-fetch 1：new URL(input.finalUrl)
// .hostname 去前缀后 split(".")[0] 作 hostSlug、
// tools/aux-video-parse 1：verdict.url.hostname
// 同形作 hostSlug；四处接收者皆 string 主机名、
// 正则字面量与替换串逐字同形、返回 string 四处
// 同用，周围查集/取 slug/try-catch 分支原样
// 保留）。现收口本叶单本体，四面各加一条边到本
// 零 import 叶（皆 ../runtime；四面原皆已有
// runtime 边），调用结构与四面导出面零改。同
// strip-trailing-slashes 先例：正则与替换串收
// 入叶本体，单 string 参单签名无重载。成员调用
// 透传：value.replace(/^www\./, "") 仍以成员
// 调用语义执行（this===接收者字符串、同二
// argc、正则每调用新建同内联字面量求值、无 g
// 旗无 lastIndex 跨调用状态、锚定 ^ 只剥行首
// 一次），返回值与同步抛错身份全同，接收者
// replace 属性每调用恰读一次同原形（import 后
// patch String.prototype.replace、自有属性照常
// 生效，不缓存）；属性读与实参求值次序：原形先
// 读 EXPR.replace 再求正则字面量，本形先求
// EXPR 入叶再读属性——四处 EXPR 皆无副作用纯
// 属性读（host 变量 / .hostname），次序差不可
// 观察。口径逐字保留不借去重收紧：仅剥小写
// "www." 前缀（大写 WWW.、www 无点、非行首
// www. 皆原样回），不校验入参（除该成员调用
// 本身；JS 侧非字符串接收者同原成员调用抛错
// 口径，变量名 value 与原形接收者表达式不同，
// 抛错消息首行同类）。异形不并：.replace 其余
// 正则形（如 /^-+|-+$/g stage 三面六处、
// /^\[|\]$/g 五面六处）皆异形不并；本形 stage
// 与全量同为四面四处，全量无未入 stage 残留，
// 收口后两图残留皆零（叶本体同式一处不计）。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，四面
// 无 stack 解析依赖）。
// 选形登记（统计先行，loop326 stage 398 ts 与
// 全量 framework 760 ts 以 TS AST 全形盘点复算，
// 明细 stats326.txt，本轮取字面量正则 replace
// 形，stage 非并行非叶四面四处全收；并避开并行
// 面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、
// capability 系、tools/team、agent-chat.js、
// pages-app.js）：D281 登记「无同级干净小形」系
// 只盘了全局静态/构造形，本轮扩盘实例字面量形
// 得本形——四面四处、stage=全量零残留、四处
// 接收者同为主机名 string、正则无状态，可干净
// 收口。下一候选登记：.endsWith(".localhost")
// stage 非并行三面三处（kernel/egress、
// runtime/shelf、tools/aux-fetch；全量六面六
// 处，残留 access/domain-allowlist、browser/
// session、tools/osint 各 1），同 D277
// endsWithDotLocal 元组 rest 形可收；次选
// .digest("base64url") 两面两处（plugins/
// entitlement、protocol/hosted-ticket，stage=
// 全量，接收者为 node:crypto Hash，零 import
// 叶需结构型签名）。既有叶扩展登记不取同 D281：
// Buffer.from 一实参 stage 非叶十一面十四处、
// Object.freeze 一实参非叶两面八处（含并行面
// tools/team）、Promise.all 一实参非叶仅并行
// 面 tools/team 两处、Date.parse 一实参非叶
// 三面五处（含 capability 系）、new
// TextDecoder 一实参非叶两面七处（含
// capability 系）、new TextDecoder 零实参
// stage 零处（全量三面三处未入 stage）；更大形
// 超干净单批（Math.round stage 28 面 78 处、
// JSON.parse 43/101、Math.min 二实参 49/99、
// JSON.stringify 一实参 52/134、Math.floor
// 50/137、Date.now 58/189、Array.isArray
// 93/445、new Set 零实参 61/124、new Map
// 零实参 72/241）；sites JS 未碰。
// 零 import、不进 runtime/index 公共面（stage
// 无 runtime/index.ts，叶亦未被其引用，全量
// runtime/index 亦未引用本叶，同 D281 口径）。

export function stripWwwPrefix(value: string): string {
  return value.replace(/^www\./, "");
}
