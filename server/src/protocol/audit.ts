// 审批审计派生面（T-84 工作批二，C-09；规格稿 §5/§6.3）。
// 全部只读派生：数据只来自事件日志（tool/approval、protocol/
// interrupt、protocol/resume、approval/correction 四条流），不新建
// 存储、不写任何状态。口径钉死：审**拒绝率**，不审信心分数。
// 红线（治理定版）：纠正回流只产出「策略修订提议」——本模块的
// 提议是纯数据，框架没有任何代码路径会据此改动策略/评估标准/
// 权限边界；提议落不落，由人定。

import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { ApprovalEffect } from "../tools/types.js";

/* —— 队列呈现辅助：爆炸半径档位（规格稿 §4-1） —— */

export type BlastRadiusTier = "low" | "medium" | "high";

/**
 * 由效果派生三档：不可逆或 payment/delete → 高；外部写/发送/
 * 发布/执行类 → 中；其余（含无效果）→ 低。队列**不按档插队**
 * （规格稿 §4-2 定版：只加强提醒，避免队列饥饿）。
 */
export function blastRadiusTier(effect: ApprovalEffect | undefined): BlastRadiusTier {
  if (!effect) return "low";
  if (effect.irreversible || effect.kind === "payment" || effect.kind === "delete") return "high";
  if (
    effect.kind === "external-write" ||
    effect.kind === "send" ||
    effect.kind === "publish" ||
    effect.kind === "exec"
  ) {
    return "medium";
  }
  return "low";
}

/* —— 拒绝率审计（§5.2） —— */

export interface ToolApprovalStats {
  tool: string;
  /** 进入审批阶段的申请数（tool/approval 事件数）。 */
  requests: number;
  policyAllow: number;
  policyDeny: number;
  approve: number;
  edit: number;
  reject: number;
  /** 无人裁决超时（protocol/resume 的 timeout 与本工具中断配对）。 */
  timeout: number;
  /** 守卫拒绝（双时钟/资源版本/摘要绑定/政策变更）计数。 */
  guardDeny: number;
  /** 装配层拒绝（批七：无人值守 ask 改写等 by=assembly 裁决）——
   * 是装配裁决不是人裁决，单列不进人工拒绝率分子。 */
  assemblyDeny: number;
  /** 守卫拒绝码分布（码表见 approval-guard.ts）。 */
  guardCodes: Record<string, number>;
  approverError: number;
  unavailable: number;
  /** 人工裁决里的拒绝率：reject / (approve+edit+reject)；无人工裁决时为 null（不编数）。 */
  rejectionRate: number | null;
}

export interface ApproverStats {
  approver: string;
  decisions: number;
  approve: number;
  edit: number;
  reject: number;
  rejectionRate: number | null;
  editRate: number | null;
  /** 平均裁决时延（interrupt openedAt → resume resolvedAt 配对）；无配对样本时为 null。 */
  avgDecisionMs: number | null;
}

export interface SessionApprovalStats {
  sessionId: string;
  requests: number;
  interruptsOpened: number;
  timeouts: number;
  /**
   * loop306 P1-9 每任务审批次数：真人裁决数（approve+edit+
   * reject）——人实际被打扰点卡的次数，与 requests（含策略/
   * 自动放行事件）分开，疲劳治理验收读这一列。
   */
  humanDecisions: number;
  /** loop306 P1-9：记住选择自动放行数（同任务省下的卡）。 */
  rememberedAuto306: number;
  /** 超时率：超时高＝审批面没送达人，是运营信号不是安全信号。 */
  timeoutRate: number | null;
}

/**
 * 按运行模式分计（T-84 批七，U 规格 §2 增补）：拒绝率审计须按
 * mode 与裁决来源分开计——无人值守的改写 deny 是装配裁决，混
 * 进人工拒绝率会把人的裁决画像污染。无 mode 打标的事件（批七
 * 之前的存量）入 unknown，不猜测归属。
 */
export interface ModeApprovalStats {
  requests: number;
  approve: number;
  edit: number;
  reject: number;
  assemblyDeny: number;
  /** 该模式下的人工拒绝率：reject / (approve+edit+reject)；无人工裁决为 null。 */
  rejectionRate: number | null;
}

