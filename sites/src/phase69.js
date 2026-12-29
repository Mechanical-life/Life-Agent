// Phase 6-9 (2026-12-13): Telegram group/channel governance, enterprise
// orgs/RBAC/budgets/receipts/audit/retention, device+cloud dispatch and
// artifacts. Own implementation. Every row is owner/member scoped in SQL;
// foreign ids answer the same 404 as missing ids. No external signups, no
// spending: channel posts are sent by the existing AI bot only where it is
// already an admin, and only after explicit approval in this surface.
import { randomBytes } from 'node:crypto';
import { createInvite, revokeIssuedInvites116, localizeNotification58 } from './spaces.js'; /* loopnight116; loop71 dispatch localisation */
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopnight28 */
import { ensurePhase69Tables } from './schema-registry.js'; /* decouple-d11 */
export { ensurePhase69Tables }; /* decouple-d11 */

const id = (p) => `${p}_${randomBytes(9).toString('base64url')}`;
const clean = (v, max) => (typeof v === 'string' ? truncateChars(v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim(), max) : ''); /* loopnight28: no split surrogates */
const cleanText = (v, max) => (typeof v === 'string' ? truncateChars(v.replace(/\u0000/g, '').trim(), max) : ''); /* loopnight28 */
const intIn = (v, lo, hi, dflt) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Math.round(Number(v)))) : dflt);
export const ORG_ROLES = ['owner', 'admin', 'member', 'viewer'];
const rank = (r) => ({ viewer: 1, member: 2, admin: 3, owner: 4 }[r] || 0);
export const roleAtLeast = (role, need) => rank(role) >= rank(need);

const cleanClientId = (v) => {
  const c = clean(v, 80);
  return /^[A-Za-z0-9_-]{8,80}$/.test(c) ? c : '';
};
const dayKey = (at = Date.now()) => new Date(at).toISOString().slice(0, 10);
function p69Audit(db, orgId, actor, action, detail = '') {
  try { db.prepare('INSERT INTO p69_audit (org_id,actor_user_id,action,detail,created_at) VALUES (?,?,?,?,?)')
    .run(orgId || '', actor || 0, action, String(detail).slice(0, 300), Date.now()); } catch { /* audit never breaks the op */ }
}

/* ---------- Telegram group/channel governance (Phase 6) ---------- */
export function registerTgChat(db, { chatId, ownerUserId, kind, title }) {
  ensurePhase69Tables(db);
  const cid = String(chatId || '');
  if (!/^-?\d+$/.test(cid) || !ownerUserId) return null;
  const now = Date.now();
  const existing = db.prepare('SELECT * FROM p69_tg_chats WHERE chat_id = ?').get(cid);
  if (existing && existing.owner_user_id !== ownerUserId) return { conflict: true };
  if (existing) {
    db.prepare('UPDATE p69_tg_chats SET title = ?, kind = ?, updated_at = ? WHERE chat_id = ?')
      .run(cleanDisplayName(title, 120) || existing.title, /* loopnight28 */ kind === 'channel' ? 'channel' : 'group', now, cid);
  } else {
    db.prepare(`INSERT INTO p69_tg_chats (chat_id,owner_user_id,kind,title,created_at,updated_at)
      VALUES (?,?,?,?,?,?)`).run(cid, ownerUserId, kind === 'channel' ? 'channel' : 'group', cleanDisplayName(title, 120), now, now); /* loopnight28 */
  }
  return tgChatRow(db.prepare('SELECT * FROM p69_tg_chats WHERE chat_id = ?').get(cid), db);
}
function tgChatRow(r, db) {
  const usedToday = db ? db.prepare('SELECT COUNT(*) AS n FROM p69_tg_usage WHERE chat_id = ? AND day = ?')
    .get(r.chat_id, dayKey()).n : 0;
  return { chatId: r.chat_id, kind: r.kind, title: r.title, enabled: !!r.enabled,
    adminsOnly: !!r.admins_only, quotaMode: r.quota_mode, dailyCap: r.daily_cap,
    usedToday, createdAt: r.created_at, updatedAt: r.updated_at };
}
export function listTgChats(db, userId) {
  ensurePhase69Tables(db);
  return db.prepare('SELECT * FROM p69_tg_chats WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 100')
    .all(userId).map((r) => tgChatRow(r, db));
}
export function updateTgChat(db, userId, chatId, patch) {
  ensurePhase69Tables(db);
  /* loop69 P2: governance patch silent cluster (org loop68 twin) —
     enabled:"false"/adminsOnly:"true"/quotaMode:"bogus" silently
     kept the old value behind a 200, dailyCap:true became 1,
     "abc" kept, -5 clamped to 0 (=cap off), 1.5 rounded; an empty
     patch bumped updated_at + audit. The owner believed the group
     was disabled/capped while it stayed live. Stated fields strict
     before lookup; omitted fields keep partial-patch semantics. */
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)
      || Object.keys(patch).some((k) => !['enabled', 'adminsOnly', 'quotaMode', 'dailyCap'].includes(k))
      || !Object.keys(patch).length
      || (patch.enabled !== undefined && typeof patch.enabled !== 'boolean')
      || (patch.adminsOnly !== undefined && typeof patch.adminsOnly !== 'boolean')
      || (patch.quotaMode !== undefined && !['actor', 'owner', 'pool'].includes(patch.quotaMode))
      || (patch.dailyCap !== undefined
          && (typeof patch.dailyCap !== 'number' || !Number.isInteger(patch.dailyCap)
              || patch.dailyCap < 0 || patch.dailyCap > 100000)))
    return { error: 'invalid_tg_chat_patch' };
  const row = db.prepare('SELECT * FROM p69_tg_chats WHERE chat_id = ? AND owner_user_id = ?').get(String(chatId), userId);
  if (!row) return null;
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : row.enabled;
  const adminsOnly = patch.adminsOnly !== undefined ? (patch.adminsOnly ? 1 : 0) : row.admins_only;
  const quotaMode = patch.quotaMode !== undefined ? patch.quotaMode : row.quota_mode;
  const dailyCap = patch.dailyCap !== undefined ? patch.dailyCap : row.daily_cap;
  db.prepare('UPDATE p69_tg_chats SET enabled=?,admins_only=?,quota_mode=?,daily_cap=?,updated_at=? WHERE chat_id=?')
    .run(enabled, adminsOnly, quotaMode, dailyCap, Date.now(), row.chat_id);
  p69Audit(db, '', userId, 'tg_chat_update', `${row.chat_id} enabled=${enabled} adminsOnly=${adminsOnly} quota=${quotaMode} cap=${dailyCap}`);
  return tgChatRow(db.prepare('SELECT * FROM p69_tg_chats WHERE chat_id = ?').get(row.chat_id), db);
}
// Gateway policy check: unregistered groups keep legacy behaviour
// (actor billing, no cap) so existing groups never break; a registered
// group is governed. Returns the billing subject to charge.
export function tgGroupPolicy(db, { chatId, actorTgId, actorSubject }) {
  ensurePhase69Tables(db);
  const row = db.prepare('SELECT * FROM p69_tg_chats WHERE chat_id = ?').get(String(chatId));
  if (!row) return { allowed: true, registered: false, billingSubject: actorSubject };
  if (!row.enabled) return { allowed: false, registered: true, reason: 'group_disabled' };
  const used = db.prepare('SELECT COUNT(*) AS n FROM p69_tg_usage WHERE chat_id = ? AND day = ?')
    .get(row.chat_id, dayKey()).n;
  if (row.daily_cap > 0 && used >= row.daily_cap) {
    return { allowed: false, registered: true, reason: 'group_daily_cap', usedToday: used, dailyCap: row.daily_cap };
  }
  const billingSubject = row.quota_mode === 'owner' ? `u:${row.owner_user_id}` : actorSubject;
  return { allowed: true, registered: true, adminsOnly: !!row.admins_only,
    quotaMode: row.quota_mode, billingSubject, usedToday: used, dailyCap: row.daily_cap };
}
export function recordTgGroupUse(db, { chatId, actorTgId, billingSubject }) {
  ensurePhase69Tables(db);
  db.prepare('INSERT INTO p69_tg_usage (chat_id,actor_tg_id,billing_subject,day,created_at) VALUES (?,?,?,?,?)')
    .run(String(chatId), String(actorTgId || ''), String(billingSubject || ''), dayKey(), Date.now());
  return { ok: true };
}

