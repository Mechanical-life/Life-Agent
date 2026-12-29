// 上下文健康度派生（T-84 第二波批十三，W2-13；设计正本
// goals/agent/hidden_files/t84-wave2-batch13-context-health-handoff-
// design-2026-11-18.md §三/§4.6）。本模块只做纯派生：健康度的一切
// 数字都从事件日志里的真实组装账（loop/context-assembly 逐段计量、
// loop/finished 的 contextPeak、loop/condensed、loop/step）折叠，
// 不存第二状态、不新造估算口径。等级函数单源钉死：loop 内的预警
// 检查与本派生共用 contextLevel()，禁止两处各算一份。
import type { UnifiedMessage } from "../../access/types.js";
import { EventTypes, type SessionEvent } from "../events.js";
import { estimateMessagesTokens, type EstimateOptions } from "./context.js";
import { isNonNegativeFinite as isSaneNum, positiveFiniteOrZero as saneNum } from "../../runtime/value-checks.js"; /* D120/D121 */
import { mathTrunc } from "../../runtime/math-trunc.js"; /* D211 */

/** 预警线：历史达压缩阈值的 70% 先响（压缩在 100% 才切）。 */
export const CONTEXT_WARN_RATIO = 0.7;
/** 临界线：90%——压缩迫在眉睫。 */
export const CONTEXT_CRITICAL_RATIO = 0.9;

export type ContextLevel = "ok" | "warn" | "critical" | "unknown";

/**
 * 等级单源函数：ratio＝历史 token ÷ 压缩阈值。threshold 为 null
 * （禁用压缩）或缺省时恒 unknown——没有线就没有「逼近线」。
 */
export function contextLevel(ratio: number | null | undefined): ContextLevel {
  // loop92: 负 ratio 是坏账不是「很健康」，回 unknown 不回 ok。
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio) || ratio < 0) return "unknown";
  if (ratio >= CONTEXT_CRITICAL_RATIO) return "critical";
  if (ratio >= CONTEXT_WARN_RATIO) return "warn";
  return "ok";
}

export function contextRatio(historyTokens: number, threshold: number | null | undefined): number | null {
  // loop92: NaN/负 history、NaN/Infinity threshold 旧口径产 NaN/负/
  // 0 ratio 冒充 ok；坏数一律 null（→unknown）。
  if (!Number.isFinite(historyTokens) || historyTokens < 0) return null;
  if (threshold === null || threshold === undefined || !Number.isFinite(threshold) || threshold <= 0) return null;
  return historyTokens / threshold;
}

/** 逐段计量一行（loop/context-assembly 的 sources 元素形状）。 */
export interface ContextSourceMeasure {
  id: string;
  chars: number;
  tokens: number;
}

/** 组装账形状（loop/context-assembly 事件 data 的冻结形状，§26）。 */
export interface ContextAssemblyRecord {
  metricsVersion: 1;
  sources: ContextSourceMeasure[];
  totalTokens: number;
  fingerprint: string;
  assemblyDigest: string | null;
  threshold: number | null;
  historyTokens: number;
}

export interface ContextHealth {
  /**
   * 派生来源（T-84 第二波批二十，W2-20，只增可选）：缺省＝经
   * live loop 派生（原始口径）；"log"＝引擎不可用时从事件日志
   * 只读派生（阈值取组装账所记，见 assemblyThresholdOf 与
   * protocol §33）——呈现面据此如实标注，不冒充 live 读数。
   */
  derivedFrom?: "log";
  /** 现行等级：恒由最近一轮已完成 run 的 contextPeak 派生（永不取 lastWarning）。 */
  level: ContextLevel;
  historyPressure: {
    /** 最近一轮已完成 run 的峰值历史 token；无已完成 run 时为 null。 */
    historyTokens: number | null;
    threshold: number | null;
    ratio: number | null;
  };
  transcript: {
    messages: number;
    tokens: number;
    /** 已发生的压缩次数（loop/condensed 条数）。 */
    condensations: number;
  };
  /** 最近一条组装账全文（无 run 发生过组装时为 null）。 */
  lastAssembly: ContextAssemblyRecord | null;
  /** 最近一条预警（只作展示；现行等级不取它）。 */
  lastWarning: { level: ContextLevel; ratio: number; historyTokens: number; time: number } | null;
  /** 已交接封存（出边 loop/handoff 存在）＋后继会话 id。 */
  sealed: boolean;
  sealedToSessionId: string | null;
  /**
   * 工具输出节食账（W2-15，只增可选）：同源折叠本会话的
   * tool/output-bypassed 与 tool/output-retrieved 事件；无旁路事件
   * 时整键缺省（与 W2-07 checklist 缺省同纪律）。savedTokens 是
   * 估算口径的对比呈现，不入 W2-02 预估偏差分母（§28 冻结）。
   */
  outputDiet?: {
    bypassedCount: number;
    totalChars: number;
    previewChars: number;
    savedTokens: number;
    retrievedCount: number;
    retrievedChars: number;
    deniedCount: number;
    evictedCount: number;
  };
}

