// 人在回路中断通道（批 5）：审批、补登录、敏感确认共用同一种
// 暂停/恢复语义（定版 §2.3）。打开与裁决全部入事件日志
// （protocol/interrupt、protocol/resume）——中断是状态变更，不许绕账。
// fail-closed：不存在默认放行路径；真裁决过的迟到再裁决响亮拒绝
// （already-resolved），不静默吞掉。
// —— 审批超时＝拒绝（2026-11-28 用户改令，取代 2026-11-22
// 「到期不算拒绝、停住等迟到点卡」旧口径）——
// deadline 到点由 hub 主动自解落定（expire），不依赖任何后续
// 消息/轮询触发：approval 类落 reject（理由 timeout、resume 事件
// 带 timeoutRejected 标记，审计可查；模型侧文案如实说明是超时未
// 获批准、不是用户亲手拒绝）；choice 类落 timeout（等同用户未作
// 答、执行器走未答兜底，任务凭此继续）；其余种类同落 timeout。
// 自解后等待中的 Promise 立即落定、run 自行继续/收尾；deadline
// 之后再来的 resume 一律 already-resolved（不复活已决项）。自解
// 与真人 settle 竞态走既有 settle 原子性、首写者胜。
// —— T-84 工作批二（FW-01）追加 ——
// 持久化：注入 store 时 open/settle 同步写穿落表（ProtocolStore），
// recover() 在启动时把上次进程留下的未决项收回：已过 deadline 的
// 直接补落 timeout 自解（detached 审计、store 行清除，不再回到待
// 批面）；未过期的以 detached（无等待者）形态重新入队、标
// recovered——人的裁决照常经 resume 落账作审计（带 detached 标
// 记：已裁决、无 run 可续），到点自解同样只落账不驱动执行（原
// run 已死，会话重跑须重新开票，见规格稿 §2.4-1；跨重启的执行
// 续跑不在本机制内）。
// 截止提醒（C-09）：approval 类未决项在待批走过 50%/90% 时各入
// 一条 approval/reminder（每档恰一次），供呈现面提醒；落定（含
// 到点自解）后停报（提醒定时器全清、不再有新 reminder 事件）。

import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import {
  APPROVAL_TIMEOUT_REASON,
  type InterruptKind,
  type InterruptResolution,
  type ResumeRequest,
} from "./events.js";

/** 未决中断的持久化行（PendingInterruptStore 的载荷形状）。 */
export interface PendingInterruptRecord {
  id: string;
  sessionId: string;
  kind: InterruptKind;
  openedAt: number;
  deadline: number;
  detail: Record<string, unknown>;
  actor?: ActorRef;
}

/**
 * 未决中断持久化缝（结构化接口）：ProtocolStore 实现之。save 在
 * open 时调用、remove 在 settle 时调用、loadAll 在 recover 时
 * 调用一次（同步口与 node:sqlite 对齐）。
 */
export interface PendingInterruptStore {
  save(record: PendingInterruptRecord): void;
  remove(id: string): void;
  loadAll(): PendingInterruptRecord[];
}

export class InterruptError extends Error {
  readonly code: "unknown-interrupt" | "already-resolved" | "invalid-resolution";
  constructor(code: InterruptError["code"], message: string) {
    super(message);
    this.name = "InterruptError";
    this.code = code;
  }
}

export interface InterruptOpenOptions {
  sessionId: string;
  kind: InterruptKind;
  detail: Record<string, unknown>;
  /** 自解截止（毫秒）；缺省用 hub 的 defaultTimeoutMs。
   * 到点自解落定：approval＝reject(timeout)、其余＝timeout
   * （2026-11-28 口径）。 */
  timeoutMs?: number;
  actor?: ActorRef;
}

export interface PendingInterrupt {
  id: string;
  sessionId: string;
  kind: InterruptKind;
  openedAt: number;
  deadline: number;
  /** 重启恢复回来的条目（原等待者已随旧进程死去，裁决只作记录）。 */
  recovered?: boolean;
}

interface Entry {
  view: PendingInterrupt;
  /** 打开时的 detail 原样（作废匹配用，如审批卡的 tool 名）。 */
  detail: Record<string, unknown>;
  resolve: (resolution: InterruptResolution) => void;
  timer: NodeJS.Timeout;
  reminderTimers: NodeJS.Timeout[];
  actor?: ActorRef;
  /** detached＝恢复条目：无等待者，close() 时不落定（留在 store 里等下次恢复）。 */
  detached?: boolean;
}

