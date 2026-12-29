// Personal matters + knowledge base + device intent (loopcont37).
// One user-scoped sqlite store (dataDir/personal37.db) backs the model
// tools, the /api/personal faces (hosted ticket, own rows only) and the
// reminder due-queue that sites drains into station/TG notifications.
// Own-data writes are reversible (soft delete) and ride the policy
// override allow-list in server-main (the user asked in plain words;
// an approval card per reminder would kill the loop). device_intent is
// the exception: it always parks on a confirm card first and the card
// tap is what executes on the device (Life MLFIntent bridge) or the web
// fallback — never auto-dial, never auto-send.
import { createHash, randomBytes } from "node:crypto";
import { inflateRawSync } from "node:zlib"; /* loopcont38 kb binary */
import { validateHookRuleInput, type HookRule } from "../kernel/hooks38.js"; /* loopcont38 */
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { InterruptHub } from "../protocol/interrupts.js";
import type { ToolRegistry } from "./registry.js";
import { ToolError, toolAliasFolded as alias95, toolBadArgs as bad95, toolBoolArg, toolUnknownExtra, toolUnknownFields as unknown95, type ToolCallContext, type ToolExecutor } from "./types.js";
import type { JsonSchema } from "./validate.js";
import { createFetchAuxPageFetcher, fetchAuxSinglePage } from "./aux-fetch.js"; /* loopcont39 kb url ingest, same SSRF gate */
import { evalFormula40 } from "../analysis/office.js"; /* loopcont40 formula cache/eval */
import { parseEpub61 } from "./capability61.js"; /* loop61 kb epub ingest */
import { zipEntries40 } from "../runtime/zip-entries.js"; /* D32 */
import { stripInvisibleText } from "../runtime/strip-invisible-text.js"; /* D135 */
import { DEFAULT_NOTIFY_PREFS307, DEFAULT_REMINDER_REPEAT307, DEFAULT_REMINDER_SNOOZE_MINUTES307, DEFAULT_TIME_ZONE307, DEFAULT_TZ_OFFSET_MIN307, timeZoneOrDefault307 } from "./defaults307.js"; /* loop307 P1-10 */
import { pdfLiteralEscapeChar, xmlTexts as xmlTextsShared } from "../runtime/xml-texts.js"; /* D144+D166 */
import { compareStrings, isFiniteNumber, splitTrimmedNonEmpty, stringOrEmpty } from "../runtime/value-checks.js"; /* D167+D176+D179+D182 */
import { collapseWhitespace } from "../runtime/collapse-whitespace.js"; /* D192 */
import { padTwo } from "../runtime/pad-two.js"; /* D193 */
import { uniqueValues } from "../runtime/unique-values.js"; /* D198 */
import { clampOneCap } from "../runtime/clamp-one-cap.js"; /* D199 */
import { clampRange } from "../runtime/clamp-range.js"; /* D200 */
import { objectValues } from "../runtime/object-values.js"; /* D205 */
import { isoFromMs } from "../runtime/iso-from-ms.js"; /* D207 */
import { booleanValue } from "../runtime/boolean-value.js"; /* D209 */
import { mathTrunc } from "../runtime/math-trunc.js"; /* D211 */
import { stringFromCodePoint } from "../runtime/string-from-code-point.js"; /* D214 */
import { promiseRace } from "../runtime/promise-race.js"; /* D222 */
import { arrayFrom } from "../runtime/array-from.js"; /* D225 */
import { shortcutLedger331 } from "../kernel/loop/ladder312.js"; /* loop331 捷径登记 */
import { promiseAll } from "../runtime/promise-all.js"; /* D228 */

export interface PersonalEmbedder {
  embed(texts: readonly string[]): Promise<Float32Array[]>;
}

const id = (p: string) => `${p}_${randomBytes(9).toString("base64url")}`;
const now = () => Date.now();
/* loopcont40: objects/arrays never stringify into stored text
   ("[object Object]" notes); only string/number/boolean coerce. */
/* loop78: caps count code points — UTF-16 slice cut an emoji
   title in half (and could split a surrogate pair). */
const slicePoints78 = (v: string, n: number) => [...v].slice(0, n).join("");
const clean = (v: unknown, n: number) =>
  slicePoints78(collapseWhitespace(typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "") /* D192 */.trim(), n);
const cleanBody = (v: unknown, n: number) =>
  slicePoints78((typeof v === "string" ? v : typeof v === "number" || typeof v === "boolean" ? String(v) : "").trim(), n);
/* loopcont40 P0: due-time bounds shared by HTTP + tool faces. A huge
   dueAt (1e17) used to insert then poison every state read (sqlite
   integer > JS safe range). Reject loudly at write time instead. */
export const DUE_MIN40 = Date.UTC(2000, 0, 1);
export const DUE_MAX40 = Date.UTC(2100, 0, 1);
export function validateDue40(dueAt: unknown, opts: { future?: boolean } = {}): number {
  if (typeof dueAt !== "number" || !Number.isFinite(dueAt))
    throw new ToolError("bad-args", "dueAt must be a valid time (epoch ms or ISO 8601)");
  const t = mathTrunc(dueAt);
  if (t < DUE_MIN40 || t > DUE_MAX40)
    throw new ToolError("bad-args", `dueAt is out of range (must be between 2000 and 2100); got ${dueAt}`);
  if (opts.future && t <= now() - 60_000)
    throw new ToolError("bad-args", `dueAt ${isoFromMs(t)} is in the past; give a future time`);
  return t;
}
/* loop78: a title of zero-width/control chars rendered as a blank
   row the user could not identify; length counts code points (an
   emoji title hit the 200 cap at 101 emoji). */
export const visible78 = (v: string): string =>
  v.replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2064\ufeff\u0000-\u001f\u007f]/g, "").trim();
export const fold78 = (v: string): string => v.normalize("NFKC").toLowerCase();
function validateTitle40(raw: unknown, what: string): string {
  if (typeof raw !== "string" || !visible78(raw))
    throw new ToolError("bad-args", `${what} needs a visible title (string)`);
  const points78 = [...raw.trim()].length;
  if (points78 > 200)
    throw new ToolError("bad-args", `${what} title is too long (${points78} > 200 chars); shorten it`);
  return clean(raw, 200);
}
function textField78(raw: unknown, what: string, n: number): string {
  if (raw === undefined || raw === null) return "";
  if (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean")
    return clean(raw, n);
  throw new ToolError("bad-args", `${what} must be a string`);
}
function tagsField78(raw: unknown): string {
  if (raw === undefined || raw === null) return "";
  if (Array.isArray(raw)) {
    if (!raw.every((x) => typeof x === "string"))
      throw new ToolError("bad-args", "note tags must be a string or an array of strings");
    return clean(raw.join(", "), 200);
  }
  return textField78(raw, "note tags", 200);
}

/* loopcont48 P1-3: monthly anchor day in the reminder's own zone,
   not UTC (CST 00:30 on Jan 31 anchored 30 and never came back). */
export function anchorDay48(dueAt: number, timeZone?: string): number {
  const tz = typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : "";
  if (tz) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, day: "numeric" })
        .formatToParts(new Date(dueAt));
      const d = Number(parts.find((x) => x.type === "day")?.value ?? 0);
      if (d >= 1 && d <= 31) return d;
    } catch { /* fall through to UTC */ }
  }
  return new Date(dueAt).getUTCDate();
}
/* loop54: series wall-clock anchor (HH:MM:SS in the stored zone).
   A daily 02:30 crossing the DST spring gap lands 03:30 that day;
   deriving the next occurrence from the shifted due made 03:30 the
   new series time forever (+1h permanent drift, REPORT50r P2).
   The anchor is stamped at create/update and every advance aims at
   it; only the gap day itself shifts. */
export function wallAnchor54(dueAt: number, timeZone?: string): string | null {
  const tz = typeof timeZone === "string" && timeZone.trim() ? timeZone.trim() : "";
  if (!tz) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23",
      hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(dueAt));
    const g = (k: string) => parts.find((x) => x.type === k)?.value ?? "00";
    return `${g("hour")}:${g("minute")}:${g("second")}`;
  } catch { return null; }
}
/* Resolve a wall date+anchor time in tz; a gap wall time shifts
   forward by the gap (02:30 -> 03:30 EDT) for that day only. */
export function resolveWall54(dateIso: string, anchor: string, tz: string): number {
  try { return parseDueTz41(`${dateIso}T${anchor}`, tz).dueAt; }
  catch {
    /* loop55: gap wall time shifts by the GAP, not by whole hours —
       interpret the anchor with the pre-gap offset (02:30 NY -> 03:30
       EDT; 02:15 Lord Howe 30-min gap -> 02:45, was 03:15). */
    const [y, mo, d] = dateIso.split("-").map(Number);
    const [h, m, s] = anchor.split(":").map(Number);
    const guess55 = Date.UTC(y!, (mo ?? 1) - 1, d ?? 1, h ?? 0, m ?? 0, s ?? 0);
    const pre55 = tzOffsetMinutes39(tz, new Date(guess55 - 36 * 3600_000));
    return guess55 - pre55 * 60_000;
  }
}
export const KB_TRASH_RETENTION48 = 30 * 24 * 3600_000;
export function personalUserKey(actor?: { userId?: string }): string {
  const u = actor?.userId;
  return typeof u === "string" && u ? u : "web";
}

export interface ReminderRow {
  timeZone?: string; /* loopcont43 repeat wall-clock zone */
  id: string; title: string; note: string; dueAt: number; status: string;
  repeat: string; createdAt: number; updatedAt: number; firedAt: number | null;
  /** loopcont40: stored due_at outside the valid range (pre-fix poison
      row). Row still lists with its id so the user can delete it;
      dueAt is clamped for display and the row never fires. */
  badData?: boolean;
}
export interface NoteRow {
  id: string; title: string; body: string; tags: string;
  createdAt: number; updatedAt: number;
}
export interface TodoRow {
  id: string; title: string; dueAt: number | null; done: boolean;
  createdAt: number; updatedAt: number;
}
export interface KbCollectionRow {
  id: string; name: string; enabled: boolean; docCount: number; chunkCount: number;
  /** loopcont38 per-assistant scope: [] = all assistants. */
  botScope: string[];
  createdAt: number; updatedAt: number;
}
export interface KbCitation {
  docId: string; docTitle: string; collectionId: string; collectionName: string;
  headingPath: string; page: number | null; startOffset: number; endOffset: number;
  snippet: string; score: number;
  /** loop59: weak semantic candidate (below the relevance gate,
      returned only when nothing strong matched; verify before citing). */
  weak?: boolean;
}
/* loopcont45: search result carries an explicit degraded signal.
   "0 hits" used to conflate not-in-KB with embedding pending /
   embedder timeout / disabled collection (REPORT45-test N/O,
   REPORT45-code H0). */
export type KbDegraded45 = "embedding_unavailable" | "embedding_pending" | "collection_disabled" | null;
export interface KbSearchResult45 {
  hits: KbCitation[];
  /** loop59: every hit is a weak candidate, none passed the gate. */
  weakOnly?: boolean;
  degraded: KbDegraded45;
  pendingChunks: number;
  /* loopcont46: corpus scan cap is stated, never silent. */
  truncated: boolean;
  scannedChunks: number;
  totalChunks: number;
}
export interface NotifyPrefs {
  notifyEnabled: boolean; quietStart: string; quietEnd: string; tzOffsetMin: number;
}

type Row = Record<string, unknown>;
/* loopcont40: integers come back as BigInt (setReadBigInts) so one
   out-of-range stored value can never throw the whole account read;
   conversion clamps instead of exploding. */
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v === "bigint") {
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) return Number.MAX_SAFE_INTEGER;
    if (v < BigInt(Number.MIN_SAFE_INTEGER)) return Number.MIN_SAFE_INTEGER;
    return Number(v);
  }
  return null;
};
const numOr = (v: unknown, fallback = 0): number => num(v) ?? fallback;

export class PersonalStore {
  private readonly db: DatabaseSync;
  private readonly embedder?: PersonalEmbedder;

