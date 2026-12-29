// 主动消息通道（T-84 第二波批十八，W2-18，P-肢08）：outbox 落盘
// 队列＋渠道绑定＋调度泵＋打扰预算。设计正本
// t84-wave2-batch18-outbox-design-2026-11-19.md，口径冻结于
// docs/protocol.md §31。
//
// 纪律摘要（详见设计）：
// - 先落盘、后发送：enqueue 先写店再返回，进程死不丢；发送语义
//   at-least-once（sending 租约回收，崩溃点已达消息可能重发一次）。
// - 发送前遮盖（W2-10 §23 冻结义务）：每次发送尝试、适配器调用
//   之前过 maskOutboundText/maskOutboundArgs，适配器只见遮盖版；
//   命中发 tool/outbound-masked 事件（只记类型/计数/字段路径）。
// - 打扰预算在发送时判定（档案 proactive 分区）：静默窗/日上限
//   命中落 deferred 顺延，不算失败、不计 attempts；urgent 只绕
//   静默窗、不绕日上限。
// - 审批类消息不经 outbox（producer 枚举＋kind 机械钉）：审批的
//   权威面是 InterruptHub 面板＋Web Push 审批窗。
// - 休眠：渠道以适配器接口立形，装配侧未注册适配器/无绑定时
//   入队结构化拒绝（fail-closed），不静默积压。
// - 落盘与 BotMailStore 同纪律：整表快照临时文件＋rename 原子
//   替换；坏文件响亮抛错、拒绝带病启动。

import { existsSync, readFileSync } from "node:fs";
import {
  OUTBOUND_TYPE_ORDER,
  maskOutboundArgs,
  maskOutboundText,
  type OutboundHit,
} from "./outbound-guard.js";
import { EventTypes } from "./events.js";
import type { Scheduler } from "./scheduler.js";
import { isRecord } from "../runtime/is-plain-object.js"; /* D76 */
import { isBoundedString as isBoundedId } from "../runtime/value-checks.js"; /* D121 */
import { writeJsonAtomic as persistJson } from "../runtime/persist-guard.js"; /* D115 */
import { minuteOfDayOption } from "../runtime/int-option.js"; /* D160 */
import { mathTrunc } from "../runtime/math-trunc.js"; /* D211 */
import { numberIsSafeInteger } from "../runtime/number-is-safe-integer.js"; /* D218 */
import { objectGetPrototypeOf } from "../runtime/object-get-prototype-of.js"; /* D227 */
import { newDateValue } from "../runtime/new-date-value.js"; /* D261 */
import { dateGetDate } from "../runtime/date-get-date.js"; /* D311 */
import { dateGetHours } from "../runtime/date-get-hours.js"; /* D314 */

/* ---------------- 常量（设计 §三/§五钉死，只增不改语义） ---------------- */

/** 正文字符上限（入队超限拒绝不截断）。 */
export const OUTBOX_TEXT_MAX = 16_000;
/** 最大发送尝试次数（含首发）。 */
export const OUTBOX_MAX_ATTEMPTS = 5;
/** 第 k 次失败后的退避（毫秒），k＝1..4；第 5 次失败即死信。 */
export const OUTBOX_BACKOFF_MS: readonly number[] = [60_000, 300_000, 1_800_000, 7_200_000];
/** sending 租约（毫秒）：崩溃/挂死后据此回收。 */
export const OUTBOX_LEASE_MS = 120_000;
/** dedupeKey 在终态后的保留窗（毫秒）：吸收生产者崩溃重跑抖动。 */
export const OUTBOX_DEDUPE_WINDOW_MS = 86_400_000;
/** 发送时复检发现 proactive 被关停后的顺延复检间隔（毫秒）。 */
export const OUTBOX_DISABLED_RECHECK_MS = 900_000;
/** 终态记录店内保留（毫秒）：审计与去重窗，过期剪除。 */
export const OUTBOX_TERMINAL_RETENTION_MS = 604_800_000;
/** 打扰预算缺省：静默 22:00–08:00、日上限 20（档案叶未设时）。 */
export const OUTBOX_DEFAULT_QUIET_START_MIN = 22 * 60;
export const OUTBOX_DEFAULT_QUIET_END_MIN = 8 * 60;
export const OUTBOX_DEFAULT_DAILY_CAP = 20;
/** 调度泵在 Scheduler 上的条目 id。 */
export const OUTBOX_WAKE_ID = "outbox:wake";
/** outbox 事件落账的伪会话 id（与 router 伪会话同例）。 */
export const OUTBOX_LOG_SESSION = "outbox";
/** payload 序列化字符上限（loop107：与正文同量级，遮盖面二次方成本封顶）。 */
export const OUTBOX_PAYLOAD_MAX = 16_384;
/** loop107 写面形状帽：身份/种类/去重键/标签/回执码均为短标识，超帽明拒不落盘。 */
const OUTBOX_ID_MAX = 512;
const OUTBOX_KIND_MAX = 128;
const OUTBOX_DEDUPE_MAX = 512;
const OUTBOX_LABEL_MAX = 256;
const OUTBOX_CODE_MAX = 128;
const OUTBOX_REMOTE_ID_MAX = 256;
/** expiresAt 上界（9999-12-31，loop107：防 Infinity/远期毒化到期判定）。 */
const OUTBOX_TIME_MAX = 253_402_300_799_999;

/* ---------------- 类型 ---------------- */

export type OutboxProducer = "run-report" | "automation" | "briefing" | "diagnosis" | "notice";
export const OUTBOX_PRODUCERS: readonly OutboxProducer[] = [
  "run-report",
  "automation",
  "briefing",
  "diagnosis",
  "notice",
];

export type OutboxPriority = "normal" | "urgent";
export type OutboxStatus = "queued" | "deferred" | "sending" | "sent" | "dead";

/** 遮盖命中摘要：只记类型/计数/字段路径，永不记原文（W2-10 同口径）。 */
export interface OutboxMaskSummary {
  hits: OutboundHit[];
  fields: string[];
}

export interface OutboxRecord {
  id: string;
  botId: string;
  channel: string;
  externalId: string;
  producer: OutboxProducer;
  kind: string;
  priority: OutboxPriority;
  /** 正文原文（at-rest 与会话日志同口径；出门以遮盖版为准）。 */
  text: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string;
  status: OutboxStatus;
  attempts: number;
  createdAt: number;
  nextAttemptAt: number;
  leaseUntil?: number;
  sentAt?: number;
  terminalAt?: number;
  expiresAt?: number;
  deadReason?: string;
  lastError?: { code: string; disposition: "retryable" | "permanent" };
  maskSummary?: OutboxMaskSummary;
}

export interface ChannelBinding {
  botId: string;
  channel: string;
  externalId: string;
  label?: string;
  boundAt: number;
}

/** 适配器发送结果：永久条件必须以结构化码＋disposition 返回。 */
export type ChannelSendResult =
  | { ok: true; remoteId?: string }
  | { ok: false; code: string; disposition?: "retryable" | "permanent" };

/** 渠道适配器（本批只立形，真实渠道后批注册）。只见遮盖版内容。 */
export interface ChannelAdapter {
  readonly channel: string;
  send(message: {
    /** outbox 记录 id：渠道侧幂等锚（真实渠道应以此去重重发）。 */
    messageId: string;
    botId: string;
    externalId: string;
    text: string;
    payload?: Record<string, unknown>;
  }): Promise<ChannelSendResult>;
}

