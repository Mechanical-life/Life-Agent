// 会话任务清单 update_tasks（loopcont36）：per-session、5 状态、
// 稳定 id、set/add/update/clear_done、version+progress、run 结束
// reconcile。旧 per-bot 首读迁移一次不双写；旧 {text,done} 兼容。
import { EventTypes, type ActorRef } from "../kernel/events.js";
import { type EventLog } from "../kernel/event-log.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolAliasChecked, toolBoolChecked, type ToolExecutor } from "./types.js";

export const TASKS_LIMITS = { maxItems: 30, maxTextChars: 200 } as const;
export type TaskState = "pending" | "in_progress" | "completed" | "blocked" | "cancelled";
export interface SessionTask { id: string; text: string; done: boolean; state: TaskState; note?: string }
export interface TaskPlan {
  tasks: SessionTask[]; version: number;
  progress: { done: number; total: number; inProgress: number; blocked: number };
}
const STATES = new Set<TaskState>(["pending", "in_progress", "completed", "blocked", "cancelled"]);

/* loop78: "Completed"/"doing"/done:"false" silently became
   pending/completed — the checklist showed a state nobody chose.
   Case/alias shapes models actually emit parse; anything else
   refuses loudly on the strict (tool) path, stored legacy rows
   keep the old lenient read. */
const STATE_ALIASES78: Record<string, TaskState> = {
  pending: "pending", open: "pending", todo: "pending", "to-do": "pending",
  in_progress: "in_progress", "in-progress": "in_progress", doing: "in_progress",
  working: "in_progress", started: "in_progress",
  completed: "completed", complete: "completed", done: "completed", finished: "completed",
  blocked: "blocked", stuck: "blocked",
  cancelled: "cancelled", canceled: "cancelled", dropped: "cancelled",
  /* loop92: shapes models actually emit (camel/space/wip/Chinese/
     checkbox glyphs) were refused or, worse, schema-blocked. */
  not_started: "pending", queued: "pending", "待办": "pending",
  "未开始": "pending", "待处理": "pending", "☐": "pending", "⬜": "pending",
  inprogress: "in_progress", wip: "in_progress", active: "in_progress",
  "进行中": "in_progress", "正在进行": "in_progress",
  "已完成": "completed", "完成": "completed", "✅": "completed",
  "☑": "completed", "✔": "completed",
  paused: "blocked", on_hold: "blocked", "阻塞": "blocked",
  "受阻": "blocked", "卡住": "blocked",
  skipped: "cancelled", "已取消": "cancelled", "取消": "cancelled",
};
const BIDI92 = /[\u202a-\u202e\u2066-\u2069\u200e\u200f\u061c]/;
const CTRL92 = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const INVIS92 = /[\s\u200b-\u200d\ufeff\u00ad]/g;
function bad92(msg: string): never { throw new ToolError("bad-tasks", msg); }
function cleanLine92(v: string, what: string, lenient: boolean): string {
  /* loop92: newline in text/note forged "- [completed] …" receipt
     lines; bidi/control rode into the checklist bubble. */
  if (!lenient && BIDI92.test(v)) bad92(`task ${what} must not contain bidi control characters`);
  if (!lenient && CTRL92.test(v)) bad92(`task ${what} must not contain control characters`);
  return v.replace(BIDI92, "").replace(CTRL92, "")
    .replace(/[\r\n\t]+/g, " ").trim();
}
function alias92(item: Record<string, unknown>, names: string[], what: string): unknown {
  const r = toolAliasChecked(item, names, what, { canon: (v) => JSON.stringify(v) });
  if (r.error) bad92(r.error);
  return r.value;
}
function bool92(raw: unknown, what: string, lenient: boolean): boolean | undefined {
  const r = toolBoolChecked(raw, { nullAbsent: true, emptyAbsent: true });
  if (!r.error) return r.value;
  if (!lenient) bad92(`task ${what} must be true or false, got ${JSON.stringify(raw)}`);
  return Boolean(raw);
}
function doneOf92(item: Record<string, unknown>, lenient: boolean): boolean | undefined {
  /* loop92: checked/completed/isDone silently left tasks pending. */
  const vals = ["done", "checked", "completed", "isDone", "is_done"]
    .map((n) => bool92(item[n], n, lenient)).filter((x) => x !== undefined);
  if (!lenient && vals.length > 1 && vals.some((x) => x !== vals[0]))
    bad92("conflicting done/checked/completed fields carry different values; send one");
  return vals[0];
}
function parseState78(raw: unknown, doneRaw: unknown, lenient: boolean,
  doneBool92?: boolean): TaskState | undefined {
  const done = doneBool92 !== undefined ? doneBool92 : bool92(doneRaw, "done", lenient);
  if (raw !== undefined && raw !== null && raw !== "") {
    const key = typeof raw === "string"
      ? raw.trim().replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[\s-]+/g, "_")
      : "";
    const hit = STATE_ALIASES78[key] ?? STATE_ALIASES78[typeof raw === "string" ? raw.trim() : ""];
    if (hit) {
      /* loop92: state=pending + done=true silently picked state. */
      if (!lenient && done !== undefined && (hit === "completed") !== done)
        bad92(`task state "${String(raw)}" conflicts with done=${done}; send one`);
      return hit;
    }
    if (!lenient)
      throw new ToolError("bad-tasks",
        `unknown task state ${JSON.stringify(raw)} (use pending/in_progress/completed/blocked/cancelled)`);
  }
  return done === undefined ? undefined : done ? "completed" : "pending";
}
function normalizeState(raw: unknown, done: boolean): TaskState {
  return parseState78(raw, done, true) ?? "pending";
}
const TEXT_ALIASES92 = ["text", "title", "name", "label", "task", "content"];
const NOTE_ALIASES92 = ["note", "detail", "comment"];
const ITEM_FIELDS92 = new Set(["id", ...TEXT_ALIASES92, "newText", "new_text",
  "state", "status", "done", "checked", "completed", "isDone", "is_done",
  ...NOTE_ALIASES92]);
