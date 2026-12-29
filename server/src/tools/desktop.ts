// 桌面之手装配面（身体 B3）：agent-desktop（vercel-labs，
// Apache-2.0）经 MCP 接入后的框架侧治理件——
//   · 策展动作分类（单独定，不复用浏览器分类）：observe 类
//     read 免卡、act 类 write 逐次弹卡、sandbox/batch exec
//     弹卡；未列名工具不分类（维持 MCP 缺省 external，
//     fail-closed）；
//   · 接管闸＋落定记录钩子（供 server-main 在注册 agent-
//     desktop 时挂到 RegisterMcpServerOptions）：接管期间
//     act/exec 类经 DesktopControl 响亮拒绝；每次调用落
//     desktop/action 安全摘要事件（永不记输入正文/剪贴板
//     内容），供统一轨迹带富化；
//   · 执行验证器 action_verify：动作后重新 snapshot，按
//     app/窗口标题/元素文本/角色做状态断言，裁决落
//     action/verify 事件并挂统一轨迹带；证据与期望摘要只记
//     长度＋指纹、永不记屏幕原文（与 desktop/action 审计同
//     纪律，Fable P1-2 修复）；
//   · action_trajectory：统一轨迹带（浏览器＋桌面）的会话
//     内回放面。
// 桌面操控本体在 agent-desktop 进程内（OS 无障碍树），本
// 模块不实现任何平台操控代码。

import type { EventLog } from "../kernel/event-log.js";
import { fingerprintText } from "../kernel/redact.js";
import { EventTypes, type ActorRef, type SessionEvent } from "../kernel/events.js";
import {
  formatActionTrajectory,
  projectActionTrajectory,
} from "../runtime/action-trajectory.js";
import { DesktopControl, DesktopControlError } from "../runtime/desktop-control.js";
import type { RiskClass } from "../sandbox/policy.js";
import type { RegisterMcpServerOptions } from "./mcp.js";
import { ToolError, toolArgsObject as argsObject86, toolCleanLine, toolErrText, toolRejectUnknown as rejectUnknown86, type ToolCallContext } from "./types.js";
import type { ToolRegistry } from "./registry.js";

/* —— 策展动作分类 —— */

/** observe 类：只读观察（不改变桌面状态），read 级免卡。 */
export const DESKTOP_OBSERVE_TOOLS: ReadonlySet<string> = new Set([
  "desktop_snapshot",
  "desktop_find",
  "desktop_get",
  "desktop_is",
  "desktop_screenshot",
  "desktop_list_surfaces",
  "desktop_list_apps",
  "desktop_list_windows",
  "desktop_list_displays",
  "desktop_list_notifications",
  "desktop_status",
  "desktop_permissions",
  "desktop_version",
  "desktop_skills_list",
  "desktop_skills_get",
  "desktop_skills_path",
  "desktop_trace_show",
  "desktop_session_list",
  "desktop_sandbox_status",
  "desktop_sandbox_list",
  "desktop_wait",
]);

/**
 * exec 类：可执行任意命令/批命令，exec 级逐次弹卡。注：
 * sandbox 客人命令在 agent-desktop 进程环境（含图形会话
 * env）内运行，一次批准即任意命令（可含 xdotool 类桌面
 * 驱动工具）——粒度与一切 exec 批准同性质，框架无从剥离
 * 上游沙箱的客人 env（Fable P1-3 部分成立，披露在预设
 * note）；接管期间经闸全拒，不存在绕过接管的路径。
 */
export const DESKTOP_EXEC_TOOLS: ReadonlySet<string> = new Set([
  "desktop_sandbox_exec",
  "desktop_sandbox_install",
  "desktop_batch",
]);

/** act 类：改变桌面状态的动作，write 级逐次弹卡。 */
export const DESKTOP_ACT_TOOLS: ReadonlySet<string> = new Set([
  "desktop_click",
  "desktop_double_click",
  "desktop_triple_click",
  "desktop_right_click",
  "desktop_type",
  "desktop_set_value",
  "desktop_clear",
  "desktop_focus",
  "desktop_select",
  "desktop_toggle",
  "desktop_check",
  "desktop_uncheck",
  "desktop_expand",
  "desktop_collapse",
  "desktop_scroll",
  "desktop_scroll_to",
  "desktop_press",
  "desktop_hover",
  "desktop_drag",
  "desktop_mouse_move",
  "desktop_mouse_click",
  "desktop_mouse_wheel",
  "desktop_key_down",
  "desktop_key_up",
  "desktop_mouse_down",
  "desktop_mouse_up",
  "desktop_launch",
  "desktop_close_app",
  "desktop_focus_window",
  "desktop_resize_window",
  "desktop_move_window",
  "desktop_minimize",
  "desktop_maximize",
  "desktop_restore",
  "desktop_open_system_surface",
  "desktop_dismiss_notification",
  "desktop_dismiss_all_notifications",
  "desktop_notification_action",
  "desktop_clipboard_set",
  "desktop_clipboard_clear",
  // 读剪贴板＝跨应用数据访问（可能含密码/私密内容），不免卡
  // （Fable 复核采纳）：与写剪贴板同级 act。
  "desktop_clipboard_get",
  "desktop_session_start",
  "desktop_session_end",
  "desktop_session_gc",
  "desktop_cursor_overlay_enable",
  "desktop_cursor_overlay_disable",
  "desktop_trace_export",
  "desktop_sandbox_create",
  "desktop_sandbox_start",
  "desktop_sandbox_stop",
  "desktop_sandbox_rm",
]);

