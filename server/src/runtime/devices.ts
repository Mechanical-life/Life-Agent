// 设备名册＋配对（批 13）：谁可以连入这台运行时，只认这一本册子。
// 单一事实源纪律（与 goals.ts 同款）：名册状态不落独立字段文件——
// device/paired 与 device/revoked 两类事件落系统会话，名册由事件日志
// 折叠推导，跨会话/跨重启可查、可重折叠；本类内存 Map 只是投影。
// 吊销即时失效：通道层（channel.ts）每个请求都查折叠后的当前状态，
// 本类不做任何授权缓存，revoke 落盘即生效、无窗口。
// 配对流程（双向确认，规划书 §7）：
//   ① 桌面侧 issueCode 发一次性配对码——只存 SHA-256 哈希、带 TTL、
//      单次使用；明文只在发码返回值出现一次（桌面用户读给手机输）。
//   ② 手机侧 requestPairing 凭码＋自带公钥挂 pending（码在此时即被
//      消费——确认/拒绝/过期都不复活，防拿着码反复试探）。
//   ③ 桌面侧 confirmPairing 才落 device/paired 入册；rejectPairing
//      或 pending 过期即弃，不留账（入账的只有「配成」与「吊销」）。
// pending 与配对码都是短时效内存态、不落盘；进程重启即清——重启后
// 未完成的配对重新走一遍即可，不构成事实丢失。
// 落账会话口径：设备事件落系统会话（sessionId 缺省 "runtime"，与
// runtime.ts 的 RUNTIME_SESSION_ID 同值；本文件不 import runtime.ts
// 防循环，口径以缺省参数＋本注释钉死，同 goals.ts 先例）。
// 写侧纪律：全部变更先校验、后 append、再重折叠；校验不过零落盘。

import { createHash, createPublicKey, randomBytes } from "node:crypto";
import type { EventLog } from "../kernel/event-log.js";
import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { deviceFingerprint, deviceIdFromFingerprint } from "./identity.js";

export type DeviceStatus = "active" | "revoked";

export interface DeviceRecord {
  deviceId: string;
  /**
   * 租户归属（phone_act 租户隔离）：配对发码时钉入的 owner 身份
   * ——托管租户为 "bw:<站点uid>"，本机形态为 "web"。存量无此
   * 字段的配对事件折叠为 "web"（本机机主），托管租户永远够
   * 不到；新配对必须经发码绑定归属，不存在无主设备。
   */
  ownerUserId: string;
  /** 设备自报名（手机型号/别名等，配对时由对端提供、桌面确认时可见）。 */
  name: string;
  /** 对端 Ed25519 公钥 PEM（非秘密：通道验签材料，随配对事件入账）。 */
  publicKeyPem: string;
  fingerprint: string;
  status: DeviceStatus;
  pairedAt: number;
  revokedAt?: number;
  revokeReason?: string;
}

// —— 事件 data 形状（与 events.ts 批 13 注释一一对应，折叠与写入共用） ——

interface DevicePairedData {
  deviceId: string;
  ownerUserId?: string;
  name: string;
  publicKeyPem: string;
  fingerprint: string;
}

interface DeviceRevokedData {
  deviceId: string;
  reason?: string;
}

/** 设备名册：由事件日志折叠推导的信任列表（本地侧唯一口径）。 */
export class DeviceRegistry {
  private readonly events: EventLog;
  private readonly sessionId: string;
  private readonly records = new Map<string, DeviceRecord>();

  constructor(events: EventLog, sessionId = "runtime") {
    this.events = events;
    this.sessionId = sessionId;
  }

  /** 据日志全量重折叠（运行时 start 时调用；每次写后亦自动重折叠）。 */
  sync(): void {
    this.records.clear();
    const relevant = this.events
      .queryAudit({ sessionId: this.sessionId })
      .filter(
        (event) =>
          event.type === EventTypes.DevicePaired || event.type === EventTypes.DeviceRevoked,
      );
    for (const event of relevant) this.fold(event);
  }

