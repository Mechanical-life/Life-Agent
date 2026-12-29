// rendezvous 信令＋加密中继（批 14）：平台侧最小控制面＋桌面侧中继代理。
// 构造口径（定版，不许改）：
//   - 中继只过密文：本服务不持有任何会话密钥、构造上无法解密——帧
//     payload 是对服务不透明的 base64 串，服务除「解码后字节长度」
//     外不碰 payload 内容（不 parse、不转码、不改写；验收的 tap 钩子
//     断言的正是这一点：过境 payload 与投递原样逐字相等）。
//   - 平台只担信令与小流量：中继面只承载指令/进度级载荷——单帧上限
//     缺省 64 KiB；帧带 trafficClass，"bulk" 类一律拒（403
//     relay-bulk-not-allowed），大流量不走中继、另走直连/对象存储。
//   - 限额：每设备（发送方）滑动窗口字节配额，缺省 1 MiB / 60 s，
//     构造可注入收紧；超限回 429 relay-quota-exceeded，窗口滑过后恢复。
//   - 认证沿用设备签名面（与 channel.ts 同范式）：注册须出示公钥＋
//     以该公钥私钥签名作持有证明，且 deviceId 须与公钥派生一致；
//     帧投递/收取/查询须签名请求，服务侧以注册目录公钥验签＋
//     NonceGuard 防重放。签名域与直连面隔离（botwork-relay-v1）。
// loop108 深测收口（不改上述定版口径，只补有界/幂等/脏形状）：
//   - 帧尺寸按「有效字节」记账 max(解码长, ceil(payload 字节长×3/4))
//     ——payload 是不透明串（握手帧为 JSON 原文、请求帧为 base64），
//     非 base64 填充/空白填充不再绕帧帽与配额；元数据/candidates/
//     公钥 PEM/签名头一律有界，收件箱（帧数+字节）与注册目录有帽、
//     满时明拒 429 不静默丢；(from, frameId) 在帧 TTL 内幂等去重
//     （同内容回 deduped、异内容 409），发送方网络重试不重复投递；
//     bulk 判定去空白/大小写变体；脏构造选项回缺省 fail-closed；
//     tap 钩子故障不反噬投递事实、内部错不回显细节。
//   - agent 只分发 to===本机 的形状合法帧；pollOnce 并发合并一轮；
//     中继响应有界读取+超时、脏 JSON 结构化报错不裸崩。
// 桌面侧 RelayDesktopAgent 只搬运与分发：不 import secure-channel、
// 不解密、不验签（解密与验签在注入的 handlers 内部）——它把收件箱
// 里的不透明帧交给 handlers，把 handlers 产出的不透明 payload 回投
// 为 response / handshake-resp 帧，关联靠帧 corr 字段（纯元数据）。

import { createHash } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import { NonceGuard, type DeviceRegistry } from "./devices.js";
import { boundAddress, httpFailure, readHttpBody, sendHttpFailure, stopHttpServer } from "./http-server-shared.js"; /* D152+D156 */
import { DeviceIdentity, deviceIdFromPublicKey, signaturePayload, signedHeaders } from "./identity.js";
import { flooredIntAtLeast } from "./int-option.js"; /* D141 */
import { parseJsonBody as parseJsonBodyShared } from "./json-body.js"; /* D145 */
import { isPositiveFinite } from "./value-checks.js"; /* D190 */
import { stripTrailingSlashes } from "./strip-trailing-slashes.js"; /* D191 */
import { clampZeroCap } from "./clamp-zero-cap.js"; /* D194 */
import { trimLowerCase } from "./trim-lower-case.js"; /* D195 */
import { utf8ByteLength } from "./utf8-byte-length.js"; /* D203 */
import { bufferConcat } from "./buffer-concat.js"; /* D216 */
import { bufferAlloc } from "./buffer-alloc.js"; /* D221 */
import { promiseRace } from "./promise-race.js"; /* D222 */
import { promiseReject } from "./promise-reject.js"; /* D224 */
import { newAbortController } from "./abort-controller.js"; /* D247 */
import { newURL } from "./new-url.js"; /* D249 */
import { clearIntervalValue } from "./clear-interval-value.js"; /* D250 */
import { clearTimeoutValue } from "./clear-timeout-value.js"; /* D251 */
import { setIntervalValue } from "./set-interval-value.js"; /* D252 */
import { setTimeoutValue } from "./set-timeout-value.js"; /* D254 */
import { bufferFrom } from "./buffer-from.js"; /* D257 */
import { newPromise } from "./new-promise.js"; /* D259 */
import { mathCeil } from "./math-ceil.js"; /* D263 */
import { responseText } from "./response-text.js"; /* D313 */

/** 中继签名规范串的域格式串（与 channel 的 botwork-remote-v1 隔离）。 */
export const RELAY_SIGNATURE_FORMAT = "botwork-relay-v1";
/** 单帧上限缺省（payload base64 解码后字节数）：64 KiB。 */
export const DEFAULT_RELAY_MAX_FRAME_BYTES = 64 * 1024;
/** 每设备滑动窗口字节配额缺省：1 MiB / 60 s。 */
export const DEFAULT_RELAY_QUOTA_BYTES = 1_048_576;
export const DEFAULT_RELAY_QUOTA_WINDOW_MS = 60_000;
/** 在线判定窗口：lastSeen 在 90 s 内为在线。 */
export const RELAY_ONLINE_WINDOW_MS = 90_000;
/** 收件箱帧 TTL：120 s，惰性清理（排干/入队/诊断时清）。 */
export const RELAY_FRAME_TTL_MS = 120_000;
/** 中继 HTTP 请求体硬顶（帧面最大合法请求远小于此；仅防刷爆内存）。 */
export const MAX_RELAY_BODY_BYTES = 16 * 1024 * 1024;
/** agent 读中继响应的硬顶（收件箱合法总量远小于此；仅防刷爆内存）。 */
export const MAX_RELAY_RESPONSE_BYTES = 16 * 1024 * 1024;

