// text-decoder-decode 共享叶（D278 去重，统计先行
// 核实）：TextDecoder 零实参收尾解码形
// `EXPR.decode()` 内联原在 stage 内非并行非叶两面
// 两处代码（access/http 1：pinned 传输 postLines
// 流读尽后 `decoder.decode()` 冲出流式解码余下
// 字节，与 buffer 拼接 trim 后作尾行 yield；
// tools/aux-fetch 1：取页正文流式读取（读尽或超
// 上限截断）后 `decoder.decode()` 冲出余下字节
// 拼入 html；两处接收者皆 const decoder =
// newTextDecoder()（D246 叶，InstanceType<typeof
// TextDecoder>，utf-8 缺省）、恰零实参、无实参
// 求值，周围流式二实参 decode(chunk/value,
// { stream: true }) 与后续拼接/分支原样保留）。
// 现收口本叶单本体，两面各加一条边到本零 import
// 叶（皆 ../runtime；两面原皆已有 runtime 边，
// 含同为 TextDecoder 系的 text-decoder 边），
// 调用结构与两面导出面零改。签名接收者首参 +
// 元组 rest 镜像 @types/node TextDecoder.decode
// (input?: NodeJS.ArrayBufferView | ArrayBuffer |
// null, options?: { stream?: boolean }): string
// 的零实参固定形（rest 收窄为空元组，单签名无
// 重载），两处推断型与原成员调用全同（皆
// string）。元组 rest 展开传参逐字保留 argc 不可
// 省：零实参到达成员调用仍为零 argc（冲尾语义
// 即由此定：无 input 冲出 stream 缓冲的未完
// 序列、重置解码器状态）；JS 侧多余实参原形
// 透传本体（第一实参即原成员调用的 input 位、
// 第二即 options 位，同原形口径）；被 patch 的
// TextDecoder.prototype.decode 照常以成员调用
// 语义被调用（this 为接收者解码器本身、同
// 原形）、同 argc、同实参身份，返回值与同步
// 抛错身份全同，接收者 decode 属性每调用恰读
// 一次同原形（import 后 patch、接收者自有属性
// 照常生效，不缓存；零实参无求值，属性读次序
// 差不可观察，两处接收者皆普通 const 变量）。
// 口径逐字保留不借去重收紧：由同一成员调用冲尾
// （完整序列回其文本、未完多字节序列回 U+FFFD
// 替换字符、空缓冲回 ""、fatal 解码器未完序列
// 同步抛 TypeError）；不校验入参（除该成员调用
// 本身）。异形不并：.decode 一实参形（stage
// 五面十一处，接收者构造参数各异）、.decode
// 二实参 stream 形（stage 两面四处，即本两面
// 流式调用本身）皆非本固定形，不并。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，两面
// 无 stack 解析依赖）；接收者非 TextDecoder 的
// JS 侧误用抛错消息中变量名同为 decoder，与
// 原形一致。
// 选形登记（统计先行，loop322 stage 394 ts 与
// 全量 framework 756 ts 以 TS AST 复算，明细
// stats322.txt，本轮取零实参实例方法形，stage
// 非并行非叶两面两处全收；并避开并行面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：
// 三候选复算与 D277 登记全同（.unshift 一实参
// stage 三面三处、.at(-1) stage 两面两处、
// .decode() stage 两面两处），取本形因接收者
// 两处同型同构造（皆 newTextDecoder()）、零
// 实参无求值、返回 string 两处同用、无泛型
// （.unshift 接收者元素型三异且改数组、.at(-1)
// 泛型返回 T|undefined 且接收者数组形须另核），
// 可最干净收口。未入 stage 面同式内联非并行
// 一面一处（plugins/host 1）留原面登记。下一
// 候选登记 .unshift 一实参 stage 三面三处
// （kernel/delegation-view、kernel/loop/
// prompt-versions、runtime/connector，接收者
// 数组形须另核）、.at(-1) stage 两面两处
// （access/compat、kernel/loop/agent-loop，
// 接收者数组形须另核）、.decode 二实参 stage
// 两面四处（access/http、tools/aux-fetch
// stream 形）；Buffer.from 一实参、Object.freeze
// 一实参、Promise.all 一实参、Date.parse 一
// 实参、new TextDecoder 一实参残留属既有叶
// 扩展，Math.max/min 一实参皆全 spread 形，皆
// 登记不取；更大形超干净单批（Math.round、
// JSON.parse、Math.min 二实参、JSON.stringify
// 一实参、Math.floor、Date.now、Array.isArray），
// 巨面形（Object.entries/keys、Number.isInteger/
// isFinite、new Set/Map 零实参等）非干净单批；
// sites JS 未碰。
// 零 import（TextDecoder 全局）、不进
// runtime/index 公共面（同 D277 口径）。

export function textDecoderDecode(
  decoder: InstanceType<typeof TextDecoder>,
  ...args: []
): string {
  return decoder.decode(...args);
}
