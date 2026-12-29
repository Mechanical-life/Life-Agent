/**
 * image-decode.ts — 纯 TypeScript 图像解码（JPEG / GIF / WebP 无损），零运行时依赖。
 *
 * 实现依据（公开格式规范，第一性原理手写，未复制任何第三方代码）：
 *   - JPEG：ITU-T T.81（ISO/IEC 10918-1）——DCT 顺序解码、Huffman 熵编码、重启标记。
 *   - GIF：CompuServe GIF89a 规范（兼容 GIF87a）——LZW 压缩、隔行扫描、图形控制扩展。
 *   - WebP：Google WebP VP8L 无损比特流规范（RFC 9649 附录）——LZ77 + Huffman + 颜色缓存。
 *   - PNG / BMP 不在此重复实现：分发入口复用仓内既有 decodePng / decodeBmp。
 * 许可证口径：本文件为自研实现，仅依据上述公开规范文本编写，不包含任何第三方代码。
 *
 * 统一输出形状与 src/browser/png.ts 的 DecodedPng 相同：{ width, height, rgba }，
 * rgba 为自上而下行序、每像素 4 字节（R,G,B,A）。
 *
 * 失败口径（重要）：所有公开解码函数对不支持/损坏的输入一律返回 null，绝不抛错给调用方，
 * 也绝不“尽力猜”出错误像素——内部用 DecodeError 中断，边界统一捕获成 null。
 * 各格式实际支持子集与明确不支持项逐条钉在下方注释里，后续扩面先改注释再改代码。
 *
 * —— JPEG 支持子集 ——
 *   支持：SOF0(baseline)/SOF1(extended sequential)、8 bit 精度、1 分量灰度与 3 分量 YCbCr、
 *         采样 4:4:4 / 4:2:2 / 4:2:0 / 4:1:1（及其余 H,V∈1..4 的组合，统一走分量平面+双线性升采样）、
 *         Huffman(DHT) 基线/扩展表、DQT 8/16 bit、DRI 重启标记、单/多 SOS 顺序扫描。
 *   SOF2 progressive 已支持（五官批 D-02，2026-12-01）：多扫描谱选择＋逐次逼近
 *         （DC/AC 初扫与精化、EOBRUN、重启间隔），系数累积后统一反量化＋IDCT，
 *         经 PIL/libjpeg 夹具逐像素对验。
 *   不支持（回 null）：SOF3 lossless、SOF5-15 差分/算术编码、12 bit 精度、4 分量 CMYK/YCCK。
 * —— GIF 支持子集 ——
 *   支持：GIF87a/89a、全局/局部调色板、LZW（含码宽增长与 KwKwK）、隔行、GCE 透明色与处置码（仅第一帧语义）。
 *   只取第一帧。合成口径：画布先以背景色（无全局调色板时为黑）不透明填充，第一帧按其偏移绘制；
 *   GCE 透明索引像素输出真 alpha=0（五官批 D-06，2026-12-01；RGB 照调色板出，
 *   与 PIL 参考解码逐值一致）。动画后续帧不解码。
 * —— WebP 支持子集 ——
 *   只支持无损 VP8L（简单文件与 RIFF 内独立 VP8L chunk）：四种变换中 subtract-green、color-index、
 *   predictor、color 均实现并经夹具验证（小/中尺寸 libwebp/ffmpeg 产物）；颜色缓存、LZ77 回拷实现。
 *   VP8L meta-prefix 多组 Huffman 已支持（五官批 D-04，2026-12-01）：熵图逐 tile 选组解码。
 *   明确不支持（回 null）：有损 VP8（VP8 是整套帧内视频编解码——布尔熵解码＋宏块预测＋
 *   DCT/WHT＋环路滤波，体量数量级大于 VP8L；唯一现实路线是 vendor WASM 版 libwebp，与
 *   本框架「零运行时依赖」定版口径冲突，须主会话裁量，见五官批报告 D-03）、VP8X 动画/ICC/EXIF
 *   语义（VP8X 容器内的独立 VP8L 静帧 chunk 仍可解）。大尺寸高熵流已随五官批
 *   （2026-12-01）熵层/变换层六处规范对位修复（前缀公式、码长截断预算、预测模式
 *   5/10/11/13、色彩变换通道映射、TR 回绕、meta 组号 16 位）全部精确解码，
 *   512×384 照片级夹具与 PIL 逐值一致。
 */

import { decodePng } from "../browser/png.js";
import { decodeBmp } from "./image-normalize.js";

export interface DecodedImage {
  width: number;
  height: number;
  rgba: Buffer;
}

/** 内部中断信号：任何不支持/损坏情形抛此错，最外层统一转 null。 */
export class DecodeError extends Error {
  /**
   * 稳定机器码（五官批 D-07，2026-12-01）：解码失败的细分原因，
   * 经 decodeImageBytesWithReason 透出到帧记录与 eye 回执，让模型
   * 知道「这帧为什么只能原样看」而不是只拿到笼统的不可解码。
   * 未标注的抛点由带 reason 的入口按格式兜底为 `<format>-corrupt`。
   */
  readonly reason: string | undefined;
  constructor(message: string, reason?: string) {
    super(message);
    this.name = "DecodeError";
    this.reason = reason;
  }
}

/** 与 image-normalize.ts 的 MAX_DECODE_PIXELS 对齐的像素上限，防恶意尺寸放大内存。 */
const MAX_PIXELS = 50_000_000;

function checkDims(width: number, height: number): void {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width <= 0 ||
    height <= 0 ||
    width * height > MAX_PIXELS
  ) {
    throw new DecodeError(`bad dimensions ${width}x${height}`);
  }
}

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/* ================= 通用 LSB-first 比特读取（GIF / WebP 共用） ================= */

class LsbBitReader {
  private pos = 0; // 字节位置
  private bitPos = 0; // 当前字节内已消费 bit 数
  constructor(private readonly buf: Buffer) {}
  get bytePos(): number {
    return this.pos + (this.bitPos > 0 ? 1 : 0);
  }
  bit(): number {
    if (this.pos >= this.buf.length) throw new DecodeError("bitstream eof");
    const b = (this.buf[this.pos]! >> this.bitPos) & 1;
    this.bitPos++;
    if (this.bitPos === 8) {
      this.bitPos = 0;
      this.pos++;
    }
    return b;
  }
  bits(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v |= this.bit() << i;
    return v;
  }
}

/* ================= 规范 Huffman（WebP 用 puff 式逐位解码） ================= */

const KORDER: readonly number[] = [
  17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15,
];
const MAX_CODE_LENGTH = 15;

interface CanonicalCode {
  counts: Uint16Array; // counts[len]，len 1..15
  symbols: Int32Array; // 按 (len, symbol) 规范序
}

/** 由码长数组构建规范 Huffman；校验 Kraft 和不溢出。singleSymbol 表示单符号 0-bit 特例。 */
function buildCanonical(
  lengths: ArrayLike<number>,
  singleSymbol: { value: boolean; symbol: number },
): CanonicalCode {
  const counts = new Uint16Array(MAX_CODE_LENGTH + 1);
  let total = 0;
  let only = -1;
  for (let i = 0; i < lengths.length; i++) {
    const l = lengths[i]!;
    if (l > 0) {
      if (l > MAX_CODE_LENGTH) throw new DecodeError("code length > 15");
      counts[l]!++;
      total++;
      only = i;
    }
  }
  singleSymbol.value = false;
  singleSymbol.symbol = 0;
  if (total === 0) return { counts, symbols: new Int32Array(0) };
  if (total === 1) {
    singleSymbol.value = true;
    singleSymbol.symbol = only;
    return { counts, symbols: new Int32Array(0) };
  }
  // 过订阅（Kraft 和溢出）必拒；不完整码允许（VP8L 字母表常只用规范码空间的一部分，
  // 未定义的码字路径在解码时若真被走到才由 decodeCanonical 抛错）。
  let left = 1;
  for (let len = 1; len <= MAX_CODE_LENGTH; len++) {
    left <<= 1;
    left -= counts[len]!;
    if (left < 0) throw new DecodeError("over-subscribed huffman code");
  }
  const offsets = new Int32Array(MAX_CODE_LENGTH + 2);
  for (let len = 1; len <= MAX_CODE_LENGTH; len++) {
    offsets[len + 1] = offsets[len]! + counts[len]!;
  }
  const symbols = new Int32Array(total);
  for (let s = 0; s < lengths.length; s++) {
    const l = lengths[s]!;
    if (l > 0) symbols[offsets[l]!++] = s;
  }
  return { counts, symbols };
}

/** puff 式逐位规范解码。 */
function decodeCanonical(br: LsbBitReader, code: CanonicalCode): number {
  let first = 0;
  let index = 0;
  let c = 0;
  for (let len = 1; len <= MAX_CODE_LENGTH; len++) {
    c = (c << 1) | br.bit();
    const count = code.counts[len]!;
    if (c - first < count) {
      const sym = code.symbols[index + (c - first)];
      if (sym === undefined) throw new DecodeError("huffman symbol oob");
      return sym;
    }
    index += count;
    first = (first + count) << 1;
  }
  throw new DecodeError("invalid huffman code");
}

/* ================================ JPEG（ITU-T T.81） ================================ */

const ZIGZAG: readonly number[] = [
  0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40,
  48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36,
  29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60,
  61, 54, 47, 55, 62, 63,
];