export type DesktopToolClass = "observe" | "act" | "exec" | "unclassified";

export function desktopToolClass(toolName: string): DesktopToolClass {
  if (DESKTOP_OBSERVE_TOOLS.has(toolName)) return "observe";
  if (DESKTOP_EXEC_TOOLS.has(toolName)) return "exec";
  if (DESKTOP_ACT_TOOLS.has(toolName)) return "act";
  return "unclassified";
}

/**
 * 策展分类钩子（RegisterMcpServerOptions.classifyTool 形状）：
 * observe→read（approvalClass 缺省派生 none）；act→write、
 * exec→exec（均 parked 逐次弹卡）；未列名→undefined（维持
 * external 缺省，fail-closed）。
 */
export function classifyAgentDesktopTool(
  toolName: string,
): { riskClass: RiskClass; approvalClass?: "none" | "parked" } | undefined {
  switch (desktopToolClass(toolName)) {
    case "observe":
      return { riskClass: "read" };
    case "act":
      return { riskClass: "write", approvalClass: "parked" };
    case "exec":
      return { riskClass: "exec", approvalClass: "parked" };
    default:
      return undefined;
  }
}

/* —— 安全参数摘要（轨迹/审计用，永不记正文） —— */

/** 单行清洗＋截断（loop86，D55 收口 types）：审计/轨迹/证据是长存面，
 * 外部字符串不许换行伪造轨迹行、不许无界入账；本面默认上限 120。 */
const cleanLine86 = (value: unknown, max = 120): string => toolCleanLine(value, max);

/** 文本规模：字符串记长度，字符串数组记总长，其余 0（不记正文）。 */
function textLen86(value: unknown): number {
  if (typeof value === "string") return value.length;
  if (Array.isArray(value)) return value.reduce((n, v) => n + (typeof v === "string" ? v.length : 0), 0);
  return 0;
}

const KEY_NAMES86 = new Set([
  "return", "enter", "escape", "esc", "tab", "space", "backspace", "delete", "del",
  "home", "end", "pageup", "pagedown", "up", "down", "left", "right",
  "ctrl", "control", "alt", "shift", "meta", "cmd", "command", "super", "win", "option",
  "capslock", "numlock", "scrolllock", "printscreen", "pause", "insert", "menu",
  ...Array.from({ length: 24 }, (_, i) => `f${i + 1}`),
]);
/** 真按键名判定：单字符、已知键名、或修饰键+键的组合。
 * "hunter2-secret" 这类整串文本不是按键名，只记规模。 */
function isKeyName86(value: string): boolean {
  const v = value.trim();
  if (!v || v.length > 32) return false;
  if ([...v].length === 1) return !/[\u0000-\u0020\u007f]/.test(v);
  const parts = v.split("+").map((x) => x.trim().toLowerCase());
  if (parts.length === 1) return KEY_NAMES86.has(parts[0]!);
  return parts.every((x) => KEY_NAMES86.has(x) || [...x].length === 1);
}

/**
 * 桌面动作的安全摘要：只留目标与规模——ref/app/按键名可记，
 * 输入文本与剪贴板内容永不记（只记字符数），sandbox/batch
 * 命令正文永不记。
 */
