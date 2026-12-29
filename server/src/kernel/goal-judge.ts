// 按目标语义判官（T-84 第二波批二十九，W2-29）：通用预过滤
// 判官（prefilter-judge）按全域常识分诊（垃圾/重复/系统噪音）；
// 本判官按**单条自动化的自然语言目标（goal）**判「这条事件/
// 变化跟这条自动化关心的事有没有关系」——判词是 goal-relative
// 的：同一条「浏览量 +124」对盯价格的自动化是噪音、对盯流量
// 的自动化是信号，全局判官判不了，必须在 Router 分组之后逐
// 自动化判（挂载点与失败口径见 router.ts 与 protocol §42）。
//
// 纪律与 prefilter-judge.ts 同构：
// - 整批一次模型调用（同一条自动化的同一目标，一批判一次）；
// - 本层只产判定，不吞异常：模型调用失败/回包不可解析 → 抛错，
//   收敛方向由调用方按面决定（渠道面 fail-closed、watch 面
//   fail-open），不许在这里 catch 后伪造结论；
// - 回包逐条校验：ref 必须在本批集合内、relevant 必须是布尔；
//   形状不合的条目丢弃——漏判的 ref 不出现在结果表里，收敛同
//   上由调用方决定，不许缺省补值；
// - 输入有界：正文摘录截断；reason 截 200 字符。

import { cleanOneLineText as oneLine94 } from "../runtime/one-line-text.js"; /* D170 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { newRangeError } from "../runtime/range-error.js"; /* D243 */
import { newTypeError } from "../runtime/type-error.js"; /* D255 */

/** 文本补全口（装配侧以 createEngineIntentModel 同式从网关引擎构造）。 */
export type GoalJudgeModelFn = (prompt: string) => Promise<string>;

export interface GoalJudgeItem {
  /** 调用方给定的稳定引用（事件 id／watch 目标 ref），判词按它回填。 */
  ref: string;
  subject: string;
  text: string;
}

export interface GoalVerdict {
  relevant: boolean;
  reason: string;
}

/** (goal, items) → 按 ref 回填的判词表；漏判的 ref 不在表里。 */
export type GoalJudge = (
  goal: string,
  items: readonly GoalJudgeItem[],
) => Promise<ReadonlyMap<string, GoalVerdict>>;

export interface ModelGoalJudgeOptions {
  model: GoalJudgeModelFn;
  /** 单条喂给判定模型的正文摘录上限（字符）；缺省 800（watch 前后摘录同喂，比收件箱摘录宽）。 */
  excerptChars?: number;
}

const DEFAULT_EXCERPT_CHARS = 800;
const MAX_REASON_CHARS = 200;

/* loop94: single-line fields (goal/ref/subject) collapse whitespace
   and control chars so item content cannot forge extra --- item /
   ref: lines in the prompt; excerpt slicing is code-point safe.
   D170: oneLine94 本体收口 runtime/one-line-text cleanOneLineText
   （与 runtime/projects cleanProjectName 同管线），改名 import
   回原名（见文件头），调用点零改。 */
function sliceCodePoints94(s: string, max: number): string {
  const chars = [...s];
  return chars.length > max ? chars.slice(0, max).join("") + "…" : s;
}

export function buildGoalJudgePrompt(
  goal: string,
  items: readonly GoalJudgeItem[],
  excerptChars: number,
): string {
  if (!Array.isArray(items)) throw new Error("goal judge: items must be an array");
  const excerpt = Number.isFinite(excerptChars) && excerptChars >= 1
    ? Math.floor(excerptChars) : DEFAULT_EXCERPT_CHARS;
  const lines: string[] = [
    "You filter wake-up events for ONE automation. Its owner wrote this goal describing what is worth waking them about:",
    `GOAL: ${oneLine94(goal, 2000)}`,
    "For each item decide relevant=true ONLY if the item carries substantive content that matches the goal. " +
      "Pure format churn — timestamps, drifting counters, rotated ads or boilerplate, reordered content, tracking parameters — " +
      "is relevant=false unless the goal explicitly asks for it. When genuinely unsure, answer relevant=false.",
    'Reply with a JSON array only, one object per item: [{"ref":"<item ref>","relevant":true|false,"reason":"<short reason>"}]. No prose outside the JSON.',
    "Items:",
  ];
  items.forEach((item, index) => {
    if (!item || typeof item !== "object")
      throw new Error("goal judge: item must be an object");
    const rawText = typeof item.text === "string" ? item.text : String(item.text ?? "");
    const text = sliceCodePoints94(rawText, excerpt)
      .split("\n").map((l) => (l.startsWith("---") ? ` ${l}` : l)).join("\n");
    lines.push(`--- item ${index + 1}`);
    lines.push(`ref: ${oneLine94(item.ref, 200)}`);
    const subject = oneLine94(item.subject, 300);
    if (subject) lines.push(`subject: ${subject}`);
    lines.push(`text: ${text}`);
  });
  return lines.join("\n");
}

