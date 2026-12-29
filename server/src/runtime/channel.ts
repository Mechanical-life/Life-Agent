// 设备直连通道（批 13）：局域网优先的遥控连入面，node:http 零依赖。
// 端点（/v1）：
//   GET  /v1/info          未认证发现面：桌面运行时名/版本/设备 id/指纹
//                          ——手机连入前先核对「是自家那台」，指纹供钉扎；
//                          不含任何秘密（公钥指纹本就是公开面）。
//   POST /v1/pair/request  凭配对码挂 pending（双向确认的手机侧一半）；
//                          配对码的发码面只在桌面本地 API（devices.ts），
//                          本通道绝不提供远程发码端点——能远程发码等于没码。
//   GET  /v1/pair/status   手机轮询配对结果（requestId 为 128-bit 随机
//                          值，兼作轮询凭据；gone 不区分被拒/过期/未知）。
//   POST /v1/command       已配对设备签名请求：向运行时下指令（装配侧
//                          注入 onCommand；未注入时响亮回 command-not-configured）。
//   GET  /v1/progress      已配对设备签名请求：看某工作会话进度（事件
//                          日志只读投影，最近 50 条）。
//   GET  /v1/roster        已配对设备签名请求：信任名册可查（不含私钥，
//                          公钥为验签材料本就公开）。
//   —— 身体 B4（2026-11-29）新增 ——
//   POST /v1/phone/frame   已配对设备签名请求：手机屏帧推入五官
//                          PushedFrameStore 的 phone 源（推入不产
//                          生观看权；secureSurface 自报安全屏时跳
//                          过并明示；同设备 1s 节流）。
//   GET  /v1/approvals     已配对设备签名请求：待批列表（手机视
//                          图经 PhoneApprovalBridge 消毒）。
//   GET  /v1/approvals/watch 长轮询：revision 变即回新列表、到点
//                          回空；每设备 1 条/全服 32 条上限，挂起
//                          期间吊销复查穿透。
//   POST /v1/approvals/resolve 已配对设备签名请求：经桥转
//                          InterruptHub.resume 落定（approver 记
//                          device:<id>；edit 不收、指回桌面/Web）。
//   —— 身体 B5（2026-11-30）新增 ——
//   GET  /v1/phone/actions 已配对设备签名请求：本设备可领的已
//                          批手机动作（PhoneActionBridge 队列）。
//   GET  /v1/phone/actions/watch 长轮询：动作队列 revision 变
//                          即回可领列表（投递面；与审批 watch
//                          同资源纪律、独立计数）。
//   POST /v1/phone/actions/claim 领取一个动作（单领先到者胜，
//                          领后起执行租约）。
//   POST /v1/phone/actions/result 回报执行结果＋动作后观察（桥
//                          内断言 verify；安全屏落 blocked 明示）。
//   GET  /v1/phone/tasks   已配对设备签名请求：长程面（目标账
//                          本＋在飞 run 的手机投影＋接续点）。
//   GET  /v1/phone/tasks/watch 长轮询：长程面 revision 变即回
//                          新投影。
//   POST /v1/phone/tasks/control 主人设备对活 run 的 pause/
//                          resume/cancel（签名即主人指令、落
//                          审计；控制面未装配响亮回 501）。
//   POST /v1/pair/issue、GET /v1/pair/pending、POST /v1/pair/
//   confirm、/v1/pair/reject、/v1/roster/revoke
//                          桌面配对控制面：仅 desktopControl 开启
//                          时存在且只认 loopback 来源（发码/确认/
//                          吊销是本机用户动作，远程可达等于没门）。
//   POST /v1/session       已配对设备签名请求（批 14）：以批 13 签名
//                          认证护送握手 initiation（body 即 initiation
//                          JSON），服务端 accept 后将会话存入内部会话
//                          表，回 response JSON——公钥/签名非秘密，此
//                          程明文；此后凭会话走加密模式（见下）。
// 已签请求规范（客户端助手与服务端校验共用本文件的规范串函数）：
//   请求头 x-botwork-device / x-botwork-ts / x-botwork-nonce / x-botwork-sig；
//   签名对象＝规范串 "botwork-remote-v1\n<METHOD>\n<path+query>\n<ts>\n
//   <nonce>\n<sha256(body) hex>"，经 DeviceIdentity 的域隔离签名面签署、
//   以名册内该设备公钥验签。校验序钉死：设备入册 → 未吊销（吊销即时
//   失效，每请求现查名册）→ 验签 → 时间窗＋nonce 防重放登记。错误码
//   逐项区分：device-unknown / device-revoked / signature-invalid /
//   request-expired / replay-detected / request-malformed，不静默。
// 传输层口径（批 14 更新，P2-13-04 收口）：通道为 HTTP＋签名认证，
// 批 14 起支持端到端加密模式（secure-channel.ts：配对 Ed25519 身份
// 握手＋AES-256-GCM 信封）——POST /v1/session 建会话后，command/
// progress/roster 带 x-botwork-session 头即走加密模式：先签名认证
// （签名对象仍是线上密文字节，先签后解，防重放口径不变），会话须
// 存在、未过期且与认证设备同属一台，否则 401 session-invalid；POST
// 的 body 须为 SealedEnvelope JSON，解出明文后走原逻辑，响应体改为
// seal 后的 {encrypted:true, envelope} JSON。progress/roster 是 GET
// 无请求体：加密模式下只加密响应——请求本就无内容可加密，此口径钉
// 死于此，不假装请求侧也加密。明文模式仅在 secure:"optional"（缺省，
// 批 13 行为）下存在；secure:"required" 时 command 无会话头的请求
// 响亮回 501 secure-required，不许静默明文执行。

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Socket } from "node:net";
import type { EventLog } from "../kernel/event-log.js";
import { recentProgressEvents } from "../kernel/events.js"; /* D172 */
import { NonceGuard, PairingError, type DeviceRegistry, type PairingService } from "./devices.js";
import { boundAddress, httpFailure, readHttpBody, sendHttpFailure, stopHttpServer } from "./http-server-shared.js"; /* D152+D156 */
import { DeviceIdentity, signaturePayload, signedHeaders } from "./identity.js";
import { sniffImageFormat } from "./image-normalize.js";
import { parseJsonBody as parseJsonBodyShared } from "./json-body.js"; /* D145 */
import type { PushedFrameStore } from "./pushed-sources.js";
import {
  InterruptError,
  RESUME_DECISIONS,
  type PhoneApprovalBridge,
  type ResumeDecision,
} from "./phone-approvals.js";
import {
  PhoneActionError,
  type PhoneActionBridge,
  type PhoneActionReportStatus,
  type PhoneObservation,
} from "./phone-actions.js";
import {
  PhoneTaskError,
  PHONE_TASK_CONTROL_ACTIONS,
  type PhoneTaskBridge,
  type PhoneTaskControlAction,
} from "./phone-tasks.js";
import {
  acceptSecureHandshake,
  type SealedEnvelope,
  type SecureInitiation,
  type SecureSession,
} from "./secure-channel.js";
import { errorMessage } from "./value-checks.js"; /* D184 */
import { bufferAlloc } from "./buffer-alloc.js"; /* D221 */
import { promiseReject } from "./promise-reject.js"; /* D224 */
import { newURL } from "./new-url.js"; /* D249 */
import { clearIntervalValue } from "./clear-interval-value.js"; /* D250 */
import { clearTimeoutValue } from "./clear-timeout-value.js"; /* D251 */
import { setIntervalValue } from "./set-interval-value.js"; /* D252 */
import { setTimeoutValue } from "./set-timeout-value.js"; /* D254 */
import { bufferFrom } from "./buffer-from.js"; /* D257 */
import { newPromise } from "./new-promise.js"; /* D259 */
import { getSessionId } from "./get-session-id.js"; /* D306 */

