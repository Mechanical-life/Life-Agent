// 手机侧远程连接器（批 14）：把「连上自家桌面」收成一条带路径明示的
// 链路——LAN 直连优先、rendezvous 打洞次之、加密中继兜底，实时路径
// 全灭时降为异步队列。路径每次落定/切换都经 eventSink 发
// link/path-changed，不许静默换路（事件类型口径见 kernel/events.ts
// 批 14 块）；队列入队/排空分别发 link/async-queued /
// link/async-delivered。
// 保密口径：直连走 channel 的加密模式（/v1/session 握手＋信封，
// 签名对象＝线上密文字节）；中继走双层——内层请求先以批 13 签名
// 规范签好（桌面 handler 验签的对象是明文命令），再以 SecureSession
// 密封后经 relay 的 request 帧信封投递，中继只见密文（验收的 tap
// 拼串断言钉的是这一点）。
// 队列仅内存：持久化留形——本批队列只活在本进程内，进程死队列失，
// 不假装已落盘（产品面要承诺离线队列时须另接持久层，见 P2 登记）。

import { randomBytes } from "node:crypto";
import { isPlainObject } from "./is-plain-object.js"; /* D75 */
import { isBoundedString as boundedString, isPositiveFinite } from "./value-checks.js"; /* D121+D175 */
import { sleep } from "./sleep.js"; /* D124 */
import { stripTrailingSlashes } from "./strip-trailing-slashes.js"; /* D191 */
import { trimLowerCase } from "./trim-lower-case.js"; /* D195 */
import { clampOneCap } from "./clamp-one-cap.js"; /* D199 */
import { utf8ByteLength } from "./utf8-byte-length.js"; /* D203 */
import { encodeUriComponent } from "./encode-uri-component.js"; /* D212 */
import { promiseRace } from "./promise-race.js"; /* D222 */
import { newAbortController } from "./abort-controller.js"; /* D247 */
import { callIsolatedHook } from "./persist-guard.js"; /* D155 */
import { clearTimeoutValue } from "./clear-timeout-value.js"; /* D251 */
import { setTimeoutValue } from "./set-timeout-value.js"; /* D254 */
import { bufferFrom } from "./buffer-from.js"; /* D257 */
import { newPromise } from "./new-promise.js"; /* D259 */
import { arrayUnshift } from "./array-unshift.js"; /* D279 */
import { responseText } from "./response-text.js"; /* D313 */
import { signRemoteHeaders } from "./channel.js";
import type { DeviceIdentity } from "./identity.js";
import {
  decodeRelayResponsePayload,
  encodeRelayRequestPayload,
  signRelayHeaders,
  type RelayFrame,
} from "./relay.js";
import {
  beginSecureHandshake,
  type SecurePeer,
  type SecureResponse,
  type SecureSession,
} from "./secure-channel.js";

export type LinkPath = "direct" | "relay" | "async";
export type LinkEventSink = (type: string, data: Record<string, unknown>) => void;

export interface RemoteConnectorOptions {
  /** 手机本机设备身份（签名与握手的信任根）。 */
  identity: DeviceIdentity;
  /** 桌面目标：deviceId 钉扎核对＋名册公钥（握手验签材料）。 */
  desktop: SecurePeer;
  /** 桌面直连候选 base URL 列表（如 http://192.168.1.10:8797）。 */
  directCandidates?: string[];
  /** RelayService 基地址；缺省不走中继面。 */
  relayUrl?: string;
  eventSink?: LinkEventSink;
  /** 直连探测/握手超时；缺省 800 ms。 */
  directTimeoutMs?: number;
  /** 中继收件箱轮询间隔；缺省 250 ms。 */
  relayPollIntervalMs?: number;
  /** 中继响应（握手/命令）等待超时；缺省 4000 ms。 */
  relayResponseTimeoutMs?: number;
  /** 打洞尝试面（注入点）；缺省为对候选做 /v1/info 核对。 */
  punch?: (candidateBaseUrl: string) => Promise<boolean>;
  fetchImpl?: typeof fetch;
}

export interface RemoteCommandInput {
  instruction: string;
  sessionId?: string;
}

export type SendResult =
  | { status: "delivered"; sessionId: string; via: LinkPath }
  | { status: "queued"; queueDepth: number };

/** 连接器错误：code 逐项区分，调用方不靠文案匹配。 */
export class ConnectorError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "ConnectorError";
    this.code = code;
  }
}

interface QueuedCommand {
  command: RemoteCommandInput;
  trafficClass: "signal" | "bulk";
}

interface RelayHttpFailure extends Error {
  status?: number;
  code?: string;
  network?: boolean;
}

function normalizeBase(url: string): string {
  return stripTrailingSlashes(url) /* D191 */;
}

