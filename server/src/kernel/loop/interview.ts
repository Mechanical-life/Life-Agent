// 需求盘问对齐（T-84 第二波批四，W2-04 / P-马22）：复杂任务动
// 手前逐分支盘问（目标/边界/禁区/验收/范围/成本），问完把决定
// 确定性渲染进任务文本、生成 W2-03 计划卡交棒干跑预览。治理从
// 「事后批」（审批面）与「事前全景」（计划卡）再往前补一格
// 「源头问透」。纪律（设计 §2 定死，docs/protocol.md §17）：
// - 触发判据是纯函数＋框架可观测量：mode 覆盖（用户决定）∨
//   S1 钱面（与 W2-02 报价门同一阈值）∨ S2 规格面（任务文本
//   长度）。模型在判据里没有任何一票——判据不读模型输出，
//   生成问题发生在判据之后。
// - 只问会改变执行的问题：每题必须自述 impact（影响面）、每
//   选项必须自述 effect（选它改变什么），无自述者校验不过、
//   构造上不存在；事实性问题靠生成指令硬禁（能查的不许问）。
// - 跳过留痕：整场跳过与逐题跳过都落事件、入 brief 的未决段
//   （UNDECIDED），不许把没问成的分支当已确认。
// - 花费分账：生成问题的引擎花费单列 interviewCostUsd，永不
//   入 run 账（与 planningCostUsd 同纪律）。
import { createHash } from "node:crypto";
import { isPlainObject } from "../../runtime/is-plain-object.js"; /* D75 */
import { parseJsonObjectOutput } from "../../access/json-output.js";
import { stableStringify } from "../../tools/validate.js";
import { compareStrings, stringOrEmpty } from "../../runtime/value-checks.js"; /* D168+D179 */
import { trimLowerCase } from "../../runtime/trim-lower-case.js"; /* D245 */
import { newMap } from "../../runtime/new-map.js"; /* D258 */
import { sliceZeroSixteen } from "../../runtime/slice-zero-sixteen.js"; /* D308 */

/** 盘问题数上限：盘问是问透不是问烦。 */
export const MAX_INTERVIEW_QUESTIONS = 8;
/** S2 规格面阈值：任务文本达到此长度（字符）即触发盘问。 */
export const INTERVIEW_LONG_TASK_CHARS = 400;

/** 盘问分支：清单四支（目标/边界/禁区/验收）＋执行两支（范围/成本）。 */
export type InterviewBranch =
  | "goal"
  | "boundary"
  | "forbidden"
  | "acceptance"
  | "scope"
  | "cost";

const INTERVIEW_BRANCHES: readonly InterviewBranch[] = [
  "goal",
  "boundary",
  "forbidden",
  "acceptance",
  "scope",
  "cost",
];

export interface InterviewOption {
  /** 题内位置 id（o1…），校验时按位置重编。 */
  id: string;
  /** 人话选项（非空，≤200 字）。 */
  label: string;
  /** 选它会怎样改变执行（非空，≤200 字）——无自述后果的选项不存在。 */
  effect: string;
}

export interface InterviewQuestion {
  /** 记录内位置 id（q1…qN），校验时按位置重编。 */
  id: string;
  branch: InterviewBranch;
  /** 问题正文（非空，≤500 字）。 */
  question: string;
  /** 影响面：答案会改变执行的什么（非空，≤500 字）——验收口径的落点。 */
  impact: string;
  options: InterviewOption[];
  /** 推荐项（grilling 口径：每题带推荐答案），必须 ∈ options。 */
  recommendedOptionId: string;
  /** 是否接受选项外的自由文本答案。 */
  allowFreeText: boolean;
}

export interface InterviewAnswer {
  questionId: string;
  /** 与 text 二选一（skipped 时皆无）——同时给是非法形态。 */
  optionId?: string;
  /** 仅当题面 allowFreeText 时合法（非空，≤500 字）。 */
  text?: string;
  skipped: boolean;
}

export type InterviewStatus = "open" | "completed" | "skipped";

