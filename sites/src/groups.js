// Community phase-2 data layer (T-35 group chat): official preset public groups + invite-only private groups, all on the plaintext governable surface.
// Design source of truth: goals/bot-work-site-group/hidden_files/t35-community-design.md sections 3.1/11.
// Write-surface discipline matches phase 1: every write action re-reads users.status (isActiveUser); mute is enforced at send time.
import { getSetting } from './settings.js';
import { isActiveUser, getProfile, authorOf } from './community.js';
import { groupOwnerSuccession } from './db.js';
import { plainExcerpt } from './markdown.js';
import { truncateChars, cleanDisplayName } from './name-clean.js'; /* loopnight23/27 */

export const OFFICIAL_SLUGS = ['lobby', 'framework', 'ops', 'workshop'];
export const GROUP_NAME_MAX = 60;
export const GROUP_DESC_MAX = 300;

// —— Operations parameters (configurable on the HQ surface, community group; falls back to defaults when the DB has no row) ——
const numSetting = (db, key, dflt) => {
  const raw = getSetting(db, key);
  if (raw === '') return dflt;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : dflt;
};
export const msgPerMin = (db) => numSetting(db, 'communityGroupMsgPerMin', 20);
export const msgMaxLen = (db) => numSetting(db, 'communityGroupMsgMax', 2000);
export const maxMembers = (db) => numSetting(db, 'communityGroupMaxMembers', 200);
export const maxGroupsPerUser = (db) => numSetting(db, 'communityGroupMaxPerUser', 5);

// —— Groups themselves ——
export const getGroup = (db, id) => db.prepare('SELECT * FROM groups WHERE id = ?').get(Number(id));
export const getGroupBySlug = (db, slug) => db.prepare('SELECT * FROM groups WHERE slug = ?').get(String(slug || ''));
export const listOfficialGroups = (db) =>
  db.prepare("SELECT * FROM groups WHERE kind = 'official' AND dissolved_at IS NULL ORDER BY id").all();
export const memberCount = (db, groupId) =>
  db.prepare('SELECT COUNT(*) AS n FROM group_members WHERE group_id = ?').get(groupId).n;
export const lastMessage = (db, groupId) =>
  db.prepare('SELECT id, body, user_id, created_at FROM group_messages WHERE group_id = ? AND deleted_at IS NULL ORDER BY id DESC LIMIT 1').get(groupId);

export function groupCard(db, g) {
  return { ...g, memberCount: memberCount(db, g.id), last: lastMessage(db, g.id) };
}

export const getMembership = (db, groupId, userId) =>
  userId ? db.prepare('SELECT * FROM group_members WHERE group_id = ? AND user_id = ?').get(groupId, userId) : null;
export const isMember = (db, groupId, userId) => Boolean(getMembership(db, groupId, userId));
export const listMembers = (db, groupId) =>
  db.prepare('SELECT * FROM group_members WHERE group_id = ? ORDER BY joined_at ASC, user_id ASC').all(groupId);
export const myGroups = (db, userId) =>
  db.prepare(`SELECT g.* FROM groups g JOIN group_members m ON m.group_id = g.id
    WHERE m.user_id = ? AND g.dissolved_at IS NULL ORDER BY g.kind, g.id`).all(userId);
export const myPendingInvites = (db, userId) =>
  db.prepare(`SELECT i.*, g.name AS group_name, g.id AS gid FROM group_invites i
    JOIN groups g ON g.id = i.group_id
    WHERE i.invitee_id = ? AND i.status = 'pending' AND g.dissolved_at IS NULL ORDER BY i.id DESC LIMIT 100`).all(userId); /* loopnight27: unbounded invite list */

const bumpEpoch = (db, groupId) =>
  db.prepare('UPDATE groups SET member_epoch = member_epoch + 1 WHERE id = ?').run(groupId);

// Join an official public group (anyone may join and leave; writes pass the account-status gate). Error codes: gone / blocked / full.
export function joinGroup(db, groupId, userId) {
  const g = getGroup(db, groupId);
  /* loopnight115: private groups are invite-only — the kind check
     lived only in the HTTP handler, so any other caller of this
     data-layer function could join a private group uninvited.
     Same 'gone' shape as E13 (existence never leaks). */
  if (!g || g.dissolved_at || g.kind !== 'official') throw new Error('gone');
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  if (getMembership(db, groupId, userId)) return getMembership(db, groupId, userId);
  if (memberCount(db, groupId) >= maxMembers(db)) throw new Error('full');
  db.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?,?,?,?)')
    .run(groupId, userId, 'member', Date.now());
  bumpEpoch(db, groupId);
  return getMembership(db, groupId, userId);
}

