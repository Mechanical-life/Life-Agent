// includes-dot 共享叶（D276 去重，统计先行核实）：
// 字符串含点号判定一实参字面固定形
// `EXPR.includes(".")` 内联原在 stage 内非并行
// 非叶四面五处代码（tools/types 1：toolFmtNum
// 中 `s.includes(".")` 判 toPrecision 串带小数点
// 才剥尾零；access/compat 1：
// classifyProviderError 中 `param.includes(".")`
// 判错误参数名带点分路径入 drop-param 分类；
// plugins/manifest 2：isDomainPattern 中
// `text.slice(2).includes(".")` 与
// `text.includes(".")` 判域名/通配后缀至少一级
// 点分；skills/reference-files 1：
// normalizeReferencePath 中 `base.includes(".")`
// 判基名带扩展名点才切 stem；五处接收者皆
// 字符串（toPrecision 派生串、正则/字段派生
// param 串且真值守卫在前、text 参数、slice
// 派生串、toLowerCase 派生基名串）、恰一实参
// 且为字面量 "."、无实参求值副作用，周围短路/
// 分支与后续解析原样保留）。现收口本叶单本体，
// 四面各加一条边到本零 import 叶（四面皆
// ../runtime；四面原皆已有 runtime 边），调用
// 结构与四面导出面零改。签名接收者首参 + 元组
// rest 镜像 TS lib String.includes(searchString:
// string, position?: number): boolean 的一实参
// 固定形（searchString 收窄为字面 "."，单签名
// 无重载），五处推断型与原成员调用全同（皆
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
// 不可观察，五处接收者皆普通变量或 slice 派生
// 串、slice 求值仍在属性读之前同原形）。口径
// 逐字保留不借去重收紧：由同一成员调用判点号
// 是否出现在串中任意位置（首尾点号、连续点号
// 照原生口径回 true，空串与无点号回 false，
// 全角句号 U+3002 与全角点 U+FF0E 不是 "."
// 不命中）；不校验入参（除该成员调用本身）。
// 异形不并：.includes 其他字面/变量实参形
// （stage 巨面，含 D275 已收的 ":" 形）、Array
// 的 includes 形皆非本固定形。唯一可见差：同步
// 抛错的 stack 串多一帧本叶（任何抽叶皆然，
// 消息首行与调用点帧仍在，四面无 stack 解析
// 依赖）；接收者非字符串的 JS 侧误用抛错消息中
// 变量名异（text 与原 s/param/text/base），五处
// 接收者恒为字符串、不可达。
// 选形登记（统计先行，loop320 stage 392 ts 与
// 全量 framework 754 ts 以 TS AST 复算，明细
// stats320.txt，本轮取一实参字面实例方法形，
// stage 非并行非叶四面五处全收；并避开并行面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：
// 未入 stage 面同式内联非并行二面二处
// （tools/media 1、kernel/redact 1）与并行/
// capability 系 tools/registry 1、
// tools/capability113 1 留原面登记。下一候选
// 登记 .unshift 一实参 stage 三面三处（kernel/
// delegation-view、kernel/loop/prompt-versions、
// runtime/connector，接收者数组形须另核）、
// .endsWith(".local") stage 三面三处（runtime/
// shelf、runtime/volunteer、tools/aux-fetch）、
// .at(-1) stage 两面两处（access/compat、
// kernel/loop/agent-loop，接收者数组形须另核）、
// TextDecoder .decode() stage 两面两处（access/
// http、tools/aux-fetch，接收者解码器形须另
// 核）、.decode 二实参 stage 两面四处（同二面
// stream 形）；Buffer.from 一实参、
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
// runtime/index 公共面（同 D275 口径）。

export function includesDot(
  text: string,
  ...args: [searchString: "."]
): boolean {
  return text.includes(...args);
}
