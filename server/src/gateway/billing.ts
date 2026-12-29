// 计费信号归一（定版 §2.5）：各家 usage 原始字段**原样落盘**，再归一到
// 人/bot/任务三级。畸形 usage 不静默吞：归一记零＋malformed 标记入账
// （威胁面 T-2-04）。对账＝从 raw 逐项重算归一并与账本比对，误差须为零。

/**
 * 用量方言（用量口径批，2026-11-29）：某些中转（如 Fable）的
 * Anthropic 形回执里 input_tokens 是**总量口径**——已含缓存读（及
 * 写）部分，与官方口径（input_tokens 只计新鲜部分、读写单列）不
 * 同。单凭一发回执无法可靠区分两种口径（冷轮形态相同），故口径
 * 必须有显式来源：凭据/链条目级标记（见 access/model-cred.ts 与
 * gateway.ts ChainEntry），缺省＝官方口径、行为逐字不变。被标记
 * 的凭据在归一时不再把读/写加回 input（其 input 本就是总量），
 * 否则缓存读部分会被重复计入 inputTokens/costUsd 并传导到积分
 * 扣减（诊断报告 cache-and-shell-diagnosis-2026-11-29 件一 §4）。
 */
export type UsageDialect = "total-includes-cache";

/** 唯一已登记的方言值（校验面与配置面共用同一真源）。 */
export const USAGE_DIALECT_TOTAL_INCLUDES_CACHE: UsageDialect = "total-includes-cache";

export function isUsageDialect(value: unknown): value is UsageDialect {
  return value === USAGE_DIALECT_TOTAL_INCLUDES_CACHE;
}

export interface NormalizedUsage {
  inputTokens: number;
  outputTokens: number;
  cachedInputTokens: number;
  /**
   * 缓存写入输入 token（Anthropic cache_creation_input_tokens）：只在
   * 厂商 usage 把写侧单列时有值，其余轨恒 0。归一口径下它与
   * cachedInputTokens 一样是 inputTokens 的子集（Anthropic 原始
   * input_tokens 不含读写两侧，归一时加回，见 normalizeUsage）。
   */
  cacheWriteInputTokens: number;
  reasoningTokens: number;
  totalTokens: number;
  /** 独立计次型用量（搜索次等），无则 0。 */
  searchCalls: number;
  /** usage 原始形状不可信（缺失/负数/非数）时的诚实标记。 */
  malformed: boolean;
}

export interface BillingAttribution {
  userId: string;
  botId: string;
  runId: string;
}