/** 事件汇（装配侧接 EventLog；形状与 EventLog.append 前四参对齐）。 */
export interface OutboxEventSink {
  append(
    sessionId: string,
    type: string,
    data: unknown,
    actor?: { userId?: string; botId?: string },
  ): unknown;
}

/** 预算判定所需的档案 proactive 视图（装配侧由档案解析注入）。 */
export interface OutboxProfileView {
  proactive: {
    enabled: boolean;
    quietStartMin?: number;
    quietEndMin?: number;
    dailyCap?: number;
  };
}

/* ---------------- 打扰预算（纯函数） ---------------- */

export interface DisturbanceBudgetConfig {
  quietStartMin?: number;
  quietEndMin?: number;
  dailyCap?: number;
}

export type BudgetVerdict =
  | { allow: true; bypassedQuiet: boolean }
  | { allow: false; reason: "quiet-hours" | "daily-cap"; until: number };

/** loop107：预算配置脏形状收敛——分钟非整数/越界回缺省窗（fail-closed
 * 不静默开窗）、dailyCap 非有限回缺省（NaN 原使 sentToday>=NaN 恒假、
 * 日上限被整段绕过）；cap<=0 保留「一条不发」语义（顺延而非绕过）。 */
function cleanMinuteOfDay(value: number | undefined, fallback: number): number {
  return minuteOfDayOption(value) ?? fallback; /* D160 */
}
function cleanDailyCap(value: number | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return OUTBOX_DEFAULT_DAILY_CAP;
  return Math.floor(value);
}

function localMinutesOfDay(now: number): number {
  const d = newDateValue(now);
  return dateGetHours(d) * 60 + d.getMinutes();
}

/** 某本地时刻当日 startMin 对应的 epoch（分钟取整到分钟头）。 */
function atLocalMinute(now: number, minuteOfDay: number, dayOffset: number): number {
  const d = newDateValue(now);
  d.setDate(dateGetDate(d) + dayOffset);
  d.setHours(Math.floor(minuteOfDay / 60), minuteOfDay % 60, 0, 0);
  return d.getTime();
}

function nextLocalMidnight(now: number): number {
  return atLocalMinute(now, 0, 1);
}

/** 静默窗判定：start===end 视为无窗；start>end 为跨午夜窗。 */
export function quietWindowState(
  now: number,
  startMin: number,
  endMin: number,
): { inWindow: boolean; until: number } {
  if (!Number.isFinite(now)) return { inWindow: false, until: 0 };
  startMin = cleanMinuteOfDay(startMin, OUTBOX_DEFAULT_QUIET_START_MIN);
  endMin = cleanMinuteOfDay(endMin, OUTBOX_DEFAULT_QUIET_END_MIN);
  if (startMin === endMin) return { inWindow: false, until: 0 };
  const min = localMinutesOfDay(now);
  if (startMin < endMin) {
    return min >= startMin && min < endMin
      ? { inWindow: true, until: atLocalMinute(now, endMin, 0) }
      : { inWindow: false, until: 0 };
  }
  // 跨午夜：[start, 24:00) ∪ [00:00, end)
  if (min >= startMin) return { inWindow: true, until: atLocalMinute(now, endMin, 1) };
  if (min < endMin) return { inWindow: true, until: atLocalMinute(now, endMin, 0) };
  return { inWindow: false, until: 0 };
}

/**
 * 打扰预算判定（发送时口径）：静默窗与日上限都命中时取更晚的
 * until 一次顺延（reason 取更晚者，并列取 daily-cap）。urgent 绕
 * 静默窗（bypassedQuiet 留痕）、不绕日上限。当日已发数由调用方
 * 按发送当刻的本地日从店内派生（躺过夜的消息占次日额度）。
 */
export function evaluateDisturbanceBudget(input: {
  now: number;
  sentToday: number;
  priority: OutboxPriority;
  config: DisturbanceBudgetConfig;
}): BudgetVerdict {
  const startMin = cleanMinuteOfDay(input.config.quietStartMin, OUTBOX_DEFAULT_QUIET_START_MIN);
  const endMin = cleanMinuteOfDay(input.config.quietEndMin, OUTBOX_DEFAULT_QUIET_END_MIN);
  const cap = cleanDailyCap(input.config.dailyCap);
  // loop107：sentToday 脏读数按已达上限顺延（fail-closed，不绕日上限）。
  const sentToday =
    typeof input.sentToday === "number" && Number.isFinite(input.sentToday) && input.sentToday >= 0
      ? Math.floor(input.sentToday)
      : Number.MAX_SAFE_INTEGER;
  const quiet = quietWindowState(input.now, startMin, endMin);
  const candidates: { reason: "quiet-hours" | "daily-cap"; until: number }[] = [];
  if (quiet.inWindow && input.priority !== "urgent") {
    candidates.push({ reason: "quiet-hours", until: quiet.until });
  }
  if (sentToday >= cap) {
    candidates.push({ reason: "daily-cap", until: nextLocalMidnight(input.now) });
  }
  if (!candidates.length) {
    return { allow: true, bypassedQuiet: quiet.inWindow && input.priority === "urgent" };
  }
  candidates.sort((a, b) => a.until - b.until || (a.reason === "daily-cap" ? -1 : 1));
  const last = candidates[candidates.length - 1]!;
  return { allow: false, reason: last.reason, until: last.until };
}

function isFiniteTime(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= OUTBOX_TIME_MAX;
}

/**
 * loop107：payload 深清洗＋深拷贝。只收 JSON 形状（plain object/数组/
 * 字符串/有限数字/布尔/null），深度≤10（与遮盖面同界）、节点封顶、
 * 序列化≤OUTBOX_PAYLOAD_MAX；循环引用/BigInt/函数/Date/Map 与
 * __proto__/constructor/prototype 键一律拒——原样落盘时 JSON.stringify
 * 抛错且坏记录已入内存表，整店持久化被一条毒记录楔死；原型键还会
 * 在遮盖拷贝上改写原型。返回的恒为与调用方无别名的副本。
 */
function cleanPayload(value: unknown): Record<string, unknown> | undefined {
  let nodes = 0;
  const walk = (v: unknown, depth: number): unknown => {
    if (++nodes > 1000 || depth > 10) throw new Error("payload too large/deep");
    if (v === null || typeof v === "boolean") return v;
    if (typeof v === "string") return v;
    if (typeof v === "number") {
      if (!Number.isFinite(v)) throw new Error("payload number not finite");
      return v;
    }
    if (Array.isArray(v)) {
      if (v.length > 1000) throw new Error("payload array too large");
      return v.map((item) => walk(item, depth + 1));
    }
    if (isRecord(v)) {
      const proto = objectGetPrototypeOf(v);
      if (proto !== Object.prototype && proto !== null) throw new Error("payload not plain");
      const out: Record<string, unknown> = {};
      for (const [k, item] of Object.entries(v)) {
        if (k === "__proto__" || k === "constructor" || k === "prototype" || k.length > 128) {
          throw new Error("payload key refused");
        }
        out[k] = walk(item, depth + 1);
      }
      return out;
    }
    throw new Error("payload value refused");
  };
  try {
    if (!isRecord(value)) return undefined;
    const cleaned = walk(value, 0) as Record<string, unknown>;
    if (JSON.stringify(cleaned).length > OUTBOX_PAYLOAD_MAX) return undefined;
    return cleaned;
  } catch {
    return undefined;
  }
}