export function summarizeDesktopArgs(
  toolName: string,
  args: Record<string, unknown>,
  depth86 = 0,
): { target?: string; summary: string } {
  const safeArgs: Record<string, unknown> =
    typeof args === "object" && args !== null && !Array.isArray(args) ? args : {};
  const str = (key: string): string | undefined =>
    typeof safeArgs[key] === "string" ? (safeArgs[key] as string) : undefined;
  const refRaw = str("ref") ?? str("refId") ?? str("ref_id");
  const appRaw = str("app");
  const ref = refRaw ? cleanLine86(refRaw) : undefined;
  const app = appRaw ? cleanLine86(appRaw) : undefined;
  switch (toolName) {
    case "desktop_type":
    case "desktop_set_value": {
      const len = Math.max(textLen86(safeArgs.text), textLen86(safeArgs.value), textLen86(safeArgs.content));
      return {
        ...(ref ? { target: ref } : app ? { target: app } : {}),
        summary: `text(${len} chars)`,
      };
    }
    case "desktop_clipboard_set": {
      const len = Math.max(textLen86(safeArgs.text), textLen86(safeArgs.value), textLen86(safeArgs.content));
      return { summary: `clipboard-set(${len} chars)` };
    }
    case "desktop_clipboard_get":
    case "desktop_clipboard_clear":
      return { summary: toolName.replace("desktop_", "") };
    case "desktop_launch":
    case "desktop_close_app":
      return { ...(app ? { target: app } : {}), summary: `${toolName.replace("desktop_", "")} ${app ?? ""}`.trim() };
    case "desktop_press": {
      // 按键名可记，但一整串文本借 press 逐字输入时那是输入正文
      // ——只认按键名形状，其余只记规模（loop86）。
      const key = str("key") ?? str("keys") ?? "";
      if (key && isKeyName86(key)) return { summary: `press ${key.trim()}` };
      if (Array.isArray(safeArgs.keys) && safeArgs.keys.every((k) => typeof k === "string" && isKeyName86(k))) {
        return { summary: `press ${(safeArgs.keys as string[]).map((k) => k.trim()).join("+")}`.slice(0, 80) };
      }
      const len = Math.max(key.length, textLen86(safeArgs.keys));
      return { summary: len ? `press(${len} chars)` : "press" };
    }
    case "desktop_sandbox_exec": {
      const len = Math.max(textLen86(safeArgs.command), textLen86(safeArgs.args), textLen86(safeArgs.argv));
      return { summary: `sandbox_exec(${len} chars)` };
    }
    case "desktop_batch": {
      if (depth86 >= 4) return { summary: "batch(nested too deep)" };
      const subs = extractBatchSubcommands(safeArgs, depth86);
      if (subs.length === 0) {
        const len = Math.max(textLen86(safeArgs.command), textLen86(safeArgs.args));
        return { summary: `batch(${len} chars)` };
      }
      const names = subs.map((x) => x.tool.replace("desktop_", "")).join(", ");
      return { summary: cleanLine86(`batch(${subs.length} subcommands: ${names})`, 240) };
    }
    default: {
      const winRaw = str("windowId") ?? str("window_id");
      const target = ref ?? app ?? (winRaw ? cleanLine86(winRaw) : undefined);
      return {
        ...(target ? { target } : {}),
        summary: cleanLine86(toolName.replace("desktop_", ""), 80) || "desktop",
      };
    }
  }
}

/**
 * batch 子命令抽取（身体 B3 后 Fable P2-1，逐子命令审计）：把
 * desktop_batch 的子命令列成逐条安全摘要。子命令形状按
 * agent-desktop 的批命令口径宽容解析（commands/actions/steps
 * 数组，元素或为字符串、或为 {tool|name|command|action, args|
 * arguments|params} 对象）——认得出的桌面工具名走
 * summarizeDesktopArgs 同口径摘要（永不带正文）；认不出的只记
 * 结构指纹（键名集合＋字符串长度），不记任何值。抽不到子命令
 * 时返回空数组（调用方回落整批一条的旧口径）。
 */
const BATCH_SUB_CAP86 = 100;

export function extractBatchSubcommands(
  args: Record<string, unknown>,
  depth86 = 0,
): { tool: string; target?: string; summary: string }[] {
  const safeArgs: Record<string, unknown> =
    typeof args === "object" && args !== null && !Array.isArray(args) ? args : {};
  const list = [safeArgs.commands, safeArgs.actions, safeArgs.steps].find((v) => Array.isArray(v)) as
    | unknown[]
    | undefined;
  if (!list) return [];
  // 子命令逐条落审计事件：无界列表＝事件洪水，封顶并明说余数。
  const capped = list.slice(0, BATCH_SUB_CAP86);
  const out: { tool: string; target?: string; summary: string }[] = [];
  for (const item of capped) {
    if (typeof item === "string") {
      // 字符串元素：或为工具名、或为一整行命令——只记长度，不记原文。
      out.push({ tool: "batch-step", summary: `step(${item.length} chars)` });
      continue;
    }
    if (typeof item !== "object" || item === null) {
      out.push({ tool: "batch-step", summary: "step(non-object)" });
      continue;
    }
    const record = item as Record<string, unknown>;
    const rawName =
      typeof record.tool === "string"
        ? record.tool
        : typeof record.name === "string"
          ? record.name
          : typeof record.command === "string"
            ? record.command
            : typeof record.action === "string"
              ? record.action
              : "";
    const subArgs =
      typeof record.args === "object" && record.args !== null
        ? (record.args as Record<string, unknown>)
        : typeof record.arguments === "object" && record.arguments !== null
          ? (record.arguments as Record<string, unknown>)
          : typeof record.params === "object" && record.params !== null
            ? (record.params as Record<string, unknown>)
            : record;
    const toolName = rawName.startsWith("desktop_") ? rawName : rawName ? `desktop_${rawName}` : "";
    if (toolName && desktopToolClass(toolName) !== "unclassified") {
      const { target, summary } = summarizeDesktopArgs(toolName, subArgs, depth86 + 1);
      out.push({ tool: toolName, ...(target !== undefined ? { target } : {}), summary });
      continue;
    }
    const allKeys = Object.keys(record).sort();
    const keys = allKeys.slice(0, 12).map((k) => cleanLine86(k, 40)).join(",");
    out.push({
      tool: "batch-step",
      summary: `step(keys: ${keys || "none"}${allKeys.length > 12 ? `, +${allKeys.length - 12} more` : ""})`,
    });
  }
  if (list.length > capped.length) {
    out.push({ tool: "batch-step", summary: `(+${list.length - capped.length} more subcommands not itemized)` });
  }
  return out;
}

