// 手机操作桥（身体 B5，M2 操作面）：把「已获批的手机动作」从
// 框架侧可靠地投到已配对手机执行、再把执行回执与动作后观察收
// 回来断言——不建第二套治理：审批在工具管线（phone_act 工具
// riskClass=write＋approvalClass=parked，逐次开 InterruptHub
// approval 票，Web/桌面/手机任一面可裁，B4 桥就是手机裁决面），
// 本桥只管审批之后的三件事：
// ① 投递：手机在 NAT 后不可反连，投递走长轮询拉取（watch，
//    与 B4 审批 watch 同构）——推送通道只能提醒、不能承载动作。
// ② 执行租约与单领：动作被一台设备 claim 后独占（先到者胜），
//    claim 后限时回报；等待方超时即取消动作——迟到的执行比不
//    执行更危险（用户已批、模型已收口，手机十分钟后才动手是
//    事故形态），故超时不重投、迟领 409。
// ③ act→observe 闭环：回报带动作后观察（前台 App/可见文本），
//    桥按调用方给的 expect 断言出 verify 裁决（照 B3
//    action_verify 口径：PASS 是证据不是证明；无 expect 时只
//    报执行回执、不冒充已验证）。
// 红线（设计 N2）：FLAG_SECURE 安全屏禁操作——伴随端执行每个
// 动作前必须复查前台是否安全屏，命中即拒报 blocked-secure-
// surface、绝不执行；框架侧收到 observation.secureSurface 的
// 回报同落此终态并明示。设备吊销即断：目标设备被吊销后其排
// 队/已领动作在下一次触碰时即取消，watch 由通道层吊销复查穿
// 透（与 B4 同纪律）。
// 审计纪律（照 B3 P1 修复）：phone/action 事件只记动作种类与
// 安全摘要——type 动作文本永不入账（只记长度），tapText 只记
// 长度＋SHA-256 指纹，观察文本只记命中指纹不记原文。

import { createHash, randomBytes } from "node:crypto";
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { PhoneRevision } from "./phone-revision.js";
import { cleanPhoneText as cleanText } from "./phone-clean-text.js";

/** 坐标口径：0–1000 归一化（与五官 senses-coordinates 同定义）。 */
export const PHONE_COORD_MAX = 1000;

export type PhoneActionSpec =
  | { kind: "tap"; x: number; y: number }
  | { kind: "tapText"; text: string }
  | { kind: "swipe"; fromX: number; fromY: number; toX: number; toY: number; durationMs?: number }
  | { kind: "type"; text: string }
  | { kind: "key"; key: PhoneKey };

export type PhoneKey = "back" | "home" | "enter" | "recent" | "notifications";
export const PHONE_KEYS: readonly PhoneKey[] = ["back", "home", "enter", "recent", "notifications"];

/** 动作后断言期望（调用方给；缺省无期望＝只报执行回执）。 */
export interface PhoneExpect {
  /** 观察文本中须有一条包含此串。 */
  textPresent?: string;
  /** 前台 App 标识须等于此值（伴随端上报的包名/应用 id）。 */
  app?: string;
}

/** 伴随端回报的动作后观察（消毒后入桥：文本条数与长度受限）。 */
export interface PhoneObservation {
  foregroundApp?: string;
  /** 可见文本摘要（无障碍节点名/值）；条数与单条长度在入桥时钳制。 */
  texts?: string[];
  /** 前台是 FLAG_SECURE 安全屏（伴随端如实上报）。 */
  secureSurface?: boolean;
}

export type PhoneActionStatus =
  | "queued"
  | "claimed"
  | "done"
  | "failed"
  | "blocked-secure-surface"
  | "verify-failed"
  | "execution-timeout"
  | "cancelled";

export interface PhoneVerifyVerdict {
  passed: boolean;
  evidence: string;
}

