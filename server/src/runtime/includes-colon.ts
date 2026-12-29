// includes-colon 共享叶（D275 去重，统计先行核实）：
// 字符串含冒号判定一实参字面固定形
// `EXPR.includes(":")` 内联原在 stage 内非并行
// 非叶四面四处代码（runtime/volunteer 1：
// isLiteralIpHost 中 `h.includes(":")` 判 IPv6
// 字面；runtime/shelf 1：classifyShelfEndpoint 中
// `host.includes(":")` 入 IPv6 私网分类；tools/
// aux-fetch 1：isNonPublicHost 中
// `host.includes(":")` 转 isPrivateIp 强分类；
// tools/github-pr 1：validBranch81 中
// `ref.includes(":")` 判 fork 的 user:branch 形；
// 四处接收者皆字符串（去括号 hostname 串、URL
// hostname 串、hostnameRaw 派生串、ref 参数）、
// 恰一实参且为字面量 ":"、无实参求值副作用，
// 周围短路/分支与后续解析原样保留）。现收口本叶
// 单本体，四面各加一条边到本零 import 叶
// （volunteer 与 shelf ./、aux-fetch 与 github-pr
// ../runtime；四面原皆已有 runtime 边），调用
// 结构与四面导出面零改。签名接收者首参 + 元组
// rest 镜像 TS lib String.includes(searchString:
// string, position?: number): boolean 的一实参
// 固定形（searchString 收窄为字面 ":"，单签名
// 无重载），四处推断型与原成员调用全同（皆
// boolean）。元组 rest 展开传参逐字保留 argc
// 不可省：一实参到达成员调用仍为一 argc；JS 侧
// 多余实参原形透传本体（第二实参即原成员调用的
// position 位，同原形口径）；被 patch 的
// String.prototype.includes 照常以成员调用语义被
// 调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// includes 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；字面
// 实参无求值副作用，属性读与实参求值次序差
// 不可观察，四处接收者皆普通变量）。口径逐字
// 保留不借去重收紧：由同一成员调用判冒号是否
// 出现在串中任意位置（首尾冒号、连续冒号照
// 原生口径回 true，空串与无冒号回 false，全角
// 冒号 U+FF1A 不是 ":" 不命中）；不校验入参
// （除该成员调用本身）。异形不并：.includes
// 其他字面/变量实参形（stage 巨面）、Array 的
// includes 形皆非本固定形。唯一可见差：同步
// 抛错的 stack 串多一帧本叶（任何抽叶皆然，
// 消息首行与调用点帧仍在，四面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 h/host/ref），四处接收者
// 恒为字符串、不可达。
// 选形登记（统计先行，loop318 stage 388 ts 与
// 全量 framework 752 ts 以 TS AST 复算，明细
// stats319.txt 与扩面 stats319b.txt，本轮取一
// 实参字面实例方法形，stage 非并行非叶四面四处
// 全收；并避开并行面 server-main、tools/
// personal、tools/builtins、tool-catalog、
// registry 系、capability 系、tools/team、
// agent-chat.js、pages-app.js）：未入 stage 面
// 同式内联非并行九面十四处（tools/media 1、
// tools/osint 2、browser/session 1、access/
// openrouter 1、access/ssrf-pin 4、kernel/
// redact 2、plugins/market 1、skills/auto-apply
// 1、sandbox/runner 1）与 capability 系 tools/
// capability113 二处留原面登记。下一候选登记
// .unshift 一实参 stage 三面三处（kernel/
// delegation-view、kernel/loop/prompt-versions、
// runtime/connector，接收者数组形须另核）、
// .at(-1) stage 两面两处（access/compat、
// kernel/loop/agent-loop，接收者数组形须另核）、
// TextDecoder .decode() stage 两面两处（access/
// http、tools/aux-fetch，接收者解码器形须另
// 核）、.decode 二实参 stage 两面四处（同二面
// stream 形）、.includes(".") stage 四面五处
// （plugins/manifest 2、access/compat、skills/
// reference-files、tools/types，接收者串形须
// 另核）、.endsWith(".local") stage 三面三处
// （runtime/shelf、runtime/volunteer、tools/
// aux-fetch）；Buffer.from 一实参 stage 残留八面
// 九处属既有叶扩展、Object.freeze 一实参 stage
// 残留 tools/defaults307 四处与并行面 tools/
// team 四处属既有叶扩展、Promise.all 一实参
// stage 残留 tools/team 二处属既有叶扩展、
// Math.max/min 一实参皆全 spread 形、new Date
// 一实参含两既有叶本体 spread、Date.parse 一
// 实参残留 evidence311 一处属既有叶扩展、
// Reflect.apply 三实参单面两处非多面、new
// TextDecoder 一实参残留 skills/doc 一处属既有
// 叶扩展，皆登记不取；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify 一实参、Math.floor、Date.now、
// Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、new Set/Map 零
// 实参等）非干净单批；sites JS 未碰。
// 零 import（String 原型成员）、不进
// runtime/index 公共面（同 D274 口径）。

export function includesColon(
  text: string,
  ...args: [searchString: ":"]
): boolean {
  return text.includes(...args);
}
