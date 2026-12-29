// number-is-safe-integer 共享叶（D218 去重）：安全整数判定
// Number.isSafeInteger(EXPR) 内联原在 stage 内三面八处代码
// 各一份（kernel/event-log 5、kernel/events 2、
// kernel/outbox 1；八处皆恰单实参，EXPR 含局部
// turnIndex/seq/sessionSeq、成员读 meta.globalSeq 二处、
// record.seq/record.sessionSeq、file.counter，新旧两形
// EXPR 恰求值一次、Number 全局与其 isSafeInteger 成员
// 恰读一次、皆为 this 为 Number 的成员调用，续接 ! 取反
// 四处与 && typeof/范围守卫、|| 原样保留）。现收口本叶
// 单本体，三面各加一条边到本零 import 叶（../runtime
// 三条，kernel/events 原无 import），调用结构与三面导出
// 面零改，签名 (value: unknown): boolean 与原 lib 型
// 一致——本叶不是类型谓词、不新增也不移除窄化：原调用点
// 周围的 typeof 检查与 as number 强转原样保留，单实参
// 调用到达成员时仍恰一实参。口径逐字保留不借去重收紧：
// 由同一成员调用做判定（仅 ±(2^53-1) 内整数为 true，不
// 做强制转换：1.5/NaN/Infinity/2^53/"1"/null/undefined/
// 1n/对象皆 false）；不校验入参（除该调用本身）。
// 异形不并：Number.isInteger 无安全界整数形（stage
// 一百三十面一百六十九处 / 全量树二百一十一面二百九十
// 处）；Number.isFinite 有限形（stage 一百七十八面
// 三百七十二处 / 全量二百九十七面七百零二处）；该函数作
// 回调引用传递（全量树 tools/capability50 一处
// [.every(Number.isSafeInteger)]，未入 stage，回调收
// (value, index, array)）；未入 stage 面同式内联五处
// （五面：tools/capability110 1、tools/capability111 1、
// tools/lsp 1、tools/output-tools 1、
// tools/platform-info 1），留原面登记；sites JS 零处，
// 未碰 sites。选形登记：Buffer.byteLength 度量形 stage
// 代码仅 gateway/inbound 默认编码一处（显式 utf8 形已是
// D203 叶头注二处加本体一处），不作小形收口。
// 零 import（Number 全局）、不进 runtime/index 公共面
// （同 D217 口径）。

export function numberIsSafeInteger(value: unknown): boolean {
  return Number.isSafeInteger(value);
}
