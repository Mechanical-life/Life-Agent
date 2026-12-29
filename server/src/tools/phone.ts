// 手机之手工具面（身体 B5）：模型侧入口只有 phone_act 一件——
// 把一个手机动作（点按/按文本点按/滑动/输入/按键）经既有治理
// 面送到主人已配对的手机上执行，并把执行回执（及可选的动作
// 后断言裁决）带回。治理口径（与桌面 B3 同构）：
//   · riskClass=write＋approvalClass=parked——管线逐次开
//     approval 票（InterruptHub），Web/桌面/手机（B4 审批桥）
//     任一面可裁；不存在免审路径（fail-closed）。
//   · 执行本体在手机伴随端（Android 无障碍），框架不实现任
//     何平台操控代码；投递/租约/断言在 PhoneActions 桥。
//   · FLAG_SECURE 安全屏：桥落 blocked-secure-surface 终态，
//     本工具如实回执「安全屏禁操作」，不许粉饰为失败重试。
//   · 断言裁决落 action/verify 事件（surface=phone）挂统一轨
//     迹带；证据只带指纹不带屏幕原文（B3 证据脱敏纪律）。
// 装配：注册点须同时持有 PhoneActions 桥与名册设备枚举；未装
// 配此工具的形态里模型无手机手——如实缺席，不留假工具。

import { EventTypes, type ActorRef } from "../kernel/events.js";
import type { EventLog } from "../kernel/event-log.js";
import {
  PhoneActions,
  phoneActionSummary,
  type PhoneExpect,
} from "../runtime/phone-actions.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, type ToolCallContext } from "./types.js";

/** phone_act 等待投递＋执行的缺省上限（ms）：到点桥取消动作。 */
export const PHONE_ACT_WAIT_MS = 120_000;

export interface PhoneToolDeps {
  log: EventLog;
  /** 手机操作桥（投递/租约/断言的状态机）。 */
  actions: PhoneActions;
  /**
   * 某租户名下已配对且未吊销的设备 id 枚举（名册折叠，装配
   * 侧按 owner 过滤）。租户隔离：调用方只能看见/操作自己名
   * 下的设备，他人设备与不存在同形。
   */
  pairedDeviceIds: (ownerUserId: string) => string[];
  /** 等待上限覆盖（测试用）；缺省 PHONE_ACT_WAIT_MS。 */
  waitMs?: number;
}

function expectSummary(expect: PhoneExpect): string {
  const parts: string[] = [];
  if (expect.app) parts.push(`app=${expect.app}`);
  if (expect.textPresent) parts.push(`textPresent(len=${[...expect.textPresent].length})`);
  return parts.join(" ");
}

