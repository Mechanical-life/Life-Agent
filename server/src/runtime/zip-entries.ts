// 有界 zip 中央目录读取共享叶（D32 巨石净减第二片）：原在 protocol/
// server.ts extractDocText35 内联一份、tools/personal.ts 导出
// zipEntries40 一份，逐字同口径（512 条/单条 8MiB/总 16MiB 上限，
// 坏条目跳过，拒读回 null），现收口本叶，两处同依赖、调用点零改
// （personal 原名再导出）。零相对 import（仅 node:zlib），不进
// runtime/index.ts 公共面（内部接缝，同 D29–D31 口径）。树内其他
// zip 读取（archive/epub/agent-package/eco）语义不同，不并入。
import { inflateRawSync } from "node:zlib";

export function zipEntries40(bytes: Buffer): Map<string, Buffer> | null {
  if (bytes.length < 22 || bytes.readUInt32LE(0) !== 0x04034b50) return null;
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = Math.min(512, bytes.readUInt16LE(eocd + 10));
  let off = bytes.readUInt32LE(eocd + 16);
  const entries = new Map<string, Buffer>();
  let total = 0;
  for (let i = 0; i < count && off + 46 <= bytes.length; i++) {
    if (bytes.readUInt32LE(off) !== 0x02014b50) break;
    const method = bytes.readUInt16LE(off + 10);
    const compSize = bytes.readUInt32LE(off + 20);
    const rawSize = bytes.readUInt32LE(off + 24);
    const nameLen = bytes.readUInt16LE(off + 28);
    const extraLen = bytes.readUInt16LE(off + 30);
    const commentLen = bytes.readUInt16LE(off + 32);
    const localOff = bytes.readUInt32LE(off + 42);
    const entryName = bytes.subarray(off + 46, off + 46 + nameLen).toString("utf8");
    off += 46 + nameLen + extraLen + commentLen;
    if (rawSize > 8 * 1024 * 1024 || total + rawSize > 16 * 1024 * 1024) continue;
    if (localOff + 30 > bytes.length || bytes.readUInt32LE(localOff) !== 0x04034b50) continue;
    const dataStart = localOff + 30 + bytes.readUInt16LE(localOff + 26) + bytes.readUInt16LE(localOff + 28);
    const comp = bytes.subarray(dataStart, dataStart + compSize);
    try {
      const data = method === 0 ? Buffer.from(comp)
        : method === 8 ? inflateRawSync(comp, { maxOutputLength: 8 * 1024 * 1024 }) : null;
      if (data) { entries.set(entryName, data); total += data.length; }
    } catch { /* skip corrupt entry */ }
  }
  return entries;
}
