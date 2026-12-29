// key 级额度账本＋冷却轮换（T-84 工作批一；调度口径修正 2026-11-12
// 社区队一手实查后定版）：额度按 project/org/全局计的厂商占多数——
// **key 的数量买不到更多额度**。本账本的定位因此是两件事：
// ① 防撞限：每把 key 四维计数（RPM/RPD/TPM/TPD，按供应商配置声明
//    上限，未声明的维度不记）＋撞限冷却轮换，避免一把已限流的 key
//    被反复递交、把整条链拖死；
// ② per-key 归因（一等输出）：per-key 真正买到的是归因与泄露爆炸
//    半径隔离——每次调用记 key 指纹＋会话/任务标识＋用量，账本可
//    按 key、按任务两维汇总，互不串账（与 G-15 隔离同向）。
// 身份纪律：账本只认 key 指纹（密钥 SHA-256 截断），永不接触、
// 永不保存密钥明文。进程内实现（不落盘）：额度窗口与冷却都是
// 短时状态，进程重启清零可接受；归因的长期账在网关计费账本。
//
// 冷却合并规则（G-13，源 freellmapi #1893 生产现场）：新失败算出的
// 冷却到期时间若早于当前尚未过期的冷却到期时间，**取更晚者**——
// 新失败永远不许缩短一把 key 已经在挨的冷却。
//
// 计数窗审计（批二十 MF-10 审计项；结论：无 LiteLLM 式 TTL 坑）：
// 四维窗口不是「绑在计数器上的 TTL」——计数一律由保留 24h 的分发
// 事件日志按时间戳现算（countSince/tokensSince），窗口与计数同源，
// 不存在「TTL 到期、计数先于窗口清零」或反向的错位。冷却时长
// （≤900s）与事件保留期（24h）完全解耦：冷却到期只改可用性、
// 从不触碰计数。rateLimitStreak 的语义是「无成功介入的连续撞限
// 数」，只由 noteSuccess 清零——这是退避档位而非计数窗，清零点
// 唯一且有意为之。审计钉子用例见 access-key-ledger-auth 测试。

import { AccessError } from "./types.js";
import { sha256Hex16 } from "../runtime/sha256-hex.js"; /* D139 */

/** key 指纹：密钥的 SHA-256 前 16 位十六进制。只用于隔离与归因，永不回推出明文。
 * D139: 本体收口 runtime/sha256-hex sha256Hex16（与
 * access/compat keyFingerprint 同体双副本），原名包装
 * 保留，调用点零改。 */
export function keyFingerprint(apiKey: string): string {
  return sha256Hex16(apiKey);
}

/** 四维上限（按供应商配置声明）：未声明的维度不记、不限。 */
export interface KeyQuotaLimits {
  rpm?: number;
  rpd?: number;
  tpm?: number;
  tpd?: number;
}

export type KeyHealth = "healthy" | "cooldown" | "disabled";

/** 停用来源：manual＝人工停用（泄露隔离等）；auth＝401 自动停用待凭据变更（批二十 MF-10）。 */
export type KeyDisableReason = "manual" | "auth";

export interface KeyLedgerOptions {
  /** 时钟（可注入）；缺省 Date.now。测试以假时钟推进，不真等待。 */
  now?: () => number;
  /** 冷却基数（毫秒）：首次撞限的冷却时长，缺省 30000。 */
  cooldownBaseMs?: number;
  /** 冷却上限（毫秒）：指数退避封顶，缺省 900000（15 分钟）。 */
  cooldownMaxMs?: number;
}

/** 归因上下文：会话/任务标识（任务＝runId 优先，缺省会话，再缺省 unattributed）。 */
export interface KeyAttributionContext {
  sessionId?: string;
  runId?: string;
}

export interface KeyUsageTotals {
  requests: number;
  successes: number;
  rateLimits: number;
  /** 401 鉴权失败次数（批二十 MF-10 计数窗审计列：与 rateLimits 分开记，不混账）。 */
  authFailures: number;
  /** 分发时按估算记的 token（撞限判定与归因估算列）。 */
  estimatedTokens: number;
  /** 成功结算时按厂商回执记的真实 token（归因真源列）。 */
  actualTokens: number;
  firstAt?: number;
  lastAt?: number;
}

