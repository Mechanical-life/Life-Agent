// 五官·眼：持续看护订阅 eye_watch（五官二期，2026-11-29）。
// 设计正本 senses-eye-mouth-design-2026-11-28 §2.4（预算闸细
// 化）／§五推演 2／Q6 定版缺省：租约 30 分钟、投递最短间隔 5
// 秒、逐订阅投递回合上限 60 回合。
//
// 定性（2026-11-29 主会话裁定，T-152 分类）：eye_watch 是**附
// 加功能不是器官开关**——投递回合会自动烧主模型积分，预算闸
// 防的是成本失控，不是给眼睛上锁。故：功能开关在 bot 档案
// watch.enabled（缺省关、设置面可手翻、机器人经指令＋审批可
// 自翻），开关判定在工具层；本服务只管订阅与预算闸本身，不
// 读档案、不判开关。眼睛本体（eye_look 等）恒开、与本服务无
// 关。
//
// 纪律钉死：
// - 计量点在投递器：每次投递前先查闸（租约/间隔/剩余回合），
//   后投递；不许先投后算。投递成本算订阅发起方（B4 定版）——
//   投递 run 的 actor 即订阅发起会话的 actor，计费链天然归位。
// - 触顶前预警：剩余回合 ≤5 或剩余租约 ≤20%（先到者）时，随
//   下一次投递附预警（warned 只发一次），给模型留续订/收尾的
//   回合；不许静默解绑——租约到期/回合耗尽的解绑必经 expired
//   投递回执达会话（投递失败落事件账 senses/eye 留痕）。
// - 采样续租由订阅驱动：订阅在册期间，本服务在清扫节拍上经
//   VisualBufferService.renewSampling 显式续租（订阅是有主的
//   常设指令）；订阅一解，续租即停，采样按 1.8.33 口径闲置
//   自停——不许重蹈采样自续命的覆辙。
// - 订阅只住内存（＋事件落账）：进程重启即清，与缓冲同命
//   （缓冲本身重启即亡，订阅留着也无帧可投）。
import {
  CHANGE_SCENE_THRESHOLD,
  type VisualBufferService,
  type VisualCallContext,
  type VisualFrame,
} from "./visual-buffer.js";

/** Q6 定版缺省（配置位，装配/构造可调，口径不再讨论）。 */
export const WATCH_LEASE_MS = 30 * 60_000;
export const WATCH_MIN_INTERVAL_SEC = 5;
export const WATCH_MAX_DELIVERIES = 60;
/** 预警线（设计 §2.4 建议值定版）：剩余回合 ≤5 或剩余租约 ≤20%。 */
export const WATCH_WARN_REMAINING = 5;
export const WATCH_WARN_LEASE_FRACTION = 0.2;

export interface WatchBudget {
  delivered: number;
  remaining: number;
  maxDeliveries: number;
  leaseExpiresAt: number;
  leaseRemainingMs: number;
  warned: boolean;
}

export interface WatchSubscription {
  id: string;
  botId: string;
  sessionId: string;
  actor?: { userId?: string; botId?: string };
  sourceId: string;
  minIntervalSec: number;
  changeThreshold: number;
  createdAt: number;
  leaseExpiresAt: number;
  delivered: number;
  lastDeliveredAt?: number;
  warned: boolean;
}

export type WatchDeliveryKind = "frame" | "expired";

export interface WatchDelivery {
  kind: WatchDeliveryKind;
  subscription: WatchSubscription;
  /** kind=frame 时的触发帧；expired 为解绑回执、无帧。 */
  frame?: VisualFrame;
  /** 本次投递附预警（剩余量跌破预警线后的首个投递）。 */
  warning?: string;
  budget: WatchBudget;
  /** kind=expired 的解绑原因。 */
  expiredReason?: "lease" | "budget";
}

export type WatchDeliverFn = (delivery: WatchDelivery) => Promise<void>;

export interface EyeWatchOptions {
  buffers: VisualBufferService;
  deliver: WatchDeliverFn;
  now?: () => number;
  leaseMs?: number;
  maxDeliveries?: number;
  /** 投递/解绑的审计留痕（装配侧落 senses/eye 事件）。 */
  onEvent?: (event: Record<string, unknown>) => void;
}

let watchCounter = 0;

export class EyeWatchService {
  private readonly buffers: VisualBufferService;
  private readonly deliver: WatchDeliverFn;
  private readonly now: () => number;
  private readonly leaseMs: number;
  private readonly maxDeliveries: number;
  private readonly onEvent?: EyeWatchOptions["onEvent"];
  private readonly subs = new Map<string, WatchSubscription>();
  private sweepTimer: ReturnType<typeof setInterval> | undefined;

