// RFB 协议服务端（批 6）：按 IETF RFC 6143 自研实现 3.8 子集——
// 握手（None 安全类型）、ServerInit、FramebufferUpdate（Raw 编码）、
// KeyEvent/PointerEvent 输入回收。传输无关：字节进、字节出，上层
// （WebSocket 带外通道）只管搬运——断线/分片/延迟注入都在此层可测。
// 帧源是解码后的 RGBA 像素（CDP screencast PNG 帧在上层解码后喂入）。
// 只支持 Raw 编码（如实边界：无 ZRLE 等压缩编码，见威胁面遗留 3）。

export interface RfbPixelFormat {
  bitsPerPixel: 32;
  depth: 24;
  bigEndian: boolean;
  trueColour: true;
  redMax: number;
  greenMax: number;
  blueMax: number;
  redShift: number;
  greenShift: number;
  blueShift: number;
}

export const DEFAULT_PIXEL_FORMAT: RfbPixelFormat = {
  bitsPerPixel: 32,
  depth: 24,
  bigEndian: false,
  trueColour: true,
  redMax: 255,
  greenMax: 255,
  blueMax: 255,
  redShift: 16,
  greenShift: 8,
  blueShift: 0,
};

export interface RfbFrame {
  width: number;
  height: number;
  rgba: Buffer;
  /** 帧时刻（单调比较用：新于已发帧才回增量请求）。 */
  at: number;
}

export interface RfbFrameSource {
  width: number;
  height: number;
  latestFrame(): RfbFrame | undefined;
}

export interface RfbInputSink {
  key(keysym: number, down: boolean): void;
  pointer(x: number, y: number, buttonMask: number): void;
}

export class RfbError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "RfbError";
    this.code = code;
  }
}

type Phase =
  | "await-version"
  | "await-security-choice"
  | "await-client-init"
  | "ready"
  | "closed";

const PROTOCOL_VERSION = "RFB 003.008\n";

export class RfbServerSession {
  private readonly source: RfbFrameSource;
  private readonly sink: RfbInputSink;
  private readonly name: string;
  private phase: Phase = "await-version";
  private buffer = Buffer.alloc(0);
  private format: RfbPixelFormat = DEFAULT_PIXEL_FORMAT;
  private pendingRequest = false;
  private lastSentAt = -1;
  private started = false;

  constructor(source: RfbFrameSource, sink: RfbInputSink, options: { name?: string } = {}) {
    this.source = source;
    this.sink = sink;
    this.name = options.name ?? "agent-framework browser";
  }

  /** 连接建立时服务端先发的版本串。 */
  start(): Buffer {
    if (this.started) throw new RfbError("already-started", "RFB session already started");
    this.started = true;
    return Buffer.from(PROTOCOL_VERSION, "ascii");
  }

  get isReady(): boolean {
    return this.phase === "ready";
  }

  get isClosed(): boolean {
    return this.phase === "closed";
  }

  /**
   * 喂入客户端字节（任意分片）；返回应回写的字节（可空）。
   * 协议违规（版本不支持/未知消息）抛 RfbError，上层据此断开。
   */
  feed(chunk: Buffer): Buffer[] {
    if (this.isClosedPhase()) return [];
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const out: Buffer[] = [];
    for (;;) {
      const produced = this.step();
      if (produced === undefined) break;
      if (produced.length) out.push(produced);
      if (this.isClosedPhase()) break;
    }
    return out;
  }

  private isClosedPhase(): boolean {
    return this.phase === "closed";
  }

  /** 有新帧到达时调用：若有挂起的增量请求且帧更新，立即回帧。 */
  notifyFrameAvailable(): Buffer[] {
    if (this.phase !== "ready" || !this.pendingRequest) return [];
    const frame = this.source.latestFrame();
    if (!frame || frame.at <= this.lastSentAt) return [];
    this.pendingRequest = false;
    this.lastSentAt = frame.at;
    return [this.encodeUpdate(frame)];
  }

  private step(): Buffer | undefined {
    switch (this.phase) {
      case "await-version": {
        if (this.buffer.length < 12) return undefined;
        const version = this.buffer.subarray(0, 12).toString("ascii");
        this.buffer = this.buffer.subarray(12);
        if (!/^RFB 003\.00[38]\n$/.test(version) && version !== "RFB 003.007\n") {
          this.phase = "closed";
          throw new RfbError("bad-version", `unsupported RFB client version: ${JSON.stringify(version)}`);
        }
        this.phase = "await-security-choice";
        // 安全类型列表：仅 None(1)。
        return Buffer.from([1, 1]);
      }
      case "await-security-choice": {
        if (this.buffer.length < 1) return undefined;
        const choice = this.buffer[0]!;
        this.buffer = this.buffer.subarray(1);
        if (choice !== 1) {
          this.phase = "closed";
          const failure = Buffer.alloc(8);
          failure.writeUInt32BE(1, 0); // status = failed
          failure.writeUInt32BE(0, 4); // 理由串长 0（3.8 可省略内容）
          throw new RfbError("security-refused", `client chose unsupported security type ${choice}`);
        }
        this.phase = "await-client-init";
        const ok = Buffer.alloc(4);
        ok.writeUInt32BE(0, 0); // SecurityResult OK
        return ok;
      }
      case "await-client-init": {
        if (this.buffer.length < 1) return undefined;
        this.buffer = this.buffer.subarray(1); // shared 标志：本实现恒为独占会话，忽略取值
        this.phase = "ready";
        return this.serverInit();
      }
      case "ready":
        return this.stepMessage();
      case "closed":
        return undefined;
    }
  }