export function registerPhoneTools(registry: ToolRegistry, deps: PhoneToolDeps): void {
  registry.register(
    {
      name: "phone_act",
      description:
        "Perform ONE action on the owner's paired phone (tap by 0-1000 normalized coordinates, tap an element by its visible text, swipe, type into the focused field, or press a system key). Every call is approved individually by the owner first (approval card, resolvable on web/desktop/phone). The phone executes via its accessibility companion and reports back; pass expectText/expectApp to have the post-action state asserted (act→observe) — a verify FAIL means the phone is not in the expected state, do not assume success. Actions on FLAG_SECURE screens (banking/payment apps) are refused by design and reported as blocked-secure-surface. Typing goes to whatever field is focused — tap the field first in a separate call.",
      parameters: {
        type: "object",
        properties: {
          kind: { type: "string", enum: ["tap", "tapText", "swipe", "type", "key"] },
          x: { type: "number", description: "tap: x in 0-1000 normalized coordinates" },
          y: { type: "number", description: "tap: y in 0-1000 normalized coordinates" },
          text: { type: "string", description: "tapText: visible element text to tap; type: text to input" },
          fromX: { type: "number" },
          fromY: { type: "number" },
          toX: { type: "number" },
          toY: { type: "number" },
          durationMs: { type: "number", description: "swipe duration" },
          key: { type: "string", enum: ["back", "home", "enter", "recent", "notifications"] },
          deviceId: { type: "string", description: "Target device; required when more than one phone is paired" },
          summary: { type: "string", description: "One-line human summary of what this action does (shown on the approval card)" },
          expectText: { type: "string", description: "After the action, some visible text must contain this" },
          expectApp: { type: "string", description: "After the action, this app must be in the foreground" },
        },
        required: ["kind"],
      },
      source: "builtin",
      riskClass: "write",
      approvalClass: "parked",
      // Safety loop: per-call approval, never promoted to standing/task grants.
      neverPromote: ["production"],
      effectOf: () => ({ kind: "external-write", target: "phone", irreversible: false }),
    },
    async (args, ctx: ToolCallContext) => {
      const ownerUserId = ctx.actor?.userId?.trim();
      if (!ownerUserId) {
        throw new ToolError(
          "phone-actor-unknown",
          "phone_act requires an identified account; this chat has no actor identity, so no paired phone can be reached",
        );
      }
      const paired = deps.pairedDeviceIds(ownerUserId);
      if (typeof args.deviceId === "string" && args.deviceId && !paired.includes(args.deviceId)) {
        throw new ToolError(
          "phone-device-unknown",
          `device ${args.deviceId} is not a paired, non-revoked device of this account`,
        );
      }
      if (paired.length === 0) {
        throw new ToolError(
          "phone-not-paired",
          "no phone is paired with this runtime — pair a phone first (device pairing), then retry",
        );
      }
      let deviceId: string;
      if (typeof args.deviceId === "string" && args.deviceId) {
        if (!paired.includes(args.deviceId)) {
          throw new ToolError(
            "phone-device-unknown",
            `device ${args.deviceId} is not a paired, non-revoked device of this account`,
          );
        }
        deviceId = args.deviceId;
      } else if (paired.length === 1) {
        deviceId = paired[0]!;
      } else {
        throw new ToolError(
          "phone-device-ambiguous",
          `${paired.length} phones are paired; specify deviceId — actions are never broadcast to multiple phones`,
        );
      }
      const spec: Record<string, unknown> = { kind: args.kind };
      for (const field of ["x", "y", "text", "fromX", "fromY", "toX", "toY", "durationMs", "key"] as const) {
        if (args[field] !== undefined) spec[field] = args[field];
      }
      const expect: PhoneExpect = {
        ...(typeof args.expectText === "string" && args.expectText ? { textPresent: args.expectText } : {}),
        ...(typeof args.expectApp === "string" && args.expectApp ? { app: args.expectApp } : {}),
      };
      const hasExpect = Object.keys(expect).length > 0;
      let record;
      try {
        record = deps.actions.enqueue({
          sessionId: ctx.sessionId,
          ownerUserId,
          spec,
          summary:
            typeof args.summary === "string" && args.summary
              ? args.summary
              : `phone action ${String(args.kind)}`,
          deviceId,
          ...(hasExpect ? { expect } : {}),
        });
      } catch (cause) {
        throw new ToolError(
          "phone-action-invalid",
          cause instanceof Error ? cause.message : String(cause),
        );
      }
      const final = await deps.actions.awaitResult(record.id, deps.waitMs ?? PHONE_ACT_WAIT_MS);
      // 断言裁决入统一轨迹带（surface=phone；证据桥内已脱敏）。
      if (final.verify) {
        deps.log.append(
          ctx.sessionId,
          EventTypes.ActionVerify,
          {
            surface: "phone",
            expect: expectSummary(expect),
            passed: final.verify.passed,
            evidence: final.verify.evidence,
          },
          ctx.actor as ActorRef | undefined,
        );
      }
      const head = `phone_act ${phoneActionSummary(final.spec)} on ${deviceId}`;
      switch (final.status) {
        case "done":
          return {
            text: final.verify
              ? `${head}: DONE, verify PASS — ${final.verify.evidence}`
              : `${head}: DONE (executed; no post-action expectation was given, so success is the companion's report, not a verified state)`,
          };
        case "verify-failed":
          return {
            text: `${head}: executed but verify FAIL — ${final.verify?.evidence ?? "post-action state does not match the expectation"}. Do not assume the action landed; observe the phone screen and recover.`,
          };
        case "blocked-secure-surface":
          return {
            text: `${head}: BLOCKED — the phone's foreground surface is a FLAG_SECURE secure screen (e.g. banking/payment). Actions there are refused by design and were NOT executed; this cannot be retried around. Tell the owner and let them handle that screen themselves.`,
          };
        case "failed":
          return {
            text: `${head}: FAILED (${final.resultCode ?? "execution-failed"})${final.resultNote ? ` — ${final.resultNote}` : ""}`,
          };
        case "execution-timeout":
          return {
            text: `${head}: the phone claimed the action but did not report back within the execution lease; the outcome is unknown — observe before retrying, the action may or may not have landed.`,
          };
        case "cancelled":
          if (final.resultCode === "wait-timeout" && final.claimedBy) {
            return {
              text: `${head}: CANCELLED (wait-timeout) — the phone HAD already picked this action up when the wait expired, so it may or may not have executed it; the outcome is unknown. Observe the phone before retrying or assuming it did not happen. A late report from the phone will be rejected (already-finished); the terminal state stands.`,
            };
          }
          return {
            text: `${head}: CANCELLED (${final.resultCode ?? "cancelled"}) — the action was not executed${final.resultCode === "wait-timeout" ? " (the phone did not pick it up in time)" : ""}${final.resultCode === "device-revoked" ? " (the device was revoked)" : ""}.`,
          };
        default:
          return { text: `${head}: status=${final.status}` };
      }
    },
  );
}
