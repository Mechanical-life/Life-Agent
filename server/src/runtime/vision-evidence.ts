// 视觉证据桥（T-84 特色批十，ModLens 移植·P-五04）：给纯文本主
// 模型外挂视觉——图片引用经能力槽位（image 主、ocr 兜底）调视觉
// 模型，产出**结构化证据**（全文转写＋阅读序版面＋实体/关系＋不
// 确定项）喂回回合组装；不是「看图说话」的自由文本转述。
//
// 契约与纪律（设计 t84-batch10-modlens-design-2026-11-18）：
//   - 证据契约形状对位 ModLens 输出契约（MIT，© liustack，形状
//     借用＋归属标注），冻结为我方 v1，不跟上游迭代；实现全自
//     研、只挂我方网关/槽位缝。
//   - 拒收面：ModLens 的 CLI 登录复用（借其他应用订阅登录读图）
//     与保险库/审批治理正面冲突，不移植、不留口子——引擎只走供
//     应商槽位＋网关平台钥路径，凭据由网关 credentialResolver 解
//     析，本模块永不接触钥。
//   - 三条移植纪律：①回退不静默——failover 每次尝试（ok/error/
//     empty/unassigned）全记 attempts 并随 vision/evidence 事件落
//     账；②额度归属标注——成功读数带 servedBy 的 vendor/track/
//     model＋keyRef（指纹级引用）＋usage；③key 轮换只对 auth/限
//     流/配额触发——由网关 KeyQuotaLedger 既有实现承担，本模块
//     只做跨槽位 failover，不碰 key 维度。
//   - 循环零改动：本模块产出 ImageDescriber 缝实现；生产此前未
//     装配该缝（vision-first 恒降级 inline），本批由 server-main
//     接线。全 ref 皆败时转述器抛错，循环既有降级接住——但
//     trace 照落（纪律①）。

import { parseJsonObjectOutput } from "../access/json-output.js";
import { defaultTrackForVendor } from "../access/vendors.js";
import type { SlotResolution } from "../access/slots.js";
import type { UnifiedRequest, VendorAdapter } from "../access/types.js";
import { normalizeUsage } from "../gateway/billing.js";
import type { CallContext, ChainEntry, Gateway } from "../gateway/gateway.js";
import type { ActorRef, SessionEvent } from "../kernel/events.js";
import { EventTypes } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import type { ImageDescribeRequest, ImageDescriber } from "../kernel/loop/types.js";
import { asString, errorMessage, isNonEmptyString } from "./value-checks.js"; /* D131+D177+D178 */
import { booleanValue } from "./boolean-value.js"; /* D209 */
import { mathTrunc } from "./math-trunc.js"; /* D211 */
import { newDate } from "./new-date.js"; /* D248 */
import { arrayReverse } from "./array-reverse.js"; /* D312 */

/* ================= 证据契约 v1（冻结） ================= */

export const VISION_EVIDENCE_VERSION = 1 as const;

export type VisionAttemptOutcome = "ok" | "error" | "empty" | "unassigned";

export interface VisionAttempt {
  slot: string;
  providerId: string;
  model: string;
  outcome: VisionAttemptOutcome;
  latencyMs: number;
  /** 失败短讯（错误名/错误码级）；永不含响应正文与凭据。 */
  error?: string;
}