// loop108 有界帽（合法现行流量远低于此；超帽明拒不静默截断）。
const MAX_FRAME_ID_CHARS = 512;
const MAX_DEVICE_ID_CHARS = 512;
const MAX_CORR_CHARS = 512;
const MAX_TRAFFIC_CLASS_CHARS = 64;
const MAX_CANDIDATES = 32;
const MAX_CANDIDATE_CHARS = 512;
const MAX_PUBLIC_KEY_PEM_CHARS = 4096;
const MAX_NONCE_CHARS = 128;
const MAX_SIGNATURE_CHARS = 512;
const DEFAULT_MAX_INBOX_FRAMES = 256;
const DEFAULT_MAX_INBOX_BYTES = 4 * 1024 * 1024;
const DEFAULT_MAX_DEVICES = 4096;
const MAX_SEEN_FRAMES = 16384;
const MAX_AGENT_FRAMES_PER_POLL = 1024;
const MAX_AGENT_PAYLOAD_CHARS = 1024 * 1024;
const DEFAULT_AGENT_REQUEST_TIMEOUT_MS = 15_000;

/** 脏构造选项回缺省（fail-closed，不让 NaN/负数把帽与配额整段绕过）。 */
function positiveIntOption(value: number | undefined, fallback: number): number {
  return isPositiveFinite(value) /* D190 */
    ? Math.max(1, Math.floor(value))
    : fallback;
}
function nonNegativeIntOption(value: number | undefined, fallback: number): number {
  return flooredIntAtLeast(value, fallback, 0); /* D141: body in runtime/int-option.ts */
}

export type RelayFrameKind = "handshake-init" | "handshake-resp" | "request" | "response";

const FRAME_KINDS: ReadonlySet<string> = new Set([
  "handshake-init",
  "handshake-resp",
  "request",
  "response",
]);

export interface RelayFrame {
  frameId: string;
  /** 发送方 deviceId（服务据签名认证填入，不信 body 自报）。 */
  from: string;
  to: string;
  kind: RelayFrameKind;
  /** 流量类别：任意字符串可过，"bulk" 一律拒。 */
  trafficClass: string;
  /** 不透明载荷（base64 串）：服务不解析内容，仅量解码后长度。 */
  payload: string;
  /** 关联元数据（可选）：response 帧以此带回原 request 的 frameId。 */
  corr?: string;
  receivedAt: number;
  expiresAt: number;
}

/** 已签请求规范串（两端共用一处实现，防口径漂移；格式见文件头）。 */
export function relaySignaturePayload(input: { method: string; path: string; timestamp: number; nonce: string; body: string | Buffer }): string {
  return signaturePayload(RELAY_SIGNATURE_FORMAT, input);
}

/** 客户端签名助手（与 channel.ts 的 signRemoteHeaders 同范式）。 */
export function signRelayHeaders(identity: DeviceIdentity, input: { method: string; path: string; body?: string | Buffer; timestamp?: number; nonce?: string }): Record<string, string> {
  return signedHeaders(RELAY_SIGNATURE_FORMAT, identity, input);
}

// —— request 帧的传输信封（agent 层约定，连接器对接面） ——
// request 帧 payload 的明文信封形状：base64( JSON {method, path,
// body(base64)} )——method/path 是路由元数据，body 才是（加密后的）
// 不透明字节。agent 仅做这层信封拆封把 body 交给 handlers；信封不合
// 此形时退化为 method/path 空串、body＝payload 解码全量。response 帧
// payload 对称：base64( JSON {status, body} )，body 为 handlers 产出
// 的原文（对 agent 同样不透明）。

export function encodeRelayRequestPayload(input: {
  method: string;
  path: string;
  body: Buffer;
}): string {
  return bufferFrom(
    JSON.stringify({
      method: input.method,
      path: input.path,
      body: input.body.toString("base64"),
    }),
    "utf8",
  ).toString("base64");
}

export function encodeRelayResponsePayload(input: { status: number; body: string }): string {
  const status =
    typeof input.status === "number" && Number.isFinite(input.status)
      ? clampZeroCap(999, Math.floor(input.status))
      : 0;
  const body = typeof input.body === "string" ? input.body : "";
  return bufferFrom(JSON.stringify({ status, body }), "utf8").toString("base64");
}

/** 脏 payload（非 JSON/null/数组/形状不对）一律回 {status:0, body:""}，不裸崩调用方。 */
export function decodeRelayResponsePayload(payload: string): { status: number; body: string } {
  try {
    const parsed = JSON.parse(bufferFrom(payload, "base64").toString("utf8")) as {
      status?: unknown;
      body?: unknown;
    } | null;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { status: 0, body: "" };
    }
    return {
      status:
        typeof parsed.status === "number" &&
        Number.isInteger(parsed.status) &&
        parsed.status >= 0 &&
        parsed.status <= 999
          ? parsed.status
          : 0,
      body: typeof parsed.body === "string" ? parsed.body : "",
    };
  } catch {
    return { status: 0, body: "" };
  }
}

// —— RelayService（平台最小控制面） ——

