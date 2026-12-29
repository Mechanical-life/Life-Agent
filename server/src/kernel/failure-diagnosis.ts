// 定时任务失败自诊断（T-84 第二波批九，W2-09 / P-肢24）：
// Router 裁决记录落账时由 Router 中央调用本纯函数，把 failed
// （及两类失败型 dropped）的记录分类到五类＋unknown，产出
// 「分类＋诊断码＋证据引用＋一键修复清单」。纪律（docs §22
// 冻结）：
//   - 结论必须挂证据：证据全部派生自记录本身与落账时点 ctx
//     快照值（自证，不依赖事后重读）；无证据定因时只许落
//     code=unknown、人话只许说未知，禁止编借口；
//   - 通道顺序钉死：框架前缀（自产文本，定案）→ reasonCode
//     （特异码定案、文本不再参与；泛码 failed 不携带因果信息
//     落下一通道）→ 作业状态 → 文本模式（worker/模型自产文
//     本，结论只到模式级、码带 -suspect）；负向断言禁止——
//     不命中任何规则恒 unknown，不许以「不像 X」推「是 Y」；
//   - 修复清单按 code 定、永不按 category 推导；只含可逆动
//     作（执行后能用同一套 API 恢复原状，§22 界定）。
// 本层不读时钟、不碰存储：ctx 由调用方（Router）在落账时点
// 组装，全部时间/计数经参数注入，可测可重放。

import type { AutomationRecord, WatchPollStats } from "./automations.js";
import type { RunReasonCode } from "./loop/types.js";
import type {
  FailureCategory,
  FailureDiagnosis,
  FailureDiagnosisCode,
  FailureEvidence,
  FailureRepairAction,
  RouterRecord,
} from "./router-record.js";
export type {
  FailureCategory,
  FailureDiagnosis,
  FailureDiagnosisCode,
  FailureEvidence,
  FailureRepairAction,
} from "./router-record.js";

/* ---------------- shapes (docs §22 冻结，只增不改) ---------------- */

/** 落账时点上下文（Router 组装）：全部是值快照，证据自证靠它。 */
export interface FailureDiagnosisContext {
  /** 名册现行记录（记录所属自动化；已删/无归属时缺省）。 */
  automation?: AutomationRecord;
  /** 当日已触发计数（记录 at 所在日、记录 userId 口径）。 */
  dailyTriggerCount?: number;
  /** 当日触发上限（名册 limits 快照）。 */
  dailyTriggerLimit?: number;
  /** 监视聚合计数（监视型自动化）。 */
  watchStats?: WatchPollStats;
}

/* ---------------- repairs by code（§22 表，只增不改义） ---------------- */

const RERUN_BOTH: readonly FailureRepairAction[] = ["rerun-original", "rerun-current"];
const NO_REPAIRS: readonly FailureRepairAction[] = [];

const REPAIRS_BY_CODE: Record<FailureDiagnosisCode, readonly FailureRepairAction[]> = {
  "daily-trigger-limit": NO_REPAIRS, // 同日重派必再被拦（确定性）
  "automation-disabled": ["enable-automation"],
  "budget-circuit-break": NO_REPAIRS, // 前提是预留/策略，不在一键面
  "budget-quote-required": NO_REPAIRS, // 前提是报价确认，不在一键面
  "run-cap-money": NO_REPAIRS, // 前提是调装配上限
  "provider-quota-suspect": NO_REPAIRS, // 供应商额度重置在外部
  "credential-suspect": RERUN_BOTH, // 落点是「修好凭据后重试」
  "watch-target-auth": NO_REPAIRS, // 失败在探针面，rerun 修不到（见下）
  "watch-target-http": NO_REPAIRS,
  "watch-target-unreachable": NO_REPAIRS,
  "provider-unreachable-suspect": RERUN_BOTH, // 瞬态网络前提
  "watch-target-missing": NO_REPAIRS,
  "watch-probe-unavailable": NO_REPAIRS,
  "watch-target-too-large": NO_REPAIRS,
  "watch-probe-error": NO_REPAIRS,
  "runtime-interrupted": RERUN_BOTH, // 重启后重派
  "local-environment-suspect": RERUN_BOTH, // 环境修好后重试
  "run-cap": NO_REPAIRS, // 同上限必再撞
  "run-stalled": RERUN_BOTH, // 行为性终态、无外部前提待改
  "plan-deviation": NO_REPAIRS, // 同定义必再撞同一偏差
  "preapproval-unconfirmed": RERUN_BOTH, // 重派即重入预运行审批全治理路径
  "governance-refused": NO_REPAIRS, // 同治理门必再拒
  "run-cancelled": RERUN_BOTH, // 取消后重新发起
  unknown: NO_REPAIRS, // 无结论即无修复依据
};

