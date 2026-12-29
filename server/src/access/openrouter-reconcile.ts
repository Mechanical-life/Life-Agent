// OpenRouter /key 对账通道（批二十 MF-13＋RA-03，核销正本改写后
// 采纳、收窄落地）：定期把 OpenRouter 官方 GET /api/v1/key 的自报
// 用量与本地 key 账本比对，漂移响亮告警。
//
// 范围纪律（裁定原文）：只对三类**可验字段**建模与比对——
//   ① usage（credits 用量：total/daily/weekly/monthly，含 BYOK 分列）
//   ② limit（limit/limit_remaining/limit_reset）
//   ③ 请求数（free_model_daily_requests，RA-03 并入的维度）
// 分层预算 budgets/effective_budget **不实现**：其形状只在官方示例
// 载荷里见过（转述级证据），仅作形态参考；解析器对它们与
// rate_limit（官方已标注 deprecated）一律宽容忽略，不建模、不比对。
// 我方账本不记钱（口径定版）：金额侧只透传上游自报值供呈现与人工
// 核对，不做金额重算；能机械比对的只有请求数维度——本地账本的
// 分发事件计数 vs 上游免费层当日请求数。
//
// 字段表（2026-11-13 施工当日回官方 API 参考示例载荷逐字段核）：
//   usage / usage_daily / usage_weekly / usage_monthly      number（USD credits）
//   byok_usage{,_daily,_weekly,_monthly}                    number（USD）
//   limit                                                   number|null（null＝无上限）
//   limit_remaining                                         number
//   limit_reset                                             "daily"|"weekly"|"monthly"|null
//   free_model_daily_requests                               {used, limit, remaining}
//   is_free_tier                                            boolean
// 官方口径注记：limit 按 UTC 午夜（日）/周一至周日（周）重置；
// free_model_daily_requests 是 UTC 当日口径。本框架的本地计数是
// 滑动 24h 窗——UTC 当日 ⊆ 滑动 24h，故「上游当日数 > 本地 24h
// 总数」这个方向的判定不受窗口口径差影响（详见 reconcile）。
//
// 周期性归调用方：本模块是通道本体（拉取＋解析＋比对＋告警回调），
// 何时跑由装配层调度；不新造内核事件类型（告警走 onDrift 回调与
// 返回的 findings，呈现层自取）。

import { httpError } from "./http.js";
import { isAuthError, keyFingerprint, type KeyQuotaLedger } from "./key-ledger.js";
import { AccessError } from "./types.js";

export const OPENROUTER_KEY_INFO_URL = "https://openrouter.ai/api/v1/key";

/**
 * OpenRouter key 形态判别（装配层调度门用，T-198）：官方 key 一律
 * 带 `sk-or-` 前缀（推理 key 与 provisioning key 同形）。env 槽里
 * 坐着的若不是这个形态（占位串、别家凭据误填、残缺粘贴），上游
 * 在鉴权头解析阶段就回 401 "Missing Authentication header"——与
 * 「格式对但 key 不存在」的 "User not found." 严格有别（2026-12-03
 * 生产三路对照实测）。这类槽位不该被周期对账反复外呼：装配层
 * 据此不调度、只在启动时提示一次。
 */
