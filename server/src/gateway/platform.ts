// 计费平台运营面（SA 迁移补迁批，M-25；源 SA src/billing.js 的平台
// 侧：R-11 价格册/估算/run 上限、R-21 预算池、R-12 定价政策、
// R-30 实测排行榜、R-35 证明、R-36 隔离摘要）。M-24 的逐条账本
// 本体在 billing.ts（BillingLedger）；本层是运营面：数据＋纯逻辑，
// 存储经注入的 KV 与只读数据提供口（账本行/运行记录由装配侧喂入），
// 与 SA 同纪律：
//   - 价格册是运营录入数据、无种子：没定价的模型就是没价格，
//     任何面都不许编一个数出来；
//   - 排行榜只吃真实账本行＋运行结果：目录里没实测行的模型记
//     no-data，永不给编造分数；样本 <3 标 lowSample；
//   - 证明（attestation）只存 token 的 SHA-256，明文只在创建
//     时回一次（与公开分享同一口径）；
//   - 预算池阈值事件以 (池, 周期, 阈值, 动作) 幂等，一周期一记。

import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { sha256HexCoerced as sha256 } from "../runtime/sha256-hex.js"; /* D128 */
import { revokeOwnedRow } from "../runtime/record-copy.js"; /* D158 */
import { nowIso } from "../runtime/now-iso.js"; /* D189 */
import { padTwo } from "../runtime/pad-two.js"; /* D193 */
import { coerceTrimmedString } from "../runtime/coerce-trimmed-string.js"; /* D196 */
import { prettyJson } from "../runtime/pretty-json.js"; /* D197 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { clampRange } from "../runtime/clamp-range.js"; /* D200 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { booleanValue } from "../runtime/boolean-value.js"; /* D209 */
import { newDate } from "../runtime/new-date.js"; /* D248 */
import { newMap } from "../runtime/new-map.js"; /* D258 */
import { newDateValue } from "../runtime/new-date-value.js"; /* D261 */
import { objectFromEntries } from "../runtime/object-from-entries.js"; /* D262 */
import { mathCeil } from "../runtime/math-ceil.js"; /* D263 */
import { newIntlDateTimeFormat } from "../runtime/new-intl-date-time-format.js"; /* D265 */
import { dateGetDate } from "../runtime/date-get-date.js"; /* D311 */
import { arrayReverse } from "../runtime/array-reverse.js"; /* D312 */

/* ------------------------------ KV ------------------------------ */

/** 平台运营面的最小 KV 口（装配侧可换持久实现；默认内存）。 */
export interface PlatformKv {
  get(key: string): string | null;
  set(key: string, value: string): void;
  delete(key: string): void;
}

export class InMemoryPlatformKv implements PlatformKv {
  private readonly map = new Map<string, string>();
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
  }
  delete(key: string): void {
    this.map.delete(key);
  }
}

/** 文件持久 KV（T-33 G2）：价目表等平台配置跨重启保留；整表
 * JSON、临时文件＋rename 原子写，损坏响亮报错不静默回空。 */
export class FilePlatformKv implements PlatformKv {
  private readonly map = new Map<string, string>();
  constructor(private readonly filePath: string) {
    if (existsSync(filePath)) {
      const parsed = JSON.parse(readFileSync(filePath, "utf8")) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error(`platform kv: unrecognized file shape at ${filePath}`);
      }
      for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
        if (typeof value === "string") this.map.set(key, value);
      }
    }
  }
  get(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  set(key: string, value: string): void {
    this.map.set(key, value);
    this.flush();
  }
  delete(key: string): void {
    if (this.map.delete(key)) this.flush();
  }
  private flush(): void {
    mkdirSync(dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    writeFileSync(tmp, `${prettyJson(objectFromEntries(this.map))}\n`, "utf8");
    renameSync(tmp, this.filePath);
  }
}

function clampInt(v: unknown, lo: number, hi: number, dflt: number): number {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) ? clampRange(lo, hi, n) : dflt;
}