  private fold(event: SessionEvent): void {
    if (event.type === EventTypes.DevicePaired) {
      const data = event.data as DevicePairedData;
      // loop115: a malformed paired event (null data / mistyped fields)
      // used to throw out of sync() and brick the whole registry; skip
      // the bad record, keep folding the rest. Owner is no longer
      // truncated to 128 chars — truncation made a 125-char uid's
      // "bw:<uid>" collide with the real longer owner's device.
      if (
        !data || typeof data !== "object" ||
        typeof data.deviceId !== "string" || !data.deviceId || data.deviceId.length > 128 ||
        typeof data.name !== "string" ||
        typeof data.publicKeyPem !== "string" || data.publicKeyPem.length > 4096 ||
        typeof data.fingerprint !== "string" || !data.fingerprint || data.fingerprint.length > 128
      ) return;
      // 同一 deviceId 再配对（曾吊销后重新配对）＝以最新 paired 为准复活。
      this.records.set(data.deviceId, {
        deviceId: data.deviceId,
        ownerUserId:
          typeof data.ownerUserId === "string" && data.ownerUserId.trim() && data.ownerUserId.trim().length <= 256
            ? data.ownerUserId.trim()
            : "web",
        name: data.name.slice(0, 200),
        publicKeyPem: data.publicKeyPem,
        fingerprint: data.fingerprint,
        status: "active",
        pairedAt: event.time,
      });
    } else if (event.type === EventTypes.DeviceRevoked) {
      const data = event.data as DeviceRevokedData;
      if (!data || typeof data !== "object" || typeof data.deviceId !== "string") return;
      const existing = this.records.get(data.deviceId);
      if (!existing) return; // 折叠容忍：吊销事件先于配对出现时忽略（写侧不会产生）
      existing.status = "revoked";
      existing.revokedAt = event.time;
      if (data.reason !== undefined) existing.revokeReason = data.reason;
    }
  }

  /** 名册全量（入册序）；给桌面侧信任列表面与通道 roster 面。 */
  list(): DeviceRecord[] {
    return [...this.records.values()].map((record) => ({ ...record }));
  }

  get(deviceId: string): DeviceRecord | undefined {
    const record = this.records.get(deviceId);
    return record ? { ...record } : undefined;
  }

  /** 当前是否可连入：入册且未吊销。通道每请求必查，无缓存。 */
  isAuthorized(deviceId: string): boolean {
    return this.records.get(deviceId)?.status === "active";
  }

  /** 某租户名下的设备（租户隔离读面：他人设备在此不可见）。 */
  listForOwner(ownerUserId: string): DeviceRecord[] {
    return this.list().filter((record) => record.ownerUserId === ownerUserId);
  }

  /** 设备是否属于该租户且未吊销（phone_act 目标判定，fail-closed）。 */
  isAuthorizedFor(deviceId: string, ownerUserId: string): boolean {
    const record = this.records.get(deviceId);
    return record?.status === "active" && record.ownerUserId === ownerUserId;
  }

  /**
   * 配对落账（PairingService.confirmPairing 调用）：append device/paired
   * 后重折叠。已 active 的同一 deviceId 重复落账响亮拒绝（防双确认）。
   */
  recordPaired(data: DevicePairedData): DeviceRecord {
    // loop115: fingerprint must derive from the presented key — a
    // mismatched pair let a record claim one identity while verifying
    // against a different key. deviceId itself stays legacy-tolerant
    // (pre-derivation records like "dev-legacy" fold and re-pair fine;
    // the pairing flow always derives it).
    // A record whose key actually parses must carry that key's
    // fingerprint; an unparseable legacy/fixture PEM can never verify a
    // signature, so shape-only tolerance there opens no auth hole.
    let fingerprint: string | undefined;
    try {
      fingerprint = deviceFingerprint(data.publicKeyPem);
    } catch {
      fingerprint = undefined;
    }
    if (fingerprint !== undefined && data.fingerprint !== fingerprint) {
      throw new Error("DeviceRegistry: fingerprint does not derive from the public key");
    }
    if (typeof data.fingerprint !== "string" || !data.fingerprint || data.fingerprint.length > 128) {
      throw new Error("DeviceRegistry: fingerprint shape invalid");
    }
    if (typeof data.deviceId !== "string" || !data.deviceId || data.deviceId.length > 128 ||
        /[\u0000-\u001f\u007f]/.test(data.deviceId)) {
      throw new Error("DeviceRegistry: deviceId shape invalid");
    }
    if (typeof data.name !== "string" || !data.name.trim() || data.name.trim().length > 80) {
      throw new Error("DeviceRegistry: device name must be 1-80 chars");
    }
    if (data.ownerUserId !== undefined &&
        (typeof data.ownerUserId !== "string" || !data.ownerUserId.trim() ||
         data.ownerUserId.trim().length > 256 || /[\u0000-\u001f\u007f]/.test(data.ownerUserId))) {
      throw new Error("DeviceRegistry: ownerUserId shape invalid");
    }
    const existing = this.records.get(data.deviceId);
    if (existing?.status === "active") {
      throw new Error(`DeviceRegistry: device ${data.deviceId} is already paired and active`);
    }
    this.events.append(this.sessionId, EventTypes.DevicePaired, { ...data });
    this.sync();
    return this.get(data.deviceId)!;
  }