  constructor(options: EyeWatchOptions) {
    this.buffers = options.buffers;
    this.deliver = options.deliver;
    this.now = options.now ?? (() => Date.now());
    this.leaseMs = options.leaseMs ?? WATCH_LEASE_MS;
    this.maxDeliveries = options.maxDeliveries ?? WATCH_MAX_DELIVERIES;
    this.onEvent = options.onEvent;
  }

  private key(botId: string, sessionId: string, sourceId: string): string {
    return `${botId}::${sessionId}::${sourceId}`;
  }

  budgetOf(sub: WatchSubscription): WatchBudget {
    return {
      delivered: sub.delivered,
      remaining: Math.max(0, this.maxDeliveries - sub.delivered),
      maxDeliveries: this.maxDeliveries,
      leaseExpiresAt: sub.leaseExpiresAt,
      leaseRemainingMs: Math.max(0, sub.leaseExpiresAt - this.now()),
      warned: sub.warned,
    };
  }

  /**
   * 建订阅（同 bot＋会话＋源重复订阅＝续订：换新租约与预算，
   * 旧订阅就地替换）。建订即起该源采样（scan 档省电口径）。
   */
  subscribe(
    ctx: VisualCallContext,
    input: { sourceId: string; minIntervalSec?: number; changeThreshold?: number },
  ): WatchSubscription {
    const minIntervalSec =
      typeof input.minIntervalSec === "number" && Number.isFinite(input.minIntervalSec)
        ? Math.max(WATCH_MIN_INTERVAL_SEC, Math.floor(input.minIntervalSec))
        : WATCH_MIN_INTERVAL_SEC;
    const changeThreshold =
      typeof input.changeThreshold === "number" && Number.isFinite(input.changeThreshold)
        ? Math.min(1, Math.max(0, input.changeThreshold))
        : CHANGE_SCENE_THRESHOLD;
    const at = this.now();
    const sub: WatchSubscription = {
      id: `watch-${++watchCounter}`,
      botId: ctx.botId,
      sessionId: ctx.sessionId,
      ...(ctx.actor ? { actor: ctx.actor } : {}),
      sourceId: input.sourceId,
      minIntervalSec,
      changeThreshold,
      createdAt: at,
      leaseExpiresAt: at + this.leaseMs,
      delivered: 0,
      warned: false,
    };
    this.subs.set(this.key(sub.botId, sub.sessionId, sub.sourceId), sub);
    this.buffers.ensureSampling(ctx, input.sourceId, "scan");
    this.onEvent?.({ action: "watch-subscribed", subscriptionId: sub.id, source: sub.sourceId, minIntervalSec, changeThreshold });
    return sub;
  }

  /** 解订：sourceId 缺省＝该会话全部订阅。回解掉的条数。 */
  unsubscribe(botId: string, sessionId: string, sourceId?: string): number {
    let removed = 0;
    for (const [key, sub] of [...this.subs.entries()]) {
      if (sub.botId !== botId || sub.sessionId !== sessionId) continue;
      if (sourceId && sub.sourceId !== sourceId) continue;
      this.subs.delete(key);
      removed += 1;
      this.onEvent?.({ action: "watch-unsubscribed", subscriptionId: sub.id, source: sub.sourceId });
    }
    return removed;
  }

  /** 某会话（或某 bot 全部）的订阅与预算闸状态（status 面）。 */
  list(botId: string, sessionId?: string): { subscription: WatchSubscription; budget: WatchBudget }[] {
    const out: { subscription: WatchSubscription; budget: WatchBudget }[] = [];
    for (const sub of this.subs.values()) {
      if (sub.botId !== botId) continue;
      if (sessionId && sub.sessionId !== sessionId) continue;
      out.push({ subscription: sub, budget: this.budgetOf(sub) });
    }
    return out;
  }

  /** 器官就绪片段的订阅汇总（逐 run 现查现喂）。 */
  organSummary(botId: string): { active: number; minRemaining: number } {
    let active = 0;
    let minRemaining = this.maxDeliveries;
    for (const sub of this.subs.values()) {
      if (sub.botId !== botId) continue;
      active += 1;
      minRemaining = Math.min(minRemaining, this.maxDeliveries - sub.delivered);
    }
    return { active, minRemaining: active > 0 ? minRemaining : 0 };
  }

  private warningDue(sub: WatchSubscription): boolean {
    if (sub.warned) return false;
    const remaining = this.maxDeliveries - sub.delivered;
    const leaseFraction = (sub.leaseExpiresAt - this.now()) / this.leaseMs;
    return remaining <= WATCH_WARN_REMAINING || leaseFraction <= WATCH_WARN_LEASE_FRACTION;
  }