/** JPEG 熵数据比特读取：处理 0xFF00 字节填充，遇标记停住（不消费标记字节）。 */
class JpegBitReader {
  private pos: number;
  private bitBuf = 0;
  private bitCnt = 0;
  constructor(
    private readonly buf: Buffer,
    start: number,
  ) {
    this.pos = start;
  }
  get position(): number {
    return this.pos;
  }
  private nextByte(): number {
    if (this.pos >= this.buf.length) return -1;
    const b = this.buf[this.pos]!;
    if (b !== 0xff) {
      this.pos++;
      return b;
    }
    const b2 = this.pos + 1 < this.buf.length ? this.buf[this.pos + 1]! : -1;
    if (b2 === 0x00) {
      this.pos += 2;
      return 0xff;
    }
    return -1; // 前方是标记，停住
  }
  private bit(): number {
    if (this.bitCnt === 0) {
      const b = this.nextByte();
      this.bitBuf = b < 0 ? 0xff : b; // 熵数据尾部以 1 bit 填充
      this.bitCnt = 8;
    }
    this.bitCnt--;
    return (this.bitBuf >> this.bitCnt) & 1;
  }
  bits(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | this.bit();
    return v;
  }
  /** 重启对齐：丢弃当前字节残余 bit，并消费一个 RSTn 标记（找不到则向前小范围搜）。 */
  restart(): void {
    this.bitCnt = 0;
    if (
      this.pos + 1 < this.buf.length &&
      this.buf[this.pos] === 0xff &&
      (this.buf[this.pos + 1]! & 0xf8) === 0xd0
    ) {
      this.pos += 2;
      return;
    }
    for (let p = this.pos; p + 1 < this.buf.length && p < this.pos + 65536; p++) {
      if (this.buf[p] === 0xff && (this.buf[p + 1]! & 0xf8) === 0xd0) {
        this.pos = p + 2;
        return;
      }
    }
    throw new DecodeError("restart marker not found");
  }
}

interface JpegHuff {
  mincode: Int32Array;
  maxcode: Int32Array;
  valptr: Int32Array;
  symbols: Uint8Array;
}

function buildJpegHuff(counts: ArrayLike<number>, symbols: Uint8Array): JpegHuff {
  const mincode = new Int32Array(17);
  const maxcode = new Int32Array(17).fill(-1);
  const valptr = new Int32Array(17);
  let code = 0;
  let k = 0;
  for (let l = 1; l <= 16; l++) {
    const c = counts[l - 1]!;
    if (c > 0) {
      valptr[l] = k;
      mincode[l] = code;
      code += c;
      maxcode[l] = code - 1;
      k += c;
    }
    code <<= 1;
  }
  return { mincode, maxcode, valptr, symbols };
}

function decodeJpegSymbol(r: JpegBitReader, t: JpegHuff): number {
  let code = r.bits(1);
  let len = 1;
  while (len <= 16 && code > t.maxcode[len]!) {
    code = (code << 1) | r.bits(1);
    len++;
  }
  if (len > 16) throw new DecodeError("invalid jpeg huffman code");
  const idx = t.valptr[len]! + (code - t.mincode[len]!);
  const sym = t.symbols[idx];
  if (sym === undefined) throw new DecodeError("huffman symbol oob");
  return sym;
}

function jpegExtend(v: number, n: number): number {
  // T.81 F.12 EXTEND：n bit 幅度值转有符号差分
  return v < 1 << (n - 1) ? v + 1 - (1 << n) : v;
}

/* 可分离浮点 IDCT（T.81 A-3 定义式），cos 表预计算。 */
const COS = new Float64Array(8 * 8);
for (let u = 0; u < 8; u++) {
  for (let x = 0; x < 8; x++) {
    COS[u * 8 + x] = Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}
const CU = new Float64Array(8);
for (let u = 0; u < 8; u++) CU[u] = u === 0 ? Math.SQRT1_2 : 1;

function idctBlock(input: Float64Array, out: Float64Array): void {
  // input/output 均为自然行序 64 元；两遍一维变换，含 1/4 缩放
  const tmp = new Float64Array(64);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 8; x++) {
      let s = 0;
      for (let u = 0; u < 8; u++) s += CU[u]! * input[y * 8 + u]! * COS[u * 8 + x]!;
      tmp[y * 8 + x] = s;
    }
  }
  for (let x = 0; x < 8; x++) {
    for (let y = 0; y < 8; y++) {
      let s = 0;
      for (let v = 0; v < 8; v++) s += CU[v]! * tmp[v * 8 + x]! * COS[v * 8 + y]!;
      out[y * 8 + x] = 0.25 * s;
    }
  }
}

interface JpegComponent {
  id: number;
  h: number;
  v: number;
  tq: number;
  td: number;
  ta: number;
  width: number; // 分量平面宽（按采样比折算）
  height: number;
  blocksX: number;
  blocksY: number;
  /**
   * 渐进式 coef 存储步幅网格（MCU 取整后的块数）：交织扫描在流内含边缘
   * 填充哑块，须按此步幅落位；非交织扫描与渲染只遍历真实网格 blocksX/Y，
   * 索引仍按此步幅（libjpeg width_in_blocks 与 MCU 填充的双网格模型）。
   */
  pBlocksX: number;
  pBlocksY: number;
  plane: Uint8Array;
  dcPred: number;
  scanned: boolean;
  /** 渐进式专用：量化域系数累积（zigzag 序，每块 64 元）；顺序式为 null。 */
  coef: Int32Array | null;
  /** 渐进式专用：逐 zigzag 位置已精化到的最低 Al（初始 255=未触及）；全 0 才算解全。 */
  cov: Uint8Array | null;
}

function decodeJpegBlock(
  r: JpegBitReader,
  comp: JpegComponent,
  dcT: JpegHuff,
  acT: JpegHuff,
  qt: Uint16Array,
  bx: number,
  by: number,
): void {
  const coef = new Float64Array(64);
  const s = decodeJpegSymbol(r, dcT);
  let diff = 0;
  if (s > 0) {
    if (s > 15) throw new DecodeError("bad DC size");
    diff = jpegExtend(r.bits(s), s);
  }
  comp.dcPred += diff;
  coef[0] = comp.dcPred * qt[0]!;
  let k = 1;
  while (k < 64) {
    const rs = decodeJpegSymbol(r, acT);
    const run = rs >> 4;
    const size = rs & 15;
    if (size === 0) {
      if (run !== 15) break; // EOB
      k += 16; // ZRL
      continue;
    }
    if (size > 10) throw new DecodeError("bad AC size");
    k += run;
    if (k > 63) throw new DecodeError("AC coefficient oob");
    const nat = ZIGZAG[k]!;
    coef[nat] = jpegExtend(r.bits(size), size) * qt[nat]!;
    k++;
  }
  renderJpegBlock(comp, coef, bx, by);
}

/** 反量化后系数（自然序 64 元）→ IDCT → 写分量平面；顺序式与渐进式收尾共用。 */
function renderJpegBlock(comp: JpegComponent, coef: Float64Array, bx: number, by: number): void {
  const px = new Float64Array(64);
  idctBlock(coef, px);
  const inRange = bx < comp.blocksX && by < comp.blocksY;
  if (!inRange) return; // 边缘 MCU 的填充块：熵已消费，像素丢弃
  for (let y = 0; y < 8; y++) {
    const py = by * 8 + y;
    if (py >= comp.height) break;
    for (let x = 0; x < 8; x++) {
      const pxx = bx * 8 + x;
      if (pxx >= comp.width) break;
      comp.plane[py * comp.width + pxx] = clamp255(px[y * 8 + x]! + 128);
    }
  }
}

export function decodeJpeg(bytes: Buffer): DecodedImage | null {
  try {
    return decodeJpegInner(bytes);
  } catch {
    return null;
  }
}

