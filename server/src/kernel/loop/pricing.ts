// 钱顶折算：归一 usage → 美元成本（批 4 硬顶三件套之「钱」）。
// 费率是**可配置的部署参数**，不是事实断言：默认表只放公开标价的量级
// 参考（核对日期 2026-11-09，部署时应以供应商当时标价覆写）；未登记
// 型号走 "*" 兜底费率——宁可高估成本早触顶，不裸奔（SWE-agent 纪律）。
import type { NormalizedUsage } from "../../gateway/billing.js";
import { trackWildcardKey } from "../../access/model-key.js";
import { isNonNegativeFinite as ok, positiveFiniteOrZero as saneTokens } from "../../runtime/value-checks.js"; /* D121+D174 */
import { hasOwn } from "../../runtime/has-own.js"; /* D201 */

/**
 * 缓存写价缺省倍率（相对 inputPer1M）：Anthropic 5 分钟 TTL 写
 * ＝1.25× 输入价（官方定价结构）。语义钉死（T-230 U4 第三段
 * C-11 裁定）：不做 vendor 门控——cacheWriteInputTokens 非零的
 * 唯一来源是 billing.ts 的 Anthropic 形 usage 分支（按字段形
 * 判、不看 vendor 名，中转同形回执同样计写价，门控反而低估
 * 中转成本）；非 Anthropic 形 written 恒 0，本倍率对其无作用。
 * 未来他家若报写侧 token，须先裁定其写价结构再改此口径，
 * 不许默认套用本倍率。
 */
export const CACHE_WRITE_DEFAULT_MULTIPLIER = 1.25;

export interface ModelRate {
  /** 每百万输入 token 美元价（未命中缓存部分）。 */
  inputPer1M: number;
  /** 每百万输出 token 美元价。 */
  outputPer1M: number;
  /** 每百万缓存命中输入 token 美元价；缺省同 inputPer1M。 */
  cachedInputPer1M?: number;
  /**
   * 每百万缓存写入输入 token 美元价（Anthropic 5 分钟 TTL 写＝
   * 1.25× 输入价、1 小时写＝2×）；缺省按 1.25× inputPer1M 建模
   * （写侧 token 只会来自 Anthropic 形 usage，其公开计价结构即
   * 此倍率；部署可按实际 TTL 覆写）。
   */
  cacheWritePer1M?: number;
}

/** 键形态："vendor/track/model"；"*" 为兜底。 */
export type PriceBook = Readonly<Record<string, ModelRate>>;

export const DEFAULT_PRICE_BOOK: PriceBook = {
  // 本地轨：无 API 计费（算力成本不在钱顶口径内，记 0）。
  "ollama/local/*": { inputPer1M: 0, outputPer1M: 0 },
  // 公开标价量级参考（2026-11-09；部署覆写）。
  // T-230 U1：现行名 deepseek-flash 按官方高峰价登记（低谷半价；
  // 预算闸取高峰防低估，官方定价页 2026-12-09 核：未命中输入
  // 高峰 $0.30/低谷 $0.15、输出 $1.20/$0.60、缓存命中 $0.006/$0.003）。
  "deepseek/chat/deepseek-flash": { inputPer1M: 0.3, outputPer1M: 1.2, cachedInputPer1M: 0.006 },
  "deepseek/chat/deepseek-chat": { inputPer1M: 0.27, outputPer1M: 1.1, cachedInputPer1M: 0.07 },
  // Anthropic 官方公开标价（2026-11-27 核对官方定价页：缓存读＝
  // 0.1× 输入价、5 分钟写＝1.25×、1 小时写＝2×；本表 cacheWrite
  // 按缺省 5 分钟 TTL 登记，1 小时写价＝2× 输入价部署时覆写）。
  // 托管池三型号与注册表 context-cache-managed 登记 id 逐字对齐；Sonnet
  // 无后缀 id 是注册表另一条目（同一型号）故并列。长上下文
  // （>200K）阶梯价未建模，部署覆写口径不变。
  // Ucode 档 2026-12-13 升 claude-fable-5-2（官方标价 $8/$40，
  // 缓存读 $0.20、5 分钟写 $10；托管池经 openai-compatible 轨
  // 入账，故同价登记两轨，防落 "*" 兜底低估）。
  "anthropic/chat/claude-fable-5-2": {
    inputPer1M: 8,
    outputPer1M: 40,
    cachedInputPer1M: 0.2,
    cacheWritePer1M: 10,
  },
  "openai-compatible/chat/claude-fable-5-2": {
    inputPer1M: 8,
    outputPer1M: 40,
    cachedInputPer1M: 0.2,
    cacheWritePer1M: 10,
  },
  // Scode 档 2026-12-14 升 claude-opus-5-5（官方标价 $4/$20，
  // 缓存读 $0.20、5 分钟写 $5；同 fable 登记两轨）。
  "anthropic/chat/claude-opus-5-5": {
    inputPer1M: 4,
    outputPer1M: 20,
    cachedInputPer1M: 0.2,
    cacheWritePer1M: 5,
  },
  "openai-compatible/chat/claude-opus-5-5": {
    inputPer1M: 4,
    outputPer1M: 20,
    cachedInputPer1M: 0.2,
    cacheWritePer1M: 5,
  },
  "anthropic/chat/claude-opus-4-5": {
    inputPer1M: 5,
    outputPer1M: 25,
    cachedInputPer1M: 0.5,
    cacheWritePer1M: 6.25,
  },
  "anthropic/chat/claude-sonnet-4-5-20250929": {
    inputPer1M: 3,
    outputPer1M: 15,
    cachedInputPer1M: 0.3,
    cacheWritePer1M: 3.75,
  },
  "anthropic/chat/claude-sonnet-4-5": {
    inputPer1M: 3,
    outputPer1M: 15,
    cachedInputPer1M: 0.3,
    cacheWritePer1M: 3.75,
  },
  "anthropic/chat/claude-haiku-4-5-20251001": {
    inputPer1M: 1,
    outputPer1M: 5,
    cachedInputPer1M: 0.1,
    cacheWritePer1M: 1.25,
  },
  "*": { inputPer1M: 1.0, outputPer1M: 4.0 },
};