/** 通道协议版本（/v1 路径与 info 面同值；不兼容变更才升）。 */
export const CHANNEL_PROTOCOL_VERSION = 1;
/** 请求体上限（指令是文本面，1 MiB 足够；超限 413 响亮拒绝）。 */
export const MAX_CHANNEL_BODY_BYTES = 1_048_576;
/**
 * 手机帧端点的请求体上限（身体 B4）：帧本体上限与 faces 推帧面
 * 同口径 10MB，base64 后约 13.4MB 再加 JSON 外壳——只对 frame
 * 路由放宽，其余路由仍走 1 MiB 上限。
 */
export const MAX_PHONE_FRAME_BODY_BYTES = 14 * 1024 * 1024;
/** 手机帧本体上限（与 faces /api/senses/frames 同口径）。 */
export const MAX_PHONE_FRAME_BYTES = 10 * 1024 * 1024;
/** 手机帧缺省最小推送间隔（同设备两帧之间；快于此回 skipped）。 */
export const DEFAULT_PHONE_FRAME_MIN_INTERVAL_MS = 1_000;
/** watch 长轮询缺省/上限时长（到点回空、客户端立即重连）。 */
export const DEFAULT_WATCH_TIMEOUT_MS = 30_000;
export const MAX_WATCH_TIMEOUT_MS = 60_000;
/** watch 并发上限：每设备 1 条、全服 32 条（Fable 复核 2026-11-29 采纳）。 */
export const MAX_WATCHES_PER_DEVICE = 1;
export const MAX_WATCHES_TOTAL = 32;
/** watch 挂起期间复查设备吊销的间隔（吊销即时生效要穿透长轮询）。 */
export const WATCH_REVOKE_RECHECK_MS = 5_000;

/**
 * loopback 来源判定（桌面控制面的唯一门）：127.0.0.0/8 全段、
 * ::1、以及双栈下 IPv4 回环的映射形态 ::ffff:127.x.x.x 都算
 * （Fable 复核 2026-11-29 #1.1：漏掉映射形态会把本机 IPv4
 * 客户端误判为远程）。判定对象是 TCP 对端地址，不看任何头
 * （X-Forwarded-For 等头可伪造，永不作准入依据）。
 */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  if (address === "::1") return true;
  const v4 = address.startsWith("::ffff:") ? address.slice("::ffff:".length) : address;
  const parts = v4.split(".");
  if (parts.length !== 4 || parts[0] !== "127") return false;
  return parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

const SIGNATURE_FORMAT = "botwork-remote-v1";

export interface RemoteCommand {
  instruction: string;
  /** 续聊时带目标会话；缺省由处理器新建会话。 */
  sessionId?: string;
}

export interface RemoteCommandContext {
  /** 下指令的已配对设备 id（名册已验）。 */
  deviceId: string;
}

export type RemoteCommandHandler = (
  command: RemoteCommand,
  context: RemoteCommandContext,
) => Promise<{ sessionId: string }> | { sessionId: string };

export interface ChannelDesktopInfo {
  name: string;
  version: string;
  deviceId: string;
  fingerprint: string;
  /**
   * 桌面 Ed25519 公钥 PEM（身体 B4 补）：公钥本就是公开材料
   * （/v1/info 与配对完成回执随桌面信息出示）——手机端完成
   * E2E 握手时要拿它验桌面 response 的签名，没有它握手只
   * 能单边验。缺省缺席（旧装配不带时 info 面与此前一致）。
   */
  publicKeyPem?: string;
}

export interface DeviceChannelOptions {
  pairing: PairingService;
  registry: DeviceRegistry;
  desktop: ChannelDesktopInfo;
  /** 进度面数据源；缺省不装配——progress 端点响亮回 progress-not-configured。 */
  events?: Pick<EventLog, "readSession">;
  /** 指令处理器（装配侧注入，如接 AgentLoop 的提交面）；缺省同上响亮回错。 */
  onCommand?: RemoteCommandHandler;
  /** 防重放守卫；缺省新建（窗口 120s）。 */
  nonceGuard?: NonceGuard;
  /**
   * 本机设备身份（批 14，加密模式的服务端一半）：/v1/session 握手以
   * 此身份签 response。缺省不装配——会话端点响亮回 secure-not-configured，
   * 明文签名面不受影响（批 13 行为不变）。
   */
  identity?: DeviceIdentity;
  /**
   * 加密口径（批 14）：optional（缺省）＝明文与加密模式并存，批 13
   * 行为不变；required＝command 端点无 x-botwork-session 头的请求
   * 响亮回 501 secure-required，不许静默明文执行。
   */
  secure?: "optional" | "required";
  /** 加密会话寿命（喂 acceptSecureHandshake）；缺省 30 分钟。 */
  secureSessionTtlMs?: number;
  /**
   * 桌面配对控制面（身体 B4）：开启后多出一组 loopback-only
   * 端点（发码/待确认/确认/拒绝/吊销），供本机 CLI 与向导对
   * 守护进程内存里的 pending 落锤——pending 只在持有它的进程
   * 里，控制面必须同进程；非 loopback 来源一律 403。缺省关：
   * 不开启时这组路由不存在（回 route-not-found，不泄露有无）。
   */
  desktopControl?: boolean;
  /**
   * 手机屏帧落点（身体 B4）：五官 PushedFrameStore——注入时
   * POST /v1/phone/frame 把手机帧推入 phone 源暂存（观看仍走
   * eye 捕获＋授权账，本端点不产生观看权）；缺省不装配——
   * frame 端点响亮回 501 phone-frames-not-configured。
   */
  phoneFrames?: PushedFrameStore;
  /** 手机帧最小推送间隔（ms/设备）；缺省 1000，0 关闭节流。 */
  phoneFrameMinIntervalMs?: number;
  /**
   * 手机审批桥（身体 B4，M2）：注入时 approvals 端点组（列表/
   * 长轮询 watch/裁决）接通 InterruptHub；缺省不装配——端点
   * 组响亮回 501 phone-approvals-not-configured。裁决恒经桥转
   * hub.resume，本通道不自建任何审批状态。
   */
  phoneApprovals?: PhoneApprovalBridge;
  /**
   * 手机操作桥（身体 B5）：注入时 actions 端点组（可领列表/
   * watch 投递/claim/回报）接通 PhoneActions；缺省不装配——
   * 端点组响亮回 501 phone-actions-not-configured。审批不在
   * 本桥：动作入队前已过工具管线逐次审批（见 phone-actions
   * 文件头），本通道只做投递与回报。
   */
  phoneActions?: PhoneActionBridge;
  /**
   * 手机长程面桥（身体 B5）：注入时 tasks 端点组（列表/
   * watch/控制）接通 PhoneTasks；缺省不装配——端点组响亮回
   * 501 phone-tasks-not-configured。
   */
  phoneTasks?: PhoneTaskBridge;
  /** 监听地址；缺省 0.0.0.0（局域网可达——配对与签名是准入面，不是网段）。 */
  host?: string;
  /** 监听端口；缺省 0（系统分配，address() 回读——产品接线时定固定端口）。 */
  port?: number;
}

