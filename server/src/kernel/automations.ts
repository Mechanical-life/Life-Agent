// 主动层数据与纯逻辑（SA 迁移批二，M-18）：SA proactive.js 的
// 框架移植——触发器形状校验、cron-lite 解析、next-fire 计算、
// NO_REPLY 静默协议解析、限额记账、官方模板库。执行不在本层：
// 装配侧按 dueSet 取到期项、经回调把 prompt 送进主循环（一轮
// 自动化＝一轮普通 run，不分叉循环不变量）；运行结果经
// parseNoReply 判静默，理由落运行记录——「为什么没发」永远可查。
// 本层不读时钟做决定：所有时间经参数注入，可测可重放。
// T-84 批九（G-60）追加第四型触发「监视型」：目标形状校验、
// 内容规范化＋哈希＋diff 摘要（判定全在本层、确定性，不许模型
// 判「变没变」）、快照存储（只留最新一份、摘录有顶）。轮询执行
// 与探针在 Router 层（router.ts），本层只管形状与判定。

import { sha256Hex } from "../runtime/sha256-hex.js"; /* D142 */
import {
  DEDUCTION_BUDGET_TABLE,
  sanitizeDeductionBudget,
  type DeductionBudget,
} from "./loop/deduction.js";
import { dayKeyOf } from "../runtime/day-key.js"; /* D123 */
import { clampedIntOption } from "../runtime/int-option.js"; /* D159 */
import { compareStrings, isFiniteNumber, isNonNegativeFinite, isPositiveFinite, stringOrEmpty } from "../runtime/value-checks.js"; /* D167+D174+D175+D176+D179 */
import { coerceTrimmedString } from "../runtime/coerce-trimmed-string.js"; /* D196 */
import { utf8ByteLength } from "../runtime/utf8-byte-length.js"; /* D203 */
import { mathTrunc } from "../runtime/math-trunc.js"; /* D211 */
import { arrayFrom } from "../runtime/array-from.js"; /* D225 */
import { newDateValue } from "../runtime/new-date-value.js"; /* D261 */
import { objectFromEntries } from "../runtime/object-from-entries.js"; /* D262 */
import { dateGetDate } from "../runtime/date-get-date.js"; /* D311 */
import { dateGetHours } from "../runtime/date-get-hours.js"; /* D314 */

/* ---------------- limits (SA DEFAULT_LIMITS 同口径) ---------------- */

export interface AutomationLimits {
  maxEnabledPerUser: number;
  maxDailyTriggersPerUser: number;
  /**
   * 监视型轮询间隔下限（分钟，G-60 频率保护）：请求低于下限的
   * 间隔在校验时钳到下限执行，不许高频轮询把目标与日志打爆。
   */
  minWatchIntervalMinutes: number;
}

/** 监视轮询间隔下限缺省（分钟）：5 分钟。 */
export const DEFAULT_MIN_WATCH_INTERVAL_MINUTES = 5;

export const DEFAULT_AUTOMATION_LIMITS: AutomationLimits = {
  maxEnabledPerUser: 10,
  maxDailyTriggersPerUser: 50,
  minWatchIntervalMinutes: DEFAULT_MIN_WATCH_INTERVAL_MINUTES,
};

function clampInt(value: unknown, dflt: number, min: number, max: number): number {
  return clampedIntOption(value, dflt, min, max); /* D159 */
}

export function normalizeAutomationLimits(partial?: Partial<AutomationLimits> | null): AutomationLimits {
  if (!partial) return { ...DEFAULT_AUTOMATION_LIMITS };
  return {
    maxEnabledPerUser: clampInt(partial.maxEnabledPerUser, DEFAULT_AUTOMATION_LIMITS.maxEnabledPerUser, 1, 1000),
    maxDailyTriggersPerUser: clampInt(
      partial.maxDailyTriggersPerUser,
      DEFAULT_AUTOMATION_LIMITS.maxDailyTriggersPerUser,
      0,
      100000,
    ),
    minWatchIntervalMinutes: clampInt(
      partial.minWatchIntervalMinutes,
      DEFAULT_AUTOMATION_LIMITS.minWatchIntervalMinutes,
      1,
      24 * 60,
    ),
  };
}

/* ---------------- schedules (SA validateSchedule/parseCron) ---------------- */

export type AutomationSchedule =
  | { kind: "interval"; minutes: number }
  | { kind: "daily"; time: string }
  | { kind: "cron"; expr: string }
  // 一次性调度（T-216，Antumi 快赢移植）：到 at（epoch 毫秒）触发
  // 一次即退役——due/tryFire 对 once 有特殊口径（见各处注释）。
  | { kind: "once"; at: number };

export function validateSchedule(s: unknown): AutomationSchedule | null {
  if (!s || typeof s !== "object") return null;
  const rec = s as Record<string, unknown>;
  if (rec.kind === "interval") {
    const minutes = clampInt(rec.minutes, 0, 1, 60 * 24 * 30);
    return minutes ? { kind: "interval", minutes } : null;
  }
  if (rec.kind === "daily") {
    const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(rec.time || ""));
    return m ? { kind: "daily", time: `${m[1]}:${m[2]}` } : null;
  }
  if (rec.kind === "cron") {
    const expr = coerceTrimmedString(rec.expr);
    // loop106: expr 有帽——此前 400KB 重复清单照单全收并落盘，
    // due/view 每 tick 重解析（实测 71ms/次）。合法全清单 <512。
    return expr.length <= 512 && parseCron(expr) ? { kind: "cron", expr } : null;
  }
  if (rec.kind === "once") {
    // at 必须是有限正数（epoch 毫秒）；小数向下取整规范化。
    const at = rec.at;
    // loop106: at 上界 9999 年——1e20 之类超出 Date 可表示域的
    // 时刻此前照收、永远不到期且读面格式化成 Invalid Date。
    return isPositiveFinite(at) /* D190 */ && at <= 253402300799999
      ? { kind: "once", at: Math.floor(at) }
      : null;
  }
  return null;
}

export interface ParsedCron {
  minute: ReadonlySet<number> | null;
  hour: ReadonlySet<number> | null;
  dom: ReadonlySet<number> | null;
  month: ReadonlySet<number> | null;
  dow: ReadonlySet<number> | null;
}

function cronField(spec: string, min: number, max: number): Set<number> | null | undefined {
  if (spec === "*") return null;
  const out = new Set<number>();
  const parts = String(spec).split(",");
  // loop106: 清单项数不许超过值域大小（重复项无语义、纯解析成本）。
  if (parts.length > max - min + 1) return undefined;
  for (const part of parts) {
    if (!/^\d+$/.test(part)) return undefined;
    const n = Number(part);
    if (n < min || n > max) return undefined;
    out.add(n);
  }
  return out;
}

/** cron-lite：5 字段，每字段只许 * / 数字 / 逗号清单（无范围无步进，与 SA 同口径）。 */
export function parseCron(expr: string): ParsedCron | null {
  const f = coerceTrimmedString(expr).split(/\s+/);
  if (f.length !== 5) return null;
  const minute = cronField(f[0] as string, 0, 59);
  const hour = cronField(f[1] as string, 0, 23);
  const dom = cronField(f[2] as string, 1, 31);
  const month = cronField(f[3] as string, 1, 12);
  const dowRaw = cronField(f[4] as string, 0, 7);
  if (minute === undefined || hour === undefined || dom === undefined || month === undefined || dowRaw === undefined) {
    return null;
  }
  // loop106: 不可能日期明拒（2月30日/4月31日此前照收、永远不
  // 到期且 due 每 tick 全窗扫描）。2月按 29 计（闰年可达）。
  if (dom && month) {
    const maxDay = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    const reachable = [...month].some((m) => [...dom].some((d) => d <= (maxDay[m - 1] as number)));
    if (!reachable) return null;
  }
  let dow: Set<number> | null = dowRaw;
  if (dow && dow.has(7)) {
    dow = new Set(dow);
    dow.delete(7);
    dow.add(0);
  }
  return { minute, hour, dom, month, dow };
}