/**
 * 封存判据（纯函数）：会话日志中存在带 toSessionId 的出边
 * loop/handoff 事件即封存。新会话种子的入边事件只带 fromSessionId，
 * 永不触发自身封存（方向字段钉死，防自封死锁）。
 */
export function sealedTo(events: readonly SessionEvent[]): string | null {
  for (const event of events) {
    if (event.type !== EventTypes.LoopHandoff) continue;
    const data = event.data as { toSessionId?: unknown };
    // loop92: 纯空白 id 不是封存目标，跳过看下一条真交接。
    if (typeof data?.toSessionId === "string" && data.toSessionId.trim()) return data.toSessionId;
  }
  return null;
}

export function isSealed(events: readonly SessionEvent[]): boolean {
  return sealedTo(events) !== null;
}

/**
 * 组装账阈值（W2-20，无引擎派生路径的阈值来源）：取最后一条
 * loop/context-assembly 事件自带的 threshold——该轮组装实际生效
 * 的阈值，账面自带、可复现；无组装账回 null（→等级 unknown，
 * 与「无阈值即 unknown」同语义）。注意这与 live loop 路径的
 * 「当前配置阈值」在配置变更后未跑新 run 的窗口内可不同：日志
 * 路径报的是上一轮真实生效值，不冒充现行配置（protocol §33）。
 */
export function assemblyThresholdOf(events: readonly SessionEvent[]): number | null {
  let threshold: number | null = null;
  for (const event of events) {
    if (event.type !== EventTypes.LoopContextAssembly) continue;
    const value = (event.data as { threshold?: unknown } | undefined)?.threshold;
    // loop92: 坏账（非数/负/Infinity）不覆盖上一条好阈值——旧口径
    // 一条坏组装账把等级打回 unknown 且掩盖真实压力。
    if (isSaneNum(value)) threshold = value;
  }
  return threshold;
}

/**
 * 健康度全派生（纯函数）：events＝该会话完整事件日志（时序），
 * transcript＝historyOf 折叠出的转录（调用方传入，本函数不重折），
 * threshold＝服务该会话 loop 实例的压缩阈值（null＝禁用压缩）。
 */