const HARD_FALLBACK_RATE: ModelRate = { inputPer1M: 1.0, outputPer1M: 4.0 };

/** loop92: 费率条目形状校验。负价/NaN 价会让成本变负或 NaN、钱顶
 * 比较全 false 而 fail-open；坏条目按未登记处理（继续查通配/兜底），
 * 坏的可选缓存价只丢可选价（回落输入价/1.25×，宁高估不低估）。 */
function saneRate(value: unknown): ModelRate | null {
  if (!value || typeof value !== "object") return null;
  const rate = value as ModelRate;
  /* D174: ok 收口 runtime/value-checks isNonNegativeFinite（alias 导入，调用点零改）。 */
  if (!ok(rate.inputPer1M) || !ok(rate.outputPer1M)) return null;
  if (
    (rate.cachedInputPer1M === undefined || ok(rate.cachedInputPer1M)) &&
    (rate.cacheWritePer1M === undefined || ok(rate.cacheWritePer1M))
  ) {
    return rate;
  }
  return {
    inputPer1M: rate.inputPer1M,
    outputPer1M: rate.outputPer1M,
    ...(ok(rate.cachedInputPer1M) ? { cachedInputPer1M: rate.cachedInputPer1M } : {}),
    ...(ok(rate.cacheWritePer1M) ? { cacheWritePer1M: rate.cacheWritePer1M } : {}),
  };
}

/** 按 "vendor/track/model" → "vendor/track/*" → "*" 顺序查费率。
 * 通配键经共享解析派生（T-230 U2 R6）：型号含斜杠时通配仍是
 * vendor/track/*，不按最后一个斜杠截出假轨。 */
export function rateFor(book: PriceBook, modelKey: string): ModelRate {
  // loop92: 只认自有键——modelKey="__proto__"/"constructor" 时裸
  // book[key] 命中原型链，返回 {} / 函数当费率，成本 NaN 钱顶失效。
  const own = (key: string): ModelRate | null => {
    try {
      if (!book || typeof book !== "object") return null;
      if (!hasOwn(book, key)) return null;
      return saneRate(book[key]);
    } catch {
      return null;
    }
  };
  if (typeof modelKey === "string") {
    const exact = own(modelKey);
    if (exact) return exact;
    let wildcard: string | null = null;
    try {
      wildcard = trackWildcardKey(modelKey);
    } catch {
      wildcard = null;
    }
    if (wildcard) {
      const trackWildcard = own(wildcard);
      if (trackWildcard) return trackWildcard;
    }
  }
  return own("*") ?? HARD_FALLBACK_RATE;
}

/**
 * 一次调用的美元成本。口径：缓存命中输入按 cachedInputPer1M 计、缓存
 * 写入输入按 cacheWritePer1M 计（归一 usage 的 inputTokens 已含读/写
 * 两侧，先拆出）；reasoning token 是 output 的**子集**（protocol/events
 * RunUsage 口径钉死，OpenAI 形 completion_tokens 本就含
 * reasoning_tokens）——loop92 修：旧口径 output+reasoning 把推理段
 * 重复计价（1M 输出含 400k 推理多收 40%）；异常回执 reasoning 超
 * output 时按 reasoning 封底，防中转单列口径低估。结果保留 8 位
 * 小数精度供累计比对，恒有限非负。
 */
export function costUsd(book: PriceBook, modelKey: string, usage: NormalizedUsage): number {
  const rate = rateFor(book, modelKey);
  const billableOutput = Math.max(
    saneTokens(usage?.outputTokens),
    saneTokens(usage?.reasoningTokens),
  );
  const cost = inputCostUsd(rate, usage) + (billableOutput * rate.outputPer1M) / 1_000_000;
  if (!Number.isFinite(cost)) return Number.MAX_VALUE;
  // loop92: 大数 *1e8 溢出 Infinity；大额成本 8 位小数无意义。
  return cost < 1e292 ? Math.round(cost * 1e8) / 1e8 : cost;
}

/**
 * 输入侧实际成本（美元，不含输出）：新鲜输入按 inputPer1M、缓存读按
 * cachedInputPer1M、缓存写按 cacheWritePer1M 三拆——与 costUsd 同一
 * 口径，供缓存观测器折算「无缓存假设成本 vs 实际输入成本」的节省率，
 * 两处共用一份拆法防口径漂移。
 */
export function inputCostUsd(rate: ModelRate, usage: NormalizedUsage): number {
  const sane = saneRate(rate) ?? HARD_FALLBACK_RATE;
  const input = saneTokens(usage?.inputTokens);
  const cached = Math.min(saneTokens(usage?.cachedInputTokens), input);
  const written = Math.min(saneTokens(usage?.cacheWriteInputTokens), input - cached);
  const freshInput = input - cached - written;
  const cachedRate = sane.cachedInputPer1M ?? sane.inputPer1M;
  const writeRate = sane.cacheWritePer1M ?? sane.inputPer1M * CACHE_WRITE_DEFAULT_MULTIPLIER;
  const cost =
    (freshInput * sane.inputPer1M + cached * cachedRate + written * writeRate) / 1_000_000;
  return Number.isFinite(cost) ? cost : Number.MAX_VALUE;
}
