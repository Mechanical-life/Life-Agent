// 任务前成本预估（T-84 第二波批二，W2-02 / P-马17）：run 开始前
// 按「历史实耗优先、无历史走启发式」给一个**区间**预估——缺数据
// 时明示区间与不确定性，不许编精确数（清单验收口径）。
// 本模块全是纯函数：取样（读事件日志）在循环侧，统计与定价在此。
// 口径钉死（docs/protocol.md §15）：
// - 历史基样本只收 completed 终局的实耗；capped/熔断的截断账不入
//   样（会系统性低估），但排除数要计数并写进 note（幸存者偏差须
//   对消费方可见，不许藏）。
// - 启发式基的假定（调用数/出 token 档）是任务类型先验、非实测，
//   note 必须自述；假定调用数随预估入账（assumedCalls），批末偏
//   差归因靠它与 finished 的 usage.modelCalls 对照。
import { rateFor, type PriceBook } from "./pricing.js";
import { arrayOrEmpty, positiveFiniteOrZero as saneNonNeg } from "../../runtime/value-checks.js"; /* D121+D180 */
import { clampZeroCap } from "../../runtime/clamp-zero-cap.js"; /* D194 */
import { mathCeil } from "../../runtime/math-ceil.js"; /* D263 */

export type CostEstimateBasis = "history" | "heuristic";
export type CostSampleScope = "session" | "bot";
export type BudgetReserveSource = "confirmed" | "auto";

export interface CostEstimate {
  modelKey: string;
  taskKind: "coding" | "general";
  /** 预期实耗（美元）：历史基＝样本中位数，启发式基＝假定推算。 */
  expectedUsd: number;
  lowUsd: number;
  highUsd: number;
  basis: CostEstimateBasis;
  /** 历史基的样本数；启发式基为 0。 */
  sampleCount: number;
  /** 历史基的取样范围（同会话口径最净；同 bot 跨会话可能跨模型）。 */
  sampleScope?: CostSampleScope;
  /** 启发式基的假定调用数（含 frugal 缩放后）；历史基缺省。 */
  assumedCalls?: number;
  frugal: boolean;
  /** 诚实标注：依据、排除口径、偏差警告——消费方原样呈现，不删。 */
  note: string;
}

/** loop/finished 的 budget 块（预估↔实耗同账合拢点，W2-17 只读此块）。 */
export interface BudgetOutcome {
  expectedUsd: number;
  lowUsd: number;
  highUsd: number;
  basis: CostEstimateBasis;
  sampleCount: number;
  frugal: boolean;
  reservedUsd?: number;
  reserveSource?: BudgetReserveSource;
  spentUsd: number;
  /** (实耗 − 预期)/预期；预期为 0（本地模型）时缺省。 */
  deviationRatio?: number;
}

export interface EstimateInput {
  priceBook: PriceBook;
  modelKey: string;
  taskKind: "coding" | "general";
  frugal: boolean;
  /** 种子上下文 token（系统提示＋任务），启发式基的单调用入量。 */
  seedTokens: number;
  /** 已完成 run 的实耗样本（美元，调用方已按 completed 口径过滤）。 */
  samples: readonly number[];
  sampleScope?: CostSampleScope;
  /** 取样时被排除的截断 run 数（capped/熔断终局）。 */
  excludedTruncated?: number;
  /**
   * 计划基假定调用数（T-84 第二波批三，W2-03）：给出时预估只按
   * 它定价（计划步数＋1 收尾调用）、不读历史样本——卡才是被定价
   * 的合同，删步必须让数字动（编辑后重估要真实）。**内部字段：
   * 只许 estimateRunCost 的 planSteps 分支构造，端点/调用方不得
   * 直接传**（防绕过取样纪律的第二入口）。
   */
  assumedCallsOverride?: number;
  /**
   * 真实分布校准先验（T-84 第二波批十七，W2-17）：给出时启发式
   * 分支以它替代 ASSUMED_* 常量（历史基/计划基分支不读）。只许
   * estimateRunCost 的校准取样构造（口径见 summarizeCalibration）。
   */
  calibratedPriors?: CalibratedPriors;
}

