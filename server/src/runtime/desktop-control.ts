// 桌面控制权（身体 B3）：per-bot 单控制者，与浏览器接管
// （browser/manager 的 requestControl）同语义平移——
//   · 控制权缺省归 bot；用户经 faces 通道接管（同步翻转＋开
//     takeover 中断），交还经既有 resume 通道（decision=confirm
//     ＋userSummary）完成，超时自动交还；
//   · 接管期间 bot 的桌面 act 类动作经 assertBotControl 响亮拒
//     绝（observe 类不受影响：看不算动）；
//   · 无中断通道（hub 未挂）时接管不可用、fail-closed——与浏
//     览器 hub-unavailable 同纪律，不许无声假接管。
// 控制权是进程内状态（桌面本就在本机运行时形态才有意义）；
// 转移全程落 desktop/control 事件审计。

import type { EventLog } from "../kernel/event-log.js";
import { EventTypes, type ActorRef } from "../kernel/events.js";
import type { InterruptHub } from "../protocol/interrupts.js";
import type { InterruptResolution } from "../protocol/events.js";

/** 与浏览器 TAKEOVER_RESUME_SCHEMA 同值：交还走同一 resume 形状。 */
export const DESKTOP_TAKEOVER_RESUME_SCHEMA = 1;

export type DesktopControlOwner = "bot" | "user";

export class DesktopControlError extends Error {
  readonly code: "forbidden" | "already-controlled" | "hub-unavailable" | "desktop-held";
  constructor(
    code: "forbidden" | "already-controlled" | "hub-unavailable" | "desktop-held",
    message: string,
  ) {
    super(message);
    this.name = "DesktopControlError";
    this.code = code;
  }
}

export interface DesktopControlOptions {
  log: EventLog;
  /** 接管最长时长（超时自动交还）；缺省 600s 与浏览器同值。 */
  takeoverTimeoutMs?: number;
  /**
   * 接管授权判定（装配层可选注入，如「只有 bot 主人可接管」）；
   * 未注入时只要求请求带 userId。返回 false＝forbidden。
   */
  authorize?: (botId: string, userId: string) => boolean;
}

interface HeldState {
  by: string;
  sessionId: string;
  interruptId: string;
  actor?: ActorRef;
}

export class DesktopControl {
  private readonly log: EventLog;
  private readonly takeoverTimeoutMs: number;
  private readonly authorize?: (botId: string, userId: string) => boolean;
  private hub: InterruptHub | undefined;
  private readonly held = new Map<string, HeldState>();

  constructor(options: DesktopControlOptions) {
    this.log = options.log;
    this.takeoverTimeoutMs = options.takeoverTimeoutMs ?? 600_000;
    if (options.authorize) this.authorize = options.authorize;
  }

  /** 中断通道晚绑定（与 browser manager 的 attachHub 同例）。 */
  attachHub(hub: InterruptHub): void {
    this.hub = hub;
  }

  controlOwner(botId: string): DesktopControlOwner {
    return this.held.has(botId) ? "user" : "bot";
  }

  isHeldByUser(botId: string): boolean {
    return this.held.has(botId);
  }

  heldBy(botId: string): string | undefined {
    return this.held.get(botId)?.by;
  }

  /**
   * bot 动作闸：用户持有控制权时响亮拒绝。由装配层在桌面 act
   * 类工具执行前调用（MCP gateToolCall 钩子）；observe 类不经
   * 此闸——接管是「人来动手」，不是「人不许 bot 看」。
   */
  assertBotControl(botId: string): void {
    const held = this.held.get(botId);
    if (held) {
      throw new DesktopControlError(
        "desktop-held",
        `the desktop is currently controlled by the user (${held.by}); bot desktop actions are blocked until control is handed back`,
      );
    }
  }

  /**
   * 用户接管：同步裁决（校验＋翻转同 tick 完成）。返回中断 id；
   * 交还经该中断的 resume 完成（finishTakeover 翻回并落账）。
   */
  requestControl(input: {
    botId: string;
    sessionId: string;
    userId: string;
    actor?: ActorRef;
  }): { interruptId: string } {
    const { botId, sessionId, userId } = input;
    if (this.authorize && !this.authorize(botId, userId)) {
      throw new DesktopControlError("forbidden", "only the bot owner can take control of this desktop");
    }
    if (!this.hub) {
      throw new DesktopControlError(
        "hub-unavailable",
        "no interrupt channel attached; desktop takeover is unavailable (fail-closed)",
      );
    }
    if (this.held.has(botId)) {
      throw new DesktopControlError("already-controlled", "the user already holds control of this desktop");
    }
    const { id, promise } = this.hub.open({
      sessionId,
      kind: "takeover",
      detail: {
        surface: "desktop",
        botId,
        schema: DESKTOP_TAKEOVER_RESUME_SCHEMA,
        from: "bot",
        to: "user",
      },
      timeoutMs: this.takeoverTimeoutMs,
      ...(input.actor ? { actor: input.actor } : {}),
    });
    this.held.set(botId, {
      by: userId,
      sessionId,
      interruptId: id,
      ...(input.actor ? { actor: input.actor } : {}),
    });
    this.log.append(
      sessionId,
      EventTypes.DesktopControl,
      { botId, from: "bot", to: "user", by: userId, interruptId: id },
      input.actor,
    );
    void promise.then((resolution) => this.finishTakeover(botId, resolution));
    return { interruptId: id };
  }

  private finishTakeover(botId: string, resolution: InterruptResolution): void {
    const held = this.held.get(botId);
    if (!held) return;
    this.held.delete(botId);
    const summary =
      resolution.userSummary ??
      (resolution.decision === "timeout" ? "接管超时，自动交还" : "用户已交还控制（未附摘要）");
    this.log.append(
      held.sessionId,
      EventTypes.DesktopControl,
      { botId, from: "user", to: "bot", by: held.by, summary },
      held.actor,
    );
  }
}