/** 盘问判据结果（落记录与 gate 事件：为什么问/为什么不问都可审计）。 */
export interface InterviewGate {
  reasons: string[];
  /** 信号路径才有（mode 短路不估）；与同参 estimateRunCost 逐位同。 */
  expectedUsd?: number;
  /** S1 钱面信号本轮是否在岗（部署没画钱线时为 false，明示可审计）。 */
  s1Active: boolean;
  quoteThresholdUsd?: number;
  taskChars: number;
}

/** 盘问记录（docs §17；本体在协议面进程内记录表，与 plans 卡表同寿命）。 */
export interface Interview {
  interviewId: string;
  sessionId: string;
  task: string;
  taskKind: "coding" | "general";
  frugal: boolean;
  gate: InterviewGate;
  questions: InterviewQuestion[];
  /** answers 端点全覆盖校验后落（完成前可覆盖重提）。 */
  answers: InterviewAnswer[];
  status: InterviewStatus;
  /** 生成问题的引擎花费（美元，已发生）：单列在记录上，永不入 run 账。 */
  interviewCostUsd: number;
  /** complete/skip 建卡后回填（交棒凭据）。 */
  planId?: string;
  createdAt: number;
  updatedAt: number;
}

export type InterviewMode = "auto" | "always" | "never";

/**
 * 盘问触发判据（纯函数——同输入恒同输出）：mode 覆盖先于一切
 * 信号；auto 下 needed ⟺ S1（钱面：expectedUsd ≥ quoteThresholdUsd，
 * 阈值未设时 S1 不在岗）∨ S2（规格面：taskChars ≥ 400）。输入全
 * 部是框架可观测量（请求体 mode、W2-02 预估、装配策略阈值、任务
 * 文本长度），不读任何模型输出。
 */
export function evaluateInterviewGate(input: {
  mode: InterviewMode;
  expectedUsd?: number;
  quoteThresholdUsd?: number;
  taskChars: number;
}): InterviewGate & { needed: boolean } {
  // loop96: mode arrives from a request body — "NEVER"/" never " must
  // still decline (it fell through to auto and interviewed anyway);
  // NaN/negative thresholds made S1 report active yet never/always
  // fire. Non-finite or negative money/chars are treated as unset/0.
  const mode = trimLowerCase(String(input.mode ?? "").normalize("NFKC"));
  const threshold =
    typeof input.quoteThresholdUsd === "number" &&
    Number.isFinite(input.quoteThresholdUsd) &&
    input.quoteThresholdUsd >= 0
      ? input.quoteThresholdUsd
      : undefined;
  const expected =
    typeof input.expectedUsd === "number" &&
    Number.isFinite(input.expectedUsd) &&
    input.expectedUsd >= 0
      ? input.expectedUsd
      : undefined;
  const taskChars =
    typeof input.taskChars === "number" && Number.isFinite(input.taskChars)
      ? Math.max(0, Math.floor(input.taskChars))
      : 0;
  const s1Active = threshold !== undefined;
  const base: InterviewGate = {
    reasons: [],
    s1Active,
    ...(threshold !== undefined ? { quoteThresholdUsd: threshold } : {}),
    taskChars,
  };
  if (mode === "always") {
    return { ...base, reasons: ["requested"], needed: true };
  }
  if (mode === "never") {
    return { ...base, reasons: ["declined"], needed: false };
  }
  const reasons: string[] = [];
  if (s1Active && expected !== undefined && expected >= threshold!) {
    reasons.push("cost-over-quote-threshold");
  }
  if (taskChars >= INTERVIEW_LONG_TASK_CHARS) {
    reasons.push("long-spec");
  }
  return {
    ...base,
    ...(expected !== undefined ? { expectedUsd: expected } : {}),
    reasons,
    needed: reasons.length > 0,
  };
}

export type InterviewQuestionsVerdict =
  | { ok: true; questions: InterviewQuestion[] }
  | { ok: false; issues: string[] };