/** 从模型回包里抽出判定数组：容忍 ```json 围栏与前后杂文，其余一律判不可解析（与 prefilter-judge 同纪律）。 */
export function parseGoalJudgeReply(
  reply: string,
  items: readonly GoalJudgeItem[],
): ReadonlyMap<string, GoalVerdict> {
  if (typeof reply !== "string")
    throw new Error("goal judge: reply is not text");
  if (!Array.isArray(items))
    throw new Error("goal judge: items must be an array");
  /* loop94: prose brackets around the array ("see [note] then [...]",
     trailing "[x]") used to make the whole batch unparseable. Try
     bracket pairs in order, bounded so a bracket-stuffed reply
     cannot turn this into quadratic JSON.parse work. */
  const starts: number[] = [];
  for (let i = reply.indexOf("["); i >= 0 && starts.length < 16; i = reply.indexOf("[", i + 1)) starts.push(i);
  const ends: number[] = [];
  for (let i = reply.lastIndexOf("]"); i >= 0 && ends.length < 16; i = reply.lastIndexOf("]", i - 1)) ends.push(i);
  if (!starts.length || !ends.length || (ends[0] ?? -1) <= (starts[0] ?? 0)) {
    throw new Error("goal judge: reply carries no JSON array");
  }
  let parsed: unknown;
  outer: for (const start of starts) {
    for (const end of ends) {
      if (end <= start) continue;
      try {
        const candidate: unknown = JSON.parse(reply.slice(start, end + 1));
        if (Array.isArray(candidate)) { parsed = candidate; break outer; }
      } catch { /* try the next bracket pair */ }
    }
  }
  if (!Array.isArray(parsed)) {
    throw new Error("goal judge: reply JSON is not parseable");
  }
  const known = new Set(items.map((item) => item?.ref));
  const out = new Map<string, GoalVerdict>();
  const conflicted = new Set<string>();
  for (const entry of parsed) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.ref !== "string" || !known.has(rec.ref)) continue;
    if (typeof rec.relevant !== "boolean") continue;
    /* loop94: a ref judged twice with opposite verdicts is ambiguous
       — drop it (caller convergence decides) instead of last-wins. */
    const prior = out.get(rec.ref);
    if (prior && prior.relevant !== rec.relevant) {
      out.delete(rec.ref);
      conflicted.add(rec.ref);
      continue;
    }
    if (prior || conflicted.has(rec.ref)) continue;
    const cleanReason = typeof rec.reason === "string"
      ? collapseWhitespace(rec.reason.replace(/[\u0000-\u001f\u007f]+/g, " ")) /* D192 */.trim()
      : "";
    out.set(rec.ref, {
      relevant: rec.relevant,
      reason: cleanReason
        ? [...cleanReason].slice(0, MAX_REASON_CHARS).join("")
        : rec.relevant
          ? "goal judge: relevant"
          : "goal judge: not relevant",
    });
  }
  return out;
}

/** 生产判定口：整批一次模型调用，解析纪律见文件头。 */
export function createModelGoalJudge(options: ModelGoalJudgeOptions): GoalJudge {
  if (!options || typeof options.model !== "function")
    throw newTypeError("createModelGoalJudge: model must be a function");
  const excerptChars = options.excerptChars ?? DEFAULT_EXCERPT_CHARS;
  if (!Number.isFinite(excerptChars) || excerptChars < 1) {
    throw newRangeError(`createModelGoalJudge: excerptChars must be at least 1, got ${excerptChars}`);
  }
  return async (goal, items) => {
    if (!Array.isArray(items)) throw new Error("goal judge: items must be an array");
    if (!items.length) return new Map();
    const reply = await options.model(buildGoalJudgePrompt(goal, items, excerptChars));
    return parseGoalJudgeReply(reply, items);
  };
}