export interface ApprovalAudit {
  windowMs: number;
  since: number;
  byTool: Record<string, ToolApprovalStats>;
  byApprover: Record<string, ApproverStats>;
  bySession: Record<string, SessionApprovalStats>;
  byMode: Record<"attended" | "unattended" | "unknown", ModeApprovalStats>;
  totals: {
    requests: number;
    approve: number;
    edit: number;
    reject: number;
    timeout: number;
    guardDeny: number;
    assemblyDeny: number;
    /** loop306 P1-9：记住选择自动放行总数（省下的卡）。 */
    rememberedAuto306: number;
    /** 全局人工拒绝率基线（突变报警阈值待定标：首版只出数，见规格稿 §5.2）。 */
    rejectionRate: number | null;
  };
}

interface ToolAcc {
  requests: number;
  policyAllow: number;
  policyDeny: number;
  approve: number;
  edit: number;
  reject: number;
  timeout: number;
  guardDeny: number;
  guardCodes: Record<string, number>;
  assemblyDeny: number;
  approverError: number;
  unavailable: number;
}

function emptyToolAcc(): ToolAcc {
  return {
    requests: 0,
    policyAllow: 0,
    policyDeny: 0,
    approve: 0,
    edit: 0,
    reject: 0,
    timeout: 0,
    guardDeny: 0,
    guardCodes: {},
    assemblyDeny: 0,
    approverError: 0,
    unavailable: 0,
  };
}

function rate(numerator: number, denominator: number): number | null {
  return denominator > 0 ? numerator / denominator : null;
}

/**
 * 拒绝率派生（纯函数）：窗口缺省近 7 天（规格稿 §5.2 待核口径，
 * 首版定版于此）。同一日志重放恒得同数。
 */
