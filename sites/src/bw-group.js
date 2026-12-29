// BW group (BW 群 P1, 2026-11-28; design: goals/agent/hidden_files/
// bw-group-design-2026-11-28.md) — the account-private multi-agent
// orchestration room on the chat workbench.
//
// The group is a SITE-LAYER orchestration surface, not a new execution
// surface: members do their work on the existing rails — a named
// member's task is a hosted run admitted through the ext run service
// (createExtRunService.startRun: same quota pool, same band clamp,
// same billing admission, same settlement), and a commander's
// sub-dispatch rides the framework's own delegate_to_agent inside its
// run (AGT-2D, framework chain gates). This module owns only the
// roster (bw_group_members, a projection of hosted_bots), the routing
// (mentions / @all / unaddressed), the presentation ledger
// (bw_group_messages: task cards + results hung on chain ids), and the
// group context extraction. Approvals NEVER surface here: a member run
// that parks on an approval shows as a waiting task card, and the card
// itself lives on the owner's existing approval faces.
//
// Hard rules baked in (design §1.3/§2.2/§3.4):
//   - the owner member row is written once at group creation and no
//     write path in this module ever modifies it (updateBwGroupMember
//     refuses owner rows outright);
//   - @所有人 is an announcement channel: directive content becomes
//     the group rules + platform-built zero-token receipts; content
//     carrying a task is handed to the commander (or the duty agent),
//     NEVER fanned out to every member;
//   - members cannot speak in the flow on their own: the only
//     member-attributed rows are task cards, results, status and
//     receipts, all written by this router;
//   - one account, one group (bw_groups.owner_user_id UNIQUE).
//
// Sensitive-frame gate (五官 Q8 consumption wiring, 2026-11-29; design
// senses-eye-mouth-design-2026-11-28 §2.7/Q8): a frame from a
// sensitive source (screen/camera/phone) may enter this room's shared
// context ONLY under an explicit per-group, per-source grant in the
// framework's grant ledger. The ledger lives framework-side and this
// module reads it through the ext run service's sensesGroupGrants
// (faces GET /api/senses/grants) — the site keeps NO second ledger.
// The gate sits in dispatchGroupTask, the one seam every composed
// context leaves through: sensitive frames with no matching grant are
// withheld (never written into the task text, so the queued
// re-admission path can never smuggle them in later), an unreachable
// or malformed ledger fails closed the same way, and every verdict is
// traced (task-card meta + a room system line + the audit book) and
// reported on the dispatch result. Non-sensitive frames (file/
// browser) and frame-less dispatches never touch the ledger read, so
// existing group behavior is unchanged.
import { createHash, randomBytes } from 'node:crypto';
import { audit } from './db.js';
import { billingState, siteSubject, CREDIT_USD } from './billing.js';
import { extRunDeps } from './ext-run-registry.js'; // decouple D4 inversion (was hosted.js)
import { cleanDisplayName, truncateChars } from './name-clean.js';
import { pick } from './i18n.js'; /* loopcont33 */

export const BW_GROUP_DEFAULT_NAME = 'BW 群';
const RULES_MAX_CHARS = 1000;
const GROUP_NAME_MAX_CHARS = 40;
const MESSAGE_MAX_CHARS = 20000;
const SUMMARY_MAX_CHARS = 2400;
const TERMINAL_STATES = new Set(['completed', 'failed', 'canceled']);
const OPEN_STATES = new Set(['queued', 'admitting', 'running', 'waiting_approval', 'waiting_input']);
const bwgSendNonces107 = new Map(); /* loopnight107: clientNonce -> {at, promise} send dedupe */
const bwgRedispatch130 = new Map(); /* loop130: user:group:task -> {at, promise} redispatch dedupe */
// The ext run service's state vocabulary → the group's task-card
// vocabulary (design §2.4/§4.2: the group only ever shows a wait).
const STATE_MAP = {
  queued: 'queued', running: 'running',
  awaiting_approval: 'waiting_approval', awaiting_input: 'waiting_input',
  completed: 'completed', failed: 'failed', canceled: 'canceled',
};
// @所有人 carrying an explicit task is routed to the commander instead
// of becoming rules text (design §2.2). The split is a documented
// heuristic: an imperative task verb anywhere in the body marks it as
// work; anything else is an announcement (rules). Deliberately small
// and bilingual — the two shapes the owner actually uses.
const TASK_VERB_RE = /(帮我|请你|请|去做|做一|写一|查一|算一|分析|生成|整理|翻译|统计|处理|执行|审核|修改|准备|汇总|收集|make|write|check|analy[sz]e|generate|translate|calculate|process|review|prepare|draft|collect|summar)/i;

const knob = (v, dflt) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : dflt);
/* loop103: member names/descriptions/refs come from registries and
   cached cards — a newline in any of them forged extra roster /
   discipline lines in the commander context (and extra rows in
   candidate lists). Everything that lands on one composed line is
   flattened to one line here, at the seam that composes it. */
const cleanLine103 = (v, max = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const hasCtrl103 = (v) => /[\u0000-\u001f\u007f\u2028\u2029]/.test(String(v ?? ''));
const refTail103 = (ref) => cleanLine103(String(ref || '').slice(-6), 6) || 'x';
// Group chain budget (design §3.4, amended by the user ruling of
// 2026-11-28 20:01): the cap is NOT a hard-coded constant — it is an
// owner-editable group setting. bw_groups.chain_budget_credits holds
// the override (NULL = deployment default: cfg knob, itself defaulting
// to 25 credits/chain); the settings face accepts integers in
// [MIN, MAX] and null restores the default.
export const BW_GROUP_CHAIN_BUDGET_MIN = 1;
export const BW_GROUP_CHAIN_BUDGET_MAX = 200;
export const BW_GROUP_CHAIN_BUDGET_DEFAULT = 25;
export function groupChainBudgetDefault(cfg) {
  /* loop103: a cfg knob of 1e308 was a literally unbounded chain
     budget; the deployment default obeys the same [MIN, MAX] the
     settings face enforces on the owner override. */
  const n103 = Math.floor(knob(cfg?.bwGroupChainBudgetCredits, BW_GROUP_CHAIN_BUDGET_DEFAULT));
  return n103 >= BW_GROUP_CHAIN_BUDGET_MIN ? Math.min(BW_GROUP_CHAIN_BUDGET_MAX, n103) : BW_GROUP_CHAIN_BUDGET_DEFAULT;
}
export function groupChainBudgetCredits(cfg, group) {
  const own = Number(group?.chain_budget_credits);
  if (Number.isInteger(own) && own >= BW_GROUP_CHAIN_BUDGET_MIN && own <= BW_GROUP_CHAIN_BUDGET_MAX) return own;
  return groupChainBudgetDefault(cfg);
}
const sha256hex = (s) => createHash('sha256').update(String(s)).digest('hex');
// Rough token estimate for the context ceiling: CJK-heavy text runs
// about 1 token per 1.5 chars, latin about 1 per 4 — 1.7 is the
// conservative middle this codebase's other caps use as a yardstick.
// It only ever TRIMS context; it never gates money.
export const estimateTokens = (text) => Math.ceil(String(text || '').length / 1.7);

const svcByDb = new WeakMap();
function svc(db, cfg) {
  let s = svcByDb.get(db);
  if (!s) { s = extRunDeps().createExtRunService({ db, cfg }); svcByDb.set(db, s); }
  return s;
}
export const groupClientId = (groupId) => `bwgroup:${Number(groupId)}`;

// ── sensitive-frame gate (Q8) ──────────────────────────────────────
// Source taxonomy mirrors the framework's VisualSourceKind
// (visual-buffer.ts): file/browser are ordinary sources; screen/
// camera/phone are the sensitive ones (the pushed sources). A frame
// descriptor is { ref, sourceKind, sourceId? } — sourceId defaults to
// the kind, matching the framework's pushed-source ids. The grant key
// for a room is its run-lineage identity (groupClientId): the same
// string the framework already sees as this group's clientId on every
// group run, and the groupId a group grant must be registered under.
export const FRAME_SOURCE_KINDS = new Set(['file', 'browser', 'screen', 'camera', 'phone']);
export const SENSITIVE_FRAME_KINDS = new Set(['screen', 'camera', 'phone']);
export const GROUP_FRAMES_MAX = 8;

export function normalizeGroupFrames(frames) {
  const out = [];
  let dropped = 0;
  if (!Array.isArray(frames)) return { frames: out, dropped };
  if (frames.length > GROUP_FRAMES_MAX) dropped += frames.length - GROUP_FRAMES_MAX;
  const seen103 = new Set();
  for (const f of frames.slice(0, GROUP_FRAMES_MAX)) {
    const ref = f && typeof f.ref === 'string' ? f.ref.trim().slice(0, 512) : '';
    /* loop103: a newline in ref/sourceId forged extra lines in the
       [群共享画面] block; control characters drop the frame, and an
       exact duplicate descriptor is admitted once. */
    if (!ref || hasCtrl103(ref) || (f && typeof f.sourceId === 'string' && hasCtrl103(f.sourceId))) { dropped += 1; continue; }
    const kind = f && typeof f.sourceKind === 'string' ? f.sourceKind.trim().toLowerCase() : '';
    const named = FRAME_SOURCE_KINDS.has(kind);
    const sourceId = f && typeof f.sourceId === 'string' && f.sourceId.trim()
      ? f.sourceId.trim().slice(0, 128)
      : (named ? kind : '');
    // An unrecognized kind is treated as sensitive: the gate never
    // waves through a source it cannot name.
    const sensitive = !named || SENSITIVE_FRAME_KINDS.has(kind);
    const dupKey103 = ref + '\u0000' + sourceId;
    if (seen103.has(dupKey103)) { dropped += 1; continue; }
    seen103.add(dupKey103);
    out.push({ ref, sourceKind: named ? kind : 'unknown', sourceId, sensitive });
  }
  return { frames: out, dropped };
}

// The framework's groupFrameAllowed semantics, applied to the ledger
// rows read through the faces face: an exact (group, source) row or
// nothing — no wildcard, no inheritance from source-enable grants.
export function groupFrameAllowed(grants, groupKey, sourceId) {
  return Array.isArray(grants)
    && grants.some((g) => g && g.groupId === groupKey && g.sourceId === sourceId);
}

// Filter one dispatch's candidate frames. The ledger is read at most
// once per dispatch and ONLY when a sensitive frame is present; any
// read failure withholds every sensitive frame (fail-closed) with the
// reason on the verdict — the dispatch itself still goes out, the
// frames simply never enter the shared context.
async function gateGroupFrames(db, cfg, user, group, member, rawFrames) {
  const { frames, dropped } = normalizeGroupFrames(rawFrames);
  const admitted = [];
  const withheld = [];
  if (!frames.some((f) => f.sensitive)) {
    for (const f of frames) admitted.push({ ref: f.ref, sourceId: f.sourceId, sensitive: false });
    return { admitted, withheld, dropped, ledgerRead: false };
  }
  const res = await svc(db, cfg).sensesGroupGrants(user.id, member.agentRef);
  if (!res.ok) {
    for (const f of frames) {
      if (f.sensitive) withheld.push({ ref: f.ref, sourceId: f.sourceId, reason: 'grant_check_unavailable' });
      else admitted.push({ ref: f.ref, sourceId: f.sourceId, sensitive: false });
    }
    // The failure class rides the verdict so the audit trail can tell
    // a dead ledger (http:500 / transport:0) from a malformed one —
    // the withholding itself is identical either way (fail-closed).
    return { admitted, withheld, dropped, ledgerRead: false, checkNote: `${res.cause || 'unavailable'}:${res.status ?? ''}` };
  }
  const key = groupClientId(group.id);
  for (const f of frames) {
    if (!f.sensitive) { admitted.push({ ref: f.ref, sourceId: f.sourceId, sensitive: false }); continue; }
    if (f.sourceId && groupFrameAllowed(res.groups, key, f.sourceId)) {
      admitted.push({ ref: f.ref, sourceId: f.sourceId, sensitive: true });
    } else {
      withheld.push({ ref: f.ref, sourceId: f.sourceId, reason: f.sourceId ? 'no_group_grant' : 'unknown_source' });
    }
  }
  return { admitted, withheld, dropped, ledgerRead: true };
}

// The chain id the ext run service will derive for a group chain —
// the same formula as its deriveChainId (subject + clientId +
// chainRef), computed here so the router can stamp task cards and
// read the settled bucket before admission returns. startRun's own
// record is re-read after admission and wins on any mismatch.
export function deriveGroupChainId(userId, groupId, chainRef) {
  return `chn_${sha256hex(`ref:${siteSubject(userId)}:${groupClientId(groupId)}:${chainRef}`).slice(0, 32)}`;
}
export function groupChainSettledCredits(db, chainId) {
  if (!chainId) return 0;
  const r = db.prepare(`SELECT COALESCE(SUM(cost_usd), 0) AS c FROM credit_ledger WHERE chain_id = ? AND kind IN ('run_charge', 'payg_charge')`).get(chainId);
  return (Number(r?.c) || 0) / CREDIT_USD;
}

// ── group lifecycle ────────────────────────────────────────────────

export function getBwGroup(db, userId) {
  return db.prepare('SELECT * FROM bw_groups WHERE owner_user_id = ?').get(Number(userId)) || null;
}

function insertSystem(db, groupId, meta) {
  db.prepare(`INSERT INTO bw_group_messages (group_id, sender_kind, sender_ref, kind, body, meta_json, created_at)
    VALUES (?, 'system', '', 'system', '', ?, ?)`)
    .run(groupId, JSON.stringify(meta || {}), Date.now());
}

// loop98 (Liam device report): one visible robot, group opened with
// 20+ members, nobody picked. Three compounding causes, all here:
// (1) the group auto-created itself (first bot / oauth / external /
//     backfill-on-view) with no member choice at all;
// (2) this sync auto-joined EVERY hosted_bots row — including
//     soft-deleted tombstones (deleted_at set, hidden from the bot
//     list) — and syncExternalMembers auto-joined every external
//     agent, disabled/unreachable included;
// (3) the member count was members.length over ALL rows (owner +
//     left + disabled + unreachable + excluded).
// Fixed口径: creating a group picks members first and only the
// picked join; sync only RETIRES members whose bot was deleted or
// vanished (rows kept, never deleted); the counted members are the
// owner plus active, non-excluded bot/external rows — the same rule
// for the slot, the group head and the settings drawer.
export function isCountedGroupMember98(m) {
  if (!m) return false;
  const kind = m.member_kind || m.kind;
  if (kind === 'owner') return true;
  return m.status === 'active' && m.role !== 'excluded';
}
export function liveBotRows98(db, userId) {
  return db.prepare(`SELECT local_bot_id, display_name FROM hosted_bots
    WHERE user_id = ? AND deleted_at IS NULL
    ORDER BY created_at ASC, local_bot_id ASC`).all(Number(userId));
}
function liveBotRefs98(db, userId) {
  const refs = new Set();
  for (const row of liveBotRows98(db, userId)) {
    const ref = extRunDeps().ensureBotRef(db, Number(userId), row.local_bot_id);
    if (ref) refs.add(ref);
  }
  return refs;
}
// The candidate pool a member picker may offer: live bots only
// (deleted tombstones and the registry's placeholder default row
// never appear) plus delegable external partners (enabled with a
// cached card; disabled/unreachable cannot work in the room).
export async function groupCandidates98(db, cfg, user) {
  const rows = liveBotRows98(db, user.id);
  let regNames = new Map();
  try {
    const reg = await svc(db, cfg).registryRows(user.id);
    regNames = new Map((reg || []).map((r) => [r.agentRef, r.name]));
  } catch { /* names fall back to the book below */ }
  const candidates = [];
  /* loop102-gate (pick-not-type): one candidate per kind:ref — a
     duplicated registry/bot row must never render as two identical
     pick rows or join twice. First occurrence wins. */
  const seen102 = new Set();
  const push102 = (c) => {
    const key = c.kind + ':' + c.ref;
    if (!c.ref || seen102.has(key)) return;
    seen102.add(key); candidates.push(c);
  };
  for (const row of rows) {
    const ref = extRunDeps().ensureBotRef(db, Number(user.id), row.local_bot_id);
    /* loop103: a candidate whose ref the pick itself would refuse
       (>256 / control chars) rendered as an unpickable row and the
       whole pick then failed as no_members_selected. */
    if (!ref || ref.length > 256 || hasCtrl103(ref)) continue;
    const name = (row.display_name && String(row.display_name).trim())
      || regNames.get(ref) || row.local_bot_id;
    push102({ kind: 'bot', ref, localBotId: row.local_bot_id, name: cleanLine103(name, 120) || row.local_bot_id });
  }
  const ext = await svc(db, cfg).externalAgents(user.id).catch(() => ({ ok: false }));
  if (ext && ext.ok) {
    for (const a of ext.agents || []) {
      if (a.delegable && typeof a.ref === 'string' && a.ref.length <= 256 && !hasCtrl103(a.ref)) {
        push102({ kind: 'external', ref: a.ref, name: cleanLine103(a.name, 120) || a.ref,
          description: cleanLine103(a.description, 200) });
      }
    }
  }
  return { candidates, externalUnavailable: !(ext && ext.ok) };
}
export function normalizeGroupSelection98(raw) {
  /* loop103: an unbounded selection array (100k entries probed)
     made validate walk the whole list against the candidate pool. */
  if (!Array.isArray(raw) || raw.length > 500) return null;
  const seen = new Set(); const out = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') return null;
    const kind = item.kind; const ref = typeof item.ref === 'string' ? item.ref.trim() : '';
    if ((kind !== 'bot' && kind !== 'external') || !ref || ref.length > 256 || hasCtrl103(ref)) return null;
    const key = kind + ':' + ref;
    if (!seen.has(key)) { seen.add(key); out.push({ kind, ref }); }
  }
  return out;
}
export async function validateGroupSelection98(db, cfg, user, selection) {
  const { candidates } = await groupCandidates98(db, cfg, user);
  const byKey = new Map(candidates.map((c) => [c.kind + ':' + c.ref, c]));
  const selected = [];
  for (const s of selection) {
    const c = byKey.get(s.kind + ':' + s.ref);
    if (!c) return { error: 'invalid_member_selection' };
    selected.push(c);
  }
  return { selected };
}
// Exact roster from an explicit pick: picked rows become active
// members, every other bot/external row retires to 'left' (kept,
// not deleted), a commander outside the pick vacates. Owner row is
// ensured here and never retired.
export function applyGroupSelection98(db, group, selected, { silent = false } = {}) {
  /* loop103: duplicate picks threw UNIQUE mid-apply leaving a
     half-applied roster; dedupe + kind-filter up front and apply
     under a savepoint so a failure changes nothing. */
  const seenApply103 = new Set();
  selected = (Array.isArray(selected) ? selected : []).filter((c) => {
    if (!c || (c.kind !== 'bot' && c.kind !== 'external') || typeof c.ref !== 'string' || !c.ref) return false;
    const k = c.kind + ':' + c.ref;
    if (seenApply103.has(k)) return false;
    seenApply103.add(k); return true;
  });
  db.exec('SAVEPOINT apply103');
  try {
  const now = Date.now();
  db.prepare(`INSERT OR IGNORE INTO bw_group_members (group_id, member_kind, member_ref, role, status, joined_at)
    VALUES (?, 'owner', ?, 'owner', 'active', ?)`)
    .run(group.id, String(group.owner_user_id), now);
  const picked = new Set(selected.map((c) => c.kind + ':' + c.ref));
  const rows = db.prepare('SELECT * FROM bw_group_members WHERE group_id = ?').all(group.id);
  const byKey = new Map(rows.map((m) => [m.member_kind + ':' + m.member_ref, m]));
  for (const c of selected) {
    const cur = byKey.get(c.kind + ':' + c.ref);
    if (!cur) {
      db.prepare(`INSERT INTO bw_group_members (group_id, member_kind, member_ref, role, status, joined_at)
        VALUES (?, ?, ?, 'member', 'active', ?)`).run(group.id, c.kind, c.ref, now);
      if (!silent) insertSystem(db, group.id, { sys: 'member_joined', ref: c.ref });
    } else if (cur.status !== 'active' || cur.role === 'excluded') {
      db.prepare(`UPDATE bw_group_members SET status = 'active', left_at = NULL,
        role = CASE WHEN role = 'commander' THEN 'commander' ELSE 'member' END WHERE id = ?`).run(cur.id);
      if (!silent) insertSystem(db, group.id, { sys: 'member_joined', ref: c.ref });
    }
  }
  for (const m of rows) {
    if (m.member_kind === 'owner' || picked.has(m.member_kind + ':' + m.member_ref)) continue;
    if (m.status === 'left' && m.role !== 'commander') continue;
    const wasCounted = isCountedGroupMember98(m);
    db.prepare(`UPDATE bw_group_members SET status = 'left', left_at = ?, role = 'member' WHERE id = ?`)
      .run(now, m.id);
    if (!silent && wasCounted) insertSystem(db, group.id, { sys: 'member_left', ref: m.member_ref });
  }
  const fresh = getBwGroup(db, group.owner_user_id) || group;
  if (fresh.commander_member_id) {
    const cmd = db.prepare('SELECT * FROM bw_group_members WHERE id = ?').get(Number(fresh.commander_member_id));
    /* loop103: a picked-back excluded commander resumed as role
       'member' while the pointer kept routing commander work. */
    if (!cmd || !picked.has(cmd.member_kind + ':' + cmd.member_ref) || cmd.status !== 'active' || cmd.role !== 'commander') {
      db.prepare('UPDATE bw_groups SET commander_member_id = NULL WHERE id = ?').run(group.id);
      group.commander_member_id = null;
    }
  }
  const applied103 = db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? ORDER BY id ASC').all(group.id);
  db.exec('RELEASE apply103');
  return applied103;
  } catch (e) {
    try { db.exec('ROLLBACK TO apply103'); db.exec('RELEASE apply103'); } catch { /* keep original */ }
    throw e;
  }
}
export function addGroupMember98(db, group, candidate) {
  const now = Date.now();
  const cur = db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? AND member_kind = ? AND member_ref = ?')
    .get(group.id, candidate.kind, candidate.ref);
  if (!cur) {
    db.prepare(`INSERT INTO bw_group_members (group_id, member_kind, member_ref, role, status, joined_at)
      VALUES (?, ?, ?, 'member', 'active', ?)`).run(group.id, candidate.kind, candidate.ref, now);
    insertSystem(db, group.id, { sys: 'member_joined', ref: candidate.ref });
  } else if (cur.status !== 'active' || cur.role === 'excluded') {
    db.prepare(`UPDATE bw_group_members SET status = 'active', left_at = NULL,
      role = CASE WHEN role = 'commander' THEN 'commander' ELSE 'member' END WHERE id = ?`).run(cur.id);
    insertSystem(db, group.id, { sys: 'member_joined', ref: candidate.ref });
  }
  return db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? AND member_kind = ? AND member_ref = ?')
    .get(group.id, candidate.kind, candidate.ref);
}