// Leave a group: an owner leaving goes through succession (earliest member succeeds; the group dissolves if empty); official groups have no owner and leave directly.
export function leaveGroup(db, groupId, userId) {
  const m = getMembership(db, groupId, userId);
  if (!m) return false;
  const g = getGroup(db, groupId);
  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, userId);
  // An owner leaving goes through succession (the +1 happens uniformly inside the succession function, avoiding double increments); ordinary members leaving do +1 here.
  if (g && g.owner_user_id === userId) groupOwnerSuccession(db, groupId);
  else bumpEpoch(db, groupId);
  return true;
}

// Create a private (invite-only) group: the creator is the owner. Error codes: blocked / no_profile / limit / bad_name.
export function createPrivateGroup(db, userId, { name, description = '' }) {
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  if (!getProfile(db, userId)) throw new Error('no_profile');
  /* loopnight27: group name/description are shown to invitees and
     members — bidi controls could visually impersonate an official
     group; code-point cap like other display names. */
  /* loop165: a stated non-string name/description was String()-
     coerced into a real group ("[object Object]", 123, ["x"]) and
     a description over the form's maxlength=300 was silently
     truncated behind the success redirect. Stated garbage refuses
     and creates nothing; absent description keeps the '' default. */
  if (typeof name !== 'string') throw new Error('bad_name');
  const nm = cleanDisplayName(name, GROUP_NAME_MAX + 1);
  if (!nm || Array.from(nm).length > GROUP_NAME_MAX) throw new Error('bad_name');
  if (typeof description !== 'string'
      || Array.from(cleanDisplayName(description, GROUP_DESC_MAX + 1)).length > GROUP_DESC_MAX)
    throw new Error('bad_desc');
  const owned = db.prepare("SELECT COUNT(*) AS n FROM groups WHERE owner_user_id = ? AND kind = 'private' AND dissolved_at IS NULL").get(userId).n;
  if (owned >= maxGroupsPerUser(db)) throw new Error('limit');
  const now = Date.now();
  const info = db.prepare(`INSERT INTO groups (kind, slug, name, description, owner_user_id, created_at)
    VALUES ('private', NULL, ?, ?, ?, ?)`).run(nm, cleanDisplayName(description, GROUP_DESC_MAX), userId, now);
  const g = getGroup(db, info.lastInsertRowid);
  try {
    db.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?,?,?,?)')
      .run(g.id, userId, 'owner', now);
  } catch (e) { /* loopnight27: no ownerless group eating the quota */
    db.prepare('DELETE FROM groups WHERE id = ?').run(g.id); throw e;
  }
  return g;
}

// Invite (by the invitee's user_id, already resolved from handle): only the owner/admins may invite; private groups only.
// Error codes: gone / forbidden / already_member / already_invited / full / blocked.
export function inviteToGroup(db, groupId, inviterId, inviteeId) {
  const g = getGroup(db, groupId);
  if (!g || g.dissolved_at || g.kind !== 'private') throw new Error('gone');
  const inviter = getMembership(db, groupId, inviterId);
  if (!inviter || !['owner', 'admin'].includes(inviter.role)) throw new Error('forbidden');
  if (!isActiveUser(db, inviterId)) throw new Error('blocked');
  /* loopnight27: invitee must be a live account, and pending invites
     are capped per group/inviter (member cap alone allowed unbounded
     invite spam rows aimed at arbitrary handles). */
  if (!isActiveUser(db, inviteeId)) throw new Error('blocked');
  const pendGroup = db.prepare("SELECT COUNT(*) AS n FROM group_invites WHERE group_id = ? AND status = 'pending'").get(groupId).n;
  const pendMine = db.prepare("SELECT COUNT(*) AS n FROM group_invites WHERE inviter_id = ? AND status = 'pending'").get(inviterId).n;
  if (pendGroup >= 100 || pendMine >= 20) throw new Error('full');
  if (getMembership(db, groupId, inviteeId)) throw new Error('already_member');
  if (db.prepare("SELECT id FROM group_invites WHERE group_id = ? AND invitee_id = ? AND status = 'pending'").get(groupId, inviteeId)) throw new Error('already_invited');
  if (memberCount(db, groupId) >= maxMembers(db)) throw new Error('full');
  const info = db.prepare(`INSERT INTO group_invites (group_id, inviter_id, invitee_id, status, created_at)
    VALUES (?,?,?,'pending',?)`).run(groupId, inviterId, inviteeId, Date.now());
  return db.prepare('SELECT * FROM group_invites WHERE id = ?').get(info.lastInsertRowid);
}