  /**
   * 吊销落账：append device/revoked 后重折叠，返回吊销后记录。未知设备
   * 或已吊销者响亮抛错、零落盘——吊销是安全动作，静默成功会骗过操作者。
   */
  recordRevoked(deviceId: string, reason?: string): DeviceRecord {
    const existing = this.records.get(deviceId);
    // loop115: sanitize the echoed id (log injection) and cap the reason.
    const shownId = String(deviceId).replace(/[\u0000-\u001f\u007f]/g, "?").slice(0, 80);
    if (!existing) {
      throw new Error(`DeviceRegistry: cannot revoke unknown device ${shownId}`);
    }
    if (existing.status === "revoked") {
      throw new Error(`DeviceRegistry: device ${shownId} is already revoked`);
    }
    const cleanReason = typeof reason === "string"
      ? reason.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200) || undefined
      : undefined;
    const data: DeviceRevokedData = cleanReason === undefined ? { deviceId } : { deviceId, reason: cleanReason };
    this.events.append(this.sessionId, EventTypes.DeviceRevoked, data);
    this.sync();
    return this.get(deviceId)!;
  }
}

// —— 配对 ——

/** 配对错误：code 逐项区分（通道层据此回错误码，不靠文案匹配）。 */
export class PairingError extends Error {
  readonly code:
    | "pairing-code-invalid"
    | "pairing-code-expired"
    | "pairing-request-unknown"
    | "pairing-request-expired"
    | "device-key-invalid"
    | "device-name-invalid"
    | "pairing-capacity"
    | "device-already-paired";
  constructor(code: PairingError["code"], message: string) {
    super(message);
    this.name = "PairingError";
    this.code = code;
  }
}

export interface PendingPairing {
  requestId: string;
  deviceId: string;
  /** 发码时钉入的租户归属；确认入册时原样落账。 */
  ownerUserId: string;
  name: string;
  publicKeyPem: string;
  fingerprint: string;
  requestedAt: number;
  expiresAt: number;
}

export type PairingStatus =
  | { state: "pending"; request: PendingPairing }
  | { state: "paired"; deviceId: string }
  | { state: "gone" };

export interface PairingServiceOptions {
  /** 时钟注入（用例定值）；缺省 Date.now。 */
  now?: () => number;
  /** 配对码有效期；缺省 5 分钟。 */
  codeTtlMs?: number;
  /** pending 请求有效期（等桌面确认的窗口）；缺省 10 分钟。 */
  pendingTtlMs?: number;
}

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // 去易混字符（I/L/O/0/1）
const CODE_LENGTH = 8;
export const DEFAULT_PAIRING_CODE_TTL_MS = 5 * 60_000;
export const DEFAULT_PENDING_TTL_MS = 10 * 60_000;

const MAX_OUTSTANDING_CODES115 = 64;
const MAX_PENDING115 = 64;
const MAX_FAILED_ATTEMPTS115 = 20;

function sanitizeTtl115(value: number | undefined, fallback: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.min(value, max)
    : fallback;
}

interface OutstandingCode {
  expiresAt: number;
  ownerUserId: string;
}

export class PairingService {
  private readonly registry: DeviceRegistry;
  private readonly now: () => number;
  private readonly codeTtlMs: number;
  private readonly pendingTtlMs: number;
  /** codeHash(hex sha256) → 账目；明文码从不保存。 */
  private readonly codes = new Map<string, OutstandingCode>();
  private readonly pending = new Map<string, PendingPairing>();
  /** 已确认的 requestId → deviceId（保留到 pending 到期，供手机轮询到结果）。 */
  private readonly settled = new Map<string, { deviceId: string; expiresAt: number }>();
  private failedAttempts115 = 0;