export interface VisionQuota {
  vendor: string;
  track: string;
  model: string;
  /** 网关 servedBy 的 key 引用（指纹级，永不含钥本体）。 */
  keyRef: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface VisionEvidenceV1 {
  version: typeof VISION_EVIDENCE_VERSION;
  ref: string;
  summary: string;
  transcription: string;
  layout: { kind: string; text: string }[];
  entities: { name: string; kind: string; detail: string }[];
  relations: { from: string; to: string; kind: string }[];
  uncertain: string[];
  /** false＝引擎未回 JSON、原文兜底（诚实标记，不编造字段）。 */
  structured: boolean;
  engine: { slot: string; providerId: string; model: string };
  quota: VisionQuota | null;
  attempts: VisionAttempt[];
  producedAt: string;
}

export type VisionTraceOutcome = "described" | "partial" | "failed";

export interface VisionTrace {
  outcome: VisionTraceOutcome;
  evidence: VisionEvidenceV1[];
  failedRefs: { ref: string; attempts: VisionAttempt[] }[];
}

/* ================= 引擎缝 ================= */

/** 一次读图的原始产出：模型原文＋额度标注（框架侧从 servedBy 组装）。 */
export interface VisionEngineRead {
  text: string;
  quota: VisionQuota | null;
}

/**
 * 视觉引擎：按槽位读一张图。resolution 为 undefined＝该槽位未指
 * 派（引擎据此回 unassigned 语义，由转述器记 attempt、不发网）。
 * 实现可以抛错（转述器记 error attempt 并 failover）。
 */
export interface VisionEngine {
  readonly slot: string;
  read(
    resolution: SlotResolution | undefined,
    ref: string,
    info: ImageDescribeRequest,
  ): Promise<VisionEngineRead>;
}

/** 证据提示词：要求视觉模型只回契约 JSON（meta 字段框架回填）。 */
export const VISION_EVIDENCE_PROMPT = [
  "You are a vision evidence extractor. Look at the attached image and return ONLY a JSON object with exactly these fields:",
  '"summary": one sentence describing the image;',
  '"transcription": the full text visible in the image, transcribed verbatim in reading order (empty string if there is no text);',
  '"layout": an array of {"kind": string, "text": string} regions in reading order (e.g. kind "title", "paragraph", "table", "caption", "ui-element");',
  '"entities": an array of {"name": string, "kind": string, "detail": string} for the salient people, objects, values and labels;',
  '"relations": an array of {"from": string, "to": string, "kind": string} for relations between entities that the image itself shows;',
  '"uncertain": an array of strings naming anything you could not read or are unsure about.',
  "Do not add any other fields. Do not wrap the JSON in markdown fences. Never invent text, numbers or entities that are not visible.",
].join("\n");

/* ================= 解析与渲染（纯函数） ================= */

function asRecordArray<T>(
  value: unknown,
  shape: (item: Record<string, unknown>) => T | undefined,
): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object" || Array.isArray(item)) continue;
    const shaped = shape(item as Record<string, unknown>);
    if (shaped) out.push(shaped);
  }
  return out;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => isNonEmptyString(item)); /* D177 */
}

/**
 * 从模型原文抽首个 JSON 对象（容忍围栏与前后缀文字）；抽不到回
 * undefined。T-230 U2 容错解析接入：语法小伤先修复，修不好仍走
 * 原文转写兜底；后续契约校验一字不变。
 */
export function extractEvidenceJson(raw: string): Record<string, unknown> | undefined {
  const result = parseJsonObjectOutput(raw);
  return result.ok ? result.value : undefined;
}

/**
 * 原文 → 证据（容错成型）：有 JSON 按字段成型（structured=true）；
 * 无 JSON 以原文作转写兜底（structured=false、summary 取首行截
 * 断）——信息不丢、诚实标记，绝不编造版面/实体。
 */
export function parseVisionEvidence(input: {
  rawText: string;
  ref: string;
  engine: VisionEvidenceV1["engine"];
  quota: VisionQuota | null;
  attempts: VisionAttempt[];
  producedAt: string;
}): VisionEvidenceV1 {
  const json = extractEvidenceJson(input.rawText);
  const base: VisionEvidenceV1 = {
    version: VISION_EVIDENCE_VERSION,
    ref: input.ref,
    summary: "",
    transcription: "",
    layout: [],
    entities: [],
    relations: [],
    uncertain: [],
    structured: false,
    engine: input.engine,
    quota: input.quota,
    attempts: input.attempts,
    producedAt: input.producedAt,
  };
  if (!json) {
    const text = input.rawText.trim();
    const firstLine = text.split("\n").find((line) => line.trim().length > 0)?.trim() ?? "";
    return {
      ...base,
      summary: firstLine.slice(0, 200),
      transcription: text,
    };
  }
  const transcription = asString(json.transcription);
  const summary = asString(json.summary) || transcription.split("\n")[0]?.slice(0, 200) || "";
  return {
    ...base,
    structured: true,
    summary,
    transcription,
    layout: asRecordArray(json.layout, (item) => {
      const text = asString(item.text);
      return text ? { kind: asString(item.kind) || "region", text } : undefined;
    }),
    entities: asRecordArray(json.entities, (item) => {
      const name = asString(item.name);
      return name
        ? { name, kind: asString(item.kind) || "entity", detail: asString(item.detail) }
        : undefined;
    }),
    relations: asRecordArray(json.relations, (item) => {
      const from = asString(item.from);
      const to = asString(item.to);
      return from && to ? { from, to, kind: asString(item.kind) || "related" } : undefined;
    }),
    uncertain: asStringArray(json.uncertain),
  };
}

