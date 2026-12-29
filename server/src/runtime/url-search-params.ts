// url-search-params 共享叶（D242 去重）：查询参数构造
// new URLSearchParams(EXPR) 单实参固定形内联原在 stage
// 内一面一处代码（tools/trend-hot 1：record 实参
// { source, limit: String(fetchLimit) }，构造后 params
// 续接 set("uid", uid) 条件追加与 toString() 拼内部面
// /internal/trends 查询串，EXPR 恰求值一次、续接原样
// 保留）。现收口本叶单本体，该面加一条边到本零 import
// 叶（../runtime 一条，该面原已有 runtime 边七条），
// 调用结构与该面导出面零改，签名镜像 lib 构造签名
// （init 可选，URLSearchParams/string/record/可迭代
// 二元组/只读二元组数组五形同 @types/node 声明），
// stage 一处调用的推断型与原构造表达式全同。元组
// rest 展开传参逐字保留 argc 不可省：单实参到达本体
// 仍为单 argc；JS 侧零实参/多余实参原形透传本体
// （本体口径同原构造表达式）；被 patch 的全局构造器
// 照常以 new、同 argc、同实参被调用，返回与抛错全
// 同。本叶是普通函数非构造器（调用点原为构造表达
// 式、现为函数调用，不可再 new 本叶，stage 内无此
// 用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建参
// 数集（不包裹、不缓存、不校验——除该构造本身）；
// 序列化编码（空格转 +、百分号编码）、条目顺序、
// get/getAll/has/set/append/delete/sort、迭代协议、
// instanceof 关系、抛错全原样透传，每次调用新建实
// 例。
// 选形登记（统计先行，loop285 stage 326 ts 与全量
// framework 692 ts 复算，剥注释代码口径，承 D241 登
// 记下一邻形，本轮取单实参固定形，stage 一面一处收
// 尽；全量代码二面二处，另一处 access/vertex 同为
// record 实参形但不在 stage 子集，登记残留不并；并
// 避开并行路大概率改动面 tools/personal、tools/
// builtins、tool-catalog、registry、capability 系、
// pages-auth、agent-chat.js、i18n）：二处以上候选皆
// 不干净——Math.log stage 二面二处、Math.sqrt 二面
// 四处、Date.UTC 二面十二处皆含 tools/personal（或
// capability 系）；new TextDecoder stage 五面六处实
// 参异质；Buffer.byteLength 单实参形 gateway/
// inbound 一处与 utf8-byte-length 叶二实参形异形
// （该叶注释已登记留原面）。邻形登记不取（Object.
// hasOwn 一面一处 packages/store、全量五面八处，承
// D201 has-own 异形登记不并；new RangeError 单实参
// 形二面二处 kernel/goal-judge 与 kernel/scheduler、
// 全量十面十五处，留作下一邻形；Object.
// defineProperty 非叶一面二处 analysis/stats、全量
// 五面七处，备选登记）。异形不并：URL 构造器
// new URL stage 三十四面五十七处异构造器不碰；
// sites JS 该形 pages-auth 一处、agent-chat.js 四
// 处（并行 test/silly 路面），未碰 sites。零 import
// （URLSearchParams 全局）、不进 runtime/index 公共
// 面（同 D241 口径）。

export function newURLSearchParams(
  ...args: [
    init?:
      | URLSearchParams
      | string
      | Record<string, string | readonly string[]>
      | Iterable<[string, string]>
      | ReadonlyArray<[string, string]>,
  ]
): URLSearchParams {
  return new URLSearchParams(...args);
}
