// 晨间简报（T-84 第二波批十九，W2-19 / P-肢28；设计正本
// goals/agent/hidden_files/t84-wave2-batch19-briefing-design-2026-11-19.md）。
// 定位：确定性账本汇总——零模型调用、零 run、零裁决。每日每 bot
// 一封，把「当前存量（待批堆/名册）＋区间增量（巩固/失败/成本/
// 裁决）」汇成一份可扫读的短文：待批直接消费 W2-07
// derivePendingStack 的时点派生（本模块只做归属切片，不另派生第
// 二套待办口径）；记忆读 W2-08 变更单读面（listDreamingRuns 的
// 形状）；失败按 W2-09 diagnosis 分组引用（-suspect 只报「疑似/
// 待核」、不入失败总数、不当定案转述）；成本数字只来自 W2-17
// foldCostLedger 的窗口折叠（调用方折好传入，本模块不重算）。
// 送达走 W2-18 outbox：本服务只调注入的 deliver（生产者层吸收
// 结构化拒绝码落 delivery），不直接依赖 outbox 实现。
// 与自动化模板 morning-brief 同名不同物：模板是模型驱动的巡检
// 自动化，本简报是账本的确定性汇算，两者并存不互替。
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { EventTypes } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { Scheduler } from "../kernel/scheduler.js";
import type { AutomationRecord } from "../kernel/automations.js";
import type { RouterRecord } from "../kernel/router.js";
import type { ConsolidationRun } from "../memory/types.js";
import type { BotProfile } from "../runtime/bot-profiles.js";
import { translator } from "../i18n/index.js";
import { DEFAULT_LANG307 } from "../tools/defaults307.js"; /* loop307 P1-10 */
import { presentPendingStack, type PendingStackItem } from "./pending-stack.js";
import type { CostLedger } from "./run-review.js";
import { isRecord as isRecordShape } from "../runtime/is-plain-object.js"; /* D76 */
import { dayKeyOf as localDateString } from "../runtime/day-key.js"; /* D123 */
import { compareStrings } from "../runtime/value-checks.js"; /* D168 */
import { padTwo as pad2 } from "../runtime/pad-two.js"; /* D193 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { newDateValue } from "../runtime/new-date-value.js"; /* D261 */
import { dateGetDate } from "../runtime/date-get-date.js"; /* D311 */
import { dateGetHours } from "../runtime/date-get-hours.js"; /* D314 */

/** 生成时刻缺省（本地 08:00）：恰在缺省静默窗 22:00–08:00 的结束点。 */
export const BRIEFING_DEFAULT_TIME_MIN = 480;
/** 正文自律上限（字符）：对齐 TG 单条消息量级，远低于 outbox 16000 硬限。 */
export const BRIEFING_TEXT_SOFT_LIMIT = 4000;
/** 每 bot 保留期数（插入时裁剪）。 */
export const BRIEFING_RETENTION_PER_BOT = 30;
/** 连续 deferred 达到此数升 alert（巩固闲时门长期不过的信号）。 */
export const BRIEFING_DEFERRED_ALERT_STREAK = 3;
/** 无锚点（首封）时窗口回退时长：24 小时。 */
export const BRIEFING_ANCHOR_FALLBACK_MS = 24 * 60 * 60 * 1000;
/** streak 派生取的巩固轮次上限（listDreamingRuns 的 limit）。 */
export const BRIEFING_DREAMING_RUNS_LIMIT = 100;

export type BriefingStatus = "alert" | "attention" | "quiet";
export type BriefingTrigger = "scheduled" | "catchup" | "manual";

/** 档案口径的有效开关：proactive 总闸主导，briefing 子开关只做退出。 */
export function briefingEnabledFor(profile: BotProfile): boolean {
  return profile.proactive.enabled === true && profile.briefing.enabled !== false;
}

export function briefingTimeMinFor(profile: BotProfile): number {
  return profile.briefing.timeMin ?? BRIEFING_DEFAULT_TIME_MIN;
}

/* ---------------- 内容派生（纯函数） ---------------- */

export interface BriefingPendingItem {
  id: string;
  category: string;
  summary: string;
  ageMs: number;
  overdue: boolean;
}

export interface BriefingFailureGroup {
  category: string;
  code: string;
  count: number;
}

