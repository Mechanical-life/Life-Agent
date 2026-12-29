// 审批推送通道（T-84 批三，P-马02）：Web Push 自研薄发送器——
// VAPID 签名（RFC 8292）＋aes128gcm 载荷加密（RFC 8291）全走
// Node 内置 crypto，零新依赖（web-push 库 MPL-2.0 且两年未发版，
// 深探裁定拒引）。职责四件：VAPID 钥的生成/持久化、订阅的存储与
// 校验、审批事件到推送的触发（挂 EventLog.subscribe 旁路缝）、
// 发送与失效清理。推送只是铃铛不是钥匙：通知不带裁决能力，点开
// 后仍走既有 resume 通道与归属校验；载荷只带动作类别（工具标识
// 名）与会话 id——builder 入参结构上读不到审批 detail 的
// summary/args。隐私纪律：订阅 endpoint 是可直达用户设备的地址
// 型数据，按凭据级对待——落盘 0600、不入事件日志、不经协议面
// 回流（面只回 id 与时间）、日志/统计只记计数与状态码。
import {
  createCipheriv,
  createPrivateKey,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  sign as cryptoSign,
  type JsonWebKey,
  type KeyObject,
} from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { isPrivateNetworkHost } from "../access/domain-allowlist.js";
import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";

/* —— base64url —— */

export function base64urlEncode(bytes: Buffer): string {
  return bytes.toString("base64url");
}

export function base64urlDecode(text: string): Buffer {
  return Buffer.from(text, "base64url");
}

/* —— VAPID（RFC 8292） —— */

export interface VapidKeys {
  /** 未压缩点（65B，0x04 前缀）的 base64url——浏览器 applicationServerKey 与 JWT 的 k 参数同值。 */
  publicKey: string;
  /** 私钥 JWK（落盘形态；只在本进程与钥文件内存在）。 */
  privateKeyJwk: JsonWebKey;
}

function publicKeyBytesFromJwk(jwk: JsonWebKey): Buffer {
  const x = base64urlDecode(String(jwk.x ?? ""));
  const y = base64urlDecode(String(jwk.y ?? ""));
  return Buffer.concat([Buffer.from([0x04]), x, y]);
}

/** 生成一对新的 VAPID 钥（P-256）。 */
export function generateVapidKeys(): VapidKeys {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" }) as JsonWebKey;
  return { publicKey: base64urlEncode(publicKeyBytesFromJwk(jwk)), privateKeyJwk: jwk };
}

function writeSecretFile(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, file);
}

/**
 * 读或建 VAPID 钥文件：文件在则解析（形状坏响亮抛错——静默换钥
 * 等于全部存量订阅无声失效，不许）；不在则生成并 0600 落盘。
 * 轮换口径：缺省不轮换；泄露处置＝删文件重启（全量重订阅）。
 */
export function loadOrCreateVapidKeys(file: string): VapidKeys {
  if (existsSync(file)) {
    const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<VapidKeys>;
    if (
      typeof parsed.publicKey !== "string" ||
      !parsed.privateKeyJwk ||
      typeof parsed.privateKeyJwk !== "object"
    ) {
      throw new Error(`push: vapid key file ${file} is malformed (refusing to silently rotate keys)`);
    }
    // 公钥以 JWK 派生值为准回算，防文件里公私钥不配对。
    const derived = base64urlEncode(publicKeyBytesFromJwk(parsed.privateKeyJwk));
    if (derived !== parsed.publicKey) {
      throw new Error(`push: vapid key file ${file} has a mismatched public/private pair`);
    }
    return { publicKey: parsed.publicKey, privateKeyJwk: parsed.privateKeyJwk };
  }
  const keys = generateVapidKeys();
  writeSecretFile(file, JSON.stringify(keys, null, 2));
  return keys;
}

function vapidPrivateKeyObject(keys: VapidKeys): KeyObject {
  return createPrivateKey({ key: keys.privateKeyJwk, format: "jwk" });
}

/**
 * VAPID Authorization 头（RFC 8292 第 3 节）：ES256 JWT——aud 为
 * 订阅端点 origin、exp 为 now＋12h（规范上限 24h）、sub 为运营者
 * 联系串。
 */
