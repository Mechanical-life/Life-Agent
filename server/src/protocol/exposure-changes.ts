// 暴露清单变更审批（T-84 第二波批二十，W2-20；设计正本
// goals/agent/hidden_files/t84-wave2-batch20-exposure-readcheck-
// design-2026-11-19.md §四，协议 §33）。
//
// 清单是 bot 的可见面边界，变更不许静默落盘：faces PUT profile
// 拦截 exposure 分区变更 → 本服务开 InterruptHub 审批票（伪会话
// "exposure"，kind=approval）→ 进既有待批堆、走既有 resume／
// decide-sequence 通道裁决 → 批准才应用进档案，拒绝／超时即弃
// （fail-closed，pending 期间生效的恒是旧清单）。
//
// 应用走「对账」单一路径，不靠 hub promise 单独落盘：折叠日志
// 的 protocol/interrupt 与 protocol/resume 两账，approved 且档
// 案未反映提议才写入（幂等：进程内已处理票集＋应用前现值比对）。
// 触发点：start()（进程启动，覆盖重启后已批未应用）、hub
// promise 落定回调（实时）、propose 前（清旧账防误判 pending）、
// 待批堆读路径（server 装配层在 visiblePendingStack 前调用）。
// 已知边界：重启后恢复的 detached 票据被裁决只落 resume 账、
// 无 promise 唤醒，应用等下一次触发点——与 hub recovered「原
// 等待者已死」语义一致，不假装实时（设计 §四登记）。

import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { BotProfileStore, ExposureList } from "../runtime/bot-profiles.js";
import { exposureListsEqual } from "../runtime/exposure.js";
import type { InterruptHub } from "./interrupts.js";

/** 清单变更票据落账的伪会话 id（与 "runtime"/"outbox" 同例，进 SYSTEM_SESSION_IDS 过滤）。 */
export const EXPOSURE_LOG_SESSION = "exposure";
/** 变更票据时限：24h。hub 缺省 30 分钟对低频看面板的操作者太短；超时由 hub 自动落定 timeout＝拒绝。 */
export const EXPOSURE_CHANGE_TIMEOUT_MS = 24 * 60 * 60 * 1000;

export interface ExposureChangeProposal {
  interruptId: string;
  botId: string;
  current: ExposureList;
  proposed: ExposureList;
  deadline: number;
}

export class ExposureChangeError extends Error {
  readonly code = "exposure-change-pending";
  readonly interruptId: string;
  constructor(interruptId: string, botId: string) {
    super(`an exposure change for bot "${botId}" is already pending approval (${interruptId})`);
    this.name = "ExposureChangeError";
    this.interruptId = interruptId;
  }
}

interface OpenRecord {
  interruptId: string;
  botId: string;
  proposed: ExposureList;
  deadline: number;
}

const LEAVES = ["tools", "dirs", "sources"] as const;

/** 人话差异描述（审计面，英文，与既有 interrupt summary 同面）：逐叶列新增／移除项，整体夹长。 */
export function exposureChangeSummary(botId: string, current: ExposureList, proposed: ExposureList): string {
  const parts: string[] = [];
  for (const leaf of LEAVES) {
    const cur = new Set(current[leaf] ?? []);
    const next = new Set(proposed[leaf] ?? []);
    const added = [...next].filter((item) => !cur.has(item));
    const removed = [...cur].filter((item) => !next.has(item));
    if (current[leaf] === undefined && proposed[leaf] !== undefined) {
      parts.push(`${leaf}: unrestricted -> [${[...next].join(", ")}]`);
    } else if (current[leaf] !== undefined && proposed[leaf] === undefined) {
      parts.push(`${leaf}: [${[...cur].join(", ")}] -> unrestricted`);
    } else if (added.length > 0 || removed.length > 0) {
      const bits: string[] = [];
      if (added.length > 0) bits.push(`+[${added.join(", ")}]`);
      if (removed.length > 0) bits.push(`-[${removed.join(", ")}]`);
      parts.push(`${leaf}: ${bits.join(" ")}`);
    }
  }
  const summary = `Exposure list change for bot "${botId}": ${parts.length > 0 ? parts.join("; ") : "no effective change"}`;
  return summary.length > 800 ? `${summary.slice(0, 797)}...` : summary;
}

export class ExposureChangeService {
  private readonly log: EventLog;
  private readonly hub: InterruptHub;
  private readonly profiles: BotProfileStore;
  /** 本进程已对账落定的票据 id（幂等辅助；事实源恒是日志＋档案现值）。 */
  private readonly settled = new Set<string>();

  constructor(deps: { log: EventLog; hub: InterruptHub; profiles: BotProfileStore }) {
    this.log = deps.log;
    this.hub = deps.hub;
    this.profiles = deps.profiles;
  }

  /** 启动对账：把上次进程已批未应用的变更补应用（detached 边界见文件头）。 */
  start(): void {
    this.reconcile();
  }

