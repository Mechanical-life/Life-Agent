// 子目标自派工具组（身体接续批，P-肢12＋P-肢05 编排程序化增量）。
//
// 病根（B5/B6 对账）：GoalBook 账本早已在运行时里（长程目标、
// 手机长程任务都吃它的投影），但模型侧没有一件工具能把「计划」
// 落成账本工件、更不能把某一步真派出去——所谓编排只能活在模型
// 的上下文里，上下文一压缩计划就丢。本组三件把这条链补齐：
//
//   goal_plan          —— 计划先落账本（declared 事件＝可审工件，
//                         步骤可带 assignee/task 自派元数据）；
//   goal_dispatch_step —— 把某一步经**与 delegate_to_agent 完全
//                         同源**的调度器派出去：同一 TeamDispatcher
//                         （链三闸/预算/发起门同账）、同一发起门判
//                         定服务、同一深度上限——不新造第二套调
//                         度/记录。终局经 completion 回填账本步
//                         骤状态（active→done/failed＋结果注记）；
//   goal_status        —— 读账本投影（单目标全步/未结账目标列）。
//
// 分类口径：goal_plan/goal_status 是模型自家账本记账（与
// update_tasks 同例，read 类、不弹卡）；goal_dispatch_step 的实
// 质是委派（external 类，与 delegate_to_agent 同级）——审批与
// 发起门都由同源管线裁决，工具层不自设第二道门。

import type { DeductionRole } from "../kernel/loop/deduction.js";
import type { TeamDispatcher } from "../kernel/team-dispatch.js";
import type { GoalBook, GoalRecord } from "../runtime/goals.js";
import type { ToolRegistry } from "./registry.js";
import {
  DELEGATION_MAX_DEPTH, pendingDraftOutcome327,
  pitfallDraftOutcome339, /* loop340 */
  type DelegationInitiationGate,
} from "./team.js";
import {
  draftSkillFromGoalStep329, type TaskDraft309,
} from "../skills/task-draft309.js"; /* loop329 */
import { toolAliasChecked, toolUnknownExtra, type ToolExecutor } from "./types.js";
import { aliasCanonTrimmed } from "./alias-canon.js"; /* D165 */
import { errorMessage } from "../runtime/value-checks.js"; /* D185 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { splitLines } from "../runtime/split-lines.js"; /* D202 */
import { objectKeyCount } from "../runtime/object-key-count.js"; /* D206 */
import { sliceZeroTwenty } from "../runtime/slice-zero-twenty.js"; /* D307 */

export interface GoalToolsOptions {
  goalBook: GoalBook;
  /**
   * 与 delegate 工具组同一个 TeamDispatcher 实例（同源计限的
   * 构造性保证）；未注入＝goal_dispatch_step 响亮拒绝（计划与
   * 状态两件仍可用——账本不依赖调度面）。
   */
  dispatcher?: TeamDispatcher;
  /** 与 delegate 工具组同一个发起门判定服务（档位结论必一致）。 */
  delegationGate?: DelegationInitiationGate;
  /** 与 delegate 工具组同一注入：当前调用的委派深度。 */
  depthOf?: (context: { sessionId: string; botId?: string }) => number;
  /**
   * loop329: 技能草稿待审 sink（装配侧接 TaskDraftPendingStore319，
   * 与 ask_teammate/delegate_to_agent 同一表）；未注入＝草稿只
   * 生成不保存，账本注记明说。ownerId 取调用 actor，请求/模型
   * 自报身份不生效。
   */
  taskDraftSink?: (input: {
    ownerId: string;
    draft: TaskDraft309;
    sourceDetail: string;
  }) => { ok: true; created: boolean; id?: string; deduped?: string } | { ok: false; reason: string };
}

/* loop79: titles/notes with newlines forged extra status lines in
   goal_status output ("- s99 [done] forged"); zero-width titles
   rendered blank. Render collapses whitespace for legacy rows too.
   loop94: control chars (\u0007 etc.) also survived into the book
   and the render; strip them with the zero-width/bidi set. */
const oneLine79 = (v: string): string =>
  collapseWhitespace(v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff]/g, "")) /* D192 */.trim();
const visible79 = (v: string): boolean => oneLine79(v).length > 0;

/* loop94: unknown/misspelled fields were silently IGNORED — plan
   {stepz:[…]} recorded a zero-step plan, a step {assigneee:…}
   dropped the assignee, status {goalid}/{status}/{limit} listed
   every open goal, dispatch {foo} dispatched anyway (a typo'd
   targett would have sent the step to the planned assignee).
   Aliases fold, conflicts and unknown fields refuse by name;
   nothing is recorded or dispatched on a refusal. */
const BIDI94 = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/;
const CTRL94 = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** Folded alias value, or an error string on conflicting aliases. */
function alias94(args: Record<string, unknown>, names: string[], what: string): { value?: unknown; error?: string } {
  return toolAliasChecked(args, names, what,
    { excludeEmpty: true, canon: aliasCanonTrimmed } /* D165 */);
}
function unknown94(args: Record<string, unknown>, allowed: string[]): string | undefined {
  const extra = toolUnknownExtra(args, allowed, { countNull: true });
  return extra.length ? `unknown field(s) ${extra.join(", ")} — allowed: ${allowed.join(", ")}` : undefined;
}
/* loop94: not-found echoes carried the raw id — a newline forged a
   "- s99 [done]" line and a 5000-char id echoed whole. */
