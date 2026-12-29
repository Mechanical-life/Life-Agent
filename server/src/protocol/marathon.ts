// 马拉松模式（T-169 二期，2026-12-02 用户定版；T-234 D4 去伪
// 层，2026-12-09）：同一任务在凭据组的多条凭据上**同时并行赛
// 跑**——用户显式选用才开（run 本体 marathon 标记），缺省仍是
// 一期口径（顺序主次＋故障切换）。终点纪律（D4 起，推演协议设
// 计稿 §五/§九）：赛跑是分身算力形态，多路结果先过去伪再定卦
// ——**先跑完≠对**，不许以完赛名次直接定卦（除非任务只比速度
// 且计划明示，本面无此明示通道）。全部参赛者跑到落定/硬截止/
// 外部取消，再按验证阶梯定胜：V1 确定性逐候选（跑完＋非空＋
// 无伪工具调用）→恰一过者胜；多过者先查共识（独立多路同结论
// ＝V2 交叉复核），无共识走盲裁判（V2/V3，预算 ceiling/轮次
// 闸内），裁判不可用则如实标未定交付最早过 V1 者——绝不冒充
// 已定卦。2026-12-02「达标即停」定版的先达定胜语义自 D4 起被
// 推演定版覆盖（代价如实：全部参赛者烧满、答复等最慢者或硬截
// 止；可选性不变、默认单钥不变）。并行路数受推演预算
// parallelism 硬闸（§6.5：free 1 不可赛跑、plus 2、pro/byok/
// selfhosted 3、ultra/owner 不限封顶 7）。计费纪律（定版）：
// 全部参赛者＋去伪裁判的实际消耗一并计入，完成载荷逐行明示
// ——本模块只负责赛跑编排、去伪纯判定与形状口径，账面合拢与
// 裁判执行在 server.ts 的执行面、载荷派生在 events.ts 的
// marathonUsageFromFinished。
//
// 隔离模型（与 server.ts 执行面配套）：每名参赛者是一个独立
// loop 实例（单条凭据钉链）、跑在自己的影子会话上（事件账物理
// 隔离，绝不与真实会话交错串账）；胜者整轮事件随后按序回灌真
// 实会话账（见 server.ts executeMarathonRun）。本模块不碰事件
// 账，只编排 Promise 与信号。
import { EventTypes, type SessionEvent } from "../kernel/events.js";
import type { LoopRunResult, LoopUsageTotals } from "../kernel/loop/types.js";
import {
  looksLikeTextProtocolAttempt,
  parseTextProtocolCalls,
} from "../kernel/loop/text-protocol.js";
import { parseJsonObjectOutput } from "../access/json-output.js";
import { zeroUsageTotals } from "../runtime/value-checks.js"; /* D169 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { promiseRace } from "../runtime/promise-race.js"; /* D222 */
import { promiseResolve } from "../runtime/promise-resolve.js"; /* D223 */
import { promiseReject } from "../runtime/promise-reject.js"; /* D224 */
import { promiseAllSettled } from "../runtime/promise-all-settled.js"; /* D226 */
import { newAbortController } from "../runtime/abort-controller.js"; /* D247 */
import { clearTimeoutValue } from "../runtime/clear-timeout-value.js"; /* D251 */
import { setTimeoutValue } from "../runtime/set-timeout-value.js"; /* D254 */
import { newPromise } from "../runtime/new-promise.js"; /* D259 */
import { newArray } from "../runtime/new-array.js"; /* D266 */

/** 契约错误码：marathon 标记形状/取值非法时 run 受理面以此回绝。 */
export const MARATHON_INVALID = "marathon-invalid";
/** 契约错误码：marathon 已开启但无可赛跑的凭据组（单条/无凭据）时以此回绝——如实报不可用，不假装在跑。 */
export const MARATHON_UNAVAILABLE = "marathon-unavailable";

/** 并行上限（定版安全界：凭据组站点封顶 7 条，框架侧同顶）。 */
export const MARATHON_MAX_RACERS = 7;
/** 缺省总时长硬截止（10 分钟）：到点未出胜者即交最好一版/回落。 */
export const MARATHON_DEFAULT_MAX_MS = 600_000;
/** 请求可覆盖的硬截止下限/上限（防 0 时长假赛跑与无界长跑）。 */
export const MARATHON_MIN_MAX_MS = 1_000;
export const MARATHON_MAX_MS_CAP = 1_800_000;
/**
 * 掐断后等参赛者落定的宽限：被 abort 的 loop 在最近步/工具边界
 * 收口，在飞的那次模型调用先跑完才落定——宽限覆盖常规调用时
 * 长；宽限内未落定者由执行面从其影子账恢复用量（见 server.ts），
 * 绝不因等它而拖住整场（到点必有答复是红线）。
 */
