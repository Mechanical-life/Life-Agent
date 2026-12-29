// 对话选择工具 ask_choice（2026-11-22 选项按钮化批，用户亲令）：
// 模型需要用户从 2 个以上选项里挑一个时，不许再发纯文字编号清单
// 让用户打字回——改调本工具：它在中断通道上开一个 kind="choice"
// 的中断，run 挂起等用户点选（TG 面渲染为消息内按钮、网页面渲染
// 为消息内可点选项条），点选经 resume(select＋choiceId) 回到同一
// run，出参即所选项。同一机制兼作长输出的「分段确认闸门」：模型
// 先出第一部分、再以本工具挂「继续／就到这里／换个方向」类选项，
// 用户确认才续下一部分——语义由模型给的选项承载，机制只有一套。
//
// 与审批的边界（钉死）：choice 是普通问答、不是授权——本工具
// riskClass="read"（策略直行、不出审批卡），开的中断只认
// select/cancel（interrupts.ts 种类相容表），不碰 grant/放行/
// 作用域任何一面；审批该问的动作仍走审批管线，与本工具无关。
// 等待语义与审批同源（InterruptHub）：deadline 到点自解落
// timeout——等同用户未作答（2026-11-28 口径的同族扩展：审批卡
// 超时算拒绝是用户亲令，choice 同为停驻面、不许无限挂死，故一
// 并自解；解法按种类分，choice 落 timeout 而非 reject）；窗口内
// 点选照常同权，deadline 后已落定、迟到点选回不来。关服落定
// （同为 timeout）与用户放弃（cancel）都给模型一句明确回执，
// 不许挂死或假装有答案。
//
// 无人值守（unattended，2026-11-23 合并发版批）：定时/自动化 run
// 没有人在场作答，开 choice 中断只会白挂到 deadline 自解才落定、
// 白占一张挂票。故执行器在 context.mode==="unattended" 时不开中断、
// 立即以 unattended 结果返回：明确告诉模型没人能答、不许等、
// 不许把任何选项当已选——由模型自行合理决断或收尾说明。mode 由
// 工具管线自装配解析注入（tools/pipeline.ts），无装配时缺省＝
// 有人在场，逐字旧行为。
//
// 触发纪律（语言锚定批，2026-11-23）：本工具只许用于有真实待选
// 项的决定。对不可解析/无意义的短输入（裸 @提及、单个数字、人
// 名、碎片、乱码）不许调用本工具、更不许让用户给自己的输入分
// 类——只许用会话语言写一句简短人话追问。纪律双落点：行为规程
// 段（platform-facts）＋本工具 description（离调用最近的一层）；
// 机械硬拦不可行——执行器看不到用户原话，「无意义」是判断题，
// 硬拦只会误伤真实决定，故以提示层明示＋测试钉死文案为准。

import type { InterruptHub } from "../protocol/interrupts.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolAliasPresent as alias91, toolBoolChecked, toolUnknownExtra, type ToolExecutor } from "./types.js";

export interface ChoiceToolDeps {
  hub: InterruptHub;
  /** 等待窗覆盖（毫秒）；缺省用 hub 的缺省（30 分钟，与审批同口径）。 */
  timeoutMs?: number;
}

export interface ChoiceOption {
  id: string;
  label: string;
  description?: string;
}

const MIN_OPTIONS = 2;
const MAX_OPTIONS = 6;
const QUESTION_MAX = 2000;
const LABEL_MAX = 100;
const DESCRIPTION_MAX = 300;

/**
 * 模型给的选项归一：只认 label（必填）与 description（可选），id
 * 由本工具按序生成（o1…o6）——不收模型自报 id，呈现面与回调只认
 * 这份归一结果，detail 与出参同源。形状不合抛 ToolError(bad-args)，
 * 模型可据回执自纠重调。
 */