/** loop107：记录/绑定对外恒回深拷贝，别名改写不许绕校验改本体。 */
function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const OUTBOX_STATUSES: readonly OutboxStatus[] = ["queued", "deferred", "sending", "sent", "dead"];

/**
 * loop107：恢复面逐项清洗（顶层 version/records 形状坏仍响亮抛、拒绝
 * 带病启动的原口径不变）。身份坏/重复 id 丢弃（ack 归属不可歧义）；
 * 内容/状态/时刻坏的记录落 dead 保留可见审计、永不发送（原样载入时
 * bogus status 永久卡死、attempts 字符串拼成 "x1"、nextAttemptAt 字符串
 * 永不到期、queued 带旧 terminalAt 被 pruneTerminal 当终态剪掉丢消息、
 * approval-request 可经恢复面绕机械钉）；活跃态剥终态字段、终态补
 * terminalAt、priority 脏值回 normal（不冒充 urgent 绕静默窗）。
 */
function cleanStoredRecord(raw: unknown, seenIds: Set<string>): OutboxRecord | undefined {
  if (!isRecord(raw)) return undefined;
  if (
    !isBoundedId(raw.id, OUTBOX_ID_MAX) ||
    !isBoundedId(raw.botId, OUTBOX_ID_MAX) ||
    !isBoundedId(raw.channel, OUTBOX_ID_MAX) ||
    seenIds.has(raw.id)
  ) {
    return undefined;
  }
  seenIds.add(raw.id);
  const createdAt = isFiniteTime(raw.createdAt) ? Math.floor(raw.createdAt) : 0;
  const record: OutboxRecord = {
    id: raw.id,
    botId: raw.botId,
    channel: raw.channel,
    externalId: isBoundedId(raw.externalId, OUTBOX_ID_MAX) ? raw.externalId : "",
    producer: (OUTBOX_PRODUCERS as readonly string[]).includes(raw.producer as string)
      ? (raw.producer as OutboxProducer)
      : "notice",
    kind: isBoundedId(raw.kind, OUTBOX_KIND_MAX) ? raw.kind : "",
    priority: raw.priority === "urgent" ? "urgent" : "normal",
    text: typeof raw.text === "string" ? raw.text : "",
    status: (OUTBOX_STATUSES as readonly string[]).includes(raw.status as string)
      ? (raw.status as OutboxStatus)
      : "dead",
    attempts:
      typeof raw.attempts === "number" && Number.isFinite(raw.attempts) && raw.attempts > 0
        ? Math.min(Math.floor(raw.attempts), 1_000_000)
        : 0,
    createdAt,
    nextAttemptAt: isFiniteTime(raw.nextAttemptAt) ? Math.floor(raw.nextAttemptAt) : createdAt,
  };
  let invalid = false;
  if (!record.externalId || !record.kind || record.kind === "approval-request") invalid = true;
  if (!(OUTBOX_PRODUCERS as readonly string[]).includes(raw.producer as string)) invalid = true;
  if (typeof raw.text !== "string" || raw.text.trim().length === 0 || raw.text.length > OUTBOX_TEXT_MAX) invalid = true;
  if (!(OUTBOX_STATUSES as readonly string[]).includes(raw.status as string)) invalid = true;
  if (raw.payload !== undefined) {
    const payload = cleanPayload(raw.payload);
    if (payload === undefined) invalid = true;
    else record.payload = payload;
  }
  if (raw.dedupeKey !== undefined) {
    if (isBoundedId(raw.dedupeKey, OUTBOX_DEDUPE_MAX)) record.dedupeKey = raw.dedupeKey;
    // 脏 dedupeKey 只丢键不丢消息（去重失效方向为多发一条、非误吞）。
  }
  if (raw.expiresAt !== undefined) {
    if (isFiniteTime(raw.expiresAt)) record.expiresAt = Math.floor(raw.expiresAt);
    else invalid = true;
  }
  if (isRecord(raw.lastError) && isBoundedId(raw.lastError.code, OUTBOX_CODE_MAX)) {
    record.lastError = {
      code: raw.lastError.code,
      disposition: raw.lastError.disposition === "retryable" ? "retryable" : "permanent",
    };
  }
  if (isRecord(raw.maskSummary) && Array.isArray(raw.maskSummary.hits) && Array.isArray(raw.maskSummary.fields)) {
    const hits = raw.maskSummary.hits.filter(
      (h): h is OutboundHit =>
        isRecord(h) &&
        (OUTBOUND_TYPE_ORDER as readonly string[]).includes(h.type as string) &&
        typeof h.count === "number" &&
        Number.isFinite(h.count) &&
        h.count > 0,
    ).map((h) => ({ type: h.type, count: Math.min(Math.floor(h.count), 1_000_000) }));
    const fields = raw.maskSummary.fields.filter(
      (f): f is string => typeof f === "string" && f.length <= 256,
    ).slice(0, 100);
    if (hits.length) record.maskSummary = { hits, fields };
  }
  const terminal = record.status === "sent" || record.status === "dead";
  if (terminal) {
    const sentAt = isFiniteTime(raw.sentAt) ? Math.floor(raw.sentAt) : undefined;
    const terminalAt = isFiniteTime(raw.terminalAt) ? Math.floor(raw.terminalAt) : undefined;
    if (record.status === "sent" && sentAt !== undefined) record.sentAt = sentAt;
    record.terminalAt = terminalAt ?? sentAt ?? createdAt;
    if (typeof raw.deadReason === "string" && raw.deadReason.length <= OUTBOX_CODE_MAX) {
      record.deadReason = raw.deadReason;
    }
  } else if (record.status === "sending" && isFiniteTime(raw.leaseUntil)) {
    record.leaseUntil = Math.floor(raw.leaseUntil);
  }
  if (invalid && !terminal) {
    record.status = "dead";
    record.terminalAt = createdAt;
    record.deadReason = "invalid-record";
    delete record.leaseUntil;
  } else if (invalid && record.status === "sent") {
    // 已发送的历史行只做审计保留，不因形状坏改判（发送事实不回滚）。
  }
  return record;
}

/* ---------------- OutboxStore ---------------- */

interface OutboxFile {
  version: 1;
  counter: number;
  records: OutboxRecord[];
}

export class OutboxStore {
  private readonly path: string;
  private counter = 0;
  private records: OutboxRecord[] = [];

  constructor(path: string) {
    this.path = path;
    if (existsSync(path)) {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
      const file = (parsed ?? {}) as Partial<OutboxFile>;
      if (file.version !== 1 || !Array.isArray(file.records)) {
        throw new Error(`OutboxStore: stored file at ${path} is invalid (version/records shape)`);
      }
      // loop107：逐项清洗＋counter 修复——counter 落后于既有 id 后缀时
      // 后续 insert 会撞 id（ack/get 归属歧义）、counter 巨大/负数使
      // ++ 不动或产出 outbox--2；以 max(合法 counter, 最大后缀) 为准。
      const seenIds = new Set<string>();
      const cleaned: OutboxRecord[] = [];
      let maxSuffix = 0;
      for (const raw of file.records) {
        const record = cleanStoredRecord(raw, seenIds);
        if (!record) continue;
        cleaned.push(record);
        const m = /^outbox-(\d+)$/.exec(record.id);
        if (m) maxSuffix = Math.max(maxSuffix, Number(m[1]));
      }
      const storedCounter =
        typeof file.counter === "number" &&
        numberIsSafeInteger(file.counter) &&
        file.counter >= 0
          ? file.counter
          : 0;
      this.counter = Math.max(storedCounter, maxSuffix);
      this.records = cleaned;
    }
  }

