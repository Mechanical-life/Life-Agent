// 审批队列呈现面（T-84 工作批八，RK-02 采纳·呈现层；候选核销第四轮）。
// 数据基础已在：批二 C-09 的队列语义（ageMs/remainingMs/效果/爆炸
// 半径，/api/interrupts 已消费同源字段）＋ActionLedger 三态。本文件
// 只做呈现派生与呈现侧操作，不动审批内核、不新建存储：
// - deriveApprovalQueue：由事件日志（protocol/interrupt 与
//   protocol/resume 对位）纯派生当前待批队列，并按
//   (会话, 摘要摘要) 回连批八的预审标注（approval/pre-review）；
// - presentApprovalQueue：分组呈现——挂起项（已过期未落定／等待
//   超阈值）置顶成「待批堆」，其余为「等待中」；组内维持 openedAt
//   升序（C-09 定版：不按爆炸半径插队，防队列饥饿；置顶的是
//   「等得太久」这一组，不是单件提序）；
// - approveSequentially：「一句批」的实现纪律——按呈现序逐票据
//   顺序批准，每件独立走 InterruptHub.resume（种类校验＋落账与
//   单件批准完全同路，FW-02 的摘要绑定在守卫/管线侧照常生效）；
//   不存在整堆一次放行的路径：本函数逐件调用、逐件记结果，某一
//   件的裁决函数返回 undefined 即停（剩余件原样待批）。

