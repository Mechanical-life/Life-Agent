// utf8-byte-length 共享叶（D203 去重）：UTF-8 字节长
// Buffer.byteLength(EXPR, "utf8") 内联原在 stage 内十一面
// 十九处各一份（runtime/connector 1、runtime/relay 2、
// runtime/hash-framing 1、tools/builtins 1、tools/mcp 1、
// tools/peer-fetch 1、kernel/automations 3、kernel/event-log
// 3、kernel/loop/agent-loop 2、skills/reference-files 1、
// packages/manifest 3；EXPR 含属性读 command.instruction/
// capped.text/m.name/m.contentHash、调用 JSON.stringify(def)、
// 局部 payload/text/s/content/ch/excerpt/normalized/line/
// next/body，新旧两形 EXPR 恰求值一次、Buffer.byteLength
// 属性恰读一次，续接比较/算术/模板插值/String() 包裹原样
// 保留；hash-framing 头注释同步改述）。现收口本叶单本体，
// 十一面各加一条边到本零 import 叶，调用结构与十一面导出
// 面零改。口径逐字保留不借去重收紧：UTF-8 编码字节数
// （ASCII 1、基本多文种面 2-3、星平面代理对 4、孤代理项
// 按 U+FFFD 替换计 3），空串回 0，不 trim、不归一；非
// string 运行时值走同一 Buffer.byteLength 调用（null/
// undefined/数字/布尔/Symbol/普通对象抛同一 TypeError
// 同讯、Buffer/TypedArray/ArrayBuffer 回其字节长同前），
// 不校验入参（除该调用本身）。异形不并：无编码实参形
// Buffer.byteLength(EXPR)（stage gateway/inbound 1、全量
// 树九处六面，默认编码形）、TextEncoder 编码取长形
// （stage tools/rich-card 私有 utf8Bytes 1、全量树另
// tools/capability109 1 与 tools/capability56 编码取载荷
// 1，异 API）、未入 stage 面同式内联九处（七面：
// tools/figma 1、tools/output-vault 2 含多行形 1、
// tools/ssh-exec 1、tools/zip 2、runtime/training-upload
// 1、kernel/router 1、kernel/watch-probe 1），留原面
// 登记。零 import（Buffer 全局）、不进 runtime/index
// 公共面（同 D202 口径）。

export function utf8ByteLength(text: string): number {
  return Buffer.byteLength(text, "utf8");
}