/** 实例时区的日键（SA store.dayKey 同口径：Intl en-CA 取年月日）。 */
export function dayKey(d: Date = newDate(), timeZone?: string): string {
  try {
    const parts = newIntlDateTimeFormat("en-CA", {
      ...(timeZone ? { timeZone } : {}),
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(d);
    const y = parts.find((p) => p.type === "year")?.value;
    const m = parts.find((p) => p.type === "month")?.value;
    const dd = parts.find((p) => p.type === "day")?.value;
    if (y && m && dd) return `${y}-${m}-${dd}`;
  } catch {
    /* 落到 UTC 口径 */
  }
  return d.toISOString().slice(0, 10);
}

/* --------------------------- ledger reads --------------------------- */

export interface PlatformLedgerRow {
  atMs: number;
  day: string;
  userId: string;
  botId: string;
  providerId: string;
  model: string;
  runId: string;
  scope: string;
  prompt: number;
  completion: number;
  total: number;
}

/**
 * 账本筛选＋分页（纯函数）。调用方作用域是装配/路由的职责：userIds
 * 传数组即只看这些用户，null ＝全部（站点所有者视图）。行序按入参
 * 顺序视为新→旧（SA 按 n DESC），本层不重排。
 */
export function filterLedger(
  rows: readonly PlatformLedgerRow[],
  { userIds = null, botId = "", limit = 100, offset = 0 }: {
    userIds?: readonly string[] | null;
    botId?: string;
    limit?: number;
    offset?: number;
  } = {},
): PlatformLedgerRow[] {
  if (Array.isArray(userIds) && !userIds.length) return [];
  const allow = Array.isArray(userIds) ? new Set(userIds) : null;
  const out = rows.filter(
    (r) => (!allow || allow.has(r.userId)) && (!botId || r.botId === botId),
  );
  return out.slice(
    clampInt(offset, 0, 1_000_000, 0),
    clampInt(offset, 0, 1_000_000, 0) + clampInt(limit, 1, 1000, 100),
  );
}

export function sumLedger(
  rows: readonly PlatformLedgerRow[],
  { userIds = null, days = null }: {
    userIds?: readonly string[] | null;
    days?: readonly string[] | null;
  } = {},
): number {
  if (Array.isArray(userIds) && !userIds.length) return 0;
  const allow = Array.isArray(userIds) ? new Set(userIds) : null;
  const daySet = Array.isArray(days) && days.length ? new Set(days) : null;
  let sum = 0;
  for (const r of rows) {
    if (allow && !allow.has(r.userId)) continue;
    if (daySet && !daySet.has(r.day)) continue;
    sum += Number(r.total) || 0;
  }
  return sum;
}

const csvCell = (v: unknown): string => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

export function ledgerCsv(
  rows: readonly PlatformLedgerRow[],
  botNameOf: (botId: string) => string = () => "",
): string {
  const head = "time,day,bot_id,bot_name,model,provider_id,run_id,scope,prompt,completion,total";
  const lines = rows.map((r) =>
    [
      r.atMs ? isoFromMs(r.atMs) : "",
      r.day,
      r.botId,
      botNameOf(r.botId),
      r.model,
      r.providerId,
      r.runId,
      r.scope,
      r.prompt,
      r.completion,
      r.total,
    ]
      .map(csvCell)
      .join(","),
  );
  return head + "\n" + lines.join("\n") + (lines.length ? "\n" : "");
}

/* ------------------------ price book + estimate ------------------------ */

export interface PriceEntry {
  match: string;
  inputPer1M: number;
  outputPer1M: number;
  currency: string;
}

const PRICE_BOOK_KEY = "billing:prices";

export function getPriceBook(kv: PlatformKv): PriceEntry[] {
  try {
    const raw = kv.get(PRICE_BOOK_KEY);
    const arr: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(arr)) return [];
    return arr
      .filter(
        (e): e is Record<string, unknown> =>
          booleanValue(e) && typeof e === "object" && typeof (e as Record<string, unknown>).match === "string" && booleanValue((e as Record<string, unknown>).match),
      )
      .map((e) => ({
        match: String(e.match).slice(0, 120),
        inputPer1M: Math.max(0, Number(e.inputPer1M) || 0),
        outputPer1M: Math.max(0, Number(e.outputPer1M) || 0),
        currency: String(e.currency || "USD").slice(0, 8),
      }));
  } catch {
    return [];
  }
}

export function setPriceBook(kv: PlatformKv, entries: readonly PriceEntry[]): PriceEntry[] {
  const clean = (Array.isArray(entries) ? [...entries] : [])
    .slice(0, 100)
    .filter((e) => e && coerceTrimmedString(e.match))
    .map((e) => ({
      match: String(e.match).trim().slice(0, 120),
      inputPer1M: Math.max(0, Number(e.inputPer1M) || 0),
      outputPer1M: Math.max(0, Number(e.outputPer1M) || 0),
      currency: String(e.currency || "USD").slice(0, 8) || "USD",
    }));
  kv.set(PRICE_BOOK_KEY, JSON.stringify(clean));
  return clean;
}

export function priceFor(
  { model = "", providerId = "" }: { model?: string; providerId?: string },
  book: readonly PriceEntry[],
): PriceEntry | null {
  return book.find((e) => e.match === model) ?? book.find((e) => e.match === providerId) ?? null;
}

export function costFor(
  { prompt = 0, completion = 0 }: { prompt?: number; completion?: number },
  price: PriceEntry | null,
): number | null {
  if (!price) return null;
  const c = (Number(prompt) || 0) / 1e6 * price.inputPer1M + (Number(completion) || 0) / 1e6 * price.outputPer1M;
  return Math.round(c * 1e6) / 1e6;
}

const median = (xs: number[]): number => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
};

