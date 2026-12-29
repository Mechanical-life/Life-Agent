// SHA-256 hex 共享叶（D74 去重）：同一 sha256Hex 原在 kernel/loop/
// answer-cache、runtime/training-upload、skills/official-pack 三处
// 逐字同形（text: string，update(text, "utf8")），packages/
// agent-package 一处变体（data: string | Buffer，update(data)；
// 字符串缺省编码即 utf8、Buffer 入参时 encoding 被 Node 忽略），
// 现收口本叶；四原模块原名再导出、签名逐字，调用点零改。内部
// 依赖仅零 import 叶 slice-zero-sixteen（D308）＋ node:crypto，
// 不进 runtime/index.ts 公共面（内部接
// 缝，同 D52 crc32 / D73 skill-content-hash 口径）；agent-package
// 隔离形态不变（node: 内置＋runtime 叶）。

import { createHash } from "node:crypto";
import { sliceZeroSixteen } from "./slice-zero-sixteen.js"; /* D308 */

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** agent-package 变体签名（string | Buffer）同一绑定：输出与错误
 * 形同原 update(data) 全等（unit-d74 矩阵/fuzz 钉死）。 */
export const sha256HexData: (data: string | Buffer) => string =
  sha256Hex as (data: string | Buffer) => string;

/** hashToken（D126 去重）：令牌哈希原在 browser/manager（私有，
 * viewer 链接令牌）与 gateway/inbound（导出，入站令牌哈希查表）
 * 两处逐字同体 `createHash("sha256").update(token).digest("hex")`。
 * Hash.update 字符串缺省编码即 utf8，与 sha256Hex 的
 * update(text, "utf8") 同字节（含孤代理项回 U+FFFD），故收口本叶
 * 作 sha256Hex 的具名包装：manager 私有 import、inbound 原名
 * 再导出，调用点与导出面零改。口径逐字保留：令牌原样哈希、
 * 全 64 位 hex，不修剪不归一。异形不并：keyFingerprint 双处（D139 另收口 sha256Hex16）、
 * eco/eco-growth/platform
 * 的 sha256（String(s) 强转，D128 另收口 sha256HexCoerced）。 */
export function hashToken(token: string): string {
  return sha256Hex(token);
}

/** sha256HexCoerced（D128 去重）：String(s) 强转形 sha256 原在
 * runtime/eco（私有，邮箱 token 哈希，3 调用点）、runtime/
 * eco-growth（私有，邀请码哈希，3 调用点）、gateway/platform
 * （私有，证明 token 哈希，2 调用点）三处逐字同体
 * `createHash("sha256").update(String(s)).digest("hex")`（D126
 * 相对 hashToken 登记的异形组，组内同体）。现收口本叶作
 * sha256Hex 的具名包装：三面私有别名 import 回 sha256，调用点
 * 与导出面零改（原定义均未导出），不进任何 index 公共面。
 * 口径逐字保留：先 String(s) 强转（超契约入参同走 String()
 * ——数字/null/undefined/对象 toString/BigInt/Symbol 皆然），
 * 不修剪不归一，全 64 位小写 hex；update(text, "utf8") 与原
 * update(String(s)) 缺省 utf8 同字节（含孤代理项回 U+FFFD）。
 * 异形不并：sha256Hex/hashToken（无强转）、keyFingerprint 双处
 * （D139 另收口 sha256Hex16）、tools/aux-video sha256OfFile（读文件可空）、
 * runtime/update-fetch 内联 Buffer 哈希（无函数体）。 */
export function sha256HexCoerced(s: string): string {
  return sha256Hex(String(s));
}

/** sha256Hex16（D139 去重）：SHA-256 hex 前 16 位原在
 * access/compat 与 access/key-ledger 两处逐字同体
 * `createHash("sha256").update(apiKey).digest("hex")
 * .slice(0, 16)`（D126/D128 登记的异形组，组内同体；
 * compat 另有 !apiKey → "nokey" 守卫，保留在原面）。
 * 现收口本叶作 sha256Hex 的具名包装：两面原名包装委托，
 * 调用点与导出面零改，不进任何 index 公共面。口径逐字
 * 保留：apiKey 原样哈希（update 缺省 utf8 与 sha256Hex
 * 的 update(text, "utf8") 同字节，含孤代理项回 U+FFFD；
 * 超契约入参 Buffer/TypedArray/DataView/数字/null 等
 * 错误形同原 update 全等），不修剪不归一，前 16 位小写
 * hex。异形不并：sha256Hex/hashToken（全 64 位）、
 * sha256HexCoerced（String 强转）。 */
export function sha256Hex16(text: string): string {
  return sliceZeroSixteen(sha256Hex(text), 0, 16);
}