// loop106: 保留作口径参照（nextRunAfter 已改按日推进，不再逐分钟调它）。
function cronMatches(c: ParsedCron, d: Date): boolean {
  const hit = (set: ReadonlySet<number> | null, v: number): boolean => set === null || set.has(v);
  return (
    hit(c.minute, d.getMinutes()) &&
    hit(c.hour, dateGetHours(d)) &&
    hit(c.dom, dateGetDate(d)) &&
    hit(c.month, d.getMonth() + 1) &&
    hit(c.dow, d.getDay())
  );
}

/** 严格晚于 from 的下一次触发时刻（ms）；不可达返回 null。 */
export function nextRunAfter(schedule: AutomationSchedule, from: number): number | null {
  // loop106: from 非有限一律 null（此前 interval 回 NaN 污染锚点）。
  if (typeof from !== "number" || !Number.isFinite(from)) return null;
  const s = validateSchedule(schedule);
  if (!s) return null;
  // once：触发时刻本身即下一次（已过则无下一次——到期判定走 due 的特殊口径）。
  if (s.kind === "once") return s.at > from ? s.at : null;
  if (s.kind === "interval") return from + s.minutes * 60 * 1000;
  if (s.kind === "daily") {
    const [h, mi] = s.time.split(":").map(Number) as [number, number];
    const d = newDateValue(from);
    d.setHours(h, mi, 0, 0);
    if (d.getTime() <= from) d.setDate(dateGetDate(d) + 1);
    return d.getTime();
  }
  const c = parseCron(s.expr);
  if (!c) return null;
  // loop106: 按日推进替代逐分钟扫描。旧实现窗只有 366 天且锚点
  // 固定（lastFiredAt/createdAt）：2月29日 cron 在非闰年创建后
  // nextRunAfter 恒 null、到闰年也永不到期（静默死任务）；不可
  // 达 cron 每 tick 扫 52 万分钟（实测 226ms/条/tick 阻塞事件
  // 环）。新实现窗 8 年（覆盖 2100 非闰的 8 年闰距），日粒度
  // 至多 ~2928 步；墙钟不存在的时刻（DST 春跳 02:30）构造后
  // 字段对不上即跳过，与旧逐分钟扫描的跳过口径一致；秋回重叠
  // 时刻取首现，与旧口径一致。dom+dow 同限仍为 AND（既有口径，
  // 与标准 cron OR 的差异登记待决策，不在本批改语义）。
  const hours = c.hour ? [...c.hour].sort((a, b) => a - b) : arrayFrom({ length: 24 }, (_, i) => i);
  const minutes = c.minute ? [...c.minute].sort((a, b) => a - b) : arrayFrom({ length: 60 }, (_, i) => i);
  const base = newDateValue(from);
  for (let offset = 0; offset <= 366 * 8 + 2; offset++) {
    const day = new Date(base.getFullYear(), base.getMonth(), dateGetDate(base) + offset);
    if (c.month && !c.month.has(day.getMonth() + 1)) continue;
    if (c.dom && !c.dom.has(dateGetDate(day))) continue;
    if (c.dow && !c.dow.has(day.getDay())) continue;
    for (const h of hours) {
      for (const mi of minutes) {
        const cand = new Date(day.getFullYear(), day.getMonth(), dateGetDate(day), h, mi, 0, 0);
        if (dateGetHours(cand) !== h || cand.getMinutes() !== mi || dateGetDate(cand) !== dateGetDate(day)) continue;
        if (cand.getTime() > from) return cand.getTime();
      }
    }
  }
  return null;
}

/* ---------------- watch triggers (T-84 批九，G-60) ---------------- */

/**
 * 监视目标：用户在自己设备侧配置的本地观察面——文件内容、命令
 * 输出、网址内容。框架只按配置轮询用户自己的目标，不做对外
 * 抓取服务；命令型目标即代码执行面，只能经装配侧注入的探针
 * （沙箱执行）读取，缺省探针不执行任何命令（见 router.ts）。
 */
export type WatchTarget =
  | { kind: "file"; path: string }
  | { kind: "command"; command: string }
  | { kind: "url"; url: string };

export interface WatchTrigger {
  type: "watch";
  target: WatchTarget;
  /** 轮询间隔（分钟）；低于 limits 下限的在校验时钳到下限。 */
  intervalMinutes: number;
  /** 显式开「无变化也报」：缺省 false＝无变化静默（不触发不记账）。 */
  reportUnchanged?: boolean;
}

export function validateWatchTarget(t: unknown): WatchTarget | null {
  if (!t || typeof t !== "object") return null;
  const rec = t as Record<string, unknown>;
  if (rec.kind === "file") {
    const path = typeof rec.path === "string" ? rec.path.trim() : "";
    return path && path.length <= 1024 ? { kind: "file", path } : null;
  }
  if (rec.kind === "command") {
    const command = typeof rec.command === "string" ? rec.command.trim() : "";
    return command && command.length <= 4096 ? { kind: "command", command } : null;
  }
  if (rec.kind === "url") {
    const raw = typeof rec.url === "string" ? rec.url.trim() : "";
    if (!raw || raw.length > 2048) return null;
    let parsed: URL;
    try {
      parsed = new URL(raw);
    } catch {
      return null;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    // loop106: URL 内嵌凭据（userinfo）明拒——此前照收且经
    // describeWatchTarget/watchTargetRef 原样进触发说明/inputRefs/
    // 来源标签（模型上下文与运行记录）。带 token 的 query 仍可
    // 探（探针需要），但展示/引用面脱敏（见 safeWatchUrlDisplay）。
    if (parsed.username || parsed.password) return null;
    return { kind: "url", url: raw };
  }
  return null;
}

/**
 * 监视触发校验＋规范化：间隔钳到 [下限, 30 天]（与 validateSchedule
 * 的钳制口径一致——低于频率下限的请求按 下限执行，不静默放行
 * 高频轮询）；reportUnchanged 只认显式 true。
 */
export function validateWatchTrigger(
  t: unknown,
  minIntervalMinutes: number = DEFAULT_MIN_WATCH_INTERVAL_MINUTES,
): WatchTrigger | null {
  if (!t || typeof t !== "object") return null;
  const rec = t as Record<string, unknown>;
  if (rec.type !== "watch") return null;
  const target = validateWatchTarget(rec.target);
  if (!target) return null;
  // 间隔必须是显式数字：缺失/非数直接判非法，不许被钳制默认值吞掉。
  if (typeof rec.intervalMinutes !== "number" || !Number.isFinite(rec.intervalMinutes)) return null;
  const floor = clampInt(minIntervalMinutes, DEFAULT_MIN_WATCH_INTERVAL_MINUTES, 1, 24 * 60);
  const minutes = clampInt(rec.intervalMinutes, 0, floor, 60 * 24 * 30);
  if (!minutes) return null;
  return {
    type: "watch",
    target,
    intervalMinutes: minutes,
    ...(rec.reportUnchanged === true ? { reportUnchanged: true } : {}),
  };
}

/**
 * loop106: URL 展示/引用脱敏——无 query/fragment/userinfo 的干净
 * URL 原样（存量口径不变）；带敏感尾巴的只出 origin+path 并附
 * 全串哈希短指纹区分不同 query（基线身份不串）。解析失败回哈希。
 */
function safeWatchUrlDisplay(url: string): string {
  try {
    const parsed = new URL(url);
    if (!parsed.username && !parsed.password && !parsed.search && !parsed.hash) return url;
    return `${parsed.origin}${parsed.pathname}#sha256:${hashWatchContent(url).slice(0, 8)}`;
  } catch {
    return `sha256:${hashWatchContent(url).slice(0, 8)}`;
  }
}

/** 目标的人话描述（触发说明/输入引用共用；命令只出哈希短指纹，不回显原文）。 */
export function describeWatchTarget(target: WatchTarget): string {
  if (target.kind === "file") return `file ${target.path}`;
  if (target.kind === "url") return `url ${safeWatchUrlDisplay(target.url)}`;
  return `command sha256:${hashWatchContent(target.command).slice(0, 8)}`;
}

/** 目标的输入引用（DispatchOrder.inputRefs 口径）。 */
export function watchTargetRef(target: WatchTarget): string {
  if (target.kind === "file") return `watch:file:${target.path}`;
  if (target.kind === "url") return `watch:url:${safeWatchUrlDisplay(target.url)}`;
  return `watch:command:${hashWatchContent(target.command).slice(0, 8)}`;
}

/* ---------------- watch diff (deterministic, no model) ---------------- */

/**
 * 内容规范化（diff 前处理，规则钉死）：统一行尾（CRLF/CR→LF）、
 * 每行去尾随空白、去掉文末空行、非空文本以单个 \n 结尾。空白
 * 抖动不算变化，实质内容一字不让。
 */
export function normalizeWatchContent(text: string): string {
  const lines = stringOrEmpty(text)
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/g, ""));
  while (lines.length && lines[lines.length - 1] === "") lines.pop();
  return lines.length ? `${lines.join("\n")}\n` : "";
}