/* ---------------- text patterns（worker/模型自产文本，只到模式级） ---------------- */

interface TextPattern {
  id: string;
  re: RegExp;
  category: FailureCategory;
  code: FailureDiagnosisCode;
}

/**
 * 有序模式表（先命中先赢，顺序＝特异性：凭据＞额度＞不可达＞
 * 环境）。只许正向匹配归因；裸数字（401/429 单独出现）不命中
 * 状态码模式，防端口/编号误杀——状态码必须带 http/status 上
 * 下文或成句短语。
 */
const TEXT_PATTERNS: readonly TextPattern[] = [
  { id: "auth-unauthorized", re: /unauthorized/i, category: "credential", code: "credential-suspect" },
  { id: "auth-invalid-api-key", re: /invalid[_ ]api[_ ]key/i, category: "credential", code: "credential-suspect" },
  { id: "auth-http-401", re: /\bhttp\s+401\b|\bstatus\s+401\b|\b401\s+unauthorized\b/i, category: "credential", code: "credential-suspect" },
  { id: "auth-failed", re: /authentication\s+(failed|error|required)/i, category: "credential", code: "credential-suspect" },
  { id: "auth-expired", re: /expired\s+(credential|token)/i, category: "credential", code: "credential-suspect" },
  { id: "quota-insufficient", re: /insufficient_quota|quota\s+exceeded/i, category: "quota", code: "provider-quota-suspect" },
  { id: "quota-rate-limit", re: /rate[\s_-]?limit|too\s+many\s+requests/i, category: "quota", code: "provider-quota-suspect" },
  { id: "quota-http-429", re: /\bhttp\s+429\b|\bstatus\s+429\b/i, category: "quota", code: "provider-quota-suspect" },
  { id: "quota-billing", re: /billing/i, category: "quota", code: "provider-quota-suspect" },
  { id: "net-enotfound", re: /ENOTFOUND|getaddrinfo/i, category: "target-unreachable", code: "provider-unreachable-suspect" },
  { id: "net-econnrefused", re: /ECONNREFUSED/i, category: "target-unreachable", code: "provider-unreachable-suspect" },
  { id: "net-reset", re: /ECONNRESET|socket\s+hang\s+up/i, category: "target-unreachable", code: "provider-unreachable-suspect" },
  { id: "net-timeout", re: /ETIMEDOUT/i, category: "target-unreachable", code: "provider-unreachable-suspect" },
  { id: "net-fetch-failed", re: /fetch\s+failed/i, category: "target-unreachable", code: "provider-unreachable-suspect" },
  { id: "fs-enoent", re: /ENOENT|no\s+such\s+file/i, category: "environment", code: "local-environment-suspect" },
  { id: "fs-eacces", re: /EACCES|EPERM/i, category: "environment", code: "local-environment-suspect" },
  { id: "fs-notdir", re: /not\s+a\s+directory/i, category: "environment", code: "local-environment-suspect" },
];

/** 命中点前后摘录（≤120 字符）：证据只带片段，不带全文。 */
function excerptAround(text: string, index: number, matchLength: number): string {
  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + matchLength + 40);
  return text.slice(start, end).slice(0, 120);
}

/* ---------------- classifier ---------------- */

type DiagnosableRecord = Pick<
  RouterRecord,
  "id" | "decision" | "reason" | "origin" | "automationId" | "jobId" | "orderId" | "eventIds" | "reasonCode"
>;

/** 记录自带引用（任何通道命中时都附；unknown 地板的全部证据）。 */
function baseEvidence(record: DiagnosableRecord): FailureEvidence[] {
  const evidence: FailureEvidence[] = [{ kind: "record", recordId: record.id }];
  if (record.jobId) evidence.push({ kind: "job", jobId: record.jobId });
  if (record.orderId) evidence.push({ kind: "order", orderId: record.orderId });
  for (const eventId of record.eventIds ?? []) evidence.push({ kind: "event", eventId });
  return evidence;
}