function unknownItem92(item: Record<string, unknown>, lenient: boolean): void {
  if (lenient) return;
  const bad = Object.keys(item).filter((k) => !ITEM_FIELDS92.has(k));
  if (bad.length)
    bad92(`unknown task field(s) ${bad.join(", ")} (supported: id, text, state, done, note); nothing was changed`);
}
function entry92(entry: unknown, lenient: boolean): Record<string, unknown> {
  /* loop92: string items (["甲","乙"], markdown checkboxes) read as
     {} and silently EMPTIED the whole list on op=set. */
  if (typeof entry === "string" || typeof entry === "number") {
    const raw = String(entry).trim();
    const box = /^(?:[-*+]\s*)?\[( |x|X|✓)\]\s*(.*)$/.exec(raw);
    if (box) return { text: box[2], done: box[1] !== " " };
    return { text: raw.replace(/^(?:[-*+]\s+|\d+[.)]\s+)/, "") };
  }
  if (entry && typeof entry === "object" && !Array.isArray(entry))
    return entry as Record<string, unknown>;
  if (!lenient) bad92("each task must be a string or an object with a text field");
  return {};
}
export function parseTasks92(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const t = raw.trim();
  if (!t) return [];
  if (t.startsWith("[") || t.startsWith("{")) {
    try { return JSON.parse(t); }
    catch { throw new ToolError("bad-tasks", "tasks must be a JSON array"); }
  }
  return t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
}
function textOf92(item: Record<string, unknown>, lenient: boolean): string {
  const raw = alias92(item, TEXT_ALIASES92, "text");
  if (raw === undefined) return "";
  if (!lenient && typeof raw !== "string" && typeof raw !== "number")
    bad92("each task needs a text string");
  return cleanLine92(String(raw), "text", lenient);
}
function noteOf92(item: Record<string, unknown>, lenient: boolean): string | undefined {
  const raw = alias92(item, NOTE_ALIASES92, "note");
  if (raw === undefined) return undefined;
  if (!lenient && typeof raw !== "string" && typeof raw !== "number")
    bad92("task note must be a string");
  const note = cleanLine92(String(raw), "note", lenient);
  if (!note || !note.replace(INVIS92, "")) return undefined;
  if (!lenient && [...note].length > 200)
    bad92("task note is too long (max 200 chars); shorten it");
  return [...note].slice(0, 200).join("");
}
function idOf92(item: Record<string, unknown>, lenient: boolean): string {
  const raw = item.id;
  if (raw === undefined || raw === null || raw === "") return "";
  if (!lenient && typeof raw !== "string" && typeof raw !== "number")
    bad92("task id must be a string of at most 64 chars");
  const id = String(raw).trim();
  if (!lenient && ([...id].length > 64 || /\s/.test(id) || BIDI92.test(id) || CTRL92.test(id)))
    bad92("task id must be a string of at most 64 chars without spaces or control characters");
  return [...id].slice(0, 64).join("");
}

