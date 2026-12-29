// 运行完成四段清单派生（T-84 第二波批七，W2-07；设计正本
// goals/agent/hidden_files/t84-wave2-batch7-pending-stack-design-2026-11-18.md §五）。
// 每次 run 收尾给主人一张清单：已办/已回/待发/挂起——只从三处
// 真实状态派生，不许编造、不许复述其他同账块（预算在 budget 块、
// 计划步在 plan 块，都不在这里重说）：
// - 已办/待发/挂起（动作面）← ActionLedger 本会话记录；
// - 已回 ← 事件日志中本 run 窗口内的 protocol/resume 事件；
// - 挂起（中断面）← InterruptHub 在收尾时点的活体 pending。
// 纯派生、无存储：同一事实源＋同一窗口必得同一清单。W2-17 回放
// 只读 loop/finished 载荷里的同账副本，不重算本函数。
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type {
  RunChecklist,
  RunChecklistActionItem,
  RunChecklistAnswerItem,
  RunChecklistHangingItem,
  RunChecklistProvider,
  RunChecklistSegment,
} from "../kernel/loop/types.js";
import type { ActionLedger, ActionRecord } from "./action-ledger.js";
import type { InterruptHub } from "./interrupts.js";

/** 每段条目上限：清单是收尾摘要不是全量导出（全量在各事实源自查）。 */
export const RUN_CHECKLIST_ITEM_LIMIT = 20;

export interface RunChecklistSources {
  log: EventLog;
  ledger: Pick<ActionLedger, "list">;
  hub: Pick<InterruptHub, "pending">;
}

export interface RunChecklistWindow {
  sessionId: string;
  /** run 起点墙钟（已办窗口下界）。 */
  startedAtMs: number;
  /** run 起点时的会话 seq（已回窗口下界，严格大于）。 */
  sinceSeq: number;
  /** 收尾时点（已办窗口上界）；缺省 Date.now()。 */
  now?: number;
}

function segment<T>(items: T[]): RunChecklistSegment<T> {
  const count = items.length;
  const kept = items.slice(0, RUN_CHECKLIST_ITEM_LIMIT);
  return {
    count,
    items: kept,
    ...(count > kept.length ? { truncated: count - kept.length } : {}),
  };
}

function actionItem(record: ActionRecord, startedAtMs: number): RunChecklistActionItem {
  return {
    actionId: record.actionId,
    tool: record.tool,
    state: record.state,
    ...(record.via !== undefined ? { via: record.via } : {}),
    intentAt: record.intentAt,
    ...(record.outcomeAt !== undefined ? { outcomeAt: record.outcomeAt } : {}),
    carriedOver: record.intentAt < startedAtMs,
  };
}

/**
 * 四段派生（纯函数）：窗口语义钉死——已办/已回按 run 窗口（本
 * run 内办结/落定），待发/挂起按收尾时点快照（本会话此刻还悬
 * 着的，含上一 run 遗留，条目以 carriedOver 区分）。
 */