// Respond to an invitation: accept=true joins (epoch+1); false = declined. Error codes: gone / forbidden / full / blocked.
export function respondInvite(db, inviteId, userId, accept) {
  const inv = db.prepare('SELECT * FROM group_invites WHERE id = ?').get(Number(inviteId));
  if (!inv || inv.status !== 'pending') throw new Error('gone');
  if (inv.invitee_id !== userId) throw new Error('forbidden');
  const g = getGroup(db, inv.group_id);
  if (!g || g.dissolved_at) {
    db.prepare("UPDATE group_invites SET status = 'declined', decided_at = ? WHERE id = ?").run(Date.now(), inv.id);
    throw new Error('gone');
  }
  if (!accept) {
    db.prepare("UPDATE group_invites SET status = 'declined', decided_at = ? WHERE id = ?").run(Date.now(), inv.id);
    return { joined: false, group: g };
  }
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  /* loopnight116: already a member (HQ add / race) + group full
     answered 'full' instead of the idempotent success spaces
     accept gives; and the invite flipped to accepted BEFORE the
     membership insert, so a crash between left accepted-but-not-
     joined with no way back. Membership first, then the flip. */
  if (!getMembership(db, g.id, userId)) {
    if (memberCount(db, g.id) >= maxMembers(db)) throw new Error('full');
    db.prepare('INSERT INTO group_members (group_id, user_id, role, joined_at) VALUES (?,?,?,?)')
      .run(g.id, userId, 'member', Date.now());
    bumpEpoch(db, g.id);
  }
  db.prepare("UPDATE group_invites SET status = 'accepted', decided_at = ? WHERE id = ?").run(Date.now(), inv.id);
  return { joined: true, group: getGroup(db, g.id) };
}

/* loopnight116: pending invites were invisible to the inviter's
   own group — no list, no revoke; already_invited was the only
   signal and a mistaken invite could never be taken back. */
export const listPendingGroupInvites = (db, groupId) =>
  db.prepare("SELECT * FROM group_invites WHERE group_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 100").all(groupId);