export const MARATHON_SETTLE_GRACE_MS = 15_000;

/** 影子会话 id 标记段：真实会话 id 绝不含此段（列表面据此过滤）。 */
export const MARATHON_SHADOW_MARKER = "--bwmarathon-";

export interface MarathonOptions {
  /** 总时长硬截止（毫秒）。 */
  maxMs: number;
}

export type MarathonVerdict =
  | { ok: true; options: MarathonOptions }
  | { ok: false; code: typeof MARATHON_INVALID; issues: string[] };

/**
 * 校验 run 本体的 marathon 原始值。只认两种合法形状：`true`
 * （全缺省）与只带 `maxMs` 的对象（有限数、在 [MIN, CAP] 内）。
 * 其余一律响亮拒绝（与 budget/tools 的受理纪律同例）：静默忽略
 * 会让调用方以为赛跑已开、实际单跑——钱面机制不许有这种假象。
 * `false` 不作「关」收：缺省即关，显式 false 多半是调用方拼错，
 * 按非法回绝让其当场发现。
 */
export function validateMarathon(raw: unknown): MarathonVerdict {
  if (raw === true) return { ok: true, options: { maxMs: MARATHON_DEFAULT_MAX_MS } };
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      ok: false,
      code: MARATHON_INVALID,
      issues: ["marathon must be true or an object with maxMs"],
    };
  }
  const record = raw as Record<string, unknown>;
  const issues: string[] = [];
  for (const key of Object.keys(record)) {
    if (key !== "maxMs") issues.push(`marathon.${key} is not a recognized option`);
  }
  let maxMs = MARATHON_DEFAULT_MAX_MS;
  if (record.maxMs !== undefined) {
    if (
      typeof record.maxMs !== "number" ||
      !Number.isFinite(record.maxMs) ||
      record.maxMs < MARATHON_MIN_MAX_MS ||
      record.maxMs > MARATHON_MAX_MS_CAP
    ) {
      issues.push(
        `marathon.maxMs must be a finite number between ${MARATHON_MIN_MAX_MS} and ${MARATHON_MAX_MS_CAP}`,
      );
    } else {
      maxMs = Math.floor(record.maxMs);
    }
  }
  if (issues.length > 0) return { ok: false, code: MARATHON_INVALID, issues };
  return { ok: true, options: { maxMs } };
}

/** 影子会话 id：<真实会话>--bwmarathon-<场次>-<序号>（场次＝服务端 runId 数字段，进程内单调）。 */
export function marathonShadowSessionId(sessionId: string, raceTag: string, index: number): string {
  return `${sessionId}${MARATHON_SHADOW_MARKER}${raceTag}-${index}`;
}

/** 是否为马拉松影子会话（会话列表面过滤用：影子会话是内部审计账，不进用户会话清单）。 */
export function isMarathonShadowSessionId(sessionId: string): boolean {
  return sessionId.includes(MARATHON_SHADOW_MARKER);
}

/** 参赛者结局（完成载荷口径，站点据此记健康/计价，见 events.ts 派生白名单）。 */
export type MarathonRacerOutcome =
  /** 定胜者：其答复即本 run 的答复。 */
  | "winner"
  /** 同场跑完但未被选用（胜者先定胜后它才落定）：非失败、不记健康失败。 */
  | "superseded"
  /** 被掐断（胜者定胜/硬截止/整场取消）：非失败、不记健康失败；已耗照计。 */
  | "aborted"
  /** 真失败（报错/撞顶/停滞/被拒）：照常记健康。 */
  | "failed"
  /** 硬截止交卷：未跑完，但其已产出的最完整一版被选作本 run 答复。 */
  | "cutoff"
  /** 全员未达二档后回落一期顺序跑的那一程（非参赛者，单列一行保账目守恒）。 */
  | "fallback"
  /** 去伪裁判那一程（T-234 D4，非参赛者）：entryId 为裁判所用凭据的组内位置标签，单列一行保账目守恒；站点只记用量不记健康。 */
  | "verification";

