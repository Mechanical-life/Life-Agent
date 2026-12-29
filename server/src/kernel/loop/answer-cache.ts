// 重复问答缓存层（T-84 第二波批十四，W2-14 / 视频⑥正面项）：
// 同作用域、同上下文指纹下，规范化相同的问题命中缓存直接回放旧
// 终答，整轮跳过模型——省成本。设计正本 t84-wave2-batch14-*；
// 协议正本 docs/protocol.md §27。口径钉死：
// - 等价判定只有「规范化同题」一档（确定性、零模型成本）；语义
//   等价不做（误命中风险＋需评测标定，另立批）。
// - 键＝sha256(作用域 ∥ 上下文指纹 ∥ 规范化问题)；指纹含组装摘要
//   （W2-06 留定）、模型键、档案答面分区摘要、技能/包文本哈希与
//   作用域代次——任一变更，旧答成孤儿（查不中、写盘时清扫）。
// - 本模块＝纯函数（规范化/键/指纹）＋文件存储＋提供者形状；作用
//   域/指纹/TTL 的逐 run 解析在装配侧（server-main），内核只消费。
import { sha256Hex } from "../../runtime/sha256-hex.js"; /* D74 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ActorRef } from "../events.js";

/** 缺省失效时窗：24 小时（设计 §3.5 钉死；可配区间 1..720 小时）。 */
export const ANSWER_CACHE_DEFAULT_TTL_MS = 86_400_000;
export const ANSWER_CACHE_TTL_MIN_HOURS = 1;
export const ANSWER_CACHE_TTL_MAX_HOURS = 720;
/** 规范化问题长度上限（问答形态界：超长任务是工作单，不进缓存面）。 */
export const ANSWER_CACHE_QUESTION_MAX_CHARS = 2000;
/** 可入缓存的终答长度上限（超长的是文档不是问答答）。 */
export const ANSWER_CACHE_ANSWER_MAX_CHARS = 16_384;
/** 容量：每作用域条数上限（超限按 answeredAt 最老淘汰）。 */
export const ANSWER_CACHE_MAX_ENTRIES_PER_SCOPE = 200;
/** 容量：全局条数上限。 */
export const ANSWER_CACHE_MAX_ENTRIES_GLOBAL = 5000;

export { sha256Hex }; /* D74: body in runtime/sha256-hex.ts */

const ZERO_WIDTH_RE = /[\u200B-\u200D\uFEFF]/g;
const WHITESPACE_RUN_RE = /\s+/g;
const TRAILING_PUNCT_RE = /[。．.！!？?；;，,、…]+$/u;

/**
 * 问题规范化（顺序钉死，纯函数）：NFKC→删零宽→空白折叠→拉丁小
 * 写→去结尾标点。两份任务规范化后全等才算「同题」——同文同境由
 * 键里的指纹保证，本函数只管文。
 */
export function normalizeQuestion(task: string): string {
  if (typeof task !== "string") return "";
  let out = task.normalize("NFKC");
  out = out.replace(ZERO_WIDTH_RE, "");
  out = out.replace(WHITESPACE_RUN_RE, " ").trim();
  out = out.toLowerCase();
  // loop95: "hello ? ." left "hello ?" — repeat until stable.
  for (;;) {
    const next = out.replace(TRAILING_PUNCT_RE, "").trim();
    if (next === out) break;
    out = next;
  }
  return out;
}

/** TTL 小时数解析：有限数才认，clamp 到 [1, 720]；其余回 undefined。 */
export function clampAnswerCacheTtlHours(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.min(
    ANSWER_CACHE_TTL_MAX_HOURS,
    Math.max(ANSWER_CACHE_TTL_MIN_HOURS, Math.floor(value)),
  );
}

/** 作用域（不串话的第一道闸）：机器人＋用户＋项目，逐 run 解析。 */
export interface AnswerCacheScope {
  botId: string;
  userId: string;
  projectId: string;
}

export function answerCacheScopeKey(scope: AnswerCacheScope): string {
  // loop95: newline-joined ids collide across scopes ("a\nb"+"c" ===
  // "a"+"b\nc") — a cross-user cache leak. JSON array is unambiguous.
  // (Key change orphans old entries once; they sweep out by TTL/epoch.)
  return JSON.stringify([scope.botId, scope.userId, scope.projectId]);
}

export function answerCacheScopeHash(scope: AnswerCacheScope): string {
  return sha256Hex(answerCacheScopeKey(scope));
}

/**
 * 属主哈希（bot∥user，不含 project）：作用域代次（epoch）按属主
 * 计——人工失效清的是「这个人的全部作用域」（含其各项目），与
 * flush 端点的承诺粒度一致；项目隔离仍由全键里的 projectId 担。
 */