export function createVapidAuthorization(input: {
  endpoint: string;
  subject: string;
  keys: VapidKeys;
  now?: number;
}): string {
  const aud = new URL(input.endpoint).origin;
  const nowSec = Math.floor((input.now ?? Date.now()) / 1000);
  const header = base64urlEncode(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" }), "utf8"));
  const payload = base64urlEncode(
    Buffer.from(JSON.stringify({ aud, exp: nowSec + 12 * 3600, sub: input.subject }), "utf8"),
  );
  const signingInput = `${header}.${payload}`;
  const signature = cryptoSign("sha256", Buffer.from(signingInput, "utf8"), {
    key: vapidPrivateKeyObject(input.keys),
    dsaEncoding: "ieee-p1363",
  });
  return `vapid t=${signingInput}.${base64urlEncode(signature)}, k=${input.keys.publicKey}`;
}

/* —— 载荷加密（RFC 8291 aes128gcm，单记录） —— */

export interface PushEncryptionInjection {
  /** 16B salt（缺省随机）——仅供 RFC 8291 附录 A 官方向量对钉。 */
  salt?: Buffer;
  /** 临时（发送方）P-256 私钥 JWK（缺省现生成）——同上。 */
  ephemeralPrivateKeyJwk?: JsonWebKey;
}

function ecKeyObjectsFromJwk(jwk: JsonWebKey): { privateKey: KeyObject; publicBytes: Buffer } {
  return {
    privateKey: createPrivateKey({ key: jwk, format: "jwk" }),
    publicBytes: publicKeyBytesFromJwk(jwk),
  };
}

function generateEphemeral(): { privateKey: KeyObject; publicBytes: Buffer } {
  const { privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const jwk = privateKey.export({ format: "jwk" }) as JsonWebKey;
  return { privateKey, publicBytes: publicKeyBytesFromJwk(jwk) };
}

function hkdfSha256(salt: Buffer, ikm: Buffer, info: Buffer, length: number): Buffer {
  return Buffer.from(hkdfSync("sha256", ikm, salt, info, length));
}

/**
 * RFC 8291 第 3.3/3.4 节＋RFC 8188 aes128gcm：ECDH 共享秘密先与
 * auth 秘密经 HKDF 结合成 IKM，再以随机 salt 派生 CEK/nonce；
 * 单记录 AES-128-GCM（明文加 0x02 分隔符，rs=4096）。输出为
 * 86B 头（salt/rs/idlen/发送方公钥）加密文（含 16B GCM tag）。
 */
export function encryptPushPayload(
  subscription: { p256dh: string; auth: string },
  plaintext: Buffer,
  injection: PushEncryptionInjection = {},
): Buffer {
  const uaPublic = base64urlDecode(subscription.p256dh);
  if (uaPublic.length !== 65 || uaPublic[0] !== 0x04) {
    throw new Error("push: subscription p256dh is not a 65-byte uncompressed P-256 point");
  }
  const authSecret = base64urlDecode(subscription.auth);
  if (authSecret.length !== 16) {
    throw new Error("push: subscription auth secret is not 16 bytes");
  }
  if (plaintext.length + 1 + 16 > 4096) {
    throw new Error("push: plaintext exceeds the single-record aes128gcm limit");
  }
  const ephemeral = injection.ephemeralPrivateKeyJwk
    ? ecKeyObjectsFromJwk(injection.ephemeralPrivateKeyJwk)
    : generateEphemeral();
  const uaPublicKey = createPublicKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: base64urlEncode(uaPublic.subarray(1, 33)),
      y: base64urlEncode(uaPublic.subarray(33, 65)),
    },
    format: "jwk",
  });
  const ecdhSecret = diffieHellman({ privateKey: ephemeral.privateKey, publicKey: uaPublicKey });
  // RFC 8291 第 3.3 节：salt=auth、info 为 "WebPush: info" 加零
  // 字节加双公钥，派生 IKM(32)。
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info", "utf8"),
    Buffer.from([0x00]),
    uaPublic,
    ephemeral.publicBytes,
  ]);
  const ikm = hkdfSha256(authSecret, ecdhSecret, keyInfo, 32);
  // RFC 8188：salt 为随机 16B，派生 CEK(16) 与 NONCE(12)。
  const salt = injection.salt ?? randomBytes(16);
  const cek = hkdfSha256(
    salt,
    ikm,
    Buffer.concat([Buffer.from("Content-Encoding: aes128gcm", "utf8"), Buffer.from([0x00])]),
    16,
  );
  const nonce = hkdfSha256(
    salt,
    ikm,
    Buffer.concat([Buffer.from("Content-Encoding: nonce", "utf8"), Buffer.from([0x00])]),
    12,
  );
  const record = Buffer.concat([plaintext, Buffer.from([0x02])]);
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  const ciphertext = Buffer.concat([cipher.update(record), cipher.final(), cipher.getAuthTag()]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16);
  header[20] = ephemeral.publicBytes.length;
  return Buffer.concat([header, ephemeral.publicBytes, ciphertext]);
}

