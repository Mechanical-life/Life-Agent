// faces 纯投影/映射叶（D16 自 faces.ts 逐字迁出）：账本行适配、
// G9 自动化触发预校验/来源标识/错误映射、训练批次/设备/自动化
// 定义读面投影。零状态零 I/O；密钥材料纪律随迁——automationView
// 永不回 hookSecretHash 本体、deviceView 永不回公钥 PEM、
// trainingBatchView 永不回样本正文。faces.ts 再导出 billingRowsOf
// 保持导出面不变，内部调用点零改。
import {
  AUTOMATION_EVENT_KINDS,
  nextRunAfter,
  validateSchedule,
  validateWatchTrigger,
  watchTargetRef,
  type AutomationRecord,
  type AutomationTrigger,
} from "../kernel/automations.js";
import type { RouterRecord } from "../kernel/router.js";
import type { BillingEntry } from "../gateway/billing.js";
import { dayKey, type PlatformLedgerRow } from "../gateway/platform.js";
import type { DeviceRecord } from "../runtime/devices.js";
import type { TrainingBatch } from "../runtime/training-upload.js";
import type { ProjectMaterial, ProjectRecord } from "../runtime/projects.js";
import type { UploadStore } from "../runtime/uploads.js";
import type { DictationErrorCode } from "../runtime/dictation.js";
import type { SpeechErrorCode } from "../runtime/speech.js";

/** 账本条目→平台行（新→旧）：用量页与 CSV 的统一适配口。 */
export function billingRowsOf(entries: readonly BillingEntry[]): (PlatformLedgerRow & {
  cachedInputTokens: number;
  reasoningTokens: number;
  malformed: boolean;
  keyRef: string;
})[] {
  return [...entries].reverse().map((entry) => ({
    atMs: entry.time,
    day: dayKey(new Date(entry.time)),
    userId: entry.userId,
    botId: entry.botId,
    providerId: entry.vendor,
    model: entry.model,
    runId: entry.runId,
    scope: entry.track,
    prompt: entry.normalized.inputTokens,
    completion: entry.normalized.outputTokens,
    total: entry.normalized.totalTokens,
    cachedInputTokens: entry.normalized.cachedInputTokens,
    reasoningTokens: entry.normalized.reasoningTokens,
    malformed: entry.normalized.malformed,
    keyRef: entry.keyRef,
  }));
}

/* ---------------- G9 自动化呈现/管理助手（批二十二） ---------------- */

/**
 * 触发形状预校验（给干净错误码用；AutomationStore 内同口径校验
 * 仍是兜底，faces 不复制判定、只先行分类）。合法返回 null。
 */
export function automationTriggerError(trigger: unknown, minWatchIntervalMinutes: number): string | null {
  if (!trigger || typeof trigger !== "object" || Array.isArray(trigger)) return "invalid-trigger";
  const rec = trigger as Record<string, unknown>;
  if (rec.type === "schedule") return validateSchedule(rec.schedule) ? null : "invalid-trigger";
  if (rec.type === "watch") {
    return validateWatchTrigger(trigger, minWatchIntervalMinutes) ? null : "invalid-trigger";
  }
  if (rec.type === "event") {
    return (AUTOMATION_EVENT_KINDS as readonly unknown[]).includes(rec.event) ? null : "invalid-trigger";
  }
  if (rec.type === "webhook") return null;
  return "invalid-trigger";
}

/**
 * 运行来源标识（RB-06 呈现 join）：origin 只到「型」，具体是哪个
 * 监视目标/哪种计划/哪个事件，须经 automationId 回定义面 join。
 * 定义已删或与触发型不符时如实只回到型，不编造标识。
 */
export function automationSourceLabel(
  record: Pick<RouterRecord, "origin" | "automationId">,
  definition: AutomationRecord | undefined,
): string {
  const trigger: AutomationTrigger | undefined =
    definition && definition.trigger.type === record.origin ? definition.trigger : undefined;
  if (record.origin === "watch") {
    return trigger?.type === "watch" ? watchTargetRef(trigger.target) : "watch";
  }
  if (record.origin === "schedule") {
    if (trigger?.type !== "schedule") return "schedule";
    const schedule = trigger.schedule;
    if (schedule.kind === "interval") return `schedule:interval:${schedule.minutes}m`;
    if (schedule.kind === "daily") return `schedule:daily:${schedule.time}`;
    if (schedule.kind === "once") return `schedule:once:${schedule.at}`;
    return `schedule:cron:${schedule.expr}`;
  }
  if (record.origin === "event") {
    return trigger?.type === "event" ? `event:${trigger.event}` : "event";
  }
  return "channel";
}