function decodeJpegInner(bytes: Buffer): DecodedImage {
  if (bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    throw new DecodeError("not a jpeg (no SOI)");
  }
  const qtables = new Map<number, Uint16Array>();
  const dcTables = new Map<number, JpegHuff>();
  const acTables = new Map<number, JpegHuff>();
  let restartInterval = 0;
  let frame: {
    width: number;
    height: number;
    comps: JpegComponent[];
    progressive: boolean;
  } | null = null;

  let i = 2;
  const readSegmentLen = (p: number): number => {
    if (p + 4 > bytes.length) throw new DecodeError("truncated segment");
    return bytes.readUInt16BE(p + 2);
  };

  while (i + 1 < bytes.length) {
    if (bytes[i] !== 0xff) {
      // 段间填充/垃圾：向前找下一个 0xFF
      const nxt = bytes.indexOf(0xff, i);
      if (nxt < 0) break;
      i = nxt;
      continue;
    }
    let marker = bytes[i + 1]!;
    if (marker === 0xff) {
      i++;
      continue;
    }
    if (marker === 0x00) {
      i += 2;
      continue;
    }
    if (marker === 0xd9) break; // EOI
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue; // 独立标记无负载
    }
    const segLen = readSegmentLen(i);
    if (segLen < 2 || i + 2 + segLen > bytes.length) {
      throw new DecodeError("segment length oob");
    }
    const seg = i + 4; // 负载起点（跳过 FF M + 2 字节长度）
    const segEnd = Math.min(bytes.length, i + 2 + segLen);

    if (marker === 0xdb) {
      // DQT
      let p = seg;
      while (p < segEnd) {
        const pq = bytes[p]! >> 4;
        const tq = bytes[p]! & 15;
        p++;
        const table = new Uint16Array(64);
        if (pq === 0) {
          if (p + 64 > segEnd) throw new DecodeError("bad DQT");
          for (let k = 0; k < 64; k++) table[ZIGZAG[k]!] = bytes[p + k]!;
          p += 64;
        } else if (pq === 1) {
          if (p + 128 > segEnd) throw new DecodeError("bad DQT16");
          for (let k = 0; k < 64; k++) {
            table[ZIGZAG[k]!] = bytes.readUInt16BE(p + k * 2);
          }
          p += 128;
        } else {
          throw new DecodeError("bad DQT precision");
        }
        qtables.set(tq, table);
      }
    } else if (marker === 0xc4) {
      // DHT
      let p = seg;
      while (p < segEnd) {
        const tc = bytes[p]! >> 4;
        const th = bytes[p]! & 15;
        p++;
        if (p + 16 > segEnd) throw new DecodeError("bad DHT");
        const counts = bytes.subarray(p, p + 16);
        p += 16;
        let total = 0;
        for (const c of counts) total += c;
        if (p + total > segEnd) throw new DecodeError("bad DHT symbols");
        const symbols = new Uint8Array(bytes.subarray(p, p + total));
        p += total;
        const table = buildJpegHuff(counts, symbols);
        if (tc === 0) dcTables.set(th, table);
        else if (tc === 1) acTables.set(th, table);
        else throw new DecodeError("bad DHT class");
      }
    } else if (marker === 0xdd) {
      // DRI
      if (seg + 2 > segEnd) throw new DecodeError("bad DRI");
      restartInterval = bytes.readUInt16BE(seg);
    } else if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      // SOF 家族：SOF0/SOF1 顺序式 + SOF2 渐进式（D-02）；其余明确拒绝
      if (marker !== 0xc0 && marker !== 0xc1 && marker !== 0xc2) {
        throw new DecodeError(
          `unsupported SOF marker 0x${marker.toString(16)}`,
          "jpeg-unsupported-sof",
        );
      }
      if (frame) throw new DecodeError("duplicate SOF");
      const precision = bytes[seg]!;
      if (precision !== 8) {
        throw new DecodeError("only 8-bit jpeg supported", "jpeg-unsupported-precision");
      }
      const height = bytes.readUInt16BE(seg + 1);
      const width = bytes.readUInt16BE(seg + 3);
      checkDims(width, height);
      const nComp = bytes[seg + 5]!;
      if (nComp !== 1 && nComp !== 3) {
        throw new DecodeError(
          `unsupported component count ${nComp}`,
          "jpeg-unsupported-components",
        );
      }
      const comps: JpegComponent[] = [];
      let hMax = 1;
      let vMax = 1;
      for (let c = 0; c < nComp; c++) {
        const p = seg + 6 + c * 3;
        if (p + 3 > segEnd) throw new DecodeError("bad SOF component");
        const id = bytes[p]!;
        const h = bytes[p + 1]! >> 4;
        const v = bytes[p + 1]! & 15;
        const tq = bytes[p + 2]!;
        if (h < 1 || h > 4 || v < 1 || v > 4) {
          throw new DecodeError("bad sampling factor");
        }
        hMax = Math.max(hMax, h);
        vMax = Math.max(vMax, v);
        comps.push({
          id,
          h,
          v,
          tq,
          td: 0,
          ta: 0,
          width: 0,
          height: 0,
          blocksX: 0,
          blocksY: 0,
          pBlocksX: 0,
          pBlocksY: 0,
          plane: new Uint8Array(0),
          dcPred: 0,
          scanned: false,
          coef: null,
          cov: null,
        });
      }
      const progressive = marker === 0xc2;
      const mcusX = Math.ceil(width / (8 * hMax));
      const mcusY = Math.ceil(height / (8 * vMax));
      for (const comp of comps) {
        comp.width = Math.ceil((width * comp.h) / hMax);
        comp.height = Math.ceil((height * comp.v) / vMax);
        comp.blocksX = Math.ceil(comp.width / 8);
        comp.blocksY = Math.ceil(comp.height / 8);
        comp.pBlocksX = mcusX * comp.h;
        comp.pBlocksY = mcusY * comp.v;
        comp.plane = new Uint8Array(comp.width * comp.height);
        if (progressive) {
          comp.coef = new Int32Array(comp.pBlocksX * comp.pBlocksY * 64);
          comp.cov = new Uint8Array(64).fill(255);
        }
      }
      frame = { width, height, comps, progressive };
    } else if (marker === 0xda) {
      // SOS
      if (!frame) throw new DecodeError("SOS before SOF");
      const ns = bytes[seg]!;
      if (ns < 1 || ns > 4) throw new DecodeError("bad SOS component count");
      if (seg + 1 + ns * 2 + 3 > segEnd) throw new DecodeError("truncated SOS header");
      const scanComps: JpegComponent[] = [];
      for (let c = 0; c < ns; c++) {
        const p = seg + 1 + c * 2;
        if (p + 2 > segEnd) throw new DecodeError("bad SOS");
        const id = bytes[p]!;
        const comp = frame.comps.find((cc) => cc.id === id) ??
          frame.comps[scanComps.length];
        if (!comp) throw new DecodeError("SOS component not in SOF");
        comp.td = bytes[p + 1]! >> 4;
        comp.ta = bytes[p + 1]! & 15;
        scanComps.push(comp);
      }
      const dataStart = seg + 1 + ns * 2 + 3; // Ss/Se/AhAl 在 dataStart 前 3 字节
      const reader = new JpegBitReader(bytes, dataStart);
      if (frame.progressive) {
        decodeJpegProgressiveScan(reader, frame, scanComps, dcTables, acTables, restartInterval, {
          ss: bytes[dataStart - 3]!,
          se: bytes[dataStart - 2]!,
          ah: bytes[dataStart - 1]! >> 4,
          al: bytes[dataStart - 1]! & 15,
        });
      } else {
        decodeJpegScan(reader, frame, scanComps, dcTables, acTables, qtables, restartInterval);
      }
      if (reader.position >= bytes.length) {
        // 熵数据一路读到缓冲末尾且其后无任何标记 → 文件被截断，拒绝出图
        throw new DecodeError("truncated scan data");
      }
      i = reader.position;
      continue;
    }
    // 其余段（APPn/COM/DNL 等）整段跳过
    i += 2 + segLen;
  }

  if (!frame) throw new DecodeError("no SOF found");
  for (const comp of frame.comps) {
    if (!comp.scanned) throw new DecodeError("component not scanned");
  }
  if (frame.progressive) finalizeProgressive(frame, qtables);
  return composeJpeg(frame);
}

function decodeJpegScan(
  reader: JpegBitReader,
  frame: { width: number; height: number; comps: JpegComponent[] },
  scanComps: JpegComponent[],
  dcTables: Map<number, JpegHuff>,
  acTables: Map<number, JpegHuff>,
  qtables: Map<number, Uint16Array>,
  restartInterval: number,
): void {
  for (const comp of frame.comps) comp.dcPred = 0;
  for (const comp of scanComps) comp.scanned = true;
  const getTables = (comp: JpegComponent) => {
    const dcT = dcTables.get(comp.td);
    const acT = acTables.get(comp.ta);
    const qt = qtables.get(comp.tq);
    if (!dcT || !acT || !qt) throw new DecodeError("missing table for scan");
    return { dcT, acT, qt };
  };
  let sinceRestart = 0;
  const maybeRestart = (totalUnits: number, idx: number) => {
    if (restartInterval > 0 && idx > 0 && idx % restartInterval === 0 && idx < totalUnits) {
      reader.restart();
      for (const comp of frame.comps) comp.dcPred = 0;
      sinceRestart = 0;
    }
    sinceRestart++;
  };

  if (scanComps.length === 1) {
    const comp = scanComps[0]!;
    const { dcT, acT, qt } = getTables(comp);
    const total = comp.blocksX * comp.blocksY;
    let idx = 0;
    for (let by = 0; by < comp.blocksY; by++) {
      for (let bx = 0; bx < comp.blocksX; bx++) {
        maybeRestart(total, idx);
        decodeJpegBlock(reader, comp, dcT, acT, qt, bx, by);
        idx++;
      }
    }
    return;
  }
  // 交织扫描：MCU = 各分量 H×V 块组
  const hMax = Math.max(...frame.comps.map((c) => c.h));
  const vMax = Math.max(...frame.comps.map((c) => c.v));
  const mcusX = Math.ceil(frame.width / (8 * hMax));
  const mcusY = Math.ceil(frame.height / (8 * vMax));
  const total = mcusX * mcusY;
  let idx = 0;
  for (let my = 0; my < mcusY; my++) {
    for (let mx = 0; mx < mcusX; mx++) {
      maybeRestart(total, idx);
      for (const comp of scanComps) {
        const { dcT, acT, qt } = getTables(comp);
        for (let v = 0; v < comp.v; v++) {
          for (let h = 0; h < comp.h; h++) {
            decodeJpegBlock(reader, comp, dcT, acT, qt, mx * comp.h + h, my * comp.v + v);
          }
        }
      }
      idx++;
    }
  }
}

