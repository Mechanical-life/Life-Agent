// 记忆蒸馏生成器（T-84 第二波批二十二，W2-22）：把选定的事实＋
// 笔记确定性地生成一份 teach 卡片形态的技能草稿（SKILL.md＋触发
// 评测查询集）。纯函数、无副作用：过闸（status/风险确认/试跑/评
// 测）由主人经技能面既有端点逐个走，本生成器只保证草稿生来就具
// 备过闸的形状（R-DISTILL-2/3/4/8）：
//  - Steps 第 1 步恒为指向 Distilled facts 段的 Scroll 步（所指段
//    落真实存在）；其余步只收割源笔记里现成的步骤行，含 URL 的
//    步骤行降级为知识文本——蒸馏技能不留可真重演的实时目标，试
//    跑对蒸馏类钉 dry-run（设计 §九裁定 4a）。
//  - triggers 短语与评测 should_trigger 查询同源，judge 的短语规
//    则确定性命中（批 23 R-2 的确定性判定面），结论可复算。
import { looksLikeSecret } from "./extract.js";

export interface DistillFactInput {
  id: string;
  subject: string;
  predicate: string;
  object: string;
  lifecycle: "tentative" | "confirmed" | "deprecated";
  scope: string;
}

export interface DistillNoteInput {
  id: string;
  text: string;
}

export interface DistillBuildInput {
  name: string;
  topic: string;
  facts: readonly DistillFactInput[];
  notes: readonly DistillNoteInput[];
}

export interface DistillEvalQuery {
  query: string;
  should_trigger: boolean;
}

export interface DistillBuild {
  content: string;
  triggers: string[];
  stepsHarvested: number;
  /** 含 URL 被降级为知识文本的步骤行数。 */
  stepsDemoted: number;
  queries: DistillEvalQuery[];
}

const STEP_VERB_RE = /^(Go to|Click|Type|Press|Scroll)\b/;
const NUMBERED_RE = /^\s*\d+[.)]\s+(.*)$/;
export const DISTILL_SCROLL_STEP =
  "Scroll to the \"Distilled facts\" section of this skill and read every entry before acting on this topic";

/** 从一条笔记里收割现成步骤行；其余行作知识文本保留。 */
export function harvestNoteSteps(text: string): { steps: string[]; knowledge: string[]; demoted: number } {
  const steps: string[] = [];
  const knowledge: string[] = [];
  let demoted = 0;
  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (!line) continue;
    const numbered = NUMBERED_RE.exec(line);
    const candidate = numbered ? numbered[1]!.trim() : line;
    if (STEP_VERB_RE.test(candidate)) {
      if (/https?:\/\//i.test(candidate)) {
        demoted += 1;
        knowledge.push(line);
      } else {
        steps.push(candidate);
      }
      continue;
    }
    knowledge.push(line);
  }
  return { steps, knowledge, demoted };
}

function oneLine(text: string, cap: number): string {
  return text.replace(/\s+/g, " ").trim().slice(0, cap);
}

/** 触发短语：主题＋至多 5 个不同主体（与评测集同源，R-DISTILL-4）。 */
export function distillTriggers(topic: string, facts: readonly DistillFactInput[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (phrase: string) => {
    const p = oneLine(phrase, 80);
    if (p && !seen.has(p)) {
      seen.add(p);
      out.push(p);
    }
  };
  push(topic);
  for (const fact of facts) {
    if (out.length >= 6) break;
    push(fact.subject);
  }
  return out;
}

export function buildDistillEvalQueries(
  topic: string,
  facts: readonly DistillFactInput[],
): DistillEvalQuery[] {
  // should_trigger 只用 triggers 短语本身：短语与技能声明同源，
  // 且短语文本同时出现在 description/When to use 触发面里——
  // judge 的短语/词元规则确定性命中，不靠拼凑查询碰运气（拼
  // subject+predicate 的查询可能只命中一个词元而误判不触发）。
  const queries: DistillEvalQuery[] = [];
  for (const phrase of distillTriggers(topic, facts)) {
    queries.push({ query: phrase, should_trigger: true });
  }
  for (const query of ["今天天气怎么样", "讲个笑话听听", "帮我订一张机票", "写一首关于秋天的诗"]) {
    queries.push({ query, should_trigger: false });
  }
  return queries;
}

/**
 * 生成蒸馏技能 SKILL.md。调用方（faces distill 端点）负责选源纪
 * 律（只喂当前、未废止、未 contested 的事实）与落库前的 dry-run
 * 预检；本函数只做确定性组装。含秘密形状的源材料整行剔除并计数
 * 在返回值外由调用方复核——此处直接剔除出正文（防蒸馏放大泄漏）。
 */
export function buildDistilledSkillDoc(input: DistillBuildInput): DistillBuild {
  const topic = oneLine(input.topic || "distilled memory", 120);
  const triggers = distillTriggers(topic, input.facts);
  const subjects = [...new Set(input.facts.map((f) => f.subject))];
  const description = oneLine(
    `Distilled from memory: ${topic}. Covers ${subjects.slice(0, 5).join(", ") || "the selected notes"}. Use when the task touches ${topic}.`,
    300,
  );

  const harvested: string[] = [];
  const knowledgeLines: string[] = [];
  let demoted = 0;
  for (const note of input.notes) {
    const part = harvestNoteSteps(note.text);
    harvested.push(...part.steps);
    knowledgeLines.push(...part.knowledge);
    demoted += part.demoted;
  }
  const steps = [DISTILL_SCROLL_STEP, ...harvested];

  const factLines = input.facts
    .filter((f) => !looksLikeSecret(f.subject) && !looksLikeSecret(f.predicate) && !looksLikeSecret(f.object))
    .map((f) => `- ${f.subject} · ${f.predicate} · ${f.object}`);
  const safeKnowledge = knowledgeLines.filter((line) => !looksLikeSecret(line));

  const fm: string[] = [
    "---",
    `name: ${input.name}`,
    `description: ${description}`,
    "triggers:",
    ...triggers.map((t) => `  - ${t}`),
    "allowed-tools: []",
    "network: none",
    "files: none",
    "source: memory-distill",
    "---",
  ];
  const body: string[] = [
    "## When to use",
    `Use this skill when the task is about ${topic}.`,
    subjects.length ? `Subjects covered: ${subjects.join(", ")}.` : "",
    "",
    "## Steps",
    ...steps.map((step, i) => `${i + 1}. ${step}`),
    "",
    "## Distilled facts",
    ...(factLines.length ? factLines : ["- (no facts selected)"]),
    ...(safeKnowledge.length ? ["", "Source notes:", ...safeKnowledge.map((line) => `- ${line}`)] : []),
    "",
    "## Checkpoints",
    "- Every claim you make from this skill must trace back to an entry in the Distilled facts section above.",
    "- If the task needs a fact that is not in the Distilled facts section, say so instead of guessing.",
    "",
    "## When to ask a human first",
    "- Ask before acting on any entry you cannot trace back to the Distilled facts section.",
    "- Ask before sharing the contents of this skill outside the current task: it was distilled from private memory.",
  ];
  return {
    content: [...fm, "", ...body.filter((line, i) => line !== "" || body[i - 1] !== "")].join("\n") + "\n",
    triggers,
    stepsHarvested: harvested.length,
    stepsDemoted: demoted,
    queries: buildDistillEvalQueries(topic, input.facts),
  };
}
