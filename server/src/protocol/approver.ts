// 审批卡通道（批 5）：循环的 LoopApprover 面由中断通道承接——
// ask 类工具调用打开一个 approval 中断，审批者在前端卡片上裁决，
// 裁决经 resume 回到同一 run（run 内挂起模型，见 docs/protocol.md）。
// fail-closed 贯穿：不存在默认放行路径。等待超时＝拒绝（2026-11-28
// 用户改令）：deadline 到点 hub 自解——approval 落 reject 并带
// timeoutRejected 标记与人话 reason（超时未获批准、非用户亲手拒
// 绝），下方 reject 分支原样透传为 deny 并把标记带给管线落账；
// decision "timeout" 的落定只剩关服一条路（hub.close），经下方
// default 分支按 fail-closed 收尾。
import type { LoopApprovalDecision, LoopApprovalRequest, LoopApprover } from "../kernel/loop/types.js";
import { approvalTimeoutOverrideFor } from "./approval-timeout.js";
import type { InterruptHub } from "./interrupts.js";

/** 等待窗卫生：非有限/非正/超 setTimeout 上限一律视为未配置
 *  （hub 缺省兜底），不把 NaN/负数/1e308 递给 hub 抛错或溢出。 */
function cleanTimeoutMs(value: number | undefined): number | undefined {
  return value !== undefined && Number.isFinite(value) && value >= 1 && value <= 2_147_483_647
    ? Math.floor(value)
    : undefined;
}

function cleanApproverField(value: unknown): string | undefined {
  return typeof value === "string" &&
    value.length > 0 &&
    [...value].length <= 256 &&
    !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)
    ? value
    : undefined;
}

export class ProtocolApprover implements LoopApprover {
  private readonly hub: InterruptHub;
  private readonly timeoutMs: number | undefined;
  private readonly hostedTimeoutMs: number | undefined;

  constructor(
    hub: InterruptHub,
    options: { timeoutMs?: number; pendingTtlMs?: number; hostedTimeoutMs?: number } = {},
  ) {
    this.hub = hub;
    // pendingTtlMs 是 T-84 双时钟口径下的正名（待批 TTL），与旧名
    // timeoutMs 同义并存：新装配用新名，旧装配不破。
    this.timeoutMs = cleanTimeoutMs(options.pendingTtlMs) ?? cleanTimeoutMs(options.timeoutMs);
    // 托管形态等待窗（批三十三）：托管 actor 的审批经
    // approvalTimeoutOverrideFor 放长（缺省 30 分钟），本地形态不经
    // 此项——hostedTimeoutMs 只在传了装配覆盖值时才记，解析缺省
    // 在 approval-timeout.ts 一处。
    this.hostedTimeoutMs = cleanTimeoutMs(options.hostedTimeoutMs);
  }

  async decide(request: LoopApprovalRequest): Promise<LoopApprovalDecision> {
    // 双时钟同源：此处给 hub 的等待钟必须与管线给 guard 开票的
    // 待批钟同值——两边都经 approvalTimeoutOverrideFor 按 actor
    // 解析（管线侧见 tools/pipeline.ts 的 approvalPendingTtlFor）。
    const hostedOverride = approvalTimeoutOverrideFor(request.actor, this.hostedTimeoutMs);
    const effectiveTimeoutMs = hostedOverride ?? this.timeoutMs;
    const { promise } = this.hub.open({
      sessionId: request.sessionId,
      kind: "approval",
      detail: {
        // 管线侧调用 id（工具卡按此绑定）；模型侧 id 经卡片 message 关联。
        pipelineCallId: request.callId,
        tool: request.tool,
        source: request.source,
        args: request.args,
        argsDigest: request.argsDigest,
        summary: request.summary,
        // consent binding（T-84 批二）：实际呈现给人的摘要原文与其
        // 摘要并列入账——人批了什么，日后按 interruptId 可查可对。
        summaryShown: request.summary,
        ...(request.summaryDigest !== undefined
          ? { summaryDigest: request.summaryDigest }
          : {}),
        ...(request.effect !== undefined ? { effect: request.effect } : {}),
        ...(request.resourceVersion !== undefined
          ? { resourceVersion: request.resourceVersion }
          : {}),
        // 预审标注（批八，第十二批透传上卡）：只是建议——卡面带定性
        // 呈现，裁决仍只由人作出；标注本身不进 resume 校验面。
        ...(request.preReview !== undefined ? { preReview: request.preReview } : {}),
      },
      ...(effectiveTimeoutMs !== undefined ? { timeoutMs: effectiveTimeoutMs } : {}),
      ...(request.actor ? { actor: request.actor } : {}),
    });
    const resolution = await promise;
    const reason =
      typeof resolution.reason === "string" && resolution.reason.length > 0
        ? [...resolution.reason].slice(0, 2000).join("")
        : undefined;
    const approver = cleanApproverField(resolution.approver);
    switch (resolution.decision) {
      case "approve":
        return {
          decision: "allow",
          ...(reason !== undefined ? { reason } : {}),
          ...(approver !== undefined ? { approver } : {}),
        };
      case "edit": {
        // 编辑参数必须是普通对象：数组/字符串/标量不是参数表，
        // fail-closed 拒绝，不把畸形 editedArgs 递给执行器。
        const edited = resolution.editedArgs;
        if (!edited || typeof edited !== "object" || Array.isArray(edited)) {
          return {
            decision: "deny",
            reason: "approval edit did not carry an argument object; denied by default (fail-closed)",
          };
        }
        return {
          decision: "allow-edited",
          editedArgs: edited,
          ...(reason !== undefined ? { reason } : {}),
          ...(approver !== undefined ? { approver } : {}),
        };
      }
      case "reject":
        return {
          decision: "deny",
          reason: reason ?? "rejected by the approver",
          ...(approver !== undefined ? { approver } : {}),
          ...(resolution.timeoutRejected ? { timeoutRejected: true } : {}),
        };
      default:
        return {
          decision: "deny",
          reason: `approval interrupt resolved with "${resolution.decision}", which does not authorize execution; denied by default (fail-closed)`,
        };
    }
  }
}