export interface RelayServiceOptions {
  host?: string;
  port?: number;
  /** 单帧上限（payload 解码后字节）；缺省 64 KiB。 */
  maxFrameBytes?: number;
  /** 每设备滑动窗口字节配额；缺省 1 MiB。 */
  quotaBytes?: number;
  /** 配额窗口；缺省 60 s。 */
  quotaWindowMs?: number;
  /** 每收件箱帧数帽；缺省 256，满时新帧明拒 429 relay-inbox-full。 */
  maxInboxFrames?: number;
  /** 每收件箱有效字节帽；缺省 4 MiB，满时同上明拒。 */
  maxInboxBytes?: number;
  /** 注册目录设备帽；缺省 4096，满时先逐出离线陈旧行、无可逐出明拒 429。 */
  maxDevices?: number;
  /** 时钟注入（用例定值）；缺省 Date.now。 */
  now?: () => number;
  /** 防重放守卫；缺省按注入时钟新建（窗口 120 s）。 */
  nonceGuard?: NonceGuard;
  /**
   * 测试钩子（正当用途：验收断言中继不可读）：每帧过境时回调帧的
   * 元数据＋payload 原样。生产装配不注入。
   */
  tap?: (frame: RelayFrame) => void;
}

interface DirectoryEntry {
  deviceId: string;
  publicKeyPem: string;
  candidates: string[];
  lastSeen: number;
}

interface RelayFailure {
  status: number;
  code: string;
  error: string;
}

const failure = httpFailure; /* D152 */

export class RelayService {
  private readonly options: RelayServiceOptions;
  private readonly now: () => number;
  private readonly nonceGuard: NonceGuard;
  private readonly maxFrameBytes: number;
  private readonly quotaBytes: number;
  private readonly quotaWindowMs: number;
  private readonly maxInboxFrames: number;
  private readonly maxInboxBytes: number;
  private readonly maxDevices: number;
  private readonly directory = new Map<string, DirectoryEntry>();
  private readonly inboxes = new Map<string, Array<{ frame: RelayFrame; bytes: number }>>();
  private readonly quotaUse = new Map<string, Array<{ at: number; bytes: number }>>();
  /** (from, frameId) 幂等账：帧 TTL 内同内容重投回 deduped、异内容 409。 */
  private readonly seenFrames = new Map<
    string,
    { to: string; kind: string; payloadHash: string; expiresAt: number }
  >();
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  private bound: { host: string; port: number } | null = null;

  constructor(options: RelayServiceOptions = {}) {
    this.options = options;
    const rawNow = options.now ?? Date.now;
    this.now = () => {
      const value = rawNow();
      return typeof value === "number" && Number.isFinite(value) ? value : Date.now();
    };
    this.nonceGuard = options.nonceGuard ?? new NonceGuard({ now: this.now });
    this.maxFrameBytes = nonNegativeIntOption(options.maxFrameBytes, DEFAULT_RELAY_MAX_FRAME_BYTES);
    this.quotaBytes = nonNegativeIntOption(options.quotaBytes, DEFAULT_RELAY_QUOTA_BYTES);
    this.quotaWindowMs = positiveIntOption(options.quotaWindowMs, DEFAULT_RELAY_QUOTA_WINDOW_MS);
    this.maxInboxFrames = positiveIntOption(options.maxInboxFrames, DEFAULT_MAX_INBOX_FRAMES);
    this.maxInboxBytes = positiveIntOption(options.maxInboxBytes, DEFAULT_MAX_INBOX_BYTES);
    this.maxDevices = positiveIntOption(options.maxDevices, DEFAULT_MAX_DEVICES);
  }

  /** 实际监听地址（start 后）；未启动为 null。 */
  address(): { host: string; port: number } | null {
    return boundAddress(this.bound); /* D152 */
  }

