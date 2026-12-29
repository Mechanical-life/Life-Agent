// hash-framing 共享叶（D147 去重）：长度前缀分帧 framed 原在
// skills/reference-files（referenceFilesHash 内闭包）与
// skills/save-scan（scanSkillSave 内闭包）各一份，体逐字全等
// （loop104 v2：先写 utf8 字节长、再写 ":"、再写原文——分隔符
// 分帧曾让伪造 name/sha 对与另一文件集碰撞）。现收口本叶作
// framedHashUpdate，两面留原名 framed 局部包装委托、调用点与
// 导出面零改（原闭包均未导出），两面 v2 域前缀与排序/计数
// 口径仍在原面、哈希值逐字不变。口径逐字保留：字节长按 utf8ByteLength 计（D203 收口
// runtime/utf8-byte-length，含孤代理项回 U+FFFD 后的字节
// 数）、长度十进制串与原文分三次 update、不修剪不归一。异形
// 不并：runtime/skill-content-hash 的 v1 分隔符分帧（哈希值已
// 绑定风险确认，改形即失效）、runtime/identity 的
// Buffer.concat 签名分帧（变量同名、签名面）。原零 import，
// D203 起 import utf8ByteLength 叶（hash 只取结构型
// update），不进 runtime/
// index.ts 公共面（内部接缝，同 D73 skill-content-hash /
// D146 value-checks 口径）。

import { utf8ByteLength } from "./utf8-byte-length.js"; /* D203 */

export function framedHashUpdate(
  hash: { update(data: string): unknown },
  s: string,
): void {
  hash.update(String(utf8ByteLength(s))); hash.update(":"); hash.update(s);
}
