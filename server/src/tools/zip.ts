// 最小 zip 写入器（SA 迁移批一，M-28）：store（不压缩）式写入＋
// CRC32，对位 SA zip.js 的口径——工作区打包导出不需要压缩库，
// store 式足够且零依赖。只写普通文件条目（目录以路径前缀表达），
// 时间取文件 mtime（DOS 时间钳到 1980–2107）。

import { statSync, readFileSync } from "node:fs";
import { crc32 } from "../runtime/crc32.js";

export { crc32 }; /* D52: body in runtime/crc32.ts */

function dosDateTime(date: Date): { time: number; date: number } {
  /* loop78: an invalid Date wrote DOS fields 0/0 (month 0, day 0). */
  if (!(date instanceof Date) || !Number.isFinite(date.getTime()))
    throw new Error("buildZip: entry mtime must be a valid Date");
  const year = Math.min(2107, Math.max(1980, date.getFullYear()));
  const time =
    ((date.getHours() & 0x1f) << 11) |
    ((date.getMinutes() & 0x3f) << 5) |
    ((Math.floor(date.getSeconds() / 2) & 0x1f) << 0);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((date.getMonth() + 1) & 0x0f) << 5) |
    (date.getDate() & 0x1f);
  return { time, date: dosDate };
}

export interface ZipEntryInput {
  /** zip 内路径（正斜杠、相对，不许 .. 与绝对路径）。 */
  name: string;
  /** 磁盘上的源文件绝对路径。 */
  absPath: string;
}

export interface ZipBufferEntryInput {
  /** zip 内路径（正斜杠、相对，不许 .. 与绝对路径）。 */
  name: string;
  /** 条目内容（内存字节）。 */
  data: Buffer;
  /** 条目时间（缺省当前时间；DOS 时间钳到 1980–2107）。 */
  mtime?: Date;
}

/** 把内存字节清单写成 zip（store 式）。 */
export function buildZipFromBuffers(entries: readonly ZipBufferEntryInput[]): Buffer {
  /* loop78: duplicate names (extract overwrites), "./" and "//"
     segments, drive-letter names, NUL/control chars, dir entries
     carrying data, and >64k names/counts (untyped RangeError from
     writeUInt16) all produced broken or misleading archives. */
  if (entries.length > 0xffff)
    throw new Error(`buildZip: too many entries (${entries.length} > 65535; no ZIP64)`);
  const seen78 = new Set<string>();
  const chunks: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = entry.name.replace(/\\/g, "/");
    const segments78 = name.split("/");
    if (!name || name.startsWith("/") || /^[A-Za-z]:/.test(name)
      || /[\u0000-\u001f\u007f]/.test(name)
      || segments78.some((seg, i) => seg === ".." || seg === "."
        || (seg === "" && !(i === segments78.length - 1 && name.endsWith("/"))))) {
      throw new Error(`buildZip: unsafe entry name "${entry.name}"`);
    }
    if (name.endsWith("/") && entry.data.length > 0)
      throw new Error(`buildZip: directory entry "${entry.name}" must not carry data`);
    const dupKey78 = name.normalize("NFKC").toLowerCase();
    if (seen78.has(dupKey78))
      throw new Error(`buildZip: duplicate entry name "${entry.name}" (extracting would overwrite)`);
    seen78.add(dupKey78);
    if (Buffer.byteLength(name, "utf8") > 0xffff)
      throw new Error(`buildZip: entry name too long (${Buffer.byteLength(name, "utf8")} > 65535 bytes)`);
    if (entry.data.length > 0xffffffff || offset > 0xffffffff)
      throw new Error("buildZip: archive too large (no ZIP64)");
    const data = entry.data;
    const { time, date } = dosDateTime(entry.mtime ?? new Date());
    const crc = crc32(data);
    const nameBuf = Buffer.from(name, "utf8");

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(0, 8); // store
    local.writeUInt16LE(time, 10);
    local.writeUInt16LE(date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    chunks.push(local, nameBuf, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(0, 10);
    cd.writeUInt16LE(time, 12);
    cd.writeUInt16LE(date, 14);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    central.push(cd, nameBuf);

    offset += local.length + nameBuf.length + data.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...chunks, centralBuf, end]);
}

/** 把给定文件清单写成 zip（store 式）。返回写入的字节数。 */
export function buildZip(entries: readonly ZipEntryInput[]): Buffer {
  return buildZipFromBuffers(
    entries.map((entry) => ({
      name: entry.name,
      data: readFileSync(entry.absPath),
      mtime: statSync(entry.absPath).mtime,
    })),
  );
}
