// 混合检索（批 9 · K-34/K-36/K-35/K-51/K-52）：BM25 词面路与向量路
// 经 RRF 融合，配方是可换可测的纯数据＋纯函数；重排是可插拔口、
// 失败回退融合序；分型衰减只压排序权重、永不删数据。
// 规模口径与向量路一致：本 bot 行内全扫（一期规模，见 store.listChunks）。
import type { SearchRecipeName } from "./types.js";
import { compareStrings, isNonNegativeFinite } from "../runtime/value-checks.js"; /* D168+D174 */
import { clampZeroCap } from "../runtime/clamp-zero-cap.js"; /* D194 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { mathPow } from "../runtime/math-pow.js"; /* D229 */

/* —— 分词：拉丁词元＋CJK 二元组 ——
 * 与嵌入替身的整段 CJK 词元不同，BM25 分词把中文切成二元组，
 * 使「夜莺」能命中「夜莺计划」（子词召回是本路的主场景）。 */
export function tokenizeForSearch(text: string): string[] {
  // Phase 4 multilingual fix: the old tokenizer kept only [a-z0-9] + CJK,
  // silently dropping Arabic/Hindi (and Hebrew/Thai/Bengali/...) terms so
  // BM25 could never match them. Now: NFKC + lowercase, then Unicode
  // letter/mark/number runs (marks keep Devanagari/Arabic combining signs
  // attached to their base letter). Scripts written without spaces
  // (CJK, Thai, Lao, Khmer, Myanmar) additionally emit character bigrams
  // for sub-word recall; spaced scripts emit whole words.
  const tokens: string[] = [];
  if (typeof text !== "string") return tokens;
  const lower = text.normalize("NFKC").replace(/[\u200b-\u200f\u2060\ufeff\u00ad]/g, "").toLowerCase();
  const runs = lower.match(/[\p{L}\p{M}\p{N}]+/gu);
  if (!runs) return tokens;
  const noSpace = /[\u0e00-\u0e7f\u0e80-\u0eff\u1780-\u17ff\u1000-\u109f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
  for (const run of runs) {
    const chars = [...run];
    if (chars.length > 1 && noSpace.test(run)) {
      // Hangul/CJK/Thai-style runs: bigrams (plus the whole run when short
      // enough to be a word, so exact terms still rank).
      if (chars.length <= 4) tokens.push(run);
      for (let i = 0; i + 1 < chars.length; i++) tokens.push(chars[i]! + chars[i + 1]!);
    } else {
      tokens.push(run);
    }
  }
  return tokens;
}

/* —— BM25（Okapi，k1=1.2 / b=0.75 的通行缺省） —— */

export interface Bm25Doc {
  id: string;
  text: string;
}

export interface Bm25Hit {
  id: string;
  score: number;
}

const BM25_K1 = 1.2;
const BM25_B = 0.75;

/** 对一组文档按查询打分：只回 score>0 的命中，按分降序（同分按 id 稳定序）。 */
export function rankBm25(query: string, docs: readonly Bm25Doc[]): Bm25Hit[] {
  const queryTokens = uniqueValues(tokenizeForSearch(query));
  // 重复 id 只留首条、畸形 doc 跳过：同一文档不双计、非字符串不抛。
  const seenIds = new Set<string>();
  docs = docs.filter((doc) => {
    if (!doc || typeof doc.id !== "string" || !doc.id || typeof doc.text !== "string" || seenIds.has(doc.id)) return false;
    seenIds.add(doc.id);
    return true;
  });
  if (!queryTokens.length || !docs.length) return [];
  const docTokens = docs.map((doc) => tokenizeForSearch(doc.text));
  const avgdl = docTokens.reduce((sum, t) => sum + t.length, 0) / docs.length || 1;
  const df = new Map<string, number>();
  for (const tokens of docTokens) {
    for (const token of new Set(tokens)) df.set(token, (df.get(token) ?? 0) + 1);
  }
  const n = docs.length;
  const hits: Bm25Hit[] = [];
  for (let i = 0; i < docs.length; i++) {
    const tokens = docTokens[i]!;
    const tf = new Map<string, number>();
    for (const token of tokens) tf.set(token, (tf.get(token) ?? 0) + 1);
    let score = 0;
    for (const token of queryTokens) {
      const freq = tf.get(token);
      if (!freq) continue;
      const idf = Math.log(1 + (n - (df.get(token) ?? 0) + 0.5) / ((df.get(token) ?? 0) + 0.5));
      score += (idf * (freq * (BM25_K1 + 1))) / (freq + BM25_K1 * (1 - BM25_B + (BM25_B * tokens.length) / avgdl));
    }
    if (score > 0) hits.push({ id: docs[i]!.id, score });
  }
  hits.sort((a, b) => b.score - a.score || compareStrings(a.id, b.id)); /* D168 */
  return hits;
}

/* —— RRF 融合（K-34）：多路名次 → 融合分，与各路分数量纲无关 —— */

export const RRF_K = 60;

/** rankings 为多路的 id 有序列表（名次从 0 起）；返回 id → 融合分。 */
export function rrfFuse(rankings: readonly (readonly string[])[], k = RRF_K): Map<string, number> {
  const safeK = isNonNegativeFinite(k) ? k : RRF_K; /* D174 */
  const fused = new Map<string, number>();
  for (const ranking of rankings) {
    if (!Array.isArray(ranking)) continue;
    const seen = new Set<string>();
    ranking.forEach((id, rank) => {
      // 同一路内重复 id 只计首名次（重放不刷分）；空/非字符串 id 跳过。
      if (typeof id !== "string" || !id || seen.has(id)) return;
      seen.add(id);
      fused.set(id, (fused.get(id) ?? 0) + 1 / (safeK + rank + 1));
    });
  }
  return fused;
}

/* —— 搜索配方（K-36）：哪几路＋向量阈值档，纯数据、可单测 —— */

export interface SearchRecipe {
  name: SearchRecipeName;
  paths: readonly ("vector" | "bm25")[];
  /** 向量路相似度下限 τ（召回门查 2）：按等级取档；BM25 路无量纲阈值不适用。 */
  tau: { reference: number; decision: number };
}

export const SEARCH_RECIPES: Readonly<Record<SearchRecipeName, SearchRecipe>> = {
  // 缺省：向量＋BM25 双路 RRF 融合。τ 为保守缺省、待定标（规格 §7-4）：
  // reference 档只滤近零噪声，decision 档要求实打实相似。
  "hybrid-rrf": { name: "hybrid-rrf", paths: ["vector", "bm25"], tau: { reference: 0.05, decision: 0.2 } },
  "vector-only": { name: "vector-only", paths: ["vector"], tau: { reference: 0.05, decision: 0.2 } },
  "bm25-only": { name: "bm25-only", paths: ["bm25"], tau: { reference: 0.05, decision: 0.2 } },
  // 决策严格配方：双路融合＋两档都用 decision 阈值（service 另强制 decision 级）。
  "decision-strict": { name: "decision-strict", paths: ["vector", "bm25"], tau: { reference: 0.2, decision: 0.2 } },
};

/* —— 分型衰减（K-51/K-52）：只压权重不删数据 —— */

/** 半衰期衰减因子：age 按 halfLife 折半；halfLife<=0 或 age<=0 时恒 1。 */
export function decayFactor(ageMs: number, halfLifeMs: number): number {
  // NaN 不毒化排序分：年龄/半衰期不可信时不衰减（恒 1，保守保留）。
  if (typeof ageMs !== "number" || numberIsNaN(ageMs) || ageMs <= 0) return 1;
  if (typeof halfLifeMs !== "number" || !Number.isFinite(halfLifeMs) || halfLifeMs <= 0) return 1;
  if (!Number.isFinite(ageMs)) return 0;
  return clampZeroCap(1, mathPow(0.5, ageMs / halfLifeMs));
}

/* —— 重排口（K-35）：可插拔；实现抛错时调用方回退融合序 —— */

export interface RerankItem {
  id: string;
  text: string;
}

/** 重排器：返回 item id 的新序（可只回部分 id，缺失者由调用方按原序补尾）。 */
export interface MemoryReranker {
  readonly id: string;
  rerank(query: string, items: readonly RerankItem[]): Promise<string[]>;
}

/** 确定性词面重排（无模型依赖，供探针/测试与无模型装配启用）：
 * 按查询词元与文档词元的交集大小重排，同分保持原序（稳定）。 */
export class LexicalReranker implements MemoryReranker {
  readonly id = "lexical-overlap";
  async rerank(query: string, items: readonly RerankItem[]): Promise<string[]> {
    const queryTokens = new Set(tokenizeForSearch(query));
    const seenIds = new Set<string>();
    const unique = items.filter((item) => {
      if (!item || typeof item.id !== "string" || !item.id || seenIds.has(item.id)) return false;
      seenIds.add(item.id);
      return true;
    });
    const scored = unique.map((item, index) => {
      const docTokens = new Set(tokenizeForSearch(typeof item.text === "string" ? item.text : ""));
      let overlap = 0;
      for (const token of queryTokens) if (docTokens.has(token)) overlap++;
      return { id: item.id, overlap, index };
    });
    scored.sort((a, b) => b.overlap - a.overlap || a.index - b.index);
    return scored.map((s) => s.id);
  }
}