  /**
   * 提议一次清单变更：先对账清旧账，再查同 bot 未落定提议（一
   * bot 一 pending，撞车抛 ExposureChangeError 带在途票 id）。
   * 开票后挂 promise 落定回调触发实时对账。
   */
  propose(botId: string, proposed: ExposureList, actor?: ActorRef): ExposureChangeProposal {
    this.reconcile();
    const pending = this.pendingOf(botId);
    if (pending) throw new ExposureChangeError(pending.interruptId, botId);
    const current = structuredClone(this.profiles.get(botId).exposure ?? {});
    const { id, promise } = this.hub.open({
      sessionId: EXPOSURE_LOG_SESSION,
      kind: "approval",
      timeoutMs: EXPOSURE_CHANGE_TIMEOUT_MS,
      detail: {
        type: "exposure-change",
        botId,
        current,
        proposed: structuredClone(proposed),
        summary: exposureChangeSummary(botId, current, proposed),
      },
      ...(actor ? { actor } : {}),
    });
    promise.then(() => this.reconcile());
    return {
      interruptId: id,
      botId,
      current,
      proposed: structuredClone(proposed),
      deadline: Date.now() + EXPOSURE_CHANGE_TIMEOUT_MS,
    };
  }

  /** 某 bot 当前未落定的提议（纯日志折叠：开了票且无 resume 落定）。 */
  pendingOf(botId: string): ExposureChangeProposal | undefined {
    const opens = this.openRecords();
    const open = opens.get(botId);
    if (!open) return undefined;
    return {
      interruptId: open.interruptId,
      botId,
      current: structuredClone(this.profiles.get(botId).exposure ?? {}),
      proposed: structuredClone(open.proposed),
      deadline: open.deadline,
    };
  }

  /**
   * 对账（幂等，可重入）：已落定票据逐张处理——approve 且档案
   * 现值与提议不等才写入（批准＝最新人工裁决，无条件覆盖
   * exposure 分区；票据 detail 留 base 快照供审计）；非 approve
   * （reject／timeout／edit／作废）一律弃，档案不动。
   */
  reconcile(): { applied: string[]; discarded: string[] } {
    const applied: string[] = [];
    const discarded: string[] = [];
    const decisions = new Map<string, string>();
    for (const event of this.log.queryAudit({
      type: EventTypes.ProtocolResume,
      sessionId: EXPOSURE_LOG_SESSION,
    })) {
      const data = event.data as { interruptId?: unknown; decision?: unknown };
      if (typeof data.interruptId === "string" && typeof data.decision === "string") {
        decisions.set(data.interruptId, data.decision);
      }
    }
    for (const event of this.log.queryAudit({
      type: EventTypes.ProtocolInterrupt,
      sessionId: EXPOSURE_LOG_SESSION,
    })) {
      const data = event.data as {
        interruptId?: unknown;
        detail?: { type?: unknown; botId?: unknown; proposed?: unknown };
      };
      if (typeof data.interruptId !== "string") continue;
      if (data.detail?.type !== "exposure-change" || typeof data.detail.botId !== "string") continue;
      const decision = decisions.get(data.interruptId);
      if (decision === undefined || this.settled.has(data.interruptId)) continue;
      const proposed = (data.detail.proposed ?? {}) as ExposureList;
      if (decision === "approve") {
        const profile = this.profiles.get(data.detail.botId);
        if (!exposureListsEqual(profile.exposure, proposed)) {
          // 整分区替换（不走部分更新语义）：提议里缺省的叶必须
          // 删——三叶全量给出、缺叶传 null 触发 sanitize 删叶，
          // 保证落盘结果与批准的提议逐叶一致，不残留旧叶。
          this.profiles.update(data.detail.botId, {
            exposure: {
              tools: proposed.tools ?? null,
              dirs: proposed.dirs ?? null,
              sources: proposed.sources ?? null,
            },
          });
        }
        applied.push(data.interruptId);
      } else {
        discarded.push(data.interruptId);
      }
      this.settled.add(data.interruptId);
    }
    return { applied, discarded };
  }

  /** 未落定开票折叠（botId → 开票记录；同 bot 多张只取最新——一 pending 纪律下恒至多一张）。 */
  private openRecords(): Map<string, OpenRecord> {
    const resolved = new Set<string>();
    for (const event of this.log.queryAudit({
      type: EventTypes.ProtocolResume,
      sessionId: EXPOSURE_LOG_SESSION,
    })) {
      const data = event.data as { interruptId?: unknown };
      if (typeof data.interruptId === "string") resolved.add(data.interruptId);
    }
    const opens = new Map<string, OpenRecord>();
    for (const event of this.log.queryAudit({
      type: EventTypes.ProtocolInterrupt,
      sessionId: EXPOSURE_LOG_SESSION,
    })) {
      const data = event.data as {
        interruptId?: unknown;
        deadline?: unknown;
        detail?: { type?: unknown; botId?: unknown; proposed?: unknown };
      };
      if (typeof data.interruptId !== "string" || resolved.has(data.interruptId)) continue;
      if (data.detail?.type !== "exposure-change" || typeof data.detail.botId !== "string") continue;
      opens.set(data.detail.botId, {
        interruptId: data.interruptId,
        botId: data.detail.botId,
        proposed: (data.detail.proposed ?? {}) as ExposureList,
        deadline: typeof data.deadline === "number" ? data.deadline : 0,
      });
    }
    return opens;
  }
}