/** 规范化内容的 SHA-256（十六进制）——变化判定的唯一依据。 */
export function hashWatchContent(normalized: string): string {
  return sha256Hex(normalized); /* D142: body in runtime/sha256-hex.ts */
}

export interface WatchDiffSummary {
  prevLines: number;
  nextLines: number;
  /** 行多重集差：只在新内容里出现的行数 / 只在旧内容里出现的行数。 */
  addedLines: number;
  removedLines: number;
  /** 逐行对位第一个不同行（1 起）；一侧是另一侧前缀时为较短侧行数+1；完全相同为 null。 */
  firstChangedLine: number | null;
}

function lineCounts(lines: string[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const line of lines) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

/** 结构化 diff 摘要（确定性）：触发说明用，不替代哈希判定。 */
export function summarizeWatchDiff(prevNormalized: string, nextNormalized: string): WatchDiffSummary {
  // loop106: 摘录截断后未必以 \n 结尾，旧实现无条件 slice(0,-1)
  // 啃掉末字（diff 摘要少一字、变化可被算成无变化）。
  const linesOf = (t: string): string[] =>
    t ? (t.endsWith("\n") ? t.slice(0, -1) : t).split("\n") : [];
  const prev = linesOf(prevNormalized);
  const next = linesOf(nextNormalized);
  const prevCounts = lineCounts(prev);
  const nextCounts = lineCounts(next);
  let added = 0;
  let removed = 0;
  for (const [line, n] of nextCounts) added += Math.max(0, n - (prevCounts.get(line) ?? 0));
  for (const [line, n] of prevCounts) removed += Math.max(0, n - (nextCounts.get(line) ?? 0));
  let firstChangedLine: number | null = null;
  const shared = Math.min(prev.length, next.length);
  for (let i = 0; i < shared; i++) {
    if (prev[i] !== next[i]) {
      firstChangedLine = i + 1;
      break;
    }
  }
  if (firstChangedLine === null && prev.length !== next.length) firstChangedLine = shared + 1;
  return { prevLines: prev.length, nextLines: next.length, addedLines: added, removedLines: removed, firstChangedLine };
}

/* ---------------- watch snapshots ---------------- */

/** 快照摘录缺省上限（字节）：只留最新一份快照，摘录只供人看 diff 上下文，判定走全量哈希。 */
export const DEFAULT_WATCH_EXCERPT_BYTES = 32 * 1024;

export interface WatchSnapshot {
  automationId: string;
  /** 基线所属目标的引用（watchTargetRef）：目标一改，旧基线作废重立，不拿无关内容硬比。 */
  targetRef: string;
  /** 全量规范化内容的哈希（判定依据，不受摘录截断影响）。 */
  hash: string;
  /** 规范化内容摘录（超上限截断，excerptTruncated 标记）。 */
  excerpt: string;
  excerptTruncated: boolean;
  byteLength: number;
  lineCount: number;
  capturedAt: number;
}

export interface WatchPollStats {
  /** 成功＋失败的全部轮询数。 */
  polls: number;
  /** 无变化轮询数（缺省静默的聚合计数——留痕靠它，不逐轮落记录）。 */
  unchanged: number;
  changed: number;
  errors: number;
  consecutiveErrors: number;
  lastPolledAt?: number;
  lastChangedAt?: number;
}

/** 一次探针结果在快照面的裁决（Router 据此决定静默/触发）。 */
export type WatchObservation =
  | { kind: "baseline"; snapshot: WatchSnapshot }
  | { kind: "unchanged"; snapshot: WatchSnapshot }
  | { kind: "changed"; snapshot: WatchSnapshot; previous: WatchSnapshot; diff: WatchDiffSummary }
  | { kind: "error"; error: string; consecutiveErrors: number };

export type WatchProbeOutcome = { ok: true; text: string } | { ok: false; error: string };

/** 按 UTF-8 字节帽截断且不切碎码点（只扫到帽为止）。 */
function truncateUtf8(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return "";
  let bytes = 0;
  let out = "";
  for (const ch of text) {
    const n = utf8ByteLength(ch);
    if (bytes + n > maxBytes) break;
    bytes += n;
    out += ch;
  }
  return out;
}

function emptyWatchStats(): WatchPollStats {
  return { polls: 0, unchanged: 0, changed: 0, errors: 0, consecutiveErrors: 0 };
}

/**
 * 监视快照存储：每自动化只保留最新一份快照＋聚合计数。保留
 * 策略钉死：快照不留历史（diff 摘要在触发时即生成并随分派单
 * 下发），摘录有字节顶，全量内容不落存储——体积上界＝自动化
 * 数 × (摘录顶＋计数），不随轮询次数增长。
 */
export class WatchSnapshotStore {
  private readonly maxExcerptBytes: number;
  private readonly snapshots = new Map<string, WatchSnapshot>();
  private readonly statsById = new Map<string, WatchPollStats>();

  constructor(options: { maxExcerptBytes?: number } = {}) {
    this.maxExcerptBytes = clampInt(options.maxExcerptBytes, DEFAULT_WATCH_EXCERPT_BYTES, 0, 1024 * 1024);
  }

  get excerptCapBytes(): number {
    return this.maxExcerptBytes;
  }

  get(automationId: string): WatchSnapshot | undefined {
    const found = this.snapshots.get(automationId);
    return found ? { ...found } : undefined;
  }

  stats(automationId: string): WatchPollStats {
    return { ...(this.statsById.get(automationId) ?? emptyWatchStats()) };
  }

  /** 全部聚合计数（观测面：低频聚合留痕的数据源，装配侧按窗读取落一条）。 */
  allStats(): Record<string, WatchPollStats> {
    // loop106: fromEntries 建 own 属性——id="__proto__" 此前赋值
    // 改的是 out 的原型，该条计数从 JSON/键集里消失。
    return objectFromEntries([...this.statsById].map(([id, stats]) => [id, { ...stats }]));
  }

  /**
   * 喂入一次探针结果并裁决：失败不推进基线（错误≠变化）、不清
   * 既有快照；成功首轮只立基线不算变化；目标引用与基线不一致
   * （目标被改过）同样按立基线处理；哈希同＝无变化；异＝变化
   * 并给出与上一份的 diff 摘要，同时基线推进到新内容（同一
   * 变化只触发一次）。
   */
  observe(automationId: string, target: WatchTarget, outcome: WatchProbeOutcome, nowIn: number): WatchObservation {
    // loop106: now 非有限回落时钟——NaN 落 lastPolledAt 后 Router
    // 锚点比较恒 false，监视退化为每 tick 高频轮询。
    const now = isFiniteNumber(nowIn) ? nowIn : Date.now(); /* D176 */
    const stats = this.statsById.get(automationId) ?? emptyWatchStats();
    stats.polls += 1;
    stats.lastPolledAt = now;
    if (!outcome.ok) {
      stats.errors += 1;
      stats.consecutiveErrors += 1;
      this.statsById.set(automationId, stats);
      return { kind: "error", error: outcome.error, consecutiveErrors: stats.consecutiveErrors };
    }
    stats.consecutiveErrors = 0;
    const normalized = normalizeWatchContent(outcome.text);
    const snapshot = this.buildSnapshot(automationId, target, normalized, now);
    const previous = this.snapshots.get(automationId);
    this.snapshots.set(automationId, snapshot);
    // loop106: 返回副本——此前返回存储对象本身，调用方改 hash/
    // excerpt 即改基线（变化可被吞或伪造）。
    if (!previous || previous.targetRef !== snapshot.targetRef) {
      this.statsById.set(automationId, stats);
      return { kind: "baseline", snapshot: { ...snapshot } };
    }
    if (previous.hash === snapshot.hash) {
      stats.unchanged += 1;
      this.statsById.set(automationId, stats);
      return { kind: "unchanged", snapshot: { ...snapshot } };
    }
    stats.changed += 1;
    stats.lastChangedAt = now;
    this.statsById.set(automationId, stats);
    return {
      kind: "changed",
      snapshot: { ...snapshot },
      previous: { ...previous },
      // diff 摘要按两侧摘录对算（口径一致）：旧摘录被截断时是大
      // 内容的近似摘要；行数/字节的准数在快照的 lineCount/
      // byteLength（全量口径），触发说明两者分开标注。
      diff: summarizeWatchDiff(previous.excerpt, snapshot.excerpt),
    };
  }

  forget(automationId: string): void {
    this.snapshots.delete(automationId);
    this.statsById.delete(automationId);
  }

  serialize(): string {
    return JSON.stringify({
      snapshots: [...this.snapshots.values()],
      stats: [...this.statsById.entries()],
    });
  }

  static restore(
    json: string,
    options: { maxExcerptBytes?: number } = {},
  ): WatchSnapshotStore {
    const store = new WatchSnapshotStore(options);
    const parsedRaw = JSON.parse(json) as unknown;
    // loop106: 脏形状逐项清洗、坏项丢弃不崩整表——此前
    // snapshots:[null] 抛 TypeError，装配侧 catch 后整表清空
    // （全部基线重立）；excerpt 无帽回灌、stats 字符串计数
    // （polls:"9" 后 +=1 变 "91"）、伪造 hash 照收同修。
    const parsed = (parsedRaw && typeof parsedRaw === "object" && !Array.isArray(parsedRaw)
      ? parsedRaw
      : {}) as { snapshots?: unknown; stats?: unknown };
    const nonNeg = (v: unknown): number =>
      isNonNegativeFinite(v) ? mathTrunc(v) : 0; /* D174 */
    if (Array.isArray(parsed.snapshots)) {
      for (const raw of parsed.snapshots.slice(0, 10000)) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const rec = raw as Record<string, unknown>;
        if (typeof rec.automationId !== "string" || !rec.automationId) continue;
        if (typeof rec.targetRef !== "string" || !rec.targetRef) continue;
        if (typeof rec.hash !== "string" || !/^[0-9a-f]{64}$/.test(rec.hash)) continue;
        if (store.snapshots.has(rec.automationId)) continue;
        let excerpt = typeof rec.excerpt === "string" ? rec.excerpt : "";
        let excerptTruncated = rec.excerptTruncated === true;
        if (utf8ByteLength(excerpt) > store.maxExcerptBytes) {
          excerpt = truncateUtf8(excerpt, store.maxExcerptBytes);
          excerptTruncated = true;
        }
        store.snapshots.set(rec.automationId, {
          automationId: rec.automationId,
          targetRef: rec.targetRef,
          hash: rec.hash,
          excerpt,
          excerptTruncated,
          byteLength: nonNeg(rec.byteLength),
          lineCount: nonNeg(rec.lineCount),
          capturedAt: nonNeg(rec.capturedAt),
        });
      }
    }
    if (Array.isArray(parsed.stats)) {
      for (const entry of parsed.stats.slice(0, 10000)) {
        if (!Array.isArray(entry)) continue;
        const [id, raw] = entry as [unknown, unknown];
        if (typeof id !== "string" || !id || store.statsById.has(id)) continue;
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const rec = raw as Record<string, unknown>;
        const stats: WatchPollStats = {
          polls: nonNeg(rec.polls),
          unchanged: nonNeg(rec.unchanged),
          changed: nonNeg(rec.changed),
          errors: nonNeg(rec.errors),
          consecutiveErrors: nonNeg(rec.consecutiveErrors),
        };
        if (typeof rec.lastPolledAt === "number" && Number.isFinite(rec.lastPolledAt)) {
          stats.lastPolledAt = rec.lastPolledAt;
        }
        if (typeof rec.lastChangedAt === "number" && Number.isFinite(rec.lastChangedAt)) {
          stats.lastChangedAt = rec.lastChangedAt;
        }
        store.statsById.set(id, stats);
      }
    }
    return store;
  }

  private buildSnapshot(automationId: string, target: WatchTarget, normalized: string, now: number): WatchSnapshot {
    const byteLength = utf8ByteLength(normalized);
    let excerpt = normalized;
    let excerptTruncated = false;
    if (byteLength > this.maxExcerptBytes) {
      // loop106: 按码点截断——字节硬切把多字节字切成 U+FFFD。
      excerpt = truncateUtf8(normalized, this.maxExcerptBytes);
      excerptTruncated = true;
    }
    return {
      automationId,
      targetRef: watchTargetRef(target),
      hash: hashWatchContent(normalized),
      excerpt,
      excerptTruncated,
      byteLength,
      lineCount: normalized ? normalized.slice(0, -1).split("\n").length : 0,
      capturedAt: now,
    };
  }
}

