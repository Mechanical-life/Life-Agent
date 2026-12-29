// 统一待批堆派生（T-84 第二波批七，W2-07；设计正本
// goals/agent/hidden_files/t84-wave2-batch7-pending-stack-design-2026-11-18.md §二/§三）。
// 「等人拍板」的项此前散在四处：审批中断（InterruptHub）、计划
// 卡表（server 进程内）、报价门（refused 的 run）、其余中断类。
// 本模块把它们汇成一张跨会话统一清单——纯派生、无存储、无裁决
// 状态：每项只带一个 decide 路由描述指向既有通道（resume 端点/
// 计划端点/带预留重提），裁决永远在原通道落账，本堆不做第二套
// 审批状态。与批八 queue.ts 的分工：queue 是治理台的 approval
// 类预审面，本堆是任务区的全量待办面；同源（事件日志）派生。
// W2-19 晨间简报的「待批堆」素材直接消费本派生（调用方自取其
// 时点快照），不许另派生一份。
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { planMaxVerifyTier, type PlanCard } from "../kernel/loop/plan.js";
import type { ApprovalEffect } from "../tools/types.js";
import { blastRadiusTier, type BlastRadiusTier } from "./audit.js";
import type { InterruptKind } from "./events.js";
import type { PreReviewAdvice } from "./pre-review.js";
import { persistentGrantExcludedReason } from "./trust.js";
import type { ToolDef } from "../tools/types.js";
import {
  interruptOpenedResolved,
  lastResumeSeqByInterrupt,
} from "./queue.js";

export type PendingCategory =
  | "tool-approval"
  | "scope-approval"
  | "plan-card"
  | "budget-quote"
  | "confirm"
  | "choice";

/** 裁决路由描述：只指向既有通道，本堆不持有裁决状态。 */
export type PendingDecideRoute =
  | { kind: "interrupt"; interruptId: string }
  | { kind: "plan"; planId: string }
  | { kind: "budget-quote" };

export interface PendingStackItem {
  /** 稳定 id：int:<interruptId> | plan:<planId> | quote:<sessionId>。 */
  id: string;
  category: PendingCategory;
  sessionId: string;
  openedAt: number;
  ageMs: number;
  /** 中断类才有：自动落定截止（epoch 毫秒）与派生剩余/过期。 */
  deadline?: number;
  remainingMs?: number;
  overdue?: boolean;
  kind?: InterruptKind;
  interruptId?: string;
  planId?: string;
  tool?: string;
  summary?: string;
  summaryDigest?: string;
  /** 审批类经 blastRadiusTier 派生（无 effect 恒 low，C-09 口径）；非审批类 "none"。 */
  blastRadiusTier: BlastRadiusTier | "none";
  estimate?: { expectedUsd: number; lowUsd: number; highUsd: number };
  /**
   * 计划卡推演两栏紧凑形（T-234 D3）：判形＋来源＋最高验证档＋
   * 步数构成，TG/自托管队列面呈现同源；旧卡无 deduction 块时
   * 整体缺省（不编造判形）。shapeReason 自由文本不出本面。
   */
  deduction?: {
    shape: string;
    shapeSource: "reported" | "derived";
    maxVerifyTier: string;
    /** 最高档的来源：任一步以 reported 达到最高档即 reported，
     * 否则 derived——呈现面据此标注，不混报（双家复核采纳）。 */
    maxVerifyTierSource: "reported" | "derived";
    stepCount: number;
    effectSteps: number;
  };
  preReviewAdvice?: PreReviewAdvice;
  /** loopcont40: choice cards carry their question(s)/options so
      API-only clients can render/review without replaying events. */
  choice?: {
    question?: string;
    options?: { id: string; label: string; description?: string }[];
    questions?: {
      id: string; question: string; kind: string; allowOther?: boolean;
      minSelect?: number; maxSelect?: number;
      options: { id: string; label: string; description?: string }[];
    }[];
  };
  /**
   * 持久授权排除（2026-11-22 网关呈现批接口，与 queue 条目同义）：
   * never-auto-class（N-8）类工具条目带 "N-8"；非 N-8 不带。语义是
   * 「始终允许不落持久、只降级本任务」，不是 grant 全面排除。
   */
  grantExcludedReason?: "N-8";
  decide: PendingDecideRoute;
  /**
   * 是否可进 decide-sequence 及其可批量裁决集：审批类恒可进，
   * 其中 high 档只有 reject（批量批准对高风险结构性关闭）；
   * 计划卡只有 reject（批准＝启动 run，非票据裁决）；报价、
   * confirm 与 choice 类恒不可批量（choice 的答案是具体选项、
   * 不是裁决集成员）。
   */
  batchable: boolean;
  batchDecisions?: readonly ("approve" | "reject")[];
}