export function deriveApprovalAudit(
  log: EventLog,
  options: { windowMs?: number; now?: number } = {},
): ApprovalAudit {
  const windowMs = options.windowMs ?? 7 * 24 * 60 * 60 * 1000;
  const now = options.now ?? Date.now();
  const since = now - windowMs;
  const inWindow = (event: SessionEvent): boolean => event.time >= since;

  const tools = new Map<string, ToolAcc>();
  const toolAcc = (tool: string): ToolAcc => {
    let acc = tools.get(tool);
    if (!acc) {
      acc = emptyToolAcc();
      tools.set(tool, acc);
    }
    return acc;
  };
  const sessions = new Map<string, { requests: number; interruptsOpened: number; timeouts: number; humanDecisions: number; rememberedAuto306: number }>();
  const sessionAcc = (sessionId: string) => {
    let acc = sessions.get(sessionId);
    if (!acc) {
      acc = { requests: 0, interruptsOpened: 0, timeouts: 0, humanDecisions: 0, rememberedAuto306: 0 };
      sessions.set(sessionId, acc);
    }
    return acc;
  };

  // 中断配对表：(会话, interruptId) → { tool, sessionId, openedAt }（timeout 归属与时延配对用）。
  // 键含会话：interruptId 只在会话内唯一、重启后会复用，裸 id 配对会把
  // 别会话/旧轮次的打开误配给本次落定（规范键式见 queue.ts interruptPairKey，
  // 本文件与 queue 互引成环故就地同式）。
  const interrupts = new Map<string, { tool?: string; sessionId: string; openedAt: number }>();
  for (const event of log.queryAudit({ type: EventTypes.ProtocolInterrupt })) {
    if (!inWindow(event)) continue;
    const data = event.data as {
      interruptId?: string;
      kind?: string;
      openedAt?: number;
      detail?: { tool?: unknown };
    };
    if (!data.interruptId || data.kind !== "approval") continue;
    const tool = typeof data.detail?.tool === "string" ? data.detail.tool : undefined;
    interrupts.set(`${event.sessionId}\n${data.interruptId}`, {
      ...(tool !== undefined ? { tool } : {}),
      sessionId: event.sessionId,
      openedAt: typeof data.openedAt === "number" ? data.openedAt : event.time,
    });
    sessionAcc(event.sessionId).interruptsOpened++;
  }

  const approvers = new Map<
    string,
    { decisions: number; approve: number; edit: number; reject: number; latencies: number[] }
  >();
  const approverAcc = (name: string) => {
    let acc = approvers.get(name);
    if (!acc) {
      acc = { decisions: 0, approve: 0, edit: 0, reject: 0, latencies: [] };
      approvers.set(name, acc);
    }
    return acc;
  };

  for (const event of log.queryAudit({ type: EventTypes.ProtocolResume })) {
    if (!inWindow(event)) continue;
    const data = event.data as {
      interruptId?: string;
      decision?: string;
      approver?: string;
      timeoutRejected?: boolean;
    };
    const opened = data.interruptId ? interrupts.get(`${event.sessionId}\n${data.interruptId}`) : undefined;
    // 超时落定两形态同归 timeout 计数、永不记到审批者头上：
    // decision "timeout"（非 approval 种类/关服），与 approval 到点
    // 自解的 reject＋timeoutRejected（2026-11-28 超时算拒绝）。
    if (data.decision === "timeout" || data.timeoutRejected === true) {
      if (opened?.tool) toolAcc(opened.tool).timeout++;
      sessionAcc(event.sessionId).timeouts++;
      continue;
    }
    if (data.approver && opened && typeof (event.data as { resolvedAt?: unknown }).resolvedAt === "number") {
      approverAcc(data.approver).latencies.push(
        (event.data as { resolvedAt: number }).resolvedAt - opened.openedAt,
      );
    }
  }

  let totalApprove = 0;
  let totalEdit = 0;
  let totalReject = 0;
  let totalGuardDeny = 0;
  let totalRememberedAuto306 = 0;
  let totalAssemblyDeny = 0;
  let totalRequests = 0;
  const modeAccs: Record<"attended" | "unattended" | "unknown", { requests: number; approve: number; edit: number; reject: number; assemblyDeny: number }> = {
    attended: { requests: 0, approve: 0, edit: 0, reject: 0, assemblyDeny: 0 },
    unattended: { requests: 0, approve: 0, edit: 0, reject: 0, assemblyDeny: 0 },
    unknown: { requests: 0, approve: 0, edit: 0, reject: 0, assemblyDeny: 0 },
  };
  for (const event of log.queryAudit({ type: EventTypes.ToolApproval })) {
    if (!inWindow(event)) continue;
    const data = event.data as {
      tool?: string;
      decision?: string;
      by?: string;
      code?: string;
      approver?: string;
      mode?: string;
    };
    if (typeof data.tool !== "string") continue;
    const acc = toolAcc(data.tool);
    acc.requests++;
    totalRequests++;
    sessionAcc(event.sessionId).requests++;
    // loop306 P1-9：记住选择放行与真人裁决分账——前者是省下
    // 的卡，后者是人被打扰的次数，两列同出才看得出疲劳治理
    // 是否真降了每任务审批次数且危险拦截不降。
    if (data.by === "remembered306" && data.decision === "allow") {
      sessionAcc(event.sessionId).rememberedAuto306++;
      totalRememberedAuto306++;
    }
    if (
      data.by === "approver" &&
      (data.code === "approved" || data.code === "approved-edited" || data.code === "rejected")
    ) {
      sessionAcc(event.sessionId).humanDecisions++;
    }
    const modeAcc =
      modeAccs[data.mode === "unattended" ? "unattended" : data.mode === "attended" ? "attended" : "unknown"];
    modeAcc.requests++;
    if (data.by === "assembly") {
      acc.assemblyDeny++;
      totalAssemblyDeny++;
      modeAcc.assemblyDeny++;
    }
    if (data.by === "policy") {
      if (data.decision === "allow") acc.policyAllow++;
      else acc.policyDeny++;
    } else if (data.by === "guard") {
      acc.guardDeny++;
      totalGuardDeny++;
      const code = data.code ?? "unknown";
      acc.guardCodes[code] = (acc.guardCodes[code] ?? 0) + 1;
    } else if (data.by === "none") {
      acc.unavailable++;
    } else if (data.by === "approver") {
      if (data.code === "approved") {
        acc.approve++;
        totalApprove++;
        modeAcc.approve++;
      } else if (data.code === "approved-edited") {
        acc.edit++;
        totalEdit++;
        modeAcc.edit++;
      } else if (data.code === "rejected") {
        acc.reject++;
        totalReject++;
        modeAcc.reject++;
      } else if (data.code === "approver-error") {
        acc.approverError++;
      }
      if (data.approver && (data.code === "approved" || data.code === "approved-edited" || data.code === "rejected")) {
        const a = approverAcc(data.approver);
        a.decisions++;
        if (data.code === "approved") a.approve++;
        else if (data.code === "approved-edited") a.edit++;
        else a.reject++;
      }
    }
  }

  const byTool: Record<string, ToolApprovalStats> = {};
  let totalTimeout = 0;
  for (const [tool, acc] of tools) {
    totalTimeout += acc.timeout;
    byTool[tool] = {
      tool,
      ...acc,
      rejectionRate: rate(acc.reject, acc.approve + acc.edit + acc.reject),
    };
  }
  const byApprover: Record<string, ApproverStats> = {};
  for (const [name, acc] of approvers) {
    byApprover[name] = {
      approver: name,
      decisions: acc.decisions,
      approve: acc.approve,
      edit: acc.edit,
      reject: acc.reject,
      rejectionRate: rate(acc.reject, acc.decisions),
      editRate: rate(acc.edit, acc.decisions),
      avgDecisionMs: acc.latencies.length
        ? acc.latencies.reduce((sum, v) => sum + v, 0) / acc.latencies.length
        : null,
    };
  }
  const bySession: Record<string, SessionApprovalStats> = {};
  for (const [sessionId, acc] of sessions) {
    bySession[sessionId] = {
      sessionId,
      requests: acc.requests,
      interruptsOpened: acc.interruptsOpened,
      timeouts: acc.timeouts,
      humanDecisions: acc.humanDecisions,
      rememberedAuto306: acc.rememberedAuto306,
      timeoutRate: rate(acc.timeouts, acc.interruptsOpened),
    };
  }
  const byMode = {} as ApprovalAudit["byMode"];
  for (const mode of ["attended", "unattended", "unknown"] as const) {
    const acc = modeAccs[mode];
    byMode[mode] = {
      ...acc,
      rejectionRate: rate(acc.reject, acc.approve + acc.edit + acc.reject),
    };
  }
  return {
    windowMs,
    since,
    byTool,
    byApprover,
    bySession,
    byMode,
    totals: {
      requests: totalRequests,
      approve: totalApprove,
      edit: totalEdit,
      reject: totalReject,
      timeout: totalTimeout,
      guardDeny: totalGuardDeny,
      assemblyDeny: totalAssemblyDeny,
      rememberedAuto306: totalRememberedAuto306,
      rejectionRate: rate(totalReject, totalApprove + totalEdit + totalReject),
    },
  };
}

