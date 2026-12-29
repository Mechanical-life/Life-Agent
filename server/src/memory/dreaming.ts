// 睡眠巩固的纯判据与裁判实现（T-84 第二波批八 · W2-08）：
// 判据全是纯函数（可单测钉死）；状态变更在 MemoryService 的
// runDreaming 里经 store 原语执行，本文件不碰存储。
import type { UnifiedMessage } from "../access/types.js";
import type { MemoryModelPort } from "./extract.js";
import { factKeyPart } from "./store.js";
import type { ConsolidationJudge, MemoryChunk, MemoryFact } from "./types.js";
import { asString, compareStrings, finiteOrZero, isFiniteNumber, isNonNegativeFinite, isPositiveFinite } from "../runtime/value-checks.js"; /* D162+D167+D174+D176+D177+D190 */
import { newRegExp } from "../runtime/new-regexp.js"; /* D253 */
import { objectFromEntries } from "../runtime/object-from-entries.js"; /* D262 */
import { mathCeil } from "../runtime/math-ceil.js"; /* D263 */

/** P3 过期淘汰超龄缺省（90 天）：阈值冻结为常量、随运行账落账。 */
export const DEFAULT_DREAMING_EXPIRY_AGE_MS = 90 * 24 * 3600 * 1000;
/** 笔记过期超龄缺省（30 天）。 */
export const DEFAULT_DREAMING_NOTE_EXPIRY_AGE_MS = 30 * 24 * 3600 * 1000;
/** 笔记同主题归并的最小超龄（24 小时）：太新的笔记不归并。 */
export const DEFAULT_DREAMING_NOTE_MERGE_AGE_MS = 24 * 3600 * 1000;
/** 单轮巩固成本上限缺省（美元）。 */
export const DEFAULT_DREAMING_MAX_COST_USD = 0.05;
/** 裁判单次输出 token 上界（判同义短答／笔记合并长些）。 */
export const JUDGE_MAX_OUTPUT_TOKENS = 64;
export const NOTE_MERGE_MAX_OUTPUT_TOKENS = 512;

/** 生命周期强弱序（P1/P2 留强条判据的第一维）。 */
const LIFECYCLE_RANK: Record<MemoryFact["lifecycle"], number> = {
  confirmed: 0,
  tentative: 1,
  deprecated: 2,
};

/** 留强条判据（R-4：字典序，非并列权重）：生命周期→证据数→
 * 断言数→最早创建。返回排序后的副本（第一条即 keeper）。 */
export function rankByStrength(facts: readonly MemoryFact[]): MemoryFact[] {
  const count = finiteOrZero; /* D162 */
  const created = (v: number): number => (isFiniteNumber(v) ? v : Number.POSITIVE_INFINITY); /* D176 */
  const rank = (f: MemoryFact): number => LIFECYCLE_RANK[f.lifecycle] ?? 3;
  return [...facts].sort((a, b) => {
    const byLifecycle = rank(a) - rank(b);
    if (byLifecycle !== 0) return byLifecycle;
    if (count(a.evidenceCount) !== count(b.evidenceCount)) return count(b.evidenceCount) - count(a.evidenceCount);
    if (count(a.assertionCount) !== count(b.assertionCount)) return count(b.assertionCount) - count(a.assertionCount);
    if (created(a.createdAt) !== created(b.createdAt)) return created(a.createdAt) - created(b.createdAt);
    return compareStrings(a.id, b.id); /* D168 */
  });
}

/** 事实行规范化比对（回滚漂移校验用）：键序无关的稳定序列化。 */
export function canonicalFactJson(fact: MemoryFact): string {
  const sorted = (value: unknown): unknown => {
    if (typeof value === "number" && !Number.isFinite(value)) return { $nonfinite: String(value) };
    if (typeof value === "bigint") return { $bigint: String(value) };
    if (value === undefined) return { $undefined: true };
    if (Array.isArray(value)) return value.map(sorted);
    if (value && typeof value === "object") {
      return objectFromEntries(
        Object.entries(value as Record<string, unknown>)
          .sort(([a], [b]) => compareStrings(a, b)) /* D167 */
          .map(([k, v]) => [k, sorted(v)]),
      );
    }
    return value;
  };
  return JSON.stringify(sorted(fact));
}

const NEGATION_TOKENS = new Set([
  "not", "no", "never", "none", "without", "isn't", "aren't", "wasn't", "weren't",
  "don't", "doesn't", "didn't", "cannot", "can't", "否", "不", "没", "无", "非",
]);