export interface KeyTaskUsage extends KeyUsageTotals {
  keyId: string;
  taskId: string;
}

export interface KeySnapshot {
  keyId: string;
  health: KeyHealth;
  /** 已停用时的停用来源（健康/cooldown 时缺席）。 */
  disabledReason?: KeyDisableReason;
  limits: KeyQuotaLimits;
  cooldownUntil?: number;
  /** 当前分钟窗/日窗已用（仅已声明维度有值）。 */
  windowUsed: { rpm?: number; rpd?: number; tpm?: number; tpd?: number };
  totals: KeyUsageTotals;
}

interface KeyState {
  limits: KeyQuotaLimits;
  disabled: boolean;
  disabledReason?: KeyDisableReason | undefined;
  cooldownUntil: number;
  rateLimitStreak: number;
  events: { t: number; tokens: number }[];
  totals: KeyUsageTotals;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * 60_000;

function emptyTotals(): KeyUsageTotals {
  return { requests: 0, successes: 0, rateLimits: 0, authFailures: 0, estimatedTokens: 0, actualTokens: 0 };
}

function taskIdOf(attribution?: KeyAttributionContext): string {
  return attribution?.runId ?? attribution?.sessionId ?? "unattributed";
}

/** 错误是否属额度类（429/限流/配额）：撞这类错才进冷却，普通 4xx 不连坐。 */
export function isQuotaError(error: unknown): boolean {
  if (error instanceof AccessError) {
    if (error.status === 429) return true;
    if (/rate|quota|too[_-]?many/i.test(error.code)) return true;
    return /http 429|rate.?limit|quota|too many requests/i.test(error.message);
  }
  if (error instanceof Error) return /http 429|rate.?limit|quota|too many requests/i.test(error.message);
  return false;
}

/**
 * 错误是否属鉴权失败（401）：凭据本身被上游拒绝（批二十 MF-10）。
 * 与额度类的分工：429 是「这把 key 暂时没额度」→ 冷却后重试；401
 * 是「这把 key 的凭据无效」→ 停用待凭据变更，冷却再久也不会自愈。
 * 判定以 AccessError.status 为准（传输层 httpError 已逐状态入账），
 * 消息模式只作非 AccessError 包装的回落。**400 类不在此列**：普通
 * 4xx 是请求级问题、与凭据无关——不连坐、不冷却、不停用（核销
 * 裁定明文不采 LiteLLM 的 400 计入冷却，本框架维持既有口径）。
 */
export function isAuthError(error: unknown): boolean {
  if (error instanceof AccessError) {
    if (error.status === 401) return true;
    return /http 401|unauthori[sz]ed/i.test(error.message);
  }
  if (error instanceof Error) return /http 401|unauthori[sz]ed/i.test(error.message);
  return false;
}

export class KeyQuotaLedger {
  private readonly now: () => number;
  private readonly cooldownBaseMs: number;
  private readonly cooldownMaxMs: number;
  private readonly keys = new Map<string, KeyState>();
  private readonly taskUsage = new Map<string, KeyTaskUsage>();

  constructor(options: KeyLedgerOptions = {}) {
    this.now = options.now ?? Date.now;
    this.cooldownBaseMs = options.cooldownBaseMs ?? 30_000;
    this.cooldownMaxMs = options.cooldownMaxMs ?? 900_000;
  }

  /** 登记一把 key 的上限（重复登记只更新上限，计数/健康/归因不清零）。 */
  register(keyId: string, limits: KeyQuotaLimits = {}): void {
    const state = this.stateOf(keyId);
    state.limits = { ...limits };
  }

  /** 选下一把可用 key：按给定顺序取第一把四维有余量且不在冷却/停用的；全灭返回 undefined。 */
  pickKey(keyIds: readonly string[], estimatedTokens: number): string | undefined {
    for (const keyId of keyIds) {
      if (this.canServe(keyId, estimatedTokens)) return keyId;
    }
    return undefined;
  }