  start(): Promise<{ host: string; port: number }> {
    if (this.server) return promiseReject(new Error("RelayService: already started"));
    const host = this.options.host ?? "127.0.0.1";
    const port = this.options.port ?? 0;
    const server = createServer((req, res) => {
      void this.handle(req, res).catch(() => {
        if (!res.headersSent) {
          this.sendJson(res, 500, { ok: false, code: "internal-error", error: "internal error" });
        } else {
          res.destroy();
        }
      });
    });
    server.headersTimeout = 30_000;
    server.requestTimeout = 60_000;
    server.keepAliveTimeout = 5_000;
    server.maxConnections = 512;
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    this.server = server;
    return newPromise((resolve, reject) => {
      let settled = false;
      server.on("error", (cause) => {
        if (settled) return; // 已监听后的 socket 级错误不反噬服务引用
        settled = true;
        if (this.server === server) this.server = null;
        this.bound = null;
        reject(cause);
      });
      server.listen(port, host, () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          settled = true;
          if (this.server === server) this.server = null;
          reject(new Error("RelayService: unexpected listen address"));
          return;
        }
        settled = true;
        this.bound = { host: addr.address, port: addr.port };
        resolve(this.address()!);
      });
    });
  }

  /** 停止（幂等）：断开全部在连 socket 后关 server。 */
  stop(): Promise<void> {
    return stopHttpServer(this.server, this.sockets, () => { /* D152 */
      this.server = null;
      this.bound = null;
    });
  }

  /** 诊断面：当前注册目录设备数。 */
  registeredCount(): number {
    return this.directory.size;
  }

  /** 诊断面：某设备收件箱内未过期帧数（惰性清后计）。 */
  queuedFor(deviceId: string): number {
    return this.liveInbox(deviceId).length;
  }

  private sendJson(res: ServerResponse, status: number, body: unknown): void {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
  }

  private sendFailure(res: ServerResponse, f: RelayFailure): void {
    sendHttpFailure((r, s, b) => this.sendJson(r, s, b), res, f); /* D152 */
  }

  private readBody(req: IncomingMessage): Promise<Buffer> {
    return readHttpBody(req, MAX_RELAY_BODY_BYTES); /* D156 */
  }

  private parseJsonBody(body: Buffer): Record<string, unknown> {
    return parseJsonBodyShared(body, failure); /* D145 */
  }

  private signatureHeaders(req: IncomingMessage): {
    deviceId: string;
    tsRaw: string;
    nonce: string;
    sig: string;
  } {
    const deviceId = req.headers["x-botwork-device"];
    const tsRaw = req.headers["x-botwork-ts"];
    const nonce = req.headers["x-botwork-nonce"];
    const sig = req.headers["x-botwork-sig"];
    if (
      typeof deviceId !== "string" ||
      typeof tsRaw !== "string" ||
      typeof nonce !== "string" ||
      typeof sig !== "string"
    ) {
      throw failure(401, "request-malformed", "missing x-botwork-* signature headers");
    }
    if (
      deviceId.length === 0 ||
      deviceId.length > MAX_DEVICE_ID_CHARS ||
      !/^-?\d{1,15}$/.test(tsRaw) ||
      nonce.length === 0 ||
      nonce.length > MAX_NONCE_CHARS ||
      sig.length === 0 ||
      sig.length > MAX_SIGNATURE_CHARS
    ) {
      throw failure(401, "request-malformed", "x-botwork-* signature headers out of bounds");
    }
    return { deviceId, tsRaw, nonce, sig };
  }

  private verifyAndGuard(
    deviceId: string,
    publicKeyPem: string,
    req: IncomingMessage,
    url: URL,
    body: Buffer,
    headers: { tsRaw: string; nonce: string; sig: string },
  ): void {
    const payload = relaySignaturePayload({
      method: req.method ?? "",
      path: url.pathname + url.search,
      timestamp: Number(headers.tsRaw),
      nonce: headers.nonce,
      body,
    });
    if (!DeviceIdentity.verifyPayload(publicKeyPem, payload, headers.sig)) {
      throw failure(401, "signature-invalid", "request signature does not verify");
    }
    const verdict = this.nonceGuard.checkAndRecord(deviceId, Number(headers.tsRaw), headers.nonce);
    if (!verdict.ok) {
      throw failure(401, verdict.code, `request rejected: ${verdict.code}`);
    }
  }

  /**
   * 注册面认证：验签材料就是 body 里出示的公钥本身——能以该公钥的
   * 私钥对规范串签名即持有证明；另核 deviceId 与公钥派生一致、且与
   * 签名头自报一致，防拿他人公钥冒名登记。
   */
  private authenticateRegistration(
    req: IncomingMessage,
    url: URL,
    bodyRaw: Buffer,
    body: Record<string, unknown>,
  ): string {
    const headers = this.signatureHeaders(req);
    const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
    const publicKeyPem = typeof body.publicKeyPem === "string" ? body.publicKeyPem : "";
    if (!deviceId || !publicKeyPem) {
      throw failure(400, "request-malformed", "register requires deviceId and publicKeyPem");
    }
    if (deviceId.length > MAX_DEVICE_ID_CHARS || publicKeyPem.length > MAX_PUBLIC_KEY_PEM_CHARS) {
      throw failure(400, "request-malformed", "register deviceId/publicKeyPem out of bounds");
    }
    if (headers.deviceId !== deviceId) {
      throw failure(400, "relay-device-id-mismatch", "signature header device does not match body deviceId");
    }
    let derived: string;
    try {
      derived = deviceIdFromPublicKey(publicKeyPem);
    } catch {
      throw failure(400, "relay-device-key-invalid", "register publicKeyPem is not a valid Ed25519 public key");
    }
    if (derived !== deviceId) {
      throw failure(400, "relay-device-id-mismatch", "deviceId does not derive from the presented public key");
    }
    this.verifyAndGuard(deviceId, publicKeyPem, req, url, bodyRaw, headers);
    return deviceId;
  }

  /** 通用面认证：以注册目录公钥验签；过验后顺带刷新 lastSeen（在线即活）。 */
  private authenticate(req: IncomingMessage, url: URL, body: Buffer): string {
    const headers = this.signatureHeaders(req);
    const entry = this.directory.get(headers.deviceId);
    if (!entry) {
      throw failure(401, "device-unknown", `device ${headers.deviceId} is not registered with this relay`);
    }
    this.verifyAndGuard(headers.deviceId, entry.publicKeyPem, req, url, body, headers);
    entry.lastSeen = this.now();
    return headers.deviceId;
  }

  private liveInbox(deviceId: string): Array<{ frame: RelayFrame; bytes: number }> {
    const box = this.inboxes.get(deviceId);
    if (!box) return [];
    const now = this.now();
    const live = box.filter((entry) => entry.frame.expiresAt > now);
    if (live.length === 0) this.inboxes.delete(deviceId);
    else if (live.length !== box.length) this.inboxes.set(deviceId, live);
    return live;
  }

  /** 目录满时逐出离线陈旧行腾位；无可逐出回 false（调用方明拒）。 */
  private ensureDirectoryRoom(deviceId: string): boolean {
    if (this.directory.has(deviceId) || this.directory.size < this.maxDevices) return true;
    const now = this.now();
    for (const [id, entry] of this.directory) {
      if (now - entry.lastSeen > RELAY_ONLINE_WINDOW_MS) {
        this.directory.delete(id);
        this.quotaUse.delete(id);
        if (this.directory.size < this.maxDevices) return true;
      }
    }
    return this.directory.size < this.maxDevices;
  }

  /** 新收件箱键的 aggregate 帽：先清过期/空箱，仍满回 false。 */
  private ensureInboxRoom(deviceId: string): boolean {
    if (this.inboxes.has(deviceId) || this.inboxes.size < this.maxDevices) return true;
    for (const id of [...this.inboxes.keys()]) this.liveInbox(id);
    return this.inboxes.has(deviceId) || this.inboxes.size < this.maxDevices;
  }

  /** 幂等账有界：满时先清过期、再逐出最旧。 */
  private pruneSeenFrames(now: number): void {
    if (this.seenFrames.size < MAX_SEEN_FRAMES) return;
    for (const [key, seen] of this.seenFrames) {
      if (seen.expiresAt <= now) this.seenFrames.delete(key);
    }
    while (this.seenFrames.size >= MAX_SEEN_FRAMES) {
      const oldest = this.seenFrames.keys().next().value as string;
      this.seenFrames.delete(oldest);
    }
  }

  /** 滑动窗口配额：窗口内已用＋本次 ≤ 配额才记账放行；拒的不记账。 */
  private consumeQuota(deviceId: string, bytes: number): boolean {
    const now = this.now();
    const floor = now - this.quotaWindowMs;
    const recent = (this.quotaUse.get(deviceId) ?? []).filter((entry) => entry.at > floor);
    const used = recent.reduce((sum, entry) => sum + entry.bytes, 0);
    if (used + bytes > this.quotaBytes) {
      if (recent.length === 0) this.quotaUse.delete(deviceId);
      else this.quotaUse.set(deviceId, recent);
      return false;
    }
    recent.push({ at: now, bytes });
    this.quotaUse.set(deviceId, recent);
    return true;
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = newURL(req.url ?? "/", "http://relay.local");
      const method = (req.method ?? "GET").toUpperCase();
      const path = url.pathname;

      if (method === "POST" && path === "/rv/register") {
        const bodyRaw = await this.readBody(req);
        const body = this.parseJsonBody(bodyRaw);
        const deviceId = this.authenticateRegistration(req, url, bodyRaw, body);
        let candidates: string[] = [];
        if (body.candidates !== undefined) {
          if (
            !Array.isArray(body.candidates) ||
            body.candidates.length > MAX_CANDIDATES ||
            body.candidates.some(
              (c) => typeof c !== "string" || c.length > MAX_CANDIDATE_CHARS,
            )
          ) {
            throw failure(
              400,
              "request-malformed",
              `register candidates must be at most ${MAX_CANDIDATES} strings of at most ${MAX_CANDIDATE_CHARS} chars`,
            );
          }
          candidates = [...(body.candidates as string[])];
        }
        if (!this.ensureDirectoryRoom(deviceId)) {
          throw failure(429, "relay-directory-full", "relay directory is full");
        }
        const now = this.now();
        this.directory.set(deviceId, {
          deviceId,
          publicKeyPem: body.publicKeyPem as string,
          candidates,
          lastSeen: now,
        });
        this.sendJson(res, 200, { ok: true, deviceId, online: true, lastSeen: now });
        return;
      }

      if (method === "GET" && path === "/rv/lookup") {
        this.authenticate(req, url, bufferAlloc(0));
        const target = url.searchParams.get("deviceId") ?? "";
        if (!target || target.length > MAX_DEVICE_ID_CHARS) {
          throw failure(400, "request-malformed", "lookup requires a bounded ?deviceId=");
        }
        const entry = this.directory.get(target);
        if (!entry) {
          // 未知设备不报错崩：online:false、空候选、无公钥，如实回。
          this.sendJson(res, 200, {
            ok: true,
            deviceId: target,
            online: false,
            candidates: [],
            publicKeyPem: null,
          });
          return;
        }
        this.sendJson(res, 200, {
          ok: true,
          deviceId: target,
          online: this.now() - entry.lastSeen <= RELAY_ONLINE_WINDOW_MS,
          candidates: [...entry.candidates],
          publicKeyPem: entry.publicKeyPem,
        });
        return;
      }

      if (method === "POST" && path === "/rv/frames") {
        const bodyRaw = await this.readBody(req);
        const from = this.authenticate(req, url, bodyRaw);
        const body = this.parseJsonBody(bodyRaw);
        const frameId = typeof body.frameId === "string" ? body.frameId : "";
        const to = typeof body.to === "string" ? body.to : "";
        const kind = typeof body.kind === "string" ? body.kind : "";
        const payload = typeof body.payload === "string" ? body.payload : null;
        if (
          body.trafficClass !== undefined &&
          typeof body.trafficClass !== "string"
        ) {
          throw failure(400, "request-malformed", "frame trafficClass must be a string");
        }
        if (body.corr !== undefined && typeof body.corr !== "string") {
          throw failure(400, "request-malformed", "frame corr must be a string");
        }
        const trafficClass = typeof body.trafficClass === "string" ? body.trafficClass : "";
        const corr = typeof body.corr === "string" ? body.corr : undefined;
        if (!frameId || !to || !FRAME_KINDS.has(kind) || payload === null) {
          throw failure(
            400,
            "request-malformed",
            "frame requires frameId, to, kind (handshake-init/handshake-resp/request/response) and payload (opaque string)",
          );
        }
        if (
          frameId.length > MAX_FRAME_ID_CHARS ||
          to.length > MAX_DEVICE_ID_CHARS ||
          trafficClass.length > MAX_TRAFFIC_CLASS_CHARS ||
          (corr !== undefined && corr.length > MAX_CORR_CHARS)
        ) {
          throw failure(400, "request-malformed", "frame metadata out of bounds");
        }
        if (trimLowerCase(trafficClass) === "bulk") {
          throw failure(403, "relay-bulk-not-allowed", "bulk traffic must not use the relay");
        }
        // 服务对 payload 的全部接触止于此：量有效字节。不 parse、不
        // 转码、不改写——密文内容对中继构造上不可见。payload 是不
        // 透明串（握手 JSON 原文/请求 base64 两种现行形状），有效
        // 字节取 max(解码长, ceil(串字节长×3/4))：canonical base64
        // 与旧口径等值，非 base64/空白填充不再以 0 字节绕帽绕配额。
        if (payload.length > Math.floor((this.maxFrameBytes * 4) / 3) + 4) {
          throw failure(
            413,
            "relay-frame-too-large",
            `frame payload exceeds ${this.maxFrameBytes} bytes`,
          );
        }
        const padding = payload.endsWith("==") ? 2 : payload.endsWith("=") ? 1 : 0;
        const payloadBytes = Math.max(
          bufferFrom(payload, "base64").length,
          mathCeil((utf8ByteLength(payload) * 3) / 4) - padding,
        );
        if (payloadBytes > this.maxFrameBytes) {
          throw failure(
            413,
            "relay-frame-too-large",
            `frame payload is ${payloadBytes} bytes, exceeds ${this.maxFrameBytes}`,
          );
        }
        const now = this.now();
        // 幂等：发送方网络重试同 (from, frameId) 同内容不重复入箱/
        // 不重复记账；同 id 异内容明拒，防 id 复用串话。
        const payloadHash = createHash("sha256").update(payload, "utf8").digest("hex");
        const seenKey = `${from}\0${frameId}`;
        const seen = this.seenFrames.get(seenKey);
        if (seen && seen.expiresAt > now) {
          if (seen.to === to && seen.kind === kind && seen.payloadHash === payloadHash) {
            this.sendJson(res, 200, { ok: true, frameId, deduped: true });
            return;
          }
          throw failure(
            409,
            "relay-frame-id-conflict",
            `frameId ${frameId} was already used for a different frame`,
          );
        }
        if (seen) this.seenFrames.delete(seenKey);
        const box = this.liveInbox(to);
        const boxBytes = box.reduce((sum, entry) => sum + entry.bytes, 0);
        if (
          box.length >= this.maxInboxFrames ||
          boxBytes + payloadBytes > this.maxInboxBytes ||
          !this.ensureInboxRoom(to)
        ) {
          throw failure(429, "relay-inbox-full", `inbox for ${to} is full`);
        }
        if (!this.consumeQuota(from, payloadBytes)) {
          throw failure(
            429,
            "relay-quota-exceeded",
            `device ${from} exceeded ${this.quotaBytes} bytes per ${this.quotaWindowMs} ms`,
          );
        }
        const frame: RelayFrame = {
          frameId,
          from,
          to,
          kind: kind as RelayFrameKind,
          trafficClass,
          payload,
          ...(corr !== undefined ? { corr } : {}),
          receivedAt: now,
          expiresAt: now + RELAY_FRAME_TTL_MS,
        };
        box.push({ frame, bytes: payloadBytes });
        this.inboxes.set(to, box);
        this.pruneSeenFrames(now);
        this.seenFrames.set(seenKey, {
          to,
          kind,
          payloadHash,
          expiresAt: now + RELAY_FRAME_TTL_MS,
        });
        try {
          this.options.tap?.({ ...frame });
        } catch {
          // tap 是验收钩子：故障不反噬已落箱的投递事实（否则发送方
          // 见 500 重试成重复帧）。
        }
        this.sendJson(res, 200, { ok: true, frameId });
        return;
      }

      if (method === "GET" && path === "/rv/inbox") {
        const deviceId = this.authenticate(req, url, bufferAlloc(0));
        const frames = this.liveInbox(deviceId).map((entry) => entry.frame);
        this.inboxes.delete(deviceId);
        this.sendJson(res, 200, { ok: true, frames });
        return;
      }

      throw failure(404, "route-not-found", `no route for ${method} ${path}`);
    } catch (cause) {
      if (cause && typeof cause === "object" && "status" in cause && "code" in cause) {
        this.sendFailure(res, cause as RelayFailure);
        return;
      }
      throw cause;
    }
  }
}

