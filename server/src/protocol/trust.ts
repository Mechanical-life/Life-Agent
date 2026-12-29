/**
 * 挣得的自治（Earned Autonomy）· 信任档位派生与晋升/降级规则
 *
 * 与规格 spec-earned-autonomy-draft.md 的逐条对位（§ 号为规格节号）。
 *
 * 核心纪律（§3.1）：信任不是一个可写字段。本模块不存、也无处可改
 * 一个「信任分」；(作用域, 动作类型) 的现行档位一律由事件流折叠
 * 派生——证据侧来自 tool/invoke、tool/approval（by=approver 的
 * approved/approved-edited/rejected、by=trust 的自动执行标记）、
 * tool/result 三态与 trust/reversion 回标事件；状态侧来自
 * trust/proposal、trust/grant、trust/transition 事件。同一日志在
 * 任何时刻重放得到同一结果，重启可重建（§3.5）。
 *
 * 决策面只有两条（§3.2/§3.4）：
 *   - 自动收紧：incident/冻结由本服务的事件反应即时落
 *     trust/transition（demote/freeze），不需要人批准；
 *   - 人工放宽：晋升只经「提议→人授予」两步，授予（TrustGrant）
 *     只由 decideProposal 在服务端注入的已认证身份下产生；
 *     提议本身不是授予，系统任何路径都不自动授予。
 *
 * 管线对位（§4.3）：求值顺序是策略层（ToolPipeline 的
 * ToolPolicy.evaluate）deny → allow → ask；本模块只在 ask 分支被
 * 咨询，allow 的动作根本不进入本机制，deny 不被任何档位翻案。
 * 本判定只决定「问不问人」——返回 auto 的调用仍照常走沙箱、
 * ActionLedger 写账先行与三态收尾（审批事件 by=trust 可回指）。
 *
 * 档位（§3.2）：T0 受监督（现状：逐件审批）；T1 抽检（服务端随机
 * 抽中仍走既有审批与账本、未抽中免 ask 自动执行）；T2 包络内自动
 * （包络外含无包络一律落回 ask）。晋升单位是动作类型键
 * ActionTypeKey{tool, source, effectKind}，不存在「按 Agent 整体」
 * 的信任。双轨（GovernancePolicy GOVERNED/FREE）只改变策略层问
 * 不问，档位与永不晋升清单在两轨一致（§4.3）。
 *
 * 永不晋升清单（§6）落成 neverPromoteReason 的代码级硬门：命中者
 * 不生成提议、checkCall 恒 ask、人工误提交的 grant 在校验层被拒
 * 并记审计注记。N-3/N-4/N-6 依赖工具定义声明（ToolDef.neverPromote），
 * N-7 在 supportsStatusProbe 成为真能力后自动解除。
 *
 * 与规格的两处显式口径（报告同步说明）：
 *   1. 来源封顶：ApprovalPolicy 的既有硬规则写明 MCP/plugin 来源
 *      工具「逐次审批、无常设授权」（sandbox/policy.ts），信任自
 *      动执行与之直接冲突——v1 对 source=mcp/plugin 一律封顶
 *      （neverPromoteReason 返回 "external-source-cap"），自治只对
 *      builtin 来源生效。若要放开外部来源，先改那条硬规则的口径。
 *   2. 提议 supersede 口径：规格 §3.4 写「新证据刷新即 supersede」
 *      ——字面执行会让每件干净调用都换一条提议（审批面噪声）。
 *      本实现为：pending 提议在资格保持期间保留（证据快照以生成
 *      时为准，人授予时以 grant 的 basis 重新落账当时的计数）；
 *      资格丧失（incident/冻结/命中清单/工具变更）才 supersede。
 *
 * 无人值守衔接（§8.5 已裁定）：无人值守件不产晋升证据（计数折叠
 * 剔除 unattended 标记件）；无人值守求值只认 T2 包络内自动
 * （checkCall 的 unattended 入参），T1 等同 T0。
 */

import { randomBytes } from "node:crypto";
import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import { UNKNOWN_FAILURE_CODES } from "./unknown-failure-codes.js"; /* D24 */
import type { ApprovalEffect, ToolDef } from "../tools/types.js";

/** 信任域事件的保留分片（与 JobRegistry 的保留会话同族）。 */
export const TRUST_LEDGER_SESSION = "sys.trust";

/* —— 动作类型键与档位（规格 §3.2） —— */

/**
 * 动作类型键＝晋升/降级的最小单位。tool 用工具名；source 是工具
 * 注册来源（builtin/mcp/plugin，与 ToolInvoke 事件的 source 同
 * 词表）；effectKind 是效果类别（ApprovalEffect.kind 的词表：
 * external-write/payment/send/delete/publish/exec/other）——同工具
 * 不同效果类别因此是独立键（§3.2 例：读与写的信任分开挣）。
 */
export interface ActionTypeKey {
  tool: string;
  source: string;
  effectKind: string;
}

export function actionTypeKeyId(key: ActionTypeKey): string {
  return `${key.tool} ${key.source} ${key.effectKind}`;
}

function scopeKeyId(key: ActionTypeKey, scope: string): string {
  return `${scope} ${actionTypeKeyId(key)}`;
}

export type TrustTier = "T0" | "T1" | "T2";

/**
 * 信任作用域（§3.5 待定标的定版）：bot 身份在场时按 bot 隔离
 * （`bot:<botId>`，与 JobRegistry 的 owner 口径一致）；无 bot 身份
 * 时退到会话（`session:<sessionId>`）。可注入替换。
 */
export function defaultTrustScope(input: { actor?: ActorRef; sessionId: string }): string {
  return input.actor?.botId ? `bot:${input.actor.botId}` : `session:${input.sessionId}`;
}

/* —— 包络（规格 §3.3） —— */

/**
 * T2 包络：授予时由人划定，全部条件 AND；任一不满足即包络外。
 * 金额以十进制字符串表达、比较走精确十进制（禁浮点）。
 */
export interface TrustEnvelope {
  /** 金额上限（同币种才可比；effect 无金额而包络有上限＝包络外，fail-closed）。 */
  amountCap?: { amount: string; currency: string };
  /** 目标白名单（子串匹配 effect.target；effect 无 target 而包络有名单＝包络外）。 */
  targetPattern?: string;
  /** 效果类别白名单（缺省＝仅授予键自身的 effectKind）。 */
  effectKinds?: readonly string[];
  /** 单日自动执行件数上限（件数由调用方按当日计数传入判定，见 envelopeAllows 的 dailyCount）。 */
  dailyAutoCap?: number;
}

/** 包络判定（纯函数）：true=包络内可自动；false=落回 ask（不是拒绝）。 */
export function envelopeAllows(
  envelope: TrustEnvelope | undefined,
  effect: ApprovalEffect | undefined,
  dailyCount = 0,
): boolean {
  if (!envelope) return false; // 无包络的 T2 不自动（§3.3：包络是 T2 授予的必填部分，缺失按未授予处理）
  const kinds = envelope.effectKinds;
  const kind = effect?.kind ?? "other";
  if (kinds && kinds.length > 0 && !kinds.includes(kind)) return false;
  if (envelope.amountCap) {
    if (!effect || effect.amount === undefined) return false;
    // 币种必须一致才可比（ApprovalEffect.amount 自带币种）；
    // 不一致＝包络外（fail-closed，不猜汇率）。
    if (effect.amount.currency !== envelope.amountCap.currency) return false;
    const cmp = compareDecimal(effect.amount.amount, envelope.amountCap.amount);
    if (cmp === undefined || cmp > 0) return false;
  }
  if (envelope.targetPattern !== undefined) {
    if (!effect?.target) return false;
    if (!effect.target.includes(envelope.targetPattern)) return false;
  }
  if (envelope.dailyAutoCap !== undefined && dailyCount >= envelope.dailyAutoCap) return false;
  return true;
}

/** 十进制字符串精确比较：-1/0/1；任一不是合法十进制 → undefined。 */
export function compareDecimal(a: string, b: string): number | undefined {
  const pa = parseDecimal(a);
  const pb = parseDecimal(b);
  if (!pa || !pb) return undefined;
  const scale = Math.max(pa.scale, pb.scale);
  const va = pa.sign * pa.units * 10n ** BigInt(scale - pa.scale);
  const vb = pb.sign * pb.units * 10n ** BigInt(scale - pb.scale);
  return va < vb ? -1 : va > vb ? 1 : 0;
}

function parseDecimal(raw: string): { sign: bigint; units: bigint; scale: number } | undefined {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(raw.trim());
  if (!match) return undefined;
  const frac = match[3] ?? "";
  return {
    sign: match[1] === "-" ? -1n : 1n,
    units: BigInt(match[2] + frac),
    scale: frac.length,
  };
}

/* —— 授予 / 提议 / 迁移记录（规格 §3.4/§5.4） —— */

export interface TrustGrant {
  grantId: string;
  key: ActionTypeKey;
  scope: string;
  fromTier: TrustTier;
  toTier: "T1" | "T2";
  /** T1 必填并记账（T2 无抽检语义、缺省）。 */
  sampleRate?: number;
  /** T2 的包络（授予时划定；T1 授予可预置、升 T2 时可改）。 */
  envelope?: TrustEnvelope;
  /** 协议层以已认证身份注入（AuthContext.userId），agent/模型无从伪造。 */
  grantedBy: string;
  grantedAt: number;
  proposalId: string;
  /** 授予依据快照：当时的派生计数（审计可回指事件流复算核对）。 */
  basis: {
    streak?: number;
    reviewed?: number;
    clean?: number;
    incidents?: number;
    sampledClean?: number;
    sampledTotal?: number;
    windowFrom: number;
    windowTo: number;
  };
  note?: string;
}

export type TrustProposalStatus = "pending" | "granted" | "denied" | "expired" | "superseded";