/* ---------------- NO_REPLY protocol (SA R-03) ---------------- */

export const NO_REPLY_INSTRUCTION =
  "[Automation protocol] If — and only if — this check found nothing worth reporting, make the FIRST line of your reply exactly: NO_REPLY: <one short reason>. Otherwise reply with the report itself and do not use that marker.";

export interface NoReplyVerdict {
  noReply: boolean;
  reason: string;
}

export function parseNoReply(text: string): NoReplyVerdict {
  const lines = String(text || "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return { noReply: false, reason: "" };
  const m = /^NO_REPLY\b[:\-—]?\s*(.*)$/i.exec(lines[0] as string);
  if (!m) return { noReply: false, reason: "" };
  const reason = (m[1] || lines[1] || "").slice(0, 500);
  return { noReply: true, reason };
}

/* ---------------- records & store ---------------- */

export const AUTOMATION_EVENT_KINDS = ["task_completed", "approval_resolved"] as const;
export type AutomationEventKind = (typeof AUTOMATION_EVENT_KINDS)[number];

export type AutomationTrigger =
  | { type: "schedule"; schedule: AutomationSchedule }
  | { type: "event"; event: AutomationEventKind }
  | { type: "webhook" }
  | WatchTrigger;

/**
 * 永远要问清单（G-60 已裁口径）：监视型例程整体入列——监视目标
 * 的创建/修改属要人确认的动作，且其触发的运行每轮先过预运行
 * 审批。落点：AutomationStore 在 create/update/restore 三处把
 * watch 型记录的 requiresApproval 钉死为 true（不可关），Router
 * 的预运行审批生命周期（U-6a）即其审批档。本判定是该分类的
 * 单一事实源，装配/审计面不许另抄一份名单。
 */
export function automationAlwaysAsk(record: Pick<AutomationRecord, "trigger">): boolean {
  return record.trigger.type === "watch";
}

export interface AutomationRecord {
  id: string;
  userId: string;
  botId: string;
  name: string;
  prompt: string;
  trigger: AutomationTrigger;
  enabled: boolean;
  /** 预运行审批：触发时先走审批卡再执行（执行面据此分支）。 */
  requiresApproval: boolean;
  createdAt: number;
  lastFiredAt?: number;
  /**
   * 自然语言判噪目标（T-84 第二波批二十九，W2-29）：用户给这条
   * 自动化写的「只关心什么」——webhook/event/watch 三路触发在
   * 分派前先过目标判官（Router 注入面），与目标无关的事件/变化
   * 被静默吞掉并留痕。未设＝不判（行为与未接线逐字一致）；
   * schedule 型恒不消费（用户亲手排的班不许被判噪吞）。属执行
   * 语义：变更升定义版本（definitionChanged 含 goal）。
   */
  goal?: string;
  /**
   * 机读标签（T-216，Antumi 快赢移植）：供程序按标签归类/筛选
   * 自动化，形状由 AUTOMATION_TAG_RE 钉死。标签不是执行定义：
   * 不入 definitionChanged 判据、变更不升定义版本。
   */
  tag?: string;
  /**
   * 推演预算（T-234 D5）：主体档位参数在创建/更新时由受理面
   * （站点按订阅账本）下发随记录保存，触发 run 按此档跑——此
   * 前 automations 恒走自托管 Pro 缺省，free 主体的定时任务反
   * 而更宽。档位变化在下次更新时刷新（不入 definitionChanged、
   * 刷新不升定义版本，与 tag 同口径）；无此字段＝自托管缺省。
   */
  deductionBudget?: DeductionBudget;
  /**
   * Webhook 入站密钥的 SHA-256 哈希（W2-29）：写入面只收明文
   * hookSecret（create/update 的同名入参），store 边界内哈希落
   * 盘，明文不留任何字段；faces 读面永不回哈希本体，只投影
   * hookConfigured 布尔。凭据不是执行定义：轮换不升版本。
   */
  hookSecretHash?: string;
  /**
   * 定义版本（T-84 批二十二，FM-13 的版本锚）：store 写入路径
   * 保证存在——create 为 1；执行相关字段（prompt／trigger／
   * requiresApproval）变更时 +1 并留定义快照；纯状态字段
   * （enabled／lastFiredAt）与标签（name）变更不升版。旧数据
   * 缺失按 1 读。重跑绑「原始版本」靠它回快照取定义，不许拿
   * 现行定义冒充触发当时的定义。
   */
  version?: number;
}

/** 每条自动化保留的定义快照上限（超出淘汰最旧版；现行版恒在）。 */
export const MAX_DEFINITION_SNAPSHOTS = 16;

/** 规范化序列化（递归排序对象键）：定义变更判定专用，键序不影响结论。 */
/** 规范化 JSON 序列化（键序无关比较用）：定义版本判定与 W2-29 格式噪音分类器共用同一口径。 */
export function canonicalJson(value: unknown): string {
  // loop106: 循环/BigInt 不抛（此前 RangeError/TypeError 穿透
  // definitionChanged 与 format-noise 分类器）；循环处记标记。
  const seen = new Set<object>();
  const walk = (v: unknown): string => {
    if (typeof v === "bigint") return JSON.stringify(`${v}n`);
    if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
    if (seen.has(v)) return JSON.stringify("[circular]");
    seen.add(v);
    try {
      if (Array.isArray(v)) return `[${v.map(walk).join(",")}]`;
      const entries = Object.entries(v as Record<string, unknown>)
        .filter(([, x]) => x !== undefined)
        .sort(([a], [b]) => compareStrings(a, b)); /* D167 */
      return `{${entries.map(([k, x]) => `${JSON.stringify(k)}:${walk(x)}`).join(",")}}`;
    } finally {
      seen.delete(v);
    }
  };
  return walk(value);
}

/** 执行相关字段是否变更（升版判据，与 version 字段口径互为表里）。 */
function definitionChanged(a: AutomationRecord, b: AutomationRecord): boolean {
  return (
    a.prompt !== b.prompt ||
    a.requiresApproval !== b.requiresApproval ||
    a.goal !== b.goal ||
    canonicalJson(a.trigger) !== canonicalJson(b.trigger)
  );
}

/* ---------------- goal & hook secret (W2-29) ---------------- */

/** 判噪目标长度上限（字符）：目标是过滤口径不是长文，超限响亮拒绝不截断。 */
export const MAX_GOAL_CHARS = 1000;

/**
 * goal 写面规范化（create/update 共用关口）：非串/超长抛错；
 * trim 后为空＝未设（返回 undefined，字段不落空串）。
 */
function normalizeGoalField(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string") throw new Error("AutomationStore: invalid goal");
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_GOAL_CHARS) throw new Error("AutomationStore: invalid goal");
  return trimmed;
}