/* —— MCP 注册钩子组（装配层用） —— */

export interface DesktopMcpHookDeps {
  control: DesktopControl;
  log: EventLog;
}

/** 控制权记账键：与 faces 接管面同口径（actor.botId，缺省 "default"）。 */
export function desktopControlKey(context?: ToolCallContext): string {
  const botId = context?.actor?.botId;
  return typeof botId === "string" && botId ? botId : "default";
}

export function desktopMcpHooks(deps: DesktopMcpHookDeps): Pick<
  RegisterMcpServerOptions,
  "classifyTool" | "gateToolCall" | "onToolSettled"
> {
  return {
    classifyTool: classifyAgentDesktopTool,
    gateToolCall: (toolName, _args, context) => {
      const cls = desktopToolClass(toolName);
      // 未列名工具同样过接管闸（loop86）：分类 fail-closed 只管
      // 审批级，接管期放行未知工具＝上游新增动作工具可绕过接管。
      if (cls !== "observe") {
        try {
          deps.control.assertBotControl(desktopControlKey(context));
        } catch (error) {
          // 以管线原生 ToolError 形态上抛（终局码 desktop-held）。
          if (error instanceof DesktopControlError) throw new ToolError(error.code, error.message);
          throw error;
        }
      }
    },
    onToolSettled: (info) => {
      const { target, summary } = summarizeDesktopArgs(info.toolName, info.args);
      const sessionId =
        typeof info.context?.sessionId === "string" && info.context.sessionId
          ? info.context.sessionId
          : "system";
      deps.log.append(
        sessionId,
        EventTypes.DesktopAction,
        {
          tool: cleanLine86(info.toolName, 80),
          ok: info.ok,
          ...(info.errorCode !== undefined ? { errorCode: cleanLine86(info.errorCode, 80) } : {}),
          ...(target !== undefined ? { target } : {}),
          summary,
        },
        info.context?.actor,
      );
      // batch 逐子命令审计（Fable P2-1）：整批一条摘要看不见批内
      // 做了哪些动作——逐子命令各补一条 desktop/action（batch 标
      // 记＋序号；ok 取整批结局，批内单步成败上游不逐条回，无从
      // 分辨时不许假装）。轨迹投影见 batch 标记不作富化匹配
      // （防与真实单步事件串话）。
      if (info.toolName === "desktop_batch") {
        const subs = extractBatchSubcommands(info.args);
        subs.forEach((sub, index) => {
          deps.log.append(
            sessionId,
            EventTypes.DesktopAction,
            {
              tool: sub.tool,
              ok: info.ok,
              batch: true,
              batchIndex: index,
              ...(sub.target !== undefined ? { target: sub.target } : {}),
              summary: sub.summary,
            },
            info.context?.actor,
          );
        });
      }
    },
  };
}

/* —— agent-desktop 应答信封与验证器 —— */

export interface DesktopEnvelope {
  ok: boolean;
  command?: string;
  data?: Record<string, unknown>;
  error?: { code?: string; message?: string };
  raw: unknown;
}

/** 解析 agent-desktop 的 JSON 信封（MCP 工具以文本回信封）。 */
export function parseDesktopEnvelope(text: string): DesktopEnvelope | undefined {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return undefined;
    const errRaw =
      typeof parsed.error === "object" && parsed.error !== null && !Array.isArray(parsed.error)
        ? (parsed.error as Record<string, unknown>)
        : undefined;
    return {
      ok: parsed.ok === true,
      ...(typeof parsed.command === "string" ? { command: parsed.command } : {}),
      ...(typeof parsed.data === "object" && parsed.data !== null && !Array.isArray(parsed.data)
        ? { data: parsed.data as Record<string, unknown> }
        : {}),
      ...(errRaw
        ? {
            error: {
              ...(typeof errRaw.code === "string" ? { code: errRaw.code } : {}),
              ...(typeof errRaw.message === "string" ? { message: errRaw.message } : {}),
            },
          }
        : {}),
      raw: parsed,
    };
  } catch {
    return undefined;
  }
}

