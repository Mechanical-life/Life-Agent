/**
 * 决策地图派生（P-马28）：把一个会话日志里的「拍板点」抽成一条
 * 时间线——谁在什么时候批了/拒了什么、计划被批还是被拒、作用域
 * 被授予、回滚到哪个检查点、会话从哪岔出。纯函数、纯日志派生，
 * 与 run-review 的全量回放分工：回放不丢事件，地图只留裁决点。
 *
 * 收录口径（v1，逐项可核）：
 * - protocol/resume：中断裁决（人工或超时自动 deny），approver
 *   与 userSummary 原样带出；
 * - loop/plan-approved / loop/plan-rejected：计划卡裁决；
 * - loop/scope-granted：作用域授予（unit＋tool＋approver）；
 * - loop/rollback：回滚落点（checkpointId）；
 * - session/forked：分支来源（from）。
 * 不收录：tool/approval 的策略段裁决（审计面 audit.ts 已有统计
 * 口径，地图只记改变走向的拍板，避免双账）与 approval/list-changed
 * （在系统会话 sys.approval-list、不属任何单一会话，治理面另有
 * 呈现）。
 */
import { EventTypes, type SessionEvent } from "../kernel/events.js";

export type DecisionKind = "approval" | "plan" | "scope" | "rollback" | "fork";

export interface DecisionMapEntry {
  seq: number;
  time: number;
  kind: DecisionKind;
  /** 裁决结果原词（approve/reject/approved/granted/…），呈现面按词译。 */
  outcome: string;
  /** 对象标签（中断 kind、工具名、planId、检查点 id、源会话 id）。 */
  label?: string;
  /** 裁决者（事件 data.approver 优先，其次事件 actor 的 userId）。 */
  actor?: string;
  /** 用户可读摘要（resume 的 userSummary 等），无则缺省。 */
  summary?: string;
}

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v ? v : undefined;

export function deriveDecisionMap(events: readonly SessionEvent[]): { decisions: DecisionMapEntry[] } {
  const decisions: DecisionMapEntry[] = [];
  for (const event of events) {
    const d = (event.data ?? {}) as Record<string, unknown>;
    const actor = str(d.approver) ?? str(event.actor?.userId);
    const entry = (kind: DecisionKind, outcome: string): DecisionMapEntry => {
      const base: DecisionMapEntry = { seq: event.seq, time: event.time, kind, outcome };
      if (actor) base.actor = actor;
      return base;
    };
    switch (event.type) {
      case EventTypes.ProtocolResume: {
        const e = entry("approval", str(d.decision) ?? "resolved");
        const label = str(d.kind);
        if (label) e.label = label;
        const summary = str(d.userSummary);
        if (summary) e.summary = summary;
        decisions.push(e);
        break;
      }
      case EventTypes.LoopPlanApproved: {
        const e = entry("plan", "approved");
        const label = str(d.planId);
        if (label) e.label = label;
        decisions.push(e);
        break;
      }
      case EventTypes.LoopPlanRejected: {
        const e = entry("plan", "rejected");
        const label = str(d.planId);
        if (label) e.label = label;
        decisions.push(e);
        break;
      }
      case EventTypes.LoopScopeGranted: {
        const e = entry("scope", "granted");
        const label = str(d.tool) ?? str(d.unit);
        if (label) e.label = label;
        decisions.push(e);
        break;
      }
      case EventTypes.LoopRollback: {
        const e = entry("rollback", "rolled-back");
        const label = str(d.checkpointId);
        if (label) e.label = label;
        decisions.push(e);
        break;
      }
      case EventTypes.SessionForked: {
        const e = entry("fork", "forked");
        const label = str(d.from);
        if (label) e.label = label;
        decisions.push(e);
        break;
      }
      default:
        break;
    }
  }
  return { decisions };
}