export function isPlausibleOpenRouterKey(apiKey: string): boolean {
  return apiKey.startsWith("sk-or-");
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** /key 自报信息（裁定内字段；其余字段解析时忽略）。 */
export interface OpenRouterKeyInfo {
  usage?: number;
  usageDaily?: number;
  usageWeekly?: number;
  usageMonthly?: number;
  byokUsage?: number;
  byokUsageDaily?: number;
  byokUsageWeekly?: number;
  byokUsageMonthly?: number;
  /** 额度上限（USD）；上游 null（无上限）时本字段缺席。 */
  limit?: number;
  limitRemaining?: number;
  limitReset?: string;
  /** 免费层当日请求数（RA-03 维度）：used/limit/remaining。 */
  freeModelDailyRequests?: { used: number; limit: number; remaining: number };
  isFreeTier?: boolean;
}

export type OpenRouterKeyInfoFetcher = (apiKey: string) => Promise<OpenRouterKeyInfo>;

function malformed(detail: string): AccessError {
  return new AccessError("openrouter-keyinfo-malformed", `openrouter /key response: ${detail}`, {
    retryable: false,
  });
}

function numField(obj: Record<string, unknown>, key: string): number | undefined {
  const value = obj[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw malformed(`field "${key}" must be a finite number`);
  }
  return value;
}

/**
 * /key 回执解析（纯函数）：包络取 data（官方形状），无 data 时按
 * 裸对象容忍。已表态字段类型不对＝响亮抛错（对账通道宁可报错
 * 不可静默吞掉漂移证据）；未建模字段（budgets、effective_budget、
 * rate_limit、creator_user_id 等）一律忽略。
 */
export function parseOpenRouterKeyInfo(json: unknown): OpenRouterKeyInfo {
  if (typeof json !== "object" || json === null || Array.isArray(json)) {
    throw malformed("response is not an object");
  }
  const root = json as Record<string, unknown>;
  const data =
    typeof root.data === "object" && root.data !== null && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;
  const info: OpenRouterKeyInfo = {};
  const usage = numField(data, "usage");
  if (usage !== undefined) info.usage = usage;
  const usageDaily = numField(data, "usage_daily");
  if (usageDaily !== undefined) info.usageDaily = usageDaily;
  const usageWeekly = numField(data, "usage_weekly");
  if (usageWeekly !== undefined) info.usageWeekly = usageWeekly;
  const usageMonthly = numField(data, "usage_monthly");
  if (usageMonthly !== undefined) info.usageMonthly = usageMonthly;
  const byokUsage = numField(data, "byok_usage");
  if (byokUsage !== undefined) info.byokUsage = byokUsage;
  const byokUsageDaily = numField(data, "byok_usage_daily");
  if (byokUsageDaily !== undefined) info.byokUsageDaily = byokUsageDaily;
  const byokUsageWeekly = numField(data, "byok_usage_weekly");
  if (byokUsageWeekly !== undefined) info.byokUsageWeekly = byokUsageWeekly;
  const byokUsageMonthly = numField(data, "byok_usage_monthly");
  if (byokUsageMonthly !== undefined) info.byokUsageMonthly = byokUsageMonthly;
  // limit 官方可为 null（无上限）：null 与缺席同义，都不落字段。
  if (data.limit !== undefined && data.limit !== null) {
    const limit = numField(data, "limit");
    if (limit !== undefined) info.limit = limit;
  }
  const limitRemaining = numField(data, "limit_remaining");
  if (limitRemaining !== undefined) info.limitRemaining = limitRemaining;
  if (data.limit_reset !== undefined && data.limit_reset !== null) {
    if (typeof data.limit_reset !== "string") throw malformed(`field "limit_reset" must be a string or null`);
    info.limitReset = data.limit_reset;
  }
  if (data.free_model_daily_requests !== undefined) {
    const raw = data.free_model_daily_requests;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
      throw malformed(`field "free_model_daily_requests" must be an object`);
    }
    const rec = raw as Record<string, unknown>;
    const used = numField(rec, "used");
    const limit = numField(rec, "limit");
    const remaining = numField(rec, "remaining");
    if (used === undefined || limit === undefined || remaining === undefined) {
      throw malformed(`field "free_model_daily_requests" must carry used/limit/remaining numbers`);
    }
    info.freeModelDailyRequests = { used, limit, remaining };
  }
  if (data.is_free_tier !== undefined) {
    if (typeof data.is_free_tier !== "boolean") throw malformed(`field "is_free_tier" must be a boolean`);
    info.isFreeTier = data.is_free_tier;
  }
  return info;
}

export interface OpenRouterKeyInfoFetcherOptions {
  /** 完整端点 URL（自托管/代理时可换）；缺省官方 /key。 */
  url?: string;
  timeoutMs?: number;
  /** 传输注入（测试/宿主自带 fetch 时）；缺省全局 fetch。 */
  fetchImpl?: typeof fetch;
}

/**
 * 缺省拉取器：GET /key＋Bearer 鉴权。非 2xx 走框架 httpError 分类
 * （401 → AccessError status=401，与 isAuthError 同一口径，上层可
 * 直接据此走 MF-10 的停用通道）。账本只认指纹——明文 key 只在
 * 本次请求的鉴权头里出现，不落任何存储。
 */
export function createOpenRouterKeyInfoFetcher(
  options: OpenRouterKeyInfoFetcherOptions = {},
): OpenRouterKeyInfoFetcher {
  const url = options.url ?? OPENROUTER_KEY_INFO_URL;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const fetchImpl = options.fetchImpl ?? fetch;
  return async (apiKey: string) => {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    if (!response.ok) throw httpError(response.status, text, `GET ${url}`);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      throw malformed("response is not valid JSON");
    }
    return parseOpenRouterKeyInfo(json);
  };
}

export type OpenRouterDriftKind = "upstream-free-requests-ahead" | "upstream-limit-inconsistent";

export interface OpenRouterDriftFinding {
  kind: OpenRouterDriftKind;
  detail: string;
  /** 上游自报值。 */
  upstream: number;
  /** 本地账本值（该维度可比时）。 */
  local?: number;
}