/* ================= JPEG 渐进式（SOF2，T.81 Annex G；五官批 D-02） =================
 * 模型：系数先累积在量化域（comp.coef，zigzag 序），全部扫描读完后
 * 统一反量化＋IDCT 渲染（finalizeProgressive）。逐次逼近的位语义按
 * libjpeg（jdphuff.c）实证口径，DC 与 AC 不同，切勿混用：
 *   - DC 初扫：差分在「算术右移 Al 位」域内累加（负值地板移位），
 *     存 累加值<<Al；DC 精化送达的是 DC 补码值的第 Al 位，按位或入。
 *   - AC 初扫：值按符号-幅度送达（存 有符号值<<Al）；size=0 且
 *     run<15 是 EOBRUN（本块起共 2^run+附加位 个块在本带全零），
 *     不是顺序式的那种单块 EOB——曾误用顺序语义致全体错位。
 *   - AC 精化：单一跳零循环（非零系数永远越过并收校正位、run 只数
 *     零）；校正为符号-幅度式：校正位为 1 且该位未置位时按系数自身
 *     符号增减 (1<<Al)；新系数的符号位紧随 RS 读取。
 * 块网格双模型：非交织扫描只含分量真实网格的块；交织（DC）扫描在
 * 流内含 MCU 边缘填充哑块，coef 按 pBlocksX 步幅落位、渲染只走真实
 * 网格。此口径经 PIL/libjpeg 夹具（4:4:4/4:2:2/4:2:0/灰度、整除与
 * 非整除尺寸）逐系数对验全等（见五官批报告）。
 * DC 扫描的交织结构与顺序式 MCU 完全一致（每 MCU 含 H×V 块/分量、
 * 只编 DC）——经夹具符号序实验定案（2026-12-01）。
 * 完整性：comp.cov 记录逐 zigzag 位置已精化到的最低 Al，全 0 才出图，
 * 缺扫/半截文件响亮失败回 null，不出半张图。
 */

interface ProgParams {
  ss: number;
  se: number;
  ah: number;
  al: number;
}

function decodeJpegProgressiveScan(
  reader: JpegBitReader,
  frame: { width: number; height: number; comps: JpegComponent[] },
  scanComps: JpegComponent[],
  dcTables: Map<number, JpegHuff>,
  acTables: Map<number, JpegHuff>,
  restartInterval: number,
  p: ProgParams,
): void {
  for (const comp of scanComps) comp.scanned = true;
  if (p.ss === 0) {
    progDcScan(reader, frame, scanComps, dcTables, restartInterval, p);
    for (const comp of scanComps) {
      if (comp.cov) comp.cov[0] = Math.min(comp.cov[0]!, p.al);
    }
    return;
  }
  if (scanComps.length !== 1) {
    throw new DecodeError("progressive AC scan must be single-component");
  }
  const comp = scanComps[0]!;
  const acT = acTables.get(comp.ta);
  if (!acT) throw new DecodeError("missing AC table for progressive scan");
  progAcScan(reader, comp, acT, restartInterval, p);
  if (comp.cov) {
    for (let k = p.ss; k <= p.se && k < 64; k++) {
      comp.cov[k] = Math.min(comp.cov[k]!, p.al);
    }
  }
}

function progDcScan(
  reader: JpegBitReader,
  frame: { width: number; height: number; comps: JpegComponent[] },
  scanComps: JpegComponent[],
  dcTables: Map<number, JpegHuff>,
  restartInterval: number,
  p: ProgParams,
): void {
  for (const comp of frame.comps) comp.dcPred = 0;
  const first = p.ah === 0;
  const dcOf = (comp: JpegComponent): JpegHuff => {
    const t = dcTables.get(comp.td);
    if (!t) throw new DecodeError("missing DC table for progressive scan");
    return t;
  };
  const one = (comp: JpegComponent, bx: number, by: number) => {
    if (!comp.coef) throw new DecodeError("progressive coef buffer missing");
    const base = (by * comp.pBlocksX + bx) * 64;
    if (first) {
      const s = decodeJpegSymbol(reader, dcOf(comp));
      let diff = 0;
      if (s > 0) {
        if (s > 15) throw new DecodeError("bad DC size");
        diff = jpegExtend(reader.bits(s), s);
      }
      comp.dcPred += diff;
      comp.coef[base] = comp.dcPred << p.al;
    } else if (reader.bits(1) === 1) {
      // DC 精化（与 libjpeg decode_mcu_DC_refine 对位）：送达的是 DC 补码
      // 值的第 Al 位，解码按位或入——注意这与 AC 精化的符号-幅度校正不同，
      // 负 DC 存值（如 -100）靠 |= 1 得 -99，按符号增幅会错成 -101。
      comp.coef[base] = comp.coef[base]! | (1 << p.al);
    }
  };
  if (scanComps.length === 1) {
    const comp = scanComps[0]!;
    const total = comp.blocksX * comp.blocksY;
    let idx = 0;
    for (let by = 0; by < comp.blocksY; by++) {
      for (let bx = 0; bx < comp.blocksX; bx++) {
        if (restartInterval > 0 && idx > 0 && idx % restartInterval === 0 && idx < total) {
          reader.restart();
          comp.dcPred = 0;
        }
        one(comp, bx, by);
        idx++;
      }
    }
    return;
  }
  // 交织：与顺序式同一 MCU 结构（H×V 块/分量），每块只解 DC
  const hMax = Math.max(...frame.comps.map((c) => c.h));
  const vMax = Math.max(...frame.comps.map((c) => c.v));
  const mcusX = Math.ceil(frame.width / (8 * hMax));
  const mcusY = Math.ceil(frame.height / (8 * vMax));
  const total = mcusX * mcusY;
  let idx = 0;
  for (let my = 0; my < mcusY; my++) {
    for (let mx = 0; mx < mcusX; mx++) {
      if (restartInterval > 0 && idx > 0 && idx % restartInterval === 0 && idx < total) {
        reader.restart();
        for (const comp of frame.comps) comp.dcPred = 0;
      }
      for (const comp of scanComps) {
        for (let v = 0; v < comp.v; v++) {
          for (let h = 0; h < comp.h; h++) {
            one(comp, mx * comp.h + h, my * comp.v + v);
          }
        }
      }
      idx++;
    }
  }
}

function progAcScan(
  reader: JpegBitReader,
  comp: JpegComponent,
  acT: JpegHuff,
  restartInterval: number,
  p: ProgParams,
): void {
  const coef = comp.coef;
  if (!coef) throw new DecodeError("progressive coef buffer missing");
  const { ss, se, ah, al } = p;
  const total = comp.blocksX * comp.blocksY;
  let eobrun = 0;
  let idx = 0;
  for (let by = 0; by < comp.blocksY; by++) {
    for (let bx = 0; bx < comp.blocksX; bx++) {
      if (restartInterval > 0 && idx > 0 && idx % restartInterval === 0 && idx < total) {
        reader.restart();
        eobrun = 0;
      }
      const base = (by * comp.pBlocksX + bx) * 64;
      if (ah === 0) {
        // AC 初扫（T.81 G.1.2.1）：带内 run/size 解码，值存 <<Al；
        // size=0 且 run<15 是 EOBRUN（与精化同语义）：本块与后续共
        // 2^run+附加位 个块在本带全部为零，后续块不再消费任何比特。
        if (eobrun > 0) {
          eobrun--;
        } else {
          let k = ss;
          while (k <= se) {
            const rs = decodeJpegSymbol(reader, acT);
            const run = rs >> 4;
            const size = rs & 15;
            if (size === 0) {
              if (run !== 15) {
                eobrun = 1 << run;
                if (run > 0) eobrun += reader.bits(run);
                eobrun--;
                break;
              }
              k += 16; // ZRL
              continue;
            }
            if (size > 10) throw new DecodeError("bad AC size");
            k += run;
            if (k > se || k > 63) throw new DecodeError("AC coefficient oob");
            coef[base + k] = jpegExtend(reader.bits(size), size) << al;
            k++;
          }
        }
      } else {
        // AC 精化（T.81 G.1.2.2，结构与 libjpeg decode_mcu_AC_refine 逐行对位）：
        // 单一跳零循环——非零系数永远被越过并收校正位，run 只数零，落在第
        // (run+1) 个零位放新系数；符号位紧随 RS 读取；校正为 Model A：
        // 校正位为 1 且该位尚未置位时，按系数自身符号增减 p1=(1<<Al)。
        const p1 = 1 << al;
        const correct = (i: number): void => {
          const v = coef[base + i]!;
          if (reader.bits(1) === 1 && (v & p1) === 0) {
            coef[base + i] = v >= 0 ? v + p1 : v - p1;
          }
        };
        let k = ss;
        if (eobrun === 0) {
          let inEob = false;
          while (!inEob && k <= se) {
            const rs = decodeJpegSymbol(reader, acT);
            const run = rs >> 4;
            const size = rs & 15;
            if (size === 0 && run !== 15) {
              // EOBRUN 起始：本块余段与后续块由下方 EOB 段处理
              eobrun = 1 << run;
              if (run > 0) eobrun += reader.bits(run);
              inEob = true;
              break;
            }
            let newVal = 0;
            if (size !== 0) {
              if (size !== 1) throw new DecodeError("bad AC refinement symbol");
              newVal = reader.bits(1) === 1 ? p1 : -p1;
            }
            // 跳零（含 ZRL：size=0 时只跳不放）
            let r = run;
            for (;;) {
              if (k > se) {
                if (size !== 0) throw new DecodeError("AC refinement run oob");
                break;
              }
              if (coef[base + k] !== 0) {
                correct(k);
              } else if (--r < 0) {
                break;
              }
              k++;
            }
            if (size !== 0) {
              if (k > se || coef[base + k] !== 0) {
                throw new DecodeError("AC refinement placement oob");
              }
              coef[base + k] = newVal;
            }
            k++;
          }
        }
        if (eobrun > 0) {
          // EOBRUN 覆盖（进入时已覆盖或本块中途起始）：带内非零系数收校正位
          eobrun--;
          for (; k <= se; k++) {
            if (coef[base + k] !== 0) correct(k);
          }
        }
      }
      idx++;
    }
  }
}