/* —— 纠正回流：聚合提议（§6.3-2） —— */

export interface CorrectionProposal {
  tool: string;
  kind: "reject-with-reason" | "edit";
  /** 同类签名：edit＝被改字段集；reject＝规范化理由。 */
  signature: string;
  count: number;
  sampleReasons: string[];
  firstAt: number;
  lastAt: number;
  /**
   * 红线声明（数据自带，消费面不许省略）：提议只是提议——本派生
   * 不改任何策略，框架也没有据此自动改策略的代码路径。
   */
  policyMutation: "none-proposal-only";
}

function normalizeReason(reason: string): string {
  return reason.trim().toLowerCase().replace(/\s+/g, " ").slice(0, 80);
}

/**
 * 同类纠正聚合（纯函数）：同工具＋同签名（同被改字段集／同规范化
 * 理由）的纠正累计达阈值（缺省 3，待定标参数）即产出一条提议。
 * 阈值只决定「提议是否出现」，不触发任何自动动作。
 */
export function deriveCorrectionProposals(
  log: EventLog,
  options: { threshold?: number; windowMs?: number; now?: number } = {},
): CorrectionProposal[] {
  const threshold = options.threshold ?? 3;
  const windowMs = options.windowMs ?? 30 * 24 * 60 * 60 * 1000;
  const now = options.now ?? Date.now();
  const since = now - windowMs;
  const groups = new Map<string, CorrectionProposal & { reasons: Set<string> }>();
  for (const event of log.queryAudit({ type: EventTypes.ApprovalCorrection })) {
    if (event.time < since) continue;
    const data = event.data as {
      tool?: string;
      kind?: string;
      reason?: string;
      editedFields?: unknown;
    };
    if (typeof data.tool !== "string") continue;
    if (data.kind !== "reject-with-reason" && data.kind !== "edit") continue;
    const signature =
      data.kind === "edit"
        ? `fields:${Array.isArray(data.editedFields) ? [...data.editedFields].map(String).sort().join(",") : ""}`
        : `reason:${typeof data.reason === "string" ? normalizeReason(data.reason) : ""}`;
    const key = `${data.tool}::${data.kind}::${signature}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        tool: data.tool,
        kind: data.kind,
        signature,
        count: 0,
        sampleReasons: [],
        reasons: new Set(),
        firstAt: event.time,
        lastAt: event.time,
        policyMutation: "none-proposal-only",
      };
      groups.set(key, group);
    }
    group.count++;
    group.firstAt = Math.min(group.firstAt, event.time);
    group.lastAt = Math.max(group.lastAt, event.time);
    if (typeof data.reason === "string" && data.reason.trim()) group.reasons.add(data.reason.trim());
  }
  return [...groups.values()]
    .filter((group) => group.count >= threshold)
    .map(({ reasons, ...rest }) => ({ ...rest, sampleReasons: [...reasons].slice(0, 3) }))
    .sort((a, b) => b.count - a.count);
}

/* —— 预审标注对位（T-84 批八，G-57）：误判率审计 —— */

export interface PreReviewToolOutcomes {
  tool: string;
  /** 窗内该工具的预审标注总数（approval/pre-review 事件数）。 */
  annotations: number;
  suggestAllow: number;
  suggestDeny: number;
  /** 标注与人工裁决一致（建议通过∧批准/改后批，或建议拒绝∧拒绝）。 */
  agreed: number;
  /** 标注与人工裁决相悖（建议通过∧拒绝，或建议拒绝∧批准/改后批）。 */
  disagreed: number;
  /** 有建议但尚无人工裁决落账（待批/超时/守卫拦截等，不编数）。 */
  unactioned: number;
}

export interface PreReviewOutcomes {
  windowMs: number;
  since: number;
  byTool: Record<string, PreReviewToolOutcomes>;
  totals: Omit<PreReviewToolOutcomes, "tool">;
}

/**
 * 预审误判率派生（纯函数）：以 callId 把 approval/pre-review 标注
 * 与 tool/approval 的人工裁决（by=approver 三态）对位——预审入审
 * 计同表的落点（核销第四轮 G-57 前置）：建议准不准，事后按此表
 * 量。advice="none" 的标注只计 annotations，不进一致/相悖判定。
 */
export function derivePreReviewOutcomes(
  log: EventLog,
  options: { windowMs?: number; now?: number } = {},
): PreReviewOutcomes {
  const windowMs = options.windowMs ?? 30 * 24 * 60 * 60 * 1000;
  const now = options.now ?? Date.now();
  const since = now - windowMs;
  // 人工裁决按 callId 索引（approved/approved-edited/rejected）。
  const humanByCall = new Map<string, "approved" | "rejected">();
  for (const event of log.queryAudit({ type: EventTypes.ToolApproval })) {
    const data = event.data as { callId?: string; by?: string; code?: string };
    if (data.by !== "approver" || typeof data.callId !== "string") continue;
    if (data.code === "approved" || data.code === "approved-edited") {
      humanByCall.set(data.callId, "approved");
    } else if (data.code === "rejected") {
      humanByCall.set(data.callId, "rejected");
    }
  }
  const empty = (): Omit<PreReviewToolOutcomes, "tool"> => ({
    annotations: 0,
    suggestAllow: 0,
    suggestDeny: 0,
    agreed: 0,
    disagreed: 0,
    unactioned: 0,
  });
  const byTool = new Map<string, PreReviewToolOutcomes>();
  const totals = empty();
  for (const event of log.queryAudit({ type: EventTypes.ApprovalPreReview })) {
    if (event.time < since) continue;
    const data = event.data as { callId?: string; tool?: string; advice?: string };
    if (typeof data.tool !== "string" || typeof data.callId !== "string") continue;
    if (data.advice !== "suggest-allow" && data.advice !== "suggest-deny" && data.advice !== "none") continue;
    let acc = byTool.get(data.tool);
    if (!acc) {
      acc = { tool: data.tool, ...empty() };
      byTool.set(data.tool, acc);
    }
    acc.annotations++;
    totals.annotations++;
    if (data.advice === "none") continue;
    if (data.advice === "suggest-allow") {
      acc.suggestAllow++;
      totals.suggestAllow++;
    } else {
      acc.suggestDeny++;
      totals.suggestDeny++;
    }
    const human = humanByCall.get(data.callId);
    if (human === undefined) {
      acc.unactioned++;
      totals.unactioned++;
    } else if ((data.advice === "suggest-allow") === (human === "approved")) {
      acc.agreed++;
      totals.agreed++;
    } else {
      acc.disagreed++;
      totals.disagreed++;
    }
  }
  return { windowMs, since, byTool: Object.fromEntries(byTool), totals };
}
