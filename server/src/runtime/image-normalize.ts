// 内联图片归一化（1.6.3）：给「扩展名是 avif/bmp/ico 的图片」
// 做转码或诚实降级的引擎——按**字节内容**嗅探真实格式再决定。
//
// 起因（P2）：.avif/.bmp/.ico 按扩展名给 media_type 原样内联，
// 视觉上游（Anthropic/OpenAI 口径）只收 jpeg/png/gif/webp，
// avif/bmp/x-icon 整轮 400。消费口（protocol/server 的
// consumeUploadRefs）两段口径：扩展名是可视四格式时按 1.5.1
// 钉死的扩展名口径直接入链、不经本模块；扩展名是 avif/bmp/
// ico 时才调本模块：
//   - 内容实为可视四格式（png/jpeg/gif/webp）：原样入链；
//   - bmp/ico：纯 TS 解码＋PNG 编码转码入链（零外部依赖，PNG
//     编码走 node:zlib；解码失败不抛错、回落降级）；
//   - avif 与未知/解码失败：**不内联**——调用方据 ok:false 给
//     模型一条诚实注记（图没看成、文件在哪），不许静默 400。
//
// BMP 解码面：BITMAPINFOHEADER 及以后（≥40B 头）、1/4/8 位
// 调色板、16/24/32 位 BI_RGB（32 位另支持紧随头部的
// BI_BITFIELDS 掩码）；RLE 与其余压缩一律回落降级。ICO：取
// 最大条目，PNG 内嵌直接用、BMP 内嵌按 ICO 规则解（高度双倍
// ＝XOR＋AND 掩码，32 位无 alpha 时用 AND 掩码补透明）。

import { encodePngRgba as encodePng } from "./png-encode.js"; /* D117 */
import { bufferAlloc } from "./buffer-alloc.js"; /* D221 */
import { mathLog2 } from "./math-log2.js"; /* D237 */
import { mathAbs } from "./math-abs.js"; /* D260 */

export type SniffedImageFormat =
  | "png"
  | "jpeg"
  | "gif"
  | "webp"
  | "bmp"
  | "ico"
  | "avif"
  | "unknown";

export type InlineImageNormalization =
  | {
      ok: true;
      mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
      bytes: Buffer;
      /** 是否经转码（bmp/ico→png）；原样入链为 false。 */
      transcoded: boolean;
      sourceFormat: SniffedImageFormat;
    }
  | { ok: false; sourceFormat: SniffedImageFormat };

/** 解码像素上限：上传单文件 ≤10MB、无压缩 BMP 的像素量天然
 * 受文件大小约束，本上限只是防畸形头声明天文尺寸时爆内存。 */
const MAX_DECODE_PIXELS = 50_000_000;

