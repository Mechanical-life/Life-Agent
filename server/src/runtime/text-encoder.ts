// text-encoder 共享叶（D241 去重）：UTF-8 编码器构造
// new TextEncoder() 零实参固定形内联原在 stage 内一面
// 一处代码（tools/rich-card 1：模块顶层 const
// textEncoder 单例，utf8Bytes 闭包以 encode(s).length
// 计富卡片 code/整卡字节上限；构造时机仍为该模块求值
// 时、恰一次，单例身份与后续 encode 调用链原样保留）。
// 现收口本叶单本体，该面加一条边到本零 import 叶
// （../runtime 一条，该面原已有 runtime 边三条），调用
// 结构与该面导出面零改，签名镜像 lib 构造签名
// （TextEncoder 无构造实参；lib ES2022 无 DOM 类型名，
// 返回型以 InstanceType<typeof TextEncoder> 表同一
// 实例型），stage
// 一处调用的推断型与原构造表达式全同。元组 rest 展开
// 传参逐字保留 argc 不可省：零实参到达本体仍为零
// argc；JS 侧多余实参原形透传本体（本体忽略，同原
// 构造表达式口径）；被 patch 的全局构造器照常以 new、
// 同 argc、同实参被调用，返回与抛错全同。本叶是普通
// 函数非构造器（调用点原为构造表达式、现为函数调用，
// 不可再 new 本叶，stage 内无此用法）。
// 口径逐字保留不借去重收紧：由同一全局构造器建编码
// 器（不包裹、不缓存、不校验——除该构造本身）；
// encoding 恒 "utf-8"、encode/encodeInto 语义、
// instanceof 关系、抛错全原样透传，每次调用新建实例
// （单例与否由调用点 const 决定，同原形）。
// 选形登记（统计先行，loop284 stage 324 ts 与全量
// framework 691 ts 复算，剥注释代码口径，承 D239/D240
// 登记下一邻形，本轮取 new TextEncoder() 固定形，
// stage 一面一处收尽；全量代码三面三处，另两处在
// tools/capability56、tools/capability109 不在 stage
// 子集且属并行 cap 路大概率改动面，登记残留不并，
// 残留另加 atob-value/uint8-array-from 两叶注释各一
// 处提及；并避开并行路大概率改动面 tools/personal、
// tools/builtins、tool-catalog、registry、capability
// 系、pages-auth、agent-chat.js、i18n）：二处以上候选
// 皆不干净——Math.log stage 二面二处、Math.sqrt
// 二面四处、Date.UTC 二面十二处皆含 tools/personal
// （或 capability 系）；new TextDecoder stage 四面
// 五处实参异质（零实参/单实参/二实参三形）；
// Buffer.byteLength 单实参形 gateway/inbound 一处与
// utf8-byte-length 叶二实参形异形（该叶注释已登记
// 留原面）。邻形登记不取（Object.hasOwn 一面一处
// packages/store、全量五面八处，承 D201 has-own 异形
// 登记不并；new URLSearchParams 单实参形一面一处
// tools/trend-hot、全量二面二处，留作下一邻形）。
// 异形不并：TextDecoder 解码方向异构造器不碰；
// sites JS 该形 agent-chat.js 二处（并行 test 路面），
// 未碰 sites。零 import（TextEncoder 全局）、不进
// runtime/index 公共面（同 D240 口径）。

export function newTextEncoder(
  ...args: []
): InstanceType<typeof TextEncoder> {
  return new TextEncoder(...args);
}
