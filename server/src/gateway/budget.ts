// 限流与预算闸（人/bot/run 三级，与定版硬顶口径共用）：预检＋结算两段。
// 防穿透口径（威胁面 T-2-06）：run 级以「已结算＋在途预留」双计，预检
// 通过即占预留，结算以实际 usage 冲抵，失败释放——并发预检不能叠穿顶。
// fail-closed：归属缺失、超顶、超速率一律拒绝并抛 GatewayDeniedError。
import { AccessError } from "../access/types.js";
import type { BillingAttribution } from "./billing.js";
import { nonNegativeFiniteOrNull } from "../runtime/value-checks.js"; /* D146 */
import { numberIsNaN } from "../runtime/number-is-nan.js"; /* D210 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */

export class GatewayDeniedError extends AccessError {
  constructor(code: string, message: string) {
    super(code, message, { retryable: false });
    this.name = "GatewayDeniedError";
  }
}

export interface BudgetLimits {
  /** 每 run 累计 token 硬顶（已结算＋预留）。 */
  maxTokensPerRun?: number;
  /** 每 bot 在窗口内的 token 顶。 */
  maxTokensPerBotWindow?: number;
  /** 每 user 在窗口内的 token 顶。 */
  maxTokensPerUserWindow?: number;
  /** 每 user 每分钟请求数。 */
  maxRequestsPerMinutePerUser?: number;
  /** 每 bot 每分钟请求数。 */
  maxRequestsPerMinutePerBot?: number;
  /** 窗口长度（毫秒），默认 1 小时。 */
  windowMs?: number;
}

interface TokenEvent {
  time: number;
  tokens: number;
  userId: string;
  botId: string;
  runId: string;
}

export class BudgetGate {
  private readonly limits: Required<BudgetLimits>;
  private readonly now: () => number;
  private runSettled = new Map<string, number>();
  private runReserved = new Map<string, number>();
  private tokenEvents: TokenEvent[] = [];
  private requestTimes = new Map<string, number[]>();

