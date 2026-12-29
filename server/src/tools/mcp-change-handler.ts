// R-1 双面作废装配处理器（T-84 批十六）：MCP 工具定义哈希 diff
// 触发（registerMcpServer/refreshMcpServer 的 onToolsChanged）后，
// 在同一点调两边作废——信任授予（TrustService.noteToolsChanged）
// 与未决审批卡（invalidateApprovalsForTools），并把处置全程落
// tools/definitions-changed 账。批十三 R-1 的未接线点在此收口：
// 此前 noteToolsChanged 与 invalidateApprovalsForTools 只有定义
// ＋测试、无生产调用点。
//
// 与主流缺省的差异（FM-05，文案纪律）：Claude Code 等主流 harness
// 收到 list_changed 只静默刷新、失败保留旧表，**没有任何一家在
// 定义变更时作废在途审批**（FM R1 总结论）。我方治理轨的作废重
// 出是比主流更严的**治理轨自选纪律**，不是行业通例——本文件与
// 对外文案都不许称通例。双轨分别行事（批四十一改读策略旋钮，
// 不再按姿态标签分支）：
// - approval=default（治理轨）：定义变/删的工具——信任授予作废
//   回 T0＋pending 提议 supersede、未决审批卡作废（等待方以
//   reject＋作废缘由落定，须对新定义重出卡）；
// - approval=relaxed（自由轨）：审批面放宽、装配通常不接信任面，
//   静默刷新即可（注册表已由 mcp.ts 刷新完毕），本处理器只落账
//   不作废。
// 触发判据永远是哈希 diff 的结果（info 由 diff 算出），不是「收
// 到了通知」——通知只是机会触发（FM-01/FM-03 两道防线分工）。
// 新增工具（added）不在作废集内：它没有旧定义、没有旧卡旧授予
// 可废；作废集＝changed ∪ removed。

import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { invalidateApprovalsForTools, type InterruptHub } from "../protocol/interrupts.js";
import type { TrustService } from "../protocol/trust.js";
import type { GovernancePolicy } from "../runtime/policy.js";
import type { McpToolsChangedInfo } from "./mcp.js";

export interface McpToolsChangedHandlerDeps {
  log: EventLog;
  /** 治理轨的信任面；free 装配或未接信任时缺省（该面不作废）。 */
  trust?: TrustService;
  /** 治理轨的审批中断面；缺省时该面不作废。 */
  hub?: InterruptHub;
  /**
   * 治理策略（批四十一贯通）：作废纪律读 approval 旋钮——default
   * 才作废，relaxed 只落账；事件账仍记 posture 作装配出处。
   */
  policy: GovernancePolicy;
  /** 事件分片（缺省 "system"，与 registerMcpServer 的缺省同口径）。 */
  sessionId?: string;
}

export interface McpToolsChangedDisposition {
  /** 实际作废集（changed ∪ removed，完整注册名）。 */
  affected: string[];
  /** 被作废的未决审批卡 id（governed＋hub 在场时）。 */
  invalidatedApprovals: string[];
  /** 信任作废迁移条数（governed＋trust 在场时）。 */
  trustTransitions: number;
}

/**
 * 造 R-1 回调：签名与 RegisterMcpServerOptions.onToolsChanged 对位，
 * 可由装配层直接传入 registerMcpServer，或经 tools 插件的
 * attachMcpToolsChangedHandler 晚绑定（server-main 的生产路径）。
 * 处理器自身不抛错：某一面作废失败不许连坐另一面与刷新本体——
 * 失败面以 disposition 缺省值＋事件账为准（账先行原则下，处置
 * 事实以 tools/definitions-changed 事件为审计出处）。
 */
export function createMcpToolsChangedHandler(
  deps: McpToolsChangedHandlerDeps,
): (info: McpToolsChangedInfo) => McpToolsChangedDisposition {
  return (info) => {
    const affected = [...new Set([...info.changed, ...info.removed])];
    let invalidatedApprovals: string[] = [];
    let trustTransitions = 0;
    if (deps.policy.approval === "default" && affected.length > 0) {
      if (deps.trust) {
        trustTransitions = deps.trust.noteToolsChanged(affected, "mcp-tools-changed").length;
      }
      if (deps.hub) {
        invalidatedApprovals = invalidateApprovalsForTools(
          deps.hub,
          affected,
          "tool definitions changed (mcp-tools-changed): approvals issued against the previous definitions are void; re-issue the approval against the new definitions",
        );
      }
    }
    deps.log.append(deps.sessionId ?? "system", EventTypes.ToolsDefinitionsChanged, {
      serverId: info.serverId,
      added: info.added,
      removed: info.removed,
      changed: info.changed,
      fingerprint: info.fingerprint,
      previousFingerprint: info.previousFingerprint,
      posture: deps.policy.posture,
      affected,
      invalidatedApprovals,
      trustTransitions,
    });
    return { affected, invalidatedApprovals, trustTransitions };
  };
}