/**
 * 问题校验＋规范化（生成面单一实现）：逐项响亮拒绝、不静默修
 * 补——题数 1–8、branch 枚举内、question/impact 非空、options
 * 2–4 且 label/effect 非空、recommendedOptionId 必须在选项内。
 * id 按位置重编（题 q1…、选项 o1…），答案只引用规范化后的 id。
 */
export function validateInterviewQuestions(raw: unknown): InterviewQuestionsVerdict {
  const issues: string[] = [];
  if (!Array.isArray(raw)) {
    return { ok: false, issues: ["questions must be an array"] };
  }
  if (raw.length === 0) {
    return { ok: false, issues: ["questions must not be empty (an interview with no questions is not an interview)"] };
  }
  if (raw.length > MAX_INTERVIEW_QUESTIONS) {
    issues.push(`questions must not exceed ${MAX_INTERVIEW_QUESTIONS} (got ${raw.length})`);
  }
  const questions: InterviewQuestion[] = [];
  raw.forEach((entry, index) => {
    const at = `questions[${index}]`;
    if (!isPlainObject(entry)) {
      issues.push(`${at} must be an object`);
      return;
    }
    for (const key of Object.keys(entry)) {
      if (
        key !== "branch" &&
        key !== "question" &&
        key !== "impact" &&
        key !== "options" &&
        key !== "recommendedOptionId" &&
        key !== "allowFreeText"
      ) {
        issues.push(`${at} has unknown key "${key}"`);
      }
    }
    const branch = entry.branch;
    if (typeof branch !== "string" || !INTERVIEW_BRANCHES.includes(branch as InterviewBranch)) {
      issues.push(`${at}.branch must be one of ${INTERVIEW_BRANCHES.join("/")}`);
      return;
    }
    const question = entry.question;
    if (typeof question !== "string" || !question.trim()) {
      issues.push(`${at}.question must be a non-empty string`);
      return;
    }
    if ([...question].length > 500) {
      issues.push(`${at}.question must be at most 500 characters`);
      return;
    }
    const impact = entry.impact;
    if (typeof impact !== "string" || !impact.trim()) {
      issues.push(`${at}.impact must be a non-empty string (every question must state what its answer changes)`);
      return;
    }
    if ([...impact].length > 500) {
      issues.push(`${at}.impact must be at most 500 characters`);
      return;
    }
    const rawOptions = entry.options;
    if (!Array.isArray(rawOptions) || rawOptions.length < 2 || rawOptions.length > 4) {
      issues.push(`${at}.options must be an array of 2 to 4 options`);
      return;
    }
    const options: InterviewOption[] = [];
    let optionsOk = true;
    rawOptions.forEach((rawOption, optionIndex) => {
      const oat = `${at}.options[${optionIndex}]`;
      if (!isPlainObject(rawOption)) {
        issues.push(`${oat} must be an object`);
        optionsOk = false;
        return;
      }
      for (const key of Object.keys(rawOption)) {
        if (key !== "label" && key !== "effect") {
          issues.push(`${oat} has unknown key "${key}"`);
        }
      }
      const label = rawOption.label;
      if (typeof label !== "string" || !label.trim()) {
        issues.push(`${oat}.label must be a non-empty string`);
        optionsOk = false;
        return;
      }
      if ([...label].length > 200) {
        issues.push(`${oat}.label must be at most 200 characters`);
        optionsOk = false;
        return;
      }
      const effect = rawOption.effect;
      if (typeof effect !== "string" || !effect.trim()) {
        issues.push(`${oat}.effect must be a non-empty string (every option must state what choosing it changes)`);
        optionsOk = false;
        return;
      }
      if ([...effect].length > 200) {
        issues.push(`${oat}.effect must be at most 200 characters`);
        optionsOk = false;
        return;
      }
      options.push({ id: `o${optionIndex + 1}`, label, effect });
    });
    if (!optionsOk) return;
    // loop96: identical option labels make the user's pick ambiguous
    // in the brief (label is what gets rendered as the decision).
    const labelKeys = options.map((option) =>
      trimLowerCase(option.label.normalize("NFKC")),
    );
    if (new Set(labelKeys).size !== labelKeys.length) {
      issues.push(`${at}.options must not repeat a label`);
      return;
    }
    const recommendedRaw = entry.recommendedOptionId;
    // loop96: model shape tolerance — "O1"/" o1"/fullwidth/bare "1".
    const recommended =
      typeof recommendedRaw === "string"
        ? (() => {
            const folded = trimLowerCase(recommendedRaw.normalize("NFKC"));
            return /^\d+$/.test(folded) ? `o${folded}` : folded;
          })()
        : recommendedRaw;
    // 推荐项按「模型给的序号语义」校验：模型以 o1… 序号指称选项
    // （生成指令钉死此约定），规范化后序号即最终 id。
    if (
      typeof recommended !== "string" ||
      !options.some((option) => option.id === recommended)
    ) {
      issues.push(`${at}.recommendedOptionId must name one of the option ids (o1..o${options.length})`);
      return;
    }
    if (entry.allowFreeText !== undefined && typeof entry.allowFreeText !== "boolean") {
      issues.push(`${at}.allowFreeText must be a boolean`);
      return;
    }
    questions.push({
      id: `q${index + 1}`,
      branch: branch as InterviewBranch,
      question,
      impact,
      options,
      recommendedOptionId: recommended,
      allowFreeText: entry.allowFreeText === true,
    });
  });
  // loop96: the same question twice asks the user to decide twice
  // and renders two possibly-conflicting decisions into the brief.
  const questionKeys = questions.map((question) =>
    trimLowerCase(question.question.normalize("NFKC")),
  );
  if (new Set(questionKeys).size !== questionKeys.length) {
    issues.push("questions must not repeat the same question");
  }
  if (issues.length) return { ok: false, issues };
  return { ok: true, questions };
}

