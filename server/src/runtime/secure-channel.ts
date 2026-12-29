// 端到端加密会话（批 14，P2-13-04 收口）：在批 13 签名通道之上补
// 内容保密——认证式临时密钥握手＋信封加密，局域网内报文内容不再可见。
// 信任根口径（钉死）：只用配对关系里既有的 Ed25519 设备身份（名册
// 公钥，见 identity.ts/devices.ts），不引入任何新信任根——握手双方
// 的每条消息都以设备私钥签、以对端名册公钥验；冒充者没有配对私钥
// 就签不出可验的握手，临时密钥因此被钉在已配对关系上。
// 握手（一次往返）：
//   发起方 beginSecureHandshake：生成临时 X25519 密钥对与 128-bit
//     随机 sessionId，产出 initiation{sessionId, ephemeralPublicKey,
//     signature}；签名对象规范串
//     "botwork-secure-v1\ninit\n<sessionId>\n<responderDeviceId>\n
//     <ephemeralPublicKey>"，经 DeviceIdentity.signPayload（域隔离）签署。
//   响应方 acceptSecureHandshake：以名册/给定公钥 verifyPayload 验签
//     （发起方 deviceId 与签名须对位）→ 生成自家临时对 → 签 response
//     （规范串 "…\nresp\n<sessionId>\n<initiatorDeviceId>\n
//     <ephemeralPublicKey>"）→ diffieHellman 得共享秘密。
//   发起方 complete(response)：验 response 签名后同样算共享秘密。
// 会话密钥：HKDF-SHA256（ikm＝共享秘密，salt＝sessionId 的 hex 解码
// 字节，info 按方向取 "botwork-secure-v1 c2s"/"botwork-secure-v1 s2c"，
// 32 字节）——双向密钥分离，c2s 的信封用 s2c 密钥解不开（也反之）。
// 信封：AES-256-GCM，12 字节随机 nonce，AAD＝sessionId 的 utf8 字节；
// data＝base64(密文‖16 字节 GCM tag)。篡改、错会话（AAD 不符）、错
// 方向（密钥不符）一律在 open 时抛错，不产出任何明文。
// 会话寿命：缺省 30 分钟（expiresAt/isExpired）；过期处置由调用方
// （通道层）执行——本层只报事实，不静默续期、不用过期会话冒充有效。

import {
  createCipheriv,
  createDecipheriv,
  createPublicKey,
  diffieHellman,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  type KeyObject,
} from "node:crypto";
import { DeviceIdentity } from "./identity.js";

/** 安全通道协议标识（签名规范串前缀与 HKDF info 前缀共用）。 */
export const SECURE_PROTOCOL = "botwork-secure-v1";
/** 会话缺省寿命：30 分钟。 */
export const DEFAULT_SECURE_SESSION_TTL_MS = 30 * 60_000;

const GCM_TAG_BYTES = 16;
const NONCE_BYTES = 12;
const SESSION_ID_BYTES = 16; // 128-bit
// loop109 深测收口：线上字段一律先有界再验签/解码——大字段不进
// 规范串哈希、不进 base64 解码；base64 须规范形（重编码逐字相等），
// 尾随垃圾/空白填充的同字节异形信封不再被当同一信封接受。
const MAX_PEER_DEVICE_ID_CHARS = 128;
const MAX_PEER_PEM_CHARS = 4096;
const MAX_EPHEMERAL_KEY_CHARS = 512; // X25519 SPKI DER 44B → base64 60 字符
const MAX_SIGNATURE_CHARS = 512; // Ed25519 签名 64B → base64 88 字符
const EPHEMERAL_DER_BYTES = 44;
const SIGNATURE_BYTES = 64;
/** 信封明文/密文帽：与 relay agent 响应有界读同量级（16MiB）。 */
export const MAX_SECURE_PLAINTEXT_BYTES = 16 * 1024 * 1024;

export interface SecureInitiation {
  sessionId: string;
  /** 发起方临时 X25519 公钥（SPKI DER 的 base64）。 */
  ephemeralPublicKey: string;
  /** 发起方设备签名（base64），规范串见文件头。 */
  signature: string;
}

export interface SecureResponse {
  sessionId: string;
  /** 响应方临时 X25519 公钥（SPKI DER 的 base64）。 */
  ephemeralPublicKey: string;
  /** 响应方设备签名（base64），规范串见文件头。 */
  signature: string;
}