export interface BriefingContent {
  status: BriefingStatus;
  pending: {
    total: number;
    suspendedCount: number;
    byCategory: Record<string, number>;
    /** 呈现序：挂起组在前、等待组在后，组内 openedAt 升序（presentPendingStack 同序）。 */
    items: BriefingPendingItem[];
  };
  failures: {
    definite: BriefingFailureGroup[];
    definiteCount: number;
    suspect: BriefingFailureGroup[];
    suspectCount: number;
    unknownCount: number;
  };
  memory: {
    available: boolean;
    windowRuns: { completed: number; failed: number; deferred: number; running: number };
    entriesByKind: Record<string, number>;
    /** 时点派生（与窗口无关）：自最新一轮起连续 deferred 的轮数，running 忽略。 */
    deferredStreak: number;
  };
  cost: {
    runs: number;
    spentUsd: number;
    modelCalls: number;
    inputTokens: number;
    outputTokens: number;
    circuitBreaks: number;
    pendingQuotes: number;
  };
  automations: {
    available: boolean;
    enabledCount: number;
    totalCount: number;
    outcomes: Record<string, number>;
  };
}

/** 调用方在生成时点取的源快照（服务层组装，见 BriefingService）。 */
export interface BriefingSourceBundle {
  /** derivePendingStack 全量派生后按归属过滤的本 bot 待批（时点快照）。 */
  pending: readonly PendingStackItem[];
  memoryAvailable: boolean;
  /** listDreamingRuns(botId, BRIEFING_DREAMING_RUNS_LIMIT)，新→旧。 */
  dreamingRuns: readonly ConsolidationRun[];
  /** 本 bot 归属的 Router 记录（全量，窗口在本函数内切）。 */
  routerRecords: readonly RouterRecord[];
  automationsAvailable: boolean;
  automations: readonly AutomationRecord[];
  /** foldCostLedger(本 bot 逐会话事件, 窗口) 的折叠结果。 */
  cost: CostLedger;
}

export interface BriefingDeriveInput extends BriefingSourceBundle {
  now: number;
  windowStart: number;
}

function groupFailures(
  groups: Map<string, BriefingFailureGroup>,
  category: string,
  code: string,
): void {
  const key = `${category}${code}`;
  const existing = groups.get(key);
  if (existing) existing.count += 1;
  else groups.set(key, { category, code, count: 1 });
}

function sortedGroups(groups: Map<string, BriefingFailureGroup>): BriefingFailureGroup[] {
  return [...groups.values()].sort(
    (a, b) =>
      b.count - a.count ||
      compareStrings(a.category, b.category) ||
      compareStrings(a.code, b.code), /* D168 */
  );
}

/**
 * 内容派生（纯函数）：五板块＋三态判定。判定表（设计 §二）：
 * alert＝待批>0 ∨ 定案失败>0 ∨ 窗口巩固 failed>0 ∨ 连续 deferred
 * ≥3 ∨ 熔断>0；attention＝无 alert 但疑似组>0 ∨ unknown 组>0；
 * 其余 quiet。疑似计数永不并入定案失败数。
 */