// —— RelayDesktopAgent（桌面运行时侧中继代理） ——

export interface RelayRequest {
  /** 发起方 deviceId（中继目录已验的发送者）。 */
  deviceId: string;
  /** 传输信封里的路由元数据；非信封载荷时为空串。 */
  method: string;
  path: string;
  /** 不透明载荷字节（信封 body 解码后；解密/验签在 handler 内部）。 */
  body: Buffer;
}

export interface RelayHandlers {
  /** 握手发起帧 → 回握手响应 payload（原文不透明串，handler 内部即加密面）。 */
  onHandshakeInit: (
    init: string,
    fromDeviceId: string,
  ) => Promise<string> | string;
  /** 请求帧 → 响应（status＋body 原文；agent 负责信封打包回投）。 */
  onRequest: (req: RelayRequest) => Promise<{ status: number; body: string }>;
}

export type RelayFetchImpl = typeof fetch;

export interface RelayDesktopAgentOptions {
  /** RelayService 基地址，如 http://127.0.0.1:8797（无尾斜杠亦可）。 */
  serviceUrl: string;
  identity: DeviceIdentity;
  /** 本机信任名册：仅已配对且未吊销设备的帧才分发给 handlers。 */
  registry: DeviceRegistry;
  /** 预留注入面（客户端侧当前不做请求防重放登记；签名 nonce 每次随机）。 */
  nonceGuard?: NonceGuard;
  handlers: RelayHandlers;
  /** 本机连接候选（register 时上报，如直连地址列表）。 */
  candidates?: string[];
  /** 轮询间隔；缺省 1500 ms。 */
  pollIntervalMs?: number;
  /** 单次中继请求超时；缺省 15 s（挂死的中继不拖住轮询）。 */
  requestTimeoutMs?: number;
  fetchImpl?: RelayFetchImpl;
}