export function answerCacheOwnerHash(scope: AnswerCacheScope): string {
  return sha256Hex(JSON.stringify([scope.botId, scope.userId]));
}

/** 规范 JSON（键排序、递归）：摘要输入的唯一序列化口径。 */
export function canonicalJson(value: unknown): string {
  // loop95: plain JSON collided NaN/Infinity/undefined with null, -0
  // with 0, Date with {}, and threw on BigInt/circular profile values.
  // Non-JSON values get #-tagged tokens (strings stay JSON-quoted, so
  // no collision); ordinary JSON values serialize exactly as before.
  const seen = new Set<object>();
  const walk = (v: unknown): string => {
    if (v === undefined) return "#undefined";
    if (typeof v === "bigint") return `#bigint:${v.toString()}`;
    if (typeof v === "function" || typeof v === "symbol") return `#${typeof v}`;
    if (typeof v === "number") {
      if (Number.isNaN(v)) return "#NaN";
      if (v === Infinity) return "#Infinity";
      if (v === -Infinity) return "#-Infinity";
      if (Object.is(v, -0)) return "#-0";
      return JSON.stringify(v);
    }
    if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
    if (v instanceof Date) return `#date:${Number.isNaN(v.getTime()) ? "invalid" : v.toISOString()}`;
    if (seen.has(v)) return "#circular";
    seen.add(v);
    try {
      if (Array.isArray(v)) return `[${v.map((item) => walk(item)).join(",")}]`;
      const record = v as Record<string, unknown>;
      const keys = Object.keys(record)
        .filter((key) => record[key] !== undefined)
        .sort();
      return `{${keys.map((key) => `${JSON.stringify(key)}:${walk(record[key])}`).join(",")}}`;
    } finally {
      seen.delete(v);
    }
  };
  return walk(value);
}

/**
 * 档案答面摘要：生效档案中真正影响答的两个分区（行为＋生成参数）
 * 的规范哈希。无关分区（主题/头像/呈现）变更不扰动指纹——精确失
 * 效，不靠 updatedAt 的时间戳单调性（设计 §3.2、§九修订 1）。
 */
export function answerCacheProfileDigest(profile: {
  behavior?: unknown;
  generation?: unknown;
}): string {
  return sha256Hex(
    canonicalJson({ behavior: profile.behavior ?? {}, generation: profile.generation ?? {} }),
  );
}

/** 上下文指纹合成（设计 §3.2 公式，逐项以 \n 分隔防拼接歧义）。 */
export function answerCacheContextPrint(parts: {
  assemblyDigest: string;
  modelKey: string;
  profileDigest: string;
  skillsText: string;
  packageText: string;
  epoch: number;
  /**
   * 平台事实段文案指纹（T-230 U5）：assemblyDigest 只含版本店
   * 托管源，改事实段文案不失效、旧答复回放旧口径至 TTL——
   * 装配侧传 platformFactsDigest() 并入指纹，文案一改旧缓存
   * 自动孤儿。缺省空串（旧调用形不变）。
   */
  factsDigest?: string;
}): string {
  // loop95: JSON array, not newline join (modelKey may contain \n).
  return sha256Hex(
    JSON.stringify([
      parts.assemblyDigest,
      parts.modelKey,
      parts.profileDigest,
      sha256Hex(parts.skillsText),
      sha256Hex(parts.packageText),
      parts.epoch,
      parts.factsDigest ?? "",
    ]),
  );
}

/** 全键：作用域 ∥ 指纹 ∥ 规范化问题。 */
export function answerCacheKey(parts: {
  scope: AnswerCacheScope;
  contextPrint: string;
  normalizedQuestion: string;
}): string {
  return sha256Hex(
    JSON.stringify([answerCacheScopeKey(parts.scope), parts.contextPrint, parts.normalizedQuestion]),
  );
}

export interface AnswerCacheEntry {
  key: string;
  scopeHash: string;
  /** 属主哈希（代次归属与状态面属主过滤的依据）。 */
  ownerHash: string;
  /** 入账时的属主代次（写盘清扫与孤儿判定的依据）。 */
  epoch: number;
  /** sha256(规范化问题)：排障对位，不存问题原文。 */
  questionHash: string;
  /** 终答原文（呈现给用户的 finalText 原样）。 */
  answer: string;
  /** 原答时刻（epoch ms）：命中永不刷新——新鲜度诚实。 */
  answeredAt: number;
  modelKey: string;
  assemblyDigest: string;
  /** 入账时钉死的失效时窗（后改配置不追溯）。 */
  ttlMs: number;
  /** 命中计数（统计面、尽力持久化；不作任何失效/淘汰决策输入）。 */
  hits: number;
  lastHitAt?: number;
}

export interface AnswerCacheHit {
  answer: string;
  answeredAt: number;
  keyHash: string;
  ttlMs: number;
}

