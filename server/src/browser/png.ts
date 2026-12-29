// PNG 编解码（批 6）：零依赖自研，只覆盖 Chromium 截图的实际形态——
// 8 位深、颜色类型 2（RGB）/6（RGBA）、非隔行，五种行过滤全支持。
// 解码服务于 RFB 帧面（PNG 帧→Raw 像素）与测试断言；编码（filter 0）
// 服务于测试夹具与缩略图占位。超出形态（隔行/16 位/调色板）响亮抛错，
// 不静默产出错图（fail-closed 同口径）。
import { inflateSync } from "node:zlib";
import { PNG_SIGNATURE, encodePngRgba } from "../runtime/png-encode.js"; /* D117 */
import { errorMessage } from "../runtime/value-checks.js"; /* D188 */
import { bufferConcat } from "../runtime/buffer-concat.js"; /* D216 */
import { bufferAlloc } from "../runtime/buffer-alloc.js"; /* D221 */
import { mathAbs } from "../runtime/math-abs.js"; /* D260 */

export interface DecodedPng {
  width: number;
  height: number;
  /** RGBA 像素（width×height×4，行优先，无行填充）。 */
  rgba: Buffer;
}

export class PngError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "PngError";
    this.code = code;
  }
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = mathAbs(p - a);
  const pb = mathAbs(p - b);
  const pc = mathAbs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export function decodePng(input: Buffer): DecodedPng {
  if (input.length < 8 || !input.subarray(0, 8).equals(PNG_SIGNATURE)) {
    throw new PngError("bad-signature", "not a PNG (signature mismatch)");
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = -1;
  let interlace = 0;
  const idat: Buffer[] = [];
  while (offset + 8 <= input.length) {
    const length = input.readUInt32BE(offset);
    const type = input.toString("ascii", offset + 4, offset + 8);
    const dataStart = offset + 8;
    if (dataStart + length > input.length) {
      throw new PngError("truncated", `chunk ${type} overruns the buffer`);
    }
    const data = input.subarray(dataStart, dataStart + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8]!;
      colorType = data[9]!;
      interlace = data[12]!;
    } else if (type === "IDAT") {
      idat.push(Buffer.from(data));
    } else if (type === "IEND") {
      break;
    }
    offset = dataStart + length + 4; // 跳过 CRC（解码面不校验 CRC 值）
  }
  if (!width || !height) throw new PngError("missing-ihdr", "PNG has no IHDR");
  if (bitDepth !== 8) {
    throw new PngError("unsupported-bit-depth", `only 8-bit PNG is supported, got ${bitDepth}`);
  }
  if (colorType !== 6 && colorType !== 2) {
    throw new PngError("unsupported-color-type", `only RGB(2)/RGBA(6) PNG is supported, got ${colorType}`);
  }
  if (interlace !== 0) {
    throw new PngError("unsupported-interlace", "interlaced PNG is not supported");
  }
  const channels = colorType === 6 ? 4 : 3;
  const stride = width * channels;
  let raw: Buffer;
  try {
    raw = inflateSync(bufferConcat(idat));
  } catch (error) {
    throw new PngError("inflate-failed", `IDAT inflate failed: ${errorMessage(error) /* D188 */}`);
  }
  if (raw.length < height * (stride + 1)) {
    throw new PngError("truncated", "inflated data shorter than the image geometry");
  }
  const rgba = bufferAlloc(width * height * 4);
  const prev = bufferAlloc(stride);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart]!;
    const row = Buffer.from(raw.subarray(rowStart + 1, rowStart + 1 + stride));
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? row[x - channels]! : 0;
      const up = prev[x]!;
      const upLeft = x >= channels ? prev[x - channels]! : 0;
      let value = row[x]!;
      switch (filter) {
        case 0: break;
        case 1: value = (value + left) & 0xff; break;
        case 2: value = (value + up) & 0xff; break;
        case 3: value = (value + ((left + up) >> 1)) & 0xff; break;
        case 4: value = (value + paeth(left, up, upLeft)) & 0xff; break;
        default:
          throw new PngError("bad-filter", `unknown PNG row filter ${filter}`);
      }
      row[x] = value;
    }
    for (let x = 0; x < width; x++) {
      const src = x * channels;
      const dst = (y * width + x) * 4;
      rgba[dst] = row[src]!;
      rgba[dst + 1] = row[src + 1]!;
      rgba[dst + 2] = row[src + 2]!;
      rgba[dst + 3] = channels === 4 ? row[src + 3]! : 0xff;
    }
    row.copy(prev);
  }
  return { width, height, rgba };
}

/** 编码 RGBA 像素为 PNG（filter 0、无压缩优化；测试夹具与占位图用）。
 * D117: 编码核心在 runtime/png-encode 叶，本面只留几何校验
 * （bad-geometry 响亮抛错口径不变）。 */
export function encodePng(width: number, height: number, rgba: Buffer): Buffer {
  if (rgba.length !== width * height * 4) {
    throw new PngError("bad-geometry", `rgba buffer ${rgba.length} does not match ${width}x${height}`);
  }
  return encodePngRgba(width, height, rgba);
}