// Reconcile EXISTING bot membership against the live book: a member
// whose bot was soft-deleted or vanished retires to 'left' (history
// kept), a departed commander vacates. Sync never adds or revives
// anyone — joining is an explicit pick (loop98).
export function syncBwGroupMembers(db, group, { silent = false } = {}) {
  const userId = Number(group.owner_user_id);
  const liveRefs = liveBotRefs98(db, userId);
  const members = db.prepare(`SELECT * FROM bw_group_members WHERE group_id = ? AND member_kind = 'bot'`).all(group.id);
  for (const m of members) {
    if (liveRefs.has(m.member_ref) || m.status === 'left') continue;
    db.prepare(`UPDATE bw_group_members SET status = 'left', left_at = ? WHERE id = ?`).run(Date.now(), m.id);
    void silent; /* loop98: silent retire, see above */
    if (Number(group.commander_member_id) === Number(m.id)) {
      db.prepare('UPDATE bw_groups SET commander_member_id = NULL WHERE id = ?').run(group.id);
      db.prepare(`UPDATE bw_group_members SET role = 'member' WHERE id = ?`).run(m.id);
      group.commander_member_id = null;
      insertSystem(db, group.id, { sys: 'commander_vacant', ref: m.member_ref });
    }
  }
  return db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? ORDER BY id ASC').all(group.id);
}

// ── T-215: external A2A partners as group members ─────────────────
// The group design always counted "connected external agents" as
// members, but until now no code path ever wrote an 'external' row:
// the roster only ever synced hosted_bots, so an external A2A agent
// the owner registered in /connectors was invisible in the room —
// the commander could not see it in the roster brief, and @-ing it
// matched nothing. This sync projects the account's framework-side
// external-agent registry (read through the ext run service; the
// site keeps no second registry) into member rows:
//   delegable (enabled + card cached) → active
//   enabled but card missing/failed   → unreachable
//   disabled in the registry          → disabled
//   gone from the registry            → left
// A registry read failure leaves every row untouched (last known
// roster stands) — a framework hiccup must never empty the room.
// External members can never be commander (updateBwGroupMember's
// commander_external_forbidden guard) and can never receive a group
// run directly: they have no framework run of their own here. The
// router hands owner tasks addressed to them to the commander (or
// the duty bot), whose run delegates via delegate_to_agent — the
// framework's own rail, approval gate included.
export async function syncExternalMembers(db, cfg, user, group) {
  const res = await svc(db, cfg).externalAgents(user.id);
  if (!res.ok) return null;
  /* loop103: duplicate registry rows — first wins, as in the
     candidate pool; a later disabled twin must not flip the row. */
  const agents = [];
  const seenAgents103 = new Set();
  for (const a of res.agents || []) {
    if (!a || typeof a.ref !== 'string' || !a.ref || seenAgents103.has(a.ref)) continue;
    seenAgents103.add(a.ref); agents.push(a);
  }
  const byRef = new Map(agents.map((a) => [a.ref, a]));
  const rows = db.prepare(`SELECT * FROM bw_group_members WHERE group_id = ? AND member_kind = 'external'`).all(group.id);
  const seen = new Set();
  for (const row of rows) {
    seen.add(row.member_ref);
    const a = byRef.get(row.member_ref);
    if (!a) {
      if (row.status !== 'left') {
        db.prepare(`UPDATE bw_group_members SET status = 'left', left_at = ? WHERE id = ?`).run(Date.now(), row.id);
        insertSystem(db, group.id, { sys: 'member_left', ref: row.member_ref });
      }
      continue;
    }
    // Owner-excluded externals stay out until explicitly re-added.
    if (row.role === 'excluded') continue;
    /* loop103 P1: a 'left' external row is an explicit pick-out
       (applyGroupSelection) or owner removal — this sync revived
       every delegable one back to active on the next view, undoing
       the owner's pick and re-counting them as a member. Left
       stays left until an explicit re-add/pick. */
    if (row.status === 'left') continue;
    const status = a.delegable ? 'active' : a.enabled ? 'unreachable' : 'disabled';
    if (row.status !== status) {
      db.prepare(`UPDATE bw_group_members SET status = ?, left_at = ? WHERE id = ?`)
        .run(status, status === 'left' ? Date.now() : null, row.id);
      if (status === 'active' && row.status === 'left') insertSystem(db, group.id, { sys: 'member_joined', ref: row.member_ref });
    }
  }
  // loop98: registering an external agent no longer auto-joins it;
  // it becomes a candidate the owner picks (groupCandidates98).
  void seen;
  return agents;
}

// Group creation (loop98, supersedes design §1.1's auto triggers):
// only an explicit manual create — which carries the owner's member
// pick — makes a group. The old auto triggers (first bot, oauth,
// external connection, backfill-on-view) return the existing group
// or null and create nothing, so nobody opens a room that already
// has 20+ unpicked members. The owner row is written here only;
// picked members are applied by applyGroupSelection98.
export function ensureBwGroup(db, userId, reason = '') {
  const uid = Number(userId);
  if (!uid) return null;
  const existing = getBwGroup(db, uid);
  if (reason !== 'manual') {
    if (existing && !existing.dissolved_at) { syncBwGroupMembers(db, existing); return existing; }
    return null;
  }
  if (existing && !existing.dissolved_at) { syncBwGroupMembers(db, existing); return existing; }
  if (existing && existing.dissolved_at) return existing; // dissolved stays dissolved; explicit re-create revives in the route
  const now = Date.now();
  try {
    db.prepare(`INSERT INTO bw_groups (owner_user_id, name, duty_default_enabled, created_at)
      VALUES (?, ?, 1, ?)`)
      .run(uid, BW_GROUP_DEFAULT_NAME, now);
  } catch { /* UNIQUE race: another trigger won; fall through to the read */ }
  const group = getBwGroup(db, uid);
  if (!group) return null;
  db.prepare(`INSERT OR IGNORE INTO bw_group_members (group_id, member_kind, member_ref, role, status, joined_at)
    VALUES (?, 'owner', ?, 'owner', 'active', ?)`)
    .run(group.id, String(uid), now);
  insertSystem(db, group.id, { sys: 'created' });
  audit(db, `user:${uid}`, 'bw_group_created', `group=${group.id} reason=${String(reason || '').slice(0, 40)}`);
  return group;
}