export function deriveBriefingContent(input: BriefingDeriveInput): BriefingContent {
  const { now, windowStart } = input;
  const inWindow = (at: number): boolean => at >= windowStart && at < now;

  // —— 待批（时点快照，直接消费 W2-07 呈现分组） ——
  const presented = presentPendingStack(input.pending);
  const toItem = (item: PendingStackItem): BriefingPendingItem => ({
    id: item.id,
    category: item.category,
    summary: (item.summary ?? item.tool ?? item.category).slice(0, 40),
    ageMs: item.ageMs,
    overdue: item.overdue === true,
  });
  const pending = {
    total: presented.counts.total,
    suspendedCount: presented.hanging.length,
    byCategory: { ...presented.counts.byCategory } as Record<string, number>,
    items: [...presented.hanging, ...presented.waiting].map(toItem),
  };

  // —— 失败（窗口账，W2-09 diagnosis 三组分离） ——
  const definite = new Map<string, BriefingFailureGroup>();
  const suspect = new Map<string, BriefingFailureGroup>();
  let definiteCount = 0;
  let suspectCount = 0;
  let unknownCount = 0;
  for (const record of input.routerRecords) {
    if (!inWindow(record.at)) continue;
    const isFailure = record.decision === "failed" || record.diagnosis !== undefined;
    if (!isFailure) continue;
    const code = record.diagnosis?.code ?? "unknown";
    const category = record.diagnosis?.category ?? "unknown";
    if (code === "unknown") unknownCount += 1;
    else if (code.endsWith("-suspect")) {
      groupFailures(suspect, category, code);
      suspectCount += 1;
    } else {
      groupFailures(definite, category, code);
      definiteCount += 1;
    }
  }

  // —— 记忆巩固（窗口账＋streak 时点派生） ——
  const windowRuns = { completed: 0, failed: 0, deferred: 0, running: 0 };
  const entriesByKind: Record<string, number> = {};
  for (const run of input.dreamingRuns) {
    if (!inWindow(run.startedAt)) continue;
    windowRuns[run.status] += 1;
    if (run.status === "completed") {
      for (const [kind, count] of Object.entries(run.counts)) {
        if (kind === "rollback" || typeof count !== "number" || count <= 0) continue;
        entriesByKind[kind] = (entriesByKind[kind] ?? 0) + count;
      }
    }
  }
  let deferredStreak = 0;
  for (const run of input.dreamingRuns) {
    if (run.status === "running") continue; // 进行中未定：不计数也不断链
    if (run.status !== "deferred") break;
    deferredStreak += 1;
  }

  // —— 成本（窗口账，W2-17 折叠直读，不二次加工） ——
  const cost = {
    runs: input.cost.runs,
    spentUsd: input.cost.spentUsd,
    modelCalls: input.cost.modelCalls,
    inputTokens: input.cost.inputTokens,
    outputTokens: input.cost.outputTokens,
    circuitBreaks: input.cost.byReason["budget-circuit-break"] ?? 0,
    pendingQuotes: input.cost.byReason["budget-quote-required"] ?? 0,
  };

  // —— 自动化（窗口裁决计数＋时点名册） ——
  const outcomes: Record<string, number> = {};
  for (const record of input.routerRecords) {
    if (!inWindow(record.at)) continue;
    outcomes[record.decision] = (outcomes[record.decision] ?? 0) + 1;
  }
  const automations = {
    available: input.automationsAvailable,
    enabledCount: input.automations.filter((a) => a.enabled).length,
    totalCount: input.automations.length,
    outcomes,
  };

  const isAlert =
    pending.total > 0 ||
    definiteCount > 0 ||
    windowRuns.failed > 0 ||
    deferredStreak >= BRIEFING_DEFERRED_ALERT_STREAK ||
    cost.circuitBreaks > 0;
  const isAttention = !isAlert && (suspectCount > 0 || unknownCount > 0);

  return {
    status: isAlert ? "alert" : isAttention ? "attention" : "quiet",
    pending,
    failures: {
      definite: sortedGroups(definite),
      definiteCount,
      suspect: sortedGroups(suspect),
      suspectCount,
      unknownCount,
    },
    memory: {
      available: input.memoryAvailable,
      windowRuns,
      entriesByKind,
      deferredStreak,
    },
    cost,
    automations,
  };
}

/* ---------------- 渲染（纯函数） ---------------- */

export interface BriefingRenderOptions {
  lang?: string;
  /** 生成时点本地日期（YYYY-MM-DD，与 dedupeKey 同源）。 */
  localDate: string;
  windowStart: number;
  anchorFallback: boolean;
  now: number;
}

/* D193: pad2 本体收口 runtime/pad-two 叶，import 回原名。 */

/** 本地日期串（YYYY-MM-DD）：dedupeKey 与记录 localDate 的唯一口径。 */
/* D123: 本体收口 runtime/day-key 叶，此行保原导出名。 */
export { localDateString };

function localTimeString(ms: number): string {
  const d = newDateValue(ms);
  return `${pad2(dateGetHours(d))}:${pad2(d.getMinutes())}`;
}