export interface PhoneActionRecord {
  id: string;
  sessionId: string;
  /** 发起租户（actor.userId，托管为 bw:<uid>）；与设备归属必须一致。 */
  ownerUserId: string;
  /** 定向设备（必填：无定向动作可被任一租户设备领走，已废除）。 */
  deviceId: string;
  spec: PhoneActionSpec;
  /** 人话摘要（审批卡与回执呈现用；桥只透传、截断）。 */
  summary: string;
  expect?: PhoneExpect;
  status: PhoneActionStatus;
  createdAt: number;
  claimedBy?: string;
  claimedAt?: number;
  finishedAt?: number;
  /** 终态原因码（伴随端回报 code 或桥内码，如 device-revoked）。 */
  resultCode?: string;
  /** 伴随端回报附言（钳制 500 码点；只随回执呈现，不入事件日志）。 */
  resultNote?: string;
  verify?: PhoneVerifyVerdict;
}

export type PhoneActionReportStatus = "done" | "failed" | "refused";

export interface PhoneActionReport {
  status: PhoneActionReportStatus;
  /** 失败/拒绝原因码（伴随端给，如 element-not-found）。 */
  code?: string;
  note?: string;
  observation?: PhoneObservation;
}

export class PhoneActionError extends Error {
  readonly code:
    | "unknown-action"
    | "already-claimed"
    | "already-finished"
    | "not-claimed-by-device"
    | "device-not-owned"
    | "device-revoked"
    | "invalid-spec";
  constructor(code: PhoneActionError["code"], message: string) {
    super(message);
    this.name = "PhoneActionError";
    this.code = code;
  }
}

/** claim 后未回报的执行租约（缺省 60s）：过租约未回报＝execution-timeout。 */
export const DEFAULT_PHONE_ACTION_LEASE_MS = 60_000;
/** 观察文本钳制：最多 50 条、单条 200 码点（手机卡与回执的呈现上限）。 */
export const PHONE_OBSERVATION_MAX_TEXTS = 50;
export const PHONE_OBSERVATION_TEXT_MAX_CHARS = 200;
export const PHONE_SUMMARY_MAX_CHARS = 500;

/** 文本指纹（审计/证据用：长度＋SHA-256 前 12 位，永不带原文）。 */
export function phoneTextFingerprint(text: string): string {
  const digest = createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
  return `len=${[...text].length} sha=${digest}`;
}

/** 动作安全摘要（入账与轨迹用；type 正文永不出现）。 */
export function phoneActionSummary(spec: PhoneActionSpec): string {
  switch (spec.kind) {
    case "tap":
      return `tap(${spec.x},${spec.y})`;
    case "tapText":
      return `tapText(${phoneTextFingerprint(spec.text)})`;
    case "swipe":
      return `swipe(${spec.fromX},${spec.fromY}->${spec.toX},${spec.toY})`;
    case "type":
      return `type(len=${[...spec.text].length})`;
    case "key":
      return `key(${spec.key})`;
  }
}

function coord(value: unknown, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > PHONE_COORD_MAX) {
    throw new PhoneActionError(
      "invalid-spec",
      `${field} must be a finite number in [0, ${PHONE_COORD_MAX}] (0-1000 normalized coordinates)`,
    );
  }
  return Math.round(value);
}