/* —— 订阅存储 —— */

export class PushValidationError extends Error {
  readonly code: "invalid-endpoint" | "endpoint-not-public" | "invalid-p256dh" | "invalid-auth";
  constructor(code: PushValidationError["code"], message: string) {
    super(message);
    this.name = "PushValidationError";
    this.code = code;
  }
}

export interface PushSubscriptionRecord {
  id: string;
  actorKey: string;
  endpoint: string;
  keys: { p256dh: string; auth: string };
  lang?: string;
  createdAt: number;
}

/** actor 归属键：订阅与审批事件按同一键对位（userId 与 botId 双段，缺段以空串占位）。 */
export function pushActorKey(actor: ActorRef | undefined): string {
  return `${actor?.userId ?? ""}\n${actor?.botId ?? ""}`;
}

export function validatePushEndpoint(endpoint: unknown): string {
  if (typeof endpoint !== "string" || endpoint.length === 0 || endpoint.length > 2048) {
    throw new PushValidationError("invalid-endpoint", "push endpoint must be a non-empty URL string");
  }
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new PushValidationError("invalid-endpoint", "push endpoint is not a URL");
  }
  if (url.protocol !== "https:") {
    throw new PushValidationError("invalid-endpoint", "push endpoint must be https");
  }
  // SSRF 恒拦线（与凭据端点同口径）：字面私网/回环/链路本地/
  // localhost 永不接受为推送目的地——真 push 服务端点恒为厂商
  // 公网域名。
  if (isPrivateNetworkHost(url.hostname)) {
    throw new PushValidationError("endpoint-not-public", "push endpoint host is not a public host");
  }
  return endpoint;
}

export function validateSubscriptionKeys(keys: unknown): { p256dh: string; auth: string } {
  const record = (keys ?? {}) as { p256dh?: unknown; auth?: unknown };
  if (typeof record.p256dh !== "string") {
    throw new PushValidationError("invalid-p256dh", "keys.p256dh must be a base64url string");
  }
  let p256dh: Buffer;
  try {
    p256dh = base64urlDecode(record.p256dh);
  } catch {
    throw new PushValidationError("invalid-p256dh", "keys.p256dh is not base64url");
  }
  if (p256dh.length !== 65 || p256dh[0] !== 0x04) {
    throw new PushValidationError("invalid-p256dh", "keys.p256dh is not a 65-byte uncompressed point");
  }
  if (typeof record.auth !== "string") {
    throw new PushValidationError("invalid-auth", "keys.auth must be a base64url string");
  }
  let auth: Buffer;
  try {
    auth = base64urlDecode(record.auth);
  } catch {
    throw new PushValidationError("invalid-auth", "keys.auth is not base64url");
  }
  if (auth.length !== 16) {
    throw new PushValidationError("invalid-auth", "keys.auth is not 16 bytes");
  }
  return { p256dh: record.p256dh, auth: record.auth };
}

interface PushStoreFile {
  version: 1;
  subscriptions: PushSubscriptionRecord[];
}

/**
 * 订阅名册：JSON 文件落盘（0600、原子写、坏文件响亮抛错——与
 * aux-archive 等名册同口径）。变更即落盘（订阅是低频写，不攒批）。
 * endpoint 与 keys 只在本文件与发送瞬间存在，永不外流到日志、
 * 事件或协议面投影。
 */
