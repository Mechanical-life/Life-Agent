// 托管票据（T-108 批三十，H-2 租户缝的框架侧验票件）：网站网关
// （sites）以 HMAC-SHA256 签发短时票，框架协议服逐请求验票取
// actor——票据只存在于网关↔框架这一跳（回环），浏览器不见票。
// 形状沿站点群 tg-bridge 的 30 分钟签名票先例：
//   token = base64url(JSON 载荷) + "." + base64url(HMAC-SHA256(载荷段))
// 载荷 {uid, bot?, exp, scope:"hosted-agent"}；框架 actor 映射为
// userId = "bw:" + uid（前缀防与框架本地 "web" 及未来来源相撞，
// 设计 §3.1）。验票全路径 fail-closed：无密钥、坏签名、过期、
// scope 不符、uid/botId 形状不合，一律拒，绝不回落装配 actor。
import { createHmac, timingSafeEqual } from "node:crypto";
import type { ActorRef } from "../kernel/events.js";
import { keyBytes } from "../runtime/key-bytes.js"; /* D127 */
import { bufferIsBuffer } from "../runtime/buffer-is-buffer.js"; /* D217 */
import { bufferFrom } from "../runtime/buffer-from.js"; /* D257 */
import { digestBase64url } from "../runtime/digest-base64url.js"; /* D284 */
import { digestBuffer } from "../runtime/digest-buffer.js"; /* D288 */

/** 网关逐请求注入的票据头（浏览器不见、只走回环这一跳）。 */
export const HOSTED_TICKET_HEADER = "x-bw-hosted-ticket";
/** 票据用途域：防其他用途的同钥票据串入本面。 */
export const HOSTED_TICKET_SCOPE = "hosted-agent";
/** 票据缺省时效（签发侧口径；tg-bridge 先例同为 30 分钟）。 */
export const HOSTED_TICKET_TTL_MS = 30 * 60 * 1000;
/** 托管 actor 的 userId 前缀（设计 §3.1 钉死）。 */
export const HOSTED_USER_PREFIX = "bw:";

/** uid/botId 的合法形状：须能安全进 sessionId 前缀与路径段。 */
const ID_SEGMENT_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function isHostedIdSegment(value: unknown): value is string {
  // loop115: typeof first — RegExp.test coerces undefined/null/123 to
  // "undefined"/"null"/"123", all of which passed the shape and minted
  // a shared bw:undefined identity.
  return typeof value === "string" && ID_SEGMENT_PATTERN.test(value) && value !== "." && value !== "..";
}

export function hostedUserId(uid: string): string {
  // loop115: never echo the rejected value (log injection via newline uid).
  if (!isHostedIdSegment(uid)) throw new Error("invalid hosted uid");
  return `${HOSTED_USER_PREFIX}${uid}`;
}

/** 托管判定须带合法 uid 段：裸 "bw:"、"bw:../"、"bw:a\nb" 不是
 *  托管 actor（此前只看前缀，畸形 id 也吃托管待遇/进会话前缀）。 */
export function isHostedUserId(userId: string | undefined): boolean {
  return (
    typeof userId === "string" &&
    userId.startsWith(HOSTED_USER_PREFIX) &&
    isHostedIdSegment(userId.slice(HOSTED_USER_PREFIX.length))
  );
}

/** 托管会话的 sessionId 钉前缀（设计 §3.1：网关生成、框架校验）。
 *  非托管 userId 无此前缀，响亮抛错——不产 "bw-" 式可碰撞前缀。 */
export function hostedSessionPrefix(userId: string): string {
  if (!isHostedUserId(userId)) throw new Error("not a hosted userId");
  return `bw${userId.slice(HOSTED_USER_PREFIX.length)}-`;
}

/** 票据最长时效（签/验同界）：短时票口径，超界视为畸形/误配。 */
const HOSTED_TICKET_MAX_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface HostedTicketPayload {
  uid: string;
  botId?: string;
  /** 过期时刻（ms epoch）。 */
  exp: number;
  scope: string;
}

export type HostedTicketFailure =
  | "ticket-malformed"
  | "ticket-signature-mismatch"
  | "ticket-expired"
  | "ticket-scope-mismatch"
  | "ticket-identity-invalid"
  | "ticket-key-missing";

export type HostedTicketVerdict =
  | { ok: true; actor: ActorRef; uid: string; exp: number }
  | { ok: false; code: HostedTicketFailure };