export interface DesktopExpect {
  app?: string;
  windowTitle?: string;
  text?: string;
  role?: string;
}

/**
 * 屏幕原文脱敏摘要（Fable P1-2）：证据/期望摘要会落事件账
 * 并经轨迹带投影，是长存面——照 desktop/action 审计纪律只
 * 记长度＋sha256 指纹（前 8 位），永不记正文。判定逻辑本
 * 身仍用原文，只是不把它写进任何留痕面。
 */
export function redactScreenText(text: string): string {
  return fingerprintText(text);
}

export function desktopExpectSummary(expect: DesktopExpect): string {
  const parts: string[] = [];
  if (typeof expect.app === "string" && expect.app) parts.push(`app=${cleanLine86(expect.app, 80)}`);
  if (typeof expect.windowTitle === "string" && expect.windowTitle) parts.push(`windowTitle(${redactScreenText(expect.windowTitle)})`);
  if (typeof expect.text === "string" && expect.text) parts.push(`text(${redactScreenText(expect.text)})`);
  if (typeof expect.role === "string" && expect.role) parts.push(`role=${cleanLine86(expect.role, 80)}`);
  return parts.join(" ");
}

interface A11yNode {
  role?: string;
  name?: string;
  /** 文本类元素的内容在无障碍树里走 value（不是 name）——实测
   * agent-desktop 快照里输入框正文只出现在 value 上。 */
  value?: string;
  children?: A11yNode[];
}

const TREE_NODE_CAP86 = 50_000;

/** 迭代遍历（loop86）：深树递归爆栈、脏 children 裸崩都不许——
 * 非对象节点/非数组 children 跳过，节点数封顶并回是否截断。 */
function walkTree(root: unknown, visit: (node: A11yNode) => void): { count: number; capped: boolean } {
  let count = 0;
  const stack: unknown[] = [root];
  while (stack.length > 0) {
    const node = stack.pop();
    if (typeof node !== "object" || node === null || Array.isArray(node)) continue;
    if (count >= TREE_NODE_CAP86) return { count, capped: true };
    count += 1;
    visit(node as A11yNode);
    const children = (node as A11yNode).children;
    if (Array.isArray(children)) {
      for (let i = children.length - 1; i >= 0; i -= 1) stack.push(children[i]);
    }
  }
  return { count, capped: false };
}

/**
 * 对 snapshot 信封做状态断言（纯函数）：全部给出的判据都须命
 * 中才算 passed；证据写明命中节点或未命中时的树规模。
 */