export interface TrustProposal {
  proposalId: string;
  key: ActionTypeKey;
  scope: string;
  fromTier: TrustTier;
  toTier: "T1" | "T2";
  /** 生成时的证据快照（给审批者的实数，不给信心分）。 */
  evidence: {
    streak: number;
    reviewed: number;
    clean: number;
    incidents: number;
    sampledClean: number;
    sampledTotal: number;
  };
  createdAt: number;
  status: TrustProposalStatus;
}

export type TrustTransitionKind = "grant" | "demote" | "freeze" | "unfreeze" | "invalidate";

/** 迁移原因码（规格 §5.4）。开放字符串，下列为内置码表。 */
export const TRUST_REASON_CODES = [
  "granted",
  "manual-demote",
  "manual-freeze",
  "manual-unfreeze",
  "incident-reversion",
  "incident-unknown",
  "incident-bad-args",
  "repeat-incidents",
  "sample-corrected",
  "unknown-unresolved-freeze",
  "effect-derivation-changed",
  "tool-def-changed",
  "proposal-eligibility-lost",
] as const;

export interface TrustTransition {
  key: ActionTypeKey;
  scope: string;
  fromTier: TrustTier;
  toTier: TrustTier;
  kind: TrustTransitionKind;
  reasonCode: string;
  /** system＝事件触发的自动收紧；human＝人工通道（恒带身份，见事件 actor）。 */
  by: "system" | "human";
  at: number;
  detail?: Record<string, unknown>;
}

export type TrustErrorCode =
  | "unknown-proposal"
  | "proposal-not-pending"
  | "proposal-expired"
  | "tier-mismatch"
  | "never-promotable"
  | "invalid-sample-rate"
  | "invalid-envelope"
  | "invalid-demotion"
  | "already-frozen"
  | "not-frozen"
  | "identity-required";

export class TrustError extends Error {
  readonly code: TrustErrorCode;
  constructor(code: TrustErrorCode, message: string) {
    super(message);
    this.name = "TrustError";
    this.code = code;
  }
}

/* —— 永不晋升清单（规格 §6）：代码级硬门 —— */

/**
 * 元动作工具名基线（N-5）：改权限/策略/评估标准/信任授予本身的
 * 工具永不晋升——自治不许碰自己的缰绳（与框架红线「评估标准与
 * 权限边界 human-only」同源）。判定口径：全名相等，或工具名以
 * 「.<名字>」/「/<名字>」结尾，或末段与单段名相等（命名空间
 * 前缀不作绕行，如 admin.policy.set 命中 policy.set）。
 */
export const META_ACTION_TOOL_NAMES: readonly string[] = [
  "trust.grant",
  "trust.decide",
  "policy.set",
  "policy.update",
  "permissions.set",
  "permission.grant",
  "approval.policy",
  "eval.criteria",
  "evaluation.criteria",
  "governance.policy",
  "mandate.issue",
];

/**
 * 永不晋升判定（纯函数）。返回命中原因码（undefined=未命中）：
 *   external-source-cap —— 来源封顶（见文件头口径 1，非规格 N 条）
 *   N-5 meta-action / N-3 production / N-4 structural / N-6 credentials
 *   N-1 payment / N-2 irreversible-destructive / N-7 unprobable-irreversible
 *   N-8 effect-other
 * effect 缺省时只按 key 与工具定义判定（提议生成面）；带 effect 时
 * 追加效果侧判定（求值面/授予面）。
 */
export function neverPromoteReason(input: {
  key: ActionTypeKey;
  toolDef?: ToolDef;
  effect?: ApprovalEffect;
  extraMetaToolNames?: readonly string[];
}): string | undefined {
  const { key } = input;
  if (key.source === "mcp" || key.source === "plugin") return "external-source-cap";
  const names = [...META_ACTION_TOOL_NAMES, ...(input.extraMetaToolNames ?? [])];
  const tail = key.tool.split(/[./]/).pop() ?? key.tool;
  const metaHit = names.some(
    (name) =>
      key.tool === name ||
      key.tool.endsWith(`.${name}`) ||
      key.tool.endsWith(`/${name}`) ||
      tail === name,
  );
  if (metaHit) return "N-5";
  const declared = input.toolDef?.neverPromote ?? [];
  if (declared.includes("production")) return "N-3";
  if (declared.includes("structural")) return "N-4";
  if (declared.includes("credentials")) return "N-6";
  // N-1：动钱类——效果类别为 payment，或效果携带金额（带金额的
  // 对外转账/发送在 ApprovalEffect 里就是 amount 在场）一律落此条。
  if (key.effectKind === "payment") return "N-1";
  if (input.effect?.kind === "payment") return "N-1";
  if (input.effect?.amount !== undefined) return "N-1";
  // N-7 与 N-2 的分工：同为不可逆，N-7 是「连事后核实手段都没有」
  // （工具未声明 supportsStatusProbe），更严、先判；N-2 是可核实但
  // 不可逆的删除/对外发布语义。两者拦截效果相同，只是原因码不同。
  // N-7 在工具补齐探查能力后自动解除（判定自然落到 N-2 或放行）。
  if (
    input.toolDef &&
    input.toolDef.supportsStatusProbe !== true &&
    input.effect?.irreversible === true
  ) {
    return "N-7";
  }
  // N-2：不可逆的删除与对外发布（delete/publish 语义）。只有键级
  // 信息时（提议面）按类别直接落条；有效果实例时以不可逆标记为准
  // （可撤销的软删不落此条）。
  const destructiveKind =
    key.effectKind === "delete" ||
    key.effectKind === "publish" ||
    input.effect?.kind === "delete" ||
    input.effect?.kind === "publish";
  if (destructiveKind && (input.effect === undefined || input.effect.irreversible === true)) {
    return "N-2";
  }
  // N-8：效果不可分类。
  if (key.effectKind === "other") return "N-8";
  if (input.effect && input.effect.kind === "other") return "N-8";
  return undefined;
}

/**
 * 持久授权排除判定（呈现面 grantExcludedReason 的唯一来源）：返回
 * "N-8" 当且仅当本次调用的永不晋升理由恰为 never-auto-class——
 * 与 N-8 类级任务授权的覆盖集同源（同一判定函数，不另立名单）。
 * 语义是「持久授权排除」：这类动作点「始终允许」不落持久、只降级
 * 本任务放行；不是 grant 全面排除（本任务放行已开）。
 */
export function persistentGrantExcludedReason(input: {
  key: ActionTypeKey;
  toolDef?: ToolDef;
  effect?: ApprovalEffect;
  extraMetaToolNames?: readonly string[];
}): "N-8" | undefined {
  return neverPromoteReason(input) === "N-8" ? "N-8" : undefined;
}

/* —— 证据折叠：事件流 → 逐调用骨架 —— */

interface CallFold {
  callId: string;
  tool?: string;
  source: string;
  /** 决策（approver 人工三态 / trust 自动）。 */
  decision?: "approved" | "approved-edited" | "rejected" | "auto";
  decisionBy?: "approver" | "trust";
  decisionCode?: string;
  decidedAt?: number;
  decidedSeq?: number;
  /** 该件是 T1 抽检抽中的样本（管线在审批事件上打的标）。 */
  sampled?: boolean;
  effectKind?: string;
  invokeAt?: number;
  outcome?: "done" | "not-done" | "unknown";
  resultAt?: number;
  resultSeq?: number;
  resultCode?: string;
  reverted?: boolean;
  revertedAt?: number;
  revertedSeq?: number;
  revertedBy?: string;
}

interface CallGroup {
  key: ActionTypeKey;
  scope: string;
  calls: Map<string, CallFold>;
  /** 该 (键, 范围) 的迁移屏障（streak 清零点与冻结区间，来自 trust/transition）。 */
  barriers: { at: number; seq: number; kind: TrustTransitionKind }[];
}

/**
 * 把证据事件折成逐调用骨架（计数与反应的共用底座）：
 *   tool/invoke 建骨架（tool/source/作用域）；tool/approval 定型
 *   决策（只认 by=approver 的人工三态与 by=trust 的自动标记，
 *   by=policy 的 allow/deny 不是「已审」证据）；tool/result 定三态
 *   （unknown 判定与账本同源：UNKNOWN_FAILURE_CODES）；trust/*
 *   回标与迁移在各自的分片里按 callId/(键, 范围) 回指。
 * 无人值守件在此剔除（审批事件带 unattended 标记——无人值守装配
 * 打标；本批管线尚无该来源，属前向缝，剔除规则先行落形）。
 */