/** 循环→提供者的查询入参（作用域/指纹/TTL 由装配侧据此解析）。 */
export interface AnswerCacheLookupInput {
  sessionId: string;
  actor?: ActorRef;
  task: string;
  taskKind: "coding" | "general";
  modelKey: string;
  assemblyDigest: string;
}

/**
 * 答复缓存提供者（装配注入）：同步、无网络。lookup 未命中回
 * undefined；record 成功回 {keyHash, ttlMs}、拒绝（该 bot 关停等）
 * 回 undefined。抛错由循环侧落 loop/cache-failed 并以降级继续。
 */
export interface AnswerCacheProvider {
  lookup(input: AnswerCacheLookupInput): AnswerCacheHit | undefined;
  record(
    input: AnswerCacheLookupInput,
    answer: string,
    answeredAt: number,
  ): { keyHash: string; ttlMs: number } | undefined;
}

/** finished/result 的 cache 同账块（W2-17 只读此块对位）。 */
export type AnswerCacheOutcome =
  | { served: true; answeredAt: number; ageMs: number; keyHash: string }
  | { stored: true; keyHash: string };

interface AnswerCacheFile {
  version: 1;
  epochs: Record<string, number>;
  entries: AnswerCacheEntry[];
}

export interface AnswerCacheScopeStatus {
  scopeHash: string;
  ownerHash: string;
  entries: number;
  hits: number;
  epoch: number;
}

export interface AnswerCacheStoreStatus {
  totalEntries: number;
  scopes: AnswerCacheScopeStatus[];
  recoveredFromCorruption: { count: number; lastAt: number } | null;
}

function isValidEntry(value: unknown): value is AnswerCacheEntry {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const entry = value as Record<string, unknown>;
  return (
    typeof entry.key === "string" &&
    typeof entry.scopeHash === "string" &&
    typeof entry.ownerHash === "string" &&
    // loop95: NaN/Infinity numbers passed typeof and then never
    // expired (comparisons with NaN are false) and poisoned status.
    typeof entry.epoch === "number" && Number.isInteger(entry.epoch) && entry.epoch >= 0 &&
    typeof entry.questionHash === "string" &&
    typeof entry.answer === "string" &&
    typeof entry.answeredAt === "number" && Number.isFinite(entry.answeredAt) && entry.answeredAt > 0 &&
    typeof entry.modelKey === "string" &&
    typeof entry.assemblyDigest === "string" &&
    typeof entry.ttlMs === "number" && Number.isFinite(entry.ttlMs) && entry.ttlMs > 0 &&
    typeof entry.hits === "number" && Number.isFinite(entry.hits) && entry.hits >= 0
  );
}

/**
 * 答复缓存存储：单 JSON 文件（全仓存储通例），内存 Map 为读面、
 * record/flush 同步写盘（临时文件＋rename 原子替换）。坏文件改名
 * 留置＋空表起步（缓存可丢弃：丢失即全量未命中、回落真跑），恢
 * 复次数经 status 可见，不静默。
 */
export class AnswerCacheStore {
  private readonly dir: string;
  private readonly file: string;
  private readonly entries = new Map<string, AnswerCacheEntry>();
  private readonly epochs = new Map<string, number>();
  private corruptionCount = 0;
  private corruptionLastAt: number | null = null;
  private dirty = false;

  constructor(dir: string) {
    this.dir = dir;
    this.file = join(dir, "answer-cache.json");
    this.load();
  }

  private load(): void {
    if (!existsSync(this.file)) return;
    try {
      const parsed = JSON.parse(readFileSync(this.file, "utf8")) as Partial<AnswerCacheFile>;
      if (parsed.version !== 1 || !Array.isArray(parsed.entries)) {
        throw new Error("answer-cache file shape mismatch");
      }
      for (const [scopeHash, epoch] of Object.entries(parsed.epochs ?? {})) {
        if (typeof epoch === "number" && Number.isInteger(epoch) && epoch >= 0) this.epochs.set(scopeHash, epoch);
      }
      for (const entry of parsed.entries) {
        if (isValidEntry(entry)) this.entries.set(entry.key, entry);
      }
    } catch {
      // 坏表留置：改名保审计、空表起步（命中面降级为真跑，不抛错）。
      const stamp = Date.now();
      try {
        renameSync(this.file, `${this.file}.corrupt-${stamp}`);
      } catch {
        // 改名也失败（如权限）——仍以空表起步，计数照记。
      }
      this.entries.clear();
      this.epochs.clear();
      this.corruptionCount++;
      this.corruptionLastAt = stamp;
      console.warn(
        `answer-cache: corrupt store file set aside (answer-cache.json.corrupt-${stamp}); starting empty`,
      );
    }
  }