function numericTokens(text: string): string[] {
  const folded = text.normalize("NFKC");
  return (folded.match(/-?\d{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g) ?? [])
    .map((n) => String(Number(n.replace(/,/g, ""))));
}

function negationPresent(text: string): boolean {
  // 弯引号折直引号（isn’t 不漏检）；「不错/不妨」等非否定习语先剥。
  const lower = text.normalize("NFKC").replace(/[’‘]/g, "'").toLowerCase()
    .replace(/不错|不妨|不但|不仅|不论|不管|不禁/g, "");
  for (const token of NEGATION_TOKENS) {
    if (/^[a-z']+$/.test(token)) {
      if (newRegExp(`(^|[^a-z'])${token.replace("'", "\\'")}([^a-z']|$)`).test(lower)) return true;
    } else if (lower.includes(token)) {
      return true;
    }
  }
  return false;
}

/** 确定性分歧护栏（R-2）：数值不同或否定不对称的同键异值对是
 * 冲突领地——模型不得推翻，P2 直接跳过（留给冲突账本/人裁）。 */
export function divergentPair(objectA: string, objectB: string): boolean {
  const numsA = numericTokens(objectA);
  const numsB = numericTokens(objectB);
  if (numsA.join(",") !== numsB.join(",")) return true;
  return negationPresent(objectA) !== negationPresent(objectB);
}

/** P3 过期淘汰判据（全条件合取，任一不满足即保留）：
 * tentative＋断言 ≤1＋证据 ≤1＋最近断言超龄＋（从未召回或最近
 * 召回超龄）＋无争议＋无 open 冲突牵连＋同键无 confirmed 兄弟。 */
export function expiryEligible(
  fact: MemoryFact,
  now: number,
  ageMs: number,
  context: { hasConfirmedSibling: boolean; hasOpenConflict: boolean },
): boolean {
  // 数值不可信（NaN 配置/计数/时间）一律保留：淘汰是破坏性动作，
  // NaN 比较恒 false 曾让超龄检查被绕过、直接放行淘汰。
  if (typeof now !== "number" || !Number.isFinite(now)) return false;
  if (typeof ageMs !== "number" || !Number.isFinite(ageMs) || ageMs <= 0) return false;
  if (fact.lifecycle !== "tentative") return false;
  if (!Number.isFinite(fact.assertionCount) || fact.assertionCount > 1) return false;
  if (!Number.isFinite(fact.evidenceCount) || fact.evidenceCount > 1) return false;
  if (fact.contested) return false;
  if (context.hasConfirmedSibling || context.hasOpenConflict) return false;
  const lastAsserted = fact.lastAssertedAt ?? fact.createdAt;
  if (!Number.isFinite(lastAsserted) || now - lastAsserted < ageMs) return false;
  if (fact.lastAccessedAt !== null && (!Number.isFinite(fact.lastAccessedAt) || now - fact.lastAccessedAt < ageMs)) return false;
  return true;
}

/** 笔记分词（同主题聚簇用：大小写不敏感、按非词字符切分）。 */
export function noteTokens(text: string): Set<string> {
  return new Set(
    text
      .normalize("NFKC")
      .replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "")
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .map((t) => t.trim())
      .filter((t) => t.length >= 2),
  );
}

export function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const token of a) if (b.has(token)) inter++;
  return inter / (a.size + b.size - inter);
}

/** 笔记同主题聚簇（贪心：按创建序逐条并入首个达阈值的簇）。
 * 只收超龄且至少 2 条的簇；单条不成簇。 */
export function clusterNotes(
  notes: readonly MemoryChunk[],
  now: number,
  minAgeMs: number,
  threshold = 0.5,
): MemoryChunk[][] {
  if (!Number.isFinite(now) || !Number.isFinite(minAgeMs) || minAgeMs < 0) return [];
  const safeThreshold = isPositiveFinite(threshold) /* D190 */ && threshold <= 1 ? threshold : 0.5;
  const seenIds = new Set<string>();
  const aged = notes.filter((n) => {
    if (!n || typeof n.id !== "string" || seenIds.has(n.id) || !Number.isFinite(n.createdAt) || typeof n.text !== "string") return false;
    seenIds.add(n.id);
    return now - n.createdAt >= minAgeMs;
  });
  const clusters: { members: MemoryChunk[]; tokens: Set<string> }[] = [];
  for (const note of aged) {
    const tokens = noteTokens(note.text);
    if (!tokens.size) continue;
    const hit = clusters.find((c) => jaccard(c.tokens, tokens) >= safeThreshold);
    if (hit) {
      hit.members.push(note);
      for (const token of tokens) hit.tokens.add(token);
    } else {
      clusters.push({ members: [note], tokens });
    }
  }
  return clusters.filter((c) => c.members.length >= 2).map((c) => c.members);
}