function foldCalls(
  log: EventLog,
  scopeOf: (input: { actor?: ActorRef; sessionId: string }) => string,
): Map<string, CallGroup> {
  const groups = new Map<string, CallGroup>();
  const byCall = new Map<string, { group: CallGroup; call: CallFold; scope: string }>();
  const groupFor = (key: ActionTypeKey, scope: string): CallGroup => {
    const id = scopeKeyId(key, scope);
    let group = groups.get(id);
    if (!group) {
      group = { key, scope, calls: new Map(), barriers: [] };
      groups.set(id, group);
    }
    return group;
  };
  // 1) invoke 骨架
  for (const event of log.queryAudit({ type: EventTypes.ToolInvoke })) {
    const data = event.data as {
      callId?: string;
      tool?: string;
      source?: string;
      mode?: string;
    };
    if (typeof data.callId !== "string" || typeof data.tool !== "string") continue;
    if (data.mode === "unattended") continue;
    const scope = scopeOf({
      ...(event.actor ? { actor: event.actor } : {}),
      sessionId: event.sessionId,
    });
    const group = groupFor({ tool: data.tool, source: data.source ?? "builtin", effectKind: "other" }, scope);
    if (!byCall.has(data.callId)) {
      const call: CallFold = {
        callId: data.callId,
        tool: data.tool,
        source: data.source ?? "builtin",
        invokeAt: event.time,
      };
      byCall.set(data.callId, { group, call, scope });
    }
  }
  // 2) approval 定型（键的 effectKind 以审批事件为准——管线算的
  // effect 只在审批面完整；骨架先挂 other 组，定型时迁到真组）
  for (const event of log.queryAudit({ type: EventTypes.ToolApproval })) {
    const data = event.data as {
      callId?: string;
      decision?: string;
      by?: string;
      code?: string;
      effectKind?: string;
      trustSample?: boolean;
      unattended?: boolean;
    };
    if (typeof data.callId !== "string") continue;
    if (data.unattended === true) continue; // 无人值守件不产证据
    const found = byCall.get(data.callId);
    if (!found) continue;
    const { call } = found;
    if (typeof data.effectKind === "string") call.effectKind = data.effectKind;
    // 人工三态只认管线落账的规范 code（approved/approved-edited/
    // rejected）：同为 by=approver 的 approver-error、binding-
    // mismatch 等是通道失败而非人的裁决，中性不入计数。
    if (data.by === "approver" && data.code === "approved-edited") {
      call.decision = "approved-edited";
      call.decisionBy = "approver";
    } else if (data.by === "approver" && data.code === "approved") {
      call.decision = "approved";
      call.decisionBy = "approver";
    } else if (data.by === "approver" && data.code === "rejected") {
      call.decision = "rejected";
      call.decisionBy = "approver";
    } else if (data.by === "trust" && data.decision === "allow") {
      call.decision = "auto";
      call.decisionBy = "trust";
    } else {
      continue;
    }
    if (data.code !== undefined) call.decisionCode = data.code;
    call.decidedAt = event.time;
    call.decidedSeq = event.seq;
    if (data.trustSample === true) call.sampled = true;
    // 落组：effectKind 定型后挂到 (tool, source, effectKind) 真组；
    // 无 effectKind 的旧事件留在 other 组（该键命中 N-8、不影响安全）。
    const target =
      call.tool && call.effectKind
        ? groupFor({ tool: call.tool, source: call.source, effectKind: call.effectKind }, found.scope)
        : found.group;
    if (target !== found.group) byCall.set(data.callId, { group: target, call, scope: found.scope });
    target.calls.set(data.callId, call);
  }
  // 3) result 三态
  for (const event of log.queryAudit({ type: EventTypes.ToolResult })) {
    const data = event.data as { callId?: string; status?: string; code?: string };
    if (typeof data.callId !== "string") continue;
    const found = byCall.get(data.callId);
    if (!found) continue;
    if (data.status === "ok") found.call.outcome = "done";
    else if (data.status === "error") {
      found.call.outcome =
        typeof data.code === "string" && UNKNOWN_FAILURE_CODES.has(data.code)
          ? "unknown"
          : "not-done";
      if (typeof data.code === "string") found.call.resultCode = data.code;
    }
    found.call.resultAt = event.time;
    found.call.resultSeq = event.seq;
  }
  // 4) 回标与屏障
  for (const event of log.queryAudit({ type: EventTypes.TrustReversion })) {
    const data = event.data as {
      key?: ActionTypeKey;
      scope?: string;
      callId?: string;
      by?: string;
    };
    if (typeof data.callId !== "string") continue;
    const found = byCall.get(data.callId);
    if (!found) continue;
    found.call.reverted = true;
    found.call.revertedAt = event.time;
    found.call.revertedSeq = event.seq;
    if (typeof data.by === "string") found.call.revertedBy = data.by;
  }
  for (const event of log.queryAudit({ type: EventTypes.TrustTransition })) {
    const data = event.data as { transition?: TrustTransition };
    const t = data.transition;
    if (!t) continue;
    const group = groupFor(t.key, t.scope);
    group.barriers.push({ at: t.at, seq: event.seq, kind: t.kind });
  }
  return groups;
}

/** 冻结区间（[from, to) 时间对；未解冻的 to=+∞）。 */
function frozenSpans(group: CallGroup): { fromAt: number; toAt: number; fromSeq: number; toSeq: number }[] {
  const spans: { fromAt: number; toAt: number; fromSeq: number; toSeq: number }[] = [];
  const sorted = [...group.barriers].sort((a, b) => a.seq - b.seq);
  let open: { fromAt: number; fromSeq: number } | undefined;
  for (const barrier of sorted) {
    if (barrier.kind === "freeze" && !open) open = { fromAt: barrier.at, fromSeq: barrier.seq };
    if (barrier.kind === "unfreeze" && open) {
      spans.push({ ...open, toAt: barrier.at, toSeq: barrier.seq });
      open = undefined;
    }
  }
  if (open) spans.push({ ...open, toAt: Number.POSITIVE_INFINITY, toSeq: Number.POSITIVE_INFINITY });
  return spans;
}

/* —— 派生计数（规格 §4.1/§4.2） —— */

export interface TrustCounts {
  key: ActionTypeKey;
  scope: string;
  windowFrom: number;
  windowTo: number;
  /** 窗内真人已审件数（approved+edits+rejects，不含自动执行）。 */
  reviewed: number;
  /** 窗内真人原样批准件数。 */
  clean: number;
  /** 窗内改参批准件数（纠正的一种：清零 streak、不算 incident）。 */
  edits: number;
  /** 窗内拒绝件数（清零 streak、不算 incident）。 */
  rejects: number;
  /** 窗内自动执行件数（T1 未抽中＋T2 包络内）。 */
  autoExecuted: number;
  /** 窗内自动执行且干净收尾（done 且未被回标）件数。 */
  autoClean: number;
  /** 窗内 incident 数（unknown＋智能体过错型 not-done＋回标）。 */
  incidents: number;
  /** 窗内回标件数。 */
  reversions: number;
  /**
   * 当前连续干净计数：真人原样批准 +1；自动执行干净收尾 +1；edit/
   * reject 清零；incident 清零；冻结期内不累计；demote/invalidate/
   * unfreeze 是屏障（其后重新累计）。按事件全局序（seq）折算。
   */
  streak: number;
  /** streak 中仍在复核宽限期内的自动执行件（资格判定须扣除，§4.2 注）。 */
  streakProvisional: number;
}

export interface DeriveTrustCountsOptions {
  now: number;
  /** 证据窗口（缺省 30 天）。 */
  windowMs?: number;
  /** 自动执行件的复核宽限期（缺省 24h）：期内可被回标，streak 暂记、资格扣除。 */
  graceMs?: number;
  /** 计为 incident 的「智能体过错」结果码（缺省 ["invalid-args"]，与 C-09 的 agentFaultCodes 同族口径）。 */
  agentFaultCodes?: readonly string[];
  scopeOf?: (input: { actor?: ActorRef; sessionId: string }) => string;
}

/**
 * 派生计数（纯函数，可复算）：同一日志＋同一 now 必得同一结果。
 * 窗口以「起算点」入窗：人工件按决策时刻、结果侧按结果时刻、回标
 * 按回标时刻。streak 不受窗口约束（连续性是跨窗概念），但受屏障
 * 与冻结区间约束。
 */
export function deriveTrustCounts(
  log: EventLog,
  options: DeriveTrustCountsOptions,
): Map<string, { key: ActionTypeKey; scope: string; counts: TrustCounts }> {
  const windowMs = options.windowMs ?? 30 * 24 * 60 * 60 * 1000;
  const graceMs = options.graceMs ?? 24 * 60 * 60 * 1000;
  const windowFrom = options.now - windowMs;
  const agentFault = new Set(options.agentFaultCodes ?? ["invalid-args"]);
  const groups = foldCalls(log, options.scopeOf ?? defaultTrustScope);
  const out = new Map<string, { key: ActionTypeKey; scope: string; counts: TrustCounts }>();
  for (const group of groups.values()) {
    if (group.calls.size === 0) continue;
    const spans = frozenSpans(group);
    const frozenAtTime = (at: number | undefined): boolean =>
      at !== undefined && spans.some((s) => at >= s.fromAt && at < s.toAt);
    const frozenAtSeq = (seq: number | undefined): boolean =>
      seq !== undefined && spans.some((s) => seq > s.fromSeq && seq < s.toSeq);
    let reviewed = 0;
    let clean = 0;
    let edits = 0;
    let rejects = 0;
    let autoExecuted = 0;
    let autoClean = 0;
    let incidents = 0;
    let reversions = 0;
    // streak 时间线：按全局 seq 把「+1 / 清零」事件排开折算。
    const timeline: { seq: number; add: boolean; provisional?: boolean }[] = [];
    for (const barrier of group.barriers) {
      if (barrier.kind === "demote" || barrier.kind === "invalidate" || barrier.kind === "unfreeze") {
        timeline.push({ seq: barrier.seq, add: false });
      }
    }
    for (const call of group.calls.values()) {
      const decidedInWindow = call.decidedAt !== undefined && call.decidedAt >= windowFrom;
      const resultInWindow = call.resultAt !== undefined && call.resultAt >= windowFrom;
      const isIncident =
        call.outcome === "unknown" ||
        (call.outcome === "not-done" &&
          call.resultCode !== undefined &&
          agentFault.has(call.resultCode)) ||
        call.reverted === true;
      if (call.decisionBy === "approver" && !frozenAtTime(call.decidedAt)) {
        if (decidedInWindow) {
          reviewed += 1;
          if (call.decision === "approved") clean += 1;
          else if (call.decision === "approved-edited") edits += 1;
          else if (call.decision === "rejected") rejects += 1;
        }
        // 人工裁决的中性/清零语义不受窗口约束（§4.1）：timeout/
        // invalidated 不是 approver 决策、不入本折叠，天然中性。
        if (call.decidedSeq !== undefined && !frozenAtSeq(call.decidedSeq)) {
          if (call.decision === "approved") timeline.push({ seq: call.decidedSeq, add: true });
          else timeline.push({ seq: call.decidedSeq, add: false });
        }
      }
      if (call.decisionBy === "trust") {
        if (decidedInWindow) autoExecuted += 1;
        if (resultInWindow && call.outcome === "done" && !call.reverted) autoClean += 1;
        if (call.outcome === "done" && call.resultSeq !== undefined && !frozenAtSeq(call.resultSeq)) {
          timeline.push({
            seq: call.resultSeq,
            add: true,
            provisional: call.resultAt !== undefined && options.now - call.resultAt < graceMs,
          });
        }
      }
      // incident 按调用去重：同一件既 unknown 又被回标只算一起
      // （§5.1 的「窗内 ≥2 起直降 T0」数的是事故件数，不是信号数）。
      const signalInWindow =
        (resultInWindow &&
          (call.outcome === "unknown" ||
            (call.outcome === "not-done" &&
              call.resultCode !== undefined &&
              agentFault.has(call.resultCode)))) ||
        (call.reverted && call.revertedAt !== undefined && call.revertedAt >= windowFrom);
      if (signalInWindow) incidents += 1;
      if (call.reverted && call.revertedAt !== undefined && call.revertedAt >= windowFrom) {
        reversions += 1;
      }
      if (isIncident) {
        const seq = call.revertedSeq ?? call.resultSeq;
        if (seq !== undefined) timeline.push({ seq, add: false });
      }
    }
    timeline.sort((a, b) => a.seq - b.seq);
    let streak = 0;
    let streakProvisional = 0;
    for (const item of timeline) {
      if (item.add) {
        streak += 1;
        if (item.provisional) streakProvisional += 1;
      } else {
        streak = 0;
        streakProvisional = 0;
      }
    }
    out.set(scopeKeyId(group.key, group.scope), {
      key: group.key,
      scope: group.scope,
      counts: {
        key: group.key,
        scope: group.scope,
        windowFrom,
        windowTo: options.now,
        reviewed,
        clean,
        edits,
        rejects,
        autoExecuted,
        autoClean,
        incidents,
        reversions,
        streak,
        streakProvisional,
      },
    });
  }
  return out;
}