/** 作废匹配时交给谓词的视图：未决项＋其 detail。 */
export interface PendingInterruptDetail extends PendingInterrupt {
  detail: Record<string, unknown>;
  /** 开票归属（手机审批租户隔离用；呈现面不得透出）。 */
  actor?: ActorRef;
}

export class InterruptHub {
  private readonly log: EventLog;
  private readonly defaultTimeoutMs: number;
  private readonly store: PendingInterruptStore | undefined;
  private readonly entries = new Map<string, Entry>();
  /* loopcont34: settled-id tombstones so resume can tell a truly
     unknown id (never existed / wrong id) from an already-resolved
     one. A wrong id must never resolve any pending interrupt. */
  private readonly resolvedIds = new Map<string, number>();
  private counter = 0;
  private closed = false;

  constructor(
    log: EventLog,
    options: { defaultTimeoutMs?: number; store?: PendingInterruptStore } = {},
  ) {
    this.log = log;
    this.defaultTimeoutMs = options.defaultTimeoutMs ?? 1_800_000;
    this.store = options.store;
  }

  /** 打开一个中断：入账并返回等待裁决的 Promise（真人裁决时落定；
   * deadline 到点由 hub 自解落定，不等任何后续消息）。 */
  open(options: InterruptOpenOptions): { id: string; promise: Promise<InterruptResolution> } {
    if (this.closed) throw new Error("InterruptHub: hub is closed");
    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new RangeError(`InterruptHub: timeoutMs must be positive, got ${timeoutMs}`);
    }
    const id = `int-${++this.counter}`;
    const openedAt = Date.now();
    const deadline = openedAt + timeoutMs;
    this.log.append(
      options.sessionId,
      EventTypes.ProtocolInterrupt,
      {
        interruptId: id,
        kind: options.kind,
        openedAt,
        deadline,
        detail: options.detail,
      },
      options.actor,
    );
    let resolveFn!: (resolution: InterruptResolution) => void;
    const promise = new Promise<InterruptResolution>((resolve) => {
      resolveFn = resolve;
    });
    const timer = setTimeout(() => {
      this.expire(id);
    }, timeoutMs);
    timer.unref?.();
    const entry: Entry = {
      view: { id, sessionId: options.sessionId, kind: options.kind, openedAt, deadline },
      detail: options.detail,
      resolve: resolveFn,
      timer,
      reminderTimers: [],
      ...(options.actor ? { actor: options.actor } : {}),
    };
    this.entries.set(id, entry);
    this.store?.save({
      id,
      sessionId: options.sessionId,
      kind: options.kind,
      openedAt,
      deadline,
      detail: options.detail,
      ...(options.actor ? { actor: options.actor } : {}),
    });
    this.scheduleReminders(entry);
    return { id, promise };
  }

  /**
   * 截止提醒（C-09）：approval 类在待批走过 50%/90% 时各入一条
   * approval/reminder。已过档位不补发（恢复条目按剩余档位续排）；
   * settle 时全部清理——每档恰发一次是定时器＋清理共同保证的。
   */
  private scheduleReminders(entry: Entry): void {
    if (entry.view.kind !== "approval") return;
    const span = entry.view.deadline - entry.view.openedAt;
    if (!Number.isFinite(span) || span <= 0) return;
    const now = Date.now();
    for (const threshold of [0.5, 0.9] as const) {
      const at = entry.view.openedAt + span * threshold;
      const delay = at - now;
      if (delay <= 0) continue;
      const timer = setTimeout(() => {
        if (!this.entries.has(entry.view.id)) return; // 已落定（含到点自解）停报（P0-4）
        this.log.append(
          entry.view.sessionId,
          EventTypes.ApprovalReminder,
          {
            interruptId: entry.view.id,
            kind: entry.view.kind,
            threshold,
            remainingMs: Math.max(0, entry.view.deadline - Date.now()),
          },
          entry.actor,
        );
      }, delay);
      timer.unref?.();
      entry.reminderTimers.push(timer);
    }
  }

  /**
   * 到期自解（2026-11-28 超时算拒绝）：deadline 到点立即 settle——
   * approval 类落 reject＋timeoutRejected 标记＋人话 reason（超时未
   * 获批准、按拒绝处理），其余种类（含 choice）落 timeout（choice
   * 等同未作答、执行器走未答兜底）；via 一律 "timeout"。等待者当
   * 场收到落定、run 自行继续/收尾，不依赖任何后续消息。已 settle
   * 的条目不在 Map 里、天然不重复自解（首写者胜）。返回是否本次
   * 落定。detached 恢复条目同路：只落账（settle 的 detached 标
   * 记）、resolve 是空转，不驱动任何执行。
   */
  private expire(id: string): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    if (entry.view.kind === "approval") {
      return this.settle(
        id,
        { decision: "reject", reason: APPROVAL_TIMEOUT_REASON, timeoutRejected: true },
        "timeout",
      );
    }
    return this.settle(id, { decision: "timeout" }, "timeout");
  }

  /**
   * 重启恢复（FW-01；装配侧在 hub 建好后调用一次）：把 store 里
   * 上次进程留下的未决项收回——已过 deadline 的当场补落 timeout
   * 自解（approval＝reject＋timeoutRejected、其余＝timeout，带
   * detached 审计标记，store 行随 settle 清除，不再回到待批面；
   * 2026-11-28 口径）；未过期的以 detached 形态重新入队
   * （recovered 标记，剩余档位提醒续排、剩余时间到点同样自解落
   * 账）。恢复条目的裁决经 resume 落账时带 detached 标记（已裁
   * 决、无 run 可续——跨重启执行续跑不在本机制内）。id 计数器抬
   * 到存量最大值之上，新开的中断永不与恢复条目撞 id。返回
   * { recovered, expired } 两组 id 供装配侧记账：recovered 只含
   * 重新入队的未过期条目，expired 是「恢复时已过 deadline、已补
   * 落自解」的一组。
   */
  recover(): { recovered: string[]; expired: string[] } {
    const recovered: string[] = [];
    const expired: string[] = [];
    if (!this.store) return { recovered, expired };
    const now = Date.now();
    for (const record of this.store.loadAll()) {
      const match = /^int-(\d+)$/.exec(record.id);
      if (match) this.counter = Math.max(this.counter, Number(match[1]));
      if (this.entries.has(record.id)) continue;
      const entry: Entry = {
        view: {
          id: record.id,
          sessionId: record.sessionId,
          kind: record.kind,
          openedAt: record.openedAt,
          deadline: record.deadline,
          recovered: true,
        },
        detail: record.detail,
        resolve: () => {},
        timer: undefined as unknown as NodeJS.Timeout,
        reminderTimers: [],
        ...(record.actor ? { actor: record.actor } : {}),
        detached: true,
      };
      this.entries.set(record.id, entry);
      if (record.deadline <= now) {
        this.expire(record.id);
        expired.push(record.id);
        continue;
      }
      const timer = setTimeout(() => {
        this.expire(record.id);
      }, record.deadline - now);
      timer.unref?.();
      entry.timer = timer;
      this.scheduleReminders(entry);
      recovered.push(record.id);
    }
    return { recovered, expired };
  }

  private settle(
    id: string,
    partial: Omit<InterruptResolution, "resolvedAt">,
    via: "human" | "timeout" | "invalidated",
  ): boolean {
    const entry = this.entries.get(id);
    if (!entry) return false;
    this.entries.delete(id);
    this.resolvedIds.set(id, Date.now()); /* loopcont34 */
    if (this.resolvedIds.size > 2000) {
      for (const k of this.resolvedIds.keys()) {
        if (this.resolvedIds.size <= 2000) break;
        this.resolvedIds.delete(k);
      }
    }
    clearTimeout(entry.timer);
    for (const timer of entry.reminderTimers) clearTimeout(timer);
    this.store?.remove(id);
    const resolution: InterruptResolution = { ...partial, resolvedAt: Date.now() };
    this.log.append(
      entry.view.sessionId,
      EventTypes.ProtocolResume,
      {
        interruptId: id,
        kind: entry.view.kind,
        decision: resolution.decision,
        via,
        ...(resolution.reason !== undefined ? { reason: resolution.reason } : {}),
        ...(resolution.editedArgs !== undefined ? { editedArgs: resolution.editedArgs } : {}),
        ...(resolution.userSummary !== undefined
          ? { userSummary: resolution.userSummary }
          : {}),
        ...(resolution.approver !== undefined ? { approver: resolution.approver } : {}),
        // choice 落定的所选项入账（审计据此对账用户点了哪项；自由
        // 文本答复在 userSummary 位、同事件可查）。
        ...(resolution.choiceId !== undefined ? { choiceId: resolution.choiceId } : {}),
        ...(resolution.answers !== undefined ? { answers: resolution.answers } : {}), /* loopcont36 */
        // 到点自解的 approval 落定带 timeoutRejected：审计据此把
        // 「超时被拒」与「用户亲手拒绝」分开（2026-11-28 口径）。
        ...(resolution.timeoutRejected ? { timeoutRejected: true } : {}),
        // 恢复条目（detached）的裁决只作审计：自带 detached 标记，
        // 不许出现「已批准」而无执行语境的含混态（P0-2）。
        ...(entry.detached ? { detached: true } : {}),
      },
      entry.actor,
    );
    entry.resolve(resolution);
    return true;
  }

  /**
   * 人工裁决：校验种类与裁决的相容性后落定。未知 id/already-resolved
   * 抛 InterruptError（服务端据此回 404/409，不静默）。
   */
  resume(id: string, request: ResumeRequest): InterruptResolution {
    const entry = this.entries.get(id);
    if (!entry) {
      /* loopcont34: strict id match — an unknown/wrong id resolves
         NOTHING and says so (404 unknown-interrupt); only a settled
         id is already-resolved (409). */
      if (this.resolvedIds.has(id)) {
        throw new InterruptError(
          "already-resolved",
          `interrupt "${id}" was already resolved`,
        );
      }
      throw new InterruptError(
        "unknown-interrupt",
        `interrupt "${id}" does not exist`,
      );
    }
    const kind = entry.view.kind;
    const decision = request.decision;
    // 种类相容表：approval 只认授权三态；choice 只认 select/cancel
    // （select 是问答落定、绝不与 approve 互通——选择不是授权，
    // 2026-11-22 选项按钮化批钉死）；其余种类认 confirm/cancel。
    const compatible =
      kind === "approval"
        ? decision === "approve" || decision === "reject" || decision === "edit"
        : kind === "choice"
          ? decision === "select" || decision === "cancel"
          : decision === "confirm" || decision === "cancel";
    if (!compatible) {
      throw new InterruptError(
        "invalid-resolution",
        `decision "${decision}" is not valid for a "${kind}" interrupt`,
      );
    }
    /* loopcont36: ask_user answers 按 detail.questions 校验——坏答案
       抛 invalid-resolution 不落定（卡保持可答），不伪造选择。 */
    if (request.answers !== undefined) {
      const questions = (entry.detail as { questions?: unknown }).questions;
      if (kind !== "choice" || !Array.isArray(questions)) {
        throw new InterruptError("invalid-resolution", "answers are only valid for an ask_user choice interrupt");
      }
      const byId = new Map<string, Record<string, unknown>>();
      for (const q of questions as unknown[]) {
        if (q && typeof q === "object") byId.set(String((q as Record<string, unknown>).id ?? ""), q as Record<string, unknown>);
      }
      if (request.answers.length !== byId.size) {
        throw new InterruptError("invalid-resolution", `answers must cover all ${byId.size} question(s)`);
      }
      for (const a of request.answers) {
        const q = byId.get(a.questionId);
        if (!q) throw new InterruptError("invalid-resolution", `unknown questionId "${a.questionId}"`);
        const kindQ = String(q.kind ?? "single");
        const opts = Array.isArray(q.options) ? (q.options as Record<string, unknown>[]) : [];
        const optIds = new Set(opts.map((o) => String(o.id ?? "")));
        const sel = a.selectedIds ?? [];
        for (const id of sel) {
          if (!optIds.has(id)) throw new InterruptError("invalid-resolution", `unknown option "${id}" for ${a.questionId}`);
        }
        if (kindQ === "single" && sel.length + (a.otherText ? 1 : 0) !== 1)
          throw new InterruptError("invalid-resolution", `question ${a.questionId} needs exactly one selection`);
        if (kindQ === "multi") {
          const min = typeof q.minSelect === "number" ? q.minSelect : 1;
          const max = typeof q.maxSelect === "number" ? q.maxSelect : opts.length + 1;
          const n = sel.length + (a.otherText ? 1 : 0);
          if (n < min || n > max)
            throw new InterruptError("invalid-resolution", `question ${a.questionId} needs ${min}-${max} selections`);
        }
        if (kindQ === "free" && !(a.text ?? "").trim())
          throw new InterruptError("invalid-resolution", `question ${a.questionId} needs a text answer`);
        if (a.otherText && q.allowOther !== true)
          throw new InterruptError("invalid-resolution", `question ${a.questionId} does not allow Other`);
      }
    }
    const resolution: InterruptResolution = {
      decision,
      resolvedAt: Date.now(),
      ...(request.reason !== undefined ? { reason: request.reason } : {}),
      ...(request.editedArgs !== undefined ? { editedArgs: request.editedArgs } : {}),
      ...(request.userSummary !== undefined ? { userSummary: request.userSummary } : {}),
      ...(request.approver !== undefined ? { approver: request.approver } : {}),
      ...(request.choiceId !== undefined ? { choiceId: request.choiceId } : {}),
      ...(request.answers !== undefined ? { answers: request.answers } : {}),
    };
    this.settle(id, resolution, "human");
    return resolution;
  }

  /**
   * 作废未决中断（T-31 F2）：谓词命中的未决项立即落定——approval
   * 类落 reject、其余类落 cancel，reason 记作废缘由，入账 via 记
   * "invalidated" 与人工裁决/超时区分。用途：工具定义中途变化时，
   * 对着旧定义出的审批卡必须作废重出，不许按旧定义放行。
   * 返回被作废的中断 id 清单。
   */
  invalidatePending(
    predicate: (pending: PendingInterruptDetail) => boolean,
    reason: string,
  ): string[] {
    const invalidated: string[] = [];
    for (const [id, entry] of [...this.entries]) {
      if (!predicate({ ...entry.view, detail: entry.detail, ...(entry.actor ? { actor: entry.actor } : {}) })) continue;
      const decision = entry.view.kind === "approval" ? "reject" : "cancel";
      if (this.settle(id, { decision, reason }, "invalidated")) invalidated.push(id);
    }
    return invalidated;
  }

  /** 当前未决中断（可按会话过滤）。 */
  pending(sessionId?: string): PendingInterrupt[] {
    return [...this.entries.values()]
      .map((entry) => entry.view)
      .filter((view) => sessionId === undefined || view.sessionId === sessionId);
  }

  /**
   * 当前未决中断＋打开时的 detail 原样（身体 B4 手机审批面用）：
   * pending() 只给视图（呈现面据 id 再查账），手机桥要在一次读里
   * 拿到出卡材料（tool/summary 等），故另开此面。detail 是引用形
   * 式的浅拷贝——调用方只许读、不许改（改 detail 等于改作废匹配
   * 的依据，与 invalidatePending 的谓词视图同纪律）。
   */
  pendingDetails(sessionId?: string): PendingInterruptDetail[] {
    return [...this.entries.values()]
      .map((entry) => ({ ...entry.view, detail: entry.detail, ...(entry.actor ? { actor: entry.actor } : {}) }))
      .filter((view) => sessionId === undefined || view.sessionId === sessionId);
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** 条目所属会话（审计注记等按会话落账的调用方用）；未知返回 undefined。 */
  sessionOf(id: string): string | undefined {
    return this.entries.get(id)?.view.sessionId;
  }

  /** 关闭：活条目全部按 timeout 落定（进程退出不留挂死等待者——
   * 这是关服语义：等待超时走 expire 按种类自解，关服时进程本身
   * 消亡、等待者无处可挂，一律 timeout 收尾）；
   * detached 的恢复条目不落定——它们没有等待者，留在 store 里等
   * 下次启动 recover() 收回（关一次进程不许把人的待批判死；下次
   * 恢复时已过点的会补落自解）。 */
  close(): void {
    this.closed = true;
    for (const [id, entry] of [...this.entries]) {
      if (entry.detached) {
        clearTimeout(entry.timer);
        for (const timer of entry.reminderTimers) clearTimeout(timer);
        this.entries.delete(id);
        continue;
      }
      this.settle(id, { decision: "timeout" }, "timeout");
    }
  }
}

/**
 * 按工具名作废未决审批卡（T-31 F2 的装配接线点）：MCP 工具定义
 * 变化（registerMcpServer 的 onToolsChanged）时，装配层把受影响
 * 工具名（完整注册名）交给本函数——detail.tool 命中的未决
 * approval 一律作废，等待方收到 deny＋作废缘由，须重新出卡。
 */
export function invalidateApprovalsForTools(
  hub: InterruptHub,
  toolNames: readonly string[],
  reason: string,
): string[] {
  if (toolNames.length === 0) return [];
  const names = new Set(toolNames);
  return hub.invalidatePending(
    (pending) =>
      pending.kind === "approval" &&
      typeof pending.detail.tool === "string" &&
      names.has(pending.detail.tool),
    reason,
  );
}
