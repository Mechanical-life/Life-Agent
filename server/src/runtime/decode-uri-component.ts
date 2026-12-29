// decode-uri-component 共享叶（D256 去重，承 D255
// 登记下一候选、D212 encode-uri-component 逆形）：
// URI 组件百分号解码 decodeURIComponent(EXPR)
// 单实参固定形内联原在 stage 内六面八十八处代码
// （protocol/server 83：路由正则捕获组 match[n]!
// 解码取 sessionId/runId/botId/ref/id 等路径段为
// 主，另 pathname.slice 前缀剥离 1、nameHeader
// 请求头 1，续接 const 赋值为主、少数作调用实参；
// access/compat 1：defs[decodeURIComponent(m[1]!)]
// 索引键；tools/validate 1：JSON Pointer 段
// rawSegment 解码后 .replace ~1/~0 续接；skills/
// reference-files 1：name 解码在 try 内、URIError
// 被 catch 转 fail；skills/save-scan 1 与 skills/
// doc 1：text/raw 先 .replace 把裸 % 转 %25 再解
// 码的预清洗形；八十八处皆单实参、EXPR 恰求值
// 一次、续接原样保留）。现收口本叶单本体，六面
// 各加一条边到本零 import 叶（../runtime 六条），
// 调用结构与六面导出面零改，签名镜像 lib 声明
// （encoded string、返回 string），八十八处调用
// 的推断型与原内联全同。元组 rest 展开传参逐字
// 保留 argc 不可省：单实参到达本体仍为单 argc；
// JS 侧零实参/多余实参原形透传本体（本体口径同
// 原内联，零实参解码 "undefined"、多余实参忽略
// 照常）；被 patch 的全局函数照常以普通调用（this
// 为 undefined，同原内联）、同 argc、同实参被调
// 用，返回与抛错全同。
// 口径逐字保留不借去重收紧：由同一全局函数做百
// 分号解码（%XX 按 UTF-8 还原码点、+ 原样保留
// 永不转空格、未编码字符原样、畸形 % 序列或非
// 法 UTF-8 字节串抛 URIError、非字符串经
// ToString 强制转换、toString/Symbol.toPrimitive
// 照原样被 ToString 调用、Symbol 抛 TypeError、
// BigInt 转字符串）；不校验入参、不预清洗、不
// catch（除该调用本身）。唯一可见差：URIError
// 的 stack 串多一帧本叶（任何抽叶皆然，消息首行
// 与调用点帧仍在，六面均无 stack 解析依赖，
// reference-files 的 catch 只看抛错与否）。
// 选形登记（统计先行，loop299 stage 352 ts 与全
// 量 framework 721 ts 以 TS AST 复算，明细
// stats300.txt，承 D255 登记下一候选，本轮取单
// 实参固定形，stage 七面八十九处收六面八十八
// 处；全量十三面一百二十八处，其余七面四十处
// 不在 stage 子集或属并行面，登记残留不并；并避
// 开并行路大概率改动面 tools/personal（其 1 处
// try/catch 回退形登记残留）、tools/builtins、
// tool-catalog、registry、capability 系、
// pages-auth、agent-chat.js、i18n、
// server-main）：异形不并——encodeURIComponent
// 逆方向已 D212 收 stage 面、全量残留十五面三十
// 七处不在 stage 子集；decodeURI 整 URI 形
// stage/全量皆零处；new Promise stage 十七面三
// 十五处含 personal/server-main 且泛型形混杂、
// fetch 五面九处含 server-main、randomUUID 十
// 面十六处含 server-main 且为 node:crypto 导入
// 非全局、new Map 零实参六十五面二百一十八处
// 超单批、new Error 四十九面二百九十八处超单
// 批，皆登记不碰；sites JS 未碰。零 import
// （decodeURIComponent 全局）、不进 runtime/index
// 公共面（同 D212 口径）。

export function decodeUriComponent(
  ...args: [encoded: string]
): string {
  return decodeURIComponent(...args);
}
