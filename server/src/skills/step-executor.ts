// 技能步骤执行面（T-84 工作批二十三，R-2）：SkillStepExecutor
// 的生产实现——批十一只落注入缝（未注入走 dry-run 逐条标
// simulated），本批把真重演接上：每一步都经工具管线 invoke 走
// 既有治理链（参数校验→风险分级→审批→账本→事件），执行面自
// 己不直连 BrowserManager、不另开通道——重演与日常工具调用在
// 审计上同形。会话用技能专属 id（skill-replay-<技能名>），与
// 用户聊天会话隔离：试跑的页面状态不许污染真实会话，反之亦然。
//
// 步骤形状→工具调用的映射（录制形状见 teach.ts 的草稿生成；
// 解析失败一律诚实失败并在 note 里写明原因，不猜测执行）：
//   navigate → browser_navigate{url}（read，免审批）
//   click    → browser_act{kind:"click", name}（按录制时的可见
//              标签定位——a11y 树没有几何坐标，受治理的 act 工
//              具也不支持坐标定位；只剩坐标、无标签的 click 步
//              失败并提示给元素命名后重录/改稿）
//   type     → 三形分治：带字段名（Type "v" into "F"）走 name 定
//              向；裸形（Type "v"，录制形状）先 browser_observe
//              数文本框，恰一个才按 ref 输入（note 记明解析结
//              果），零个或多个都失败说明——往哪个框里打字不许
//              猜；密码步（Type into the password field…）失败关
//              闭、永不执行：录制按设计不存值，重演没有可输的
//              值，真凭据只经保险库 browser_login，试跑不碰。
//   key      → browser_act{kind:"press", text}
//   scroll   → browser_act{kind:"scroll", deltaY}（by N / down /
//              up 三形；都解析不出则失败）
//   unknown  → 失败（与 dry-run 同口径）。
//
// 敏感步不绕审批：步骤文本命中提交/发送/支付/购买/删除/发布
// 等不可逆动词（中英）时，act 调用带 sensitive＋label——管线据
// 此逐次上敏感审批卡，试跑被拒/被拦都如实记 failed（denied 语
// 义沿用管线：审批未过就是没执行，不许记 passed）。
// 结果映射：ToolOutcome.status==="ok" 才算过；error/denied 带
// 原因码与结果首行进 note，失败原因在试跑报告里可查。

import type { ToolOutcome } from "../tools/types.js";
import type { SkillStepExecutor, TeachStep } from "./test-run.js";

/** 管线调用面（tools.pipeline.invoke 的形状；装配侧直接注入真管线）。 */
export type PipelineInvoke = (
  name: string,
  args: Record<string, unknown>,
  context: { sessionId: string; actor?: { userId?: string; botId?: string } },
) => Promise<ToolOutcome>;

/** 敏感动词面（中英）：命中即该步走敏感审批，试跑与真实执行同规。 */
const SENSITIVE_STEP_RE =
  /submit|send|pay|buy|purchase|delete|remove|publish|post|confirm|checkout|提交|发送|支付|购买|付款|删除|发布|确认|下单/i;

/** 这一步是否敏感（导出供单测与呈现面对位）。 */
export function isSensitiveStep(step: TeachStep): boolean {
  return SENSITIVE_STEP_RE.test(step.text);
}

/** 从 click 步文本抽可见标签：Click "标签" at (x, y) on url / Click 标签 at …。抽不到返回 undefined。 */
export function parseClickName(text: string): string | undefined {
  const quoted = /^Click\s+"([^"]+)"/i.exec(text);
  if (quoted) return (quoted[1] as string).trim() || undefined;
  const rest = text.replace(/^Click\s+/i, "").replace(/\s+at\s+\([\d\s.,]+\)\s+on\s+\S+.*$/i, "").trim();
  if (!rest || /^at\s+\(/i.test(rest)) return undefined;
  return rest.replace(/^the\s+/i, "") || undefined;
}

export interface ParsedTypeStep {
  password: boolean;
  value?: string;
  field?: string;
}

/** 解析 type 步：密码占位步／带字段定向形／裸形三态。 */
export function parseTypeStep(text: string): ParsedTypeStep {
  if (/password field/i.test(text)) return { password: true };
  const value = /"([^"]*)"/.exec(text)?.[1];
  const fieldQuoted = /into\s+"([^"]+)"/i.exec(text)?.[1];
  const fieldNamed = /into\s+the\s+(.+?)\s+field\b/i.exec(text)?.[1];
  const field = (fieldQuoted ?? fieldNamed)?.trim();
  return {
    password: false,
    ...(value !== undefined ? { value } : {}),
    ...(field ? { field } : {}),
  };
}

/** 从 observe 结果文本里抽文本框元素（[eN] textbox/searchbox "名"）：裸 type 步的唯一定位依据。 */
export function textFieldRefsFromObserve(observeText: string): { ref: string; name: string }[] {
  const out: { ref: string; name: string }[] = [];
  for (const line of String(observeText || "").split(/\r?\n/)) {
    const m = /\[e(\d+)\]\s+(textbox|searchbox)(?:\s+"([^"]*)")?/.exec(line);
    if (m) out.push({ ref: `e${m[1]}`, name: (m[3] ?? "").trim() });
  }
  return out;
}