const INVISIBLE77 = /[\u200b-\u200f\u2060\ufeff\u00ad]/g;
function checkLabel77(label: string, what: string): void {
  // loop77: duplicate/invisible/bidi-spoofed labels make the user's
  // pick meaningless or deceptive; reject so the model re-asks plainly.
  if (!label.replace(INVISIBLE77, "").trim()) {
    throw new ToolError("bad-args", `${what} label must contain visible text`);
  }
  if (/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(label)) {
    throw new ToolError("bad-args", `${what} label must be a single line without control or bidi-override characters`);
  }
}

/* loop91 ask_choice/ask_user hardening. Baseline probe (loop90):
   model shapes the descriptions invite were refused whole-call
   (string options, text/name labels, prompt/choices aliases, kind
   multiple/MULTI/text, allowOther "false", single question object,
   null optional fields, JSON-string options, numeric labels,
   emoji labels counted in UTF-16 units), while unknown fields
   (value/icon/header), free questions carrying options, min/max on
   single questions, invisible/bidi questions and descriptions,
   duplicate questions and out-of-range timeouts (silently clamped)
   passed or vanished silently. Answer matching accepted duplicate
   selectedIds, over-maxSelect and two picks on a single question,
   and unbounded bidi-laden free text went straight to the model;
   ask_user reported unknown decisions as timeouts. Aliases now
   normalize without changing meaning, conflicting aliases and
   unknown fields refuse by name, and ordinary shapes are unchanged. */
const BIDI91 = /[\u202a-\u202e\u2066-\u2069]/;
const CTRL91 = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const cpLen91 = (v: string): number => [...v].length;
const ANSWER_MAX91 = 4000;

function unknown91(r: Record<string, unknown>, allowed: string[], what: string): void {
  const bad = toolUnknownExtra(r, allowed);
  if (bad.length)
    throw new ToolError("bad-args", `${what} has unknown field(s) ${bad.join(", ")} (allowed: ${allowed.join(", ")})`);
}
function text91(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "boolean") return String(v);
  return undefined;
}
function bool91(v: unknown, field: string): boolean | undefined {
  const r = toolBoolChecked(v, { nullAbsent: true, fold: false,
    trueWords: ["true"], falseWords: ["false"] });
  if (r.error) throw new ToolError("bad-args", `${field} must be a boolean`);
  return r.value;
}
function num91(v: unknown, field: string): number | undefined {
  if (v === undefined || v === null) return undefined;
  const n = typeof v === "number" ? v
    : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n)) throw new ToolError("bad-args", `${field} must be a finite number`);
  return n;
}
/** Question text: visible, no bidi/control (newlines/tabs allowed). */
function question91(v: unknown, what: string, emptyMsg: string): string {
  const raw = text91(v);
  const q = raw === undefined ? "" : raw.trim();
  if (!q || !q.replace(INVISIBLE77, "").trim()) throw new ToolError("bad-args", emptyMsg);
  if (BIDI91.test(q) || CTRL91.test(q))
    throw new ToolError("bad-args", `${what} must not contain control or bidi-override characters`);
  if (cpLen91(q) > QUESTION_MAX)
    throw new ToolError("bad-args", `${what} is too long (max ${QUESTION_MAX} characters)`);
  return q;
}
const QUESTION_ALIASES91 = ["question", "prompt", "title", "text"];
const OPTIONS_ALIASES91 = ["options", "choices", "items"];
const TIMEOUT_ALIASES91 = ["timeoutMinutes", "timeout_minutes", "timeout"];
function timeoutMin91(args: Record<string, unknown>, tool: string): number | undefined {
  const n = num91(alias91(args, TIMEOUT_ALIASES91, `${tool} timeoutMinutes`), `${tool} timeoutMinutes`);
  if (n === undefined) return undefined;
  if (n < 1 || n > 30)
    throw new ToolError("bad-args", `${tool} timeoutMinutes must be 1-30 (got ${n})`);
  return n;
}
/** User-typed answer: strip bidi/control, cap with an explicit marker
    (never reject the user's own answer, never flood the model). */