export type InterviewAnswersVerdict =
  | { ok: true; answers: InterviewAnswer[] }
  | { ok: false; code: "interview-answers-incomplete" | "interview-answer-invalid"; issues: string[] };

/**
 * 答案整表校验（answers 端点单一实现）：全覆盖（每题恰一条、
 * 无未知/重复）＋单条形态三选一（skipped／optionId／自由文本，
 * optionId 与 text 不许并给）。覆盖问题与形态问题分开报错码，
 * 整表通过才落账（原子）。返回的 answers 按题序排列。
 */
export function validateInterviewAnswers(
  questions: readonly InterviewQuestion[],
  raw: unknown,
): InterviewAnswersVerdict {
  if (!Array.isArray(raw)) {
    return { ok: false, code: "interview-answers-incomplete", issues: ["answers must be an array"] };
  }
  const coverageIssues: string[] = [];
  const byId = new Map<string, Record<string, unknown>>();
  for (const entry of raw) {
    if (!isPlainObject(entry) || typeof entry.questionId !== "string") {
      coverageIssues.push("each answer must be an object with a questionId string");
      continue;
    }
    if (byId.has(entry.questionId)) {
      coverageIssues.push(`duplicate answer for "${entry.questionId}"`);
      continue;
    }
    byId.set(entry.questionId, entry);
  }
  const known = new Set(questions.map((question) => question.id));
  for (const id of byId.keys()) {
    if (!known.has(id)) coverageIssues.push(`answer for unknown question "${id}"`);
  }
  for (const question of questions) {
    if (!byId.has(question.id)) coverageIssues.push(`missing answer for question "${question.id}"`);
  }
  if (coverageIssues.length) {
    return { ok: false, code: "interview-answers-incomplete", issues: coverageIssues };
  }
  const issues: string[] = [];
  const answers: InterviewAnswer[] = [];
  for (const question of questions) {
    const entry = byId.get(question.id)!;
    const at = `answer for "${question.id}"`;
    for (const key of Object.keys(entry)) {
      if (key !== "questionId" && key !== "optionId" && key !== "text" && key !== "skipped") {
        issues.push(`${at} has unknown key "${key}"`);
      }
    }
    const skipped = entry.skipped === true;
    const optionId = entry.optionId;
    const text = entry.text;
    if (entry.skipped !== undefined && typeof entry.skipped !== "boolean") {
      issues.push(`${at}.skipped must be a boolean`);
      continue;
    }
    if (skipped) {
      if (optionId !== undefined || text !== undefined) {
        issues.push(`${at} is skipped but also carries an answer (a skipped question has no answer)`);
        continue;
      }
      answers.push({ questionId: question.id, skipped: true });
      continue;
    }
    if (optionId !== undefined && text !== undefined) {
      issues.push(`${at} carries both optionId and text (choose one: a listed option or a free-text answer)`);
      continue;
    }
    if (optionId !== undefined) {
      if (typeof optionId !== "string" || !question.options.some((option) => option.id === optionId)) {
        issues.push(`${at}.optionId must name one of the question's options`);
        continue;
      }
      answers.push({ questionId: question.id, optionId, skipped: false });
      continue;
    }
    if (text !== undefined) {
      if (!question.allowFreeText) {
        issues.push(`${at} gives free text but the question does not allow free-text answers`);
        continue;
      }
      if (typeof text !== "string" || !text.trim()) {
        issues.push(`${at}.text must be a non-empty string`);
        continue;
      }
      if ([...text].length > 500) {
        issues.push(`${at}.text must be at most 500 characters`);
        continue;
      }
      answers.push({ questionId: question.id, text, skipped: false });
      continue;
    }
    issues.push(`${at} has neither optionId, text, nor skipped (every question must be answered or explicitly skipped)`);
  }
  if (issues.length) {
    return { ok: false, code: "interview-answer-invalid", issues };
  }
  return { ok: true, answers };
}