export interface PendingStackSources {
  log: EventLog;
  /** server 计划卡表快照（调用方在请求时点取；仅 proposed 入堆）。 */
  plans: readonly PlanCard[];
  /** 工具定义口（N-8 分类的声明侧细化；缺省只按 key/effect 判定，与 faces 落账同函数）。 */
  toolDefOf?: (tool: string) => ToolDef | undefined;
}

const PLAN_SUMMARY_LIMIT = 120;


/* loopcont40: sanitized choice detail (caps mirror choice.ts). */
function choiceDetail40(detail: Record<string, unknown>): NonNullable<PendingStackItem["choice"]> {
  const str = (v: unknown, cap: number) => typeof v === "string" ? v.slice(0, cap) : undefined;
  const optionsOf = (raw: unknown) => Array.isArray(raw)
    ? raw.slice(0, 8).flatMap((o) => {
        if (!o || typeof o !== "object") return [];
        const r = o as Record<string, unknown>;
        const id = str(r.id, 40), label = str(r.label, 100);
        if (!id || !label) return [];
        const description = str(r.description, 300);
        return [{ id, label, ...(description ? { description } : {}) }];
      })
    : [];
  const questions = Array.isArray(detail.questions)
    ? detail.questions.slice(0, 4).flatMap((q) => {
        if (!q || typeof q !== "object") return [];
        const r = q as Record<string, unknown>;
        const id = str(r.id, 40), question = str(r.question, 2000);
        if (!id || !question) return [];
        return [{
          id, question,
          kind: ["single", "multi", "free"].includes(String(r.kind)) ? String(r.kind) : "single",
          ...(typeof r.allowOther === "boolean" ? { allowOther: r.allowOther } : {}),
          ...(typeof r.minSelect === "number" ? { minSelect: r.minSelect } : {}),
          ...(typeof r.maxSelect === "number" ? { maxSelect: r.maxSelect } : {}),
          options: optionsOf(r.options),
        }];
      })
    : [];
  const question = str(detail.question, 2000);
  const options = optionsOf(detail.options);
  return {
    ...(question ? { question } : {}),
    ...(options.length ? { options } : {}),
    ...(questions.length ? { questions } : {}),
  };
}

function interruptItem(
  event: { sessionId: string },
  data: {
    interruptId: string;
    kind: InterruptKind;
    openedAt: number;
    deadline: number;
    detail: Record<string, unknown>;
  },
  advice: PreReviewAdvice | undefined,
  now: number,
  toolDefOf?: (tool: string) => ToolDef | undefined,
): PendingStackItem {
  const detail = data.detail;
  const pipelineCallId =
    typeof detail.pipelineCallId === "string" ? detail.pipelineCallId : undefined;
  const isScope = pipelineCallId !== undefined && pipelineCallId.startsWith("scope:");
  // choice 自立一类（2026-11-22 选项按钮化批）：它在对话流内由呈现
  // 面（TG 按钮/网页选项条）直接承接，不进审批卡与批量裁决——归
  // confirm 类会让轮询面误推确认卡、且 decide-sequence 形状不符。
  const category: PendingCategory =
    data.kind === "approval"
      ? isScope
        ? "scope-approval"
        : "tool-approval"
      : data.kind === "choice"
        ? "choice"
        : "confirm";
  const effect = detail.effect as ApprovalEffect | undefined;
  // 风险档只对审批类有意义；confirm 类恒 "none"（不冒充低风险）。
  const tier = data.kind === "approval" ? blastRadiusTier(effect) : ("none" as const);
  const summaryDigest =
    typeof detail.summaryDigest === "string" ? detail.summaryDigest : undefined;
  return {
    id: `int:${data.interruptId}`,
    category,
    sessionId: event.sessionId,
    openedAt: data.openedAt,
    ageMs: Math.max(0, now - data.openedAt),
    deadline: data.deadline,
    remainingMs: Math.max(0, data.deadline - now),
    overdue: data.deadline <= now,
    kind: data.kind,
    interruptId: data.interruptId,
    ...(typeof detail.tool === "string" ? { tool: detail.tool } : {}),
    ...(typeof detail.summary === "string" ? { summary: detail.summary } : {}),
    ...(data.kind === "choice" ? { choice: choiceDetail40(detail) } : {}),
    ...(summaryDigest !== undefined ? { summaryDigest } : {}),
    blastRadiusTier: tier,
    ...(advice !== undefined ? { preReviewAdvice: advice } : {}),
    ...(category === "tool-approval" && typeof detail.tool === "string"
      ? (() => {
          const toolDef = toolDefOf?.(detail.tool as string);
          const excluded = persistentGrantExcludedReason({
            key: {
              tool: detail.tool as string,
              source: typeof detail.source === "string" && detail.source ? detail.source : "builtin",
              effectKind: effect?.kind ?? "other",
            },
            ...(toolDef !== undefined ? { toolDef } : {}),
            ...(effect !== undefined ? { effect } : {}),
          });
          return excluded !== undefined ? { grantExcludedReason: excluded } : {};
        })()
      : {}),
    decide: { kind: "interrupt", interruptId: data.interruptId },
    batchable: category !== "confirm" && category !== "choice",
    ...(category !== "confirm" && category !== "choice"
      ? { batchDecisions: tier === "high" ? (["reject"] as const) : (["approve", "reject"] as const) }
      : {}),
  };
}