export interface PlatformRunRow {
  id: string;
  botId: string;
  userId: string;
  status: string;
  tokens?: number;
  startedAt?: number;
  endedAt?: number;
}

export interface RunEstimate {
  tokenLow: number;
  tokenHigh: number;
  basis: "bot_history" | "user_history" | "cold_start";
  samples: number;
  costLow: number | null;
  costHigh: number | null;
  currency: string | null;
  priceSource: string | null;
  model: string;
  providerId: string;
}

/**
 * 运行前区间估算（R-11①）：样本口径依次是 bot 自己的近期运行 →
 * 用户的近期运行 → 明示的冷启动区间。区间是中位数的 [0.6×, 1.5×]
 * ——故意宽：假装精确的估算正是要避免的黑箱。成本只在价格册给
 * 该模型/供应商定了价时才给，按 bot 观察到的 prompt 占比拆分
 * （无观察回落 3:1）。
 */
export function estimateRun(input: {
  runs: readonly PlatformRunRow[];
  ledgerRows: readonly PlatformLedgerRow[];
  priceBook: readonly PriceEntry[];
  botId?: string;
  userId?: string;
  userIds?: readonly string[];
  model?: string;
  providerId?: string;
}): RunEstimate {
  const { runs, ledgerRows, priceBook: book } = input;
  const botId = input.botId ?? "";
  const userId = input.userId ?? "";
  const model = input.model ?? "";
  const providerId = input.providerId ?? "";
  const userIds = input.userIds;
  const inScope = (r: PlatformRunRow) => !Array.isArray(userIds) || userIds.includes(r.userId);
  const priced = (r: PlatformRunRow) => Number(r.tokens) > 0;
  let sampleRuns = runs.filter((r) => r.botId === botId && priced(r) && inScope(r));
  let basis: RunEstimate["basis"] = "bot_history";
  if (sampleRuns.length < 3 && userId) {
    const mine = runs.filter((r) => r.userId === userId && priced(r));
    if (mine.length > sampleRuns.length) {
      sampleRuns = mine;
      basis = "user_history";
    }
  }
  let tokenLow: number;
  let tokenHigh: number;
  let samples = sampleRuns.length;
  if (samples >= 1) {
    const med = median(sampleRuns.slice(0, 30).map((r) => Number(r.tokens)));
    tokenLow = Math.max(1, Math.round(med * 0.6));
    tokenHigh = Math.max(tokenLow + 1, Math.round(med * 1.5));
  } else {
    basis = "cold_start";
    samples = 0;
    tokenLow = 2000;
    tokenHigh = 30000;
  }
  const price = priceFor({ model, providerId }, book);
  let costLow: number | null = null;
  let costHigh: number | null = null;
  if (price) {
    let share = 0.75;
    let p = 0;
    let t = 0;
    for (const r of ledgerRows) {
      if (r.botId !== botId) continue;
      if (Array.isArray(userIds) && !userIds.includes(r.userId)) continue;
      p += Number(r.prompt) || 0;
      t += Number(r.total) || 0;
    }
    if (t > 0 && p > 0) share = Math.min(0.98, Math.max(0.02, p / t));
    const split = (tot: number) => ({
      prompt: Math.round(tot * share),
      completion: Math.round(tot * (1 - share)),
    });
    costLow = costFor(split(tokenLow), price);
    costHigh = costFor(split(tokenHigh), price);
  }
  return {
    tokenLow,
    tokenHigh,
    basis,
    samples,
    costLow,
    costHigh,
    currency: price ? price.currency : null,
    priceSource: price ? price.match : null,
    model,
    providerId,
  };
}

/* ------------------------------ run caps ------------------------------ */