/** 答复状态摘要：对落账 answers 全表的稳定摘要（审计对账凭据）。 */
export function answersDigest(answers: readonly InterviewAnswer[]): string {
  // loop96: digest the answer SET — caller order must not change the
  // audit fingerprint of the same decisions.
  const sorted = [...answers].sort((a, b) =>
    compareStrings(a.questionId, b.questionId), /* D168 */
  );
  return sliceZeroSixteen(createHash("sha256").update(stableStringify(sorted)).digest("hex"), 0, 16);
}

/** 盘问生成失败（解析/校验两轮不过）：响亮抛出，永不降级成无盘问直跑。 */
export class InterviewProposalError extends Error {
  readonly code = "interview-invalid";
  readonly issues: string[];
  constructor(issues: string[]) {
    super(`interview proposal invalid: ${issues.join("; ")}`);
    this.name = "InterviewProposalError";
    this.issues = issues;
  }
}

/**
 * 从模型输出里取盘问 JSON（与 parsePlanProposalText 同法）。
 * T-230 U2 容错解析接入：严格路容忍围栏/散文包裹，语法小伤先
 * 确定性修复，修不好回 issues（由 proposeInterview 回喂重试一次）。
 */
export function parseInterviewProposalText(
  text: string,
): { ok: true; rawQuestions: unknown } | { ok: false; issues: string[] } {
  const result = parseJsonObjectOutput(text);
  if (!result.ok) {
    return {
      ok: false,
      issues: result.issues.map((issue) =>
        issue.replace(/^output/, "interview output").replace("in the output", "in the interview output"),
      ),
    };
  }
  const parsed = result.value;
  if (!("questions" in parsed)) {
    return { ok: false, issues: ["interview output lacks a \"questions\" field"] };
  }
  return { ok: true, rawQuestions: parsed.questions };
}

