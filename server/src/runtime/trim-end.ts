// trim-end 共享叶（D274 去重，统计先行核实）：
// 字符串尾空白裁剪零实参固定形 `EXPR.trimEnd()`
// 内联原在 stage 内非并行非叶三面三处代码（kernel/
// loop/tool-weak305 1：capBytes305 截断后
// `${out.trimEnd()}…`；memory/mirror 1：
// renderMemoryMd 中 `preamble.trimEnd()` 入行表；
// tools/aux-fetch 1：auxLedgerSubmitExecutor 中
// `${markdown.trimEnd()}\n…` 落盘内容拼接；三处
// 接收者皆字符串（截断累积串、preamble 参数、
// markdown 参数）、恰零实参、无实参求值副作用，
// 续接模板/入表与周围逻辑原样保留）。现收口本叶
// 单本体，三面各加一条边到本零 import 叶
// （tool-weak305 ../../runtime、mirror 与
// aux-fetch ../runtime；三面原皆已有 runtime 边，
// tool-weak305 头注依赖清单同批更正），调用结构与
// 三面导出面零改。签名接收者首参 + 元组 rest 逐字
// 镜像 TS lib String.trimEnd(): string（单签名无
// 重载），三处推断型与原成员调用全同（皆 string）。
// 元组 rest 展开传参逐字保留 argc 不可省：零实参
// 到达成员调用仍为零 argc；JS 侧多余实参原形透传
// 本体（被本体忽略，同原成员调用口径）；被 patch 的
// String.prototype.trimEnd 照常以成员调用语义被
// 调用（this 为接收者串本身、同原形）、同 argc、
// 同实参身份，返回值与同步抛错身份全同，接收者
// trimEnd 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存）。口径
// 逐字保留不借去重收紧：由同一成员调用裁尾部
// White_Space + 行终止符（空格/制表/换行/回车/
// NBSP/Unicode 空白/BOM 等照原生口径、只裁尾不裁
// 首、内嵌空白不动、空串与全空白回空串）；不校验
// 入参（除该成员调用本身）。唯一可见差：同步抛错
// 的 stack 串多一帧本叶（任何抽叶皆然，消息首行
// 与调用点帧仍在，三面无 stack 解析依赖）；接收者
// 非字符串的 JS 侧误用抛错消息中变量名异（text 与
// 原 out/preamble/markdown），三处接收者恒为
// 字符串、不可达。
// 选形登记（统计先行，loop317 stage 387 ts 与全量
// framework 751 ts 以 TS AST 复算，明细
// stats318.txt 与扩面 stats318b.txt，本轮取零实参
// 实例方法形，stage 非并行非叶三面三处全收；并
// 避开并行路大概率改动面 server-main、tools/
// personal、tools/builtins、tool-catalog、registry
// 系、capability 系、pages-auth、agent-chat.js、
// i18n、golden 系及 test/silly/cap 本轮可能动的
// 面）：未入 stage 面同式内联非并行二面二处
// （kernel/loop/deduction、runtime/shelf-catalog）
// 与 capability 系 tools/capability50 一处留原面
// 登记；同族 .trimStart() stage 仅 capability 系
// 二处、全量另 kernel/failure-diagnosis 一处，
// .trim() 巨面形非本固定形，皆不并。下一候选登记
// .unshift 一实参 stage 三面三处（kernel/
// delegation-view、kernel/loop/prompt-versions、
// runtime/connector，接收者数组形须另核）、
// .includes(":") stage 四面四处（runtime/shelf、
// runtime/volunteer、tools/aux-fetch、tools/
// github-pr）、.at(-1) stage 两面两处（access/
// compat、kernel/loop/agent-loop，接收者数组形
// 须另核）、TextDecoder .decode() stage 两面两处
// （access/http、tools/aux-fetch，接收者解码器形
// 须另核）、.decode 二实参 stage 两面四处（同二
// 面 stream 形）；Buffer.from 一实参 stage 残留
// 八面九处属既有叶扩展、Object.freeze 一实参
// stage 残留二面八处（tools/defaults307 4、
// tools/team 4，team 为 loop317 新面、并行路
// 可能续动）属既有叶扩展、Promise.all 一实参
// stage 残留 tools/team 二处属既有叶扩展、
// Math.max/min 一实参皆全 spread 形、new Date
// 一实参含两既有叶本体 spread、Date.parse 一实
// 参残留 evidence311 一处属既有叶扩展、Reflect.
// apply 三实参单面两处非多面、new TextDecoder
// 一实参残留 skills/doc 一处属既有叶扩展，皆登记
// 不取；更大形超干净单批（Math.round、JSON.
// parse、Math.min 二实参、JSON.stringify 一实
// 参、Math.floor、Date.now、Array.isArray），
// 巨面形（Object.entries/keys、Number.isInteger/
// isFinite、new Set/Map 零实参等）非干净单批；
// sites JS 未碰。
// 零 import（String 原型成员）、不进 runtime/index
// 公共面（同 D273 口径）。

export function trimEnd(text: string, ...args: []): string {
  return text.trimEnd(...args);
}