export function sniffImageFormat(bytes: Buffer): SniffedImageFormat {
  if (bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (bytes.length >= 6 &&
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) {
    return "gif";
  }
  if (bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    return "webp";
  }
  if (bytes.length >= 2 && bytes[0] === 0x42 && bytes[1] === 0x4d) {
    return "bmp";
  }
  if (bytes.length >= 4 &&
    bytes[0] === 0x00 && bytes[1] === 0x00 && bytes[2] === 0x01 && bytes[3] === 0x00) {
    return "ico";
  }
  if (bytes.length >= 12 && bytes.toString("latin1", 4, 8) === "ftyp") {
    const brand = bytes.toString("latin1", 8, 12);
    if (brand === "avif" || brand === "avis") return "avif";
  }
  return "unknown";
}

/**
 * 尺寸嗅探（纯头部解析，永不抛错）：png/gif/jpeg/webp/bmp 读头
 * 字段回真实尺寸，其余（avif/ico/未知/截断）回 undefined。消费
 * 方＝view_image 发布面（附件引用的 width/height 须为真值，不许
 * 拿 0 冒充）；ico 的尺寸在条目目录里语义含糊（0 表示 256），
 * 不在此口径内——ico 图经归一化转码后以 PNG 头为准。
 */
export function sniffImageDimensions(
  bytes: Buffer,
): { width: number; height: number } | undefined {
  const format = sniffImageFormat(bytes);
  try {
    switch (format) {
      case "png":
        // IHDR：宽/高为偏移 16/20 的 u32be。
        if (bytes.length >= 24) {
          const width = bytes.readUInt32BE(16);
          const height = bytes.readUInt32BE(20);
          if (width > 0 && height > 0) return { width, height };
        }
        return undefined;
      case "gif":
        // 逻辑屏幕描述符：偏移 6/8 的 u16le。
        if (bytes.length >= 10) {
          const width = bytes.readUInt16LE(6);
          const height = bytes.readUInt16LE(8);
          if (width > 0 && height > 0) return { width, height };
        }
        return undefined;
      case "bmp":
        // DIB 头：宽 int32@18、高 int32@22（负高＝自上而下，取绝对值）。
        if (bytes.length >= 26) {
          const width = bytes.readInt32LE(18);
          const height = bytes.readInt32LE(22);
          if (width > 0 && height !== 0) return { width, height: mathAbs(height) };
        }
        return undefined;
      case "jpeg":
        return jpegDimensions(bytes);
      case "webp":
        return webpDimensions(bytes);
      default:
        return undefined;
    }
  } catch {
    return undefined;
  }
}

/** JPEG 段扫描找 SOF0/1/2（0xC0–0xC2 等基线/渐进帧头，非 DHT/JPG/DAC）。 */
function jpegDimensions(bytes: Buffer): { width: number; height: number } | undefined {
  let pos = 2; // 跳过 SOI
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff) return undefined;
    let marker = bytes[pos + 1]!;
    // 填充 FF 与 RSTn/ TEM 等无长度标记：逐个滑过。
    while (marker === 0xff) {
      pos += 1;
      if (pos + 4 > bytes.length) return undefined;
      marker = bytes[pos + 1]!;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      pos += 2;
      continue;
    }
    const length = bytes.readUInt16BE(pos + 2);
    if (length < 2) return undefined;
    const isSof =
      marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) {
      if (pos + 9 > bytes.length) return undefined;
      const height = bytes.readUInt16BE(pos + 5);
      const width = bytes.readUInt16BE(pos + 7);
      if (width > 0 && height > 0) return { width, height };
      return undefined;
    }
    pos += 2 + length;
  }
  return undefined;
}

/** WebP 三形态：VP8X（画布尺寸 u24le+1）/VP8L（14 位对）/VP8（帧头 14 位对）。 */
function webpDimensions(bytes: Buffer): { width: number; height: number } | undefined {
  if (bytes.length < 21) return undefined;
  const chunk = bytes.toString("latin1", 12, 16);
  if (chunk === "VP8X" && bytes.length >= 30) {
    const width = (bytes[24]! | (bytes[25]! << 8) | (bytes[26]! << 16)) + 1;
    const height = (bytes[27]! | (bytes[28]! << 8) | (bytes[29]! << 16)) + 1;
    return { width, height };
  }
  if (chunk === "VP8L" && bytes.length >= 25 && bytes[20] === 0x2f) {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 " && bytes.length >= 30) {
    // 帧标签 3B＋起始码 3B（9d 01 2a）后为 14 位宽高（低 2 位是缩放）。
    if (bytes[23] === 0x9d && bytes[24] === 0x01 && bytes[25] === 0x2a) {
      const width = bytes.readUInt16LE(26) & 0x3fff;
      const height = bytes.readUInt16LE(28) & 0x3fff;
      if (width > 0 && height > 0) return { width, height };
    }
  }
  return undefined;
}

const VIEWABLE_MEDIA: Record<string, "image/png" | "image/jpeg" | "image/gif" | "image/webp"> = {
  png: "image/png",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
};