/**
 * 统一堆派生（纯函数）：中断部分与 deriveApprovalQueue 同法
 * （protocol/interrupt 开、protocol/resume 落定对位）但覆盖全
 * 部 kind；计划项取卡表 proposed；报价项按会话派生——最后一条
 * loop/finished 为 refused/budget-quote-required 且其后无
 * turn/start（重提即处置，旧报价不再等人；再被拒则新 finished
 * 刷新为新的一项）。
 */
export function derivePendingStack(
  sources: PendingStackSources,
  options: { now?: number } = {},
): PendingStackItem[] {
  const now = options.now ?? Date.now();
  const items: PendingStackItem[] = [];

  // —— 预审标注回连表（与 queue.ts 同法：(会话, 摘要摘要) → 最近建议） ——
  const adviceByCard = new Map<string, PreReviewAdvice>();
  for (const event of sources.log.queryAudit({ type: EventTypes.ApprovalPreReview })) {
    const data = event.data as { summaryDigest?: string; advice?: string };
    if (
      typeof data.summaryDigest === "string" &&
      (data.advice === "suggest-allow" || data.advice === "suggest-deny" || data.advice === "none")
    ) {
      adviceByCard.set(`${event.sessionId} ${data.summaryDigest}`, data.advice);
    }
  }

  // —— 中断类（全部 kind）：开了没落定的就是待批 ——
  // 配对按 (会话, id)＋打开后落定序（queue.ts 同口径：裸 id 配对
  // 会把重启后复用 id 的新待批件误判为已落定，2026-11-21 修正）。
  const lastResumeSeq = lastResumeSeqByInterrupt(sources.log);
  for (const event of sources.log.queryAudit({ type: EventTypes.ProtocolInterrupt })) {
    const data = event.data as {
      interruptId?: string;
      kind?: InterruptKind;
      openedAt?: number;
      deadline?: number;
      detail?: Record<string, unknown>;
    };
    if (!data.interruptId || !data.kind || interruptOpenedResolved(lastResumeSeq, event, data.interruptId)) continue;
    const openedAt = typeof data.openedAt === "number" ? data.openedAt : event.time;
    const deadline = typeof data.deadline === "number" ? data.deadline : openedAt;
    const detail = data.detail ?? {};
    const summaryDigest =
      typeof detail.summaryDigest === "string" ? detail.summaryDigest : undefined;
    const advice =
      summaryDigest !== undefined
        ? adviceByCard.get(`${event.sessionId} ${summaryDigest}`)
        : undefined;
    items.push(
      interruptItem(
        event,
        { interruptId: data.interruptId, kind: data.kind, openedAt, deadline, detail },
        advice,
        now,
        sources.toolDefOf,
      ),
    );
  }

  // —— 计划卡：proposed 即待批 ——
  for (const card of sources.plans) {
    if (card.status !== "proposed") continue;
    items.push({
      id: `plan:${card.planId}`,
      category: "plan-card",
      sessionId: card.sessionId,
      openedAt: card.createdAt,
      ageMs: Math.max(0, now - card.createdAt),
      planId: card.planId,
      summary: card.task.slice(0, PLAN_SUMMARY_LIMIT),
      blastRadiusTier: "none",
      estimate: {
        expectedUsd: card.estimate.expectedUsd,
        lowUsd: card.estimate.lowUsd,
        highUsd: card.estimate.highUsd,
      },
      ...(card.deduction
        ? {
            deduction: {
              shape: card.deduction.shape,
              shapeSource: card.deduction.shapeSource,
              maxVerifyTier: planMaxVerifyTier(card.steps),
              maxVerifyTierSource: card.steps.some(
                (step) =>
                  step.verifyTier === planMaxVerifyTier(card.steps) &&
                  step.verifyTierSource === "reported",
              )
                ? "reported"
                : "derived",
              stepCount: card.steps.length,
              effectSteps: card.steps.filter((step) => step.effect === "effect")
                .length,
            },
          }
        : {}),
      decide: { kind: "plan", planId: card.planId },
      batchable: true,
      batchDecisions: ["reject"] as const,
    });
  }

  // —— 报价：逐会话看最后一条 finished 与其后有无新 turn ——
  const lastFinishedBySession = new Map<
    string,
    { seq: number; time: number; reasonCode?: string; budget?: Record<string, unknown> }
  >();
  for (const event of sources.log.queryAudit({ type: EventTypes.LoopFinished })) {
    const data = event.data as {
      reasonCode?: string;
      budget?: Record<string, unknown>;
    };
    lastFinishedBySession.set(event.sessionId, {
      seq: event.seq,
      time: event.time,
      ...(data.reasonCode !== undefined ? { reasonCode: data.reasonCode } : {}),
      ...(data.budget !== undefined ? { budget: data.budget } : {}),
    });
  }
  const lastTurnStartBySession = new Map<string, number>();
  for (const event of sources.log.queryAudit({ type: EventTypes.TurnStart })) {
    lastTurnStartBySession.set(event.sessionId, event.seq);
  }
  for (const [sessionId, finished] of lastFinishedBySession) {
    if (finished.reasonCode !== "budget-quote-required") continue;
    const lastTurn = lastTurnStartBySession.get(sessionId);
    if (lastTurn !== undefined && lastTurn > finished.seq) continue;
    const budget = finished.budget ?? {};
    items.push({
      id: `quote:${sessionId}`,
      category: "budget-quote",
      sessionId,
      openedAt: finished.time,
      ageMs: Math.max(0, now - finished.time),
      blastRadiusTier: "none",
      ...(typeof budget.expectedUsd === "number" &&
      typeof budget.lowUsd === "number" &&
      typeof budget.highUsd === "number"
        ? {
            estimate: {
              expectedUsd: budget.expectedUsd,
              lowUsd: budget.lowUsd,
              highUsd: budget.highUsd,
            },
          }
        : {}),
      decide: { kind: "budget-quote" },
      batchable: false,
    });
  }

  items.sort((a, b) => a.openedAt - b.openedAt);
  return items;
}