// loop109 深测收口常量：所有网络读有界有超时、缓冲/队列/候选有帽、
// 脏选项 fail-closed 回缺省（NaN 超时曾让等待永挂、poll=0 锤中继）。
const MAX_CANDIDATES = 16;
const MAX_BASE_URL_CHARS = 512;
// 中继收件箱一轮排干可达服务端收件箱帽量级（256 帧/4MiB 有效
// 字节），体帽须高于它否则真响应同批被整批拒读；直连 ack 另帽。
const MAX_RELAY_BODY_CHARS = 8 * 1024 * 1024;
const MAX_ACK_BODY_CHARS = 1024 * 1024;
const MAX_SMALL_BODY_CHARS = 64 * 1024;
const MAX_FRAME_PAYLOAD_CHARS = 2 * 1024 * 1024;
const MAX_BUFFER_FRAMES = 256;
const MAX_BUFFER_PAYLOAD_CHARS = 4 * 1024 * 1024;
const MAX_QUEUE_COMMANDS = 256;
const MAX_INSTRUCTION_BYTES = 256 * 1024;
const FRAME_KINDS: ReadonlySet<string> = new Set([
  "handshake-init",
  "handshake-resp",
  "request",
  "response",
]);

function clampTimeout(value: unknown, fallback: number, min: number, max: number): number {
  return isPositiveFinite(value) /* D175 */
    ? Math.min(max, Math.max(min, Math.floor(value)))
    : fallback;
}

/** 候选/中继基地址清洗：只认 http(s)、无凭据/query/fragment、长度有界。 */
function sanitizeBaseUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_BASE_URL_CHARS) {
    return null;
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (
    (url.protocol !== "http:" && url.protocol !== "https:") ||
    !url.hostname ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  ) {
    return null;
  }
  return normalizeBase(`${url.origin}${url.pathname}`);
}

