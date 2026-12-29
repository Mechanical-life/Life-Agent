// 协议层持久状态（T-84 工作批二，FW-01）：node:sqlite 单库文件
// （Node 内置、零新运行时依赖），脚手架照 memory/store.ts 的落表
// 模式：schema 带版本号（PRAGMA user_version）、迁移在事务内逐步
// 执行、高于已知的版本响亮抛错。
// 存什么：进程内存态丢不起的四类状态——审批票据（ApprovalGuard）、
// 未决中断（InterruptHub）、动作账本（ActionLedger）、作业记录
// （JobRegistry）。选型结论（规格稿 §8-4/5＋调度裁定）：状态面跟随
// 仓内落表 store 模式，不另起事件流基建；事件日志仍是审计事实源
// （裁决/纠正/提醒都入日志），本库只担「按 key 查询＋重启恢复」，
// 两者不互为副本、不存在双写同一事实。
// 纪律：本库只存元数据与摘要——参数正文、密钥、凭据值永不入此库
// （summaryShown 是审批卡面的人话摘要，属可呈现面，与参数正文有别）。

import { DatabaseSync } from "node:sqlite";
import { openSqliteStore } from "../runtime/sqlite-store.js"; /* D94 */
import type { ActorRef } from "../kernel/events.js";
import type { DispatchResult } from "../kernel/loop/types.js";
import type { JobRecordSnapshot } from "../kernel/jobs.js";
import type { DispatchTaskRecord } from "../dispatch/persistent-runtime.js";
import type { CachedAgentCard, ExternalAgentRecord } from "../dispatch/external-agents.js";
import type { ExternalDelegationHandle } from "../kernel/team-dispatch.js";
import type { ApprovalTicketSnapshot, Mandate } from "./approval-guard.js";
import type { PendingInterruptRecord } from "./interrupts.js";
import type { ToolInvocationRecord, ToolInvocationResult } from "./tool-invocations.js";
import type { ActionRecord, ActionState } from "./action-types.js"; /* D23 */
export type { ActionRecord, ActionState }; /* D23: 定义迁 action-types 叶，导出面不变 */

export const PROTOCOL_SCHEMA_VERSION = 7;

export class ProtocolStoreError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(code + ": " + message);
    this.name = "ProtocolStoreError";
    this.code = code;
  }
}

interface ActionRow {
  action_id: string;
  approval_id: string | null;
  session_id: string;
  tool: string;
  source: string;
  args_digest: string;
  idempotency_key: string;
  state: string;
  provider_ref: string | null;
  supports_probe: number;
  intent_at: number;
  outcome_at: number | null;
  outcome_detail_json: string | null;
  via: string | null;
}

function toAction(row: ActionRow): ActionRecord {
  return {
    actionId: row.action_id,
    ...(row.approval_id !== null ? { approvalId: row.approval_id } : {}),
    sessionId: row.session_id,
    tool: row.tool,
    source: row.source,
    argsDigest: row.args_digest,
    idempotencyKey: row.idempotency_key,
    state: row.state as ActionState,
    ...(row.provider_ref !== null ? { providerRef: row.provider_ref } : {}),
    supportsProbe: row.supports_probe === 1,
    intentAt: row.intent_at,
    ...(row.outcome_at !== null ? { outcomeAt: row.outcome_at } : {}),
    ...(row.outcome_detail_json !== null
      ? { outcomeDetail: JSON.parse(row.outcome_detail_json) as Record<string, unknown> }
      : {}),
    ...(row.via !== null ? { via: row.via as "exec" | "probe" | "recovery" } : {}),
  };
}