  constructor(registry: DeviceRegistry, options: PairingServiceOptions = {}) {
    this.registry = registry;
    this.now = options.now ?? Date.now;
    // loop115: NaN/negative TTLs made expiresAt NaN and codes/pendings
    // never expired (every <= comparison false). Sanitize + clamp.
    this.codeTtlMs = sanitizeTtl115(options.codeTtlMs, DEFAULT_PAIRING_CODE_TTL_MS, 30 * 60_000);
    this.pendingTtlMs = sanitizeTtl115(options.pendingTtlMs, DEFAULT_PENDING_TTL_MS, 60 * 60_000);
  }

  private nowMs(): number {
    const now = this.now();
    if (!Number.isFinite(now)) throw new Error("PairingService: clock returned a non-finite time");
    return now;
  }

  /**
   * 桌面侧发码：返回明文配对码（8 位分组显示如 "ABCD-2345"，输入时
   * 忽略大小写与连字符）。只此一次可见——本服务只留哈希。
   */
  issueCode(ownerUserId = "web"): string {
    // loop115: no 128-char truncation (owner collision, see fold) and no
    // control characters; outstanding codes are capped so the guessing
    // surface and memory stay bounded.
    const owner = typeof ownerUserId === "string" ? ownerUserId.trim() : "";
    if (!owner || owner.length > 256 || /[\u0000-\u001f\u007f]/.test(owner)) {
      throw new Error("PairingService.issueCode: ownerUserId shape invalid");
    }
    this.sweep();
    if (this.codes.size >= MAX_OUTSTANDING_CODES115) {
      throw new PairingError("pairing-capacity", "too many outstanding pairing codes; wait for one to expire");
    }
    // Rejection sampling: 256 % 31 = 8 biased the first 8 alphabet chars.
    let raw = "";
    while (raw.length < CODE_LENGTH) {
      for (const byte of randomBytes(CODE_LENGTH)) {
        if (byte >= 248) continue;
        raw += CODE_ALPHABET[byte % CODE_ALPHABET.length];
        if (raw.length === CODE_LENGTH) break;
      }
    }
    const hash = createHash("sha256").update(raw, "utf8").digest("hex");
    this.codes.set(hash, { expiresAt: this.nowMs() + this.codeTtlMs, ownerUserId: owner });
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
  }