function diagnose(
  record: DiagnosableRecord,
  category: FailureCategory,
  code: FailureDiagnosisCode,
  extra: FailureEvidence[],
): FailureDiagnosis {
  return {
    v: 1,
    category,
    code,
    evidence: [...baseEvidence(record), ...extra],
    repairs: [...REPAIRS_BY_CODE[code]],
  };
}

/** 监视探针错误细分（reason 前缀之后的探针原文，框架自产文本）。 */
function diagnoseWatchProbeError(
  record: DiagnosableRecord,
  ctx: FailureDiagnosisContext,
): FailureDiagnosis {
  const reason = record.reason;
  const suffix = reason.slice("watch-probe-error:".length).trimStart();
  const extra: FailureEvidence[] = [];
  if (ctx.watchStats && record.automationId) {
    extra.push({
      kind: "watch-stats",
      automationId: record.automationId,
      polls: ctx.watchStats.polls,
      errors: ctx.watchStats.errors,
      consecutiveErrors: ctx.watchStats.consecutiveErrors,
    });
  }
  const pattern = (patternId: string, index: number, length: number): FailureEvidence => ({
    kind: "text-pattern",
    patternId,
    excerpt: excerptAround(reason, reason.length - suffix.length + index, length),
  });
  if (/watch-probe-unavailable/.test(suffix)) {
    return diagnose(record, "environment", "watch-probe-unavailable", [
      pattern("probe-unavailable", suffix.indexOf("watch-probe-unavailable"), "watch-probe-unavailable".length),
      ...extra,
    ]);
  }
  const http = /http\s+(\d{3})\b/.exec(suffix);
  if (http) {
    const status = Number(http[1]);
    const ev = pattern("probe-http-status", http.index, http[0].length);
    return status === 401 || status === 403
      ? diagnose(record, "credential", "watch-target-auth", [ev, ...extra])
      : diagnose(record, "target-unreachable", "watch-target-http", [ev, ...extra]);
  }
  if (/not\s+a\s+file|ENOENT|no\s+such\s+file/i.test(suffix)) {
    const m = /not\s+a\s+file|ENOENT|no\s+such\s+file/i.exec(suffix)!;
    return diagnose(record, "environment", "watch-target-missing", [pattern("probe-target-missing", m.index, m[0].length), ...extra]);
  }
  if (/exceeds/i.test(suffix)) {
    const m = /exceeds/i.exec(suffix)!;
    return diagnose(record, "environment", "watch-target-too-large", [pattern("probe-target-too-large", m.index, m[0].length), ...extra]);
  }
  const net = /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|fetch\s+failed|timed?\s?out|aborted/i.exec(suffix);
  if (net) {
    return diagnose(record, "target-unreachable", "watch-target-unreachable", [
      pattern("probe-network", net.index, net[0].length),
      ...extra,
    ]);
  }
  return diagnose(record, "environment", "watch-probe-error", [
    { kind: "text-pattern", patternId: "probe-error", excerpt: suffix.slice(0, 120) },
    ...extra,
  ]);
}

/** reasonCode 通道：特异码定案；泛码/正常码回 null 落下一通道。 */
function diagnoseReasonCode(
  record: DiagnosableRecord,
  reasonCode: RunReasonCode,
): FailureDiagnosis | null {
  const ev: FailureEvidence[] = [{ kind: "reason-code", code: reasonCode }];
  switch (reasonCode) {
    case "budget-circuit-break":
      return diagnose(record, "quota", "budget-circuit-break", ev);
    case "budget-quote-required":
      return diagnose(record, "quota", "budget-quote-required", ev);
    case "cap-money":
      return diagnose(record, "quota", "run-cap-money", ev);
    case "cap-calls":
    case "cap-time":
    case "cap-steps":
      return diagnose(record, "internal", "run-cap", ev);
    case "stalled":
      return diagnose(record, "internal", "run-stalled", ev);
    case "plan-deviation":
      return diagnose(record, "internal", "plan-deviation", ev);
    case "refused-admission":
    case "refused-strike":
      // 类外：治理拒绝，五类无位；证据只许记录内字段（R-8）。
      return diagnose(record, "unknown", "governance-refused", ev);
    case "cancelled":
      return diagnose(record, "unknown", "run-cancelled", ev);
    default:
      // completed（装配异常才出现在失败记录上）与 failed（泛码，
      // §15 定义为「其余一切失败」）都不携带因果信息。
      return null;
  }
}