/** 证据 → 回合注记文本（确定性渲染：人读段落在前、JSON 全文在后供模型引用）。 */
export function renderVisionEvidenceNote(evidence: VisionEvidenceV1): string {
  const lines: string[] = [`[Vision evidence v${evidence.version} — ref ${evidence.ref}]`];
  if (evidence.summary) lines.push(`Summary: ${evidence.summary}`);
  if (evidence.transcription) lines.push(`Transcription:\n${evidence.transcription}`);
  if (evidence.layout.length) {
    lines.push(
      `Layout (reading order):\n${evidence.layout.map((region) => `- [${region.kind}] ${region.text}`).join("\n")}`,
    );
  }
  if (evidence.entities.length) {
    lines.push(
      `Entities:\n${evidence.entities.map((entity) => `- ${entity.name} (${entity.kind})${entity.detail ? `: ${entity.detail}` : ""}`).join("\n")}`,
    );
  }
  if (evidence.relations.length) {
    lines.push(
      `Relations:\n${evidence.relations.map((rel) => `- ${rel.from} -${rel.kind}-> ${rel.to}`).join("\n")}`,
    );
  }
  if (evidence.uncertain.length) {
    lines.push(`Uncertain: ${evidence.uncertain.join("; ")}`);
  }
  if (!evidence.structured) {
    lines.push("(The vision engine did not return structured JSON; the transcription above is its raw output.)");
  }
  lines.push(`Evidence JSON: ${JSON.stringify(evidence)}`);
  return lines.join("\n");
}

/* ================= 网关引擎（image/ocr 槽位） ================= */

export interface GatewayVisionEngineDeps {
  gateway: () => Gateway;
  adapters: ReadonlyMap<string, VendorAdapter>;
  /** 槽位逐调用现解析（装配侧接 providerConfig.resolveSlots）。 */
  resolveSlot: (slot: string) => SlotResolution | undefined;
}

/**
 * 槽位类失败（未指派/无适配器）：转述器据 code 记 unassigned
 * attempt。网关/供应商失败走普通 Error（记 error attempt）。
 */
export class VisionSlotError extends Error {
  readonly code: "unassigned" | "no-adapter";
  constructor(code: "unassigned" | "no-adapter", message: string) {
    super(message);
    this.name = "VisionSlotError";
    this.code = code;
  }
}

/**
 * 经网关读图的引擎：链条目按槽位解析拼（vendor＝nativeVendor 优
 * 先、track 走 defaultTrackForVendor，与 modelCredChainEntry 同口
 * 径）；出网/计费/额度/日志全走网关既有面，归因逐调用取请求
 * actor（禁止装配期写死）。resolution 缺席时抛 VisionSlotError
 * （code=unassigned），由转述器记 unassigned attempt、不发网。
 */