/** 渐进式收尾：完整性校验（逐位置 Al 全 0）→ 逐块反量化＋IDCT 渲染。 */
function finalizeProgressive(
  frame: { comps: JpegComponent[] },
  qtables: Map<number, Uint16Array>,
): void {
  for (const comp of frame.comps) {
    if (!comp.coef || !comp.cov) throw new DecodeError("progressive buffers missing");
    for (let k = 0; k < 64; k++) {
      if (comp.cov[k] !== 0) {
        throw new DecodeError(
          "progressive scan set incomplete",
          "jpeg-progressive-incomplete",
        );
      }
    }
    const qt = qtables.get(comp.tq);
    if (!qt) throw new DecodeError("missing quant table");
    const coefF = new Float64Array(64);
    for (let by = 0; by < comp.blocksY; by++) {
      for (let bx = 0; bx < comp.blocksX; bx++) {
        const base = (by * comp.pBlocksX + bx) * 64;
        for (let k = 0; k < 64; k++) {
          const nat = ZIGZAG[k]!;
          coefF[nat] = comp.coef[base + k]! * qt[nat]!;
        }
        renderJpegBlock(comp, coefF, bx, by);
      }
    }
  }
}

/** 分量平面双线性采样到全分辨率后做 YCbCr→RGB（灰度则直通）。 */
function samplePlane(comp: JpegComponent, imgW: number, imgH: number, x: number, y: number): number {
  if (comp.width === imgW && comp.height === imgH) {
    return comp.plane[y * comp.width + x]!;
  }
  const sx = ((x + 0.5) * comp.width) / imgW - 0.5;
  const sy = ((y + 0.5) * comp.height) / imgH - 0.5;
  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const fx = sx - x0;
  const fy = sy - y0;
  const cx0 = Math.min(comp.width - 1, Math.max(0, x0));
  const cx1 = Math.min(comp.width - 1, Math.max(0, x0 + 1));
  const cy0 = Math.min(comp.height - 1, Math.max(0, y0));
  const cy1 = Math.min(comp.height - 1, Math.max(0, y0 + 1));
  const p00 = comp.plane[cy0 * comp.width + cx0]!;
  const p10 = comp.plane[cy0 * comp.width + cx1]!;
  const p01 = comp.plane[cy1 * comp.width + cx0]!;
  const p11 = comp.plane[cy1 * comp.width + cx1]!;
  const top = p00 + (p10 - p00) * fx;
  const bot = p01 + (p11 - p01) * fx;
  return top + (bot - top) * fy;
}

function composeJpeg(frame: {
  width: number;
  height: number;
  comps: JpegComponent[];
}): DecodedImage {
  const { width, height, comps } = frame;
  const rgba = Buffer.alloc(width * height * 4);
  if (comps.length === 1) {
    const g = comps[0]!;
    for (let p = 0; p < width * height; p++) {
      const v = g.plane[p]!;
      rgba[p * 4] = v;
      rgba[p * 4 + 1] = v;
      rgba[p * 4 + 2] = v;
      rgba[p * 4 + 3] = 255;
    }
    return { width, height, rgba };
  }
  const [cy, cb, cr] = comps as [JpegComponent, JpegComponent, JpegComponent];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const yv = samplePlane(cy, width, height, x, y);
      const cbv = samplePlane(cb, width, height, x, y) - 128;
      const crv = samplePlane(cr, width, height, x, y) - 128;
      rgba[o] = clamp255(yv + 1.402 * crv);
      rgba[o + 1] = clamp255(yv - 0.34414 * cbv - 0.71414 * crv);
      rgba[o + 2] = clamp255(yv + 1.772 * cbv);
      rgba[o + 3] = 255;
    }
  }
  return { width, height, rgba };
}

/* ================================ GIF（GIF89a / 87a） ================================ */

/** LZW 解码：字典以 prefix/suffix 链表示，输出恰好 expected 个索引，超界/坏码抛错。 */
function gifLzwDecode(data: Buffer, minCodeSize: number, expected: number): Uint8Array {
  if (minCodeSize < 2 || minCodeSize > 8) throw new DecodeError("bad lzw min code size");
  const clear = 1 << minCodeSize;
  const eoi = clear + 1;
  const prefix = new Int32Array(4096).fill(-1);
  const suffix = new Uint8Array(4096);
  const out = new Uint8Array(expected);
  let outLen = 0;
  const stack = new Uint8Array(4096 + 1);
  const br = new LsbBitReader(data);

  let width = minCodeSize + 1;
  let next = eoi + 1;
  let prev = -1;
  let prevFirst = 0;

  const firstCharOf = (code: number): number => {
    let c = code;
    while (prefix[c]! >= 0) c = prefix[c]!;
    return suffix[c]!;
  };
  const emitString = (code: number): number => {
    // 沿链收集（逆序），再正序写出；返回该串首字符
    let sp = 0;
    let c = code;
    while (c >= 0) {
      stack[sp++] = suffix[c]!;
      c = prefix[c]!;
    }
    const first = stack[sp - 1]!;
    while (sp > 0) {
      if (outLen >= expected) throw new DecodeError("gif lzw overflow");
      out[outLen++] = stack[--sp]!;
    }
    return first;
  };
  const resetDict = () => {
    width = minCodeSize + 1;
    next = eoi + 1;
    prev = -1;
    for (let s = 0; s < clear; s++) {
      prefix[s] = -1;
      suffix[s] = s;
    }
  };
  resetDict();

  for (;;) {
    let code: number;
    try {
      code = br.bits(width);
    } catch {
      break; // 数据耗尽：以下按 outLen 是否达标裁决
    }
    if (code === clear) {
      resetDict();
      continue;
    }
    if (code === eoi) break;
    if (prev < 0) {
      if (code >= clear) throw new DecodeError("gif lzw first code not literal");
      prevFirst = emitString(code);
      prev = code;
      continue;
    }
    let entryFirst: number;
    if (code < next) {
      entryFirst = emitString(code);
    } else if (code === next) {
      entryFirst = prevFirst;
      emitString(prev);
      if (outLen >= expected) throw new DecodeError("gif lzw overflow");
      out[outLen++] = entryFirst;
    } else {
      throw new DecodeError("gif lzw code beyond dictionary");
    }
    if (next < 4096) {
      prefix[next] = prev;
      suffix[next] = entryFirst;
      next++;
      if (next === (1 << width) && width < 12) width++;
    }
    prev = code;
    // 下一轮的 prevFirst = 本轮所输出串的首字符（字典项已添加，沿链现算）
    prevFirst = firstCharOf(prev);
  }
  if (outLen !== expected) {
    throw new DecodeError(`gif lzw length mismatch ${outLen} != ${expected}`);
  }
  return out;
}

export function decodeGif(bytes: Buffer): DecodedImage | null {
  try {
    return decodeGifInner(bytes);
  } catch {
    return null;
  }
}

function readSubBlocks(bytes: Buffer, start: number): { data: Buffer; end: number } {
  const chunks: Buffer[] = [];
  let p = start;
  for (;;) {
    if (p >= bytes.length) throw new DecodeError("sub-block eof");
    const n = bytes[p]!;
    p++;
    if (n === 0) break;
    if (p + n > bytes.length) throw new DecodeError("sub-block truncated");
    chunks.push(bytes.subarray(p, p + n));
    p += n;
  }
  return { data: Buffer.concat(chunks), end: p };
}