export interface PendingStackPresentation {
  /** 挂起组：过期未落定或等待超阈值——置顶呈现为「堆」。 */
  hanging: PendingStackItem[];
  /** 等待中：其余待批项。 */
  waiting: PendingStackItem[];
  counts: { total: number; byCategory: Record<PendingCategory, number> };
}

/** 挂起阈值缺省与 queue.ts 同值（5 分钟）：挂起＝「等得久的一组」，不是紧急度排名。 */
export const PENDING_STACK_HANGING_AFTER_MS = 300_000;

/**
 * 分组呈现（纯函数）：挂起＝overdue 或 ageMs≥阈值（计划/报价无
 * deadline，overdue 恒缺省，只按 age 入组）；组内维持 openedAt
 * 升序——分组只把等久的一组整体提前，不给任何单件插队。
 */
export function presentPendingStack(
  items: readonly PendingStackItem[],
  options: { hangingAfterMs?: number } = {},
): PendingStackPresentation {
  const hangingAfterMs = options.hangingAfterMs ?? PENDING_STACK_HANGING_AFTER_MS;
  const hanging: PendingStackItem[] = [];
  const waiting: PendingStackItem[] = [];
  const byCategory: Record<PendingCategory, number> = {
    "tool-approval": 0,
    "scope-approval": 0,
    "plan-card": 0,
    "budget-quote": 0,
    confirm: 0,
    choice: 0,
  };
  for (const item of items) {
    byCategory[item.category] += 1;
    if (item.overdue === true || item.ageMs >= hangingAfterMs) hanging.push(item);
    else waiting.push(item);
  }
  return { hanging, waiting, counts: { total: items.length, byCategory } };
}