  /**
   * 手机侧凭码挂配对请求：校验码（不存在/过期逐项报错）→ 校验对端
   * 公钥（须为 Ed25519）与名称 → 码即时消费 → 生成 pending（requestId
   * 为 128-bit 随机，兼作手机轮询状态的凭据）。此时尚未入册——须桌面
   * confirmPairing 才生效（双向确认）。
   */
  requestPairing(input: { code: string; name: string; publicKeyPem: string }): PendingPairing {
    // 码的查验必须先于 sweep：sweep 会把过期码直接清掉，过期就报不出
    // expired 而与「不存在」混成 invalid。码在任何一次请求尝试开始时
    // 即被消费（校验失败也不复活——防拿着码反复试探名称/公钥校验面）。
    const normalized = typeof input.code === "string"
      ? input.code.toUpperCase().replace(/[^A-Z0-9]/g, "")
      : "";
    const hash = createHash("sha256").update(normalized, "utf8").digest("hex");
    const outstanding = normalized.length === CODE_LENGTH ? this.codes.get(hash) : undefined;
    if (!outstanding) {
      // loop115: online guessing was unbounded within the code TTL.
      // After MAX_FAILED_ATTEMPTS115 wrong guesses every outstanding
      // code is burned; the desktop user re-issues (pairing needs them
      // present anyway), so guesses per issued code stay bounded.
      this.failedAttempts115 += 1;
      if (this.failedAttempts115 >= MAX_FAILED_ATTEMPTS115) {
        this.codes.clear();
        this.failedAttempts115 = 0;
      }
      throw new PairingError("pairing-code-invalid", "pairing code is invalid or already used");
    }
    this.failedAttempts115 = 0;
    this.codes.delete(hash); // 单次使用：尝试即消费
    if (outstanding.expiresAt <= this.nowMs()) {
      throw new PairingError("pairing-code-expired", "pairing code has expired; ask the desktop to issue a new one");
    }
    this.sweep();
    const name = typeof input.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 80) {
      throw new PairingError("device-name-invalid", "pairing request: device name must be 1–80 chars");
    }
    if (typeof input.publicKeyPem !== "string" || input.publicKeyPem.length > 4096) {
      throw new PairingError("device-key-invalid", "pairing request: public key must be an Ed25519 PEM");
    }
    let fingerprint: string;
    try {
      const key = createPublicKey(input.publicKeyPem);
      if (key.asymmetricKeyType !== "ed25519") throw new Error("not ed25519");
      fingerprint = deviceFingerprint(input.publicKeyPem);
    } catch {
      throw new PairingError("device-key-invalid", "pairing request: public key must be an Ed25519 PEM");
    }
    const deviceId = deviceIdFromFingerprint(fingerprint);
    if (this.registry.isAuthorized(deviceId)) {
      throw new PairingError("device-already-paired", "this device is already paired");
    }
    // loop115: a fresh request from the same device supersedes its old
    // pending (duplicate pendings made the second confirm throw and
    // linger in the desktop list); total pendings are capped.
    for (const [id, pending] of this.pending) {
      if (pending.deviceId === deviceId) this.pending.delete(id);
    }
    if (this.pending.size >= MAX_PENDING115) {
      throw new PairingError("pairing-capacity", "too many pending pairing requests");
    }
    const now = this.nowMs();
    const request: PendingPairing = {
      requestId: randomBytes(16).toString("hex"),
      deviceId,
      ownerUserId: outstanding.ownerUserId,
      name,
      publicKeyPem: input.publicKeyPem,
      fingerprint,
      requestedAt: now,
      expiresAt: now + this.pendingTtlMs,
    };
    this.pending.set(request.requestId, request);
    return { ...request };
  }

  /** 桌面侧待确认列表（确认界面数据源）。 */
  pendingPairings(): PendingPairing[] {
    this.sweep();
    return [...this.pending.values()].map((request) => ({ ...request }));
  }

  /**
   * 桌面侧确认：落 device/paired 入册并返回名册记录。pending 不存在/
   * 已过期逐项报错；入册冲突（如确认前该设备已被别路配成 active）由
   * 名册写侧响亮拒绝、pending 保留待处理（不静默吞）。
   */
  confirmPairing(requestId: string): DeviceRecord {
    // 过期与未知分开报：先于 sweep 查原始账，过期者明确回 expired 而非
    // 与「从没有过」混成 unknown——桌面用户要知道是等太久还是 id 写错。
    const raw = this.pending.get(requestId);
    if (raw && raw.expiresAt <= this.nowMs()) {
      this.pending.delete(requestId);
      throw new PairingError(
        "pairing-request-expired",
        `pairing request ${requestId} expired before confirmation; ask the device to request again`,
      );
    }
    this.sweep();
    const request = this.pending.get(requestId);
    if (!request) {
      throw new PairingError("pairing-request-unknown", `no pending pairing request ${requestId}`);
    }
    const record = this.registry.recordPaired({
      deviceId: request.deviceId,
      ownerUserId: request.ownerUserId,
      name: request.name,
      publicKeyPem: request.publicKeyPem,
      fingerprint: request.fingerprint,
    });
    this.pending.delete(requestId);
    this.settled.set(requestId, { deviceId: request.deviceId, expiresAt: request.expiresAt });
    return record;
  }

  /** 桌面侧拒绝：弃 pending，不留账。未知 id 响亮报错（防误以为拒掉了）。 */
  rejectPairing(requestId: string): void {
    this.sweep();
    if (!this.pending.delete(requestId)) {
      throw new PairingError("pairing-request-unknown", `no pending pairing request ${requestId}`);
    }
  }

  /** 手机侧轮询：pending / paired（带 deviceId）/ gone（被拒、过期或未知不区分）。 */
  pairingStatus(requestId: string): PairingStatus {
    this.sweep();
    const request = this.pending.get(requestId);
    if (request) return { state: "pending", request: { ...request } };
    const settled = this.settled.get(requestId);
    if (settled) return { state: "paired", deviceId: settled.deviceId };
    return { state: "gone" };
  }

  /** 过期清扫（码/pending/settled 三面，惰性执行于每次公开调用）。 */
  private sweep(): void {
    const now = this.nowMs();
    for (const [hash, code] of this.codes) if (code.expiresAt <= now) this.codes.delete(hash);
    for (const [id, request] of this.pending) if (request.expiresAt <= now) this.pending.delete(id);
    for (const [id, entry] of this.settled) if (entry.expiresAt <= now) this.settled.delete(id);
  }
}