function sanitizeAnswer91(v: unknown): { text: string; truncated: boolean } | undefined {
  if (typeof v !== "string") return undefined;
  const clean = v.replace(/[\u202a-\u202e\u2066-\u2069\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (!clean) return undefined;
  const cps = [...clean];
  if (cps.length <= ANSWER_MAX91) return { text: clean, truncated: false };
  return { text: cps.slice(0, ANSWER_MAX91).join("") + "…[truncated]", truncated: true };
}

/** Options: array of strings or {label,description} objects (aliases
    text/name/title/value, desc/detail), a JSON-array string, or one
    newline-separated string (list markers stripped). */
function parseOptions91(raw: unknown, min: number, max: number, what: string,
    idOf: (i: number) => string): ChoiceOption[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    const t = raw.trim();
    if (t.startsWith("[")) {
      try { list = JSON.parse(t); }
      catch { throw new ToolError("bad-args", `${what} options string is not valid JSON`); }
    } else {
      list = t.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-•*]|\d+[.)])\s+/, "").trim()).filter(Boolean);
    }
  }
  if (!Array.isArray(list) || list.length < min || list.length > max) {
    throw new ToolError("bad-args",
      `${what} needs ${min}-${max} options, got ${Array.isArray(list) ? list.length : "a non-array"}`);
  }
  const seen = new Set<string>();
  return list.map((entry, index) => {
    const at = `${what} option ${index + 1}`;
    let labelRaw: unknown; let descRaw: unknown;
    if (typeof entry === "string" || typeof entry === "number" || typeof entry === "boolean") {
      labelRaw = entry;
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const r = entry as Record<string, unknown>;
      unknown91(r, ["label", "text", "name", "title", "value", "description", "desc", "detail"], at);
      labelRaw = alias91(r, ["label", "text", "name", "title", "value"], `${at} label`);
      descRaw = alias91(r, ["description", "desc", "detail"], `${at} description`);
    } else {
      throw new ToolError("bad-args", `${at} must be an object with a label`);
    }
    const labelText = text91(labelRaw);
    const label = labelText === undefined ? "" : labelText.trim().replace(/\s*[\r\n\t]+\s*/g, " ");
    if (!label) throw new ToolError("bad-args", `${at} needs a non-empty label`);
    checkLabel77(label, at);
    const key = label.normalize("NFKC").replace(INVISIBLE77, "").replace(/\s+/g, " ").toLowerCase();
    if (seen.has(key))
      throw new ToolError("bad-args", `${what} options must be distinct; "${label}" repeats`);
    seen.add(key);
    if (cpLen91(label) > LABEL_MAX)
      throw new ToolError("bad-args", `${at} label is too long (max ${LABEL_MAX} characters)`);
    let description = "";
    if (descRaw !== undefined) {
      const d = text91(descRaw);
      if (d === undefined) throw new ToolError("bad-args", `${at} description must be a string`);
      description = d.trim().replace(/\s*[\r\n\t]+\s*/g, " ");
      if (BIDI91.test(description) || CTRL91.test(description))
        throw new ToolError("bad-args", `${at} description must not contain control or bidi-override characters`);
      if (!description.replace(INVISIBLE77, "").trim()) description = "";
      if (cpLen91(description) > DESCRIPTION_MAX)
        throw new ToolError("bad-args", `${at} description is too long (max ${DESCRIPTION_MAX} characters)`);
    }
    return { id: idOf(index), label, ...(description ? { description } : {}) };
  });
}

export function normalizeChoiceOptions(raw: unknown): ChoiceOption[] {
  return parseOptions91(raw, MIN_OPTIONS, MAX_OPTIONS, "ask_choice", (i) => `o${i + 1}`);
}