/**
 * 抽检证据（T1→T2 专用，规格 §3.2 规则 4）：只数「被抽中且经人
 * 裁决」的件——sampledClean=抽中且原样批准并干净收尾；未抽中的
 * 自动执行件永不入此数（空窗不算证据的落形）。since＝现行 T1
 * 档位生效时刻（授予或降级落点），只数其后的样本。
 */
export function countSampledClean(
  log: EventLog,
  key: ActionTypeKey,
  scope: string,
  options: DeriveTrustCountsOptions & { since: number },
): { sampledClean: number; sampledTotal: number; sampledCorrections: number } {
  const groups = foldCalls(log, options.scopeOf ?? defaultTrustScope);
  const group = groups.get(scopeKeyId(key, scope));
  let sampledClean = 0;
  let sampledTotal = 0;
  let sampledCorrections = 0;
  if (!group) return { sampledClean, sampledTotal, sampledCorrections };
  for (const call of group.calls.values()) {
    if (call.sampled !== true || call.decisionBy !== "approver") continue;
    if (call.decidedAt === undefined || call.decidedAt < options.since) continue;
    sampledTotal += 1;
    if (call.decision === "approved" && call.outcome === "done" && !call.reverted) {
      sampledClean += 1;
    } else {
      sampledCorrections += 1;
    }
  }
  return { sampledClean, sampledTotal, sampledCorrections };
}

/* —— 资格门槛（规格 §4.2：数字为起步缺省、全部可注入，待真实数据定标） —— */

export interface TrustThresholds {
  /** T0→T1：连续干净计数下限。 */
  t1Streak: number;
  /** T0→T1：窗内已审件数下限（空窗不算证据的另一半：无已审量则 streak 无从谈起）。 */
  t1Reviewed: number;
  /** T1→T2：抽中且干净通过件数下限。 */
  t2SampledClean: number;
  /** T1→T2：抽检干净率下限（0..1）。 */
  t2SampledRate: number;
  /** T1→T2：现行档位最短持续（毫秒），防「刚升 T1 就冲 T2」。 */
  t2MinTierAgeMs: number;
  /** 窗内 incident 达到此数直降 T0。 */
  demoteToZeroIncidents: number;
}

export const DEFAULT_TRUST_THRESHOLDS: TrustThresholds = {
  t1Streak: 10,
  t1Reviewed: 10,
  t2SampledClean: 30,
  t2SampledRate: 0.95,
  t2MinTierAgeMs: 14 * 24 * 60 * 60 * 1000,
  demoteToZeroIncidents: 2,
};

export interface PromotionAssessment {
  eligible: boolean;
  toTier?: "T1" | "T2";
  /** 还差什么（实数缺口清单，给审批者看事实、不给信心分）。 */
  missing: string[];
}

/**
 * 晋升资格（纯函数）：只判「够不够格生成提议」，不产生任何状态
 * 变化。streak 在资格判定里扣除仍在复核宽限期内的自动件
 * （streakProvisional）——宽限期未过、回标风险未落定的干净不算
 * 已挣到的证据（§4.2 注）。
 */
export function assessPromotion(input: {
  tier: TrustTier;
  frozen: boolean;
  neverPromote: string | undefined;
  counts: TrustCounts;
  sampled: { sampledClean: number; sampledTotal: number };
  tierSince?: number;
  now: number;
  thresholds: TrustThresholds;
}): PromotionAssessment {
  const { counts, thresholds } = input;
  if (input.neverPromote) {
    return { eligible: false, missing: [`never-promotable:${input.neverPromote}`] };
  }
  if (input.frozen) return { eligible: false, missing: ["frozen"] };
  if (input.tier === "T2") return { eligible: false, missing: ["already-top-tier"] };
  const missing: string[] = [];
  if (counts.incidents > 0) missing.push(`incidents:${counts.incidents}`);
  if (input.tier === "T0") {
    const maturedStreak = counts.streak - counts.streakProvisional;
    if (maturedStreak < thresholds.t1Streak) {
      missing.push(`streak:${maturedStreak}/${thresholds.t1Streak}`);
    }
    if (counts.reviewed < thresholds.t1Reviewed) {
      missing.push(`reviewed:${counts.reviewed}/${thresholds.t1Reviewed}`);
    }
    return { eligible: missing.length === 0, toTier: "T1", missing };
  }
  // T1 → T2
  if (input.sampled.sampledClean < thresholds.t2SampledClean) {
    missing.push(`sampledClean:${input.sampled.sampledClean}/${thresholds.t2SampledClean}`);
  }
  const rate =
    input.sampled.sampledTotal > 0 ? input.sampled.sampledClean / input.sampled.sampledTotal : 0;
  if (rate < thresholds.t2SampledRate) {
    missing.push(`sampledRate:${rate.toFixed(3)}/${thresholds.t2SampledRate}`);
  }
  if (counts.reversions > 0) missing.push(`reversions:${counts.reversions}`);
  const tierAge = input.tierSince !== undefined ? input.now - input.tierSince : 0;
  if (tierAge < thresholds.t2MinTierAgeMs) {
    missing.push(`tierAgeMs:${tierAge}/${thresholds.t2MinTierAgeMs}`);
  }
  return { eligible: missing.length === 0, toTier: "T2", missing };
}

/* —— 状态折叠（规格 §3.5：只由 trust/* 事件折叠，重启可重建） —— */

export interface TrustState {
  key: ActionTypeKey;
  scope: string;
  /** 现行档位（冻结时仍报授予档，另有 frozen 标记；求值按 T0 处理）。 */
  tier: TrustTier;
  frozen: boolean;
  /** T1 的抽检率（授予值，或自动降级落 T1 的收紧缺省）。 */
  sampleRate?: number;
  /** T2 的包络（仅 T2 暴露）。 */
  envelope?: TrustEnvelope;
  /** 现行授予的授予者（降级落点等非授予产生的档位无此字段）。 */
  grantedBy?: string;
  grantProposalId?: string;
  /** 现档位生效时刻（授予时刻或降级落点时刻）。 */
  tierSince: number;
  lastTransitionAt: number;
  lastTransitionReason: string;
}

interface FoldedTrust {
  key: ActionTypeKey;
  scope: string;
  tier: TrustTier;
  frozen: boolean;
  grant?: TrustGrant;
  demotedSampleRate?: number;
  tierSince: number;
  lastTransitionAt: number;
  lastTransitionReason: string;
  transitions: TrustTransition[];
  proposals: Map<string, TrustProposal>;
}

function emptyFold(key: ActionTypeKey, scope: string): FoldedTrust {
  return {
    key,
    scope,
    tier: "T0",
    frozen: false,
    tierSince: 0,
    lastTransitionAt: 0,
    lastTransitionReason: "",
    transitions: [],
    proposals: new Map(),
  };
}

/* —— 服务 —— */

export interface TrustServiceOptions {
  log: EventLog;
  now?: () => number;
  /** 抽样随机源（返回 [0,1)）；缺省密码学随机。抽样决定只在服务端产生，永不入模型上下文/工具结果（§3.2 纪律）。 */
  random?: () => number;
  scopeOf?: (input: { actor?: ActorRef; sessionId: string }) => string;
  windowMs?: number;
  graceMs?: number;
  /** 提议 TTL（缺省 7 天，§3.4 起步值待定标）。 */
  proposalTtlMs?: number;
  thresholds?: Partial<TrustThresholds>;
  agentFaultCodes?: readonly string[];
  /** 定标安全阀：proposals-only 时只计数/提议/自动降级，求值恒 ask（首版可先只开提议不开自动）。 */
  mode?: "full" | "proposals-only";
  /** T1 人工授予未给抽检率时的缺省（0.2）与自动降级落 T1 的收紧抽检率（0.5）。 */
  defaultSampleRate?: number;
  demotedSampleRate?: number;
  /** 工具定义查询（N-3/N-4/N-6/N-7 声明判定用）；缺省只按 key 判。 */
  toolDefOf?: (tool: string) => ToolDef | undefined;
  /** N-5 追加元动作工具名。 */
  extraMetaToolNames?: readonly string[];
  /** 只读模式：只折叠状态、不订阅反应（台账派生等纯读场景用，防双服务重复反应）。 */
  readonly?: boolean;
}