/** 机读标签形状（T-216）：小写字母/数字/连字符，首字为字母或数字，全长 ≤40。 */
export const AUTOMATION_TAG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** tag 写面规范化（create 关口）：未设返回 undefined；不合正则响亮抛错。 */
function normalizeTagField(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !AUTOMATION_TAG_RE.test(value)) {
    throw new Error("AutomationStore: invalid tag");
  }
  return value;
}

/** tag 恢复面宽容读（不合规即丢弃，不带病启动——与 goal 清洗同纪律）。 */
function sanitizeRestoredTag(value: unknown): string | undefined {
  return typeof value === "string" && AUTOMATION_TAG_RE.test(value) ? value : undefined;
}

/** goal 恢复面宽容读（坏字段按未设，不带病启动——与 restore 既有纪律同向）。 */
function sanitizeRestoredGoal(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= MAX_GOAL_CHARS ? trimmed : undefined;
}

/** Webhook 入站密钥的落盘形状：SHA-256 十六进制（faces 校验端同函数现算比对）。 */
export function hashHookSecret(secret: string): string {
  return sha256Hex(secret); /* D142: body in runtime/sha256-hex.ts */
}

const HOOK_SECRET_HASH_RE = /^[0-9a-f]{64}$/;

/**
 * hookSecret 写面收敛：undefined＝不动现状；""＝清除；其余必须是
 * 16–256 字符的字符串（明文只在本函数内活一瞬，落盘只有哈希）。
 */
function resolveHookSecretHash(secret: unknown, current: string | undefined): string | undefined {
  if (secret === undefined) return current;
  if (typeof secret !== "string") throw new Error("AutomationStore: invalid hook secret");
  if (secret === "") return undefined;
  if (secret.length < 16 || secret.length > 256) {
    throw new Error("AutomationStore: invalid hook secret");
  }
  return hashHookSecret(secret);
}

export interface AutomationStoreHooks {
  /** 记账钩子（装配侧接事件日志/持久化）；钩子抛错不回滚内存态。 */
  onChange?: (kind: "created" | "updated" | "removed" | "fired", record: AutomationRecord) => void;
}

/* loop106: 记录深拷贝（trigger/budget 嵌套）——此前 get/list/
 * snapshotOf/create/update 全浅拷贝，调用方改返回值的
 * trigger.schedule 即改名册本体（绕校验/限额/watch 钉死）。 */
function cloneRecord(record: AutomationRecord): AutomationRecord {
  return {
    ...record,
    trigger: JSON.parse(JSON.stringify(record.trigger)) as AutomationTrigger,
    ...(record.deductionBudget ? { deductionBudget: { ...record.deductionBudget } } : {}),
  };
}

/**
 * loop106: 触发器收敛为干净形状（单一关口，create/update 共用）：
 * schedule/watch 走既有校验规范化；event 只认 AUTOMATION_EVENT_KINDS
 * （此前 bogus 事件照收、永远不触发）；webhook 只留 type。额外
 * 字段（含循环引用）一律剥掉——此前原样落记录，serialize 抛
 * TypeError、持久化静默失败、重启即丢。非法抛命名错。
 */
function cleanTrigger(trigger: unknown, minWatchIntervalMinutes: number): AutomationTrigger {
  if (!trigger || typeof trigger !== "object" || Array.isArray(trigger)) {
    throw new Error("AutomationStore: invalid trigger");
  }
  const rec = trigger as Record<string, unknown>;
  if (rec.type === "schedule") {
    const schedule = validateSchedule(rec.schedule);
    if (!schedule) throw new Error("AutomationStore: invalid schedule");
    return { type: "schedule", schedule };
  }
  if (rec.type === "watch") {
    const valid = validateWatchTrigger(trigger, minWatchIntervalMinutes);
    if (!valid) throw new Error("AutomationStore: invalid watch trigger");
    return valid;
  }
  if (rec.type === "event") {
    if (!(AUTOMATION_EVENT_KINDS as readonly unknown[]).includes(rec.event)) {
      throw new Error("AutomationStore: invalid trigger");
    }
    return { type: "event", event: rec.event as AutomationEventKind };
  }
  if (rec.type === "webhook") return { type: "webhook" };
  throw new Error("AutomationStore: invalid trigger");
}