export const MARATHON_RACER_OUTCOMES: ReadonlySet<string> = new Set([
  "winner",
  "superseded",
  "aborted",
  "failed",
  "cutoff",
  "fallback",
  "verification",
]);

/** 去伪定卦法（T-234 D4）：胜者是怎么定的，如实标注不冒充。 */
export type MarathonVerificationMethod =
  /** 恰一名候选过 V1 确定性验证，其余皆不合格/失败。 */
  | "single-verified"
  /** 多名候选独立得出同结论（survivors 签名或正文归一一致），组内最早落定者胜（V2 交叉复核）。 */
  | "consensus"
  /** 无共识，盲裁判（匿名候选、判据明示）在预算闸内定胜。 */
  | "judge"
  /** 多名过 V1 但裁判不可用（ceiling V1/轮次闸/裁判失败）：交付最早过 V1 者，处置如实标未定。 */
  | "unsettled"
  /** 硬截止交卷：未跑完的最好一版，未经验证。 */
  | "cutoff-unverified"
  /** 无候选可验（全员失败/全被 V1 淘汰后回落/整场取消）。 */
  | "none";

/** 去伪处置：定卦已定 / 如实未定 / 无可定。 */
export type MarathonVerificationDisposition = "settled" | "unsettled" | "none";

/** 一名候选被 V1 淘汰的原因（词表封闭，站点/审计按此读）。 */
export type MarathonRejectionReason = "pseudo-tool-call";

/**
 * 去伪层结论（内部块形状，载荷经 events.ts 白名单派生同形出
 * 面）：验证档、定卦法、处置、过验候选与被淘汰者（含原因）、
 * 裁判所用凭据位置、并行硬闸封顶数。去伪消耗不单列数值——裁
 * 判用量走 racers 里的 verification 行（守恒不变式：顶层总量
 * ＝全部行之和，含裁判行）。
 */
export interface MarathonVerification {
  /** 本场实际用到的最高验证档（V1/V2/V3；none 法时为 V1——只做过确定性筛）。 */
  tier: "V1" | "V2" | "V3";
  method: MarathonVerificationMethod;
  disposition: MarathonVerificationDisposition;
  /** 过 V1 的候选位置标签（落定序）。 */
  candidateEntryIds: string[];
  /** 被 V1 淘汰的候选（位置标签＋原因）。 */
  rejected: { entryId: string; reason: MarathonRejectionReason }[];
  /** 裁判所用凭据的组内位置标签（method=judge 或裁判跑过但失败时有）。 */
  judgeEntryId?: string;
  /** 推演预算 parallelism 硬闸实际封顶的参赛数（闸未生效/不限时缺省）。 */
  parallelismCap?: number;
}

/** 一名参赛者（或回落程）在完成载荷里的账面行（内部块形状，载荷经 events.ts 白名单派生同形出面）。 */
export interface MarathonRacerLine {
  /** 组内位置标签（与 F1 servedEntryId 同词表：primary / site-N）；回落程恒 "phase1-fallback"。 */
  entryId: string;
  /** 该行实际跑的模型名（计价按此，不按组首）。 */
  model: string;
  outcome: MarathonRacerOutcome;
  usage: LoopUsageTotals;
  /** 用量非来自 loop 终局账、而是执行面自其影子账 gateway/usage 事件恢复时置真（内部标记，不出载荷）。 */
  usageRecovered?: boolean;
}

/** 完成载荷里的马拉松总块（内部块形状；载荷形状见 events.ts MarathonUsageView）。 */
export interface MarathonBlock {
  /** 胜者（含硬截止交卷者）的组内位置标签；回落程定胜时为回落程实际 served 的位置标签（可缺省）。 */
  winnerEntryId?: string;
  /** 是否触发过总时长硬截止（触发后交的最好一版/回落，如实标注）。 */
  hardCutoff: boolean;
  /** 是否回落一期顺序跑定终局。 */
  fellBack: boolean;
  racers: MarathonRacerLine[];
  /** 去伪层结论（T-234 D4 起恒有；旧账块缺省，派生面如实缺省不编造）。 */
  verification?: MarathonVerification;
}

export function emptyUsageTotals(): LoopUsageTotals {
  return zeroUsageTotals(); /* D169 */
}