export type TrustCheck =
  | { mode: "ask"; sampled: boolean; reason: string }
  | { mode: "auto"; tier: "T1" | "T2"; reason: string };

let grantCounter = 0;
let proposalCounter = 0;

export class TrustService {
  private readonly log: EventLog;
  private readonly now: () => number;
  private readonly random: () => number;
  private readonly scopeOf: (input: { actor?: ActorRef; sessionId: string }) => string;
  private readonly windowMs: number;
  private readonly graceMs: number;
  private readonly proposalTtlMs: number;
  private readonly thresholds: TrustThresholds;
  private readonly agentFaultCodes: readonly string[];
  private readonly mode: "full" | "proposals-only";
  private readonly defaultSampleRate: number;
  private readonly demotedSampleRate: number;
  private readonly toolDefOf: ((tool: string) => ToolDef | undefined) | undefined;
  private readonly extraMetaToolNames: readonly string[];
  private readonly folds = new Map<string, FoldedTrust>();
  /** 每 (键, 范围) 最近一次抽检裁决是否被纠正（连续两次抽中被纠正→降档）。 */
  private readonly lastSampledCorrection = new Map<string, boolean>();
  private reacting = false;
  private reactionError: string | undefined;

  constructor(options: TrustServiceOptions) {
    this.log = options.log;
    this.now = options.now ?? Date.now;
    this.random = options.random ?? (() => randomBytes(4).readUInt32BE(0) / 0x1_0000_0000);
    this.scopeOf = options.scopeOf ?? defaultTrustScope;
    this.windowMs = options.windowMs ?? 30 * 24 * 60 * 60 * 1000;
    this.graceMs = options.graceMs ?? 24 * 60 * 60 * 1000;
    this.proposalTtlMs = options.proposalTtlMs ?? 7 * 24 * 60 * 60 * 1000;
    this.thresholds = { ...DEFAULT_TRUST_THRESHOLDS, ...(options.thresholds ?? {}) };
    this.agentFaultCodes = options.agentFaultCodes ?? ["invalid-args"];
    this.mode = options.mode ?? "full";
    this.defaultSampleRate = options.defaultSampleRate ?? 0.2;
    this.demotedSampleRate = options.demotedSampleRate ?? 0.5;
    this.toolDefOf = options.toolDefOf;
    this.extraMetaToolNames = options.extraMetaToolNames ?? [];
    // 重建：trust/* 事件流全量折叠（重启可重建，§3.5）。
    for (const type of [EventTypes.TrustProposal, EventTypes.TrustGrant, EventTypes.TrustTransition]) {
      for (const event of this.log.queryAudit({ type })) this.foldTrustEvent(event);
    }
    if (!options.readonly) {
      // 事件触发即降：证据事件落盘即折叠＋反应（§5.1）。
      this.log.subscribe((event) => this.onEvent(event));
    }
  }

  /** 最近一次自动反应的内部错误（诊断面；反应失败不回滚已落盘的事实事件）。 */
  get lastReactionError(): string | undefined {
    return this.reactionError;
  }

  scopeFor(input: { actor?: ActorRef; sessionId: string }): string {
    return this.scopeOf(input);
  }

  /* —— 管线求值面（§4.3 第 3 步） —— */

  /**
   * 档位判定：管线在策略 ask 之后、审批之前调用。返回 auto 时
   * 调用方仍须照常走沙箱、ActionLedger 写账先行与结果三态收尾。
   * 本判定不读模型提供的任何字段——键由管线从工具定义与效果
   * 派生组装，作用域由服务端会话/身份派生（§7 模型面零呈现）。
   */
  checkCall(input: {
    key: ActionTypeKey;
    scope: string;
    effect?: ApprovalEffect;
    unattended?: boolean;
  }): TrustCheck {
    const ask = (reason: string, sampled = false): TrustCheck => ({ mode: "ask", sampled, reason });
    if (this.mode === "proposals-only") return ask("trust-mode-proposals-only");
    const toolDef = this.toolDefOf?.(input.key.tool);
    const never = neverPromoteReason({
      key: input.key,
      ...(toolDef !== undefined ? { toolDef } : {}),
      ...(input.effect !== undefined ? { effect: input.effect } : {}),
      extraMetaToolNames: this.extraMetaToolNames,
    });
    if (never) return ask(`never-promotable:${never}`);
    const state = this.stateOf(input.key, input.scope);
    if (state.frozen) return ask("frozen");
    if (state.tier === "T0") return ask("tier-t0");
    if (input.unattended) {
      // 无人值守衔接（§8.5＋U-3 裁定）：只认 T2 包络内，T1 等同 T0。
      if (state.tier === "T2" && this.envelopeHit(state, input)) {
        return { mode: "auto", tier: "T2", reason: "unattended-t2-envelope" };
      }
      return ask("unattended-requires-t2-envelope");
    }
    if (state.tier === "T1") {
      const rate = state.sampleRate ?? this.defaultSampleRate;
      if (this.random() < rate) return ask("spot-check-sampled", true);
      return { mode: "auto", tier: "T1", reason: "spot-check-passed" };
    }
    if (!this.envelopeHit(state, input)) return ask("envelope-miss");
    return { mode: "auto", tier: "T2", reason: "envelope-hit" };
  }

  /** 包络判定（含按日件数上限：仅在包络声明了上限时才付全量折叠的代价）。 */
  private envelopeHit(
    state: TrustState,
    input: { key: ActionTypeKey; scope: string; effect?: ApprovalEffect },
  ): boolean {
    const envelope = state.envelope;
    if (!envelope) return false;
    if (!envelopeAllows(envelope, input.effect)) return false;
    if (envelope.dailyAutoCap !== undefined) {
      const dayStart = new Date(this.now());
      dayStart.setHours(0, 0, 0, 0);
      const todays = listAutoExecutions(this.log, {
        scopeOf: this.scopeOf,
        since: dayStart.getTime(),
      }).filter(
        (r) =>
          r.scope === input.scope && actionTypeKeyId(r.key) === actionTypeKeyId(input.key),
      ).length;
      if (!envelopeAllows(envelope, input.effect, todays)) return false;
    }
    return true;
  }

  /* —— 只读面 —— */

  stateOf(key: ActionTypeKey, scope: string): TrustState {
    const fold = this.folds.get(scopeKeyId(key, scope));
    if (!fold) {
      return { key, scope, tier: "T0", frozen: false, tierSince: 0, lastTransitionAt: 0, lastTransitionReason: "" };
    }
    return {
      key: fold.key,
      scope: fold.scope,
      tier: fold.tier,
      frozen: fold.frozen,
      ...(fold.tier === "T1"
        ? { sampleRate: fold.grant?.sampleRate ?? fold.demotedSampleRate ?? this.defaultSampleRate }
        : {}),
      ...(fold.tier === "T2" && fold.grant?.envelope !== undefined
        ? { envelope: fold.grant.envelope }
        : {}),
      ...(fold.grant !== undefined
        ? { grantedBy: fold.grant.grantedBy, grantProposalId: fold.grant.proposalId }
        : {}),
      tierSince: fold.tierSince,
      lastTransitionAt: fold.lastTransitionAt,
      lastTransitionReason: fold.lastTransitionReason,
    };
  }

  proposals(filter: { status?: TrustProposalStatus } = {}): TrustProposal[] {
    const out: TrustProposal[] = [];
    for (const fold of this.folds.values()) {
      for (const proposal of fold.proposals.values()) {
        if (filter.status === undefined || proposal.status === filter.status) out.push(proposal);
      }
    }
    return out.sort((a, b) => a.createdAt - b.createdAt);
  }

  transitions(key?: ActionTypeKey, scope?: string): TrustTransition[] {
    const out: TrustTransition[] = [];
    for (const fold of this.folds.values()) {
      if (key !== undefined && actionTypeKeyId(fold.key) !== actionTypeKeyId(key)) continue;
      if (scope !== undefined && fold.scope !== scope) continue;
      out.push(...fold.transitions);
    }
    return out.sort((a, b) => a.at - b.at);
  }

  countsOf(key: ActionTypeKey, scope: string): TrustCounts | undefined {
    return this.counts().get(scopeKeyId(key, scope))?.counts;
  }

  /* —— 人工通道（§3.4/§5.3）：身份由协议层以已认证身份注入 —— */