// —— 通道请求防重放 ——

export type ReplayVerdict =
  | { ok: true }
  | { ok: false; code: "request-expired" | "replay-detected" | "request-malformed" | "request-rate-limited" };

export const DEFAULT_REQUEST_WINDOW_MS = 120_000;
export const DEFAULT_MAX_NONCES_PER_DEVICE = 1024;

/**
 * 请求级防重放守卫：设备维度 nonce 集＋时间戳窗口。口径钉死：
 * - 时间戳须落在 ±windowMs 内（远端时钟漂移超窗即拒，码 request-expired）；
 * - 同一设备同一 nonce 只许用一次（重放原样请求必命中，码 replay-detected）；
 * - nonce 只需在窗口内留存——超窗的时间戳本身就会被拒，故条目按窗口
 *   惰性清扫；单设备条数另有硬顶（超顶淘汰最旧，防内存被刷爆）。
 * 进程重启即清：窗口只有 2 分钟量级，重启后旧请求的时间戳也已出窗，
 * 不构成可利用的重放面（口径如实钉此）。
 */
export class NonceGuard {
  private readonly now: () => number;
  private readonly windowMs: number;
  private readonly maxPerDevice: number;
  private readonly seen = new Map<string, Map<string, number>>();

  constructor(options: { now?: () => number; windowMs?: number; maxNoncesPerDevice?: number } = {}) {
    this.now = options.now ?? Date.now;
    // loop115: NaN window never expired anything; maxPerDevice 0 evicted
    // the just-recorded nonce so every replay passed; NaN cap grew the
    // bucket without bound. Sanitize both.
    this.windowMs = typeof options.windowMs === "number" && Number.isFinite(options.windowMs) && options.windowMs > 0
      ? options.windowMs
      : DEFAULT_REQUEST_WINDOW_MS;
    this.maxPerDevice = typeof options.maxNoncesPerDevice === "number" &&
        Number.isFinite(options.maxNoncesPerDevice) && options.maxNoncesPerDevice >= 1
      ? Math.floor(options.maxNoncesPerDevice)
      : DEFAULT_MAX_NONCES_PER_DEVICE;
  }

  /** 校验并登记一个已签请求的 (timestamp, nonce)；通过才登记（失败不占位）。 */
  checkAndRecord(deviceId: string, timestamp: number, nonce: string): ReplayVerdict {
    if (
      typeof deviceId !== "string" ||
      deviceId.length === 0 ||
      deviceId.length > 128 ||
      typeof timestamp !== "number" ||
      !Number.isFinite(timestamp) ||
      typeof nonce !== "string" ||
      nonce.length === 0 ||
      nonce.length > 128 ||
      /[\r\n]/.test(nonce)
    ) {
      return { ok: false, code: "request-malformed" };
    }
    const now = this.now();
    if (!Number.isFinite(now)) return { ok: false, code: "request-malformed" };
    if (Math.abs(now - timestamp) > this.windowMs) {
      return { ok: false, code: "request-expired" };
    }
    let bucket = this.seen.get(deviceId);
    if (!bucket) {
      bucket = new Map();
      this.seen.set(deviceId, bucket);
    }
    // loop115: entries expire at timestamp+window, not record-time+window.
    // A request stamped at the future edge (now+window) was swept after
    // one window while its timestamp stayed acceptable for a second
    // window — a clean replay. Full buckets now reject new nonces
    // instead of evicting unexpired ones (eviction reopened replay for
    // the evicted nonce inside its window).
    for (const [seenNonce, expiresAt] of bucket) {
      if (now > expiresAt) bucket.delete(seenNonce);
    }
    if (bucket.has(nonce)) {
      return { ok: false, code: "replay-detected" };
    }
    if (bucket.size >= this.maxPerDevice) {
      return { ok: false, code: "request-rate-limited" };
    }
    bucket.set(nonce, timestamp + this.windowMs);
    return { ok: true };
  }
}