/** AutomationStore 纯 Error 的 faces 错误映射（状态码与 G8 写面同例）。 */
export function automationStoreErrorStatus(error: Error): { status: number; code: string } {
  const message = error.message;
  if (message.includes("enabled automations")) return { status: 409, code: "automation-limit" };
  if (message.includes("already exists")) return { status: 409, code: "duplicate-automation" };
  if (message.includes("unknown automation")) return { status: 404, code: "unknown-automation" };
  if (message.includes("invalid schedule") || message.includes("invalid watch trigger")) {
    return { status: 400, code: "invalid-trigger" };
  }
  if (message.includes("invalid goal")) return { status: 400, code: "invalid-goal" };
  if (message.includes("invalid tag")) return { status: 400, code: "invalid-tag" };
  if (message.includes("invalid hook secret")) return { status: 400, code: "invalid-hook-secret" };
  return { status: 400, code: "invalid-automation" };
}

/**
 * 自动化定义读面投影（W2-29）：hookSecretHash 是凭据材料——任何
 * 读面都不回哈希本体，只给 hookConfigured 布尔（与「密钥只写不
 * 读」的文件头纪律一致）。写回执同走本投影。
 */
/** 训练上传批次投影（T-71 §5.2）：只给摘要与数字，样本正文永不出面。 */
export function trainingBatchView(batch: TrainingBatch): Record<string, unknown> {
  return {
    id: batch.id,
    groupId: batch.groupId,
    botId: batch.botId,
    sessionId: batch.sessionId,
    createdAt: batch.createdAt,
    status: batch.status,
    sampleCount: batch.samples.length,
    estTokens: batch.estTokens,
    scrubReport: batch.scrubReport,
    retryCount: batch.retryCount,
    ...(batch.lastError !== undefined ? { lastError: batch.lastError } : {}),
    ...(batch.intakeId !== undefined ? { intakeId: batch.intakeId } : {}),
    ...(batch.sentAt !== undefined ? { sentAt: batch.sentAt } : {}),
    consentVersion: batch.consentVersion,
  };
}

/** 设备名册投影（P-马15）：公钥 PEM 不出此面，指纹即识别凭据。 */
export function deviceView(record: DeviceRecord): Record<string, unknown> {
  return {
    deviceId: record.deviceId,
    name: record.name,
    fingerprint: record.fingerprint,
    status: record.status,
    pairedAt: record.pairedAt,
    ...(record.revokedAt !== undefined ? { revokedAt: record.revokedAt } : {}),
    ...(record.revokeReason !== undefined ? { revokeReason: record.revokeReason } : {}),
  };
}

export function automationView(record: AutomationRecord): Record<string, unknown> {
  const { hookSecretHash, ...rest } = record;
  // 任务板（P-马06）：schedule 型给出下次运行时刻（与 store.due 同
  // 锚口径 lastFiredAt ?? createdAt）；停用或非 schedule 型为 null。
  // once 特殊（T-216）：启用且未触发时下一次就是 at 本身（含 at
  // 已过期的「现在就该触发」情形）；已触发或停用为 null。
  let nextRunAt: number | null = null;
  if (record.enabled && record.trigger.type === "schedule") {
    const schedule = record.trigger.schedule;
    nextRunAt =
      schedule.kind === "once"
        ? record.lastFiredAt === undefined
          ? schedule.at
          : null
        : nextRunAfter(schedule, record.lastFiredAt ?? record.createdAt);
  }
  return { ...rest, hookConfigured: !!hookSecretHash, nextRunAt };
}