// Reading never creates the group (loop98): no group yet is the
// honest empty state, and the create entry asks for a member pick.
export function groupForView(db, userId) {
  const existing = getBwGroup(db, userId);
  if (existing) return existing.dissolved_at ? null : existing;
  return null;
}

// The single member-write seam. The owner row is system-fixed
// (design §1.3): any attempt to patch it — role, status, anything —
// is refused here, so no present or future caller can retire the
// owner by accident.
export function updateBwGroupMember(db, groupId, memberId, patch = {}) {
  /* loop103: patch null threw on `in`; memberId true/'1' addressed
     member 1 (the owner row); unknown fields beside a valid one
     were silently dropped. The seam refuses all three loudly. */
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return { error: 'invalid_patch' };
  if (Object.keys(patch).some((k) => k !== 'role' && k !== 'status')) return { error: 'invalid_patch' };
  if (!Number.isInteger(memberId) || memberId <= 0) return { error: 'member_not_found' };
  const row = db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? AND id = ?').get(groupId, memberId);
  if (!row) return { error: 'member_not_found' };
  if (row.member_kind === 'owner') return { error: 'owner_immutable' };
  /* loop130: an invalid role/status was silently dropped and an
     empty patch reported ok (audit written, nothing changed) —
     refuse loudly like every other settings face. */
  if ('role' in patch && !['member', 'commander', 'excluded'].includes(patch.role)) return { error: 'invalid_role' };
  if ('status' in patch && !['active', 'disabled', 'left', 'unreachable'].includes(patch.status)) return { error: 'invalid_status' };
  if (!('role' in patch) && !('status' in patch)) return { error: 'empty_patch' };
  const role = ['member', 'commander', 'excluded'].includes(patch.role) ? patch.role : null;
  const status = ['active', 'disabled', 'left', 'unreachable'].includes(patch.status) ? patch.status : null;
  /* loopnight28: PATCH could crown an external member commander
     (the commander endpoint forbids it) and could exclude/disable
     the sitting commander while the group pointer kept routing to
     them on reactivation. */
  if (role === 'commander' && row.member_kind !== 'bot') return { error: 'commander_must_be_bot' };
  /* loop103: PATCH could crown a left/disabled member — the
     pointer then routed (or sat vacant) on someone not in the
     room, and a later bare reactivation silently restored a
     commander nobody appointed in that state. Crowning requires
     the effective status to be active. */
  if (role === 'commander' && (status || row.status) !== 'active') return { error: 'member_not_active' };
  /* loop98: a soft-deleted bot cannot be patched back into the room;
     restoring the bot first makes it a candidate again. */
  if (status === 'active' && row.member_kind === 'bot'
    && !liveBotRefs98(db, db.prepare('SELECT owner_user_id FROM bw_groups WHERE id = ?').get(groupId)?.owner_user_id).has(row.member_ref)) {
    return { error: 'member_not_active' };
  }
  if (role) db.prepare('UPDATE bw_group_members SET role = ? WHERE id = ?').run(role, row.id);
  if (status) db.prepare('UPDATE bw_group_members SET status = ?, left_at = ? WHERE id = ?')
    .run(status, status === 'left' ? Date.now() : row.left_at, row.id);
  /* loop130: role and the group commander pointer are two sources
     for one fact — PATCH crowning a commander never moved the
     pointer (routing kept the old commander), and demoting the
     sitting commander to member left the pointer routing to them.
     Sync both directions here, the single write face. */
  if (role === 'commander') {
    const g130 = db.prepare('SELECT commander_member_id FROM bw_groups WHERE id = ?').get(groupId);
    if (g130 && g130.commander_member_id && Number(g130.commander_member_id) !== row.id) {
      db.prepare("UPDATE bw_group_members SET role = 'member' WHERE id = ? AND role = 'commander'")
        .run(Number(g130.commander_member_id));
    }
    db.prepare('UPDATE bw_groups SET commander_member_id = ? WHERE id = ?').run(row.id, groupId);
  }
  if (role === 'excluded' || role === 'member' || (status && status !== 'active')) {
    db.prepare('UPDATE bw_groups SET commander_member_id = NULL WHERE id = ? AND commander_member_id = ?')
      .run(groupId, row.id);
  }
  /* loop103: legacy rows can carry role 'commander' with a null
     pointer (crown+leave in one patch); reactivating such a row
     restores the pointer (demoting the sitting commander) so role
     and routing agree again instead of a phantom commander. */
  const after103 = db.prepare('SELECT * FROM bw_group_members WHERE id = ?').get(row.id);
  if (after103.role === 'commander' && after103.status === 'active') {
    const g103 = db.prepare('SELECT commander_member_id FROM bw_groups WHERE id = ?').get(groupId);
    if (g103 && Number(g103.commander_member_id || 0) !== row.id) {
      if (g103.commander_member_id) {
        db.prepare("UPDATE bw_group_members SET role = 'member' WHERE id = ? AND role = 'commander'")
          .run(Number(g103.commander_member_id));
      }
      db.prepare('UPDATE bw_groups SET commander_member_id = ? WHERE id = ?').run(row.id, groupId);
    }
  }
  return { ok: true, member: after103 };
}

// ── context extraction (design §2.5: four blocks, hard ceiling) ────

// Recent-events block: the rolling summary (built from task summaries
// at terminal time — never a separate model call) plus the last few
// flow lines for ordering. Trimmed FIRST when the ceiling bites.
function recentBlock(db, group, beforeId = 0) {
  const lines = [];
  /* loopcont33: a redispatch replays an OLD task — the rolling
     summary and newer flow lines belong to later messages and
     must not leak into its context (mz2: rerun answered the
     newest group message). beforeId bounds both. */
  if (!beforeId && group.summary_text) lines.push(group.summary_text);
  const last = beforeId
    ? db.prepare(`SELECT kind, sender_kind, body FROM bw_group_messages
        WHERE group_id = ? AND kind IN ('chat', 'result') AND id < ? ORDER BY id DESC LIMIT 5`).all(group.id, beforeId).reverse()
    : db.prepare(`SELECT kind, sender_kind, body FROM bw_group_messages
        WHERE group_id = ? AND kind IN ('chat', 'result') ORDER BY id DESC LIMIT 5`).all(group.id).reverse();
  for (const m of last) {
    const b = truncateChars(String(m.body || '').replace(/\s+/g, ' ').trim(), 120); /* loopnight23 */
    if (b) lines.push(`${m.sender_kind === 'owner' ? '群主' : '成员'}：${b}`);
  }
  return lines.join('\n');
}

export function buildGroupContext(db, cfg, group, { triggerText, mode, rosterLines = '', frameLines = '', contextBeforeId = 0 }) {
  const cap = Math.floor(knob(cfg?.bwGroupContextTokenCap, 2000)); /* loop103: cfg null threw */
  const trigger = String(triggerText || '');
  const rules = String(group.rules_text || '');
  let recent = recentBlock(db, group, Number(contextBeforeId) || 0); /* loopcont33 */
  // Budget order: trigger and rules are never trimmed (the rules cap
  // of 1000 chars is what keeps block 2 bounded); the recent block
  // absorbs the whole squeeze, down to nothing if needed. The frames
  // block is permission-gated content and is never trimmed either —
  // it counts toward the fixed budget like the roster does.
  const fixed = estimateTokens(trigger) + estimateTokens(rules) + estimateTokens(rosterLines) + estimateTokens(frameLines) + 220; // wrappers/discipline ≈ 220 tokens
  let recentBudget = Math.max(0, cap - fixed);
  while (recent && estimateTokens(recent) > recentBudget) {
    recent = recent.slice(0, Math.floor(recent.length * 0.7));
  }
  const rulesBlock = rules ? `[群规矩 · 第 ${group.rules_version} 版]\n${rules}` : '[群规矩]\n（暂无群规矩）';
  const recentBlockText = recent ? `[群近况]\n${recent}` : '[群近况]\n（暂无）';
  const framesPart = frameLines ? ['', frameLines] : [];
  if (mode === 'commander' || mode === 'dispatch') {
    const maxDispatch = Math.min(64, Math.max(1, Math.floor(knob(cfg?.bwGroupMaxDispatch, 8))));
    const maxRework = Math.min(10, Math.floor(knob(cfg?.bwGroupMaxRework, 2)));
    return [
      mode === 'dispatch' ? '[群调度 · 主人以 # 上交统筹]' : '[群指令 · 你是本群指挥官]',
      trigger,
      '',
      rulesBlock,
      '',
      recentBlockText,
      ...framesPart,
      '',
      '[成员名册 · 用 delegate_to_agent 按名字或 ref 分派]',
      rosterLines || '（暂无其他成员）',
      '',
      '[指挥纪律]',
      `- 按成员所长拆活分派；你自己能干完的就自己干，不必分派。子任务总数不超过 ${maxDispatch} 个。`,
      `- 验收每个子任务的结果：不合格就带具体修改意见打回重派，同一子任务最多打回 ${maxRework} 次；仍不合格就收下，并在汇总里如实标注「未达标」，不要再派。`,
      '- 委派深度有限：让成员尽量自己干完、不要再往下转派；被链闸拒绝时换路或在汇总里上报，不要反复硬撞。',
      '- 你无权审批：任何子任务在等审批时，在汇总里如实标注等待，不要代批、不要绕过。',
      '- 全部收齐后，只回一条汇总：结论 + 各成员产出要点 + 未决项。',
    ].join('\n');
  }
  if (mode === 'duty') {
    return [
      '[群消息 · 值班接话]',
      trigger,
      '',
      rulesBlock,
      '',
      recentBlockText,
      ...framesPart,
      '',
      '[值班纪律]',
      '- 直接回答或处理这条消息。需要某个成员专门干的活，你无权分派，在回答里提示群主点名该成员或任命指挥官。',
      '- 最后用简短的话给出结论。',
    ].join('\n');
  }
  return [
    '[群任务 · BW 群]',
    trigger,
    '',
    rulesBlock,
    '',
    recentBlockText,
    ...framesPart,
    '',
    '[群纪律]',
    '- 这是群里派给你的活，只管把活干完，最后用一段简短的话总结结果（做了什么、结果是什么）。',
    '- 不要在群里 @ 任何人，也不要替别人接活；需要别人配合时在总结里说明，交由群主或指挥官处理。',
  ].join('\n');
}

// ── dispatch ───────────────────────────────────────────────────────

function appendSummary(db, group, memberName, summary) {
  /* loop103: a forged/legacy targetName with newlines wrote fake
     summary lines into the rolling 近况 block. */
  const line = `- ${cleanLine103(memberName, 120) || '成员'}：${truncateChars(String(summary || '').replace(/\s+/g, ' ').trim(), 160)}`; /* loopnight23 */
  if (!line.trim()) return;
  let text = group.summary_text ? `${group.summary_text}\n${line}` : line;
  while (text.length > SUMMARY_MAX_CHARS) {
    const cut = text.indexOf('\n');
    text = cut >= 0 ? text.slice(cut + 1) : text.slice(text.length - SUMMARY_MAX_CHARS);
  }
  db.prepare('UPDATE bw_groups SET summary_text = ?, summary_version = summary_version + 1 WHERE id = ?')
    .run(text, group.id);
  group.summary_text = text;
}

// One root dispatch on an existing rail: a task-card row is inserted
// first (so the dispatch carries a stable id for its idempotency
// key), then the ext run service admits the run on the bot's group
// lineage (clientId bwgroup:<id> — one lineage per (group, bot),
// disjoint from the bot's single-chat lineage by construction).
// Admission can legitimately QUEUE: group runs share the account's
// one-run-at-a-time pool with single chat (design §7-1), so a
// dispatch that finds the pool busy stays an honest 'queued' card —
// composed task text rides in meta — and the refresh pass admits it
// when a slot frees. Any other admission refusal fails the card on
// the spot with its class showing.
async function admitTaskRow(db, cfg, user, group, row, meta) {
  // Loop round 9: CAS-claim the card before admitting. Dispatch-admit
  // and the refresh queued pass could both see the same queued,
  // run_ref-NULL card and double-admit it (refreshInFlight only
  // serializes refresh vs refresh). 'admitting' is internal — the
  // projection still shows 'queued' — and a stale claim (process
  // died mid-admit) is reclaimed by the refresh pass. The
  // idempotency key is deterministic per card (no attempt/random
  // suffix): a re-admit after a lost response dedupes in startRun
  // to the original run instead of minting a second one; a quota
  // refusal writes no idempotency row, so queued retries still work.
  const claim = db.prepare(
    "UPDATE bw_group_messages SET state_cache = 'admitting' WHERE id = ? AND state_cache = 'queued' AND run_ref IS NULL",
  ).run(row.id);
  if (!claim.changes) return { queued: true, claimed: false };
  meta.claimAt = Date.now();
  db.prepare('UPDATE bw_group_messages SET meta_json = ? WHERE id = ?').run(JSON.stringify(meta), row.id);
  let r;
  try {
    r = await svc(db, cfg).startRun({
    userId: user.id,
    clientId: groupClientId(group.id),
    surface: 'web',
    botRef: meta.targetRef,
    task: meta.taskText,
    chainRef: meta.chainRef,
    idempotencyKey: `bwgrp-task-${row.id}`,
    language: typeof meta.language === 'string' ? meta.language : '',
    chainBudgetCapCredits: groupChainBudgetCredits(cfg, group),
    // Peer-delegation phase 1 (M2): the chain label the owner's
    // approval inbox shows on cards this chain's sub-runs raise —
    // the dispatching bot's name rides the framework's own
    // attribution; this label only marks the chain as a BW group one.
    chainLabel: ({ zh: 'BW 群', tw: 'BW 群', ja: 'BW グループ', ko: 'BW 그룹', es: 'Grupo BW', fr: 'Groupe BW', de: 'BW-Gruppe', ru: 'Группа BW', pt: 'Grupo BW', it: 'Gruppo BW', ar: 'مجموعة BW', hi: 'BW समूह', id: 'Grup BW', vi: 'Nhóm BW' })[String(meta.language || '').toLowerCase().replace(/_/g,'-').split('-')[0] /* loop59 */] || 'BW Group', /* i18n50c */
    });
  } catch (err) {
    // Transport failure mid-admit: hand the card back to the queue
    // (deterministic idempotency makes the retry safe) and surface.
    delete meta.claimAt;
    db.prepare("UPDATE bw_group_messages SET state_cache = 'queued', meta_json = ? WHERE id = ? AND state_cache = 'admitting'")
      .run(JSON.stringify(meta), row.id);
    throw err;
  }
  if (!r.ok) {
    if (r.error === 'quota_active_run') {
      meta.attempts = (meta.attempts || 0) + 1;
      delete meta.claimAt;
      db.prepare("UPDATE bw_group_messages SET state_cache = 'queued', meta_json = ? WHERE id = ? AND state_cache = 'admitting'")
        .run(JSON.stringify(meta), row.id);
      return { queued: true };
    }
    const { taskText, claimAt, ...slim } = meta;
    /* loop103: an upstream error string with newlines landed raw
       in meta.failClass and the dispatch response. */
    const failClass103 = cleanLine103(r.error, 64) || 'admission_failed';
    db.prepare(`UPDATE bw_group_messages SET state_cache = 'failed', meta_json = ? WHERE id = ? AND state_cache = 'admitting'`)
      .run(JSON.stringify({ ...slim, failClass: failClass103 }), row.id);
    return { error: failClass103 };
  }
  const rec = svc(db, cfg).runRecord(user.id, r.runId);
  const { taskText, claimAt, ...slim } = meta;
  db.prepare("UPDATE bw_group_messages SET state_cache = 'queued', run_ref = ?, chain_id = ?, meta_json = ? WHERE id = ? AND state_cache = 'admitting'")
    .run(r.runId, rec?.chain_id || deriveGroupChainId(user.id, group.id, meta.chainRef), JSON.stringify(slim), row.id);
  return { runId: r.runId, chainId: rec?.chain_id || '' };
}

