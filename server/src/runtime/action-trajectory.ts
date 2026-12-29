// 统一轨迹带（身体 B3，P-肢26）：浏览器与桌面两面的「动作」
// 在同一格式里可回放、可对账。纪律与 runtime/trajectory.ts
// 一致：轨迹不是第二事实源——本层只是把会话事件日志（工具
// 调用元数据＋桌面动作摘要＋验证裁决＋控制权转移）投影成统
// 一形状，事实仍以事件日志为准。
//
// 条目来源：
//   · tool/invoke ＋ tool/result（按 callId 配对）：browser_*
//     与 mcp.agent-desktop.* 两面的动作基条（状态/耗时）；
//   · desktop/action（MCP 落定钩子写的安全摘要）：给桌面条目
//     补 target/argsSummary（永不含输入正文）；
//   · action/verify（执行验证器裁决）：挂到同面最近一条未挂
//     验的动作条目；无可挂时自成一条 verify 条目；
//   · browser/control ＋ desktop/control：控制权转移条目。
//   · phone/action（身体 B5，手机操作桥生命周期事件，按
//     actionId 配对）：给 phone_act 条目补 argsSummary 与终态。

import type { SessionEvent } from "../kernel/events.js";
import { fingerprintText, maskSecretShapes } from "../kernel/redact.js";
import { AGENT_DESKTOP_SERVER_ID } from "../tools/mcp-presets.js";

/**
 * 投影期脱敏（身体 B3 后 Fable P2-3，追溯口径）：轨迹是投影、
 * 不是事实源——在本层收口意味着历史事件也一并受益，不必回
 * 改日志。两条：
 *  · 接管交还摘要（control.summary / userSummary）是用户自由
 *    文本（接管期间做了什么由用户自述，可能含其在桌面/页面里
 *    处理过的敏感内容）——投影只留元数据指纹，永不带正文；
 *  · 验证证据/期望（verify evidence/expect）新事件已在产生点
 *    脱敏（1.8.37 P1-2），但 1.8.37 之前的历史事件仍带屏幕原
 *    文——投影期再过一遍密钥形状表，把形状命中的段打码。
 */
function projectControlSummary(data: Record<string, unknown>): string | undefined {
  const raw =
    typeof data.summary === "string"
      ? data.summary
      : typeof data.userSummary === "string"
        ? data.userSummary
        : undefined;
  return raw === undefined ? undefined : `summary(${fingerprintText(raw)})`;
}

export type ActionSurface = "browser" | "desktop" | "phone";

export interface ActionTrajectoryEntry {
  /** 事件日志 seq（invoke 事件；verify/control 条目为其自身事件 seq）。 */
  seq: number;
  at: number;
  kind: "action" | "verify" | "control";
  surface: ActionSurface;
  /** 完整工具名（control 条目为事件类型名）。 */
  tool: string;
  /** 短动作名（去掉 mcp.<server>. 前缀；浏览器为工具名本身）。 */
  action: string;
  status?: string;
  errorCode?: string;
  durationMs?: number;
  /** 安全目标摘要（桌面：ref/app/窗口；浏览器缺省无）。 */
  target?: string;
  /** 安全参数摘要（桌面落定钩子产出，永不含输入正文）。 */
  argsSummary?: string;
  /** 执行验证裁决（验证器挂靠）。 */
  verify?: { passed: boolean; evidence: string; at: number };
  /** verify 自成条目时：断言摘要与证据。 */
  expect?: string;
  passed?: boolean;
  evidence?: string;
  /** control 条目：转移方向与操作者。 */
  control?: { from: string; to: string; by?: string; summary?: string };
}

const DESKTOP_PREFIX = `mcp.${AGENT_DESKTOP_SERVER_ID}.`;

export function actionSurfaceOfTool(tool: string): ActionSurface | undefined {
  if (tool.startsWith("browser_")) return "browser";
  if (tool.startsWith(DESKTOP_PREFIX)) return "desktop";
  if (tool === "phone_act") return "phone";
  return undefined;
}