export interface OpenRouterReconcileResult {
  keyId: string;
  at: number;
  info: OpenRouterKeyInfo;
  /** 本地账本滑动 24h 内的分发计数（请求数维度的本地侧）。 */
  localDayRequests: number;
  drift: OpenRouterDriftFinding[];
}

export interface OpenRouterKeyReconcilerOptions {
  ledger: KeyQuotaLedger;
  fetchKeyInfo: OpenRouterKeyInfoFetcher;
  now?: () => number;
  /** 每次对账发现漂移时逐条回调（装配层接告警/呈现）；缺省只回结果。 */
  onDrift?: (finding: OpenRouterDriftFinding, result: OpenRouterReconcileResult) => void;
}

/**
 * 对账器：拉一把 key 的 /key 自报，与本地账本比对请求数维度，
 * 产出漂移清单。漂移规则只留能机械成立的两条（不发明检查）：
 *  1. 上游免费层当日 used > 本地滑动 24h 分发总数 → 本地漏记
 *     （进程内账本重启清零、或该 key 被本进程之外使用）。反向
 *     （本地多于上游）不是漂移：本地计数含付费模型请求。
 *  2. limit_remaining < 0 → 上游自报自相矛盾，防御性告警。
 */
export class OpenRouterKeyReconciler {
  private readonly ledger: KeyQuotaLedger;
  private readonly fetchKeyInfo: OpenRouterKeyInfoFetcher;
  private readonly now: () => number;
  private readonly onDrift?: OpenRouterKeyReconcilerOptions["onDrift"];

  constructor(options: OpenRouterKeyReconcilerOptions) {
    this.ledger = options.ledger;
    this.fetchKeyInfo = options.fetchKeyInfo;
    this.now = options.now ?? Date.now;
    this.onDrift = options.onDrift;
  }

  async reconcile(apiKey: string): Promise<OpenRouterReconcileResult> {
    const keyId = keyFingerprint(apiKey);
    const info = await this.fetchKeyInfo(apiKey);
    const localDayRequests = this.ledger.requestsInWindow(keyId, DAY_MS);
    const drift: OpenRouterDriftFinding[] = [];
    const free = info.freeModelDailyRequests;
    if (free && free.used > localDayRequests) {
      drift.push({
        kind: "upstream-free-requests-ahead",
        detail:
          `upstream reports ${free.used} free-model requests today (UTC) but the local ledger ` +
          `recorded only ${localDayRequests} dispatch(es) in the trailing 24h — requests are ` +
          `missing locally (in-memory ledger reset, or the key is used outside this process)`,
        upstream: free.used,
        local: localDayRequests,
      });
    }
    if (info.limitRemaining !== undefined && info.limitRemaining < 0) {
      drift.push({
        kind: "upstream-limit-inconsistent",
        detail: `upstream reports a negative limit_remaining (${info.limitRemaining})`,
        upstream: info.limitRemaining,
      });
    }
    const result: OpenRouterReconcileResult = {
      keyId,
      at: this.now(),
      info,
      localDayRequests,
      drift,
    };
    if (this.onDrift) {
      for (const finding of drift) this.onDrift(finding, result);
    }
    return result;
  }
}

/**
 * 对账轮次鉴权失败闩锁（T-198，装配层 catch 的共用判据）：401＝
 * 凭据被上游拒绝（isAuthError 口径，见 key-ledger 的 MF-10 分工），
 * 冷却再久也不会自愈——首个 401 即闩锁，装配层据此取消周期调度
 * 并只告警一次，不再每周期刷一条注定失败的外呼与错误日志。其余
 * 失败（网络/5xx/解析）是瞬态，不闩锁、下一轮照常。
 */
export class OpenRouterReconcileAuthLatch {
  private readonly trippedKeyIds = new Set<string>();

  /**
   * 观察一把 key 的一次轮次失败；返回 true 仅当这是该 key 的首个
   * 鉴权失败（调用方应为这把 key 告警一次）。逐 key 闩锁：一把死
   * 钥不连坐其他仍可对账的 key。
   */
  observe(keyId: string, error: unknown): boolean {
    if (this.trippedKeyIds.has(keyId) || !isAuthError(error)) return false;
    this.trippedKeyIds.add(keyId);
    return true;
  }

  isTripped(keyId: string): boolean {
    return this.trippedKeyIds.has(keyId);
  }

  /** 给定 key 集合是否已全部闩锁（装配层据此取消整个周期调度）。 */
  allTripped(keyIds: readonly string[]): boolean {
    return keyIds.length > 0 && keyIds.every((keyId) => this.trippedKeyIds.has(keyId));
  }
}