/** 密封信封（线上形状）：nonce/data 均为 base64；data＝密文‖GCM tag。 */
export interface SealedEnvelope {
  sessionId: string;
  nonce: string;
  data: string;
}

export interface SecureHandshakeOptions {
  /** 时钟注入（用例定值）；缺省 Date.now。 */
  now?: () => number;
  /** 会话寿命；缺省 DEFAULT_SECURE_SESSION_TTL_MS。 */
  ttlMs?: number;
}

/** 对端身份引用：deviceId 与其 Ed25519 公钥 PEM（名册材料）。 */
export interface SecurePeer {
  deviceId: string;
  publicKeyPem: string;
}

export type SecureRole = "initiator" | "responder";

function initPayload(sessionId: string, responderDeviceId: string, ephemeralPublicKey: string): string {
  return [SECURE_PROTOCOL, "init", sessionId, responderDeviceId, ephemeralPublicKey].join("\n");
}

function respPayload(sessionId: string, initiatorDeviceId: string, ephemeralPublicKey: string): string {
  return [SECURE_PROTOCOL, "resp", sessionId, initiatorDeviceId, ephemeralPublicKey].join("\n");
}

function exportPublicKeyB64(key: KeyObject): string {
  return (key.export({ type: "spki", format: "der" }) as Buffer).toString("base64");
}