export function verifyDesktopSnapshot(
  envelopeText: string,
  expect: DesktopExpect,
): { passed: boolean; evidence: string } {
  const envelope = parseDesktopEnvelope(envelopeText);
  if (!envelope) return { passed: false, evidence: "snapshot result was not a JSON envelope" };
  if (!envelope.ok) {
    // 错误原文可能带屏幕内容：码清洗、消息只出指纹（同审计纪律）。
    const code = cleanLine86(envelope.error?.code ?? "error", 80);
    const msg = envelope.error?.message ? ` message(${redactScreenText(envelope.error.message)})` : "";
    return { passed: false, evidence: `snapshot failed: ${code}${msg}` };
  }
  const exp: DesktopExpect = {};
  for (const key of ["app", "windowTitle", "text", "role"] as const) {
    const v = expect?.[key];
    if (v !== undefined && (typeof v !== "string" || !v)) {
      return { passed: false, evidence: `invalid expectation: ${key} must be a non-empty string` };
    }
    if (typeof v === "string" && v) exp[key] = v;
  }
  if (Object.keys(exp).length === 0) {
    return { passed: false, evidence: "no expectations evaluated" };
  }
  const data = envelope.data ?? {};
  const tree = (typeof data.tree === "object" && data.tree !== null && !Array.isArray(data.tree)
    ? data.tree
    : {}) as A11yNode;
  let textHit: A11yNode | undefined;
  let roleHit: A11yNode | undefined;
  let bothHit: A11yNode | undefined;
  const { count: nodeCount, capped } = walkTree(tree, (node) => {
    const textOk =
      exp.text !== undefined &&
      ((typeof node.name === "string" && node.name.includes(exp.text)) ||
        (typeof node.value === "string" && node.value.includes(exp.text)));
    const roleOk = exp.role !== undefined && node.role === exp.role;
    if (textOk && !textHit) textHit = node;
    if (roleOk && !roleHit) roleHit = node;
    if (textOk && roleOk && !bothHit) bothHit = node;
  });
  const capNote = capped ? ` (search capped at ${TREE_NODE_CAP86} nodes)` : "";
  const failures: string[] = [];
  const hits: string[] = [];
  if (exp.app) {
    const app = typeof data.app === "string" ? data.app : "";
    if (app && app.toLowerCase().includes(exp.app.toLowerCase())) hits.push(`app=${cleanLine86(app, 80)}`);
    else failures.push(`app is "${cleanLine86(app, 80) || "?"}" (expected ~${cleanLine86(exp.app, 80)})`);
  }
  if (exp.windowTitle) {
    const title = typeof tree.name === "string" ? tree.name : "";
    if (title.includes(exp.windowTitle)) hits.push(`windowTitle matched (${redactScreenText(title)})`);
    else
      failures.push(
        `window title (${redactScreenText(title)}) does not contain the expected text (${redactScreenText(exp.windowTitle)})`,
      );
  }
  if (exp.text && exp.role) {
    // text+role 同给时须同一元素同时命中（loop86）：分开命中
    // （输入框里有该文、别处有个按钮）不许拼成 PASS。
    if (bothHit) {
      const parts = [`text+role matched one node role=${cleanLine86(bothHit.role, 40)}`];
      if (typeof bothHit.name === "string") parts.push(`name(${redactScreenText(bothHit.name)})`);
      if (typeof bothHit.value === "string") parts.push(`value(${redactScreenText(bothHit.value)})`);
      hits.push(parts.join(" "));
    } else {
      failures.push(
        `no single element with role=${cleanLine86(exp.role, 80)} matching text(${redactScreenText(exp.text)}) in ${nodeCount} nodes${capNote}` +
          `${textHit || roleHit ? " (text and role were each present, but on different elements)" : ""}`,
      );
    }
  } else if (exp.text) {
    if (textHit) {
      const parts = [`text matched node role=${cleanLine86(textHit.role ?? "?", 40)}`];
      if (typeof textHit.name === "string") parts.push(`name(${redactScreenText(textHit.name)})`);
      if (typeof textHit.value === "string") parts.push(`value(${redactScreenText(textHit.value)})`);
      hits.push(parts.join(" "));
    } else failures.push(`no element with name/value matching text(${redactScreenText(exp.text)}) in ${nodeCount} nodes${capNote}`);
  } else if (exp.role) {
    if (roleHit) hits.push(`role ${cleanLine86(exp.role, 80)} present`);
    else failures.push(`no element with role=${cleanLine86(exp.role, 80)} in ${nodeCount} nodes${capNote}`);
  }
  if (failures.length > 0) return { passed: false, evidence: failures.join("; ") };
  return { passed: true, evidence: hits.join("; ") || `snapshot ok (${nodeCount} nodes)` };
}

/* —— 内置工具：action_verify / action_trajectory —— */

/** 浏览器面期望（身体接续批：action_verify 第三面）：对当前
 * 页面 URL/标题/无障碍树文本做子串断言。 */
export interface BrowserExpect {
  url?: string;
  title?: string;
  text?: string;
}

export function browserExpectSummary(expect: BrowserExpect): string {
  const parts: string[] = [];
  if (typeof expect?.url === "string" && expect.url) parts.push(`url(${fingerprintText(expect.url)})`);
  if (typeof expect?.title === "string" && expect.title) parts.push(`title(${fingerprintText(expect.title)})`);
  if (typeof expect?.text === "string" && expect.text) parts.push(`text(${fingerprintText(expect.text)})`);
  return parts.join(" ");
}

/**
 * 浏览器页验证器（纯函数）：URL/标题/树文本子串断言。证据口径
 * 与桌面面一致——期望与实测都只出指纹/域名级信息：完整 URL 可
 * 能带查询串密钥、标题与页面文本是页面内容，一律不原文入证。
 */
export function verifyBrowserPage(
  page: { url: string; title: string; text: string },
  expect: BrowserExpect,
): { passed: boolean; evidence: string } {
  const hits: string[] = [];
  const failures: string[] = [];
  const safePage = {
    url: typeof page?.url === "string" ? page.url : "",
    title: typeof page?.title === "string" ? page.title : "",
    text: typeof page?.text === "string" ? page.text : "",
  };
  const exp: BrowserExpect = {};
  for (const key of ["url", "title", "text"] as const) {
    const v = expect?.[key];
    if (v !== undefined && (typeof v !== "string" || !v)) {
      return { passed: false, evidence: `invalid expectation: ${key} must be a non-empty string` };
    }
    if (typeof v === "string" && v) exp[key] = v;
  }
  if (Object.keys(exp).length === 0) return { passed: false, evidence: "no expectations evaluated" };
  page = safePage;
  expect = exp;
  let origin = "";
  try {
    const parsed = new URL(page.url);
    origin = parsed.origin !== "null" ? parsed.origin : parsed.protocol;
  } catch {
    origin = "(unparseable url)";
  }
  if (expect.url) {
    if (page.url.includes(expect.url)) hits.push(`url at ${origin} contains expected (${fingerprintText(expect.url)})`);
    else failures.push(`url at ${origin} does not contain expected (${fingerprintText(expect.url)})`);
  }
  if (expect.title) {
    if (page.title.includes(expect.title)) hits.push(`title (${fingerprintText(page.title)}) contains expected`);
    else failures.push(`title (${fingerprintText(page.title)}) does not contain expected (${fingerprintText(expect.title)})`);
  }
  if (expect.text) {
    if (page.text.includes(expect.text)) hits.push(`page text contains expected (${fingerprintText(expect.text)})`);
    else failures.push(`page text does not contain expected (${fingerprintText(expect.text)})`);
  }
  const passed = failures.length === 0;
  const evidence = [...hits, ...failures].join("; ") || "no expectations evaluated";
  return { passed, evidence };
}