function decodeGifInner(bytes: Buffer): DecodedImage {
  if (bytes.length < 13) throw new DecodeError("gif too short");
  const sig = bytes.toString("latin1", 0, 6);
  if (sig !== "GIF87a" && sig !== "GIF89a") throw new DecodeError("not a gif");
  const width = bytes.readUInt16LE(6);
  const height = bytes.readUInt16LE(8);
  checkDims(width, height);
  const packed = bytes[10]!;
  const bgIndex = bytes[11]!;
  const hasGct = (packed & 0x80) !== 0;
  const gctSize = hasGct ? 3 * (1 << ((packed & 0x07) + 1)) : 0;
  let p = 13;
  if (p + gctSize > bytes.length) throw new DecodeError("gct truncated");
  const gct = hasGct ? bytes.subarray(p, p + gctSize) : null;
  p += gctSize;

  // 画布：背景色不透明填充（口径见文件头）
  const rgba = Buffer.alloc(width * height * 4);
  let bgR = 0;
  let bgG = 0;
  let bgB = 0;
  if (gct && bgIndex * 3 + 2 < gct.length) {
    bgR = gct[bgIndex * 3]!;
    bgG = gct[bgIndex * 3 + 1]!;
    bgB = gct[bgIndex * 3 + 2]!;
  }
  for (let o = 0; o < rgba.length; o += 4) {
    rgba[o] = bgR;
    rgba[o + 1] = bgG;
    rgba[o + 2] = bgB;
    rgba[o + 3] = 255;
  }

  let transparentIndex = -1;
  for (;;) {
    if (p >= bytes.length) throw new DecodeError("gif eof before first frame");
    const introducer = bytes[p]!;
    if (introducer === 0x3b) throw new DecodeError("gif has no frame");
    if (introducer === 0x21) {
      // 扩展块
      const label = bytes[p + 1];
      if (label === undefined) throw new DecodeError("bad extension");
      if (label === 0xf9) {
        // GCE：块大小 4 + 终止符
        const blockSize = bytes[p + 2];
        if (blockSize === undefined || p + 3 + blockSize >= bytes.length) {
          throw new DecodeError("bad GCE");
        }
        const gcePacked = bytes[p + 3]!;
        if ((gcePacked & 0x01) !== 0) {
          transparentIndex = bytes[p + 6]!;
        } else {
          transparentIndex = -1;
        }
        p += 3 + blockSize + 1;
      } else {
        const { end } = readSubBlocks(bytes, p + 2);
        p = end;
      }
      continue;
    }
    if (introducer !== 0x2c) throw new DecodeError("unknown gif block");
    // 图像描述符
    if (p + 10 > bytes.length) throw new DecodeError("bad image descriptor");
    const left = bytes.readUInt16LE(p + 1);
    const top = bytes.readUInt16LE(p + 3);
    const fw = bytes.readUInt16LE(p + 5);
    const fh = bytes.readUInt16LE(p + 7);
    const ipacked = bytes[p + 9]!;
    if (fw <= 0 || fh <= 0 || fw * fh > MAX_PIXELS) {
      throw new DecodeError("bad frame size");
    }
    let q = p + 10;
    let palette: Buffer | Uint8Array | null = gct;
    if ((ipacked & 0x80) !== 0) {
      const lctSize = 3 * (1 << ((ipacked & 0x07) + 1));
      if (q + lctSize > bytes.length) throw new DecodeError("lct truncated");
      palette = bytes.subarray(q, q + lctSize);
      q += lctSize;
    }
    if (!palette) throw new DecodeError("frame without palette");
    const interlaced = (ipacked & 0x40) !== 0;
    const minCodeSize = bytes[q];
    if (minCodeSize === undefined) throw new DecodeError("missing lzw code size");
    q++;
    const { data } = readSubBlocks(bytes, q);
    const indices = gifLzwDecode(data, minCodeSize, fw * fh);
    // 行序映射（隔行重排）
    const rowOf = new Int32Array(fh);
    if (interlaced) {
      let r = 0;
      const passes: Array<[number, number]> = [
        [0, 8],
        [4, 8],
        [2, 4],
        [1, 2],
      ];
      for (const [startRow, step] of passes) {
        for (let y = startRow; y < fh; y += step) rowOf[r++] = y;
      }
    } else {
      for (let y = 0; y < fh; y++) rowOf[y] = y;
    }
    for (let sy = 0; sy < fh; sy++) {
      const dy = top + rowOf[sy]!;
      if (dy >= height) continue;
      for (let sx = 0; sx < fw; sx++) {
        const dx = left + sx;
        if (dx >= width) continue;
        const idx = indices[sy * fw + sx]!;
        const po = idx * 3;
        if (po + 2 >= palette.length) throw new DecodeError("palette index oob");
        const o = (dy * width + dx) * 4;
        rgba[o] = palette[po]!;
        rgba[o + 1] = palette[po + 1]!;
        rgba[o + 2] = palette[po + 2]!;
        // 真 alpha（D-06）：透明索引像素 RGB 照调色板出、alpha=0
        // （与 PIL 参考解码逐值一致）；其余像素 alpha=255。
        rgba[o + 3] = idx === transparentIndex ? 0 : 255;
      }
    }
    return { width, height, rgba };
  }
}

/* ============================ WebP 无损 VP8L ============================ */

const VP8L_NUM_LEN = 24;
/**
 * 长度/距离前缀值（规范 §5.6 的 GetCopyLength/GetCopyDistance 同式）：
 * sym<4 → sym+1；否则 extra=(sym-2)>>1 位扩展。
 * 注：旧实现的长度偏移表前四项（2,3,4,5）与规范公式（1,2,3,4）不符，
 * 且距离按 (dx,dy) 二维解释——两者都是二期「大尺寸高熵流」失败的
 * 熵层根因（小夹具只用到长拷贝与距离码 ≤3，两解释恰好重合才未暴露）。
 * 2026-12-01 按规范公式与 libwebp 参考实现（vp8l_dec.c）对位重写。
 */
function vp8lPrefixValue(br: LsbBitReader, sym: number): number {
  if (sym < 4) return sym + 1;
  const extra = (sym - 2) >> 1;
  return ((2 + (sym & 1)) << extra) + br.bits(extra) + 1;
}
/**
 * plane 码 → 线性距离的规范映射表（120 项，RFC 9649 距离映射表）：
 * byte 高半字节＝行偏移、低半字节编码列偏移（8 - (b & 0xf)）。
 * plane 码 >120 时距离＝plane 码 - 120（直接线性距离）。
 */
const VP8L_CODE_TO_PLANE: readonly number[] = [
  0x18, 0x07, 0x17, 0x19, 0x28, 0x06, 0x27, 0x29, 0x16, 0x1a, 0x26, 0x2a,
  0x38, 0x05, 0x37, 0x39, 0x15, 0x1b, 0x36, 0x3a, 0x25, 0x2b, 0x48, 0x04,
  0x47, 0x49, 0x14, 0x1c, 0x35, 0x3b, 0x46, 0x4a, 0x24, 0x2c, 0x58, 0x45,
  0x4b, 0x34, 0x3c, 0x03, 0x57, 0x59, 0x13, 0x1d, 0x56, 0x5a, 0x23, 0x2d,
  0x44, 0x4c, 0x55, 0x5b, 0x33, 0x3d, 0x68, 0x02, 0x67, 0x69, 0x12, 0x1e,
  0x66, 0x6a, 0x22, 0x2e, 0x54, 0x5c, 0x43, 0x4d, 0x65, 0x6b, 0x32, 0x3e,
  0x78, 0x01, 0x77, 0x79, 0x53, 0x5d, 0x11, 0x1f, 0x64, 0x6c, 0x42, 0x4e,
  0x76, 0x7a, 0x21, 0x2f, 0x75, 0x7b, 0x31, 0x3f, 0x63, 0x6d, 0x52, 0x5e,
  0x00, 0x74, 0x7c, 0x41, 0x4f, 0x10, 0x20, 0x62, 0x6e, 0x30, 0x73, 0x7d,
  0x51, 0x5f, 0x40, 0x72, 0x7e, 0x61, 0x6f, 0x50, 0x71, 0x7f, 0x60, 0x70,
];

function vp8lPlaneDistance(br: LsbBitReader, distSymbol: number, width: number): number {
  const planeCode = vp8lPrefixValue(br, distSymbol);
  if (planeCode > VP8L_CODE_TO_PLANE.length) return planeCode - VP8L_CODE_TO_PLANE.length;
  const code = VP8L_CODE_TO_PLANE[planeCode - 1]!;
  const dist = (code >> 4) * width + (8 - (code & 0xf));
  return dist >= 1 ? dist : 1; // 极小宽度时可算出 <1，规范口径钳到 1
}

interface Vp8lHuff {
  code: CanonicalCode;
  single: boolean;
  singleSymbol: number;
}

function vp8lDec(br: LsbBitReader, h: Vp8lHuff): number {
  if (h.single) return h.singleSymbol; // 单符号码解码不消费比特
  return decodeCanonical(br, h.code);
}

/** 读一个字母表的码长数组（简单码 / 完整码两式）。 */
function vp8lReadCodeLengths(br: LsbBitReader, alphabetSize: number): Uint8Array {
  const lengths = new Uint8Array(alphabetSize);
  if (br.bits(1) === 1) {
    // 简单码：1~2 个符号、码长恒 1
    const num = br.bits(1) + 1;
    const s0 = br.bits(1) === 1 ? br.bits(8) : br.bits(1);
    if (s0 >= alphabetSize) throw new DecodeError("vp8l simple symbol oob");
    lengths[s0] = 1;
    if (num === 2) {
      const s1 = br.bits(8);
      if (s1 >= alphabetSize) throw new DecodeError("vp8l simple symbol oob");
      lengths[s1] = 1;
    }
    return lengths;
  }
  const numCl = br.bits(4) + 4;
  const clLengths = new Uint8Array(19);
  for (let i = 0; i < numCl; i++) clLengths[KORDER[i]!] = br.bits(3);
  const clSingle = { value: false, symbol: 0 };
  const clCode = buildCanonical(clLengths, clSingle);
  const clHuff: Vp8lHuff = {
    code: clCode,
    single: clSingle.value,
    singleSymbol: clSingle.symbol,
  };
  // 「use length」截断位（规范 ReadHuffmanCodeLengths 口径）：置位则
  // 3 位给出 length_nbits=2+2*v，再读 length_nbits 位得 max_symbol=
  // 2+v——本码最多消费 max_symbol 个码长符号，其余长度隐含 0。
  // 旧实现误当保留位丢弃：小夹具该位恰为 0 才未暴露，编码器用截断
  // 优化时（大图常见）必然错位（二期大图失败的又一熵层根因）。
  let symbolBudget = alphabetSize;
  if (br.bits(1) === 1) {
    const lengthNbits = 2 + 2 * br.bits(3);
    symbolBudget = 2 + br.bits(lengthNbits);
    if (symbolBudget > alphabetSize) {
      throw new DecodeError("vp8l cl max symbol oob");
    }
  }
  let prev = 8;
  let n = 0;
  while (n < alphabetSize) {
    if (symbolBudget-- === 0) break;
    const sym = vp8lDec(br, clHuff);
    if (sym < 16) {
      lengths[n++] = sym;
      if (sym !== 0) prev = sym;
    } else if (sym === 16) {
      const rep = br.bits(2) + 3;
      if (n + rep > alphabetSize) throw new DecodeError("vp8l cl repeat overflow");
      for (let i = 0; i < rep; i++) lengths[n++] = prev;
    } else if (sym === 17) {
      n += br.bits(3) + 3;
    } else if (sym === 18) {
      n += br.bits(7) + 11;
    } else {
      throw new DecodeError("vp8l bad code-length symbol");
    }
    if (n > alphabetSize) throw new DecodeError("vp8l cl overflow");
  }
  return lengths;
}