  /** 写盘前清扫：过期条目＋代次已换的孤儿一并剔除（容量只数活条目）。 */
  private sweep(now: number): void {
    for (const [key, entry] of this.entries) {
      const epoch = this.epochs.get(entry.ownerHash) ?? 0;
      // loop95: a far-future answeredAt (clock skew/bad write) never
      // expired; allow 5 minutes of skew, beyond that it is corrupt.
      if (
        entry.epoch !== epoch ||
        now - entry.answeredAt > entry.ttlMs ||
        entry.answeredAt - now > 300_000
      ) {
        this.entries.delete(key);
      }
    }
  }

  private persist(): void {
    this.sweep(Date.now());
    mkdirSync(this.dir, { recursive: true });
    const file: AnswerCacheFile = {
      version: 1,
      epochs: Object.fromEntries(this.epochs),
      entries: [...this.entries.values()],
    };
    const tmp = `${this.file}.tmp-${process.pid}`;
    writeFileSync(tmp, JSON.stringify(file, null, 2) + "\n", "utf8");
    renameSync(tmp, this.file);
    this.dirty = false;
  }

  epochOf(ownerHash: string): number {
    return this.epochs.get(ownerHash) ?? 0;
  }

  /**
   * 按全键取条目：过期即未命中（内存先删、随下次写盘清扫落盘）。
   * 命中顺带累加计数（仅内存，尽力持久化——见 persist 时机）。
   */
  get(key: string, now: number): AnswerCacheEntry | undefined {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    if (now - entry.answeredAt > entry.ttlMs || entry.answeredAt - now > 300_000) {
      this.entries.delete(key);
      this.dirty = true;
      return undefined;
    }
    entry.hits++;
    entry.lastHitAt = now;
    this.dirty = true;
    return entry;
  }

  /** 入账：同键覆盖（跨会话同键双写幂等）；容量淘汰后写盘。 */
  put(entry: AnswerCacheEntry): void {
    if (!isValidEntry(entry)) return;
    this.entries.set(entry.key, entry);
    this.evictOverflow(entry.scopeHash);
    this.persist();
  }

  private evictOverflow(scopeHash: string): void {
    const byAnsweredAt = (a: AnswerCacheEntry, b: AnswerCacheEntry) =>
      a.answeredAt - b.answeredAt || (a.key < b.key ? -1 : 1);
    const scoped = [...this.entries.values()]
      .filter((entry) => entry.scopeHash === scopeHash)
      .sort(byAnsweredAt);
    while (scoped.length > ANSWER_CACHE_MAX_ENTRIES_PER_SCOPE) {
      const victim = scoped.shift()!;
      this.entries.delete(victim.key);
    }
    if (this.entries.size > ANSWER_CACHE_MAX_ENTRIES_GLOBAL) {
      const all = [...this.entries.values()].sort(byAnsweredAt);
      while (all.length > ANSWER_CACHE_MAX_ENTRIES_GLOBAL) {
        const victim = all.shift()!;
        this.entries.delete(victim.key);
      }
    }
  }

  /** 人工失效：属主代次 +1——其全部作用域旧条目键永不再相等，写盘时清扫。 */
  flushOwner(ownerHash: string): number {
    const next = this.epochOf(ownerHash) + 1;
    this.epochs.set(ownerHash, next);
    this.persist();
    return next;
  }

  /** 全局失效：全部已知属主（含仅有代次记录的）逐个 +1。 */
  flushAll(): void {
    const owners = new Set<string>([
      ...this.epochs.keys(),
      ...[...this.entries.values()].map((entry) => entry.ownerHash),
    ]);
    for (const ownerHash of owners) this.epochs.set(ownerHash, this.epochOf(ownerHash) + 1);
    this.persist();
  }

  /** 命中计数等内存态的顺带落盘点（record/flush 之外由装配侧择机调用）。 */
  flushDirty(): void {
    if (this.dirty) this.persist();
  }

  status(): AnswerCacheStoreStatus {
    const byScope = new Map<string, AnswerCacheScopeStatus>();
    for (const entry of this.entries.values()) {
      let scope = byScope.get(entry.scopeHash);
      if (!scope) {
        scope = {
          scopeHash: entry.scopeHash,
          ownerHash: entry.ownerHash,
          entries: 0,
          hits: 0,
          epoch: this.epochOf(entry.ownerHash),
        };
        byScope.set(entry.scopeHash, scope);
      }
      scope.entries++;
      scope.hits += entry.hits;
    }
    return {
      totalEntries: this.entries.size,
      scopes: [...byScope.values()].sort((a, b) => (a.scopeHash < b.scopeHash ? -1 : 1)),
      recoveredFromCorruption:
        this.corruptionCount > 0
          ? { count: this.corruptionCount, lastAt: this.corruptionLastAt ?? 0 }
          : null,
    };
  }
}