export function revokeGroupInvite(db, groupId, actorId, inviteId) {
  const inv = db.prepare('SELECT * FROM group_invites WHERE id = ? AND group_id = ?').get(Number(inviteId), groupId);
  if (!inv || inv.status !== 'pending') throw new Error('gone');
  const actor = getMembership(db, groupId, actorId);
  if (!actor || !['owner', 'admin'].includes(actor.role)) throw new Error('forbidden');
  if (!isActiveUser(db, actorId)) throw new Error('blocked');
  db.prepare("UPDATE group_invites SET status = 'declined', decided_at = ? WHERE id = ?").run(Date.now(), inv.id);
  return inv;
}
// Moderation actions (owner/admins, or HQ with hq=true bypassing the role check — actions still land in audit, recorded by the caller):
// kick (the owner cannot be kicked), mute (muted_until; null = lift). Any membership change does epoch+1.
export function kickMember(db, groupId, actorId, targetId, { hq = false } = {}) {
  const target = getMembership(db, groupId, targetId);
  if (!target) throw new Error('gone');
  if (target.role === 'owner') throw new Error('forbidden');
  if (!hq) {
    const actor = getMembership(db, groupId, actorId);
    if (!actor || !['owner', 'admin'].includes(actor.role)) throw new Error('forbidden');
    if (!isActiveUser(db, actorId)) throw new Error('blocked'); /* loopnight115: write-surface discipline — a restricted admin could still kick via any non-HTTP caller */
    /* loopnight27: admin vs peer admin / self — owner only. */
    if (Number(actorId) === Number(targetId)) throw new Error('forbidden');
    if (actor.role !== 'owner' && target.role === 'admin') throw new Error('forbidden');
  }
  db.prepare('DELETE FROM group_members WHERE group_id = ? AND user_id = ?').run(groupId, targetId);
  db.prepare("UPDATE group_invites SET status = 'declined', decided_at = ? WHERE group_id = ? AND invitee_id = ? AND status = 'pending'")
    .run(Date.now(), groupId, targetId);
  /* loopnight116: a kicked admin's pending invites stayed
     acceptable and, with no revoke surface at all, nobody could
     cancel them — private-group access from a thrown-out admin. */
  db.prepare("UPDATE group_invites SET status = 'declined', decided_at = ? WHERE group_id = ? AND inviter_id = ? AND status = 'pending'")
    .run(Date.now(), groupId, targetId);
  bumpEpoch(db, groupId);
  return true;
}
export function muteMember(db, groupId, actorId, targetId, until, { hq = false } = {}) {
  const target = getMembership(db, groupId, targetId);
  if (!target) throw new Error('gone');
  if (target.role === 'owner') throw new Error('forbidden');
  if (!hq) {
    const actor = getMembership(db, groupId, actorId);
    if (!actor || !['owner', 'admin'].includes(actor.role)) throw new Error('forbidden');
    if (!isActiveUser(db, actorId)) throw new Error('blocked'); /* loopnight115: same write gate as kick */
    if (Number(actorId) === Number(targetId)) throw new Error('forbidden'); /* loopnight27 */
    if (actor.role !== 'owner' && target.role === 'admin') throw new Error('forbidden');
  }
  /* loopnight27: mute horizon capped at 30d (a far-future until was
     a permanent mute with no UI saying so); past = lift. */
  const untilMs = until ? Math.min(Number(until) || 0, Date.now() + 30 * 86400000) : null;
  db.prepare('UPDATE group_members SET muted_until = ? WHERE group_id = ? AND user_id = ?')
    .run(untilMs && untilMs > Date.now() ? untilMs : null, groupId, targetId);
  bumpEpoch(db, groupId); /* loopnight115: mute is a membership-state change; kick/join/leave bumped the epoch, mute silently did not */
  return getMembership(db, groupId, targetId);
}
// Transfer ownership (HQ handling surface only; the official takeover path when an owner is banned, design E7): the target must be a current member.
export function transferOwnership(db, groupId, newOwnerId) {
  const g = getGroup(db, groupId);
  if (!g || g.dissolved_at) throw new Error('gone');
  /* loopnight115: official groups have no owner by design — HQ
     transfer created one anyway, handing a member kick/mute power
     over the whole official room and kick-immunity. */
  if (g.kind !== 'private') throw new Error('forbidden');
  const target = getMembership(db, groupId, newOwnerId);
  if (!target) throw new Error('gone');
  if (g.owner_user_id) {
    const old = getMembership(db, groupId, g.owner_user_id);
    if (old && old.role === 'owner') db.prepare("UPDATE group_members SET role = 'member' WHERE group_id = ? AND user_id = ?").run(groupId, g.owner_user_id);
  }
  /* loopnight115: a muted member promoted to owner stayed muted —
     and muteMember refuses to touch the owner, so nobody could
     ever lift it. Ownership clears the mute. */
  db.prepare("UPDATE group_members SET role = 'owner', muted_until = NULL WHERE group_id = ? AND user_id = ?").run(groupId, newOwnerId);
  db.prepare('UPDATE groups SET owner_user_id = ? WHERE id = ?').run(newOwnerId, groupId);
  bumpEpoch(db, groupId);
  return getGroup(db, groupId);
}
export function dissolveGroup(db, groupId) {
  const g = getGroup(db, groupId);
  if (!g || g.dissolved_at) return false;
  db.prepare('UPDATE groups SET dissolved_at = ? WHERE id = ?').run(Date.now(), groupId);
  return true;
}