const echo94 = (v: string): string => {
  const t = oneLine79(v);
  return t.length > 120 ? t.slice(0, 119) + "…" : t;
};
/* loop94: a goal id copied out of goal_status text ("goal goal-…-3:")
   or wrapped in brackets was not-found; extracting the one
   canonical token is safe (the book still decides existence).
   Two distinct tokens refuse rather than guess. */
function goalId94(raw: unknown): { value?: string; error?: string } {
  if (raw === undefined) return {};
  if (typeof raw !== "string" || !raw.trim()) return { error: "goalId must be a goal id string" };
  const t = raw.trim();
  const tokens = uniqueValues(t.match(/goal-[a-z0-9]+-\d+/gi)?.map((x) => x.toLowerCase()) ?? []);
  if (tokens.length > 1) return { error: `goalId names ${tokens.length} different goals; send one id` };
  return { value: tokens.length === 1 ? tokens[0]! : t };
}

function renderGoal(goal: GoalRecord, maxChars = 8000): string {
  const lines = [
    `goal ${goal.id}: ${oneLine79(goal.title)} [${goal.status}]${goal.taskType ? ` (type: ${oneLine79(goal.taskType)})` : ""}`,
  ];
  for (const step of goal.steps) {
    const bits = [`  - ${step.id} [${step.status}] ${oneLine79(step.title)}`];
    if (step.assignee) bits.push(`assignee: ${oneLine79(step.assignee)}`);
    if (step.note) bits.push(`note: ${oneLine79(step.note)}`);
    lines.push(bits.join(" · "));
  }
  if (goal.closeSummary) lines.push(`  close: ${oneLine79(goal.closeSummary)}`);
  const full = lines.join("\n");
  /* loop94: one 100-step goal rendered ~50k chars and the open-goal
     list 140k, with no truncation note. Cap at a line boundary and
     say what was left out; ordinary goals render byte-identical. */
  if (full.length <= maxChars) return full;
  const kept: string[] = [];
  let used = 0;
  for (const line of lines) {
    if (used + line.length + 1 > maxChars - 90 && kept.length > 0) break;
    kept.push(line); used += line.length + 1;
  }
  return kept.join("\n") +
    `\n  … ${lines.length - kept.length} more line(s) not shown (${goal.steps.length} step(s) in the book; dispatch by step id)`;
}