  private persist(): void {
    const file: OutboxFile = { version: 1, counter: this.counter, records: this.records };
    persistJson(this.path, file);
  }

  insert(draft: Omit<OutboxRecord, "id">): OutboxRecord {
    // loop107：深拷贝入表（调用方改 draft/payload 不改本体）；落盘失败
    // 回滚入表与 counter——坏记录不许留在内存楔死后续全部 persist。
    const record: OutboxRecord = { ...cloneJson(draft), id: `outbox-${++this.counter}` };
    this.records.push(record);
    try {
      this.persist();
    } catch (error) {
      this.records.pop();
      this.counter -= 1;
      throw error;
    }
    return cloneJson(record);
  }

  /** loop107 服务层内部面：本体引用（迁移状态用），对外一律走拷贝面。 */
  rawGet(id: string): OutboxRecord | undefined {
    return this.records.find((r) => r.id === id);
  }
  rawAll(): OutboxRecord[] {
    return this.records;
  }
  rawDue(now: number): OutboxRecord[] {
    return this.records
      .filter(
        (r) =>
          (r.status === "queued" || r.status === "deferred") &&
          Number.isFinite(r.nextAttemptAt) &&
          r.nextAttemptAt <= now,
      )
      .sort((a, b) => a.nextAttemptAt - b.nextAttemptAt || a.createdAt - b.createdAt);
  }

  /** 记录已在内存中被服务迁移后调用：整表落盘（小表口径）。 */
  save(): void {
    this.persist();
  }

  get(id: string): OutboxRecord | undefined {
    const record = this.rawGet(id);
    return record ? cloneJson(record) : undefined;
  }

  all(): OutboxRecord[] {
    return this.records.map((r) => cloneJson(r));
  }

  listForBot(botId: string): OutboxRecord[] {
    return this.records.filter((r) => r.botId === botId).map((r) => cloneJson(r));
  }

  /** 去重扫描：同三元组且（活跃态 或 终态在保留窗内）的既有记录。 */
  findDeduped(botId: string, channel: string, dedupeKey: string, now: number): OutboxRecord | undefined {
    const found = this.rawFindDeduped(botId, channel, dedupeKey, now);
    return found ? cloneJson(found) : undefined;
  }

  /** loop107 服务层内部面（本体引用）。终态去重窗只认过去时刻：
   * terminalAt 在未来时 now-terminalAt 为负、原判定恒真会永久误吞。 */
  rawFindDeduped(botId: string, channel: string, dedupeKey: string, now: number): OutboxRecord | undefined {
    return this.records.find(
      (r) =>
        r.botId === botId &&
        r.channel === channel &&
        r.dedupeKey === dedupeKey &&
        (r.status === "queued" ||
          r.status === "deferred" ||
          r.status === "sending" ||
          (r.terminalAt !== undefined &&
            now - r.terminalAt >= 0 &&
            now - r.terminalAt < OUTBOX_DEDUPE_WINDOW_MS)),
    );
  }

  /** 当日已发数（本地日派生，无第二事实源）：status=sent 且 sentAt 落在 now 的本地当日。 */
  sentTodayCount(botId: string, now: number): number {
    const dayStart = atLocalMinute(now, 0, 0);
    const dayEnd = nextLocalMidnight(now);
    // loop107：sentAt 在未来原会天天计入当日、把日上限永久堵死；
    // 只认落在当日 [00:00, 次日00:00) 的发送。
    return this.records.filter(
      (r) =>
        r.botId === botId &&
        r.status === "sent" &&
        r.sentAt !== undefined &&
        r.sentAt >= dayStart &&
        r.sentAt < dayEnd,
    ).length;
  }

  /** 到期可处理记录（queued/deferred 且 nextAttemptAt<=now），按到期序。 */
  dueRecords(now: number): OutboxRecord[] {
    return this.rawDue(now).map((r) => cloneJson(r));
  }

  /**
   * 最近需泵唤醒的时刻。loop107：可传 includeRecord 过滤泵能处置的
   * 记录（外部渠道 queued/deferred 归消费者领取、泵碰不了，原样计入
   * 会让 armWake 反复排过去时刻、调度器 0ms 忙转刷事件账）；sending
   * 的 leaseUntil 一并计入，租约到期有唤醒回收（原只认 queued/
   * deferred，外部领取后消费者崩溃且无其它唤醒时永久卡 sending）。
   */
  nextDueAt(includeRecord?: (record: OutboxRecord) => boolean): number | undefined {
    let min: number | undefined;
    for (const r of this.records) {
      const at =
        r.status === "queued" || r.status === "deferred"
          ? r.nextAttemptAt
          : r.status === "sending"
            ? r.leaseUntil
            : undefined;
      if (at === undefined || !Number.isFinite(at)) continue;
      if (includeRecord && !includeRecord(r)) continue;
      if (min === undefined || at < min) min = at;
    }
    return min;
  }

  /** 剪除超保留期的终态行；返回是否有变更（变更已落盘）。 */
  pruneTerminal(now: number): boolean {
    const before = this.records.length;
    // loop107：只剪终态行——活跃行带脏 terminalAt 原会被当终态剪掉丢消息。
    this.records = this.records.filter(
      (r) =>
        (r.status !== "sent" && r.status !== "dead") ||
        r.terminalAt === undefined ||
        now - r.terminalAt < OUTBOX_TERMINAL_RETENTION_MS,
    );
    if (this.records.length === before) return false;
    this.persist();
    return true;
  }
}

/* ---------------- ChannelBindingStore ---------------- */

interface ChannelBindingFile {
  version: 1;
  bindings: ChannelBinding[];
}

export class ChannelBindingStore {
  private readonly path: string;
  private bindings: ChannelBinding[] = [];

  constructor(path: string) {
    this.path = path;
    if (existsSync(path)) {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
      const file = (parsed ?? {}) as Partial<ChannelBindingFile>;
      if (file.version !== 1 || !Array.isArray(file.bindings)) {
        throw new Error(`ChannelBindingStore: stored file at ${path} is invalid (version/bindings shape)`);
      }
      // loop107：三元组身份坏仍响亮抛（原口径）；重复三元组先到为准
      // 去重、boundAt/label 脏形状清洗、额外字段剥除（label 对象原样
      // 载入会在呈现面炸/泄漏，重复行使 earliest 判定与解绑语义漂移）。
      const seen = new Set<string>();
      const cleaned: ChannelBinding[] = [];
      for (const raw of file.bindings) {
        const b = raw as ChannelBinding;
        if (
          !isBoundedId(b?.botId, OUTBOX_ID_MAX) ||
          !isBoundedId(b?.channel, OUTBOX_ID_MAX) ||
          !isBoundedId(b?.externalId, OUTBOX_ID_MAX)
        ) {
          throw new Error(`ChannelBindingStore: stored binding in ${path} is invalid (bot/channel/externalId)`);
        }
        const key = `${b.botId}\0${b.channel}\0${b.externalId}`;
        if (seen.has(key)) continue;
        seen.add(key);
        cleaned.push({
          botId: b.botId,
          channel: b.channel,
          externalId: b.externalId,
          ...(typeof b.label === "string" && b.label.length <= OUTBOX_LABEL_MAX
            ? { label: b.label }
            : {}),
          boundAt: isFiniteTime(b.boundAt) ? Math.floor(b.boundAt) : 0,
        });
      }
      this.bindings = cleaned;
    }
  }