// —— Messages ——
// Pre-send check chain (WS and HTTP share one gate, linkage E2/E3): group exists -> member -> account status re-read ->
// mute not expired -> length. Rate limiting is a separate gate at the transport layer (ws.js token bucket / HTTP counting).
// Error codes: gone / not_member / blocked / muted / empty / too_long.
export function postGroupMessage(db, groupId, userId, body) {
  const g = getGroup(db, groupId);
  if (!g || g.dissolved_at) throw new Error('gone');
  const m = getMembership(db, groupId, userId);
  if (!m) throw new Error('not_member');
  if (!isActiveUser(db, userId)) throw new Error('blocked');
  if (m.muted_until && m.muted_until > Date.now()) throw new Error('muted');
  const text = String(body || '').trim();
  if (!text) throw new Error('empty');
  if (text.length > msgMaxLen(db)) throw new Error('too_long');
  const info = db.prepare('INSERT INTO group_messages (group_id, user_id, body, created_at) VALUES (?,?,?,?)')
    .run(groupId, userId, text, Date.now());
  return db.prepare('SELECT * FROM group_messages WHERE id = ?').get(info.lastInsertRowid);
}

export const getGroupMessage = (db, id) => db.prepare('SELECT * FROM group_messages WHERE id = ?').get(Number(id));

/* loopnight22: send idempotency. The WS client used to clear the
   draft on socket-write with no ack: an error frame (muted / rate /
   gone) or a half-open socket ate the text, and the HTTP fallback
   reported success as failure (303 -> room HTML -> json parse null)
   so a resend duplicated. A client nonce now names one send across
   both transports: the first landing inserts and records
   user:group:nonce -> row for 24 hours (loopnight107, was 10 minutes); a retry on either
   transport returns the same row instead of a second copy. In-memory
   only (single process, synchronous check-then-insert, no await in
   between); a restart inside the window can still duplicate once,
   which is the pre-existing behaviour, never worse. */
const sendNonces = new Map();
const NONCE_TTL_MS = 24 * 3600 * 1000; /* loopnight107: was 10min — an offline-queued send retrying after a long disconnect outlived the dedupe window and duplicated */
const validNonce = (n) => (typeof n === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(n) ? n : '');
export function peekGroupNonce(db, groupId, userId, nonce) {
  const n = validNonce(nonce);
  if (!n) return null;
  const hit = sendNonces.get(`${userId}:${groupId}:${n}`);
  if (!hit) return null;
  if (Date.now() - hit.at > NONCE_TTL_MS) { sendNonces.delete(`${userId}:${groupId}:${n}`); return null; }
  return getGroupMessage(db, hit.id) || null;
}
export function postGroupMessageIdempotent(db, groupId, userId, body, nonce) {
  const dup = peekGroupNonce(db, groupId, userId, nonce);
  if (dup) return { row: dup, duplicate: true };
  const row = postGroupMessage(db, groupId, userId, body);
  const n = validNonce(nonce);
  if (n) {
    if (sendNonces.size > 10000) {
      const now = Date.now();
      for (const [k, v] of sendNonces) if (now - v.at > NONCE_TTL_MS) sendNonces.delete(k);
      if (sendNonces.size > 10000) sendNonces.clear();
    }
    sendNonces.set(`${userId}:${groupId}:${n}`, { id: row.id, at: Date.now() });
  }
  return { row, duplicate: false };
}

// Backfill / paging: with since, take the earliest limit rows with id>since (gap fill after reconnect); with before, take
// the most recent limit rows with id<before (paging up); with neither, take the most recent limit rows. All returned in id ascending order.
// Soft-deleted messages return as placeholder rows (deleted=true, body emptied) so the id sequence stays continuous and backfill never skips numbers.
export function listGroupMessages(db, groupId, { since = null, before = null, limit = 50, viewerId = null } = {}) {
  /* loopcont47: invalid limit never means "all" — default page. */
  const limRaw47 = Number(limit);
  const lim = Number.isInteger(limRaw47) && limRaw47 >= 1
    ? Math.min(200, limRaw47) : 50;
  let rows;
  if (since != null) {
    rows = db.prepare('SELECT * FROM group_messages WHERE group_id = ? AND id > ? ORDER BY id ASC LIMIT ?')
      .all(groupId, Number(since), lim);
  } else if (before != null) {
    rows = db.prepare('SELECT * FROM group_messages WHERE group_id = ? AND id < ? ORDER BY id DESC LIMIT ?')
      .all(groupId, Number(before), lim).reverse();
  } else {
    rows = db.prepare('SELECT * FROM group_messages WHERE group_id = ? ORDER BY id DESC LIMIT ?')
      .all(groupId, lim).reverse();
  }
  const sums = viewerId != null ? reactionSummary(db, rows.map(r => r.id), viewerId) : {};
  return rows.map(r => messageView(db, r, sums[r.id] || []));
}