  private async expire(sub: WatchSubscription, reason: "lease" | "budget"): Promise<void> {
    this.subs.delete(this.key(sub.botId, sub.sessionId, sub.sourceId));
    this.onEvent?.({
      action: "watch-expired",
      subscriptionId: sub.id,
      source: sub.sourceId,
      reason,
      delivered: sub.delivered,
    });
    try {
      await this.deliver({
        kind: "expired",
        subscription: sub,
        budget: this.budgetOf(sub),
        expiredReason: reason,
      });
    } catch (error) {
      // 解绑回执必达是纪律：投递通道失败也要在事件账里留痕，
      // 不许静默解绑无 trace（装配侧 onEvent 已先行落账）。
      this.onEvent?.({
        action: "watch-expire-receipt-failed",
        subscriptionId: sub.id,
        source: sub.sourceId,
        reason,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * 留存帧入口（装配侧接 VisualBufferService.onFrameKept）：
   * 逐订阅先查闸后投递。同步入口、投递异步自走（帧路径不许
   * 被投递 run 阻塞）。
   */
  handleFrameKept(botId: string, sourceId: string, frame: VisualFrame, diff?: number): void {
    for (const sub of [...this.subs.values()]) {
      if (sub.botId !== botId || sub.sourceId !== sourceId) continue;
      void this.consider(sub, frame, diff);
    }
  }

  private async consider(sub: WatchSubscription, frame: VisualFrame, diff?: number): Promise<void> {
    const at = this.now();
    // 闸一：租约。到期先解绑回执、本帧不投。
    if (at >= sub.leaseExpiresAt) {
      await this.expire(sub, "lease");
      return;
    }
    // 闸二：回合数。耗尽先解绑回执、本帧不投。
    if (sub.delivered >= this.maxDeliveries) {
      await this.expire(sub, "budget");
      return;
    }
    // 触发判定：关键帧恒投；普通帧须 diff 达订阅阈值（阈值缺
    // 省＝场景阈值，此时与关键帧等价——见设计 §2.3 投递只投
    // 关键帧）。
    const triggered = frame.keyframe || (diff !== undefined && diff >= sub.changeThreshold);
    if (!triggered) return;
    // 闸三：最短间隔（上一投递起算）。
    if (sub.lastDeliveredAt !== undefined && at - sub.lastDeliveredAt < sub.minIntervalSec * 1000) return;
    // 先计量后投递：计数在投递发起前落，投递失败不退（成本
    // 口径以「发起了一轮」为准，与回合成本的产生点一致）。
    // 预算是 QoS 闸（回合数上限）、不是积分账：失败不退额是
    // 有意的——退额会让坏实例（如未配缺省引擎）被同一订阅
    // 反复重试轰炸；失败本身有 watch-delivery-failed 审计事
    // 件响亮留痕（Fable 复核 2026-11-29 #7 口径钉死）。
    sub.delivered += 1;
    sub.lastDeliveredAt = at;
    let warning: string | undefined;
    if (this.warningDue(sub)) {
      sub.warned = true;
      const budget = this.budgetOf(sub);
      warning =
        `eye_watch budget warning: subscription ${sub.id} is running low — ${budget.remaining} delivery turn(s) left, ` +
        `lease expires in ${Math.ceil(budget.leaseRemainingMs / 1000)}s. Renew with eye_watch subscribe, or wrap up and unsubscribe; ` +
        "when the budget or lease runs out the subscription ends with a final receipt turn (it never dies silently).";
    }
    this.onEvent?.({
      action: "watch-delivered",
      subscriptionId: sub.id,
      source: sub.sourceId,
      delivered: sub.delivered,
      remaining: this.maxDeliveries - sub.delivered,
      ...(warning ? { warning: true } : {}),
    });
    try {
      await this.deliver({
        kind: "frame",
        subscription: sub,
        frame,
        ...(warning ? { warning } : {}),
        budget: this.budgetOf(sub),
      });
    } catch (error) {
      this.onEvent?.({
        action: "watch-delivery-failed",
        subscriptionId: sub.id,
        source: sub.sourceId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  /**
   * 清扫节拍（装配侧 start 后周期跑）：租约到期解绑＋在册订阅
   * 的采样续租。回本轮到期的条数。
   */
  async sweep(): Promise<number> {
    let expired = 0;
    for (const sub of [...this.subs.values()]) {
      if (this.now() >= sub.leaseExpiresAt) {
        await this.expire(sub, "lease");
        expired += 1;
      } else if (sub.delivered >= this.maxDeliveries) {
        await this.expire(sub, "budget");
        expired += 1;
      } else {
        this.buffers.renewSampling(sub.botId, sub.sourceId);
      }
    }
    return expired;
  }

  /** 装配侧生命周期：起清扫定时器（unref，不拖进程退出）。 */
  start(intervalMs = 30_000): void {
    if (this.sweepTimer) return;
    this.sweepTimer = setInterval(() => {
      void this.sweep();
    }, intervalMs);
    this.sweepTimer.unref?.();
  }

  stop(): void {
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.sweepTimer = undefined;
  }
}