  /**
   * 裁决提议（授予/拒绝）：晋升的唯一入口。grantedBy 只取本参数
   * ——提议事件或任何载荷里自报的 grantedBy 都不作数（§4.4：
   * grantedBy 伪造在结构上不可能，靠的是这一行）。
   */
  decideProposal(
    proposalId: string,
    input: {
      decision: "grant" | "deny";
      grantedBy: string;
      sampleRate?: number;
      envelope?: TrustEnvelope;
      note?: string;
      reason?: string;
    },
  ): { proposal: TrustProposal; grant?: TrustGrant } {
    if (!input.grantedBy || typeof input.grantedBy !== "string") {
      throw new TrustError("identity-required", "a server-injected decider identity is required");
    }
    const found = this.findProposal(proposalId);
    if (!found) throw new TrustError("unknown-proposal", `no proposal "${proposalId}"`);
    const { fold, proposal } = found;
    if (proposal.status !== "pending") {
      throw new TrustError(
        "proposal-not-pending",
        `proposal "${proposalId}" is ${proposal.status}; only pending proposals can be decided`,
      );
    }
    if (this.now() - proposal.createdAt > this.proposalTtlMs) {
      this.setProposalStatus(fold, proposal, "expired");
      throw new TrustError("proposal-expired", `proposal "${proposalId}" expired before decision`);
    }
    if (input.decision === "deny") {
      const denied: TrustProposal = { ...proposal, status: "denied" };
      this.appendProposalStatus(fold, denied, input.grantedBy, input.reason);
      return { proposal: denied };
    }
    const state = this.stateOf(proposal.key, proposal.scope);
    if (state.tier !== proposal.fromTier || state.frozen) {
      throw new TrustError(
        "tier-mismatch",
        `proposal expects tier ${proposal.fromTier} (unfrozen) but current state is ${state.tier}${state.frozen ? " frozen" : ""}`,
      );
    }
    const expectedTo = proposal.fromTier === "T0" ? "T1" : "T2";
    if (proposal.toTier !== expectedTo) {
      throw new TrustError("tier-mismatch", `promotion must be one step: ${proposal.fromTier} → ${expectedTo}`);
    }
    const toolDef = this.toolDefOf?.(proposal.key.tool);
    const never = neverPromoteReason({
      key: proposal.key,
      ...(toolDef !== undefined ? { toolDef } : {}),
      extraMetaToolNames: this.extraMetaToolNames,
    });
    if (never) {
      // 校验层拒绝并记审计注记（§6）：grant 不落账，注记落账。
      this.log.append(
        TRUST_LEDGER_SESSION,
        EventTypes.TrustGrant,
        {
          rejected: true,
          key: proposal.key,
          scope: proposal.scope,
          by: input.grantedBy,
          reasonCode: `never-promotable:${never}`,
          at: this.now(),
        },
        undefined,
        this.now(),
      );
      throw new TrustError(
        "never-promotable",
        `action type "${proposal.key.tool}/${proposal.key.effectKind}" is never promotable (${never}); a grant can never be recorded for it`,
      );
    }
    let sampleRate: number | undefined;
    if (proposal.toTier === "T1") {
      sampleRate = input.sampleRate ?? this.defaultSampleRate;
      if (!(sampleRate > 0 && sampleRate < 1)) {
        throw new TrustError("invalid-sample-rate", `sampleRate must be in (0,1), got ${sampleRate}`);
      }
    }
    // T2 授予必须带包络：裁决时给出，或沿用 T1 授予时预置的包络
    // （fold 内的现行 grant）；两者皆无 → 拒绝授予（§3.3 包络必填）。
    const envelope = input.envelope ?? (proposal.toTier === "T2" ? fold.grant?.envelope : undefined);
    if (proposal.toTier === "T2" && envelope === undefined) {
      throw new TrustError("invalid-envelope", "a T2 grant requires an envelope");
    }
    if (envelope !== undefined) validateEnvelope(envelope);
    const counts = this.countsOf(proposal.key, proposal.scope);
    const sampled =
      proposal.toTier === "T2"
        ? countSampledClean(this.log, proposal.key, proposal.scope, {
            now: this.now(),
            windowMs: this.windowMs,
            graceMs: this.graceMs,
            agentFaultCodes: this.agentFaultCodes,
            scopeOf: this.scopeOf,
            since: state.tierSince,
          })
        : { sampledClean: 0, sampledTotal: 0 };
    const grant: TrustGrant = {
      grantId: `grant-${++grantCounter}-${this.now().toString(36)}`,
      key: proposal.key,
      scope: proposal.scope,
      fromTier: proposal.fromTier,
      toTier: proposal.toTier,
      ...(sampleRate !== undefined ? { sampleRate } : {}),
      ...(envelope !== undefined ? { envelope } : {}),
      grantedBy: input.grantedBy,
      grantedAt: this.now(),
      proposalId: proposal.proposalId,
      basis: {
        ...(counts
          ? { streak: counts.streak, reviewed: counts.reviewed, clean: counts.clean, incidents: counts.incidents }
          : {}),
        ...(proposal.toTier === "T2"
          ? { sampledClean: sampled.sampledClean, sampledTotal: sampled.sampledTotal }
          : {}),
        windowFrom: counts?.windowFrom ?? 0,
        windowTo: counts?.windowTo ?? this.now(),
      },
      ...(input.note !== undefined ? { note: input.note } : {}),
    };
    this.log.append(
      TRUST_LEDGER_SESSION,
      EventTypes.TrustGrant,
      { grant },
      { userId: input.grantedBy },
      this.now(),
    );
    this.appendTransition(fold, {
      key: proposal.key,
      scope: proposal.scope,
      fromTier: proposal.fromTier,
      toTier: proposal.toTier,
      kind: "grant",
      reasonCode: "granted",
      by: "human",
      at: this.now(),
      detail: { grantId: grant.grantId, proposalId: proposal.proposalId },
    });
    const granted: TrustProposal = { ...proposal, status: "granted" };
    this.appendProposalStatus(fold, granted, input.grantedBy);
    return { proposal: granted, grant };
  }

  /** 人工降档（§5.3）：缺省降一档；toTier 可直降 T0（撤销授予＝回 T0，streak 由屏障清零）。 */
  demote(
    key: ActionTypeKey,
    scope: string,
    input: { by: string; toTier?: TrustTier; reasonCode?: string },
  ): TrustTransition {
    if (!input.by) throw new TrustError("identity-required", "a server-injected identity is required");
    const fold = this.mustFold(key, scope);
    const state = this.stateOf(key, scope);
    const target = input.toTier ?? (state.tier === "T2" ? "T1" : "T0");
    if (target === state.tier) {
      throw new TrustError("invalid-demotion", `cannot demote from ${state.tier} to ${target}`);
    }
    const transition: TrustTransition = {
      key,
      scope,
      fromTier: state.tier,
      toTier: target,
      kind: "demote",
      reasonCode: input.reasonCode ?? "manual-demote",
      by: "human",
      at: this.now(),
    };
    this.appendTransition(fold, transition);
    this.refreshProposal(key, scope);
    return transition;
  }

  freeze(key: ActionTypeKey, scope: string, input: { by: string; reasonCode?: string }): TrustTransition {
    if (!input.by) throw new TrustError("identity-required", "a server-injected identity is required");
    const fold = this.mustFold(key, scope);
    const state = this.stateOf(key, scope);
    if (state.frozen) throw new TrustError("already-frozen", "this action type is already frozen");
    const transition: TrustTransition = {
      key,
      scope,
      fromTier: state.tier,
      toTier: state.tier,
      kind: "freeze",
      reasonCode: input.reasonCode ?? "manual-freeze",
      by: "human",
      at: this.now(),
    };
    this.appendTransition(fold, transition);
    this.refreshProposal(key, scope);
    return transition;
  }

  /** 解冻仅人（§5.2）：解冻后回 T0 重新挣——系统没有任何解冻路径，探查解决 unknown 也不自动解冻。 */
  unfreeze(key: ActionTypeKey, scope: string, input: { by: string }): TrustTransition {
    if (!input.by) throw new TrustError("identity-required", "a server-injected identity is required");
    const fold = this.mustFold(key, scope);
    const state = this.stateOf(key, scope);
    if (!state.frozen) throw new TrustError("not-frozen", "this action type is not frozen");
    const transition: TrustTransition = {
      key,
      scope,
      fromTier: state.tier,
      toTier: "T0",
      kind: "unfreeze",
      reasonCode: "manual-unfreeze",
      by: "human",
      at: this.now(),
    };
    this.appendTransition(fold, transition);
    this.refreshProposal(key, scope);
    return transition;
  }

  /**
   * 事后回标（§2.3/§5.1）：人对已执行动作标「这条做错了」。只落
   * 事实事件，改档由反应规则统一落——回标入口本身不直接改档。
   */
  recordReversion(input: {
    key: ActionTypeKey;
    scope: string;
    callId: string;
    by: string;
    reason?: string;
  }): void {
    if (!input.by) throw new TrustError("identity-required", "a server-injected identity is required");
    this.log.append(
      TRUST_LEDGER_SESSION,
      EventTypes.TrustReversion,
      {
        key: input.key,
        scope: input.scope,
        callId: input.callId,
        by: input.by,
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
        at: this.now(),
      },
      { userId: input.by },
      this.now(),
    );
  }

  /**
   * 工具定义/效果派生变更（§5.1 作废联动）：该工具全部类型的
   * 现行授予作废回 T0、pending 提议一并 supersede。与审批卡的
   * invalidateApprovalsForTools 同源触发（装配层同点调用两边）。
   */
  noteToolsChanged(toolNames: readonly string[], reason: string): TrustTransition[] {
    const out: TrustTransition[] = [];
    for (const fold of this.folds.values()) {
      if (!toolNames.includes(fold.key.tool)) continue;
      const state = this.stateOf(fold.key, fold.scope);
      for (const proposal of fold.proposals.values()) {
        if (proposal.status === "pending") this.setProposalStatus(fold, proposal, "superseded");
      }
      if (state.tier !== "T0") {
        const transition: TrustTransition = {
          key: fold.key,
          scope: fold.scope,
          fromTier: state.tier,
          toTier: "T0",
          kind: "invalidate",
          reasonCode: reason,
          by: "system",
          at: this.now(),
          detail: { cause: "tool-changed" },
        };
        this.appendTransition(fold, transition);
        out.push(transition);
      }
    }
    return out;
  }

  /* —— 内部：折叠与反应 —— */

  private counts() {
    return deriveTrustCounts(this.log, {
      now: this.now(),
      windowMs: this.windowMs,
      graceMs: this.graceMs,
      agentFaultCodes: this.agentFaultCodes,
      scopeOf: this.scopeOf,
    });
  }

  private mustFold(key: ActionTypeKey, scope: string): FoldedTrust {
    const id = scopeKeyId(key, scope);
    let fold = this.folds.get(id);
    if (!fold) {
      fold = emptyFold(key, scope);
      this.folds.set(id, fold);
    }
    return fold;
  }

  private findProposal(proposalId: string): { fold: FoldedTrust; proposal: TrustProposal } | undefined {
    for (const fold of this.folds.values()) {
      const proposal = fold.proposals.get(proposalId);
      if (proposal) return { fold, proposal };
    }
    return undefined;
  }

