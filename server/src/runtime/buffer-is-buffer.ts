// buffer-is-buffer 共享叶（D217 去重）：Buffer 谓词判定
// Buffer.isBuffer(EXPR) 内联原在 stage 内四面五处代码各一份
// （runtime/eco 1、runtime/iteration 1、
// protocol/hosted-ticket 2、packages/agent-package 1；
// 五处皆恰单实参，EXPR 含局部 buf 二处、key 二处、成员读
// input.content 一处，新旧两形 EXPR 恰求值一次、Buffer
// 全局与其 isBuffer 成员恰读一次、皆为 this 为 Buffer 的
// 成员调用，续接 ! 取反四处（|| / && typeof 守卫）与三元
// 条件位原样保留）。现收口本叶单本体，四面各加一条边到本
// 零 import 叶（runtime 内二面 ./、../runtime 二条），
// 调用结构与四面导出面零改，签名
// (obj: unknown): obj is Buffer 保留原 lib 类型谓词，
// 各调用点窄化不变（eco/agent-package 取反守卫后
// buf.length、iteration 三元支、hosted-ticket typeof
// 守卫后 keyBytes(key)），单实参调用到达成员时仍恰一
// 实参。口径逐字保留不借去重收紧：由同一成员调用做判定
// （仅真 Buffer 实例为 true，不做强制转换：Uint8Array
// 视图、ArrayBuffer、类数组、字符串、null/undefined
// 皆 false）；不校验入参（除该调用本身）。
// 异形不并：Buffer.from 构造形（stage 二十一面七十三处 /
// 全量树五十六面一百九十四处，多重载）；Buffer.alloc
// 零填充形（stage 九面二十二处 / 全量二十三面六十三处）；
// Buffer.byteLength 度量形（stage 二面四处 / 全量十四面
// 二十一处，含叶头注的原始计数）；Buffer.concat 拼接形
// （stage 一面二处即 D216 叶头注加本体 / 全量十九面
// 四十一处，D216 已收口）；Buffer.isBuffer 无调用的裸
// 提及（全量树注释二处：runtime/key-bytes、
// runtime/buffer-concat）；未入 stage 面同式内联十六处
// （七面：tools/capability50 6、tools/capability61 2、
// runtime/secure-channel 3、protocol/http-body 2、
// tools/capability55 1、runtime/uploads 1、
// runtime/workspace-writer 1），留原面登记；sites JS
// 零处，未碰 sites。
// 零 import（Buffer 全局）、不进 runtime/index 公共面
// （同 D216 口径）。

export function bufferIsBuffer(obj: unknown): obj is Buffer {
  return Buffer.isBuffer(obj);
}