export interface DesktopToolDeps {
  log: EventLog;
  /** 会话事件读面（统一轨迹带投影源）。 */
  readEvents: (sessionId: string) => SessionEvent[];
  /**
   * 桌面工具直调面（装配层按当前连接解析 agent-desktop 客户
   * 端）；未连接时缺省——action_verify 如实回未接线。
   */
  callDesktopTool?: (
    name: string,
    args: Record<string, unknown>,
  ) => Promise<{ text: string; isError: boolean }>;
  /**
   * 浏览器观察面（身体接续批，action_verify 的 browser 面）：
   * 装配层接 manager.observe（只观察已在会话，无会话由实现侧
   * 响亮抛错——验证不许为验而建会话）；未接线时 browser 面
   * 如实回未接线。
   */
  browserObserve?: (ctx: {
    sessionId: string;
    actor?: ActorRef;
  }) => Promise<{ url: string; title: string; text: string }>;
}

/** 执行体参数纪律（loop86）：非对象/未知键/错面键/非字符串期望
 * 一律明拒——静默忽略会把「验 A 应用」降成「验前台应用」假 PASS。 */
function expectField86(args: Record<string, unknown>, key: string, tool: string): string | undefined {
  const v = args[key];
  if (v === undefined) return undefined;
  if (typeof v !== "string" || !v) {
    throw new ToolError("invalid-args", `${tool} argument "${key}" must be a non-empty string when given`);
  }
  return v;
}
const errText86 = (error: unknown): string => toolErrText(error, 200);