/* ---------- Channel posts: draft -> approve -> schedule -> sent ---------- */
const postRow = (r) => ({ id: r.id, chatId: r.chat_id, text: r.text, materialUrl: r.material_url,
  status: r.status, scheduledAt: r.scheduled_at, approvedBy: r.approved_by,
  sentAt: r.sent_at, error: r.error, createdAt: r.created_at, updatedAt: r.updated_at });
export function listChannelPosts(db, userId) {
  ensurePhase69Tables(db);
  return db.prepare(`SELECT * FROM p69_channel_posts WHERE owner_user_id = ? ORDER BY CASE WHEN status IN ('draft','approved','scheduled','sending','failed') THEN 0 ELSE 1 END, created_at DESC, rowid DESC LIMIT 100`) /* loopnight28: a scheduled post must stay cancellable */
    .all(userId).map(postRow);
}
export function createChannelPost(db, userId, input) {
  ensurePhase69Tables(db);
  /* loop69 P3: chatId:["-100…"] String()-coerced to the real chat,
     text:123/materialUrl:123 clean()-dropped, unknown fields rode —
     all masked by chat_not_registered on a bogus chat. Stated
     fields strict before the chat lookup. */
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((k) => !['chatId', 'text', 'materialUrl'].includes(k))
      || typeof input.chatId !== 'string' || !/^-?\d+$/.test(input.chatId)
      || typeof input.text !== 'string'
      || (input.materialUrl !== undefined && typeof input.materialUrl !== 'string'))
    return { error: 'invalid_post' };
  const chatId = input.chatId;
  const chat = db.prepare('SELECT * FROM p69_tg_chats WHERE chat_id = ? AND owner_user_id = ?').get(chatId, userId);
  if (!chat) return { error: 'chat_not_registered' };
  /* loop153: over-cap post text / material URL were silently
     truncated (a cut URL then failed or pointed elsewhere). */
  if (cleanText(input.text, 4001).length > 4000) return { error: 'invalid_text' };
  if (typeof input.materialUrl === 'string' && clean(input.materialUrl, 501).length > 500)
    return { error: 'invalid_material_url' };
  const text = cleanText(input.text, 4000);
  if (!text) return { error: 'invalid_text' };
  const materialUrl = clean(input.materialUrl, 500);
  if (materialUrl) { /* loopnight28: prefix test let credentialed/spaced URLs through */
    let u = null; try { u = new URL(materialUrl); } catch { /* invalid below */ }
    if (!u || u.protocol !== 'https:' || !u.hostname || u.username || u.password) return { error: 'invalid_material_url' };
  }
  const now = Date.now();
  const pid = id('post');
  db.prepare(`INSERT INTO p69_channel_posts (id,owner_user_id,chat_id,text,material_url,status,created_at,updated_at)
    VALUES (?,?,?,?,?,'draft',?,?)`).run(pid, userId, chatId, text, materialUrl, now, now);
  return { post: postRow(db.prepare('SELECT * FROM p69_channel_posts WHERE id = ?').get(pid)) };
}
export function transitionChannelPost(db, userId, postId, action, scheduledAt) {
  ensurePhase69Tables(db);
  /* loop69 P3: action:123 masked by post_not_found; scheduledAt as a
     numeric string was Number()-accepted. Stated shapes strict. */
  if (!['approve', 'schedule', 'send_now', 'cancel'].includes(action))
    return { error: 'invalid_transition' };
  if (action === 'schedule' && typeof scheduledAt !== 'number')
    return { error: 'invalid_schedule' };
  const row = db.prepare('SELECT * FROM p69_channel_posts WHERE id = ? AND owner_user_id = ?').get(String(postId), userId);
  if (!row) return null;
  const now = Date.now();
  /* loopnight28: disabling governance for a chat must stop its
     queued posts, not just live replies. */
  if (action === 'schedule' || action === 'send_now') {
    const chat = db.prepare('SELECT enabled FROM p69_tg_chats WHERE chat_id = ? AND owner_user_id = ?').get(row.chat_id, userId);
    if (!chat || !chat.enabled) return { error: 'chat_disabled' };
  }
  if (action === 'approve' && row.status === 'draft') {
    db.prepare("UPDATE p69_channel_posts SET status='approved',approved_by=?,updated_at=? WHERE id=?").run(userId, now, row.id);
  } else if (action === 'schedule' && (row.status === 'approved' || row.status === 'scheduled' || row.status === 'failed')) { /* loopnight16: failed had no retry path */
    const at = scheduledAt; /* loop69: type-checked above */
    if (!Number.isFinite(at) || at < now - 60000 || at > now + 366 * 86400000) return { error: 'invalid_schedule' };
    db.prepare("UPDATE p69_channel_posts SET status='scheduled',scheduled_at=?,updated_at=? WHERE id=?").run(Math.round(at), now, row.id);
  } else if (action === 'send_now' && (row.status === 'approved' || row.status === 'failed')) {
    db.prepare("UPDATE p69_channel_posts SET status='scheduled',scheduled_at=?,updated_at=? WHERE id=?").run(now, now, row.id);
  } else if (action === 'cancel' && ['draft', 'approved', 'scheduled'].includes(row.status)) {
    db.prepare("UPDATE p69_channel_posts SET status='cancelled',updated_at=? WHERE id=?").run(now, row.id);
  } else return { error: 'invalid_transition' };
  p69Audit(db, '', userId, 'channel_post_' + action, row.id);
  return { post: postRow(db.prepare('SELECT * FROM p69_channel_posts WHERE id = ?').get(row.id)) };
}
// Gateway claim: due scheduled posts flip to 'sending' atomically so two
// pollers can never double-post. The gateway reports sent/failed back.
export function claimDueChannelPosts(db, limit = 10) {
  ensurePhase69Tables(db);
  const now = Date.now();
  /* loopnight16: a gateway that died after claiming left the post in
     'sending' forever — no report, no retry, no surface. A claim
     older than 15m is failed (not requeued: the send may have landed,
     a silent requeue could double-post; failed now has a retry path
     via schedule/send_now above). updated_at is the claim stamp. */
  db.prepare("UPDATE p69_channel_posts SET status='failed',error='claim_timeout',updated_at=? WHERE status='sending' AND updated_at < ?")
    .run(now, now - 15 * 60 * 1000);
  /* loopnight28: governance disabled (or owner blocked) after
     scheduling — the post fails honestly instead of sending into a
     chat the owner turned off; failed keeps its retry path. */
  db.prepare(`UPDATE p69_channel_posts SET status='failed',error='chat_disabled',updated_at=?
    WHERE status='scheduled' AND scheduled_at <= ? AND NOT EXISTS
      (SELECT 1 FROM p69_tg_chats c WHERE c.chat_id = p69_channel_posts.chat_id
         AND c.owner_user_id = p69_channel_posts.owner_user_id AND c.enabled = 1)`)
    .run(now, now);
  db.prepare(`UPDATE p69_channel_posts SET status='failed',error='owner_blocked',updated_at=?
    WHERE status='scheduled' AND scheduled_at <= ? AND EXISTS
      (SELECT 1 FROM users u WHERE u.id = p69_channel_posts.owner_user_id AND u.status = 'blocked')`)
    .run(now, now);
  const due = db.prepare(`SELECT * FROM p69_channel_posts WHERE status='scheduled' AND scheduled_at <= ?
    ORDER BY scheduled_at LIMIT ?`).all(now, Math.min(50, Math.max(1, Math.floor(Number(limit)) || 10))); /* loopnight13 floor */
  const claimed = [];
  for (const r of due) {
    const u = db.prepare("UPDATE p69_channel_posts SET status='sending',updated_at=? WHERE id=? AND status='scheduled'")
      .run(now, r.id);
    if (u.changes) claimed.push(postRow({ ...r, status: 'sending' }));
  }
  return claimed;
}
export function reportChannelPost(db, postId, ok, error) {
  ensurePhase69Tables(db);
  const now = Date.now();
  const u = ok
    ? db.prepare("UPDATE p69_channel_posts SET status='sent',sent_at=?,error='',updated_at=? WHERE id=? AND status='sending'").run(now, now, String(postId))
    : db.prepare("UPDATE p69_channel_posts SET status='failed',error=?,updated_at=? WHERE id=? AND status='sending'").run(clean(error, 300) || 'send_failed', now, String(postId));
  return { ok: u.changes > 0 };
}