function fmtUsd(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function detailOf(groups: BriefingFailureGroup[]): string {
  // 按 category 聚合呈现：category: code ×n, code ×m；类别序按组内最大计数。
  const byCategory = new Map<string, BriefingFailureGroup[]>();
  for (const group of groups) {
    const list = byCategory.get(group.category) ?? [];
    list.push(group);
    byCategory.set(group.category, list);
  }
  return [...byCategory.entries()]
    .map(([category, list]) => `${category}: ${list.map((g) => `${g.code} ×${g.count}`).join(", ")}`)
    .join("; ");
}

function countsDetail(counts: Record<string, number>, order?: readonly string[]): string {
  const entries = Object.entries(counts).filter(([, n]) => n > 0);
  if (order) {
    const rank = newMap(order.map((key, i) => [key, i]));
    entries.sort((a, b) => (rank.get(a[0]) ?? 99) - (rank.get(b[0]) ?? 99));
  } else {
    entries.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  }
  return entries.map(([key, n]) => `${key} ×${n}`).join(", ");
}

const DECISION_ORDER = ["dispatched", "reported", "silent", "awaiting-approval", "failed", "dropped"] as const;

function renderAtFoldLevel(content: BriefingContent, opts: BriefingRenderOptions, itemLimit: number): string {
  const t = (key: string, vars?: Record<string, string | number>): string =>
    translator.t(opts.lang, key, vars);
  const lines: string[] = [];
  lines.push(t("briefing.title", { date: opts.localDate }));
  lines.push(
    t(
      content.status === "alert"
        ? "briefing.statusAlert"
        : content.status === "attention"
          ? "briefing.statusAttention"
          : "briefing.statusQuiet",
    ),
  );
  lines.push(
    opts.anchorFallback
      ? t("briefing.scopeDay")
      : t("briefing.scopeSince", { from: localTimeString(opts.windowStart) }),
  );
  // 面不可用是口径注记（不是「事」），任何状态下都如实标注覆盖面。
  if (!content.memory.available) lines.push(t("briefing.memoryUnavailable"));
  if (!content.automations.available) lines.push(t("briefing.autoUnavailable"));

  const costLine = (): string => {
    const parts = [
      t("briefing.costLine", {
        runs: content.cost.runs,
        spent: fmtUsd(content.cost.spentUsd),
        calls: content.cost.modelCalls,
      }),
    ];
    if (content.cost.circuitBreaks > 0) parts.push(t("briefing.costCircuit", { count: content.cost.circuitBreaks }));
    if (content.cost.pendingQuotes > 0) parts.push(t("briefing.costQuotes", { count: content.cost.pendingQuotes }));
    return parts.join(" · ");
  };

  if (content.status === "quiet") {
    // 无事口径：只出头行＋状态行＋口径行＋成本信息行，不凑数。
    lines.push(costLine());
    return lines.join("\n");
  }

  // —— 待批 ——
  if (content.pending.total === 0) {
    lines.push(t("briefing.pendingNone"));
  } else {
    lines.push(
      t("briefing.pendingLine", {
        count: content.pending.total,
        suspended: content.pending.suspendedCount,
      }),
    );
    const age = (ageMs: number): string => {
      const minutes = Math.max(1, Math.floor(ageMs / 60_000));
      if (minutes < 60) return t("briefing.ageMin", { n: minutes });
      const hours = Math.floor(minutes / 60);
      if (hours < 48) return t("briefing.ageHour", { n: hours });
      return t("briefing.ageDay", { n: Math.floor(hours / 24) });
    };
    const shown = content.pending.items.slice(0, itemLimit);
    for (const item of shown) {
      lines.push(`· ${t("briefing.pendingItem", { summary: item.summary, age: age(item.ageMs) })}`);
    }
    if (itemLimit > 0 && content.pending.items.length > shown.length) {
      lines.push(t("briefing.moreItems", { count: content.pending.items.length - shown.length }));
    }
  }

  // —— 失败（三组分离：定案/疑似/未归类） ——
  const f = content.failures;
  if (f.definiteCount === 0 && f.suspectCount === 0 && f.unknownCount === 0) {
    lines.push(t("briefing.failNone"));
  } else {
    if (f.definiteCount > 0) lines.push(t("briefing.failDefinite", { detail: detailOf(f.definite) }));
    if (f.suspectCount > 0) lines.push(t("briefing.failSuspect", { detail: detailOf(f.suspect) }));
    if (f.unknownCount > 0) lines.push(t("briefing.failUnknown", { count: f.unknownCount }));
  }

  // —— 记忆巩固 ——
  if (content.memory.available) {
    const w = content.memory.windowRuns;
    if (w.completed + w.failed + w.deferred + w.running === 0 && content.memory.deferredStreak === 0) {
      lines.push(t("briefing.memoryNone"));
    } else {
      lines.push(
        t("briefing.memoryLine", { completed: w.completed, failed: w.failed, deferred: w.deferred }),
      );
      const entries = countsDetail(content.memory.entriesByKind);
      if (entries) lines.push(t("briefing.memoryEntries", { detail: entries }));
      if (content.memory.deferredStreak > 0) {
        lines.push(t("briefing.memoryStreak", { streak: content.memory.deferredStreak }));
      }
    }
  }

  // —— 成本 ——
  lines.push(costLine());

  // —— 自动化 ——
  if (content.automations.available) {
    lines.push(
      t("briefing.autoLine", { enabled: content.automations.enabledCount, total: content.automations.totalCount }),
    );
    const outcomes = countsDetail(content.automations.outcomes, DECISION_ORDER);
    if (outcomes) lines.push(t("briefing.autoOutcomes", { detail: outcomes }));
  }

  return lines.join("\n");
}

/**
 * 正文渲染（纯函数）：折叠梯 L0（待批明细 5）→L1（3）→L2（1）→
 * L3（只计数），逐级降直到 ≤BRIEFING_TEXT_SOFT_LIMIT；计数版板
 * 块数固定、必然达标，不存在拒发/截断路径。
 */
export function renderBriefingText(content: BriefingContent, opts: BriefingRenderOptions): string {
  for (const itemLimit of [5, 3, 1, 0]) {
    const text = renderAtFoldLevel(content, opts, itemLimit);
    if (text.length <= BRIEFING_TEXT_SOFT_LIMIT) return text;
  }
  return renderAtFoldLevel(content, opts, 0);
}

/* ---------------- 存储 ---------------- */

export interface BriefingDelivery {
  channel: string;
  externalId: string;
  /** enqueued＝已入 outbox 队列（≠已送达，终态以 outbox 店为准）；skipped＝生产者层吸收的拒绝。 */
  status: "enqueued" | "skipped";
  outboxId?: string;
  deduped?: boolean;
  /** skipped 时的拒绝码（outbox 结构化码，或装配层 deliver-error）。 */
  code?: string;
}

export interface BriefingRecord {
  id: string;
  botId: string;
  localDate: string;
  generatedAt: number;
  trigger: BriefingTrigger;
  lang: string;
  status: BriefingStatus;
  windowStart: number;
  anchorFallback: boolean;
  content: BriefingContent;
  text: string;
  delivery: BriefingDelivery[];
}

interface BriefingFile {
  version: 1;
  counter: number;
  records: BriefingRecord[];
}

/**
 * 简报落盘店（data/briefings.json）：整表快照临时文件＋rename 原
 * 子替换、坏文件构造即响亮抛错（与 OutboxStore/BotMailStore 同纪
 * 律，拒绝带病启动）。每 bot 保留最近 BRIEFING_RETENTION_PER_BOT
 * 期，插入时裁剪。
 */
export class BriefingStore {
  private readonly filePath: string;
  private counter = 0;
  private records: BriefingRecord[] = [];

  constructor(filePath: string) {
    this.filePath = filePath;
    if (!existsSync(filePath)) return;
    const parsed: unknown = JSON.parse(readFileSync(filePath, "utf8"));
    if (
      !isRecordShape(parsed) ||
      parsed.version !== 1 ||
      typeof parsed.counter !== "number" ||
      !Array.isArray(parsed.records)
    ) {
      throw newTypeError(`BriefingStore: corrupt briefing file at ${filePath}`);
    }
    for (const record of parsed.records as unknown[]) {
      if (
        !isRecordShape(record) ||
        typeof record.id !== "string" ||
        typeof record.botId !== "string" ||
        typeof record.localDate !== "string" ||
        typeof record.generatedAt !== "number" ||
        !isRecordShape(record.content) ||
        typeof record.text !== "string" ||
        !Array.isArray(record.delivery)
      ) {
        throw newTypeError(`BriefingStore: corrupt briefing record in ${filePath}`);
      }
    }
    this.counter = parsed.counter;
    this.records = parsed.records as BriefingRecord[];
  }

  add(input: Omit<BriefingRecord, "id">): BriefingRecord {
    this.counter += 1;
    const record: BriefingRecord = { ...input, id: `briefing-${this.counter}` };
    this.records.push(record);
    const mine = this.records.filter((r) => r.botId === record.botId);
    if (mine.length > BRIEFING_RETENTION_PER_BOT) {
      const drop = new Set(mine.slice(0, mine.length - BRIEFING_RETENTION_PER_BOT).map((r) => r.id));
      this.records = this.records.filter((r) => !drop.has(r.id));
    }
    this.persist();
    return record;
  }

  forDate(botId: string, localDate: string): BriefingRecord | undefined {
    return this.records.find((r) => r.botId === botId && r.localDate === localDate);
  }

  latestForBot(botId: string): BriefingRecord | undefined {
    let latest: BriefingRecord | undefined;
    for (const record of this.records) {
      if (record.botId !== botId) continue;
      if (!latest || record.generatedAt > latest.generatedAt) latest = record;
    }
    return latest;
  }

  /** 新→旧。 */
  listForBot(botId: string, limit = BRIEFING_RETENTION_PER_BOT): BriefingRecord[] {
    return this.records
      .filter((r) => r.botId === botId)
      .sort((a, b) => b.generatedAt - a.generatedAt)
      .slice(0, Math.max(1, Math.floor(limit)));
  }

  private persist(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const file: BriefingFile = { version: 1, counter: this.counter, records: this.records };
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, prettyJson(file), "utf8");
    renameSync(tmp, this.filePath);
  }
}