/** 提问调用指令（拼在循环系统提示之后）：只出问题、不执行、不预设解法。 */
export const INTERVIEW_INSTRUCTIONS = [
  "",
  "[Interview mode] Do NOT execute anything and do NOT propose a plan. Before this task is planned, interview the user: produce the decision questions whose answers would change how the task is executed, as a JSON object.",
  "Output ONLY this JSON shape, with no prose around it:",
  "{\"questions\":[{\"branch\":\"goal|boundary|forbidden|acceptance|scope|cost\",\"question\":\"<one decision question>\",\"impact\":\"<what the answer changes about the execution>\",\"options\":[{\"label\":\"<choice>\",\"effect\":\"<what choosing it changes>\"}],\"recommendedOptionId\":\"o1\",\"allowFreeText\":false}]}",
  "Rules:",
  "- Ask ONLY decisions: questions whose answer changes the goal, the boundaries, the forbidden zone, the acceptance bar, the scope, or the cost of the work. If an answer would not change anything, do not ask it.",
  "- NEVER ask for facts that can be looked up (file contents, history, documentation, current state) — lookups are the agent's job, not the user's.",
  "- Do not ask solution questions (which tool, which command, which library) — that is planning, not interviewing. Ask about outcomes and limits, not mechanisms.",
  "- Every question states its impact (what the answer changes); every option states its effect (what choosing it changes). No exceptions.",
  "- Give 2 to 4 options per question and mark one as recommendedOptionId (o1 is the first option). Set allowFreeText true only when the real answer may not be among the options.",
  "- At most 8 questions. Cover only the branches this task genuinely has; do not pad.",
].join("\n");

/** 自由文本答案入 brief 前的转义：换行折叠、引号/反斜杠转义，防伪造 brief 段落。 */
function escapeBriefText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/"/g, "\\\"").replace(/[\r\n]+/g, " ");
}

/** loop96: fold model-shaped brief fields (newline forgery). */
function briefOneLine(text: string): string {
  return stringOrEmpty(text).replace(/[\r\n]+/g, " ");
}

/**
 * 盘问简报的确定性渲染（交棒文本）：任务原文＋已决段＋未决段。
 * 同 interview＋同 answers 逐字恒同（无时间戳、无随机序，题目与
 * 答案都按题序）。已决逐题带选定项与其 effect；未决（逐题跳过
 * 或整场跳过）逐题带 UNDECIDED 限定与 impact——没问成的分支是
 * 「未定」，不是「已确认」，更不是「不要做」。
 */
export function interviewBriefText(input: {
  interviewId: string;
  task: string;
  questions: readonly InterviewQuestion[];
  answers: readonly InterviewAnswer[];
  wholeSkipped?: boolean;
}): string {
  const answerById = newMap(input.answers.map((answer) => [answer.questionId, answer]));
  const decided: string[] = [];
  const undecided: string[] = [];
  for (const question of input.questions) {
    const answer = answerById.get(question.id);
    const head = `Q(${question.branch}) ${briefOneLine(question.question)}`;
    if (!answer || answer.skipped) {
      undecided.push(
        `${head} -> SKIPPED by user (UNDECIDED — not a confirmed decision; impact: ${briefOneLine(question.impact)})`,
      );
      continue;
    }
    if (answer.optionId !== undefined) {
      const option = question.options.find((candidate) => candidate.id === answer.optionId);
      if (!option) {
        // loop96: an answer naming no real option is not a decision.
        undecided.push(
          `${head} -> SKIPPED by user (UNDECIDED — not a confirmed decision; impact: ${briefOneLine(question.impact)})`,
        );
        continue;
      }
      decided.push(`${head} -> ${briefOneLine(option.label)} (effect: ${briefOneLine(option.effect)})`);
    } else {
      decided.push(`${head} -> "${escapeBriefText(answer.text ?? "")}" (free-text answer)`);
    }
  }
  const lines: string[] = [input.task, ""];
  if (input.wholeSkipped) {
    lines.push(
      `[Interview ${briefOneLine(input.interviewId)} — user skipped the pre-flight interview; proceed on the task text alone]`,
    );
  } else {
    lines.push(`[Interview ${briefOneLine(input.interviewId)} — decisions made before planning]`);
    lines.push(...decided);
  }
  if (undecided.length) {
    lines.push("[Undecided branches — do not assume answers]");
    lines.push(...undecided);
  }
  return lines.join("\n");
}