/** 历史基成立的最少样本数（少于此数，中位数/p90 都是编数）。 */
export const MIN_HISTORY_SAMPLES = 3;
/** 启发式假定调用数（任务类型先验，非实测——docs §15 标注）。 */
export const ASSUMED_CALLS: Readonly<Record<"coding" | "general", number>> = {
  coding: 12,
  general: 6,
};
/** 启发式假定单调用出 token（任务类型先验，非实测）。 */
export const ASSUMED_OUTPUT_TOKENS: Readonly<Record<"coding" | "general", number>> = {
  coding: 2048,
  general: 768,
};
/** 省着干对假定调用数的缩放（只缩调用数，不缩单调用成本）。 */
export const FRUGAL_CALL_FACTOR = 0.7;

function round8(value: number): number {
  // loop92: 预估恒有限非负——NaN/Infinity 进 JSON 变 null、进预算
  // 比较全 false，等于预估面静默失效。溢出封顶 MAX_VALUE。
  if (!Number.isFinite(value)) return value > 0 ? Number.MAX_VALUE : 0;
  if (value <= 0) return 0;
  const rounded = value < 1e292 ? Math.round(value * 1e8) / 1e8 : value;
  return Number.isFinite(rounded) ? rounded : Number.MAX_VALUE;
}

/** nearest-rank 百分位（入参须已升序）。 */
export function percentileNearestRank(sortedAsc: readonly number[], p: number): number {
  if (!sortedAsc.length) return 0;
  const clampedP = Number.isFinite(p) ? clampZeroCap(100, p) : 0;
  const rank = mathCeil((clampedP / 100) * sortedAsc.length);
  return sortedAsc[clampZeroCap(sortedAsc.length - 1, rank - 1)]!;
}

function median(sortedAsc: readonly number[]): number {
  const n = sortedAsc.length;
  if (!n) return 0;
  const mid = Math.floor(n / 2);
  // loop92: a/2+b/2 防两大样本相加溢出 Infinity（中位数本可表示）。
  return n % 2 ? sortedAsc[mid]! : sortedAsc[mid - 1]! / 2 + sortedAsc[mid]! / 2;
}

/**
 * 预估主入口（永不抛错）：样本足 → 历史基；不足 → 启发式基。
 * 样本由调用方从 loop/finished 账按 completed 口径取（见循环侧
 * estimateRunCost 的取样纪律），本函数只做统计与定价。
 */