export class RelayDesktopAgent {
  private readonly serviceUrl: string;
  private readonly identity: DeviceIdentity;
  private readonly registry: DeviceRegistry;
  private readonly handlers: RelayHandlers;
  private readonly candidates: string[];
  private readonly pollIntervalMs: number;
  private readonly requestTimeoutMs: number;
  private readonly fetchImpl: RelayFetchImpl;
  private timer: ReturnType<typeof setInterval> | null = null;
  private pollInFlight: Promise<number> | null = null;

  constructor(options: RelayDesktopAgentOptions) {
    if (typeof options.serviceUrl !== "string" || options.serviceUrl.length === 0) {
      throw new Error("RelayDesktopAgent: serviceUrl is required");
    }
    this.serviceUrl = stripTrailingSlashes(options.serviceUrl) /* D191 */;
    this.identity = options.identity;
    this.registry = options.registry;
    this.handlers = options.handlers;
    this.candidates = (options.candidates ?? [])
      .filter((c) => typeof c === "string" && c.length <= MAX_CANDIDATE_CHARS)
      .slice(0, MAX_CANDIDATES);
    this.pollIntervalMs = Math.max(50, positiveIntOption(options.pollIntervalMs, 1500));
    this.requestTimeoutMs = positiveIntOption(
      options.requestTimeoutMs,
      DEFAULT_AGENT_REQUEST_TIMEOUT_MS,
    );
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    // nonceGuard 预留：签名请求由 signRelayHeaders 每次生成随机 nonce，
    // 防重放登记在服务侧；此处不消费，避免双面记账口径漂移。
    void options.nonceGuard;
  }