function vp8lReadHuff(br: LsbBitReader, alphabetSize: number): Vp8lHuff {
  const single = { value: false, symbol: 0 };
  const code = buildCanonical(vp8lReadCodeLengths(br, alphabetSize), single);
  return { code, single: single.value, singleSymbol: single.symbol };
}

interface Vp8lGroup {
  green: Vp8lHuff;
  red: Vp8lHuff;
  blue: Vp8lHuff;
  alpha: Vp8lHuff;
  dist: Vp8lHuff;
}

/**
 * 解码一个熵编码图像（像素以 A<<24|R<<16|G<<8|B 的 Uint32 表示）。
 * topLevel 时多读一位 meta-prefix 标志：置位则先解码熵图（自身是一个
 * 无 meta 的子流），再按熵图给出的组数（组号＝(px>>8)&0xffff，绿低红高）逐组读 Huffman 码组，
 * 像素解码时按当前像素所在 tile 选组（五官批 D-04，2026-12-01；
 * 比特布局依 VP8L 规范 §5.5：缓存信息 → meta 标志 → 熵图 → 各组码表）。
 * 颜色缓存是全流共享一份（规范口径），组间只换五套 Huffman 码。
 */
function vp8lDecodeStream(
  br: LsbBitReader,
  width: number,
  height: number,
  topLevel: boolean,
): Uint32Array {
  let cacheSize = 0;
  if (br.bits(1) === 1) cacheSize = 1 << br.bits(4);
  const readGroup = (): Vp8lGroup => ({
    green: vp8lReadHuff(br, 256 + VP8L_NUM_LEN + cacheSize),
    red: vp8lReadHuff(br, 256),
    blue: vp8lReadHuff(br, 256),
    alpha: vp8lReadHuff(br, 256),
    dist: vp8lReadHuff(br, 40),
  });
  let groups: Vp8lGroup[];
  let entropy: Uint32Array | null = null;
  let tileBits = 0;
  let entropyW = 0;
  if (topLevel && br.bits(1) === 1) {
    tileBits = br.bits(3) + 2;
    const tileSize = 1 << tileBits;
    entropyW = Math.ceil(width / tileSize);
    const entropyH = Math.ceil(height / tileSize);
    entropy = vp8lDecodeStream(br, entropyW, entropyH, false);
    let maxGroup = 0;
    for (const px of entropy) {
      // 组号是 16 位（绿低字节＋红高字节，规范 §5.2.2），只取绿会漏 >255 的组。
      const g = (px >> 8) & 0xffff;
      if (g > maxGroup) maxGroup = g;
    }
    groups = [];
    for (let g = 0; g <= maxGroup; g++) groups.push(readGroup());
  } else {
    groups = [readGroup()];
  }
  const total = width * height;
  const out = new Uint32Array(total);
  const cache = new Uint32Array(cacheSize);
  const cacheBits = cacheSize > 0 ? Math.log2(cacheSize) : 0;
  const insert = (px: number) => {
    if (cacheSize > 0) {
      const slot = ((Math.imul(px, 0x1e35a7bd) >>> 0) >>> (32 - cacheBits)) & (cacheSize - 1);
      cache[slot] = px;
    }
  };
  let i = 0;
  while (i < total) {
    // 组选择按「当前解码位置」所在 tile（LZ77 拷贝的长/距符号同理，
    // 以拷贝起始位置选组——与 libwebp 的 tile 边界切换语义一致）。
    let grp = groups[0]!;
    if (entropy) {
      const gx = (i % width) >> tileBits;
      const gy = Math.floor(i / width) >> tileBits;
      grp = groups[(entropy[gy * entropyW + gx]! >> 8) & 0xffff]!;
    }
    const sym = vp8lDec(br, grp.green);
    if (sym < 256) {
      const r = vp8lDec(br, grp.red);
      const b = vp8lDec(br, grp.blue);
      const a = vp8lDec(br, grp.alpha);
      const px = ((a << 24) | (r << 16) | (sym << 8) | b) >>> 0;
      out[i++] = px;
      insert(px);
    } else if (sym < 256 + VP8L_NUM_LEN) {
      const len = vp8lPrefixValue(br, sym - 256);
      const ds = vp8lDec(br, grp.dist);
      if (ds >= 40) throw new DecodeError("vp8l dist symbol oob");
      // 距离是线性回望距离（规范口径）：源 = out[i - dist]，只须 1<=dist<=i
      const dist = vp8lPlaneDistance(br, ds, width);
      if (dist <= 0 || dist > i) throw new DecodeError("vp8l bad dist");
      for (let k = 0; k < len; k++) {
        if (i >= total) throw new DecodeError("vp8l copy overflow");
        const px = out[i - dist]!;
        out[i++] = px;
        insert(px);
      }
    } else {
      const idx = sym - 256 - VP8L_NUM_LEN;
      if (cacheSize === 0 || idx >= cacheSize) throw new DecodeError("vp8l bad cache symbol");
      const px = cache[idx]!;
      out[i++] = px;
      insert(px);
    }
  }
  return out;
}

function vp8lPredict(mode: number, left: number, top: number, topLeft: number, topRight: number): number {
  const ch = (px: number, s: number) => (px >> s) & 0xff;
  const pack = (a: number, r: number, g: number, b: number) =>
    (((a & 0xff) << 24) | ((r & 0xff) << 16) | ((g & 0xff) << 8) | (b & 0xff)) >>> 0;
  const avg2 = (p: number, q: number) =>
    pack(
      (ch(p, 24) + ch(q, 24)) >> 1,
      (ch(p, 16) + ch(q, 16)) >> 1,
      (ch(p, 8) + ch(q, 8)) >> 1,
      (ch(p, 0) + ch(q, 0)) >> 1,
    );
  switch (mode) {
    case 0:
      return 0xff000000;
    case 1:
      return left;
    case 2:
      return top;
    case 3:
      return topRight;
    case 4:
      return topLeft;
    case 5:
      // 规范表：Average2(Average2(L, TR), T)（二期误写 avg2(L, TR)）
      return avg2(avg2(left, topRight), top);
    case 6:
      return avg2(left, topLeft);
    case 7:
      return avg2(left, top);
    case 8:
      return avg2(topLeft, top);
    case 9:
      return avg2(top, topRight);
    case 10:
      // 规范表：Average2(Average2(L, TL), Average2(T, TR))（二期误写成模式 5 的式子）
      return avg2(avg2(left, topLeft), avg2(top, topRight));
    case 11: {
      // Select(L, T, TL)：逐通道估值 p=L+T-TL（有符号、不钳位），
      // 比较 L/T 到估值的曼哈顿距离，近者胜（pL<pT 取 L，否则 T）。
      let pL = 0;
      let pT = 0;
      for (const s of [24, 16, 8, 0]) {
        const p = ch(left, s) + ch(top, s) - ch(topLeft, s);
        pL += Math.abs(p - ch(left, s));
        pT += Math.abs(p - ch(top, s));
      }
      return pL < pT ? left : top;
    }
    case 12: {
      const f = (s: number) => {
        const v = ch(left, s) + ch(top, s) - ch(topLeft, s);
        return v < 0 ? 0 : v > 255 ? 255 : v;
      };
      return pack(f(24), f(16), f(8), f(0));
    }
    case 13: {
      // ClampAddSubtractHalf(Average2(L, T), TL)：
      // v = Clamp(avg + (avg - TL) / 2)，除法按 C 语义向零截断。
      const f = (s: number) => {
        const avg = (ch(left, s) + ch(top, s)) >> 1;
        const v = avg + Math.trunc((avg - ch(topLeft, s)) / 2);
        return v < 0 ? 0 : v > 255 ? 255 : v;
      };
      return pack(f(24), f(16), f(8), f(0));
    }
    default:
      throw new DecodeError(`vp8l bad predictor mode ${mode}`);
  }
}

function vp8lApplyPredictor(
  img: Uint32Array,
  w: number,
  h: number,
  modes: Uint32Array,
  tileSize: number,
): Uint32Array {
  const out = new Uint32Array(w * h);
  const tilesPerRow = Math.ceil(w / tileSize);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const residual = img[i]!;
      let pred: number;
      if (x === 0 && y === 0) pred = 0xff000000;
      else if (y === 0) pred = out[i - 1]!;
      else if (x === 0) pred = out[i - w]!;
      else {
        const tile = modes[Math.floor(y / tileSize) * tilesPerRow + Math.floor(x / tileSize)]!;
        const mode = (tile >> 8) & 0xff;
        const left = out[i - 1]!;
        const top = out[i - w]!;
        const tl = out[i - w - 1]!;
        // 最右列的 TR 按规范 AMENDED2 回绕：取当前行最左像素 (0, y)
        // （实测对位 PIL/libwebp：取上一行最左会在最右列留系统性误差）。
        const tr = x + 1 < w ? out[i - w + 1]! : out[i - x]!;
        pred = vp8lPredict(mode, left, top, tl, tr);
      }
      const add = (s: number) => (((residual >> s) & 0xff) + ((pred >> s) & 0xff)) & 0xff;
      out[i] = ((add(24) << 24) | (add(16) << 16) | (add(8) << 8) | add(0)) >>> 0;
    }
  }
  return out;
}

