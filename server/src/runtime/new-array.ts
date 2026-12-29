// new-array 共享叶（D266 去重，承 D265 登记下一
// 候选、统计先行核实）：数组构造器一实参固定形
// 内联原在 stage 内三面四处代码（protocol/
// marathon 2：竞速结果/已结算两表按 count 建长后
// 分别 fill undefined/false；kernel/loop/
// prompt-versions 1：LCS dp 行按 b.length+1 建长
// 后 fill 0，带显式 <number> 泛型；tools/
// aux-batch 1：批结果表按 tasks.length 建长、
// 保留空洞待按下标回填；四处皆恰一实参、无
// spread 实参、实参皆 number 长度且恰求值一次、
// 续接原样保留——.fill 与赋值皆不改）。现收口
// 本叶单本体，三面各加一条边到本零 import 叶
// （prompt-versions ../../runtime、余二面
// ../runtime；三面原皆已有 runtime 边），调用
// 结构与三面导出面零改，签名 <T = any> 元组
// rest [length: number] 与返回 T[] 镜像 TS lib
// ArrayConstructor 一实参两重载（显式泛型时
// new <T>(arrayLength: number): T[]、未显式时
// new (arrayLength: number): any[]，同
// object-from-entries 的 <T = any> 口径），四处
// 推断型与原构造调用全同（prompt-versions 显式
// <number> 得 number[]、余三处 any[]）。元组
// rest 展开传参逐字保留 argc 不可省：一实参到达
// 构造调用仍为一 argc；JS 侧零/多余实参原形
// 透传本体（本体按同一口径解释——零实参得空
// 数组、一非 number 实参得单元素数组、多实参
// 得元素数组）；被 patch 的 Array 全局照常以
// new 语义被调用（this 为以其 prototype 为原型
// 的新对象、同原形）、同 argc、同实参身份，返回
// 对象身份与同步抛错全同，Array 全局绑定每调用
// 恰读一次同原形（import 后 patch 照常生效）。
// 口径逐字保留不借去重收紧：构造由同一构造调用
// 做（number 长度得同长空洞数组、非法长度
// 负数/非整数/超 2^32-1 得同一 RangeError、
// -0 得空数组、fill 续接与空洞语义全同）；不
// 包裹、不缓存、不校验入参、不预读实参（除该
// 调用本身）。
// 唯一可见差：同步抛错的 stack 串多一帧本叶
// （任何抽叶皆然，消息首行与调用点帧仍在，三面
// 均无 stack 解析依赖）。
// 选形登记（统计先行，loop309 stage 375 ts 与
// 全量 framework 739 ts 以 TS AST 复算，明细
// stats310.txt，本轮取一实参构造器形，stage 非
// 并行非叶三面四处全收；本形残留全量非 stage
// 子集 runtime/training-upload 1 与 tools/
// mcp-run 1、capability 系 13（56/129/136/140），
// 登记残留不并；并避开并行路大概率改动面
// server-main、tools/personal、tools/builtins、
// tool-catalog、registry 系、capability 系、
// pages-auth、agent-chat.js、i18n、golden 系）：
// Buffer.from 一实参 stage 9/10 含 buffer-from
// 既有叶本体 spread（残留八面九处属既有叶扩展
// 非新建）、Math.max 一实参 stage 4/5 与
// Math.min 一实参 3/4 皆全 spread 形非固定实参、
// Object.freeze 一实参 stage 2/5 含 object-freeze
// 既有叶本体（残留 defaults307 四处属既有叶
// 扩展），皆登记不取；Date.UTC 三实参 stage
// 1/5（tools/arg-repair 单面五处、全量 filt
// 2/6）登记下一候选；更大形超干净单批
// （Math.round、JSON.parse、Math.min 二实参、
// JSON.stringify、Math.floor、Date.now、
// Array.isArray），巨面形（Object.entries/keys、
// Number.isInteger/isFinite、Object.assign、
// new Set/Map 零实参等）非干净单批；sites JS
// 未碰。
// 零 import（Array 全局）、不进 runtime/index
// 公共面（同 D265 口径）。

export function newArray<T = any>(...args: [length: number]): T[] {
  return new Array(...args);
}