/** 动作形状校验（入队唯一门）：形状不对响亮拒，不许带病投递。 */
export function validatePhoneActionSpec(raw: unknown): PhoneActionSpec {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new PhoneActionError("invalid-spec", "action spec must be an object");
  }
  const spec = raw as Record<string, unknown>;
  switch (spec.kind) {
    case "tap":
      return { kind: "tap", x: coord(spec.x, "x"), y: coord(spec.y, "y") };
    case "tapText": {
      const text = cleanText(spec.text, 200);
      if (!text) throw new PhoneActionError("invalid-spec", "tapText.text must be a non-empty string");
      return { kind: "tapText", text };
    }
    case "swipe": {
      const out: PhoneActionSpec = {
        kind: "swipe",
        fromX: coord(spec.fromX, "fromX"),
        fromY: coord(spec.fromY, "fromY"),
        toX: coord(spec.toX, "toX"),
        toY: coord(spec.toY, "toY"),
      };
      if (spec.durationMs !== undefined) {
        if (typeof spec.durationMs !== "number" || !Number.isFinite(spec.durationMs) || spec.durationMs < 0 || spec.durationMs > 10_000) {
          throw new PhoneActionError("invalid-spec", "swipe.durationMs must be a finite number in [0, 10000]");
        }
        out.durationMs = Math.round(spec.durationMs);
      }
      return out;
    }
    case "type": {
      if (typeof spec.text !== "string" || spec.text.length === 0) {
        throw new PhoneActionError("invalid-spec", "type.text must be a non-empty string");
      }
      if ([...spec.text].length > 2_000) {
        throw new PhoneActionError("invalid-spec", "type.text exceeds 2000 chars");
      }
      return { kind: "type", text: spec.text };
    }
    case "key": {
      if (typeof spec.key !== "string" || !(PHONE_KEYS as readonly string[]).includes(spec.key)) {
        throw new PhoneActionError("invalid-spec", `key.key must be one of ${PHONE_KEYS.join("/")}`);
      }
      return { kind: "key", key: spec.key as PhoneKey };
    }
    default:
      throw new PhoneActionError("invalid-spec", `unknown action kind ${String(spec.kind)}`);
  }
}

/** 观察消毒（入桥唯一门）：条数/长度钳制，secureSurface 只认 true。 */
export function sanitizePhoneObservation(raw: unknown): PhoneObservation | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const source = raw as Record<string, unknown>;
  const out: PhoneObservation = {};
  const app = cleanText(source.foregroundApp, 128);
  if (app) out.foregroundApp = app;
  if (Array.isArray(source.texts)) {
    const texts: string[] = [];
    for (const item of source.texts.slice(0, PHONE_OBSERVATION_MAX_TEXTS)) {
      const text = cleanText(item, PHONE_OBSERVATION_TEXT_MAX_CHARS);
      if (text) texts.push(text);
    }
    if (texts.length > 0) out.texts = texts;
  }
  if (source.secureSurface === true) out.secureSurface = true;
  return Object.keys(out).length > 0 ? out : undefined;
}

/**
 * act→observe 断言（纯函数）：期望对观察逐条核——全中才 PASS；
 * 证据只带指纹/应用名，不带观察原文（照 B3 证据脱敏口径）。
 */
export function verifyPhoneObservation(
  expect: PhoneExpect,
  observation: PhoneObservation | undefined,
): PhoneVerifyVerdict {
  const failures: string[] = [];
  const hits: string[] = [];
  if (!observation) {
    return { passed: false, evidence: "no post-action observation was reported" };
  }
  if (expect.app !== undefined) {
    if (observation.foregroundApp === expect.app) hits.push(`app=${expect.app}`);
    else failures.push(`foreground app is ${observation.foregroundApp ?? "(unknown)"}, expected ${expect.app}`);
  }
  if (expect.textPresent !== undefined) {
    const hit = (observation.texts ?? []).find((text) => text.includes(expect.textPresent!));
    if (hit) hits.push(`text matched (${phoneTextFingerprint(hit)})`);
    else failures.push(`no visible text containing the expected text in ${(observation.texts ?? []).length} texts`);
  }
  if (failures.length > 0) return { passed: false, evidence: failures.join("; ") };
  return { passed: true, evidence: hits.join("; ") || "observation ok" };
}