function vp8lApplySubtractGreen(img: Uint32Array): Uint32Array {
  const out = new Uint32Array(img.length);
  for (let i = 0; i < img.length; i++) {
    const px = img[i]!;
    const g = (px >> 8) & 0xff;
    const r = (((px >> 16) & 0xff) + g) & 0xff;
    const b = ((px & 0xff) + g) & 0xff;
    out[i] = ((px & 0xff000000) | (r << 16) | (g << 8) | b) >>> 0;
  }
  return out;
}

function vp8lApplyColorTransform(
  img: Uint32Array,
  w: number,
  h: number,
  elems: Uint32Array,
  tileSize: number,
): Uint32Array {
  const out = new Uint32Array(img.length);
  const tilesPerRow = Math.ceil(w / tileSize);
  const signByte = (v: number) => ((v & 0xff) << 24) >> 24;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const e = elems[Math.floor(y / tileSize) * tilesPerRow + Math.floor(x / tileSize)]!;
      // 通道映射按规范 §4.1（旋转存储）：蓝通道=green_to_red、
      // 绿通道=green_to_blue、红通道=red_to_blue；delta 的通道入参
      // 一律先转 int8（二期按直觉映射＋无符号入参，大图色彩变换全错）。
      const gToR = signByte(e);
      const gToB = signByte(e >> 8);
      const rToB = signByte(e >> 16);
      const px = img[i]!;
      const g = (px >> 8) & 0xff;
      const gs = signByte(px >> 8);
      const r = (px >> 16) & 0xff;
      const b0 = px & 0xff;
      const tmpR = r + ((gToR * gs) >> 5);
      const newB = (b0 + ((gToB * gs) >> 5) + ((rToB * signByte(tmpR)) >> 5)) & 0xff;
      out[i] = ((px & 0xff000000) | ((tmpR & 0xff) << 16) | (g << 8) | newB) >>> 0;
    }
  }
  return out;
}

type Vp8lTransform =
  | { type: 0 | 1; tileSize: number; tiles: Uint32Array }
  | { type: 2 }
  | { type: 3; numColors: number };

export function decodeWebp(bytes: Buffer): DecodedImage | null {
  try {
    return decodeWebpInner(bytes);
  } catch {
    return null;
  }
}

function decodeWebpInner(bytes: Buffer): DecodedImage {
  if (
    bytes.length < 21 ||
    bytes.toString("latin1", 0, 4) !== "RIFF" ||
    bytes.toString("latin1", 8, 12) !== "WEBP"
  ) {
    throw new DecodeError("not a webp");
  }
  // 在 RIFF chunk 中找 VP8L；只有 VP8（有损）则明确拒绝（见文件头口径）
  let vp8l: Buffer | null = null;
  let off = 12;
  while (off + 8 <= bytes.length) {
    const tag = bytes.toString("latin1", off, off + 4);
    const size = bytes.readUInt32LE(off + 4);
    if (off + 8 + size > bytes.length) throw new DecodeError("riff chunk truncated");
    if (tag === "VP8L") {
      vp8l = bytes.subarray(off + 8, off + 8 + size);
      break;
    }
    off += 8 + size + (size & 1);
  }
  if (!vp8l) {
    throw new DecodeError("no VP8L chunk (lossy VP8 unsupported)", "webp-lossy-unsupported");
  }

  const br = new LsbBitReader(vp8l);
  if (br.bits(8) !== 0x2f) throw new DecodeError("bad vp8l signature");
  const w = br.bits(14) + 1;
  const h = br.bits(14) + 1;
  checkDims(w, h);
  br.bits(1); // alpha-is-used 提示位，不影响解码
  if (br.bits(3) !== 0) throw new DecodeError("bad vp8l version");

  const transforms: Vp8lTransform[] = [];
  let packedW = w;
  let per = 1;
  let palette: Uint32Array | null = null;
  while (br.bits(1) === 1) {
    const type = br.bits(2);
    if (type === 0 || type === 1) {
      const tileBits = br.bits(3) + 2;
      const tileSize = 1 << tileBits;
      const tw = Math.ceil(w / tileSize);
      const th = Math.ceil(h / tileSize);
      const tiles = vp8lDecodeStream(br, tw, th, false);
      transforms.push({ type: type as 0 | 1, tileSize, tiles });
    } else if (type === 2) {
      transforms.push({ type: 2 });
    } else {
      const numColors = br.bits(8) + 1;
      const palImg = vp8lDecodeStream(br, numColors, 1, false);
      palette = new Uint32Array(numColors);
      let pa = 0;
      let pr = 0;
      let pg = 0;
      let pb = 0;
      for (let i2 = 0; i2 < numColors; i2++) {
        const d = palImg[i2]!;
        pa = (pa + ((d >> 24) & 0xff)) & 0xff;
        pr = (pr + ((d >> 16) & 0xff)) & 0xff;
        pg = (pg + ((d >> 8) & 0xff)) & 0xff;
        pb = (pb + (d & 0xff)) & 0xff;
        palette[i2] = ((pa << 24) | (pr << 16) | (pg << 8) | pb) >>> 0;
      }
      per = numColors <= 2 ? 8 : numColors <= 4 ? 4 : numColors <= 16 ? 2 : 1;
      packedW = Math.ceil(w / per);
      transforms.push({ type: 3, numColors });
    }
  }

  let img = vp8lDecodeStream(br, packedW, h, true);
  for (let t = transforms.length - 1; t >= 0; t--) {
    const tr = transforms[t]!;
    if (tr.type === 3) {
      if (!palette) throw new DecodeError("palette missing");
      const bitsPer = per === 8 ? 1 : per === 4 ? 2 : per === 2 ? 4 : 8;
      const out = new Uint32Array(w * h);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const packed = img[y * packedW + Math.floor(x / per)]!;
          const gv = (packed >> 8) & 0xff;
          const idx = (gv >> (bitsPer * (x % per))) & ((1 << bitsPer) - 1);
          const px = palette[idx];
          if (px === undefined) throw new DecodeError("palette index oob");
          out[y * w + x] = px;
        }
      }
      img = out;
    } else if (tr.type === 2) {
      img = vp8lApplySubtractGreen(img);
    } else if (tr.type === 1) {
      img = vp8lApplyColorTransform(img, w, h, tr.tiles, tr.tileSize);
    } else {
      img = vp8lApplyPredictor(img, w, h, tr.tiles, tr.tileSize);
    }
  }

  const rgba = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const px = img[i]!;
    rgba[i * 4] = (px >> 16) & 0xff;
    rgba[i * 4 + 1] = (px >> 8) & 0xff;
    rgba[i * 4 + 2] = px & 0xff;
    rgba[i * 4 + 3] = (px >> 24) & 0xff;
  }
  return { width: w, height: h, rgba };
}

/* ============================ 统一分发入口 ============================ */

/**
 * 按魔数分发解码：PNG/BMP 复用既有实现，JPEG/GIF/WebP 走本模块。
 * 任何不支持/损坏输入回 null（既有 decodePng 是抛错式，这里收敛成同一口径）。
 */
export function decodeImageBytes(bytes: Buffer): DecodedImage | null {
  if (!bytes || bytes.length < 4) return null;
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    try {
      const png = decodePng(bytes);
      return { width: png.width, height: png.height, rgba: png.rgba };
    } catch {
      return null;
    }
  }
  // BMP: "BM"
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const bmp = decodeBmp(bytes);
    return bmp ? { width: bmp.width, height: bmp.height, rgba: bmp.pixels } : null;
  }
  // JPEG: FF D8
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return decodeJpeg(bytes);
  // GIF: "GIF8"
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return decodeGif(bytes);
  }
  // WebP: "RIFF"...."WEBP"
  if (
    bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 12) === "WEBP"
  ) {
    return decodeWebp(bytes);
  }
  return null;
}

/** 带原因的解码结果（D-07）：image 为 null 时 reason 是稳定机器码。 */
export interface DecodeOutcome {
  image: DecodedImage | null;
  reason?: string;
}

/**
 * decodeImageBytes 的带原因版：解码失败时给出细分 reason
 * （如 webp-lossy-unsupported / jpeg-unsupported-sof /
 * jpeg-progressive-incomplete / <format>-corrupt / unknown-format），
 * 供帧记录与 eye 回执透出。成功时与 decodeImageBytes 逐值一致。
 */
export function decodeImageBytesWithReason(bytes: Buffer): DecodeOutcome {
  if (!bytes || bytes.length < 4) return { image: null, reason: "empty-input" };
  const wrap = (format: string, fn: () => DecodedImage): DecodeOutcome => {
    try {
      return { image: fn() };
    } catch (error) {
      if (error instanceof DecodeError) {
        return { image: null, reason: error.reason ?? `${format}-corrupt` };
      }
      return { image: null, reason: `${format}-corrupt` };
    }
  };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return wrap("png", () => {
      const png = decodePng(bytes);
      return { width: png.width, height: png.height, rgba: png.rgba };
    });
  }
  if (bytes[0] === 0x42 && bytes[1] === 0x4d) {
    const bmp = decodeBmp(bytes);
    return bmp
      ? { image: { width: bmp.width, height: bmp.height, rgba: bmp.pixels } }
      : { image: null, reason: "bmp-corrupt" };
  }
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return wrap("jpeg", () => decodeJpegInner(bytes));
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return wrap("gif", () => decodeGifInner(bytes));
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("latin1", 0, 4) === "RIFF" &&
    bytes.toString("latin1", 8, 12) === "WEBP"
  ) {
    return wrap("webp", () => decodeWebpInner(bytes));
  }
  return { image: null, reason: "unknown-format" };
}