// —— F26 reaction pills: the fixed emoji set is pinned server-side (whatever the client sends does not count) ——
export const REACTION_EMOJIS = ['👍', '❤️', '🔥', '🎉', '👀'];
export function reactionSummary(db, messageIds, userId) {
  const out = {};
  if (!messageIds.length) return out;
  const ph = messageIds.map(() => '?').join(',');
  const rows = db.prepare(`SELECT message_id, emoji, COUNT(*) AS n,
      SUM(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
    FROM group_message_reactions WHERE message_id IN (${ph}) GROUP BY message_id, emoji`)
    .all(userId || 0, ...messageIds.map(Number));
  for (const r of rows) {
    (out[r.message_id] ||= []).push({ emoji: r.emoji, count: r.n, mine: Boolean(r.mine) });
  }
  for (const k of Object.keys(out)) {
    out[k].sort((a, b) => (REACTION_EMOJIS.indexOf(a.emoji) + 1 || 99) - (REACTION_EMOJIS.indexOf(b.emoji) + 1 || 99)); /* loopnight114: legacy/unknown emoji sorted FIRST (indexOf -1) */
  }
  return out;
}
/* loopnight114: some keyboards/clients send the bare codepoint
   (\u2764 without the U+FE0F variation selector, or a skin-tone
   variant of \u{1F44D}) for the same reaction — exact-match turned
   a legitimate tap into bad_emoji. Normalise to the pinned set. */
export function normalizeReactionEmoji(emoji) {
  const bare = String(emoji || '').replace(/\uFE0F/g, '').replace(/[\u{1F3FB}-\u{1F3FF}]/gu, '');
  return REACTION_EMOJIS.find((e) => e.replace(/\uFE0F/g, '') === bare) || null;
}
let rxnSeq114 = 0; // loopnight114: monotonic per-process reaction version; parallel toggles/broadcasts must not let a stale summary land last
export function toggleReaction(db, messageId, userId, emoji, want) {
  emoji = normalizeReactionEmoji(emoji);
  if (!emoji) return null;
  const msg = getGroupMessage(db, messageId);
  if (!msg || msg.deleted_at) return null;
  const has = db.prepare('SELECT 1 FROM group_message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?')
    .get(messageId, userId, emoji);
  /* loopnight44: desired-state when the client sends it — a retry
     after a 30s abort used to remove the reaction it just added.
     Bare flip stays for old shells that send no want. */
  const on = want === true || want === false ? want : !has;
  let changed = false;
  if (!on && has) { db.prepare('DELETE FROM group_message_reactions WHERE message_id = ? AND user_id = ? AND emoji = ?').run(messageId, userId, emoji); changed = true; }
  else if (on && !has) { db.prepare('INSERT INTO group_message_reactions (message_id, user_id, emoji, created_at) VALUES (?,?,?,?)').run(messageId, userId, emoji, Date.now()); changed = true; }
  if (changed) rxnSeq114++;
  return { reactions: reactionSummary(db, [messageId], userId)[messageId] || [], seq: rxnSeq114, changed, on, emoji };
}

// Render shape: author handle (null after anonymizing account deletion), soft-delete placeholder.
export function messageView(db, r, reactions = []) {
  const a = r.user_id ? authorOf(db, r.user_id) : null;
  return {
    id: r.id, groupId: r.group_id, userId: r.user_id,
    handle: a ? a.handle : null, displayName: a ? a.display_name : null,
    body: r.deleted_at ? '' : r.body, deleted: Boolean(r.deleted_at),
    createdAt: r.created_at, reactions: r.deleted_at ? [] : reactions, /* loopnight114: deleted rows still carried their reaction pills in JSON */
  };
}

// Group-message report snapshot (called by community.js createReport): same evidence policy as posts/replies.
export function groupMessageSnapshot(db, msgId) {
  const r = getGroupMessage(db, msgId);
  if (!r || r.deleted_at) return null;
  return { excerpt: plainExcerpt(r.body), authorId: r.user_id, groupId: r.group_id };
}