/** 归一化入口：永不抛错；不可入链一律 ok:false＋真实格式名。 */
export function normalizeInlineImage(bytes: Buffer): InlineImageNormalization {
  const sourceFormat = sniffImageFormat(bytes);
  const viewable = VIEWABLE_MEDIA[sourceFormat];
  if (viewable) {
    return { ok: true, mediaType: viewable, bytes, transcoded: false, sourceFormat };
  }
  if (sourceFormat === "ico") {
    // 内嵌 PNG 条目：抽出原样入链（无需解码/再编码）。
    const pngEntry = extractIcoPngEntry(bytes);
    if (pngEntry) {
      return { ok: true, mediaType: "image/png", bytes: pngEntry, transcoded: true, sourceFormat };
    }
  }
  if (sourceFormat === "bmp" || sourceFormat === "ico") {
    try {
      const rgba = sourceFormat === "bmp" ? decodeBmp(bytes) : decodeIco(bytes);
      if (rgba) {
        return {
          ok: true,
          mediaType: "image/png",
          bytes: encodePng(rgba.width, rgba.height, rgba.pixels),
          transcoded: true,
          sourceFormat,
        };
      }
    } catch {
      // 解码/编码任何异常都回落降级，不许整轮失败。
    }
  }
  return { ok: false, sourceFormat };
}

/* D61: ICO 最大条目选取原 extractIcoPngEntry/decodeIco 双副本逐字同，收口为文件内共用（不导出）；调用方各自保留头部口径（extract 查 ico 魔数、decode 不查）且保证 length>=6。 */
function largestIcoEntry(bytes: Buffer): Buffer | null {
  const count = bytes.readUInt16LE(4);
  if (count === 0 || bytes.length < 6 + count * 16) return null;
  let best: { size: number; offset: number } | null = null;
  for (let i = 0; i < count; i++) {
    const entry = 6 + i * 16;
    const size = bytes.readUInt32LE(entry + 8);
    const offset = bytes.readUInt32LE(entry + 12);
    if (offset + size > bytes.length || size === 0) continue;
    if (!best || size > best.size) best = { size, offset };
  }
  if (!best) return null;
  return bytes.subarray(best.offset, best.offset + best.size);
}

/** ICO 中最大条目若是内嵌 PNG，抽出其字节；否则 null。 */
export function extractIcoPngEntry(bytes: Buffer): Buffer | null {
  if (bytes.length < 6 || sniffImageFormat(bytes) !== "ico") return null;
  const image = largestIcoEntry(bytes);
  if (!image) return null;
  return sniffImageFormat(image) === "png" ? Buffer.from(image) : null;
}

/** 注记里的格式名（给模型看的诚实标签）。 */
export function imageFormatLabel(format: SniffedImageFormat): string {
  switch (format) {
    case "avif":
      return "AVIF";
    case "bmp":
      return "BMP";
    case "ico":
      return "ICO";
    case "png":
      return "PNG";
    case "jpeg":
      return "JPEG";
    case "gif":
      return "GIF";
    case "webp":
      return "WebP";
    default:
      return "unrecognized";
  }
}

interface RgbaImage {
  width: number;
  height: number;
  /** RGBA，行序自上而下，每像素 4 字节。 */
  pixels: Buffer;
}

/* —— BMP 解码 —— */

interface BmpLayout {
  width: number;
  height: number;
  topDown: boolean;
  bpp: number;
  compression: number;
  dataOffset: number;
  palette: Buffer | null;
  paletteColors: number;
  masks: { r: number; g: number; b: number } | null;
}