  private persist(): void {
    const file: ChannelBindingFile = { version: 1, bindings: this.bindings };
    persistJson(this.path, file);
  }

  find(botId: string, channel: string, externalId: string): ChannelBinding | undefined {
    const found = this.rawFind(botId, channel, externalId);
    return found ? cloneJson(found) : undefined;
  }

  /** loop107 服务层内部面（本体引用）。 */
  rawFind(botId: string, channel: string, externalId: string): ChannelBinding | undefined {
    return this.bindings.find(
      (b) => b.botId === botId && b.channel === channel && b.externalId === externalId,
    );
  }

  /** 注册绑定；同三元组已存在时返回既有（幂等，不重复落行）。 */
  add(binding: ChannelBinding): { binding: ChannelBinding; created: boolean } {
    const existing = this.rawFind(binding.botId, binding.channel, binding.externalId);
    if (existing) return { binding: cloneJson(existing), created: false };
    // loop107：深拷贝入表＋落盘失败回滚（别名改 externalId 原可劫持绑定）。
    const stored = cloneJson(binding);
    this.bindings.push(stored);
    try {
      this.persist();
    } catch (error) {
      this.bindings.pop();
      throw error;
    }
    return { binding: cloneJson(stored), created: true };
  }

  remove(botId: string, channel: string, externalId: string): boolean {
    const before = this.bindings;
    const next = before.filter(
      (b) => !(b.botId === botId && b.channel === channel && b.externalId === externalId),
    );
    if (next.length === before.length) return false;
    this.bindings = next;
    try {
      this.persist();
    } catch (error) {
      this.bindings = before;
      throw error;
    }
    return true;
  }

  listForBot(botId: string): ChannelBinding[] {
    return this.bindings.filter((b) => b.botId === botId).map((b) => cloneJson(b));
  }

  get size(): number {
    return this.bindings.length;
  }
}

/* ---------------- OutboxService ---------------- */

export type OutboxRefusalCode =
  | "invalid-input"
  | "approval-not-via-outbox"
  | "bot-unknown"
  | "proactive-disabled"
  | "binding-missing"
  | "channel-unavailable";

export type EnqueueResult =
  | { ok: true; record: OutboxRecord; deduped: boolean }
  | { ok: false; code: OutboxRefusalCode; reason: string };

export interface EnqueueInput {
  botId: string;
  channel: string;
  externalId: string;
  producer: OutboxProducer;
  kind: string;
  priority?: OutboxPriority;
  text: string;
  payload?: Record<string, unknown>;
  dedupeKey?: string;
  expiresAt?: number;
}

export interface OutboxServiceOptions {
  store: OutboxStore;
  bindings: ChannelBindingStore;
  events?: OutboxEventSink;
  scheduler?: Scheduler;
  now?: () => number;
  /** 档案视图提供者：未知 bot 返回 undefined（入队以 bot-unknown 拒）。 */
  profileOf?: (botId: string) => OutboxProfileView | undefined;
  adapters?: ChannelAdapter[];
  /**
   * 外部投递渠道（M-05，2026-11-21）：由跨进程消费者（如站点网关
   * 经 faces 拉取/回执面）负责真投递的渠道名。入队可用性认「适
   * 配器已注册或渠道在此外部名单」；进程内泵对外部渠道记录一律
   * 不碰（不代发、不判死），记录只经 claimPending/ackClaimed 迁移。
   */
  externalChannels?: readonly string[];
  /** 泵在 kick 路径抛错时的上报面（不吞：装配侧落日志）。 */
  onError?: (error: unknown) => void;
}

/** 外部消费者领取到的待投递视图：正文/载荷恒为遮盖版（与进程内适配器同口径）。 */
export interface OutboxClaimedView {
  id: string;
  botId: string;
  channel: string;
  externalId: string;
  producer: OutboxProducer;
  kind: string;
  priority: OutboxPriority;
  /** 遮盖版正文（原文只在 OutboxStore 本体）。 */
  text: string;
  /** 遮盖版载荷（原文只在 OutboxStore 本体）。 */
  payload?: Record<string, unknown>;
  attempts: number;
  leaseUntil: number;
  createdAt: number;
}

export type OutboxAckResult =
  | { ok: true; status: OutboxStatus }
  | { ok: false; code: "not-found" | "not-external" | "not-claimed" | "invalid-outcome" };

function mergeHits(a: OutboundHit[], b: OutboundHit[]): OutboundHit[] {
  const counts = new Map<string, number>();
  for (const h of [...a, ...b]) counts.set(h.type, (counts.get(h.type) ?? 0) + h.count);
  return OUTBOUND_TYPE_ORDER.filter((t) => counts.has(t)).map((t) => ({
    type: t,
    count: counts.get(t)!,
  }));
}

export class OutboxService {
  private readonly store: OutboxStore;
  private readonly bindings: ChannelBindingStore;
  private readonly events: OutboxEventSink | undefined;
  private readonly scheduler: Scheduler | undefined;
  private readonly now: () => number;
  private readonly profileOf: OutboxServiceOptions["profileOf"];
  private readonly onError: OutboxServiceOptions["onError"];
  private readonly externalChannels: ReadonlySet<string>;
  private readonly adapters = new Map<string, ChannelAdapter>();
  private pumping = false;
  private pumpRequested = false;
  private closed = false;

  constructor(options: OutboxServiceOptions) {
    this.store = options.store;
    this.bindings = options.bindings;
    this.events = options.events;
    this.scheduler = options.scheduler;
    this.now = options.now ?? (() => Date.now());
    this.profileOf = options.profileOf;
    this.onError = options.onError;
    this.externalChannels = new Set(options.externalChannels ?? []);
    for (const adapter of options.adapters ?? []) this.adapters.set(adapter.channel, adapter);
  }

  /** 渠道是否由外部消费者投递（M-05）：泵回避与 claim/ack 的作用域判据。 */
  isExternalChannel(channel: string): boolean {
    return this.externalChannels.has(channel);
  }

  registerAdapter(adapter: ChannelAdapter): void {
    this.adapters.set(adapter.channel, adapter);
  }

  hasAdapter(channel: string): boolean {
    return this.adapters.has(channel);
  }

  private emit(type: string, data: unknown, botId?: string): void {
    // loop107：记账故障不许反噬投递事实——原 queued 事件抛错使 enqueue
    // 抛错但记录已落盘将照发（生产者重试成重复）、masked 事件抛错使
    // attempts 空烧且适配器永不被调用。事实源优先，故障走 onError。
    try {
      this.events?.append(OUTBOX_LOG_SESSION, type, data, botId ? { botId } : undefined);
    } catch (error) {
      try {
        this.onError?.(error);
      } catch {
        // 上报面再坏也不中断投递。
      }
    }
  }

  /* -------- 绑定面 -------- */