async function dispatchGroupTask(db, cfg, user, group, { member, mode, contextMode = '', triggerText, parentMessageId, chainRef, rosterLines = '', frames = [], language = '', contextBeforeId = 0 }) {
  const now = Date.now();
  // Q8 gate FIRST, before any context is composed: only admitted
  // frames are named in the task text, so the text frozen into the
  // card meta (and re-admitted verbatim by the queued path) can never
  // carry a withheld frame. The normalized inputs ride the meta so a
  // redispatch re-gates against the CURRENT ledger — a revoked grant
  // stays revoked, a fresh grant can admit.
  const verdict = await gateGroupFrames(db, cfg, user, group, member, frames);
  const frameLines = verdict.admitted.length
    ? ['[群共享画面]', ...verdict.admitted.map((f) => `- ${f.ref}（来源：${f.sourceId || 'file'}）`)].join('\n')
    : '';
  // `mode` is the card's via label (mention/all/commander/duty);
  // `contextMode` shapes the composed context — an @所有人 task that
  // lands on the commander still carries the commander brief.
  const taskText = buildGroupContext(db, cfg, group, { triggerText, mode: contextMode || mode, rosterLines, frameLines, contextBeforeId }); /* loopcont33 */
  const meta = {
    via: mode, targetRef: member.agentRef, targetName: member.name,
    triggerText: truncateChars(triggerText || '', 4000), /* loopnight23 */
    rulesVersion: Number(group.rules_version) || 0,
    chainRef, taskText, attempts: 0,
    ...(typeof language === 'string' && language ? { language } : {}),
    ...(Array.isArray(frames) && frames.length ? {
      frameInputs: normalizeGroupFrames(frames).frames.map((f) => ({ ref: f.ref, sourceKind: f.sourceKind, sourceId: f.sourceId })),
      framesAdmitted: verdict.admitted,
      framesWithheld: verdict.withheld,
    } : {}),
  };
  const ins = db.prepare(`INSERT INTO bw_group_messages
    (group_id, sender_kind, sender_ref, kind, body, meta_json, parent_message_id, chain_id, state_cache, created_at)
    VALUES (?, 'bot', ?, 'task', ?, ?, ?, ?, 'queued', ?)`)
    .run(group.id, member.agentRef, truncateChars(triggerText || '', 200), JSON.stringify(meta), parentMessageId || null, /* loopnight23 */
      deriveGroupChainId(user.id, group.id, chainRef), now);
  const taskMsgId = Number(ins.lastInsertRowid);
  // Traces: a withheld frame is a room-visible event (the owner must
  // see that something was kept out and why), and both directions of
  // a sensitive verdict land in the audit book.
  if (verdict.withheld.length) {
    insertSystem(db, group.id, {
      sys: 'frames_withheld', count: verdict.withheld.length,
      sources: [...new Set(verdict.withheld.map((w) => w.sourceId || 'unknown'))],
      reason: verdict.withheld[0].reason,
    });
    audit(db, `user:${user.id}`, 'bw_group_frames_withheld',
      `group=${group.id} member=${member.agentRef} withheld=${verdict.withheld.length} reasons=${[...new Set(verdict.withheld.map((w) => w.reason))].join(',')} sources=${[...new Set(verdict.withheld.map((w) => w.sourceId || 'unknown'))].join(',')}${verdict.checkNote ? ` check=${verdict.checkNote}` : ''}`);
  }
  const sensitiveAdmitted = verdict.admitted.filter((f) => f.sensitive);
  if (sensitiveAdmitted.length) {
    audit(db, `user:${user.id}`, 'bw_group_frames_admitted',
      `group=${group.id} member=${member.agentRef} sensitive=${sensitiveAdmitted.length} key=${groupClientId(group.id)} sources=${[...new Set(sensitiveAdmitted.map((f) => f.sourceId))].join(',')}`);
  }
  const row = db.prepare('SELECT * FROM bw_group_messages WHERE id = ?').get(taskMsgId);
  /* loop103: a transport throw mid-admit propagated out of the
     router after the owner row + card were written — the nonce was
     dropped and the natural retry duplicated both. The card is
     honestly queued (admitTaskRow handed it back); the refresh
     pass admits it, so the dispatch reports queued, not failure. */
  let out;
  try { out = await admitTaskRow(db, cfg, user, group, row, meta); }
  catch { out = { queued: true, admissionPending: true }; }
  return {
    taskMsgId, ...out,
    ...(Array.isArray(frames) && frames.length
      ? { frames: { admitted: verdict.admitted, withheld: verdict.withheld, ...(verdict.dropped ? { dropped: verdict.dropped } : {}) } }
      : {}),
  };
}

// Read-side task refresh (same discipline as ext_a2a_tasks settle-on-
// read): open task cards ask the run service for their state; a
// terminal transition is claimed atomically before its result row is
// written, so concurrent polls can never double-post a result.
const refreshInFlight = new Map();
/* loopcont35: queue drain must not depend on someone polling the group.
   A task parked on approval settles (reject/approve/timeout) while nobody
   has the room open; the queued card behind it then sat forever (82/84:
   waiting_approval + queued >15min, active=0 fake-healthy). A 60s
   watchdog refreshes every group with open tasks; refresh itself is
   idempotent and single-flight per group. */
let groupWatchdog35 = null;
export function armGroupWatchdog35(db, cfg) {
  if (groupWatchdog35 || !db) return;
  groupWatchdog35 = setInterval(async () => {
    try {
      const groups = db.prepare(`SELECT DISTINCT g.* FROM bw_groups g
        JOIN bw_group_messages m ON m.group_id = g.id
        WHERE m.kind = 'task' AND m.state_cache IN ('queued','admitting','running','waiting_approval','waiting_input')
        AND g.dissolved_at IS NULL LIMIT 20`).all();
      for (const grp of groups) {
        try { await refreshGroupTasks(db, cfg, { id: grp.owner_user_id }, grp); } catch { /* next tick retries */ }
      }
    } catch { /* db closing etc: next tick */ }
  }, 60000);
  groupWatchdog35.unref?.();
}
export async function refreshGroupTasks(db, cfg, user, group) {
  const key = `g${group.id}`;
  if (refreshInFlight.has(key)) return refreshInFlight.get(key);
  const job = (async () => {
    const open = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND kind = 'task' AND state_cache IN ('queued', 'running', 'waiting_approval', 'waiting_input') AND run_ref IS NOT NULL ORDER BY id ASC LIMIT 100`) /* loopnight28: unbounded sequential status polls per view */
      .all(group.id);
    for (const t of open) {
      if (!t.run_ref) continue;
      let st;
      try { st = await svc(db, cfg).runStatus(user.id, t.run_ref); } catch { continue; }
      if (!st.ok) continue;
      /* loop103: STATE_MAP['__proto__'] is Object.prototype — the
         card was 'updated' to an object binding and wedged. Only
         own keys map; anything unknown reads as running. */
      const mapped = Object.prototype.hasOwnProperty.call(STATE_MAP, st.state) ? STATE_MAP[st.state] : 'running';
      if (TERMINAL_STATES.has(mapped)) {
        const claim = db.prepare(`UPDATE bw_group_messages SET state_cache = ? WHERE id = ? AND state_cache IN ('queued', 'running', 'waiting_approval', 'waiting_input')`)
          .run(mapped, t.id);
        if (!claim.changes) continue;
        let summary = '';
        let failClass = '';
        try {
          const rr = await svc(db, cfg).runResult(user.id, t.run_ref);
          if (rr.ok) {
            summary = String(rr.summary || rr.text || '').trim();
            if (mapped === 'failed' && !summary) summary = String(rr.text || '').trim();
          }
        } catch { /* the card still lands; the summary may stay empty */ }
        if (st.failClass) failClass = cleanLine103(st.failClass, 64); /* loop103 */
        let meta = {};
        try { meta = JSON.parse(t.meta_json || '{}'); } catch { meta = {}; }
        db.prepare(`INSERT INTO bw_group_messages
          (group_id, sender_kind, sender_ref, kind, body, meta_json, parent_message_id, chain_id, run_ref, created_at)
          VALUES (?, 'bot', ?, 'result', ?, ?, ?, ?, ?, ?)`)
          .run(group.id, t.sender_ref, truncateChars(summary, 4000), /* loopnight23 */
            JSON.stringify({ taskId: t.id, state: mapped, ...(failClass ? { failClass } : {}) }),
            t.id, t.chain_id || null, t.run_ref || null, Date.now());
        if (summary) appendSummary(db, group, meta.targetName || t.sender_ref, summary);
      } else if (mapped !== t.state_cache) {
        db.prepare('UPDATE bw_group_messages SET state_cache = ? WHERE id = ?').run(mapped, t.id);
      }
    }
    // Queued-but-unadmitted cards last (design §7-1): the state pass
    // above reconciles and settles finished runs, so the admission
    // gates (pool quota AND the chain budget bucket) see the
    // freshest books. Admit in order; the first quota refusal stops
    // the pass — the rest honestly stay queued.
    // Reclaim stale admitting claims (claimer died mid-admit; the
    // deterministic idempotency key makes re-admission safe).
    const staleBefore = Date.now() - 5 * 60 * 1000;
    for (const t of db.prepare(
      "SELECT * FROM bw_group_messages WHERE group_id = ? AND kind = 'task' AND state_cache = 'admitting' AND run_ref IS NULL",
    ).all(group.id)) {
      let m = {};
      try { m = JSON.parse(t.meta_json || '{}'); } catch { m = {}; }
      if (!m.claimAt || Number(m.claimAt) < staleBefore) {
        delete m.claimAt;
        db.prepare("UPDATE bw_group_messages SET state_cache = 'queued', meta_json = ? WHERE id = ? AND state_cache = 'admitting'")
          .run(JSON.stringify(m), t.id);
      }
    }
    const queued = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND kind = 'task' AND state_cache = 'queued' AND run_ref IS NULL ORDER BY id ASC LIMIT 100`) /* loopnight28 */
      .all(group.id);
    /* loop103 P1: a queued card admitted on refresh even after the
       owner excluded/removed (or the bot was deleted) while it sat
       in the queue — work ran for a member no longer in the room.
       Reconcile the roster, then recheck membership per card;
       a departed target fails the card honestly, never admits. */
    try { syncBwGroupMembers(db, group); } catch { /* membership check below still applies */ }
    for (const t of queued) {
      let meta = {};
      try { meta = JSON.parse(t.meta_json || '{}'); } catch { meta = {}; }
      if (!meta.taskText || !meta.targetRef) continue;
      const target103 = db.prepare(`SELECT * FROM bw_group_members
        WHERE group_id = ? AND member_kind = 'bot' AND member_ref = ?`).get(group.id, meta.targetRef);
      if (!target103 || target103.status !== 'active' || target103.role === 'excluded') {
        const { taskText: _tt103, claimAt: _ca103, frameInputs: _fi103, ...slim103 } = meta;
        const claim103 = db.prepare(`UPDATE bw_group_messages SET state_cache = 'failed', meta_json = ?
          WHERE id = ? AND state_cache = 'queued' AND run_ref IS NULL`)
          .run(JSON.stringify({ ...slim103, failClass: 'member_not_active' }), t.id);
        if (claim103.changes) insertSystem(db, group.id, { sys: 'member_unavailable', ref: meta.targetRef, name: cleanLine103(meta.targetName, 120) });
        continue;
      }
      const out = await admitTaskRow(db, cfg, user, group, t, meta);
      if (out.queued) break;
    }
  })();
  refreshInFlight.set(key, job);
  try { await job; } finally { refreshInFlight.delete(key); }
}

// ── routing (design §2.1–2.3) ──────────────────────────────────────

/* loopnight110: mention spans, one grammar for parse + strip.
   Was substring includes(): '@Alice' also dispatched 'Al' (prefix
   name), 'bob@Alice.com' and a code fence dispatched Alice, and
   stripMentions split('@Al') corrupted '@Alice' into 'ice' in the
   task text. Now: longest span wins at each position, spans never
   overlap, code is masked, an ASCII-glued '@' (email/URL) is not a
   mention while a CJK-glued one ('请@小明帮忙') still is, a name
   ending in a word char followed by a word char/'-' is a longer
   token (not this member), ASCII case folds ('@botname' reaches
   BotName instead of silently falling to the commander), and the
   fullwidth '＠' a Chinese IME produces counts too. */
