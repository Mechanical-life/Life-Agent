// 已批动作防重放账本（T-84 工作批二，C-17＋C-10；规格稿 §2）。
// 存在的理由（实测）：主流框架「批准→崩溃→恢复」后已批准的付款
// 每一轮都执行两次——批准只证明「可以做」，不证明「做了没有」。
// 本账本把每个外部写动作的生命周期落成可查询的状态机：
//   (无) → intent → executing → done / not-done / unknown
//   intent → voided（批准被作废/过期，执行前）
// 硬规则（fail-closed，逐条有测试钉住）：
// 1. 写账先行：intent 落盘成功后才许调用 executor；落盘失败＝不执行
//    （管线侧据此 deny，见 tools/pipeline.ts 的接线）。
// 2. executing 无 outcome 的条目在重启对账时一律转 unknown，永不
//    自动重跑——这是 C-17 的核心防线。
// 3. unknown 的唯一出路是探查（provider 状态）或人工：查实→done/
//    not-done（via:probe）；不可查→留在人工队列。账本自身不提供
//    任何「重试执行」的方法——重提只能由人以新 actionId 发起。
// 4. done 是终态：任何迁移试图改写终态都响亮抛错。
// 持久面是 ProtocolStore 的 action_ledger 表（落表 store 选型）。
import { createHash } from "node:crypto";
import type { ActionLedgerStore, ActionRecord, ActionState } from "./action-types.js"; /* D23 */

export type { ActionRecord, ActionState } from "./action-types.js"; /* D23 */

export class ActionLedgerError extends Error {
  readonly code: "duplicate-action" | "unknown-action" | "illegal-transition" | "probe-unsupported";
  constructor(code: ActionLedgerError["code"], message: string) {
    super(message);
    this.name = "ActionLedgerError";
    this.code = code;
  }
}

/**
 * 幂等键派生（规格稿 §2.2 定版）：经审批的动作绑「批准＋被批准
 * 参数摘要」——同一批准重提同参数恒同键，provider 侧据此去重；
 * 策略直放的动作绑「会话＋调用＋参数摘要」。
 */
export function deriveIdempotencyKey(input: {
  approvalId?: string;
  sessionId: string;
  callId: string;
  argsDigest: string;
}): string {
  const material = input.approvalId
    ? `${input.approvalId}:${input.argsDigest}`
    : `${input.sessionId}:${input.callId}:${input.argsDigest}`;
  return createHash("sha256").update(material).digest("hex");
}

const TERMINAL: ReadonlySet<ActionState> = new Set(["done", "not-done", "voided"]);

export interface ActionIntentInput {
  actionId: string;
  approvalId?: string;
  sessionId: string;
  tool: string;
  source: string;
  /** 与审批记录的 approvedArgsDigest 一致（最终执行参数摘要）。 */
  argsDigest: string;
  idempotencyKey?: string;
  supportsProbe?: boolean;
}

export class ActionLedger {
  private readonly store: ActionLedgerStore;

  constructor(store: ActionLedgerStore) /* D23 */ {
    this.store = store;
  }

  /**
   * 写账先行：执行前落 intent。同 actionId 或同 idempotencyKey
   * 已存在即响亮抛错——重复进入执行路径在账本层就被拦下（管线
   * 对已 done 的同 callId 另有跳过执行的收尾，见 pipeline）。
   */
  beginIntent(input: ActionIntentInput): ActionRecord {
    const idempotencyKey =
      input.idempotencyKey ??
      deriveIdempotencyKey({
        ...(input.approvalId !== undefined ? { approvalId: input.approvalId } : {}),
        sessionId: input.sessionId,
        callId: input.actionId,
        argsDigest: input.argsDigest,
      });
    if (this.store.getAction(input.actionId)) {
      throw new ActionLedgerError(
        "duplicate-action",
        `action "${input.actionId}" is already recorded; refusing to record it twice`,
      );
    }
    const existing = this.store.getActionByIdempotencyKey(idempotencyKey);
    if (existing) {
      throw new ActionLedgerError(
        "duplicate-action",
        `idempotency key already recorded by action "${existing.actionId}" (state: ${existing.state}); refusing a second execution path for the same approved effect`,
      );
    }
    const record: ActionRecord = {
      actionId: input.actionId,
      ...(input.approvalId !== undefined ? { approvalId: input.approvalId } : {}),
      sessionId: input.sessionId,
      tool: input.tool,
      source: input.source,
      argsDigest: input.argsDigest,
      idempotencyKey,
      state: "intent",
      supportsProbe: input.supportsProbe ?? false,
      intentAt: Date.now(),
    };
    this.store.insertAction(record);
    return record;
  }

  /** 执行开始：intent → executing。崩溃在此之后即落入 unknown 面。 */
  markExecuting(actionId: string): ActionRecord {
    return this.transition(actionId, ["intent"], (record) => {
      record.state = "executing";
    });
  }