  constructor(path: string, embedder?: PersonalEmbedder) {
    if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL;");
    this.db.exec("PRAGMA busy_timeout = 5000;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS bw37_reminders (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, title TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '', due_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', repeat TEXT NOT NULL DEFAULT 'none',
        notify_after INTEGER, fired_at INTEGER,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
      CREATE INDEX IF NOT EXISTS bw37_rem_user ON bw37_reminders(user_key, status, due_at);
      CREATE TABLE IF NOT EXISTS bw37_notes (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, title TEXT NOT NULL DEFAULT '',
        body TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
      CREATE INDEX IF NOT EXISTS bw37_note_user ON bw37_notes(user_key, updated_at);
      CREATE TABLE IF NOT EXISTS bw37_todos (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, title TEXT NOT NULL,
        due_at INTEGER, done INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
      CREATE INDEX IF NOT EXISTS bw37_todo_user ON bw37_todos(user_key, done, updated_at);
      CREATE TABLE IF NOT EXISTS bw37_kb_collections (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, name TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
      CREATE TABLE IF NOT EXISTS bw37_kb_docs (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, collection_id TEXT NOT NULL,
        title TEXT NOT NULL, source TEXT NOT NULL DEFAULT '',
        content_hash TEXT NOT NULL, chunk_count INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
      CREATE INDEX IF NOT EXISTS bw37_kb_doc ON bw37_kb_docs(user_key, collection_id, content_hash);
      CREATE TABLE IF NOT EXISTS bw37_kb_chunks (
        id TEXT PRIMARY KEY, doc_id TEXT NOT NULL, user_key TEXT NOT NULL,
        collection_id TEXT NOT NULL, idx INTEGER NOT NULL,
        heading_path TEXT NOT NULL DEFAULT '', page INTEGER,
        start_off INTEGER NOT NULL, end_off INTEGER NOT NULL,
        text TEXT NOT NULL, embedding BLOB);
      CREATE INDEX IF NOT EXISTS bw37_kb_chunk ON bw37_kb_chunks(user_key, collection_id);
      CREATE TABLE IF NOT EXISTS bw37_notify_queue (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, kind TEXT NOT NULL,
        title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', ref_id TEXT NOT NULL DEFAULT '',
        created_at INTEGER NOT NULL, delivered_at INTEGER);
      CREATE TABLE IF NOT EXISTS bw38_hooks (
        id TEXT PRIMARY KEY, user_key TEXT NOT NULL, event TEXT NOT NULL,
        tool_pattern TEXT NOT NULL, arg_contains TEXT NOT NULL DEFAULT '',
        decision TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
        enabled INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, deleted_at INTEGER);
      CREATE INDEX IF NOT EXISTS bw38_hook_user ON bw38_hooks(user_key, event);
      CREATE TABLE IF NOT EXISTS bw37_prefs (
        user_key TEXT PRIMARY KEY, notify_enabled INTEGER NOT NULL DEFAULT 1,
        quiet_start TEXT NOT NULL DEFAULT '', quiet_end TEXT NOT NULL DEFAULT '',
        tz_offset_min INTEGER NOT NULL DEFAULT 480, updated_at INTEGER NOT NULL DEFAULT 0);
    `);
    /* loopcont38 migration: per-assistant KB scope column. */
    const cols38 = this.rows("PRAGMA table_info(bw37_kb_collections)").map((r) => String(r.name));
    if (!cols38.includes("bot_scope")) {
      this.db.exec("ALTER TABLE bw37_kb_collections ADD COLUMN bot_scope TEXT NOT NULL DEFAULT ''");
    }
    /* loopcont43: repeat reminders keep their wall-clock zone so a
       daily 09:00 stays 09:00 across DST instead of drifting +24h. */
    const rcols43 = this.rows("PRAGMA table_info(bw37_reminders)").map((r) => String(r.name));
    if (!rcols43.includes("time_zone")) {
      this.db.exec("ALTER TABLE bw37_reminders ADD COLUMN time_zone TEXT NOT NULL DEFAULT ''");
    }
    /* loopcont47: monthly repeat anchor day (Jan 31 -> Feb 28 ->
       Mar 31, never drifts to Mar 28). */
    if (!rcols43.includes("repeat_anchor47")) {
      this.db.exec("ALTER TABLE bw37_reminders ADD COLUMN repeat_anchor47 INTEGER");
    }
    /* loopcont48: restore keeps pre-delete status (done/cancelled
       used to revive as pending). */
    if (!rcols43.includes("deleted_status48")) {
      this.db.exec("ALTER TABLE bw37_reminders ADD COLUMN deleted_status48 TEXT");
    }
    /* loopcont49 P2: snooze must not permanently drift a repeating
       series. The pre-snooze due time is kept as the series anchor;
       advance (done/fire) computes the next occurrence from it, so
       monthly 09:00 snoozed to 10:30 still lands next month 09:00. */
    if (!rcols43.includes("snooze_base49")) {
      this.db.exec("ALTER TABLE bw37_reminders ADD COLUMN snooze_base49 INTEGER");
    }
    /* loop54: series wall-clock anchor (see wallAnchor54). */
    if (!rcols43.includes("repeat_wall54")) {
      this.db.exec("ALTER TABLE bw37_reminders ADD COLUMN repeat_wall54 TEXT");
    }
    if (embedder) this.embedder = embedder;
    /* loopcont44: pending embeddings are persistent state (chunk
       rows with embedding NULL), not just a response flag — a
       restart mid-backfill used to strand them keyword-only
       forever with nothing visible. Sweep on startup (delayed,
       sequential, generation-guarded). */
    if (this.embedder) {
      const sweep44 = setTimeout(() => { void this.sweepPendingEmbeddings44(); }, 5000);
      if (typeof sweep44 === "object" && "unref" in sweep44) sweep44.unref();
      /* loopcont45: one startup sweep stranded pending docs when the
         embedder was down at boot or >200 docs were pending.
         Re-sweep periodically (unref'd; backfill is generation-
         guarded and in-flight-deduped). */
      const sweep45 = setInterval(() => { void this.sweepPendingEmbeddings44(); }, 10 * 60_000);
      if (typeof sweep45 === "object" && "unref" in sweep45) sweep45.unref();
    }
  }

  private rows(sql: string, ...a: unknown[]): Row[] {
    const stmt = this.db.prepare(sql);
    stmt.setReadBigInts(true); /* loopcont40 poison-row isolation */
    return stmt.all(...(a as never[])) as Row[];
  }
  private one(sql: string, ...a: unknown[]): Row | null {
    const stmt = this.db.prepare(sql);
    stmt.setReadBigInts(true);
    return (stmt.get(...(a as never[])) as Row | undefined) ?? null;
  }
  private run(sql: string, ...a: unknown[]): void {
    this.db.prepare(sql).run(...(a as never[]));
  }

  /* ---------------- reminders ---------------- */
  createReminder(userKey: string, input: { title: string; dueAt: number; note?: string; repeat?: string; timeZone?: string }): ReminderRow {
    const title = validateTitle40(input.title, "reminder");
    const dueAt = validateDue40(input.dueAt, { future: true }); /* loopcont40 */
    const repeatIn78 = typeof input.repeat === "string" ? input.repeat.trim().toLowerCase() : input.repeat;
    if (repeatIn78 !== undefined && !["none", "daily", "weekly", "monthly", "yearly"].includes(String(repeatIn78)))
      throw new ToolError("bad-args", "repeat must be none, daily, weekly, monthly or yearly"); /* loopcont50 P3 yearly */
    const repeat = ["daily", "weekly", "monthly", "yearly"].includes(String(repeatIn78)) ? String(repeatIn78) : DEFAULT_REMINDER_REPEAT307;
    /* loop78: a bogus zone was stored verbatim at create (update
       already refused it) and repeat advances then silently fell
       back to UTC wall-clock. */
    const tzIn78 = clean(input.timeZone, 64);
    if (input.timeZone !== undefined && input.timeZone !== null && typeof input.timeZone !== "string")
      throw new ToolError("bad-args", "timeZone must be an IANA zone string like Asia/Shanghai");
    if (tzIn78) {
      try { new Intl.DateTimeFormat("en", { timeZone: tzIn78 }); }
      catch { throw new ToolError("bad-args", `unknown timeZone "${tzIn78}"; pass an IANA zone like Asia/Shanghai`); }
    }
    const rid = id("rem");
    this.run(
      "INSERT INTO bw37_reminders (id,user_key,title,note,due_at,status,repeat,time_zone,repeat_anchor47,repeat_wall54,created_at,updated_at) VALUES (?,?,?,?,?,'pending',?,?,?,?,?,?)",
      rid, userKey, title, textField78(input.note, "reminder note", 500), dueAt, repeat, tzIn78,
      repeat === "monthly" || repeat === "yearly" ? anchorDay48(dueAt, tzIn78 || undefined) : null,
      repeat !== "none" ? wallAnchor54(dueAt, tzIn78 || undefined) : null, now(), now(), /* loop54 wall anchor */
    );
    return this.getReminder(userKey, rid)!;
  }
  private reminderRow(r: Row): ReminderRow {
    const rawDue = num(r.due_at);
    const bad = rawDue === null || rawDue < DUE_MIN40 || rawDue > DUE_MAX40;
    return {
      id: String(r.id), title: String(r.title), note: String(r.note ?? ""),
      dueAt: bad ? DUE_MAX40 : rawDue!, status: String(r.status), repeat: String(r.repeat ?? "none"),
      createdAt: numOr(r.created_at), updatedAt: numOr(r.updated_at),
      firedAt: num(r.fired_at),
      ...(r.time_zone ? { timeZone: String(r.time_zone) } : {}), /* loopcont43 */
      ...(bad ? { badData: true } : {}),
    };
  }
  getReminder(userKey: string, rid: string): ReminderRow | null {
    const r = this.one("SELECT * FROM bw37_reminders WHERE id=? AND user_key=? AND deleted_at IS NULL", rid, userKey);
    return r ? this.reminderRow(r) : null;
  }
  listReminders(userKey: string, status?: string): ReminderRow[] {
    /* loopcont47 P1-11: one LIMIT 200 by due ASC let old done rows
       crowd out pending/recent ones. Each status class gets its own
       window: pending by due, terminal by most recently updated. */
    if (status) return this.rows(
      "SELECT * FROM bw37_reminders WHERE user_key=? AND deleted_at IS NULL AND status=? ORDER BY due_at ASC LIMIT 200",
      userKey, status).map((r) => this.reminderRow(r));
    const pending = this.rows(
      "SELECT * FROM bw37_reminders WHERE user_key=? AND deleted_at IS NULL AND status='pending' ORDER BY due_at ASC LIMIT 200",
      userKey).map((r) => this.reminderRow(r));
    const terminal = this.rows(
      "SELECT * FROM bw37_reminders WHERE user_key=? AND deleted_at IS NULL AND status<>'pending' ORDER BY updated_at DESC LIMIT 200",
      userKey).map((r) => this.reminderRow(r));
    return [...pending, ...terminal];
  }
  reminderAction(userKey: string, rid: string, actionIn78: string, opts: { snoozeMinutes?: number; dueAt?: number; title?: string; note?: string; repeat?: string; timeZone?: string } = {}): ReminderRow | null {
    const action = stringOrEmpty(actionIn78).trim().toLowerCase(); /* loop78 */
    /* loopcont44: restore must see soft-deleted rows (the old code
       returned null before the restore branch — dead code, while
       the tool enum promised restore). */
    const raw45 = action === "restore"
      ? this.one("SELECT * FROM bw37_reminders WHERE id=? AND user_key=?", rid, userKey) : null;
    const cur = this.getReminder(userKey, rid)
      ?? (raw45 ? this.reminderRow(raw45) : null);
    if (!cur) return null;
    /* loopcont45 (test M): restore on a LIVE done/cancelled reminder
       silently revived it to pending — restore only undoes a
       delete. Live entity = loud refusal, status untouched. */
    if (action === "restore" && !(raw45 && raw45.deleted_at != null))
      throw new ToolError("bad-args",
        "this reminder is not deleted, so there is nothing to restore (its status was left unchanged); use reopen to revive a done or cancelled reminder");
    const t = now();
    /* loop78: terminal states were silently overwritten — done on a
       cancelled reminder, cancel on a done one, and snooze revived
       either back to pending with no word. Reviving is reopen's job
       (loopcont46), stated loudly here. */
    if ((action === "done" || action === "cancel" || action === "snooze")
      && cur.status !== "pending" && cur.status !== "fired")
      throw new ToolError("bad-args",
        `this reminder is ${cur.status}, so it cannot be ${action === "done" ? "completed" : action === "cancel" ? "cancelled" : "snoozed"}; use reopen to revive it first (its status was left unchanged)`);
    if (action === "done") {
      /* loopcont48: completing one occurrence of a repeating reminder
         advances to the next occurrence instead of killing the series. */
      const raw48 = this.one("SELECT * FROM bw37_reminders WHERE id=? AND user_key=?", rid, userKey);
      const next48 = raw48 && String(raw48.repeat ?? "none") !== "none" && !cur.badData
        ? this.nextRepeatDue48(raw48, t) : null;
      if (next48 !== null) {
        this.run("UPDATE bw37_reminders SET status='pending',due_at=?,notify_after=NULL,fired_at=?,snooze_base49=NULL,updated_at=? WHERE id=? AND user_key=?",
          next48, t, t, rid, userKey);
      } else {
        this.run("UPDATE bw37_reminders SET status='done',updated_at=? WHERE id=? AND user_key=?", t, rid, userKey);
      }
    }
    else if (action === "reopen") {
      /* loopcont46 (exp P1-2): done/cancelled/fired had no undo —
         the row vanished from the UI with no way back (restore only
         undoes delete, loopcont45 M). Reopen revives to pending;
         a past due time refuses loudly instead of firing at once. */
      if (cur.status === "pending")
        throw new ToolError("bad-args", "this reminder is already pending; nothing to reopen");
      const due46 = opts.dueAt !== undefined ? validateDue40(opts.dueAt, { future: true }) : cur.dueAt;
      if (cur.badData || due46 <= t)
        throw new ToolError("bad-args", "this reminder's due time has passed; use update with a future dueAt to revive it");
      this.run("UPDATE bw37_reminders SET status='pending',due_at=?,notify_after=NULL,fired_at=NULL,updated_at=? WHERE id=? AND user_key=?",
        due46, t, rid, userKey);
    }
    else if (action === "cancel") this.run("UPDATE bw37_reminders SET status='cancelled',updated_at=? WHERE id=? AND user_key=?", t, rid, userKey);
    else if (action === "delete") this.run("UPDATE bw37_reminders SET deleted_at=?,deleted_status48=status,updated_at=? WHERE id=? AND user_key=?", t, t, rid, userKey);
    else if (action === "restore") {
      /* loopcont44: a restored reminder whose due time already
         passed must not fire silently at once — it comes back
         cancelled (visible, editable to a future time to revive),
         a future one comes back pending with notify state clear. */
      const revive44 = !cur.badData && cur.dueAt > t;
      const saved48 = raw45 && typeof raw45.deleted_status48 === "string" ? String(raw45.deleted_status48) : "";
      const restoreStatus48 = saved48 === "done" || saved48 === "cancelled" ? saved48
        : revive44 ? "pending" : "cancelled";
      this.run("UPDATE bw37_reminders SET deleted_at=NULL,deleted_status48=NULL,status=?,notify_after=NULL,fired_at=NULL,updated_at=? WHERE id=? AND user_key=?",
        restoreStatus48, t, rid, userKey);
    }
    else if (action === "update" || action === "edit") { /* loopcont43: edit in place, keep id/repeat/created */
      if (opts.repeat !== undefined && !["none", "daily", "weekly", "monthly", "yearly"].includes(String(opts.repeat).trim().toLowerCase()))
        throw new ToolError("bad-args", "repeat must be none, daily, weekly, monthly or yearly"); /* loopcont50 */
      /* loopcont49 P2: a timeZone-only update used to be silently
         swallowed (200, zone unchanged; a bogus zone also 200).
         Validate it here so every face refuses loudly. */
      if (opts.timeZone !== undefined) {
        const tz49 = clean(opts.timeZone, 64);
        if (!tz49) /* loop54: blank tz silently kept the old zone */
          throw new ToolError("bad-args", "timeZone must be a non-empty IANA zone like Asia/Shanghai (omit it to keep the current zone)");
        try { new Intl.DateTimeFormat("en", { timeZone: tz49 }); }
        catch { throw new ToolError("bad-args", `unknown timeZone "${tz49}"; pass an IANA zone like Asia/Shanghai`); }
      }
      const newDue44 = opts.dueAt !== undefined ? validateDue40(opts.dueAt, { future: true }) : cur.dueAt;
      /* loopcont44: moving a fired/done/cancelled reminder to a
         future time revives it (status pending, quiet-hours
         notify_after and fired_at cleared) — before, it stayed
         terminal and never fired, and a snoozed-into-quiet-hours
         reminder moved earlier stayed blocked by the old
         notify_after. Title-only edits keep the current status. */
      /* loopcont45: only a CHANGED future due revives — a full-object
         update echoing the original dueAt used to resurrect a
         cancelled reminder while merely renaming it. */
      const revive44 = opts.dueAt !== undefined && newDue44 > t && newDue44 !== cur.dueAt;
      const nextRepeat47 = opts.repeat !== undefined ? String(opts.repeat).trim().toLowerCase() : cur.repeat;
      /* loop55: series anchors re-stamp only when the due instant or
         zone actually CHANGES (or a repeat series starts / legacy row
         has no anchor). A repeat-only edit or a full-object dueAt echo
         on a gap-shifted due (03:30) or month-clamped due (Feb 28)
         used to re-anchor the series to the shifted value forever. */
      const raw55 = this.one("SELECT repeat_anchor47,repeat_wall54 FROM bw37_reminders WHERE id=? AND user_key=?", rid, userKey) ?? {};
      const dueChanged55 = opts.dueAt !== undefined && newDue44 !== cur.dueAt;
      const tzChanged55 = opts.timeZone !== undefined && clean(opts.timeZone, 64) !== (cur.timeZone ?? "");
      const seriesStart55 = nextRepeat47 !== "none" && cur.repeat === "none";
      const restamp55 = dueChanged55 || tzChanged55 || seriesStart55;
      const nextTz55 = opts.timeZone !== undefined ? clean(opts.timeZone, 64) : (cur.timeZone ?? "");
      this.run(`UPDATE bw37_reminders SET title=?,note=?,due_at=?,repeat=?,time_zone=?,repeat_anchor47=?,repeat_wall54=${(restamp55 || typeof raw55.repeat_wall54 !== "string") ? "?" : "repeat_wall54"},snooze_base49=${(dueChanged55 || tzChanged55) ? "NULL" : "snooze_base49"},updated_at=?${revive44 ? ",status='pending',notify_after=NULL,fired_at=NULL" : ""} WHERE id=? AND user_key=?`,
        opts.title !== undefined ? validateTitle40(opts.title, "reminder") : cur.title,
        opts.note !== undefined ? clean(opts.note, 500) : cur.note,
        newDue44,
        nextRepeat47,
        nextTz55,
        (nextRepeat47 === "monthly" || nextRepeat47 === "yearly") && (restamp55 || num(raw55.repeat_anchor47) === null)
          ? anchorDay48(newDue44, nextTz55 || undefined)
          : (nextRepeat47 === "monthly" || nextRepeat47 === "yearly") ? (num(raw55.repeat_anchor47) ?? anchorDay48(newDue44, cur.timeZone)) : null, /* loop55 */
        ...((restamp55 || typeof raw55.repeat_wall54 !== "string")
          ? [nextRepeat47 !== "none" ? wallAnchor54(newDue44, nextTz55 || undefined) : null] : []), /* loop55 */
        t, rid, userKey);
    }
    else if (action === "snooze") {
      /* loopcont40: minutes actually honoured (HTTP `minutes` alias
         wired in the face), invalid values refused loudly, and a
         future reminder is pushed later — never pulled earlier. */
      let due: number;
      if (opts.dueAt !== undefined) {
        due = validateDue40(opts.dueAt, { future: true });
      } else {
        const rawMins = opts.snoozeMinutes ?? DEFAULT_REMINDER_SNOOZE_MINUTES307;
        if (typeof rawMins !== "number" || !Number.isInteger(rawMins) || rawMins < 1 || rawMins > 7 * 24 * 60)
          throw new ToolError("bad-args", "snooze minutes must be a whole number between 1 and 10080");
        const mins = rawMins; /* loopcont41: 1.5 used to silently floor to 1 */
        const base = !cur.badData && cur.dueAt > t ? cur.dueAt : t;
        due = validateDue40(base + mins * 60_000, { future: true });
      }
      /* loopcont49: keep the original occurrence as series anchor
         (only the first snooze stamps it; repeat snoozes keep it). */
      this.run(`UPDATE bw37_reminders SET status='pending',due_at=?,notify_after=NULL,fired_at=NULL,updated_at=?
        ${cur.repeat !== "none" ? ",snooze_base49=COALESCE(snooze_base49,?)" : ""} WHERE id=? AND user_key=?`,
        ...(cur.repeat !== "none" ? [due, t, cur.dueAt, rid, userKey] : [due, t, rid, userKey]));
    } else throw new ToolError("bad-args", `unknown reminder action ${action}`);
    return action === "delete" ? cur : this.getReminder(userKey, rid);
  }

  /* ---------------- notes ---------------- */
  createNote(userKey: string, input: { title?: string; body: string; tags?: string }): NoteRow {
    if (typeof input.body !== "string" || !visible78(input.body))
      throw new ToolError("bad-args", "note needs a visible body (string)"); /* loop78 */
    if (input.body.length > 20000)
      throw new ToolError("bad-args", `note body is too long (${input.body.length} > 20000 chars)`);
    if (input.title !== undefined && typeof input.title !== "string")
      throw new ToolError("bad-args", "note title must be a string");
    if (typeof input.title === "string" && input.title.trim().length > 200)
      throw new ToolError("bad-args", "note title is too long (max 200 chars)");
    const body = cleanBody(input.body, 20000);
    const nid = id("note");
    this.run("INSERT INTO bw37_notes (id,user_key,title,body,tags,created_at,updated_at) VALUES (?,?,?,?,?,?,?)",
      nid, userKey, clean(input.title, 200), body, tagsField78(input.tags), now(), now()); /* loop78 */
    return this.getNote(userKey, nid)!;
  }
  private noteRow(r: Row): NoteRow {
    return {
      id: String(r.id), title: String(r.title ?? ""), body: String(r.body),
      tags: String(r.tags ?? ""), createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
    };
  }
  getNote(userKey: string, nid: string): NoteRow | null {
    const r = this.one("SELECT * FROM bw37_notes WHERE id=? AND user_key=? AND deleted_at IS NULL", nid, userKey);
    return r ? this.noteRow(r) : null;
  }
  listNotes(userKey: string, query?: string): NoteRow[] {
    const all = this.rows("SELECT * FROM bw37_notes WHERE user_key=? AND deleted_at IS NULL ORDER BY updated_at DESC LIMIT 200", userKey)
      .map((r) => this.noteRow(r));
    /* loop78: full-width query never matched half-width notes (and
       vice versa); multi-word queries only matched as one phrase.
       NFKC-fold both sides, every term must appear somewhere. */
    const terms78 = fold78(clean(query, 200)).split(/\s+/).filter(Boolean);
    if (!terms78.length) return all;
    return all.filter((n) => {
      const hay78 = fold78(`${n.title} ${n.body} ${n.tags}`);
      return terms78.every((term) => hay78.includes(term));
    });
  }
  noteAction(userKey: string, nid: string, actionIn78: string, patch: { title?: string; body?: string; tags?: string } = {}): NoteRow | null {
    const action = stringOrEmpty(actionIn78).trim().toLowerCase(); /* loop78 */
    const rawNote45 = this.one("SELECT * FROM bw37_notes WHERE id=? AND user_key=?", nid, userKey);
    const cur = rawNote45 ? this.noteRow(rawNote45) : null;
    if (!cur) return null;
    /* loopcont45: only restore may touch a deleted note. */
    if (rawNote45!.deleted_at != null && action !== "restore") return null;
    /* loop78: restore on a live note reported success doing nothing
       (reminder/doc faces already refuse loudly). */
    if (action === "restore" && rawNote45!.deleted_at == null)
      throw new ToolError("bad-args", "this note is not deleted, so there is nothing to restore");
    const t = now();
    if (action === "delete") this.run("UPDATE bw37_notes SET deleted_at=?,updated_at=? WHERE id=? AND user_key=?", t, t, nid, userKey);
    else if (action === "restore") this.run("UPDATE bw37_notes SET deleted_at=NULL,updated_at=? WHERE id=? AND user_key=?", t, nid, userKey);
    else if (action === "update") {
      /* loopcont47: update used to silently truncate body/title
         where create refused loudly. Same caps, same refusal. */
      if (patch.body !== undefined && (typeof patch.body !== "string" || patch.body.length > 20000))
        throw new ToolError("bad-args", `note body is too long (${typeof patch.body === "string" ? patch.body.length : "?"} > 20000 chars); shorten it — nothing was truncated or saved`);
      /* loop78: a whitespace-only body update silently kept the old
         body while reporting success. */
      if (patch.body !== undefined && !visible78(patch.body))
        throw new ToolError("bad-args", "note body must not be empty; delete the note instead — nothing was saved");
      if (patch.title !== undefined && (typeof patch.title !== "string" || patch.title.trim().length > 200))
        throw new ToolError("bad-args", "note title is too long (max 200 chars)");
      if (patch.tags !== undefined && !Array.isArray(patch.tags)
        && (typeof patch.tags !== "string" || patch.tags.length > 200))
        throw new ToolError("bad-args", "note tags are too long (max 200 chars)"); /* loop78 array tags join below */
      this.run("UPDATE bw37_notes SET title=?,body=?,tags=?,updated_at=? WHERE id=? AND user_key=?",
        patch.title !== undefined ? clean(patch.title, 200) : cur.title,
        patch.body !== undefined ? cleanBody(patch.body, 20000) : cur.body,
        patch.tags !== undefined ? tagsField78(patch.tags) : cur.tags, t, nid, userKey);
    } else throw new ToolError("bad-args", `unknown note action ${action}`);
    return action === "delete" ? cur : this.getNote(userKey, nid);
  }

  /* ---------------- todos ---------------- */
  createTodo(userKey: string, input: { title: string; dueAt?: number }): TodoRow {
    const title = validateTitle40(input.title, "todo");
    /* loopcont40: malformed dueAt refused, not silently dropped.
       Past due dates stay legal (overdue to-dos), range still bound. */
    const dueAt = input.dueAt === undefined || input.dueAt === null
      ? null : validateDue40(input.dueAt);
    const tid = id("todo");
    this.run("INSERT INTO bw37_todos (id,user_key,title,due_at,done,created_at,updated_at) VALUES (?,?,?,?,0,?,?)",
      tid, userKey, title, dueAt, now(), now());
    return this.getTodo(userKey, tid)!;
  }
  private todoRow(r: Row): TodoRow {
    const rawDue = num(r.due_at);
    return {
      id: String(r.id), title: String(r.title),
      dueAt: rawDue !== null && rawDue >= DUE_MIN40 && rawDue <= DUE_MAX40 ? rawDue : null,
      done: numOr(r.done) === 1, createdAt: numOr(r.created_at), updatedAt: numOr(r.updated_at),
    };
  }
  getTodo(userKey: string, tid: string): TodoRow | null {
    const r = this.one("SELECT * FROM bw37_todos WHERE id=? AND user_key=? AND deleted_at IS NULL", tid, userKey);
    return r ? this.todoRow(r) : null;
  }
  listTodos(userKey: string): TodoRow[] {
    return this.rows("SELECT * FROM bw37_todos WHERE user_key=? AND deleted_at IS NULL ORDER BY done ASC, COALESCE(due_at, 9223372036854775807) ASC, updated_at DESC LIMIT 200", userKey)
      .map((r) => this.todoRow(r));
  }
  todoAction(userKey: string, tid: string, actionIn78: string, patch: { title?: string; dueAt?: number | null } = {}): TodoRow | null {
    const action = stringOrEmpty(actionIn78).trim().toLowerCase(); /* loop78 */
    const cur = this.getTodo(userKey, tid);
    if (!cur && action !== "restore") return null;
    /* loop78: restore on a live to-do reported success doing nothing. */
    if (action === "restore" && cur)
      throw new ToolError("bad-args", "this to-do is not deleted, so there is nothing to restore");
    const t = now();
    if (action === "done") this.run("UPDATE bw37_todos SET done=1,updated_at=? WHERE id=? AND user_key=?", t, tid, userKey);
    else if (action === "reopen") this.run("UPDATE bw37_todos SET done=0,updated_at=? WHERE id=? AND user_key=?", t, tid, userKey);
    else if (action === "delete") this.run("UPDATE bw37_todos SET deleted_at=?,updated_at=? WHERE id=? AND user_key=?", t, t, tid, userKey);
    else if (action === "restore") this.run("UPDATE bw37_todos SET deleted_at=NULL,updated_at=? WHERE id=? AND user_key=?", t, tid, userKey);
    else if (action === "update" || action === "edit") { /* loopcont43 */
      this.run("UPDATE bw37_todos SET title=?,due_at=?,updated_at=? WHERE id=? AND user_key=?",
        patch.title !== undefined ? validateTitle40(patch.title, "todo") : cur!.title,
        patch.dueAt !== undefined ? (patch.dueAt === null ? null : validateDue40(patch.dueAt)) : cur!.dueAt,
        t, tid, userKey);
    }
    else throw new ToolError("bad-args", `unknown todo action ${action}`);
    return action === "delete" ? cur : this.getTodo(userKey, tid);
  }

  /* ---------------- prefs + due queue ---------------- */
  getPrefs(userKey: string): NotifyPrefs {
    const r = this.one("SELECT * FROM bw37_prefs WHERE user_key=?", userKey);
    if (!r) return { ...DEFAULT_NOTIFY_PREFS307 };
    return {
      notifyEnabled: Number(r.notify_enabled) === 1,
      quietStart: String(r.quiet_start ?? ""), quietEnd: String(r.quiet_end ?? ""),
      tzOffsetMin: Number(r.tz_offset_min ?? DEFAULT_TZ_OFFSET_MIN307),
    };
  }
  setPrefs(userKey: string, patch: Partial<NotifyPrefs>): NotifyPrefs {
    const cur = this.getPrefs(userKey);
    /* loop78: "99:99" stored verbatim (quiet window then never
       matched as intended), "false" string turned notifications ON,
       invalid shapes silently cleared. The HTTP face already
       refuses these; the store now refuses on every face. */
    if (patch.notifyEnabled !== undefined && typeof patch.notifyEnabled !== "boolean")
      throw new ToolError("bad-args", "notifyEnabled must be true or false");
    const quiet78 = (v: unknown, name: string): string => {
      if (typeof v !== "string" || (v !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))
        throw new ToolError("bad-args", `${name} must be HH:MM (00:00-23:59) or empty`);
      return v;
    };
    if (patch.tzOffsetMin !== undefined
      && (typeof patch.tzOffsetMin !== "number" || !Number.isInteger(patch.tzOffsetMin)
        || patch.tzOffsetMin < -720 || patch.tzOffsetMin > 840))
      throw new ToolError("bad-args", "tzOffsetMin must be a whole number of minutes between -720 and 840 (e.g. 480 for UTC+8)");
    const next: NotifyPrefs = {
      notifyEnabled: patch.notifyEnabled !== undefined ? patch.notifyEnabled : cur.notifyEnabled,
      quietStart: patch.quietStart !== undefined ? quiet78(patch.quietStart, "quietStart") : cur.quietStart,
      quietEnd: patch.quietEnd !== undefined ? quiet78(patch.quietEnd, "quietEnd") : cur.quietEnd,
      tzOffsetMin: patch.tzOffsetMin !== undefined ? patch.tzOffsetMin : cur.tzOffsetMin,
    };
    this.run(
      `INSERT INTO bw37_prefs (user_key,notify_enabled,quiet_start,quiet_end,tz_offset_min,updated_at)
       VALUES (?,?,?,?,?,?) ON CONFLICT(user_key) DO UPDATE SET
       notify_enabled=excluded.notify_enabled, quiet_start=excluded.quiet_start,
       quiet_end=excluded.quiet_end, tz_offset_min=excluded.tz_offset_min, updated_at=excluded.updated_at`,
      userKey, next.notifyEnabled ? 1 : 0, next.quietStart, next.quietEnd, next.tzOffsetMin, now(),
    );
    return next;
  }
  /** Minutes-of-day in the user's tz; quiet window may wrap midnight. */
  private quietUntil(prefs: NotifyPrefs, at: number): number | null {
    if (!prefs.quietStart || !prefs.quietEnd || prefs.quietStart === prefs.quietEnd) return null;
    const parse = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
    const start = parse(prefs.quietStart), end = parse(prefs.quietEnd);
    const local = new Date(at + prefs.tzOffsetMin * 60_000);
    const mins = local.getUTCHours() * 60 + local.getUTCMinutes();
    const inQuiet = start < end ? mins >= start && mins < end : mins >= start || mins < end;
    if (!inQuiet) return null;
    let delta = end - mins;
    if (delta <= 0) delta += 24 * 60;
    return at + delta * 60_000;
  }
  /** Fire due reminders into the notify queue. Returns queued count. */
  /* loopcont48: next occurrence for daily/weekly/monthly, wall-clock
     in the stored zone; shared by fire-advance and done-advance. */
  nextRepeatDue48(r: Row, at: number): number | null {
    const repeat = String(r.repeat ?? "none");
    /* loopcont49: advance from the pre-snooze anchor, not the
       snoozed due time (series time-of-day never drifts). */
    const anchor49 = num(r.snooze_base49);
    const due = anchor49 !== null && anchor49 > 0 ? anchor49 : Number(r.due_at);
    if (!Number.isFinite(due)) return null;
    if (repeat === "monthly" || repeat === "yearly") { /* loopcont50 P3 yearly (anchor-clamped, Feb 29 -> Feb 28 -> Feb 29) */
      const tz = String(r.time_zone ?? "");
      const anchor = clampOneCap(31,
        Number(num(r.repeat_anchor47) ?? anchorDay48(due, tz || undefined)));
      const advance = (ms: number): number => {
        if (tz) {
          try {
            const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23",
              year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
              .formatToParts(new Date(ms));
            const g = (k: string) => Number(parts.find((x) => x.type === k)?.value ?? 0);
            let y = g("year"), mo = g("month") + (repeat === "yearly" ? 0 : 1);
            if (repeat === "yearly") y += 1;
            if (mo > 12) { mo = 1; y += 1; }
            const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
            const pad = padTwo; /* D193 */
            const wall54 = typeof r.repeat_wall54 === "string" && /^\d{2}:\d{2}:\d{2}$/.test(r.repeat_wall54)
              ? r.repeat_wall54 : `${pad(g("hour"))}:${pad(g("minute"))}:${pad(g("second"))}`; /* loop54 */
            return resolveWall54(`${y}-${pad(mo)}-${pad(Math.min(anchor, last))}`, wall54, tz);
          } catch { /* UTC below */ }
        }
        const d = new Date(ms);
        let y = d.getUTCFullYear(), mo = d.getUTCMonth() + (repeat === "yearly" ? 0 : 1); /* loopcont50 */
        if (repeat === "yearly") y += 1;
        if (mo > 11) { mo = 0; y += 1; }
        const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
        return Date.UTC(y, mo, Math.min(anchor, last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
      };
      let next = advance(due);
      while (next <= at) next = advance(next);
      return next;
    }
    if (repeat === "daily" || repeat === "weekly") {
      const step = (repeat === "daily" ? 1 : 7) * 24 * 3600_000;
      const tz = String(r.time_zone ?? "");
      if (tz) {
        try {
          const wall = (ms: number) => {
            const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz, hourCycle: "h23",
              year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
              .formatToParts(new Date(ms));
            const g = (k: string) => parts.find((x) => x.type === k)?.value ?? "00";
            return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}:${g("second")}`;
          };
          const wall54 = typeof r.repeat_wall54 === "string" && /^\d{2}:\d{2}:\d{2}$/.test(r.repeat_wall54)
            ? r.repeat_wall54 : wall(due).slice(11, 19); /* loop54 series anchor, not shifted due */
          const adv = (ms: number) => {
            const base = new Date(`${wall(ms).slice(0, 10)}T${wall54}Z`);
            base.setUTCDate(base.getUTCDate() + (repeat === "daily" ? 1 : 7));
            return resolveWall54(base.toISOString().slice(0, 10), wall54, tz);
          };
          let next = adv(due);
          while (next <= at) next = adv(next);
          return next;
        } catch { /* step below */ }
      }
      let next = due + step;
      while (next <= at) next += step;
      return next;
    }
    return null;
  }
  scanDue(at: number = now()): number {
    const due = this.rows(
      `SELECT * FROM bw37_reminders WHERE status='pending' AND deleted_at IS NULL
       AND due_at>=${DUE_MIN40} AND due_at<=? AND (notify_after IS NULL OR notify_after<=?) ORDER BY due_at ASC LIMIT 100`,
      at, at,
    );
    let queued = 0;
    for (const r of due) {
      const userKey = String(r.user_key);
      const prefs = this.getPrefs(userKey);
      const quiet = prefs.notifyEnabled ? this.quietUntil(prefs, at) : null;
      if (quiet) {
        this.run("UPDATE bw37_reminders SET notify_after=?,updated_at=? WHERE id=?", quiet, at, String(r.id));
        continue;
      }
      if (prefs.notifyEnabled) {
        this.run("INSERT INTO bw37_notify_queue (id,user_key,kind,title,body,ref_id,created_at) VALUES (?,?,?,?,?,?,?)",
          id("ntf"), userKey, "reminder", String(r.title), String(r.note ?? ""), String(r.id), at);
        queued += 1;
      }
      const repeat = String(r.repeat ?? "none");
      /* loopcont49: fire-advance shares nextRepeatDue48 (snooze
         anchor honoured); the duplicated monthly/daily advance
         below is kept only as a fallback if it returns null. */
      const next49 = repeat !== "none" ? this.nextRepeatDue48(r, at) : null;
      if (next49 !== null) {
        this.run("UPDATE bw37_reminders SET due_at=?,notify_after=NULL,fired_at=?,snooze_base49=NULL,updated_at=? WHERE id=?",
          next49, at, at, String(r.id));
      } else if (repeat === "monthly") {
        /* loopcont47 monthly (REPORT47-code anchor-clamp shape):
           anchor day preserved across short months. Wall-clock in
           the stored zone when present, UTC otherwise. */
        const anchor47 = clampOneCap(31,
          Number(num(r.repeat_anchor47) ?? new Date(Number(r.due_at)).getUTCDate()));
        const tz47 = String(r.time_zone ?? "");
        const advance47 = (ms: number): number => {
          if (tz47) {
            try {
              const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz47, hourCycle: "h23",
                year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
                .formatToParts(new Date(ms));
              const g = (k: string) => Number(parts.find((x) => x.type === k)?.value ?? 0);
              let y = g("year"), mo = g("month") + 1;
              if (mo > 12) { mo = 1; y += 1; }
              const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
              const day = Math.min(anchor47, last);
              const pad = padTwo; /* D193 */
              return parseDueTz41(`${y}-${pad(mo)}-${pad(day)}T${pad(g("hour"))}:${pad(g("minute"))}:${pad(g("second"))}`, tz47).dueAt;
            } catch { /* fall through to UTC advance */ }
          }
          const d = new Date(ms);
          let y = d.getUTCFullYear(), mo = d.getUTCMonth() + 1;
          if (mo > 11) { mo = 0; y += 1; }
          const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
          return Date.UTC(y, mo, Math.min(anchor47, last),
            d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
        };
        let nextDue47 = advance47(Number(r.due_at));
        while (nextDue47 <= at) nextDue47 = advance47(nextDue47);
        this.run("UPDATE bw37_reminders SET due_at=?,notify_after=NULL,fired_at=?,updated_at=? WHERE id=?",
          nextDue47, at, at, String(r.id));
      } else if (repeat === "daily" || repeat === "weekly") {
        const step = (repeat === "daily" ? 1 : 7) * 24 * 3600_000;
        let nextDue = Number(r.due_at) + step;
        /* loopcont43: with a stored zone, advance the WALL clock so
           daily 09:00 stays 09:00 local across DST. */
        const tz43 = String(r.time_zone ?? "");
        if (tz43) {
          try {
            const wall43 = (ms: number) => {
              const parts = new Intl.DateTimeFormat("en-CA", { timeZone: tz43, hourCycle: "h23",
                year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
                .formatToParts(new Date(ms));
              const g = (k: string) => parts.find((x) => x.type === k)?.value ?? "00";
              return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}:${g("second")}`;
            };
            /* Advance the wall DATE of the original due time, then
               re-resolve in the zone: 09:00 EST -> next day 09:00 EDT
               is 23h later, not 24h. */
            const base0 = new Date(`${wall43(Number(r.due_at))}Z`);
            base0.setUTCDate(base0.getUTCDate() + (repeat === "daily" ? 1 : 7));
            nextDue = parseDueTz41(base0.toISOString().slice(0, 19), tz43).dueAt;
            while (nextDue <= at) {
              const base = new Date(`${wall43(nextDue)}Z`);
              base.setUTCDate(base.getUTCDate() + (repeat === "daily" ? 1 : 7));
              nextDue = parseDueTz41(base.toISOString().slice(0, 19), tz43).dueAt;
            }
          } catch { while (nextDue <= at) nextDue += step; }
        } else {
          while (nextDue <= at) nextDue += step;
        }
        this.run("UPDATE bw37_reminders SET due_at=?,notify_after=NULL,fired_at=?,updated_at=? WHERE id=?",
          nextDue, at, at, String(r.id));
      } else {
        this.run("UPDATE bw37_reminders SET status='fired',fired_at=?,updated_at=? WHERE id=?", at, at, String(r.id));
      }
    }
    return queued;
  }
  dueNotifications(limit = 50): { id: string; userKey: string; kind: string; title: string; body: string; refId: string; createdAt: number }[] {
    this.scanDue();
    return this.rows("SELECT * FROM bw37_notify_queue WHERE delivered_at IS NULL ORDER BY created_at ASC LIMIT ?",
      clampRange(1, 200, limit)).map((r) => ({
      id: String(r.id), userKey: String(r.user_key), kind: String(r.kind),
      title: String(r.title), body: String(r.body ?? ""), refId: String(r.ref_id ?? ""),
      createdAt: Number(r.created_at),
    }));
  }
  ackNotifications(ids: string[]): number {
    let n = 0;
    for (const nid of ids.slice(0, 200)) {
      const before = this.one("SELECT id FROM bw37_notify_queue WHERE id=? AND delivered_at IS NULL", nid);
      if (before) { this.run("UPDATE bw37_notify_queue SET delivered_at=? WHERE id=?", now(), nid); n += 1; }
    }
    return n;
  }

  /* ---------------- knowledge base ---------------- */
  createCollection(userKey: string, name: string): KbCollectionRow {
    /* loopcont47: a 206-char name used to store silently as 80. */
    if (typeof name !== "string" || clean(name, 10000).length > 80)
      throw new ToolError("bad-args",
        `collection name is too long (${typeof name === "string" ? clean(name, 10000).length : "?"} > 80 chars); shorten it — nothing was created`);
    const cleanName = clean(name.normalize("NFKC"), 80); /* loop78 full-width names dedupe with half-width */
    if (!cleanName) throw new ToolError("bad-args", "collection needs a name");
    /* loopcont46: path-shaped names refused (downstream faces must
       never have to guess whether a name is a path). */
    if (/[/\\]/.test(cleanName) || cleanName === "." || cleanName === "..")
      throw new ToolError("bad-args", "collection name must not contain / or \\ or be . or ..");
    /* loopcont46: existing lookup + cap count go direct, not via
       the LIMIT-100 list — past 100 collections used to fall off
       resolve/enabled silently and duplicates could be created. */
    const existingRow = this.one(
      "SELECT id FROM bw37_kb_collections WHERE user_key=? AND deleted_at IS NULL AND lower(name)=lower(?)",
      userKey, cleanName);
    if (existingRow)
      return this.listCollections(userKey).find((c) => c.id === String(existingRow.id))
        ?? this.resolveCollection(userKey, String(existingRow.id), false)!;
    const countRow = this.one(
      "SELECT COUNT(*) AS n FROM bw37_kb_collections WHERE user_key=? AND deleted_at IS NULL", userKey);
    if (Number(countRow?.n ?? 0) >= 100)
      throw new ToolError("bad-args", "knowledge-base collection limit reached (100); delete a collection first");
    const cid = id("kb");
    this.run("INSERT INTO bw37_kb_collections (id,user_key,name,enabled,created_at,updated_at) VALUES (?,?,?,1,?,?)",
      cid, userKey, cleanName, now(), now());
    return this.listCollections(userKey).find((c) => c.id === cid)!;
  }
  listCollections(userKey: string): KbCollectionRow[] {
    return this.rows(
      `SELECT c.*,
        (SELECT COUNT(*) FROM bw37_kb_docs d WHERE d.collection_id=c.id AND d.deleted_at IS NULL) AS docs,
        (SELECT COUNT(*) FROM bw37_kb_chunks k JOIN bw37_kb_docs dd48 ON dd48.id=k.doc_id AND dd48.deleted_at IS NULL WHERE k.collection_id=c.id) AS chunks
       FROM bw37_kb_collections c WHERE c.user_key=? AND c.deleted_at IS NULL ORDER BY c.updated_at DESC LIMIT 100`,
      userKey,
    ).map((r) => ({
      id: String(r.id), name: String(r.name), enabled: Number(r.enabled) === 1,
      docCount: Number(r.docs ?? 0), chunkCount: Number(r.chunks ?? 0),
      botScope: splitTrimmedNonEmpty(String(r.bot_scope ?? ""), ","),
      createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
    }));
  }
  resolveCollection(userKey: string, ref: string, create = false): KbCollectionRow | null {
    const list = this.listCollections(userKey);
    const hit = list.find((c) => c.id === ref || fold78(c.name) === fold78(clean(ref, 80))); /* loop78 */
    if (hit) return hit;
    /* loopcont46: legacy accounts past the 100 list cap still resolve. */
    const row46 = this.one(
      `SELECT c.*, (SELECT COUNT(*) FROM bw37_kb_docs d WHERE d.collection_id=c.id AND d.deleted_at IS NULL) AS docs,
        (SELECT COUNT(*) FROM bw37_kb_chunks k JOIN bw37_kb_docs dd48 ON dd48.id=k.doc_id AND dd48.deleted_at IS NULL WHERE k.collection_id=c.id) AS chunks
       FROM bw37_kb_collections c WHERE c.user_key=? AND c.deleted_at IS NULL
        AND (c.id=? OR lower(c.name)=lower(?))`, userKey, ref, clean(ref, 80));
    if (row46) return {
      id: String(row46.id), name: String(row46.name), enabled: Number(row46.enabled) === 1,
      docCount: Number(row46.docs ?? 0), chunkCount: Number(row46.chunks ?? 0),
      botScope: splitTrimmedNonEmpty(String(row46.bot_scope ?? ""), ","),
      createdAt: Number(row46.created_at), updatedAt: Number(row46.updated_at),
    };
    return create && clean(ref, 80) ? this.createCollection(userKey, ref) : null;
  }
  collectionAction(userKey: string, cid: string, action: string, opts: { bots?: string[] } = {}): KbCollectionRow | null {
    /* loopcont47 P1-1: direct resolve, not the LIMIT-100 list —
       legacy collections past 100 could not be disabled/scoped/
       deleted. Restore sees soft-deleted rows. */
    if (action === "purge") { /* loopcont48 trash permanent delete */
      const raw48 = this.one(
        "SELECT * FROM bw37_kb_collections WHERE id=? AND user_key=?", cid, userKey);
      if (!raw48) return null;
      if (raw48.deleted_at == null) /* loopcont49 P3 live collection purge guidance */
        throw new ToolError("bad-args", "this collection is not deleted yet; delete it first, then purge it from the trash");
      this.run("DELETE FROM bw37_kb_chunks WHERE collection_id=?", cid);
      this.run("DELETE FROM bw37_kb_docs WHERE collection_id=? AND user_key=?", cid, userKey);
      this.run("DELETE FROM bw37_kb_collections WHERE id=? AND user_key=?", cid, userKey);
      return { id: cid, name: String(raw48.name), enabled: false, docCount: 0, chunkCount: 0,
        botScope: [], createdAt: Number(raw48.created_at), updatedAt: now() };
    }
    if (action === "restore") {
      this.purgeExpiredKb48(userKey); /* expired trash is gone, restore 404s honestly */
      const raw47 = this.one(
        "SELECT * FROM bw37_kb_collections WHERE id=? AND user_key=?", cid, userKey);
      if (!raw47) return null;
      if (raw47.deleted_at == null)
        throw new ToolError("bad-args", "this collection is not deleted, so there is nothing to restore");
      const clash47 = this.one(
        "SELECT id FROM bw37_kb_collections WHERE user_key=? AND deleted_at IS NULL AND lower(name)=lower(?) AND id<>?",
        userKey, String(raw47.name), cid);
      if (clash47)
        throw new ToolError("bad-args",
          `a live collection named "${String(raw47.name)}" already exists; rename or delete it before restoring this one`);
      this.run("UPDATE bw37_kb_collections SET deleted_at=NULL,updated_at=? WHERE id=? AND user_key=?",
        now(), cid, userKey);
      /* Docs deleted WITH the collection carry the same deleted_at
         stamp window; restore those, leave individually-deleted
         docs deleted. Chunks were retained (see delete below). */
      this.run("UPDATE bw37_kb_docs SET deleted_at=NULL,updated_at=? WHERE collection_id=? AND user_key=? AND deleted_at=?",
        now(), cid, userKey, num(raw47.deleted_at));
      return this.resolveCollection(userKey, cid, false);
    }
    const cur = this.resolveCollection(userKey, cid, false);
    if (!cur || cur.id !== cid) return null;
    const t = now();
    if (action === "delete") {
      /* loopcont47 delete-undo: chunks are RETAINED so restore can
         bring the collection back whole (search/list exclude
         deleted collections/docs, so nothing leaks meanwhile). */
      this.run("UPDATE bw37_kb_collections SET deleted_at=?,updated_at=? WHERE id=? AND user_key=?", t, t, cid, userKey);
      this.run("UPDATE bw37_kb_docs SET deleted_at=?,updated_at=? WHERE collection_id=? AND user_key=? AND deleted_at IS NULL", t, t, cid, userKey);
      return cur;
    }
    if (action === "toggle" || action === "enable" || action === "disable") {
      const on = action === "enable" ? 1 : action === "disable" ? 0 : cur.enabled ? 0 : 1;
      this.run("UPDATE bw37_kb_collections SET enabled=?,updated_at=? WHERE id=? AND user_key=?", on, t, cid, userKey);
      return this.resolveCollection(userKey, cid, false);
    }
    if (action === "scope") {
      const bots = uniqueValues((opts.bots ?? []).map((b) => clean(b, 80)).filter(Boolean)).slice(0, 50);
      this.run("UPDATE bw37_kb_collections SET bot_scope=?,updated_at=? WHERE id=? AND user_key=?",
        bots.join(","), t, cid, userKey);
      return this.resolveCollection(userKey, cid, false);
    }
    throw new ToolError("bad-args", `unknown collection action ${action}`);
  }
  /* loopcont48 P1-4: soft-deleted KB data is a 30-day trash, not
     forever-retained invisible text. Purge removes chunks+rows;
     trash lists what can still be restored and until when. */
  purgeExpiredKb48(userKey?: string, at: number = now()): number {
    const cutoff = at - KB_TRASH_RETENTION48;
    const scope = userKey ? " AND user_key=?" : "";
    const args = userKey ? [cutoff, userKey] : [cutoff];
    let n = 0;
    const docIds = this.rows(
      `SELECT id FROM bw37_kb_docs WHERE deleted_at IS NOT NULL AND deleted_at<?${scope}`, ...args)
      .map((r) => String(r.id));
    for (const docId of docIds) {
      this.run("DELETE FROM bw37_kb_chunks WHERE doc_id=?", docId);
      this.run("DELETE FROM bw37_kb_docs WHERE id=?", docId);
      n += 1;
    }
    const colIds = this.rows(
      `SELECT id FROM bw37_kb_collections WHERE deleted_at IS NOT NULL AND deleted_at<?${scope}`, ...args)
      .map((r) => String(r.id));
    for (const cid of colIds) {
      this.run("DELETE FROM bw37_kb_chunks WHERE collection_id=?", cid);
      this.run("DELETE FROM bw37_kb_docs WHERE collection_id=?", cid);
      this.run("DELETE FROM bw37_kb_collections WHERE id=?", cid);
      n += 1;
    }
    return n;
  }
  kbTrash48(userKey: string) {
    this.purgeExpiredKb48(userKey);
    const cols = this.rows(
      "SELECT id,name,deleted_at FROM bw37_kb_collections WHERE user_key=? AND deleted_at IS NOT NULL ORDER BY deleted_at DESC LIMIT 100",
      userKey).map((r) => ({ kind: "collection", id: String(r.id), name: String(r.name),
        deletedAt: Number(r.deleted_at), purgeAt: Number(r.deleted_at) + KB_TRASH_RETENTION48 }));
    const docs = this.rows(
      `SELECT d.id,d.title,d.deleted_at,c.name AS col_name FROM bw37_kb_docs d
       JOIN bw37_kb_collections c ON c.id=d.collection_id AND c.deleted_at IS NULL
       WHERE d.user_key=? AND d.deleted_at IS NOT NULL ORDER BY d.deleted_at DESC LIMIT 100`,
      userKey).map((r) => ({ kind: "doc", id: String(r.id), name: String(r.title),
        collectionName: String(r.col_name ?? ""),
        deletedAt: Number(r.deleted_at), purgeAt: Number(r.deleted_at) + KB_TRASH_RETENTION48 }));
    return { retentionDays: 30, items: [...cols, ...docs] };
  }
  purgeKbDoc48(userKey: string, docId: string): boolean {
    const cur = this.one("SELECT id,deleted_at FROM bw37_kb_docs WHERE id=? AND user_key=?", docId, userKey);
    if (!cur) return false;
    /* loopcont49 P3: purging a LIVE doc answered 404 "may have been
       deleted" — it exists; say what to do instead. */
    if (cur.deleted_at == null)
      throw new ToolError("bad-args", "this document is not deleted yet; delete it first, then purge it from the trash");
    this.run("DELETE FROM bw37_kb_chunks WHERE doc_id=?", docId);
    this.run("DELETE FROM bw37_kb_docs WHERE id=? AND user_key=?", docId, userKey);
    return true;
  }
  listDocs(userKey: string, collectionId?: string): { id: string; title: string; collectionId: string; chunkCount: number; embeddedChunks: number; pendingChunks: number; updatedAt: number }[] {
    /* loopcont44: embedding state is visible per doc (embedded /
       pending chunk counts) instead of a one-off response flag. */
    const sql44 = `SELECT d.*,
        (SELECT COUNT(*) FROM bw37_kb_chunks k WHERE k.doc_id=d.id AND k.embedding IS NOT NULL) AS emb44,
        (SELECT COUNT(*) FROM bw37_kb_chunks k WHERE k.doc_id=d.id AND k.embedding IS NULL) AS pen44
       FROM bw37_kb_docs d JOIN bw37_kb_collections c47 ON c47.id=d.collection_id AND c47.deleted_at IS NULL
       WHERE d.user_key=? ${collectionId ? "AND d.collection_id=?" : ""} AND d.deleted_at IS NULL
       ORDER BY d.updated_at DESC LIMIT 200`;
    const rows = collectionId ? this.rows(sql44, userKey, collectionId) : this.rows(sql44, userKey);
    return rows.map((r) => ({
      id: String(r.id), title: String(r.title), collectionId: String(r.collection_id),
      chunkCount: Number(r.chunk_count ?? 0),
      embeddedChunks: Number(r.emb44 ?? 0), pendingChunks: Number(r.pen44 ?? 0),
      updatedAt: Number(r.updated_at),
    }));
  }
  private docEmbedState44(docId: string): { embedded: number; pending: number } {
    const r = this.one(
      `SELECT SUM(CASE WHEN embedding IS NOT NULL THEN 1 ELSE 0 END) AS emb,
              SUM(CASE WHEN embedding IS NULL THEN 1 ELSE 0 END) AS pen
       FROM bw37_kb_chunks WHERE doc_id=?`, docId);
    return { embedded: Number(r?.emb ?? 0), pending: Number(r?.pen ?? 0) };
  }
  deleteDoc(userKey: string, docId: string): boolean {
    const cur = this.one("SELECT id FROM bw37_kb_docs WHERE id=? AND user_key=? AND deleted_at IS NULL", docId, userKey);
    if (!cur) return false;
    /* loopcont47 delete-undo: chunks retained for restore; search
       joins deleted_at IS NULL so a deleted doc never surfaces. */
    this.run("UPDATE bw37_kb_docs SET deleted_at=?,updated_at=? WHERE id=? AND user_key=?", now(), now(), docId, userKey);
    return true;
  }
  restoreDoc47(userKey: string, docId: string): boolean {
    this.purgeExpiredKb48(userKey);
    const cur = this.one(
      `SELECT d.id FROM bw37_kb_docs d JOIN bw37_kb_collections c ON c.id=d.collection_id
       WHERE d.id=? AND d.user_key=? AND d.deleted_at IS NOT NULL AND c.deleted_at IS NULL`,
      docId, userKey);
    if (!cur) {
      /* loopcont49 P3: restoring a LIVE doc is not "not found". */
      const live49 = this.one("SELECT id FROM bw37_kb_docs WHERE id=? AND user_key=? AND deleted_at IS NULL", docId, userKey);
      if (live49) throw new ToolError("bad-args", "this document is not deleted, so there is nothing to restore");
      return false;
    }
    this.run("UPDATE bw37_kb_docs SET deleted_at=NULL,updated_at=? WHERE id=? AND user_key=?", now(), docId, userKey);
    return true;
  }

  async ingest(userKey: string, input: { collection: string; title: string; text: string; source?: string; deferEmbedding?: boolean }):
    Promise<{ docId: string; collection: KbCollectionRow; chunkCount: number; deduped: boolean; embedded: boolean; embeddingPending?: boolean; collectionDisabled?: boolean; warning?: string; truncated?: boolean; chunksDropped?: number }> {
    /* loopcont41: an empty collection used to silently land in
       Default, and a 5000-char doc title stored whole. Both refuse
       loudly now (callers that mean Default pass "Default"). */
    if (typeof input.collection !== "string" || !input.collection.trim())
      throw new ToolError("bad-args", "kb_ingest needs a collection name (pass \"Default\" for the default collection)");
    if (typeof input.title === "string" && input.title.trim().length > 200)
      throw new ToolError("bad-args", `kb doc title is too long (${input.title.trim().length} > 200 chars); shorten it`);
    /* loopcont44: an empty title used to land as "Untitled" in
       Default with no way to tell docs apart — refuse loudly. */
    if (typeof input.title !== "string" || !input.title.trim())
      throw new ToolError("bad-args", "kb_ingest needs a title");
    const title = clean(input.title, 200);
    const text = String(input.text ?? "");
    if (!text.trim()) throw new ToolError("bad-args", "kb_ingest needs text");
    if (text.length > 2_000_000) throw new ToolError("bad-args", "kb_ingest text too large (max 2M chars); split it");
    const collection = this.resolveCollection(userKey, input.collection, true)!;
    /* loopcont46: ingesting into a DISABLED collection used to
       report plain success while the doc could never be searched.
       It still lands (enable later), but every face must say so. */
    const disabled46 = !collection.enabled
      ? { collectionDisabled: true,
          warning: `collection "${collection.name}" is disabled — the document was saved but will not be searched until the collection is enabled` }
      : {};
    /* loopcont44: content identity is the text alone — the same
       text under a new title used to index a second copy and
       double-occupy citations. Legacy title+text hashes still
       match so pre-44 docs dedupe too. */
    const hash = createHash("sha256").update(text).digest("hex");
    const legacyHash44 = createHash("sha256").update(`${title}\n${text}`).digest("hex");
    const same = this.one(
      "SELECT * FROM bw37_kb_docs WHERE user_key=? AND collection_id=? AND content_hash IN (?,?) AND deleted_at IS NULL",
      userKey, collection.id, hash, legacyHash44,
    );
    if (same) {
      /* loopcont44: dedupe reports the REAL embedding state (it
         used to claim embedded:true over all-NULL vectors) and
         re-schedules backfill for whatever is still pending. */
      const st44 = this.docEmbedState44(String(same.id));
      const pending44 = !!this.embedder && st44.pending > 0;
      if (pending44) void this.backfillDoc44(String(same.id));
      return { docId: String(same.id), collection, chunkCount: Number(same.chunk_count ?? 0),
        deduped: true, embedded: st44.pending === 0 && st44.embedded > 0,
        ...(pending44 ? { embeddingPending: true } : {}), ...disabled46 };
    }
    // Same title, new content = incremental re-index of that document.
    const prev = this.one(
      "SELECT * FROM bw37_kb_docs WHERE user_key=? AND collection_id=? AND title=? AND deleted_at IS NULL",
      userKey, collection.id, title,
    );
    const docId = prev ? String(prev.id) : id("doc");
    /* loopcont47 P1-3: chunk cap / long-line truncation stated. */
    const chunked47 = chunkText47(text);
    const chunks = chunked47.chunks;
    const trunc47 = chunked47.truncated
      ? { truncated: true, chunksDropped: chunked47.chunksDropped,
          warning: [disabled46.warning,
            `document was truncated at ${chunks.length} chunks (${chunked47.chunksDropped} chunk(s) dropped) — the tail is NOT searchable; split the document and ingest the rest separately`]
            .filter(Boolean).join("; ") }
      : {};
    let vectors: (Float32Array | null)[] = chunks.map(() => null);
    let embedded = false;
    /* loopcont43 (bug F): synchronous embedding of a >3.5k-char doc
       crossed the gateway timeout — 502 HTML to the user while the
       doc landed anyway. Long HTTP ingests now defer: doc+chunks
       commit first (keyword search works immediately), embeddings
       backfill in the background, response says embeddingPending.
       The sync path embeds per-chunk with bounded parallelism
       instead of one serial batch. */
    const defer43 = !!input.deferEmbedding && !!this.embedder && chunks.length >= 1;
    if (this.embedder && chunks.length && !defer43) {
      try {
        const out: (Float32Array | null)[] = chunks.map(() => null);
        let next43 = 0;
        const worker43 = async () => {
          while (next43 < chunks.length) {
            const i = next43++;
            const [v] = await this.embedder!.embed([chunks[i]!.text]);
            out[i] = v ?? null;
          }
        };
        await promiseAll(arrayFrom({ length: Math.min(4, chunks.length) }, worker43));
        /* loopcont44: partial success keeps the vectors it got
           (one failed chunk used to discard all of them) and the
           rest backfill in the background. */
        vectors = out;
        embedded = out.every(Boolean);
      } catch { embedded = false; /* keyword recall still works; honest flag */ }
    }
    const t = now();
    this.db.exec("BEGIN");
    try {
      if (prev) this.run("DELETE FROM bw37_kb_chunks WHERE doc_id=?", docId);
      if (prev) {
        this.run("UPDATE bw37_kb_docs SET content_hash=?,chunk_count=?,source=?,updated_at=? WHERE id=?",
          hash, chunks.length, clean(input.source, 200), t, docId);
      } else {
        this.run("INSERT INTO bw37_kb_docs (id,user_key,collection_id,title,source,content_hash,chunk_count,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)",
          docId, userKey, collection.id, title, clean(input.source, 200), hash, chunks.length, t, t);
      }
      chunks.forEach((c, i) => {
        const v = vectors[i];
        this.run(
          "INSERT INTO bw37_kb_chunks (id,doc_id,user_key,collection_id,idx,heading_path,page,start_off,end_off,text,embedding) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
          id("chk"), docId, userKey, collection.id, i, c.headingPath, c.page, c.start, c.end, c.text,
          v ? Buffer.from(Float32Array.from(v as ArrayLike<number>).buffer) : null,
        );
      });
      this.run("UPDATE bw37_kb_collections SET updated_at=? WHERE id=?", t, collection.id);
      this.db.exec("COMMIT");
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
    const pending44 = !!this.embedder && vectors.some((v) => !v);
    if (pending44) void this.backfillEmbeddings43(docId, hash, chunks.map((c) => c.text));
    return { docId, collection, chunkCount: chunks.length, deduped: false, embedded,
      ...(pending44 ? { embeddingPending: true } : {}), ...disabled46, ...trunc47 };
  }

  /* loopcont43: background embedding backfill for deferred ingests.
     Updates chunk rows in place; a deleted/re-indexed doc simply
     matches fewer rows. Never throws into the request path. */
  private async backfillEmbeddings43(docId: string, contentHash44: string, texts: string[]): Promise<void> {
    if (!this.embedder) return;
    try {
      let next43 = 0;
      const worker43 = async () => {
        while (next43 < texts.length) {
          const i = next43++;
          try {
            const [v] = await this.embedder!.embed([texts[i]!]);
            /* loopcont44 generation guard: same-title re-index
               reuses the docId, so an in-flight backfill from the
               old text used to write its vectors onto the new
               chunks by idx. The write now only lands while the
               doc still carries this backfill's content hash. */
            if (v) this.run(
              `UPDATE bw37_kb_chunks SET embedding=? WHERE doc_id=? AND idx=?
               AND EXISTS (SELECT 1 FROM bw37_kb_docs d WHERE d.id=? AND d.content_hash=? AND d.deleted_at IS NULL)`,
              Buffer.from(Float32Array.from(v as ArrayLike<number>).buffer), docId, i, docId, contentHash44);
          } catch { /* keyword recall still works for this chunk */ }
        }
      };
      /* loopcont43b: sequential backfill. 4 parallel workers queued
         ahead of interactive search/ingest embeds in Ollama and the
         gateway's 15s fwCall timeout turned exact-code searches
         into 502s right after a long ingest. Background work waits. */
      await promiseAll(arrayFrom({ length: Math.min(1, texts.length) }, worker43));
    } catch { /* honest state: embedded stays false in the response */ }
  }

  /* loopcont44: backfill one doc's pending chunks from stored
     text (dedupe re-schedule + startup sweep share this). */
  private backfillInFlight45 = new Set<string>(); /* loopcont45 */
  private async backfillDoc44(docId: string): Promise<void> {
    if (!this.embedder || this.backfillInFlight45.has(docId)) return;
    this.backfillInFlight45.add(docId);
    try { await this.backfillDocInner45(docId); }
    finally { this.backfillInFlight45.delete(docId); }
  }
  private async backfillDocInner45(docId: string): Promise<void> {
    if (!this.embedder) return;
    const doc = this.one("SELECT content_hash FROM bw37_kb_docs WHERE id=? AND deleted_at IS NULL", docId);
    if (!doc) return;
    const rows = this.rows(
      "SELECT idx, text FROM bw37_kb_chunks WHERE doc_id=? AND embedding IS NULL ORDER BY idx ASC", docId);
    for (const r of rows) {
      try {
        const [v] = await this.embedder.embed([String(r.text)]);
        if (v) this.run(
          `UPDATE bw37_kb_chunks SET embedding=? WHERE doc_id=? AND idx=? AND embedding IS NULL
           AND EXISTS (SELECT 1 FROM bw37_kb_docs d WHERE d.id=? AND d.content_hash=? AND d.deleted_at IS NULL)`,
          Buffer.from(Float32Array.from(v as ArrayLike<number>).buffer),
          docId, Number(r.idx), docId, String(doc.content_hash));
      } catch { /* stays pending; next sweep/dedupe retries */ }
    }
  }
  private async sweepPendingEmbeddings44(): Promise<void> {
    if (!this.embedder) return;
    try {
      const docs = this.rows(
        `SELECT DISTINCT k.doc_id AS doc_id FROM bw37_kb_chunks k
         JOIN bw37_kb_docs d ON d.id=k.doc_id AND d.deleted_at IS NULL
         WHERE k.embedding IS NULL LIMIT 200`);
      for (const d of docs) await this.backfillDoc44(String(d.doc_id));
    } catch { /* pending state stays visible in listDocs */ }
  }

  async searchKb(userKey: string, query: string, opts: { collection?: string; topK?: number; botId?: string } = {}): Promise<KbSearchResult45> { /* loopcont45 */
    /* loopcont47: 6000-char query took 3.7s embedding — cap loudly. */
    if (typeof query !== "string" || query.length > 400)
      throw new ToolError("bad-args",
        `kb_search query is too long (${typeof query === "string" ? query.length : "?"} > 400 chars); shorten it to the key terms`);
    if (opts.collection !== undefined && typeof opts.collection !== "string")
      throw new ToolError("bad-args", "collection must be a collection name (string) or omitted");
    if (typeof opts.collection === "string" && !opts.collection.trim()) /* loop54: blank silently searched everything */
      throw new ToolError("bad-args", "collection must be a non-empty collection name (omit it to search all collections)");
    const q = cleanBody(query, 500);
    if (!q) throw new ToolError("bad-args", "kb_search needs a query");
    /* loop78: a punctuation-only query reported "semantic search
       unavailable" — the real problem is there is nothing to search. */
    if (!/[\p{L}\p{N}]/u.test(q.normalize("NFKC")))
      throw new ToolError("bad-args", "kb_search query needs searchable words or codes, not only punctuation");
    /* loopcont40: topK validated loudly (was silently clamped). */
    if (opts.topK !== undefined
      && (typeof opts.topK !== "number" || !Number.isInteger(opts.topK) || opts.topK < 1 || opts.topK > 12))
      throw new ToolError("bad-args", "topK must be a whole number between 1 and 12");
    const topK = opts.topK ?? 6; /* loopcont41: 2.5 used to silently pass */
    let collectionId: string | undefined;
    let namedCol45: ReturnType<PersonalStore["resolveCollection"]> = null;
    if (opts.collection) {
      const c = this.resolveCollection(userKey, opts.collection, false);
      /* loopcont44: a mistyped collection name used to return a
         silent 0 hits, indistinguishable from a real empty result. */
      if (!c) throw new ToolError("not-found",
        `knowledge-base collection "${clean(opts.collection, 80)}" does not exist; check kb_list for collection names`);
      collectionId = c.id;
      namedCol45 = c;
    }
    /* loopcont47 P1-1: enabled set direct-queried — the LIMIT-100
       list silently excluded legacy collections past 100. */
    const enabled = new Set(this.rows(
      "SELECT id, bot_scope FROM bw37_kb_collections WHERE user_key=? AND deleted_at IS NULL AND enabled=1",
      userKey)
      .filter((r) => {
        const scope = splitTrimmedNonEmpty(String(r.bot_scope ?? ""), ",");
        return !scope.length || !opts.botId || scope.includes(opts.botId);
      })
      .map((r) => String(r.id))); /* loopcont38 per-assistant scope */
    /* loopcont45 (test N): explicitly searching a disabled (or
       scoped-away) collection returned silent 0 hits. Say so. */
    if (namedCol45 && !enabled.has(namedCol45.id))
      return { hits: [], degraded: "collection_disabled", pendingChunks: 0,
        truncated: false, scannedChunks: 0, totalChunks: 0 };
    /* loopcont46: LIMIT 5000 was silent (and unordered) — chunks
       past the cap were simply unsearchable. Fetch 5001 to detect,
       order deterministically (newest docs first), and state
       scanned/total on every face. */
    /* loopcont47 P1-2: scope the scan window in SQL to enabled+
       in-scope collections — disabled collections used to crowd
       enabled chunks out of the 5000 window while total counted
       unsearchable chunks. total/scanned now share one口径. */
    const scopeIds47 = collectionId ? [collectionId] : [...enabled];
    if (!scopeIds47.length)
      return { hits: [], degraded: null, pendingChunks: 0,
        truncated: false, scannedChunks: 0, totalChunks: 0 };
    const ph47 = scopeIds47.map(() => "?").join(",");
    const totalRow46 = this.one(
      `SELECT COUNT(*) AS n FROM bw37_kb_chunks k JOIN bw37_kb_docs d ON d.id=k.doc_id AND d.deleted_at IS NULL WHERE k.user_key=? AND k.collection_id IN (${ph47})`,
      userKey, ...scopeIds47);
    const totalChunks46 = Number(totalRow46?.n ?? 0);
    const fetched46 = this.rows(
      `SELECT k.*, d.title AS doc_title, c.name AS col_name FROM bw37_kb_chunks k JOIN bw37_kb_docs d ON d.id=k.doc_id AND d.deleted_at IS NULL JOIN bw37_kb_collections c ON c.id=k.collection_id AND c.deleted_at IS NULL WHERE k.user_key=? AND k.collection_id IN (${ph47}) ORDER BY d.updated_at DESC, k.idx ASC LIMIT 5001`,
      userKey, ...scopeIds47);
    const truncated46 = fetched46.length > 5000;
    const rows = fetched46.slice(0, 5000);
    /* loopcont45: pending chunks in scope (cos forced 0) are a
       degraded signal, not "not in KB". */
    const pendingChunks45 = rows.filter((r) => !r.embedding).length;
    if (!rows.length) return { hits: [], degraded: null, pendingChunks: 0,
      truncated: truncated46, scannedChunks: 0, totalChunks: totalChunks46 };
    const terms = tokenize37(q);
    const kwCoverage40: number[] = [];
    const keywordScore = rows.map((r) => {
      const text = String(r.text).toLowerCase();
      let s = 0;
      let hitTerms = 0;
      for (const term of terms) {
        let at = text.indexOf(term);
        let hits = 0;
        while (at >= 0 && hits < 8) { hits += 1; at = text.indexOf(term, at + term.length); }
        if (hits) { hitTerms += 1; s += (1 + Math.log(hits)) * Math.min(3, term.length); }
      }
      kwCoverage40.push(terms.length ? hitTerms / terms.length : 0);
      return s / Math.sqrt(Math.max(80, text.length));
    });
    /* loopcont43b: exact-code/phrase evidence is decisive on its
       own, so compute it BEFORE embedding the query. An exact hit
       skips the embedder entirely — right after a long ingest the
       Ollama queue is saturated by backfill, and waiting on it
       crossed the gateway's 15s timeout (502, zero hits) for the
       two exact-code searches while later searches succeeded.
       Non-exact searches bound the embed wait at 8s and degrade
       to keyword-only instead of 502ing. */
    const qLower42 = collapseWhitespace(q.toLowerCase()) /* D192 */;
    const exactCodes42 = uniqueValues((q.match(/[A-Za-z0-9]+(?:[-_][A-Za-z0-9]+)+/g) ?? [])
      .filter((c) => c.length >= 5 && (/\d/.test(c) || /[A-Z]{2,}/.test(c)))
      .map((c) => c.toLowerCase().replace(/_/g, "-")));
    const qPhrase43 = qLower42.length >= 8 && (qLower42.includes(" ")
      || (qLower42.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length >= 4);
    const exact42 = rows.map((r) => {
      const hay = collapseWhitespace(`${String(r.doc_title ?? "")} ${String(r.text)}`.toLowerCase()) /* D192 */;
      const hayNorm43 = hay.replace(/_/g, "-");
      return exactCodes42.some((c) => hayNorm43.includes(c))
        || (qPhrase43 && hay.includes(qLower42));
    });
    let vectorScore: number[] | null = null;
    let embedFailed45 = !this.embedder && !exact42.some(Boolean); /* loopcont45 */
    if (this.embedder && !exact42.some(Boolean)) {
      try {
        const embed43b = this.embedder.embed([q]);
        void embed43b.catch(() => undefined); /* late rejection after timeout is not unhandled */
        const [qv] = await promiseRace([embed43b,
          new Promise<Float32Array[]>((resolve43b) => {
            const t43b = setTimeout(() => resolve43b([]), 8000);
            if (typeof t43b === "object" && "unref" in t43b) t43b.unref();
          })]);
        if (!qv) embedFailed45 = true; /* loopcont45: 8s race lost */
        if (qv) {
          vectorScore = rows.map((r) => {
            const blob = r.embedding as Buffer | null;
            if (!blob || blob.byteLength !== qv.byteLength) return 0;
            const v = new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
            let dot = 0, na = 0, nb = 0;
            for (let i = 0; i < qv.length; i++) { dot += qv[i]! * v[i]!; na += qv[i]! * qv[i]!; nb += v[i]! * v[i]!; }
            return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
          });
        }
      } catch { vectorScore = null; embedFailed45 = true; }
    }
    const rankOf = (scores: number[]) => {
      const order = scores.map((s, i) => [s, i] as const).filter(([s]) => s > 0).sort((a, b) => b[0] - a[0]);
      const rank = new Map<number, number>();
      order.forEach(([, i], pos) => rank.set(i, pos + 1));
      return rank;
    };
    /* loopcont40 relevance gate, tightened loopcont41: the cosine-only
       path (>=0.58, zero keyword coverage) still weak-filled explicit
       per-collection searches — combo40 searched 4 collections for one
       code and every wrong collection returned its single best chunk.
       Naming a collection does not lower the bar; the same gate runs
       on every face (tool, HTTP, explicit collection). Evidence now:
       >=34% of query terms present, OR some keyword hit with cosine
       >=0.55, OR zero-coverage cosine >=0.70 (strong semantic match,
       e.g. cross-language paraphrase). Exact-code queries still hit
       (coverage ~1 in the right doc, ~0 and mid cosine elsewhere). */
    /* loopcont42: (1) exact code/phrase substring bypasses the coverage
       gate — "what is KB42-CHERRY-8820 about" used to return 0 hits
       because filler words diluted coverage below 0.34 while cosine
       stayed under the bar; a verbatim code in the chunk (or title)
       is decisive evidence on its own. (2) Cross-script zero-coverage
       path: bge-m3 measured 2026-12-23, English questions against a
       Chinese chunk land at cos 0.62-0.70 with zero keyword overlap,
       so the same-language 0.70 bar systematically drops them; when
       query and chunk dominant scripts differ (Latin vs CJK) and the
       query has >=3 terms, cos >= 0.60 suffices (measured noise
       ceiling 0.42; same-language zero-coverage stays 0.70 so the
       combo40 weak-fill does not reopen). */
    /* loopcont45 gate (REPORT45-code H2/H3): script by presence
       ratio, not majority — a Chinese chunk with a long English
       heading used to flip to latin and lose the cross path.
       loopcont46 measured on the server bge-m3 (kb-cross-measure46,
       24 labelled pairs, log in loopcont46/kb-measure46.log):
       relevant median cos 0.611, noise p95 0.410 / max 0.457;
       the 0.64 short bar passed only 7/24 relevant (REPORT46-test
       frost-protection 0 hits reproduced: probe cos 0.541).
       decideBar46's p10-overlap rule would keep 0.64 (rel p10
       0.463, short-chunk pairs), but that leaves the P1 unfixed;
       the measured separation supports cross bar 0.52 for >=2
       terms (17/24 relevant, 0/24 noise, margin 0.06 over noise
       max) PLUS a relative-margin rule below so a lone weak noise
       chunk cannot weak-fill when a strong match exists. */
    const scriptProfile45 = (t: string) => ({
      latin: (t.match(/[a-z]/g) ?? []).length,
      cjk: (t.match(/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) ?? []).length,
    });
    const qp45 = scriptProfile45(qLower42);
    const qScript42 = !qp45.latin && !qp45.cjk ? null
      : qp45.latin >= 8 && qp45.latin / (qp45.latin + qp45.cjk) >= 0.6 ? "latin"
      : qp45.cjk >= 4 && qp45.cjk / (qp45.latin + qp45.cjk) >= 0.6 ? "cjk"
      : qp45.latin > qp45.cjk ? "latin" : qp45.cjk > qp45.latin ? "cjk" : null;
    /* loopcont43 audit P1-2 (exactCodes42/qPhrase43/exact42 computed
       above, loopcont43b): ordinary hyphenated words (follow-up,
       e-mail, dates) are not codes. A code must carry a digit or an
       all-caps segment. Separators normalise (- and _ equivalent)
       so a copied code with the wrong separator still hits. The
       whole-query substring path needs a real phrase (>=8 chars
       with a space, or >=4 CJK chars), not data/test/2026. */
    const maxCos46 = vectorScore ? Math.max(0, ...vectorScore) : 0;
    const relevant40 = rows.map((r, i) => {
      const cov = kwCoverage40[i] ?? 0;
      if (exact42[i] || cov >= 0.34) return true;
      if (!vectorScore) return cov > 0 && terms.length <= 2;
      const cos = vectorScore[i] ?? 0;
      /* loop59 measured on server bge-m3 (2026-12-24): same-language
         near-synonyms land cos 0.486-0.621 (口令藏在哪里 0.486 cov>0,
         寒冷季节的衣服 0.621 cov=0) while unrelated queries vs the
         same chunk stay <=0.44. Bars: cov>0 cos>=0.48, zero-cov
         cos>=0.58 (was 0.55/0.70, which dropped both). */
      if ((cov > 0 && cos >= 0.46) || cos >= 0.58) return true; /* loop59b: 口令藏在哪里 measured 0.4746, noise <=0.44 */
      if (qScript42 === null || terms.length < 2) return false;
      const prof45 = scriptProfile45(String(r.text).toLowerCase());
      const total45 = Math.max(1, prof45.latin + prof45.cjk);
      const qRatio45 = (qScript42 === "latin" ? prof45.latin : prof45.cjk) / total45;
      const otherPresent45 = qScript42 === "latin"
        ? prof45.cjk >= 8 && prof45.cjk / total45 >= 0.25
        : prof45.latin >= 24 && prof45.latin / total45 >= 0.25;
      const cross45 = qRatio45 < 0.75 && otherPresent45;
      /* loopcont46 measured bar (above) + relative margin. */
      return cross45 && cos >= 0.52 && cos >= maxCos46 - 0.10;
    });
    const kwRank = rankOf(keywordScore.map((s, i) => (relevant40[i] ? s : 0)));
    const vecRank = vectorScore
      ? rankOf(vectorScore.map((s, i) => (relevant40[i] && s >= 0.46 ? s : 0))) /* loopcont46/loop59: rank bar matches the gate */
      : new Map<number, number>();
    const ranked43 = rows.map((r, i) => {
      let score = exact42[i] ? 1 / 61 : 0; /* loopcont42 exact code ranks first */
      if (kwRank.has(i)) score += 1 / (60 + kwRank.get(i)!);
      if (vecRank.has(i)) score += 1 / (60 + vecRank.get(i)!);
      return { r, score, exact: !!exact42[i], idx59: i };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score);
    /* loop59 weak fallback: nothing passed the gate but the best
       cosine is in the near-synonym band (宝石口令 measured 0.392;
       unrelated 量子计算机 0.369). Return the top candidate(s)
       labelled weak with their real cosine instead of a confident
       "not in the knowledge base". Only when zero strong hits. */
    /* loop61: a query with no letter/digit (pure emoji/punctuation)
       measured weak 0.487 — above real semantic queries. Weak-fill
       needs actual words; strong gates above are untouched. */
    if (!ranked43.length && vectorScore && maxCos46 >= 0.38 && /[\p{L}\p{N}]/u.test(q)) {
      const weakIdx59 = rows.map((r, i) => i)
        .filter((i) => (vectorScore![i] ?? 0) >= Math.max(0.38, maxCos46 - 0.05))
        .sort((a, b) => (vectorScore![b] ?? 0) - (vectorScore![a] ?? 0)).slice(0, 2);
      for (const i of weakIdx59)
        ranked43.push({ r: rows[i]!, score: 1 / 61, exact: false, idx59: i, weak59: true } as typeof ranked43[number]);
    }
    /* loopcont43 (bug D variant): one long document's near-duplicate
       chunks filled the whole topK and crowded out other documents,
       including an exact-code doc. Cap 2 chunks per document;
       exact-code hits are always kept. */
    const fused: typeof ranked43 = [];
    const perDoc43 = new Map<string, number>();
    for (const x of ranked43) {
      if (fused.length >= topK) break;
      const doc43 = String(x.r.doc_id);
      const n43 = perDoc43.get(doc43) ?? 0;
      if (!x.exact && n43 >= 2) continue;
      perDoc43.set(doc43, n43 + 1);
      fused.push(x);
    }
    return {
      /* loop59: score is the real signal — exact phrase/code = 1,
         otherwise the bge-m3 cosine, keyword-only = term coverage.
         (Was RRF-normalized to constant 1/0.5 with no ranking signal.) */
      hits: fused.map((x) => {
        const r = x.r;
        const cos59 = vectorScore ? (vectorScore[x.idx59] ?? 0) : null;
        return {
        docId: String(r.doc_id), docTitle: String(r.doc_title),
        collectionId: String(r.collection_id), collectionName: String(r.col_name),
        headingPath: String(r.heading_path ?? ""), page: num(r.page),
        startOffset: Number(r.start_off), endOffset: Number(r.end_off),
        snippet: collapseWhitespace(String(r.text)) /* D192 */.trim().slice(0, 600),
        score: Math.round((x.exact ? 1 : cos59 !== null && cos59 > 0 ? cos59
          : Math.min(1, kwCoverage40[x.idx59] ?? 0)) * 10000) / 10000,
        ...((x as { weak59?: boolean }).weak59 ? { weak: true } : {}),
        };
      }),
      ...(fused.length && fused.every((x) => (x as { weak59?: boolean }).weak59)
        ? { weakOnly: true } : {}),
      /* loopcont45 degraded signal (H0): embedder timeout/absent
         outranks pending; both outrank a bare "no match". */
      degraded: embedFailed45 ? "embedding_unavailable"
        : pendingChunks45 > 0 ? "embedding_pending" : null,
      pendingChunks: pendingChunks45,
      truncated: truncated46, scannedChunks: rows.length, totalChunks: totalChunks46,
    };
  }

  /* ---------------- hooks (loopcont38) ---------------- */
  listHooks(userKey: string): HookRule[] {
    /* loopcont47 P1-4: no LIMIT — this list feeds the pipeline
       provider; legacy rules past 100 silently stopped applying
       (fail-open). Create still caps new rules at 50. Legacy
       PostToolUse+allow rows are annotated ineffective. */
    return this.rows(
      "SELECT * FROM bw38_hooks WHERE user_key=? AND deleted_at IS NULL ORDER BY created_at ASC",
      userKey,
    ).map((r) => {
      const event = r.event === "PostToolUse" ? "PostToolUse" as const : "PreToolUse" as const;
      const decision = (["allow", "deny", "ask"].includes(String(r.decision)) ? String(r.decision) : "ask") as HookRule["decision"];
      return {
        id: String(r.id), event,
        toolPattern: String(r.tool_pattern), argContains: String(r.arg_contains ?? ""),
        decision,
        reason: String(r.reason ?? ""), enabled: Number(r.enabled) === 1,
        createdAt: Number(r.created_at), updatedAt: Number(r.updated_at),
        ...(event === "PostToolUse" && decision === "allow" ? { ineffective: true } : {}),
      };
    });
  }
  createHook(userKey: string, input: Record<string, unknown>): HookRule {
    /* loopcont47: validation failures are 400 bad-args, not 500. */
    let v: ReturnType<typeof validateHookRuleInput>;
    try { v = validateHookRuleInput(input); }
    catch (e) { throw new ToolError("bad-args", e instanceof Error ? e.message : "invalid hook rule"); }
    if (this.listHooks(userKey).length >= 50) throw new ToolError("bad-args", "hook rule limit reached (50)");
    const hid = id("hook");
    this.run("INSERT INTO bw38_hooks (id,user_key,event,tool_pattern,arg_contains,decision,reason,enabled,created_at,updated_at) VALUES (?,?,?,?,?,?,?,1,?,?)",
      hid, userKey, v.event, v.toolPattern, v.argContains, v.decision, v.reason, now(), now());
    return this.listHooks(userKey).find((h) => h.id === hid)!;
  }
  hookAction(userKey: string, hid: string, action: string): HookRule | null {
    const cur = this.listHooks(userKey).find((h) => h.id === hid);
    if (!cur) return null;
    if (action === "delete") {
      this.run("UPDATE bw38_hooks SET deleted_at=?,updated_at=? WHERE id=? AND user_key=?", now(), now(), hid, userKey);
      return cur;
    }
    if (action === "enable" || action === "disable" || action === "toggle") {
      const on = action === "enable" ? 1 : action === "disable" ? 0 : cur.enabled ? 0 : 1;
      this.run("UPDATE bw38_hooks SET enabled=?,updated_at=? WHERE id=? AND user_key=?", on, now(), hid, userKey);
      return this.listHooks(userKey).find((h) => h.id === hid) ?? null;
    }
    throw new ToolError("bad-args", `unknown hook action ${action}`);
  }

  state(userKey: string) {
    return {
      reminders: this.listReminders(userKey),
      notes: this.listNotes(userKey),
      todos: this.listTodos(userKey),
      collections: this.listCollections(userKey),
      docs: this.listDocs(userKey),
      prefs: this.getPrefs(userKey),
      hooks: this.listHooks(userKey), /* loopcont38 */
      kbTrash: this.kbTrash48(userKey), /* loopcont48 */
    };
  }
}

/* ---------------- chunking / tokenizing ---------------- */
export interface KbChunk { text: string; headingPath: string; page: number | null; start: number; end: number }

/* loopcont47 P1-3: truncation is reported, long lines split into
   multiple chunks instead of losing their middle. */
export function chunkText47(text: string):
  { chunks: KbChunk[]; truncated: boolean; chunksDropped: number } {
  const all = chunkTextInner47(text);
  return { chunks: all.slice(0, 2000), truncated: all.length > 2000,
    chunksDropped: Math.max(0, all.length - 2000) };
}
export function chunkText37(text: string): KbChunk[] {
  return chunkText47(text).chunks;
}
function chunkTextInner47(text: string): KbChunk[] {
  const chunks: KbChunk[] = [];
  const lines = text.split("\n");
  const headings: string[] = [];
  let page: number | null = null;
  let offset = 0;
  let buf = "";
  let bufStart = 0;
  let inFence78 = false; /* loop78: "# comment" inside ``` is code, not a heading */
  let overlapOnly78 = false; /* loop78: EOF flush of pure overlap duplicated the tail chunk */
  const flush = (end: number) => {
    if (overlapOnly78) { buf = ""; overlapOnly78 = false; return; } /* loop78 */
    const body = buf.trim();
    if (body) {
      /* loopcont47: a >4000-char single line splits, never truncates. */
      for (let at = 0; at < body.length; at += 4000) {
        chunks.push({
          text: body.slice(at, at + 4000),
          headingPath: headings.filter(Boolean).join(" / "),
          page, start: bufStart + at, end: Math.min(end, bufStart + at + 4000),
        });
      }
    }
    buf = "";
    overlapOnly78 = false;
  };
  for (const line of lines) {
    const lineStart = offset;
    offset += line.length + 1;
    if (line.includes("\f")) { page = (page ?? 1) + 1; }
    const pageMark = /^\s*(?:\[page\s+(\d+)\]|---\s*page\s+(\d+)\s*---)\s*$/i.exec(line);
    if (pageMark) { flush(lineStart); page = Number(pageMark[1] ?? pageMark[2]); bufStart = offset; continue; }
    if (/^\s*(```|~~~)/.test(line)) inFence78 = !inFence78;
    const h = inFence78 ? null : /^(#{1,6})\s+(.+)$/.exec(line.trim());
    if (h) {
      flush(lineStart);
      const level = h[1]!.length;
      headings.length = level - 1;
      headings[level - 1] = clean(h[2], 120);
      bufStart = lineStart;
      buf = `${line}\n`;
      continue;
    }
    if (!buf) bufStart = lineStart;
    buf += `${line}\n`;
    overlapOnly78 = false;
    if (buf.length >= 900) {
      const end = offset;
      const body = buf;
      flush(end);
      // 120-char overlap keeps a fact split across chunks findable.
      buf = body.slice(-120);
      bufStart = Math.max(0, end - 120);
      overlapOnly78 = true;
    }
  }
  if (!overlapOnly78) flush(text.length); /* loop78 */
  return chunks;
}

/* loopcont45: EN stopwords diluted same-language coverage and
   inflated term counts (REPORT45-code). Tiny explicit list; CJK
   bigrams untouched. */
const STOP45 = new Set([
  "how", "what", "when", "where", "which", "who", "why",
  "should", "would", "could", "can", "does", "did", "is", "are",
  "was", "were", "be", "been", "the", "of", "to",
  "in", "on", "for", "from", "with", "and", "or", "it", "its",
  "this", "that", "these", "those", "you", "we", "they",
]);
export function tokenize37(q: string): string[] {
  /* loop78: full-width ＡＢＣ１２３ never matched ABC123, café split
     into caf, and single-letter codes (C, R) vanished. NFKC-fold,
     keep accented Latin, keep 1-char terms that are not stopwords. */
  const lower = q.normalize("NFKC").toLowerCase();
  const terms = new Set<string>();
  for (const w of lower.match(/[a-z0-9\u00c0-\u024f][a-z0-9\u00c0-\u024f_-]*/g) ?? []) {
    if (!STOP45.has(w) && w !== "a" && w !== "an" && w !== "i") terms.add(w);
  }
  const cjk = lower.replace(/[^\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, "");
  for (let i = 0; i + 1 < cjk.length; i++) terms.add(cjk.slice(i, i + 2));
  if (cjk.length === 1) terms.add(cjk);
  if (!terms.size && lower.trim()) terms.add(lower.trim());
  return [...terms].slice(0, 24);
}

/* ---------------- device intent ---------------- */
export const DEVICE_KINDS = [
  "set_alarm", "add_calendar", "clipboard_write", "clipboard_read",
  "share_text", "dial", "sms", "maps", "location", "notify",
] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

export function normalizeDevicePayload(kind: string, raw: unknown): Record<string, unknown> {
  const p = (raw && typeof raw === "object" && !Array.isArray(raw)) ? raw as Record<string, unknown> : {};
  const str = (k: string, n: number) => clean(p[k], n);
  /* loop78: full-width digits were stripped to nothing, "+" alone
     passed as a number. NFKC-fold, require 3+ digits. */
  const phone78 = (v: unknown): string => {
    const raw = typeof v === "number" ? String(v) : typeof v === "string" ? v.normalize("NFKC") : "";
    const number = raw.replace(/[^\d+*#]/g, "").replace(/(?!^)\+/g, "");
    return (number.match(/\d/g) ?? []).length >= 3 ? number : "";
  };
  const numField = (k: string) => (typeof p[k] === "number" && Number.isFinite(p[k]) ? p[k] as number : undefined);
  switch (kind) {
    case "set_alarm": {
      /* loop78: 7.9 silently became 07:00 on the confirm card's
         payload; numeric strings from models are accepted. */
      const num78 = (k: string) => {
        const v = p[k];
        if (typeof v === "string" && /^\d{1,2}$/.test(v.trim())) return Number(v.trim());
        return numField(k);
      };
      const hour = num78("hour"), minute = num78("minute");
      if (hour === undefined || minute === undefined
        || !Number.isInteger(hour) || !Number.isInteger(minute)
        || hour < 0 || hour > 23 || minute < 0 || minute > 59)
        throw new ToolError("bad-args", "set_alarm needs whole-number hour 0-23 and minute 0-59");
      return { hour, minute, label: str("label", 100) };
    }
    case "add_calendar": {
      const title = str("title", 200);
      /* loop78: end-before-begin and epoch-seconds landed verbatim
         (a 1970 event); seconds normalise like parseDue, order and
         range refuse loudly. */
      const epoch78 = (v: number | undefined) => v === undefined ? undefined
        : mathTrunc(v < 1e11 && v > 0 ? v * 1000 : v);
      const begin = epoch78(numField("beginAt")), end = epoch78(numField("endAt"));
      if (!visible78(title) || begin === undefined) throw new ToolError("bad-args", "add_calendar needs a visible title and beginAt (epoch ms)");
      if (begin < DUE_MIN40 || begin > DUE_MAX40)
        throw new ToolError("bad-args", "add_calendar beginAt is out of range (must be between 2000 and 2100)");
      const endAt78 = end ?? begin + 3600_000;
      if (endAt78 <= begin)
        throw new ToolError("bad-args", "add_calendar endAt must be after beginAt");
      return { title, beginAt: begin, endAt: endAt78, description: str("description", 1000), location: str("location", 200) };
    }
    case "clipboard_write": {
      /* loop78: silent truncation made the pasted text differ from
         what the confirm card promised. */
      if (typeof p.text === "string" && p.text.trim().length > 4000)
        throw new ToolError("bad-args", `clipboard_write text is too long (${p.text.trim().length} > 4000 chars); shorten it — nothing was truncated`);
      const text = cleanBody(p.text, 4000);
      if (!text) throw new ToolError("bad-args", "clipboard_write needs text");
      return { text };
    }
    case "clipboard_read": return {};
    case "share_text": {
      if (typeof p.text === "string" && p.text.trim().length > 4000)
        throw new ToolError("bad-args", `share_text text is too long (${p.text.trim().length} > 4000 chars); shorten it — nothing was truncated`); /* loop78 */
      const text = cleanBody(p.text, 4000);
      if (!text) throw new ToolError("bad-args", "share_text needs text");
      return { text, title: str("title", 200) };
    }
    case "dial": {
      const number = phone78(p.number);
      if (!number) throw new ToolError("bad-args", "dial needs a phone number (at least 3 digits)");
      return { number };
    }
    case "sms": {
      const number = phone78(p.number);
      if (!number) throw new ToolError("bad-args", "sms needs a phone number (at least 3 digits)");
      if (typeof p.body === "string" && p.body.trim().length > 1000)
        throw new ToolError("bad-args", `sms body is too long (${p.body.trim().length} > 1000 chars); shorten it — nothing was truncated`); /* loop78 */
      return { number, body: cleanBody(p.body, 1000) };
    }
    case "maps": {
      const query = str("query", 300);
      const lat = numField("lat"), lng = numField("lng");
      if (lat !== undefined && (lat < -90 || lat > 90))
        throw new ToolError("bad-args", "maps lat must be between -90 and 90"); /* loop78 */
      if (lng !== undefined && (lng < -180 || lng > 180))
        throw new ToolError("bad-args", "maps lng must be between -180 and 180");
      if (!query && (lat === undefined || lng === undefined))
        throw new ToolError("bad-args", "maps needs query or lat/lng");
      return { query, ...(lat !== undefined ? { lat } : {}), ...(lng !== undefined ? { lng } : {}) };
    }
    case "location": return {};
    case "notify": {
      const title = str("title", 120);
      if (!visible78(title)) throw new ToolError("bad-args", "notify needs a visible title"); /* loop78 */
      return { title, body: str("body", 400) };
    }
    default:
      throw new ToolError("bad-args", `unknown device kind ${kind}; use one of ${DEVICE_KINDS.join(", ")}`);
  }
}

/* loopcont39: naive local times are read in args.timeZone (IANA) or
   the Asia/Shanghai default — never a reason to stall asking. */
export function tzOffsetMinutes39(timeZone: string, at: Date): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(at);
    const get = (k: string) => Number(parts.find((p) => p.type === k)?.value ?? 0);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    return Math.round((asUtc - Math.floor(at.getTime() / 1000) * 1000) / 60_000);
  } catch { return 480; }
}
/* loopcont41: one due-time parser for every face (reminder tool,
   reminder_update, todo tool, HTTP reminders/todos). Before this,
   only reminder_create was timezone-aware: naive ISO on the HTTP /
   todo faces went through Date.parse = UTC (8h late for +08 users)
   and impossible dates (2026-02-30) silently rolled into March.
   Naive/date-only = wall time in timeZone (default Asia/Shanghai,
   same as reminder_create); offset/Z honoured; epoch seconds
   normalised; calendar components validated by round-trip. */
export function parseDueTz41(value: unknown, timeZone?: unknown): { dueAt: number; timeZone: string; ambiguous?: "first"; resolvedOffsetMin?: number } {
  const tz = timeZoneOrDefault307(timeZone);
  try { new Intl.DateTimeFormat("en", { timeZone: tz }); }
  catch { throw new ToolError("bad-args", `unknown timeZone "${tz}"; pass an IANA zone like Asia/Shanghai`); }
  if (isFiniteNumber(value)) /* D176 */
    return { dueAt: mathTrunc(value < 1e11 && value > 0 ? value * 1000 : value), timeZone: tz };
  if (typeof value === "string" && value.trim()) {
    const raw = value.trim().normalize("NFKC");
    /* loop78: model-plausible shapes refused wholesale — slash
       dates, single-digit components, +08 offsets, microsecond
       fractions, epoch strings. All parse now; calendar validity
       still round-trips below. */
    if (/^\d{10}$/.test(raw) || /^\d{13}$/.test(raw))
      return { dueAt: raw.length === 10 ? Number(raw) * 1000 : Number(raw), timeZone: tz };
    const m = /^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?)?$/.exec(raw);
    if (m) {
      const [y, mo, d, hh, mi, ss] = [+m[1]!, +m[2]!, +m[3]!, +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)];
      const ms = +(m[7] ?? "0").slice(0, 3).padEnd(3, "0"); /* loop78 microseconds truncate */
      const guess = Date.UTC(y, mo - 1, d, hh, mi, ss, ms);
      const back = new Date(guess);
      if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d
        || back.getUTCHours() !== hh || back.getUTCMinutes() !== mi || back.getUTCSeconds() !== ss)
        throw new ToolError("bad-args", `dueAt "${raw}" is not a real calendar date/time; give a valid ISO 8601 time`);
      const off = m[8];
      if (off) {
        if (off === "Z") return { dueAt: guess, timeZone: tz };
        const sign = off.startsWith("-") ? -1 : 1;
        const digits = off.slice(1).replace(":", "").padEnd(4, "0"); /* loop78 +08 */
        const offMin = sign * (+digits.slice(0, 2) * 60 + +digits.slice(2, 4));
        if (Math.abs(offMin) > 14 * 60)
          throw new ToolError("bad-args", `dueAt "${raw}" has an impossible UTC offset`);
        return { dueAt: guess - offMin * 60_000, timeZone: tz };
      }
      /* loopcont43: resolve by candidate offsets. A fall-back wall
         time occurs twice; the old single-offset guess picked the
         first occurrence in the north and the second in the south.
         Now: every offset in effect around the guess yields a
         candidate, candidates whose wall clock round-trips are
         real, and the EARLIEST (first occurrence) always wins,
         echoed as ambiguous:"first" + resolvedOffsetMin. No
         round-tripping candidate = DST gap, refused as before. */
      const wallOf43 = (ms: number) => {
        const parts = new Intl.DateTimeFormat("en-US", {
          timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
          hour: "2-digit", minute: "2-digit", second: "2-digit",
        }).formatToParts(new Date(ms));
        const get = (k: string) => Number(parts.find((x) => x.type === k)?.value ?? -1);
        return [get("year"), get("month"), get("day"), get("hour"), get("minute"), get("second")];
      };
      const offs43 = uniqueValues([-36, -12, 0, 12, 36].map((h) =>
        tzOffsetMinutes39(tz, new Date(guess + h * 3600_000))));
      const cands43 = uniqueValues(offs43.map((o) => guess - o * 60_000))
        .filter((ms) => { const w = wallOf43(ms);
          return w[0] === y && w[1] === mo && w[2] === d && w[3] === hh && w[4] === mi && w[5] === ss; })
        .sort((a, b) => a - b);
      if (!cands43.length)
        throw new ToolError("bad-args", `dueAt "${raw}" does not exist in ${tz} (daylight-saving gap); pick another time`);
      const dueAt = cands43[0]!;
      return { dueAt, timeZone: tz, resolvedOffsetMin: Math.round((guess - dueAt) / 60_000),
        ...(cands43.length > 1 ? { ambiguous: "first" as const } : {}) };
    }
  }
  throw new ToolError("bad-args",
    "dueAt must be epoch ms/seconds or ISO 8601 (naive local time + timeZone, or with offset like +08:00)");
}
export function parseDue41(value: unknown, timeZone?: unknown): number {
  return parseDueTz41(value, timeZone).dueAt;
}
export function parseDue39(args: Record<string, unknown>): { dueAt: number; timeZone: string } {
  /* loopcont39b: a past/zero due time fired instantly in product
     rerun — refuse loudly so the model retries with a real future
     time instead of silently creating an already-fired reminder.
     Epoch seconds are normalised to ms. */
  const guardFuture = (dueAt: number, timeZone: string, rawEcho43 = "") => {
    if (!Number.isFinite(dueAt) || dueAt > DUE_MAX40 || dueAt < DUE_MIN40)
      throw new ToolError("bad-args", "dueAt is out of range (must be a real future time before 2100); retry with dueAt as naive ISO local time + timeZone");
    if (dueAt <= now() - 60_000)
      throw new ToolError("bad-args", `dueAt ${rawEcho43 ? `"${rawEcho43}" (${timeZone}) = ` : ""}${isoFromMs(dueAt)} is in the past; retry with dueAt as naive ISO local time + timeZone (e.g. dueAt="2026-12-23T09:00", timeZone="Asia/Shanghai"); do NOT substitute inMinutes for a clock time`);
    return { dueAt, timeZone };
  };
  const inMin78 = typeof args.inMinutes === "string" && /^\d+(\.\d+)?$/.test(args.inMinutes.trim())
    ? Number(args.inMinutes.trim()) : args.inMinutes; /* loop78 numeric string */
  if (isFiniteNumber(inMin78)) { /* D176 */
    if (inMin78 <= 0 || inMin78 > 10 * 365 * 24 * 60)
      throw new ToolError("bad-args", "inMinutes must be > 0 and within 10 years; for a clock time pass dueAt ISO with timeZone");
    return guardFuture(now() + inMin78 * 60_000, String(args.timeZone || DEFAULT_TIME_ZONE307));
  }
  if (args.dueAt !== undefined && args.dueAt !== null && args.dueAt !== "") {
    const parsed = parseDueTz41(args.dueAt, args.timeZone); /* loopcont41 shared parser */
    return guardFuture(parsed.dueAt, parsed.timeZone, String(args.dueAt));
  }
  throw new ToolError("bad-args", "needs dueAt (ISO 8601, e.g. 2026-12-23T09:00 with timeZone, or with offset +08:00) or inMinutes");
}
function parseDue(args: Record<string, unknown>): number { return parseDue39(args).dueAt; }
const iso = (ms: number) => isoFromMs(ms);


/* loopcont38: KB binary direct import — deterministic bounded extraction
   (docx/xlsx/pptx zip+XML, pdf stream text, odt content.xml, plain text).
   Same shapes as the upload extractor in protocol/server.ts; fake/corrupt
   files return "" and the caller refuses loudly instead of indexing junk. */

/* loopcont40: shared bounded zip reader + xlsx sheet selection.
   KB ingest keeps whole-workbook text; analyze_data picks ONE sheet
   (name or 1-based index) and names the rest instead of silently
   concatenating tables. Sheet order comes from workbook.xml+rels
   (fixes sheet10-before-sheet2 lexicographic order). */
export { zipEntries40 }; /* D32: body in runtime/zip-entries.ts */
const decodeEnt40 = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(\d+);/g, (_m, n) => stringFromCodePoint(Number(n)))
  .replace(/&amp;/g, "&");
export interface XlsxSheet40 { name: string; entry: string; hidden: boolean }
export function xlsxSheets40(entries: Map<string, Buffer>): XlsxSheet40[] {
  const get = (n: string) => entries.get(n)?.toString("utf8") || "";
  const relTarget = new Map<string, string>();
  for (const m of get("xl/_rels/workbook.xml.rels").matchAll(/<Relationship\b[^>]*>/g)) {
    const tag = m[0];
    const rid = /\bId="([^"]+)"/.exec(tag)?.[1];
    const target = /\bTarget="([^"]+)"/.exec(tag)?.[1];
    if (rid && target) relTarget.set(rid, target.replace(/^\/?xl\//, "").replace(/^\//, ""));
  }
  const sheets: XlsxSheet40[] = [];
  for (const m of get("xl/workbook.xml").matchAll(/<sheet\b([^>]*)\/?>/g)) {
    const attrs = m[1]!;
    const name = decodeEnt40(/\bname="([^"]*)"/.exec(attrs)?.[1] || "");
    const rid = /\br:id="([^"]*)"/.exec(attrs)?.[1] || "";
    const target = relTarget.get(rid);
    const entry = target ? `xl/${target}` : "";
    if (name && entry && entries.has(entry))
      sheets.push({ name, entry, hidden: /\bstate="(hidden|veryHidden)"/.test(attrs) });
  }
  if (sheets.length) return sheets;
  return [...entries.keys()]
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))
    .sort((a, b) => Number(/sheet(\d+)/.exec(a)![1]) - Number(/sheet(\d+)/.exec(b)![1]))
    .map((entry, i) => ({ name: `Sheet${i + 1}`, entry, hidden: false }));
}
export function xlsxSheetTsv40(entries: Map<string, Buffer>, entry: string): string {
  const get = (n: string) => entries.get(n)?.toString("utf8") || "";
  const xmlTexts = (xml: string, tag: string): string[] =>
    xmlTextsShared(xml, tag, decodeEnt40); /* D144 */
  const shared = get("xl/sharedStrings.xml").split(/<\/si>/).map((si) => xmlTexts(si, "t").join(""));
  interface Cell40 { ref: string; col: number; row: number; value: string; formula?: string }
  const cells: Cell40[] = [];
  const byRef = new Map<string, Cell40>();
  for (const rowXml of get(entry).split(/<\/row>/)) {
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g;
    let cm: RegExpExecArray | null;
    while ((cm = cellRe.exec(rowXml))) {
      const attrs = cm[1] ?? cm[3] ?? "";
      const inner = cm[2] ?? "";
      const refM = /\br="([A-Z]+)(\d+)"/.exec(attrs);
      if (!refM) continue;
      let col = 0;
      for (const ch of refM[1]!) col = col * 26 + (ch.charCodeAt(0) - 64);
      const inline = xmlTexts(inner, "t").join("");
      const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1] || "";
      const formula = (inner.match(/<f(?:\s[^>]*)?>([\s\S]*?)<\/f>/) || [])[1];
      /* loopcont40: formula cells read their cached <v>; with no
         cache the whitelisted evaluator computes it — never blank. */
      let value = inline || (/\bt="s"/.test(attrs) ? (shared[Number(v)] || "") : decodeEnt40(v));
      const cell: Cell40 = { ref: `${refM[1]}${refM[2]}`, col, row: Number(refM[2]), value,
        ...(formula ? { formula: decodeEnt40(formula) } : {}) };
      cells.push(cell);
      byRef.set(cell.ref, cell);
    }
  }
  const numericOf = (ref: string, depth: number): number | null => {
    const cell = byRef.get(ref.toUpperCase());
    if (!cell || depth > 8) return null;
    if (cell.value !== "" && Number.isFinite(Number(cell.value))) return Number(cell.value);
    if (cell.formula) return evalFormula40(cell.formula, (r) => numericOf(r, depth + 1));
    return null;
  };
  for (const cell of cells) {
    if (cell.formula && cell.value === "") {
      const computed = evalFormula40(cell.formula, (r) => numericOf(r, 0));
      if (computed !== null && Number.isFinite(computed)) cell.value = String(computed);
    }
  }
  const rows = new Map<number, string[]>();
  for (const cell of cells) {
    let row = rows.get(cell.row);
    if (!row) { row = []; rows.set(cell.row, row); }
    while (row.length < cell.col - 1) row.push("");
    row[cell.col - 1] = cell.value;
  }
  return [...rows.keys()].sort((a, b) => a - b)
    .map((r) => rows.get(r)!.join("\t")).join("\n").trim();
}
export function extractXlsxSheet40(bytes: Buffer, selector?: string | number):
  { text: string; sheetName: string; sheets: string[]; note: string | null } {
  const entries = zipEntries40(bytes);
  if (!entries) throw new ToolError("unsupported-format", "could not read that xlsx (corrupt or empty)");
  const sheets = xlsxSheets40(entries);
  if (!sheets.length) throw new ToolError("unsupported-format", "that xlsx has no sheets");
  const names = sheets.map((s) => s.name + (s.hidden ? " (hidden)" : ""));
  let picked: XlsxSheet40 | undefined;
  let note: string | null = null;
  if (selector === undefined || selector === "") {
    picked = sheets[0];
    if (sheets.length > 1)
      note = `Workbook has ${sheets.length} sheets (${names.join(", ")}); analysed "${sheets[0]!.name}" only. Pass sheet to choose another.`;
  } else if (typeof selector === "number" || /^\d+$/.test(String(selector))) {
    picked = sheets[Number(selector) - 1];
  } else {
    picked = sheets.find((s) => s.name === String(selector))
      ?? sheets.find((s) => s.name.toLowerCase() === String(selector).toLowerCase());
  }
  if (!picked)
    throw new ToolError("bad-args", `no sheet "${selector}". Available sheets: ${names.join(", ")}`);
  return { text: xlsxSheetTsv40(entries, picked.entry), sheetName: picked.name, sheets: names, note };
}

/* loopcont42: Buffer.from(x, "base64") silently ignores invalid
   characters, so "!!!not-b64!!!" decoded to 5 garbage bytes and was
   indexed as a document. Strict-decode instead: standard or URL-safe
   alphabet, padding only at the end, canonical re-encode must match;
   anything else returns null and the caller refuses loudly. */
export function decodeBase64Strict42(input: string): Buffer | null {
  const compact = input.replace(/\s+/g, "");
  if (!compact || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(compact)) return null;
  const body = compact.replace(/=+$/, "");
  if (body.length % 4 === 1) return null;
  const norm = body.replace(/-/g, "+").replace(/_/g, "/");
  const padded = norm + "=".repeat((4 - (norm.length % 4)) % 4);
  const bytes = Buffer.from(padded, "base64");
  if (!bytes.length || bytes.toString("base64") !== padded) return null;
  return bytes;
}

export function extractKbFile38(filename: string, bytes: Buffer): string {
  const ext = (filename.split(".").pop() || "").toLowerCase();
  const decodeEnt = (t: string) => t.replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n) => stringFromCodePoint(Number(n)))
    .replace(/&amp;/g, "&");
  const xmlTexts = (xml: string, tag: string): string[] =>
    xmlTextsShared(xml, tag, decodeEnt); /* D144 */
  try {
    if (["txt", "md", "markdown", "csv", "json", "log"].includes(ext)) {
      return bytes.toString("utf8").replace(/\0/g, "").trim();
    }
    if (ext === "pdf") {
      const raw = bytes.toString("latin1");
      if (!raw.startsWith("%PDF")) return "";
      const parts: string[] = [];
      const streamRe = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
      let sm: RegExpExecArray | null; let streams = 0;
      while ((sm = streamRe.exec(raw)) && streams < 200) {
        streams += 1;
        let content = sm[1]!;
        try { content = inflateRawSync(Buffer.from(content, "latin1")).toString("latin1"); } catch { /* plain */ }
        const litRe = /\((?:\\.|[^\\()])*\)\s*(?:Tj|'|")|\[(?:[^\]])*\]\s*TJ/g;
        let lm: RegExpExecArray | null;
        while ((lm = litRe.exec(content))) {
          for (const st of lm[0].match(/\((?:\\.|[^\\()])*\)/g) || []) {
            parts.push(st.slice(1, -1).replace(/\\([nrtbf()\\])/g, (_m, c) =>
              pdfLiteralEscapeChar(c) /* D166 */));
          }
          parts.push(" ");
        }
        if (parts.join("").length > 2_000_000) break;
      }
      return parts.join("").replace(/[ \t]+\n/g, "\n").trim();
    }
    /* loop61: epub rides the epub_ops parser (spine order, chapter
       titles as anchors); DRM/corrupt throws -> "" -> loud refusal. */
    if (ext === "epub") {
      const parsed61 = parseEpub61(bytes);
      return parsed61._texts.map((t: string, i: number) =>
        `# ${parsed61.chapters[i]?.title || `Chapter ${i + 1}`}\n${t}`).join("\n\n").trim();
    }
    const entries = zipEntries40(bytes);
    if (!entries) return "";
    const get = (n: string): string => entries.get(n)?.toString("utf8") || "";
    if (ext === "docx") {
      const xml = get("word/document.xml");
      if (!xml) return "";
      return xml.split(/<\/w:p>/).map((pp) => xmlTexts(pp, "w:t").join("")).join("\n").trim();
    }
    if (ext === "pptx") {
      const slides = [...entries.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k)).sort();
      return slides.map((k, i) => `[page ${i + 1}] ` + xmlTexts(get(k), "a:t").join(" ")).join("\n").trim();
    }
    if (ext === "xlsx") {
      /* loopcont40: workbook order + formula cache/eval; KB keeps
         every sheet (full text), analyze picks one via sheet arg. */
      const sheets = xlsxSheets40(entries);
      return sheets.map((sh) => xlsxSheetTsv40(entries, sh.entry)).filter(Boolean).join("\n").trim();
    }
    const content = get("content.xml");
    if (!content) return "";
    return decodeEnt(content.replace(/<\/text:(p|h)>/g, "\n").replace(/<[^>]+>/g, " "))
      .replace(/[ \t]+/g, " ").trim();
  } catch { return ""; }
}

/* loopcont44: one update/snooze due parser for tool + HTTP faces.
   - timeZone only overrides the stored zone when explicitly given
     (a UI edit sending epoch ms used to overwrite a New York
     repeat zone with the Asia/Shanghai default);
   - a naive wall time parses in the reminder's stored zone;
   - past times echo the original wall clock + zone, not just UTC;
   - ambiguous (DST fall-back) resolution is returned for echo on
     update/snooze, same as create. */
export function parseReminderUpdateDue44(
  rawDue: unknown, rawTz: unknown, cur: ReminderRow | null,
): { dueAt: number; timeZone?: string; ambiguous?: "first"; resolvedOffsetMin?: number } {
  const explicitTz44 = typeof rawTz === "string" && rawTz.trim() ? rawTz.trim() : undefined;
  const parsed = parseDueTz41(rawDue, explicitTz44 ?? cur?.timeZone);
  if (parsed.dueAt <= now() - 60_000)
    throw new ToolError("bad-args",
      `dueAt "${String(rawDue)}" (${parsed.timeZone}) = ${isoFromMs(parsed.dueAt)} is in the past; give a future time`);
  return { dueAt: parsed.dueAt,
    ...(explicitTz44 ? { timeZone: parsed.timeZone } : {}),
    ...(parsed.ambiguous ? { ambiguous: parsed.ambiguous, resolvedOffsetMin: parsed.resolvedOffsetMin } : {}) };
}

/* loop95: reminder/note/todo tool face — the store was hardened
   (loop78 etc.) but the model-facing executors were not. Schema
   rejected shapes the executor/store already support (inMinutes,
   epoch dueAt, repeat "Daily", tags array, action "DONE"); every
   alias (name/when/content/q/due/op/reminderId…) was refused;
   unknown fields were silently IGNORED by the executor (priority,
   pinned, limit, todo due) giving wrong results; reminder_list
   status open/all/Pending answered a false "No reminders.";
   note_search q/array/numeric listed recent notes unfiltered;
   note_update {content} reported success changing nothing;
   todo dueAt:null could not clear a due date the store supports;
   list renders ran 10-13k chars with no cap or truncation note;
   bidi/control titles were stored and rendered verbatim.
   Aliases fold, conflicts and unknown fields refuse by name,
   nothing is written on a refusal. */
const strip95 = (v: string): string => stripInvisibleText(v) /* D135 */
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
const echo95 = (v: string): string => {
  const t = collapseWhitespace(strip95(v)) /* D192 */.trim();
  return t.length > 80 ? t.slice(0, 79) + "…" : t;
};
function text95(v: unknown, what: string): string | undefined {
  if (v === undefined) return undefined;
  if (isFiniteNumber(v)) return String(v); /* D176 */
  if (typeof v === "string") return strip95(v);
  return bad95(`${what} must be a string`);
}
function num95(v: unknown, what: string): number | undefined {
  if (v === undefined) return undefined;
  if (isFiniteNumber(v)) return v; /* D176 */
  if (typeof v === "string" && /^[+-]?\d+(\.\d+)?$/.test(v.normalize("NFKC").trim()))
    return Number(v.normalize("NFKC").trim());
  return bad95(`${what} must be a number`);
}
function limit95(v: unknown, max: number): number | undefined {
  const n = num95(v, "limit");
  if (n === undefined) return undefined;
  if (!Number.isInteger(n) || n < 1 || n > max)
    bad95(`limit must be a whole number between 1 and ${max}`);
  return n;
}
const bool95 = (v: unknown, what: string): boolean | undefined =>
  toolBoolArg(v, what); /* D79 */
const fold95 = (v: string): string => v.normalize("NFKC").trim().toLowerCase().replace(/[\s_-]+/g, " ");
function repeat95(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  const t = fold95(text95(v, "repeat") ?? "");
  const map: Record<string, string> = {
    none: "none", never: "none", once: "none", "不重复": "none", "无": "none",
    daily: "daily", day: "daily", "every day": "daily", "每天": "daily", "每日": "daily",
    weekly: "weekly", week: "weekly", "every week": "weekly", "每周": "weekly",
    monthly: "monthly", month: "monthly", "every month": "monthly", "每月": "monthly",
    yearly: "yearly", year: "yearly", annual: "yearly", annually: "yearly",
    "every year": "yearly", "每年": "yearly",
  };
  return map[t] ?? bad95(`repeat "${echo95(t)}" is not understood; use none, daily, weekly, monthly or yearly`);
}
function action95(v: unknown, map: Record<string, string>, what: string): string | undefined {
  if (v === undefined) return undefined;
  const t = fold95(text95(v, "action") ?? "");
  return map[t] ?? bad95(`unknown ${what} action "${echo95(t)}" — allowed: ${uniqueValues(objectValues(map)).join(", ")}`);
}
/** Id copied out of list text ("id rem_…", "[rem_…]") resolves. */
function id95(v: unknown, prefix: string, what: string): string {
  const t = (text95(v, what) ?? "").trim();
  const tokens = uniqueValues(t.match(new RegExp(`${prefix}_[A-Za-z0-9_-]+`, "g")) ?? []);
  if (tokens.length > 1) bad95(`${what} carries ${tokens.length} different ids; send one`);
  return tokens.length === 1 ? tokens[0]! : t;
}
/** List render cap: line-boundary, truncation always announced. */
function capList95(entries: string[], total: number, hint: string): string {
  const whole = entries.join("\n");
  if (whole.length <= 6000) return whole;
  let shown = 0, out = "";
  for (const e of entries) {
    const footer = `\n… ${total - shown - 1} more not shown (${hint})`;
    if (out.length + (out ? 1 : 0) + e.length + footer.length > 6000) break;
    out += (out ? "\n" : "") + e; shown++;
  }
  return out + `\n… ${total - shown} more not shown (${hint})`;
}
const prop95 = (description: string): JsonSchema => ({ description });
/* loop102: kb_* parameter surface (ingest/search/list/delete).
   Baseline probe (loop101 dist, in-memory store, zero network):
   every alias (collectionName/content/name/q/limit/op…) was refused
   by executor and schema alike; unknown fields were silently
   IGNORED giving wrong results (search filter/minScore, ingest
   tags/overwrite, list collection/limit, delete confirm/force);
   search collection:123 silently searched ALL collections; ingest
   source:{…} was silently dropped; url+text silently took text and
   never fetched; contentBase64 without filename failed with a
   generic extract error and filename without bytes said only
   "needs text"; kb_delete docId+collection silently took docId,
   docId+action=disable DELETED the document (action ignored on
   the doc branch), undocumented action=toggle flipped the
   collection, DISABLE was refused; a bidi title was stored and
   rendered verbatim. Aliases fold, copy-shapes fold, unknown/
   conflicting/out-of-range refuse by name BEFORE any store write
   or fetch (zero mutation on refusal), caps refuse instead of
   truncating, exactly one ingest content source, doc/collection
   targets never both. Ordinary canonical calls return identical
   text/details. Reuses the loop95 helpers in this file (alias95/
   text95/num95/bool95/action95/id95/strip95), no new dependency. */
function unknown102(
  tool: string, args: Record<string, unknown>, allowed: string[],
  hints: Record<string, string> = {},
): void {
  const extra = toolUnknownExtra(args, allowed, { countNull: true });
  if (!extra.length) return;
  const hinted = extra.filter((k) => hints[k]).map((k) => `${k}: ${hints[k]}`);
  bad95(`${tool} unknown field(s) ${extra.join(", ")} — allowed: ${allowed.join(", ")}`
    + (hinted.length ? ` (${hinted.join("; ")})` : "") + "; nothing was changed");
}
const COL102 = ["collection", "collectionName", "collection_name", "collectionId", "kb", "knowledgeBase", "knowledge_base"];
function blank102(args: Record<string, unknown>, names: string[]): boolean {
  return names.some((n) => typeof args[n] === "string" && !(args[n] as string).trim());
}
/** Collection ref: name, kb_ id, or copy-shape "id kb_…" / "[kb_…]". */
function col102(v: unknown, tool: string): string | undefined {
  const t = text95(v, "collection")?.trim();
  if (t === undefined) return undefined;
  const tokens = uniqueValues(t.match(/kb_[A-Za-z0-9_-]+/g) ?? []);
  if (tokens.length > 1) bad95(`collection carries ${tokens.length} different kb_ ids; send one`);
  const ref = tokens.length === 1 && (t === tokens[0] || /id\s*[:=]?\s*$/.test(t.slice(0, t.indexOf(tokens[0]!)))
    || t === `[${tokens[0]}]` || t === `(${tokens[0]})`) ? tokens[0]! : t;
  if (!ref.startsWith("kb_") && [...ref].length > 80 && tool !== "kb_ingest")
    bad95(`collection name is too long (${[...ref].length} > 80 chars); shorten it or pass the kb_ id from kb_list — nothing was changed`);
  return ref;
}
function body102(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v === "string") return v;
  if (Array.isArray(v) && v.every((x) => typeof x === "string")) return v.join("\n\n");
  return bad95("kb_ingest text must be a string (or an array of paragraph strings)");
}
function query102(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) {
    if (!v.every((x) => typeof x === "string" || typeof x === "number"))
      bad95("kb_search query must be a string");
    return strip95(v.map(String).join(" "));
  }
  return text95(v, "query");
}
function url102(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") bad95("kb_ingest url must be a string");
  let t = (v as string).trim();
  const md = /^\[[^\]]*\]\(([^)\s]+)\)$/.exec(t);
  if (md) t = md[1]!;
  t = t.replace(/^<|>$/g, "").replace(/^["']|["']$/g, "").trim()
    .replace(/^(https?)：\/\//i, "$1://");
  if (t.length > 4096) bad95(`kb_ingest url is too long (${t.length} > 4096 chars); shorten it — nothing was indexed`);
  let u: URL;
  try { u = new URL(t); } catch { return bad95("kb_ingest url is not a valid URL; pass a public https page URL or omit url and pass text"); }
  if (u.protocol !== "https:" && u.protocol !== "http:")
    bad95(`kb_ingest url must be http(s), not ${u.protocol.replace(":", "")}; nothing was fetched`);
  if (u.username || u.password)
    bad95("kb_ingest url must not embed credentials; pass the plain page URL — nothing was fetched");
  return t;
}
function b64_102(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== "string") bad95("kb_ingest contentBase64 must be a base64 string");
  const t = (v as string).trim().replace(/^data:[^;,]*;base64,/i, "");
  if (t.length > 8_400_000)
    bad95(`kb_ingest contentBase64 is too large (${t.length} chars, max ~6MB decoded); split the file — nothing was indexed`);
  return t;
}
const KB_EXT102 = ["docx", "xlsx", "pptx", "pdf", "odt", "txt", "md", "markdown", "csv", "json", "log", "epub"];


/* ---------------- tools ---------------- */
export function registerPersonalTools(
  registry: ToolRegistry,
  deps: { store: PersonalStore; hub: InterruptHub },
): void {
  const { store, hub } = deps;
  const reg = (
    name: string, description: string,
    properties: Record<string, JsonSchema>, required: string[],
    executor: ToolExecutor, riskClass: "read" | "write" = "write",
  ) => registry.register({
    name, description,
    parameters: { type: "object", properties, ...(required.length ? { required } : {}) },
    source: "builtin", riskClass,
  }, executor);
  const userOf = (ctx: ToolCallContext) => personalUserKey(ctx.actor);

  reg("reminder_create",
    "Create a reminder for the user (\"remind me tomorrow at 9\" / 明天提醒我). It fires at dueAt into the in-app notification centre and Telegram (if bound); repeat daily/weekly/monthly optional. Give dueAt as ISO 8601 (naive local time + timeZone, or with offset). For any clock-time request (tomorrow 9am / 明天9点) you MUST use dueAt ISO — NEVER inMinutes; Even for relative requests (in 30 minutes) compute the ISO dueAt from the current-time fact. If the user gave a clock time without a zone, create directly in their/UI zone (default Asia/Shanghai) — never ask only about the zone. Confirm exact time + zone back. Aliases name/when/tz/repeats are accepted; unknown fields are refused by name.",
    {
      title: prop95("Reminder title (alias: name)"),
      name: prop95("Alias of title"), text: prop95("Alias of title"),
      dueAt: prop95("ISO 8601 local time or with offset, or epoch ms/seconds (aliases: due, when)"),
      due_at: prop95("Alias of dueAt"), due: prop95("Alias of dueAt"),
      when: prop95("Alias of dueAt"), at: prop95("Alias of dueAt"), time: prop95("Alias of dueAt"),
      inMinutes: prop95("Relative minutes from now; only when no clock time was given"),
      in_minutes: prop95("Alias of inMinutes"), minutes: prop95("Alias of inMinutes"),
      timeZone: prop95("IANA zone for naive dueAt; default Asia/Shanghai (alias: tz)"),
      timezone: prop95("Alias of timeZone"), tz: prop95("Alias of timeZone"), zone: prop95("Alias of timeZone"),
      note: prop95("Optional note (alias: description)"),
      description: prop95("Alias of note"), details: prop95("Alias of note"),
      repeat: prop95("none, daily, weekly, monthly or yearly (alias: repeats)"),
      repeats: prop95("Alias of repeat"), recurrence: prop95("Alias of repeat"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["title", "name", "text", "dueAt", "due_at", "due", "when", "at", "time",
        "inMinutes", "in_minutes", "minutes", "timeZone", "timezone", "tz", "zone",
        "note", "description", "details", "repeat", "repeats", "recurrence"]);
      const title = text95(alias95(args, ["title", "name", "text"], "title"), "title");
      const dueRaw = alias95(args, ["dueAt", "due_at", "due", "when", "at", "time"], "dueAt");
      const tz = text95(alias95(args, ["timeZone", "timezone", "tz", "zone"], "timeZone"), "timeZone");
      const note = text95(alias95(args, ["note", "description", "details"], "note"), "note");
      const repeat = repeat95(alias95(args, ["repeat", "repeats", "recurrence"], "repeat"));
      const inMin = num95(alias95(args, ["inMinutes", "in_minutes", "minutes"], "inMinutes"), "inMinutes");
      if (dueRaw !== undefined && inMin !== undefined)
        bad95("send either dueAt (clock time) or inMinutes (relative), not both");
      const due39 = parseDue39({ dueAt: dueRaw, timeZone: tz, inMinutes: inMin });
      const r = store.createReminder(userOf(ctx), {
        title: title ?? "", dueAt: due39.dueAt,
        note: note ?? "", repeat: repeat ?? "none",
        timeZone: due39.timeZone, /* loopcont43 repeat wall-clock */
      });
      return {
        text: `Reminder created: "${r.title}" at ${iso(r.dueAt)} (${due39.timeZone})${r.repeat !== "none" ? `, repeats ${r.repeat}` : ""} (id ${r.id}). Tell the user this exact time and zone.`,
        details: { reminder: r }, clientSummary: r.title,
      };
    });

  reg("reminder_list", "List the user's reminders (pending, fired, done, cancelled) with ids and due times. Optional status filter (open = pending, all = everything) and limit.",
    {
      status: prop95("pending, fired, done, cancelled, open or all (alias: state)"),
      state: prop95("Alias of status"), filter: prop95("Alias of status"),
      limit: prop95("Max rows to return, 1-200 (alias: max)"),
      max: prop95("Alias of limit"), count: prop95("Alias of limit"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["status", "state", "filter", "limit", "max", "count"]);
      const rawStatus = text95(alias95(args, ["status", "state", "filter"], "status"), "status");
      let status: string | undefined;
      if (rawStatus !== undefined) {
        const t = fold95(rawStatus);
        const map: Record<string, string | undefined> = {
          pending: "pending", open: "pending", active: "pending", upcoming: "pending",
          fired: "fired", done: "done", completed: "done", complete: "done", finished: "done",
          cancelled: "cancelled", canceled: "cancelled", cancel: "cancelled",
          all: undefined, any: undefined,
        };
        if (!(t in map)) bad95(`unknown reminder status "${echo95(t)}" — use pending, fired, done, cancelled or all`);
        status = map[t];
      }
      const limit = limit95(alias95(args, ["limit", "max", "count"], "limit"), 200);
      const all = store.listReminders(userOf(ctx), status);
      const list = limit !== undefined ? all.slice(0, limit) : all;
      return {
        text: list.length
          ? capList95(list.map((r) => `- [${r.status}] ${strip95(r.title)} · ${iso(r.dueAt)}${r.repeat !== "none" ? ` · ${r.repeat}` : ""} · id ${r.id}`),
              all.length, "use status/limit to narrow")
          : "No reminders.",
        details: { reminders: list },
      };
    }, "read");

  reg("reminder_update",
    "Complete, reopen (undo done/cancel), snooze, cancel, delete or edit (action=update with title/note/dueAt/repeat) a reminder by id (from reminder_list). Snooze takes snoozeMinutes or a new dueAt. Aliases op/complete/edit and reminderId are accepted; edit fields without an action mean update.",
    {
      id: prop95("Reminder id from reminder_list (alias: reminderId)"),
      reminderId: prop95("Alias of id"), reminder_id: prop95("Alias of id"), reminder: prop95("Alias of id"),
      action: prop95("done, reopen, snooze, cancel, delete, restore or update (alias: op)"),
      op: prop95("Alias of action"),
      done: prop95("true = complete, false = reopen (instead of action)"),
      title: prop95("New title for action=update (alias: name)"),
      name: prop95("Alias of title"), text: prop95("Alias of title"),
      note: prop95("New note for action=update (alias: description)"),
      description: prop95("Alias of note"), details: prop95("Alias of note"),
      repeat: prop95("none, daily, weekly, monthly or yearly (alias: repeats)"),
      repeats: prop95("Alias of repeat"), recurrence: prop95("Alias of repeat"),
      snoozeMinutes: prop95("Minutes to snooze (alias: minutes)"),
      minutes: prop95("Alias of snoozeMinutes"), snooze: prop95("Alias of snoozeMinutes"),
      delayMinutes: prop95("Alias of snoozeMinutes"),
      dueAt: prop95("ISO 8601; naive = wall time in timeZone (alias: due)"),
      due_at: prop95("Alias of dueAt"), due: prop95("Alias of dueAt"),
      when: prop95("Alias of dueAt"), at: prop95("Alias of dueAt"), time: prop95("Alias of dueAt"),
      timeZone: prop95("IANA zone for naive dueAt; default Asia/Shanghai (alias: tz)"),
      timezone: prop95("Alias of timeZone"), tz: prop95("Alias of timeZone"), zone: prop95("Alias of timeZone"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["id", "reminderId", "reminder_id", "reminder", "action", "op", "done",
        "title", "name", "text", "note", "description", "details", "repeat", "repeats", "recurrence",
        "snoozeMinutes", "minutes", "snooze", "delayMinutes",
        "dueAt", "due_at", "due", "when", "at", "time", "timeZone", "timezone", "tz", "zone"]);
      const rid = id95(alias95(args, ["id", "reminderId", "reminder_id", "reminder"], "id"), "rem", "id");
      let action = action95(alias95(args, ["action", "op"], "action"), {
        done: "done", complete: "done", completed: "done", finish: "done", finished: "done", "完成": "done",
        reopen: "reopen", undo: "reopen", revive: "reopen", undone: "reopen",
        snooze: "snooze", postpone: "snooze", delay: "snooze", "延后": "snooze",
        cancel: "cancel", cancelled: "cancel", canceled: "cancel", "取消": "cancel",
        delete: "delete", remove: "delete", trash: "delete", "删除": "delete",
        restore: "restore", undelete: "restore",
        update: "update", edit: "update", modify: "update", "修改": "update",
      }, "reminder");
      const doneB = bool95(alias95(args, ["done"], "done"), "done");
      const title = text95(alias95(args, ["title", "name", "text"], "title"), "title");
      const note = text95(alias95(args, ["note", "description", "details"], "note"), "note");
      const repeat = repeat95(alias95(args, ["repeat", "repeats", "recurrence"], "repeat"));
      const snoozeRaw = num95(alias95(args, ["snoozeMinutes", "minutes", "snooze", "delayMinutes"], "snoozeMinutes"), "snoozeMinutes");
      const dueRaw = alias95(args, ["dueAt", "due_at", "due", "when", "at", "time"], "dueAt");
      const tz = text95(alias95(args, ["timeZone", "timezone", "tz", "zone"], "timeZone"), "timeZone");
      const hasPatch = title !== undefined || note !== undefined || repeat !== undefined
        || dueRaw !== undefined || tz !== undefined;
      if (!action) {
        if (doneB !== undefined) action = doneB ? "done" : "reopen";
        else if (hasPatch) action = "update";
        else if (snoozeRaw !== undefined) action = "snooze";
        else bad95("reminder_update needs an action (done, reopen, snooze, cancel, delete, restore, update) or fields to edit");
      }
      if (doneB !== undefined && ((doneB && action !== "done") || (!doneB && action !== "reopen")))
        bad95(`done=${doneB} conflicts with action=${action}; send one`);
      if (snoozeRaw !== undefined && action !== "snooze")
        bad95(`snoozeMinutes only applies to action=snooze, not action=${action}; nothing was changed`);
      if (hasPatch && !["update", "snooze", "reopen"].includes(action!))
        bad95(`edit fields (title/note/repeat/dueAt/timeZone) do not apply to action=${action}; use action=update to edit — nothing was changed`);
      if ((title !== undefined || note !== undefined || repeat !== undefined) && action !== "update")
        bad95(`title/note/repeat only apply to action=update, not action=${action}; nothing was changed`);
      const curTool44 = store.getReminder(userOf(ctx), rid);
      const parsedTool43 = dueRaw !== undefined
        ? parseReminderUpdateDue44(dueRaw, tz, curTool44) : null;
      /* loopcont49 P2: timeZone-only update reaches the store. */
      if (tz !== undefined && !tz.trim())
        bad95("timeZone must be a non-empty IANA zone like Asia/Shanghai (omit it to keep the current zone)");
      const tzOnly49 = !parsedTool43 && tz !== undefined && tz.trim() ? tz.trim() : undefined;
      const r = store.reminderAction(userOf(ctx), rid, action!, {
        ...(snoozeRaw !== undefined ? { snoozeMinutes: snoozeRaw } : {}),
        ...(parsedTool43 ? { dueAt: parsedTool43.dueAt,
          ...(parsedTool43.timeZone ? { timeZone: parsedTool43.timeZone } : {}) } : {}),
        ...(tzOnly49 ? { timeZone: tzOnly49 } : {}),
        ...(title !== undefined ? { title } : {}),
        ...(note !== undefined ? { note } : {}),
        ...(repeat !== undefined ? { repeat } : {}),
      });
      if (!r) throw new ToolError("not-found", "reminder not found (check reminder_list for the id)");
      return { text: `Reminder "${strip95(r.title)}" is now ${r.status}, due ${iso(r.dueAt)}${r.timeZone ? ` (${r.timeZone})` : ""}${parsedTool43?.ambiguous ? ` — that wall time occurs twice (DST fall-back); the first occurrence was chosen (UTC offset ${parsedTool43.resolvedOffsetMin} min)` : ""} (id ${r.id}).`,
        details: { reminder: r,
          ...(parsedTool43?.ambiguous ? { ambiguous: parsedTool43.ambiguous, resolvedOffsetMin: parsedTool43.resolvedOffsetMin } : {}) } };
    });

  reg("note_create",
    "Save a memo/note for the user (\"记一下\" / \"note this down\"). Stored in their notes surface, searchable later with note_search. Not long-term memory — this is the user's own visible notebook. Aliases content/name and tags as an array are accepted; unknown fields are refused by name. Shortcut ledger form: when you deliberately simplify or skip part of a job, pass shortcut={what, why, revisit} INSTEAD of title/body/tags — what you skipped, why, and what would make you revisit it; it is recorded as a findable ledger note (search \"捷径登记\") and shown to the user. A shortcut that cuts validation, security, accessibility or data-safety must not be taken or recorded.",
    {
      title: prop95("Optional note title (alias: name)"), name: prop95("Alias of title"),
      body: prop95("Note body (alias: content)"),
      content: prop95("Alias of body"), text: prop95("Alias of body"),
      tags: prop95("Tags as a string or array of strings (alias: labels)"),
      tag: prop95("Alias of tags"), labels: prop95("Alias of tags"),
      shortcut: prop95("Shortcut ledger form {what, why, revisit} instead of title/body/tags: what was skipped, why, and the revisit trigger"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["title", "name", "body", "content", "text", "tags", "tag", "labels", "shortcut"]);
      /* loop331 捷径登记：shortcut 形与普通笔记形互斥——账目
         格式由框架生成，模型自由文本混入即明拒零落账，防
         「登记了」但查不回/缺回访触发的假账。校验在落账前。 */
      if (args.shortcut !== undefined) {
        const mixed331 = ["title", "name", "body", "content", "text", "tags", "tag", "labels"]
          .filter((k) => args[k] !== undefined);
        if (mixed331.length)
          bad95(`note_create shortcut form takes only shortcut={what, why, revisit}; ${mixed331.join(", ")} do(es) not apply — send the shortcut alone, nothing was saved`);
        const ledger331 = shortcutLedger331(args.shortcut);
        if (!ledger331.ok || !ledger331.entry) {
          const why331: Record<string, string> = {
            "not-object": "shortcut must be an object {what, why, revisit}",
            "guardrail-cut": "a shortcut that cuts validation, security, accessibility or data-safety is not a shortcut — do not take it, and it cannot be recorded as one",
            "missing-what": "shortcut.what is required: what exactly was skipped or simplified",
            "missing-why": "shortcut.why is required: why the shortcut was taken",
            "missing-revisit": "shortcut.revisit is required: what would make you revisit it (a trigger, not \"later\")",
            "secret-shape": "shortcut text looks like it contains a credential — never record secrets in a note; remove it and retry",
          };
          const reason331 = ledger331.reason;
          bad95("note_create " + (why331[reason331]
            ?? (reason331.startsWith("unknown-field:")
              ? `shortcut unknown field ${reason331.slice(14)} — allowed: what, why, revisit`
              : reason331.startsWith("too-long:")
                ? `shortcut.${reason331.slice(9)} is too long (max 200 chars); shorten it — ledger entries are refused, not truncated`
                : "shortcut is invalid"))
            + "; nothing was saved");
        }
        const e331 = ledger331.entry!;
        const n331 = store.createNote(userOf(ctx), {
          title: ledger331.title, body: ledger331.body, tags: ledger331.tags,
        });
        return {
          text: `Shortcut recorded in the user's notes (id ${n331.id}), findable later by searching "捷径登记": skipped "${strip95(e331.what)}" because ${strip95(e331.why)}; revisit when ${strip95(e331.revisit)}. Tell the user this shortcut was taken and recorded.`,
          details: {
            note: n331,
            shortcut331: { v: 1, what: e331.what, why: e331.why, revisit: e331.revisit, noteId: n331.id },
          },
          clientSummary: ledger331.title,
        };
      }
      const title = text95(alias95(args, ["title", "name"], "title"), "title");
      const body = text95(alias95(args, ["body", "content", "text"], "body"), "body");
      const tagsRaw = alias95(args, ["tags", "tag", "labels"], "tags");
      const tags = Array.isArray(tagsRaw)
        ? tagsRaw.map((x) => text95(x, "tags") ?? "").join(", ")
        : text95(tagsRaw, "tags");
      const n = store.createNote(userOf(ctx), {
        ...(title !== undefined ? { title } : {}),
        body: body ?? "", tags: tags ?? "",
      });
      return { text: `Note saved${n.title ? `: "${strip95(n.title)}"` : ""} (id ${n.id}).`, details: { note: n }, clientSummary: n.title || n.body.slice(0, 60) };
    });

  reg("note_search", "Search the user's notes by keyword; empty query lists recent notes. Optional limit (default 30).",
    {
      query: prop95("Keyword(s) to search (alias: q)"),
      q: prop95("Alias of query"), keyword: prop95("Alias of query"),
      keywords: prop95("Alias of query"), search: prop95("Alias of query"),
      limit: prop95("Max notes to return, 1-100 (alias: max)"),
      max: prop95("Alias of limit"), count: prop95("Alias of limit"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["query", "q", "keyword", "keywords", "search", "limit", "max", "count"]);
      const qRaw = alias95(args, ["query", "q", "keyword", "keywords", "search"], "query");
      const query = Array.isArray(qRaw)
        ? qRaw.map((x) => text95(x, "query") ?? "").join(" ")
        : text95(qRaw, "query");
      const limit = limit95(alias95(args, ["limit", "max", "count"], "limit"), 100) ?? 30;
      const all = store.listNotes(userOf(ctx), query);
      const list = all.slice(0, limit);
      return {
        text: list.length
          ? capList95(list.map((n) => {
              const flat = collapseWhitespace(strip95(n.body)) /* D192 */;
              const points = [...flat];
              const preview = points.length > 300 ? points.slice(0, 300).join("") + "…" : flat;
              return `- ${strip95(n.title) || "(untitled)"} · ${iso(n.updatedAt)} · id ${n.id}\n  ${preview}`;
            }), all.length, "narrow the query or raise limit")
          : "No matching notes.",
        details: { notes: list },
      };
    }, "read");

  reg("note_update", "Edit or delete (soft, restorable) a note by id. Aliases op/edit/content and noteId are accepted; edit fields without an action mean update.",
    {
      id: prop95("Note id from note_search (alias: noteId)"),
      noteId: prop95("Alias of id"), note_id: prop95("Alias of id"), note: prop95("Alias of id"),
      action: prop95("update, delete or restore (alias: op)"), op: prop95("Alias of action"),
      title: prop95("New title (alias: name)"), name: prop95("Alias of title"),
      body: prop95("New body (alias: content)"),
      content: prop95("Alias of body"), text: prop95("Alias of body"),
      tags: prop95("Tags as a string or array of strings (alias: labels)"),
      tag: prop95("Alias of tags"), labels: prop95("Alias of tags"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["id", "noteId", "note_id", "note", "action", "op", "title", "name",
        "body", "content", "text", "tags", "tag", "labels"]);
      const nid = id95(alias95(args, ["id", "noteId", "note_id", "note"], "id"), "note", "id");
      let action = action95(alias95(args, ["action", "op"], "action"), {
        update: "update", edit: "update", modify: "update", "修改": "update",
        delete: "delete", remove: "delete", trash: "delete", "删除": "delete",
        restore: "restore", undelete: "restore",
      }, "note");
      /* title/tags "" clears them (store semantics); alias95 omits "",
         so read the canonical keys directly for the clear shape. */
      const title = args.title === "" || args.name === "" ? ""
        : text95(alias95(args, ["title", "name"], "title"), "title");
      const body = text95(alias95(args, ["body", "content", "text"], "body"), "body");
      const tagsRaw = alias95(args, ["tags", "tag", "labels"], "tags");
      const tags = args.tags === "" ? ""
        : Array.isArray(tagsRaw) ? tagsRaw.map((x) => text95(x, "tags") ?? "").join(", ")
        : text95(tagsRaw, "tags");
      const hasPatch = title !== undefined || body !== undefined || tags !== undefined;
      if (!action) {
        if (hasPatch) action = "update";
        else bad95("note_update needs an action (update, delete, restore) or fields to edit");
      }
      if (hasPatch && action !== "update")
        bad95(`edit fields (title/body/tags) do not apply to action=${action}; use action=update to edit — nothing was changed`);
      const n = store.noteAction(userOf(ctx), nid, action!, {
        ...(title !== undefined ? { title } : {}),
        ...(body !== undefined ? { body } : {}),
        ...(tags !== undefined ? { tags } : {}),
      });
      if (!n) throw new ToolError("not-found", "note not found");
      return { text: `Note ${n.id} ${action} done${n.title ? `: "${strip95(n.title)}"` : ""}.`, details: { note: n } };
    });

  reg("todo_create", "Add a to-do item for the user, optionally with a due time (ISO 8601; naive local time is read in timeZone, default Asia/Shanghai). Aliases name/due/tz are accepted; unknown fields are refused by name.",
    {
      title: prop95("To-do title (alias: name)"),
      name: prop95("Alias of title"), text: prop95("Alias of title"), task: prop95("Alias of title"),
      dueAt: prop95("ISO 8601; naive = wall time in timeZone (alias: due)"),
      due_at: prop95("Alias of dueAt"), due: prop95("Alias of dueAt"),
      when: prop95("Alias of dueAt"), at: prop95("Alias of dueAt"), time: prop95("Alias of dueAt"),
      timeZone: prop95("IANA zone for naive dueAt; default Asia/Shanghai (alias: tz)"),
      timezone: prop95("Alias of timeZone"), tz: prop95("Alias of timeZone"), zone: prop95("Alias of timeZone"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["title", "name", "text", "task", "dueAt", "due_at", "due", "when", "at", "time",
        "timeZone", "timezone", "tz", "zone"]);
      const title = text95(alias95(args, ["title", "name", "text", "task"], "title"), "title");
      const dueRaw = alias95(args, ["dueAt", "due_at", "due", "when", "at", "time"], "dueAt");
      const tz = text95(alias95(args, ["timeZone", "timezone", "tz", "zone"], "timeZone"), "timeZone");
      const t = store.createTodo(userOf(ctx), {
        title: title ?? "",
        ...(dueRaw !== undefined ? { dueAt: parseDue41(dueRaw, tz) } : {}),
      });
      return { text: `To-do added: "${strip95(t.title)}"${t.dueAt ? ` due ${iso(t.dueAt)}` : ""} (id ${t.id}).`, details: { todo: t } };
    });

  reg("todo_list", "List the user's to-dos (open first, then done) with ids. Optional status filter (open/done/all) or done=true/false, and limit.",
    {
      status: prop95("open, done or all (alias: state)"),
      state: prop95("Alias of status"), filter: prop95("Alias of status"),
      done: prop95("true = done only, false = open only"),
      limit: prop95("Max rows to return, 1-200 (alias: max)"),
      max: prop95("Alias of limit"), count: prop95("Alias of limit"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["status", "state", "filter", "done", "limit", "max", "count"]);
      const rawStatus = text95(alias95(args, ["status", "state", "filter"], "status"), "status");
      let wantDone: boolean | undefined;
      if (rawStatus !== undefined) {
        const t = fold95(rawStatus);
        const map: Record<string, boolean | undefined> = {
          open: false, pending: false, active: false, todo: false,
          done: true, completed: true, complete: true, finished: true,
          all: undefined, any: undefined,
        };
        if (!(t in map)) bad95(`unknown to-do status "${echo95(t)}" — use open, done or all`);
        wantDone = map[t];
      }
      const doneB = bool95(alias95(args, ["done"], "done"), "done");
      if (doneB !== undefined && wantDone !== undefined && doneB !== wantDone)
        bad95(`done=${doneB} conflicts with status=${rawStatus}; send one`);
      if (doneB !== undefined) wantDone = doneB;
      const limit = limit95(alias95(args, ["limit", "max", "count"], "limit"), 200);
      const all = store.listTodos(userOf(ctx))
        .filter((t) => wantDone === undefined || t.done === wantDone);
      const list = limit !== undefined ? all.slice(0, limit) : all;
      return {
        text: list.length
          ? capList95(list.map((t) => `- [${t.done ? "done" : "open"}] ${strip95(t.title)}${t.dueAt ? ` · due ${iso(t.dueAt)}` : ""} · id ${t.id}`),
              all.length, "use status/limit to narrow")
          : "No to-dos.",
        details: { todos: list },
      };
    }, "read");

  reg("todo_update", "Mark a to-do done/reopen, delete (soft, restorable), or edit (action=update with title and/or dueAt) by id. Aliases op/complete/edit, todoId and done=true/false are accepted; dueAt null clears the due date; edit fields without an action mean update.",
    {
      id: prop95("To-do id from todo_list (alias: todoId)"),
      todoId: prop95("Alias of id"), todo_id: prop95("Alias of id"), todo: prop95("Alias of id"),
      action: prop95("done, reopen, delete, restore or update (alias: op)"),
      op: prop95("Alias of action"),
      done: prop95("true = mark done, false = reopen (instead of action)"),
      title: prop95("New title (alias: name)"),
      name: prop95("Alias of title"), text: prop95("Alias of title"), task: prop95("Alias of title"),
      dueAt: prop95("ISO 8601; naive = wall time in timeZone; null clears the due date (alias: due)"),
      due_at: prop95("Alias of dueAt"), due: prop95("Alias of dueAt"),
      when: prop95("Alias of dueAt"), at: prop95("Alias of dueAt"), time: prop95("Alias of dueAt"),
      timeZone: prop95("IANA zone for naive dueAt; default Asia/Shanghai (alias: tz)"),
      timezone: prop95("Alias of timeZone"), tz: prop95("Alias of timeZone"), zone: prop95("Alias of timeZone"),
    }, [],
    async (args, ctx) => {
      unknown95(args, ["id", "todoId", "todo_id", "todo", "action", "op", "done",
        "title", "name", "text", "task", "dueAt", "due_at", "due", "when", "at", "time",
        "timeZone", "timezone", "tz", "zone"]);
      const tid = id95(alias95(args, ["id", "todoId", "todo_id", "todo"], "id"), "todo", "id");
      let action = action95(alias95(args, ["action", "op"], "action"), {
        done: "done", complete: "done", completed: "done", finish: "done", finished: "done", "完成": "done",
        reopen: "reopen", undo: "reopen", undone: "reopen", open: "reopen",
        delete: "delete", remove: "delete", trash: "delete", "删除": "delete",
        restore: "restore", undelete: "restore",
        update: "update", edit: "update", modify: "update", "修改": "update",
      }, "todo");
      const doneB = bool95(alias95(args, ["done"], "done"), "done");
      const title = text95(alias95(args, ["title", "name", "text", "task"], "title"), "title");
      const tz = text95(alias95(args, ["timeZone", "timezone", "tz", "zone"], "timeZone"), "timeZone");
      /* dueAt null/""/"none" clears the due date (store supports it;
         the old executor fed null into the date parser and refused). */
      const dueKeys = ["dueAt", "due_at", "due", "when", "at", "time"];
      const clearDue = dueKeys.some((k) => args[k] === null || args[k] === ""
        || (typeof args[k] === "string" && ["none", "clear", "null"].includes(fold95(args[k] as string))));
      const dueRaw = alias95(args, dueKeys, "dueAt");
      if (clearDue && dueRaw !== undefined
        && !(typeof dueRaw === "string" && ["none", "clear", "null"].includes(fold95(dueRaw))))
        bad95("conflicting dueAt fields carry different values; send one");
      const hasPatch = title !== undefined || dueRaw !== undefined || clearDue;
      if (!action) {
        if (doneB !== undefined && !hasPatch) action = doneB ? "done" : "reopen";
        else if (hasPatch) action = "update";
        else bad95("todo_update needs an action (done, reopen, delete, restore, update), done=true/false, or fields to edit");
      }
      if (doneB !== undefined && ((doneB && action !== "done") || (!doneB && action !== "reopen")))
        bad95(`done=${doneB} conflicts with action=${action}; send one`);
      if (hasPatch && action !== "update")
        bad95(`edit fields (title/dueAt) do not apply to action=${action}; use action=update to edit — nothing was changed`);
      const t = store.todoAction(userOf(ctx), tid, action!, {
        ...(title !== undefined ? { title } : {}),
        ...(clearDue ? { dueAt: null }
          : dueRaw !== undefined ? { dueAt: parseDue41(dueRaw, tz) } : {}),
      });
      if (!t) throw new ToolError("not-found", "todo not found");
      return { text: `To-do "${strip95(t.title)}" is now ${t.done ? "done" : "open"} (id ${t.id}).`, details: { todo: t } };
    });

  reg("kb_ingest",
    "Add a document's text to the user's knowledge base collection (created if missing). Re-ingesting identical content is a no-op (content hash); same title with new content re-indexes in place. Use for files the user wants searchable later — pass the extracted text (headings with # and [page N] markers are kept as citation anchors). Exactly one content source: text, url, or filename+contentBase64. Aliases collectionName/name/content/link are accepted; unknown fields are refused by name.",
    {
      collection: prop95("Collection name or kb_ id (alias: collectionName)"),
      collectionName: prop95("Alias of collection"), collection_name: prop95("Alias of collection"),
      collectionId: prop95("Alias of collection"), kb: prop95("Alias of collection"),
      knowledgeBase: prop95("Alias of collection"), knowledge_base: prop95("Alias of collection"),
      title: prop95("Document title (alias: name); optional with url or filename"),
      name: prop95("Alias of title"), docTitle: prop95("Alias of title"), documentTitle: prop95("Alias of title"),
      text: prop95("Extracted text, or array of paragraphs (alias: content); omit when passing url or filename+contentBase64"),
      content: prop95("Alias of text"), body: prop95("Alias of text"), markdown: prop95("Alias of text"),
      source: prop95("Provenance note, max 200 chars (alias: origin); omit with url — the fetched URL is recorded"),
      origin: prop95("Alias of source"), provenance: prop95("Alias of source"),
      filename: prop95("Original file name with extension (docx/xlsx/pptx/pdf/odt/txt/md/csv/epub); only with contentBase64"),
      fileName: prop95("Alias of filename"), file_name: prop95("Alias of filename"),
      contentBase64: prop95("Base64 file bytes (max ~6MB decoded, data: URL prefix ok); extracted deterministically, never executed"),
      content_base64: prop95("Alias of contentBase64"), base64: prop95("Alias of contentBase64"),
      fileBase64: prop95("Alias of contentBase64"), dataBase64: prop95("Alias of contentBase64"),
      url: prop95("Public https page URL to fetch (SSRF-gated) and ingest in one step; title optional then (alias: link)"),
      link: prop95("Alias of url"), href: prop95("Alias of url"), pageUrl: prop95("Alias of url"),
    }, [],
    async (args, ctx) => {
      unknown102("kb_ingest", args,
        [...COL102, "title", "name", "docTitle", "documentTitle", "text", "content", "body", "markdown",
          "source", "origin", "provenance", "filename", "fileName", "file_name",
          "contentBase64", "content_base64", "base64", "fileBase64", "dataBase64",
          "url", "link", "href", "pageUrl"],
        { tags: "documents have no tags; put keywords in the title or text",
          overwrite: "no flag needed — same title re-indexes, identical content is a no-op",
          replace: "no flag needed — same title re-indexes, identical content is a no-op",
          docId: "ids are assigned by the system; same title updates in place",
          id: "ids are assigned by the system; same title updates in place",
          chunkSize: "chunking is automatic", chunking: "chunking is automatic",
          embedding: "embedding is automatic", model: "embedding is automatic",
          enabled: "new collections start enabled; switch with kb_delete action enable/disable",
          sourceUrl: "use url to fetch a page, or source for a provenance note" });
      const collection = col102(alias95(args, COL102, "collection"), "kb_ingest");
      if (!collection?.trim())
        throw new ToolError("bad-args", "kb_ingest needs a collection name (pass \"Default\" for the default collection)");
      const titleRaw = text95(alias95(args, ["title", "name", "docTitle", "documentTitle"], "title"), "title");
      let title39 = (titleRaw ?? "").trim();
      let text38 = body102(alias95(args, ["text", "content", "body", "markdown"], "text")) ?? "";
      const sourceRaw = text95(alias95(args, ["source", "origin", "provenance"], "source"), "source");
      let source39 = sourceRaw ?? "";
      if ([...source39].length > 200)
        bad95(`kb_ingest source is too long (${[...source39].length} > 200 chars); shorten it — nothing was indexed`);
      const filenameRaw = text95(alias95(args, ["filename", "fileName", "file_name"], "filename"), "filename");
      const filename = filenameRaw?.trim() ?? "";
      if ([...filename].length > 500)
        bad95(`kb_ingest filename is too long (${[...filename].length} > 500 chars); shorten it — nothing was indexed`);
      const b64 = b64_102(alias95(args,
        ["contentBase64", "content_base64", "base64", "fileBase64", "dataBase64"], "contentBase64"));
      const url = url102(alias95(args, ["url", "link", "href", "pageUrl"], "url"));
      const sources = [text38.trim() ? "text" : "", url ? "url" : "", b64 ? "contentBase64" : ""].filter(Boolean);
      if (sources.length > 1)
        bad95(`kb_ingest takes exactly one content source, got ${sources.join(" + ")}; send one — nothing was indexed`);
      if (filename && !b64)
        bad95("kb_ingest filename only applies with contentBase64 (the file bytes); pass both, or pass text/url instead — nothing was indexed");
      if (url && source39.trim())
        bad95("kb_ingest source does not apply with url (the fetched URL is recorded as the source); omit source — nothing was fetched");
      if (!sources.length)
        bad95("kb_ingest needs text, a url to fetch, or filename+contentBase64 — nothing was indexed");
      if (url) {
        const page39 = await fetchAuxSinglePage({ fetchPage: createFetchAuxPageFetcher() }, url);
        text38 = page39.content.text;
        if (!title39) title39 = strip95(page39.content.title || page39.finalUrl.hostname).slice(0, 200);
        source39 = page39.finalUrl.toString();
        if (!text38.trim()) throw new ToolError("bad-args", "that page had no extractable text; nothing was indexed");
      }
      if (b64) {
        const nameForExt = filename || (KB_EXT102.includes((title39.split(".").pop() || "").toLowerCase()) ? title39 : "");
        if (!nameForExt)
          bad95(`kb_ingest contentBase64 needs filename with its extension (${KB_EXT102.join("/")}) so the file can be extracted — nothing was indexed`);
        const ext = (nameForExt.split(".").pop() || "").toLowerCase();
        if (!KB_EXT102.includes(ext))
          bad95(`kb_ingest cannot extract ".${echo95(ext)}" files; supported: ${KB_EXT102.join(", ")} — nothing was indexed`);
        const bytes38 = decodeBase64Strict42(b64);
        if (!bytes38) throw new ToolError("bad-args", "contentBase64 is not valid base64; nothing was indexed");
        if (bytes38.length > 6 * 1024 * 1024) throw new ToolError("bad-args", "kb file too large (max 6MB)");
        text38 = extractKbFile38(nameForExt, bytes38);
        if (!text38.trim()) throw new ToolError("bad-args", "could not extract text from that file (unsupported or corrupt); nothing was indexed");
        if (!title39)
          title39 = strip95(nameForExt.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, "")).trim().slice(0, 200);
      }
      if (!title39) throw new ToolError("bad-args", "kb_ingest needs a title (or a url to take it from)");
      const r = await store.ingest(userOf(ctx), {
        collection, title: title39,
        text: text38, source: source39,
        deferEmbedding: true,
      });
      return {
        text: (r.deduped
          ? `Already in knowledge base "${strip95(r.collection.name)}" unchanged (${r.chunkCount} chunks, doc ${r.docId}); nothing re-indexed.${r.embeddingPending ? " Embeddings are still backfilling; keyword search already works." : ""}`
          : `Indexed "${strip95(title39)}" into "${strip95(r.collection.name)}": ${r.chunkCount} chunks${r.embedded ? " with embeddings" : r.embeddingPending ? " (embeddings backfilling in the background; keyword search works now)" : " (keyword-only: embedding engine unavailable)"} (doc ${r.docId})${source39 ? ` from ${source39}` : ""}.`)
          + (r.warning ? ` Warning: ${r.warning}.` : ""),
        details: { kb: r },
      };
    });

  reg("kb_search",
    "Search the user's knowledge base (hybrid vector + keyword). Returns cited passages — document, heading path, page and character offsets. Answer from these passages and cite the document title; if nothing matches, say so instead of guessing. Search bilingually when the documents may be in another language than the question: include a translation of the query in the documents' likely language alongside the original wording (e.g. Chinese terms for a Chinese knowledge base), or run a second search with the translated query — cross-language keyword coverage is zero, so a translated query matches far more reliably. Keep exact codes/identifiers verbatim in the query. Aliases q/limit/collectionName are accepted; unknown fields are refused by name.",
    {
      query: prop95("Search query, max 400 chars (alias: q)"),
      q: prop95("Alias of query"), search: prop95("Alias of query"),
      keyword: prop95("Alias of query"), keywords: prop95("Alias of query"), question: prop95("Alias of query"),
      collection: prop95("Collection name or kb_ id; omit to search all (alias: collectionName)"),
      collectionName: prop95("Alias of collection"), collection_name: prop95("Alias of collection"),
      collectionId: prop95("Alias of collection"), kb: prop95("Alias of collection"),
      knowledgeBase: prop95("Alias of collection"), knowledge_base: prop95("Alias of collection"),
      topK: prop95("Max passages, whole number 1-12 (alias: limit)"),
      top_k: prop95("Alias of topK"), limit: prop95("Alias of topK"),
      maxResults: prop95("Alias of topK"), max: prop95("Alias of topK"),
      count: prop95("Alias of topK"), k: prop95("Alias of topK"),
    }, [],
    async (args, ctx) => {
      unknown102("kb_search", args,
        ["query", "q", "search", "keyword", "keywords", "question", ...COL102,
          "topK", "top_k", "limit", "maxResults", "max", "count", "k"],
        { filter: "no metadata filter; narrow by collection or query terms",
          minScore: "no score threshold; weak candidates are already labelled",
          threshold: "no score threshold; weak candidates are already labelled",
          offset: "no pagination; raise topK (max 12) or narrow the query",
          page: "no pagination; raise topK (max 12) or narrow the query",
          cursor: "no pagination; raise topK (max 12) or narrow the query",
          sort: "results are relevance-ordered", order: "results are relevance-ordered",
          language: "put translated terms in the query itself",
          lang: "put translated terms in the query itself",
          mode: "hybrid vector+keyword is fixed", exact: "hybrid vector+keyword is fixed",
          fuzzy: "hybrid vector+keyword is fixed",
          includeDisabled: "disabled collections are not searched; enable via kb_delete action=enable",
          botId: "assistant scope is set by the system", assistant: "assistant scope is set by the system",
          docId: "search is collection-scoped; narrow by collection",
          title: "search is collection-scoped; put title words in the query" });
      const query = query102(alias95(args,
        ["query", "q", "search", "keyword", "keywords", "question"], "query"));
      if (query === undefined || !query.trim())
        throw new ToolError("bad-args", "kb_search needs a query");
      if (blank102(args, COL102))
        throw new ToolError("bad-args", "collection must be a non-empty collection name (omit it to search all collections)");
      const collection = col102(alias95(args, COL102, "collection"), "kb_search");
      const topK = num95(alias95(args,
        ["topK", "top_k", "limit", "maxResults", "max", "count", "k"], "topK"), "topK");
      if (topK !== undefined && (!Number.isInteger(topK) || topK < 1 || topK > 12))
        throw new ToolError("bad-args", `topK must be a whole number between 1 and 12; got ${topK}`);
      const res45 = await store.searchKb(userOf(ctx), query, {
        ...(collection !== undefined ? { collection } : {}),
        ...(topK !== undefined ? { topK } : {}),
        ...(ctx.actor?.botId ? { botId: ctx.actor.botId } : {}),
      });
      const hits = res45.hits;
      const degradedNote45 = res45.degraded === "collection_disabled"
        ? "That collection is currently disabled (or scoped to another assistant), so it was not searched — enable it first (kb_list shows on/off state)."
        : res45.degraded === "embedding_unavailable"
          ? "Semantic search is temporarily unavailable (embedding engine did not answer); only keyword matching ran. Retry in a moment before concluding the knowledge base has nothing."
          : res45.degraded === "embedding_pending"
            ? `Some documents are still being indexed (${res45.pendingChunks} chunk(s) embedding pending); results may be incomplete — retry shortly.`
            : "";
      const truncatedNote46 = res45.truncated
        ? `Note: the knowledge base has ${res45.totalChunks} chunks and only the newest ${res45.scannedChunks} were scanned — older material may be missed; narrow by collection.` : "";
      if (!hits.length) return {
        text: `No knowledge-base passages matched.${degradedNote45 ? ` ${degradedNote45}` : " A fuller description, or wording in the documents' own language, may match better."}${truncatedNote46 ? ` ${truncatedNote46}` : ""} Do not invent citations.`,
        details: { citations: [], degraded: res45.degraded, pendingChunks: res45.pendingChunks,
          truncated: res45.truncated, scannedChunks: res45.scannedChunks, totalChunks: res45.totalChunks },
        ...(degradedNote45 ? { clientDetails: {
          v: 1, kind: "rich-card",
          blocks: [
            { t: "heading", text: res45.degraded === "embedding_unavailable"
              ? "Knowledge base: keyword-only search (semantic search unavailable)"
              : res45.degraded === "embedding_pending"
                ? "Knowledge base: indexing still in progress"
                : "Knowledge base: collection not searched" },
            { t: "text", md: degradedNote45 },
          ],
        }, clientSummary: "Knowledge base search degraded" } : {}),
      };
      const lines = hits.map((h, i) =>
        `[${i + 1}] ${strip95(h.docTitle)}${h.headingPath ? ` · ${strip95(h.headingPath)}` : ""}${h.page ? ` · p.${h.page}` : ""} · chars ${h.startOffset}-${h.endOffset} · similarity ${h.score}${h.weak ? " (weak candidate)" : ""}\n${h.snippet}`);
      const weakNote59 = res45.weakOnly
        ? "Note: no passage passed the relevance gate; the candidate(s) above are weak semantic matches (low similarity) — verify they actually answer the question before citing, and say so if they do not."
        : "";
      return {
        text: `Knowledge-base passages (cite by document title):\n${lines.join("\n\n")}${weakNote59 ? `\n${weakNote59}` : ""}${degradedNote45 ? `\nNote: ${degradedNote45}` : ""}${truncatedNote46 ? `\n${truncatedNote46}` : ""}`,
        details: { citations: hits.map((h) => ({ ...h, title: h.docTitle })), degraded: res45.degraded, pendingChunks: res45.pendingChunks,
          truncated: res45.truncated, scannedChunks: res45.scannedChunks, totalChunks: res45.totalChunks },
        clientDetails: {
          v: 1, kind: "rich-card",
          blocks: [...(degradedNote45 ? [{ t: "text", md: `Note: ${degradedNote45}` }] : []),
            ...hits.slice(0, 6).flatMap((h) => [
            { t: "heading", text: `${strip95(h.docTitle)}${h.page ? ` · p.${h.page}` : ""}` },
            { t: "text", md: `${h.headingPath ? `${strip95(h.headingPath)}\n` : ""}${h.snippet}` },
          ])],
        },
        clientSummary: strip95(hits[0]!.docTitle),
      };
    }, "read");

  reg("kb_list", "List knowledge-base collections and documents with chunk counts and on/off state. Optional collection filter and limit (max documents shown); unknown fields are refused by name.",
    {
      collection: prop95("Only this collection (name or kb_ id; alias: collectionName)"),
      collectionName: prop95("Alias of collection"), collection_name: prop95("Alias of collection"),
      collectionId: prop95("Alias of collection"), kb: prop95("Alias of collection"),
      knowledgeBase: prop95("Alias of collection"), knowledge_base: prop95("Alias of collection"),
      limit: prop95("Max documents to show, whole number 1-200 (alias: max)"),
      max: prop95("Alias of limit"), count: prop95("Alias of limit"),
    }, [],
    async (args, ctx) => {
      unknown102("kb_list", args, [...COL102, "limit", "max", "count"],
        { query: "kb_list does not search; use kb_search",
          q: "kb_list does not search; use kb_search",
          sort: "newest first is fixed", order: "newest first is fixed",
          offset: "no pagination; use collection/limit to narrow",
          page: "no pagination; use collection/limit to narrow" });
      if (blank102(args, COL102))
        throw new ToolError("bad-args", "collection must be a non-empty collection name (omit it to list all collections)");
      const collection = col102(alias95(args, COL102, "collection"), "kb_list");
      const limit = limit95(alias95(args, ["limit", "max", "count"], "limit"), 200);
      const user = userOf(ctx);
      let cols = store.listCollections(user);
      let docs = store.listDocs(user);
      if (collection !== undefined) {
        const c = store.resolveCollection(user, collection, false);
        if (!c) throw new ToolError("not-found",
          `knowledge-base collection "${echo95(collection)}" does not exist; check kb_list for collection names`);
        cols = [c];
        docs = store.listDocs(user, c.id);
      }
      const totalDocs = docs.length;
      if (limit !== undefined) docs = docs.slice(0, limit);
      const entries = cols.length
        ? [...cols.map((c) => `- ${strip95(c.name)} [${c.enabled ? "on" : "off"}] ${c.docCount} docs, ${c.chunkCount} chunks (id ${c.id})`),
          ...(docs.length ? ["Documents:",
            ...docs.map((d) => `- ${strip95(d.title)} · ${d.chunkCount} chunks${d.pendingChunks ? ` · embeddings pending ${d.pendingChunks}/${d.chunkCount}` : ""} · id ${d.id}`)] : [])]
        : [];
      return {
        text: cols.length
          ? capList95(entries, entries.length, "use collection/limit to narrow")
            + (limit !== undefined && totalDocs > docs.length
              ? `\n… ${totalDocs - docs.length} more document(s) not shown (limit ${limit})` : "")
          : "Knowledge base is empty.",
        details: { collections: cols, docs,
          ...(limit !== undefined ? { totalDocs } : {}) },
      };
    }, "read");

  reg("kb_delete",
    "Delete a knowledge-base document (docId) or a whole collection (collection name/id), or switch a collection on/off (action enable/disable with collection). Deleted content stops being recalled immediately. Send docId OR collection, never both; enable/disable apply to collections only. Aliases op/enabled/collectionName are accepted; unknown fields are refused by name.",
    {
      docId: prop95("Document id from kb_list (alias: documentId)"),
      doc_id: prop95("Alias of docId"), documentId: prop95("Alias of docId"),
      id: prop95("A doc_ id (document) or kb_ id (collection) from kb_list"),
      collection: prop95("Collection name or kb_ id (alias: collectionName)"),
      collectionName: prop95("Alias of collection"), collection_name: prop95("Alias of collection"),
      collectionId: prop95("Alias of collection"), kb: prop95("Alias of collection"),
      knowledgeBase: prop95("Alias of collection"), knowledge_base: prop95("Alias of collection"),
      action: prop95("delete, enable or disable (alias: op)"),
      op: prop95("Alias of action"),
      enabled: prop95("true = enable, false = disable (collections only, instead of action)"),
    }, [],
    async (args, ctx) => {
      unknown102("kb_delete", args,
        ["docId", "doc_id", "documentId", "id", ...COL102, "action", "op", "enabled"],
        { confirm: "no confirmation field; the call itself is the instruction",
          force: "no force mode", permanent: "permanent purge is not available through kb_delete",
          purge: "permanent purge is not available through kb_delete",
          trash: "delete already moves content out of recall",
          recursive: "deleting a collection already removes all its documents",
          cascade: "deleting a collection already removes all its documents",
          title: "titles are not unique; pass docId from kb_list",
          name: "pass collection (name/id) or docId from kb_list",
          scope: "assistant scope is not set through kb_delete",
          bots: "assistant scope is not set through kb_delete",
          botScope: "assistant scope is not set through kb_delete" });
      const user = userOf(ctx);
      let docId = id95(alias95(args, ["docId", "doc_id", "documentId"], "docId"), "doc", "docId");
      let collection = col102(alias95(args, COL102, "collection"), "kb_delete");
      const idRaw = text95(alias95(args, ["id"], "id"), "id")?.trim();
      if (idRaw) {
        if (/^doc_[A-Za-z0-9_-]+$/.test(idRaw) || idRaw.includes("doc_")) {
          const fromId = id95(idRaw, "doc", "id");
          if (docId && docId !== fromId) bad95("conflicting docId and id fields carry different values; send one");
          docId = fromId;
        } else if (idRaw.includes("kb_")) {
          const fromId = col102(idRaw, "kb_delete");
          if (collection && collection !== fromId) bad95("conflicting collection and id fields carry different values; send one");
          collection = fromId;
        } else bad95(`id "${echo95(idRaw)}" is neither a doc_ nor a kb_ id; pass docId or collection from kb_list — nothing was changed`);
      }
      if (docId && !/^doc_[A-Za-z0-9_-]+$/.test(docId))
        bad95(`docId "${echo95(docId)}" is not a doc_ id; pass the doc_ id from kb_list — nothing was changed`);
      if (docId && [...docId].length > 200)
        bad95(`docId is too long (${[...docId].length} > 200 chars); pass the doc_ id from kb_list — nothing was changed`);
      if (docId && collection)
        bad95("kb_delete takes docId OR collection, not both; send one — nothing was changed");
      const action = action95(alias95(args, ["action", "op"], "action"), {
        delete: "delete", remove: "delete", trash: "delete", "删除": "delete",
        enable: "enable", on: "enable", "启用": "enable", "开启": "enable",
        disable: "disable", off: "disable", "禁用": "disable", "关闭": "disable",
        toggle: "__toggle102", restore: "__restore102", purge: "__purge102",
      }, "kb_delete");
      if (action === "__toggle102")
        bad95("kb_delete action toggle is ambiguous (it depends on the current state); send enable or disable explicitly — nothing was changed");
      if (action === "__restore102" || action === "__purge102")
        bad95(`kb_delete action ${action.slice(2, -3)} is not available through this tool; use delete, enable or disable — nothing was changed`);
      const enabled = bool95(alias95(args, ["enabled"], "enabled"), "enabled");
      if (enabled !== undefined && action !== undefined
        && ((enabled && action !== "enable") || (!enabled && action !== "disable")))
        bad95(`enabled=${enabled} conflicts with action=${action}; send one — nothing was changed`);
      const effective = action ?? (enabled !== undefined ? (enabled ? "enable" : "disable") : undefined);
      if (docId) {
        if (effective !== undefined && effective !== "delete")
          bad95(`action=${effective} applies to collections, not documents; to delete this document send docId alone — nothing was changed`);
        if (!store.deleteDoc(user, docId)) throw new ToolError("not-found", "document not found");
        return { text: `Document ${docId} deleted from the knowledge base.`, details: {} };
      }
      if (collection) {
        const c = store.resolveCollection(user, collection, false);
        if (!c) throw new ToolError("not-found", "collection not found");
        const act = effective ?? "delete";
        const after = store.collectionAction(user, c.id, act);
        return { text: `Collection "${strip95(c.name)}" ${act === "delete" ? "deleted" : `is now ${after?.enabled ? "on" : "off"}`}.`, details: { collection: after } };
      }
      throw new ToolError("bad-args", "kb_delete needs docId or collection");
    });


  /* loopcont38 hooks: model may propose rules, but creating one is NOT
     on the own-data allow list — the approval card is the user's consent
     (an allow rule changes future approval behaviour). */
  reg("hook_rule_create",
    "Create a user hook rule (PreToolUse/PostToolUse permissionDecision allow|deny|ask) matching a tool-name glob (e.g. shell_*, mcp.*, *) and optional argument substring. deny blocks matching calls (PostToolUse deny withholds the result); ask forces an approval card; allow is PreToolUse-only and waives the card only for read/write tools (never exec/external or never-promote calls; PostToolUse allow is refused). Rules are declarative only — no scripts are ever executed. Creating a rule itself needs the user's approval card.",
    {
      event: { type: "string", enum: ["PreToolUse", "PostToolUse"] },
      toolPattern: { type: "string", minLength: 1 },
      argContains: { type: "string" },
      decision: { type: "string", enum: ["allow", "deny", "ask"] },
      reason: { type: "string" },
    }, ["event", "toolPattern", "decision"],
    async (args, ctx) => {
      const h = store.createHook(userOf(ctx), args as Record<string, unknown>);
      /* loopcont50 P3: a match-all deny silently blocks every tool. */
      const warn50 = /^\*+$/.test(h.toolPattern) && h.decision === "deny" && !h.argContains
        ? ` WARNING: toolPattern "${h.toolPattern}" with deny and no argContains blocks ALL tools; delete this rule to undo.` : ""; /* loopcont51 ** parity */
      return { text: `Hook rule created: ${h.event} ${h.toolPattern} -> ${h.decision} (id ${h.id}).${warn50}`, details: { hook: h, ...(warn50 ? { warning: warn50.trim() } : {}) } };
    });
  reg("hook_rule_list", "List the user's hook rules (Pre/PostToolUse allow/deny/ask) with ids and on/off state.",
    {}, [],
    async (_args, ctx) => {
      const list = store.listHooks(userOf(ctx));
      return {
        text: list.length
          ? list.map((h) => `- [${h.enabled ? "on" : "off"}] ${h.event} ${h.toolPattern}${h.argContains ? ` (args contain "${h.argContains}")` : ""} -> ${h.decision}${h.ineffective ? " (INEFFECTIVE: PostToolUse allow never applies — delete it or recreate as deny/ask)" : ""}${h.reason ? ` · ${h.reason}` : ""} · id ${h.id}`).join("\n")
          : "No hook rules.",
        details: { hooks: list },
      };
    }, "read");
  reg("hook_rule_update",
    "Enable, disable or delete a hook rule by id (from hook_rule_list).",
    {
      id: { type: "string" },
      action: { type: "string", enum: ["enable", "disable", "toggle", "delete"] },
    }, ["id", "action"],
    async (args, ctx) => {
      const h = store.hookAction(userOf(ctx), String(args.id ?? ""), String(args.action ?? ""));
      if (!h) throw new ToolError("not-found", "hook rule not found");
      return { text: `Hook rule ${h.id} ${String(args.action) === "delete" ? "deleted" : `is now ${h.enabled ? "on" : "off"}`}.`, details: { hook: h } };
    });

  reg("device_intent",
    "Ask the user's device to do one thing, with an explicit confirm card the user taps: set_alarm {hour,minute,label}, add_calendar {title,beginAt(epoch ms),endAt,description,location}, clipboard_write {text}, clipboard_read {} (only when the user explicitly asks you to read their clipboard), share_text {text,title}, dial {number} (prefills the dialer — never auto-calls), sms {number,body} (prefills — never auto-sends), maps {query or lat/lng}, location {} (one-shot, only when the user asks where they are / for nearby help), notify {title,body}. summary is the confirm-card sentence in the user's language stating exactly what will happen; confirmLabel/cancelLabel likewise. Nothing executes until the user confirms; on web a fallback (tel:/sms:/geo:/share/clipboard/.ics) is offered. The result tells you what actually happened — relay it honestly, including refusal or timeout.",
    {
      kind: { type: "string", enum: [...DEVICE_KINDS] },
      summary: { type: "string", minLength: 1, description: "Confirm-card sentence in the user's language" },
      confirmLabel: { type: "string" },
      cancelLabel: { type: "string" },
      payload: { type: "object", additionalProperties: true, properties: {
        hour: { type: "number" }, minute: { type: "number" }, label: { type: "string" },
        title: { type: "string" }, beginAt: { type: "number" }, endAt: { type: "number" },
        description: { type: "string" }, location: { type: "string" },
        text: { type: "string" }, number: { type: "string" }, body: { type: "string" },
        query: { type: "string" }, lat: { type: "number" }, lng: { type: "number" },
      } },
    }, ["kind", "summary"],
    async (args, ctx) => {
      const kind = String(args.kind ?? "");
      const payload = normalizeDevicePayload(kind, args.payload ?? {});
      const summary = clean(args.summary, 300);
      if (!summary) throw new ToolError("bad-args", "device_intent needs a summary for the confirm card");
      if (ctx.mode === "unattended") {
        return {
          text: "This run is unattended: no user is present to confirm, so the device action was NOT executed. Do not retry it in this run; note what you would have asked.",
          details: { device: { unattended: true, kind } },
        };
      }
      const { promise } = hub.open({
        sessionId: ctx.sessionId,
        kind: "choice",
        detail: {
          tool: "device_intent",
          callId: ctx.callId,
          question: summary,
          options: [
            { id: "confirm", label: clean(args.confirmLabel, 40) || "Confirm" },
            { id: "cancel", label: clean(args.cancelLabel, 40) || "Cancel" },
          ],
          device: { kind, payload, summary },
        },
        ...(ctx.actor ? { actor: ctx.actor } : {}),
      });
      const resolution = await promise;
      if (resolution.decision === "select" && typeof resolution.userSummary === "string"
        && resolution.userSummary.startsWith("device-result:")) {
        let parsed: Record<string, unknown> = {};
        try { parsed = JSON.parse(resolution.userSummary.slice("device-result:".length)) as Record<string, unknown>; } catch { /* keep empty */ }
        const ok = parsed.ok === true;
        const detail = typeof parsed.detail === "string" ? parsed.detail.slice(0, 1500) : "";
        return {
          text: ok
            ? `Device action confirmed and executed (${kind})${detail ? `: ${detail}` : ""}.`
            : `Device action was confirmed but could not execute (${kind})${detail ? `: ${detail}` : ""}. Tell the user plainly and offer the manual alternative.`,
          details: { device: { kind, ok, ...parsed } },
        };
      }
      if (resolution.decision === "select" && resolution.choiceId === "confirm") {
        return {
          text: `The user confirmed (${kind}) on a surface that cannot execute device actions itself (e.g. Telegram), so nothing was executed on the device. Tell them to confirm again in the Life app / web chat, or do it manually: ${summary}`,
          details: { device: { kind, confirmedNoExec: true } },
        };
      }
      if (resolution.decision === "cancel" || resolution.choiceId === "cancel") {
        return {
          text: `The user declined the device action (${kind}); nothing was executed. Do not retry unless they ask again.`,
          details: { device: { kind, declined: true } },
        };
      }
      return {
        text: `No confirmation arrived before the waiting window expired (${kind}); nothing was executed.`,
        details: { device: { kind, timedOut: true } },
      };
    });
}

export const PERSONAL_TOOL_NAMES = [
  "reminder_create", "reminder_list", "reminder_update",
  "note_create", "note_search", "note_update",
  "todo_create", "todo_list", "todo_update",
  "kb_ingest", "kb_search", "kb_list", "kb_delete",
  "hook_rule_create", "hook_rule_list", "hook_rule_update", /* loopcont38 */
  "skill_load", /* loopcont39 */
  "device_intent",
] as const;

/* ---------------- faces API ---------------- */
export interface PersonalFaceResult { status: number; json: unknown }

/**
 * /api/personal/* handler. `hosted` = ticket actor (own rows only);
 * internal/due* is local-trusted only (sites poller) and refused for
 * hosted tickets by the caller gate + here.
 */
/* loopcont41 bug6: personal creates had no idempotency key, so a
   client auto-retry after a dropped connection created duplicates
   (runs face already dedupes by clientMsgId). Opt-in key
   (idempotencyKey or clientMsgId) on create faces replays the
   first success for 1h instead of creating again. In-process only:
   a restart forgets, which degrades to the old behaviour, never
   worse. Bounded map, expired entries pruned on write. */
const idem41 = new Map<string, { exp: number; fingerprint: string; result: PersonalFaceResult }>(); /* loopcont42 fingerprint */
/* loopcont42: same key + different payload used to silently replay
   the first create and drop the new content (todo title change,
   second KB doc). Fingerprint the payload (key fields excluded,
   keys sorted) and answer 409 on mismatch instead. */
/* loopcont43: fingerprint by stored semantics, not raw bytes —
   a retry that trims the title, sends dueAt as ISO instead of epoch
   ms, or carries an unknown field used to 409 with no way out.
   Known fields per face only; title/name trimmed; dueAt normalised
   to epoch; omitted-vs-default (repeat/note/collection) unified. */
const IDEM_FIELDS43: Record<string, string[]> = {
  "/reminders": ["title", "dueAt", "timeZone", "tz", "note", "repeat"],
  "/notes": ["title", "body", "tags"],
  "/todos": ["title", "dueAt", "timeZone", "tz"],
  "/kb/ingest": ["collection", "collectionId", "title", "text", "source"],
  "/kb/ingest-file": ["collection", "title", "filename", "contentBase64"],
};
const idemFingerprint42 = (body: Record<string, unknown>, rest = ""): string => {
  const fields = IDEM_FIELDS43[rest];
  const picked: Record<string, unknown> = {};
  for (const k of fields ?? Object.keys(body)) {
    if (k === "idempotencyKey" || k === "clientMsgId") continue;
    if (body[k] !== undefined) picked[k] = body[k];
  }
  if (typeof picked.title === "string") picked.title = picked.title.trim();
  if (rest === "/reminders") {
    if (picked.repeat === undefined) picked.repeat = "none";
    if (picked.note === undefined) picked.note = "";
  }
  if ((rest === "/kb/ingest" || rest === "/kb/ingest-file")
    && picked.collection === undefined && picked.collectionId === undefined)
    picked.collection = "Default";
  if (picked.dueAt !== undefined && picked.dueAt !== null) {
    /* loopcont43b: floor to seconds — a retry echoing dueAt as a
       second-precision ISO string (…T11:18:54Z) against the first
       create's epoch-ms (…85468) differed only in the ms remainder
       and 409'd. Stored dueAt is untouched; only the fingerprint
       equivalence class is second-granular. */
    try { picked.dueAt = Math.floor(parseDue41(picked.dueAt, picked.timeZone ?? picked.tz) / 1000) * 1000; } catch { /* keep raw; create will refuse */ }
    delete picked.timeZone; delete picked.tz;
  }
  const stable = (v: unknown): unknown => Array.isArray(v) ? v.map(stable)
    : v && typeof v === "object"
      ? Object.fromEntries(Object.entries(v as Record<string, unknown>)
          .sort(([a], [b]) => compareStrings(a, b)) /* D167 */
          .map(([k, x]) => [k, stable(x)]))
      : v;
  return createHash("sha256").update(JSON.stringify(stable(picked))).digest("hex");
};
/* loopcont43 audit P1-3: in-flight placeholder so parallel same-key
   creates wait for the first instead of both creating. */
const idemPending43 = new Map<string, Promise<void>>();

/* loopcont44: per-user Figma PAT custody. The assembly injects
   vault-backed callbacks keyed by the personal user key; the
   token value only ever travels request -> vault, never back out
   (status answers configured:boolean only). */
export interface FigmaPatStore44 {
  configured: (userKey: string) => boolean;
  set: (userKey: string, pat: string) => boolean; /* false = vault unavailable */
  /* loopcont45: clear reports success honestly (false = vault
     unavailable, token NOT removed) — it used to fake success. */
  clear: (userKey: string) => boolean;
}

export async function handlePersonalFace(
  store: PersonalStore,
  method: string,
  pathname: string,
  url: URL,
  body: Record<string, unknown>,
  actor: { userId?: string; botId?: string },
  hosted: boolean,
  figmaPat44?: FigmaPatStore44,
): Promise<PersonalFaceResult | null> {
  if (pathname !== "/api/personal" && !pathname.startsWith("/api/personal/")) return null;
  const rest = pathname.slice("/api/personal".length);
  const user = personalUserKey(actor);
  const bad = (code: string, status = 400, message?: string): PersonalFaceResult =>
    ({ status, json: { ok: false, error: code, ...(message ? { message } : {}) } }); /* loopcont41 bug5: bad_args always carries a message */
  /* loopcont47 strict fields (REPORT47-code shape): unknown fields
     refuse loudly instead of being silently ignored (todo
     {done:false} used to 200 with done unchanged). */
  const strict47 = (allowed: string[], hints: Record<string, string> = {}): PersonalFaceResult | null => {
    const unknown = Object.keys(body).filter((k) => !allowed.includes(k));
    if (!unknown.length) return null;
    const k = unknown[0]!;
    return bad("bad_args", 400,
      `unknown field "${k}"${hints[k] ? ` — ${hints[k]}` : ""}; supported fields: ${allowed.filter((a) => a !== "bot").join(", ")}`);
  };
  const dec47 = (s: string): string => { try { return decodeURIComponent(s); } catch { return s; } };
  /* loop71 P3: both keys stated and differing silently
     first-won (and a malformed second key was never validated),
     so a retry under the other key double-created. */
  if (body.idempotencyKey !== undefined && body.clientMsgId !== undefined
      && body.idempotencyKey !== body.clientMsgId)
    return bad("bad_args", 400, "idempotencyKey and clientMsgId disagree; send one key");
  const idemRaw41 = body.idempotencyKey ?? body.clientMsgId;
  const idemFace42 = method === "POST"
    && ["/reminders", "/notes", "/todos", "/kb/ingest", "/kb/ingest-file"].includes(rest);
  /* loopcont42: an overlong/non-string key used to be silently ignored,
     so the client believed it was idempotent while duplicates were
     created. Refuse loudly instead. */
  if (idemFace42 && idemRaw41 !== undefined
    && (typeof idemRaw41 !== "string" || idemRaw41.length > 128 || !idemRaw41.trim()))
    return bad("bad_args", 400, "idempotencyKey must be a non-empty string of at most 128 characters"); /* loopcont43 empty key no longer silently ignored */
  const idemKey41 = idemFace42
    && typeof idemRaw41 === "string" && idemRaw41.length >= 1
    ? `${user}\n${rest}\n${idemRaw41}` : null;
  const idemFp42 = idemKey41 ? idemFingerprint42(body, rest) : "";
  let releaseIdem43: (() => void) | null = null;
  if (idemKey41) {
    /* loopcont43: wait out an in-flight same-key create, then replay
       or 409 by fingerprint; if it failed, fall through and create.
       loopcont44: no attempt cap that overwrites another caller's
       placeholder (a same-key storm double-created); waiters queue
       until the holder settles, with a loud 409 past 30s instead
       of silently penetrating. Replay also re-checks the entity:
       deleted since create = really create again (the old replay
       returned the deleted id and the item silently never
       existed); edited since create = return the CURRENT entity,
       not the creation snapshot. */
    const deadline44 = Date.now() + 30_000;
    for (;;) {
      const hit = idem41.get(idemKey41);
      if (hit && hit.exp > Date.now()) {
        const hitJson44 = hit.result.json as Record<string, unknown>;
        const ent44 = (hitJson44.reminder ?? hitJson44.todo ?? hitJson44.note) as { id?: string } | undefined;
        const docId44 = typeof hitJson44.docId === "string" ? hitJson44.docId : undefined;
        let current44: unknown = undefined;
        let gone44 = false;
        if (hitJson44.reminder && ent44?.id) { current44 = store.getReminder(user, ent44.id); gone44 = !current44; }
        else if (hitJson44.todo && ent44?.id) { current44 = store.getTodo(user, ent44.id); gone44 = !current44; }
        else if (hitJson44.note && ent44?.id) { current44 = store.getNote(user, ent44.id); gone44 = !current44; }
        else if (docId44) {
          const doc44 = store.listDocs(user).find((d) => d.id === docId44);
          gone44 = !doc44;
          if (doc44) current44 = doc44;
        }
        /* loopcont45 (test P): entity-gone is checked BEFORE the
           fingerprint — after a delete, the same key with a
           different payload used to 409 for the full TTL even
           though nothing existed to conflict with. */
        if (!gone44 && hit.fingerprint !== idemFp42)
          return bad("idempotency_conflict", 409,
            "this idempotencyKey was already used with a different payload; nothing was created — use a new key for a new item");
        if (!gone44) {
          const json44: Record<string, unknown> = { ...hitJson44, deduped: true };
          if (hitJson44.reminder && current44) json44.reminder = current44;
          if (hitJson44.todo && current44) json44.todo = current44;
          if (hitJson44.note && current44) json44.note = current44;
          return { status: hit.result.status, json: json44 };
        }
        idem41.delete(idemKey41); /* deleted entity: fall through, create for real */
      } else if (hit) idem41.delete(idemKey41);
      const pending43 = idemPending43.get(idemKey41);
      if (!pending43) break;
      if (Date.now() > deadline44)
        return bad("idempotency_in_progress", 409,
          "another create with this idempotencyKey is still in flight; retry in a moment — nothing was created by this request");
      await promiseRace([pending43,
        new Promise((r) => { const t44 = setTimeout(r, 1000); if (typeof t44 === "object" && "unref" in t44) t44.unref(); })]);
    }
    let resolve43!: () => void;
    idemPending43.set(idemKey41, new Promise<void>((r) => { resolve43 = r; }));
    releaseIdem43 = () => { idemPending43.delete(idemKey41); resolve43(); };
  }
  const remember41 = (result: PersonalFaceResult): PersonalFaceResult => {
    if (idemKey41 && result.status === 200) {
      /* loopcont43 audit P2-5: per-user quota (100) so one account
         cannot evict everyone else's replay records; global cap
         evicts expired first, then this user's oldest. */
      const t = Date.now();
      for (const [k, v] of idem41) if (v.exp <= t) idem41.delete(k);
      const mine43 = [...idem41.keys()].filter((k) => k.startsWith(`${user}\n`));
      for (const k of mine43.slice(0, Math.max(0, mine43.length - 99))) idem41.delete(k);
      if (idem41.size >= 1000) {
        for (const k of mine43) { if (idem41.size < 1000) break; idem41.delete(k); }
      }
      if (idem41.size < 1000)
        idem41.set(idemKey41, { exp: Date.now() + 3600_000, fingerprint: idemFp42, result });
    }
    return result;
  };
  try {
    if (rest.startsWith("/internal/")) {
      if (hosted) return bad("not-found", 404);
      if (method === "GET" && rest === "/internal/due") {
        return { status: 200, json: { ok: true, notifications: store.dueNotifications(50) } };
      }
      if (method === "POST" && rest === "/internal/due/ack") {
        const ids = Array.isArray(body.ids) ? body.ids.filter((x): x is string => typeof x === "string") : [];
        return { status: 200, json: { ok: true, acked: store.ackNotifications(ids) } };
      }
      if (method === "GET" && rest === "/internal/prefs") {
        const uid = url.searchParams.get("uid") ?? "";
        if (!uid) return bad("uid_required");
        return { status: 200, json: { ok: true, prefs: store.getPrefs(uid.startsWith("bw:") ? uid : `bw:${uid}`) } };
      }
      return bad("not-found", 404);
    }
    if (method === "GET" && (rest === "" || rest === "/state")) {
      return { status: 200, json: { ok: true, ...store.state(user) } };
    }
    if (method === "POST" && rest === "/reminders") {
      const st47 = strict47(["title","dueAt","note","repeat","timeZone","tz","tzOffsetMin","idempotencyKey","clientMsgId","bot"]); if (st47) return st47;
      /* loopcont40: raw types reach the store validators — malformed
         title/dueAt/note refuse loudly, never coerce or insert. */
      if (body.note !== undefined && typeof body.note !== "string") return bad("bad_args", 400, "note must be a string");
      if (body.repeat !== undefined && typeof body.repeat !== "string") return bad("bad_args", 400, "repeat must be a string");
      /* loop71 P3: timeZone+tz differing silently first-won;
         stated tzOffsetMin (client sends it) was never shape-
         checked. Dual aliases must agree; offset must be sane. */
      if (body.timeZone !== undefined && body.tz !== undefined && body.timeZone !== body.tz)
        return bad("bad_args", 400, "timeZone and tz disagree; send one zone");
      if (body.tzOffsetMin !== undefined && (typeof body.tzOffsetMin !== "number"
          || !Number.isInteger(body.tzOffsetMin) || body.tzOffsetMin < -720 || body.tzOffsetMin > 840))
        return bad("bad_args", 400, "tzOffsetMin must be a whole number of minutes between -720 and 840");
      const tzCreate54 = body.timeZone !== undefined ? body.timeZone : body.tz; /* loop55: null is loud too (?? hid it) */
      if (tzCreate54 !== undefined && (typeof tzCreate54 !== "string" || !tzCreate54.trim()))
        return bad("bad_args", 400, "timeZone must be a non-empty IANA zone like Asia/Shanghai (omit it for the default zone)");
      const parsed43 = parseDueTz41(body.dueAt, tzCreate54); /* loopcont43 zone stored + ambiguous echoed */
      if (parsed43.dueAt <= Date.now() - 60_000) /* loopcont44 wall-clock echo */
        return bad("bad_args", 400,
          `dueAt "${String(body.dueAt)}" (${parsed43.timeZone}) = ${isoFromMs(parsed43.dueAt)} is in the past; give a future time`);
      const r = store.createReminder(user, {
        title: body.title as string,
        dueAt: parsed43.dueAt,
        note: typeof body.note === "string" ? body.note : "",
        repeat: typeof body.repeat === "string" ? body.repeat : "none",
        timeZone: parsed43.timeZone,
      });
      return remember41({ status: 200, json: { ok: true, reminder: r,
        ...(parsed43.ambiguous ? { ambiguous: parsed43.ambiguous, resolvedOffsetMin: parsed43.resolvedOffsetMin } : {}) } });
    }
    const remMatch = /^\/reminders\/([^/]+)$/.exec(rest);
    if ((method === "POST" || method === "PUT" || method === "PATCH") && remMatch) { /* loopcont43 PUT/PATCH = update, not misleading 404 */
      const st47 = strict47(["action","snoozeMinutes","minutes","dueAt","title","note","repeat","timeZone","tz","bot"]); if (st47) return st47;
      /* loopcont40: `minutes` alias honoured; malformed snooze/dueAt
         refuse instead of silently falling back to +10min. */
      /* loop71 P3: action:123 / unknown action was masked by
         reminder_not_found; dual snooze aliases and dual zones
         silently first-won. Validate before the lookup. */
      const remAct71 = body.action ?? (method === "POST" ? "" : "update");
      if (!["done", "reopen", "cancel", "delete", "restore", "update", "edit", "snooze"].includes(remAct71 as string))
        return bad("bad_action", 400, "action must be done, reopen, cancel, delete, restore, update or snooze");
      if (body.snoozeMinutes !== undefined && body.minutes !== undefined && body.snoozeMinutes !== body.minutes)
        return bad("bad_args", 400, "snoozeMinutes and minutes disagree; send one");
      if (body.timeZone !== undefined && body.tz !== undefined && body.timeZone !== body.tz)
        return bad("bad_args", 400, "timeZone and tz disagree; send one zone");
      const snoozeRaw = body.snoozeMinutes !== undefined ? body.snoozeMinutes : body.minutes;
      if (snoozeRaw !== undefined && typeof snoozeRaw !== "number") return bad("bad_args", 400, "snooze minutes must be a number");
      if (body.repeat === null) /* loopcont44: null used to silently keep weekly */
        return bad("bad_args", 400, "repeat must be none, daily, weekly, monthly or yearly (omit it to keep the current repeat)");
      /* loop56: non-string title/note/repeat on update were silently
         dropped (200, unchanged — 保存不生效 with a success face). */
      if (body.title !== undefined && typeof body.title !== "string")
        return bad("bad_args", 400, "title must be a string (omit it to keep the current title)");
      if (body.note !== undefined && typeof body.note !== "string")
        return bad("bad_args", 400, "note must be a string (omit it to keep the current note)");
      if (body.repeat !== undefined && typeof body.repeat !== "string")
        return bad("bad_args", 400, "repeat must be none, daily, weekly, monthly or yearly (omit it to keep the current repeat)");
      const curRem44 = store.getReminder(user, dec47(remMatch[1]!));
      /* loopcont49 P2: timeZone-only update (was silently swallowed).
         loop55: validate BEFORE due parsing; null is loud (?? hid it). */
      const tzRaw49 = body.timeZone !== undefined ? body.timeZone : body.tz;
      if (tzRaw49 !== undefined && (typeof tzRaw49 !== "string" || !tzRaw49.trim())) /* loop54 */
        return bad("bad_args", 400, "timeZone must be a non-empty IANA zone like Asia/Shanghai (omit it to keep the current zone)");
      const parsedRem43 = body.dueAt !== undefined
        ? parseReminderUpdateDue44(body.dueAt, tzRaw49, curRem44) : null;
      const tzOnly49 = !parsedRem43 && typeof tzRaw49 === "string" && tzRaw49.trim()
        ? tzRaw49.trim() : undefined;
      const r = store.reminderAction(user, dec47(remMatch[1]!), String(body.action ?? (method === "POST" ? "" : "update")), {
        ...(typeof snoozeRaw === "number" ? { snoozeMinutes: snoozeRaw } : {}),
        ...(parsedRem43 ? { dueAt: parsedRem43.dueAt,
          ...(parsedRem43.timeZone ? { timeZone: parsedRem43.timeZone } : {}) } : {}),
        ...(tzOnly49 ? { timeZone: tzOnly49 } : {}),
        ...(typeof body.title === "string" ? { title: body.title } : {}), /* loopcont43 update */
        ...(typeof body.note === "string" ? { note: body.note } : {}),
        ...(typeof body.repeat === "string" ? { repeat: body.repeat } : {}),
      });
      return r ? { status: 200, json: { ok: true, reminder: r,
        ...(parsedRem43?.ambiguous ? { ambiguous: parsedRem43.ambiguous, resolvedOffsetMin: parsedRem43.resolvedOffsetMin } : {}) } }
        : bad("reminder_not_found", 404);
    }
    if (method === "POST" && rest === "/notes") {
      const st47 = strict47(["title","body","tags","idempotencyKey","clientMsgId","bot"]); if (st47) return st47;
      if (body.tags !== undefined && typeof body.tags !== "string") return bad("bad_args", 400, "tags must be a string");
      const n = store.createNote(user, {
        ...(body.title !== undefined ? { title: body.title as string } : {}),
        body: body.body as string, tags: typeof body.tags === "string" ? body.tags : "",
      });
      return remember41({ status: 200, json: { ok: true, note: n } });
    }
    const noteMatch = /^\/notes\/([^/]+)$/.exec(rest);
    if (method === "POST" && noteMatch) {
      const st47 = strict47(["action","title","body","tags","bot"]); if (st47) return st47;
      /* loop56: non-string/empty update fields silently kept the old
         note behind a 200 (create already refuses these shapes). */
      if (body.title !== undefined && typeof body.title !== "string")
        return bad("bad_args", 400, "title must be a string (omit it to keep the current title)");
      if (body.body !== undefined && (typeof body.body !== "string" || !body.body.trim()))
        return bad("bad_args", 400, "body must be a non-empty string (omit it to keep the current body; use action delete to remove the note)");
      if (body.tags !== undefined && typeof body.tags !== "string")
        return bad("bad_args", 400, "tags must be a string (omit it to keep the current tags)");
      if (!["delete", "restore", "update"].includes(body.action as string)) /* loop71: was masked by note_not_found */
        return bad("bad_action", 400, "action must be delete, restore or update");
      const n = store.noteAction(user, dec47(noteMatch[1]!), String(body.action ?? ""), {
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(typeof body.body === "string" ? { body: body.body } : {}),
        ...(typeof body.tags === "string" ? { tags: body.tags } : {}),
      });
      return n ? { status: 200, json: { ok: true, note: n } } : bad("note_not_found", 404);
    }
    if (method === "POST" && rest === "/todos") {
      const st47 = strict47(["title","dueAt","timeZone","tz","idempotencyKey","clientMsgId","bot","priority"], { done: "new todos start not-done; use action \"done\" after creating" }); if (st47) return st47;
      /* loopcont40: unsupported/malformed fields refuse loudly. */
      if (body.priority !== undefined) return bad("bad_args", 400, "priority is not supported on todos");
      /* loop56: todo create with timeZone:null silently used the
         default zone (reminder create refuses null loudly). */
      if (body.timeZone !== undefined && body.tz !== undefined && body.timeZone !== body.tz) /* loop71 dual alias */
        return bad("bad_args", 400, "timeZone and tz disagree; send one zone");
      const todoTzCreate56 = body.timeZone !== undefined ? body.timeZone : body.tz;
      if (todoTzCreate56 !== undefined && (typeof todoTzCreate56 !== "string" || !todoTzCreate56.trim()))
        return bad("bad_args", 400, "timeZone must be a non-empty IANA zone like Asia/Shanghai (omit it for the default zone)");
      const t = store.createTodo(user, {
        title: body.title as string,
        ...(body.dueAt !== undefined && body.dueAt !== null
          ? { dueAt: parseDue41(body.dueAt, body.timeZone ?? body.tz) } : {}), /* loopcont41 */
      });
      return remember41({ status: 200, json: { ok: true, todo: t } });
    }
    const todoMatch = /^\/todos\/([^/]+)$/.exec(rest);
    if ((method === "POST" || method === "PUT" || method === "PATCH") && todoMatch) { /* loopcont43 */
      const st47 = strict47(["action","title","dueAt","timeZone","tz","bot"], { done: "use action \"done\" or \"reopen\"", status: "use action \"done\" or \"reopen\"", priority: "priority is not supported on todos" }); if (st47) return st47;
      /* loop56: non-string title / null tz silently dropped on todo
         update (reminder faces already refuse both loudly). */
      if (body.title !== undefined && typeof body.title !== "string")
        return bad("bad_args", 400, "title must be a string (omit it to keep the current title)");
      const todoAct71 = body.action ?? (method === "POST" ? "" : "update"); /* loop71 */
      if (!["done", "reopen", "delete", "restore", "update", "edit"].includes(todoAct71 as string))
        return bad("bad_action", 400, "action must be done, reopen, delete, restore or update");
      if (body.timeZone !== undefined && body.tz !== undefined && body.timeZone !== body.tz)
        return bad("bad_args", 400, "timeZone and tz disagree; send one zone");
      const todoTz56 = body.timeZone !== undefined ? body.timeZone : body.tz;
      if (todoTz56 !== undefined && (typeof todoTz56 !== "string" || !todoTz56.trim()))
        return bad("bad_args", 400, "timeZone must be a non-empty IANA zone like Asia/Shanghai (omit it for the default zone)");
      const t = store.todoAction(user, dec47(todoMatch[1]!), String(body.action ?? (method === "POST" ? "" : "update")), {
        ...(typeof body.title === "string" ? { title: body.title } : {}),
        ...(body.dueAt !== undefined
          ? { dueAt: body.dueAt === null ? null : parseDue41(body.dueAt, body.timeZone ?? body.tz) } : {}),
      });
      return t ? { status: 200, json: { ok: true, todo: t } } : bad("todo_not_found", 404);
    }
    if (method === "POST" && rest === "/kb/collections") {
      const st47 = strict47(["name","bot"]); if (st47) return st47;
      if (typeof body.name !== "string") return bad("bad_args", 400, "collection name must be a string");
      return { status: 200, json: { ok: true, collection: store.createCollection(user, String(body.name ?? "")) } };
    }
    const colMatch = /^\/kb\/collections\/([^/]+)$/.exec(rest);
    if (method === "POST" && colMatch) {
      const st47 = strict47(["action","bots","bot"]); if (st47) return st47;
      /* loop56: bots:"default" (string) silently became [] — a scope
         save that cleared the collection scope behind a 200. */
      if (body.bots !== undefined && (!Array.isArray(body.bots) || body.bots.some((x) => typeof x !== "string")))
        return bad("bad_args", 400, "bots must be an array of assistant ids (omit it to keep the current scope; [] clears it)");
      /* loop71 P3: action:123 masked by collection_not_found;
         action:"scope" with bots omitted silently CLEARED the
         scope; bots stated with delete/enable silently ignored. */
      if (!["delete", "toggle", "enable", "disable", "scope", "restore", "purge"].includes(body.action as string))
        return bad("bad_action", 400, "action must be delete, enable, disable, toggle, scope, restore or purge");
      if (body.action === "scope" && body.bots === undefined)
        return bad("bad_args", 400, "scope needs bots (send [] to clear the scope on purpose)");
      if (body.action !== "scope" && body.bots !== undefined)
        return bad("bad_args", 400, "bots only applies to action scope");
      const c = store.collectionAction(user, dec47(colMatch[1]!), String(body.action ?? ""),
        { bots: Array.isArray(body.bots) ? body.bots.filter((x): x is string => typeof x === "string") : [] }); /* loopcont38 */
      return c ? { status: 200, json: { ok: true, collection: c } } : bad("collection_not_found", 404);
    }
    if (method === "POST" && rest === "/kb/ingest") {
      const st47 = strict47(["collection","collectionId","title","text","source","idempotencyKey","clientMsgId","bot"]); if (st47) return st47;
      if (typeof body.text !== "string" || (body.title !== undefined && typeof body.title !== "string"))
        return bad("bad_args", 400, "kb ingest needs text (string) and a string title");
      /* loop56: source:5 was silently dropped (provenance lost). */
      if (body.source !== undefined && typeof body.source !== "string")
        return bad("bad_args", 400, "source must be a string (omit it for no source label)");
      /* loop71 P3: collection+collectionId differing silently
         first-won — the doc landed in the other collection. */
      if (body.collection !== undefined && body.collectionId !== undefined
          && body.collection !== body.collectionId)
        return bad("bad_args", 400, "collection and collectionId disagree; send one");
      const coll41 = body.collection ?? body.collectionId;
      if (coll41 !== undefined && (typeof coll41 !== "string" || !coll41.trim()))
        return bad("bad_args", 400, "collection must be a non-empty name (omit it for Default)"); /* loopcont41 bug7 */
      const r = await store.ingest(user, {
        collection: typeof coll41 === "string" ? coll41 : "Default",
        title: String(body.title ?? ""), text: body.text,
        source: typeof body.source === "string" ? body.source : "",
        deferEmbedding: true, /* loopcont44: short docs too — saturated embed queue 502d after the doc had landed */
      });
      /* loopcont47: omitted collection lands in Default — stated. */
      return remember41({ status: 200, json: { ok: true, ...r,
        ...(coll41 === undefined ? { collectionDefaulted: true,
          warning: [r.warning, "no collection was given, so the document landed in \"Default\""].filter(Boolean).join("; ") } : {}) } });
    }
    if (method === "POST" && rest === "/kb/search") {
      const st47 = strict47(["query","collection","topK","bot"]); if (st47) return st47;
      if (body.collection !== undefined && typeof body.collection !== "string") return bad("bad_args", 400, "collection must be a collection name (string) or omitted — a non-string used to silently search everything");
      if (typeof body.query !== "string") return bad("bad_args", 400, "query must be a string");
      if (body.topK !== undefined && typeof body.topK !== "number") return bad("bad_args", 400, "topK must be a whole number between 1 and 12");
      const res45 = await store.searchKb(user, body.query, {
        ...(typeof body.collection === "string" ? { collection: body.collection } : {}),
        ...(typeof body.topK === "number" ? { topK: body.topK } : {}),
        /* loopcont39: HTTP search must honour per-assistant scope too
           (only the kb_search tool passed botId before). */
        ...(actor.botId ? { botId: actor.botId } : {}),
      });
      /* loopcont45: degraded rides the HTTP face in the same shape. */
      return { status: 200, json: { ok: true, citations: res45.hits.map((h) => ({ ...h, title: h.docTitle })), /* loopcont51 */
        degraded: res45.degraded, pendingChunks: res45.pendingChunks,
        truncated: res45.truncated, scannedChunks: res45.scannedChunks, totalChunks: res45.totalChunks } };
    }
    const docMatch = /^\/kb\/docs\/([^/]+)$/.exec(rest);
    if (method === "POST" && docMatch) {
      const st67 = strict47(["action", "bot"]); if (st67) return st67; /* loop67: unknown fields were silently ignored here */
      const act47 = String(body.action ?? "");
      if (act47 === "restore") /* loopcont47 delete-undo */
        return store.restoreDoc47(user, dec47(docMatch[1]!))
          ? { status: 200, json: { ok: true, restored: true } } : bad("doc_not_found", 404);
      if (act47 === "purge") /* loopcont48 trash permanent delete */
        return store.purgeKbDoc48(user, dec47(docMatch[1]!))
          ? { status: 200, json: { ok: true, purged: true } } : bad("doc_not_found", 404);
      if (act47 !== "delete") return bad("bad_action", 400, "action must be delete, restore or purge");
      return store.deleteDoc(user, dec47(docMatch[1]!))
        ? { status: 200, json: { ok: true } } : bad("doc_not_found", 404);
    }
    if (method === "POST" && rest === "/kb/ingest-file") { /* loopcont38 binary direct */
      const st47 = strict47(["collection","title","filename","contentBase64","idempotencyKey","clientMsgId","bot"]); if (st47) return st47;
      if (body.collection !== undefined && typeof body.collection !== "string") return bad("bad_args", 400, "collection must be a collection name (string) or omitted");
      /* loop67 P3: title:123 silently became the filename (live),
         filename/contentBase64 numbers coerced via String(). */
      if (body.title !== undefined && typeof body.title !== "string")
        return bad("bad_args", 400, "title must be a string (omit it to use the filename)");
      if (body.filename !== undefined && typeof body.filename !== "string")
        return bad("bad_args", 400, "filename must be a string");
      if (body.contentBase64 !== undefined && typeof body.contentBase64 !== "string")
        return bad("bad_args", 400, "contentBase64 must be a base64 string");
      const filename = String(body.filename ?? "");
      const b64 = String(body.contentBase64 ?? "");
      if (!filename || !b64) return bad("filename_and_content_required", 400, "filename and contentBase64 are required; nothing was indexed");
      const bytes = decodeBase64Strict42(b64); /* loopcont42 bad base64 used to index garbage */
      if (!bytes) return bad("bad_args", 400, "contentBase64 is not valid base64; nothing was indexed");
      if (bytes.length > 6 * 1024 * 1024) return bad("file_too_large", 400, "file is over the 6MB limit; nothing was indexed");
      const text = extractKbFile38(filename, bytes);
      if (!text.trim()) return bad("extract_failed", 400, "could not extract text from that file (empty, unsupported or corrupt); nothing was indexed");
      const r = await store.ingest(user, {
        collection: body.collection === undefined ? "Default" : String(body.collection), /* loopcont41 empty refuses in store */
        title: typeof body.title === "string" ? body.title : filename.slice(0, 200), text, source: filename,
        deferEmbedding: true, /* loopcont44 */
      });
      return remember41({ status: 200, json: { ok: true, ...r, extractedChars: text.length,
        ...(body.collection === undefined ? { collectionDefaulted: true,
          warning: [r.warning, "no collection was given, so the document landed in \"Default\""].filter(Boolean).join("; ") } : {}) } });
    }
    if (method === "POST" && rest === "/hooks") { /* loopcont38 */
      const st47 = strict47(["event","toolPattern","argContains","decision","reason","bot"]); if (st47) return st47;
      const hook50 = store.createHook(user, body);
      const warn50 = /^\*+$/.test(hook50.toolPattern) && hook50.decision === "deny" && !hook50.argContains
        ? `WARNING: toolPattern "${hook50.toolPattern}" with deny and no argContains blocks ALL tools; delete this rule to undo.` : ""; /* loopcont51 ** parity */
      return { status: 200, json: { ok: true, hook: hook50, ...(warn50 ? { warning: warn50 } : {}) } };
    }
    const hookMatch = /^\/hooks\/([^/]+)$/.exec(rest);
    if (method === "POST" && hookMatch) {
      const st47 = strict47(["action","bot"]); if (st47) return st47;
      if (!["delete", "enable", "disable", "toggle"].includes(body.action as string)) /* loop71 */
        return bad("bad_action", 400, "action must be delete, enable, disable or toggle");
      const h = store.hookAction(user, dec47(hookMatch[1]!), String(body.action ?? ""));
      return h ? { status: 200, json: { ok: true, hook: h } } : bad("hook_not_found", 404);
    }
    if (method === "POST" && rest === "/figma-pat") { /* loopcont44 */
      const st67 = strict47(["action", "credential", "bot"]); if (st67) return st67; /* loop67: unknown fields silently ignored */
      if (!figmaPat44) return bad("figma_pat_unavailable", 503, "Figma token storage is not available on this deployment");
      const act44 = String(body.action ?? "status");
      /* loopcont45: vault unavailable/locked/corrupt is a loud 503
         on every action — status used to 500 or lie "not
         configured", clear used to fake success while the token
         stayed on disk and revived after vault repair. */
      try {
        if (act44 === "status")
          return { status: 200, json: { ok: true, configured: figmaPat44.configured(user) } };
        if (act44 === "clear") {
          if (!figmaPat44.clear(user))
            return bad("figma_pat_unavailable", 503, "the credential vault is unavailable; the token was NOT cleared");
          return { status: 200, json: { ok: true, configured: false } };
        }
        if (act44 === "set") {
          const pat44 = typeof body.credential === "string" ? body.credential.trim() : "";
          if (pat44.length < 10 || pat44.length > 512 || /\s/.test(pat44))
            return bad("bad_args", 400, "credential must be a Figma personal access token (no spaces)");
          if (!figmaPat44.set(user, pat44))
            return bad("figma_pat_unavailable", 503, "the credential vault is unavailable; the token was not saved");
          /* loopcont45 (test R): shape hint, not a hard block —
             current Figma PATs start with figd_; warn on anything
             else so a paste mistake surfaces now, not at call time. */
          return { status: 200, json: { ok: true, configured: true,
            ...(pat44.startsWith("figd_") ? {}
              : { warningCode: "figma_pat_shape",
                  warning: "saved, but this does not look like a Figma PAT (they usually start with figd_); check you pasted the right token" }) } };
        }
      } catch {
        return bad("figma_pat_unavailable", 503, "the credential vault is unavailable; token state unknown — nothing was changed");
      }
      return bad("bad_action", 400, "action must be status, set or clear");
    }
    if (method === "POST" && rest === "/prefs") {
      const st47 = strict47(["notifyEnabled","quietStart","quietEnd","tzOffsetMin","bot"]); if (st47) return st47;
      /* loop71 P3: empty prefs patch answered 200 (live) — a save
         that saved nothing read as success. */
      if (body.notifyEnabled === undefined && body.quietStart === undefined
          && body.quietEnd === undefined && body.tzOffsetMin === undefined)
        return bad("bad_args", 400, "nothing to save; send notifyEnabled, quietStart, quietEnd or tzOffsetMin");
      if (body.notifyEnabled !== undefined && typeof body.notifyEnabled !== "boolean") return bad("bad_args", 400, "notifyEnabled must be true or false");
      const quietOk48 = (v: unknown) => typeof v === "string" && (v === "" || /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
      if (body.quietStart !== undefined && !quietOk48(body.quietStart)) return bad("bad_args", 400, "quietStart must be HH:MM (00:00-23:59) or empty");
      if (body.quietEnd !== undefined && !quietOk48(body.quietEnd)) return bad("bad_args", 400, "quietEnd must be HH:MM (00:00-23:59) or empty");
      /* loop56: tzOffsetMin 99999 silently clamped to 840 and 330.5
         silently truncated — the saved offset was not the sent one. */
      if (body.tzOffsetMin !== undefined && (typeof body.tzOffsetMin !== "number" || !Number.isInteger(body.tzOffsetMin) || body.tzOffsetMin < -720 || body.tzOffsetMin > 840))
        return bad("bad_args", 400, "tzOffsetMin must be a whole number of minutes between -720 and 840 (e.g. 480 for UTC+8)");
      const prefs = store.setPrefs(user, {
        ...(typeof body.notifyEnabled === "boolean" ? { notifyEnabled: body.notifyEnabled } : {}),
        ...(typeof body.quietStart === "string" ? { quietStart: body.quietStart } : {}),
        ...(typeof body.quietEnd === "string" ? { quietEnd: body.quietEnd } : {}),
        ...(typeof body.tzOffsetMin === "number" ? { tzOffsetMin: body.tzOffsetMin } : {}),
      });
      /* loop56: a half-set quiet window (start without end) is
         inactive downstream but displayed as set — say so instead
         of a bare success. Incremental saves stay allowed. */
      const quietHalf56 = booleanValue(prefs.quietStart) !== booleanValue(prefs.quietEnd);
      /* loop57: start === end is also inactive downstream
         (quietUntil returns null) but saved without a word. */
      const quietEqual57 = booleanValue(prefs.quietStart) && prefs.quietStart === prefs.quietEnd;
      return { status: 200, json: { ok: true, prefs,
        ...(quietHalf56 ? { warning: "quiet hours need both a start and an end; with only one set they stay inactive" }
          : quietEqual57 ? { warning: "quiet hours start and end are the same; they stay inactive" } : {}) } };
    }
    return bad("not-found", 404);
  } catch (e) {
    if (e instanceof ToolError)
      return { status: e.code === "not-found" ? 404 : 400,
        json: { ok: false, error: e.code === "not-found" ? "not_found" : "bad_args", message: e.message.slice(0, 300) } };
    /* loopcont47: internal detail (DB/path text) stays server-side. */
    console.error("[personal] unhandled", e instanceof Error ? e.message : e);
    return { status: 500, json: { ok: false, error: "personal_failed",
      message: "the personal-data service hit an internal error; nothing was changed — retry in a moment" } };
  } finally {
    if (releaseIdem43) releaseIdem43(); /* loopcont43 wake same-key waiters */
  }
}