function mentionSpans110(text, roster) {
  /* loop103: same-name members — the plain @name span used to hit
     whichever roster row came first, silently dispatching one of
     two identical names. Now a plain name shared by >1 roster
     member is an ambiguous span (no dispatch, owner told), and
     each such member carries a mentionName alias (name·refTail,
     also for reserved 所有人/all) that the mention picker inserts
     to pick exactly one. */
  const src = String(text || '');
  const masked = src
    .replace(/```[\s\S]*?(?:```|$)/g, (m) => ' '.repeat(m.length))
    .replace(/`[^`\n]*`/g, (m) => ' '.repeat(m.length));
  const beforeOk = (i) => i === 0 || !/[\w@＠.\/]/.test(masked[i - 1]);
  const afterOk = (name, end) => {
    const nx = masked[end];
    if (nx === undefined) return true;
    return !(/[\w-]/.test(name[name.length - 1] || '') && /[\w-]/.test(nx));
  };
  const spans = [];
  for (const m of masked.matchAll(/[@＠](?:所有人|all(?![\w-]))/gi)) {
    if (beforeOk(m.index)) spans.push({ start: m.index, end: m.index + m[0].length, kind: 'all' });
  }
  const byName103 = new Map();
  for (const member of roster || []) {
    const name = member && typeof member.name === 'string' ? member.name : '';
    if (!name) continue;
    if (!byName103.has(name.toLowerCase())) byName103.set(name.toLowerCase(), []);
    byName103.get(name.toLowerCase()).push(member);
  }
  for (const member of roster || []) {
    const alias103 = member && typeof member.mentionName === 'string' && member.mentionName !== member.name
      ? member.mentionName : '';
    if (!alias103) continue;
    const escA = alias103.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of masked.matchAll(new RegExp('[@＠]' + escA, 'gi'))) {
      const end = m.index + m[0].length;
      if (beforeOk(m.index) && afterOk(alias103, end)) spans.push({ start: m.index, end, kind: 'member', member });
    }
  }
  for (const [lower103, group103] of byName103) {
    const name = group103[0].name;
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const m of masked.matchAll(new RegExp('[@＠]' + esc, 'gi'))) {
      const end = m.index + m[0].length;
      if (!beforeOk(m.index) || !afterOk(name, end)) continue;
      if (group103.length > 1) spans.push({ start: m.index, end, kind: 'ambiguous', members: group103 });
      else spans.push({ start: m.index, end, kind: 'member', member: group103[0] });
    }
    void lower103;
  }
  spans.sort((a, b) => a.start - b.start || (b.end - b.start) - (a.end - a.start));
  const out = [];
  let covered = -1;
  for (const s of spans) {
    if (s.start < covered) continue;
    out.push(s); covered = s.end;
  }
  return out;
}
function parseMentions(text, roster) {
  const spans = mentionSpans110(text, roster);
  const hits = [];
  const ambiguous = [];
  const seen = new Set();
  for (const s of spans) {
    if (s.kind === 'member' && !seen.has(s.member)) { seen.add(s.member); hits.push(s.member); }
    if (s.kind === 'ambiguous') {
      for (const m of s.members) if (!seen.has(m)) { seen.add(m); ambiguous.push(m); }
    }
  }
  return { all: spans.some((s) => s.kind === 'all'), hits, ambiguous, spans };
}

/**
 * 群面 # 上交调度解析（T-166 一期，设计 §1.3）：消息首行以 #
 * 起头即上交——不点名执行者，请指挥官统筹拆活。`#指挥官 …` 与
 * `# …` 同义（指挥官是 # 的缺省收件人，写出来只是明示）；段内
 * 再出现的 @ 名只是任务文本的一部分（点名走 @ 路由、不在这里
 * 二次解析）。任务文本为空（只有 #）不成段、按普通消息走既有
 * 路由。返回 { task } 或 null。
 */
export function parseGroupDispatch(text) {
  const src = String(text || '');
  const firstLine = src.split('\n')[0].trim();
  /* loop103: fullwidth ＃ from a Chinese IME counts like ＠ does;
     '#指挥官x' is a hashtag, not the commander address — the
     address needs a separator, same as 'commander'. */
  if (!firstLine.startsWith('#') && !firstLine.startsWith('＃')) return null;
  let rest = firstLine.slice(1).trim();
  if (/^指挥官(?=[\s:：]|$)/.test(rest)) rest = rest.replace(/^指挥官[\s:：]*/, '').trim();
  else if (/^commander(?=[\s:：]|$)/i.test(rest)) rest = rest.replace(/^commander/i, '').trim();
  const task = [rest, ...src.split('\n').slice(1)].join('\n').trim();
  if (!task) return null;
  return { task };
}
function stripMentions(text, roster) {
  /* loopnight110: remove exactly the accepted spans — a mention
     inside an email/code/task body is task text, not routing. */
  const src = String(text || '');
  const spans = mentionSpans110(src, roster);
  let out = '', last = 0;
  for (const s of spans) { out += src.slice(last, s.start); last = s.end; }
  out += src.slice(last);
  return out.replace(/[ \t]{2,}/g, ' ').trim();
}

async function rosterFor(db, cfg, user, group) {
  syncBwGroupMembers(db, group);
  /* loop55: external sync and registry assembly are independent;
     serial awaits stacked their framework latencies on every view. */
  const [extAgents, rows] = await Promise.all([
    syncExternalMembers(db, cfg, user, group),
    svc(db, cfg).registryRows(user.id),
  ]);
  const members = db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? ORDER BY id ASC').all(group.id);
  const byRef = new Map(rows.map((r) => [r.agentRef, r]));
  /* loop98: same display_name overlay as the bot list and the
     candidate picker — the name you picked is the name in the room. */
  const disp98 = new Map();
  for (const r of liveBotRows98(db, user.id)) {
    const ref = extRunDeps().ensureBotRef(db, Number(user.id), r.local_bot_id);
    if (ref && r.display_name && String(r.display_name).trim()) disp98.set(ref, String(r.display_name).trim());
  }
  const bots = [];
  for (const m of members) {
    if (m.member_kind !== 'bot') continue;
    const reg = byRef.get(m.member_ref);
    bots.push({
      memberId: m.id, agentRef: m.member_ref, status: m.status, role: m.role,
      name: cleanLine103(disp98.get(m.member_ref) || reg?.name || m.member_ref, 120) || m.member_ref, /* loop98 + loop103 */
      routingDescription: cleanLine103(reg?.routingDescription, 300),
      summary: cleanLine103(reg?.summary, 200),
      tier: reg?.tier || '', tierLocked: !!reg?.tierLocked,
    });
  }
  // External partners (T-215): names/descriptions come from the
  // registry read that just synced the rows; when the registry was
  // unreachable the rows stand but carry no fresh facts (name falls
  // back to the ref itself).
  const extByRef = new Map((extAgents || []).map((a) => [a.ref, a]));
  const externals = [];
  for (const m of members) {
    if (m.member_kind !== 'external') continue;
    const a = extByRef.get(m.member_ref);
    externals.push({
      memberId: m.id, agentRef: m.member_ref, status: m.status, role: m.role,
      name: cleanLine103(a?.name || m.member_ref, 120) || m.member_ref, /* loop103 */
      description: cleanLine103(a?.description, 200),
      delegable: !!a?.delegable,
    });
  }
  const dutyRow = rows.find((r) => r.agentRef === 'default') || null;
  /* loop103: mentionName alias for duplicate/reserved names so the
     picker token picks exactly one member (see mentionSpans110). */
  const nameCounts103 = new Map();
  for (const m of [...bots, ...externals]) {
    const k = m.name.toLowerCase();
    nameCounts103.set(k, (nameCounts103.get(k) || 0) + 1);
  }
  for (const m of [...bots, ...externals]) {
    const reserved103 = m.name === '所有人' || m.name.toLowerCase() === 'all';
    m.mentionName = (reserved103 || nameCounts103.get(m.name.toLowerCase()) > 1)
      ? `${m.name}·${refTail103(m.agentRef)}` : m.name;
  }
  return { members, bots, externals, byRef, dutyRow };
}
function rosterLines(bots, commanderRef, externals = []) {
  const botLines = bots.filter((b) => b.status === 'active' && b.role !== 'excluded') /* loopnight28 */
    .map((b) => `- ${cleanLine103(b.name, 120)}（ref: ${cleanLine103(b.agentRef, 128)}）：${cleanLine103(b.routingDescription || b.summary, 200) || '（无说明）'} [档位 ${cleanLine103(b.tier, 32) || '?'}${b.tierLocked ? '，超出账号档位，派活会被拒' : ''}]${b.agentRef === commanderRef ? '（你自己）' : ''}`); /* loop103 */
  // External partners ride the same roster (T-215): they are reached
  // ONLY through delegate_to_agent (they have no run in this room),
  // and every delegation to them goes through the owner's approval —
  // the brief says so, so the commander reports a parked approval
  // honestly instead of treating it as a failure.
  const extLines = (externals || []).filter((e) => e.status === 'active' && e.role !== 'excluded') /* loopnight28 */
    .map((e) => `- ${cleanLine103(e.name, 120)}（外部伙伴，ref: ${cleanLine103(e.agentRef, 128)}）：${cleanLine103(e.description, 200) || '（无说明）'} [外部 A2A 伙伴：用 delegate_to_agent 按 ref 派活；派活须经主人审批，批前会停在等待，不要代批]`); /* loop103 */
  return [...botLines, ...extLines].join('\n');
}

// The group router: one owner message in, routing verdict + flow rows
// out. Exported for tests; the HTTP face below is a thin shell.
/* loopcont38 group language anchor: the run language follows the
   MESSAGE script, not the UI language (a Chinese task typed in an
   English UI used to answer in English). Non-Latin scripts are
   decisive; Latin text keeps the UI language. */
export function detectMsgLang38(text, fallback) {
  const t = String(text || '');
  const count = (re) => (t.match(re) || []).length;
  if (count(/[\u3040-\u30ff]/g) >= 2) return 'ja';
  if (count(/[\uac00-\ud7af]/g) >= 2) return 'ko';
  if (count(/[\u4e00-\u9fff]/g) >= 2) return 'zh';
  if (count(/[\u0400-\u04ff]/g) >= 4) return 'ru';
  if (count(/[\u0600-\u06ff]/g) >= 4) return 'ar';
  if (count(/[\u0900-\u097f]/g) >= 4) return 'hi';
  return typeof fallback === 'string' ? fallback : '';
}