/** 通道层消费的桥面（结构化接口，通道不直接依赖实现）。 */
export interface PhoneActionBridge {
  revision(): number;
  /** 某设备当前可领的动作（queued 且定向命中或未定向）。 */
  listDeliverable(deviceId: string): PhoneActionRecord[];
  /** 领取（单领先到者胜）：绑定 claimedBy 并起执行租约。 */
  claim(actionId: string, deviceId: string): PhoneActionRecord;
  /** 回报执行结果：只有领取设备可报；终态在此落定（含 verify）。 */
  report(actionId: string, deviceId: string, report: PhoneActionReport): PhoneActionRecord;
  subscribe(listener: () => void): () => void;
}

export interface PhoneActionsOptions {
  /** 执行租约 ms；缺省 60s。 */
  leaseMs?: number;
  /** 设备授权现查（名册折叠）：注入后吊销在桥内即时生效；缺省不查（通道层已验）。 */
  isDeviceAuthorized?: (deviceId: string) => boolean;
  /**
   * 设备归属现查（名册折叠）：注入后入队/领取/触碰都复核
   * record.ownerUserId 与设备当前归属一致——设备被吊销后改
   * 配给另一租户，旧动作即取消，绝不跨租户执行。缺省不查
   * （纯本地 harness），但 owner+定向设备仍为必填。
   */
  deviceOwnerUserId?: (deviceId: string) => string | undefined;
  /** 时钟注入（测试用）；缺省 Date.now。 */
  now?: () => number;
}

export class PhoneActions implements PhoneActionBridge {
  private readonly log: EventLog;
  private readonly leaseMs: number;
  private readonly isDeviceAuthorized: ((deviceId: string) => boolean) | undefined;
  private readonly deviceOwnerUserId: ((deviceId: string) => string | undefined) | undefined;
  private readonly now: () => number;
  private readonly records = new Map<string, PhoneActionRecord>();
  private readonly waiters = new Map<string, Set<(record: PhoneActionRecord) => void>>();
  private readonly revisions = new PhoneRevision();

  constructor(log: EventLog, options: PhoneActionsOptions = {}) {
    this.log = log;
    this.leaseMs = options.leaseMs ?? DEFAULT_PHONE_ACTION_LEASE_MS;
    this.isDeviceAuthorized = options.isDeviceAuthorized;
    this.deviceOwnerUserId = options.deviceOwnerUserId;
    this.now = options.now ?? Date.now;
  }

  revision(): number {
    return this.revisions.revision();
  }

  subscribe(listener: () => void): () => void {
    return this.revisions.subscribe(listener);
  }

  private bump(): void {
    this.revisions.bump();
  }

  private audit(record: PhoneActionRecord, phase: "queued" | "claimed" | "result"): void {
    this.log.append(record.sessionId, EventTypes.PhoneAction, {
      actionId: record.id,
      phase,
      kind: record.spec.kind,
      summary: phoneActionSummary(record.spec),
      status: record.status,
      ownerUserId: record.ownerUserId,
      deviceId: record.deviceId,
      ...(record.claimedBy ? { claimedBy: record.claimedBy } : {}),
      ...(record.resultCode ? { code: record.resultCode } : {}),
      ...(record.verify
        ? { verifyPassed: record.verify.passed, verifyEvidence: record.verify.evidence }
        : {}),
    });
  }

  private finish(record: PhoneActionRecord, status: PhoneActionStatus, code?: string): PhoneActionRecord {
    record.status = status;
    record.finishedAt = this.now();
    if (code !== undefined) record.resultCode = code;
    this.audit(record, "result");
    this.bump();
    const waiters = this.waiters.get(record.id);
    if (waiters) {
      this.waiters.delete(record.id);
      for (const resolve of [...waiters]) resolve(record);
    }
    return record;
  }