/** 用量逐字段求和（账目守恒的基本运算：完成载荷总 usage 恒等于各行之和）。 */
export function sumUsageTotals(lines: readonly { usage: LoopUsageTotals }[]): LoopUsageTotals {
  const total = emptyUsageTotals();
  for (const line of lines) {
    total.modelCalls += line.usage.modelCalls;
    total.inputTokens += line.usage.inputTokens;
    total.outputTokens += line.usage.outputTokens;
    total.cachedInputTokens += line.usage.cachedInputTokens;
    total.cacheWriteInputTokens += line.usage.cacheWriteInputTokens;
    total.costUsd += line.usage.costUsd;
    total.videoParseCount += line.usage.videoParseCount;
  }
  return total;
}

/** 二档判定（定版终点线）：跑完且有非空收尾文本＝可用完整答复。 */
export function isMarathonWinningResult(result: LoopRunResult | undefined): boolean {
  return (
    result !== undefined &&
    result.status === "completed" &&
    typeof result.finalText === "string" &&
    result.finalText.trim().length > 0
  );
}

export interface MarathonRaceOutcome {
  /** 最早落定的二档参赛者下标（仅信息位：D4 起定胜由去伪层判，先落定不等于胜）；无二档缺省。 */
  winnerIndex?: number;
  /** 总时长硬截止是否触发过。 */
  hardCutoff: boolean;
  /** 整场被外部（用户取消）中止。 */
  parentAborted: boolean;
  /** 逐参赛者终局（宽限内未落定者为 undefined，用量由执行面恢复）。 */
  results: (LoopRunResult | undefined)[];
  /** 逐参赛者是否已落定（含宽限截止时点）。 */
  settled: boolean[];
  /** 落定顺序（参赛者下标，先落定者在前）：执行面在硬截止后多名完成者中按此选最早者。 */
  settleOrder: number[];
}

/**
 * 赛跑编排（纯 Promise/信号层，不碰 loop 与事件账）：全部参赛
 * 者同时起跑并跑到落定——D4 起首个二档落定**不掐断其余**（先
 * 跑完≠对，去伪层要看全部候选）；总时长到点→掐断全部→宽限后
 * 返回（hardCutoff）；外部信号中止→掐断全部→宽限后返回
 * （parentAborted）；全员落定→立即返回（不等截止）。参赛者
 * start 抛错按真失败收（result undefined、settled true——执行
 * 面据影子账恢复其用量，无账则零）。
 */
