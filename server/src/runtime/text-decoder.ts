// text-decoder 共享叶（D246 去重）：UTF-8 解码器构造
// new TextDecoder() 零实参固定形内联原在 stage 内三面
// 四处代码（tools/aux-fetch 1：响应流增量解码的局部
// decoder、tools/aux-video-parse 1：一次性
// decode(resp.body) 后 JSON.parse、access/http 2：
// 两条流式响应路径的局部 decoder，皆 { stream: true }
// 增量 decode；构造时机与实例身份/寿命原样保留，
// 不合并为单例——流式解码器带内部残字节状态，各调用
// 点独立实例正是原语义）。现收口本叶单本体，三面各加
// 一条边到本零 import 叶（../runtime 一条，三面原皆
// 已有 runtime 边），调用结构与三面导出面零改，签名
// 镜像 lib 构造签名（本形无构造实参；lib ES2022 无
// DOM 类型名，返回型以 InstanceType<typeof
// TextDecoder> 表同一实例型，承 D241 text-encoder
// 口径），四处调用的推断型与原构造表达式全同。元组
// rest 展开传参逐字保留 argc 不可省：零实参到达本体
// 仍为零 argc；JS 侧多余实参原形透传本体（本体按
// 构造器语义解释，同原构造表达式口径）；被 patch 的
// 全局构造器照常以 new、同 argc、同实参被调用，返回
// 与抛错全同。本叶是普通函数非构造器（调用点原为构
// 造表达式、现为函数调用，不可再 new 本叶，stage 内
// 无此用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建解码
// 器（不包裹、不缓存、不校验——除该构造本身）；
// encoding 恒 "utf-8"、fatal/ignoreBOM 恒 false、
// decode 语义（含 stream 残字节、替换字符、BOM 剥
// 离）、instanceof 关系、抛错全原样透传，每次调用新
// 建实例（单例与否由调用点决定，同原形）。
// 选形登记（统计先行，loop289 stage 332 ts 与全量
// framework 701 ts 复算，raw 文本口径，承 D245 登记
// 下一邻形，本轮取 new TextDecoder() 零实参固定形，
// stage 三面四处收尽；全量零实参形六面七处，另三处
// 在 tools/osint、access/ollama-manage、plugins/host
// 不在 stage 子集，登记残留不并；并避开并行路大概率
// 改动面 tools/personal、tools/builtins、tool-catalog、
// registry、capability 系、pages-auth、agent-chat.js、
// i18n、server-main）：二处以上候选皆不干净——
// Math.log stage 二面二处、Math.sqrt 二面四处、
// Date.UTC 二面十二处皆含 tools/personal（或
// capability 系）；Buffer.byteLength 单实参形
// gateway/inbound 一处与 utf8-byte-length 叶二实参形
// 异形；.trim().toLowerCase() 余下普通形 stage 十三
// 面二十七处含并行面多处，D245 刚收一组，本轮不连
// 收同形。异形不并：new TextDecoder("utf-8") 单实参
// 形 skills/doc 一处与 ("utf-8", { fatal: true }) 二
// 实参形 kernel/loop/canvas 一处实参异质留原面登记；
// TextEncoder 编码方向异构造器已由 D241 叶承接不碰。
// 零 import（TextDecoder 全局）、不进 runtime/index
// 公共面（同 D241 口径）。

export function newTextDecoder(
  ...args: []
): InstanceType<typeof TextDecoder> {
  return new TextDecoder(...args);
}
