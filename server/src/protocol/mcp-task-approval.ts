// input_required -> approval card mapping, and decision -> task.
//
// The card payload matches the InterruptHub "approval" detail shape
// built in protocol/approver.ts (pipelineCallId/tool/source/args/
// argsDigest/summary/summaryShown/summaryDigest) so the existing
// frontend card renders it unchanged; mcpTask fields ride along for
// correlation. Semantics kept from tools/mcp.ts MRTR discipline:
// answering input is NOT approving a different call — the card is
// bound to the exact task + argsDigest it was issued for, and an
// edited-args approval must re-run policy (flagged, not silent).

import { createHash } from "node:crypto";
import {
  McpTaskError, auditFields,
  type CallerIdentity, type McpTaskRecord, type McpTaskService,
} from "../tools/mcp-tasks.js";
import type { CreatedElicitation } from "../tools/mcp-elicitation.js";

export function argsDigest(args: Record<string, unknown>): string {
  return createHash("sha256").update(stableStringify(args)).digest("hex");
}
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
  return `{${entries.join(",")}}`;
}

export interface ApprovalCardPayload {
  kind: "approval";
  detail: {
    pipelineCallId: string;
    tool: string;               // registry name mcp.<connectionId>.<tool>
    source: "mcp";
    args: Record<string, unknown>;
    argsDigest: string;
    summary: string;
    summaryShown: string;
    summaryDigest: string;
    mcpTask: {
      taskId: string;
      status: "input_required";
      connectionId: string;
      inputKind: "approval" | "elicitation-url";
      elicitationId?: string;
      /** Host the user will be sent to (elicitation-url only). The
       *  full URL is presented via the consent action, never stored
       *  in the card detail / event log. */
      urlHost?: string;
      expiresAt?: number;
    };
  };
  actor: { userId?: string; botId?: string };
  audit: Record<string, unknown>;
}

export function approvalCardForTask(
  record: McpTaskRecord,
  input: {
    args: Record<string, unknown>;
    summary: string;
    elicitation?: CreatedElicitation;
  },
): ApprovalCardPayload {
  if (record.status !== "input_required" || !record.inputRequest) {
    throw new McpTaskError(
      "task-not-input-required",
      `task ${record.taskId} is ${record.status}; approval cards are only issued for input_required tasks`,
    );
  }
  const digest = argsDigest(input.args);
  if (record.inputRequest.kind === "approval" && record.inputRequest.argsDigest !== digest) {
    throw new McpTaskError(
      "args-digest-mismatch",
      "card args do not match the digest the task parked with; refusing to issue a card for different arguments",
    );
  }
  const { caller } = record;
  return {
    kind: "approval",
    detail: {
      pipelineCallId: record.taskId,
      tool: `mcp.${caller.connectionId}.${caller.tool}`,
      source: "mcp",
      args: input.args,
      argsDigest: digest,
      summary: input.summary,
      summaryShown: input.summary,
      summaryDigest: createHash("sha256").update(input.summary).digest("hex"),
      mcpTask: {
        taskId: record.taskId,
        status: "input_required",
        connectionId: caller.connectionId,
        inputKind: record.inputRequest.kind,
        ...(input.elicitation
          ? {
              elicitationId: input.elicitation.elicitationId,
              urlHost: input.elicitation.urlHost,
              expiresAt: input.elicitation.expiresAt,
            }
          : {}),
      },
    },
    actor: {
      ...(caller.userId ? { userId: caller.userId } : {}),
      ...(caller.botId ? { botId: caller.botId } : {}),
    },
    audit: auditFields(record, "mcp/task-input-required", {
      inputKind: record.inputRequest.kind,
      argsDigest: digest,
    }),
  };
}

export type ApprovalDecision =
  | { decision: "approve"; approver?: string }
  | { decision: "edit"; editedArgs: Record<string, unknown>; approver?: string }
  | { decision: "reject"; reason?: string; approver?: string; timeoutRejected?: boolean }
  | { decision: "timeout" };

export interface DecisionOutcome {
  record: McpTaskRecord;
  /** edit approvals change execution args: policy must re-run before
   *  the resumed call executes (MRTR editedArgs discipline). */
  requiresPolicyRecheck: boolean;
  editedArgs?: Record<string, unknown>;
  audit: Record<string, unknown>;
}

/**
 * Apply a human decision to a parked task:
 * - approve        -> working (resume)
 * - edit           -> working + requiresPolicyRecheck (never silent)
 * - reject/timeout -> cancelled (fail-closed; timeout is recorded as
 *                     timeout, not dressed up as a human rejection)
 */
export async function applyApprovalDecision(
  service: McpTaskService,
  taskId: string,
  caller: CallerIdentity,
  decision: ApprovalDecision,
): Promise<DecisionOutcome> {
  const before = await service.get(taskId, caller);
  if (before.status !== "input_required") {
    throw new McpTaskError(
      "task-not-input-required",
      `task ${taskId} is ${before.status}; only input_required tasks accept approval decisions`,
    );
  }
  switch (decision.decision) {
    case "approve": {
      const record = await service.transition(taskId, caller, "working", {
        statusMessage: "input approved; resuming",
      });
      return { record, requiresPolicyRecheck: false, audit: auditFields(record, "mcp/task-approved", { approver: decision.approver ?? null }) };
    }
    case "edit": {
      const record = await service.transition(taskId, caller, "working", {
        statusMessage: "input approved with edited arguments; policy recheck required",
      });
      return {
        record,
        requiresPolicyRecheck: true,
        editedArgs: decision.editedArgs,
        audit: auditFields(record, "mcp/task-approved-edited", {
          approver: decision.approver ?? null,
          editedArgsDigest: argsDigest(decision.editedArgs),
        }),
      };
    }
    case "reject":
    case "timeout": {
      const timedOut = decision.decision === "timeout" || decision.timeoutRejected === true;
      const record = await service.transition(taskId, caller, "cancelled", {
        statusMessage: timedOut
          ? "approval window expired with no decision; task cancelled (timeout, not a human rejection)"
          : (decision.reason ?? "rejected by the approver"),
      });
      return {
        record,
        requiresPolicyRecheck: false,
        audit: auditFields(record, "mcp/task-approval-denied", {
          approver: decision.decision === "reject" ? (decision.approver ?? null) : null,
          timeoutRejected: timedOut,
        }),
      };
    }
  }
}