/* ---------------- 生成服务 ---------------- */

export interface BriefingServiceOptions {
  store: BriefingStore;
  log: EventLog;
  now?: () => number;
  /** 已解析档案（包默认合成后）；未知 bot 返回 undefined。 */
  profileOf: (botId: string) => BotProfile | undefined;
  /** 在册 bot 列表（名册现读）。 */
  bots: () => string[];
  /** 源组装（server 闭包以 log/plans/faces/memory 现取，见设计 §五）。 */
  gather: (botId: string, window: { windowStart: number; now: number }) => BriefingSourceBundle;
  /** 送达编排（装配层以 outbox＋绑定实现；必须吸收拒绝、不抛）。 */
  deliver: (botId: string, input: { text: string; localDate: string }) => BriefingDelivery[];
  langOf?: (botId: string) => string | undefined;
  onError?: (error: unknown, context: string) => void;
}

export type BriefingGenerateResult =
  | { ok: true; generated: boolean; record: BriefingRecord }
  | { ok: false; code: "bot-unknown" | "briefing-disabled" | "generate-failed" };

/** 当日 timeMin 的本地时刻（毫秒）。 */
function todayFireAt(nowMs: number, timeMin: number): number {
  const d = newDateValue(nowMs);
  d.setHours(Math.floor(timeMin / 60), timeMin % 60, 0, 0);
  return d.getTime();
}

