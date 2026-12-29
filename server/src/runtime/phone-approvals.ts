// 手机审批桥（身体 B4，M2）：把 InterruptHub 的待批面以「配对
// 手机可消费」的形状接到设备通道——不建第二套审批：列表读的
// 是 hub 的活状态、裁决走 hub.resume（种类相容校验/落账/到点
// 自解全在 hub），本桥只做三件事：
// ① 视图消毒：只透出 kind/tool/source/summary/argsDigest 与时
//    间字段。summary 是审批卡呈现给人的摘要原文（consent
//    binding 的对象——人批的是这段话）；raw args 不透出（可含
//    敏感入参，手机卡不需要、也不该经此面扩散）。
// ② revision 计数：订阅事件日志的 protocol/interrupt 与
//    protocol/resume 追加，每变一次 revision++，供通道长轮询
//    （watch）做「有变化才回」的游标。计数只在内存里，进程重
//    启归零——watch 客户端以「revision 变了或列表内容变了」
//    为准，不把 revision 当持久序号用。
// ③ 裁决错误码映射：hub 的 InterruptError 原样带 code 抛出，
//    通道层据此回 409/400，不靠文案匹配（与 PairingError 同款）。
// approver 口径：裁决落账的 approver 恒为 `device:<deviceId>`
// （通道认证出的配对设备 id），审计据此把手机裁决与桌面/Web
// 面裁决分开；请求体自报的 approver 一律不采信。

import { EventTypes, type SessionEvent } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import { InterruptError, type InterruptHub } from "../protocol/interrupts.js";
import type { InterruptKind, InterruptResolution, ResumeDecision } from "../protocol/events.js";
import { PhoneRevision } from "./phone-revision.js";
import { cleanPhoneText as cleanField } from "./phone-clean-text.js";

/** 手机审批卡视图：字段集钉死如上，新增字段须先过消毒评审。 */
export interface PhoneApprovalView {
  id: string;
  sessionId: string;
  kind: InterruptKind;
  openedAt: number;
  deadline: number;
  /** 重启恢复条目（裁决只作记录、无 run 可续——hub 口径原样透出）。 */
  recovered?: boolean;
  tool?: string;
  source?: string;
  /** 审批卡呈现给人的摘要原文（截断 500 字，防手机卡被长摘要刷爆）。 */
  summary?: string;
  argsDigest?: string;
}

export const PHONE_SUMMARY_MAX_CHARS = 500;

export interface PhoneResolveInput {
  interruptId: string;
  decision: ResumeDecision;
  reason?: string;
  /** decision=select 专用（choice 种类）；透传 hub 的相容校验。 */
  choiceId?: string;
  /** 通道认证出的配对设备 id（非请求自报）。 */
  approverDeviceId: string;
}

export interface PhoneResolveResult {
  interruptId: string;
  /** hub 落定后的裁决原值（人工裁决恒为提交的 decision，此处照 hub 返回类型透传）。 */
  decision: InterruptResolution["decision"];
  resolvedAt: number;
}

/** 通道层消费的桥面（结构化接口，通道不直接依赖 hub 实现）。 */
export interface PhoneApprovalBridge {
  /** 当前 revision（watch 游标）；只增，进程内有效。 */
  revision(): number;
  /** 指定已认证设备所属租户的未决项手机视图（打开序）；无归属一律 fail-closed。 */
  listPending(deviceId: string): PhoneApprovalView[];
  /**
   * 经手机裁决一票：转 hub.resume 落定。失败抛 InterruptError
   * （code: unknown-interrupt＝无归属/跨租户/不存在/已落定同形
   * 404 且无 resume 副作用，invalid-resolution＝裁决与种类不
   * 相容）——首写者胜由 hub 的 settle 原子性保证。
   */
  resolve(input: PhoneResolveInput): PhoneResolveResult;
  /** 待批面变化订阅（open/resume 各触发一次）；返回退订函数。 */
  subscribe(listener: () => void): () => void;
}