export function registerChoiceTool(registry: ToolRegistry, deps: ChoiceToolDeps): void {
  const executor: ToolExecutor = async (args, context) => {
    unknown91(args, [...QUESTION_ALIASES91, ...OPTIONS_ALIASES91, ...TIMEOUT_ALIASES91], "ask_choice");
    const question = question91(alias91(args, QUESTION_ALIASES91, "ask_choice question"),
      "ask_choice question", "ask_choice needs a non-empty question");
    const options = normalizeChoiceOptions(alias91(args, OPTIONS_ALIASES91, "ask_choice options"));
    const timeoutMin = timeoutMin91(args, "ask_choice");
    if (context.mode === "unattended") {
      // 无人值守：不开中断、不等人（见文件头）——立即回 unattended
      // 结果，run 不挂起、模型据此自行决断或收尾。
      return {
        text: "This run is unattended (scheduled/automated): there is no user present to answer, so the choice was not presented and no option was picked. Do not wait for an answer and do not call ask_choice again in this run. Either make a reasonable choice yourself and note that you did, or wrap up stating what you would have asked.",
        details: { choice: { unattended: true } },
      };
    }
    const { promise } = deps.hub.open({
      sessionId: context.sessionId,
      kind: "choice",
      detail: {
        tool: "ask_choice",
        callId: context.callId,
        question,
        options,
      },
      ...(timeoutMin !== undefined ? { timeoutMs: timeoutMin * 60_000 }
        : deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
      ...(context.actor ? { actor: context.actor } : {}),
    });
    const resolution = await promise;
    if (resolution.decision === "select" && resolution.choiceId !== undefined) {
      const picked = options.find((option) => option.id === resolution.choiceId);
      if (picked) {
        const index = options.indexOf(picked);
        return {
          text: `The user picked option ${index + 1} of ${options.length}: "${picked.label}".`,
          details: { choice: { id: picked.id, index, label: picked.label } },
        };
      }
      // choiceId 对不上本次选项（呈现面/回调错位）：不编答案——
      // 如实回执让模型改用文字追问，审计事件里仍有原始 choiceId。
      return {
        text: `The user's selection could not be matched to the options offered (id "${resolution.choiceId}"). Ask again in plain words if you still need the answer.`,
        details: { choice: { unmatchedId: resolution.choiceId } },
      };
    }
    const free91 = resolution.decision === "select" ? sanitizeAnswer91(resolution.userSummary) : undefined;
    if (free91) {
      return {
        text: `The user answered in their own words instead of picking an option: "${free91.text}".`,
        details: { choice: { freeText: free91.text, ...(free91.truncated ? { truncated: true } : {}) } },
      };
    }
    if (resolution.decision === "cancel") {
      return {
        text: "The user dismissed the choice without picking an option. Do not treat any option as chosen; wrap up or proceed without this answer as fits the task.",
        details: { choice: { dismissed: true } },
      };
    }
    if (resolution.decision !== "timeout") {
      // loop77: an unrecognized decision must not be reported as a
      // timeout (the model would misread why nobody answered).
      return {
        text: "The choice was closed without a recognized answer. Do not treat any option as chosen; proceed without this answer or wrap up as fits the task.",
        details: { choice: { unanswered: true } },
      };
    }
    // timeout＝等待窗到点自解（或关服落定）：等同未作答——如实
    // 回执「等待超时未作答」，不许把任何选项当已选。
    return {
      text: "No answer was received for the choice before the waiting window expired, so it was closed as unanswered (timed out). Do not treat any option as chosen; proceed without this answer or wrap up as fits the task.",
      details: { choice: { unanswered: true, timedOut: true } },
    };
  };

  registry.register(
    {
      name: "ask_choice",
      description:
        "Ask the user to pick one of 2-6 options, presented as tappable buttons (Telegram) or clickable option rows (web) — never list numbered options in plain text for the user to type back. The run pauses until the user picks or the waiting window expires; an expired window closes the choice as unanswered and no option counts as picked. Use it whenever you would otherwise enumerate mutually exclusive options for the user to choose from, and as a continuation gate for long or multi-part output: deliver the first part, then call this with options like \"Continue\", \"Stop here\", \"Change direction\" and only continue when the user picks Continue. The result tells you exactly which option the user picked, or their free-text answer if they typed one instead. Only call this for a genuine decision between real alternatives you can name. Never call it for a message you cannot make sense of — a bare @mention, a lone number or name, a fragment, gibberish — and never ask the user to classify or explain their own message: for those, reply with one short plain-text clarifying question instead. Write the question and every option label in the conversation language stated in your context (otherwise the language the user is writing in). Options may be plain strings or {label, description} objects; timeoutMinutes (1-30) optionally shortens the waiting window.",
      parameters: {
        type: "object",
        properties: {
          question: { description: "The question shown above the options (required; prompt/title/text accepted)." },
          prompt: { description: "Alias of question." },
          title: { description: "Alias of question." },
          text: { description: "Alias of question." },
          options: { description: "2-6 options (required; choices/items accepted): strings or {label, description} objects." },
          choices: { description: "Alias of options." },
          items: { description: "Alias of options." },
          timeoutMinutes: { description: "Waiting window 1-30 minutes (default 30)." },
          timeout_minutes: { description: "Alias of timeoutMinutes." },
          timeout: { description: "Alias of timeoutMinutes (minutes)." },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    executor,
  );
}

/* ---------------- loopcont36: ask_user (multi/multi-question/Other) ---------------- */

export interface AskQuestion {
  id: string;
  question: string;
  kind: "single" | "multi" | "free";
  options: ChoiceOption[];
  allowOther: boolean;
  minSelect?: number;
  maxSelect?: number;
}

const KIND_ALIASES91: Record<string, "single" | "multi" | "free"> = {
  single: "single", single_choice: "single", radio: "single", select: "single", one: "single",
  multi: "multi", multiple: "multi", multi_choice: "multi", multiple_choice: "multi",
  checkbox: "multi", checkboxes: "multi", multi_select: "multi",
  free: "free", free_text: "free", text: "free", input: "free", open: "free",
};

export function normalizeAskQuestions(raw: unknown): AskQuestion[] {
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw.trim()); }
    catch { throw new ToolError("bad-args", "ask_user questions string is not valid JSON"); }
  }
  if (list && typeof list === "object" && !Array.isArray(list)) list = [list];
  if (!Array.isArray(list) || list.length < 1 || list.length > 4) {
    throw new ToolError("bad-args", `ask_user needs 1-4 questions, got ${Array.isArray(list) ? list.length : "a non-array"}`);
  }
  const seenQuestions = new Set<string>();
  return list.map((entry, qi) => {
    const at = `ask_user question ${qi + 1}`;
    if (!entry || typeof entry !== "object" || Array.isArray(entry))
      throw new ToolError("bad-args", `${at} must be an object`);
    const r = entry as Record<string, unknown>;
    unknown91(r, [...QUESTION_ALIASES91, "kind", "type", ...OPTIONS_ALIASES91,
      "allowOther", "allow_other", "other",
      "minSelect", "min_select", "min", "maxSelect", "max_select", "max"], at);
    const question = question91(alias91(r, QUESTION_ALIASES91, `${at} question`),
      `${at} question`, `${at} needs a question (max ${QUESTION_MAX} chars)`);
    const qKey = question.normalize("NFKC").replace(INVISIBLE77, "").replace(/\s+/g, " ").toLowerCase();
    if (seenQuestions.has(qKey))
      throw new ToolError("bad-args", `ask_user questions must be distinct; "${question}" repeats`);
    seenQuestions.add(qKey);
    const kindRaw = alias91(r, ["kind", "type"], `${at} kind`);
    let kind: "single" | "multi" | "free" = "single";
    if (kindRaw !== undefined) {
      const k = typeof kindRaw === "string"
        ? KIND_ALIASES91[kindRaw.trim().toLowerCase().replace(/-/g, "_")] : undefined;
      if (!k) throw new ToolError("bad-args", `${at} kind must be single, multi or free`);
      kind = k;
    }
    const allowOtherRaw = bool91(alias91(r, ["allowOther", "allow_other", "other"], `${at} allowOther`),
      `${at} allowOther`);
    const optionsRaw = alias91(r, OPTIONS_ALIASES91, `${at} options`);
    const minRaw = num91(alias91(r, ["minSelect", "min_select", "min"], `${at} minSelect`), `${at} minSelect`);
    const maxRaw = num91(alias91(r, ["maxSelect", "max_select", "max"], `${at} maxSelect`), `${at} maxSelect`);
    for (const [field, v] of [["minSelect", minRaw], ["maxSelect", maxRaw]] as const) {
      if (v !== undefined && !Number.isInteger(v))
        throw new ToolError("bad-args", `${at} ${field} must be a whole number (got ${v})`);
    }
    if (kind === "free") {
      if (optionsRaw !== undefined)
        throw new ToolError("bad-args", `${at} is free-text and takes no options; drop options or use kind single/multi`);
      if (allowOtherRaw === true)
        throw new ToolError("bad-args", `${at} is free-text; allowOther does not apply`);
      if (minRaw !== undefined || maxRaw !== undefined)
        throw new ToolError("bad-args", `${at} is free-text; minSelect/maxSelect do not apply`);
      return { id: `q${qi + 1}`, question, kind, options: [], allowOther: false };
    }
    const options = parseOptions91(optionsRaw, 2, 8, at, (i) => `q${qi + 1}o${i + 1}`);
    const allowOther = allowOtherRaw !== false;
    const selectable = options.length + (allowOther ? 1 : 0);
    if (kind === "single") {
      if ((minRaw !== undefined && minRaw > 1) || (maxRaw !== undefined && maxRaw !== 1))
        throw new ToolError("bad-args", `${at} is single-choice; minSelect/maxSelect above 1 need kind multi`);
      return { id: `q${qi + 1}`, question, kind, options, allowOther };
    }
    if (minRaw !== undefined && (minRaw < 0 || minRaw > selectable))
      throw new ToolError("bad-args", `${at} minSelect must be 0-${selectable} (got ${minRaw})`);
    if (maxRaw !== undefined && (maxRaw < 1 || maxRaw > selectable))
      throw new ToolError("bad-args", `${at} maxSelect must be 1-${selectable} (got ${maxRaw})`);
    if (minRaw !== undefined && maxRaw !== undefined && minRaw > maxRaw)
      throw new ToolError("bad-args", `${at} minSelect ${minRaw} exceeds maxSelect ${maxRaw}`);
    return {
      id: `q${qi + 1}`, question, kind, options, allowOther,
      ...(minRaw !== undefined ? { minSelect: minRaw } : {}),
      ...(maxRaw !== undefined ? { maxSelect: maxRaw } : {}),
    };
  });
}

export function registerAskUserTool(registry: ToolRegistry, deps: ChoiceToolDeps): void {
  const executor: ToolExecutor = async (args, context) => {
    // A bare single question ({question, options, kind}) at top level
    // is the same ask as questions:[that question].
    const bare91 = args.questions === undefined
      && OPTIONS_ALIASES91.some((k) => args[k] !== undefined);
    if (!bare91) unknown91(args, ["questions", "question", ...TIMEOUT_ALIASES91], "ask_user");
    const questions = normalizeAskQuestions(bare91
      ? [{ question: alias91(args, QUESTION_ALIASES91, "ask_user question"),
           kind: alias91(args, ["kind", "type"], "ask_user kind"),
           options: alias91(args, OPTIONS_ALIASES91, "ask_user options"),
           allowOther: alias91(args, ["allowOther", "allow_other", "other"], "ask_user allowOther"),
           minSelect: alias91(args, ["minSelect", "min_select", "min"], "ask_user minSelect"),
           maxSelect: alias91(args, ["maxSelect", "max_select", "max"], "ask_user maxSelect") }]
      : alias91(args, ["questions", "question"], "ask_user questions"));
    if (bare91) unknown91(args, [...QUESTION_ALIASES91, "kind", "type", ...OPTIONS_ALIASES91,
      "allowOther", "allow_other", "other", "minSelect", "min_select", "min",
      "maxSelect", "max_select", "max", ...TIMEOUT_ALIASES91], "ask_user");
    const timeoutMin = timeoutMin91(args, "ask_user");
    if (context.mode === "unattended") {
      return {
        text: "This run is unattended (scheduled/automated): there is no user present to answer, so the questions were not presented and nothing was picked. Do not wait and do not call ask_user again in this run. Make reasonable choices yourself and note that you did, or wrap up stating what you would have asked.",
        details: { ask: { unattended: true } },
      };
    }
    const first = questions[0]!;
    const { promise } = deps.hub.open({
      sessionId: context.sessionId,
      kind: "choice",
      detail: {
        tool: "ask_user",
        callId: context.callId,
        questions,
        // Legacy compat fields: older faces (TG) render question/options.
        question: first.question,
        options: first.options,
      },
      ...(timeoutMin !== undefined ? { timeoutMs: timeoutMin * 60_000 }
        : deps.timeoutMs !== undefined ? { timeoutMs: deps.timeoutMs } : {}),
      ...(context.actor ? { actor: context.actor } : {}),
    });
    const resolution = await promise;
    if (resolution.decision === "select" && resolution.answers?.length) {
      // loop77: answers are matched back to the questions asked —
      // unknown question/option ids, Other text where allowOther was
      // off, duplicates and below-minimum selections are not presented
      // to the model as the user's answer.
      const lines: string[] = [];
      const structured: Record<string, unknown>[] = [];
      const answeredIds = new Set<string>();
      for (const a of resolution.answers) {
        if (!a || typeof a !== "object") continue;
        const q = questions.find((x) => x.id === a.questionId);
        if (!q || answeredIds.has(q.id)) continue;
        const pickedIds = [...new Set(Array.isArray(a.selectedIds) ? a.selectedIds : [])];
        const picked = pickedIds
          .map((id) => q.options.find((o) => o.id === id)?.label)
          .filter((label): label is string => label !== undefined);
        const other = q.allowOther ? sanitizeAnswer91(a.otherText) : undefined;
        const otherText = other?.text;
        const freeAns = q.kind === "free" ? sanitizeAnswer91(a.text) : undefined;
        const text = freeAns?.text;
        const count = picked.length + (otherText ? 1 : 0);
        // loop91: a single question answered with two picks, or a
        // multi answered past maxSelect, is not the user's valid
        // answer to the question as asked — leave it unanswered.
        if (q.kind === "single" && count > 1) continue;
        if (q.kind === "multi" && q.maxSelect !== undefined && count > q.maxSelect) continue;
        if (q.kind === "multi" && q.minSelect !== undefined && count < q.minSelect) continue;
        if (q.kind !== "free" && count === 0) continue;
        if (q.kind === "free" && !text) continue;
        answeredIds.add(q.id);
        const labels = [...picked, ...(otherText ? [`Other: ${otherText}`] : []), ...(text ? [text] : [])];
        lines.push(`- ${q.question}: ${labels.join(", ")}`);
        structured.push({ questionId: q.id, question: q.question, labels,
          ...(otherText ? { otherText } : {}), ...(text ? { text } : {}),
          ...((other?.truncated || freeAns?.truncated) ? { truncated: true } : {}) });
      }
      if (!structured.length) {
        return {
          text: "The user's answers could not be matched to the questions asked, so nothing counts as answered. Ask again in plain words if still needed.",
          details: { ask: { unmatchedAnswers: true } },
        };
      }
      const unanswered = questions.filter((q) => !answeredIds.has(q.id));
      return {
        text: `The user answered:\n${lines.join("\n")}` +
          (unanswered.length ? `\nNot answered: ${unanswered.map((q) => q.question).join("; ")}` : ""),
        details: { ask: { answers: structured, ...(unanswered.length ? { unanswered: unanswered.map((q) => q.id) } : {}) } },
      };
    }
    if (resolution.decision === "select" && resolution.choiceId !== undefined) {
      // Legacy face answered the first question only.
      const picked = first.options.find((o) => o.id === resolution.choiceId);
      return {
        text: picked
          ? `The user picked "${picked.label}" for: ${first.question} (answered on a surface that shows one question; remaining questions were not answered — ask again if still needed).`
          : "The user's selection could not be matched. Ask again in plain words if still needed.",
        details: { ask: { legacyPick: picked?.label ?? null } },
      };
    }
    const free91 = resolution.decision === "select" ? sanitizeAnswer91(resolution.userSummary) : undefined;
    if (free91) {
      return {
        text: `The user answered in their own words: "${free91.text}".`,
        details: { ask: { freeText: free91.text, ...(free91.truncated ? { truncated: true } : {}) } },
      };
    }
    if (resolution.decision === "cancel") {
      return {
        text: "The user dismissed the questions without answering. Do not treat any option as chosen; proceed without these answers or wrap up as fits the task.",
        details: { ask: { dismissed: true } },
      };
    }
    if (resolution.decision !== "timeout") {
      // loop91: unknown/empty select is not a timeout (ask_choice
      // already distinguished this in loop77; ask_user did not).
      return {
        text: "The questions were closed without a recognized answer. Do not treat any option as chosen; proceed without these answers or wrap up as fits the task.",
        details: { ask: { unanswered: true } },
      };
    }
    return {
      text: "No answer was received before the waiting window expired, so the questions were closed as unanswered (timed out). Do not treat any option as chosen; proceed without these answers or wrap up as fits the task.",
      details: { ask: { unanswered: true, timedOut: true } },
    };
  };
  registry.register(
    {
      name: "ask_user",
      description:
        "Ask the user one or more structured questions in the conversation: 1-4 questions, each single-choice, multi-choice (checkboxes), or free-text; choice questions carry 2-8 options plus an Other free-text entry unless allowOther=false. The run pauses until the user submits, dismisses, or the waiting window expires (unanswered — nothing counts as picked). Prefer this over ask_choice when you need several decisions at once or multiple selections; use ask_choice for a single quick pick or a continuation gate. Only ask genuine decisions between real alternatives you can name — never ask the user to classify their own message. Write questions and labels in the conversation language. Options may be plain strings or {label, description} objects; a single question object (or bare {question, options}) is accepted in place of a one-element array.",
      parameters: {
        type: "object",
        properties: {
          questions: {
            description: "1-4 questions (required, or one bare question object): each {question, kind single|multi|free, options 2-8 strings or {label, description}, allowOther, minSelect, maxSelect}. Aliases prompt/choices/type/allow_other accepted.",
          },
          question: { description: "Bare single-question form: the question (with options/kind below)." },
          prompt: { description: "Alias of question (bare form)." },
          title: { description: "Alias of question (bare form)." },
          text: { description: "Alias of question (bare form)." },
          kind: { description: "Bare form kind: single, multi or free." },
          type: { description: "Alias of kind (bare form)." },
          options: { description: "Bare form options: 2-8 strings or {label, description}." },
          choices: { description: "Alias of options (bare form)." },
          items: { description: "Alias of options (bare form)." },
          allowOther: { description: "Bare form: allow an Other free-text entry (default true)." },
          allow_other: { description: "Alias of allowOther." },
          other: { description: "Alias of allowOther." },
          minSelect: { description: "Bare multi form: minimum picks." },
          min_select: { description: "Alias of minSelect." },
          min: { description: "Alias of minSelect." },
          maxSelect: { description: "Bare multi form: maximum picks." },
          max_select: { description: "Alias of maxSelect." },
          max: { description: "Alias of maxSelect." },
          timeoutMinutes: { description: "Waiting window 1-30 minutes (default 30)." },
          timeout_minutes: { description: "Alias of timeoutMinutes." },
          timeout: { description: "Alias of timeoutMinutes (minutes)." },
        },
      },
      source: "builtin",
      riskClass: "read",
    },
    executor,
  );
}