export function cleanTaskList(rawIn: unknown, prior: SessionTask[] = [],
  opts78: { lenient?: boolean; keepDuplicates92?: boolean } = {}): SessionTask[] {
  const lenient78 = opts78.lenient === true;
  let raw = parseTasks92(rawIn);
  if (raw && typeof raw === "object" && !Array.isArray(raw)) raw = [raw];
  if (!Array.isArray(raw)) throw new ToolError("bad-tasks", "tasks must be a JSON array");
  if (raw.length > TASKS_LIMITS.maxItems)
    throw new ToolError("bad-tasks", `tasks limited to ${TASKS_LIMITS.maxItems} items, got ${raw.length} (not silently truncated)`);
  const priorByText = new Map(prior.map((t) => [t.text, t.id]));
  const used = new Set<string>();
  const explicitIds92 = new Set<string>();
  const seenText92 = new Set<string>();
  let seq = prior.length;
  const out: SessionTask[] = [];
  for (const entry of raw) {
    const item = entry92(entry, lenient78);
    unknownItem92(item, lenient78);
    if (!lenient78 && (item.newText !== undefined || item.new_text !== undefined))
      bad92("newText is only for op=update (rename); use text when setting/adding");
    const textFull78 = textOf92(item, lenient78);
    if (!textFull78 || !textFull78.replace(INVIS92, "")) {
      /* loop92: blank/invisible items silently vanished (and a list
         of them wiped the plan); strict path refuses by name. */
      if (!lenient78) bad92("each task needs a non-blank text");
      continue;
    }
    if (!lenient78 && [...textFull78].length > TASKS_LIMITS.maxTextChars)
      throw new ToolError("bad-tasks",
        `task text is too long (${[...textFull78].length} > ${TASKS_LIMITS.maxTextChars} chars): "${textFull78.slice(0, 40)}…"; shorten it`);
    const text = [...textFull78].slice(0, TASKS_LIMITS.maxTextChars).join("");
    const dupKey92 = text.normalize("NFKC").toLowerCase();
    if (seenText92.has(dupKey92) && !lenient78 && !opts78.keepDuplicates92)
      bad92(`duplicate task "${text}" on the same list; merge them into one item`);
    seenText92.add(dupKey92);
    const state = parseState78(alias92(item, ["state", "status"], "state"),
      undefined, lenient78, doneOf92(item, lenient78)) ?? "pending";
    const note = noteOf92(item, lenient78);
    const explicitId92 = idOf92(item, lenient78);
    if (!lenient78 && explicitId92 && explicitIds92.has(explicitId92))
      bad92(`duplicate task id "${explicitId92}"; ids must be unique (the second item was not silently renumbered)`);
    if (explicitId92) explicitIds92.add(explicitId92);
    let id = explicitId92 || priorByText.get(text) || "";
    if (!id || used.has(id)) { do { seq += 1; id = `t${seq}`; } while (used.has(id)); }
    used.add(id);
    out.push({ id, text, state, done: state === "completed",
      ...(note ? { note } : {}) });
  }
  return out;
}