export async function routeGroupMessage(db, cfg, user, group, rawText, { frames = [], language = '' } = {}) {
  const text = truncateChars(String(rawText || '').trim(), MESSAGE_MAX_CHARS); /* loopnight23 */
  if (!text) return { error: 'empty_message' };
  /* loop103: roster first — a registry failure after the owner row
     was written left the chat row behind, the nonce was dropped,
     and the retry duplicated the message. Failing before the
     insert makes the retry clean. */
  const { bots, externals } = await rosterFor(db, cfg, user, group);
  const ins = db.prepare(`INSERT INTO bw_group_messages (group_id, sender_kind, sender_ref, kind, body, created_at)
    VALUES (?, 'owner', ?, 'chat', ?, ?)`)
    .run(group.id, String(user.id), text, Date.now());
  const ownerMsgId = Number(ins.lastInsertRowid);
  const activeBots = bots.filter((b) => b.status === 'active' && b.role !== 'excluded'); /* loopnight28: excluded still received @/duty routing */
  /* loop103: duty fallback skipped nobody — a tier-locked first
     bot took duty work that a free member could have done. */
  const dutyTarget103 = activeBots.find((b) => !b.tierLocked) || activeBots[0] || null;
  const { all, hits, ambiguous: ambiguousBots103 } = parseMentions(text, activeBots);
  // External partners are mentionable by name too (T-215): they
  // cannot take a run, so a hit routes as a handoff (below).
  const activeExternals = externals.filter((e) => e.status === 'active' && e.role !== 'excluded'); /* loopnight28 */
  const extParsed103 = parseMentions(text, activeExternals);
  const extHits = extParsed103.hits;
  const ambiguous103 = [...ambiguousBots103, ...extParsed103.ambiguous];
  const commander = group.commander_member_id
    ? bots.find((b) => b.memberId === Number(group.commander_member_id) && b.status === 'active' && b.role !== 'excluded') /* loopnight28 */
    : null;

  // ── # 上交调度 (T-166 phase 1, design §1.3): hand the task UP
  // to the commander, who breaks it down and assigns it — the card
  // hangs on the commander with via='dispatch', a separate ledger
  // mark from @所有人's via='all' even when both land on the same
  // member (design §六.10). No commander → the duty responder takes
  // it as a plain duty answer (it cannot dispatch) and the room is
  // told so, plainly. Checked BEFORE @all/@mention: a leading #
  // is the owner's explicit "don't make me name names" signal.
  const dispatch = parseGroupDispatch(text);
  if (dispatch) {
    const chainRef = `bwgrp:${group.id}:${ownerMsgId}`;
    const target = commander || (group.duty_default_enabled ? dutyTarget103 : null);
    if (!target) {
      insertSystem(db, group.id, { sys: 'no_route' });
      return { ok: true, ownerMsgId, routed: 'none' };
    }
    const d = await dispatchGroupTask(db, cfg, user, group, {
      member: target, mode: 'dispatch', contextMode: commander ? 'dispatch' : 'duty',
      triggerText: dispatch.task, parentMessageId: ownerMsgId, chainRef,
      rosterLines: rosterLines(bots, target.agentRef, externals), frames, language,
    });
    insertSystem(db, group.id, commander
      ? { sys: 'routed_dispatch', ref: target.agentRef, name: target.name }
      : { sys: 'dispatch_no_commander', ref: target.agentRef, name: target.name });
    return { ok: true, ownerMsgId, routed: 'dispatch', dispatches: [d] };
  }

  // ── @所有人: announcement channel, never a fan-out (§2.2) ──
  if (all) {
    const bodyText = stripMentions(text, activeBots);
    if (TASK_VERB_RE.test(bodyText)) {
      const target = commander || (group.duty_default_enabled ? dutyTarget103 : null);
      if (!target) {
        insertSystem(db, group.id, { sys: 'no_route' });
        return { ok: true, ownerMsgId, routed: 'none' };
      }
      const chainRef = `bwgrp:${group.id}:${ownerMsgId}`;
      const d = await dispatchGroupTask(db, cfg, user, group, {
        member: target, mode: 'all', contextMode: commander ? 'commander' : 'duty',
        triggerText: bodyText || text, parentMessageId: ownerMsgId, chainRef,
        rosterLines: rosterLines(bots, target.agentRef, externals), frames,
      });
      insertSystem(db, group.id, { sys: 'routed_all', ref: target.agentRef, name: target.name });
      return { ok: true, ownerMsgId, routed: 'all', dispatches: [d] };
    }
    // Announcement → rules (if it fits) + zero-token platform receipts.
    // Chat-posted instructions ACCUMULATE into the rules text (the
    // settings face is the wholesale rewrite); the 1000-char cap
    // applies to the accumulated whole.
    const appended = bodyText
      ? (group.rules_text ? `${group.rules_text}\n${bodyText}` : bodyText)
      : '';
    if (appended.length > RULES_MAX_CHARS) {
      insertSystem(db, group.id, { sys: 'rules_too_long', max: RULES_MAX_CHARS });
      return { ok: true, ownerMsgId, routed: 'rules_too_long' };
    }
    // Idempotent: re-sending the same announcement (double tap /
    // retry) must not bump the version or duplicate receipts.
    const alreadyRule = bodyText && String(group.rules_text || '').split('\n').map((x) => x.trim()).includes(bodyText.trim());
    if (bodyText && !alreadyRule) {
      db.prepare('UPDATE bw_groups SET rules_text = ?, rules_version = rules_version + 1 WHERE id = ?')
        .run(appended, group.id);
      group.rules_text = appended;
      group.rules_version = Number(group.rules_version) + 1;
      insertSystem(db, group.id, { sys: 'rules_updated', version: group.rules_version });
      const receiptRefs = new Set();
      for (const b of activeBots) {
        if (receiptRefs.has(b.agentRef)) continue;
        receiptRefs.add(b.agentRef);
        db.prepare(`INSERT INTO bw_group_messages (group_id, sender_kind, sender_ref, kind, body, meta_json, parent_message_id, created_at)
          VALUES (?, 'bot', ?, 'receipt', '', ?, ?, ?)`)
          .run(group.id, b.agentRef, JSON.stringify({ rulesVersion: group.rules_version }), ownerMsgId, Date.now());
      }
    }
    return { ok: true, ownerMsgId, routed: 'rules', rulesVersion: group.rules_version };
  }

  // ── @member(s): named dispatch, one card each, one chain (§2.1) ──
  if (hits.length || extHits.length || ambiguous103.length) {
    const maxDispatch = Math.min(64, Math.max(1, Math.floor(knob(cfg?.bwGroupMaxDispatch, 8)))); /* loop103 */
    /* loop103: a plain @name shared by several members dispatches
       to none of them and says so per member (name·refTail), so
       the owner re-picks from the mention list instead of work
       silently landing on the first identical name. */
    for (const m of ambiguous103) {
      insertSystem(db, group.id, { sys: 'member_ambiguous', ref: m.agentRef, name: m.mentionName || m.name }); /* loop103 */
    }
    const chainRef = `bwgrp:${group.id}:${ownerMsgId}`;
    const taskText = stripMentions(text, [...activeBots, ...activeExternals]) || text;
    const dispatches = [];
    for (const target of hits.slice(0, maxDispatch)) {
      dispatches.push(await dispatchGroupTask(db, cfg, user, group, {
        member: target, mode: 'mention', triggerText: taskText,
        parentMessageId: ownerMsgId, chainRef, frames, language,
      }));
    }
    // External partners (T-215): no run of their own exists in this
    // room, so the task is handed to the commander (or the duty bot)
    // as a dispatch whose text names the partner and orders a
    // delegate_to_agent hand-off. The delegation itself still rides
    // the framework gate — external targets ALWAYS raise the owner's
    // approval card inside the executor's run; the room sees a
    // waiting card, never a silent bypass.
    if (extHits.length) {
      const executor = commander || (group.duty_default_enabled ? dutyTarget103 : null);
      if (!executor) {
        for (const e of extHits) insertSystem(db, group.id, { sys: 'member_unavailable', ref: e.agentRef, name: e.name });
      } else {
        for (const e of extHits.slice(0, Math.max(0, maxDispatch - dispatches.length))) {
          const handoffText = [
            `[转交委派 · 主人点名外部伙伴]`,
            `主人刚刚在群里点名外部伙伴「${e.name}」（ref: ${e.agentRef}），要把下面的任务交给它：`,
            taskText,
            `它不在群里、收不到群消息。请用 delegate_to_agent 把任务派给它（target 用 ref ${e.agentRef} 或它的名字），拿到答复后在群里回一条汇总：它的答复要点 + 你的结论。派活若停在等主人审批，就在汇总里如实标注，不要代批、不要绕过。`,
          ].join('\n');
          dispatches.push(await dispatchGroupTask(db, cfg, user, group, {
            member: executor, mode: 'dispatch', contextMode: commander ? 'dispatch' : 'duty',
            triggerText: handoffText, parentMessageId: ownerMsgId, chainRef,
            rosterLines: rosterLines(bots, executor.agentRef, externals), frames, language,
          }));
          insertSystem(db, group.id, { sys: 'routed_dispatch', ref: executor.agentRef, name: executor.name });
        }
      }
    }
    if (hits.length + extHits.length > maxDispatch) insertSystem(db, group.id, { sys: 'dispatch_cap', cap: maxDispatch });
    // Mentioned but not active (left/disabled): parse against ALL bot
    // members too, so the owner hears about it instead of silence.
    const { bots: allBots, externals: allExternals } = await rosterFor(db, cfg, user, group);
    const inactiveHit = parseMentions(text, allBots.filter((b) => b.status !== 'active')).hits;
    for (const b of inactiveHit) insertSystem(db, group.id, { sys: 'member_unavailable', ref: b.agentRef, name: b.name });
    const inactiveExtHit = parseMentions(text, allExternals.filter((e) => e.status !== 'active')).hits;
    for (const e of inactiveExtHit) insertSystem(db, group.id, { sys: 'member_unavailable', ref: e.agentRef, name: e.name });
    return { ok: true, ownerMsgId, routed: 'mention', dispatches };
  }

  // ── @inactive member(s) only: the owner addressed someone who
  // is not in the room right now. Say so (member_unavailable)
  // instead of silently treating the message as an unaddressed
  // commander chat — the same notice the mention branch gives when
  // an inactive name rides along with active hits. (Before T-215
  // that notice was unreachable when NOTHING active matched: the
  // message fell through to the commander, who could not resolve
  // the name either, and the owner heard nothing.)
  {
    const { bots: allBots2, externals: allExternals2 } = await rosterFor(db, cfg, user, group);
    const inactiveHits = [
      ...parseMentions(text, allBots2.filter((b) => b.status !== 'active')).hits,
      ...parseMentions(text, allExternals2.filter((e) => e.status !== 'active')).hits,
    ];
    if (inactiveHits.length) {
      for (const b of inactiveHits) insertSystem(db, group.id, { sys: 'member_unavailable', ref: b.agentRef, name: b.name });
      return { ok: true, ownerMsgId, routed: 'mention', dispatches: [] };
    }
  }

  // ── no @: commander first, duty agent second, else just stored (§2.3) ──
  const chainRef = `bwgrp:${group.id}:${ownerMsgId}`;
  if (commander) {
    const d = await dispatchGroupTask(db, cfg, user, group, {
      member: commander, mode: 'commander', triggerText: text,
      parentMessageId: ownerMsgId, chainRef, rosterLines: rosterLines(bots, commander.agentRef, externals), frames, language,
    });
    return { ok: true, ownerMsgId, routed: 'commander', dispatches: [d] };
  }
  if (group.duty_default_enabled) {
    // The duty responder is the account's default agent — the ext
    // resolver's 'default' (earliest bot, or the lazily ensured
    // default archive). Its roster row carries that bot's identity.
    const dutyTarget = dutyTarget103; /* loop103 */
    if (dutyTarget) {
      const d = await dispatchGroupTask(db, cfg, user, group, {
        member: dutyTarget, mode: 'duty', triggerText: text,
        parentMessageId: ownerMsgId, chainRef, frames, language,
      });
      return { ok: true, ownerMsgId, routed: 'duty', dispatches: [d] };
    }
  }
  insertSystem(db, group.id, { sys: 'no_route' });
  return { ok: true, ownerMsgId, routed: 'none' };
}

// ── views ──────────────────────────────────────────────────────────

function connectedAi(db, userId) {
  const rows = db.prepare(`SELECT c.client_id, c.name, MAX(t.created_at) AS last_at
    FROM oauth_tokens t JOIN oauth_clients c ON c.client_id = t.client_id
    WHERE t.subject = ? AND t.revoked = 0 AND c.banned = 0 AND t.refresh_expires_at > ?
    GROUP BY c.client_id, c.name ORDER BY last_at DESC LIMIT 20`)
    .all(siteSubject(userId), Date.now());
  return rows.map((r) => ({ clientId: r.client_id, name: r.name || r.client_id }));
}

export async function groupView(db, cfg, user, group) {
  const { members, bots, externals } = await rosterFor(db, cfg, user, group);
  await refreshGroupTasks(db, cfg, user, group);
  const fresh = getBwGroup(db, user.id) || group;
  const commanderRow = fresh.commander_member_id
    ? members.find((m) => m.id === Number(fresh.commander_member_id))
    : null;
  const waiting = db.prepare(`SELECT COUNT(*) AS n FROM bw_group_messages WHERE group_id = ? AND kind = 'task' AND state_cache IN ('waiting_approval', 'waiting_input')`)
    .get(fresh.id);
  const botByMemberId = new Map(bots.map((b) => [b.memberId, b]));
  const extByMemberId = new Map(externals.map((e) => [e.memberId, e]));
  return {
    group: {
      id: fresh.id,
      name: fresh.name,
      rulesText: fresh.rules_text,
      rulesVersion: Number(fresh.rules_version) || 0,
      dutyDefaultEnabled: !!fresh.duty_default_enabled,
      chainBudgetCredits: groupChainBudgetCredits(cfg, fresh),
      chainBudgetDefault: groupChainBudgetDefault(cfg),
      chainBudgetCustomized: fresh.chain_budget_credits != null,
      commanderMemberId: fresh.commander_member_id ? Number(fresh.commander_member_id) : null,
      commander: commanderRow
        ? { memberId: commanderRow.id, ref: commanderRow.member_ref,
            vacant: commanderRow.status !== 'active' || commanderRow.role !== 'commander' } /* loop103 */
        : null,
      waitingCount: Number(waiting?.n || 0),
      createdAt: Number(fresh.created_at) || 0,
    },
    memberCount: members.filter(isCountedGroupMember98).length, /* loop98 */
    formerNames: Object.fromEntries(members.filter((m) => !isCountedGroupMember98(m)).map((m) => [
      m.member_ref,
      (m.member_kind === 'external' ? extByMemberId.get(m.id)?.name : botByMemberId.get(m.id)?.name) || m.member_ref,
    ])), /* loop98 */
    members: members.filter(isCountedGroupMember98).map((m) => {
      if (m.member_kind === 'owner') {
        return { id: m.id, kind: 'owner', ref: m.member_ref, role: 'owner', status: 'active', name: user.display_name || user.email || '' };
      }
      if (m.member_kind === 'external') {
        const e = extByMemberId.get(m.id);
        return {
          id: m.id, kind: 'external', ref: m.member_ref, role: m.role, status: m.status,
          name: e?.name || m.member_ref, mentionName: e?.mentionName || e?.name || m.member_ref, /* loop103 */
          description: e?.description || '',
        };
      }
      const b = botByMemberId.get(m.id);
      return {
        id: m.id, kind: 'bot', ref: m.member_ref, role: m.role, status: m.status,
        name: b?.name || m.member_ref, mentionName: b?.mentionName || b?.name || m.member_ref, /* loop103 */
        routingDescription: b?.routingDescription || '',
        tier: b?.tier || '', tierLocked: !!b?.tierLocked,
      };
    }),
    connectedAi: connectedAi(db, user.id),
  };
}