export class PushSubscriptionStore {
  private readonly file: string;
  private records: PushSubscriptionRecord[] = [];

  constructor(file: string) {
    this.file = file;
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf8")) as Partial<PushStoreFile>;
      if (!parsed || !Array.isArray(parsed.subscriptions)) {
        throw new Error(`push: subscription store ${file} is malformed`);
      }
      this.records = parsed.subscriptions as PushSubscriptionRecord[];
    }
  }

  private persist(): void {
    const body: PushStoreFile = { version: 1, subscriptions: this.records };
    writeSecretFile(this.file, JSON.stringify(body, null, 2));
  }

  get count(): number {
    return this.records.length;
  }

  listForActor(actorKey: string): PushSubscriptionRecord[] {
    return this.records.filter((record) => record.actorKey === actorKey);
  }

  /** 新增订阅：同 actor 加同 endpoint 幂等回既有条目（浏览器重订阅不攒重复行）。 */
  add(input: {
    actorKey: string;
    endpoint: string;
    keys: { p256dh: string; auth: string };
    lang?: string;
  }): { record: PushSubscriptionRecord; created: boolean } {
    const endpoint = validatePushEndpoint(input.endpoint);
    const keys = validateSubscriptionKeys(input.keys);
    const existing = this.records.find(
      (record) => record.actorKey === input.actorKey && record.endpoint === endpoint,
    );
    if (existing) {
      // 同端点换钥（浏览器轮换订阅钥）时以新钥为准，避免推向失效钥。
      if (existing.keys.p256dh !== keys.p256dh || existing.keys.auth !== keys.auth) {
        existing.keys = keys;
        this.persist();
      }
      return { record: existing, created: false };
    }
    const record: PushSubscriptionRecord = {
      id: randomBytes(16).toString("hex"),
      actorKey: input.actorKey,
      endpoint,
      keys,
      ...(input.lang ? { lang: input.lang } : {}),
      createdAt: Date.now(),
    };
    this.records.push(record);
    this.persist();
    return { record, created: true };
  }

  /** 按 id 加归属删除：归属不符视同不存在（面回 404 不泄露存在性）。 */
  remove(id: string, actorKey: string): boolean {
    const index = this.records.findIndex(
      (record) => record.id === id && record.actorKey === actorKey,
    );
    if (index < 0) return false;
    this.records.splice(index, 1);
    this.persist();
    return true;
  }

  /** 失效清理：push 服务回 404/410 时按 endpoint 摘除（不论归属）。 */
  removeByEndpoint(endpoint: string): boolean {
    const index = this.records.findIndex((record) => record.endpoint === endpoint);
    if (index < 0) return false;
    this.records.splice(index, 1);
    this.persist();
    return true;
  }
}

/* —— 载荷（零敏感构造） —— */

export type ApprovalPushPhase = "opened" | "expiring";

interface PushTextEntry {
  title: string;
  body: (tool: string | undefined, sessionId: string) => string;
}

const PUSH_TEXT: Record<"zh" | "en", Record<ApprovalPushPhase, PushTextEntry>> = {
  zh: {
    opened: {
      title: "需要审批",
      body: (tool, sessionId) => (tool ? `${tool} · 会话 ${sessionId}` : `会话 ${sessionId}`),
    },
    expiring: {
      title: "审批即将转入等待确认",
      body: (tool, sessionId) => (tool ? `${tool} · 会话 ${sessionId}` : `会话 ${sessionId}`),
    },
  },
  en: {
    opened: {
      title: "Approval needed",
      body: (tool, sessionId) => (tool ? `${tool} · session ${sessionId}` : `Session ${sessionId}`),
    },
    expiring: {
      title: "Approval about to wait for your decision",
      body: (tool, sessionId) => (tool ? `${tool} · session ${sessionId}` : `Session ${sessionId}`),
    },
  },
};

export interface ApprovalPushPayload {
  title: string;
  body: string;
  tag: string;
  data: { url: string; sessionId: string; interruptId: string };
}

/**
 * 推送载荷构造（纯函数）：入参只有动作类别（工具标识名）、会话
 * id 与中断 id——审批 detail 的 summary/args/summaryShown 在结构
 * 上进不来，这是「零内容原文」的构造性保证（钉以哨兵串验证）。
 */