const MAX_NAME_CHARS = 500;
const MAX_PROMPT_CHARS = 200000;

function checkIdentityField(value: unknown, field: string): string {
  if (typeof value !== "string" || !value || value.length > 256) {
    throw new Error(`AutomationStore: invalid ${field}`);
  }
  return value;
}

function checkName(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > MAX_NAME_CHARS ||
    /[\r\n\0]/.test(value)
  ) {
    throw new Error("AutomationStore: invalid name");
  }
  return value;
}

function checkPrompt(value: unknown): string {
  if (typeof value !== "string" || !value.trim() || value.length > MAX_PROMPT_CHARS) {
    throw new Error("AutomationStore: invalid prompt");
  }
  return value;
}

function checkBool(value: unknown, field: string): boolean {
  if (value === undefined) return false;
  if (typeof value !== "boolean") throw new Error(`AutomationStore: invalid ${field}`);
  return value;
}


/**
 * loop106: 恢复面单条清洗（records 与定义快照共用）。身份字段
 * （id/userId/botId）坏＝整条丢弃（无主记录不许进名册）；内容/
 * 触发/时刻坏＝保留可见但强制 disabled（不带病触发、读面形状
 * 恒合法）；enabled/requiresApproval 只认布尔 true（"false"
 * 字符串此前真值照触发）；version 只认正整数（"x" 此前升版成
 * "x1"）；未知字段剥掉。watch 钉死 requiresApproval 同既有口径。
 */
function sanitizeRestoredRecord(raw: unknown, limits: AutomationLimits): AutomationRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const idOk = (v: unknown): v is string => typeof v === "string" && !!v && v.length <= 256;
  if (!idOk(rec.id) || !idOk(rec.userId) || !idOk(rec.botId)) return null;
  let disabled = rec.enabled !== true;
  const name = typeof rec.name === "string" && rec.name.length <= MAX_NAME_CHARS ? rec.name : "";
  const prompt =
    typeof rec.prompt === "string" && rec.prompt.length <= MAX_PROMPT_CHARS ? rec.prompt : "";
  if (!name || !prompt) disabled = true;
  const createdAtOk =
    typeof rec.createdAt === "number" && Number.isFinite(rec.createdAt) && rec.createdAt >= 0;
  if (!createdAtOk) disabled = true;
  let trigger: AutomationTrigger;
  try {
    trigger = cleanTrigger(rec.trigger, limits.minWatchIntervalMinutes);
  } catch {
    trigger = { type: "webhook" };
    disabled = true;
  }
  const lastFiredOk =
    typeof rec.lastFiredAt === "number" &&
    Number.isFinite(rec.lastFiredAt) &&
    rec.lastFiredAt >= 0;
  // once 的已触发标记坏掉时不许猜「没触发过」复活重跑：强制停用。
  if (
    rec.lastFiredAt !== undefined &&
    !lastFiredOk &&
    trigger.type === "schedule" &&
    trigger.schedule.kind === "once"
  ) {
    disabled = true;
  }
  const version =
    typeof rec.version === "number" &&
    Number.isInteger(rec.version) &&
    rec.version >= 1 &&
    rec.version <= 1000000000
      ? rec.version
      : 1;
  const goal = sanitizeRestoredGoal(rec.goal);
  const tag = sanitizeRestoredTag(rec.tag);
  const budget = rec.deductionBudget
    ? (sanitizeDeductionBudget(rec.deductionBudget) ?? DEDUCTION_BUDGET_TABLE.free)
    : undefined;
  const hookSecretHash =
    typeof rec.hookSecretHash === "string" && HOOK_SECRET_HASH_RE.test(rec.hookSecretHash)
      ? rec.hookSecretHash
      : undefined;
  return {
    id: rec.id,
    userId: rec.userId,
    botId: rec.botId,
    name,
    prompt,
    trigger,
    enabled: !disabled,
    requiresApproval: trigger.type === "watch" ? true : rec.requiresApproval === true,
    createdAt: createdAtOk ? (rec.createdAt as number) : 0,
    ...(lastFiredOk ? { lastFiredAt: rec.lastFiredAt as number } : {}),
    ...(goal ? { goal } : {}),
    ...(tag ? { tag } : {}),
    ...(budget ? { deductionBudget: budget } : {}),
    ...(hookSecretHash ? { hookSecretHash } : {}),
    version,
  };
}

/**
 * 自动化名册（内存态＋钩子）：装配侧负责持久化与恢复
 * （serialize/restore 是其桥）。限额在 create 与 canFire 两道关。
 */
export class AutomationStore {
  private readonly limits: AutomationLimits;
  private readonly hooks: AutomationStoreHooks;
  private readonly records = new Map<string, AutomationRecord>();
  /** 定义快照（FM-13 版本锚）：id → (version → 定义副本）。 */
  private readonly snapshots = new Map<string, Map<number, AutomationRecord>>();
  private readonly dailyCounts = new Map<string, number>(); // `${userId}|${dayKey}` -> n

  constructor(options: { limits?: Partial<AutomationLimits> | null; hooks?: AutomationStoreHooks } = {}) {
    this.limits = normalizeAutomationLimits(options.limits);
    this.hooks = options.hooks ?? {};
  }

  get limitValues(): AutomationLimits {
    return { ...this.limits };
  }

  create(
    input: Omit<AutomationRecord, "createdAt" | "lastFiredAt"> & {
      createdAt?: number;
      /** Webhook 入站密钥明文（W2-29）：只在 store 边界内哈希，明文不落任何字段。 */
      hookSecret?: string;
    },
  ): AutomationRecord {
    // loop106: 写面全字段校验＋只落已知字段。此前 id/userId/botId/
    // name/prompt/enabled 形状全不查（enabled:"false" 字符串真值
    // 照触发、空 id 照收、1MB prompt/换行名照落），未知字段经
    // 展开原样落记录（循环引用使 serialize 抛错、持久化静默丢）。
    const id = checkIdentityField(input.id, "id");
    const userId = checkIdentityField(input.userId, "userId");
    const botId = checkIdentityField(input.botId, "botId");
    const name = checkName(input.name);
    const prompt = checkPrompt(input.prompt);
    const enabled = checkBool(input.enabled, "enabled");
    const requiresApprovalIn = checkBool(input.requiresApproval, "requiresApproval");
    if (
      input.createdAt !== undefined &&
      (typeof input.createdAt !== "number" || !Number.isFinite(input.createdAt) || input.createdAt < 0)
    ) {
      throw new Error("AutomationStore: invalid createdAt");
    }
    if (this.records.has(id)) {
      throw new Error(`AutomationStore: automation "${id}" already exists`);
    }
    // loopcont25: schedule 型落规范化后的调度（钳制/取整结果），
    // 不落原始入参。loop106: 四型触发统一 cleanTrigger 收敛。
    const trigger = cleanTrigger(input.trigger, this.limits.minWatchIntervalMinutes);
    if (enabled && this.enabledCount(userId) >= this.limits.maxEnabledPerUser) {
      throw new Error(
        `AutomationStore: user "${userId}" already has ${this.limits.maxEnabledPerUser} enabled automations`,
      );
    }
    const goal = normalizeGoalField(input.goal);
    const tag = normalizeTagField(input.tag);
    const deductionBudget =
      input.deductionBudget !== undefined
        ? sanitizeDeductionBudget(input.deductionBudget)
        : undefined;
    if (input.deductionBudget !== undefined && !deductionBudget) {
      throw new Error("AutomationStore: invalid deductionBudget");
    }
    const hookSecretHash = resolveHookSecretHash(input.hookSecret, undefined);
    const record: AutomationRecord = {
      id,
      userId,
      botId,
      name,
      prompt,
      trigger,
      enabled,
      // 永远要问钉死：watch 型强制 requiresApproval，入参 false 不生效。
      requiresApproval: trigger.type === "watch" ? true : requiresApprovalIn,
      createdAt: input.createdAt ?? Date.now(),
      // 定义版本从 1 起：入参自报 version 不生效（与身份覆写同纪律）。
      version: 1,
      ...(goal ? { goal } : {}),
      ...(tag ? { tag } : {}),
      ...(deductionBudget ? { deductionBudget } : {}),
      ...(hookSecretHash ? { hookSecretHash } : {}),
    };
    this.records.set(record.id, record);
    this.keepSnapshot(record);
    this.emit("created", record);
    return cloneRecord(record);
  }