/** key 步的按键文本：Press Enter → "Enter"。 */
export function parsePressKey(text: string): string {
  return text.replace(/^Press\s+/i, "").trim();
}

/** scroll 步的位移：Scroll by N / Scroll down（+600）/ Scroll up（−600）；解析不出返回 undefined。 */
export function parseScrollDelta(text: string): number | undefined {
  const by = /by\s+(-?\d+)/i.exec(text);
  if (by) return Number(by[1]);
  if (/\bdown\b/i.test(text)) return 600;
  if (/\bup\b/i.test(text)) return -600;
  return undefined;
}

function firstLine(text: string): string {
  return String(text || "").split(/\r?\n/)[0]?.trim().slice(0, 160) ?? "";
}

function outcomeNote(outcome: ToolOutcome): { ok: boolean; note?: string } {
  if (outcome.status === "ok") return { ok: true };
  const code = outcome.code ? `${outcome.status}/${outcome.code}` : outcome.status;
  return { ok: false, note: `${code}: ${firstLine(outcome.text)}` };
}

/**
 * 生产执行面工厂：invoke 注入工具管线（治理全链），actor 固定
 * 为装配侧的服务身份（试跑是系统动作不是某个用户在聊天）；步
 * 骤失败不抛、逐条回 {ok:false, note}——runSkillTestRun 的既有
 * 约定是失败不中断、逐条记完，本实现照此语义。
 */
export function createPipelineStepExecutor(options: {
  invoke: PipelineInvoke;
  actor?: { userId?: string; botId?: string };
  sessionIdFor?: (skillName: string) => string;
}): SkillStepExecutor {
  const sessionIdFor =
    options.sessionIdFor ??
    ((skillName: string) => `skill-replay-${skillName.replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "") || "skill"}`);
  return async (step, ctx) => {
    const sessionId = sessionIdFor(ctx.skillName);
    const call = (name: string, args: Record<string, unknown>) =>
      options.invoke(name, args, {
        sessionId,
        ...(options.actor ? { actor: options.actor } : {}),
      });
    const sensitive = isSensitiveStep(step);
    const sensitiveArgs = sensitive
      ? { sensitive: true, label: `Skill test-run step: ${step.text}`.slice(0, 120) }
      : {};
    switch (step.kind) {
      case "navigate": {
        const url = step.url ?? /^Go to\s+(\S+)/i.exec(step.text)?.[1];
        if (!url) return { ok: false, note: "navigate step has no URL to open" };
        return outcomeNote(await call("browser_navigate", { url }));
      }
      case "click": {
        const name = parseClickName(step.text);
        if (!name) {
          return {
            ok: false,
            note: "click step has no element label — coordinate-only steps cannot be replayed through the governed browser_act tool; re-record or edit the step to name the element",
          };
        }
        return outcomeNote(await call("browser_act", { kind: "click", name, ...sensitiveArgs }));
      }
      case "type": {
        const parsed = parseTypeStep(step.text);
        if (parsed.password) {
          return {
            ok: false,
            note: "password step is never replayed: recordings do not store the value, and real credentials only ever go through the vault (browser_login) — a human must handle this step",
          };
        }
        if (parsed.value === undefined) {
          return { ok: false, note: "type step has no quoted value to type" };
        }
        if (parsed.field) {
          return outcomeNote(
            await call("browser_act", { kind: "type", name: parsed.field, text: parsed.value, ...sensitiveArgs }),
          );
        }
        const observed = await call("browser_observe", {});
        if (observed.status !== "ok") return outcomeNote(observed);
        const fields = textFieldRefsFromObserve(observed.text);
        if (fields.length !== 1) {
          return {
            ok: false,
            note: `type step names no field and the page has ${fields.length} text fields — refusing to guess which one takes the value`,
          };
        }
        const target = fields[0] as { ref: string; name: string };
        const typed = outcomeNote(
          await call("browser_act", { kind: "type", ref: target.ref, text: parsed.value, ...sensitiveArgs }),
        );
        return typed.ok
          ? { ok: true, note: `typed into the page's only text field${target.name ? ` "${target.name}"` : ""}` }
          : typed;
      }
      case "key": {
        const key = parsePressKey(step.text);
        if (!key) return { ok: false, note: "key step names no key to press" };
        return outcomeNote(await call("browser_act", { kind: "press", text: key, ...sensitiveArgs }));
      }
      case "scroll": {
        const deltaY = parseScrollDelta(step.text);
        if (deltaY === undefined) {
          return { ok: false, note: "scroll step has no parseable amount (expected 'Scroll by N', 'Scroll down' or 'Scroll up')" };
        }
        return outcomeNote(await call("browser_act", { kind: "scroll", deltaY, ...sensitiveArgs }));
      }
      default:
        return {
          ok: false,
          note: "step is not in a recorded action shape (Go to / Click / Type / Press / Scroll) — cannot be replayed",
        };
    }
  };
}