export function buildApprovalPushPayload(input: {
  phase: ApprovalPushPhase;
  tool?: string;
  sessionId: string;
  interruptId: string;
  lang?: string;
}): ApprovalPushPayload {
  const table = input.lang?.toLowerCase().startsWith("zh") ? PUSH_TEXT.zh : PUSH_TEXT.en;
  const text = table[input.phase];
  return {
    title: text.title,
    body: text.body(input.tool, input.sessionId),
    tag: `approval-${input.interruptId}`,
    data: {
      url: `/?s=${encodeURIComponent(input.sessionId)}`,
      sessionId: input.sessionId,
      interruptId: input.interruptId,
    },
  };
}

/* —— 发送与触发 —— */

export type PushFetch = (
  url: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body: Buffer;
  },
) => Promise<{ status: number }>;

const defaultFetch: PushFetch = async (url, init) => {
  const response = await fetch(url, {
    method: init.method,
    headers: init.headers,
    body: new Uint8Array(init.body),
  });
  return { status: response.status };
};

export interface PushStats {
  sent: number;
  failed: number;
  removed: number;
  lastError?: string;
}

export interface ApprovalPushNotifierOptions {
  log: EventLog;
  store: PushSubscriptionStore;
  vapidKeys: VapidKeys;
  /** VAPID sub（联系串）；缺省 mailto:botwork@localhost。 */
  subject?: string;
  fetchImpl?: PushFetch;
  /** 事件无 actor 时的收件人归属（装配 actor——本地形态恒装配身份）。 */
  defaultActorKey: string;
}

/**
 * 审批推送通知器：订阅事件日志，approval 中断打开（opened）与
 * 90% 截止提醒（expiring）时向该 actor 的全部订阅推送。监听器
 * 内只组装加启动异步发送——发送慢/挂/抛错全在异步面收尾，绝不
 * 阻塞 append 与审批主链（EventLog 的监听器隔离之外再加一层
 * 自守）。
 */
export class ApprovalPushNotifier {
  private readonly store: PushSubscriptionStore;
  private readonly vapidKeys: VapidKeys;
  private readonly subject: string;
  private readonly fetchImpl: PushFetch;
  private readonly defaultActorKey: string;
  private readonly stats: PushStats = { sent: 0, failed: 0, removed: 0 };
  private readonly inflight = new Set<Promise<void>>();
  private unsubscribe: (() => void) | undefined;

  constructor(options: ApprovalPushNotifierOptions) {
    this.store = options.store;
    this.vapidKeys = options.vapidKeys;
    this.subject = options.subject ?? "mailto:botwork@localhost";
    this.fetchImpl = options.fetchImpl ?? defaultFetch;
    this.defaultActorKey = options.defaultActorKey;
    this.unsubscribe = options.log.subscribe((event) => this.onEvent(event));
  }

  close(): void {
    this.unsubscribe?.();
    this.unsubscribe = undefined;
  }

  snapshotStats(): PushStats {
    return { ...this.stats };
  }

  /** 等全部在飞发送落定（测试与关停用）。 */
  async flush(): Promise<void> {
    while (this.inflight.size > 0) {
      await Promise.all([...this.inflight]);
    }
  }

  private onEvent(event: SessionEvent): void {
    try {
      const data = (event.data ?? {}) as Record<string, unknown>;
      let phase: ApprovalPushPhase | undefined;
      let ttlSec: number | undefined;
      if (event.type === EventTypes.ProtocolInterrupt && data.kind === "approval") {
        phase = "opened";
        const deadline = typeof data.deadline === "number" ? data.deadline : undefined;
        ttlSec =
          deadline !== undefined
            ? Math.min(3600, Math.max(60, Math.round((deadline - Date.now()) / 1000)))
            : 1800;
      } else if (event.type === EventTypes.ApprovalReminder && data.threshold === 0.9) {
        phase = "expiring";
        const remainingMs = typeof data.remainingMs === "number" ? data.remainingMs : 180_000;
        ttlSec = Math.min(600, Math.max(30, Math.round(remainingMs / 1000)));
      }
      if (!phase || ttlSec === undefined) return;
      const interruptId = typeof data.interruptId === "string" ? data.interruptId : undefined;
      if (!interruptId) return;
      // detail 只取 tool（动作类别标识）一字段——summary/args 不读。
      const detail = (data.detail ?? {}) as Record<string, unknown>;
      const tool = typeof detail.tool === "string" ? detail.tool : undefined;
      const actorKey = event.actor ? pushActorKey(event.actor) : this.defaultActorKey;
      const targets = this.store.listForActor(actorKey);
      if (targets.length === 0) return;
      for (const record of targets) {
        const payload = buildApprovalPushPayload({
          phase,
          ...(tool !== undefined ? { tool } : {}),
          sessionId: event.sessionId,
          interruptId,
          ...(record.lang !== undefined ? { lang: record.lang } : {}),
        });
        this.track(this.deliver(record, payload, ttlSec));
      }
    } catch {
      // 监听器自守：组装期任何异常都不许冒进 append 路径。
    }
  }