export async function runMarathonRace(args: {
  racers: readonly { start: (signal: AbortSignal) => Promise<LoopRunResult> }[];
  maxMs: number;
  graceMs?: number;
  parentSignal?: AbortSignal;
}): Promise<MarathonRaceOutcome> {
  const graceMs = args.graceMs ?? MARATHON_SETTLE_GRACE_MS;
  const count = args.racers.length;
  if (count === 0) {
    return {
      hardCutoff: false,
      parentAborted: args.parentSignal?.aborted ?? false,
      results: [],
      settled: [],
      settleOrder: [],
    };
  }
  const controllers = args.racers.map(() => newAbortController());
  const results: (LoopRunResult | undefined)[] = newArray(count).fill(undefined);
  const settled: boolean[] = newArray(count).fill(false);
  let winnerIndex: number | undefined;
  let hardCutoff = false;
  let parentAborted = false;
  let phase: "racing" | "settling" = "racing";
  let resolvePhase: (() => void) | undefined;
  const phaseDone = newPromise<void>((resolve) => {
    resolvePhase = resolve;
  });
  const finishPhase = (): void => {
    if (phase === "racing") {
      phase = "settling";
      resolvePhase?.();
    }
  };
  const abortAll = (): void => {
    for (const controller of controllers) {
      if (!controller.signal.aborted) controller.abort();
    }
  };
  let settledCount = 0;
  const onParentAbort = (): void => {
    // 全员已落定后才到的取消不改判整场：赛跑已干净收场，去伪
    // 层照常定卦（双家复核采纳：取消与收场竞态不许把已完成
    // 的场次打回未验证的先到者胜）。宽限期（截止后未全落定）
    // 的取消仍是整场取消。
    if (phase === "settling" && settledCount >= count) return;
    parentAborted = true;
    abortAll();
    finishPhase();
  };
  if (args.parentSignal) {
    if (args.parentSignal.aborted) onParentAbort();
    else args.parentSignal.addEventListener("abort", onParentAbort, { once: true });
  }
  const deadline = setTimeoutValue(() => {
    hardCutoff = true;
    abortAll();
    finishPhase();
  }, args.maxMs);
  deadline.unref?.();

  const settleOrder: number[] = [];
  const runs = args.racers.map((racer, index) => {
    let promise: Promise<LoopRunResult>;
    try {
      promise = promiseResolve(racer.start(controllers[index]!.signal));
    } catch (error) {
      promise = promiseReject(error instanceof Error ? error : new Error(String(error)));
    }
    return promise
      .then(
        (result) => {
          results[index] = result;
        },
        () => {
          results[index] = undefined;
        },
      )
      .finally(() => {
        settled[index] = true;
        settleOrder.push(index);
        settledCount++;
        // D4：二档落定只记最早者（信息位），不掐断其余——去伪
        // 层须看全部候选，先跑完不等于对。
        if (winnerIndex === undefined && isMarathonWinningResult(results[index])) {
          winnerIndex = index;
        }
        if (phase === "racing" && settledCount >= count) {
          finishPhase();
        }
      });
  });

  await phaseDone;
  clearTimeoutValue(deadline);
  // 宽限：等被掐断者落定（其终局账是用量真源）；宽限到点未落
  // 定者不再等——红线是整场不许被单个参赛者拖住。
  if (settledCount < count) {
    let graceTimer: ReturnType<typeof setTimeout> | undefined;
    await promiseRace([
      promiseAllSettled(runs),
      newPromise<void>((resolve) => {
        graceTimer = setTimeoutValue(resolve, graceMs);
        graceTimer.unref?.();
      }),
    ]);
    if (graceTimer) clearTimeoutValue(graceTimer);
  }
  if (args.parentSignal) args.parentSignal.removeEventListener("abort", onParentAbort);
  return {
    ...(winnerIndex !== undefined ? { winnerIndex } : {}),
    hardCutoff,
    parentAborted,
    results,
    settled,
    settleOrder,
  };
}

/**
 * 硬截止交卷的取材（纯函数）：一段事件里最后一则带正文的助手
 * 消息文本——优先无工具调用的纯答复消息，其次任意带正文的助
 * 手消息（步间 preamble 也算「已产出的最好一版」）。无则
 * undefined（执行面据此转回落，不编造答复）。
 */
export function lastAssistantText(events: readonly SessionEvent[]): string | undefined {
  let plain: string | undefined;
  let any: string | undefined;
  for (const event of events) {
    if (event.type !== EventTypes.LoopMessage) continue;
    const data = event.data as { role?: unknown; content?: unknown; toolCalls?: unknown };
    if (data.role !== "assistant" || typeof data.content !== "string") continue;
    if (!data.content.trim()) continue;
    any = data.content;
    if (!Array.isArray(data.toolCalls) || data.toolCalls.length === 0) plain = data.content;
  }
  return plain ?? any;
}

// —— 去伪层纯判定（T-234 D4）：候选先过 V1 确定性筛，再按
// 共识/裁判/未定分流。裁判的执行（真 run）在 server.ts 执行
// 面；本节只判「要不要裁判、谁已定胜」，纯函数可单测钉死。

/** 一名进入去伪层的候选（二档：completed＋非空正文，执行面已筛）。 */
export interface MarathonCandidate {
  /** 参赛者下标（执行面 racers 数组位）。 */
  index: number;
  /** 组内位置标签（primary/site-N）。 */
  entryId: string;
  /** 收尾正文（finalText）。 */
  text: string;
  /** 落定名次（0＝最早落定，执行面按 settleOrder 填）。 */
  settleRank: number;
  /**
   * 该路最后一条 accepted 推演记录的 survivors 标签签名（归一
   * 排序后拼接，执行面自影子账读）；无记录/无 survivors 缺省。
   * 共识判据之一：独立多路同签名＝同结论。
   */
  survivorsSignature?: string;
  /** 该路最后一条 accepted 记录 decider=unsettled（模型自报未定）：可胜但处置如实标未定。 */
  unsettledRecord?: boolean;
}