/** 已签请求规范串（两端共用一处实现，防口径漂移）。 */
export function remoteSignaturePayload(input: { method: string; path: string; timestamp: number; nonce: string; body: string | Buffer }): string {
  return signaturePayload(SIGNATURE_FORMAT, input);
}

/**
 * 客户端签名助手（手机遥控端与用例共用）：以本机设备身份为一个请求
 * 生成全套签名头。timestamp/nonce 可注入定值（重放用例要原样重发）。
 */
export function signRemoteHeaders(identity: DeviceIdentity, input: { method: string; path: string; body?: string | Buffer; timestamp?: number; nonce?: string }): Record<string, string> {
  return signedHeaders(SIGNATURE_FORMAT, identity, input);
}

interface ChannelFailure {
  status: number;
  code: string;
  error: string;
}

const failure = httpFailure; /* D152 */

/** verifyRemoteRequest 的入参：四个签名材料＋签名对象三要素（method/path/body）。 */
export interface VerifyRemoteRequestInput {
  deviceId?: string | string[] | undefined;
  timestampRaw?: string | string[] | undefined;
  nonce?: string | string[] | undefined;
  signature?: string | string[] | undefined;
  method: string;
  /** path+query（与 remoteSignaturePayload 的 path 同口径）。 */
  path: string;
  body: string | Buffer;
}

/**
 * 已签请求校验核心（批 14 自 DeviceChannelServer.authenticate 抽出，
 * 供中继/连接器等其他接入面共用同一校验口径）：成功返回已验设备 id；
 * 失败抛 {status, code, error} 形状（与 ChannelFailure 同形，调用方
 * 据此回面）。校验序钉死（与批 13 逐点一致）：签名材料齐全 → 设备
 * 入册 → 未吊销（吊销即时失效，每请求现查名册）→ 验签 → 时间窗＋
 * nonce 防重放登记。验签先于防重放登记——未过验签的流量不占 nonce
 * 位，防垃圾流量刷表。
 */
export function verifyRemoteRequest(
  registry: DeviceRegistry,
  nonceGuard: NonceGuard,
  input: VerifyRemoteRequestInput,
): string {
  const { deviceId, timestampRaw, nonce, signature } = input;
  if (
    typeof deviceId !== "string" ||
    typeof timestampRaw !== "string" ||
    typeof nonce !== "string" ||
    typeof signature !== "string"
  ) {
    throw failure(401, "request-malformed", "missing x-botwork-* signature headers");
  }
  const record = registry.get(deviceId);
  if (!record) {
    throw failure(401, "device-unknown", `device ${deviceId} is not paired with this runtime`);
  }
  if (record.status === "revoked") {
    throw failure(403, "device-revoked", `device ${deviceId} has been revoked`);
  }
  const timestamp = Number(timestampRaw);
  const payload = remoteSignaturePayload({
    method: input.method,
    path: input.path,
    timestamp,
    nonce,
    body: input.body,
  });
  if (!DeviceIdentity.verifyPayload(record.publicKeyPem, payload, signature)) {
    throw failure(401, "signature-invalid", "request signature does not verify");
  }
  const verdict = nonceGuard.checkAndRecord(deviceId, timestamp, nonce);
  if (!verdict.ok) {
    throw failure(401, verdict.code, `request rejected: ${verdict.code}`);
  }
  return deviceId;
}

interface StoredSecureSession {
  session: SecureSession;
  deviceId: string;
}

/** 长轮询在挂名额（每设备计数＋全服总量；B4/B5 各 watch 面各持一份、纪律同一）。 */
interface WatchSlot {
  counts: Map<string, number>;
  total: number;
}

export class DeviceChannelServer {
  private readonly options: DeviceChannelOptions;
  private readonly nonceGuard: NonceGuard;
  /** 加密会话表（批 14）：sessionId → 会话＋建会话的已验设备；惰性清过期。 */
  private readonly sessions = new Map<string, StoredSecureSession>();
  /** watch 长轮询在挂数（身体 B4）：deviceId → 条数，总量另计。 */
  private readonly watchCounts = new Map<string, number>();
  private watchTotal = 0;
  /** B5 动作投递 watch 在挂数（与审批 watch 独立计数、同一纪律）。 */
  private readonly actionWatchSlot: WatchSlot = { counts: new Map(), total: 0 };
  /** B5 长程面 watch 在挂数（同上）。 */
  private readonly taskWatchSlot: WatchSlot = { counts: new Map(), total: 0 };
  /** 手机帧节流（身体 B4）：deviceId → 上一帧被接收的时刻。 */
  private readonly lastPhoneFrameAt = new Map<string, number>();
  private server: Server | null = null;
  private readonly sockets = new Set<Socket>();
  private bound: { host: string; port: number } | null = null;

  constructor(options: DeviceChannelOptions) {
    this.options = options;
    this.nonceGuard = options.nonceGuard ?? new NonceGuard();
  }

  /** 实际监听地址（start 后）；未启动为 null。 */
  address(): { host: string; port: number } | null {
    return boundAddress(this.bound); /* D152 */
  }