  /** 执行器明确成功：executing → done（终态）。 */
  markDone(
    actionId: string,
    outcome: { providerRef?: string; detail?: Record<string, unknown>; via?: "exec" | "probe" } = {},
  ): ActionRecord {
    return this.transition(actionId, ["executing"], (record) => {
      record.state = "done";
      record.outcomeAt = Date.now();
      record.via = outcome.via ?? "exec";
      if (outcome.providerRef !== undefined) record.providerRef = outcome.providerRef;
      if (outcome.detail !== undefined) record.outcomeDetail = outcome.detail;
    });
  }

  /** 执行器明确失败（未发出/被拒）：executing（或未及执行的 intent）→ not-done（终态）。 */
  markNotDone(
    actionId: string,
    outcome: { code?: string; detail?: Record<string, unknown>; via?: "exec" | "probe" } = {},
  ): ActionRecord {
    return this.transition(actionId, ["intent", "executing"], (record) => {
      record.state = "not-done";
      record.outcomeAt = Date.now();
      record.via = outcome.via ?? "exec";
      record.outcomeDetail = {
        ...(outcome.code !== undefined ? { code: outcome.code } : {}),
        ...(outcome.detail ?? {}),
      };
    });
  }

  /**
   * 结果不明（崩溃/超时/断连，「可能已成功」）：executing → unknown。
   * unknown 不是失败——它唯一的出路是 resolveByProbe 或人工处置。
   */
  markUnknown(actionId: string, outcome: { reason: string; detail?: Record<string, unknown> }): ActionRecord {
    return this.transition(actionId, ["executing"], (record) => {
      record.state = "unknown";
      record.outcomeAt = Date.now();
      record.outcomeDetail = { reason: outcome.reason, ...(outcome.detail ?? {}) };
    });
  }

  /** 执行前作废（批准过期/被作废）：intent → voided（终态）。 */
  markVoided(actionId: string, reason: string): ActionRecord {
    return this.transition(actionId, ["intent"], (record) => {
      record.state = "voided";
      record.outcomeAt = Date.now();
      record.outcomeDetail = { reason };
    });
  }

  /**
   * 探查回填：unknown → done/not-done（via:probe）。工具未声明
   * supportsProbe 时响亮拒绝——不可探查的动作不许假装查过。
   */
  resolveByProbe(
    actionId: string,
    probed: "done" | "not-done",
    detail?: Record<string, unknown>,
  ): ActionRecord {
    const record = this.mustGet(actionId);
    if (record.state !== "unknown") {
      throw new ActionLedgerError(
        "illegal-transition",
        `action "${actionId}" is ${record.state}; only unknown actions can be probe-resolved`,
      );
    }
    if (!record.supportsProbe) {
      throw new ActionLedgerError(
        "probe-unsupported",
        `action "${actionId}" used a tool without status-probe support; it stays in the manual queue`,
      );
    }
    record.state = probed;
    record.outcomeAt = Date.now();
    record.via = "probe";
    if (detail !== undefined) {
      record.outcomeDetail = { ...(record.outcomeDetail ?? {}), probe: detail };
    }
    this.store.updateAction(record);
    return record;
  }

  /**
   * 重启对账（装配侧启动时调用一次）：executing 无 outcome 的条目
   * 一律转 unknown（reason: crash-during-exec），**永不自动重跑**；
   * intent 条目保持 intent（批准可能也已随进程死去，由票据面对账，
   * 账本不替它决定）。返回本次转 unknown 的条目与当前全部人工
   * 队列（unknown）条目。
   */
  recover(): { turnedUnknown: ActionRecord[]; manualQueue: ActionRecord[] } {
    const turnedUnknown: ActionRecord[] = [];
    for (const record of this.store.listActions({ state: "executing" })) {
      record.state = "unknown";
      record.outcomeAt = Date.now();
      record.via = "recovery";
      record.outcomeDetail = {
        ...(record.outcomeDetail ?? {}),
        reason: "crash-during-exec",
      };
      this.store.updateAction(record);
      turnedUnknown.push(record);
    }
    return { turnedUnknown, manualQueue: this.store.listActions({ state: "unknown" }) };
  }

  get(actionId: string): ActionRecord | undefined {
    return this.store.getAction(actionId);
  }

  byIdempotencyKey(idempotencyKey: string): ActionRecord | undefined {
    return this.store.getActionByIdempotencyKey(idempotencyKey);
  }

  /** 人工队列：全部 unknown 条目（带齐字段与未知原因，等人处置）。 */
  manualQueue(): ActionRecord[] {
    return this.store.listActions({ state: "unknown" });
  }

  list(filter: { sessionId?: string; state?: ActionState } = {}): ActionRecord[] {
    return this.store.listActions(filter);
  }

  private mustGet(actionId: string): ActionRecord {
    const record = this.store.getAction(actionId);
    if (!record) {
      throw new ActionLedgerError("unknown-action", `no action recorded as "${actionId}"`);
    }
    return record;
  }

  private transition(
    actionId: string,
    from: readonly ActionState[],
    mutate: (record: ActionRecord) => void,
  ): ActionRecord {
    const record = this.mustGet(actionId);
    if (TERMINAL.has(record.state) || !from.includes(record.state)) {
      throw new ActionLedgerError(
        "illegal-transition",
        `action "${actionId}" is ${record.state}; cannot transition from it here`,
      );
    }
    mutate(record);
    this.store.updateAction(record);
    return record;
  }
}