export interface BillingEntry extends BillingAttribution {
  vendor: string;
  track: string;
  model: string;
  /** key 引用（厂商#序号），永不记明文。 */
  keyRef: string;
  /** 厂商原始 usage 原样（对账真源）。 */
  raw: unknown;
  normalized: NormalizedUsage;
  /**
   * 本条入账时生效的用量方言（缺省缺席＝官方口径）：对账重算必须
   * 用同一方言，否则总量口径条目会被误判为不一致。
   */
  usageDialect?: UsageDialect;
  time: number;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

function pick(record: Record<string, unknown>, ...paths: string[]): number | undefined {
  for (const path of paths) {
    let cursor: unknown = record;
    for (const part of path.split(".")) {
      if (!cursor || typeof cursor !== "object") {
        cursor = undefined;
        break;
      }
      cursor = (cursor as Record<string, unknown>)[part];
    }
    const value = num(cursor);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * usage 归一（纯函数）：覆盖 OpenAI 兼容族（含 DeepSeek 缓存/推理字段的
 * 两种命名）、Anthropic 形（缓存读/写分列，见下方分支）与 Ollama 计数
 * 形态。原始字段命名分裂在此吸收（R6 §⑤-8）。dialect 为凭据级用量
 * 方言标记（缺省官方口径）：只影响 Anthropic 形分支——OpenAI 形的
 * prompt_tokens 本就是总量、cached_tokens 是其子集分列，现行归一
 * 对总量口径天然成立，不需要方言修正。
 */
export function normalizeUsage(vendor: string, raw: unknown, dialect?: UsageDialect): NormalizedUsage {
  const zero: NormalizedUsage = {
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    cacheWriteInputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    searchCalls: 0,
    malformed: true,
  };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return zero;
  const record = raw as Record<string, unknown>;
  if (vendor === "ollama") {
    const input = pick(record, "prompt_eval_count");
    const output = pick(record, "eval_count");
    if (input === undefined && output === undefined) return zero;
    const inputTokens = input ?? 0;
    const outputTokens = output ?? 0;
    return {
      inputTokens,
      outputTokens,
      cachedInputTokens: 0,
      cacheWriteInputTokens: 0,
      reasoningTokens: 0,
      totalTokens: inputTokens + outputTokens,
      searchCalls: 0,
      malformed: false,
    };
  }
  // Anthropic 形（Messages API 原生 usage，含经中转的同形回执）：
  // input_tokens 只计未命中也未写入的输入，缓存读/写两侧单列——
  // 归一到与 OpenAI 形同口径：inputTokens＝全部输入（读＋写＋新鲜），
  // cachedInputTokens＝其中的缓存读部分，cacheWriteInputTokens＝
  // 其中的缓存写部分。判据是两侧字段任一出现（OpenAI 形从不带
  // 这两个字段名），不靠 vendor 名（中转同形回执的 vendor 标记
  // 可能不同）。流式 message_start/message_delta 合并后的 usage
  // 同形适用。
  const cacheRead = pick(record, "cache_read_input_tokens");
  const cacheWrite = pick(record, "cache_creation_input_tokens");
  if (cacheRead !== undefined || cacheWrite !== undefined) {
    const baseInput = pick(record, "input_tokens", "prompt_tokens");
    const output = pick(record, "output_tokens", "completion_tokens");
    if (baseInput === undefined && output === undefined) return zero;
    const cacheReadTokens = cacheRead ?? 0;
    const cacheWriteTokens = cacheWrite ?? 0;
    const outputTokens = output ?? 0;
    if (dialect === USAGE_DIALECT_TOTAL_INCLUDES_CACHE) {
      // 总量口径（Fable 类中转）：input_tokens 已含读/写两侧——
      // 不再加回，inputTokens 即回执总量，读/写仍分列保全（定价
      // 层据此三拆：新鲜＝总量−读−写）。异常形（读＋写＞总量，
      // 口径自相矛盾）fail-safe：读/写按总量封顶（读优先），不
      // 出现负新鲜、不静默吞——malformed 置真入账留痕（网关
      // usage 事件带 malformed-usage warning）。
      const total = baseInput ?? 0;
      const clampedRead = Math.min(cacheReadTokens, total);
      const clampedWrite = Math.min(cacheWriteTokens, total - clampedRead);
      const anomalous = clampedRead !== cacheReadTokens || clampedWrite !== cacheWriteTokens;
      return {
        inputTokens: total,
        outputTokens,
        cachedInputTokens: clampedRead,
        cacheWriteInputTokens: clampedWrite,
        reasoningTokens: 0,
        totalTokens: total + outputTokens,
        searchCalls: 0,
        malformed: anomalous,
      };
    }
    const inputTokens = (baseInput ?? 0) + cacheReadTokens + cacheWriteTokens;
    return {
      inputTokens,
      outputTokens,
      cachedInputTokens: cacheReadTokens,
      cacheWriteInputTokens: cacheWriteTokens,
      reasoningTokens: 0,
      totalTokens: inputTokens + outputTokens,
      searchCalls: 0,
      malformed: false,
    };
  }
  const input = pick(record, "prompt_tokens", "input_tokens");
  const output = pick(record, "completion_tokens", "output_tokens");
  if (input === undefined && output === undefined) return zero;
  const inputTokens = input ?? 0;
  const outputTokens = output ?? 0;
  const cachedInputTokens =
    pick(record, "prompt_tokens_details.cached_tokens", "prompt_cache_hit_tokens") ?? 0;
  const reasoningTokens = pick(record, "completion_tokens_details.reasoning_tokens") ?? 0;
  const totalTokens = pick(record, "total_tokens") ?? inputTokens + outputTokens;
  return {
    inputTokens,
    outputTokens,
    cachedInputTokens,
    cacheWriteInputTokens: 0,
    reasoningTokens,
    totalTokens,
    searchCalls: 0,
    malformed: false,
  };
}

/** 归一账本（内存真源＋事件日志双写由 gateway.ts 负责）。 */
export class BillingLedger {
  private entries: BillingEntry[] = [];

  record(entry: BillingEntry): void {
    this.entries.push(entry);
  }

  list(): BillingEntry[] {
    return [...this.entries];
  }

  totals(filter: Partial<BillingAttribution> = {}): NormalizedUsage {
    const acc: NormalizedUsage = {
      inputTokens: 0,
      outputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteInputTokens: 0,
      reasoningTokens: 0,
      totalTokens: 0,
      searchCalls: 0,
      malformed: false,
    };
    let anyMalformed = false;
    for (const entry of this.entries) {
      if (filter.userId !== undefined && entry.userId !== filter.userId) continue;
      if (filter.botId !== undefined && entry.botId !== filter.botId) continue;
      if (filter.runId !== undefined && entry.runId !== filter.runId) continue;
      acc.inputTokens += entry.normalized.inputTokens;
      acc.outputTokens += entry.normalized.outputTokens;
      acc.cachedInputTokens += entry.normalized.cachedInputTokens;
      acc.cacheWriteInputTokens += entry.normalized.cacheWriteInputTokens;
      acc.reasoningTokens += entry.normalized.reasoningTokens;
      acc.totalTokens += entry.normalized.totalTokens;
      acc.searchCalls += entry.normalized.searchCalls;
      if (entry.normalized.malformed) anyMalformed = true;
    }
    acc.malformed = anyMalformed;
    return acc;
  }

  /**
   * 对账：逐条从 raw 重算归一并与入账值逐字段比对。
   * 返回检查条数与不一致条数——验收口径为不一致＝0（零误差）。
   */
  reconcile(): { checked: number; mismatches: number } {
    let mismatches = 0;
    for (const entry of this.entries) {
      const recomputed = normalizeUsage(entry.vendor, entry.raw, entry.usageDialect);
      if (!usageEquals(recomputed, entry.normalized)) mismatches++;
    }
    return { checked: this.entries.length, mismatches };
  }
}

export function usageEquals(a: NormalizedUsage, b: NormalizedUsage): boolean {
  return (
    a.inputTokens === b.inputTokens &&
    a.outputTokens === b.outputTokens &&
    a.cachedInputTokens === b.cachedInputTokens &&
    a.cacheWriteInputTokens === b.cacheWriteInputTokens &&
    a.reasoningTokens === b.reasoningTokens &&
    a.totalTokens === b.totalTokens &&
    a.searchCalls === b.searchCalls &&
    a.malformed === b.malformed
  );
}