function shortAction(tool: string, surface: ActionSurface): string {
  return surface === "desktop" ? tool.slice(DESKTOP_PREFIX.length) : tool;
}

interface PendingAction {
  entry: ActionTrajectoryEntry;
  callId: string;
  enriched: boolean;
  /** 面内终态已由面事件落定（如 phone/action 的 result 段）：tool/result 的粗粒度状态不再覆写（B5）。 */
  statusFromSurface?: boolean;
}

/** 纯投影：事件（须按 seq 升序）→ 统一轨迹条目（同序）。 */
export function projectActionTrajectory(events: readonly SessionEvent[]): ActionTrajectoryEntry[] {
  const entries: ActionTrajectoryEntry[] = [];
  const byCallId = new Map<string, PendingAction>();
  const byActionId = new Map<string, PendingAction>();
  const actions: PendingAction[] = [];

  for (const event of events) {
    const data = (event.data ?? {}) as Record<string, unknown>;
    if (event.type === "tool/invoke") {
      const tool = typeof data.tool === "string" ? data.tool : "";
      const surface = actionSurfaceOfTool(tool);
      if (!surface || typeof data.callId !== "string") continue;
      const entry: ActionTrajectoryEntry = {
        seq: event.seq,
        at: event.time,
        kind: "action",
        surface,
        tool,
        action: shortAction(tool, surface),
        status: "invoked",
      };
      const pending: PendingAction = { entry, callId: data.callId, enriched: false };
      byCallId.set(data.callId, pending);
      actions.push(pending);
      entries.push(entry);
      continue;
    }
    if (event.type === "tool/result") {
      const pending = typeof data.callId === "string" ? byCallId.get(data.callId) : undefined;
      if (!pending) continue;
      // 面内终态（如手机动作的 done/blocked-secure-surface）比工
      // 具层粗粒度状态（ok/error）信息量大：面事件已落定时不覆写。
      if (typeof data.status === "string" && !pending.statusFromSurface) pending.entry.status = data.status;
      if (typeof data.code === "string") pending.entry.errorCode = data.code;
      if (typeof data.durationMs === "number") pending.entry.durationMs = data.durationMs;
      continue;
    }
    if (event.type === "desktop/action") {
      // batch 子命令审计条（batch:true）只作审计留痕，不作富化
      // 匹配——子命令名与真实单步调用同名时按名挂靠会串话。
      if (data.batch === true) continue;
      const tool = typeof data.tool === "string" ? `${DESKTOP_PREFIX}${data.tool}` : "";
      // 挂到同工具最近一条未富化动作条目（落定钩子与管线入账
      // 同步发生，顺序上紧随其 invoke/result）。
      for (let i = actions.length - 1; i >= 0; i--) {
        const candidate = actions[i]!;
        if (candidate.entry.tool === tool && !candidate.enriched) {
          candidate.enriched = true;
          if (typeof data.target === "string") candidate.entry.target = data.target;
          if (typeof data.summary === "string") candidate.entry.argsSummary = data.summary;
          break;
        }
      }
      continue;
    }
    if (event.type === "browser/action") {
      // 浏览器面富化（身体接续批，P-肢26）：manager 咽喉点落的
      // 安全摘要（域名/动作种类/计数）按工具名挂靠最近一条同名
      // 未富化条目——与桌面面同一匹配纪律。
      const tool = typeof data.tool === "string" ? data.tool : "";
      for (let i = actions.length - 1; i >= 0; i--) {
        const candidate = actions[i]!;
        if (candidate.entry.tool === tool && !candidate.enriched) {
          candidate.enriched = true;
          if (typeof data.target === "string") candidate.entry.target = data.target;
          if (typeof data.summary === "string") candidate.entry.argsSummary = data.summary;
          break;
        }
      }
      continue;
    }
    if (event.type === "phone/action") {
      // 身体 B5：手机桥生命周期事件按 actionId 配对到 phone_act
      // 基条（queued 事件在工具执行内产生，绑定到最近一条未绑
      // 定的 phone 基条）；result 段把终态写回条目。
      const actionId = typeof data.actionId === "string" ? data.actionId : "";
      let pending = actionId ? byActionId.get(actionId) : undefined;
      if (!pending && actionId) {
        for (let i = actions.length - 1; i >= 0; i--) {
          const candidate = actions[i]!;
          if (candidate.entry.surface === "phone" && ![...byActionId.values()].includes(candidate)) {
            pending = candidate;
            byActionId.set(actionId, candidate);
            break;
          }
        }
      }
      if (pending) {
        if (typeof data.summary === "string" && !pending.enriched) {
          pending.enriched = true;
          pending.entry.argsSummary = data.summary;
        }
        if (data.phase === "result" && typeof data.status === "string") {
          pending.entry.status = data.status;
          pending.statusFromSurface = true;
          if (typeof data.code === "string") pending.entry.errorCode = data.code;
        }
      }
      continue;
    }
    if (event.type === "action/verify") {
      const surface = data.surface === "browser" ? "browser" : data.surface === "phone" ? "phone" : "desktop";
      const passed = data.passed === true;
      const evidence = maskSecretShapes(typeof data.evidence === "string" ? data.evidence : "");
      const expect = maskSecretShapes(typeof data.expect === "string" ? data.expect : "");
      let attached = false;
      for (let i = actions.length - 1; i >= 0; i--) {
        const candidate = actions[i]!;
        if (candidate.entry.surface === surface && candidate.entry.verify === undefined) {
          candidate.entry.verify = { passed, evidence, at: event.time };
          attached = true;
          break;
        }
      }
      if (!attached) {
        entries.push({
          seq: event.seq,
          at: event.time,
          kind: "verify",
          surface,
          tool: "action_verify",
          action: "verify",
          expect,
          passed,
          evidence,
        });
      }
      continue;
    }
    if (event.type === "browser/control" || event.type === "desktop/control") {
      const surface: ActionSurface = event.type === "browser/control" ? "browser" : "desktop";
      const controlSummary = projectControlSummary(data);
      entries.push({
        seq: event.seq,
        at: event.time,
        kind: "control",
        surface,
        tool: event.type,
        action: "control",
        control: {
          from: typeof data.from === "string" ? data.from : "?",
          to: typeof data.to === "string" ? data.to : "?",
          ...(typeof data.by === "string" ? { by: data.by } : {}),
          ...(controlSummary !== undefined ? { summary: controlSummary } : {}),
        },
      });
      continue;
    }
  }
  return entries;
}