/**
 * 签发（网关侧动作的参考实现；框架生产装配只验不签——此函数供
 * 测试与批三十一网关实现对拍，签验同源同形状）。
 */
export function signHostedTicket(
  input: { uid: string; botId?: string; ttlMs?: number },
  key: string | Buffer,
  now: number = Date.now(),
): string {
  if (typeof key !== "string" && !bufferIsBuffer(key)) {
    throw new Error("hosted ticket key must be a string or Buffer");
  }
  const secret = keyBytes(key);
  if (secret.length === 0) throw new Error("hosted ticket key must not be empty");
  if (!isHostedIdSegment(input.uid)) throw new Error("invalid hosted uid");
  if (input.botId !== undefined && !isHostedIdSegment(input.botId)) {
    throw new Error("invalid hosted botId");
  }
  const ttlMs = input.ttlMs ?? HOSTED_TICKET_TTL_MS;
  if (!Number.isFinite(now) || !Number.isFinite(ttlMs) || ttlMs <= 0 || ttlMs > HOSTED_TICKET_MAX_TTL_MS) {
    throw new Error("hosted ticket ttl/now out of range");
  }
  const payload: HostedTicketPayload = {
    uid: input.uid,
    ...(input.botId !== undefined ? { botId: input.botId } : {}),
    exp: now + ttlMs,
    scope: HOSTED_TICKET_SCOPE,
  };
  const segment = bufferFrom(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = digestBase64url(createHmac("sha256", secret).update(segment), "base64url");
  return `${segment}.${signature}`;
}

/** 验票取 actor：任一环不合即拒（fail-closed），不产半个 actor。 */
export function verifyHostedTicket(
  token: string,
  key: string | Buffer | undefined,
  now: number = Date.now(),
): HostedTicketVerdict {
  // loop115: a mistyped key (number/object from config) used to throw
  // out of verify instead of failing closed with a verdict.
  if ((typeof key !== "string" && !bufferIsBuffer(key)) || keyBytes(key).length === 0) {
    return { ok: false, code: "ticket-key-missing" };
  }
  const secret = keyBytes(key);
  if (!Number.isFinite(now) || typeof token !== "string" || token.length > 4096) {
    return { ok: false, code: "ticket-malformed" };
  }
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, code: "ticket-malformed" };
  }
  const [segment, signature] = parts as [string, string];
  const expected = digestBuffer(createHmac("sha256", secret).update(segment));
  let given: Buffer;
  try {
    given = bufferFrom(signature, "base64url");
  } catch {
    return { ok: false, code: "ticket-malformed" };
  }
  // 规范 base64url：尾随垃圾字符/填充变体不许与正票同验通过
  // （Buffer 解码会静默吞非法字符，票面可延展）。
  if (
    !/^[A-Za-z0-9_-]+$/.test(segment) ||
    !/^[A-Za-z0-9_-]+$/.test(signature) ||
    bufferFrom(segment, "base64url").toString("base64url") !== segment ||
    given.toString("base64url") !== signature
  ) {
    return { ok: false, code: "ticket-malformed" };
  }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, code: "ticket-signature-mismatch" };
  }
  let payload: HostedTicketPayload;
  try {
    payload = JSON.parse(bufferFrom(segment, "base64url").toString("utf8")) as HostedTicketPayload;
  } catch {
    return { ok: false, code: "ticket-malformed" };
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, code: "ticket-malformed" };
  }
  if (payload.scope !== HOSTED_TICKET_SCOPE) {
    return { ok: false, code: "ticket-scope-mismatch" };
  }
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    return { ok: false, code: "ticket-malformed" };
  }
  if (payload.exp <= now) {
    return { ok: false, code: "ticket-expired" };
  }
  if (payload.exp - now > HOSTED_TICKET_MAX_TTL_MS) {
    return { ok: false, code: "ticket-malformed" };
  }
  if (typeof payload.uid !== "string" || !isHostedIdSegment(payload.uid)) {
    return { ok: false, code: "ticket-identity-invalid" };
  }
  if (payload.botId !== undefined && (typeof payload.botId !== "string" || !isHostedIdSegment(payload.botId))) {
    return { ok: false, code: "ticket-identity-invalid" };
  }
  return {
    ok: true,
    uid: payload.uid,
    exp: payload.exp,
    actor: {
      userId: hostedUserId(payload.uid),
      ...(payload.botId !== undefined ? { botId: payload.botId } : {}),
    },
  };
}