  update(
    id: string,
    patch: Partial<Omit<AutomationRecord, "id" | "userId" | "createdAt">> & {
      /** Webhook 入站密钥明文（W2-29）：传新值＝轮换、传 ""＝清除、缺省＝不动。 */
      hookSecret?: string;
    },
  ): AutomationRecord {
    const existing = this.records.get(id);
    if (!existing) throw new Error(`AutomationStore: unknown automation "${id}"`);
    // loop106: patch 只认已知字段且逐项校验。此前展开落盘：
    // botId 可被 patch 搬到别的 bot（跨租户挪移）、enabled:"false"
    // 字符串真值绕启用限额照触发、lastFiredAt:undefined 清除已
    // 触发标记使 once 复活重跑、name/prompt 形状全不查、未知
    // 字段（含循环引用）原样落记录。身份字段（id/userId/botId/
    // createdAt）恒以现行为准；lastFiredAt 只许有限非负数推进
    // （Router 预批过期推进锚点是合法路），undefined＝不动。
    if (patch.enabled !== undefined && typeof patch.enabled !== "boolean") {
      throw new Error("AutomationStore: invalid enabled");
    }
    if (patch.requiresApproval !== undefined && typeof patch.requiresApproval !== "boolean") {
      throw new Error("AutomationStore: invalid requiresApproval");
    }
    if (
      patch.lastFiredAt !== undefined &&
      (typeof patch.lastFiredAt !== "number" ||
        !Number.isFinite(patch.lastFiredAt) ||
        patch.lastFiredAt < 0)
    ) {
      throw new Error("AutomationStore: invalid lastFiredAt");
    }
    if (
      patch.enabled === true &&
      !existing.enabled &&
      this.enabledCount(existing.userId) >= this.limits.maxEnabledPerUser
    ) {
      throw new Error(
        `AutomationStore: user "${existing.userId}" already has ${this.limits.maxEnabledPerUser} enabled automations`,
      );
    }
    const next: AutomationRecord = cloneRecord(existing);
    if (patch.name !== undefined) next.name = checkName(patch.name);
    if (patch.prompt !== undefined) next.prompt = checkPrompt(patch.prompt);
    if (patch.trigger !== undefined) {
      next.trigger = cleanTrigger(patch.trigger, this.limits.minWatchIntervalMinutes);
    }
    if (patch.enabled !== undefined) next.enabled = patch.enabled;
    if (patch.requiresApproval !== undefined) next.requiresApproval = patch.requiresApproval;
    if (patch.lastFiredAt !== undefined) next.lastFiredAt = patch.lastFiredAt;
    // loopcont25: tag 在 update 面同样过形状校验。
    if (patch.tag !== undefined) {
      const tag = normalizeTagField(patch.tag);
      if (tag) next.tag = tag;
      else delete next.tag;
    }
    // goal 显式在 patch 里才动（"" 清除、非法抛错）；缺省保持现状。
    if (patch.goal !== undefined) {
      const goal = normalizeGoalField(patch.goal);
      if (goal) next.goal = goal;
      else delete next.goal;
    }
    // 推演预算显式在 patch 里才刷新（档位变化随更新下发）；非法响亮抛错。
    if (patch.deductionBudget !== undefined) {
      const refreshed = sanitizeDeductionBudget(patch.deductionBudget);
      if (!refreshed) throw new Error("AutomationStore: invalid deductionBudget");
      next.deductionBudget = refreshed;
    }
    // 哈希只由明文 hookSecret 现算：patch 自报 hookSecretHash 不生效。
    const hookSecretHash = resolveHookSecretHash(patch.hookSecret, existing.hookSecretHash);
    if (hookSecretHash) next.hookSecretHash = hookSecretHash;
    else delete next.hookSecretHash;
    // 永远要问钉死：结果记录是 watch 型时 requiresApproval 不许关。
    if (next.trigger.type === "watch") next.requiresApproval = true;
    // 定义版本：执行相关字段变更才升版并留快照；入参自报 version
    // 不生效。未升版时也保证现行版快照在（旧数据自愈）。
    next.version = definitionChanged(existing, next)
      ? (existing.version ?? 1) + 1
      : (existing.version ?? 1);
    this.records.set(id, next);
    this.keepSnapshot(next);
    this.emit("updated", next);
    return cloneRecord(next);
  }

  remove(id: string): boolean {
    const existing = this.records.get(id);
    if (!existing) return false;
    this.records.delete(id);
    this.snapshots.delete(id);
    this.emit("removed", existing);
    return true;
  }

  /** 指定版本的定义快照（重跑绑原始版本的取数口）；淘汰/不存在返回 undefined。 */
  snapshotOf(id: string, version: number): AutomationRecord | undefined {
    const found = this.snapshots.get(id)?.get(version);
    return found ? cloneRecord(found) : undefined;
  }

  /** 现行定义版本（无记录返回 undefined）。 */
  currentVersion(id: string): number | undefined {
    const found = this.records.get(id);
    return found ? (found.version ?? 1) : undefined;
  }

  /** 留一份定义快照并按上限淘汰最旧版（现行版恒为最高版、不被淘汰）。 */
  private keepSnapshot(record: AutomationRecord): void {
    const version = record.version ?? 1;
    let byVersion = this.snapshots.get(record.id);
    if (!byVersion) {
      byVersion = new Map();
      this.snapshots.set(record.id, byVersion);
    }
    byVersion.set(version, cloneRecord(record));
    if (byVersion.size > MAX_DEFINITION_SNAPSHOTS) {
      const versions = [...byVersion.keys()].sort((a, b) => a - b);
      for (const stale of versions.slice(0, byVersion.size - MAX_DEFINITION_SNAPSHOTS)) {
        byVersion.delete(stale);
      }
    }
  }

  get(id: string): AutomationRecord | undefined {
    const found = this.records.get(id);
    return found ? cloneRecord(found) : undefined;
  }

  list(filter: { userId?: string; botId?: string; enabledOnly?: boolean } = {}): AutomationRecord[] {
    return [...this.records.values()]
      .filter((r) => (filter.userId ? r.userId === filter.userId : true))
      .filter((r) => (filter.botId ? r.botId === filter.botId : true))
      .filter((r) => (filter.enabledOnly ? r.enabled : true))
      .map((r) => cloneRecord(r));
  }

  enabledCount(userId: string): number {
    let n = 0;
    for (const r of this.records.values()) if (r.userId === userId && r.enabled) n++;
    return n;
  }

  /** 今日已触发数（限额记账面）。 */
  dailyTriggerCount(userId: string, now: number): number {
    return this.dailyCounts.get(`${userId}|${dayKeyOf(now)}`) ?? 0;
  }

  /** 到期判定＋限额：可触发才记账并更新 lastFiredAt，返回 true。 */
  tryFire(id: string, now: number): boolean {
    // loop106: now 非有限不记账不落锚——此前 NaN 照记、lastFiredAt
    // 落 NaN（序列化成 null），任务从此永不到期（静默死）。
    if (typeof now !== "number" || !Number.isFinite(now) || now < 0) return false;
    const record = this.records.get(id);
    if (!record || !record.enabled) return false;
    if (this.dailyTriggerCount(record.userId, now) >= this.limits.maxDailyTriggersPerUser) return false;
    // loopcont25: 顺手清掉非今日的日计数键——此前 dailyCounts
    // 只增不减，进程长跑按 用户×天 无界增长。
    const today = dayKeyOf(now);
    for (const k of [...this.dailyCounts.keys()]) {
      // loop106: 只清过去日——时钟回拨时旧实现把「未来日」计数
      // 一并删掉，回到当天日限额被重置可超发。
      const day = k.slice(k.lastIndexOf("|") + 1);
      if (day < today) this.dailyCounts.delete(k);
    }
    const key = `${record.userId}|${today}`;
    this.dailyCounts.set(key, (this.dailyCounts.get(key) ?? 0) + 1);
    // once 调度领取即退役（T-216，与 SA 的原子 claim-and-retire 同
    // 义）：成功领取后 enabled 置 false，hooks 照常 emit "fired"。
    const retire =
      record.trigger.type === "schedule" && record.trigger.schedule.kind === "once";
    const fired: AutomationRecord = { ...record, lastFiredAt: now, ...(retire ? { enabled: false } : {}) };
    this.records.set(id, fired);
    this.emit("fired", fired);
    return true;
  }