export function estimateCost(input: EstimateInput): CostEstimate {
  // loop92: 本函数承诺永不抛错，坏输入一律消毒而非产 NaN/负区间：
  // taskKind 未知回 general、seed 非有限按 0、样本收 $0 实耗
  // （本地模型 completed run 的真实账，旧口径 >0 过滤后误报
  // 「无历史」走启发式编数）、排除数取非负整数。
  const taskKind: "coding" | "general" = input.taskKind === "coding" ? "coding" : "general";
  const seedTokens = saneNonNeg(input.seedTokens);
  const base = {
    modelKey: input.modelKey,
    taskKind,
    frugal: input.frugal === true,
  };
  const samples = [...(Array.isArray(input.samples) ? input.samples : [])]
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  if (input.assumedCallsOverride !== undefined) {
    // —— 计划基（W2-03）：按卡上步数定价。步数是具体数不是先验，
    // frugal 不缩放（缩放具体数是编数；frugal 的效力在执行面与
    // 预留锚，不在此）。+1 的收尾调用是真实先验：执行完最后一步
    // 后模型还要产出终答——熔断以预留额判定、不以 expected 判
    // 定，这个 +1 不构成早停面。
    const rate = rateFor(input.priceBook, input.modelKey);
    const outTokens = ASSUMED_OUTPUT_TOKENS[taskKind];
    const perCallUsd =
      (seedTokens * rate.inputPer1M + outTokens * rate.outputPer1M) / 1_000_000;
    // loop92: 计划调用数至少 1（步数+1 收尾）；负/NaN 旧口径产
    // 负预期且 low>high 区间倒置。
    const assumedCalls = Math.max(1, mathCeil(saneNonNeg(input.assumedCallsOverride)));
    const expected = perCallUsd * assumedCalls;
    const notes = [
      `plan basis: derived from the plan card's step count — ${assumedCalls} assumed model call(s) (planned steps + 1 final synthesis call) at ~${outTokens} output tokens each (task-kind per-call priors, not measurements); ` +
        "run history is not used — the card, not history, is what is being priced; frugal does not rescale a concrete plan's step count; interval is wide by design",
    ];
    if (expected === 0) notes.push("priced at $0 under the current price book (e.g. local model); no API cost expected");
    return {
      ...base,
      expectedUsd: round8(expected),
      lowUsd: round8(expected * 0.4),
      highUsd: round8(expected * 2.5),
      basis: "heuristic",
      sampleCount: 0,
      assumedCalls,
      note: notes.join("; "),
    };
  }
  if (samples.length >= MIN_HISTORY_SAMPLES) {
    const expected = median(samples);
    let low = percentileNearestRank(samples, 25);
    let high = percentileNearestRank(samples, 90);
    low = Math.min(low, expected);
    high = Math.max(high, expected);
    if (low === high) {
      // 样本全等值：零宽区间是假精确，按 ± 诚实放宽。
      low = expected * 0.8;
      high = expected * 1.25;
    }
    const excluded = Math.floor(saneNonNeg(input.excludedTruncated));
    const notes = [
      `history basis: ${samples.length} completed run(s) in scope "${input.sampleScope ?? "session"}"; ` +
        `capped/budget-broken runs are excluded from samples (${excluded} excluded) — ` +
        "completed-only sampling can understate cost (survivorship bias)",
    ];
    const total = samples.length + excluded;
    if (excluded > 0 && total > 0 && excluded / total > 0.3) {
      notes.push(
        "warning: over 30% of past runs in scope ended truncated (capped/broken); the high anchor may be too low — consider a higher manual reservation",
      );
    }
    if ((input.sampleScope ?? "session") === "bot") {
      notes.push("cross-session samples for this bot may span models; treat as magnitude guidance only");
    }
    if (base.frugal) notes.push("frugal mode requested; historical samples are unscaled facts");
    return {
      ...base,
      expectedUsd: round8(expected),
      lowUsd: round8(low),
      highUsd: round8(high),
      basis: "history",
      sampleCount: samples.length,
      ...(input.sampleScope ? { sampleScope: input.sampleScope } : {}),
      note: notes.join("; "),
    };
  }

  const rate = rateFor(input.priceBook, input.modelKey);
  // loop92: 校准先验形状坏（负/NaN 调用数或出 token）整组弃用回
  // 任务类型常量，note 不再谎称「实测校准」。
  const rawCalibrated = input.calibratedPriors;
  const calibrated =
    rawCalibrated &&
    Number.isFinite(rawCalibrated.calls) &&
    rawCalibrated.calls > 0 &&
    Number.isFinite(rawCalibrated.outputTokensPerCall) &&
    rawCalibrated.outputTokensPerCall >= 0 &&
    Number.isFinite(rawCalibrated.sampleCount) &&
    rawCalibrated.sampleCount > 0
      ? rawCalibrated
      : undefined;
  const outTokens = calibrated ? calibrated.outputTokensPerCall : ASSUMED_OUTPUT_TOKENS[taskKind];
  const perCallUsd =
    (seedTokens * rate.inputPer1M + outTokens * rate.outputPer1M) / 1_000_000;
  const assumedCalls =
    Math.round(
      (calibrated ? calibrated.calls : ASSUMED_CALLS[taskKind]) *
        (base.frugal ? FRUGAL_CALL_FACTOR : 1) *
        10,
    ) / 10;
  const expected = perCallUsd * assumedCalls;
  const notes = [
    calibrated
      ? `heuristic basis, calibrated: no usable cost history (${samples.length} sample(s), need ${MIN_HISTORY_SAMPLES}); ` +
        `call/output priors calibrated from the ${calibrated.sampleCount} most recent completed run(s) of this session ` +
        `(median ${calibrated.calls} model call(s), ~${calibrated.outputTokensPerCall} output tokens per call — measured, not task-kind constants); ` +
        "interval is wide by design"
      : `heuristic basis: no usable run history (${samples.length} sample(s), need ${MIN_HISTORY_SAMPLES}); ` +
        `assumes ${assumedCalls} model call(s) at ~${outTokens} output tokens each (task-kind priors, not measurements); ` +
        "interval is wide by design",
  ];
  if (expected === 0) notes.push("priced at $0 under the current price book (e.g. local model); no API cost expected");
  if (base.frugal) notes.push("frugal mode: assumed call count scaled by 0.7; per-call cost is not scaled");
  return {
    ...base,
    expectedUsd: round8(expected),
    lowUsd: round8(expected * 0.4),
    highUsd: round8(expected * 2.5),
    basis: "heuristic",
    sampleCount: samples.length,
    assumedCalls,
    note: notes.join("; "),
  };
}