/** 人话回放文本（一行一条，供 action_trajectory 工具与审计面）。 */
export function formatActionTrajectory(entries: readonly ActionTrajectoryEntry[]): string {
  if (entries.length === 0) return "action trajectory: (no browser/desktop/phone actions recorded in this session yet)";
  const lines = [`action trajectory (${entries.length} entries, oldest first):`];
  for (const entry of entries) {
    if (entry.kind === "control") {
      lines.push(
        `#${entry.seq} [${entry.surface}] control ${entry.control?.from}->${entry.control?.to}` +
          `${entry.control?.by ? ` by ${entry.control.by}` : ""}` +
          `${entry.control?.summary ? ` — ${entry.control.summary}` : ""}`,
      );
      continue;
    }
    if (entry.kind === "verify") {
      lines.push(
        `#${entry.seq} [${entry.surface}] verify ${entry.passed ? "PASS" : "FAIL"} expect=${entry.expect ?? ""} evidence=${entry.evidence ?? ""}`,
      );
      continue;
    }
    let line =
      `#${entry.seq} [${entry.surface}] ${entry.action} status=${entry.status ?? "?"}` +
      `${entry.errorCode ? ` code=${entry.errorCode}` : ""}` +
      `${entry.durationMs !== undefined ? ` ${entry.durationMs}ms` : ""}` +
      `${entry.target ? ` target=${entry.target}` : ""}` +
      `${entry.argsSummary ? ` args=${entry.argsSummary}` : ""}`;
    if (entry.verify) {
      line += ` | verify=${entry.verify.passed ? "PASS" : "FAIL"} (${entry.verify.evidence})`;
    }
    lines.push(line);
  }
  return lines.join("\n");
}