/** 下一个严格晚于 now 的 timeMin 时刻（今日已过则明日，本地日历推进、DST 安全）。 */
function nextFireAt(nowMs: number, timeMin: number): number {
  const today = todayFireAt(nowMs, timeMin);
  if (today > nowMs) return today;
  const d = newDateValue(today);
  d.setDate(dateGetDate(d) + 1);
  return d.getTime();
}

/**
 * 简报生成服务：每 bot 一条 Scheduler 一次性条目（触发后按次日
 * timeMin 再武装）；start 时已过点且今日未生成→补生成（只补当
 * 日）；generate 幂等（同 bot 同本地日期只落一封，调度/补生成/
 * 手动三路共用此闸，不设 force——W2-18 dedupeKey 冻结契约下
 * force 必造面板/渠道版本分裂，设计裁定 #10）。
 */
export class BriefingService {
  private readonly store: BriefingStore;
  private readonly log: EventLog;
  private readonly now: () => number;
  private readonly profileOf: BriefingServiceOptions["profileOf"];
  private readonly botsOf: BriefingServiceOptions["bots"];
  private readonly gather: BriefingServiceOptions["gather"];
  private readonly deliver: BriefingServiceOptions["deliver"];
  private readonly langOf: BriefingServiceOptions["langOf"];
  private readonly onError: BriefingServiceOptions["onError"];
  private readonly scheduler: Scheduler;
  private closed = false;
  private started = false;

  constructor(options: BriefingServiceOptions) {
    this.store = options.store;
    this.log = options.log;
    this.now = options.now ?? (() => Date.now());
    this.profileOf = options.profileOf;
    this.botsOf = options.bots;
    this.gather = options.gather;
    this.deliver = options.deliver;
    this.langOf = options.langOf;
    this.onError = options.onError;
    this.scheduler = new Scheduler({
      now: this.now,
      onError: (error, id) => this.onError?.(error, `briefing scheduler ${id}`),
    });
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    for (const botId of this.botsOf()) this.syncBot(botId);
    // 名册日扫：start 后新建的 bot 没有别的武装钩子，靠每日一扫
    // 自然纳入（syncBot 内含当日补生成判定）；已武装的 bot 重扫
    // 只是重算条目，无副作用。
    this.scheduler.every("briefing:__roster", 24 * 60 * 60 * 1000, () => {
      for (const botId of this.botsOf()) this.syncBot(botId);
    });
  }