export function createGatewayVisionEngine(slot: string, deps: GatewayVisionEngineDeps): VisionEngine {
  return {
    slot,
    async read(resolution, ref, info) {
      const resolved = resolution ?? deps.resolveSlot(slot);
      if (!resolved) {
        throw new VisionSlotError("unassigned", `vision slot "${slot}" has no model assigned`);
      }
      const vendor = resolved.nativeVendor ?? resolved.providerId;
      const track = defaultTrackForVendor(vendor, deps.adapters);
      if (!track) {
        throw new VisionSlotError(
          "no-adapter",
          `vision slot "${slot}" resolves to provider "${resolved.providerId}" (vendor "${vendor}") with no registered adapter`,
        );
      }
      const chain: ChainEntry[] = [{ vendor, track, model: resolved.model }];
      const request: UnifiedRequest = {
        sessionId: info.sessionId,
        messages: [
          { role: "system", content: VISION_EVIDENCE_PROMPT },
          {
            role: "user",
            content: "Extract structured evidence from this image.",
            imageRefs: [ref],
          },
        ],
      };
      const ctx: CallContext = {
        userId: info.actor?.userId ?? "web",
        botId: info.actor?.botId ?? "web",
        runId: `slot:${slot}:${info.sessionId}`,
        sessionId: info.sessionId,
      };
      const { result, servedBy } = await deps.gateway().chatWithChain(request, ctx, chain);
      const usage = normalizeUsage(servedBy.vendor, result.rawUsage);
      const quota: VisionQuota = {
        vendor: servedBy.vendor,
        track: servedBy.track,
        model: servedBy.model,
        keyRef: servedBy.keyRef,
        ...(usage.inputTokens > 0 ? { inputTokens: usage.inputTokens } : {}),
        ...(usage.outputTokens > 0 ? { outputTokens: usage.outputTokens } : {}),
      };
      return { text: result.text, quota };
    },
  };
}

/* ================= failover 转述器 ================= */

export interface VisionDescriberDeps {
  /** 引擎序（先者优先）：装配恒 [image, ocr]。 */
  engines: readonly VisionEngine[];
  /** 槽位解析（逐调用现查，与引擎共用同一口）。 */
  resolveSlot: (slot: string) => SlotResolution | undefined;
  /** trace 落账口（装配侧接 EventLog vision/evidence）。 */
  onTrace?: (info: ImageDescribeRequest, trace: VisionTrace) => void;
  now?: () => number;
  nowIso?: () => string;
}

function attemptError(error: unknown): { outcome: VisionAttemptOutcome; error: string } {
  if (error instanceof VisionSlotError) {
    return { outcome: "unassigned", error: error.code };
  }
  const name = error instanceof Error ? error.name : "Error";
  const message = errorMessage(error);
  return { outcome: "error", error: `${name}: ${message}`.slice(0, 200) };
}

/**
 * 转述器（ImageDescriber 缝实现）：逐 ref 独立走引擎链——首个产
 * 出非空文本者胜出并成证据；全引擎皆败的 ref 记 failedRefs；全
 * 部 ref 皆败才抛错（循环降级 inline），trace 在抛错前照落。
 * onTrace 抛错不影响转述结果（留痕是审计面、不是主链）。
 */
export function createVisionEvidenceDescriber(deps: VisionDescriberDeps): ImageDescriber {
  const now = deps.now ?? Date.now;
  const nowIso = deps.nowIso ?? (() => newDate().toISOString());
  return async (info) => {
    const evidence: VisionEvidenceV1[] = [];
    const failedRefs: VisionTrace["failedRefs"] = [];
    for (const ref of info.refs) {
      const attempts: VisionAttempt[] = [];
      let produced: VisionEvidenceV1 | undefined;
      for (const engine of deps.engines) {
        const resolution = deps.resolveSlot(engine.slot);
        const started = now();
        try {
          const read = await engine.read(resolution, ref, info);
          const latencyMs = Math.max(0, now() - started);
          if (!read.text.trim()) {
            attempts.push({
              slot: engine.slot,
              providerId: resolution?.providerId ?? "",
              model: resolution?.model ?? "",
              outcome: "empty",
              latencyMs,
            });
            continue;
          }
          attempts.push({
            slot: engine.slot,
            providerId: resolution?.providerId ?? "",
            model: resolution?.model ?? "",
            outcome: "ok",
            latencyMs,
          });
          produced = parseVisionEvidence({
            rawText: read.text,
            ref,
            engine: {
              slot: engine.slot,
              providerId: resolution?.providerId ?? "",
              model: resolution?.model ?? "",
            },
            quota: read.quota,
            attempts,
            producedAt: nowIso(),
          });
          break;
        } catch (error) {
          const failure = attemptError(error);
          attempts.push({
            slot: engine.slot,
            providerId: resolution?.providerId ?? "",
            model: resolution?.model ?? "",
            outcome: failure.outcome,
            latencyMs: Math.max(0, now() - started),
            error: failure.error,
          });
        }
      }
      if (produced) evidence.push(produced);
      else failedRefs.push({ ref, attempts });
    }
    const outcome: VisionTraceOutcome =
      evidence.length === 0 ? "failed" : failedRefs.length === 0 ? "described" : "partial";
    try {
      deps.onTrace?.(info, { outcome, evidence, failedRefs });
    } catch {
      /* 留痕失败不挡主链（事件日志自身有其纪律） */
    }
    if (evidence.length === 0) {
      throw new Error(
        `vision evidence: all engines failed for ${info.refs.length} image ref(s) - see vision/evidence trace`,
      );
    }
    return evidence.map(renderVisionEvidenceNote).join("\n\n");
  };
}