function progressOf(tasks: SessionTask[]): TaskPlan["progress"] {
  return {
    done: tasks.filter((t) => t.state === "completed").length,
    total: tasks.filter((t) => t.state !== "cancelled").length,
    inProgress: tasks.filter((t) => t.state === "in_progress").length,
    blocked: tasks.filter((t) => t.state === "blocked").length,
  };
}

const OP_ALIASES92: Record<string, string> = {
  set: "set", replace: "set", create: "set", init: "set", plan: "set",
  add: "add", append: "add", insert: "add",
  update: "update", edit: "update", modify: "update", patch: "update",
  complete: "complete", finish: "complete", done: "complete",
  remove: "remove", delete: "remove", drop: "remove",
  clear_done: "clear_done", cleardone: "clear_done",
  clear_completed: "clear_done", remove_done: "clear_done",
  clear: "clear", clear_all: "clear", reset: "clear", empty: "clear",
};
export function normalizeOp92(op: unknown): string {
  if (op === undefined || op === null || op === "") return "set";
  if (typeof op !== "string")
    throw new ToolError("bad-tasks", "update_tasks op must be a string (set/add/update/complete/remove/clear_done/clear)");
  const key = op.trim().replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[\s-]+/g, "_");
  return OP_ALIASES92[key] ?? key;
}

const TASKS_PATH = "session-tasks";