export function deriveContextHealth(input: {
  events: readonly SessionEvent[];
  transcript: readonly UnifiedMessage[];
  threshold: number | null;
  /** U3：转录估算口径（live loop 传能力证据类别；日志派生缺席按保守口径）。 */
  estimateOptions?: EstimateOptions;
}): ContextHealth {
  const { events, transcript, threshold } = input;
  let condensations = 0;
  let lastAssembly: ContextAssemblyRecord | null = null;
  let lastWarning: ContextHealth["lastWarning"] = null;
  let peakHistoryTokens: number | null = null;
  const diet = {
    bypassedCount: 0,
    totalChars: 0,
    previewChars: 0,
    savedTokens: 0,
    retrievedCount: 0,
    retrievedChars: 0,
    deniedCount: 0,
    evictedCount: 0,
  };
  const num = saneNum;
  for (const event of events) {
    const data = event.data as Record<string, unknown> | undefined;
    switch (event.type) {
      case EventTypes.LoopCondensed:
        condensations++;
        break;
      case EventTypes.ToolOutputBypassed:
        diet.bypassedCount++;
        diet.totalChars += num(data?.totalChars);
        diet.previewChars += num(data?.previewChars);
        diet.savedTokens += num(data?.savedTokens);
        diet.evictedCount += num(data?.evicted);
        break;
      case EventTypes.ToolOutputRetrieved:
        if (typeof data?.code === "string" && data.code) {
          diet.deniedCount++;
        } else {
          diet.retrievedCount++;
          diet.retrievedChars += num(data?.returnedChars);
        }
        break;
      case EventTypes.LoopContextAssembly: {
        // loop92: 组装账形状校验后才入 lastAssembly——坏账旧口径
        // 原样透传（sources:"nope"），呈现面 .map 即崩；坏账跳过
        // 保留上一条好账（与 insight 跳坏账同纪律）。
        const rec = data as Partial<ContextAssemblyRecord> | undefined;
        if (
          rec &&
          Array.isArray(rec.sources) &&
          rec.sources.every(
            (src) =>
              !!src &&
              typeof src.id === "string" &&
              isSaneNum(src.chars) &&
              isSaneNum(src.tokens),
          ) &&
          isSaneNum(rec.totalTokens) &&
          isSaneNum(rec.historyTokens) &&
          (rec.threshold === null || rec.threshold === undefined || isSaneNum(rec.threshold))
        ) {
          lastAssembly = {
            ...(rec as ContextAssemblyRecord),
            threshold: rec.threshold ?? null,
          };
        }
        break;
      }
      case EventTypes.LoopContextWarning: {
        const level = data?.level;
        if (
          (level === "warn" || level === "critical") &&
          isSaneNum(data?.ratio) &&
          isSaneNum(data?.historyTokens)
        ) {
          lastWarning = {
            level,
            ratio: data.ratio,
            historyTokens: data.historyTokens,
            time: isSaneNum(event.time) ? event.time : 0,
          };
        }
        break;
      }
      case EventTypes.LoopFinished: {
        const peak = data?.contextPeak as { historyTokens?: unknown } | undefined;
        // loop92: NaN/负/Infinity peak 旧口径入账（JSON 变 null、
        // 负数判 ok）；坏 peak 跳过保留上一轮好峰值。
        if (peak && isSaneNum(peak.historyTokens)) {
          peakHistoryTokens = peak.historyTokens;
        }
        break;
      }
      default:
        break;
    }
  }
  const ratio = peakHistoryTokens === null ? null : contextRatio(peakHistoryTokens, threshold);
  const to = sealedTo(events);
  return {
    level: contextLevel(ratio),
    historyPressure: { historyTokens: peakHistoryTokens, threshold, ratio },
    transcript: {
      messages: transcript.length,
      tokens: estimateMessagesTokens(transcript, input.estimateOptions),
      condensations,
    },
    lastAssembly,
    lastWarning,
    sealed: to !== null,
    sealedToSessionId: to,
    ...(diet.bypassedCount > 0 ? { outputDiet: diet } : {}),
  };
}

/* —— 上下文洞察（P-马08）：组装账逐轮展开为来源构成 —— */

export interface ContextInsightSource extends ContextSourceMeasure {
  /** 占本轮总 token 的份额（0..1）。 */
  share: number;
}

export interface ContextInsightTurn {
  seq: number;
  time: number;
  totalTokens: number;
  historyTokens: number;
  threshold: number | null;
  sources: ContextInsightSource[];
}

export interface ContextInsight {
  turns: ContextInsightTurn[];
  latest: ContextInsightTurn | null;
}

/**
 * 纯日志派生、无引擎依赖：每轮组装账 → 来源构成（tokens 降序＋
 * share）。形状坏的组装账逐条跳过——派生面不因一条坏账整面失败。
 * 缺省保留最近 50 轮。
 */
export function deriveContextInsight(events: readonly SessionEvent[], limit = 50): ContextInsight {
  const turns: ContextInsightTurn[] = [];
  for (const event of events) {
    if (event.type !== EventTypes.LoopContextAssembly) continue;
    const d = event.data as Partial<ContextAssemblyRecord> | undefined;
    // loop92: typeof 校验挡不住 NaN/负数——坏 total/tokens 旧口径
    // 产 NaN share 与负份额；数值一律有限非负才入账。
    if (!d || !Array.isArray(d.sources) || !isSaneNum(d.totalTokens)) continue;
    const total = d.totalTokens;
    const sources = d.sources
      .filter(
        (s): s is ContextSourceMeasure =>
          !!s && typeof s.id === "string" && isSaneNum(s.tokens) && isSaneNum(s.chars),
      )
      .map((s) => ({ ...s, share: total > 0 ? Math.min(1, s.tokens / total) : 0 }))
      .sort((a, b) => b.tokens - a.tokens);
    turns.push({
      seq: isSaneNum(event.seq) ? event.seq : 0,
      time: isSaneNum(event.time) ? event.time : 0,
      totalTokens: total,
      historyTokens: isSaneNum(d.historyTokens) ? d.historyTokens : 0,
      threshold: isSaneNum(d.threshold) ? d.threshold : null,
      sources,
    });
  }
  // loop92: limit=NaN 旧口径 slice(-NaN) 返回全量，50 轮封顶失效。
  const saneLimit = Number.isFinite(limit) ? Math.max(1, mathTrunc(limit)) : 50;
  const capped = turns.slice(-saneLimit);
  return { turns: capped, latest: capped.length ? capped[capped.length - 1]! : null };
}