/* ================= 检视服务（G17 读面） ================= */

export interface VisionSlotStatus {
  providerId: string;
  model: string;
}

export interface VisionStatus {
  wired: true;
  slots: { image?: VisionSlotStatus; ocr?: VisionSlotStatus };
  /** 任一槽已指派＝可读图；全未指派如实 false。 */
  ready: boolean;
}

export interface VisionEvidenceRecord {
  seq: number;
  time: number;
  sessionId: string;
  outcome: VisionTraceOutcome;
  evidence: VisionEvidenceV1[];
  failedRefs: { ref: string; attempts: VisionAttempt[] }[];
}

export interface VisionEvidenceServiceDeps {
  resolveSlot: (slot: string) => SlotResolution | undefined;
  /** 事件日志读口（装配侧接 EventLog.queryAudit）。 */
  queryAudit: (query: { userId?: string; botId?: string; sessionId?: string; type: string }) => SessionEvent[];
}

const EVIDENCE_LIST_DEFAULT_LIMIT = 20;
const EVIDENCE_LIST_MAX_LIMIT = 50;

/** 检视服务：status 现解析槽位；evidence 按 actor 绑定查账（新→旧）。 */
export class VisionEvidenceService {
  private readonly deps: VisionEvidenceServiceDeps;

  constructor(deps: VisionEvidenceServiceDeps) {
    this.deps = deps;
  }

  status(): VisionStatus {
    const slots: VisionStatus["slots"] = {};
    for (const slot of ["image", "ocr"] as const) {
      const resolution = this.deps.resolveSlot(slot);
      if (resolution) slots[slot] = { providerId: resolution.providerId, model: resolution.model };
    }
    return { wired: true, slots, ready: booleanValue(slots.image ?? slots.ocr) };
  }

  listEvidence(
    actor: ActorRef,
    options: { sessionId?: string; limit?: number } = {},
  ): VisionEvidenceRecord[] {
    const limit = Math.min(
      EVIDENCE_LIST_MAX_LIMIT,
      Math.max(1, mathTrunc(options.limit ?? EVIDENCE_LIST_DEFAULT_LIMIT)),
    );
    const events = this.deps.queryAudit({
      ...(actor.userId ? { userId: actor.userId } : {}),
      ...(actor.botId ? { botId: actor.botId } : {}),
      ...(options.sessionId ? { sessionId: options.sessionId } : {}),
      type: EventTypes.VisionEvidence,
    });
    return arrayReverse(events
      .slice(-limit))
      .map((event) => {
        const data = (event.data ?? {}) as Partial<VisionTrace>;
        return {
          seq: event.seq,
          time: event.time,
          sessionId: event.sessionId,
          outcome: (data.outcome ?? "failed") as VisionTraceOutcome,
          evidence: Array.isArray(data.evidence) ? data.evidence : [],
          failedRefs: Array.isArray(data.failedRefs) ? data.failedRefs : [],
        };
      });
  }
}

/** trace 落账口的装配形状：把转述 trace 写进事件日志（run 会话）。 */
export function visionTraceSink(
  log: EventLog,
): (info: ImageDescribeRequest, trace: VisionTrace) => void {
  return (info, trace) => {
    log.append(
      info.sessionId,
      EventTypes.VisionEvidence,
      {
        outcome: trace.outcome,
        evidence: trace.evidence,
        failedRefs: trace.failedRefs,
      },
      info.actor,
    );
  };
}
