// 技能 Test 试跑（G-62 余项②）：teach 草稿启用前先试跑一遍。
// 试跑的对象是步骤段——录制草稿的步骤是具体的浏览器动作形状
// （Go to / Click / Type / Press / Scroll），可被逐条重演。执行
// 面是注入缝 SkillStepExecutor（装配侧接沙箱浏览器实现真实重
// 演）；未注入执行面时走内置 dry-run：只做形状与安全校验（步
// 骤可解析、跳转 URL 合法、正文不含被写死的秘密形状），结果逐
// 条标 simulated——dry-run 过关不冒充真实执行过（诚实标注）。
// 试跑结论与内容绑定在 store 侧（版本＋内容指纹，与风险确认同
// 一把钥匙）：草稿内容一改，旧试跑结论自动不再算数。

import { redactSecrets } from "../kernel/redact.js";
import { parseTeachCardSections } from "./teach.js";

export type TeachStepKind = "navigate" | "click" | "type" | "key" | "scroll" | "unknown";

export interface TeachStep {
  /** 步骤段内的序号（自 1 起，按文档顺序）。 */
  index: number;
  text: string;
  kind: TeachStepKind;
  url?: string;
}

/** 从技能正文的步骤段抽出编号步骤（旧草稿与四段卡草稿同形状）。 */
export function extractTeachSteps(content: string): TeachStep[] {
  let body = String(content || "");
  // 入参可能是整份 SKILL.md（带 frontmatter）也可能只是正文。
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(body);
  if (fm) body = body.slice(fm[0].length);
  const sections = parseTeachCardSections(body);
  // 有段落结构时只认步骤段；整份正文没有任何 ## 段落时才全文找编号行。
  const stepsText = sections.steps || (/^##\s+/m.test(body) ? "" : body);
  const steps: TeachStep[] = [];
  for (const line of stepsText.split(/\r?\n/)) {
    const m = /^\s*(\d+)[.)]\s+(.+?)\s*$/.exec(line);
    if (!m) continue;
    const text = m[2] as string;
    const step: TeachStep = { index: steps.length + 1, text, kind: "unknown" };
    if (/^Go to\s+/i.test(text)) {
      step.kind = "navigate";
      step.url = text.replace(/^Go to\s+/i, "").trim();
    } else if (/^Click\b/i.test(text)) step.kind = "click";
    else if (/^Type\b/i.test(text)) step.kind = "type";
    else if (/^Press\b/i.test(text)) step.kind = "key";
    else if (/^Scroll\b/i.test(text)) step.kind = "scroll";
    steps.push(step);
  }
  return steps;
}

export interface StepRunOutcome {
  index: number;
  kind: TeachStepKind;
  text: string;
  /** passed＝真实执行通过；failed＝执行/校验失败；simulated＝dry-run 校验过、未真实执行。 */
  status: "passed" | "failed" | "simulated";
  note?: string;
}

/**
 * 步骤执行面（装配注入）：在沙箱里重演一步，返回是否成功。
 * 抛错按失败计（试跑就是来暴露失败的，不许吞）。
 */
export type SkillStepExecutor = (
  step: TeachStep,
  ctx: { skillName: string },
) => Promise<{ ok: boolean; note?: string }> | { ok: boolean; note?: string };

export interface SkillTestRunResult {
  /** sandbox＝注入执行面真实重演；dry-run＝内置校验（结果含 simulated 条目）。 */
  mode: "sandbox" | "dry-run";
  steps: StepRunOutcome[];
  /** 无失败条目且至少有一步才算过；零步骤的「试跑」不存在。 */
  passed: boolean;
  /** 模式说明（dry-run 时明说未真实执行——呈现面不许省这一句）。 */
  note: string;
  ranAt: number;
}

const DRY_RUN_NOTE = "dry-run: steps were validated for shape and safety only — nothing was executed";

/** 内置 dry-run 单步校验（确定性，无副作用、不出网）。 */
function dryRunStep(step: TeachStep): StepRunOutcome {
  const base = { index: step.index, kind: step.kind, text: step.text };
  if (step.kind === "unknown") {
    return {
      ...base,
      status: "failed",
      note: "step is not in a recorded action shape (Go to / Click / Type / Press / Scroll) — edit the draft into replayable steps",
    };
  }
  if (step.kind === "navigate") {
    let url: URL | undefined;
    try {
      url = new URL(step.url ?? "");
    } catch {
      url = undefined;
    }
    if (!url || (url.protocol !== "http:" && url.protocol !== "https:")) {
      return { ...base, status: "failed", note: `navigation target is not a valid http(s) URL: ${step.url ?? ""}` };
    }
  }
  if (redactSecrets(step.text) !== step.text) {
    return {
      ...base,
      status: "failed",
      note: "step text contains a secret-shaped value — secrets must never be written into a skill; reference the vault instead",
    };
  }
  return { ...base, status: "simulated" };
}

/**
 * 跑一轮试跑：给了 executor 走沙箱重演（mode=sandbox，失败不
 * 中断、逐条记完）；没给走 dry-run。步骤为空直接不及格——没
 * 有步骤的草稿没什么可试跑的，放行它等于没跑。
 */
export async function runSkillTestRun(input: {
  skillName: string;
  content: string;
  executor?: SkillStepExecutor;
  now?: number;
}): Promise<SkillTestRunResult> {
  const steps = extractTeachSteps(input.content);
  const ranAt = input.now ?? Date.now();
  if (!steps.length) {
    return {
      mode: input.executor ? "sandbox" : "dry-run",
      steps: [],
      passed: false,
      note: "no replayable steps found in the skill's Steps section",
      ranAt,
    };
  }
  const outcomes: StepRunOutcome[] = [];
  if (input.executor) {
    for (const step of steps) {
      try {
        const r = await input.executor(step, { skillName: input.skillName });
        outcomes.push({
          index: step.index,
          kind: step.kind,
          text: step.text,
          status: r.ok ? "passed" : "failed",
          ...(r.note ? { note: r.note } : {}),
        });
      } catch (error) {
        outcomes.push({
          index: step.index,
          kind: step.kind,
          text: step.text,
          status: "failed",
          note: `executor error: ${(error as Error).message}`,
        });
      }
    }
    return {
      mode: "sandbox",
      steps: outcomes,
      passed: outcomes.every((o) => o.status === "passed"),
      note: "sandbox replay via the injected step executor",
      ranAt,
    };
  }
  for (const step of steps) outcomes.push(dryRunStep(step));
  return {
    mode: "dry-run",
    steps: outcomes,
    passed: outcomes.every((o) => o.status !== "failed"),
    note: DRY_RUN_NOTE,
    ranAt,
  };
}