  bindChannel(input: {
    botId: string;
    channel: string;
    externalId: string;
    label?: string;
  }): { ok: true; binding: ChannelBinding; created: boolean } | { ok: false; code: "invalid-input"; reason: string } {
    if (
      !isBoundedId(input.botId, OUTBOX_ID_MAX) ||
      !isBoundedId(input.channel, OUTBOX_ID_MAX) ||
      !isBoundedId(input.externalId, OUTBOX_ID_MAX) ||
      (input.label !== undefined &&
        (typeof input.label !== "string" || input.label.length > OUTBOX_LABEL_MAX))
    ) {
      return { ok: false, code: "invalid-input", reason: "botId/channel/externalId are required bounded strings; label must be a bounded string" };
    }
    const { binding, created } = this.bindings.add({
      botId: input.botId,
      channel: input.channel,
      externalId: input.externalId,
      ...(input.label ? { label: input.label } : {}),
      boundAt: this.now(),
    });
    if (created) {
      this.emit(
        EventTypes.OutboxChannelBound,
        { botId: binding.botId, channel: binding.channel, externalId: binding.externalId },
        binding.botId,
      );
    }
    this.armWake();
    return { ok: true, binding, created };
  }

  unbindChannel(botId: string, channel: string, externalId: string): boolean {
    const removed = this.bindings.remove(botId, channel, externalId);
    if (removed) {
      this.emit(EventTypes.OutboxChannelUnbound, { botId, channel, externalId }, botId);
    }
    return removed;
  }

  /* -------- 入队（严格模式，fail-closed） -------- */

  enqueue(input: EnqueueInput): EnqueueResult {
    // 形状校验：坏输入在门口响亮拒绝，不落盘。
    if (
      !isBoundedId(input.botId, OUTBOX_ID_MAX) ||
      !isBoundedId(input.channel, OUTBOX_ID_MAX) ||
      !isBoundedId(input.externalId, OUTBOX_ID_MAX) ||
      typeof input.text !== "string" ||
      input.text.trim().length === 0 ||
      !isBoundedId(input.kind, OUTBOX_KIND_MAX) ||
      !(OUTBOX_PRODUCERS as readonly string[]).includes(input.producer) ||
      (input.priority !== undefined && input.priority !== "normal" && input.priority !== "urgent") ||
      (input.dedupeKey !== undefined && !isBoundedId(input.dedupeKey, OUTBOX_DEDUPE_MAX)) ||
      (input.expiresAt !== undefined && !isFiniteTime(input.expiresAt))
    ) {
      return { ok: false, code: "invalid-input", reason: "botId/channel/externalId/producer/kind/text are required bounded values; priority/dedupeKey/expiresAt must be well-shaped when present" };
    }
    if (input.text.length > OUTBOX_TEXT_MAX) {
      return { ok: false, code: "invalid-input", reason: `text exceeds ${OUTBOX_TEXT_MAX} characters (refused, never truncated)` };
    }
    // loop107：payload 深清洗（循环/BigInt/原型键/超帽明拒、深拷贝入队）。
    const payload = input.payload !== undefined ? cleanPayload(input.payload) : undefined;
    if (input.payload !== undefined && payload === undefined) {
      return { ok: false, code: "invalid-input", reason: `payload must be a JSON-shaped plain object within ${OUTBOX_PAYLOAD_MAX} serialized characters` };
    }
    // 审批机械钉：审批请求不经 outbox（权威面 InterruptHub＋Web Push）。
    if (input.kind === "approval-request") {
      return { ok: false, code: "approval-not-via-outbox", reason: "approval requests never travel via outbox; use the InterruptHub/Web Push approval face" };
    }
    const now = this.now();
    // 幂等：同三元组已有活跃/保留窗内记录 → 返回既有，不新建。
    if (input.dedupeKey) {
      const existing = this.store.rawFindDeduped(input.botId, input.channel, input.dedupeKey, now);
      if (existing) {
        // loop107：同 dedupeKey 指向不同收件人是生产者误用——原回
        // deduped 成功但消息只去旧收件人、新收件人静默收不到还报已入队。
        if (existing.externalId !== input.externalId) {
          return { ok: false, code: "invalid-input", reason: "dedupeKey already used for a different externalId on this bot/channel" };
        }
        return { ok: true, record: cloneJson(existing), deduped: true };
      }
    }
    // 总闸（P-马18 评估结论：档案 proactive.enabled 即总闸）。
    const profile = this.profileOf?.(input.botId);
    if (this.profileOf && profile === undefined) {
      return { ok: false, code: "bot-unknown", reason: `unknown bot "${input.botId}"` };
    }
    if (profile && !profile.proactive.enabled) {
      return { ok: false, code: "proactive-disabled", reason: "proactive is disabled in the bot profile (master switch)" };
    }
    // 渠道身份同源：三元组须与绑定精确匹配；适配器须已注册（休眠期响亮拒绝）。
    if (!this.bindings.rawFind(input.botId, input.channel, input.externalId)) {
      return { ok: false, code: "binding-missing", reason: "no channel binding for this (botId, channel, externalId)" };
    }
    // 渠道可用性：进程内适配器已注册，或渠道在外部投递名单（M-05，
    // 由跨进程消费者领取投递）——两者皆无才响亮拒绝。
    if (!this.adapters.has(input.channel) && !this.externalChannels.has(input.channel)) {
      return { ok: false, code: "channel-unavailable", reason: `no adapter registered for channel "${input.channel}"` };
    }
    const record = this.store.insert({
      botId: input.botId,
      channel: input.channel,
      externalId: input.externalId,
      producer: input.producer,
      kind: input.kind,
      priority: input.priority ?? "normal",
      text: input.text,
      ...(payload !== undefined ? { payload } : {}),
      ...(input.dedupeKey !== undefined ? { dedupeKey: input.dedupeKey } : {}),
      ...(input.expiresAt !== undefined ? { expiresAt: Math.floor(input.expiresAt) } : {}),
      status: "queued",
      attempts: 0,
      createdAt: now,
      nextAttemptAt: now,
    });
    this.emit(
      EventTypes.OutboxQueued,
      {
        id: record.id,
        botId: record.botId,
        channel: record.channel,
        producer: record.producer,
        kind: record.kind,
        priority: record.priority,
      },
      record.botId,
    );
    this.armWake();
    this.kick();
    return { ok: true, record, deduped: false };
  }

  /* -------- 外部领取/回执面（M-05，2026-11-21） -------- */