  /** 惰性到期/吊销处置（每次触碰记录时执行，不另起定时器）。 */
  private refresh(record: PhoneActionRecord): PhoneActionRecord {
    if (record.status === "claimed" && record.claimedAt !== undefined && this.now() - record.claimedAt > this.leaseMs) {
      return this.finish(record, "execution-timeout", "execution-lease-expired");
    }
    if (record.status === "queued" || record.status === "claimed") {
      const bound = record.claimedBy ?? record.deviceId;
      if (this.isDeviceAuthorized && bound && !this.isDeviceAuthorized(bound)) {
        return this.finish(record, "cancelled", "device-revoked");
      }
      // 归属漂移（吊销后改配他人）：旧租户动作即取消，不跨租户执行。
      if (
        this.deviceOwnerUserId &&
        this.deviceOwnerUserId(record.deviceId) !== record.ownerUserId
      ) {
        return this.finish(record, "cancelled", "device-not-owned");
      }
    }
    return record;
  }

  /**
   * 入队（审批之后调用——治理纪律见文件头）：形状先验，定向
   * 设备被吊销时响亮拒（不许把动作排给一台已断信任的设备）。
   */
  enqueue(input: {
    sessionId: string;
    spec: unknown;
    summary: string;
    ownerUserId: string;
    deviceId: string;
    expect?: PhoneExpect;
  }): PhoneActionRecord {
    const spec = validatePhoneActionSpec(input.spec);
    const ownerUserId = typeof input.ownerUserId === "string" ? input.ownerUserId.trim() : "";
    if (!ownerUserId || !input.deviceId) {
      throw new PhoneActionError(
        "device-not-owned",
        "phone action requires an owner identity and a targeted device (untargeted actions are not deliverable)",
      );
    }
    if (this.isDeviceAuthorized && !this.isDeviceAuthorized(input.deviceId)) {
      throw new PhoneActionError("device-revoked", `device ${input.deviceId} has been revoked`);
    }
    if (this.deviceOwnerUserId && this.deviceOwnerUserId(input.deviceId) !== ownerUserId) {
      throw new PhoneActionError(
        "device-not-owned",
        `device ${input.deviceId} is not paired to this account`,
      );
    }
    const summary = cleanText(input.summary, PHONE_SUMMARY_MAX_CHARS) ?? phoneActionSummary(spec);
    const record: PhoneActionRecord = {
      id: `pact-${randomBytes(8).toString("hex")}`,
      sessionId: input.sessionId,
      ownerUserId,
      deviceId: input.deviceId,
      spec,
      summary,
      ...(input.expect ? { expect: { ...input.expect } } : {}),
      status: "queued",
      createdAt: this.now(),
    };
    this.records.set(record.id, record);
    this.audit(record, "queued");
    this.bump();
    return record;
  }

  get(actionId: string): PhoneActionRecord | undefined {
    const record = this.records.get(actionId);
    return record ? this.refresh(record) : undefined;
  }

  listDeliverable(deviceId: string): PhoneActionRecord[] {
    const out: PhoneActionRecord[] = [];
    for (const record of this.records.values()) {
      this.refresh(record);
      if (record.status !== "queued") continue;
      if (record.deviceId !== deviceId) continue;
      out.push(record);
    }
    return out;
  }

  claim(actionId: string, deviceId: string): PhoneActionRecord {
    const record = this.records.get(actionId);
    if (!record) throw new PhoneActionError("unknown-action", `unknown phone action ${actionId}`);
    this.refresh(record);
    if (record.status === "cancelled" && record.resultCode === "device-revoked") {
      throw new PhoneActionError("device-revoked", `phone action ${actionId} was cancelled: its device was revoked`);
    }
    if (record.status !== "queued") {
      if (record.claimedBy && record.status === "claimed") {
        throw new PhoneActionError("already-claimed", `phone action ${actionId} is already claimed by ${record.claimedBy}`);
      }
      throw new PhoneActionError("already-finished", `phone action ${actionId} is already ${record.status}`);
    }
    if (record.deviceId !== deviceId) {
      throw new PhoneActionError("not-claimed-by-device", `phone action ${actionId} is targeted at another device`);
    }
    if (this.deviceOwnerUserId && this.deviceOwnerUserId(deviceId) !== record.ownerUserId) {
      throw new PhoneActionError("device-not-owned", `phone action ${actionId} does not belong to this device's account`);
    }
    if (this.isDeviceAuthorized && !this.isDeviceAuthorized(deviceId)) {
      throw new PhoneActionError("device-revoked", `device ${deviceId} has been revoked`);
    }
    record.status = "claimed";
    record.claimedBy = deviceId;
    record.claimedAt = this.now();
    this.audit(record, "claimed");
    this.bump();
    return record;
  }