function parseBmpLayout(bytes: Buffer, dibStart: number, dataOffsetOverride?: number): BmpLayout | null {
  if (bytes.length < dibStart + 40) return null;
  const headerSize = bytes.readUInt32LE(dibStart);
  if (headerSize < 40) return null;
  const width = bytes.readInt32LE(dibStart + 4);
  const rawHeight = bytes.readInt32LE(dibStart + 8);
  const planes = bytes.readUInt16LE(dibStart + 12);
  const bpp = bytes.readUInt16LE(dibStart + 14);
  const compression = bytes.readUInt32LE(dibStart + 16);
  if (planes !== 1 || width <= 0 || rawHeight === 0) return null;
  if (![8, 16, 24, 32].includes(bpp)) return null;
  if (compression !== 0 && compression !== 3) return null;
  if (compression === 3 && bpp !== 16 && bpp !== 32) return null;
  const height = mathAbs(rawHeight);
  if (width * height > MAX_DECODE_PIXELS) return null;
  let palette: Buffer | null = null;
  let paletteColors = 0;
  if (bpp <= 8) {
    paletteColors = bytes.readUInt32LE(dibStart + 32) || 256;
    const paletteStart = dibStart + headerSize;
    if (bytes.length < paletteStart + paletteColors * 4) return null;
    palette = bytes.subarray(paletteStart, paletteStart + paletteColors * 4);
  }
  let masks: BmpLayout["masks"] = null;
  if (compression === 3) {
    const maskOffset = headerSize >= 52 ? dibStart + 40 : dibStart + headerSize;
    if (bytes.length < maskOffset + 12) return null;
    masks = {
      r: bytes.readUInt32LE(maskOffset),
      g: bytes.readUInt32LE(maskOffset + 4),
      b: bytes.readUInt32LE(maskOffset + 8),
    };
  }
  const dataOffset = dataOffsetOverride ?? (dibStart === 14 ? bytes.readUInt32LE(10) : dibStart + headerSize + (bpp <= 8 ? paletteColors * 4 : 0) + (compression === 3 && headerSize === 40 ? 12 : 0));
  return {
    width,
    height,
    topDown: rawHeight < 0,
    bpp,
    compression,
    dataOffset,
    palette,
    paletteColors,
    masks,
  };
}

function maskChannel(value: number, mask: number): number {
  if (mask === 0) return 0;
  let shift = 0;
  let m = mask;
  while ((m & 1) === 0) {
    shift++;
    m >>= 1;
  }
  const bits = Math.floor(mathLog2(m + 1));
  const raw = (value & mask) >>> shift;
  const max = (1 << bits) - 1;
  return max === 0 ? 0 : Math.round((raw / max) * 255);
}

/** 解码像素区（BMP 本体与 ICO 内嵌 BMP 共用；ICO 的 AND 掩码在外层处理）。 */
function decodeBmpPixels(bytes: Buffer, layout: BmpLayout): Buffer | null {
  const { width, height, bpp } = layout;
  const rowStride = Math.floor((bpp * width + 31) / 32) * 4;
  const needed = layout.dataOffset + rowStride * height;
  if (bytes.length < needed) return null;
  const out = bufferAlloc(width * height * 4);
  let anyAlpha = false;
  for (let y = 0; y < height; y++) {
    const srcRow = layout.topDown ? y : height - 1 - y;
    const rowStart = layout.dataOffset + srcRow * rowStride;
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (bpp === 8) {
        const index = bytes[rowStart + x]!;
        if (!layout.palette || index >= layout.paletteColors) return null;
        const p = index * 4;
        out[dst] = layout.palette[p + 2]!;
        out[dst + 1] = layout.palette[p + 1]!;
        out[dst + 2] = layout.palette[p]!;
        out[dst + 3] = 255;
      } else if (bpp === 24) {
        const p = rowStart + x * 3;
        out[dst] = bytes[p + 2]!;
        out[dst + 1] = bytes[p + 1]!;
        out[dst + 2] = bytes[p]!;
        out[dst + 3] = 255;
      } else if (bpp === 32) {
        const p = rowStart + x * 4;
        if (layout.masks) {
          const value = bytes.readUInt32LE(p);
          out[dst] = maskChannel(value, layout.masks.r);
          out[dst + 1] = maskChannel(value, layout.masks.g);
          out[dst + 2] = maskChannel(value, layout.masks.b);
        } else {
          out[dst] = bytes[p + 2]!;
          out[dst + 1] = bytes[p + 1]!;
          out[dst + 2] = bytes[p]!;
        }
        out[dst + 3] = bytes[p + 3]!;
        if (out[dst + 3] !== 0) anyAlpha = true;
      } else {
        // 16 位：BI_RGB 缺省 5-5-5；BI_BITFIELDS 按掩码。
        const p = rowStart + x * 2;
        const value = bytes.readUInt16LE(p);
        if (layout.masks) {
          out[dst] = maskChannel(value, layout.masks.r);
          out[dst + 1] = maskChannel(value, layout.masks.g);
          out[dst + 2] = maskChannel(value, layout.masks.b);
        } else {
          out[dst] = Math.round((((value >> 10) & 0x1f) / 31) * 255);
          out[dst + 1] = Math.round((((value >> 5) & 0x1f) / 31) * 255);
          out[dst + 2] = Math.round(((value & 0x1f) / 31) * 255);
        }
        out[dst + 3] = 255;
      }
    }
  }
  // 32 位 BI_RGB 的第 4 字节常被写手置 0（Windows 亦忽略）：
  // 全图 alpha 恒 0 时按不透明处理，别把整图转成全透明。
  if (bpp === 32 && !layout.masks && !anyAlpha) {
    for (let i = 3; i < out.length; i += 4) out[i] = 255;
  }
  return out;
}