const MIGRATIONS: readonly { version: number; up: (db: DatabaseSync) => void }[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(`
        CREATE TABLE approval_tickets (
          call_id TEXT PRIMARY KEY,
          session_id TEXT,
          state TEXT NOT NULL,
          resource_version TEXT,
          issued_at INTEGER NOT NULL,
          pending_expires_at INTEGER NOT NULL,
          execution_deadline INTEGER,
          approved_args_digest TEXT,
          summary_digest TEXT,
          summary_shown TEXT,
          approver TEXT,
          mandate_json TEXT,
          updated_at INTEGER NOT NULL
        );
        CREATE TABLE pending_interrupts (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          kind TEXT NOT NULL,
          opened_at INTEGER NOT NULL,
          deadline INTEGER NOT NULL,
          detail_json TEXT NOT NULL,
          actor_json TEXT
        );
        CREATE TABLE action_ledger (
          action_id TEXT PRIMARY KEY,
          approval_id TEXT,
          session_id TEXT NOT NULL,
          tool TEXT NOT NULL,
          source TEXT NOT NULL,
          args_digest TEXT NOT NULL,
          idempotency_key TEXT NOT NULL UNIQUE,
          state TEXT NOT NULL,
          provider_ref TEXT,
          supports_probe INTEGER NOT NULL DEFAULT 0,
          intent_at INTEGER NOT NULL,
          outcome_at INTEGER,
          outcome_detail_json TEXT,
          via TEXT
        );
        CREATE INDEX action_ledger_state ON action_ledger(state);
        CREATE INDEX action_ledger_session ON action_ledger(session_id);
        CREATE TABLE job_records (
          id TEXT PRIMARY KEY,
          owner TEXT NOT NULL,
          state TEXT NOT NULL,
          submitted_at INTEGER NOT NULL,
          settled_at INTEGER,
          meta_json TEXT,
          error_text TEXT
        );
      `);
    },
  },
  {
    // v2（2026-11-22 旧口径）：票据 parked 标记落盘。2026-11-28
    // 「超时算拒绝」后 parked 语义退役——本列保留在表结构里兼容
    // 旧库（迁移只增不删），代码不再读写。
    version: 2,
    up: (db) => {
      db.exec(`ALTER TABLE approval_tickets ADD COLUMN parked INTEGER NOT NULL DEFAULT 0`);
    },
  },
  {
    // v3（A2A P2）：分派任务落盘——清一期欠账「A2A 任务存内存、
    // 编号可猜」：任务记录（order 快照/状态/结果/归属/线态变迁
    // 账）进本表，id 为 task_＋128 位随机。整行 JSON 存 order 与
    // result（形状由 dispatch 层校验，store 只管存取）。
    version: 3,
    up: (db) => {
      db.exec(`
        CREATE TABLE dispatch_tasks (
          task_id TEXT PRIMARY KEY,
          order_json TEXT NOT NULL,
          state TEXT NOT NULL,
          result_json TEXT,
          input_prompt TEXT,
          subject TEXT,
          origin TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          observed_json TEXT NOT NULL DEFAULT '[]'
        );
        CREATE INDEX dispatch_tasks_subject ON dispatch_tasks(subject, created_at);
        CREATE INDEX dispatch_tasks_state ON dispatch_tasks(state);
      `);
    },
  },
  {
    // v4（MCP 二期 2C）：一次性工具执行记录——invocation 按 id
    // 独立存档（归属/工具/参数/状态/结果），支撑 ext tools scope
    // 的逐调用结果与等待态查询。参数正文入本表是执行事实本身
    // （与动作账本同级），凭据类参数由管线护栏在入账前遮盖的
    // 既有纪律不变（本表存的是调用方提交的原始参数，调用方即
    // 归属主体本人，无第三方凭据经此面提交的合法路径）。
    version: 4,
    up: (db) => {
      db.exec(`
        CREATE TABLE tool_invocations (
          invocation_id TEXT PRIMARY KEY,
          tool TEXT NOT NULL,
          args_json TEXT NOT NULL,
          owner_user_id TEXT NOT NULL,
          bot_id TEXT,
          session_id TEXT NOT NULL,
          origin TEXT,
          state TEXT NOT NULL,
          result_json TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX tool_invocations_state ON tool_invocations(state);
        CREATE INDEX tool_invocations_owner ON tool_invocations(owner_user_id, created_at);
      `);
    },
  },
  {
    // v5（A2A 出站协作批）：外部 agent 注册表——运营者登记的对端
    // 名册（ref/名字/卡面地址/凭据引用/启停＋卡面缓存摘要）。凭据
    // 纪律沿本库总则：auth_ref 只存保险库条目名（引用），凭据值
    // 永不入此库；卡面只存摘要（名/技能/RPC 地址）与文档哈希，
    // 卡面正文不整存。
    version: 5,
    up: (db) => {
      db.exec(`
        CREATE TABLE external_agents (
          ref TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          card_url TEXT NOT NULL,
          auth_ref TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          cached_card_json TEXT,
          card_fetched_at INTEGER,
          card_digest TEXT,
          card_error TEXT,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    },
  },
  {
    // v6（注册表接线批）：external_agents 加归属列——经站点网关
    // 登记的条目钉登记账号（框架 actor 形 "bw:<站点uid>"），存量
    // 与本地登记条目为 NULL（运营者条目）。归属只决定管理面作用
    // 域与委派可见性，不改变卡面/凭据纪律（auth_ref 仍只存引用）。
    version: 6,
    up: (db) => {
      db.exec(`ALTER TABLE external_agents ADD COLUMN owner_id TEXT;`);
    },
  },
  {
    // v7（出站真机修复批）：外部委派句柄登记——远端 task id →
    // 委派单/目标 ref/发起主体的映射落盘，进程重启后
    // delegation_result 仍能按句柄重建执行口续查远端终局
    // （修 1.8.20 已知边界「外部句柄仅进程内可查」）。只存元
    // 数据：远端 task id 是对方系统里的任务号，凭据与任务正
    // 文永不入此表（本库总则）。
    version: 7,
    up: (db) => {
      db.exec(`
        CREATE TABLE external_delegation_handles (
          task_id TEXT PRIMARY KEY,
          order_id TEXT NOT NULL,
          target_ref TEXT NOT NULL,
          user_id TEXT,
          created_at INTEGER NOT NULL
        );
      `);
    },
  },
];

export class ProtocolStore {
  private readonly db: DatabaseSync;
  readonly schemaVersion: number;

  constructor(dir: string) {
    const opened = openSqliteStore({
      dir, file: "protocol.db", label: "protocol",
      schemaVersion: PROTOCOL_SCHEMA_VERSION, migrations: MIGRATIONS,
      makeError: (code, message) => new ProtocolStoreError(code, message),
    });
    this.db = opened.db;
    this.schemaVersion = opened.schemaVersion;
  }

  close(): void {
    this.db.close();
  }

  /* —— 审批票据 —— */

  saveTicket(ticket: ApprovalTicketSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO approval_tickets (call_id, session_id, state, resource_version, issued_at, pending_expires_at, execution_deadline, approved_args_digest, summary_digest, summary_shown, approver, mandate_json, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(call_id) DO UPDATE SET session_id=excluded.session_id, state=excluded.state, resource_version=excluded.resource_version, execution_deadline=excluded.execution_deadline, approved_args_digest=excluded.approved_args_digest, summary_digest=excluded.summary_digest, summary_shown=excluded.summary_shown, approver=excluded.approver, mandate_json=excluded.mandate_json, updated_at=excluded.updated_at`,
      )
      .run(
        ticket.callId,
        ticket.sessionId ?? null,
        ticket.state,
        ticket.resourceVersion ?? null,
        ticket.issuedAt,
        ticket.pendingExpiresAt,
        ticket.executionDeadline ?? null,
        ticket.approvedArgsDigest ?? null,
        ticket.summaryDigest ?? null,
        ticket.summaryShown ?? null,
        ticket.approver ?? null,
        ticket.mandate ? JSON.stringify(ticket.mandate) : null,
        Date.now(),
      );
  }

  loadTickets(): ApprovalTicketSnapshot[] {
    const rows = this.db
      .prepare("SELECT * FROM approval_tickets")
      .all() as unknown as Record<string, unknown>[];
    return rows.map((row) => ({
      callId: row.call_id as string,
      ...(row.session_id !== null ? { sessionId: row.session_id as string } : {}),
      state: row.state as ApprovalTicketSnapshot["state"],
      ...(row.resource_version !== null
        ? { resourceVersion: row.resource_version as string }
        : {}),
      issuedAt: row.issued_at as number,
      pendingExpiresAt: row.pending_expires_at as number,
      ...(row.execution_deadline !== null
        ? { executionDeadline: row.execution_deadline as number }
        : {}),
      ...(row.approved_args_digest !== null
        ? { approvedArgsDigest: row.approved_args_digest as string }
        : {}),
      ...(row.summary_digest !== null ? { summaryDigest: row.summary_digest as string } : {}),
      ...(row.summary_shown !== null ? { summaryShown: row.summary_shown as string } : {}),
      ...(row.approver !== null ? { approver: row.approver as string } : {}),
      ...(row.mandate_json !== null
        ? { mandate: JSON.parse(row.mandate_json as string) as Mandate }
        : {}),
    }));
  }

  /* —— 未决中断 —— */

  savePendingInterrupt(record: PendingInterruptRecord): void {
    this.db
      .prepare(
        `INSERT INTO pending_interrupts (id, session_id, kind, opened_at, deadline, detail_json, actor_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET detail_json=excluded.detail_json`,
      )
      .run(
        record.id,
        record.sessionId,
        record.kind,
        record.openedAt,
        record.deadline,
        JSON.stringify(record.detail),
        record.actor ? JSON.stringify(record.actor) : null,
      );
  }

  removePendingInterrupt(id: string): void {
    this.db.prepare("DELETE FROM pending_interrupts WHERE id = ?").run(id);
  }

  loadPendingInterrupts(): PendingInterruptRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM pending_interrupts ORDER BY opened_at")
      .all() as unknown as Record<string, unknown>[];
    return rows.map((row) => ({
      id: row.id as string,
      sessionId: row.session_id as string,
      kind: row.kind as PendingInterruptRecord["kind"],
      openedAt: row.opened_at as number,
      deadline: row.deadline as number,
      detail: JSON.parse(row.detail_json as string) as Record<string, unknown>,
      ...(row.actor_json !== null
        ? { actor: JSON.parse(row.actor_json as string) as ActorRef }
        : {}),
    }));
  }

  /* —— 动作账本 —— */

  insertAction(record: ActionRecord): void {
    this.db
      .prepare(
        `INSERT INTO action_ledger (action_id, approval_id, session_id, tool, source, args_digest, idempotency_key, state, provider_ref, supports_probe, intent_at, outcome_at, outcome_detail_json, via)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.actionId,
        record.approvalId ?? null,
        record.sessionId,
        record.tool,
        record.source,
        record.argsDigest,
        record.idempotencyKey,
        record.state,
        record.providerRef ?? null,
        record.supportsProbe ? 1 : 0,
        record.intentAt,
        record.outcomeAt ?? null,
        record.outcomeDetail ? JSON.stringify(record.outcomeDetail) : null,
        record.via ?? null,
      );
  }

  updateAction(record: ActionRecord): void {
    this.db
      .prepare(
        `UPDATE action_ledger SET state=?, provider_ref=?, outcome_at=?, outcome_detail_json=?, via=? WHERE action_id=?`,
      )
      .run(
        record.state,
        record.providerRef ?? null,
        record.outcomeAt ?? null,
        record.outcomeDetail ? JSON.stringify(record.outcomeDetail) : null,
        record.via ?? null,
        record.actionId,
      );
  }

  getAction(actionId: string): ActionRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM action_ledger WHERE action_id = ?")
      .get(actionId) as unknown as ActionRow | undefined;
    return row ? toAction(row) : undefined;
  }

  getActionByIdempotencyKey(idempotencyKey: string): ActionRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM action_ledger WHERE idempotency_key = ?")
      .get(idempotencyKey) as unknown as ActionRow | undefined;
    return row ? toAction(row) : undefined;
  }

  listActions(filter: { sessionId?: string; state?: ActionState } = {}): ActionRecord[] {
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filter.sessionId !== undefined) {
      clauses.push("session_id = ?");
      params.push(filter.sessionId);
    }
    if (filter.state !== undefined) {
      clauses.push("state = ?");
      params.push(filter.state);
    }
    const where = clauses.length ? ` WHERE ${clauses.join(" AND ")}` : "";
    const rows = this.db
      .prepare(`SELECT * FROM action_ledger${where} ORDER BY intent_at`)
      .all(...(params as never[])) as unknown as ActionRow[];
    return rows.map(toAction);
  }

  /* —— 作业记录 —— */

  saveJobRecord(record: JobRecordSnapshot): void {
    this.db
      .prepare(
        `INSERT INTO job_records (id, owner, state, submitted_at, settled_at, meta_json, error_text)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET state=excluded.state, settled_at=excluded.settled_at, meta_json=excluded.meta_json, error_text=excluded.error_text`,
      )
      .run(
        record.id,
        record.owner,
        record.state,
        record.submittedAt,
        record.settledAt ?? null,
        record.metaJson ?? null,
        record.errorText ?? null,
      );
  }

  loadJobRecords(): JobRecordSnapshot[] {
    const rows = this.db
      .prepare("SELECT * FROM job_records ORDER BY submitted_at")
      .all() as unknown as Record<string, unknown>[];
    return rows.map((row) => ({
      id: row.id as string,
      owner: row.owner as string,
      state: row.state as JobRecordSnapshot["state"],
      submittedAt: row.submitted_at as number,
      ...(row.settled_at !== null ? { settledAt: row.settled_at as number } : {}),
      ...(row.meta_json !== null ? { metaJson: row.meta_json as string } : {}),
      ...(row.error_text !== null ? { errorText: row.error_text as string } : {}),
    }));
  }

  /* —— 分派任务（A2A P2，dispatch_tasks）：实现 dispatch 层的
   * DispatchTaskStore 缝——整行 upsert、按 id 取、按主体分页、
   * 非终局枚举（启动恢复用）。order/result 以 JSON 整存（形状
   * 由 dispatch 层校验，本层不解释）。 —— */

  putDispatchTask(record: DispatchTaskRecord): void {
    this.db
      .prepare(
        `INSERT INTO dispatch_tasks (task_id, order_json, state, result_json, input_prompt, subject, origin, created_at, updated_at, observed_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(task_id) DO UPDATE SET order_json=excluded.order_json, state=excluded.state,
           result_json=excluded.result_json, input_prompt=excluded.input_prompt, subject=excluded.subject,
           origin=excluded.origin, updated_at=excluded.updated_at, observed_json=excluded.observed_json`,
      )
      .run(
        record.taskId,
        JSON.stringify(record.order),
        record.state,
        record.result !== undefined ? JSON.stringify(record.result) : null,
        record.inputPrompt ?? null,
        record.subject ?? null,
        record.origin,
        record.createdAt,
        record.updatedAt,
        JSON.stringify(record.observedStates),
      );
  }

  getDispatchTask(taskId: string): DispatchTaskRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM dispatch_tasks WHERE task_id = ?")
      .get(taskId) as unknown as Record<string, unknown> | undefined;
    return row ? toDispatchTask(row) : undefined;
  }

  listDispatchTasksBySubject(subject: string, limit: number, offset: number): DispatchTaskRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM dispatch_tasks WHERE subject = ? ORDER BY created_at DESC LIMIT ? OFFSET ?",
      )
      .all(subject, limit, offset) as unknown as Record<string, unknown>[];
    return rows.map(toDispatchTask);
  }

  listNonTerminalDispatchTasks(): DispatchTaskRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM dispatch_tasks WHERE state NOT IN ('completed', 'failed', 'canceled', 'rejected') ORDER BY created_at",
      )
      .all() as unknown as Record<string, unknown>[];
    return rows.map(toDispatchTask);
  }

  /* —— 一次性工具执行记录（MCP 二期 2C，tool_invocations）：
   * 实现 ToolInvocationStore 缝——整行 upsert、按 id 取、
   * running 枚举（启动恢复用）。 —— */

  putToolInvocation(record: ToolInvocationRecord): void {
    this.db
      .prepare(
        `INSERT INTO tool_invocations (invocation_id, tool, args_json, owner_user_id, bot_id, session_id, origin, state, result_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(invocation_id) DO UPDATE SET state=excluded.state,
           result_json=excluded.result_json, updated_at=excluded.updated_at`,
      )
      .run(
        record.invocationId,
        record.tool,
        JSON.stringify(record.args),
        record.ownerUserId,
        record.botId ?? null,
        record.sessionId,
        record.origin ?? null,
        record.state,
        record.result !== undefined ? JSON.stringify(record.result) : null,
        record.createdAt,
        record.updatedAt,
      );
  }

  getToolInvocation(invocationId: string): ToolInvocationRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM tool_invocations WHERE invocation_id = ?")
      .get(invocationId) as unknown as Record<string, unknown> | undefined;
    return row ? toToolInvocation(row) : undefined;
  }

  listRunningToolInvocations(): ToolInvocationRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM tool_invocations WHERE state = 'running' ORDER BY created_at")
      .all() as unknown as Record<string, unknown>[];
    return rows.map(toToolInvocation);
  }

  /* —— 外部 agent 注册表（A2A 出站协作批，external_agents）：
   * 实现 dispatch/external-agents 的 ExternalAgentStore 缝——
   * 整行 upsert、按 ref 取、全量列（按登记序）、删除。 —— */

  putExternalAgent(record: ExternalAgentRecord): void {
    this.db
      .prepare(
        `INSERT INTO external_agents (ref, owner_id, name, card_url, auth_ref, enabled, cached_card_json, card_fetched_at, card_digest, card_error, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(ref) DO UPDATE SET owner_id=excluded.owner_id, name=excluded.name, card_url=excluded.card_url,
           auth_ref=excluded.auth_ref, enabled=excluded.enabled,
           cached_card_json=excluded.cached_card_json, card_fetched_at=excluded.card_fetched_at,
           card_digest=excluded.card_digest, card_error=excluded.card_error,
           updated_at=excluded.updated_at`,
      )
      .run(
        record.ref,
        record.ownerId ?? null,
        record.name,
        record.cardUrl,
        record.authRef ?? null,
        record.enabled ? 1 : 0,
        record.cachedCard !== undefined ? JSON.stringify(record.cachedCard) : null,
        record.cardFetchedAt ?? null,
        record.cardDigest ?? null,
        record.cardError ?? null,
        record.createdAt,
        record.updatedAt,
      );
  }

  getExternalAgent(ref: string): ExternalAgentRecord | undefined {
    const row = this.db
      .prepare("SELECT * FROM external_agents WHERE ref = ?")
      .get(ref) as unknown as Record<string, unknown> | undefined;
    return row ? toExternalAgent(row) : undefined;
  }

  listExternalAgents(): ExternalAgentRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM external_agents ORDER BY created_at")
      .all() as unknown as Record<string, unknown>[];
    return rows.map(toExternalAgent);
  }

  deleteExternalAgent(ref: string): boolean {
    const result = this.db.prepare("DELETE FROM external_agents WHERE ref = ?").run(ref);
    return Number(result.changes) > 0;
  }

  /* —— 外部委派句柄登记（出站真机修复批，external_delegation_
   * handles）：实现 kernel/team-dispatch 的
   * ExternalDelegationHandleStore 缝——提交时落一条、按远端
   * task id 取回。行数随外部委派量线性增长、每行仅四个短字
   * 段，终局后保留（取回终局结果正是它的用途），不设自动清
   * 理（量级与 external_agents 同级，运营面可按 created_at
   * 人工清旧行）。 —— */

  putExternalDelegationHandle(handle: ExternalDelegationHandle): void {
    this.db
      .prepare(
        `INSERT INTO external_delegation_handles (task_id, order_id, target_ref, user_id, created_at)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(task_id) DO UPDATE SET order_id=excluded.order_id, target_ref=excluded.target_ref,
           user_id=excluded.user_id, created_at=excluded.created_at`,
      )
      .run(
        handle.taskId,
        handle.orderId,
        handle.targetBotId,
        handle.userId ?? null,
        handle.createdAt,
      );
  }

  getExternalDelegationHandle(taskId: string): ExternalDelegationHandle | undefined {
    const row = this.db
      .prepare("SELECT * FROM external_delegation_handles WHERE task_id = ?")
      .get(taskId) as unknown as Record<string, unknown> | undefined;
    if (!row) return undefined;
    return {
      taskId: row.task_id as string,
      orderId: row.order_id as string,
      targetBotId: row.target_ref as string,
      ...(row.user_id !== null && row.user_id !== undefined
        ? { userId: row.user_id as string }
        : {}),
      createdAt: row.created_at as number,
    };
  }
}

function toExternalAgent(row: Record<string, unknown>): ExternalAgentRecord {
  return {
    ref: row.ref as string,
    ...(row.owner_id !== null && row.owner_id !== undefined
      ? { ownerId: row.owner_id as string }
      : {}),
    name: row.name as string,
    cardUrl: row.card_url as string,
    ...(row.auth_ref !== null ? { authRef: row.auth_ref as string } : {}),
    enabled: Number(row.enabled) === 1,
    ...(row.cached_card_json !== null
      ? { cachedCard: JSON.parse(row.cached_card_json as string) as CachedAgentCard }
      : {}),
    ...(row.card_fetched_at !== null ? { cardFetchedAt: row.card_fetched_at as number } : {}),
    ...(row.card_digest !== null ? { cardDigest: row.card_digest as string } : {}),
    ...(row.card_error !== null ? { cardError: row.card_error as string } : {}),
    createdAt: row.created_at as number,
    updatedAt: row.updated_at as number,
  };
}

function toToolInvocation(row: Record<string, unknown>): ToolInvocationRecord {
  return {
    invocationId: row.invocation_id as string,
    tool: row.tool as string,
    args: JSON.parse(row.args_json as string) as Record<string, unknown>,
    ownerUserId: row.owner_user_id as string,
    ...(row.bot_id !== null ? { botId: row.bot_id as string } : {}),
    sessionId: row.session_id as string,
    ...(row.origin !== null ? { origin: row.origin as string } : {}),
    state: row.state as ToolInvocationRecord["state"],
    ...(row.result_json !== null
      ? { result: JSON.parse(row.result_json as string) as ToolInvocationResult }
      : {}),
    createdAt: row.created_at as number,
    updatedAt: row.updated_at as number,
  };
}

function toDispatchTask(row: Record<string, unknown>): DispatchTaskRecord {
  return {
    taskId: row.task_id as string,
    order: JSON.parse(row.order_json as string) as DispatchTaskRecord["order"],
    state: row.state as DispatchTaskRecord["state"],
    ...(row.result_json !== null
      ? { result: JSON.parse(row.result_json as string) as DispatchResult }
      : {}),
    ...(row.input_prompt !== null ? { inputPrompt: row.input_prompt as string } : {}),
    ...(row.subject !== null ? { subject: row.subject as string } : {}),
    origin: row.origin as string,
    createdAt: row.created_at as number,
    updatedAt: row.updated_at as number,
    observedStates: JSON.parse((row.observed_json as string) ?? "[]") as string[],
  };
}