  close(): void {
    this.closed = true;
    this.scheduler.close();
  }

  /**
   * （重）武装一个 bot：开关关→撤条目；开→当日已过点且未生成先
   * 补生成，再武装下一个生成时刻。档案 PATCH 写后由 server 调用。
   */
  syncBot(botId: string): void {
    if (this.closed) return;
    const entryId = `briefing:${botId}`;
    this.scheduler.cancel(entryId);
    const profile = this.profileOf(botId);
    if (!profile || !briefingEnabledFor(profile)) return;
    const now = this.now();
    const timeMin = briefingTimeMinFor(profile);
    if (!this.store.forDate(botId, localDateString(now)) && now >= todayFireAt(now, timeMin)) {
      this.safeGenerate(botId, "catchup");
    }
    this.scheduler.schedule(entryId, nextFireAt(now, timeMin), () => {
      this.safeGenerate(botId, "scheduled");
      this.syncBot(botId);
    });
  }

  /** faces 读面：某 bot 某本地日期的简报（无则 undefined）。 */
  recordForDate(botId: string, localDate: string): BriefingRecord | undefined {
    return this.store.forDate(botId, localDate);
  }

  /** faces 读面：某 bot 的简报摘要列表（新→旧）。 */
  listRecords(botId: string, limit: number): BriefingRecord[] {
    return this.store.listForBot(botId, limit);
  }

  generate(botId: string, trigger: BriefingTrigger, opts: { lang?: string } = {}): BriefingGenerateResult {
    const profile = this.profileOf(botId);
    if (!profile) return { ok: false, code: "bot-unknown" };
    if (!briefingEnabledFor(profile)) return { ok: false, code: "briefing-disabled" };
    const now = this.now();
    const localDate = localDateString(now);
    const existing = this.store.forDate(botId, localDate);
    if (existing) return { ok: true, generated: false, record: existing };

    const latest = this.store.latestForBot(botId);
    const anchorFallback = latest === undefined;
    const windowStart = anchorFallback ? now - BRIEFING_ANCHOR_FALLBACK_MS : latest.generatedAt;

    let bundle: BriefingSourceBundle;
    try {
      bundle = this.gather(botId, { windowStart, now });
    } catch (error) {
      this.log.append(
        "briefing",
        EventTypes.BriefingGenerateFailed,
        { botId, localDate, trigger, errorCode: "gather-failed" },
        { botId },
      );
      this.onError?.(error, `briefing gather ${botId}`);
      return { ok: false, code: "generate-failed" };
    }

    const content = deriveBriefingContent({ ...bundle, now, windowStart });
    const lang = opts.lang ?? this.langOf?.(botId) ?? DEFAULT_LANG307;
    const text = renderBriefingText(content, { lang, localDate, windowStart, anchorFallback, now });

    let delivery: BriefingDelivery[];
    try {
      delivery = this.deliver(botId, { text, localDate });
    } catch (error) {
      // deliver 契约上不抛；万一装配实现抛错，简报本体照常落账、
      // 送达记合成 skipped 并响亮上报，不让送达事故吞掉简报。
      this.onError?.(error, `briefing deliver ${botId}`);
      delivery = [{ channel: "", externalId: "", status: "skipped", code: "deliver-error" }];
    }

    const record = this.store.add({
      botId,
      localDate,
      generatedAt: now,
      trigger,
      lang,
      status: content.status,
      windowStart,
      anchorFallback,
      content,
      text,
      delivery,
    });
    this.log.append(
      "briefing",
      EventTypes.BriefingGenerated,
      {
        botId,
        localDate,
        trigger,
        status: content.status,
        deliveryEnqueued: delivery.filter((d) => d.status === "enqueued").length,
        deliverySkipped: delivery.filter((d) => d.status === "skipped").length,
      },
      { botId },
    );
    return { ok: true, generated: true, record };
  }

  private safeGenerate(botId: string, trigger: BriefingTrigger): void {
    try {
      const result = this.generate(botId, trigger);
      if (!result.ok && result.code === "generate-failed") {
        // gather 失败已在 generate 内落事件；此处不再重复记账。
      }
    } catch (error) {
      this.onError?.(error, `briefing generate ${botId}`);
    }
  }
}