export type MarathonSelectionVerdict =
  | {
      kind: "winner";
      index: number;
      method: "single-verified" | "consensus" | "unsettled";
      tier: "V1" | "V2";
      disposition: "settled" | "unsettled";
      candidateIndexes: number[];
      rejected: { index: number; entryId: string; reason: MarathonRejectionReason }[];
    }
  | {
      kind: "judge";
      candidateIndexes: number[];
      rejected: { index: number; entryId: string; reason: MarathonRejectionReason }[];
    }
  | {
      kind: "none";
      candidateIndexes: number[];
      rejected: { index: number; entryId: string; reason: MarathonRejectionReason }[];
    };

/**
 * V1 确定性筛：正文主体是伪工具调用（定版 tool_call fence /
 * XML 形 / DSML 方言 / 裸调用 JSON）即淘汰——那不是答复，是模
 * 型把调用写成了正文（U2/U6 实锤形态）。判据走
 * parseTextProtocolCalls 空工具表：显式调用块无论正文多长都检
 * 出（kind!=="none"），长答复里嵌示例块讨论格式者……同样检
 * 出——马拉松答复里出现调用块形状即不可信，宁可淘汰走裁判/
 * 回落，不把伪调用当答复交付（fail-closed）。无推演记录不淘
 * 汰：record 合规是概率性的（D2 明示），无记录只影响共识判
 * 据可用性，不作合格门。
 */
export function marathonCandidateRejection(
  text: string,
): MarathonRejectionReason | undefined {
  // 显式块（fence/XML/DSML）空工具表即检出；裸 JSON 调用形靠
  // 形态检测补（正文主体为调用块时）。长文深处嵌裸 JSON 一行
  // 不在此列——那更像引用示例，裁判/共识层再判。
  const parsed = parseTextProtocolCalls(text, new Set());
  if (parsed.kind !== "none") return "pseudo-tool-call";
  return looksLikeTextProtocolAttempt(text) ? "pseudo-tool-call" : undefined;
}

/** 正文归一（共识判据）：去首尾、折叠空白、小写。 */
export function normalizeMarathonText(text: string): string {
  return collapseWhitespace(text.trim()) /* D192 */.toLowerCase();
}

/**
 * 去伪分流（纯判定）：
 * 1) V1 筛后 0 名 → none（执行面走回落/截止交卷）；
 * 2) 恰 1 名 → single-verified 定胜（V1）；
 * 3) ≥2 名先查共识：survivors 签名组或正文归一组，最大组
 *    ≥2 且唯一最大 → 组内最早落定者胜（consensus，V2）；
 *    两组并列最大不算共识（分歧未消）；
 * 4) 无共识：预算 ceiling=V1 或 rounds=1（裁判是第二轮）→
 *    unsettled 交付最早过 V1 者（处置未定、如实标注）；否则
 *    judge（执行面跑盲裁判，档位按 ceiling V2/V3）。
 * 胜者带 unsettledRecord 时处置降为 unsettled（模型自报未定，
 * 不许替它冒充定卦），定卦法不变。
 */