/** 偏差率：正＝超支、负＝省下；预期为 0 时无定义（回 undefined）。 */
export function deviationRatio(estimate: Pick<CostEstimate, "expectedUsd">, actualUsd: number): number | undefined {
  if (!(estimate.expectedUsd > 0) || !Number.isFinite(estimate.expectedUsd)) return undefined;
  if (!Number.isFinite(actualUsd) || actualUsd < 0) return undefined;
  const ratio = (actualUsd - estimate.expectedUsd) / estimate.expectedUsd;
  return Number.isFinite(ratio) ? Math.round(ratio * 1e8) / 1e8 : undefined;
}

/* —— 真实分布校准（T-84 第二波批十七，W2-17；docs §30 冻结）：
 * 启发式先验（ASSUMED_*）是任务类型先验、非实测（§15 已自述）；
 * 本会话积累够同类 completed run 的真实 usage 后，先验换成真实
 * 中位数——校准只动启发式分支：历史基已是实耗统计、计划基是卡
 * 上具体步数，两者都不读校准（防口径串联）。取样纪律（completed、
 * 非 frugal、同 taskKind、最近窗口）在 loop 侧，本节只做统计。 —— */

/** 校准成立的最少真实样本数（少于此数中位数仍是编数）。 */
export const CALIBRATION_MIN_SAMPLES = 5;

export interface CalibratedPriors {
  /** 真实单 run 模型调用数中位数。 */
  calls: number;
  /** 真实单调用出 token 中位数（outputTokens/modelCalls 逐 run 算后取中位数）。 */
  outputTokensPerCall: number;
  /** 样本数（note 明示用）。 */
  sampleCount: number;
}

export interface CalibrationSummary extends CalibratedPriors {
  p25Calls: number;
  p90Calls: number;
}

/** 校准统计（纯函数）：样本 <CALIBRATION_MIN_SAMPLES 回 undefined。 */
export function summarizeCalibration(
  samples: readonly { modelCalls: number; outputTokens: number }[],
): CalibrationSummary | undefined {
  const usable = (arrayOrEmpty(samples)).filter(
    // loop92: modelCalls 是计数，须整数 >=1（0.5 次调用是坏账，
    // 旧口径让 perCall 翻倍污染先验）。
    (s) =>
      !!s &&
      Number.isInteger(s.modelCalls) &&
      s.modelCalls >= 1 &&
      Number.isFinite(s.outputTokens) &&
      s.outputTokens >= 0,
  );
  if (usable.length < CALIBRATION_MIN_SAMPLES) return undefined;
  const calls = usable.map((s) => s.modelCalls).sort((a, b) => a - b);
  const perCall = usable.map((s) => s.outputTokens / s.modelCalls).sort((a, b) => a - b);
  return {
    calls: median(calls),
    outputTokensPerCall: (() => {
      const m = median(perCall);
      // loop92: 大数 *10 溢出 Infinity 进预估；大数本就无需小数位。
      return Number.isFinite(m) && m < 1e15 ? Math.round(m * 10) / 10 : m;
    })(),
    sampleCount: usable.length,
    p25Calls: percentileNearestRank(calls, 25),
    p90Calls: percentileNearestRank(calls, 90),
  };
}

/** finish 合拢：预估＋预留＋实耗 → loop/finished 的 budget 块。 */
export function budgetOutcomeOf(
  estimate: CostEstimate,
  reserved: { reservedUsd: number; source: BudgetReserveSource } | undefined,
  spentUsd: number,
): BudgetOutcome {
  const spent = saneNonNeg(spentUsd);
  const deviation = deviationRatio(estimate, spent);
  const reservedOk =
    reserved && Number.isFinite(reserved.reservedUsd) && reserved.reservedUsd >= 0
      ? reserved
      : undefined;
  return {
    expectedUsd: round8(estimate.expectedUsd),
    lowUsd: round8(estimate.lowUsd),
    highUsd: round8(estimate.highUsd),
    basis: estimate.basis,
    sampleCount: estimate.sampleCount,
    frugal: estimate.frugal,
    ...(reservedOk ? { reservedUsd: reservedOk.reservedUsd, reserveSource: reservedOk.source } : {}),
    spentUsd: spent,
    ...(deviation !== undefined ? { deviationRatio: deviation } : {}),
  };
}