import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { ApprovalEffect } from "../tools/types.js";
import { blastRadiusTier, type BlastRadiusTier } from "./audit.js";
import { InterruptError, type InterruptHub } from "./interrupts.js";
import type { ResumeRequest } from "./events.js";
import type { PreReviewAdvice } from "./pre-review.js";
import { persistentGrantExcludedReason } from "./trust.js";
import type { ToolDef } from "../tools/types.js";
import { isRecord as isPlainRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { finiteOr } from "../runtime/value-checks.js"; /* D130 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */

export interface ApprovalQueueEntry {
  interruptId: string;
  sessionId: string;
  openedAt: number;
  deadline: number;
  /** 已等待时长（毫秒，下限 0）。 */
  ageMs: number;
  /** 剩余时长（毫秒，下限 0；overdue 时为 0）。 */
  remainingMs: number;
  /** 截止已过但仍未落定（自解未及处理的残项等）：呈现面须响亮标示。 */
  overdue: boolean;
  tool?: string;
  /** 卡面摘要原文（detail.summary）。 */
  summary?: string;
  /** 摘要的摘要（consent binding 回指）。 */
  summaryDigest?: string;
  effect?: ApprovalEffect;
  blastRadiusTier: BlastRadiusTier;
  /** 批八预审标注的建议（经摘要摘要回连；无标注时缺省）。 */
  preReviewAdvice?: PreReviewAdvice;
  /**
   * 持久授权排除（2026-11-22 网关呈现批接口）：never-auto-class
   * （N-8）类工具的条目带 "N-8"（与 grant 创建 422 的 reason 同码）；
   * 非 N-8 条目不带此字段（缺失即无排除）。语义是「始终允许对它不
   * 落持久、只降级本任务」，不是 grant 全面排除（本任务放行已开）。
   */
  grantExcludedReason?: "N-8";
}

/**
 * 中断配对键与落定序（2026-11-21 修正）：interruptId 只在单个
 * 会话内唯一——hub 计数器随进程重启从待批存量上方续数，已落定
 * 的 id 会被后来的 run 复用。全日志按裸 id 配对会把复用 id 的
 * 新待批件误判为已落定（生产实锤：长寿日志里 int-1 早有多次
 * resume，grant-from-interrupt 因此恒 404、待批队列同理漏件）。
 * 配对一律以 (会话, id) 为键：某次打开是否落定，只看同会话内
 * seq 在其后的 resume 是否存在。
 */
export function interruptPairKey(sessionId: string, interruptId: string): string {
  // 分隔符拼接可碰撞（"a\nb"+"c" 与 "a"+"b\nc" 同键，待批件
  // 误判落定/预审串话）；JSON 二元组键无歧义。
  return JSON.stringify([sessionId, interruptId]);
}

/** 每个 (会话, id) 的最后一次落定事件 seq（无落定者不在表中）。 */
export function lastResumeSeqByInterrupt(log: EventLog): Map<string, number> {
  const map = new Map<string, number>();
  for (const event of log.queryAudit({ type: EventTypes.ProtocolResume })) {
    const data = event.data as { interruptId?: unknown };
    if (!isPlainRecord(data) || typeof data.interruptId !== "string" || !data.interruptId) continue;
    const key = interruptPairKey(event.sessionId, data.interruptId);
    if ((map.get(key) ?? -1) < event.seq) map.set(key, event.seq);
  }
  return map;
}

/** 打开事件是否已被落定（配对口径见 interruptPairKey 注）。 */
export function interruptOpenedResolved(
  lastResumeSeq: ReadonlyMap<string, number>,
  opened: SessionEvent,
  interruptId: string,
): boolean {
  return (lastResumeSeq.get(interruptPairKey(opened.sessionId, interruptId)) ?? -1) > opened.seq;
}

/**
 * 待批队列派生（纯函数）：打开未落定的 approval 中断即待批件；
 * 同一日志＋同一 now 必得同一队列。与实时面（InterruptHub
 * .pending）的关系：日志是事实源，本派生在重启后同样成立。
 */
export function deriveApprovalQueue(
  log: EventLog,
  options: { now?: number; sessionId?: string; toolDefOf?: (tool: string) => ToolDef | undefined } = {},
): ApprovalQueueEntry[] {
  const now = options.now ?? Date.now();
  if (!Number.isFinite(now)) {
    throw newTypeError("deriveApprovalQueue: now must be finite");
  }
  const lastResumeSeq = lastResumeSeqByInterrupt(log);
  // 预审标注回连表：(会话, 摘要摘要) → 最近一次建议（同卡重开时
  // 以最新标注为准——标注是开票前算的，重开即重算）。
  const adviceByCard = new Map<string, PreReviewAdvice>();
  for (const event of log.queryAudit({ type: EventTypes.ApprovalPreReview })) {
    const data = event.data as { summaryDigest?: unknown; advice?: unknown };
    if (!isPlainRecord(data)) continue;
    if (
      typeof data.summaryDigest === "string" &&
      (data.advice === "suggest-allow" || data.advice === "suggest-deny" || data.advice === "none")
    ) {
      adviceByCard.set(interruptPairKey(event.sessionId, data.summaryDigest), data.advice);
    }
  }
  const entries: ApprovalQueueEntry[] = [];
  for (const event of log.queryAudit({ type: EventTypes.ProtocolInterrupt })) {
    const data = event.data as {
      interruptId?: string;
      kind?: string;
      openedAt?: number;
      deadline?: number;
      detail?: {
        tool?: unknown;
        source?: unknown;
        summary?: unknown;
        summaryDigest?: unknown;
        effect?: ApprovalEffect;
      };
    };
    // 坏日志行（data 非对象/id 非字符串）只跳过本行，不许
    // 一行毒化整个审批队列面（原 null data 直接抛错全灭）。
    if (!isPlainRecord(data)) continue;
    if (typeof data.interruptId !== "string" || !data.interruptId || data.kind !== "approval") continue;
    if (interruptOpenedResolved(lastResumeSeq, event, data.interruptId)) continue;
    if (options.sessionId !== undefined && event.sessionId !== options.sessionId) continue;
    const openedAt = finiteOr(data.openedAt, finiteOr(event.time, now));
    const deadline = finiteOr(data.deadline, openedAt);
    const detail = isPlainRecord(data.detail) ? data.detail : {};
    const effect =
      isPlainRecord(detail.effect) && typeof detail.effect.kind === "string"
        ? (detail.effect as ApprovalEffect)
        : undefined;
    const summaryDigest =
      typeof detail.summaryDigest === "string" ? detail.summaryDigest : undefined;
    const advice =
      summaryDigest !== undefined ? adviceByCard.get(interruptPairKey(event.sessionId, summaryDigest)) : undefined;
    entries.push({
      interruptId: data.interruptId,
      sessionId: event.sessionId,
      openedAt,
      deadline,
      ageMs: Math.max(0, now - openedAt),
      remainingMs: Math.max(0, deadline - now),
      overdue: deadline <= now,
      ...(typeof detail.tool === "string" ? { tool: detail.tool } : {}),
      ...(typeof detail.summary === "string" ? { summary: detail.summary } : {}),
      ...(summaryDigest !== undefined ? { summaryDigest } : {}),
      ...(effect !== undefined ? { effect } : {}),
      blastRadiusTier: blastRadiusTier(effect),
      ...(advice !== undefined ? { preReviewAdvice: advice } : {}),
      ...(typeof detail.tool === "string"
        ? (() => {
            const toolDef = options.toolDefOf?.(detail.tool);
            const excluded = persistentGrantExcludedReason({
              key: {
                tool: detail.tool,
                source: typeof detail.source === "string" && detail.source ? detail.source : "builtin",
                effectKind: effect?.kind ?? "other",
              },
              ...(toolDef !== undefined ? { toolDef } : {}),
              ...(effect !== undefined ? { effect } : {}),
            });
            return excluded !== undefined ? { grantExcludedReason: excluded } : {};
          })()
        : {}),
    });
  }
  // 同 (会话,id) 重复打开事件只留首件：hub 内同 id 只可能有
  // 一张票，重复件会让逐票批准第二击必 failed 误报。
  const seenTickets = new Set<string>();
  const deduped = entries.filter((entry) => {
    const key = interruptPairKey(entry.sessionId, entry.interruptId);
    if (seenTickets.has(key)) return false;
    seenTickets.add(key);
    return true;
  });
  deduped.sort((a, b) => a.openedAt - b.openedAt);
  return deduped;
}

export interface ApprovalQueuePresentation {
  /** 挂起堆：过期未落定，或等待已达阈值——置顶呈现。 */
  hanging: ApprovalQueueEntry[];
  /** 等待中：其余待批件。 */
  waiting: ApprovalQueueEntry[];
}

/** 挂起阈值缺省 5 分钟（待定标参数；只影响分组，不影响裁决）。 */
export const DEFAULT_HANGING_AFTER_MS = 300_000;

/**
 * 分组呈现（纯函数）：挂起＝overdue 或 ageMs ≥ hangingAfterMs。
 * 组内维持队列原序（openedAt 升序）——分组只把「等太久的一组」
 * 整体提前，不给任何单件按风险插队的机会。
 */
export function presentApprovalQueue(
  entries: readonly ApprovalQueueEntry[],
  options: { hangingAfterMs?: number } = {},
): ApprovalQueuePresentation {
  const hangingAfterMs = options.hangingAfterMs ?? DEFAULT_HANGING_AFTER_MS;
  if (!Number.isFinite(hangingAfterMs) || hangingAfterMs < 0) {
    throw newTypeError("presentApprovalQueue: hangingAfterMs must be finite and >= 0");
  }
  const hanging: ApprovalQueueEntry[] = [];
  const waiting: ApprovalQueueEntry[] = [];
  for (const entry of entries) {
    if (entry.overdue || !(entry.ageMs < hangingAfterMs)) hanging.push(entry); // ageMs 非有限=挂起显形，不沉底
    else waiting.push(entry);
  }
  return { hanging, waiting };
}

export interface SequentialApprovalItem {
  interruptId: string;
  /** approved/rejected/edited＝已逐件落定；failed＝该件落定失败（如已被他人裁决）。 */
  status: "approved" | "rejected" | "edited" | "failed";
  /** failed 时的错误码（InterruptError.code 或 "error"）。 */
  code?: string;
}

export interface SequentialApprovalResult {
  items: SequentialApprovalItem[];
  /** 裁决函数中途返回 undefined 主动停下（剩余件未触碰）。 */
  stoppedEarly: boolean;
}

/**
 * 逐票据顺序批准（「一句批」的唯一合法实现形态）：按给定队列序，
 * 对每件调用 decide 取得该件自己的 ResumeRequest，再独立经
 * hub.resume 落定——每件一份请求、一份落账、一次摘要绑定校验
 * （在守卫/管线侧），与单件批准没有任何区别。本函数不构造任何
 * 批量裁决、不跳过任何一件的 decide。decide 返回 undefined＝到此
 * 为止（stoppedEarly）；某件 resume 抛 InterruptError（如已被他
 * 人先行裁决）记 failed 并继续下一件——一件的失效不连坐整堆。
 */
export async function approveSequentially(
  hub: InterruptHub,
  queue: readonly ApprovalQueueEntry[],
  decide: (
    entry: ApprovalQueueEntry,
    index: number,
  ) => ResumeRequest | undefined | Promise<ResumeRequest | undefined>,
): Promise<SequentialApprovalResult> {
  if (!hub || typeof hub.resume !== "function" || !Array.isArray(queue) || typeof decide !== "function") {
    throw newTypeError("approveSequentially: hub.resume, queue array and decide function are required");
  }
  const items: SequentialApprovalItem[] = [];
  let stoppedEarly = false;
  for (let index = 0; index < queue.length; index++) {
    const entry = queue[index]!;
    const request = await decide(entry, index);
    if (request === undefined) {
      stoppedEarly = true;
      break;
    }
    try {
      const resolution = hub.resume(entry.interruptId, request);
      items.push({
        interruptId: entry.interruptId,
        status:
          resolution.decision === "approve"
            ? "approved"
            : resolution.decision === "edit"
              ? "edited"
              : "rejected",
      });
    } catch (error) {
      if (error instanceof InterruptError) {
        items.push({ interruptId: entry.interruptId, status: "failed", code: error.code });
        continue;
      }
      throw error;
    }
  }
  return { items, stoppedEarly };
}