  private appendTransition(fold: FoldedTrust, transition: TrustTransition): void {
    this.log.append(TRUST_LEDGER_SESSION, EventTypes.TrustTransition, { transition }, undefined, this.now());
  }

  private appendProposalStatus(
    fold: FoldedTrust,
    proposal: TrustProposal,
    by?: string,
    reason?: string,
  ): void {
    this.log.append(
      TRUST_LEDGER_SESSION,
      EventTypes.TrustProposal,
      {
        proposal,
        ...(by !== undefined ? { decidedBy: by } : {}),
        ...(reason !== undefined ? { reason } : {}),
      },
      undefined,
      this.now(),
    );
  }

  private setProposalStatus(fold: FoldedTrust, proposal: TrustProposal, status: TrustProposalStatus): void {
    this.appendProposalStatus(fold, { ...proposal, status });
  }

  private foldTrustEvent(event: SessionEvent): void {
    const data = event.data as {
      grant?: TrustGrant;
      transition?: TrustTransition;
      proposal?: TrustProposal;
    };
    if (event.type === EventTypes.TrustGrant && data.grant) {
      const fold = this.mustFold(data.grant.key, data.grant.scope);
      fold.grant = data.grant;
      fold.tier = data.grant.toTier;
      fold.tierSince = data.grant.grantedAt;
      if (data.grant.toTier === "T1") delete fold.demotedSampleRate;
    } else if (event.type === EventTypes.TrustTransition && data.transition) {
      const t = data.transition;
      const fold = this.mustFold(t.key, t.scope);
      fold.transitions.push(t);
      fold.lastTransitionAt = t.at;
      fold.lastTransitionReason = t.reasonCode;
      if (t.kind === "grant") {
        fold.tier = t.toTier;
        fold.tierSince = t.at;
      } else if (t.kind === "demote") {
        fold.tier = t.toTier;
        fold.tierSince = t.at;
        if (t.toTier === "T0") delete fold.grant;
        if (t.toTier === "T1") {
          delete fold.grant;
          fold.demotedSampleRate =
            typeof t.detail?.sampleRate === "number" ? t.detail.sampleRate : this.demotedSampleRate;
        }
      } else if (t.kind === "invalidate") {
        fold.tier = "T0";
        fold.tierSince = t.at;
        delete fold.grant;
      } else if (t.kind === "freeze") {
        fold.frozen = true;
      } else if (t.kind === "unfreeze") {
        fold.frozen = false;
        fold.tier = "T0";
        fold.tierSince = t.at;
        delete fold.grant;
      }
    } else if (event.type === EventTypes.TrustProposal && data.proposal) {
      const fold = this.mustFold(data.proposal.key, data.proposal.scope);
      fold.proposals.set(data.proposal.proposalId, data.proposal);
    }
  }

  private onEvent(event: SessionEvent): void {
    if (
      event.type === EventTypes.TrustProposal ||
      event.type === EventTypes.TrustGrant ||
      event.type === EventTypes.TrustTransition
    ) {
      this.foldTrustEvent(event);
      return;
    }
    if (this.reacting) return;
    const isEvidence =
      event.type === EventTypes.ToolApproval ||
      event.type === EventTypes.ToolResult ||
      event.type === EventTypes.TrustReversion;
    if (!isEvidence) return;
    this.reacting = true;
    try {
      this.react(event);
    } catch (error) {
      this.reactionError = error instanceof Error ? error.message : String(error);
    } finally {
      this.reacting = false;
    }
  }

  /** 证据事件反应：自动收紧（降级/冻结）＋提议生成/撤销。放宽永不在此发生。 */
  private react(event: SessionEvent): void {
    const located = this.locate(event);
    if (!located) return;
    const { key, scope } = located;
    const fold = this.mustFold(key, scope);
    const state = this.stateOf(key, scope);
    const id = scopeKeyId(key, scope);

    if (event.type === EventTypes.TrustReversion) {
      this.applyIncident(fold, state, "incident-reversion");
    } else if (event.type === EventTypes.ToolResult) {
      const data = event.data as { status?: string; code?: string };
      if (data.status === "error" && typeof data.code === "string") {
        if (UNKNOWN_FAILURE_CODES.has(data.code)) {
          this.applyIncident(fold, state, "incident-unknown");
          const after = this.stateOf(key, scope);
          if (!after.frozen) {
            this.appendTransition(fold, {
              key,
              scope,
              fromTier: after.tier,
              toTier: after.tier,
              kind: "freeze",
              reasonCode: "unknown-unresolved-freeze",
              by: "system",
              at: this.now(),
            });
          }
        } else if (this.agentFaultCodes.includes(data.code)) {
          this.applyIncident(fold, state, "incident-bad-args");
        }
      }
    } else if (event.type === EventTypes.ToolApproval) {
      const data = event.data as { by?: string; code?: string; trustSample?: boolean };
      if (data.by === "approver" && data.trustSample === true) {
        const corrected = data.code === "approved-edited" || data.code === "rejected";
        const previous = this.lastSampledCorrection.get(id) ?? false;
        if (corrected && previous && state.tier === "T1" && !state.frozen) {
          // 连续两次抽中被纠正 → 降一档（§5.1 待核项的定版口径）。
          this.appendTransition(fold, {
            key,
            scope,
            fromTier: state.tier,
            toTier: "T0",
            kind: "demote",
            reasonCode: "sample-corrected",
            by: "system",
            at: this.now(),
          });
        }
        this.lastSampledCorrection.set(id, corrected);
      }
    }
    this.refreshProposal(key, scope);
  }

  private applyIncident(fold: FoldedTrust, state: TrustState, reasonCode: string): void {
    if (state.tier === "T0" || state.frozen) return;
    const counts = this.countsOf(fold.key, fold.scope);
    const incidents = counts?.incidents ?? 1;
    const toZero = incidents >= this.thresholds.demoteToZeroIncidents;
    const toTier: TrustTier = toZero ? "T0" : state.tier === "T2" ? "T1" : "T0";
    this.appendTransition(fold, {
      key: fold.key,
      scope: fold.scope,
      fromTier: state.tier,
      toTier,
      kind: "demote",
      reasonCode: toZero ? "repeat-incidents" : reasonCode,
      by: "system",
      at: this.now(),
      ...(toTier === "T1" ? { detail: { sampleRate: this.demotedSampleRate } } : {}),
    });
  }

  /** 由证据事件定位 (键, 范围)：借 invoke 骨架（tool/source）与审批 effectKind 组键——与计数折叠同一口径。 */
  private locate(event: SessionEvent): { key: ActionTypeKey; scope: string } | undefined {
    if (event.type === EventTypes.TrustReversion) {
      const data = event.data as { key?: ActionTypeKey; scope?: string };
      if (data.key && typeof data.scope === "string") return { key: data.key, scope: data.scope };
      return undefined;
    }
    const data = event.data as { callId?: string };
    if (typeof data.callId !== "string") return undefined;
    let tool: string | undefined;
    let source = "builtin";
    let effectKind = "other";
    let actor: ActorRef | undefined;
    let sessionId = event.sessionId;
    for (const e of this.log.queryAudit({ type: EventTypes.ToolInvoke })) {
      const d = e.data as { callId?: string; tool?: string; source?: string };
      if (d.callId === data.callId) {
        tool = d.tool;
        if (typeof d.source === "string") source = d.source;
        actor = e.actor;
        sessionId = e.sessionId;
      }
    }
    if (!tool) return undefined;
    for (const e of this.log.queryAudit({ type: EventTypes.ToolApproval })) {
      const d = e.data as { callId?: string; effectKind?: string };
      if (d.callId === data.callId && typeof d.effectKind === "string") effectKind = d.effectKind;
    }
    return {
      key: { tool, source, effectKind },
      scope: this.scopeOf({ ...(actor ? { actor } : {}), sessionId }),
    };
  }

  /** 提议生命周期：资格达成生成、资格丧失撤销（同 (键, 范围) 同时只许一条 pending；见文件头口径 2）。 */
  private refreshProposal(key: ActionTypeKey, scope: string): void {
    const fold = this.mustFold(key, scope);
    const state = this.stateOf(key, scope);
    const pending = [...fold.proposals.values()].find((p) => p.status === "pending");
    const counts = this.countsOf(key, scope);
    if (!counts) {
      if (pending) this.setProposalStatus(fold, pending, "superseded");
      return;
    }
    const toolDef = this.toolDefOf?.(key.tool);
    const never = neverPromoteReason({
      key,
      ...(toolDef !== undefined ? { toolDef } : {}),
      extraMetaToolNames: this.extraMetaToolNames,
    });
    const sampled =
      state.tier === "T1"
        ? countSampledClean(this.log, key, scope, {
            now: this.now(),
            windowMs: this.windowMs,
            graceMs: this.graceMs,
            agentFaultCodes: this.agentFaultCodes,
            scopeOf: this.scopeOf,
            since: state.tierSince,
          })
        : { sampledClean: 0, sampledTotal: 0, sampledCorrections: 0 };
    const assessment = assessPromotion({
      tier: state.tier,
      frozen: state.frozen,
      neverPromote: never,
      counts,
      sampled,
      tierSince: state.tierSince,
      now: this.now(),
      thresholds: this.thresholds,
    });
    if (assessment.eligible && assessment.toTier) {
      if (pending) return; // 已有 pending：保持（见文件头口径 2）
      const proposal: TrustProposal = {
        proposalId: `proposal-${++proposalCounter}-${this.now().toString(36)}`,
        key,
        scope,
        fromTier: state.tier,
        toTier: assessment.toTier,
        evidence: {
          streak: counts.streak,
          reviewed: counts.reviewed,
          clean: counts.clean,
          incidents: counts.incidents,
          sampledClean: sampled.sampledClean,
          sampledTotal: sampled.sampledTotal,
        },
        createdAt: this.now(),
        status: "pending",
      };
      this.appendProposalStatus(fold, proposal);
    } else if (pending) {
      this.setProposalStatus(fold, pending, "superseded");
    }
  }
}