  /** 该 key 此刻能否接一单（估算 token）：健康态＋每个已声明维度都有余量。 */
  canServe(keyId: string, estimatedTokens: number): boolean {
    const state = this.stateOf(keyId);
    if (state.disabled) return false;
    const at = this.now();
    if (at < state.cooldownUntil) return false;
    const { rpm, rpd, tpm, tpd } = state.limits;
    if (rpm === undefined && rpd === undefined && tpm === undefined && tpd === undefined) {
      return true;
    }
    this.prune(state, at);
    if (rpm !== undefined && this.countSince(state, at - MINUTE_MS) + 1 > rpm) return false;
    if (rpd !== undefined && this.countSince(state, at - DAY_MS) + 1 > rpd) return false;
    if (tpm !== undefined && this.tokensSince(state, at - MINUTE_MS) + estimatedTokens > tpm) return false;
    if (tpd !== undefined && this.tokensSince(state, at - DAY_MS) + estimatedTokens > tpd) return false;
    return true;
  }

  /** 记一次分发：四维窗口计数（估算 token）＋归因。 */
  noteDispatch(keyId: string, estimatedTokens: number, attribution?: KeyAttributionContext): void {
    const state = this.stateOf(keyId);
    const at = this.now();
    state.events.push({ t: at, tokens: estimatedTokens });
    this.prune(state, at);
    this.bump(state.totals, at, (totals) => {
      totals.requests++;
      totals.estimatedTokens += estimatedTokens;
    });
    this.bump(this.taskTotals(keyId, taskIdOf(attribution)), at, (totals) => {
      totals.requests++;
      totals.estimatedTokens += estimatedTokens;
    });
  }

  /** 记一次成功：清撞限连击＋归因记真实用量（厂商回执归一值）。 */
  noteSuccess(keyId: string, actualTokens?: number, attribution?: KeyAttributionContext): void {
    const state = this.stateOf(keyId);
    const at = this.now();
    state.rateLimitStreak = 0;
    this.bump(state.totals, at, (totals) => {
      totals.successes++;
      if (actualTokens !== undefined) totals.actualTokens += actualTokens;
    });
    this.bump(this.taskTotals(keyId, taskIdOf(attribution)), at, (totals) => {
      totals.successes++;
      if (actualTokens !== undefined) totals.actualTokens += actualTokens;
    });
  }

  /**
   * 记一次撞限：进冷却（指数退避：base × 2^(连击-1)，封顶 max）。
   * G-13 合并规则：新到期时间与当前未过期冷却取更晚者——退避只许
   * 延长、不许缩短。返回合并后的冷却到期时刻。
   */
  noteRateLimited(keyId: string, attribution?: KeyAttributionContext): number {
    const state = this.stateOf(keyId);
    const at = this.now();
    state.rateLimitStreak++;
    const backoff = Math.min(
      this.cooldownMaxMs,
      this.cooldownBaseMs * 2 ** (state.rateLimitStreak - 1),
    );
    state.cooldownUntil = Math.max(state.cooldownUntil, at + backoff);
    this.bump(state.totals, at, (totals) => {
      totals.rateLimits++;
    });
    this.bump(this.taskTotals(keyId, taskIdOf(attribution)), at, (totals) => {
      totals.rateLimits++;
    });
    return state.cooldownUntil;
  }

  /**
   * 记一次鉴权失败（401，批二十 MF-10）：把 key 标记停用（来源
   * auth），待凭据变更——账本只认指纹，凭据一换指纹即变、新凭据
   * 是全新条目天然可用；同一凭据恢复有效（如账户侧问题解除）走
   * enable() 人工复活。停用不是冷却：不设到期、不会自动恢复，
   * canServe/pickKey 从此跳过它。失败次数进归因双维（与 rateLimits
   * 分列）。已人工停用的 key 再撞 401 只计数、不改停用来源。
   */
  noteAuthFailure(keyId: string, attribution?: KeyAttributionContext): void {
    const state = this.stateOf(keyId);
    const at = this.now();
    if (!state.disabled) {
      state.disabled = true;
      state.disabledReason = "auth";
    }
    this.bump(state.totals, at, (totals) => {
      totals.authFailures++;
    });
    this.bump(this.taskTotals(keyId, taskIdOf(attribution)), at, (totals) => {
      totals.authFailures++;
    });
  }