export class SessionTaskLists {
  private readonly log: EventLog;
  private readonly sessionId: string;
  constructor(log: EventLog, sessionId = "runtime") { this.log = log; this.sessionId = sessionId; }
  private keyOf(botId: string, sessionId?: string): string {
    /* loop78: raw colon-join collided — bot "a:b"+session "c" and
       bot "a"+session "b:c" shared one checklist across sessions. */
    return sessionId
      ? `${TASKS_PATH}:${encodeURIComponent(botId)}:${encodeURIComponent(sessionId)}`
      : `${TASKS_PATH}:${encodeURIComponent(botId)}`;
  }
  private legacyKey78(botId: string, sessionId?: string): string {
    return sessionId ? `${TASKS_PATH}:${botId}:${sessionId}` : `${TASKS_PATH}:${botId}`;
  }
  private readKey78(key: string): { tasks: SessionTask[]; version: number; exists: boolean } {
    let tasks: SessionTask[] = []; let version = 0; let exists = false;
    for (const event of this.log.queryAudit({ sessionId: this.sessionId })) {
      if (event.type !== EventTypes.StateSet) continue;
      const data = event.data as { path?: unknown; tasks?: unknown; version?: unknown };
      if (data.path !== key) continue;
      exists = true;
      if (Array.isArray(data.tasks)) tasks = cleanTaskList(data.tasks, tasks, { lenient: true });
      version = typeof data.version === "number" ? data.version : version + 1;
    }
    return { tasks, version, exists };
  }
  private readRecord(botId: string, sessionId?: string):
    { tasks: SessionTask[]; version: number; exists: boolean; legacy78?: boolean } {
    const cur = this.readKey78(this.keyOf(botId, sessionId));
    if (cur.exists) return cur;
    const legacy = this.readKey78(this.legacyKey78(botId, sessionId));
    return legacy.exists ? { ...legacy, legacy78: true } : cur;
  }
  plan(botId: string, sessionId?: string): TaskPlan {
    let rec = this.readRecord(botId, sessionId);
    if (rec.legacy78 && rec.exists)
      rec = this.write(botId, sessionId, rec.tasks, undefined, true); /* loop78 migrate key */
    else if (sessionId && !rec.exists) {
      const legacy = this.readRecord(botId);
      if (legacy.exists && legacy.tasks.length) rec = this.write(botId, sessionId, legacy.tasks, undefined, true);
    }
    return { tasks: rec.tasks, version: rec.version, progress: progressOf(rec.tasks) };
  }
  list(botId: string, sessionId?: string): SessionTask[] { return this.plan(botId, sessionId).tasks; }
  private write(botId: string, sessionId: string | undefined, tasks: SessionTask[], actor?: ActorRef, migrated = false) {
    const version = this.readRecord(botId, sessionId).version + 1;
    this.log.append(this.sessionId, EventTypes.StateSet, {
      path: this.keyOf(botId, sessionId), botId,
      ...(sessionId ? { sessionId } : {}), tasks, version,
      ...(migrated ? { migratedFromBot: true } : {}),
    }, actor);
    return { tasks, version, exists: true };
  }
  replace(botId: string, raw: unknown, actor?: ActorRef, sessionId?: string): SessionTask[] {
    const clean = cleanTaskList(raw, this.plan(botId, sessionId).tasks);
    this.write(botId, sessionId, clean, actor);
    return clean;
  }
  apply(botId: string, sessionId: string | undefined, op: string, rawIn: unknown, actor?: ActorRef)
    : { plan: TaskPlan; warnings: string[] } {
    const prior = this.plan(botId, sessionId).tasks;
    const op78 = normalizeOp92(op);
    const raw = parseTasks92(rawIn);
    let next: SessionTask[];
    const warnings: string[] = [];
    if (op78 === "set") {
      next = cleanTaskList(raw, prior);
      if (!next.length && prior.length)
        warnings.push("The task list is now empty (op=set with no items cleared the previous plan).");
    }
    else if (op78 === "add") {
      /* loop78: adding an already-listed task duplicated the row. */
      const incoming78 = cleanTaskList(Array.isArray(raw) ? raw : [raw], prior);
      const seen78 = new Set(prior.map((t) => t.text.normalize("NFKC").toLowerCase()));
      const fresh78 = incoming78.filter((t) => {
        const k = t.text.normalize("NFKC").toLowerCase();
        if (seen78.has(k)) {
          const old92 = prior.find((x) => x.text.normalize("NFKC").toLowerCase() === k);
          warnings.push(`"${t.text}" is already on the list; not added twice.` +
            (old92 && old92.state !== t.state
              ? ` Its state was left as ${old92.state}; use op=update to change it.` : ""));
          return false;
        }
        seen78.add(k); return true;
      });
      next = cleanTaskList([...prior, ...fresh78], prior, { keepDuplicates92: true });
    }
    else if (op78 === "update" || op78 === "complete" || op78 === "remove") {
      next = prior.map((t) => ({ ...t }));
      const entries92 = Array.isArray(raw) ? raw : [raw];
      if (!entries92.length) bad92(`update_tasks op=${op78} needs at least one task item`);
      const targeted92 = new Set<string>();
      for (const entry of entries92) {
        if (typeof entry === "string" || typeof entry === "number") {
          if (op78 === "update")
            bad92(`update item "${String(entry).slice(0, 40)}" only names a task; add a state, note or newText to change it`);
        }
        const item = entry92(entry, false);
        unknownItem92(item, false);
        const idWanted92 = idOf92(item, false);
        const textWanted92 = textOf92(item, false);
        /* loop78: id wins over text — the old OR-match updated
           whichever of the two tasks came first in the list. */
        let idx = idWanted92 ? next.findIndex((t) => t.id === idWanted92) : -1;
        if (idx < 0 && textWanted92)
          idx = next.findIndex((t) => t.text === textWanted92 ||
            t.text.normalize("NFKC").toLowerCase() === textWanted92.normalize("NFKC").toLowerCase());
        if (idx < 0) {
          if (!idWanted92 && !textWanted92)
            bad92(`update_tasks op=${op78} item needs an id or text identifying the task`);
          throw new ToolError("bad-tasks",
            `update target not found: ${idWanted92 || textWanted92} (current ids: ${next.map((t) => t.id).join(", ") || "none"})`);
        }
        const target92 = next[idx]!;
        if (targeted92.has(target92.id))
          bad92(`task "${target92.text}" (${target92.id}) is targeted twice in one op=${op78}; send one entry per task`);
        targeted92.add(target92.id);
        if (op78 === "remove") {
          if (alias92(item, ["state", "status"], "state") !== undefined ||
              doneOf92(item, false) !== undefined || noteOf92(item, false) !== undefined ||
              item.newText !== undefined || item.new_text !== undefined)
            bad92("op=remove takes only id/text per item; state/note/newText would be silently ignored");
          next.splice(idx, 1);
          continue;
        }
        const givenState92 = parseState78(alias92(item, ["state", "status"], "state"),
          undefined, false, doneOf92(item, false));
        if (op78 === "complete" && givenState92 !== undefined && givenState92 !== "completed")
          bad92(`op=complete conflicts with state "${String(alias92(item, ["state", "status"], "state"))}" for "${target92.text}"; use op=update`);
        const state = op78 === "complete" ? "completed" as TaskState
          : givenState92 ?? target92.state;
        const renameRaw92 = alias92(item, ["newText", "new_text"], "newText");
        let text78 = target92.text;
        const rename92 = renameRaw92 !== undefined ? renameRaw92
          : (idWanted92 && textWanted92 && textWanted92 !== target92.text ? textWanted92 : undefined);
        if (rename92 !== undefined) {
          if (typeof rename92 !== "string" && typeof rename92 !== "number")
            bad92("task text must be a string");
          text78 = cleanLine92(String(rename92), "text", false);
          if (!text78 || !text78.replace(INVIS92, ""))
            throw new ToolError("bad-tasks", "task text must not be blank (use state cancelled or clear_done to remove it)");
          if ([...text78].length > TASKS_LIMITS.maxTextChars)
            throw new ToolError("bad-tasks", `task text is too long (max ${TASKS_LIMITS.maxTextChars} chars); shorten it`);
          if (next.some((t, i) => i !== idx &&
              t.text.normalize("NFKC").toLowerCase() === text78.normalize("NFKC").toLowerCase()))
            bad92(`duplicate task "${text78}" on the same list; merge them into one item`);
        }
        const noteGiven92 = NOTE_ALIASES92.some((n) => item[n] !== undefined && item[n] !== null);
        const note92 = noteOf92(item, false);
        if (op78 === "update" && givenState92 === undefined && rename92 === undefined && !noteGiven92)
          bad92(`update item for "${target92.text}" changes nothing; add a state, note or newText`);
        const { note: _oldNote78, ...rest78 } = target92;
        next[idx] = { ...rest78, text: text78, state, done: state === "completed",
          ...(noteGiven92 ? (note92 ? { note: note92 } : {})
            : (_oldNote78 ? { note: _oldNote78 } : {})) };
      }
    }
    else if (op78 === "clear_done" || op78 === "clear") {
      const given92 = Array.isArray(raw) ? raw : (raw === undefined || raw === null ? [] : [raw]);
      if (given92.length)
        bad92(`op=${op78} takes no tasks; the ${given92.length} item(s) sent would be silently ignored (use op=remove for named items)`);
      next = op78 === "clear" ? []
        : prior.filter((t) => t.state !== "completed" && t.state !== "cancelled");
    }
    else throw new ToolError("bad-tasks", `unknown update_tasks op "${op}" (set/add/update/complete/remove/clear_done/clear)`);
    const rec = this.write(botId, sessionId, next, actor);
    const inProg = next.filter((t) => t.state === "in_progress");
    if (inProg.length > 1)
      warnings.push(`${inProg.length} tasks are in_progress at once; keep one in_progress unless they truly run in parallel (note the parallel link on each).`);
    return { plan: { tasks: rec.tasks, version: rec.version, progress: progressOf(rec.tasks) }, warnings };
  }
  reconcile(botId: string, sessionId: string | undefined, actor?: ActorRef): boolean {
    const { tasks } = this.plan(botId, sessionId);
    if (!tasks.some((t) => t.state === "in_progress")) return false;
    this.write(botId, sessionId, tasks.map((t) => t.state === "in_progress"
      ? { ...t, state: "blocked" as TaskState, done: false,
          /* loop92: suffix pushed note past its 200 cap and the
             lenient re-read then cut the suffix itself off. */
          note: [...`${t.note ? `${t.note} ` : ""}[interrupted: run ended]`].slice(0, 200).join("") }
      : t), actor);
    return true;
  }
}