export async function groupMessages(db, cfg, user, group, { after = 0, before = 0, limit = 200 } = {}) {
  await refreshGroupTasks(db, cfg, user, group);
  const limRaw103 = Math.floor(Number(limit));
  const lim = Number.isFinite(limRaw103) && limRaw103 >= 1 ? Math.min(200, limRaw103) : 100; /* loopcont35 + loop103: limit -3 meant 1 row */
  const afterId = Math.max(0, Math.floor(Number(after)) || 0);
  const beforeId = Math.max(0, Math.floor(Number(before)) || 0);
  /* loopnight92: no cursor used to take the OLDEST lim rows
     (id > 0 ASC) — past 300 messages the pane froze on ancient
     history and new sends never appeared. No cursor = latest
     window; after = backfill forward; before = page earlier. */
  let rows;
  if (beforeId) {
    rows = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND id < ? ORDER BY id DESC LIMIT ?`)
      .all(group.id, beforeId, lim).reverse();
  } else if (afterId) {
    rows = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND id > ? ORDER BY id ASC LIMIT ?`)
      .all(group.id, afterId, lim);
  } else {
    rows = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? ORDER BY id DESC LIMIT ?`)
      .all(group.id, lim).reverse();
  }
  const firstId = rows.length ? rows[0].id : 0;
  const hasMoreOlder = firstId
    ? !!db.prepare('SELECT 1 FROM bw_group_messages WHERE group_id = ? AND id < ? LIMIT 1').get(group.id, firstId)
    : false;
  const messages = rows.map((r) => {
    let meta = {};
    try { meta = JSON.parse(r.meta_json || '{}'); } catch { meta = {}; }
    if (!meta || typeof meta !== 'object' || Array.isArray(meta)) meta = {}; /* loopnight28 */
    let rich = null;
    try { rich = r.rich_json ? JSON.parse(r.rich_json) : null; } catch { rich = null; }
    /* loopnight28: queued cards projected the full composed task
       text (rules+roster+frame refs) and sensitive frame inputs to
       every messages poll; the UI never reads them. */
    delete meta.claimAt; delete meta.taskText;
    delete meta.frameInputs; delete meta.framesAdmitted; delete meta.framesWithheld;
    return {
      id: r.id, kind: r.kind, senderKind: r.sender_kind, senderRef: r.sender_ref,
      body: r.body, meta, rich,
      parentMessageId: r.parent_message_id || null,
      chainId: r.chain_id || null, chainTail: r.chain_id ? r.chain_id.slice(-4) : null,
      runRef: r.run_ref || null, state: r.state_cache === 'admitting' ? 'queued' : (r.state_cache || null),
      createdAt: Number(r.created_at) || 0,
    };
  });
  return { messages, hasMoreOlder };
}

// ── HTTP face (mounted inside handleHosted: auth + CSRF + ticket
//    gates already ran there; every route is owner-scoped by ctx.user) ──

function jsonErrBase35(res, status, code, message) {
  if (res.headersSent) { try { res.end(); } catch { /* noop */ } return; }
  const body35 = JSON.stringify(message ? { error: code, message } : { error: code });
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body35) }); /* loopcont35 */
  res.end(body35);
}
/* loopcont35: group errors carried no message (client toasted the raw
   code); map the code families onto existing chat-dict copy. */
function grpErrKey35(code) {
  const c = String(code || '');
  if (c === 'not_found' || c.endsWith('_not_found') || c === 'group_not_found') return 'errNotFound';
  /* loop56: owner_immutable & friends fell through to hostedDown
     ("service cannot be reached") for a plain validation refusal. */
  if (c.startsWith('invalid_') || c === 'empty_patch' || c.endsWith('_too_long')
      || c === 'chain_budget_out_of_range' || c === 'commander_must_be_bot'
      || c === 'commander_external_forbidden' || c === 'member_not_active'
      || c === 'owner_immutable' || c === 'empty_message'
      || c.startsWith('task_already_') || c === 'task_not_terminal' || c === 'nonce_conflict') return 'errInvalid'; /* loop103 */
  if (c.endsWith('_unavailable') || c === 'runtime_offline' || c === 'group_create_failed') return 'hostedDown';
  return 'errInvalid';
}
async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 1024 * 1024) throw new Error('too large');
    chunks.push(c);
  }
  /* loopnight13: non-object JSON body = empty (body.x / 'k' in body threw on null/primitives). */
  try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
}

export async function handleBwGroupRoutes(ctx, rest) {
  const { req, res, db, cfg, user } = ctx;
  const dict35 = pick('chat', ctx.lang);
  const jsonErr = (r35, s35, c35, m35) => jsonErrBase35(r35, s35, c35, m35
    || ((c35 === 'no_members_selected' || c35 === 'invalid_member_selection') ? dict35.grpPickFirst98 : dict35[grpErrKey35(c35)])); /* loopcont35 + loop98 */
  const method = req.method;
  const group = groupForView(db, user.id);

  /* loop54: /group/state is the name callers guess (and the deep
     test used); it 404'd not_found while /group/messages worked.
     Alias it to the group view, same exists:false empty shape. */
  if (method === 'GET' && (rest === '/group' || rest === '/group/state')) {
    if (!group) {
      // The empty state is a first-class answer, not an error: the
      // client renders "no group yet" from `exists: false`.
      if (!res.headersSent) {
        res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(JSON.stringify({ ok: false, exists: false, error: 'group_not_found' }));
      }
      return;
    }
    const view = await groupView(db, cfg, user, group);
    return ctx.json(200, { ok: true, exists: true, ...view });
  }
  if (method === 'GET' && rest === '/group/candidates') {
    /* loop98: the picker pool, with or without an existing group.
       inGroup marks counted members so the drawer can offer the rest. */
    const { candidates, externalUnavailable } = await groupCandidates98(db, cfg, user);
    const inGroup = new Set();
    if (group) {
      syncBwGroupMembers(db, group);
      for (const m of db.prepare('SELECT * FROM bw_group_members WHERE group_id = ?').all(group.id)) {
        if (isCountedGroupMember98(m)) inGroup.add(m.member_kind + ':' + m.member_ref);
      }
    }
    return ctx.json(200, { ok: true, externalUnavailable,
      candidates: candidates.map((c) => ({ ...c, inGroup: inGroup.has(c.kind + ':' + c.ref) })) });
  }
  if (method === 'POST' && rest === '/group/create') {
    const body = await readJsonBody(req);
    /* loop98: pick first — no pick, no group; a pick naming a
       deleted/disabled/foreign candidate is refused whole, before
       anything is created or revived (no residual room). */
    const selection98 = normalizeGroupSelection98(body.members);
    if (!selection98 || !selection98.length) return jsonErr(res, 400, 'no_members_selected');
    const checked98 = await validateGroupSelection98(db, cfg, user, selection98);
    if (checked98.error) return jsonErr(res, 400, checked98.error);
    /* loop130: rulesText:{} was String()-ed into "[object Object]"
       and stored as the group rules; a revive with no rulesText
       silently wiped the old rules while keeping the old name. */
    if ('rulesText' in body && typeof body.rulesText !== 'string') return jsonErr(res, 400, 'invalid_rules');
    if ('name' in body && typeof body.name !== 'string') return jsonErr(res, 400, 'invalid_name');
    /* loop153: create truncated an over-cap name/rules behind
       success while settings refuses rules_too_long; agree. */
    if (typeof body.name === 'string'
        && Array.from(cleanDisplayName(body.name, GROUP_NAME_MAX_CHARS + 1)).length > GROUP_NAME_MAX_CHARS)
      return jsonErr(res, 400, 'invalid_name');
    if (typeof body.rulesText === 'string' && body.rulesText.length > RULES_MAX_CHARS)
      return jsonErr(res, 400, 'rules_too_long');
    const name = cleanDisplayName(body.name, GROUP_NAME_MAX_CHARS);
    const hasRules130 = typeof body.rulesText === 'string';
    const rules = hasRules130 ? body.rulesText.slice(0, RULES_MAX_CHARS) : '';
    let g = getBwGroup(db, user.id);
    if (g && g.dissolved_at) {
      // Explicit re-create revives the room (auto-ensure never does).
      db.prepare('UPDATE bw_groups SET dissolved_at = NULL, name = ?, rules_text = ?, rules_version = rules_version + 1 WHERE id = ?')
        .run(name || g.name, hasRules130 ? rules : String(g.rules_text || ''), g.id);
      g = getBwGroup(db, user.id);
      insertSystem(db, g.id, { sys: 'created' });
      audit(db, `user:${user.id}`, 'bw_group_recreated', `group=${g.id}`);
    } else if (!g) {
      g = ensureBwGroup(db, user.id, 'manual');
      if (g && (name || rules)) {
        db.prepare('UPDATE bw_groups SET name = ?, rules_text = ? WHERE id = ?').run(name || g.name, rules, g.id);
        g = getBwGroup(db, user.id);
      }
    }
    if (!g) return jsonErr(res, 500, 'group_create_failed');
    /* loop98: the pick IS the roster (fresh create, revive, or a
       racing second create alike) — picked join, unpicked retire. */
    applyGroupSelection98(db, g, checked98.selected, { silent: true });
    audit(db, `user:${user.id}`, 'bw_group_members_picked', `group=${g.id} picked=${checked98.selected.length}`);
    const view = await groupView(db, cfg, user, getBwGroup(db, user.id) || g);
    return ctx.json(200, { ok: true, exists: true, ...view });
  }
  if (method === 'POST' && rest === '/group/members') {
    /* loop98: drawer add — one explicit candidate at a time. */
    if (!group) return jsonErr(res, 404, 'group_not_found');
    const body = await readJsonBody(req);
    const one98 = normalizeGroupSelection98([body]);
    if (!one98 || one98.length !== 1) return jsonErr(res, 400, 'invalid_member_selection');
    const checked98 = await validateGroupSelection98(db, cfg, user, one98);
    if (checked98.error) return jsonErr(res, 400, checked98.error);
    addGroupMember98(db, group, checked98.selected[0]);
    audit(db, `user:${user.id}`, 'bw_group_member_added', `group=${group.id} ref=${checked98.selected[0].ref}`);
    const view = await groupView(db, cfg, user, getBwGroup(db, user.id) || group);
    return ctx.json(200, { ok: true, exists: true, ...view });
  }
  if (!group) return jsonErr(res, 404, 'group_not_found');

  if (method === 'POST' && rest === '/group/dissolve') {
    /* loopnight28: queued-but-unadmitted cards survived dissolve and
       admitted on the first view after a later re-create — a stale
       task executing days later under old rules. Fail them now
       (running runs are untouched; they settle on their own rail). */
    for (const t of db.prepare(
      "SELECT id, meta_json FROM bw_group_messages WHERE group_id = ? AND kind = 'task' AND state_cache IN ('queued','admitting') AND run_ref IS NULL",
    ).all(group.id)) {
      let m = {};
      try { m = JSON.parse(t.meta_json || '{}'); } catch { m = {}; }
      if (!m || typeof m !== 'object' || Array.isArray(m)) m = {};
      const { taskText, claimAt, frameInputs, ...slim } = m;
      db.prepare("UPDATE bw_group_messages SET state_cache = 'failed', meta_json = ? WHERE id = ?")
        .run(JSON.stringify({ ...slim, failClass: 'group_dissolved' }), t.id);
    }
    db.prepare('UPDATE bw_groups SET dissolved_at = ? WHERE id = ?').run(Date.now(), group.id);
    audit(db, `user:${user.id}`, 'bw_group_dissolved', `group=${group.id}`);
    return ctx.json(200, { ok: true, dissolved: true });
  }

  if (method === 'GET' && rest === '/group/messages') {
    /* loopcont48 P1: strict limit on the ACTUAL route (47 fixed the
       community-group route; this BW-group route silently returned
       everything for limit=0/abc and clamped without echo). */
    let limit48 = 100, clamped48 = false;
    if (ctx.query.limit !== undefined) {
      const raw48 = String(ctx.query.limit);
      if (!/^\d+$/.test(raw48) || Number(raw48) < 1)
        return jsonErr(res, 400, 'invalid_limit', 'limit must be a positive whole number (max 200)');
      limit48 = Math.min(200, Number(raw48));
      clamped48 = Number(raw48) > 200;
    }
    for (const k48 of ['after', 'before']) {
      if (ctx.query[k48] !== undefined && !/^\d+$/.test(String(ctx.query[k48])))
        return jsonErr(res, 400, 'invalid_' + k48, k48 + ' must be a non-negative whole number');
    }
    const page92 = await groupMessages(db, cfg, user, group, { after: ctx.query.after, before: ctx.query.before, limit: limit48 });
    return ctx.json(200, { ok: true, messages: page92.messages, hasMoreOlder: page92.hasMoreOlder,
      effectiveLimit: limit48, clamped: clamped48 }); /* loopcont49: always present, not only when true */
  }

  if (method === 'POST' && rest === '/group/messages') {
    const body = await readJsonBody(req);
    // Candidate frames for the shared context (Q8): descriptors only
    // ({ ref, sourceKind, sourceId? }) — the dispatch gate decides
    // what actually enters; the verdict rides the response below.
    /* loopnight107: this send had no idempotency key at all — a
       weak-net timeout after the server routed the message read as
       "failed", and the natural resend posted a second copy AND
       dispatched the @task a second time. The client outbox now
       names one send with a nonce across every retry (community
       group loopnight22 mirror): a duplicate — in flight or landed
       within 24h — returns the first verdict, never re-routes. */
    /* loop130: text:{} was String()-ed by the router into a posted
       "[object Object]" chat row (and routed). Refuse non-strings. */
    if (typeof body.text !== 'string') return jsonErr(res, 400, 'invalid_text');
    /* loop103: frames of the wrong type were silently dropped and
       the send reported success without the attachment. */
    if ('frames' in body && body.frames !== undefined && !Array.isArray(body.frames)) return jsonErr(res, 400, 'invalid_frames');
    const nonce107 = typeof body.clientNonce === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(body.clientNonce) ? body.clientNonce : '';
    const nonceKey107 = nonce107 ? `${user.id}:${group.id}:${nonce107}` : '';
    let flight107 = nonceKey107 ? bwgSendNonces107.get(nonceKey107) : null;
    if (flight107 && Date.now() - flight107.at > 24 * 3600 * 1000) { bwgSendNonces107.delete(nonceKey107); flight107 = null; }
    /* loop103: the same nonce carrying a DIFFERENT message silently
       returned the first verdict and ate the second text. A nonce
       names one send; a different payload under it is a conflict. */
    const payloadHash103 = sha256hex(JSON.stringify([body.text, Array.isArray(body.frames) ? body.frames : []]));
    if (flight107 && flight107.payloadHash103 && flight107.payloadHash103 !== payloadHash103) {
      return jsonErr(res, 409, 'nonce_conflict');
    }
    if (!flight107) {
      const promise = routeGroupMessage(db, cfg, user, group, body.text, {
        frames: Array.isArray(body.frames) ? body.frames : [],
        language: detectMsgLang38(body.text, typeof ctx.lang === 'string' ? ctx.lang : ''), /* loopcont38 */
      });
      flight107 = { at: Date.now(), promise, payloadHash103 }; /* loop103 */
      if (nonceKey107) {
        if (bwgSendNonces107.size > 10000) {
          const now107 = Date.now();
          for (const [k, v] of bwgSendNonces107) if (now107 - v.at > 24 * 3600 * 1000) bwgSendNonces107.delete(k);
          if (bwgSendNonces107.size > 10000) bwgSendNonces107.clear();
        }
        bwgSendNonces107.set(nonceKey107, flight107);
      }
    }
    let r;
    try { r = await flight107.promise; } catch (e) {
      if (nonceKey107 && bwgSendNonces107.get(nonceKey107) === flight107) bwgSendNonces107.delete(nonceKey107);
      throw e;
    }
    if (r.error) {
      if (nonceKey107 && bwgSendNonces107.get(nonceKey107) === flight107) bwgSendNonces107.delete(nonceKey107);
      return jsonErr(res, 400, r.error);
    }
    return ctx.json(201, {
      ok: true, messageId: r.ownerMsgId,
      routed: {
        mode: r.routed,
        dispatched: r.dispatches || [],
        ...(r.rulesVersion ? { rulesVersion: r.rulesVersion } : {}),
      },
    });
  }

  if (method === 'POST' && rest === '/group/commander') {
    const body = await readJsonBody(req);
    /* loop130: memberId:true crowned member 1, 1.5/"abc" wandered
       into lookups. Only null (revoke) or a positive integer. */
    if (body.memberId !== null && body.memberId !== undefined
      && (!Number.isInteger(body.memberId) || body.memberId <= 0)) return jsonErr(res, 400, 'invalid_member');
    const memberId = body.memberId === null || body.memberId === undefined ? null : Number(body.memberId);
    syncBwGroupMembers(db, group);
    if (memberId === null) {
      const prev = group.commander_member_id
        ? db.prepare('SELECT * FROM bw_group_members WHERE id = ?').get(Number(group.commander_member_id))
        : null;
      db.prepare('UPDATE bw_groups SET commander_member_id = NULL WHERE id = ?').run(group.id);
      if (prev && prev.member_kind !== 'owner') updateBwGroupMember(db, group.id, prev.id, { role: 'member' });
      insertSystem(db, group.id, { sys: 'commander_revoked', ref: prev?.member_ref || '' });
      audit(db, `user:${user.id}`, 'bw_group_commander_revoked', `group=${group.id}`);
      const view = await groupView(db, cfg, user, getBwGroup(db, user.id) || group);
      return ctx.json(200, { ok: true, ...view });
    }
    const row = db.prepare('SELECT * FROM bw_group_members WHERE group_id = ? AND id = ?').get(group.id, memberId);
    if (!row) return jsonErr(res, 404, 'member_not_found');
    if (row.member_kind === 'owner') return jsonErr(res, 400, 'commander_must_be_bot');
    if (row.member_kind === 'external') return jsonErr(res, 400, 'commander_external_forbidden');
    if (row.status !== 'active') return jsonErr(res, 400, 'member_not_active');
    const prev = group.commander_member_id && Number(group.commander_member_id) !== memberId
      ? db.prepare('SELECT * FROM bw_group_members WHERE id = ?').get(Number(group.commander_member_id))
      : null;
    if (prev && prev.member_kind !== 'owner') updateBwGroupMember(db, group.id, prev.id, { role: 'member' });
    const set = updateBwGroupMember(db, group.id, memberId, { role: 'commander' });
    if (set.error) return jsonErr(res, 400, set.error);
    db.prepare('UPDATE bw_groups SET commander_member_id = ? WHERE id = ?').run(memberId, group.id);
    insertSystem(db, group.id, { sys: 'commander_set', ref: row.member_ref });
    audit(db, `user:${user.id}`, 'bw_group_commander_set', `group=${group.id} member=${row.member_ref}`);
    const view = await groupView(db, cfg, user, getBwGroup(db, user.id) || group);
    return ctx.json(200, { ok: true, ...view });
  }

  const memberMatch = rest.match(/^\/group\/members\/(\d+)$/);
  if (method === 'PATCH' && memberMatch) {
    const body = await readJsonBody(req);
    const r = updateBwGroupMember(db, group.id, Number(memberMatch[1]), body || {});
    if (r.error) return jsonErr(res, r.error === 'member_not_found' ? 404 : 400, r.error);
    audit(db, `user:${user.id}`, 'bw_group_member_updated', `group=${group.id} member=${memberMatch[1]}`);
    return ctx.json(200, { ok: true, member: r.member });
  }

  if ((method === 'POST' || method === 'PATCH') && rest === '/group/settings') {
    const body = await readJsonBody(req);
    const patch = {};
    /* loop103: an unknown settings field beside a valid one was
       silently dropped (the save reported success). */
    if (Object.keys(body).some((k) => !['name', 'rulesText', 'dutyDefaultEnabled', 'chainBudgetCredits'].includes(k))) {
      return jsonErr(res, 400, 'invalid_patch');
    }
    /* loop130: a wrong-typed field beside a valid one was silently
       dropped (name:123 + rules saved, name quietly unchanged);
       chainBudgetCredits:true passed Number() as 1. Refuse loudly. */
    if ('name' in body && typeof body.name !== 'string') return jsonErr(res, 400, 'invalid_name');
    if ('rulesText' in body && typeof body.rulesText !== 'string') return jsonErr(res, 400, 'invalid_rules');
    if ('dutyDefaultEnabled' in body && typeof body.dutyDefaultEnabled !== 'boolean') return jsonErr(res, 400, 'invalid_duty');
    if (typeof body.name === 'string') {
      /* loop153: over-cap settings name was truncated silently. */
      if (Array.from(cleanDisplayName(body.name, GROUP_NAME_MAX_CHARS + 1)).length > GROUP_NAME_MAX_CHARS)
        return jsonErr(res, 400, 'invalid_name');
      const name = cleanDisplayName(body.name, GROUP_NAME_MAX_CHARS);
      if (!name) return jsonErr(res, 400, 'invalid_name');
      patch.name = name;
    }
    if (typeof body.rulesText === 'string') {
      if (body.rulesText.length > RULES_MAX_CHARS) return jsonErr(res, 400, 'rules_too_long');
      patch.rules_text = body.rulesText;
    }
    if (typeof body.dutyDefaultEnabled === 'boolean') patch.duty_default_enabled = body.dutyDefaultEnabled ? 1 : 0;
    if ('chainBudgetCredits' in body) {
      // Owner-editable chain budget (user ruling 2026-11-28 20:01):
      // an integer in [1, 200] sets the group override; null restores
      // the deployment default. Anything else is refused loudly.
      if (body.chainBudgetCredits === null) {
        patch.chain_budget_credits = null;
      } else {
        const n = typeof body.chainBudgetCredits === 'number' ? body.chainBudgetCredits : NaN;
        if (!Number.isInteger(n) || n < BW_GROUP_CHAIN_BUDGET_MIN || n > BW_GROUP_CHAIN_BUDGET_MAX) {
          return jsonErr(res, 400, 'chain_budget_out_of_range');
        }
        patch.chain_budget_credits = n;
      }
    }
    if (!Object.keys(patch).length) return jsonErr(res, 400, 'empty_patch');
    if (patch.name !== undefined) db.prepare('UPDATE bw_groups SET name = ? WHERE id = ?').run(patch.name, group.id);
    if (patch.rules_text !== undefined && patch.rules_text !== String(group.rules_text || '')) {
      db.prepare('UPDATE bw_groups SET rules_text = ?, rules_version = rules_version + 1 WHERE id = ?')
        .run(patch.rules_text, group.id);
      const g2 = getBwGroup(db, user.id);
      insertSystem(db, group.id, { sys: 'rules_updated', version: Number(g2?.rules_version) || 0 });
    }
    if (patch.duty_default_enabled !== undefined) {
      db.prepare('UPDATE bw_groups SET duty_default_enabled = ? WHERE id = ?').run(patch.duty_default_enabled, group.id);
    }
    if (patch.chain_budget_credits !== undefined) {
      db.prepare('UPDATE bw_groups SET chain_budget_credits = ? WHERE id = ?').run(patch.chain_budget_credits, group.id);
    }
    audit(db, `user:${user.id}`, 'bw_group_settings', `group=${group.id} fields=${Object.keys(patch).join(',')}`);
    const view = await groupView(db, cfg, user, getBwGroup(db, user.id) || group);
    return ctx.json(200, { ok: true, ...view });
  }

  const redispatchMatch = rest.match(/^\/group\/tasks\/(\d+)\/redispatch$/);
  /* loop130: redispatch had no idempotency — a poll re-render
     rebuilt the button enabled mid-flight and a second tap started
     a second chain (double run, double budget). Same task within
     60s returns the first verdict, in flight or landed. */
  if (method === 'POST' && redispatchMatch) {
    /* loopcont33: refresh first so a stale state_cache cannot
       disguise a completed task, then guard by state — ONLY
       failed/canceled may redispatch. A completed task rerun via
       API double-charged and answered newer group context (mz2);
       the UI hiding the button was never a server guard. */
    try { await refreshGroupTasks(db, cfg, user, group); } catch { /* guard below still applies */ }
    const task = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND id = ? AND kind = 'task'`)
      .get(group.id, Number(redispatchMatch[1]));
    if (!task) return jsonErr(res, 404, 'task_not_found');
    const dict33 = pick('chat', ctx.lang);
    if (task.state_cache === 'completed') return jsonErr(res, 409, 'task_already_completed', dict33.grpTaskDone);
    if (task.state_cache !== 'failed' && task.state_cache !== 'canceled') return jsonErr(res, 409, 'task_not_terminal', dict33.grpTaskBusy);
    let meta = {};
    try { meta = JSON.parse(task.meta_json || '{}'); } catch { meta = {}; }
    const { bots, externals } = await rosterFor(db, cfg, user, group);
    const target = bots.find((b) => b.agentRef === task.sender_ref);
    if (!target || target.status !== 'active' || target.role === 'excluded') return jsonErr(res, 400, 'member_not_active'); /* loopnight28 */
    // A re-dispatch is a NEW chain (design §2.4): the failed card
    // keeps its own chain; the retry starts a fresh budget bucket.
    const reKey130 = `${user.id}:${group.id}:${task.id}`;
    let reFlight130 = bwgRedispatch130.get(reKey130);
    if (reFlight130 && Date.now() - reFlight130.at > 60000) { bwgRedispatch130.delete(reKey130); reFlight130 = null; }
    if (!reFlight130) {
      const chainRef = `bwgrp:${group.id}:re:${task.id}:${Date.now()}`;
      const promise = dispatchGroupTask(db, cfg, user, group, {
      member: target, mode: meta.via || 'mention',
      contextMode: target.memberId === Number(group.commander_member_id) ? 'commander' : (meta.via === 'duty' ? 'duty' : 'mention'),
      triggerText: meta.triggerText || task.body || '',
      parentMessageId: task.parent_message_id || null, chainRef,
      rosterLines: rosterLines(bots, target.agentRef, externals),
      // Re-gate the original frame inputs against the CURRENT ledger:
      // a grant revoked since the first dispatch must not resurrect
      // the frames through a redispatch.
        frames: Array.isArray(meta.frameInputs) ? meta.frameInputs : [],
        language: detectMsgLang38(meta.triggerText || task.body || '', typeof ctx.lang === 'string' ? ctx.lang : ''), /* loopcont38 */
        contextBeforeId: Number(task.parent_message_id) || Number(task.id) || 0, /* loopcont33: isolate old task context */
      });
      reFlight130 = { at: Date.now(), promise };
      if (bwgRedispatch130.size > 1000) bwgRedispatch130.clear();
      bwgRedispatch130.set(reKey130, reFlight130);
    }
    let d;
    try { d = await reFlight130.promise; } catch (e) {
      if (bwgRedispatch130.get(reKey130) === reFlight130) bwgRedispatch130.delete(reKey130);
      throw e;
    }
    if (d.error) {
      if (bwgRedispatch130.get(reKey130) === reFlight130) bwgRedispatch130.delete(reKey130);
      return jsonErr(res, 502, d.error);
    }
    return ctx.json(201, {
      ok: true, taskMsgId: d.taskMsgId, runId: d.runId || null, queued: !!d.queued,
      ...(d.frames ? { frames: d.frames } : {}),
    });
  }

  /* loopcont35: group task cancel — the self-rescue surface that did not
     exist. Queued/admitting cards cancel in place (never admitted);
     running/waiting cards cancel their ext run (framework cancel also
     releases approval waits, nothing is approved). Terminal cards answer
     409 honestly. After cancelling, refresh drains the queue behind it. */
  const cancelMatch35 = rest.match(/^\/group\/tasks\/(\d+)\/cancel$/);
  if (method === 'POST' && cancelMatch35) {
    let task = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND id = ? AND kind = 'task'`)
      .get(group.id, Number(cancelMatch35[1]));
    if (!task) return jsonErr(res, 404, 'task_not_found');
    if (TERMINAL_STATES.has(task.state_cache)) {
      return jsonErr(res, 409, 'task_already_terminal', dict35.grpTaskDone);
    }
    // Admitting race: the admit CAS may be mid-flight; give it a beat so
    // run_ref lands and the real run gets cancelled, not just the card.
    for (let i35 = 0; i35 < 4 && task.state_cache === 'admitting' && !task.run_ref; i35++) {
      await new Promise((r35) => setTimeout(r35, 300));
      task = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND id = ? AND kind = 'task'`).get(group.id, task.id) || task;
    }
    if (task.run_ref) {
      try { await svc(db, cfg).cancelRun(user.id, task.run_ref); } catch { /* card claim below still lands */ }
    }
    const claim35 = db.prepare(`UPDATE bw_group_messages SET state_cache = 'canceled'
      WHERE id = ? AND state_cache IN ('queued','admitting','running','waiting_approval','waiting_input')`).run(task.id);
    if (!claim35.changes) {
      try { await refreshGroupTasks(db, cfg, user, group); } catch { /* state below is the answer */ }
      const now35 = db.prepare('SELECT state_cache FROM bw_group_messages WHERE id = ?').get(task.id);
      return ctx.json(200, { ok: true, taskId: task.id, state: now35?.state_cache || task.state_cache, alreadyTerminal: true });
    }
    let meta35 = {};
    try { meta35 = JSON.parse(task.meta_json || '{}'); } catch { meta35 = {}; }
    const { taskText: _tt35, claimAt: _ca35, ...slim35 } = meta35;
    db.prepare('UPDATE bw_group_messages SET meta_json = ? WHERE id = ?')
      .run(JSON.stringify({ ...slim35, failClass: 'canceled_by_owner' }), task.id);
    db.prepare(`INSERT INTO bw_group_messages
      (group_id, sender_kind, sender_ref, kind, body, meta_json, parent_message_id, chain_id, run_ref, created_at)
      VALUES (?, 'bot', ?, 'result', ?, ?, ?, ?, ?, ?)`)
      .run(group.id, task.sender_ref, dict35.grpCanceled || '',
        JSON.stringify({ taskId: task.id, state: 'canceled', failClass: 'canceled_by_owner' }),
        task.id, task.chain_id || null, task.run_ref || null, Date.now());
    audit(db, `user:${user.id}`, 'bw_group_task_canceled', `group=${group.id} task=${task.id} from=${task.state_cache}`);
    try { await refreshGroupTasks(db, cfg, user, group); } catch { /* watchdog drains */ }
    return ctx.json(200, { ok: true, taskId: task.id, state: 'canceled' });
  }

  const resultMatch = rest.match(/^\/group\/tasks\/(\d+)\/result$/);
  if (method === 'GET' && resultMatch) {
    const task = db.prepare(`SELECT * FROM bw_group_messages WHERE group_id = ? AND id = ? AND kind = 'task'`)
      .get(group.id, Number(resultMatch[1]));
    if (!task || !task.run_ref) return jsonErr(res, 404, 'task_not_found');
    const rr = await svc(db, cfg).runResult(user.id, task.run_ref);
    if (!rr.ok) return jsonErr(res, 404, 'result_not_found');
    return ctx.json(200, {
      ok: true, state: rr.state,
      text: String(rr.text || ''), summary: String(rr.summary || ''),
      ...(rr.blockedOn ? { blockedOn: rr.blockedOn } : {}),
    });
  }

  return jsonErr(res, 404, 'not_found');
}