  report(actionId: string, deviceId: string, report: PhoneActionReport): PhoneActionRecord {
    const record = this.records.get(actionId);
    if (!record) throw new PhoneActionError("unknown-action", `unknown phone action ${actionId}`);
    this.refresh(record);
    if (record.status !== "claimed") {
      throw new PhoneActionError("already-finished", `phone action ${actionId} is already ${record.status}`);
    }
    if (record.claimedBy !== deviceId) {
      throw new PhoneActionError("not-claimed-by-device", `phone action ${actionId} was claimed by ${record.claimedBy}, not ${deviceId}`);
    }
    const observation = sanitizePhoneObservation(report.observation);
    const note = cleanText(report.note, PHONE_SUMMARY_MAX_CHARS);
    if (note) record.resultNote = note;
    // N2 红线落点：安全屏——伴随端拒报 refused 或观察自报安全屏，
    // 一律落 blocked-secure-surface 明示终态，绝不算执行成功。
    if (report.status === "refused" && report.code === "secure-surface") {
      return this.finish(record, "blocked-secure-surface", "secure-surface");
    }
    if (observation?.secureSurface === true) {
      return this.finish(record, "blocked-secure-surface", "secure-surface");
    }
    if (report.status === "refused") {
      return this.finish(record, "failed", report.code ?? "refused");
    }
    if (report.status === "failed") {
      return this.finish(record, "failed", report.code ?? "execution-failed");
    }
    // status=done：有 expect 才断言；断言不过＝verify-failed（动
    // 作执行了但世界没变成期望的样子，与执行失败分开记）。
    if (record.expect) {
      const verdict = verifyPhoneObservation(record.expect, observation);
      record.verify = verdict;
      return this.finish(record, verdict.passed ? "done" : "verify-failed", verdict.passed ? undefined : "verify-failed");
    }
    return this.finish(record, "done");
  }

  /**
   * 等待终态（工具面用）：到点未终局则取消动作并以 cancelled
   * 落定回给等待者——不许动作在等待方放弃后还被手机迟领执行。
   */
  awaitResult(actionId: string, timeoutMs: number): Promise<PhoneActionRecord> {
    const record = this.records.get(actionId);
    if (!record) {
      return Promise.reject(new PhoneActionError("unknown-action", `unknown phone action ${actionId}`));
    }
    this.refresh(record);
    if (record.finishedAt !== undefined) return Promise.resolve(record);
    return new Promise((resolve) => {
      const set = this.waiters.get(actionId) ?? new Set();
      this.waiters.set(actionId, set);
      const done = (final: PhoneActionRecord) => {
        clearTimeout(timer);
        resolve(final);
      };
      set.add(done);
      const timer = setTimeout(() => {
        set.delete(done);
        const current = this.records.get(actionId);
        if (current && current.finishedAt === undefined) {
          resolve(this.finish(current, "cancelled", "wait-timeout"));
        } else if (current) {
          resolve(current);
        }
      }, timeoutMs);
      timer.unref?.();
    });
  }

  /** 显式取消（装配/会话收尾用）：未终局才落 cancelled。 */
  cancel(actionId: string, code = "cancelled"): PhoneActionRecord {
    const record = this.records.get(actionId);
    if (!record) throw new PhoneActionError("unknown-action", `unknown phone action ${actionId}`);
    this.refresh(record);
    if (record.finishedAt !== undefined) return record;
    return this.finish(record, "cancelled", code);
  }
}
