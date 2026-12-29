// new-uint8-array 共享叶（D268 去重，承 D267 登记下一
// 候选、统计先行核实）：字节数组构造器一实参固定形
// `new Uint8Array(n)` 内联原在 stage 内单面三处代码
// （tools/aux-video-parse 3：重定向无 location 时回
// 空 body、流式读完按 total 建 body 后逐 chunk .set
// 合并、DASH 分段下载每镜像开始以空数组截断/建
// absPath 文件；三处皆恰一实参、无 spread 实参、
// 实参皆 number 长度（字面 0 两处、total 一处）且恰
// 求值一次、续接原样保留——对象字面 body 字段、
// .set 合并与 writeFileSync 皆不改）。现收口本叶单
// 本体，单面加一条边到本零 import 叶（../runtime；
// 该面原已有 runtime 边），调用结构与导出面零改，
// 签名元组 rest [length: number] 与返回
// Uint8Array<ArrayBuffer> 逐字镜像 TS lib
// Uint8ArrayConstructor 一实参长度形（new (length:
// number): Uint8Array<ArrayBuffer>），三处推断型与
// 原构造表达式全同。元组 rest 展开传参逐字保留
// argc 不可省：一实参到达构造调用仍为一 argc；JS
// 侧零/多余实参原形透传本体（本体按构造器语义
// 解释——零实参得空数组、一数组/ArrayLike/可迭代/
// TypedArray 实参得拷贝、一 ArrayBuffer 实参得
// 视图、多实参即 buffer+byteOffset+length 形，同原
// 构造表达式口径）；被 patch 的 Uint8Array 全局照常
// 以 new 语义被调用（this 为以其 prototype 为原型
// 的新对象、同原形）、同 argc、同实参身份，返回
// 对象身份与同步抛错全同，Uint8Array 全局绑定每
// 调用恰读一次同原形（import 后 patch 照常生效）。
// 本叶是普通函数非构造器（调用点原为构造表达式、
// 现为函数调用，不可再 new 本叶，stage 内无此用法）。
// 口径逐字保留不借去重收紧：构造由同一构造调用做
// 长度强制转换与分配（非负整数长度得同长零填充
// 全新 ArrayBuffer 后备数组、每次调用新建不共享
// 后备、小数截断、NaN/-0 得空数组、负数（截断后
// 仍负）/±Infinity/超长得同一 RangeError、数字
// 字符串/null/true/undefined 强制转换、对象按
// ArrayLike/可迭代解释且其 getter/迭代器照原样被
// 调用并抛错身份透传、Symbol/BigInt 抛 TypeError、
// buffer 视图共享后备与 byteOffset/越界/已分离
// 抛错全同、instanceof 与 prototype 关系全同）；不
// 包裹、不缓存、不校验入参、不预读实参（除该构造
// 本身）。唯一可见差：同步抛错的 stack 串多一帧本
// 叶（任何抽叶皆然，消息首行与调用点帧仍在，该面
// 无 stack 解析依赖）。
// 选形登记（统计先行，loop311 stage 379 ts 与全量
// framework 743 ts 以 TS AST 复算，明细
// stats312.txt，本轮取一实参构造器形，stage 非并行
// 非叶单面三处全收；本形残留 stage 并行面
// server-main 1、全量非 stage 子集另 runtime/
// image-decode 9、memory/store 1、protocol/push 1、
// tools/image-gen 1 与并行面 capability56 12、
// capability59 1，登记残留不并；并避开并行路大
// 概率改动面 server-main、tools/personal、tools/
// builtins、tool-catalog、registry 系、capability
// 系、pages-auth、agent-chat.js、i18n、golden
// 系）：Buffer.from 一实参 stage 9/10 含
// buffer-from 既有叶本体 spread（残留八面九处属
// 既有叶扩展非新建）、Math.max 一实参 stage 4/5 与
// Math.min 一实参 3/4 皆全 spread 形非固定实参、
// Object.freeze 一实参 stage 2/5 含 object-freeze
// 既有叶本体（残留 defaults307 四处属既有叶
// 扩展）、new Date 一实参 stage 4/4 含两既有叶
// 本体 spread，皆登记不取；下一候选登记
// Object.assign 二实参 stage 2/3（access/compat 2、
// skills/store 1；全量 filt 6/7、all 171/2027 巨
// 残留多在并行面，泛型签名须镜像 lib 重载）；
// JSON.stringify 三实参 stage 3/3 含 pretty-json
// 既有叶本体（残留 checkpoints 一空格缩进与
// trigger-eval 二空格两异缩进形）登记不取；更大形
// 超干净单批（Math.round、JSON.parse、Math.min
// 二实参、JSON.stringify 一实参、Math.floor、
// Date.now、Array.isArray），巨面形（Object.
// entries/keys、Number.isInteger/isFinite、new
// Set/Map 零实参等）非干净单批；sites JS 未碰。
// 零 import（Uint8Array 全局）、不进 runtime/index
// 公共面（同 D267 口径）。

export function newUint8Array(
  ...args: [length: number]
): Uint8Array<ArrayBuffer> {
  return new Uint8Array(...args);
}