  start(): Promise<{ host: string; port: number }> {
    if (this.server) return promiseReject(new Error("DeviceChannelServer: already started"));
    const host = this.options.host ?? "0.0.0.0";
    const port = this.options.port ?? 0;
    const server = createServer((req, res) => {
      void this.handle(req, res).catch((cause) => {
        if (!res.headersSent) {
          this.sendJson(res, 500, { ok: false, code: "internal-error", error: String(cause) });
        } else {
          res.destroy();
        }
      });
    });
    server.on("connection", (socket) => {
      this.sockets.add(socket);
      socket.on("close", () => this.sockets.delete(socket));
    });
    this.server = server;
    return newPromise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, () => {
        const addr = server.address();
        if (!addr || typeof addr === "string") {
          reject(new Error("DeviceChannelServer: unexpected listen address"));
          return;
        }
        this.bound = { host: addr.address, port: addr.port };
        resolve(this.address()!);
      });
    });
  }

  /** 停止（幂等）：断开全部在连 socket 后关 server，用例可确定性收尾。 */
  stop(): Promise<void> {
    return stopHttpServer(this.server, this.sockets, () => { /* D152 */
      this.server = null;
      this.bound = null;
    });
  }

  private sendJson(res: ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(text);
  }

  private sendFailure(res: ServerResponse, f: ChannelFailure): void {
    sendHttpFailure((r, s, b) => this.sendJson(r, s, b), res, f); /* D152 */
  }

  private readBody(req: IncomingMessage, limit: number = MAX_CHANNEL_BODY_BYTES): Promise<Buffer> {
    return readHttpBody(req, limit); /* D156 */
  }

  private parseJsonBody(body: Buffer): Record<string, unknown> {
    return parseJsonBodyShared(body, failure); /* D145 */
  }

  /**
   * 已签请求校验（校验序见文件头）：返回已验设备 id 或抛 ChannelFailure。
   * 本体在 verifyRemoteRequest（批 14 抽出共用），此处只做 HTTP 头提取。
   */
  private authenticate(req: IncomingMessage, url: URL, body: Buffer): string {
    return verifyRemoteRequest(this.options.registry, this.nonceGuard, {
      deviceId: req.headers["x-botwork-device"],
      timestampRaw: req.headers["x-botwork-ts"],
      nonce: req.headers["x-botwork-nonce"],
      signature: req.headers["x-botwork-sig"],
      method: req.method ?? "",
      path: url.pathname + url.search,
      body,
    });
  }

  /** 过期会话惰性清扫（每次会话表访问时执行，不另起定时器）。 */
  private sweepSessions(): void {
    for (const [sessionId, entry] of this.sessions) {
      if (entry.session.isExpired()) this.sessions.delete(sessionId);
    }
  }

  /**
   * 加密模式准入：请求带 x-botwork-session 头时解析其会话——无头返回
   * undefined（明文模式）；有头则会话必须存在、未过期且与认证设备
   * 同属一台，否则 401 session-invalid（不区分不存在/过期/错位，
   * 防会话 id 试探）。
   */
  private requestedSession(req: IncomingMessage, deviceId: string): SecureSession | undefined {
    const header = req.headers["x-botwork-session"];
    if (header === undefined) return undefined;
    this.sweepSessions();
    const entry = typeof header === "string" ? this.sessions.get(header) : undefined;
    if (!entry || entry.deviceId !== deviceId || entry.session.isExpired()) {
      throw failure(401, "session-invalid", "secure session is unknown, expired, or bound to another device");
    }
    return entry.session;
  }

  /** 加密模式请求体开封：body 须为 SealedEnvelope JSON，open 得明文。 */
  private openRequestBody(session: SecureSession, bodyRaw: Buffer): Buffer {
    const parsed = this.parseJsonBody(bodyRaw);
    const envelope: SealedEnvelope = {
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : "",
      nonce: typeof parsed.nonce === "string" ? parsed.nonce : "",
      data: typeof parsed.data === "string" ? parsed.data : "",
    };
    if (!envelope.sessionId || !envelope.nonce || !envelope.data) {
      throw failure(400, "request-malformed", "encrypted request body must be a sealed envelope {sessionId, nonce, data}");
    }
    try {
      return session.open(envelope);
    } catch (cause) {
      throw failure(400, "envelope-invalid", cause instanceof Error ? cause.message : "envelope cannot be opened");
    }
  }

  /** 加密模式响应：明文 payload seal 后以 {encrypted:true, envelope} 回出。 */
  private sendEncryptedJson(res: ServerResponse, session: SecureSession, payload: unknown): void {
    const envelope = session.seal(JSON.stringify(payload));
    this.sendJson(res, 200, { encrypted: true, envelope });
  }

  /**
   * watch 长轮询（身体 B4）：手机在 NAT 后服务端反连不上，
   * 长轮询是该传输下唯一可达的近推送形态——待批面 revision
   * 一变（新开票/已落定）立即回当前列表；到点回空（timedOut）
   * 客户端立即重连。资源纪律（Fable 复核 2026-11-29 采纳）：
   * 每设备至多 1 条、全服至多 32 条；挂起期间每 5 秒复查一
   * 次设备吊销（吊销即时生效必须穿透长轮询——被吊销的设备
   * 连待批面都不许再拿到），回执发送前再复查一次。客户端断
   * 开即清理名额，不留挂死等待者。
   */
  private async handleWatch(
    res: ServerResponse,
    url: URL,
    deviceId: string,
    session: SecureSession | undefined,
    bridge: PhoneApprovalBridge,
  ): Promise<void> {
    const sinceRaw = Number(url.searchParams.get("since") ?? "0");
    const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
    const timeoutRaw = Number(url.searchParams.get("timeoutMs") ?? String(DEFAULT_WATCH_TIMEOUT_MS));
    const timeoutMs = Math.min(
      MAX_WATCH_TIMEOUT_MS,
      Math.max(1_000, Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.floor(timeoutRaw) : DEFAULT_WATCH_TIMEOUT_MS),
    );
    // 游标已落后（挂起前就有变化）：立即回，不占名额。
    if (bridge.revision() !== since) {
      const payload = { ok: true, revision: bridge.revision(), pending: bridge.listPending(deviceId), timedOut: false };
      if (session) this.sendEncryptedJson(res, session, payload);
      else this.sendJson(res, 200, payload);
      return;
    }
    const perDevice = this.watchCounts.get(deviceId) ?? 0;
    if (perDevice >= MAX_WATCHES_PER_DEVICE) {
      throw failure(409, "watch-already-active", "this device already has an approval watch open");
    }
    if (this.watchTotal >= MAX_WATCHES_TOTAL) {
      throw failure(503, "watch-capacity", "too many approval watches are open on this runtime");
    }
    this.watchCounts.set(deviceId, perDevice + 1);
    this.watchTotal += 1;
    await newPromise<void>((resolveWait) => {
      let finished = false;
      let unsubscribe: () => void = () => {};
      let timeoutTimer: NodeJS.Timeout | undefined;
      let recheckTimer: NodeJS.Timeout | undefined;
      const finish = (send: () => void) => {
        if (finished) return;
        finished = true;
        unsubscribe();
        if (timeoutTimer) clearTimeoutValue(timeoutTimer);
        if (recheckTimer) clearIntervalValue(recheckTimer);
        this.watchCounts.set(deviceId, Math.max(0, (this.watchCounts.get(deviceId) ?? 1) - 1));
        this.watchTotal = Math.max(0, this.watchTotal - 1);
        try {
          send();
        } catch {
          // 客户端已断开：名额已清，发送失败无处可报。
        }
        resolveWait();
      };
      const respond = (timedOut: boolean) => {
        if (!this.options.registry.isAuthorized(deviceId)) {
          finish(() => this.sendFailure(res, failure(403, "device-revoked", `device ${deviceId} has been revoked`)));
          return;
        }
        finish(() => {
          const payload = { ok: true, revision: bridge.revision(), pending: bridge.listPending(deviceId), timedOut };
          if (session) this.sendEncryptedJson(res, session, payload);
          else this.sendJson(res, 200, payload);
        });
      };
      unsubscribe = bridge.subscribe(() => respond(false));
      timeoutTimer = setTimeoutValue(() => respond(true), timeoutMs);
      timeoutTimer.unref?.();
      recheckTimer = setIntervalValue(() => {
        if (!this.options.registry.isAuthorized(deviceId)) respond(false);
      }, WATCH_REVOKE_RECHECK_MS);
      recheckTimer.unref?.();
      res.on("close", () => finish(() => {}));
    });
  }

  /**
   * 通用长轮询（身体 B5）：与 B4 handleWatch 同一资源纪律（每
   * 设备 1 条/全服 32 条、挂起期 5 秒吊销复查、回执前再复查、
   * 断开即清名额），载荷由 hooks 给（revision＋当前投影＋订
   * 阅）——动作投递面与长程面共用本实现，审批面保留其既有专
   * 用实现（B4 已验，不动）。
   */
  private async handleBridgeWatch(
    res: ServerResponse,
    url: URL,
    deviceId: string,
    session: SecureSession | undefined,
    slot: WatchSlot,
    hooks: {
      revision(): number;
      payload(): unknown;
      subscribe(listener: () => void): () => void;
    },
  ): Promise<void> {
    const sinceRaw = Number(url.searchParams.get("since") ?? "0");
    const since = Number.isFinite(sinceRaw) && sinceRaw >= 0 ? Math.floor(sinceRaw) : 0;
    const timeoutRaw = Number(url.searchParams.get("timeoutMs") ?? String(DEFAULT_WATCH_TIMEOUT_MS));
    const timeoutMs = Math.min(
      MAX_WATCH_TIMEOUT_MS,
      Math.max(1_000, Number.isFinite(timeoutRaw) && timeoutRaw > 0 ? Math.floor(timeoutRaw) : DEFAULT_WATCH_TIMEOUT_MS),
    );
    const sendPayload = (timedOut: boolean) => {
      const payload = { ok: true, revision: hooks.revision(), timedOut, ...(hooks.payload() as Record<string, unknown>) };
      if (session) this.sendEncryptedJson(res, session, payload);
      else this.sendJson(res, 200, payload);
    };
    if (hooks.revision() !== since) {
      sendPayload(false);
      return;
    }
    const perDevice = slot.counts.get(deviceId) ?? 0;
    if (perDevice >= MAX_WATCHES_PER_DEVICE) {
      throw failure(409, "watch-already-active", "this device already has a watch of this kind open");
    }
    if (slot.total >= MAX_WATCHES_TOTAL) {
      throw failure(503, "watch-capacity", "too many watches are open on this runtime");
    }
    slot.counts.set(deviceId, perDevice + 1);
    slot.total += 1;
    await newPromise<void>((resolveWait) => {
      let finished = false;
      let unsubscribe: () => void = () => {};
      let timeoutTimer: NodeJS.Timeout | undefined;
      let recheckTimer: NodeJS.Timeout | undefined;
      const finish = (send: () => void) => {
        if (finished) return;
        finished = true;
        unsubscribe();
        if (timeoutTimer) clearTimeoutValue(timeoutTimer);
        if (recheckTimer) clearIntervalValue(recheckTimer);
        slot.counts.set(deviceId, Math.max(0, (slot.counts.get(deviceId) ?? 1) - 1));
        slot.total = Math.max(0, slot.total - 1);
        try {
          send();
        } catch {
          // 客户端已断开：名额已清，发送失败无处可报。
        }
        resolveWait();
      };
      const respond = (timedOut: boolean) => {
        if (!this.options.registry.isAuthorized(deviceId)) {
          finish(() => this.sendFailure(res, failure(403, "device-revoked", `device ${deviceId} has been revoked`)));
          return;
        }
        finish(() => sendPayload(timedOut));
      };
      unsubscribe = hooks.subscribe(() => respond(false));
      timeoutTimer = setTimeoutValue(() => respond(true), timeoutMs);
      timeoutTimer.unref?.();
      recheckTimer = setIntervalValue(() => {
        if (!this.options.registry.isAuthorized(deviceId)) respond(false);
      }, WATCH_REVOKE_RECHECK_MS);
      recheckTimer.unref?.();
      res.on("close", () => finish(() => {}));
    });
  }

  private async handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    try {
      const url = newURL(req.url ?? "/", "http://channel.local");
      const method = (req.method ?? "GET").toUpperCase();
      const path = url.pathname;

      if (method === "GET" && path === "/v1/info") {
        this.sendJson(res, 200, {
          ok: true,
          protocol: CHANNEL_PROTOCOL_VERSION,
          ...this.options.desktop,
        });
        return;
      }

      if (method === "POST" && path === "/v1/pair/request") {
        const body = this.parseJsonBody(await this.readBody(req));
        try {
          const request = this.options.pairing.requestPairing({
            code: typeof body.code === "string" ? body.code : "",
            name: typeof body.name === "string" ? body.name : "",
            publicKeyPem: typeof body.publicKey === "string" ? body.publicKey : "",
          });
          this.sendJson(res, 200, {
            ok: true,
            requestId: request.requestId,
            status: "pending",
            expiresAt: request.expiresAt,
          });
        } catch (cause) {
          if (cause instanceof PairingError) {
            throw failure(400, cause.code, cause.message);
          }
          throw cause;
        }
        return;
      }

      if (method === "GET" && path === "/v1/pair/status") {
        const requestId = url.searchParams.get("requestId") ?? "";
        const status = this.options.pairing.pairingStatus(requestId);
        if (status.state === "paired") {
          this.sendJson(res, 200, {
            ok: true,
            status: "paired",
            deviceId: status.deviceId,
            desktop: this.options.desktop,
          });
        } else {
          this.sendJson(res, 200, { ok: true, status: status.state });
        }
        return;
      }

      if (method === "POST" && path === "/v1/session") {
        const bodyRaw = await this.readBody(req);
        const deviceId = this.authenticate(req, url, bodyRaw);
        const identity = this.options.identity;
        if (!identity) {
          throw failure(501, "secure-not-configured", "this runtime has no device identity assembled for secure sessions");
        }
        const body = this.parseJsonBody(bodyRaw);
        const initiation: SecureInitiation = {
          sessionId: typeof body.sessionId === "string" ? body.sessionId : "",
          ephemeralPublicKey: typeof body.ephemeralPublicKey === "string" ? body.ephemeralPublicKey : "",
          signature: typeof body.signature === "string" ? body.signature : "",
        };
        if (!initiation.sessionId || !initiation.ephemeralPublicKey || !initiation.signature) {
          throw failure(400, "request-malformed", "session body must be a handshake initiation {sessionId, ephemeralPublicKey, signature}");
        }
        // authenticate 已保证入册；验签材料取认证设备自己的名册记录——
        // 发起方 deviceId 与签名对位由 acceptSecureHandshake 钉死。
        const record = this.options.registry.get(deviceId)!;
        let accepted;
        try {
          accepted = acceptSecureHandshake(
            identity,
            { deviceId, publicKeyPem: record.publicKeyPem },
            initiation,
            this.options.secureSessionTtlMs !== undefined
              ? { ttlMs: this.options.secureSessionTtlMs }
              : {},
          );
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "handshake failed";
          if (message.includes("does not verify")) {
            throw failure(401, "signature-invalid", message);
          }
          throw failure(400, "request-malformed", message);
        }
        this.sweepSessions();
        this.sessions.set(accepted.session.sessionId, { session: accepted.session, deviceId });
        this.sendJson(res, 200, { ok: true, response: accepted.response });
        return;
      }

      if (method === "POST" && path === "/v1/command") {
        const bodyRaw = await this.readBody(req);
        const deviceId = this.authenticate(req, url, bodyRaw);
        const session = this.requestedSession(req, deviceId);
        if (!session && (this.options.secure ?? "optional") === "required") {
          throw failure(501, "secure-required", "this runtime requires an encrypted session (x-botwork-session header) for commands");
        }
        if (!this.options.onCommand) {
          throw failure(501, "command-not-configured", "this runtime has no command handler assembled");
        }
        const body = this.parseJsonBody(session ? this.openRequestBody(session, bodyRaw) : bodyRaw);
        if (typeof body.instruction !== "string" || body.instruction.trim() === "") {
          throw failure(400, "request-malformed", "command.instruction must be a non-empty string");
        }
        const command: RemoteCommand =
          typeof body.sessionId === "string"
            ? { instruction: body.instruction, sessionId: body.sessionId }
            : { instruction: body.instruction };
        const result = await this.options.onCommand(command, { deviceId });
        const payload = { ok: true, accepted: true, sessionId: result.sessionId };
        if (session) this.sendEncryptedJson(res, session, payload);
        else this.sendJson(res, 200, payload);
        return;
      }

      if (method === "GET" && path === "/v1/progress") {
        const deviceId = this.authenticate(req, url, bufferAlloc(0));
        // GET 无请求体：加密模式只加密响应（口径见文件头）。
        const session = this.requestedSession(req, deviceId);
        if (!this.options.events) {
          throw failure(501, "progress-not-configured", "this runtime has no event source assembled");
        }
        const sessionId = getSessionId(url.searchParams, "sessionId") ?? "";
        if (!sessionId) {
          throw failure(400, "request-malformed", "progress requires ?sessionId=");
        }
        let events;
        try {
          events = this.options.events.readSession(sessionId);
        } catch {
          throw failure(400, "request-malformed", `invalid sessionId "${sessionId}"`);
        }
        const recent = recentProgressEvents(events); /* D172 */
        const payload = { ok: true, sessionId, eventCount: events.length, events: recent };
        if (session) this.sendEncryptedJson(res, session, payload);
        else this.sendJson(res, 200, payload);
        return;
      }

      if (method === "GET" && path === "/v1/roster") {
        const deviceId = this.authenticate(req, url, bufferAlloc(0));
        const session = this.requestedSession(req, deviceId);
        // 租户隔离：名册只回同归属设备，他人设备不可见。
        const self = this.options.registry.get(deviceId);
        const payload = {
          ok: true,
          devices: self ? this.options.registry.listForOwner(self.ownerUserId) : [],
        };
        if (session) this.sendEncryptedJson(res, session, payload);
        else this.sendJson(res, 200, payload);
        return;
      }

      /* ———————— 身体 B4：桌面配对控制面（loopback-only） ————————
       * 发码/确认/吊销是本机用户动作：远程可达等于没有这道门。
       * 未开启（desktopControl 缺省）时这组路由回 route-not-found
       * 与不存在无区别；开启后非 loopback 来源一律 403（判定只
       * 看 TCP 对端地址，不看任何可伪造的头）。pending 只活在
       * 本进程的 PairingService 里，控制面落在这里是唯一能对
       * 它落锤的位置；名册的落账（paired/revoked）走事件日志，
       * 其他进程折叠同一日志即可读到（跨进程可读）。 */
      if (
        path === "/v1/pair/issue" ||
        path === "/v1/pair/pending" ||
        path === "/v1/pair/confirm" ||
        path === "/v1/pair/reject" ||
        path === "/v1/roster/revoke"
      ) {
        if (!this.options.desktopControl) {
          throw failure(404, "route-not-found", `no route for ${method} ${path}`);
        }
        if (!isLoopbackAddress(req.socket.remoteAddress)) {
          // 非回环来源与未装配同形 404：不向远端探测者泄露
          // 「控制面存在但对你关闭」（Fable 第二轮复核意见采纳）。
          throw failure(404, "route-not-found", `no route for ${method} ${path}`);
        }
        if (method === "POST" && path === "/v1/pair/issue") {
          const code = this.options.pairing.issueCode();
          this.sendJson(res, 200, { ok: true, code });
          return;
        }
        if (method === "GET" && path === "/v1/pair/pending") {
          this.sendJson(res, 200, { ok: true, pending: this.options.pairing.pendingPairings() });
          return;
        }
        if (method === "POST" && path === "/v1/pair/confirm") {
          const body = this.parseJsonBody(await this.readBody(req));
          const requestId = typeof body.requestId === "string" ? body.requestId : "";
          if (!requestId) {
            throw failure(400, "request-malformed", "confirm requires requestId");
          }
          try {
            const record = this.options.pairing.confirmPairing(requestId);
            this.sendJson(res, 200, { ok: true, device: record });
          } catch (cause) {
            if (cause instanceof PairingError) throw failure(400, cause.code, cause.message);
            throw failure(400, "pairing-confirm-failed", errorMessage(cause)); /* D184 */
          }
          return;
        }
        if (method === "POST" && path === "/v1/pair/reject") {
          const body = this.parseJsonBody(await this.readBody(req));
          const requestId = typeof body.requestId === "string" ? body.requestId : "";
          if (!requestId) {
            throw failure(400, "request-malformed", "reject requires requestId");
          }
          try {
            this.options.pairing.rejectPairing(requestId);
            this.sendJson(res, 200, { ok: true, rejected: requestId });
          } catch (cause) {
            if (cause instanceof PairingError) throw failure(400, cause.code, cause.message);
            throw cause;
          }
          return;
        }
        if (method === "POST" && path === "/v1/roster/revoke") {
          const body = this.parseJsonBody(await this.readBody(req));
          const deviceId = typeof body.deviceId === "string" ? body.deviceId : "";
          if (!deviceId) {
            throw failure(400, "request-malformed", "revoke requires deviceId");
          }
          try {
            const record = this.options.registry.recordRevoked(
              deviceId,
              typeof body.reason === "string" ? body.reason : undefined,
            );
            this.sendJson(res, 200, { ok: true, device: record });
          } catch (cause) {
            throw failure(400, "revoke-rejected", errorMessage(cause)); /* D184 */
          }
          return;
        }
        throw failure(404, "route-not-found", `no route for ${method} ${path}`);
      }

      /* ———————— 身体 B4：手机屏帧推入 ————————
       * 已配对手机把屏幕帧推入五官 PushedFrameStore 的 phone
       * 源暂存——与 faces /api/senses/frames 同落点、同口径：
       * 推入不产生观看权（观看仍走 eye 捕获＋SensesGrants 授
       * 权账判定）；格式以字节嗅探为准、自报不算数，嗅不出
       * 400 且什么都不存。secureSurface=true 是伴随端对
       * FLAG_SECURE 安全屏的如实上报：系统本就截不到真帧，
       * 框架侧自动跳过并在回执里明示 skipped，不存帧、不假
       * 装看见（N2 红线的工程落点）。 */
      if (method === "POST" && path === "/v1/phone/frame") {
        const bodyRaw = await this.readBody(req, MAX_PHONE_FRAME_BODY_BYTES);
        const deviceId = this.authenticate(req, url, bodyRaw);
        const session = this.requestedSession(req, deviceId);
        if (!session && (this.options.secure ?? "optional") === "required") {
          throw failure(501, "secure-required", "this runtime requires an encrypted session (x-botwork-session header) for phone frames");
        }
        const store = this.options.phoneFrames;
        if (!store) {
          throw failure(501, "phone-frames-not-configured", "this runtime has no pushed-frame store assembled for phone frames");
        }
        const body = this.parseJsonBody(session ? this.openRequestBody(session, bodyRaw) : bodyRaw);
        const sendPayload = (payload: unknown) => {
          if (session) this.sendEncryptedJson(res, session, payload);
          else this.sendJson(res, 200, payload);
        };
        if (body.secureSurface === true) {
          sendPayload({
            ok: true,
            stored: false,
            skipped: "secure-surface",
            detail: "frame declared as coming from a FLAG_SECURE surface; skipped by design — never captured, never stored",
          });
          return;
        }
        const minInterval = this.options.phoneFrameMinIntervalMs ?? DEFAULT_PHONE_FRAME_MIN_INTERVAL_MS;
        const now = Date.now();
        const last = this.lastPhoneFrameAt.get(deviceId);
        if (minInterval > 0 && last !== undefined && now - last < minInterval) {
          sendPayload({ ok: true, stored: false, skipped: "rate-limited", retryAfterMs: minInterval - (now - last) });
          return;
        }
        const dataBase64 = typeof body.dataBase64 === "string" ? body.dataBase64 : "";
        const bytes = dataBase64 ? bufferFrom(dataBase64, "base64") : bufferAlloc(0);
        if (bytes.length === 0 || bytes.length > MAX_PHONE_FRAME_BYTES) {
          throw failure(400, "invalid-frame", "dataBase64 must decode to 1 byte – 10MB; nothing was stored");
        }
        const format = sniffImageFormat(bytes);
        const mediaType =
          format === "png" ? "image/png"
          : format === "jpeg" ? "image/jpeg"
          : format === "gif" ? "image/gif"
          : format === "webp" ? "image/webp"
          : format === "bmp" ? "image/bmp"
          : undefined;
        if (!mediaType) {
          throw failure(400, "invalid-frame", "frame bytes are not a recognized image (png/jpeg/gif/webp/bmp); nothing was stored");
        }
        store.push("phone", { bytes, mediaType });
        this.lastPhoneFrameAt.set(deviceId, now);
        sendPayload({ ok: true, stored: true, source: "phone", mediaType, bytes: bytes.length });
        return;
      }

      /* ———————— 身体 B4：手机审批面（M2） ————————
       * 列表/watch/裁决三件都经 PhoneApprovalBridge 接既有
       * InterruptHub，不自建审批状态：裁决的首写者胜与迟到
       * 409 由 hub 的 settle 原子性保证。edit 裁决要带改后
       * 入参，手机卡不承载——响亮回 invalid-resolution 并指
       * 回桌面/Web 面，不许在此静默降级成 approve。 */
      if (method === "GET" && path === "/v1/approvals") {
        const deviceId = this.authenticate(req, url, bufferAlloc(0));
        const session = this.requestedSession(req, deviceId);
        const bridge = this.options.phoneApprovals;
        if (!bridge) {
          throw failure(501, "phone-approvals-not-configured", "this runtime has no phone approval bridge assembled");
        }
        const payload = { ok: true, revision: bridge.revision(), pending: bridge.listPending(deviceId) };
        if (session) this.sendEncryptedJson(res, session, payload);
        else this.sendJson(res, 200, payload);
        return;
      }

      if (method === "GET" && path === "/v1/approvals/watch") {
        const deviceId = this.authenticate(req, url, bufferAlloc(0));
        const session = this.requestedSession(req, deviceId);
        const bridge = this.options.phoneApprovals;
        if (!bridge) {
          throw failure(501, "phone-approvals-not-configured", "this runtime has no phone approval bridge assembled");
        }
        await this.handleWatch(res, url, deviceId, session, bridge);
        return;
      }

      if (method === "POST" && path === "/v1/approvals/resolve") {
        const bodyRaw = await this.readBody(req);
        const deviceId = this.authenticate(req, url, bodyRaw);
        const session = this.requestedSession(req, deviceId);
        if (!session && (this.options.secure ?? "optional") === "required") {
          throw failure(501, "secure-required", "this runtime requires an encrypted session (x-botwork-session header) for approval resolutions");
        }
        const bridge = this.options.phoneApprovals;
        if (!bridge) {
          throw failure(501, "phone-approvals-not-configured", "this runtime has no phone approval bridge assembled");
        }
        const body = this.parseJsonBody(session ? this.openRequestBody(session, bodyRaw) : bodyRaw);
        const interruptId = typeof body.interruptId === "string" ? body.interruptId : "";
        const decisionRaw = typeof body.decision === "string" ? body.decision : "";
        if (!interruptId || !(RESUME_DECISIONS as readonly string[]).includes(decisionRaw)) {
          throw failure(400, "request-malformed", "resolve requires interruptId and a valid decision");
        }
        if (decisionRaw === "edit") {
          throw failure(400, "invalid-resolution", "edit decisions carry edited args and are not accepted from the phone face; resolve this one from the desktop/web approval face");
        }
        try {
          const result = bridge.resolve({
            interruptId,
            decision: decisionRaw as ResumeDecision,
            approverDeviceId: deviceId,
            ...(typeof body.reason === "string" ? { reason: body.reason } : {}),
            ...(typeof body.choiceId === "string" ? { choiceId: body.choiceId } : {}),
          });
          const payload = { ok: true, ...result };
          if (session) this.sendEncryptedJson(res, session, payload);
          else this.sendJson(res, 200, payload);
        } catch (cause) {
          if (cause instanceof InterruptError) {
            if (cause.code === "already-resolved") throw failure(409, cause.code, cause.message);
            if (cause.code === "unknown-interrupt") throw failure(404, cause.code, cause.message);
            throw failure(400, cause.code, cause.message);
          }
          throw cause;
        }
        return;
      }

      /* ———————— 身体 B5：手机操作投递面 ————————
       * 动作入队在框架侧（工具管线审批之后），本组端点只做投
       * 递与回报：watch/列表给可领动作、claim 单领先到者胜、
       * result 落终态（含桥内 verify 断言与安全屏 blocked 明
       * 示）。错误码逐项映射桥的 PhoneActionError，不靠文案。 */
      if (
        path === "/v1/phone/actions" ||
        path === "/v1/phone/actions/watch" ||
        path === "/v1/phone/actions/claim" ||
        path === "/v1/phone/actions/result"
      ) {
        // 先验签、后查装配（合并批 Fable P2-3，与 frame/approvals
        // 组顺序统一）：未签名请求探不出本形态装没装手机面。
        let bodyRaw: Buffer | undefined;
        if (method === "POST") bodyRaw = await this.readBody(req);
        const deviceId = this.authenticate(req, url, bodyRaw ?? bufferAlloc(0));
        const bridge = this.options.phoneActions;
        if (!bridge) {
          throw failure(501, "phone-actions-not-configured", "this runtime has no phone action bridge assembled");
        }
        if (method === "GET" && path === "/v1/phone/actions") {
          const session = this.requestedSession(req, deviceId);
          const payload = { ok: true, revision: bridge.revision(), actions: bridge.listDeliverable(deviceId) };
          if (session) this.sendEncryptedJson(res, session, payload);
          else this.sendJson(res, 200, payload);
          return;
        }
        if (method === "GET" && path === "/v1/phone/actions/watch") {
          const session = this.requestedSession(req, deviceId);
          await this.handleBridgeWatch(res, url, deviceId, session, this.actionWatchSlot, {
            revision: () => bridge.revision(),
            payload: () => ({ actions: bridge.listDeliverable(deviceId) }),
            subscribe: (listener) => bridge.subscribe(listener),
          });
          return;
        }
        if (method === "POST" && (path === "/v1/phone/actions/claim" || path === "/v1/phone/actions/result")) {
          const session = this.requestedSession(req, deviceId);
          if (!session && (this.options.secure ?? "optional") === "required") {
            throw failure(501, "secure-required", "this runtime requires an encrypted session (x-botwork-session header) for phone actions");
          }
          const body = this.parseJsonBody(session ? this.openRequestBody(session, bodyRaw!) : bodyRaw!);
          const actionId = typeof body.actionId === "string" ? body.actionId : "";
          if (!actionId) {
            throw failure(400, "request-malformed", "phone action calls require actionId");
          }
          try {
            let record;
            if (path === "/v1/phone/actions/claim") {
              record = bridge.claim(actionId, deviceId);
            } else {
              const status = typeof body.status === "string" ? body.status : "";
              if (status !== "done" && status !== "failed" && status !== "refused") {
                throw failure(400, "request-malformed", "result.status must be done/failed/refused");
              }
              record = bridge.report(actionId, deviceId, {
                status: status as PhoneActionReportStatus,
                ...(typeof body.code === "string" ? { code: body.code } : {}),
                ...(typeof body.note === "string" ? { note: body.note } : {}),
                ...(body.observation !== undefined ? { observation: body.observation as PhoneObservation } : {}),
              });
            }
            const payload = { ok: true, action: record };
            if (session) this.sendEncryptedJson(res, session, payload);
            else this.sendJson(res, 200, payload);
          } catch (cause) {
            if (cause instanceof PhoneActionError) {
              if (cause.code === "unknown-action") throw failure(404, cause.code, cause.message);
              if (cause.code === "already-claimed" || cause.code === "already-finished") {
                throw failure(409, cause.code, cause.message);
              }
              if (cause.code === "not-claimed-by-device" || cause.code === "device-revoked") {
                throw failure(403, cause.code, cause.message);
              }
              throw failure(400, cause.code, cause.message);
            }
            throw cause;
          }
          return;
        }
        throw failure(404, "route-not-found", `no route for ${method} ${path}`);
      }

      /* ———————— 身体 B5：手机长程面 ————————
       * 列表/watch 是两个既有事实源（目标账本＋run 事件折叠）
       * 的手机投影；control 是主人设备对活 run 的直接指令
       * （签名即主人授权、桥内落审计），控制面未装配时桥抛
       * run-control-not-configured、本层回 501，不假装生效。 */
      if (path === "/v1/phone/tasks" || path === "/v1/phone/tasks/watch" || path === "/v1/phone/tasks/control") {
        // 先验签、后查装配（同 actions 组，Fable P2-3）。
        let bodyRaw: Buffer | undefined;
        if (method === "POST") bodyRaw = await this.readBody(req);
        const deviceId = this.authenticate(req, url, bodyRaw ?? bufferAlloc(0));
        const bridge = this.options.phoneTasks;
        if (!bridge) {
          throw failure(501, "phone-tasks-not-configured", "this runtime has no phone task bridge assembled");
        }
        if (method === "GET" && path === "/v1/phone/tasks") {
          const session = this.requestedSession(req, deviceId);
          const payload = { ok: true, revision: bridge.revision(), ...bridge.list() };
          if (session) this.sendEncryptedJson(res, session, payload);
          else this.sendJson(res, 200, payload);
          return;
        }
        if (method === "GET" && path === "/v1/phone/tasks/watch") {
          const session = this.requestedSession(req, deviceId);
          await this.handleBridgeWatch(res, url, deviceId, session, this.taskWatchSlot, {
            revision: () => bridge.revision(),
            payload: () => bridge.list(),
            subscribe: (listener) => bridge.subscribe(listener),
          });
          return;
        }
        if (method === "POST" && path === "/v1/phone/tasks/control") {
          const session = this.requestedSession(req, deviceId);
          if (!session && (this.options.secure ?? "optional") === "required") {
            throw failure(501, "secure-required", "this runtime requires an encrypted session (x-botwork-session header) for task control");
          }
          const body = this.parseJsonBody(session ? this.openRequestBody(session, bodyRaw!) : bodyRaw!);
          const sessionId = typeof body.sessionId === "string" ? body.sessionId : "";
          const action = typeof body.action === "string" ? body.action : "";
          if (!sessionId || !(PHONE_TASK_CONTROL_ACTIONS as readonly string[]).includes(action)) {
            throw failure(400, "request-malformed", "task control requires sessionId and action pause/resume/cancel");
          }
          try {
            await bridge.control({ sessionId, action: action as PhoneTaskControlAction, deviceId });
            const payload = { ok: true, controlled: action, sessionId };
            if (session) this.sendEncryptedJson(res, session, payload);
            else this.sendJson(res, 200, payload);
          } catch (cause) {
            if (cause instanceof PhoneTaskError) {
              if (cause.code === "run-control-not-configured") throw failure(501, cause.code, cause.message);
              if (cause.code === "run-not-found") throw failure(404, cause.code, cause.message);
              if (cause.code === "run-not-active") throw failure(409, cause.code, cause.message);
              throw failure(400, cause.code, cause.message);
            }
            throw cause;
          }
          return;
        }
        throw failure(404, "route-not-found", `no route for ${method} ${path}`);
      }

      throw failure(404, "route-not-found", `no route for ${method} ${path}`);
    } catch (cause) {
      if (cause && typeof cause === "object" && "status" in cause && "code" in cause) {
        this.sendFailure(res, cause as ChannelFailure);
        return;
      }
      throw cause;
    }
  }
}