  /** 当前到期的 schedule 型自动化（interval 以 lastFiredAt/createdAt 为锚）。 */
  due(now: number): AutomationRecord[] {
    if (typeof now !== "number" || !Number.isFinite(now)) return [];
    const out: AutomationRecord[] = [];
    for (const record of this.records.values()) {
      if (!record.enabled || record.trigger.type !== "schedule") continue;
      // once 特殊判定（T-216）：从未触发过且时刻已到（含 at 已过
      // 期）才到期——nextRunAfter 对已过期的 once 返回 null，走原
      // 路径会永远漏掉迟到的触发；触发后 lastFiredAt 落定，永不再到期。
      if (record.trigger.schedule.kind === "once") {
        if (record.lastFiredAt === undefined && record.trigger.schedule.at <= now) {
          out.push(cloneRecord(record));
        }
        continue;
      }
      const anchor = record.lastFiredAt ?? record.createdAt;
      const next = nextRunAfter(record.trigger.schedule, anchor);
      if (next !== null && next <= now) out.push(cloneRecord(record));
    }
    return out;
  }

  serialize(): string {
    return JSON.stringify({
      records: [...this.records.values()],
      // loopcont25: 日触发计数随名册持久化——此前重启即清零，
      // maxDailyTriggersPerUser 可被一次重启绕过（旧版读端忽略
      // 未知字段，向后兼容）。
      dailyCounts: [...this.dailyCounts.entries()],
      // 定义快照随名册同路持久化（旧版读端忽略未知字段，向后兼容）。
      snapshots: [...this.snapshots.entries()].map(
        ([id, byVersion]) => [id, [...byVersion.entries()]] as [string, [number, AutomationRecord][]],
      ),
    });
  }

  static restore(json: string, options: { limits?: Partial<AutomationLimits> | null; hooks?: AutomationStoreHooks } = {}): AutomationStore {
    const store = new AutomationStore(options);
    const parsedRaw = JSON.parse(json) as unknown;
    // loop106: 脏形状逐项清洗、坏项丢弃/停用不崩整表——此前
    // records:[null] / records:{} 抛 TypeError，装配侧 catch 后
    // 名册整表清空、下一次 persist 把空表写回文件（全部自动化
    // 静默丢失）；重复 id 后写覆盖先写、超启用限额照收、
    // dailyCounts 1e20 照收同修。JSON 本身坏仍抛（装配侧响亮
    // 报错口径不变）。
    const parsed = (parsedRaw && typeof parsedRaw === "object" && !Array.isArray(parsedRaw)
      ? parsedRaw
      : {}) as { records?: unknown; snapshots?: unknown; dailyCounts?: unknown };
    // loopcont25: 恢复日计数（只留今日键）；loop106 值封顶。
    const todayKey = dayKeyOf(Date.now());
    if (Array.isArray(parsed.dailyCounts)) {
      for (const entry of parsed.dailyCounts.slice(0, 10000)) {
        if (!Array.isArray(entry)) continue;
        const [key, n] = entry as [unknown, unknown];
        if (
          typeof key === "string" &&
          key.endsWith(`|${todayKey}`) &&
          isPositiveFinite(n) && /* D175 */
          !store.dailyCounts.has(key)
        ) {
          store.dailyCounts.set(key, Math.min(1000000, mathTrunc(n)));
        }
      }
    }
    if (Array.isArray(parsed.records)) {
      for (const raw of parsed.records.slice(0, 10000)) {
        const normalized = sanitizeRestoredRecord(raw, store.limits);
        if (!normalized) continue;
        // 重复 id 先到为准，后到不许覆盖（crafted 文件挪移定义）。
        if (store.records.has(normalized.id)) continue;
        // 启用限额恢复面同关：超额的后续启用项强制停用保留可见。
        if (
          normalized.enabled &&
          store.enabledCount(normalized.userId) >= store.limits.maxEnabledPerUser
        ) {
          normalized.enabled = false;
        }
        store.records.set(normalized.id, normalized);
      }
    }
    if (Array.isArray(parsed.snapshots)) {
      for (const entry of parsed.snapshots.slice(0, 10000)) {
        if (!Array.isArray(entry)) continue;
        const [id, entries] = entry as [unknown, unknown];
        if (typeof id !== "string" || !store.records.has(id) || !Array.isArray(entries)) continue;
        const byVersion = new Map<number, AutomationRecord>();
        for (const pair of entries.slice(0, 1000)) {
          if (!Array.isArray(pair)) continue;
          const [version, snapshot] = pair as [unknown, unknown];
          if (
            typeof version !== "number" ||
            !Number.isInteger(version) ||
            version < 1 ||
            version > 1000000000 ||
            byVersion.has(version)
          ) {
            continue;
          }
          const restored = sanitizeRestoredRecord(snapshot, store.limits);
          if (!restored || restored.id !== id) continue;
          restored.version = version;
          byVersion.set(version, restored);
        }
        // 快照上限同 keepSnapshot 口径：只留最高 16 版。
        if (byVersion.size > MAX_DEFINITION_SNAPSHOTS) {
          const versions = [...byVersion.keys()].sort((a, b) => a - b);
          for (const stale of versions.slice(0, byVersion.size - MAX_DEFINITION_SNAPSHOTS)) {
            byVersion.delete(stale);
          }
        }
        if (byVersion.size) store.snapshots.set(id, byVersion);
      }
    }
    // 自愈：现行版无快照（旧格式文件）时以现行记录自立快照，
    // 使「绑原始版本」对恢复数据同样有定义可回。
    for (const record of store.records.values()) store.keepSnapshot(record);
    return store;
  }



  private emit(kind: "created" | "updated" | "removed" | "fired", record: AutomationRecord): void {
    try {
      this.hooks.onChange?.(kind, cloneRecord(record));
    } catch {
      // 记账钩子故障不回滚名册（事实源优先，与事件订阅纪律一致）。
    }
  }
}

/* ---------------- official templates (SA TEMPLATES) ---------------- */

export interface AutomationTemplate {
  id: string;
  name: string;
  prompt: string;
  schedule: AutomationSchedule;
}

export const AUTOMATION_TEMPLATES: readonly AutomationTemplate[] = [
  {
    id: "morning-brief",
    name: "Morning brief",
    prompt:
      "Prepare my morning brief: check the workspace for anything that changed or is unfinished, note pending approvals or failed runs you can see, and summarize only what needs my attention today. If there is genuinely nothing to report, reply with NO_REPLY and the reason.",
    schedule: { kind: "daily", time: "08:00" },
  },
  {
    id: "inbox-patrol",
    name: "Inbox patrol",
    prompt:
      "Patrol the inbox / incoming items you can access for anything new that needs my attention. Report only genuinely new, actionable items. If there is nothing new, reply with NO_REPLY and the reason.",
    schedule: { kind: "interval", minutes: 60 },
  },
  {
    id: "repo-patrol",
    name: "Repository patrol",
    prompt:
      "Patrol this workspace repository: look for failing checks, unfinished work, or changes that look broken. Report only real problems with evidence. If everything looks fine, reply with NO_REPLY and the reason.",
    schedule: { kind: "interval", minutes: 240 },
  },
];

export function getAutomationTemplate(id: string): AutomationTemplate | undefined {
  // loop106: 返回副本——此前返回模板本体，调用方改 schedule.time
  // 即改全局官方模板（后续所有取用者拿到被改的时刻）。
  const found = AUTOMATION_TEMPLATES.find((t) => t.id === id);
  return found ? { ...found, schedule: { ...found.schedule } } : undefined;
}