export function deriveRunChecklist(
  sources: RunChecklistSources,
  window: RunChecklistWindow,
): RunChecklist {
  // loop93: 坏窗口/坏账消毒——NaN 窗口旧口径已办/已回全空但待发
  // 照出（自相矛盾清单）；null 事件/坏字段旧口径抛错或原样透传
  // 进呈现面。坏条目跳过、字段只认合法形状。
  const now =
    typeof window.now === "number" && Number.isFinite(window.now) ? window.now : Date.now();
  const sessionId = window.sessionId;
  const startedAtMs =
    typeof window.startedAtMs === "number" && Number.isFinite(window.startedAtMs)
      ? window.startedAtMs
      : 0;
  const sinceSeq =
    typeof window.sinceSeq === "number" && Number.isFinite(window.sinceSeq)
      ? window.sinceSeq
      : 0;
  const rawRecords = sources.ledger.list({ sessionId });
  const recordById = new Map<string, ActionRecord>();
  const records: ActionRecord[] = [];
  for (const record of Array.isArray(rawRecords) ? rawRecords : []) {
    if (!record || typeof record !== "object") continue;
    if (typeof record.actionId !== "string" || !record.actionId) continue;
    if (typeof record.tool !== "string" || !record.tool) continue;
    if (!Number.isFinite(record.intentAt)) continue;
    if (record.outcomeAt !== undefined && !Number.isFinite(record.outcomeAt)) continue;
    // 同 actionId 重复账只留最后一条（当前态），防重复计数。
    const prior = recordById.get(record.actionId);
    if (prior) records.splice(records.indexOf(prior), 1);
    recordById.set(record.actionId, record);
    records.push(record);
  }

  // —— 已办：终态且 outcomeAt 落窗口（办结口径：跨 run 发起、
  // 本 run 内办结的也算本 run 已办）。——
  const doneRecords = records
    .filter(
      (record) =>
        (record.state === "done" || record.state === "not-done" || record.state === "voided") &&
        record.outcomeAt !== undefined &&
        record.outcomeAt >= startedAtMs &&
        record.outcomeAt <= now,
    )
    .sort((a, b) => (a.outcomeAt ?? 0) - (b.outcomeAt ?? 0));
  const doneSegment = segment(doneRecords.map((record) => actionItem(record, startedAtMs)));
  const done: RunChecklist["done"] = {
    ...doneSegment,
    byState: {
      done: doneRecords.filter((record) => record.state === "done").length,
      notDone: doneRecords.filter((record) => record.state === "not-done").length,
      voided: doneRecords.filter((record) => record.state === "voided").length,
    },
  };

  // —— 已回：窗口内 protocol/resume 事件；类别由配对的
  // protocol/interrupt 事件 detail 派生（scope: 前缀＝范围外
  // 调用，与待批堆同口径）。超时落定 via=timeout 原样入账——
  // 它是已回来的落定，不是仍挂起，靠 via 与人工裁决区分。——
  const rawEvents = sources.log.readSession(sessionId);
  const events = (Array.isArray(rawEvents) ? rawEvents : []).filter(
    (event) => event && typeof event === "object",
  );
  const openDetailById = new Map<string, { seq: number; detail: Record<string, unknown> }>();
  for (const event of events) {
    if (event.type !== EventTypes.ProtocolInterrupt) continue;
    const data = event.data as { interruptId?: unknown; detail?: unknown } | null;
    if (
      data &&
      typeof data.interruptId === "string" &&
      data.detail &&
      typeof data.detail === "object" &&
      // loop93: 首条 detail 为准，后到同 id 不覆盖（类别不被改写）。
      !openDetailById.has(data.interruptId)
    ) {
      openDetailById.set(data.interruptId, { seq: Number.isFinite(event.sessionSeq) ? event.sessionSeq : 0, detail: data.detail as Record<string, unknown> });
    }
  }
  const answeredItems: RunChecklistAnswerItem[] = [];
  const answeredIds = new Set<string>();
  for (const event of events) {
    if (event.type !== EventTypes.ProtocolResume) continue;
    if (!Number.isFinite(event.sessionSeq) || event.sessionSeq <= sinceSeq) continue;
    const data = event.data as {
      interruptId?: unknown;
      kind?: unknown;
      decision?: unknown;
      via?: unknown;
      approver?: unknown;
    } | null;
    if (!data || typeof data.interruptId !== "string" || !data.interruptId) continue;
    // loop93: 同 interrupt 重复 resume 只记一次。
    if (answeredIds.has(data.interruptId)) continue;
    answeredIds.add(data.interruptId);
    const detailEntry = openDetailById.get(data.interruptId);
    // loop93: resume 之后才出现的 interrupt detail 不许回填类别。
    const detail = detailEntry && detailEntry.seq < event.sessionSeq ? detailEntry.detail : undefined;
    const pipelineCallId =
      detail && typeof detail.pipelineCallId === "string" ? detail.pipelineCallId : undefined;
    const category: RunChecklistAnswerItem["category"] =
      pipelineCallId !== undefined && pipelineCallId.startsWith("scope:")
        ? "scope"
        : data.kind === "approval"
          ? "tool"
          : "confirm";
    answeredItems.push({
      interruptId: data.interruptId,
      kind: typeof data.kind === "string" && data.kind ? data.kind : "approval",
      category,
      decision:
        typeof data.decision === "string" && data.decision ? data.decision : "unknown",
      via: typeof data.via === "string" && data.via ? data.via : "human",
      ...(typeof data.approver === "string" && data.approver
        ? { approver: data.approver }
        : {}),
      at: Number.isFinite(event.time) ? event.time : now,
    });
  }
  const answered = segment(answeredItems);

  // —— 待发：收尾时点 intent/executing 快照。executing 在 run
  // 已收尾时出现属异常现形——state 原样呈现，不加工不掩盖。——
  const toSendItems = records
    .filter((record) => record.state === "intent" || record.state === "executing")
    .sort((a, b) => a.intentAt - b.intentAt)
    .map((record) => actionItem(record, startedAtMs));
  const toSend = segment(toSendItems);

  // —— 挂起：hub 活体 pending（收尾时点仍等人）＋ledger
  // unknown（人工队列）。两源构造上不重指同一对象（动作在批
  // 准前不进 ledger），source 字段再作区分。——
  const hangingItems: RunChecklistHangingItem[] = [];
  const rawPending = sources.hub.pending(sessionId);
  for (const pending of Array.isArray(rawPending) ? rawPending : []) {
    if (!pending || typeof pending !== "object") continue;
    if (typeof pending.id !== "string" || !pending.id) continue;
    if (!Number.isFinite(pending.openedAt)) continue;
    hangingItems.push({
      source: "interrupt",
      interruptId: pending.id,
      kind: typeof pending.kind === "string" && pending.kind ? pending.kind : "approval",
      openedAt: pending.openedAt,
      deadline: Number.isFinite(pending.deadline) ? pending.deadline : pending.openedAt,
    });
  }
  for (const record of records) {
    if (record.state !== "unknown") continue;
    hangingItems.push({
      source: "action-unknown",
      actionId: record.actionId,
      tool: record.tool,
      openedAt: record.intentAt,
      carriedOver: record.intentAt < startedAtMs,
    });
  }
  hangingItems.sort((a, b) => a.openedAt - b.openedAt);
  const hanging = segment(hangingItems);

  return { done, answered, toSend, hanging };
}

/** 装配侧提供者工厂：把三事实源绑成循环的 runChecklist 钩子。 */
export function createRunChecklistProvider(sources: RunChecklistSources): RunChecklistProvider {
  return (ctx) =>
    deriveRunChecklist(sources, {
      sessionId: ctx.sessionId,
      startedAtMs: ctx.startedAtMs,
      sinceSeq: ctx.sinceSeq,
    });
}
