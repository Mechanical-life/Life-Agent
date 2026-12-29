// buffer-from 共享叶（D257 去重，承历轮登记
// Buffer.from 多重载形、按固定形拆批）：字符串按
// 编码转字节 Buffer.from(EXPR, "encoding") 二实参
// 固定形内联原在 stage 内十五面五十五处代码
// （analysis/office 25：OOXML 各部件 utf8 串与
// base64 PNG 占位；packages/agent-package 7：
// 条目名/签名载荷 utf8 与 sig base64；runtime/
// relay 6：帧载荷 utf8/base64；protocol/hosted-
// ticket 4：票载荷 utf8 与段 base64url；protocol/
// server 2：latin1 串与 hex 串；runtime/connector
// 2：resp base64 与密封 JSON utf8；access/http、
// kernel/loop/agent-loop、plugins/entitlement、
// runtime/channel、runtime/iteration、runtime/
// key-bytes、runtime/update、skills/save-scan、
// tools/mcp 各 1；编码字面量 utf8 38、base64 11、
// base64url 4、latin1 1、hex 1；五十五处皆恰二
// 实参、第二实参皆编码字面量、EXPR 恰求值一次、
// 续接原样保留）。现收口本叶单本体，十五面各加
// 一条边到本零 import 叶（runtime 内 ./ 六条、
// ../runtime 八条、../../runtime 一条；十四面原
// 已有 runtime 边，runtime/key-bytes 原零 import
// 叶头注同步改口径），调用结构与十五面导出面零
// 改，签名镜像 @types/node 的 from(string,
// encoding) 重载（value string、encoding
// BufferEncoding、返回 Buffer<ArrayBuffer>），
// 五十五处调用的推断型与原内联全同。元组 rest
// 展开传参逐字保留 argc 不可省：二实参到达本体
// 仍为二 argc；JS 侧零/一/多余实参原形透传本
// 体（本体口径同原内联，零实参/数字入参抛
// TypeError、一实参走数组/ArrayBuffer 等其余重
// 载分发、多余实参忽略照常）；被 patch 的成员照
// 常以 this 为 Buffer、同 argc、同实参被调用，
// 返回身份与抛错本体全同。
// 口径逐字保留不借去重收紧：由同一成员调用按编
// 码解串（utf8 孤代理转 U+FFFD 字节、base64/
// base64url 忽略非法字符与缺失填充、latin1 取
// 低字节、hex 按对解析且奇尾/非法对截断、空串
// 得空 Buffer、未知编码串抛 TypeError）；不校验
// 入参、不预清洗、不 catch（除该调用本身）；回
// 全新 Buffer（instanceof Buffer/Uint8Array、
// 原型链同原内联，互不共享底层字节）。唯一可见
// 差：抛错 stack 串多一帧本叶（任何抽叶皆然，
// 消息首行与调用点帧仍在，十五面均无 stack 解析
// 依赖）。
// 选形登记（统计先行，loop300 stage 354 ts 与全
// 量 framework 723 ts 以 TS AST 复算，明细
// stats301.txt，本轮取二实参字符串+编码字面量固
// 定形，stage 十七面五十九处收十五面五十五处；
// 全量四十一面一百三十九处，其余二十六面八十四
// 处不在 stage 子集或属并行面，登记残留不并；并
// 避开并行路大概率改动面 server-main（2 处）、
// tools/personal（2 处）、tools/builtins、
// tool-catalog、registry、capability 系、
// pages-auth、agent-chat.js、i18n）：异形不并
// ——Buffer.from 一实参形（数组/Uint8Array/
// ArrayBuffer 入参）stage 九面十二处、全量三十
// 面五十二处，三实参形全量一面一处（memory/
// store，ArrayBuffer+offset+length），皆登记残
// 留；其余 Buffer 成员为异形（alloc/concat/
// isBuffer 已是叶 runtime/buffer-alloc、buffer-
// concat、buffer-is-buffer；byteLength 二实参形
// stage 一面一处即 utf8-byte-length 叶本体、全量
// 八面十处）；更大形超干净单批（Math.
// round 24/61、JSON.parse 39/95、Math.min 二实
// 参 43/81、JSON.stringify 46/123、Math.floor
// 46/123、Date.now 53/167、Array.isArray
// 80/382），巨面形（Math.ceil 145/289、Math.abs
// 147/160、Object.fromEntries 147/152、Object.
// entries 169/344、Object.keys 169/202、Number.
// isInteger 167/206、Math.max 二实参 200/422、
// Number.isFinite 215/412、Object.assign 二实参
// 141/1783）非干净单批，登记不取；new Promise
// 17/35、new Map 一实参 19/36、fetch 二实参
// 5/8 含 server-main，登记下一候选；sites JS 未
// 碰。零 import（Buffer 全局）、不进 runtime/
// index 公共面（同 D256 口径）。

export function bufferFrom(
  ...args: [value: string, encoding: BufferEncoding]
): Buffer<ArrayBuffer> {
  return Buffer.from(...args);
}
