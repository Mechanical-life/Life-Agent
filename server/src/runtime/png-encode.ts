// PNG 编码共享叶（D117 去重）：RGBA8、逐行 filter 0、zlib 压缩
// 的编码核心原在 browser/png（chunk + encodePng，带几何校验）
// 与 runtime/image-normalize（pngChunk + encodePng，无校验）各
// 一份，签名常量亦两份，现收口本叶。浏览器面保留 bad-geometry
// 校验薄包装，image-normalize 面原名再导出（无校验口径不变）。
// chunk 类型串 ascii/latin1 对 IHDR/IDAT/IEND 字节全等。内部
// 接缝，不进 runtime/index.ts 公共面（同 D52 crc32 口径）。
// capability56 的 pngChunk56（deflate level 9）语义异，不并。

import { deflateSync } from "node:zlib";
import { crc32 } from "./crc32.js";
import { bufferConcat } from "./buffer-concat.js"; /* D216 */
import { bufferAlloc } from "./buffer-alloc.js"; /* D221 */

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngChunk(type: string, data: Buffer): Buffer {
  const out = bufferAlloc(8 + data.length + 4);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "latin1");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

export function encodePngRgba(width: number, height: number, rgba: Buffer): Buffer {
  const ihdr = bufferAlloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  const raw = bufferAlloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  return bufferConcat([
    PNG_SIGNATURE,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", bufferAlloc(0)),
  ]);
}