function validateEnvelope(envelope: TrustEnvelope): void {
  if (envelope.amountCap) {
    if (!envelope.amountCap.currency || typeof envelope.amountCap.currency !== "string") {
      throw new TrustError("invalid-envelope", "amountCap.currency is required");
    }
    if (compareDecimal(envelope.amountCap.amount, "0") === undefined) {
      throw new TrustError(
        "invalid-envelope",
        `amountCap.amount "${envelope.amountCap.amount}" is not a decimal`,
      );
    }
  }
  if (envelope.targetPattern !== undefined && envelope.targetPattern.length === 0) {
    throw new TrustError("invalid-envelope", "targetPattern must be non-empty when present");
  }
  if (envelope.dailyAutoCap !== undefined && (!Number.isInteger(envelope.dailyAutoCap) || envelope.dailyAutoCap <= 0)) {
    throw new TrustError("invalid-envelope", "dailyAutoCap must be a positive integer");
  }
}

/* —— 审计呈现（规格 §7）：信任台账一行一 (键, 范围) —— */

export interface TrustLedgerRow {
  key: ActionTypeKey;
  scope: string;
  tier: TrustTier;
  frozen: boolean;
  tierSince: number;
  sampleRate?: number;
  envelope?: TrustEnvelope;
  /** 窗内证据：全部原始计数（可回指事件流手工复算）。 */
  evidence: {
    reviewed: number;
    clean: number;
    edits: number;
    rejects: number;
    autoExecuted: number;
    autoClean: number;
    incidents: number;
    reversions: number;
    streak: number;
    sampledClean: number;
    sampledTotal: number;
  };
  /** 距下一档晋升的缺口（实数；已达资格为空数组）。 */
  missingForPromotion: string[];
  eligibleForPromotion: boolean;
  /** 现行授予的授予者/时刻/提议回指（非授予产生的档位无此项）。 */
  lastGrant?: { grantedBy: string; grantedAt: number; toTier: TrustTier; proposalId: string };
  /** 永不晋升分区标记（命中原因码；台账把红线类单独成区呈现）。 */
  neverPromoteReason?: string;
  /** 规模参考：该范围窗内审批+自动总件数（是规模、不是分数）。 */
  recentVolume: number;
}

export interface TrustLedgerOptions {
  now?: number;
  windowMs?: number;
  graceMs?: number;
  thresholds?: Partial<TrustThresholds>;
  agentFaultCodes?: readonly string[];
  scopeOf?: (input: { actor?: ActorRef; sessionId: string }) => string;
  toolDefOf?: (tool: string) => ToolDef | undefined;
  extraMetaToolNames?: readonly string[];
  scopes?: readonly string[];
}

/**
 * 信任台账（纯派生）：把事件流折成可审计视图。不给综合分、不给
 * 「信心分」——每一列都是可回指事件复算的原始计数与缺口实数；
 * 另给「自动执行清单」（listAutoExecutions）作回标入口（§7）。
 * 本函数构造只读服务读状态，不订阅、不反应、无副作用。
 */
export function deriveTrustLedger(log: EventLog, options: TrustLedgerOptions = {}): TrustLedgerRow[] {
  const now = options.now ?? Date.now();
  const service = new TrustService({
    log,
    now: () => now,
    readonly: true,
    ...(options.windowMs !== undefined ? { windowMs: options.windowMs } : {}),
    ...(options.graceMs !== undefined ? { graceMs: options.graceMs } : {}),
    ...(options.thresholds !== undefined ? { thresholds: options.thresholds } : {}),
    ...(options.agentFaultCodes !== undefined ? { agentFaultCodes: options.agentFaultCodes } : {}),
    ...(options.scopeOf !== undefined ? { scopeOf: options.scopeOf } : {}),
    ...(options.toolDefOf !== undefined ? { toolDefOf: options.toolDefOf } : {}),
    ...(options.extraMetaToolNames !== undefined ? { extraMetaToolNames: options.extraMetaToolNames } : {}),
  });
  const counts = deriveTrustCounts(log, {
    now,
    windowMs: options.windowMs ?? 30 * 24 * 60 * 60 * 1000,
    graceMs: options.graceMs ?? 24 * 60 * 60 * 1000,
    agentFaultCodes: options.agentFaultCodes ?? ["invalid-args"],
    scopeOf: options.scopeOf ?? defaultTrustScope,
  });
  // 最近一次授予按 (键, 范围) 回指 grant 事件流——降级会清掉现行
  // grant 折叠，但历史授予在台账上仍须可回指（§7）。
  const lastGrants = new Map<string, TrustGrant>();
  for (const event of log.queryAudit({ type: EventTypes.TrustGrant })) {
    const grant = (event.data as { grant?: TrustGrant }).grant;
    if (grant) lastGrants.set(scopeKeyId(grant.key, grant.scope), grant);
  }
  const rows: TrustLedgerRow[] = [];
  const seen = new Set<string>();
  const push = (key: ActionTypeKey, scope: string) => {
    const id = scopeKeyId(key, scope);
    if (seen.has(id)) return;
    seen.add(id);
    const state = service.stateOf(key, scope);
    const c = counts.get(id)?.counts;
    const sampled =
      state.tier === "T1"
        ? countSampledClean(log, key, scope, {
            now,
            windowMs: options.windowMs ?? 30 * 24 * 60 * 60 * 1000,
            graceMs: options.graceMs ?? 24 * 60 * 60 * 1000,
            scopeOf: options.scopeOf ?? defaultTrustScope,
            since: state.tierSince,
          })
        : { sampledClean: 0, sampledTotal: 0, sampledCorrections: 0 };
    const toolDef = options.toolDefOf?.(key.tool);
    const never = neverPromoteReason({
      key,
      ...(toolDef !== undefined ? { toolDef } : {}),
      extraMetaToolNames: options.extraMetaToolNames ?? [],
    });
    const assessment = c
      ? assessPromotion({
          tier: state.tier,
          frozen: state.frozen,
          neverPromote: never,
          counts: c,
          sampled,
          tierSince: state.tierSince,
          now,
          thresholds: { ...DEFAULT_TRUST_THRESHOLDS, ...(options.thresholds ?? {}) },
        })
      : { eligible: false, missing: ["no-evidence"] };
    rows.push({
      key,
      scope,
      tier: state.tier,
      frozen: state.frozen,
      tierSince: state.tierSince,
      ...(state.sampleRate !== undefined ? { sampleRate: state.sampleRate } : {}),
      ...(state.envelope !== undefined ? { envelope: state.envelope } : {}),
      evidence: {
        reviewed: c?.reviewed ?? 0,
        clean: c?.clean ?? 0,
        edits: c?.edits ?? 0,
        rejects: c?.rejects ?? 0,
        autoExecuted: c?.autoExecuted ?? 0,
        autoClean: c?.autoClean ?? 0,
        incidents: c?.incidents ?? 0,
        reversions: c?.reversions ?? 0,
        streak: c?.streak ?? 0,
        sampledClean: sampled.sampledClean,
        sampledTotal: sampled.sampledTotal,
      },
      missingForPromotion: assessment.missing,
      eligibleForPromotion: assessment.eligible,
      ...(lastGrants.get(id) !== undefined
        ? {
            lastGrant: {
              grantedBy: lastGrants.get(id)!.grantedBy,
              grantedAt: lastGrants.get(id)!.grantedAt,
              toTier: lastGrants.get(id)!.toTier,
              proposalId: lastGrants.get(id)!.proposalId,
            },
          }
        : {}),
      ...(never !== undefined ? { neverPromoteReason: never } : {}),
      recentVolume: (c?.reviewed ?? 0) + (c?.autoExecuted ?? 0),
    });
  };
  for (const entry of counts.values()) push(entry.key, entry.scope);
  for (const transition of service.transitions()) push(transition.key, transition.scope);
  for (const proposal of service.proposals()) push(proposal.key, proposal.scope);
  const filtered = options.scopes ? rows.filter((row) => options.scopes?.includes(row.scope)) : rows;
  return filtered.sort((a, b) => scopeKeyId(a.key, a.scope).localeCompare(scopeKeyId(b.key, b.scope)));
}

/* —— 自动执行清单（§7）：复核与回标的入口数据 —— */

export interface AutoExecutionRecord {
  callId: string;
  key: ActionTypeKey;
  scope: string;
  tier: "T1" | "T2";
  at: number;
  result: "done" | "not-done" | "unknown" | "pending";
  reverted: boolean;
  reversionBy?: string;
}

/**
 * 自动执行清单：每一件免审批执行（审批事件 by=trust）连同三态
 * 结果与回标状态。回标在宽限期内落 incident 并触发降级（反应
 * 规则）；本清单是人抽查与回标的数据入口（呈现层不属本模块）。
 */
export function listAutoExecutions(
  log: EventLog,
  options: {
    scopeOf?: (input: { actor?: ActorRef; sessionId: string }) => string;
    since?: number;
  } = {},
): AutoExecutionRecord[] {
  const groups = foldCalls(log, options.scopeOf ?? defaultTrustScope);
  const out: AutoExecutionRecord[] = [];
  for (const group of groups.values()) {
    for (const call of group.calls.values()) {
      if (call.decisionBy !== "trust") continue;
      if (options.since !== undefined && (call.decidedAt ?? 0) < options.since) continue;
      out.push({
        callId: call.callId,
        key: group.key,
        scope: group.scope,
        tier: call.decisionCode === "trust-auto-t2" ? "T2" : "T1",
        at: call.decidedAt ?? call.invokeAt ?? 0,
        result: call.outcome === undefined ? "pending" : call.outcome,
        reverted: call.reverted === true,
        ...(call.revertedBy !== undefined ? { reversionBy: call.revertedBy } : {}),
      });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}
