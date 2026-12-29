// buffer-concat 共享叶（D216 去重）：字节块拼接为单个 Buffer
// Buffer.concat(EXPR) 内联原在 stage 内八面九处代码各一份
// （access/http 1、browser/png 1、gateway/inbound 1、
// packages/agent-package 2、runtime/http-server-shared 1、
// runtime/png-encode 1、runtime/relay 1、tools/mcp 1；另
// http-server-shared 文档注释提及本形一次，随面更新；九处
// 代码皆恰单实参，无 totalLength 第二实参形，EXPR 含局部
// chunks 四处、idat、central、png-encode 的签名/chunk
// 数组字面量、tools/mcp 的 chunks.map(...)、
// agent-package 的展开数组 [...chunks, centralBuf, end]，
// 新旧两形 EXPR 恰求值一次、Buffer 全局与其 concat 成员
// 恰读一次、皆为 this 为 Buffer 的成员调用，续接
// .toString("utf8") 四处、inflateSync 包裹、resolve 包裹与
// 直回/赋值原样保留）。现收口本叶单本体，八面各加一条边
// 到本零 import 叶（../runtime 五条、runtime 内三面 ./
// 三条），调用结构与八面导出面零改，签名
// (list: readonly Uint8Array[]): Buffer 与原 lib 无
// totalLength 形一致，单实参调用到达成员时仍恰一实参。
// http-server-shared 原零 import，头注随 D216 更新。口径
// 逐字保留不借去重收紧：由同一成员调用做拼接（空列得空
// Buffer、列/元素校验与 TypeError 出自同一成员、元素字节
// 由同一引擎路径拷贝、结果为新 Buffer）；不校验入参（除
// 该调用本身）。
// 异形不并：Buffer.from 构造形（stage 二十一面七十三处 /
// 全量树五十六面一百九十四处，多重载）；Buffer.alloc
// 零填充形（stage 九面二十二处 / 全量二十三面六十三处）；
// Buffer.byteLength 度量形（stage 二面四处 / 全量十四面
// 二十一处）；Buffer.isBuffer 谓词形（stage 四面五处 /
// 全量十一面二十一处）；异接收者 .concat(（全量树
// Buffer.concat 之外三处，数组/字符串接收者）；未入
// stage 面同式内联三十九处（十八面：access/vault 2、
// browser/rfb 2、browser/ws 3、dispatch/external-agents
// 1、protocol/http-body 2、protocol/push 7、
// runtime/identity 2、runtime/image-decode 1、
// runtime/secure-channel 3、runtime/update-fetch 1、
// runtime/utterance 1、sandbox/runner 2、
// tools/capability107 2、tools/capability55 1、
// tools/capability56 4、tools/figma 1、tools/lsp 2、
// tools/zip 2），留原面登记；sites JS 三处二文件，未碰
// sites。
// 零 import（Buffer 全局）、不进 runtime/index 公共面
// （同 D215 口径）。

export function bufferConcat(list: readonly Uint8Array[]): Buffer {
  return Buffer.concat(list);
}