  private serverInit(): Buffer {
    const nameBuf = Buffer.from(this.name, "utf8");
    const out = Buffer.alloc(24 + nameBuf.length);
    out.writeUInt16BE(this.source.width, 0);
    out.writeUInt16BE(this.source.height, 2);
    this.writePixelFormat(out, 4, DEFAULT_PIXEL_FORMAT);
    out.writeUInt32BE(nameBuf.length, 20);
    nameBuf.copy(out, 24);
    return out;
  }

  private writePixelFormat(out: Buffer, offset: number, format: RfbPixelFormat): void {
    out[offset] = format.bitsPerPixel;
    out[offset + 1] = format.depth;
    out[offset + 2] = format.bigEndian ? 1 : 0;
    out[offset + 3] = 1;
    out.writeUInt16BE(format.redMax, offset + 4);
    out.writeUInt16BE(format.greenMax, offset + 6);
    out.writeUInt16BE(format.blueMax, offset + 8);
    out[offset + 10] = format.redShift;
    out[offset + 11] = format.greenShift;
    out[offset + 12] = format.blueShift;
  }

  private readPixelFormat(buf: Buffer, offset: number): RfbPixelFormat {
    return {
      bitsPerPixel: 32,
      depth: 24,
      bigEndian: buf[offset + 2] === 1,
      trueColour: true,
      redMax: buf.readUInt16BE(offset + 4),
      greenMax: buf.readUInt16BE(offset + 6),
      blueMax: buf.readUInt16BE(offset + 8),
      redShift: buf[offset + 10] ?? 16,
      greenShift: buf[offset + 11] ?? 8,
      blueShift: buf[offset + 12] ?? 0,
    };
  }

  private stepMessage(): Buffer | undefined {
    if (this.buffer.length < 1) return undefined;
    const type = this.buffer[0]!;
    switch (type) {
      case 0: {
        // SetPixelFormat：20 字节
        if (this.buffer.length < 20) return undefined;
        this.format = this.readPixelFormat(this.buffer, 4);
        this.buffer = this.buffer.subarray(20);
        return Buffer.alloc(0);
      }
      case 2: {
        // SetEncodings：4 + 4×n
        if (this.buffer.length < 4) return undefined;
        const count = this.buffer.readUInt16BE(2);
        const total = 4 + count * 4;
        if (this.buffer.length < total) return undefined;
        this.buffer = this.buffer.subarray(total);
        return Buffer.alloc(0);
      }
      case 3: {
        // FramebufferUpdateRequest：10 字节
        if (this.buffer.length < 10) return undefined;
        const incremental = this.buffer[1] === 1;
        this.buffer = this.buffer.subarray(10);
        const frame = this.source.latestFrame();
        if (!frame) {
          this.pendingRequest = true;
          return Buffer.alloc(0);
        }
        if (incremental && frame.at <= this.lastSentAt) {
          this.pendingRequest = true;
          return Buffer.alloc(0);
        }
        this.pendingRequest = false;
        this.lastSentAt = frame.at;
        return this.encodeUpdate(frame);
      }
      case 4: {
        // KeyEvent：8 字节
        if (this.buffer.length < 8) return undefined;
        const down = this.buffer[1] === 1;
        const keysym = this.buffer.readUInt32BE(4);
        this.buffer = this.buffer.subarray(8);
        this.sink.key(keysym, down);
        return Buffer.alloc(0);
      }
      case 5: {
        // PointerEvent：6 字节
        if (this.buffer.length < 6) return undefined;
        const mask = this.buffer[1]!;
        const x = this.buffer.readUInt16BE(2);
        const y = this.buffer.readUInt16BE(4);
        this.buffer = this.buffer.subarray(6);
        this.sink.pointer(x, y, mask);
        return Buffer.alloc(0);
      }
      case 6: {
        // ClientCutText：8 + n（本实现忽略剪贴板文本）
        if (this.buffer.length < 8) return undefined;
        const length = this.buffer.readUInt32BE(4);
        const total = 8 + length;
        if (this.buffer.length < total) return undefined;
        this.buffer = this.buffer.subarray(total);
        return Buffer.alloc(0);
      }
      default: {
        this.phase = "closed";
        throw new RfbError("unknown-message", `unknown RFB client message type ${type}`);
      }
    }
  }

  private encodeUpdate(frame: RfbFrame): Buffer {
    const { width, height } = frame;
    const header = Buffer.alloc(4);
    header[0] = 0; // FramebufferUpdate
    header.writeUInt16BE(1, 2); // 一个矩形（整帧）
    const rect = Buffer.alloc(12);
    rect.writeUInt16BE(0, 0);
    rect.writeUInt16BE(0, 2);
    rect.writeUInt16BE(width, 4);
    rect.writeUInt16BE(height, 6);
    rect.writeInt32BE(0, 8); // Raw 编码
    const pixels = this.convertPixels(frame);
    return Buffer.concat([header, rect, pixels]);
  }

  /** RGBA → 协商像素格式的字节序（32bpp 恒定，每像素 4 字节）。 */
  private convertPixels(frame: RfbFrame): Buffer {
    const format = this.format;
    const { rgba, width, height } = frame;
    const out = Buffer.alloc(width * height * 4);
    const rScale = format.redMax / 255;
    const gScale = format.greenMax / 255;
    const bScale = format.blueMax / 255;
    for (let i = 0; i < width * height; i++) {
      const r = Math.round(rgba[i * 4]! * rScale);
      const g = Math.round(rgba[i * 4 + 1]! * gScale);
      const b = Math.round(rgba[i * 4 + 2]! * bScale);
      const value =
        ((r << format.redShift) | (g << format.greenShift) | (b << format.blueShift)) >>> 0;
      if (format.bigEndian) out.writeUInt32BE(value, i * 4);
      else out.writeUInt32LE(value, i * 4);
    }
    return out;
  }
}
