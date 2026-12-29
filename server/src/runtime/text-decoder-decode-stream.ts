// text-decoder-decode-stream 共享叶（D281 去重，
// 统计先行核实）：TextDecoder 二实参 stream 形
// `EXPR.decode(input, { stream: true })` 内联原在
// stage 内非并行非叶两面四处代码（access/http 2：
// fetch 传输 postLines 流读 `decoder.decode(value,
// { stream: true })` 拼 buffer 切行 yield、pinned
// 传输 postLines 流读 `decoder.decode(chunk,
// { stream: true })` 同形切行，读尽后 D278 叶冲尾；
// tools/aux-fetch 2：取页正文流读超上限截断支
// `decoder.decode(value.subarray(0,
// value.byteLength - excess), { stream: true })`
// 与正常支 `decoder.decode(value,
// { stream: true })` 拼入 html，读尽/截断后 D278
// 叶冲尾；四处接收者皆 const decoder =
// newTextDecoder()（D246 叶，InstanceType<typeof
// TextDecoder>，utf-8 缺省）、恰二实参、第二实参
// 皆字面量 { stream: true }、第一实参为
// Uint8Array/Buffer/subarray 视图，周围拼接/切行/
// 截断分支原样保留）。现收口本叶单本体，两面各加
// 一条边到本零 import 叶（皆 ../runtime；两面原皆
// 已有 runtime 边，含同为 TextDecoder 系的
// text-decoder 与 text-decoder-decode 边），调用
// 结构与两面导出面零改。签名接收者首参 + 元组
// rest 镜像 @types/node TextDecoder.decode(input?:
// NodeJS.ArrayBufferView | ArrayBuffer | null,
// options?: { stream?: boolean }): string 的二实参
// stream 固定形（rest 收窄为 [input:
// NodeJS.ArrayBufferView | ArrayBuffer, options:
// { stream: true }]，单签名无重载），四处推断型与
// 原成员调用全同（皆 string）。元组 rest 展开传参
// 逐字保留 argc 不可省：二实参到达成员调用仍为二
// argc（stream:true 使未完多字节序列尾字节缓冲
// 待下一块、不出替换字符，解码器状态跨块延续即
// 由此定）；JS 侧零/一实参同原形（args 相应缩短、
// 成员调用同 argc，零实参冲尾、一实参非流式），
// JS 侧多余实参原形透传本体（第三起原成员调用
// 忽略，同原形口径）；被 patch 的
// TextDecoder.prototype.decode 照常以成员调用语义
// 被调用（this 为接收者解码器本身、同原形）、同
// argc、同实参身份（input 视图与 options 对象皆
// 原对象），返回值与同步抛错身份全同，接收者
// decode 属性每调用恰读一次同原形（import 后
// patch、接收者自有属性照常生效，不缓存；属性读
// 与实参求值次序：原形先读 decoder.decode 再求值
// input 表达式（如 value.subarray(...)），本形先
// 求值 input 再入叶读属性——四处 input 表达式皆
// 无副作用纯视图构造（变量/subarray），次序差
// 不可观察）。口径逐字保留不借去重收紧：由同一
// 成员调用流式解码（完整序列回其文本、未完序列
// 尾缓冲回已完部分、BOM 剥离、非法字节回 U+FFFD、
// fatal 解码器非法序列同步抛 TypeError）；不校验
// 入参（除该成员调用本身）。异形不并：.decode
// 零实参冲尾形已由 D278 叶承接（stage 零处内联）、
// .decode 一实参形（stage 六面十二处，含 D278 叶
// 本体 spread 形，接收者构造参数各异）皆非本固定
// 形，不并；未入 stage 面同式内联非并行三面三处
// （access/ollama-manage 1、plugins/host 1、
// tools/osint 1，皆 { stream: true }）留原面登记。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，两面
// 无 stack 解析依赖）；接收者非 TextDecoder 的
// JS 侧误用抛错消息中变量名同为 decoder，与
// 原形一致。
// 选形登记（统计先行，loop325 stage 397 ts 与
// 全量 framework 759 ts 以 TS AST 复算，明细
// stats325.txt，本轮取二实参实例方法 stream 形，
// stage 非并行非叶两面四处全收；并避开并行面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// tools/team、agent-chat.js、pages-app.js）：
// D280 登记候选复算与登记全同（.decode 二实参
// stage 两面四处且四处第二实参皆字面量
// { stream: true }，全量五面七处同形），取本形
// 因四处接收者同型同构造（皆 newTextDecoder()）、
// 第二实参同字面量、返回 string 四处同用、无
// 泛型，可干净收口。下一候选登记：无同级干净
// 小形——Buffer.from 一实参 stage 非叶十一面
// 十四处、Object.freeze 一实参 stage 非叶两面
// 八处（含并行面 tools/team）、Promise.all
// 一实参 stage 非叶仅并行面 tools/team 两处、
// Date.parse 一实参 stage 非叶三面五处（含
// capability 系）、new TextDecoder 一实参 stage
// 非叶两面七处（含 capability 系）皆属既有叶
// 扩展且含并行面，登记不取；更大形超干净单批
// （Math.round stage 28 面 78 处、JSON.parse
// 43 面 101 处、Math.min 二实参 49 面 99 处、
// JSON.stringify 一实参 52 面 134 处、Math.floor
// 50 面 137 处、Date.now 58 面 189 处、
// Array.isArray 93 面 445 处），巨面形
// （Object.entries/keys、Number.isInteger/
// isFinite、new Set/Map 零实参等）非干净单批；
// sites JS 未碰。
// 零 import（TextDecoder 全局）、不进
// runtime/index 公共面（stage 无 runtime/
// index.ts，叶亦未被其引用，全量 runtime/index
// 亦未引用本叶，同 D280 口径）。

export function textDecoderDecodeStream(
  decoder: InstanceType<typeof TextDecoder>,
  ...args: [
    input: NodeJS.ArrayBufferView | ArrayBuffer,
    options: { stream: true },
  ]
): string {
  return decoder.decode(...args);
}