/** token 近似（成本预估/上界记账口径：字符数/4，运行账注记明示）。 */
export function approxTokens(text: string): number {
  return Math.max(1, mathCeil([...asString(text)].length / 4)); /* D177 */
}

/** 从厂商原始 usage 提取 token 数（常见形状尽力而为；取不到
 * 返回 undefined——调用方按预留上界记账并注记）。 */
export function usageFromRawUsage(
  raw: unknown,
): { inputTokens: number; outputTokens: number } | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const record = raw as Record<string, unknown>;
  const pick = (...keys: string[]): number | undefined => {
    for (const key of keys) {
      const value = record[key];
      if (isNonNegativeFinite(value)) return Math.min(10000000, Math.floor(value)); /* D174 */
    }
    return undefined;
  };
  const input = pick("prompt_tokens", "input_tokens", "promptTokens", "inputTokens");
  const output = pick("completion_tokens", "output_tokens", "completionTokens", "outputTokens");
  if (input === undefined || output === undefined) return undefined;
  return { inputTokens: input, outputTokens: output };
}

export const SAME_MEANING_SYSTEM_PROMPT =
  "You compare two values asserted for the same subject and predicate. " +
  "Reply with exactly one word: SAME when they state the same fact in different words, " +
  "DIFFERENT when they state different facts (different places, times, amounts, polarity or meaning). " +
  "Reply DIFFERENT when unsure.";

export const NOTE_MERGE_SYSTEM_PROMPT =
  "You merge several notes on the same topic into one concise note. " +
  "Preserve every durable fact, drop duplication and chatter. Output only the merged note text.";

/** 生产裁判：经模型口（网关）判同义/合并笔记。解析纪律：判同义
 * 只认明确的 SAME 开头，其余一律按不同义（fail-closed 不合并）；
 * 合并文本为空视为失败抛错（调用方记 judge-error）。 */
export class LlmConsolidationJudge implements ConsolidationJudge {
  readonly id: string;
  private readonly model: MemoryModelPort;

  constructor(model: MemoryModelPort) {
    this.model = model;
    this.id = `llm:${model.id}`;
  }

  async judgeSameMeaning(input: {
    subject: string;
    predicate: string;
    objectA: string;
    objectB: string;
  }): Promise<{ same: boolean; usage?: { inputTokens: number; outputTokens: number } }> {
    const result = await this.model.complete({
      sessionId: "memory-dream",
      messages: [
        { role: "system", content: SAME_MEANING_SYSTEM_PROMPT },
        {
          role: "user",
          // JSON 载荷：值内换行伪造不了第二个 Value B 行。
          content: JSON.stringify({
            subject: input.subject, predicate: input.predicate,
            valueA: input.objectA, valueB: input.objectB,
          }),
        },
      ] as UnifiedMessage[],
    });
    const text = (typeof result.text === "string" ? result.text : "").trim().toUpperCase();
    const usage = usageFromRawUsage(result.rawUsage);
    // 只认独立 SAME 词且全文无 DIFFERENT：SAMENESS / SAME, but DIFFERENT 不算同义。
    const same = /^SAME(?![A-Z])/.test(text) && !text.includes("DIFFERENT");
    return { same, ...(usage ? { usage } : {}) };
  }

  async mergeNotes(input: {
    texts: readonly string[];
  }): Promise<{ text: string; usage?: { inputTokens: number; outputTokens: number } }> {
    const result = await this.model.complete({
      sessionId: "memory-dream",
      messages: [
        { role: "system", content: NOTE_MERGE_SYSTEM_PROMPT },
        {
          role: "user",
          content: JSON.stringify({ notes: input.texts.map((t) => asString(t)) }), /* D177 */
        },
      ] as UnifiedMessage[],
    });
    const text = (typeof result.text === "string" ? result.text : "").trim();
    if (!text) throw new Error("consolidation judge returned an empty merged note");
    const usage = usageFromRawUsage(result.rawUsage);
    return { text, ...(usage ? { usage } : {}) };
  }
}

/** 同键分组键（subject+predicate 规范化）。 */
export function subjectPredicateKey(fact: MemoryFact): string {
  // JSON 数组键：无分隔拼接会让 (ab,c) 与 (a,bc) 同键误并/误淘汰。
  return JSON.stringify([factKeyPart(fact.subject), factKeyPart(fact.predicate)]);
}

/** 三元组分组键（P1 精确去重）。 */
export function tripleKey(fact: MemoryFact): string {
  return JSON.stringify([factKeyPart(fact.subject), factKeyPart(fact.predicate), factKeyPart(fact.object)]);
}