/**
 * 失败分类（纯函数）：适用门——failed 恒产出（最差 unknown）；
 * dropped 仅失败型前缀白名单 {quota:, watch-probe-error:} 产
 * 出；其余记录回 undefined（不是失败，不挂诊断）。
 */
export function diagnoseFailure(
  record: DiagnosableRecord,
  ctx: FailureDiagnosisContext = {},
): FailureDiagnosis | undefined {
  const reason = record.reason ?? "";
  const isFailed = record.decision === "failed";
  const isFailureDrop =
    record.decision === "dropped" &&
    (reason.startsWith("quota:") || reason.startsWith("watch-probe-error:"));
  if (!isFailed && !isFailureDrop) return undefined;

  /* 通道 1：框架前缀（框架自产文本，定案） */
  if (reason.startsWith("unattended-preapproval-unconfirmed")) {
    return diagnose(record, "unknown", "preapproval-unconfirmed", [
      {
        kind: "text-pattern",
        patternId: "preapproval-unconfirmed",
        excerpt: excerptAround(reason, 0, "unattended-preapproval-unconfirmed".length),
      },
    ]);
  }
  if (reason.startsWith("quota:")) {
    // 一句两因（限额/停用）经 ctx 消歧：Router 落账与 tryFire
    // 同步同函，名册快照即裁决时点状态（非事后现行状态）；
    // enabled=true 时 tryFire 之假只剩限额一因（框架自产的二
    // 选一析取＋快照排除一支＝定案，非负向断言）。名册缺席
    // （纯函数被无 ctx 调用）时前缀本身分不出二因——不许猜，
    // 落地板 unknown（收尾双模型复核 DS-15/Fable-5 采纳项）。
    if (!ctx.automation) {
      return diagnose(record, "unknown", "unknown", []);
    }
    if (ctx.automation.enabled === false) {
      return diagnose(record, "environment", "automation-disabled", [
        {
          kind: "automation-state",
          automationId: ctx.automation.id,
          enabled: false,
          definitionVersion: ctx.automation.version ?? 1,
        },
      ]);
    }
    const quotaEv: FailureEvidence[] = [
      {
        kind: "automation-state",
        automationId: ctx.automation.id,
        enabled: true,
        definitionVersion: ctx.automation.version ?? 1,
      },
    ];
    if (record.automationId && ctx.dailyTriggerCount !== undefined && ctx.dailyTriggerLimit !== undefined) {
      quotaEv.push({
        kind: "quota",
        automationId: record.automationId,
        used: ctx.dailyTriggerCount,
        limit: ctx.dailyTriggerLimit,
      });
    }
    return diagnose(record, "quota", "daily-trigger-limit", quotaEv);
  }
  if (reason.startsWith("watch-probe-error:")) {
    return diagnoseWatchProbeError(record, ctx);
  }

  /* 通道 2：reasonCode（特异码定案，文本通道不再参与） */
  if (record.reasonCode) {
    const byCode = diagnoseReasonCode(record, record.reasonCode);
    if (byCode) return byCode;
  }

  /* 通道 3：作业状态（settle 的 worker job 形状） */
  const jobMatch = /^worker\s+job\s+(\S+?)(?::\s*([\s\S]*))?$/.exec(reason);
  if (jobMatch) {
    const state = jobMatch[1]!;
    const detail = jobMatch[2] ?? "";
    if (/process\s+restart\s+interrupted/i.test(detail)) {
      return diagnose(record, "environment", "runtime-interrupted", [
        {
          kind: "text-pattern",
          patternId: "runtime-restart-interrupted",
          excerpt: excerptAround(reason, reason.indexOf("process"), "process restart interrupted".length),
        },
      ]);
    }
    if (state === "cancelled") {
      return diagnose(record, "unknown", "run-cancelled", []);
    }
    // state=failed：错误文本落通道 4（对整条 reason 扫，形状
    // 前缀不命中任何模式）。
  }

  /* 通道 4：文本模式（worker/模型自产文本，只到模式级） */
  for (const pattern of TEXT_PATTERNS) {
    const m = pattern.re.exec(reason);
    if (m) {
      return diagnose(record, pattern.category, pattern.code, [
        { kind: "text-pattern", patternId: pattern.id, excerpt: excerptAround(reason, m.index, m[0].length) },
      ]);
    }
  }

  /* 地板：无证据定因——只许说未知 */
  return diagnose(record, "unknown", "unknown", []);
}