  /** 人工停用/启用（如某把 key 已确认泄露：disable 即爆炸半径隔离动作）。 */
  disable(keyId: string): void {
    const state = this.stateOf(keyId);
    state.disabled = true;
    state.disabledReason = "manual";
  }

  enable(keyId: string): void {
    const state = this.stateOf(keyId);
    state.disabled = false;
    state.disabledReason = undefined;
  }

  healthOf(keyId: string): KeyHealth {
    const state = this.stateOf(keyId);
    if (state.disabled) return "disabled";
    if (this.now() < state.cooldownUntil) return "cooldown";
    return "healthy";
  }

  /**
   * 任意滑动窗内的分发计数（对账通道用，批二十 MF-13）：与四维
   * 窗口同一事件日志口径，不受是否声明上限影响。窗长超过保留期
   * （24h）时只数得到保留期内的部分——调用方按此口径解读。
   */
  requestsInWindow(keyId: string, windowMs: number): number {
    const state = this.stateOf(keyId);
    const at = this.now();
    this.prune(state, at);
    return this.countSince(state, at - windowMs);
  }

  /** 归因汇总（按 key）：每把 key 一行，互不串账。 */
  attributionByKey(): (KeyUsageTotals & { keyId: string })[] {
    return [...this.keys.entries()].map(([keyId, state]) => ({ keyId, ...state.totals }));
  }

  /** 归因汇总（按任务）：每（key×任务）一行；给 taskId 时只回该任务的行。 */
  attributionByTask(taskId?: string): KeyTaskUsage[] {
    const all = [...this.taskUsage.values()].map((row) => ({ ...row }));
    return taskId === undefined ? all : all.filter((row) => row.taskId === taskId);
  }

  /** 单 key 快照（观测面）：健康、冷却到期、窗口已用、归因总量。 */
  snapshot(keyId: string): KeySnapshot {
    const state = this.stateOf(keyId);
    const at = this.now();
    this.prune(state, at);
    const { rpm, rpd, tpm, tpd } = state.limits;
    return {
      keyId,
      health: this.healthOf(keyId),
      ...(state.disabled && state.disabledReason ? { disabledReason: state.disabledReason } : {}),
      limits: { ...state.limits },
      ...(at < state.cooldownUntil ? { cooldownUntil: state.cooldownUntil } : {}),
      windowUsed: {
        ...(rpm !== undefined ? { rpm: this.countSince(state, at - MINUTE_MS) } : {}),
        ...(rpd !== undefined ? { rpd: this.countSince(state, at - DAY_MS) } : {}),
        ...(tpm !== undefined ? { tpm: this.tokensSince(state, at - MINUTE_MS) } : {}),
        ...(tpd !== undefined ? { tpd: this.tokensSince(state, at - DAY_MS) } : {}),
      },
      totals: { ...state.totals },
    };
  }

  private stateOf(keyId: string): KeyState {
    let state = this.keys.get(keyId);
    if (!state) {
      state = {
        limits: {},
        disabled: false,
        cooldownUntil: 0,
        rateLimitStreak: 0,
        events: [],
        totals: emptyTotals(),
      };
      this.keys.set(keyId, state);
    }
    return state;
  }

  private taskTotals(keyId: string, taskId: string): KeyTaskUsage {
    const compound = `${keyId}\u0000${taskId}`;
    let row = this.taskUsage.get(compound);
    if (!row) {
      row = { keyId, taskId, ...emptyTotals() };
      this.taskUsage.set(compound, row);
    }
    return row;
  }

  private bump(totals: KeyUsageTotals, at: number, apply: (totals: KeyUsageTotals) => void): void {
    apply(totals);
    if (totals.firstAt === undefined) totals.firstAt = at;
    totals.lastAt = at;
  }

  private prune(state: KeyState, at: number): void {
    const floor = at - DAY_MS;
    let drop = 0;
    while (drop < state.events.length && state.events[drop]!.t <= floor) drop++;
    if (drop > 0) state.events.splice(0, drop);
  }

  private countSince(state: KeyState, since: number): number {
    let count = 0;
    for (const event of state.events) if (event.t > since) count++;
    return count;
  }

  private tokensSince(state: KeyState, since: number): number {
    let sum = 0;
    for (const event of state.events) if (event.t > since) sum += event.tokens;
    return sum;
  }
}
