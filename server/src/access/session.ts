// 服务端会话状态（定版 §2.5「可用轨不回送全量历史，框架历史保留兜底」）：
// 框架会话 ↔ 厂商 response id 的映射管理（Qwen Responses previous_
// response_id，有效期仅 7 天，R6 §②-6）。四键隔离（厂商×轨×key 指纹
// ×框架会话，威胁面 T-2-11＋T-84 G-15）：response id 是某把具体 key
// 在上游侧留下的痕迹，换 key（轮换/多 key 故障切换）后续链等于把
// A 账号的痕迹递给 B 账号——跨 key 串话红线，故 key 指纹（密钥的
// SHA-256 截断，永不存明文）必须进隔离键；过期/失效即回落全量
// 历史，框架自有历史永远是真源。
import type { UnifiedMessage } from "./types.js";

export interface SessionChainEntry {
  responseId: string;
  /** 过期时刻（epoch 毫秒）。 */
  expiresAt: number;
  updatedAt: number;
}

/** Qwen Responses 的 previous_response_id 有效期：7 天（R6 官方页实测）。 */
export const QWEN_RESPONSE_ID_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface SessionPlan {
  /** 出网时带的 previous_response_id（无可用链时 undefined＝全量历史）。 */
  previousResponseId?: string;
  /** 本次是否回落全量历史（含首次）。 */
  fullHistory: boolean;
  /** 回落原因（入日志）：first / expired / chain-broken / key-changed / chained。 */
  reason: "first" | "expired" | "chain-broken" | "key-changed" | "chained";
}

const MAX_CHAINS = 10_000;

export class ServerSessionStore {
  private chains = new Map<string, SessionChainEntry>();

  private static key(
    vendor: string,
    track: string,
    keyFingerprint: string,
    sessionId: string,
  ): string {
    // loopcont27: 逐段编码——段内含 \u0000 此前可跨段拼出另一把
    // 钥/另一会话的键（跨 key 串链正是本表红线）。
    return [vendor, track, keyFingerprint, sessionId].map(encodeURIComponent).join("\u0000");
  }

  private evictExpired(now: number): void {
    for (const [key, entry] of this.chains) {
      if (!(now <= entry.expiresAt)) this.chains.delete(key);
    }
  }

  record(
    vendor: string,
    track: string,
    keyFingerprint: string,
    sessionId: string,
    responseId: string,
    ttlMs: number,
    now: number = Date.now(),
  ): void {
    // loopcont27: ttl NaN 此前 expiresAt=NaN、plan 里 now>NaN 恒假，
    // 链永不过期；空 responseId 同样不登记。过期链顺手清、总量封顶
    // 逐最旧（此前只增不减，长驻进程内存泄漏）。
    if (!responseId || !Number.isFinite(ttlMs) || ttlMs <= 0 || !Number.isFinite(now)) return;
    this.evictExpired(now);
    const key = ServerSessionStore.key(vendor, track, keyFingerprint, sessionId);
    this.chains.delete(key);
    this.chains.set(key, {
      responseId,
      expiresAt: now + ttlMs,
      updatedAt: now,
    });
    while (this.chains.size > MAX_CHAINS) {
      const oldest = this.chains.keys().next().value as string;
      this.chains.delete(oldest);
    }
  }

  /** 计划下一次请求：有新鲜链→续链（只带增量即可）；否则全量历史回落。 */
  plan(
    vendor: string,
    track: string,
    keyFingerprint: string,
    sessionId: string,
    now: number = Date.now(),
  ): SessionPlan {
    const entry = this.chains.get(
      ServerSessionStore.key(vendor, track, keyFingerprint, sessionId),
    );
    if (!entry) {
      // 同一厂商×轨×会话在别的 key 名下有链＝换过 key：痕迹不许跨 key
      // 续用，回落全量并把原因如实记为 key-changed（与真首次区分）。
      const prefix = `${encodeURIComponent(vendor)}\u0000${encodeURIComponent(track)}\u0000`;
      const suffix = `\u0000${encodeURIComponent(sessionId)}`;
      for (const key of this.chains.keys()) {
        if (key.startsWith(prefix) && key.endsWith(suffix)) {
          return { fullHistory: true, reason: "key-changed" };
        }
      }
      return { fullHistory: true, reason: "first" };
    }
    if (!(now <= entry.expiresAt)) {
      this.chains.delete(ServerSessionStore.key(vendor, track, keyFingerprint, sessionId));
      return { fullHistory: true, reason: "expired" };
    }
    return { previousResponseId: entry.responseId, fullHistory: false, reason: "chained" };
  }

  /** 上游回链失效（response id 不认）时作废链，下次自动全量回落。 */
  invalidate(vendor: string, track: string, keyFingerprint: string, sessionId: string): void {
    this.chains.delete(ServerSessionStore.key(vendor, track, keyFingerprint, sessionId));
  }

  get size(): number {
    return this.chains.size;
  }
}

/**
 * 按计划裁剪要发送的历史：续链时只发自上一轮之后的新消息（调用方以
 * messageCount 标出已链部分）；全量时原样发送。纯函数。
 */
export function selectMessagesForPlan(
  messages: readonly UnifiedMessage[],
  plan: SessionPlan,
  chainedMessageCount: number,
): UnifiedMessage[] {
  if (plan.fullHistory) return [...messages];
  // loopcont27: 非有限计数按 0（全量增量）处理，不切出空发送。
  const count = Number.isFinite(chainedMessageCount)
    ? Math.min(messages.length, Math.max(0, Math.floor(chainedMessageCount)))
    : 0;
  return messages.slice(count);
}