/* ---- D18 自 faces.ts 逐字迁入：G13 项目视图（摘要不带指令全文与
 * 资料正文、file 资料只给元数据快照不代读本体）＋ G14/G18/G13/G16
 * 错误码→状态码映射。零状态零 I/O，新增依赖全 type-only。 ---- */
/** G13 项目摘要视图：列表用——不带指令全文与资料正文，只有计数。 */
export function projectSummaryView(record: ProjectRecord): Record<string, unknown> {
  return {
    id: record.id,
    name: record.name,
    materialsCount: record.materials.length,
    sessionsCount: record.sessionIds.length,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}

/**
 * G13 项目资料视图：note 带正文（属主详情面，本人项目才可达）；
 * file 只给暂存元数据快照＋当前可用性（本体永远经 UploadStore
 * 绑定读，本面不代读正文）。
 */
export function projectMaterialView(
  material: ProjectMaterial,
  uploads: UploadStore | undefined,
  binding: { botId: string; userId?: string | null },
): Record<string, unknown> {
  if (material.kind === "note") {
    return {
      id: material.id,
      kind: "note",
      title: material.title,
      text: material.text,
      createdAt: material.createdAt,
      updatedAt: material.updatedAt,
    };
  }
  const staged = uploads?.lookup(material.uploadId, binding);
  return {
    id: material.id,
    kind: "file",
    title: material.title,
    uploadId: material.uploadId,
    name: material.name,
    mime: material.mime,
    size: material.size,
    disposition: material.disposition,
    stagedAt: material.stagedAt,
    createdAt: material.createdAt,
    available: Boolean(staged),
  };
}

/** G13 项目详情视图：指令全文＋资料全量＋归属会话。 */
export function projectDetailView(
  record: ProjectRecord,
  uploads: UploadStore | undefined,
  binding: { botId: string; userId?: string | null },
): Record<string, unknown> {
  return {
    ...projectSummaryView(record),
    instructions: record.instructions,
    materials: record.materials.map((material) => projectMaterialView(material, uploads, binding)),
    sessionIds: [...record.sessionIds],
  };
}

/** G14 听写错误码→状态码：未就绪 503、格式不支持 415、超时 504、上游（本地引擎）失败 502。 */
export function dictationErrorStatus(code: DictationErrorCode): number {
  switch (code) {
    case "dictation-not-ready":
      return 503;
    case "audio-too-large":
      return 413;
    case "audio-invalid":
      return 400;
    case "audio-format-unsupported":
      return 415;
    case "dictation-busy":
      return 429;
    case "transcription-timeout":
      return 504;
    case "transcription-failed":
      return 502;
  }
}

/** G18 播报错误码→状态码：与 G14 同表类比（未就绪 503、文本过长 413、超时 504、引擎失败 502；413 在此处系与听写同表的契约类比，见 protocol §24）。 */
export function speechErrorStatus(code: SpeechErrorCode): number {
  switch (code) {
    case "speech-not-ready":
      return 503;
    case "speech-text-empty":
    case "speech-invalid":
      return 400;
    case "speech-text-too-long":
      return 413;
    case "speech-busy":
      return 429;
    case "synthesis-timeout":
      return 504;
    case "synthesis-failed":
      return 502;
  }
}

/** G13 存储层错误码→状态码：校验类 400、配额/归属冲突 409、不存在 404。 */
export function projectErrorStatus(code: string): number {
  if (code === "project-not-found" || code === "material-not-found") return 404;
  if (code === "too-many-projects" || code === "too-many-materials" || code === "session-held-elsewhere") {
    return 409;
  }
  return 400;
}

/** G16 货架错误码→状态码：不存在 404、状态/确认冲突 409、端点与规格 400、连接失败 502。 */
export function shelfErrorStatus(code: string): number {
  if (code === "shelf-entry-not-found" || code === "shelf-install-not-found") return 404;
  if (
    code === "shelf-already-installed" ||
    code === "shelf-catalog-drift" ||
    code === "shelf-not-installed" ||
    code === "shelf-risk-confirm-required" ||
    code === "shelf-confirm-stale" ||
    code === "shelf-pin-mismatch" ||
    code === "shelf-delisted"
  ) {
    return 409;
  }
  if (code === "shelf-connect-failed") return 502;
  return 400;
}