  /** 向中继登记本机（公钥＋持有证明签名＋候选）。 */
  async register(): Promise<void> {
    const body = JSON.stringify({
      deviceId: this.identity.deviceId,
      publicKeyPem: this.identity.publicKeyPem,
      candidates: this.candidates,
    });
    await this.signedRequest("POST", "/rv/register", body);
  }

  /** 开始周期轮询收件箱（定时器 unref，不拖住进程退出）；重复 start 无-op。 */
  start(): void {
    if (this.timer) return;
    void this.pollOnce().catch(() => undefined);
    this.timer = setIntervalValue(() => {
      void this.pollOnce().catch(() => undefined);
    }, this.pollIntervalMs);
    (this.timer as { unref?: () => void }).unref?.();
  }

  /** 停轮询（幂等）。 */
  stop(): void {
    if (this.timer) clearIntervalValue(this.timer);
    this.timer = null;
  }

  /**
   * 单轮排干＋分发（start 的周期体；用例可直接 await 定值驱动）。
   * 返回本轮分发的帧数。单帧 handler 失败只弃该帧、不拖垮整轮轮询。
   */
  async pollOnce(): Promise<number> {
    // 并发调用（定时轮询与慢 handler 重叠）合并为同一轮：不并行
    // 分发、不乱序回投；后到调用方拿到同一轮的分发计数。
    if (this.pollInFlight) return this.pollInFlight;
    const run = (async (): Promise<number> => {
      const data = await this.signedRequest("GET", "/rv/inbox", undefined);
      const frames = Array.isArray(data.frames)
        ? (data.frames as RelayFrame[]).slice(0, MAX_AGENT_FRAMES_PER_POLL)
        : [];
      let dispatched = 0;
      for (const frame of frames) {
        try {
          if (await this.dispatch(frame)) dispatched++;
        } catch {
          // handler 或回投失败：该帧已排干不重投（帧 TTL 口径下由发起方超时重试）。
        }
      }
      return dispatched;
    })();
    this.pollInFlight = run;
    try {
      return await run;
    } finally {
      if (this.pollInFlight === run) this.pollInFlight = null;
    }
  }

  private senderAllowed(from: string): boolean {
    const registry = this.registry as DeviceRegistry & {
      isAuthorized?: (deviceId: string) => boolean;
    };
    if (typeof registry.isAuthorized === "function") return registry.isAuthorized(from);
    const record = registry.get(from);
    return record !== undefined && record.status === "active";
  }