  /**
   * 外部消费者领取待投递：只取指定 bot 名下、渠道在
   * externalChannels 内、已到期（queued/deferred）的记录，逐条
   * 过与泵同源的前置判定——过期/绑定消失判死（与泵一致）、总
   * 闸/预算命中落 deferred 跳过（不计 attempts）；过闸的记录做
   * 发送前遮盖（记录本体不覆写，只回遮盖版视图）、attempts+=1、
   * 落 sending＋租约并入账 OutboxClaimed。同步执行：领取与落盘
   * 之间无 await，单进程内双消费者并发领取同一条不可能发生；
   * 进程重启/租约过期由回收器回 queued 供再领（at-least-once
   * 不变，外部消费者须按 messageId 幂等）。
   */
  claimPending(input: { botId: string; channel?: string; limit?: number }): OutboxClaimedView[] {
    if (!isBoundedId(input.botId, OUTBOX_ID_MAX)) return [];
    if (input.channel !== undefined && !isBoundedId(input.channel, OUTBOX_ID_MAX)) return [];
    // loop107：领取前先回收过期租约——原只靠泵回收，而外部渠道泵不碰、
    // armWake 又不认 sending 租约，消费者领取后崩溃即永久卡 sending，
    // 轮询 claimPending 永远领不回。只回收外部渠道，不抢进程内在途。
    this.reclaimExpiredLeases(true);
    const now = this.now();
    const limit =
      input.limit !== undefined && Number.isFinite(input.limit) && input.limit > 0
        ? Math.min(mathTrunc(input.limit), 100)
        : 50;
    const views: OutboxClaimedView[] = [];
    for (const record of this.store.rawDue(now)) {
      if (record.botId !== input.botId) continue;
      if (!this.externalChannels.has(record.channel)) continue;
      if (input.channel !== undefined && record.channel !== input.channel) continue;
      if (views.length >= limit) break;
      // 过期/绑定复检与泵同口径判死（领取路径的判死点在此）。
      if (record.expiresAt !== undefined && record.expiresAt <= now) {
        this.toDead(record, "expired");
        continue;
      }
      if (!this.bindings.rawFind(record.botId, record.channel, record.externalId)) {
        this.toDead(record, "binding-gone");
        continue;
      }
      // loop107：尝试上限在领取面同关——领取不回执反复回收原可无限
      // 重领（attempts 8+ 仍领），上限只在 ack 失败落定时才生效。
      if (record.attempts >= OUTBOX_MAX_ATTEMPTS) {
        this.toDead(record, "attempts-exhausted");
        continue;
      }
      // loop107：同批已领取数计入日上限——原整批领取时 sentToday 恒为
      // 批前值，cap=2 一批领走 5 条，预算在外部面形同虚设（泵面串行无此洞）。
      const gate = this.gateBeforeSend(record, now, views.length);
      if (gate.kind === "defer") {
        this.deferForGate(record, gate.reason, gate.until);
        continue;
      }
      // 发送前遮盖（§23 义务）：消费者只见遮盖版；命中逐尝试留痕。
      const { textResult, argsResult } = this.maskAndMarkSending66(record, now);
      this.emit(
        EventTypes.OutboxClaimed,
        {
          id: record.id,
          botId: record.botId,
          channel: record.channel,
          producer: record.producer,
          kind: record.kind,
          attempts: record.attempts,
          leaseUntil: record.leaseUntil,
        },
        record.botId,
      );
      views.push({
        id: record.id,
        botId: record.botId,
        channel: record.channel,
        externalId: record.externalId,
        producer: record.producer,
        kind: record.kind,
        priority: record.priority,
        text: textResult.text,
        ...(argsResult !== undefined ? { payload: argsResult.args } : {}),
        attempts: record.attempts,
        leaseUntil: record.leaseUntil!,
        createdAt: record.createdAt,
      });
    }
    return views;
  }

  /**
   * 外部消费者回执：归属在服务层复核——记录不存在或不属该 bot
   * 一律 not-found（不泄露他人记录存在性）；非外部渠道
   * not-external；非 sending（未领取/已落定）not-claimed。落定
   * 走 settleSend 与泵同源。租约已过期但记录仍 sending（回收器
   * 尚未跑）时接受回执：投递可能已真实发生，接受回执比重复投
   * 递更符合 at-least-once 的收敛方向（裁断记于本批报告）。
   */
  ackClaimed(id: string, botId: string, outcome: ChannelSendResult): OutboxAckResult {
    const record = this.store.rawGet(id);
    if (!record || record.botId !== botId) return { ok: false, code: "not-found" };
    if (!this.externalChannels.has(record.channel)) return { ok: false, code: "not-external" };
    if (record.status !== "sending") return { ok: false, code: "not-claimed" };
    // loop107：回执形状清洗——code 对象原样落 lastError/deadReason 并
    // 进事件账、remoteId 无帽进事件；ok 非布尔明拒不落定。
    if (!isRecord(outcome) || typeof outcome.ok !== "boolean") {
      return { ok: false, code: "invalid-outcome" };
    }
    const cleanOutcome: ChannelSendResult = outcome.ok
      ? {
          ok: true,
          ...(isBoundedId(outcome.remoteId, OUTBOX_REMOTE_ID_MAX)
            ? { remoteId: outcome.remoteId }
            : {}),
        }
      : {
          ok: false,
          code: isBoundedId(outcome.code, OUTBOX_CODE_MAX) ? outcome.code : "send-failed",
          disposition: outcome.disposition === "retryable" ? "retryable" : "permanent",
        };
    this.settleSend(record, cleanOutcome, false);
    this.armWake();
    return { ok: true, status: record.status };
  }

  /* -------- 启动/关停 -------- */

  /**
   * 启动序（钉死）：店已载入（构造期）→ 适配器已注册 → 回收
   * sending 孤儿 → 剪除过期终态 → 武装泵并首泵。
   */
  start(): void {
    const now = this.now();
    let reclaimed = false;
    for (const record of this.store.rawAll()) {
      if (record.status !== "sending") continue;
      record.status = "queued";
      record.nextAttemptAt = now;
      delete record.leaseUntil;
      reclaimed = true;
      this.emit(EventTypes.OutboxReclaimed, { id: record.id, attempts: record.attempts }, record.botId);
    }
    if (reclaimed) this.store.save();
    this.store.pruneTerminal(now);
    this.armWake();
    this.kick();
  }

  close(): void {
    this.closed = true;
    if (this.scheduler) this.scheduler.cancel(OUTBOX_WAKE_ID);
  }

  /* -------- 调度泵 -------- */

  private kick(): void {
    if (this.closed) return;
    if (this.pumping) {
      this.pumpRequested = true;
      return;
    }
    void this.pump().catch((error) => this.onError?.(error));
  }

  /** 按最近到期时刻再武装一次性唤醒（Scheduler 同 id 抛错，先 cancel）。 */
  private armWake(): void {
    if (!this.scheduler || this.closed) return;
    this.scheduler.cancel(OUTBOX_WAKE_ID);
    // loop107：只为泵能处置的记录武装——外部 queued/deferred 归消费
    // 者领取，计入会反复排过去时刻忙转（实测 300ms 内 83 次 fire、
    // 每次还刷 schedule 事件账）；sending 租约（含外部）计入回收唤醒。
    const next = this.store.nextDueAt(
      (r) => r.status === "sending" || !this.externalChannels.has(r.channel),
    );
    if (next === undefined) return;
    this.scheduler.schedule(OUTBOX_WAKE_ID, next, () => this.kick());
  }

  async pump(): Promise<void> {
    if (this.pumping) {
      this.pumpRequested = true;
      return;
    }
    this.pumping = true;
    try {
      do {
        this.pumpRequested = false;
        this.reclaimExpiredLeases();
        const due = this.store.rawDue(this.now());
        for (const record of due) {
          if (this.closed) break;
          // 逐条串行；处理中店面会变，每条按 id 现取现判。单条的
          // 基础设施异常（落盘/事件写失败等）不许堵住整轮泵：上报
          // 后继续下一条，该条由租约回收/下轮泵再处理。
          const current = this.store.rawGet(record.id);
          if (!current || (current.status !== "queued" && current.status !== "deferred")) continue;
          if (current.nextAttemptAt > this.now()) continue;
          try {
            await this.processOne(current);
          } catch (error) {
            this.onError?.(error);
          }
        }
      } while (this.pumpRequested && !this.closed);
    } finally {
      this.pumping = false;
      this.store.pruneTerminal(this.now());
      this.armWake();
    }
  }

  /** 运行期租约回收：leaseUntil 已过的 sending 视作挂死，回 queued。
   * loop107：externalOnly 时只回收外部渠道（claimPending 前置回收）；
   * 无 leaseUntil 的 sending（脏恢复/半写）同样回收，原恒跳过永久卡死。 */
  private reclaimExpiredLeases(externalOnly = false): void {
    const now = this.now();
    for (const record of this.store.rawAll()) {
      if (record.status !== "sending") continue;
      if (externalOnly && !this.externalChannels.has(record.channel)) continue;
      if (record.leaseUntil !== undefined && record.leaseUntil > now) continue;
      record.status = "queued";
      record.nextAttemptAt = now;
      delete record.leaseUntil;
      this.store.save();
      this.emit(EventTypes.OutboxReclaimed, { id: record.id, attempts: record.attempts }, record.botId);
    }
  }