/** 规范 base64：字符集/长度合法且重编码逐字相等（拒垃圾填充与空白异形）。 */
function decodeCanonicalB64(value: unknown, maxChars: number): Buffer | null {
  if (typeof value !== "string" || value.length === 0 || value.length > maxChars) return null;
  if (value.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const raw = Buffer.from(value, "base64");
  return raw.toString("base64") === value ? raw : null;
}

function assertPeer(peer: SecurePeer): void {
  if (
    !peer ||
    typeof peer !== "object" ||
    typeof peer.deviceId !== "string" ||
    peer.deviceId.length === 0 ||
    peer.deviceId.length > MAX_PEER_DEVICE_ID_CHARS ||
    !/^[A-Za-z0-9._:-]+$/.test(peer.deviceId) ||
    typeof peer.publicKeyPem !== "string" ||
    peer.publicKeyPem.length === 0 ||
    peer.publicKeyPem.length > MAX_PEER_PEM_CHARS
  ) {
    throw new Error("secure-channel: peer must carry a bounded deviceId and publicKeyPem");
  }
}

function assertIdentity(identity: DeviceIdentity): void {
  if (
    !identity ||
    typeof identity !== "object" ||
    typeof identity.deviceId !== "string" ||
    !/^[A-Za-z0-9._:-]+$/.test(identity.deviceId) ||
    identity.deviceId.length > MAX_PEER_DEVICE_ID_CHARS ||
    typeof identity.signPayload !== "function"
  ) {
    throw new Error("secure-channel: identity must be a DeviceIdentity");
  }
}

/** 脏选项 fail-closed 回缺省：NaN/Infinity ttl 或时钟曾让会话永不过期。 */
function resolveOptions(options: SecureHandshakeOptions): { nowFn: () => number; ttlMs: number } {
  const rawNow = options && typeof options === "object" ? options.now : undefined;
  const nowFn = (): number => {
    try {
      const v = typeof rawNow === "function" ? rawNow() : Date.now();
      return typeof v === "number" && Number.isFinite(v) ? v : Date.now();
    } catch {
      return Date.now();
    }
  };
  const rawTtl = options && typeof options === "object" ? options.ttlMs : undefined;
  const ttlMs =
    typeof rawTtl === "number" && Number.isFinite(rawTtl) ? rawTtl : DEFAULT_SECURE_SESSION_TTL_MS;
  return { nowFn, ttlMs };
}

function importEphemeralPublicKey(b64: string): KeyObject {
  const der = decodeCanonicalB64(b64, MAX_EPHEMERAL_KEY_CHARS);
  if (!der || der.length !== EPHEMERAL_DER_BYTES) {
    throw new Error("secure-channel: ephemeral public key is not valid SPKI DER");
  }
  let key: KeyObject;
  try {
    key = createPublicKey({
      key: der,
      format: "der",
      type: "spki",
    });
  } catch (cause) {
    throw new Error("secure-channel: ephemeral public key is not valid SPKI DER", { cause });
  }
  if (key.asymmetricKeyType !== "x25519") {
    throw new Error("secure-channel: ephemeral public key is not X25519");
  }
  return key;
}

function assertSessionId(sessionId: unknown): asserts sessionId is string {
  if (typeof sessionId !== "string" || !/^[0-9a-f]{32}$/.test(sessionId)) {
    throw new Error("secure-channel: sessionId must be 128-bit random hex (32 hex chars)");
  }
}

function deriveDirectionKey(
  secret: Buffer,
  sessionId: string,
  direction: "c2s" | "s2c",
): Buffer {
  const salt = Buffer.from(sessionId, "hex");
  const derived = hkdfSync("sha256", secret, salt, `${SECURE_PROTOCOL} ${direction}`, 32);
  return Buffer.from(derived);
}

/**
 * 已建立的加密会话：按角色持收发两向密钥（发起方 send＝c2s、
 * recv＝s2c；响应方相反）。seal/open 只做信封层，不查过期——过期
 * 判定走 isExpired()，由通道层在收发前执行。
 */
export class SecureSession {
  readonly sessionId: string;
  readonly role: SecureRole;
  /** 对端设备 id（握手对位的那台已配对设备）。 */
  readonly peerDeviceId: string;
  readonly expiresAt: number;
  private readonly sendKey: Buffer;
  private readonly recvKey: Buffer;
  private readonly nowFn: () => number;

  constructor(input: {
    sessionId: string;
    role: SecureRole;
    peerDeviceId: string;
    sendKey: Buffer;
    recvKey: Buffer;
    expiresAt: number;
    now?: () => number;
  }) {
    assertSessionId(input.sessionId);
    if (input.role !== "initiator" && input.role !== "responder") {
      throw new Error("secure-channel: session role must be initiator or responder");
    }
    if (
      typeof input.peerDeviceId !== "string" ||
      !/^[A-Za-z0-9._:-]+$/.test(input.peerDeviceId) ||
      input.peerDeviceId.length > MAX_PEER_DEVICE_ID_CHARS ||
      !Buffer.isBuffer(input.sendKey) ||
      input.sendKey.length !== 32 ||
      !Buffer.isBuffer(input.recvKey) ||
      input.recvKey.length !== 32 ||
      typeof input.expiresAt !== "number" ||
      !Number.isFinite(input.expiresAt)
    ) {
      throw new Error("secure-channel: session requires bounded peer, 32-byte keys and finite expiry");
    }
    this.sessionId = input.sessionId;
    this.role = input.role;
    this.peerDeviceId = input.peerDeviceId;
    this.expiresAt = input.expiresAt;
    this.sendKey = input.sendKey;
    this.recvKey = input.recvKey;
    const rawNow = input.now;
    this.nowFn = (): number => {
      try {
        const v = typeof rawNow === "function" ? rawNow() : Date.now();
        return typeof v === "number" && Number.isFinite(v) ? v : Date.now();
      } catch {
        return Date.now();
      }
    };
  }

  isExpired(at?: number): boolean {
    const t = typeof at === "number" && Number.isFinite(at) ? at : this.nowFn();
    return t >= this.expiresAt;
  }

  /** 密封：AES-256-GCM（随机 nonce、AAD＝sessionId）→ SealedEnvelope。 */
  seal(plaintext: string | Buffer): SealedEnvelope {
    if (typeof plaintext !== "string" && !Buffer.isBuffer(plaintext)) {
      throw new Error("secure-channel: plaintext must be a string or Buffer");
    }
    const body = typeof plaintext === "string" ? Buffer.from(plaintext, "utf8") : plaintext;
    if (body.length > MAX_SECURE_PLAINTEXT_BYTES) {
      throw new Error("secure-channel: plaintext exceeds the 16MiB envelope cap");
    }
    const nonce = randomBytes(NONCE_BYTES);
    const cipher = createCipheriv("aes-256-gcm", this.sendKey, nonce, {
      authTagLength: GCM_TAG_BYTES,
    });
    cipher.setAAD(Buffer.from(this.sessionId, "utf8"));
    const ciphertext = Buffer.concat([cipher.update(body), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      sessionId: this.sessionId,
      nonce: nonce.toString("base64"),
      data: Buffer.concat([ciphertext, tag]).toString("base64"),
    };
  }

  /**
   * 开封：验 GCM tag 后返回明文 Buffer。错会话（envelope.sessionId
   * 与本会话不符先行拒绝；强行改 sessionId 亦会因 AAD/密钥不符在 tag
   * 校验处抛错）、密文篡改、错方向密钥一律抛错、不产出明文。
   */
  open(envelope: SealedEnvelope): Buffer {
    if (!envelope || typeof envelope !== "object") {
      throw new Error("secure-channel: envelope must be an object");
    }
    if (envelope.sessionId !== this.sessionId) {
      // 不回显对端给的 sessionId（曾可把 100k 字符塞进错误/日志）。
      throw new Error("secure-channel: envelope session does not match session");
    }
    const nonce = decodeCanonicalB64(envelope.nonce, 64);
    if (!nonce || nonce.length !== NONCE_BYTES) {
      throw new Error("secure-channel: envelope nonce must be 12 bytes");
    }
    const maxDataChars = Math.ceil((MAX_SECURE_PLAINTEXT_BYTES + GCM_TAG_BYTES) / 3) * 4;
    const raw = decodeCanonicalB64(envelope.data, maxDataChars);
    if (!raw || raw.length < GCM_TAG_BYTES) {
      throw new Error("secure-channel: envelope data is too short to carry a GCM tag");
    }
    const ciphertext = raw.subarray(0, raw.length - GCM_TAG_BYTES);
    const tag = raw.subarray(raw.length - GCM_TAG_BYTES);
    const decipher = createDecipheriv("aes-256-gcm", this.recvKey, nonce, {
      authTagLength: GCM_TAG_BYTES,
    });
    decipher.setAAD(Buffer.from(this.sessionId, "utf8"));
    decipher.setAuthTag(tag);
    try {
      return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch (cause) {
      throw new Error("secure-channel: envelope authentication failed (tampered, wrong session, or wrong direction)", {
        cause,
      });
    }
  }
}

function buildSession(input: {
  role: SecureRole;
  sessionId: string;
  peerDeviceId: string;
  secret: Buffer;
  nowFn: () => number;
  ttlMs: number;
}): SecureSession {
  const c2s = deriveDirectionKey(input.secret, input.sessionId, "c2s");
  const s2c = deriveDirectionKey(input.secret, input.sessionId, "s2c");
  const isInitiator = input.role === "initiator";
  return new SecureSession({
    sessionId: input.sessionId,
    role: input.role,
    peerDeviceId: input.peerDeviceId,
    sendKey: isInitiator ? c2s : s2c,
    recvKey: isInitiator ? s2c : c2s,
    expiresAt: input.nowFn() + input.ttlMs,
    now: input.nowFn,
  });
}

/** 发起方握手句柄：initiation() 产出（可重复读、形状稳定），complete() 收尾。 */
export interface InitiatorHandshake {
  readonly sessionId: string;
  readonly responderDeviceId: string;
  initiation(): SecureInitiation;
  complete(response: SecureResponse): SecureSession;
}

/**
 * 发起方起握手：peer 为响应方（桌面）的名册身份——deviceId 进签名
 * 规范串、publicKeyPem 供 complete 时验 response 签名。临时私钥只
 * 活在本句柄内，complete 后句柄作废（重复 complete 响亮抛错）。
 */
export function beginSecureHandshake(
  identity: DeviceIdentity,
  peer: SecurePeer,
  options: SecureHandshakeOptions = {},
): InitiatorHandshake {
  assertIdentity(identity);
  assertPeer(peer);
  const { nowFn, ttlMs } = resolveOptions(options);
  const sessionId = randomBytes(SESSION_ID_BYTES).toString("hex");
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  const ephemeralPublicKey = exportPublicKeyB64(publicKey);
  const initiation: SecureInitiation = {
    sessionId,
    ephemeralPublicKey,
    signature: identity.signPayload(initPayload(sessionId, peer.deviceId, ephemeralPublicKey)),
  };
  let completed = false;
  return {
    sessionId,
    responderDeviceId: peer.deviceId,
    initiation(): SecureInitiation {
      return { ...initiation };
    },
    complete(response: SecureResponse): SecureSession {
      if (completed) throw new Error("secure-channel: handshake already completed");
      if (!response || typeof response !== "object") {
        throw new Error("secure-channel: handshake response must be an object");
      }
      if (response.sessionId !== sessionId) {
        throw new Error("secure-channel: handshake response sessionId does not match initiation");
      }
      const eph = decodeCanonicalB64(response.ephemeralPublicKey, MAX_EPHEMERAL_KEY_CHARS);
      const sig = decodeCanonicalB64(response.signature, MAX_SIGNATURE_CHARS);
      if (!eph || eph.length !== EPHEMERAL_DER_BYTES || !sig || sig.length !== SIGNATURE_BYTES) {
        throw new Error("secure-channel: handshake response must carry bounded ephemeralPublicKey and signature");
      }
      const ok = DeviceIdentity.verifyPayload(
        peer.publicKeyPem,
        respPayload(sessionId, identity.deviceId, response.ephemeralPublicKey),
        response.signature,
      );
      if (!ok) {
        throw new Error("secure-channel: handshake response signature does not verify against responder key");
      }
      const responderPublic = importEphemeralPublicKey(response.ephemeralPublicKey);
      let secret: Buffer;
      try {
        secret = diffieHellman({ privateKey, publicKey: responderPublic });
      } catch (cause) {
        // 低阶点等 DH 失败结构化收口，不透传 OpenSSL 内部错文。
        throw new Error("secure-channel: handshake key agreement failed", { cause });
      }
      completed = true;
      return buildSession({
        role: "initiator",
        sessionId,
        peerDeviceId: peer.deviceId,
        secret,
        nowFn,
        ttlMs,
      });
    },
  };
}

/**
 * 响应方接握手：以 peer（发起方）的名册公钥验 initiation 签名——
 * deviceId 与签名须对位（规范串里的 responderDeviceId 必须是本机
 * 身份，防把给别台设备的 initiation 转投过来）。验不过响亮抛错、
 * 不生成任何会话。成功返回 {response, session}：response 明文回出
 * （公钥/签名非秘密），session 为响应方视角（send＝s2c）。
 */
export function acceptSecureHandshake(
  identity: DeviceIdentity,
  peer: SecurePeer,
  initiation: SecureInitiation,
  options: SecureHandshakeOptions = {},
): { response: SecureResponse; session: SecureSession } {
  assertIdentity(identity);
  assertPeer(peer);
  const { nowFn, ttlMs } = resolveOptions(options);
  if (!initiation || typeof initiation !== "object") {
    throw new Error("secure-channel: initiation must be an object");
  }
  assertSessionId(initiation.sessionId);
  const eph = decodeCanonicalB64(initiation.ephemeralPublicKey, MAX_EPHEMERAL_KEY_CHARS);
  const sig = decodeCanonicalB64(initiation.signature, MAX_SIGNATURE_CHARS);
  if (!eph || eph.length !== EPHEMERAL_DER_BYTES || !sig || sig.length !== SIGNATURE_BYTES) {
    throw new Error("secure-channel: initiation must carry bounded ephemeralPublicKey and signature");
  }
  const ok = DeviceIdentity.verifyPayload(
    peer.publicKeyPem,
    initPayload(initiation.sessionId, identity.deviceId, initiation.ephemeralPublicKey),
    initiation.signature,
  );
  if (!ok) {
    throw new Error("secure-channel: initiation signature does not verify against initiator key");
  }
  const initiatorPublic = importEphemeralPublicKey(initiation.ephemeralPublicKey);
  const { publicKey, privateKey } = generateKeyPairSync("x25519");
  const ephemeralPublicKey = exportPublicKeyB64(publicKey);
  const response: SecureResponse = {
    sessionId: initiation.sessionId,
    ephemeralPublicKey,
    signature: identity.signPayload(
      respPayload(initiation.sessionId, peer.deviceId, ephemeralPublicKey),
    ),
  };
  let secret: Buffer;
  try {
    secret = diffieHellman({ privateKey, publicKey: initiatorPublic });
  } catch (cause) {
    throw new Error("secure-channel: handshake key agreement failed", { cause });
  }
  const session = buildSession({
    role: "responder",
    sessionId: initiation.sessionId,
    peerDeviceId: peer.deviceId,
    secret,
    nowFn,
    ttlMs,
  });
  return { response, session };
}