export function decodeBmp(bytes: Buffer): RgbaImage | null {
  if (bytes.length < 14 || bytes[0] !== 0x42 || bytes[1] !== 0x4d) return null;
  const layout = parseBmpLayout(bytes, 14);
  if (!layout) return null;
  const pixels = decodeBmpPixels(bytes, layout);
  if (!pixels) return null;
  return { width: layout.width, height: layout.height, pixels };
}

/* —— ICO 解码 —— */

export function decodeIco(bytes: Buffer): RgbaImage | null {
  if (bytes.length < 6) return null;
  const image = largestIcoEntry(bytes);
  if (!image) return null;
  if (sniffImageFormat(image) === "png") {
    // PNG 内嵌条目不需要解码——但本函数的契约是回 RGBA；PNG
    // 解码不在本模块能力内，故在此直接标记失败，由调用方走
    // 「原样入链」分支（normalizeInlineImage 对 ico 的处理见
    // 下方对本函数的包装）。
    return null;
  }
  // BMP 内嵌：DIB 自成一体（无文件头），高度为真实高度的 2 倍
  // （XOR 位图＋AND 掩码上下叠放）。
  if (image.length < 40) return null;
  const layout = parseBmpLayout(image, 0, undefined);
  if (!layout) return null;
  const realHeight = Math.floor(layout.height / 2);
  if (realHeight <= 0) return null;
  const xorLayout: BmpLayout = { ...layout, height: realHeight };
  const pixels = decodeBmpPixels(image, xorLayout);
  if (!pixels) return null;
  // 32 位且 alpha 全 0（decodeBmpPixels 已回填 255 的情形无法
  // 区分）或 <32 位：用 AND 掩码补透明。AND 掩码紧随 XOR 区：
  // 1bpp、行按 32 位对齐。
  const xorStride = Math.floor((layout.bpp * layout.width + 31) / 32) * 4;
  const andStart = layout.dataOffset + xorStride * realHeight;
  const andStride = Math.floor((layout.width + 31) / 32) * 4;
  const hasAndMask = image.length >= andStart + andStride * realHeight;
  if (hasAndMask) {
    // 仅当 XOR 自带 alpha 不可信时才让掩码接管：32 位且至少一
    // 个像素 alpha 非 0/255 中间态或全 255 中的显式 0 已在解码
    // 时保留——简单口径：bpp<32 恒用掩码；32 位仅当全部 alpha
    // 都是 255（解码回填或写手置满）时用掩码。
    let applyMask = layout.bpp < 32;
    if (layout.bpp === 32) {
      applyMask = true;
      for (let i = 3; i < pixels.length; i += 4) {
        if (pixels[i] !== 255) {
          applyMask = false;
          break;
        }
      }
    }
    if (applyMask) {
      for (let y = 0; y < realHeight; y++) {
        const srcRow = layout.topDown ? y : realHeight - 1 - y;
        const rowStart = andStart + srcRow * andStride;
        for (let x = 0; x < layout.width; x++) {
          const bit = (image[rowStart + Math.floor(x / 8)]! >> (7 - (x % 8))) & 1;
          if (bit === 1) pixels[(y * layout.width + x) * 4 + 3] = 0;
        }
      }
    }
  }
  return { width: layout.width, height: realHeight, pixels };
}

/* —— PNG 编码（RGBA8、逐行 filter 0、zlib 压缩） ——
   D117: 编码核心收口 runtime/png-encode 叶，本面原名再导出
   （无几何校验口径不变，内部调用点零改）。 */
export { encodePng };