  /** 单帧分发：只搬运不透明 payload；handshake-resp/response 是发起侧的帧，本侧忽略。 */
  private async dispatch(frame: RelayFrame): Promise<boolean> {
    // 中继回来的帧形状不可信：字段有界、且必须 addressed to 本机
    // （跨设备帧不分发，防中继错投/伪造把他人指令落到本机 handler）。
    if (
      !frame ||
      typeof frame !== "object" ||
      typeof frame.from !== "string" ||
      frame.from.length === 0 ||
      frame.from.length > MAX_DEVICE_ID_CHARS ||
      frame.to !== this.identity.deviceId ||
      typeof frame.frameId !== "string" ||
      frame.frameId.length === 0 ||
      frame.frameId.length > MAX_FRAME_ID_CHARS ||
      typeof frame.payload !== "string" ||
      frame.payload.length > MAX_AGENT_PAYLOAD_CHARS ||
      !FRAME_KINDS.has(frame.kind)
    ) {
      return false;
    }
    if (!this.senderAllowed(frame.from)) return false;
    const trafficClass =
      typeof frame.trafficClass === "string" &&
      frame.trafficClass.length <= MAX_TRAFFIC_CLASS_CHARS &&
      trimLowerCase(frame.trafficClass) !== "bulk"
        ? frame.trafficClass
        : "signal";
    const respFrameId =
      frame.frameId.length <= MAX_FRAME_ID_CHARS - 5
        ? `${frame.frameId}:resp`
        : `resp-${createHash("sha256").update(frame.frameId, "utf8").digest("hex").slice(0, 32)}`;
    if (frame.kind === "handshake-init") {
      const responsePayload = await this.handlers.onHandshakeInit(frame.payload, frame.from);
      if (typeof responsePayload !== "string") return false;
      await this.postFrame({
        frameId: respFrameId,
        to: frame.from,
        kind: "handshake-resp",
        trafficClass,
        payload: responsePayload,
        corr: frame.frameId,
      });
      return true;
    }
    if (frame.kind === "request") {
      const envelope = parseRequestEnvelope(frame.payload);
      const result = await this.handlers.onRequest({
        deviceId: frame.from,
        method: envelope.method,
        path: envelope.path,
        body: envelope.body,
      });
      await this.postFrame({
        frameId: respFrameId,
        to: frame.from,
        kind: "response",
        trafficClass,
        payload: encodeRelayResponsePayload(result ?? { status: 0, body: "" }),
        corr: frame.frameId,
      });
      return true;
    }
    return false;
  }

  private async postFrame(input: {
    frameId: string;
    to: string;
    kind: RelayFrameKind;
    trafficClass: string;
    payload: string;
    corr: string;
  }): Promise<void> {
    await this.signedRequest("POST", "/rv/frames", JSON.stringify(input));
  }

  private async signedRequest(
    method: string,
    path: string,
    body: string | undefined,
  ): Promise<Record<string, unknown>> {
    const headers = signRelayHeaders(this.identity, {
      method,
      path,
      ...(body !== undefined ? { body } : {}),
    });
    const controller = typeof AbortController !== "undefined" ? newAbortController() : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = newPromise<never>((_resolve, reject) => {
      timer = setTimeoutValue(() => {
        controller?.abort();
        reject(
          new Error(
            `RelayDesktopAgent: ${method} ${path} timed out after ${this.requestTimeoutMs} ms`,
          ),
        );
      }, this.requestTimeoutMs);
    });
    try {
      const res = await promiseRace([
        this.fetchImpl(`${this.serviceUrl}${path}`, {
          method,
          headers:
            body !== undefined ? { ...headers, "content-type": "application/json" } : headers,
          ...(body !== undefined ? { body } : {}),
          ...(controller ? { signal: controller.signal } : {}),
        }),
        timeout,
      ]);
      const text = await promiseRace([this.readResponseText(res), timeout]);
      let parsed: Record<string, unknown> = {};
      try {
        const raw = JSON.parse(text) as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          parsed = raw as Record<string, unknown>;
        }
      } catch {
        // 非 JSON 响应按失败处理，下面统一抛错。
      }
      if (!res.ok || parsed.ok !== true) {
        throw new Error(
          `RelayDesktopAgent: ${method} ${path} failed with ${res.status} ` +
            `code=${typeof parsed.code === "string" ? parsed.code : "unknown"}`,
        );
      }
      return parsed;
    } finally {
      if (timer) clearTimeoutValue(timer);
    }
  }

  /** 响应体有界读取：超顶即断并抛错，不把中继的无限流读进内存。 */
  private async readResponseText(res: Response): Promise<string> {
    const reader = res.body?.getReader?.();
    if (!reader) {
      const text = await responseText(res);
      if (utf8ByteLength(text) > MAX_RELAY_RESPONSE_BYTES) {
        throw new Error(`RelayDesktopAgent: relay response exceeds ${MAX_RELAY_RESPONSE_BYTES} bytes`);
      }
      return text;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_RELAY_RESPONSE_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new Error(
            `RelayDesktopAgent: relay response exceeds ${MAX_RELAY_RESPONSE_BYTES} bytes`,
          );
        }
        chunks.push(Buffer.from(value));
      }
    }
    return bufferConcat(chunks).toString("utf8");
  }
}

/** request 帧传输信封拆封（agent 层）：见信封约定注释。 */
function parseRequestEnvelope(payload: string): { method: string; path: string; body: Buffer } {
  const decoded = bufferFrom(payload, "base64");
  try {
    const parsed = JSON.parse(decoded.toString("utf8")) as {
      method?: unknown;
      path?: unknown;
      body?: unknown;
    };
    if (
      parsed &&
      typeof parsed === "object" &&
      typeof parsed.method === "string" &&
      typeof parsed.path === "string" &&
      typeof parsed.body === "string"
    ) {
      return {
        method: parsed.method,
        path: parsed.path,
        body: bufferFrom(parsed.body, "base64"),
      };
    }
  } catch {
    // 非信封载荷：整段即不透明 body。
  }
  return { method: "", path: "", body: decoded };
}