export function registerDesktopTools(registry: ToolRegistry, deps: DesktopToolDeps): void {
  registry.register(
    {
      name: "action_verify",
      description:
        "Execution verifier: assert the expected post-action state on one surface and record the verdict on the session's unified action trajectory. Desktop surface (default): fresh accessibility snapshot — app, window title, an element whose name contains the given text, and/or an element role. Browser surface (surface=\"browser\"): the current page's URL, title and accessibility-tree text must contain the given substrings (url/title/text args). Use it after act tools to check the action actually landed; a FAIL means the surface is not in the expected state (re-observe and recover, do not assume success). A PASS is supporting evidence, not proof — final judgment stays with you.",
      parameters: {
        type: "object",
        properties: {
          surface: { type: "string", enum: ["desktop", "browser"], description: "Which surface to verify (default desktop)" },
          app: { type: "string", description: "Desktop: app to snapshot/assert (optional; default: frontmost app)" },
          windowTitle: { type: "string", description: "Desktop: substring the window title must contain" },
          text: { type: "string", description: "Desktop: substring some element's name must contain. Browser: substring the page's accessibility text must contain" },
          role: { type: "string", description: "Desktop: accessibility role that must be present (e.g. button, entry, document)" },
          url: { type: "string", description: "Browser: substring the current page URL must contain" },
          title: { type: "string", description: "Browser: substring the current page title must contain" },
        },
      },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: () => ({ kind: "sense-view", target: "desktop-verify", irreversible: false }),
    },
    async (rawArgs, ctx) => {
      const args = argsObject86(rawArgs, "action_verify");
      rejectUnknown86(args, ["surface", "app", "windowTitle", "text", "role", "url", "title"], "action_verify");
      if (args.surface !== undefined && args.surface !== "desktop" && args.surface !== "browser") {
        throw new ToolError("invalid-args", 'action_verify surface must be "desktop" or "browser" when given');
      }
      if (args.surface === "browser") {
        for (const key of ["app", "windowTitle", "role"]) {
          if (args[key] !== undefined) {
            throw new ToolError("invalid-args", `action_verify (browser) does not accept "${key}" — that is a desktop-surface expectation`);
          }
        }
        if (!deps.browserObserve) {
          throw new ToolError(
            "browser-not-wired",
            "no browser observation surface is wired in this assembly — action_verify (browser) cannot run",
          );
        }
        const bUrl = expectField86(args, "url", "action_verify");
        const bTitle = expectField86(args, "title", "action_verify");
        const bText = expectField86(args, "text", "action_verify");
        const browserExpect: BrowserExpect = {
          ...(bUrl ? { url: bUrl } : {}),
          ...(bTitle ? { title: bTitle } : {}),
          ...(bText ? { text: bText } : {}),
        };
        if (Object.keys(browserExpect).length === 0) {
          throw new ToolError(
            "browser-verify-empty",
            "action_verify (browser) needs at least one expectation (url, title or text)",
          );
        }
        let page: { url: string; title: string; text: string };
        try {
          page = await deps.browserObserve({
            sessionId: ctx.sessionId,
            ...(ctx.actor ? { actor: ctx.actor } : {}),
          });
        } catch (error) {
          throw new ToolError(
            "browser-verify-observe-failed",
            `browser observation for verify failed: ${errText86(error)}`,
          );
        }
        const verdict = verifyBrowserPage(page, browserExpect);
        deps.log.append(
          ctx.sessionId,
          EventTypes.ActionVerify,
          {
            surface: "browser",
            expect: browserExpectSummary(browserExpect),
            passed: verdict.passed,
            evidence: verdict.evidence,
          },
          ctx.actor as ActorRef | undefined,
        );
        return {
          text: `action_verify ${verdict.passed ? "PASS" : "FAIL"} — expect[${browserExpectSummary(browserExpect)}] evidence: ${verdict.evidence}`,
        };
      }
      for (const key of ["url", "title"]) {
        if (args[key] !== undefined) {
          throw new ToolError("invalid-args", `action_verify (desktop) does not accept "${key}" — that is a browser-surface expectation (pass surface="browser")`);
        }
      }
      if (!deps.callDesktopTool) {
        throw new ToolError(
          "desktop-not-wired",
          "no desktop (agent-desktop) connection is wired in this assembly — action_verify cannot run",
        );
      }
      const dApp = expectField86(args, "app", "action_verify");
      const dTitle = expectField86(args, "windowTitle", "action_verify");
      const dText = expectField86(args, "text", "action_verify");
      const dRole = expectField86(args, "role", "action_verify");
      const expect: DesktopExpect = {
        ...(dApp ? { app: dApp } : {}),
        ...(dTitle ? { windowTitle: dTitle } : {}),
        ...(dText ? { text: dText } : {}),
        ...(dRole ? { role: dRole } : {}),
      };
      if (Object.keys(expect).length === 0) {
        throw new ToolError(
          "desktop-verify-empty",
          "action_verify needs at least one expectation (app, windowTitle, text or role)",
        );
      }
      let snapshot: { text: string; isError: boolean };
      try {
        snapshot = await deps.callDesktopTool(
          "desktop_snapshot",
          expect.app ? { app: expect.app } : {},
        );
      } catch (error) {
        throw new ToolError("desktop-verify-snapshot-failed", `desktop snapshot failed: ${errText86(error)}`);
      }
      if (snapshot.isError) {
        throw new ToolError(
          "desktop-verify-snapshot-failed",
          `desktop snapshot failed: ${cleanLine86(snapshot.text, 200)}`,
        );
      }
      const verdict = verifyDesktopSnapshot(snapshot.text, expect);
      deps.log.append(
        ctx.sessionId,
        EventTypes.ActionVerify,
        {
          surface: "desktop",
          expect: desktopExpectSummary(expect),
          passed: verdict.passed,
          evidence: verdict.evidence,
        },
        ctx.actor as ActorRef | undefined,
      );
      return {
        text: `action_verify ${verdict.passed ? "PASS" : "FAIL"} — expect[${desktopExpectSummary(expect)}] evidence: ${verdict.evidence}`,
      };
    },
  );

  registry.register(
    {
      name: "action_trajectory",
      description:
        "Replay this session's unified action trajectory: browser, desktop and phone actions in one ordered format with status, duration, safe target/argument summaries, takeover (control) transfers, and execution-verifier verdicts attached to the actions they checked. Read-only audit surface — the trajectory is a projection of the session event log, not a second source of truth.",
      parameters: { type: "object", properties: {} },
      source: "builtin",
      riskClass: "read",
      approvalClass: "none",
      effectOf: () => ({ kind: "sense-view", target: "action-trajectory", irreversible: false }),
    },
    async (rawArgs, ctx) => {
      const args = argsObject86(rawArgs ?? {}, "action_trajectory");
      rejectUnknown86(args, [], "action_trajectory");
      if (typeof ctx?.sessionId !== "string" || !ctx.sessionId) {
        throw new ToolError("invalid-args", "action_trajectory needs a session context");
      }
      let entries;
      try {
        entries = projectActionTrajectory(deps.readEvents(ctx.sessionId));
      } catch (error) {
        throw new ToolError("trajectory-unavailable", `action trajectory could not be read: ${errText86(error)}`);
      }
      return { text: formatActionTrajectory(entries) };
    },
  );
}