/* ---------- Enterprise orgs (Phase 7) ---------- */
function orgRow(db, r, userId) {
  const rawMembers = db.prepare(`SELECT m.user_id, m.role, u.email, u.display_name FROM p69_org_members m
    LEFT JOIN users u ON u.id = m.user_id WHERE m.org_id = ? ORDER BY m.created_at`).all(r.id);
  const myRaw = rawMembers.find((m) => m.user_id === userId);
  /* loopnight28: every viewer/member could harvest the whole org's
     emails from this projection. Emails are for the member themself
     and org admins/owner (who manage invites); others get names. */
  const canSeeEmail = myRaw && roleAtLeast(myRaw.role, 'admin');
  const members = rawMembers.map((m) => ({ userId: m.user_id, role: m.role,
    email: (canSeeEmail || m.user_id === userId) ? (m.email || '') : '',
    displayName: m.display_name || '' }));
  const mine = members.find((m) => m.userId === userId);
  return { id: r.id, name: r.name, ownerUserId: r.owner_user_id, seats: r.seats,
    seatsUsed: members.length, budgetCapCredits: r.budget_cap_credits,
    budgetEnforced: !!r.budget_enforced, retentionDays: r.retention_days,
    myRole: mine ? mine.role : null, members, createdAt: r.created_at };
}
export function listOrgs(db, userId) {
  ensurePhase69Tables(db);
  return db.prepare(`SELECT o.* FROM p69_orgs o JOIN p69_org_members m ON m.org_id = o.id
    WHERE m.user_id = ? ORDER BY o.created_at`).all(userId).map((r) => orgRow(db, r, userId));
}
export function createOrg(db, userId, name) {
  ensurePhase69Tables(db);
  /* loop153: an over-cap org name was silently truncated. */
  if (typeof name === 'string' && Array.from(cleanDisplayName(name, 81)).length > 80)
    return { error: 'invalid_name' };
  const n = cleanDisplayName(name, 80); // loopnight15: org name is shown to members (bidi strip)
  if (!n) return { error: 'invalid_name' };
  const count = db.prepare('SELECT COUNT(*) AS n FROM p69_orgs WHERE owner_user_id = ?').get(userId).n;
  if (count >= 20) return { error: 'org_limit' };
  const oid = id('org'); const now = Date.now();
  db.prepare('INSERT INTO p69_orgs (id,name,owner_user_id,created_at,updated_at) VALUES (?,?,?,?,?)')
    .run(oid, n, userId, now, now);
  db.prepare("INSERT INTO p69_org_members (org_id,user_id,role,created_at) VALUES (?,?,'owner',?)").run(oid, userId, now);
  p69Audit(db, oid, userId, 'org_create', n);
  return { org: orgRow(db, db.prepare('SELECT * FROM p69_orgs WHERE id = ?').get(oid), userId) };
}
function orgFor(db, orgId, userId) {
  const org = db.prepare('SELECT * FROM p69_orgs WHERE id = ?').get(String(orgId));
  if (!org) return null;
  const member = db.prepare('SELECT role FROM p69_org_members WHERE org_id = ? AND user_id = ?').get(org.id, userId);
  if (!member) return null; // foreign org == missing org
  return { org, role: member.role };
}
export function updateOrg(db, userId, orgId, patch) {
  ensurePhase69Tables(db);
  const ctx = orgFor(db, orgId, userId);
  if (!ctx) return null;
  if (!roleAtLeast(ctx.role, 'admin')) return { error: 'forbidden_role' };
  const o = ctx.org;
  /* loop68 P2/P3: stated-but-invalid org fields silently rewrote the
     org — budgetCapCredits:"abc" became 0 (cap cleared, enforcement
     gate is cap>0 so the spend guard switched OFF), seats:true/null
     clamped to 1, retentionDays:true to 7, name:123/budgetEnforced:
     "false" silently kept the old value, all behind a 200 echo.
     Stated fields must carry valid values. */
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)
      || !Object.keys(patch).length /* loop153: empty patch bumped updated_at + audit behind a 200 (tg-chat twin) */
      || Object.keys(patch).some((k) => !['name','seats','budgetCapCredits','budgetEnforced','retentionDays'].includes(k))
      || (patch.name !== undefined && (!cleanDisplayName(patch.name, 80)
          || Array.from(cleanDisplayName(patch.name, 81)).length > 80)) /* loop153: over-cap name truncated */
      || (patch.seats !== undefined && (!Number.isInteger(patch.seats) || patch.seats < 1 || patch.seats > 1000))
      || (patch.budgetCapCredits !== undefined
          && (typeof patch.budgetCapCredits !== 'number' || !Number.isFinite(patch.budgetCapCredits)
              || patch.budgetCapCredits < 0 || patch.budgetCapCredits > 1e9))
      || (patch.budgetEnforced !== undefined && typeof patch.budgetEnforced !== 'boolean')
      || (patch.retentionDays !== undefined
          && (!Number.isInteger(patch.retentionDays) || patch.retentionDays < 7 || patch.retentionDays > 3650)))
    return { error: 'invalid_org_patch' };
  const seats = patch.seats !== undefined ? patch.seats : o.seats;
  const used = db.prepare('SELECT COUNT(*) AS n FROM p69_org_members WHERE org_id = ?').get(o.id).n;
  if (seats < used) return { error: 'seats_below_used' };
  const cap = patch.budgetCapCredits !== undefined
    ? patch.budgetCapCredits : o.budget_cap_credits; /* loop68: validated above */
  const enforced = typeof patch.budgetEnforced === 'boolean' ? (patch.budgetEnforced ? 1 : 0) : o.budget_enforced;
  const retention = patch.retentionDays !== undefined ? patch.retentionDays : o.retention_days; /* loop68 */
  const name = patch.name !== undefined ? (cleanDisplayName(patch.name, 80) || o.name) : o.name;
  db.prepare('UPDATE p69_orgs SET name=?,seats=?,budget_cap_credits=?,budget_enforced=?,retention_days=?,updated_at=? WHERE id=?')
    .run(name, seats, cap, enforced, retention, Date.now(), o.id);
  p69Audit(db, o.id, userId, 'org_update', `seats=${seats} cap=${cap} enforced=${enforced} retention=${retention}`);
  return { org: orgRow(db, db.prepare('SELECT * FROM p69_orgs WHERE id = ?').get(o.id), userId) };
}
export function addOrgMember(db, userId, orgId, input = {}) {
  ensurePhase69Tables(db);
  /* loop69 P2: same class as invites — role:"vewer" silently became
     member (wider than stated viewer), memberUserId:true targeted
     userId 1, email+memberUserId silently picked the id. */
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((k) => !['email', 'memberUserId', 'role'].includes(k)))
    return { error: 'invalid_member' };
  const { email, memberUserId, role } = input;
  if (role !== undefined && (!ORG_ROLES.includes(role) || role === 'owner'))
    return { error: 'invalid_role' };
  if (email !== undefined && typeof email !== 'string') return { error: 'invalid_member' };
  if (memberUserId !== undefined
      && (typeof memberUserId !== 'number' || !Number.isInteger(memberUserId) || memberUserId <= 0))
    return { error: 'invalid_member' };
  if (email !== undefined && memberUserId !== undefined) return { error: 'invalid_member' };
  const ctx = orgFor(db, orgId, userId);
  if (!ctx) return null;
  const newRole = role !== undefined ? role : 'member';
  let target = null;
  if (memberUserId) target = db.prepare('SELECT id FROM users WHERE id = ?').get(Number(memberUserId));
  else if (email) target = db.prepare('SELECT id FROM users WHERE lower(email) = lower(?)').get(clean(email, 200));
  if (!target) return { error: 'user_not_found' };
  const existing = db.prepare('SELECT role FROM p69_org_members WHERE org_id = ? AND user_id = ?').get(ctx.org.id, target.id);
  if (existing) {
    // Role change for someone already in the team: admin only, and
    // never at/above the actor's own rank unless owner.
    if (!roleAtLeast(ctx.role, 'admin')) return { error: 'forbidden_role' };
    if (ctx.role !== 'owner' && rank(newRole) >= rank(ctx.role)) return { error: 'role_escalation' };
    /* loopnight28: an admin could demote a peer admin; the owner row
       silently no-opped while reporting success. Only the owner
       touches admin/owner rows (self-demotion stays allowed). */
    if (existing.role === 'owner') return { error: 'forbidden_role' };
    if (existing.role === 'admin' && ctx.role !== 'owner' && target.id !== userId) return { error: 'forbidden_role' };
    db.prepare('UPDATE p69_org_members SET role = ? WHERE org_id = ? AND user_id = ?').run(newRole, ctx.org.id, target.id);
    p69Audit(db, ctx.org.id, userId, 'org_member_role', `user=${target.id} role=${newRole}`);
    return { org: orgRow(db, ctx.org, userId) };
  }
  // New teammate: consent flow (2026-12-13). Admin/owner sends a pending
  // invitation; a non-admin member only submits a proposal an admin must
  // approve before any invitation exists. Nobody auto-joins.
  const used = db.prepare('SELECT COUNT(*) AS n FROM p69_org_members WHERE org_id = ?').get(ctx.org.id).n;
  if (used >= ctx.org.seats) return { error: 'seats_full' };
  const r = createInvite(db, userId, { scope: 'org', scopeId: ctx.org.id, inviteeUserId: target.id, role: newRole });
  if (r.error) return r;
  p69Audit(db, ctx.org.id, userId, r.proposal ? 'org_invite_proposed' : 'org_invite_sent', `user=${target.id} role=${newRole}`);
  return { org: orgRow(db, ctx.org, userId), invite: r.invite, proposal: !!r.proposal };
}
export function removeOrgMember(db, userId, orgId, memberUserId) {
  ensurePhase69Tables(db);
  /* loop69 P3: Number(true)===1 / Number([id])===id eviction coercion. */
  if (typeof memberUserId !== 'number' || !Number.isInteger(memberUserId) || memberUserId <= 0)
    return { error: 'invalid_member' };
  const ctx = orgFor(db, orgId, userId);
  if (!ctx) return null;
  const targetId = memberUserId;
  const self = targetId === userId;
  if (!self && !roleAtLeast(ctx.role, 'admin')) return { error: 'forbidden_role' };
  if (targetId === ctx.org.owner_user_id) return { error: 'owner_cannot_leave' };
  /* loopnight28: admin removing a peer admin — owner only. */
  if (!self && ctx.role !== 'owner') {
    const t = db.prepare('SELECT role FROM p69_org_members WHERE org_id = ? AND user_id = ?').get(ctx.org.id, targetId);
    if (t && t.role === 'admin') return { error: 'forbidden_role' };
  }
  const u = db.prepare('DELETE FROM p69_org_members WHERE org_id = ? AND user_id = ?').run(ctx.org.id, targetId);
  if (!u.changes) return { error: 'member_not_found' };
  if (!self) revokeIssuedInvites116(db, 'org', ctx.org.id, targetId); /* loopnight116: removed admin's org invites stayed acceptable */
  p69Audit(db, ctx.org.id, userId, 'org_member_remove', `user=${targetId}`);
  return { org: orgRow(db, ctx.org, userId) };
}
function orgSubjects(db, orgId) {
  const members = db.prepare('SELECT user_id FROM p69_org_members WHERE org_id = ?').all(orgId);
  const subjects = [];
  for (const m of members) {
    subjects.push(`u:${m.user_id}`);
    try {
      const tg = db.prepare("SELECT provider_uid FROM identities WHERE user_id = ? AND provider = 'telegram'").all(m.user_id);
      for (const t of tg) subjects.push(`tg:${t.provider_uid}`);
    } catch { /* identities table shape is stable; ignore */ }
  }
  return subjects;
}
export function orgUsage(db, orgId, now = Date.now()) {
  const subjects = orgSubjects(db, orgId);
  if (!subjects.length) return { monthCredits: 0, monthRuns: 0, bySubject: [] };
  const monthStart = new Date(now); monthStart.setUTCDate(1); monthStart.setUTCHours(0, 0, 0, 0);
  const ph = subjects.map(() => '?').join(',');
  let rows = [];
  try {
    rows = db.prepare(`SELECT subject, COUNT(*) AS runs,
      SUM(CASE WHEN credits < 0 THEN -credits ELSE 0 END) AS spent
      FROM credit_ledger WHERE subject IN (${ph}) AND kind IN ('run_charge','payg_charge')
      AND created_at >= ? GROUP BY subject`).all(...subjects, monthStart.getTime());
  } catch { rows = []; }
  return { monthCredits: Math.round(rows.reduce((s, r) => s + (r.spent || 0), 0) * 100) / 100,
    monthRuns: rows.reduce((s, r) => s + r.runs, 0),
    bySubject: rows.map((r) => ({ subject: r.subject, runs: r.runs, credits: Math.round((r.spent || 0) * 100) / 100 })) };
}
// Billing gate hook: only enforced orgs with a positive cap block, and
// only their members. Owner-subject bypass happens before this in
// billing.checkRun, so the platform owner is never locked out.
export function orgBudgetBlocked(db, subject, now = Date.now()) {
  try {
    const m = /^u:(\d+)$/.exec(String(subject || ''));
    if (!m) return false;
    const has = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='p69_orgs'").get();
    if (!has) return false;
    const orgs = db.prepare(`SELECT o.* FROM p69_orgs o JOIN p69_org_members mm ON mm.org_id = o.id
      WHERE mm.user_id = ? AND o.budget_enforced = 1 AND o.budget_cap_credits > 0`).all(Number(m[1]));
    for (const o of orgs) {
      if (orgUsage(db, o.id, now).monthCredits >= o.budget_cap_credits) return true;
    }
    return false;
  } catch { return false; }
}
export function orgReceipts(db, userId, orgId) {
  ensurePhase69Tables(db);
  const ctx = orgFor(db, orgId, userId);
  if (!ctx) return null;
  if (!roleAtLeast(ctx.role, 'admin')) return { error: 'forbidden_role' };
  const memberIds = db.prepare('SELECT user_id FROM p69_org_members WHERE org_id = ?').all(ctx.org.id).map((r) => r.user_id);
  if (!memberIds.length) return { receipts: [] };
  const ph = memberIds.map(() => '?').join(',');
  let rows = [];
  try {
    rows = db.prepare(`SELECT order_no, product_name, quantity, amount, currency, status, user_id, created_at
      FROM orders WHERE user_id IN (${ph}) ORDER BY created_at DESC LIMIT 200`).all(...memberIds);
  } catch { rows = []; }
  return { receipts: rows.map((r) => ({ orderNo: r.order_no, product: r.product_name, quantity: r.quantity,
    amount: r.amount, currency: r.currency, status: r.status, userId: r.user_id, createdAt: r.created_at })) };
}
export function orgAuditExport(db, userId, orgId) {
  ensurePhase69Tables(db);
  const ctx = orgFor(db, orgId, userId);
  if (!ctx) return null;
  if (!roleAtLeast(ctx.role, 'admin')) return { error: 'forbidden_role' };
  /* loopnight94: LIMIT 1000 silently presented a partial audit
     trail as the whole export; fetch one extra row to say so. */
  const rowsAll94 = db.prepare('SELECT actor_user_id, action, detail, created_at FROM p69_audit WHERE org_id = ? ORDER BY created_at DESC LIMIT 1001')
    .all(ctx.org.id);
  const truncated94 = rowsAll94.length > 1000;
  const rows = truncated94 ? rowsAll94.slice(0, 1000) : rowsAll94;
  /* loopnight15: CSV formula injection — detail carries the org
     name verbatim (org_create), and a quoted field starting with
     =/+/-/@/|/% is still executed as a formula by Excel/Sheets
     when an admin opens the export. Prefix those with an apostrophe
     (spreadsheet text marker). BOM so Excel reads CJK detail as
     UTF-8 instead of mojibake; a malformed created_at must not
     throw the whole export (toISOString on Invalid Date throws). */
  const esc = (v) => {
    let s = String(v ?? '');
    if (/^[\t\r]/.test(s) || /^\s*[=+\-@|%]/.test(s)) s = "'" + s;
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = '\uFEFF' + ['created_at,actor_user_id,action,detail',
    ...rows.map((r) => {
      const d = new Date(r.created_at);
      return [Number.isNaN(d.getTime()) ? '' : d.toISOString(), r.actor_user_id, esc(r.action), esc(r.detail)].join(',');
    })].join('\n');
  return { rows: rows.map((r) => ({ actorUserId: r.actor_user_id, action: r.action, detail: r.detail, createdAt: r.created_at })), csv, truncated: truncated94 };
}
export function orgRetentionPurge(db, userId, orgId) {
  ensurePhase69Tables(db);
  const ctx = orgFor(db, orgId, userId);
  if (!ctx) return null;
  if (!roleAtLeast(ctx.role, 'admin')) return { error: 'forbidden_role' };
  const cutoff = Date.now() - ctx.org.retention_days * 86400000;
  /* loopnight28: posts/dispatch/tg-usage rows carry no org_id, so
     membership alone attributed every member's PERSONAL history to
     this org — an admin setting retention to 7d could purge other
     members' data. Only the org audit log is org-scoped; the rest
     purges the actor's own rows. */
  const counts = {};
  counts.audit = db.prepare('DELETE FROM p69_audit WHERE org_id = ? AND created_at < ?').run(ctx.org.id, cutoff).changes;
  counts.posts = db.prepare(`DELETE FROM p69_channel_posts WHERE owner_user_id = ?
    AND status IN ('sent','failed','cancelled') AND created_at < ?`).run(userId, cutoff).changes;
  counts.dispatch = db.prepare(`DELETE FROM p69_dispatch WHERE user_id = ?
    AND status IN ('done','rejected','failed') AND created_at < ?`).run(userId, cutoff).changes;
  counts.tgUsage = db.prepare(`DELETE FROM p69_tg_usage WHERE created_at < ? AND chat_id IN
    (SELECT chat_id FROM p69_tg_chats WHERE owner_user_id = ?)`).run(cutoff, userId).changes;
  p69Audit(db, ctx.org.id, userId, 'retention_purge', JSON.stringify(counts));
  return { purged: counts, retentionDays: ctx.org.retention_days };
}

/* ---------- Device + cloud dispatch (Phase 8) ---------- */
export function registerDevice(db, userId, input = {}) {
  ensurePhase69Tables(db);
  /* loop69 P3: name:123/kind:123 silently dropped (stored ''/'web',
     or kept the old name on re-register) and unknown fields rode a
     200; live-masked by device_limit on the test account. */
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((k) => !['deviceId', 'name', 'kind'].includes(k))
      || typeof input.deviceId !== 'string'
      || (input.name !== undefined && typeof input.name !== 'string')
      || (input.kind !== undefined && typeof input.kind !== 'string'))
    return { error: 'invalid_device' };
  const { deviceId, name, kind } = input;
  const did = clean(deviceId, 80);
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(did)) return { error: 'invalid_device' };
  const now = Date.now();
  const existing = db.prepare('SELECT * FROM p69_devices WHERE id = ?').get(did);
  if (existing && existing.user_id !== userId) return { error: 'device_conflict' };
  if (existing) db.prepare('UPDATE p69_devices SET last_seen=?,name=?,kind=? WHERE id=?')
    .run(now, cleanDisplayName(name, 60) || existing.name, clean(kind, 20) || existing.kind, did); /* loopnight28 */
  else {
    const n = db.prepare('SELECT COUNT(*) AS n FROM p69_devices WHERE user_id = ?').get(userId).n;
    if (n >= 20) return { error: 'device_limit' };
    db.prepare('INSERT INTO p69_devices (id,user_id,name,kind,last_seen,created_at) VALUES (?,?,?,?,?,?)')
      .run(did, userId, cleanDisplayName(name, 60), clean(kind, 20) || 'web', now, now); /* loopnight28 */
  }
  const stored = db.prepare('SELECT * FROM p69_devices WHERE id = ?').get(did); /* loopnight28: echo stored, not the request */
  return { device: { id: did, name: stored?.name || '', kind: stored?.kind || 'web', lastSeen: now } };
}
export const DISPATCH_KINDS = ['notify', 'pick_file', 'shortcut', 'approve'];
const dispatchRow = (r, lang) => {
  const payload = safeJson(r.payload_json);
  /* loop71: system notifications mirrored into dispatch carried the
     raw English title/body into the device panel + local notify,
     while the notification centre localised by kind. Same read-time
     localisation here; user-authored dispatch (no ntfKind) untouched. */
  let title = r.title;
  if (r.kind === 'notify' && payload && payload.ntfKind) {
    const loc71 = localizeNotification58({ kind: payload.ntfKind, title: r.title, body: payload.text || '' }, lang || 'en');
    title = loc71.title; payload.text = loc71.body;
  }
  return { id: r.id, deviceId: r.device_id, kind: r.kind, title,
    payload, status: r.status, result: r.result,
    createdAt: r.created_at, updatedAt: r.updated_at };
};
function safeJson(s) { try { return JSON.parse(s || '{}'); } catch { return {}; } }
export function listDispatch(db, userId, lang) { /* loop71 */
  ensurePhase69Tables(db);
  const devices = db.prepare('SELECT * FROM p69_devices WHERE user_id = ? ORDER BY last_seen DESC').all(userId)
    .map((d) => ({ id: d.id, name: d.name, kind: d.kind, lastSeen: d.last_seen }));
  const items = db.prepare(`SELECT * FROM p69_dispatch WHERE user_id = ? ORDER BY CASE WHEN status IN ('pending','approved') THEN 0 ELSE 1 END, created_at DESC, rowid DESC LIMIT 100`) /* loopnight28: pending approvals stay reachable */
    .all(userId).map((r) => dispatchRow(r, lang)); /* loop71 */
  return { devices, items };
}
export function createDispatch(db, userId, input) {
  ensurePhase69Tables(db);
  /* loop68 P3: deviceId:123 clean()-dropped to '' — a device-bound
     dispatch silently became ANY-device; payload non-string fields
     and a malformed clientId (dedupe off) dropped the same way. */
  if (!input || typeof input !== 'object'
      || (input.deviceId !== undefined && typeof input.deviceId !== 'string')
      || (input.clientId !== undefined && !cleanClientId(input.clientId))
      || (input.payload !== undefined && (!input.payload || typeof input.payload !== 'object'
          || Array.isArray(input.payload)
          || ['text', 'url', 'action'].some((k) => input.payload[k] !== undefined
              && typeof input.payload[k] !== 'string'))))
    return { error: 'invalid_dispatch' };
  const clientId = cleanClientId(input.clientId);
  if (clientId) {
    const seen = db.prepare('SELECT * FROM p69_dispatch WHERE user_id = ? AND client_id = ?').get(userId, clientId);
    if (seen) return { item: dispatchRow(seen), deduplicated: true };
  }
  const kind = DISPATCH_KINDS.includes(input.kind) ? input.kind : '';
  const title = cleanDisplayName(input.title, 160); /* loopnight28 */
  if (!kind || !title) return { error: 'invalid_dispatch' };
  const deviceId = clean(input.deviceId, 80);
  if (deviceId && !db.prepare('SELECT 1 FROM p69_devices WHERE id = ? AND user_id = ?').get(deviceId, userId)) {
    return { error: 'device_not_found' };
  }
  const payload = {};
  if (input.payload && typeof input.payload === 'object') {
    for (const k of ['text', 'url', 'action']) if (typeof input.payload[k] === 'string') payload[k] = input.payload[k].slice(0, 1000);
  }
  /* loopnight10: "//evil.example" and "/\evil.example" both start
     with "/" yet navigate off-site (protocol-relative / backslash
     normalization). Only a single-slash same-origin path or an
     https URL may ride a dispatch shortcut. */
  if (payload.url && !/^\/(?![/\\])/.test(payload.url) && !/^https:\/\//.test(payload.url)) delete payload.url;
  if (payload.url && /^https:\/\//.test(payload.url)) { /* loopnight28 */
    try { const u = new URL(payload.url); if (!u.hostname || u.username || u.password) delete payload.url; }
    catch { delete payload.url; }
  }
  /* loopnight28: dispatch had no cap at all (artifacts/devices/orgs
     all do) — pending rows are unbounded write + list squeeze. */
  const pendingN = db.prepare("SELECT COUNT(*) AS n FROM p69_dispatch WHERE user_id = ? AND status IN ('pending','approved')").get(userId).n;
  if (pendingN >= 100) return { error: 'dispatch_limit' };
  const did = id('dsp'); const now = Date.now();
  try {
    db.prepare(`INSERT INTO p69_dispatch (id,user_id,device_id,kind,title,payload_json,client_id,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?)`).run(did, userId, deviceId, kind, title, JSON.stringify(payload), clientId, now, now);
  } catch (e) {
    // Concurrent retry won the unique index: return its row.
    if (clientId) {
      const seen = db.prepare('SELECT * FROM p69_dispatch WHERE user_id = ? AND client_id = ?').get(userId, clientId);
      if (seen) return { item: dispatchRow(seen), deduplicated: true };
    }
    throw e;
  }
  return { item: dispatchRow(db.prepare('SELECT * FROM p69_dispatch WHERE id = ?').get(did)) };
}
export function revokeDevice(db, userId, deviceId) {
  ensurePhase69Tables(db);
  const did = clean(deviceId, 80);
  const row = db.prepare('SELECT * FROM p69_devices WHERE id=? AND user_id=?').get(did, userId);
  if (!row) return null;
  const now = Date.now();
  const cancelled = db.prepare(`UPDATE p69_dispatch SET status='rejected',result='device_revoked',updated_at=?
    WHERE user_id=? AND device_id=? AND status='pending'`).run(now, userId, did).changes;
  db.prepare('DELETE FROM p69_devices WHERE id=?').run(did);
  p69Audit(db, '', userId, 'device_revoke', `${did} cancelled=${cancelled}`);
  return { ok: true, revoked: did, cancelled };
}
export function resolveDispatch(db, userId, dispatchId, status, result, deviceId = '') {
  ensurePhase69Tables(db);
  if (!['approved', 'rejected', 'done', 'failed'].includes(status)) return { error: 'invalid_status' };
  /* loop69 P3: result:123 clean()-dropped to '' behind a resolved
     200; deviceId:123 dropped to '' (device_mismatch at best). */
  if (result !== undefined && typeof result !== 'string') return { error: 'invalid_result' };
  if (deviceId !== undefined && deviceId !== '' && typeof deviceId !== 'string')
    return { error: 'invalid_result' };
  const row = db.prepare('SELECT * FROM p69_dispatch WHERE id = ? AND user_id = ?').get(String(dispatchId), userId);
  if (!row) return null;
  if (row.status !== 'pending' && !(row.status === 'approved' && (status === 'done' || status === 'failed'))) {
    return { error: 'invalid_transition' };
  }
  // Device-bound dispatch: only the named device may resolve it.
  // loopnight28: omitting deviceId used to bypass the binding.
  if (row.device_id && row.device_id !== clean(deviceId, 80)) {
    return { error: 'device_mismatch' };
  }
  db.prepare('UPDATE p69_dispatch SET status=?,result=?,updated_at=? WHERE id=?')
    .run(status, clean(result, 1000), Date.now(), row.id);
  return { item: dispatchRow(db.prepare('SELECT * FROM p69_dispatch WHERE id = ?').get(row.id)) };
}

/* ---------- Artifacts (Phase 9 panel) ---------- */
const artifactRow = (r) => ({ id: r.id, title: r.title, kind: r.kind, content: r.content,
  createdAt: r.created_at, updatedAt: r.updated_at });
export function listArtifacts(db, userId) {
  ensurePhase69Tables(db);
  return db.prepare('SELECT * FROM p69_artifacts WHERE user_id = ? ORDER BY updated_at DESC, rowid DESC LIMIT 200') /* loopnight28: cap is 200, list showed 100 — older artifacts unreachable */
    .all(userId).map(artifactRow);
}
export function createArtifact(db, userId, input) {
  ensurePhase69Tables(db);
  /* loop68 P3: kind:"bogus" silently became 'note' and content:123
     an EMPTY artifact behind a 201 (live-proven); a malformed
     clientId silently disabled dedupe. */
  if (!input || typeof input !== 'object'
      || (input.kind !== undefined && !['note', 'report', 'table', 'code', 'link'].includes(input.kind))
      || (input.content !== undefined && typeof input.content !== 'string')
      || (input.clientId !== undefined && !cleanClientId(input.clientId)))
    return { error: 'invalid_artifact' };
  const clientId = cleanClientId(input.clientId);
  if (clientId) {
    const seen = db.prepare('SELECT * FROM p69_artifacts WHERE user_id = ? AND client_id = ?').get(userId, clientId);
    if (seen) return { artifact: artifactRow(seen), deduplicated: true };
  }
  const title = cleanDisplayName(input.title, 160); /* loopnight28 */
  if (!title) return { error: 'invalid_title' };
  const kind = ['note', 'report', 'table', 'code', 'link'].includes(input.kind) ? input.kind : 'note';
  const n = db.prepare('SELECT COUNT(*) AS n FROM p69_artifacts WHERE user_id = ?').get(userId).n;
  if (n >= 200) return { error: 'artifact_limit' };
  const aid = id('art'); const now = Date.now();
  try {
    db.prepare('INSERT INTO p69_artifacts (id,user_id,title,kind,content,client_id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(aid, userId, title, kind, cleanText(input.content, 60000), clientId, now, now);
  } catch (e) {
    if (clientId) {
      const seen = db.prepare('SELECT * FROM p69_artifacts WHERE user_id = ? AND client_id = ?').get(userId, clientId);
      if (seen) return { artifact: artifactRow(seen), deduplicated: true };
    }
    throw e;
  }
  return { artifact: artifactRow(db.prepare('SELECT * FROM p69_artifacts WHERE id = ?').get(aid)) };
}
export function deleteArtifact(db, userId, artifactId) {
  ensurePhase69Tables(db);
  return db.prepare('DELETE FROM p69_artifacts WHERE id = ? AND user_id = ?').run(String(artifactId), userId).changes > 0;
}

/* ---------- Hosted route handler (called from hosted.js) ---------- */
export function handlePhase69(db, userId, method, rest, body, lang) { /* loop71 */
  ensurePhase69Tables(db);
  const ok = (json, status = 200) => ({ status, json });
  const err = (code, status = 400) => ({ status, json: { error: code } });
  let m;
  if (rest === '/tg-chats' && method === 'GET') return ok({ chats: listTgChats(db, userId), posts: listChannelPosts(db, userId) });
  if ((m = rest.match(/^\/tg-chats\/(-?\d+)$/)) && method === 'POST') {
    const chat = updateTgChat(db, userId, m[1], body || {});
    if (!chat) return err('chat_not_found', 404); /* loop69 */
    return chat.error ? err(chat.error) : ok({ chat });
  }
  if (rest === '/channel-posts' && method === 'POST') {
    const r = createChannelPost(db, userId, body || {});
    return r.error ? err(r.error, r.error === 'chat_not_registered' ? 404 : 400) : ok(r, 201);
  }
  if ((m = rest.match(/^\/channel-posts\/([A-Za-z0-9_-]+)$/)) && method === 'POST') {
    if (!body || typeof body !== 'object'
        || Object.keys(body).some((k) => !['action', 'scheduledAt'].includes(k)))
      return err('invalid_transition'); /* loop69 */
    const r = transitionChannelPost(db, userId, m[1], body?.action, body?.scheduledAt);
    if (!r) return err('post_not_found', 404);
    return r.error ? err(r.error) : ok(r);
  }
  if (rest === '/orgs' && method === 'GET') {
    return ok({ orgs: listOrgs(db, userId).map((o) => ({ ...o, usage: orgUsage(db, o.id) })) });
  }
  if (rest === '/orgs' && method === 'POST') {
    const r = createOrg(db, userId, body?.name);
    return r.error ? err(r.error) : ok(r, 201);
  }
  if ((m = rest.match(/^\/orgs\/([A-Za-z0-9_-]+)(\/(members|receipts|audit-export|retention-purge))?$/))) {
    const [, orgId, , sub] = m;
    if (!sub && method === 'POST') {
      const r = updateOrg(db, userId, orgId, body || {});
      if (!r) return err('org_not_found', 404);
      return r.error ? err(r.error, r.error === 'forbidden_role' ? 403 : 400) : ok(r);
    }
    if (sub === 'members' && method === 'POST') {
      /* loop69: remove stated alongside add fields was ambiguous —
         remove silently won. Exactly one shape per call. */
      if (body && typeof body === 'object' && 'remove' in body
          && Object.keys(body).some((k) => k !== 'remove'))
        return err('invalid_member');
      const r = body && typeof body === 'object' && 'remove' in body
        ? removeOrgMember(db, userId, orgId, body.remove)
        : addOrgMember(db, userId, orgId, body || {});
      if (!r) return err('org_not_found', 404);
      return r.error ? err(r.error, r.error === 'forbidden_role' ? 403 : r.error === 'user_not_found' ? 404 : 400) : ok(r);
    }
    if (sub === 'receipts' && method === 'GET') {
      const r = orgReceipts(db, userId, orgId);
      if (!r) return err('org_not_found', 404);
      return r.error ? err(r.error, 403) : ok(r);
    }
    if (sub === 'audit-export' && method === 'GET') {
      const r = orgAuditExport(db, userId, orgId);
      if (!r) return err('org_not_found', 404);
      return r.error ? err(r.error, 403) : ok(r);
    }
    if (sub === 'retention-purge' && method === 'POST') {
      const r = orgRetentionPurge(db, userId, orgId);
      if (!r) return err('org_not_found', 404);
      return r.error ? err(r.error, 403) : ok(r);
    }
    return err('not_found', 404);
  }
  if (rest === '/devices' && method === 'GET') return ok(listDispatch(db, userId, lang)); /* loop71 */
  if (rest === '/devices' && method === 'POST') {
    const r = registerDevice(db, userId, body || {});
    return r.error ? err(r.error) : ok(r);
  }
  if ((m = rest.match(/^\/devices\/([A-Za-z0-9_-]+)\/revoke$/)) && method === 'POST') {
    const r = revokeDevice(db, userId, m[1]);
    return !r ? err('device_not_found', 404) : ok(r);
  }
  if (rest === '/dispatch' && method === 'POST') {
    const r = createDispatch(db, userId, body || {});
    return r.error ? err(r.error, r.error === 'device_not_found' ? 404 : 400) : ok(r, 201);
  }
  if ((m = rest.match(/^\/dispatch\/([A-Za-z0-9_-]+)$/)) && method === 'POST') {
    if (!body || typeof body !== 'object'
        || Object.keys(body).some((k) => !['status', 'result', 'deviceId'].includes(k)))
      return err('invalid_dispatch'); /* loop69 */
    const r = resolveDispatch(db, userId, m[1], body?.status, body?.result, body?.deviceId);
    if (!r) return err('dispatch_not_found', 404);
    return r.error ? err(r.error) : ok(r);
  }
  if (rest === '/artifacts' && method === 'GET') return ok({ artifacts: listArtifacts(db, userId) });
  if (rest === '/artifacts' && method === 'POST') {
    const r = createArtifact(db, userId, body || {});
    return r.error ? err(r.error) : ok(r, 201);
  }
  if ((m = rest.match(/^\/artifacts\/([A-Za-z0-9_-]+)$/)) && method === 'DELETE') {
    return deleteArtifact(db, userId, m[1]) ? ok({ ok: true, deleted: true }) : err('artifact_not_found', 404);
  }
  return null;
}
export const PHASE69_PREFIXES = ['/tg-chats', '/channel-posts', '/orgs', '/devices', '/dispatch', '/artifacts'];
export const isPhase69Rest = (rest) => PHASE69_PREFIXES.some((p) => rest === p || rest.startsWith(p + '/'));