export function selectMarathonWinner(
  candidates: readonly MarathonCandidate[],
  budget: { verificationCeiling: "V1" | "V2" | "V3" | null; rounds: number | null },
): MarathonSelectionVerdict {
  const rejected: { index: number; entryId: string; reason: MarathonRejectionReason }[] = [];
  const verified: MarathonCandidate[] = [];
  for (const candidate of candidates) {
    const reason = marathonCandidateRejection(candidate.text);
    if (reason) rejected.push({ index: candidate.index, entryId: candidate.entryId, reason });
    else verified.push(candidate);
  }
  const bySettle = [...verified].sort((a, b) => a.settleRank - b.settleRank);
  const candidateIndexes = bySettle.map((c) => c.index);
  if (bySettle.length === 0) return { kind: "none", candidateIndexes, rejected };
  const dispositionOf = (winner: MarathonCandidate): "settled" | "unsettled" =>
    winner.unsettledRecord ? "unsettled" : "settled";
  if (bySettle.length === 1) {
    const winner = bySettle[0]!;
    return {
      kind: "winner",
      index: winner.index,
      method: "single-verified",
      tier: "V1",
      disposition: dispositionOf(winner),
      candidateIndexes,
      rejected,
    };
  }
  // 共识：两类签名各自成组，取全体最大组。
  const groups = new Map<string, MarathonCandidate[]>();
  const addToGroup = (key: string, candidate: MarathonCandidate): void => {
    const group = groups.get(key);
    if (group) group.push(candidate);
    else groups.set(key, [candidate]);
  };
  for (const candidate of bySettle) {
    if (candidate.survivorsSignature) {
      addToGroup(`survivors:${candidate.survivorsSignature}`, candidate);
    }
    addToGroup(`text:${normalizeMarathonText(candidate.text)}`, candidate);
  }
  let bestGroup: MarathonCandidate[] | undefined;
  let tied = false;
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    if (!bestGroup || group.length > bestGroup.length) {
      bestGroup = group;
      tied = false;
    } else if (group.length === bestGroup.length) {
      // 同一批人可能同时命中 survivors 组与 text 组（成员集相
      // 同不算并列分歧）；成员集不同才算两组并列。
      const sameMembers =
        group.length === bestGroup.length &&
        group.every((c) => bestGroup!.some((b) => b.index === c.index));
      if (!sameMembers) tied = true;
    }
  }
  if (bestGroup && !tied) {
    const winner = [...bestGroup].sort((a, b) => a.settleRank - b.settleRank)[0]!;
    return {
      kind: "winner",
      index: winner.index,
      method: "consensus",
      tier: "V2",
      disposition: dispositionOf(winner),
      candidateIndexes,
      rejected,
    };
  }
  if (
    budget.verificationCeiling === "V1" ||
    (budget.rounds !== null && budget.rounds < 2)
  ) {
    const winner = bySettle[0]!;
    return {
      kind: "winner",
      index: winner.index,
      method: "unsettled",
      tier: "V1",
      disposition: "unsettled",
      candidateIndexes,
      rejected,
    };
  }
  return { kind: "judge", candidateIndexes, rejected };
}

/** 裁判候选正文截断上限（字符）：防超长候选把裁判上下文撑爆；截断在提示里明示。 */
export const MARATHON_JUDGE_CANDIDATE_MAX_CHARS = 6_000;

/**
 * 盲裁判任务文本（纯函数）：候选匿名编号（不露模型/凭据/落定
 * 名次——名次与身份都不是对错证据），判据明示正确性/完整性/
 * 有据性，输出只认一个 JSON 对象。裁判不许自答任务本身，只在
 * 候选间定胜（关键定卦不许单模型自评自决的另一面：裁判判的
 * 是别人已产出的候选，结论与判据留痕入账）。
 */
export function buildMarathonJudgeTask(
  task: string,
  candidates: readonly { text: string }[],
): string {
  const parts: string[] = [
    "You are the blind judge for a parallel race: several independent attempts answered the same task. Pick the single best candidate. Judge only correctness, completeness, and whether claims are supported — not length, style, or confidence. Do not answer the task yourself.",
    "",
    "## Task",
    task,
    "",
    "## Candidates",
  ];
  candidates.forEach((candidate, i) => {
    const truncated = candidate.text.length > MARATHON_JUDGE_CANDIDATE_MAX_CHARS;
    const text = truncated
      ? `${candidate.text.slice(0, MARATHON_JUDGE_CANDIDATE_MAX_CHARS)}\n[truncated]`
      : candidate.text;
    parts.push("", `### Candidate ${i + 1}`, text);
  });
  parts.push(
    "",
    `Reply with exactly one JSON object and nothing else: {"winner": <candidate number 1-${candidates.length}>, "reason": "<one short sentence>"}`,
  );
  return parts.join("\n");
}

/**
 * 裁判裁决解析（纯函数，fail-closed）：只认 JSON 对象里 1..N
 * 的整数 winner；解析不出/越界回 undefined（执行面据此走未定
 * 处置，绝不猜）。
 */
export function parseMarathonJudgeVerdict(
  text: string,
  candidateCount: number,
): { winnerOffset: number; reason?: string } | undefined {
  const parsed = parseJsonObjectOutput(text);
  if (!parsed.ok) return undefined;
  const winner = parsed.value.winner;
  if (
    typeof winner !== "number" ||
    !Number.isInteger(winner) ||
    winner < 1 ||
    winner > candidateCount
  ) {
    return undefined;
  }
  const reason =
    typeof parsed.value.reason === "string" && parsed.value.reason.trim()
      ? parsed.value.reason.trim().slice(0, 500)
      : undefined;
  return { winnerOffset: winner - 1, ...(reason ? { reason } : {}) };
}