  private track(promise: Promise<void>): void {
    this.inflight.add(promise);
    void promise.finally(() => this.inflight.delete(promise));
  }

  private async deliver(
    record: PushSubscriptionRecord,
    payload: ApprovalPushPayload,
    ttlSec: number,
  ): Promise<void> {
    try {
      const body = encryptPushPayload(record.keys, Buffer.from(JSON.stringify(payload), "utf8"));
      const response = await this.fetchImpl(record.endpoint, {
        method: "POST",
        headers: {
          authorization: createVapidAuthorization({
            endpoint: record.endpoint,
            subject: this.subject,
            keys: this.vapidKeys,
          }),
          "content-encoding": "aes128gcm",
          "content-type": "application/octet-stream",
          ttl: String(ttlSec),
          urgency: "high",
        },
        body,
      });
      if (response.status >= 200 && response.status < 300) {
        this.stats.sent++;
      } else if (response.status === 404 || response.status === 410) {
        // 订阅已失效（退订/换机/清数据）：摘除，不再反复投递。
        if (this.store.removeByEndpoint(record.endpoint)) this.stats.removed++;
      } else {
        this.stats.failed++;
        this.stats.lastError = `push service answered ${response.status}`;
      }
    } catch (error) {
      // 发送失败静默降级：审批照常在面内可批，这里只计数。
      this.stats.failed++;
      this.stats.lastError = error instanceof Error ? error.name : "unknown-error";
    }
  }
}

/* —— 协议面服务（装配组合根） —— */

/**
 * 推送面服务：store＋notifier＋vapid 钥的组合根，供协议服务器以
 * PushServerFace 形状注入。归属键在此由 ActorRef 折算——面只见
 * actor、只回 id/时间/计数，endpoint 与 keys 永不经此流出。
 */
export class PushService {
  readonly store: PushSubscriptionStore;
  readonly notifier: ApprovalPushNotifier;
  private readonly vapidKeys: VapidKeys;

  constructor(input: {
    store: PushSubscriptionStore;
    notifier: ApprovalPushNotifier;
    vapidKeys: VapidKeys;
  }) {
    this.store = input.store;
    this.notifier = input.notifier;
    this.vapidKeys = input.vapidKeys;
  }

  get publicKey(): string {
    return this.vapidKeys.publicKey;
  }

  list(actor: ActorRef): { id: string; createdAt: number }[] {
    return this.store
      .listForActor(pushActorKey(actor))
      .map((record) => ({ id: record.id, createdAt: record.createdAt }));
  }

  subscribe(
    actor: ActorRef,
    input: { endpoint: unknown; keys: unknown; lang?: string },
  ): { id: string; createdAt: number; created: boolean } {
    const endpoint = validatePushEndpoint(input.endpoint);
    const keys = validateSubscriptionKeys(input.keys);
    const { record, created } = this.store.add({
      actorKey: pushActorKey(actor),
      endpoint,
      keys,
      ...(input.lang ? { lang: input.lang } : {}),
    });
    return { id: record.id, createdAt: record.createdAt, created };
  }

  unsubscribe(actor: ActorRef, id: string): boolean {
    return this.store.remove(id, pushActorKey(actor));
  }

  stats(): PushStats {
    return this.notifier.snapshotStats();
  }
}