  constructor(limits: BudgetLimits = {}, now: () => number = Date.now) {
    // loop88 fail-closed：NaN 限额原让所有比较为 false＝全放行，
    // windowMs NaN/≤0 让窗口账恒 0；坏配置构造期响亮拒。
    // Infinity 仍表不限；0 为合法硬顶（全拒）。
    const cap = (name: keyof BudgetLimits, value: number | undefined): number => {
      if (value === undefined) return Number.POSITIVE_INFINITY;
      if (typeof value !== "number" || numberIsNaN(value) || value < 0) {
        throw newTypeError(`BudgetGate: ${name} must be a non-negative number`);
      }
      return value;
    };
    const windowMs = limits.windowMs ?? 60 * 60 * 1000;
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw newTypeError("BudgetGate: windowMs must be positive");
    }
    if (typeof now !== "function") throw newTypeError("BudgetGate: now must be a function");
    this.limits = {
      maxTokensPerRun: cap("maxTokensPerRun", limits.maxTokensPerRun),
      maxTokensPerBotWindow: cap("maxTokensPerBotWindow", limits.maxTokensPerBotWindow),
      maxTokensPerUserWindow: cap("maxTokensPerUserWindow", limits.maxTokensPerUserWindow),
      maxRequestsPerMinutePerUser: cap("maxRequestsPerMinutePerUser", limits.maxRequestsPerMinutePerUser),
      maxRequestsPerMinutePerBot: cap("maxRequestsPerMinutePerBot", limits.maxRequestsPerMinutePerBot),
      windowMs,
    };
    this.now = now;
  }

  private windowTokens(filter: (event: TokenEvent) => boolean): number {
    const cutoff = this.now() - this.limits.windowMs;
    let sum = 0;
    // loop88: 过期事件顺手修剪——原先 tokenEvents 只增不减，
    // 每次预检全表扫描，长驻进程内存与延迟线性涨。
    this.tokenEvents = this.tokenEvents.filter((event) => event.time >= cutoff);
    for (const event of this.tokenEvents) {
      if (filter(event)) sum += event.tokens;
    }
    return sum;
  }

  private recentRequests(key: string): number {
    const cutoff = this.now() - 60_000;
    // loop88: 恰 60s 前的请求已出窗（原 >= 多算一秒）；空表删键，
    // requestTimes 不随历史 user/bot 数无限涨。
    const times = (this.requestTimes.get(key) ?? []).filter((t) => t > cutoff);
    if (times.length) this.requestTimes.set(key, times);
    else this.requestTimes.delete(key);
    return times.length;
  }

  /** loop88: 金额归一——有限非负才认；坏值返回 null 由调用方定口径。 */
  private static amount(value: number): number | null {
    return nonNegativeFiniteOrNull(value); /* D146 */
  }

  private static attributionIds(
    attribution: BillingAttribution,
  ): { userId: string; botId: string; runId: string } | null {
    if (!attribution || typeof attribution !== "object") return null;
    const { userId, botId, runId } = attribution;
    if (typeof userId !== "string" || !userId) return null;
    if (typeof botId !== "string" || !botId) return null;
    if (typeof runId !== "string" || !runId) return null;
    return { userId, botId, runId };
  }

  /**
   * 预检并占预留。归属（attribution）只来自入站鉴权映射/内部调用方，
   * 请求体内的归属字段不被信任（T-2-06）。
   */
  preCheck(attribution: BillingAttribution, estimatedTokens: number): void {
    const ids = BudgetGate.attributionIds(attribution);
    if (!ids) {
      throw new GatewayDeniedError(
        "missing-attribution",
        "budget gate: userId/botId/runId are all required (fail-closed)",
      );
    }
    const { userId, botId, runId } = ids;
    // loop88: NaN 预估原让比较全 false 并把预留毒化成 NaN，此后该
    // run 任意金额全放行；负预估等于凭空扩额。一律拒。
    const estimated = BudgetGate.amount(estimatedTokens);
    if (estimated === null) {
      throw new GatewayDeniedError(
        "invalid-estimate",
        "budget gate: estimatedTokens must be a finite non-negative number (fail-closed)",
      );
    }
    estimatedTokens = estimated;
    if (this.recentRequests(`user:${userId}`) >= this.limits.maxRequestsPerMinutePerUser) {
      throw new GatewayDeniedError("rate-denied", `rate limit exceeded for user ${userId}`);
    }
    if (this.recentRequests(`bot:${botId}`) >= this.limits.maxRequestsPerMinutePerBot) {
      throw new GatewayDeniedError("rate-denied", `rate limit exceeded for bot ${botId}`);
    }
    const runTotal = (this.runSettled.get(runId) ?? 0) + (this.runReserved.get(runId) ?? 0);
    if (runTotal + estimatedTokens > this.limits.maxTokensPerRun) {
      throw new GatewayDeniedError(
        "budget-denied",
        `run ${runId} token budget exceeded (${runTotal}+${estimatedTokens} > ${this.limits.maxTokensPerRun})`,
      );
    }
    const botWindow = this.windowTokens((e) => e.botId === botId);
    if (botWindow + estimatedTokens > this.limits.maxTokensPerBotWindow) {
      throw new GatewayDeniedError("budget-denied", `bot ${botId} window budget exceeded`);
    }
    const userWindow = this.windowTokens((e) => e.userId === userId);
    if (userWindow + estimatedTokens > this.limits.maxTokensPerUserWindow) {
      throw new GatewayDeniedError("budget-denied", `user ${userId} window budget exceeded`);
    }
    // 占位：速率计数与 run 预留同时落账，防并发叠穿。
    const stamp = this.now();
    for (const key of [`user:${userId}`, `bot:${botId}`]) {
      const times = this.requestTimes.get(key) ?? [];
      times.push(stamp);
      this.requestTimes.set(key, times);
    }
    this.runReserved.set(runId, (this.runReserved.get(runId) ?? 0) + estimatedTokens);
  }

  /** 结算：预留冲抵，实际 token 入 run 累计与窗口账。
   * loop88: provider usage 坏值（NaN/负数）原把 settled/窗口账毒化
   * 或凭空退款扩额；坏 actual 按预估保守入账（不抛——结算在成功
   * 路径，抛错会把已完成调用打成失败），坏 estimated 按 0 冲抵。 */
  settle(attribution: BillingAttribution, estimatedTokens: number, actualTokens: number): void {
    const ids = BudgetGate.attributionIds(attribution);
    if (!ids) {
      throw new GatewayDeniedError(
        "missing-attribution",
        "budget gate: userId/botId/runId are all required (fail-closed)",
      );
    }
    const { userId, botId, runId } = ids;
    const estimated = BudgetGate.amount(estimatedTokens) ?? 0;
    const actual = BudgetGate.amount(actualTokens) ?? estimated;
    const reserved = this.runReserved.get(runId) ?? 0;
    this.runReserved.set(runId, Math.max(0, reserved - estimated));
    this.runSettled.set(runId, (this.runSettled.get(runId) ?? 0) + actual);
    this.tokenEvents.push({ time: this.now(), tokens: actual, userId, botId, runId });
  }

  /** 失败释放预留（不产生消耗）。
   * loop88: release 在 catch 路径被调，坏入参绝不抛错掩盖原错；
   * 负金额原反向膨胀预留，现按无操作处理。 */
  release(attribution: BillingAttribution, estimatedTokens: number): void {
    const ids = BudgetGate.attributionIds(attribution);
    const estimated = BudgetGate.amount(estimatedTokens);
    if (!ids || estimated === null) return;
    const reserved = this.runReserved.get(ids.runId) ?? 0;
    this.runReserved.set(ids.runId, Math.max(0, reserved - estimated));
  }

  runSettledTokens(runId: string): number {
    return this.runSettled.get(runId) ?? 0;
  }
}