export function registerUpdateTasksTool(registry: ToolRegistry, lists: SessionTaskLists): void {
  const executor: ToolExecutor = async (args, context) => {
    /* loop92: unknown top-level fields and alias conflicts were
       silently dropped/picked; null means omitted everywhere. */
    const TOP92 = ["op", "action", "tasks", "items", "item", "list", "todos", "checklist"];
    const badTop92 = Object.keys(args).filter((k) => !TOP92.includes(k));
    if (badTop92.length)
      bad92(`unknown update_tasks field(s) ${badTop92.join(", ")} (supported: op, tasks); nothing was changed`);
    const botId = context.actor?.botId ?? context.sessionId;
    if (!botId || !context.sessionId)
      throw new ToolError("bad-tasks", "update_tasks needs a session context");
    const opRaw92 = alias92(args, ["op", "action"], "op");
    const op = normalizeOp92(opRaw92);
    let parsed: unknown = alias92(args, ["tasks", "items", "item", "list", "todos", "checklist"], "tasks");
    parsed = parseTasks92(parsed);
    if (parsed === undefined && op !== "clear_done" && op !== "clear")
      throw new ToolError("bad-tasks", "update_tasks needs tasks (array) or op clear_done/clear");
    const { plan, warnings } = lists.apply(botId, context.sessionId, op, parsed ?? [], context.actor);
    const p = plan.progress;
    return {
      text: `task list updated (v${plan.version}): ${p.done}/${p.total} done` +
        (p.inProgress ? `, ${p.inProgress} in progress` : "") +
        (p.blocked ? `, ${p.blocked} blocked` : "") +
        (warnings.length ? `\nWarning: ${warnings.join(" ")}` : "") +
        (plan.tasks.length ? `\n${plan.tasks.map((t) => `- [${t.state}] ${t.text}`).join("\n")}` : ""),
      details: { tasks: plan.tasks, version: plan.version, progress: p, warnings },
      clientDetails: { v: 1, kind: "task-plan", tasks: plan.tasks, version: plan.version, progress: p },
      clientSummary: `计划 ${p.done}/${p.total}`,
    };
  };
  registry.register({
    name: "update_tasks",
    description: "Maintain the visible structured task checklist for THIS conversation (per-session, shown to the user as a checklist bubble). On multi-step work: create the plan before starting (op=set), mark exactly one item in_progress while you work on it, update states as you go (pending/in_progress/completed/blocked/cancelled). Ops: set (full list), add, update (by id or text; newText renames), complete (mark named items done), remove (drop named items), clear_done, clear. Items may be plain strings (markdown '- [x] …' works) or {text, state, done, note}; aliases title/status/checked and items/action are accepted. Legacy {text,done} items still work. If a run ends with an item still in_progress it is reconciled to blocked [interrupted] — never leave finished work unmarked.",
    parameters: {
      type: "object",
      /* loop92: description-only properties — the old enum/required/
         typed items made the pipeline refuse alias shapes (and even
         update-by-id without text) before the executor could parse
         them; the executor validates and names every refusal.
         Unknown top-level keys still fail closed in the pipeline. */
      properties: {
        op: { description: "set/add/update/complete/remove/clear_done/clear (default set; aliases append/edit/finish/delete/clear-done accepted)." },
        action: { description: "Alias of op." },
        tasks: { description: "Task items: array of strings or {id, text, state, done, note} (max 30), one bare object, a JSON string, or a newline/markdown checklist string. For update/complete/remove, id or text identifies the item." },
        items: { description: "Alias of tasks." },
        item: { description: "Alias of tasks (single item)." },
        list: { description: "Alias of tasks." },
        todos: { description: "Alias of tasks." },
        checklist: { description: "Alias of tasks." },
      },
    },
    source: "builtin", riskClass: "read",
  }, executor);
}