function sanitizeCandidates(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) {
    const base = sanitizeBaseUrl(item);
    if (base && !out.includes(base)) out.push(base);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

export class RemoteConnector {
  private readonly identity: DeviceIdentity;
  private readonly desktop: SecurePeer;
  private readonly directCandidates: string[];
  private readonly relayUrl: string | null;
  private readonly eventSink: LinkEventSink | undefined;
  private readonly directTimeoutMs: number;
  private readonly relayPollIntervalMs: number;
  private readonly relayResponseTimeoutMs: number;
  private readonly punchFn: ((candidateBaseUrl: string) => Promise<boolean>) | null;
  private readonly fetchImpl: typeof fetch;

  private path: LinkPath | null = null;
  private session: SecureSession | null = null;
  private directBase: string | null = null;
  private relayRegistered = false;
  private relayBuffer: RelayFrame[] = [];
  private queue: QueuedCommand[] = [];
  private strikes = 0;
  private fallbackMs: number | null = null;
  private connecting: Promise<"direct" | "relay"> | null = null;
  private flushing: Promise<number> | null = null;

  constructor(options: RemoteConnectorOptions) {
    if (!isPlainObject(options)) {
      throw new ConnectorError("connector-config-invalid", "RemoteConnector: options must be an object");
    }
    const identity = options.identity;
    const desktop = options.desktop;
    if (
      !identity ||
      typeof identity !== "object" ||
      !boundedString(identity.deviceId, 128) ||
      typeof identity.signPayload !== "function" ||
      !isPlainObject(desktop) ||
      !boundedString(desktop.deviceId, 128) ||
      !/^[A-Za-z0-9._:-]+$/.test(desktop.deviceId) ||
      !boundedString(desktop.publicKeyPem, 4096)
    ) {
      throw new ConnectorError(
        "connector-config-invalid",
        "RemoteConnector: identity and desktop peer must be bounded and well-formed",
      );
    }
    this.identity = identity;
    this.desktop = desktop;
    this.directCandidates = sanitizeCandidates(options.directCandidates ?? []);
    if (options.relayUrl !== undefined && options.relayUrl !== null && options.relayUrl !== "") {
      const relayUrl = sanitizeBaseUrl(options.relayUrl);
      if (!relayUrl) {
        throw new ConnectorError(
          "connector-config-invalid",
          "RemoteConnector: relayUrl must be a bounded http(s) base URL",
        );
      }
      this.relayUrl = relayUrl;
    } else {
      this.relayUrl = null;
    }
    this.eventSink = typeof options.eventSink === "function" ? options.eventSink : undefined;
    this.directTimeoutMs = clampTimeout(options.directTimeoutMs, 800, 50, 30_000);
    this.relayPollIntervalMs = clampTimeout(options.relayPollIntervalMs, 250, 10, 60_000);
    this.relayResponseTimeoutMs = clampTimeout(options.relayResponseTimeoutMs, 4000, 100, 120_000);
    this.punchFn = typeof options.punch === "function" ? options.punch : null;
    this.fetchImpl = typeof options.fetchImpl === "function" ? options.fetchImpl : globalThis.fetch;
  }

  currentPath(): LinkPath | null {
    return this.path;
  }

  lastFallbackMs(): number | null {
    return this.fallbackMs;
  }

  queuedCount(): number {
    return this.queue.length;
  }

  consecutiveStrikes(): number {
    return this.strikes;
  }

  private emit(type: string, data: Record<string, unknown>): void {
    callIsolatedHook(this, () => this.eventSink, type, data); /* D155 */
  }

  private setPath(to: LinkPath, reason: string): void {
    const from = this.path ?? "none";
    if (from === to) return;
    this.path = to;
    this.emit("link/path-changed", { from, to, reason });
  }

  /**
   * 带超时的 fetch：AbortController 到点中止，且与竞速超时双收口——
   * 注入的 fetchImpl 即使忽略 signal 也不会让调用方永挂。
   */
  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    timeoutMs: number,
  ): Promise<Response> {
    const budget = clampTimeout(timeoutMs, 4000, 1, 120_000);
    const controller = newAbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = newPromise<never>((_resolve, reject) => {
      timer = setTimeoutValue(() => {
        controller.abort();
        const failure: RelayHttpFailure = new Error("RemoteConnector: request timed out");
        failure.network = true;
        failure.code = "relay-timeout";
        reject(failure);
      }, budget);
    });
    try {
      return await promiseRace([
        this.fetchImpl(url, { ...init, signal: controller.signal }),
        timeout,
      ]);
    } finally {
      if (timer) clearTimeoutValue(timer);
    }
  }

  /**
   * 有界读 JSON 体：超时覆盖 body 读取（不只响应头）、长度有帽、
   * 脏形状抛结构化错。优先 text() 以便量长；只有 json() 的注入
   * 实现走 json() 并对序列化长度设帽。
   */
  private async readBoundedJson(
    res: Response,
    timeoutMs: number,
    maxChars: number,
  ): Promise<unknown> {
    if (!res || typeof res !== "object") throw new Error("RemoteConnector: malformed response");
    const budget = clampTimeout(timeoutMs, 4000, 1, 120_000);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = newPromise<never>((_resolve, reject) => {
      timer = setTimeoutValue(() => {
        const failure: RelayHttpFailure = new Error("RemoteConnector: response body timed out");
        failure.network = true;
        failure.code = "relay-timeout";
        reject(failure);
      }, budget);
    });
    try {
      if (typeof res.text === "function") {
        const text = await promiseRace([responseText(res), timeout]);
        if (typeof text !== "string" || text.length > maxChars) {
          throw new Error("RemoteConnector: response body exceeds cap");
        }
        return JSON.parse(text) as unknown;
      }
      if (typeof res.json === "function") {
        const parsed = await promiseRace([res.json(), timeout]);
        if (JSON.stringify(parsed)?.length > maxChars) {
          throw new Error("RemoteConnector: response body exceeds cap");
        }
        return parsed;
      }
      throw new Error("RemoteConnector: malformed response");
    } finally {
      if (timer) clearTimeoutValue(timer);
    }
  }

  /** 单次中继 HTTP 请求预算：响应等待配置钳进 [1s, 30s]。 */
  private relayRequestTimeoutMs(): number {
    return Math.min(30_000, Math.max(1000, this.relayResponseTimeoutMs));
  }

  // —— 直连 ——

  /** /v1/info 核对：可达且 deviceId 与目标一致才认这条候选。 */
  private async probeInfo(base: string): Promise<boolean> {
    try {
      const res = await this.fetchWithTimeout(`${base}/v1/info`, { method: "GET" }, this.directTimeoutMs);
      if (!res.ok) return false;
      const body = await this.readBoundedJson(res, this.directTimeoutMs, MAX_SMALL_BODY_CHARS);
      return isPlainObject(body) && body.deviceId === this.desktop.deviceId;
    } catch {
      return false;
    }
  }

  /** 对一个已核对的候选建直连加密会话；成功返回 true 并落会话。 */
  private async establishDirect(base: string): Promise<boolean> {
    if (!(await this.probeInfo(base))) return false;
    try {
      const handle = beginSecureHandshake(this.identity, this.desktop);
      const body = JSON.stringify(handle.initiation());
      const res = await this.fetchWithTimeout(
        `${base}/v1/session`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            ...signRemoteHeaders(this.identity, { method: "POST", path: "/v1/session", body }),
          },
          body,
        },
        Math.max(this.directTimeoutMs, 2000),
      );
      if (!res.ok) return false;
      const payload = await this.readBoundedJson(
        res,
        Math.max(this.directTimeoutMs, 2000),
        MAX_SMALL_BODY_CHARS,
      );
      if (!isPlainObject(payload) || payload.ok !== true || !isPlainObject(payload.response)) {
        return false;
      }
      this.session = handle.complete(payload.response as unknown as SecureResponse);
      this.directBase = base;
      return true;
    } catch {
      return false;
    }
  }

  // —— 中继面（签名请求助手） ——

  private async relaySigned(
    method: string,
    path: string,
    body?: string,
    timeoutMs: number = this.relayRequestTimeoutMs(),
  ): Promise<Record<string, unknown>> {
    const headers = signRelayHeaders(this.identity, {
      method,
      path,
      ...(body !== undefined ? { body } : {}),
    });
    let res: Response;
    try {
      res = await this.fetchWithTimeout(
        `${this.relayUrl}${path}`,
        {
          method,
          headers: body !== undefined ? { ...headers, "content-type": "application/json" } : headers,
          ...(body !== undefined ? { body } : {}),
        },
        timeoutMs,
      );
    } catch (cause) {
      // 网络层/超时：统一标 network，postFrame 才可重试（同 frameId，
      // 服务端幂等账兜底）；不透传注入 fetch 的内部错文细节。
      const failure: RelayHttpFailure = new Error(
        `RemoteConnector: relay ${method} ${path} network failure`,
      );
      failure.network = true;
      failure.code =
        cause && typeof cause === "object" && (cause as RelayHttpFailure).code === "relay-timeout"
          ? "relay-timeout"
          : "relay-network-failed";
      throw failure;
    }
    const status =
      res && typeof res === "object" && typeof res.status === "number" && Number.isFinite(res.status)
        ? res.status
        : 0;
    let parsed: unknown;
    try {
      parsed = await this.readBoundedJson(res, timeoutMs, MAX_RELAY_BODY_CHARS);
    } catch (cause) {
      if (cause && typeof cause === "object" && (cause as RelayHttpFailure).network) throw cause;
      // 脏 JSON / null / 超帽：带 status 的明示失败，postFrame 不当
      // 网络错重试（曾回 null JSON 时同一帧被投 3 次）。
      const failure: RelayHttpFailure = new Error(
        `RemoteConnector: relay ${method} ${path} malformed response with ${status}`,
      );
      failure.status = status;
      failure.code = "relay-malformed-response";
      throw failure;
    }
    if (!isPlainObject(parsed)) {
      const failure: RelayHttpFailure = new Error(
        `RemoteConnector: relay ${method} ${path} malformed response with ${status}`,
      );
      failure.status = status;
      failure.code = "relay-malformed-response";
      throw failure;
    }
    if (status < 200 || status >= 300 || parsed.ok !== true) {
      const code = boundedString(parsed.code, 128) ? parsed.code : "unknown";
      if (code === "device-unknown") this.relayRegistered = false;
      const failure: RelayHttpFailure = new Error(
        `RemoteConnector: relay ${method} ${path} failed with ${status} code=${code}`,
      );
      failure.status = status;
      failure.code = code;
      throw failure;
    }
    return parsed;
  }

  private async relayRegister(): Promise<void> {
    if (!this.relayUrl) throw new ConnectorError("relay-not-configured", "no relayUrl assembled");
    const body = JSON.stringify({
      deviceId: this.identity.deviceId,
      publicKeyPem: this.identity.publicKeyPem,
      candidates: [],
    });
    await this.relaySigned("POST", "/rv/register", body);
    this.relayRegistered = true;
  }

  private async relayLookupCandidates(): Promise<string[]> {
    const path = `/rv/lookup?deviceId=${encodeUriComponent(this.desktop.deviceId)}`;
    const data = await this.relaySigned("GET", path);
    // 候选来自中继（不可信面）：scheme/形状/数量/去重一律清洗后
    // 才进 punch——曾 200 个含 file:/javascript:/元数据地址逐个试。
    return sanitizeCandidates(data.candidates);
  }

  /**
   * 帧投递（单帧重试口径）：网络错自动重试 2 次（共 3 次尝试）再判
   * 失败——单次尝试网络故障率 p 时整帧失败率 p³（p=0.2 时约 0.8%），
   * 这是中继回落成功率 ≥90% 量化目标的机制保障，不靠测试种子凑数
   * （批 14 协调者收口定版：原重试 1 次时期望成功率仅约 92%、种子
   * 间波动可跨 90% 线，实测曾出 88.3%，故加强机制而非挑种子）。
   * 429 是服务端明示超额，不重试、原样上抛供 strikes 计数。成功
   * 返回；失败抛带 code/status/network 的错。
   */
  private async postFrame(frame: {
    frameId: string;
    to: string;
    kind: string;
    trafficClass: string;
    payload: string;
    corr?: string;
  }): Promise<void> {
    if (frame.payload.length > MAX_FRAME_PAYLOAD_CHARS) {
      throw new ConnectorError("relay-frame-too-large", "RemoteConnector: relay frame payload exceeds cap");
    }
    const body = JSON.stringify(frame);
    let lastNetwork: unknown = null;
    let reregistered = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await this.relaySigned("POST", "/rv/frames", body);
        return;
      } catch (cause) {
        const failure = cause as RelayHttpFailure;
        // 服务端重启忘目录：重登记一次再投同一帧（frameId 不变，
        // 幂等账保证不重复执行），不永久卡在陈旧 relayRegistered。
        if (failure?.code === "device-unknown" && !reregistered) {
          reregistered = true;
          await this.relayRegister();
          attempt--;
          continue;
        }
        if (failure && typeof failure.status === "number") throw cause; // HTTP 明示失败（含 429）不重试
        lastNetwork = cause; // fetch 抛错＝网络层失败，重试吸收
      }
    }
    const failure: RelayHttpFailure = new Error(
      `RemoteConnector: relay frame ${frame.frameId} delivery failed after retry: ${String(lastNetwork)}`,
    );
    failure.network = true;
    failure.code = "relay-network-failed";
    throw failure;
  }

  /** 收件箱帧清洗：脏帧丢弃不毒化缓冲（曾 null 帧让等待面裸崩）。 */
  private sanitizeFrame(raw: unknown): RelayFrame | null {
    if (!isPlainObject(raw)) return null;
    if (
      !boundedString(raw.frameId, 512) ||
      !boundedString(raw.from, 512) ||
      !boundedString(raw.to, 512) ||
      typeof raw.kind !== "string" ||
      !FRAME_KINDS.has(raw.kind) ||
      typeof raw.payload !== "string" ||
      raw.payload.length > MAX_FRAME_PAYLOAD_CHARS ||
      (raw.corr !== undefined && !boundedString(raw.corr, 512))
    ) {
      return null;
    }
    return {
      frameId: raw.frameId,
      from: raw.from,
      to: raw.to,
      kind: raw.kind as RelayFrame["kind"],
      trafficClass: boundedString(raw.trafficClass, 64) ? raw.trafficClass : "signal",
      payload: raw.payload,
      ...(raw.corr !== undefined ? { corr: raw.corr } : {}),
      receivedAt:
        typeof raw.receivedAt === "number" && Number.isFinite(raw.receivedAt) ? raw.receivedAt : 0,
      expiresAt:
        typeof raw.expiresAt === "number" && Number.isFinite(raw.expiresAt) ? raw.expiresAt : 0,
    };
  }

  private async pollInboxOnce(timeoutMs: number = this.relayRequestTimeoutMs()): Promise<void> {
    try {
      const data = await this.relaySigned("GET", "/rv/inbox", undefined, timeoutMs);
      // 体已 1MiB 有界；处理上限放宽到 4096 帧，缓冲帽在下面
      // 逐出时优先保桌面帧——洪水帧不许把同批真响应挤掉。
      const rawFrames = Array.isArray(data.frames) ? data.frames.slice(0, 4096) : [];
      const now = Date.now();
      // 先清过期帧，再入新帧；缓冲帧数/字节双帽，超帽逐出最旧
      // 无关帧——洪水帧不许把真响应挤出内存或无限累积。
      this.relayBuffer = this.relayBuffer.filter(
        (f) => !(f.expiresAt > 0 && f.expiresAt <= now),
      );
      for (const raw of rawFrames) {
        const frame = this.sanitizeFrame(raw);
        if (frame) this.relayBuffer.push(frame);
      }
      let bytes = this.relayBuffer.reduce((n, f) => n + f.payload.length, 0);
      while (
        this.relayBuffer.length > MAX_BUFFER_FRAMES ||
        bytes > MAX_BUFFER_PAYLOAD_CHARS
      ) {
        let at = this.relayBuffer.findIndex((f) => f.from !== this.desktop.deviceId);
        if (at < 0) at = 0;
        const evicted = this.relayBuffer.splice(at, 1)[0];
        if (!evicted) break;
        bytes -= evicted.payload.length;
      }
    } catch {
      // 收件箱一轮拉不到不算链路终局：等下一轮（总超时在等待面收口）。
    }
  }

  /** 在收件箱（含缓冲）里等一帧：corr/kind 对位，总超时抛错。 */
  private async waitForFrame(
    predicate: (frame: RelayFrame) => boolean,
    timeoutMs: number,
    what: string,
  ): Promise<RelayFrame> {
    const budget = clampTimeout(timeoutMs, 4000, 1, 120_000);
    const deadline = Date.now() + budget;
    // 只认桌面发给本机的帧：中继/陌生人伪造同 corr 帧不进等待面
    // （内容层另有签名/信封校验，此处先钉 from/to）。
    const pinned = (frame: RelayFrame): boolean =>
      frame.from === this.desktop.deviceId &&
      frame.to === this.identity.deviceId &&
      predicate(frame);
    for (;;) {
      const at = this.relayBuffer.findIndex(pinned);
      if (at >= 0) return this.relayBuffer.splice(at, 1)[0]!;
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new ConnectorError("relay-response-timeout", `timed out waiting for ${what}`);
      }
      await this.pollInboxOnce(Math.min(this.relayRequestTimeoutMs(), remaining));
      const after = this.relayBuffer.findIndex(pinned);
      if (after >= 0) return this.relayBuffer.splice(after, 1)[0]!;
      const left = deadline - Date.now();
      if (left <= 0) {
        throw new ConnectorError("relay-response-timeout", `timed out waiting for ${what}`);
      }
      await sleep(clampOneCap(this.relayPollIntervalMs, left));
    }
  }

  /** 经中继建加密会话（connect 的第 ③ 路）：initiation JSON 作帧 payload 明文投递——
   *  握手材料（临时公钥＋签名）本就非秘密，秘密由握手后的会话密钥承载。 */
  private async establishRelaySession(forceRegister = false): Promise<boolean> {
    if (!this.relayUrl) return false;
    const startedAt = Date.now();
    try {
      // 服务端目录纯内存、重启即忘：connect 路径刚在 rendezvous
      // 登记过不重复；直连回落路径强制重登记，陈旧
      // relayRegistered 曾让回落永久 401。登记幂等、成本一 POST。
      if (forceRegister || !this.relayRegistered) await this.relayRegister();
      const handle = beginSecureHandshake(this.identity, this.desktop);
      const frameId = `hs-${randomBytes(8).toString("hex")}`;
      await this.postFrame({
        frameId,
        to: this.desktop.deviceId,
        kind: "handshake-init",
        trafficClass: "signal",
        payload: JSON.stringify(handle.initiation()),
      });
      const resp = await this.waitForFrame(
        (f) => f.kind === "handshake-resp" && f.corr === frameId,
        this.relayResponseTimeoutMs,
        "handshake-resp",
      );
      if (resp.payload.length > MAX_SMALL_BODY_CHARS) return false;
      let parsedResponse: unknown;
      try {
        parsedResponse = JSON.parse(resp.payload) as unknown;
      } catch {
        try {
          parsedResponse = JSON.parse(
            bufferFrom(resp.payload, "base64").toString("utf8"),
          ) as unknown;
        } catch {
          return false;
        }
      }
      if (!isPlainObject(parsedResponse)) return false;
      const response = parsedResponse as unknown as SecureResponse;
      this.session = handle.complete(response);
      this.directBase = null;
      // 回落耗时口径：中继会话建成耗时——connect 的第 ③ 路与直连发送
      // 失败后的回落共用此面记录，lastFallbackMs() 据此回读。
      this.fallbackMs = Date.now() - startedAt;
      return true;
    } catch {
      return false;
    }
  }

  private async punchCandidate(candidate: string): Promise<boolean> {
    const base = sanitizeBaseUrl(candidate);
    if (!base) return false;
    if (this.punchFn) {
      try {
        return await this.punchFn(base);
      } catch {
        return false;
      }
    }
    return this.probeInfo(base);
  }

  /**
   * 建链：① 直连候选逐个试 → ② 中继 rendezvous（register→lookup→
   * punch→直连）→ ③ 中继会话。三路全灭响亮抛错（不静默假装连上）。
   */
  /** 并发 connect 合并同一轮建链（曾双握手双登记、会话互相覆盖）。 */
  async connect(): Promise<"direct" | "relay"> {
    if (this.connecting) return this.connecting;
    const run = this.connectOnce();
    this.connecting = run;
    try {
      return await run;
    } finally {
      if (this.connecting === run) this.connecting = null;
    }
  }

  private async connectOnce(): Promise<"direct" | "relay"> {
    if (this.session && !this.session.isExpired() && (this.path === "direct" || this.path === "relay")) {
      return this.path;
    }
    // ① 直连候选
    for (const base of this.directCandidates) {
      if (await this.establishDirect(base)) {
        this.setPath("direct", "direct-candidate");
        return "direct";
      }
    }
    if (this.relayUrl) {
      // ② rendezvous：向中继登记自家 → 查桌面候选 → 打洞 → 直连
      try {
        await this.relayRegister();
        const candidates = await this.relayLookupCandidates();
        for (const candidate of candidates) {
          const base = normalizeBase(candidate);
          if (!(await this.punchCandidate(base))) continue;
          if (await this.establishDirect(base)) {
            this.setPath("direct", "via-rendezvous");
            return "direct";
          }
        }
      } catch {
        // rendezvous 不成不算终局：落第 ③ 路中继会话。
      }
      // ③ 中继会话
      if (await this.establishRelaySession()) {
        this.setPath("relay", "relay-handshake");
        return "relay";
      }
    }
    throw new ConnectorError(
      "connect-failed",
      "RemoteConnector: direct, rendezvous and relay paths all failed",
    );
  }

  // —— 发送 ——

  private enqueue(command: RemoteCommandInput, trafficClass: "signal" | "bulk"): SendResult {
    if (this.queue.length >= MAX_QUEUE_COMMANDS) {
      throw new ConnectorError(
        "async-queue-full",
        `RemoteConnector: async queue is full (${MAX_QUEUE_COMMANDS}); command was not queued`,
      );
    }
    this.queue.push({ command, trafficClass });
    const queueDepth = this.queue.length;
    this.emit("link/async-queued", { queueDepth });
    return { status: "queued", queueDepth };
  }

  private async sendViaDirect(command: RemoteCommandInput): Promise<SendResult> {
    const session = this.session!;
    const base = this.directBase!;
    const plain = JSON.stringify(command);
    const wireBody = JSON.stringify(session.seal(plain));
    const res = await this.fetchWithTimeout(
      `${base}/v1/command`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-botwork-session": session.sessionId,
          ...signRemoteHeaders(this.identity, { method: "POST", path: "/v1/command", body: wireBody }),
        },
        body: wireBody,
      },
      Math.max(this.directTimeoutMs, this.relayResponseTimeoutMs),
    );
    let payload: unknown;
    try {
      payload = await this.readBoundedJson(
        res,
        Math.max(this.directTimeoutMs, this.relayResponseTimeoutMs),
        MAX_ACK_BODY_CHARS,
      );
    } catch (cause) {
      if (!res.ok) {
        throw new ConnectorError(
          "command-failed",
          `RemoteConnector: direct command failed with ${res.status}`,
        );
      }
      // 200 但体脏/超帽/读超时：命令可能已执行——明示结果未知，
      // 绝不回落中继重发（曾脏响应触发中继二次执行）。
      throw new ConnectorError(
        "command-outcome-unknown",
        "RemoteConnector: direct command response was malformed; outcome unknown, not resent",
      );
    }
    if (!res.ok) {
      throw new ConnectorError(
        isPlainObject(payload) && boundedString(payload.code, 128)
          ? payload.code
          : "command-failed",
        `RemoteConnector: direct command failed with ${res.status}`,
      );
    }
    // 成功回执必须是本会话密封信封：明文 200 可被 LAN 中间人伪造
    // 「已投递」，桌面成功响应恒为 {encrypted:true, envelope}。
    let result: unknown;
    try {
      if (!isPlainObject(payload) || payload.encrypted !== true || !isPlainObject(payload.envelope)) {
        throw new Error("unencrypted ack");
      }
      result = JSON.parse(
        session.open(payload.envelope as unknown as Parameters<SecureSession["open"]>[0]).toString("utf8"),
      ) as unknown;
    } catch {
      throw new ConnectorError(
        "command-outcome-unknown",
        "RemoteConnector: direct command ack was not a valid sealed envelope; outcome unknown, not resent",
      );
    }
    if (!isPlainObject(result) || result.ok !== true || !(typeof result.sessionId === "string" && result.sessionId.length <= 512)) {
      throw new ConnectorError(
        "command-outcome-unknown",
        "RemoteConnector: direct command ack shape invalid; outcome unknown, not resent",
      );
    }
    return {
      status: "delivered",
      sessionId: result.sessionId,
      via: "direct",
    };
  }

  private async sendViaRelay(
    command: RemoteCommandInput,
    trafficClass: "signal" | "bulk",
  ): Promise<SendResult> {
    const session = this.session!;
    const plain = JSON.stringify(command);
    const inner = JSON.stringify({
      headers: signRemoteHeaders(this.identity, { method: "POST", path: "/v1/command", body: plain }),
      body: plain,
    });
    const sealedBytes = bufferFrom(JSON.stringify(session.seal(inner)), "utf8");
    const frameId = `rq-${randomBytes(8).toString("hex")}`;
    try {
      await this.postFrame({
        frameId,
        to: this.desktop.deviceId,
        kind: "request",
        trafficClass,
        payload: encodeRelayRequestPayload({ method: "POST", path: "/v1/command", body: sealedBytes }),
      });
    } catch (cause) {
      const failure = cause as RelayHttpFailure;
      const isQuota = failure?.code === "relay-quota-exceeded" || failure?.status === 429;
      const isNetwork = failure?.network === true;
      if (isQuota || isNetwork) {
        this.strikes++;
        if (this.strikes >= 3) {
          this.setPath("async", "relay-over-limit");
          return this.enqueue(command, trafficClass);
        }
        throw new ConnectorError(
          isQuota ? "relay-quota-exceeded" : "relay-network-failed",
          `RemoteConnector: relay delivery failed (strike ${this.strikes}/3)`,
        );
      }
      throw cause;
    }
    this.strikes = 0; // 任一成功清零
    const respFrame = await this.waitForFrame(
      (f) => f.kind === "response" && f.corr === frameId,
      this.relayResponseTimeoutMs,
      "command response",
    );
    const decoded = decodeRelayResponsePayload(respFrame.payload);
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(decoded.body) as unknown;
    } catch {
      // 非 JSON 响应体：下面按状态码处理。
    }
    if (decoded.status !== 200) {
      // 错误面允许明文（桌面无会话时只能明文回错码，口径钉死于
      // runtime）；status=0 是脏信封，命令可能已执行，结果未知。
      if (decoded.status === 0) {
        throw new ConnectorError(
          "command-outcome-unknown",
          "RemoteConnector: relay command response envelope malformed; outcome unknown, not resent",
        );
      }
      let code = "command-failed";
      if (isPlainObject(parsed) && boundedString(parsed.code, 128)) code = parsed.code;
      else if (isPlainObject(parsed) && parsed.encrypted === true && isPlainObject(parsed.envelope)) {
        try {
          const inner = JSON.parse(
            session.open(parsed.envelope as unknown as Parameters<SecureSession["open"]>[0]).toString("utf8"),
          ) as unknown;
          if (isPlainObject(inner) && boundedString(inner.code, 128)) code = inner.code;
        } catch {
          // 开封失败仍按状态码明示失败，不升级为结果未知（非 200）。
        }
      }
      throw new ConnectorError(
        code,
        `RemoteConnector: relay command failed with status ${decoded.status}`,
      );
    }
    // 成功回执必须是本会话密封信封：中继只见密文的口径下，明文
    // 200 ack 等于允许中继/陌生人伪造「已投递」。
    let result: unknown;
    try {
      if (!isPlainObject(parsed) || parsed.encrypted !== true || !isPlainObject(parsed.envelope)) {
        throw new Error("unencrypted ack");
      }
      result = JSON.parse(
        session.open(parsed.envelope as unknown as Parameters<SecureSession["open"]>[0]).toString("utf8"),
      ) as unknown;
    } catch {
      throw new ConnectorError(
        "command-outcome-unknown",
        "RemoteConnector: relay command ack was not a valid sealed envelope; outcome unknown, not resent",
      );
    }
    if (!isPlainObject(result) || result.ok !== true || !(typeof result.sessionId === "string" && result.sessionId.length <= 512)) {
      throw new ConnectorError(
        "command-outcome-unknown",
        "RemoteConnector: relay command ack shape invalid; outcome unknown, not resent",
      );
    }
    return {
      status: "delivered",
      sessionId: result.sessionId,
      via: "relay",
    };
  }

  /** 命令清洗：只转发 instruction/sessionId 两字段，脏形状明拒不入队。 */
  private sanitizeCommand(command: RemoteCommandInput): RemoteCommandInput {
    if (
      !isPlainObject(command) ||
      typeof command.instruction !== "string" ||
      command.instruction.trim() === "" ||
      utf8ByteLength(command.instruction) > MAX_INSTRUCTION_BYTES ||
      (command.sessionId !== undefined &&
        !(typeof command.sessionId === "string" && command.sessionId.length <= 512))
    ) {
      throw new ConnectorError(
        "command-invalid",
        "RemoteConnector: command.instruction must be a non-empty bounded string",
      );
    }
    return command.sessionId !== undefined
      ? { instruction: command.instruction, sessionId: command.sessionId }
      : { instruction: command.instruction };
  }

  private normalizeTrafficClass(
    value: { trafficClass?: "signal" | "bulk" } | undefined,
  ): "signal" | "bulk" {
    const raw = value?.trafficClass;
    if (raw === undefined) return "signal";
    if (typeof raw === "string") {
      const normalized = trimLowerCase(raw);
      if (normalized === "signal" || normalized === "bulk") return normalized;
    }
    throw new ConnectorError(
      "traffic-class-invalid",
      "RemoteConnector: trafficClass must be signal or bulk",
    );
  }

  async sendCommand(
    command: RemoteCommandInput,
    options?: { trafficClass?: "signal" | "bulk" },
  ): Promise<SendResult> {
    const clean = this.sanitizeCommand(command);
    const trafficClass = this.normalizeTrafficClass(options);
    if (trafficClass === "bulk" && this.path !== "direct") {
      // bulk 绝不碰中继/队列：当前非 direct 时先（在尚未建链的情况下）
      // 试建链，建成 direct 才发，否则响亮拒绝 relay-bulk-not-allowed。
      if (this.currentPath() === null) await this.connect();
      if (this.currentPath() !== "direct") {
        throw new ConnectorError(
          "relay-bulk-not-allowed",
          "RemoteConnector: bulk traffic must not use the relay path",
        );
      }
    }
    if (this.currentPath() === "async") {
      return this.enqueue(clean, trafficClass);
    }
    if (!this.session || this.session.isExpired() || this.currentPath() === null) {
      await this.connect();
      if (this.currentPath() === "async") return this.enqueue(clean, trafficClass);
    }
    // 会话刷新后路径可能已换（direct 过期重建成 relay）：bulk 闸
    // 在真正分发前再核一次，不靠入口时点的旧路径。
    if (trafficClass === "bulk" && this.currentPath() !== "direct") {
      throw new ConnectorError(
        "relay-bulk-not-allowed",
        "RemoteConnector: bulk traffic must not use the relay path",
      );
    }
    if (this.currentPath() === "direct") {
      try {
        return await this.sendViaDirect(clean);
      } catch (cause) {
        // HTTP 明示失败（业务/认证错误）不回落：回落只吸收网络层失败
        // （fetch 抛错/超时中止）。ConnectorError 均为 HTTP 面错误，
        // 含 command-outcome-unknown（可能已执行，绝不重发）。
        if (cause instanceof ConnectorError) throw cause;
        if (trafficClass === "bulk") {
          throw new ConnectorError(
            "relay-bulk-not-allowed",
            "RemoteConnector: bulk traffic must not fall back to the relay path",
          );
        }
        // 网络层失败 → 回落中继：记 t0、建中继会话、换路明示、重发本条。
        const t0 = Date.now();
        if (!this.relayUrl || !(await this.establishRelaySession(true))) {
          throw cause;
        }
        this.fallbackMs = Date.now() - t0;
        this.setPath("relay", "direct-failed");
        return this.sendViaRelay(clean, trafficClass);
      }
    }
    // relay 路
    return this.sendViaRelay(clean, trafficClass);
  }

  /**
   * 排空异步队列：先试重建链（直连或中继任一），建成后 FIFO 逐条
   * 投递；全成发 link/async-delivered 并回条数。仍不通则队列保留、回 0。
   */
  /** 并发 flush 合并同一轮排空，FIFO 与计数不被双轮打乱。 */
  async flushQueue(): Promise<number> {
    if (this.flushing) return this.flushing;
    const run = this.flushQueueOnce();
    this.flushing = run;
    try {
      return await run;
    } finally {
      if (this.flushing === run) this.flushing = null;
    }
  }

  private async flushQueueOnce(): Promise<number> {
    if (this.queue.length === 0) return 0;
    if (this.path === "async" || !this.session || this.session.isExpired()) {
      // 强制重建：清掉 async 标记让 connect 真正重走三路。
      if (this.path === "async") this.path = null;
      this.session = null;
      try {
        await this.connect();
      } catch {
        // 仍不通：队列保留。path 若曾是 async 已被清，恢复标记以便
        // 后续 sendCommand 继续入队而非反复建链。
        this.path = "async";
        return 0;
      }
    }
    let delivered = 0;
    while (this.queue.length > 0) {
      // 先摘队首再投：投递途中若再降级，sendCommand 自行把该条入队
      // （恰好一次），不会与队首原件重复。
      const head = this.queue.shift()!;
      let result: SendResult;
      try {
        result = await this.sendCommand(head.command, { trafficClass: head.trafficClass });
      } catch {
        arrayUnshift(this.queue, head); // 中途又断：放回队首，剩余队列保留。
        break;
      }
      if (result.status !== "delivered") break; // 已被 sendCommand 重新入队，停。
      delivered++;
    }
    if (delivered > 0 && this.queue.length === 0) {
      this.emit("link/async-delivered", { count: delivered });
    }
    return delivered;
  }
}