  /**
   * 发送前闸（进程内泵与外部领取共用）：总闸复检＋打扰预算——命
   * 中一律顺延（不计 attempts），由 deferForGate 落 deferred。过
   * 期与绑定复检不在此闸：判死点在两条路径位置不同（泵在
   * processOne 头、领取在 claimPending 逐条头），各自明写不藏。
   */
  private gateBeforeSend(
    record: OutboxRecord,
    now: number,
    extraSentToday = 0,
  ):
    | { kind: "defer"; reason: "proactive-disabled" | "quiet-hours" | "daily-cap"; until: number }
    | { kind: "go"; bypassedQuiet: boolean } {
    // 总闸发送时复检：入队后被关停 proactive 的消息不许照发——落
    // deferred 顺延复检（不计 attempts），重新开启后自动续发。
    const profile = this.profileOf?.(record.botId);
    if (profile && !profile.proactive.enabled) {
      return { kind: "defer", reason: "proactive-disabled", until: now + OUTBOX_DISABLED_RECHECK_MS };
    }
    // 打扰预算（发送时判定）：命中落 deferred，不计 attempts。
    const budget = evaluateDisturbanceBudget({
      now,
      sentToday: this.store.sentTodayCount(record.botId, now) + extraSentToday,
      priority: record.priority,
      config: profile?.proactive ?? {},
    });
    if (!budget.allow) {
      return { kind: "defer", reason: budget.reason, until: budget.until };
    }
    return { kind: "go", bypassedQuiet: budget.bypassedQuiet };
  }

  private deferForGate(record: OutboxRecord, reason: string, until: number): void {
    record.status = "deferred";
    record.nextAttemptAt = until;
    this.store.save();
    this.emit(EventTypes.OutboxDeferred, { id: record.id, reason, until }, record.botId);
  }

  /** D66：发送前遮盖＋尝试记账（领取与泵共用，语义逐字同源）。 */
  private maskAndMarkSending66(record: OutboxRecord, now: number) {
    const textResult = maskOutboundText(record.text);
    const argsResult = record.payload !== undefined ? maskOutboundArgs(record.payload) : undefined;
    const hits = mergeHits(textResult.hits, argsResult?.hits ?? []);
    const fields = [
      ...(textResult.hits.length ? ["text"] : []),
      ...(argsResult?.fields ?? []),
    ];
    record.attempts += 1;
    record.status = "sending";
    record.leaseUntil = now + OUTBOX_LEASE_MS;
    if (hits.length) record.maskSummary = { hits, fields };
    this.store.save();
    if (hits.length) {
      this.emit(
        EventTypes.ToolOutboundMasked,
        {
          callId: record.id,
          tool: "outbox",
          source: "outbox",
          hits,
          fields,
          attempt: record.attempts,
        },
        record.botId,
      );
    }
    return { textResult, argsResult };
  }

  private async processOne(record: OutboxRecord): Promise<void> {
    const now = this.now();
    // 外部渠道（M-05）：投递归外部消费者领取，泵不碰——不代发、
    // 不判死（无进程内适配器是预期形态，不是故障）。
    if (this.externalChannels.has(record.channel)) return;
    // 过期先判：过期消息不发送（生产者给的时效优先于一切）。
    if (record.expiresAt !== undefined && record.expiresAt <= now) {
      this.toDead(record, "expired");
      return;
    }
    // 发送前复检（权威校验）：绑定/适配器任一不在 → 死信不重试。
    if (!this.bindings.rawFind(record.botId, record.channel, record.externalId)) {
      this.toDead(record, "binding-gone");
      return;
    }
    // loop107：尝试上限发送面同关（恢复/空烧后 attempts 已满不再发）。
    if (record.attempts >= OUTBOX_MAX_ATTEMPTS) {
      this.toDead(record, "attempts-exhausted");
      return;
    }
    const adapter = this.adapters.get(record.channel);
    if (!adapter) {
      this.toDead(record, "channel-unavailable");
      return;
    }
    const gate = this.gateBeforeSend(record, now);
    if (gate.kind === "defer") {
      this.deferForGate(record, gate.reason, gate.until);
      return;
    }
    // 发送前遮盖（§23 义务）：适配器只见遮盖版；命中逐尝试留痕。
    const { textResult, argsResult } = this.maskAndMarkSending66(record, now);
    let result: ChannelSendResult;
    try {
      result = await adapter.send({
        messageId: record.id,
        botId: record.botId,
        externalId: record.externalId,
        text: textResult.text,
        ...(argsResult !== undefined ? { payload: argsResult.args } : {}),
      });
    } catch {
      // 适配器抛错：按瞬时故障处理（永久条件有义务结构化返回）。
      result = { ok: false, code: "adapter-error", disposition: "retryable" };
    }
    this.settleSend(record, result, gate.bypassedQuiet);
  }

  /**
   * 发送结果落定（进程内泵与外部回执共用，语义逐字同源）：成功落
   * sent、失败按 disposition/尝试上限落死信或退避重排——外部渠道
   * 与进程内渠道共享同一套尝试上限与退避表，不另设口径。
   * bypassedQuiet 只由进程内路径的发送前闸产生（领取路径回执不
   * 带此痕，调用方传 false）。
   */
  private settleSend(record: OutboxRecord, result: ChannelSendResult, bypassedQuiet: boolean): void {
    const settledAt = this.now();
    delete record.leaseUntil;
    if (result.ok) {
      record.status = "sent";
      record.sentAt = settledAt;
      record.terminalAt = settledAt;
      delete record.lastError;
      this.store.save();
      this.emit(
        EventTypes.OutboxSent,
        {
          id: record.id,
          attempts: record.attempts,
          ...(result.remoteId !== undefined ? { remoteId: result.remoteId } : {}),
          ...(bypassedQuiet ? { budgetBypassed: "quiet-hours" } : {}),
        },
        record.botId,
      );
      return;
    }
    const disposition = result.disposition === "retryable" ? "retryable" : "permanent";
    record.lastError = { code: result.code, disposition };
    if (disposition === "permanent" || record.attempts >= OUTBOX_MAX_ATTEMPTS) {
      this.toDead(record, result.code);
      return;
    }
    const backoff = OUTBOX_BACKOFF_MS[record.attempts - 1] ?? OUTBOX_BACKOFF_MS[OUTBOX_BACKOFF_MS.length - 1]!;
    record.status = "queued";
    record.nextAttemptAt = settledAt + backoff;
    this.store.save();
    this.emit(
      EventTypes.OutboxFailed,
      {
        id: record.id,
        attempt: record.attempts,
        code: result.code,
        disposition,
        nextAttemptAt: record.nextAttemptAt,
      },
      record.botId,
    );
  }

  private toDead(record: OutboxRecord, reason: string): void {
    record.status = "dead";
    record.terminalAt = this.now();
    record.deadReason = reason;
    delete record.leaseUntil;
    this.store.save();
    this.emit(
      EventTypes.OutboxDead,
      { id: record.id, reason, attempts: record.attempts },
      record.botId,
    );
  }
}