/** 每 (user, bot) 常设 run 上限；0/缺失＝无上限。一次性上限由调用面另行叠加。 */
export function getRunCap(kv: PlatformKv, userId: string, botId: string): number {
  if (!userId || !botId) return 0;
  const n = Number(kv.get(`runcap:${userId}:${botId}`));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function setRunCap(kv: PlatformKv, userId: string, botId: string, tokens: number): number {
  const n = Math.floor(Number(tokens) || 0);
  if (n > 0) kv.set(`runcap:${userId}:${botId}`, String(Math.min(n, 100_000_000)));
  else kv.delete(`runcap:${userId}:${botId}`);
  return getRunCap(kv, userId, botId);
}

/* ---------------------------- budget pools ---------------------------- */

export const POOL_THRESHOLDS = [50, 75, 95, 100] as const;
export const POOL_PERIODS = ["day", "week", "month"] as const;
export type PoolPeriod = (typeof POOL_PERIODS)[number];

export interface BudgetPool {
  id: string;
  ownerId: string;
  name: string;
  scope: "all" | "users";
  memberIds: string[];
  period: PoolPeriod;
  limitTokens: number;
  downgradeProviderId: string;
  downgradeModel: string;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PoolEvent {
  id: string;
  poolId: string;
  periodKey: string;
  threshold: number;
  action: string;
  used: number;
  limit: number;
  detail: string;
  atMs: number;
  at: string;
}

export interface PoolEvaluation {
  used: number;
  limit: number;
  pct: number;
  tier: number;
  exhausted: boolean;
  periodKey: string;
  period: PoolPeriod;
}

/** 用量合计提供口：装配侧以账本（filterLedger/sumLedger）实现。 */
export type UsageTotalsProvider = (q: {
  userIds: readonly string[] | null;
  days: readonly string[];
}) => number;

/**
 * 周期口径：以 dayKey 的日界为准（与用量滚动同一边界）。day＝今天；
 * week＝含今天的 ISO 周（周一…今天）；month＝本月至今。periodKey
 * 是周期首日的日键，所以 (池, periodKey, 阈值) 的事件每周期只记一次。
 */
export function periodInfo(
  period: PoolPeriod,
  now: Date = newDate(),
  timeZone?: string,
): { key: string; days: string[] } {
  const today = dayKey(now, timeZone);
  if (period === "day") return { key: today, days: [today] };
  if (period === "month") {
    const ym = today.slice(0, 7);
    const days: string[] = [];
    const last = Number(today.slice(8, 10));
    for (let d = 1; d <= last; d++) days.push(`${ym}-${padTwo(d)}`);
    return { key: `${ym}-01`, days };
  }
  const days: string[] = [];
  const cursor = newDateValue(now);
  const dow = (cursor.getDay() + 6) % 7; // 周一 = 0
  cursor.setDate(dateGetDate(cursor) - dow);
  for (let i = 0; i <= dow; i++) {
    days.push(dayKey(cursor, timeZone));
    cursor.setDate(dateGetDate(cursor) + 1);
  }
  return { key: days[0] as string, days };
}

export class BudgetPoolStore {
  private readonly pools = new Map<string, BudgetPool>();
  private readonly events: PoolEvent[] = [];
  private readonly eventKeys = new Set<string>();

  createPool(rec: {
    ownerId: string;
    name?: string;
    scope?: string;
    memberIds?: readonly string[];
    period?: string;
    limitTokens?: number;
    downgradeProviderId?: string;
    downgradeModel?: string;
    enabled?: boolean;
  }): BudgetPool {
    const id = "pool_" + randomBytes(6).toString("hex");
    const now = nowIso() /* D189 */;
    const pool: BudgetPool = {
      id,
      ownerId: rec.ownerId,
      name: String(rec.name || "").slice(0, 80) || "Budget pool",
      scope: rec.scope === "users" ? "users" : "all",
      memberIds: uniqueValues((rec.memberIds ?? []).map(String)).slice(0, 200),
      period: (POOL_PERIODS as readonly string[]).includes(rec.period ?? "")
        ? (rec.period as PoolPeriod)
        : "month",
      limitTokens: Math.max(0, Math.floor(Number(rec.limitTokens) || 0)),
      downgradeProviderId: String(rec.downgradeProviderId || "").slice(0, 80),
      downgradeModel: String(rec.downgradeModel || "").slice(0, 120),
      enabled: rec.enabled !== false,
      createdAt: now,
      updatedAt: now,
    };
    this.pools.set(id, pool);
    return { ...pool, memberIds: [...pool.memberIds] };
  }

  getPool(id: string): BudgetPool | null {
    const pool = this.pools.get(id);
    return pool ? { ...pool, memberIds: [...pool.memberIds] } : null;
  }

  listPools(ownerId: string | null = null): BudgetPool[] {
    return [...this.pools.values()]
      .filter((p) => ownerId === null || p.ownerId === ownerId)
      .map((p) => ({ ...p, memberIds: [...p.memberIds] }));
  }

  updatePool(id: string, patch: Partial<BudgetPool>): BudgetPool | null {
    const cur = this.pools.get(id);
    if (!cur) return null;
    const next: BudgetPool = { ...cur, ...patch };
    const clean: BudgetPool = {
      ...next,
      name: String(next.name || "").slice(0, 80),
      scope: next.scope === "users" ? "users" : "all",
      memberIds: uniqueValues((next.memberIds ?? []).map(String)).slice(0, 200),
      period: (POOL_PERIODS as readonly string[]).includes(next.period) ? next.period : "month",
      limitTokens: Math.max(0, Math.floor(Number(next.limitTokens) || 0)),
      downgradeProviderId: String(next.downgradeProviderId || "").slice(0, 80),
      downgradeModel: String(next.downgradeModel || "").slice(0, 120),
      enabled: next.enabled !== false,
      updatedAt: nowIso() /* D189 */,
    };
    this.pools.set(id, clean);
    return { ...clean, memberIds: [...clean.memberIds] };
  }

  deletePool(id: string): boolean {
    if (!this.pools.delete(id)) return false;
    for (let i = this.events.length - 1; i >= 0; i--) {
      const ev = this.events[i] as PoolEvent;
      if (ev.poolId === id) {
        this.eventKeys.delete(`${ev.poolId}|${ev.periodKey}|${ev.threshold}|${ev.action}`);
        this.events.splice(i, 1);
      }
    }
    return true;
  }

  poolCoversUser(pool: BudgetPool, userId: string): boolean {
    if (!pool || !pool.enabled || !(pool.limitTokens > 0)) return false;
    if (pool.scope === "all") return true;
    return booleanValue(userId) && pool.memberIds.includes(String(userId));
  }

  evaluatePool(pool: BudgetPool, totals: UsageTotalsProvider, now: Date = newDate()): PoolEvaluation {
    const info = periodInfo(pool.period, now);
    const userIds = pool.scope === "all" ? null : pool.memberIds;
    const used = totals({ userIds, days: info.days });
    const pct = pool.limitTokens > 0 ? Math.floor((used / pool.limitTokens) * 100) : 0;
    const tier = [...POOL_THRESHOLDS].filter((t) => pct >= t).pop() ?? 0;
    return { used, limit: pool.limitTokens, pct, tier, exhausted: pct >= 100, periodKey: info.key, period: pool.period };
  }

  /**
   * 记下本次评估新跨过、且本周期未记过的阈值事件。幂等键
   * (池, periodKey, 阈值, 动作)。返回真正新记的事件。
   * 'alert' 逐阈值记；终局动作（downgrade/pause/skip）只在 100 记一次。
   */
  recordPoolEvents(pool: BudgetPool, ev: PoolEvaluation, action = "alert", detail = ""): PoolEvent[] {
    const out: PoolEvent[] = [];
    for (const t of POOL_THRESHOLDS) {
      if (ev.pct < t) continue;
      if (action !== "alert" && t !== 100) continue;
      const key = `${pool.id}|${ev.periodKey}|${t}|${action}`;
      if (this.eventKeys.has(key)) continue;
      this.eventKeys.add(key);
      const atMs = Date.now();
      const event: PoolEvent = {
        id: "bev_" + randomBytes(6).toString("hex"),
        poolId: pool.id,
        periodKey: ev.periodKey,
        threshold: t,
        action,
        used: ev.used,
        limit: ev.limit,
        detail: String(detail || "").slice(0, 200),
        atMs,
        at: isoFromMs(atMs),
      };
      this.events.push(event);
      out.push(event);
    }
    return out;
  }

  listPoolEvents(poolId: string, limit = 20): PoolEvent[] {
    return arrayReverse(this.events
      .filter((e) => e.poolId === poolId)
      .slice(-clampInt(limit, 1, 100, 20)))
      .map((e) => ({ ...e }));
  }

  /**
   * 每个 run 面共用的唯一闸口（见 billing.js 顶部的优先级表）：
   * 覆盖此用户的池里最吃紧的一个说了算。评估即记录点——跨过的
   * alert 事件顺手落账，所以告警新鲜度＝最近一次 run 开始/用量
   * 页读取的时刻。
   */
  poolGateFor(
    userId: string,
    totals: UsageTotalsProvider,
    now: Date = newDate(),
  ): {
    pool: BudgetPool;
    ev: PoolEvaluation;
    exhausted: boolean;
    downgrade: { providerId: string; model: string; poolId: string } | null;
  } | null {
    if (!userId) return null;
    let best: { pool: BudgetPool; ev: PoolEvaluation } | null = null;
    for (const pool of this.listPools()) {
      if (!this.poolCoversUser(pool, userId)) continue;
      const ev = this.evaluatePool(pool, totals, now);
      this.recordPoolEvents(pool, ev, "alert");
      if (!best || ev.pct > best.ev.pct) best = { pool, ev };
    }
    if (!best) return null;
    const { pool, ev } = best;
    return {
      pool,
      ev,
      exhausted: ev.exhausted,
      downgrade:
        ev.exhausted && (pool.downgradeModel || pool.downgradeProviderId)
          ? { providerId: pool.downgradeProviderId || "", model: pool.downgradeModel || "", poolId: pool.id }
          : null,
    };
  }
}

/* ------------------------------ policy (R-12) ------------------------------ */

/**
 * 常设的定价规则（以数据形态存在）：客户端从 i18n 键渲染，本表
 * 是「哪些规则存在」的单一事实源。不存在也不引入任何积分/点数
 * 体系——第一条规则就是在案声明这一点。
 */
export const POLICY_RULE_KEYS = [
  "billRuleNoPoints",
  "billRuleRealOnly",
  "billRuleFreeOwn",
  "billRuleExport",
  "billRuleNotice",
  "billRuleNoSilent",
] as const;

export interface PolicyLogEntry {
  at: string;
  text: string;
  by: string;
}

const POLICY_LOG_KEY = "billing:policyLog";

export function getPolicyLog(kv: PlatformKv): PolicyLogEntry[] {
  try {
    const arr: unknown = JSON.parse(kv.get(POLICY_LOG_KEY) || "[]");
    return Array.isArray(arr)
      ? arr
          .filter(
            (e): e is PolicyLogEntry =>
              booleanValue(e) && typeof e === "object" && booleanValue((e as PolicyLogEntry).at) && booleanValue((e as PolicyLogEntry).text),
          )
          .slice(-50)
      : [];
  } catch {
    return [];
  }
}

export function appendPolicyLog(kv: PlatformKv, text: string, by = ""): PolicyLogEntry[] {
  const log = getPolicyLog(kv);
  log.push({
    at: nowIso() /* D189 */,
    text: String(text || "").slice(0, 300),
    by: String(by || "").slice(0, 60),
  });
  kv.set(POLICY_LOG_KEY, JSON.stringify(log.slice(-50)));
  return getPolicyLog(kv);
}

/* ---------------------------- leaderboard (R-30) ---------------------------- */

export interface LeaderboardEntry {
  model: string;
  name: string;
  samples: number;
  succeeded: number;
  failed: number;
  totalMs: number;
  totalTokens: number;
  successRate: number;
  avgMs: number;
  lowSample: boolean;
}

/**
 * 本地模型实测榜：真实行限定——账本的 (model, run_id) 收费行与
 * 运行结果对表，一次运行对一个模型只计一次（其账本行先求和）。
 * 排序：成功率降序、样本数降序 tiebreak；样本 <3 标 lowSample，
 * 不静默采信。目录里没有实测行的模型列进 noData——206 条目录
 * 永远不会被安上编造的数字。已滚出保留窗的运行（对不上表）诚实
 * 跳过，不计入。
 */
export function buildLeaderboard(input: {
  ledgerRows: readonly PlatformLedgerRow[];
  runs: readonly PlatformRunRow[];
  /** 本地目录判定＋展示名解析：不在目录内的模型返回 null（不入榜）。 */
  catalogOf: (model: string) => { name: string } | null;
  catalogTags: readonly string[];
}): { ranked: LeaderboardEntry[]; noData: string[]; catalogTotal: number } {
  const totals = new Map<string, { model: string; runId: string; total: number }>();
  for (const r of input.ledgerRows) {
    if (!r.model || !r.runId) continue;
    const key = `${r.model}${r.runId}`;
    const cur = totals.get(key) ?? { model: r.model, runId: r.runId, total: 0 };
    cur.total += Number(r.total) || 0;
    totals.set(key, cur);
  }
  const runsById = newMap(input.runs.map((r) => [r.id, r]));
  const byModel = new Map<string, LeaderboardEntry & { totalMs: number }>();
  for (const row of totals.values()) {
    const run = runsById.get(row.runId);
    if (!run) continue; // 运行记录已滚出保留窗：测不了，诚实跳过
    const cat = input.catalogOf(row.model);
    if (!cat) continue; // 只收本地目录模型
    let m = byModel.get(row.model);
    if (!m) {
      m = {
        model: row.model,
        name: cat.name,
        samples: 0,
        succeeded: 0,
        failed: 0,
        totalMs: 0,
        totalTokens: 0,
        successRate: 0,
        avgMs: 0,
        lowSample: true,
      };
      byModel.set(row.model, m);
    }
    m.samples += 1;
    if (run.status === "succeeded") m.succeeded += 1;
    else if (run.status === "failed" || run.status === "interrupted") m.failed += 1;
    if (run.endedAt && run.startedAt) m.totalMs += Math.max(0, run.endedAt - run.startedAt);
    m.totalTokens += Number(row.total) || 0;
  }
  const ranked = [...byModel.values()]
    .map((m) => ({
      ...m,
      successRate: m.samples ? Math.round((m.succeeded / m.samples) * 1000) / 10 : 0,
      avgMs: m.samples ? Math.round(m.totalMs / m.samples) : 0,
      lowSample: m.samples < 3,
    }))
    .sort((a, b) => b.successRate - a.successRate || b.samples - a.samples);
  const measured = new Set(ranked.map((m) => m.model));
  const noData = input.catalogTags.filter((tag) => !measured.has(tag));
  return { ranked, noData, catalogTotal: input.catalogTags.length };
}

/* --------------------- task cost rollup (T-29 B4) --------------------- */

export interface TaskCostRollup {
  /** 与运行表对得上且状态属终局（成功/失败）的运行数。 */
  tasks: number;
  succeeded: number;
  failed: number;
  /** 成功任务里成本可算（价格册有价）的数量——成本统计只以这批为分母。 */
  pricedSucceeded: number;
  /** 成功任务成本合计/均值/分位（美元）；无一已定价时为 null（不编数）。 */
  successCostTotal: number | null;
  successCostMean: number | null;
  successCostP50: number | null;
  successCostP90: number | null;
  /** 失败任务成本合计（沉没成本单列）；无已定价失败时为 null。 */
  failedCostTotal: number | null;
  /** token 口径与定价无关，成功/失败全计。 */
  successTokens: number;
  failedTokens: number;
  /** 有账本行但运行表已滚出保留窗的 run 数（对不上表，诚实跳过并计数）。 */
  unbilledRuns: number;
  currency: string | null;
}

const percentileNearestRank = (sortedAsc: number[], p: number): number | null => {
  if (!sortedAsc.length) return null;
  const rank = Math.max(1, mathCeil((p / 100) * sortedAsc.length));
  return sortedAsc[rank - 1] as number;
};

const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/**
 * 每成功任务成本 rollup（T-29 B4，源：视频二「按成功任务成本
 * 记账」与研究三课互证）：账本逐调用/逐 run 归因之外，补一个
 * 「任务」单位的成本视图——选型与定价按 per-task 成本看，不按
 * token 单价看。口径与 buildLeaderboard 同源：账本行按 runId
 * 先求和、再与运行结果对表；成功＝status "succeeded"，失败＝
 * "failed"/"interrupted"，其余状态不入统计。成本只认价格册
 * （costFor/priceFor）：没定价的 run 不进成本分母、只进 token
 * 口径并在 pricedSucceeded 里如实示差——永不编一个数出来。
 */
export function taskCostRollup(input: {
  ledgerRows: readonly PlatformLedgerRow[];
  runs: readonly PlatformRunRow[];
  priceBook: readonly PriceEntry[];
  userIds?: readonly string[] | null;
}): TaskCostRollup {
  const { ledgerRows, runs, priceBook: book } = input;
  const userIds = input.userIds;
  const inScope = (userId: string): boolean => !Array.isArray(userIds) || userIds.includes(userId);
  const sums = new Map<
    string,
    { prompt: number; completion: number; total: number; model: string; providerId: string }
  >();
  for (const r of ledgerRows) {
    if (!r.runId || !inScope(r.userId)) continue;
    const cur = sums.get(r.runId) ?? {
      prompt: 0,
      completion: 0,
      total: 0,
      model: r.model,
      providerId: r.providerId,
    };
    cur.prompt += Number(r.prompt) || 0;
    cur.completion += Number(r.completion) || 0;
    cur.total += Number(r.total) || 0;
    sums.set(r.runId, cur);
  }
  const runsById = newMap(runs.filter((r) => inScope(r.userId)).map((r) => [r.id, r]));
  let unbilledRuns = 0;
  for (const runId of sums.keys()) {
    if (!runsById.has(runId)) unbilledRuns++;
  }
  let succeeded = 0;
  let failed = 0;
  let successTokens = 0;
  let failedTokens = 0;
  const successCosts: number[] = [];
  let failedCost = 0;
  let failedPriced = 0;
  let currency: string | null = null;
  for (const run of runsById.values()) {
    const sum = sums.get(run.id);
    if (!sum) continue;
    const isSuccess = run.status === "succeeded";
    const isFailure = run.status === "failed" || run.status === "interrupted";
    if (!isSuccess && !isFailure) continue;
    const price = priceFor({ model: sum.model, providerId: sum.providerId }, book);
    const cost = costFor({ prompt: sum.prompt, completion: sum.completion }, price);
    if (isSuccess) {
      succeeded++;
      successTokens += sum.total;
      if (cost !== null) {
        successCosts.push(cost);
        if (price) currency = price.currency;
      }
    } else {
      failed++;
      failedTokens += sum.total;
      if (cost !== null) {
        failedCost += cost;
        failedPriced++;
        if (price) currency = price.currency;
      }
    }
  }
  successCosts.sort((a, b) => a - b);
  const successTotal = successCosts.length
    ? round6(successCosts.reduce((a, b) => a + b, 0))
    : null;
  return {
    tasks: succeeded + failed,
    succeeded,
    failed,
    pricedSucceeded: successCosts.length,
    successCostTotal: successTotal,
    successCostMean:
      successTotal !== null && successCosts.length
        ? round6(successTotal / successCosts.length)
        : null,
    successCostP50: successCosts.length
      ? round6(percentileNearestRank(successCosts, 50) as number)
      : null,
    successCostP90: successCosts.length
      ? round6(percentileNearestRank(successCosts, 90) as number)
      : null,
    failedCostTotal: failedPriced ? round6(failedCost) : null,
    successTokens,
    failedTokens,
    unbilledRuns,
    currency,
  };
}

/* ---------------------------- attestations (R-35) ---------------------------- */

export interface Attestation {
  id: string;
  ownerId: string;
  botId: string;
  runId: string;
  revoked: boolean;
  createdAt: string;
}

interface AttestationRow extends Attestation {
  tokenHash: string;
}

/**
 * 运行证明：已完成 run 的公开证明页。只存 token 的 SHA-256
 * （与公开分享同一口径）；明文 token 只在 create 时返回一次。
 */
export class AttestationStore {
  private readonly rows = new Map<string, AttestationRow>();

  createAttestation(input: { ownerId: string; botId: string; runId: string }): {
    attestation: Attestation;
    token: string;
  } {
    const token = randomBytes(24).toString("base64url");
    const id = "att_" + randomBytes(6).toString("hex");
    const row: AttestationRow = {
      id,
      tokenHash: sha256(token),
      ownerId: input.ownerId,
      botId: input.botId,
      runId: input.runId,
      revoked: false,
      createdAt: nowIso() /* D189 */,
    };
    this.rows.set(id, row);
    return { attestation: this.getAttestationById(id) as Attestation, token };
  }

  getAttestationById(id: string): Attestation | null {
    const r = this.rows.get(id);
    if (!r) return null;
    const { tokenHash: _drop, ...pub } = r;
    return { ...pub };
  }

  /** token 有效且未撤销才回行；撤销/未知一律 null（不泄露存在性差异）。 */
  liveAttestationByToken(token: string): Attestation | null {
    if (!token) return null;
    const hash = sha256(token);
    for (const r of this.rows.values()) {
      if (r.tokenHash === hash) {
        if (r.revoked) return null;
        const { tokenHash: _drop, ...pub } = r;
        return { ...pub };
      }
    }
    return null;
  }

  listAttestations(ownerId: string): Attestation[] {
    return arrayReverse([...this.rows.values()]
      .filter((r) => r.ownerId === ownerId))
      .map((r) => {
        const { tokenHash: _drop, ...pub } = r;
        return { ...pub };
      });
  }

  revokeAttestation(id: string, ownerId: string): boolean {
    return revokeOwnedRow(this.rows, id, ownerId); /* D158 */
  }
}

/* ------------------------- isolation summary (R-36) ------------------------- */

/**
 * 隔离摘要：只对路由从真实面（bot 席位、审计尾、保险库状态）收集
 * 的事实做塑形——没有审计记录就读作「尚无审计记录」，永不编造
 * 裁决。
 */
export function isolationSummary(input: {
  bot: { id: string } | null | undefined;
  seat?: string;
  lastAudit?: {
    at?: string;
    kind?: string;
    tool?: string | null;
    decision?: string | null;
    ok?: boolean;
  } | null;
  vaultOk?: boolean;
}): {
  botId: string;
  seat: string;
  workspace: string;
  workspaceIsolated: boolean;
  vaultEncrypted: boolean;
  vaultOk: boolean;
  lastAudit: {
    at: string;
    kind: string;
    tool: string | null;
    decision: string | null;
    ok: boolean;
  } | null;
} {
  const { bot, seat = "", lastAudit = null, vaultOk = true } = input;
  return {
    botId: bot?.id || "",
    seat: seat || "auto",
    workspace: "projects/" + (bot?.id || ""),
    workspaceIsolated: true,
    vaultEncrypted: true,
    vaultOk: booleanValue(vaultOk),
    lastAudit: lastAudit
      ? {
          at: lastAudit.at || "",
          kind: lastAudit.kind || "",
          tool: lastAudit.tool ?? null,
          decision: lastAudit.decision ?? null,
          ok: lastAudit.ok !== false,
        }
      : null,
  };
}
