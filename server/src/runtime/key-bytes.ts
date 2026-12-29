// keyBytes 共享叶（D127 去重）：同一钥字节归一原在 protocol/
// hosted-ticket（私有，托管票 HMAC 钥，3 调用点）与 plugins/
// entitlement（私有，插件权益断言 HMAC 钥，3 调用点）两处同体，
// 仅参数名 key/secret 异：typeof x === "string" ?
// Buffer.from(x, "utf8") : x。现收口本叶，两模块私有 import
// 原名，调用点零改、导出面零改（原定义均未导出）。口径逐字
// 保留：字符串按 utf8 新建 Buffer（不修剪不归一，空串 -> 空
// Buffer 由调用方既有空钥判定处置），Buffer 入参原样返回同一
// 引用（不复制，别名语义不变）；超契约非字符串入参亦原样返回
// （typeof 为唯一分支，不借去重加校验/强转）。字符串形经
// buffer-from 叶（D257），不进 runtime/index.ts 公共面（内部接缝，同 D75
// is-plain-object / D74 sha256-hex 口径）。异形不并：runtime/
// identity、runtime/secure-channel 内联 payload 同形表达式
// （载荷面非钥面、无函数体）、runtime/iteration 的
// Buffer.isBuffer 反判定、tools/capability50/61 的 String()
// 强转形。

import { bufferFrom } from "./buffer-from.js"; /* D257 */

export function keyBytes(key: string | Buffer): Buffer {
  return typeof key === "string" ? bufferFrom(key, "utf8") : key;
}