export interface PhoneApprovalsOptions {
  /** 已认证设备 -> 当前归属租户（actor.userId，如 bw:<uid>）；缺失/吊销回 undefined。 */
  deviceOwnerUserId?: (deviceId: string) => string | undefined;
}

export class PhoneApprovals implements PhoneApprovalBridge {
  private readonly hub: InterruptHub;
  private readonly deviceOwnerUserId: PhoneApprovalsOptions["deviceOwnerUserId"];
  private readonly revisions = new PhoneRevision();
  private readonly unsubscribeLog: () => void;

  constructor(hub: InterruptHub, log: EventLog, options: PhoneApprovalsOptions = {}) {
    this.hub = hub;
    this.deviceOwnerUserId = options.deviceOwnerUserId;
    this.unsubscribeLog = log.subscribe((event: SessionEvent) => {
      if (event.type === EventTypes.ProtocolInterrupt || event.type === EventTypes.ProtocolResume) {
        this.revisions.bump();
      }
    });
  }

  revision(): number {
    return this.revisions.revision();
  }

  private ownerForDevice(deviceId: string): string | undefined {
    const owner = this.deviceOwnerUserId?.(deviceId);
    return typeof owner === "string" && owner.trim() ? owner.trim() : undefined;
  }

  listPending(deviceId: string): PhoneApprovalView[] {
    const owner = this.ownerForDevice(deviceId);
    if (!owner) return [];
    return this.hub.pendingDetails()
      .filter((pending) => pending.actor?.userId === owner)
      .map((pending) => {
      const detail = pending.detail ?? {};
      const tool = cleanField(detail.tool, 128);
      const source = cleanField(detail.source, 128);
      const summary = cleanField(detail.summary, PHONE_SUMMARY_MAX_CHARS);
      const argsDigest = cleanField(detail.argsDigest, 256);
      return {
        id: pending.id,
        sessionId: pending.sessionId,
        kind: pending.kind,
        openedAt: pending.openedAt,
        deadline: pending.deadline,
        ...(pending.recovered ? { recovered: true } : {}),
        ...(tool ? { tool } : {}),
        ...(source ? { source } : {}),
        ...(summary ? { summary } : {}),
        ...(argsDigest ? { argsDigest } : {}),
        };
      });
  }

  resolve(input: PhoneResolveInput): PhoneResolveResult {
    const owner = this.ownerForDevice(input.approverDeviceId);
    const pending = owner
      ? this.hub.pendingDetails().find((item) => item.id === input.interruptId)
      : undefined;
    if (!pending || pending.actor?.userId !== owner) {
      // 同形 404（2026-12-16 P0）：无归属设备、跨租户、无 actor、
      // 不存在、已落定五种情况回完全相同的 code+文案，且绝不调用
      // hub.resume——旧写法无归属时 pending=undefined 不抛错、直达
      // resume 可裁决任意票，跨租户 404 vs 不存在 409 又构成存在性
      // oracle。代价：本租户迟到裁决也回 404 不再 409（同形优先）。
      throw new InterruptError("unknown-interrupt", `interrupt "${input.interruptId}" is not pending (unknown or already resolved)`);
    }
    const resolution = this.hub.resume(input.interruptId, {
      decision: input.decision,
      approver: `device:${input.approverDeviceId}`,
      ...(input.reason !== undefined ? { reason: input.reason } : {}),
      ...(input.choiceId !== undefined ? { choiceId: input.choiceId } : {}),
    });
    return {
      interruptId: input.interruptId,
      decision: resolution.decision,
      resolvedAt: resolution.resolvedAt,
    };
  }

  subscribe(listener: () => void): () => void {
    return this.revisions.subscribe(listener);
  }

  /** 退订日志订阅（装配关闭时调用；桥此后不再涨 revision）。 */
  dispose(): void {
    this.revisions.dispose(this.unsubscribeLog); /* D150 */
  }
}

export { InterruptError };
export { RESUME_DECISIONS, type ResumeDecision } from "../protocol/events.js";