export function registerGoalTools(registry: ToolRegistry, options: GoalToolsOptions): void {
  const planExecutor: ToolExecutor = async (args, context) => {
    const refuse94 = (msg: string) => ({
      text: `goal_plan: ${msg} — nothing was recorded`,
      details: { planned: false, reason: "bad-args" },
    });
    const unk94 = unknown94(args, ["title", "name", "goal", "objective", "taskType", "type", "category", "tag", "steps", "plan", "tasks", "items"]);
    if (unk94) return refuse94(unk94);
    const titleA94 = alias94(args, ["title", "name", "goal", "objective"], "title");
    if (titleA94.error) return refuse94(titleA94.error);
    const title = typeof titleA94.value === "string" ? oneLine79(titleA94.value) : "";
    if (!title || title.length > 500) {
      return { text: "goal_plan needs a visible title for the plan (up to 500 chars)", details: { planned: false, reason: "bad-args" } };
    }
    const typeA94 = alias94(args, ["taskType", "type", "category", "tag"], "taskType");
    if (typeA94.error) return refuse94(typeA94.error);
    if (typeA94.value !== undefined
      && (typeof typeA94.value !== "string" || !oneLine79(typeA94.value) || oneLine79(typeA94.value).length > 100)) {
      return { text: "goal_plan taskType must be a short visible string when given — nothing was recorded", details: { planned: false, reason: "bad-args" } };
    }
    /* loop79: steps:"do x" silently recorded a zero-step plan, a
       non-string assignee/task was silently dropped (dispatch then
       sent the title, not the intended task), and 5000 steps /
       100k titles bloated the event log. Refuse, do not reshape.
       loop94: the string shapes models actually send now mean what
       they say — steps as one string (newline = one step per line)
       and steps as a list of plain strings are steps, not refusals;
       step fields fold name/agent/prompt-style aliases, unknown
       step fields refuse by name instead of dropping an assignee. */
    const stepsA94 = alias94(args, ["steps", "plan", "tasks", "items"], "steps");
    if (stepsA94.error) return refuse94(stepsA94.error);
    let rawSteps: unknown[] = [];
    if (typeof stepsA94.value === "string") {
      rawSteps = splitLines(stepsA94.value).map((x) => x.trim()).filter(Boolean);
      if (!rawSteps.length) return refuse94("steps string held no step text");
    } else if (stepsA94.value !== undefined) {
      if (!Array.isArray(stepsA94.value)) {
        return { text: "goal_plan steps must be an array of {title, assignee?, task?} — nothing was recorded", details: { planned: false, reason: "bad-args" } };
      }
      rawSteps = stepsA94.value;
    }
    if (rawSteps.length > 100) {
      return { text: `goal_plan takes at most 100 steps (got ${rawSteps.length}) — split the plan; nothing was recorded`, details: { planned: false, reason: "bad-args" } };
    }
    const steps: { id?: string; title: string; assignee?: string; task?: string }[] = [];
    const seenIds94 = new Set<string>();
    for (let i = 0; i < rawSteps.length; i++) {
      const raw = rawSteps[i];
      const record: Record<string, unknown> = typeof raw === "string" ? { title: raw }
        : raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
      if (typeof raw !== "string" && !objectKeyCount(record)) {
        return { text: `goal_plan steps[${i}] must be an object with a title — nothing was recorded`, details: { planned: false, reason: "bad-args" } };
      }
      const sUnk94 = unknown94(record, ["id", "stepId", "title", "name", "text", "step", "assignee", "agent", "target", "botId", "owner", "task", "prompt", "description", "instruction"]);
      if (sUnk94) return refuse94(`steps[${i}] ${sUnk94}`);
      const sTitleA = alias94(record, ["title", "name", "text", "step"], `steps[${i}] title`);
      const sIdA = alias94(record, ["id", "stepId"], `steps[${i}] id`);
      const sAsgA = alias94(record, ["assignee", "agent", "target", "botId", "owner"], `steps[${i}] assignee`);
      const sTaskA = alias94(record, ["task", "prompt", "description", "instruction"], `steps[${i}] task`);
      for (const a of [sTitleA, sIdA, sAsgA, sTaskA]) if (a.error) return refuse94(a.error);
      const stepTitle = typeof sTitleA.value === "string" ? oneLine79(sTitleA.value) : "";
      if (!stepTitle || stepTitle.length > 500) {
        return { text: `goal_plan steps[${i}] needs a visible title (up to 500 chars) — nothing was recorded`, details: { planned: false, reason: "bad-args" } };
      }
      if (sIdA.value !== undefined
        && (typeof sIdA.value !== "string" || !sIdA.value.trim() || /\s/.test(sIdA.value.trim()) || sIdA.value.trim().length > 64)) {
        return { text: `goal_plan steps[${i}].id must be a short id without spaces — nothing was recorded`, details: { planned: false, reason: "bad-args" } };
      }
      /* loop94: duplicate ids (incl. colliding with an auto sN) only
         surfaced as the book's "(none) -> open" gibberish. */
      const effId94 = typeof sIdA.value === "string" && sIdA.value.trim() ? sIdA.value.trim() : `s${i + 1}`;
      if (seenIds94.has(effId94)) return refuse94(`duplicate step id "${echo94(effId94)}" at steps[${i}]`);
      seenIds94.add(effId94);
      if (sAsgA.value !== undefined
        && (typeof sAsgA.value !== "string" || !sAsgA.value.trim() || sAsgA.value.trim().length > 200
          || CTRL94.test(sAsgA.value) || BIDI94.test(sAsgA.value))) {
        return { text: `goal_plan steps[${i}].assignee must be an agent id/name string — nothing was recorded`, details: { planned: false, reason: "bad-args" } };
      }
      if (sTaskA.value !== undefined
        && (typeof sTaskA.value !== "string" || !sTaskA.value.trim() || sTaskA.value.length > 4000 || BIDI94.test(sTaskA.value))) {
        return { text: `goal_plan steps[${i}].task must be task text (up to 4000 chars) — nothing was recorded`, details: { planned: false, reason: "bad-args" } };
      }
      steps.push({
        ...(typeof sIdA.value === "string" && sIdA.value.trim() ? { id: sIdA.value.trim() } : {}),
        title: stepTitle,
        ...(typeof sAsgA.value === "string" && sAsgA.value.trim()
          ? { assignee: sAsgA.value.trim() }
          : {}),
        ...(typeof sTaskA.value === "string" && sTaskA.value.trim() ? { task: sTaskA.value.trim() } : {}),
      });
    }
    try {
      const goal = options.goalBook.declare({
        title,
        ...(typeof typeA94.value === "string" && oneLine79(typeA94.value) ? { taskType: oneLine79(typeA94.value) } : {}),
        sessionId: context.sessionId,
        steps,
      });
      return {
        text:
          `Plan recorded in the goal book as ${goal.id}. It survives context compaction — advance it step by step, ` +
          `dispatch steps with an assignee via goal_dispatch_step, and read it back any time with goal_status.\n` +
          renderGoal(goal),
        details: { planned: true, goalId: goal.id, steps: goal.steps.length },
      };
    } catch (error) {
      return {
        text: `goal_plan was refused by the goal book: ${errorMessage(error) /* D185 */}`,
        details: { planned: false, reason: "goal-book-refused" },
      };
    }
  };

  const statusExecutor: ToolExecutor = async (args) => {
    const refuse94 = (msg: string) => ({
      text: `goal_status: ${msg}`,
      details: { found: false, reason: "bad-args" },
    });
    const unk94 = unknown94(args, ["goalId", "id", "goal", "goal_id", "status", "state", "limit", "max", "count"]);
    if (unk94) return refuse94(unk94);
    const idA94 = alias94(args, ["goalId", "id", "goal", "goal_id"], "goalId");
    if (idA94.error) return refuse94(idA94.error);
    /* loop79: goalId:{...} silently listed every open goal. */
    const parsed94 = goalId94(idA94.value);
    if (parsed94.error) return refuse94(`${parsed94.error} (omit it to list open goals)`);
    const goalId = parsed94.value;
    /* loop94: {status:"completed"} and {limit:1} were silently
       ignored and every open goal came back. Both now mean what
       they say; a bad value refuses instead of listing everything. */
    const statusA94 = alias94(args, ["status", "state"], "status");
    if (statusA94.error) return refuse94(statusA94.error);
    let status94: string | undefined;
    if (statusA94.value !== undefined) {
      const norm94 = typeof statusA94.value === "string"
        ? statusA94.value.normalize("NFKC").trim().toLowerCase() : "";
      status94 = norm94 === "done" ? "completed" : norm94;
      if (!["open", "active", "completed", "failed", "all"].includes(status94))
        return refuse94("status must be open, active, completed, failed or all");
    }
    const limitA94 = alias94(args, ["limit", "max", "count"], "limit");
    if (limitA94.error) return refuse94(limitA94.error);
    let limit94: number | undefined;
    if (limitA94.value !== undefined) {
      const v94 = limitA94.value;
      const n94 = typeof v94 === "number" && Number.isInteger(v94) ? v94
        : typeof v94 === "string" && /^[+-]?\d+$/.test(v94.normalize("NFKC").trim())
          ? Number(v94.normalize("NFKC").trim()) : NaN;
      if (!Number.isInteger(n94) || n94 < 1 || n94 > 100)
        return refuse94("limit must be an integer from 1 to 100");
      limit94 = n94;
    }
    if (goalId) {
      const goal = options.goalBook.get(goalId);
      if (!goal) {
        return { text: `no goal with id ${echo94(goalId)} in the goal book`, details: { found: false } };
      }
      if (status94 && status94 !== "all" && goal.status !== status94) {
        return {
          text: `goal ${goal.id} is ${goal.status}, not ${status94} — no match for that status filter`,
          details: { found: false, goalId: goal.id, status: goal.status },
        };
      }
      return { text: renderGoal(goal), details: { found: true, goalId: goal.id, status: goal.status } };
    }
    const matched94 = status94 === undefined
      ? [...options.goalBook.list({ status: "open" }), ...options.goalBook.list({ status: "active" })]
      : status94 === "all" ? options.goalBook.list()
      : options.goalBook.list({ status: status94 as "open" | "active" | "completed" | "failed" });
    if (matched94.length === 0) {
      return {
        text: status94 === undefined
          ? "the goal book has no open or active goals right now"
          : `the goal book has no ${status94 === "all" ? "" : status94 + " "}goals right now`,
        details: { found: true, count: 0 },
      };
    }
    /* loop94: the list rendered unbounded (140k chars measured).
       Honour limit, cap the whole reply, and say what was left out;
       a short list renders byte-identical to before. */
    const wanted94 = limit94 === undefined ? matched94 : matched94.slice(0, limit94);
    const parts94: string[] = [];
    let used94 = 0;
    for (const goal of wanted94) {
      const budget94 = 5850 - used94 - 110;
      if (budget94 < 200 && parts94.length > 0) break;
      const part94 = renderGoal(goal, Math.max(200, budget94));
      parts94.push(part94);
      used94 += part94.length + 2;
    }
    const shown94 = parts94.length;
    if (shown94 === matched94.length) {
      return { text: parts94.join("\n\n"), details: { found: true, count: matched94.length } };
    }
    return {
      text: parts94.join("\n\n") +
        `\n\n… ${matched94.length - shown94} more goal(s) not shown (${matched94.length} matched; narrow with status, limit, or goalId)`,
      details: { found: true, count: matched94.length, shown: shown94, truncated: true },
    };
  };

  /* loop79: two concurrent dispatches of one pending step both
     passed the pending check (the step flips active only after the
     awaited delegate call) and both ran. In-flight guard per
     registry; the book check still catches later calls. */
  const dispatchInFlight79 = new Set<string>();
  const dispatchExecutor: ToolExecutor = async (args, context) => {
    const refuse94 = (msg: string) => ({
      text: `goal_dispatch_step: ${msg} — nothing was dispatched`,
      details: { dispatched: false, reason: "bad-args" },
    });
    /* loop94: unknown fields dispatched anyway (a typo'd targett
       silently sent the step to the planned assignee, a task
       override was dropped). Parse and refuse BEFORE anything runs;
       aliases fold, a task override now truly overrides. */
    const unk94 = unknown94(args, ["goalId", "goal", "goal_id", "stepId", "step", "step_id", "target", "assignee", "agent", "botId", "to", "task", "prompt", "instruction", "deductionRole", "role", "deduction_role", "acceptance", "draftSkill" /* loop329 */]);
    if (unk94) return refuse94(unk94);
    const goalA94 = alias94(args, ["goalId", "goal", "goal_id"], "goalId");
    const stepA94 = alias94(args, ["stepId", "step", "step_id"], "stepId");
    const targetA94 = alias94(args, ["target", "assignee", "agent", "botId", "to"], "target");
    const taskA94 = alias94(args, ["task", "prompt", "instruction"], "task");
    const roleA94 = alias94(args, ["deductionRole", "role", "deduction_role"], "deductionRole");
    for (const a of [goalA94, stepA94, targetA94, taskA94, roleA94]) if (a.error) return refuse94(a.error);
    const parsedGoal94 = goalId94(goalA94.value);
    if (parsedGoal94.error) return refuse94(parsedGoal94.error);
    const goalId = parsedGoal94.value ?? "";
    const stepIdRaw94 = typeof stepA94.value === "number" && Number.isInteger(stepA94.value)
      ? String(stepA94.value)
      : typeof stepA94.value === "string" ? stepA94.value.normalize("NFKC").trim() : "";
    if (!goalId || !stepIdRaw94) {
      return {
        text: "goal_dispatch_step needs both goalId and stepId (see goal_status for the ids)",
        details: { dispatched: false, reason: "bad-args" },
      };
    }
    if (targetA94.value !== undefined
      && (typeof targetA94.value !== "string" || !targetA94.value.trim() || targetA94.value.trim().length > 200
        || CTRL94.test(targetA94.value) || BIDI94.test(targetA94.value))) {
      return {
        text: "goal_dispatch_step target must be an agent id/name string when given — nothing was dispatched",
        details: { dispatched: false, reason: "bad-args" },
      };
    }
    if (taskA94.value !== undefined
      && (typeof taskA94.value !== "string" || !taskA94.value.trim() || taskA94.value.length > 4000 || BIDI94.test(taskA94.value))) {
      return refuse94("task override must be task text (up to 4000 chars)");
    }
    /* loop94: "blind_score"/"Blind Score" refused; fold separators. */
    let deductionRole94: DeductionRole | undefined;
    if (roleA94.value !== undefined) {
      const norm94 = typeof roleA94.value === "string"
        ? roleA94.value.normalize("NFKC").trim().toLowerCase().replace(/[\s_]+/g, "-") : "";
      if (!["candidate", "falsify", "blind-score"].includes(norm94)) {
        return {
          text: "goal_dispatch_step deductionRole must be candidate, falsify or blind-score — nothing was dispatched",
          details: { dispatched: false, reason: "bad-args" },
        };
      }
      deductionRole94 = norm94 as DeductionRole;
    }
    /* loop329: draftSkill/acceptance 形状不对整单明拒、步骤
       留 pending 零派单（同 delegate_to_agent 纪律，不静默丢
       主人的留做法请求）。 */
    if (args.draftSkill !== undefined && typeof args.draftSkill !== "boolean") {
      return refuse94("draftSkill must be a boolean");
    }
    const acceptance329: string[] = [];
    if (args.acceptance !== undefined) {
      if (!Array.isArray(args.acceptance) || args.acceptance.length > 32
        || args.acceptance.some((a) => typeof a !== "string" || !a.trim() || a.length > 2000)) {
        return refuse94("acceptance must be an array of up to 32 non-empty strings (each up to 2000 chars)");
      }
      acceptance329.push(...(args.acceptance as string[]));
    }
    if (!options.dispatcher) {
      return {
        text: "goal_dispatch_step: delegation is not wired in this assembly — the step was NOT dispatched. Use delegate_to_agent directly if it is available, or do the step yourself.",
        details: { dispatched: false, reason: "dispatcher-not-wired" },
      };
    }
    let depth = 0;
    try {
      depth = options.depthOf
        ? options.depthOf({
            sessionId: context.sessionId,
            ...(context.actor?.botId ? { botId: context.actor.botId } : {}),
          })
        : 0;
    } catch (error) {
      return {
        text: `goal_dispatch_step could not check the delegation depth (${errorMessage(error) /* D185 */}) — nothing was dispatched; the step stays pending.`,
        details: { dispatched: false, reason: "depth-check-failed" },
      };
    }
    if (!Number.isFinite(depth) || depth < 0) depth = 0;
    if (depth >= DELEGATION_MAX_DEPTH) {
      return {
        text: `delegation depth cap reached (${DELEGATION_MAX_DEPTH}): finish this step yourself instead of dispatching it`,
        details: { dispatched: false, reason: "depth-cap" },
      };
    }
    const goal = options.goalBook.get(goalId);
    if (!goal) {
      return { text: `no goal with id ${echo94(goalId)} in the goal book — nothing was dispatched`, details: { dispatched: false, reason: "goal-missing" } };
    }
    if (goal.status === "completed" || goal.status === "failed") {
      return {
        text: `goal ${echo94(goalId)} is already closed (${goal.status}) — nothing was dispatched`,
        details: { dispatched: false, reason: "goal-closed" },
      };
    }
    /* loop94: stepId "1"/1/"step1" was step-missing though s1 was
       right there. Exact id wins; a bare number resolves to sN only
       when that step exists. */
    const num94 = /^(?:step|s)?0*(\d+)$/i.exec(stepIdRaw94);
    const step = goal.steps.find((candidate) => candidate.id === stepIdRaw94)
      ?? (num94 ? goal.steps.find((candidate) => candidate.id === `s${num94[1]}`) : undefined);
    const stepId = step?.id ?? stepIdRaw94;
    if (!step) {
      const ids94 = goal.steps.map((x) => x.id);
      return {
        text: `goal ${goalId} has no step ${echo94(stepIdRaw94)} — nothing was dispatched` +
          (ids94.length ? ` (steps: ${sliceZeroTwenty(ids94, 0, 20).join(", ")}${ids94.length > 20 ? ", …" : ""})` : " (the goal has no steps)"),
        details: { dispatched: false, reason: "step-missing" },
      };
    }
    if (step.status !== "pending") {
      return {
        text: `step ${stepId} of goal ${goalId} is ${step.status}, not pending — only a pending step can be dispatched (an active step is already dispatched or in progress)`,
        details: { dispatched: false, reason: "step-not-pending", status: step.status },
      };
    }
    const targetBotId =
      (typeof targetA94.value === "string" && targetA94.value.trim() ? targetA94.value.trim() : undefined) ?? step.assignee;
    if (!targetBotId) {
      return {
        text: `step ${stepId} of goal ${goalId} has no assignee in the plan and no target was given — nothing was dispatched. Re-plan with an assignee or pass target explicitly.`,
        details: { dispatched: false, reason: "no-assignee" },
      };
    }
    const task = typeof taskA94.value === "string" && taskA94.value.trim()
      ? taskA94.value.trim() : step.task ?? step.title;
    const flightKey79 = goalId + "\u0000" + stepId;
    if (dispatchInFlight79.has(flightKey79)) {
      return {
        text: `step ${stepId} of goal ${goalId} is already being dispatched — nothing new was dispatched`,
        details: { dispatched: false, reason: "dispatch-in-flight" },
      };
    }
    dispatchInFlight79.add(flightKey79);
    let started;
    try {
      const initiation = options.delegationGate?.initiationFor({
        sessionId: context.sessionId,
        ...(context.actor ? { actor: context.actor } : {}),
        toolName: "goal_dispatch_step",
        args: { ...args, target: targetBotId, task },
      });
      started = await options.dispatcher.delegateTask({
        targetBotId,
        task,
        sessionId: context.sessionId,
        ...(context.actor?.botId ? { fromBotId: context.actor.botId } : {}),
        ...(context.actor?.userId ? { userId: context.actor.userId } : {}),
        ...(initiation ? { initiation } : {}),
        ...(deductionRole94 ? { deductionRole: deductionRole94 } : {}),
        ...(acceptance329.length ? { acceptance: acceptance329 } : {}), /* loop329 */
      });
    } catch (error) {
      /* loop79: a throwing gate/dispatcher escaped as an untyped
         tool crash; the step stays pending and retryable. */
      return {
        text: `dispatch of step ${stepId} (goal ${goalId}) failed before it started (${errorMessage(error) /* D185 */}). The step stays pending.`,
        details: { dispatched: false, reason: "dispatch-failed" },
      };
    } finally {
      dispatchInFlight79.delete(flightKey79);
    }
    if (!started.ok) {
      return {
        text: `dispatch of step ${stepId} (goal ${goalId}) to ${targetBotId} was refused: ${started.result.error ?? started.result.status}. The step stays pending.`
          + (args.draftSkill === true
            ? " Skill draft was NOT created (delegation-refused)."
            : ""),
        details: {
          dispatched: false, status: started.result.status,
          ...(args.draftSkill === true
            ? { taskDraft: { pending: false, reason: "delegation-refused" } }
            : {}),
        },
      };
    }
    const delegationId = started.handle.taskId;
    let bookNote = "";
    try {
      options.goalBook.setStep(goalId, stepId, "active", {
        note: `delegated to ${targetBotId} (delegationId: ${delegationId})`,
        sessionId: context.sessionId,
      });
    } catch (error) {
      bookNote = ` Warning: the delegation is running but marking the step active in the goal book failed (${errorMessage(error) /* D185 */}) — track it via delegation_result with delegationId ${delegationId}.`;
    }
    // 终局回填账本：与 delegate 工具的 onFinal 同纪律——回填
    // 故障不影响委派结果本身，步骤状态以账本投影为准。步骤迁
    // 移表只许 pending→active→终局：回填时若步骤还停在
    // pending（极速终局与 active 落账交错），先补 active 一跳
    // 再落终局，不许因顺序把终局丢了。
    const writeBack = (status: "done" | "failed", note: string): void => {
      try {
        const current = options.goalBook.get(goalId)?.steps.find((s) => s.id === stepId);
        if (current?.status === "pending") {
          options.goalBook.setStep(goalId, stepId, "active", {
            note: `delegated to ${targetBotId} (delegationId: ${delegationId})`,
            sessionId: context.sessionId,
          });
        }
        options.goalBook.setStep(goalId, stepId, status, { note, sessionId: context.sessionId });
      } catch {
        // 步骤可能已被人工推进到终局（迁移表拒绝）——账本以
        // 先落者为准，不强行覆盖。
      }
    };
    /* loop329 目标步骤生产者：主人明示 draftSkill 时，终局一
       落就过资格门起草送待审（不靠有人取回、无轮询）；定案
       结果写进账本步骤注记（goal_status 可见）。
       loop340: 终局未完成不再只注「技能草稿未创建」——同
       ask_teammate 339 口径起草避坑条目送同一待审表（出处
       goal-step 与成功草稿同口径，kind=pitfall 分面），注记
       明说避坑条目待审≠入库≠启用；未 opt-in 逐字不变，派单
       被拒（从未派出去）仍不起草。起草故障不影响账本回填。 */
    const draftNote329 = (result: {
      status: string; summary?: string; outputRefs?: unknown; error?: string;
    }): string => {
      if (args.draftSkill !== true) return "";
      const failed340 = result.status !== "completed";
      try {
        const outcome = failed340
          ? pitfallDraftOutcome339(
              {
                goal: task,
                failure: `The goal step did not complete (${result.status}): ${result.error ?? result.status}`,
                attempted: [
                  `Dispatched this goal step${goal.title ? ` (goal: ${goal.title})` : ""} to another agent with goal_dispatch_step, with the acceptance criteria stated up front`,
                ],
              },
              options.taskDraftSink
                ? (draft: TaskDraft309) => options.taskDraftSink!({
                    ownerId: context.actor?.userId ?? "web",
                    draft,
                    sourceDetail: "goal-step",
                  })
                : undefined,
            )
          : pendingDraftOutcome327(
              draftSkillFromGoalStep329(
                {
                  goal: task,
                  goalTitle: goal.title,
                  acceptance: acceptance329,
                  resultSummary: typeof result.summary === "string" ? result.summary : "",
                  outputRefCount: Array.isArray(result.outputRefs)
                    ? result.outputRefs.filter((r) => typeof r === "string").length
                    : 0,
                },
                { now: Date.now() },
              ),
              options.taskDraftSink
                ? (draft: TaskDraft309) => options.taskDraftSink!({
                    ownerId: context.actor?.userId ?? "web",
                    draft,
                    sourceDetail: "goal-step",
                  })
                : undefined,
            );
        const d = outcome.details;
        const label340 = failed340 ? "pitfall note" : "skill draft";
        return d.pending === true
          ? `; ${label340} ${String(d.id)} is waiting in the owner's pending-review list (not stored as a skill, not enabled — human review required)`
          : `; ${label340} was NOT ${d.id ? "saved" : "created"} (${String(d.reason ?? "not-eligible")})`;
      } catch {
        return failed340
          ? "; pitfall note was NOT created (draft-error); nothing was stored or enabled"
          : "; skill draft was NOT created (draft-error); nothing was stored or enabled";
      }
    };
    void started.completion.then(
      (result) => {
        writeBack(
          result.status === "completed" ? "done" : "failed",
          (result.status === "completed"
            ? `delegation ${delegationId} completed`
            : `delegation ${delegationId} ${result.status}${result.error ? `: ${result.error.slice(0, 200)}` : ""}`)
            + draftNote329(result),
        );
      },
      () => {
        writeBack("failed",
          `delegation ${delegationId} completion failed unexpectedly`
          + draftNote329({
              status: "failed",
              error: "delegation completion failed unexpectedly",
            }));
      },
    );
    return {
      text:
        `Step ${stepId} of goal ${goalId} dispatched to ${targetBotId} (delegationId: ${delegationId}). ` +
        `The step is marked active in the goal book; its outcome is written back when the delegation lands. ` +
        `Collect the result with delegation_result or check goal_status.${bookNote}`
        + (args.draftSkill === true
          ? " Skill draft requested: when this step completes, its procedure will be drafted into the owner's pending-review list if it passes the draft gate (acceptance criteria + completed result; chat-like tasks get no draft); if it terminally fails instead, a pitfall note from the real failure will be drafted into the same list. Either way the outcome will be noted on the goal-book step. Neither is stored as a skill or enabled until a human reviews and approves the exact text."
          : ""),
      details: {
        dispatched: true, delegationId, goalId, stepId, targetBotId,
        ...(args.draftSkill === true
          ? { taskDraft: { pending: false, requested: true, reason: "awaiting-completion" } }
          : {}),
      },
      clientSummary: `已把目标步骤派给 ${targetBotId}`,
      clientDetails: { kind: "delegation", delegationId, targetBotId, state: "running" },
    };
  };

  registry.register(
    {
      name: "goal_plan",
      description:
        "Record a multi-step plan in the persistent goal book BEFORE working it: the plan is stored as an auditable artifact that survives context compaction. Each step may carry an assignee (another agent's bot id or registered name) and a task text — steps with an assignee can later be dispatched with goal_dispatch_step. Returns the goal id and step ids. Steps may be plain strings or {title, assignee?, task?, id?} objects; a steps string means one step per line.",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", minLength: 1, description: "The overall goal, in plain language (aliases: name/goal/objective)" },
          name: { description: "Alias of title" },
          goal: { description: "Alias of title" },
          objective: { description: "Alias of title" },
          taskType: { type: "string", description: "Optional plan category tag (aliases: type/category/tag)" },
          type: { description: "Alias of taskType" },
          category: { description: "Alias of taskType" },
          tag: { description: "Alias of taskType" },
          steps: {
            description: "Ordered steps: array of strings or {title, assignee?, task?, id?} objects, or one string with a step per line (aliases: plan/tasks/items; step fields also accept name/agent/prompt)",
          },
          plan: { description: "Alias of steps" },
          tasks: { description: "Alias of steps" },
          items: { description: "Alias of steps" },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    planExecutor,
  );
  registry.register(
    {
      name: "goal_status",
      description:
        "Read the goal book: with goalId, one goal with every step's status/assignee/notes; without, open and active goals (status: open/active/completed/failed/all and limit narrow the list). Use it to resume a plan after compaction instead of re-planning from memory.",
      parameters: {
        type: "object",
        properties: {
          goalId: { type: "string", description: "Optional goal id from goal_plan (aliases: id/goal)" },
          id: { description: "Alias of goalId" },
          goal: { description: "Alias of goalId" },
          goal_id: { description: "Alias of goalId" },
          status: { type: "string", description: "Optional filter: open, active, completed, failed or all (alias: state)" },
          state: { description: "Alias of status" },
          limit: { description: "Optional max goals to list, 1-100 (aliases: max/count)" },
          max: { description: "Alias of limit" },
          count: { description: "Alias of limit" },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    statusExecutor,
  );
  registry.register(
    {
      name: "goal_dispatch_step",
      description:
        "Dispatch one pending step of a goal-book plan to its assignee agent. Goes through the exact same delegation pipeline, chain limits and initiation gate as delegate_to_agent (it IS a delegation — approvals and accounting are identical). The step flips to active; when the delegation lands, the outcome is written back to the goal book (done/failed). Optional target overrides the step's planned assignee; optional task overrides the step's task text. Set draftSkill:true only when the owner asked to save this way of working for reuse: when the step completes, the procedure is drafted into the owner's pending-review list (the outcome is noted on the goal-book step) — it is not stored as a skill and not enabled until a human reviews and approves the exact text (approval stores it as a draft skill only). It is only drafted when the dispatch carries acceptance criteria and a completed result (summary or output refs); chat-like or thin tasks are refused a draft and the step note says so. If instead the step terminally fails （目标步骤失败了，记个避坑条目/下次别再踩这个坑/save a pitfall note), draftSkill:true drafts a pitfall note from the real failure into the same pending-review list (kind pitfall, not a skill draft; the step note says so; a dispatch that was refused and never started gets no pitfall note).",
      parameters: {
        type: "object",
        properties: {
          goalId: { type: "string", minLength: 1, description: "Goal id from goal_plan (alias: goal)" },
          goal: { description: "Alias of goalId" },
          goal_id: { description: "Alias of goalId" },
          stepId: { description: "Step id within the goal (s1, s2, … or as declared; a bare number resolves to sN; alias: step)" },
          step: { description: "Alias of stepId" },
          step_id: { description: "Alias of stepId" },
          target: { type: "string", description: "Optional override for the step's assignee (bot id, ext_… ref, or registered name; aliases: assignee/agent)" },
          assignee: { description: "Alias of target" },
          agent: { description: "Alias of target" },
          botId: { description: "Alias of target" },
          to: { description: "Alias of target" },
          task: { type: "string", description: "Optional task text override for this dispatch (aliases: prompt/instruction)" },
          prompt: { description: "Alias of task" },
          instruction: { description: "Alias of task" },
          deductionRole: { type: "string", description: "Deliberation role for this step's delegation (reasoning protocol): candidate / falsify / blind-score; the verifying side must differ from the candidate producer in this chain. Omit for ordinary steps." },
          role: { description: "Alias of deductionRole" },
          deduction_role: { description: "Alias of deductionRole" },
          acceptance: { type: "array", items: { type: "string" }, description: "Acceptance criteria for this step, stated up front (also the draft gate when draftSkill is set)" },
          draftSkill: { type: "boolean", description: "Only when the owner asked to save this way of working (or to note a failure so it is not repeated): when the step completes, draft the procedure into the owner's pending-review list for human approval; on a terminal failure instead, draft a pitfall note from the real failure into the same list. Needs acceptance criteria and a completed result (summary or output refs) for the procedure draft; chat-like tasks get no draft. Not stored as a skill and not enabled until a human approves the exact text; approval stores a draft skill only. Near-duplicate drafts of the same task within 7 days merge into the entry already waiting, and at most 10 new drafts per owner per rolling 24 hours enter the list — a refused draft is reported as not saved, never silently dropped." },
        },
      },
      source: "builtin",
      riskClass: "external",
    },
    dispatchExecutor,
  );
}
