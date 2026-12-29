// WebSocket 服务端（批 6 viewer 带外通道）：零依赖自研——HTTP
// Upgrade 握手＋帧编解码（掩码/分片/ping-pong/close）。只服务 viewer
// 一条通道，不做通用 WS 框架；协议违规一律断开（fail-closed）。
import { createHash } from "node:crypto";
import type { Duplex } from "node:stream";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

export interface WsChannel {
  sendBinary(data: Buffer): void;
  sendText(text: string): void;
  close(): void;
  readonly closed: boolean;
}

export interface WsHandlers {
  onMessage(data: Buffer, isText: boolean): void;
  onClose(): void;
}

export class WsError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "WsError";
    this.code = code;
  }
}

/** 计算 Sec-WebSocket-Accept（握手校验与单测共用）。 */
export function wsAccept(key: string): string {
  return createHash("sha1").update(key + WS_GUID).digest("base64");
}

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const length = payload.length;
  let header: Buffer;
  if (length < 126) {
    header = Buffer.alloc(2);
    header[1] = length;
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(length), 2);
  }
  header[0] = 0x80 | opcode;
  return Buffer.concat([header, payload]);
}

/**
 * 在已 upgrade 的 socket 上挂接 WS 通道。调用方须先完成身份/绑定校验
 * 并写好 101 响应头（见 acceptWsUpgrade）。返回通道对象。
 */
export function attachWsChannel(socket: Duplex, handlers: WsHandlers): WsChannel {
  let buffer = Buffer.alloc(0);
  let closed = false;
  let fragments: Buffer[] = [];
  let fragmentOpcode = 0;

  const finish = (): void => {
    if (closed) return;
    closed = true;
    try {
      socket.end();
    } catch {
      // 已断则无事
    }
    handlers.onClose();
  };

  const channel: WsChannel = {
    get closed() {
      return closed;
    },
    sendBinary(data: Buffer): void {
      if (closed) return;
      socket.write(encodeFrame(0x2, data));
    },
    sendText(text: string): void {
      if (closed) return;
      socket.write(encodeFrame(0x1, Buffer.from(text, "utf8")));
    },
    close(): void {
      if (closed) return;
      try {
        socket.write(encodeFrame(0x8, Buffer.alloc(0)));
      } catch {
        // 写失败也要收尾
      }
      finish();
    },
  };

  const dispatch = (opcode: number, payload: Buffer): void => {
    switch (opcode) {
      case 0x9: // ping → pong
        if (!closed) socket.write(encodeFrame(0xa, payload));
        return;
      case 0xa: // pong：忽略
        return;
      case 0x8: // close
        channel.close();
        return;
      case 0x1:
      case 0x2:
        handlers.onMessage(payload, opcode === 0x1);
        return;
      default:
        channel.close();
    }
  };

  socket.on("data", (chunk: Buffer) => {
    if (closed) return;
    buffer = Buffer.concat([buffer, chunk]);
    for (;;) {
      if (buffer.length < 2) return;
      const first = buffer[0]!;
      const second = buffer[1]!;
      const fin = (first & 0x80) !== 0;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        const big = buffer.readBigUInt64BE(2);
        if (big > BigInt(64 * 1024 * 1024)) {
          channel.close();
          return;
        }
        length = Number(big);
        offset = 10;
      }
      if (!masked) {
        // 客户端帧必须带掩码（RFC 6455 §5.3），不带即违规断开。
        channel.close();
        return;
      }
      if (buffer.length < offset + 4 + length) return;
      const mask = buffer.subarray(offset, offset + 4);
      const payload = Buffer.from(buffer.subarray(offset + 4, offset + 4 + length));
      for (let i = 0; i < payload.length; i++) {
        payload[i] = payload[i]! ^ mask[i % 4]!;
      }
      buffer = buffer.subarray(offset + 4 + length);
      if (opcode === 0x0) {
        fragments.push(payload);
        if (fin) {
          const whole = Buffer.concat(fragments);
          const op = fragmentOpcode;
          fragments = [];
          fragmentOpcode = 0;
          dispatch(op, whole);
        }
        continue;
      }
      if (!fin && (opcode === 0x1 || opcode === 0x2)) {
        fragments = [payload];
        fragmentOpcode = opcode;
        continue;
      }
      dispatch(opcode, payload);
      if (closed) return;
    }
  });
  socket.on("close", finish);
  socket.on("error", finish);
  return channel;
}

/**
 * 完成 WS Upgrade 握手：在 socket 上写 101 响应。key 缺失/非法时
 * 写 400 并返回 false（调用方销毁 socket）。
 */
export function acceptWsUpgrade(
  socket: Duplex,
  headers: Record<string, string | string[] | undefined>,
): boolean {
  const raw = headers["sec-websocket-key"];
  const key = Array.isArray(raw) ? raw[0] : raw;
  if (!key || typeof key !== "string") {
    socket.write("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
    return false;
  }
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${wsAccept(key)}\r\n` +
      "\r\n",
  );
  return true;
}
