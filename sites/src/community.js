// Community phase-1 data layer (T-35): handles, forum, announcements, reports. The design source of truth is
// goals/bot-work-site-group/hidden_files/t35-community-design.md（§2/§3.3/§5/§7/§11）。
import { getSetting } from './settings.js';
import { plainExcerpt } from './markdown.js';
import { truncateChars } from './name-clean.js'; /* loopnight23 */
import { normalizeHandleInput } from './ident-norm.js'; /* loopnight43 */

export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;
export const BOARD_SLUGS = ['discussion', 'help', 'share', 'showcase'];
export const TITLE_MAX = 120;
export const BODY_MAX = 10000;

/* loop135: id-shaped arguments are positive safe integers or absent.
   String/float/object ids used to ride SQLite affinity (a string uid
   claimed a handle, a float board minted an orphan post, an object
   uid surfaced a raw "Unknown named parameter" 500). Every face
   below normalizes through this one gate; callers already pass
   numbers from the session/DB rows. */
const posInt135 = (v) => (Number.isSafeInteger(v) && v > 0 ? v : 0);

// ---------- Handles / public profiles ----------
export const getProfile = (db, userId) =>
  posInt135(userId) ? db.prepare('SELECT * FROM community_profiles WHERE user_id = ?').get(userId) : null;
export const profileByHandle = (db, handle) =>
  db.prepare('SELECT * FROM community_profiles WHERE handle = ?').get(normalizeHandleInput(handle)); /* loopnight43: @/space/fullwidth-insensitive, like group invite already was */

// Author public surface: only handle + display_name are exposed; email never enters the community surface. Empty userId (anonymized after account deletion) -> null.
export function authorOf(db, userId) {
  if (!posInt135(userId)) return null;
  const row = db.prepare(`SELECT p.handle, u.display_name FROM community_profiles p
    JOIN users u ON u.id = p.user_id WHERE p.user_id = ?`).get(userId);
  return row || null;
}

// Claim a handle: error codes invalid / taken / retired / has_profile (callers map them to dictionary copy).
export function claimHandle(db, userId, handle) {
  const h = normalizeHandleInput(handle); /* loopnight43 */
  if (!HANDLE_RE.test(h)) throw new Error('invalid');
  /* loop135: a negative/ghost uid claimed (and permanently reserved)
     a handle no profile page could ever show. The claiming user
     must exist; same 'invalid' shape the handle page already maps. */
  if (!posInt135(userId) || !db.prepare('SELECT id FROM users WHERE id = ?').get(userId)) throw new Error('invalid');
  if (getProfile(db, userId)) throw new Error('has_profile');
  if (profileByHandle(db, h)) throw new Error('taken');
  if (db.prepare('SELECT handle FROM community_handles_retired WHERE handle = ?').get(h)) throw new Error('retired');
  try {
    db.prepare('INSERT INTO community_profiles (user_id, handle, created_at) VALUES (?,?,?)')
      .run(userId, h, Date.now());
  } catch (e) {
    /* loopnight33: concurrent claim raced the checks above and surfaced a
       raw SQLite constraint error (500) instead of taken/has_profile. */
    if (getProfile(db, userId)) throw new Error('has_profile');
    if (profileByHandle(db, h)) throw new Error('taken');
    throw e;
  }
  return getProfile(db, userId);
}

// Write-surface account-status check (linkage E2: phase 1 covers forum/announcement write surfaces): re-read the status on every write action,
// not only at sign-in/connect time — HQ writes blocks into users.status, and this function is the write surface's single gate.
export function isActiveUser(db, userId) {
  if (!posInt135(userId)) return false;
  const row = db.prepare('SELECT status FROM users WHERE id = ?').get(userId);
  return Boolean(row) && row.status === 'active';
}

// ---------- Forum ----------
export const getBoard = (db, slug) => db.prepare('SELECT * FROM forum_boards WHERE slug = ?').get(String(slug || ''));

export function listBoards(db) {
  return db.prepare('SELECT * FROM forum_boards ORDER BY sort, id').all().map(b => {
    const stats = db.prepare(`SELECT COUNT(*) AS posts FROM forum_posts WHERE board_id = ? AND deleted_at IS NULL`).get(b.id);
    const latest = db.prepare(`SELECT p.id, p.title, p.user_id, p.created_at FROM forum_posts p
      WHERE p.board_id = ? AND p.deleted_at IS NULL ORDER BY p.id DESC LIMIT 1`).get(b.id);
    return { ...b, postCount: stats.posts, latest };
  });
}

export function listPosts(db, boardId, pageNo = 1, per = 20) {
  if (!posInt135(boardId)) return { rows: [], total: 0, pages: 1, pageNo: 1 }; /* loop135 */
  /* loopnight33: per=-1 is SQLite LIMIT -1 (every row), per=0 made
     pages=Infinity, huge per loaded the whole board. Clamp both. */
  per = Math.min(100, Math.max(1, Math.floor(Number(per)) || 20));
  pageNo = Math.min(1000000, Math.max(1, Math.floor(Number(pageNo)) || 1));
  const total = db.prepare('SELECT COUNT(*) AS n FROM forum_posts WHERE board_id = ? AND deleted_at IS NULL').get(boardId).n;
  const pages = Math.max(1, Math.ceil(total / per));
  pageNo = Math.min(pageNo, pages); /* loopnight92: page=999 painted an empty board that claimed no posts */
  const rows = db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM forum_replies r WHERE r.post_id = p.id AND r.deleted_at IS NULL) AS reply_count
    FROM forum_posts p WHERE p.board_id = ? AND p.deleted_at IS NULL
    ORDER BY p.pinned DESC, p.id DESC LIMIT ? OFFSET ?`).all(boardId, per, (pageNo - 1) * per);
  return { rows, total, pages, pageNo };
}

export const getPost = (db, id) => (posInt135(Number(id)) && String(Number(id)) === String(id).trim() /* loop135: '1e1' is not id 10 */
  ? db.prepare('SELECT * FROM forum_posts WHERE id = ?').get(Number(id)) : undefined);
/* loopnight16: unbounded — one viral post loaded every reply row into
   one HTML page. Cap the render at the first 2000 (normal posts are
   orders of magnitude below); paging UI is a product decision. */
export const listReplies = (db, postId) => (posInt135(postId)
  ? db.prepare('SELECT * FROM forum_replies WHERE post_id = ? ORDER BY id LIMIT 2000').all(postId) : []); /* loop135 */
/* loop137: thread header counted only the loaded (capped, incl.
   deleted placeholders) rows, disagreeing with the board's true
   reply_count once a thread passed the cap. Count in SQL. */
export const countReplies = (db, postId) => (posInt135(postId)
  ? db.prepare('SELECT COUNT(*) AS n FROM forum_replies WHERE post_id = ? AND deleted_at IS NULL').get(postId).n : 0); /* loop135 */

// @mentions: scan the body for @handle -> resolve to user_id and store in forum_mentions (E3: the storage layer keeps ids only).
export function extractMentions(db, kind, refId, body, authorId = null) { /* loopnight110: self-mention is not a mention */
  /* loop135: a garbage kind/ref inserted junk mention rows (or threw
     a raw bind error); only the two real kinds with a real ref store. */
  if ((kind !== 'post' && kind !== 'reply') || !posInt135(refId)) return [];
  authorId = posInt135(authorId) || null;
  const seen = new Set();
  /* loopnight40: the scan matched @handles inside email addresses
     (bob@alice.com notified alice), bare/markdown link URLs
     (example.com/@alice) and code spans/fences — people were
     notified for text that never mentioned them (and the rendered
     page did not linkify those either, after the linkify fix).
     Strip code and link destinations, keep link labels, and
     require the same not-glued-to-word/dot/slash boundary. */
  const scan = String(body || '').slice(0, 20000)
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)\s]*(?:\([^)\s]*\))?[^)\s]*\)/g, '$1')
    .replace(/https?:\/\/[^\s<]+/gi, ' ');
  /* loopnight33: one post could mention (and notify) unbounded distinct
     handles, one profile query each. Cap distinct mentions per post. */
  /* loopnight110: '@alice-bob' notified alice (hyphen read as a
     boundary though handles never contain one — it is a different
     token), and a fullwidth '＠alice' from a Chinese IME stored
     nothing while the rendered page showed plain text. */
  for (const m of scan.matchAll(/(^|[^\w@＠.\/])[@＠]([a-z0-9_]{3,20})(?![\w-])/gi)) {
    if (seen.size >= 50) break;
    const prof = profileByHandle(db, m[2]);
    if (!prof || seen.has(prof.user_id) || (authorId != null && prof.user_id === authorId)) continue;
    seen.add(prof.user_id);
    db.prepare('INSERT INTO forum_mentions (kind, ref_id, user_id, created_at) VALUES (?,?,?,?)')
      .run(kind, refId, prof.user_id, Date.now());
  }
  return [...seen];
}

/* loop137: a double-tap / weak-net retry of the plain form POST
   minted a second identical post (and re-notified every mention);
   and a mention-insert failure left the post committed behind a
   500, so the retry duplicated it again. Same author+board+title+
   body inside the window returns the first post; insert+mentions
   commit together. */
const DEDUPE_MS137 = 120000;
/* loopcont20: forum writes had NO rate limit at all (group chat
   20/min, DM invites capped, forum unlimited) — one account could
   flood boards and mention-notify 50 people per post. DB-counted
   (survives restart), posts+replies combined, checked AFTER the
   identical-retry dedupe so a weak-net resend never rate-fails. */
export const FORUM_WRITE_PER_MIN20 = 10;
function forumRateOk20(db, userId, now) {
  const n = db.prepare(`SELECT (SELECT COUNT(*) FROM forum_posts WHERE user_id = ? AND created_at >= ?)
    + (SELECT COUNT(*) FROM forum_replies WHERE user_id = ? AND created_at >= ?) AS n`)
    .get(userId, now - 60000, userId, now - 60000).n;
  return n < FORUM_WRITE_PER_MIN20;
}
export function createPost(db, { boardId, userId, title, body, meta = {} }) {
  /* loop135: the route caps title/body and resolves the board, but
     the data layer trusted every shape — an orphan/float board, an
     object/null title, a 200k body and circular meta each minted a
     row or threw a raw bind/JSON error past the route's rate catch.
     Same caps the route enforces (TITLE_MAX/BODY_MAX), fail-closed. */
  if (!posInt135(boardId) || !db.prepare('SELECT id FROM forum_boards WHERE id = ?').get(boardId)) throw new Error('gone');
  if (!posInt135(userId)) throw new Error('gone');
  if (typeof title !== 'string' || !title.trim() || title.length > TITLE_MAX
    || typeof body !== 'string' || !body.trim() || body.length > BODY_MAX) throw new Error('invalid');
  let metaJson = '{}';
  if (meta && typeof meta === 'object' && !Array.isArray(meta)) {
    try { metaJson = JSON.stringify(meta); } catch { throw new Error('invalid'); }
    if (metaJson.length > 8192) throw new Error('invalid');
  }
  const now = Date.now();
  const dupe = db.prepare(`SELECT * FROM forum_posts WHERE board_id = ? AND user_id = ?
    AND title = ? AND body = ? AND deleted_at IS NULL AND created_at >= ? ORDER BY id DESC LIMIT 1`)
    .get(boardId, userId, title, body, now - DEDUPE_MS137);
  if (dupe) return dupe;
  if (!forumRateOk20(db, userId, now)) throw new Error('rate_limited'); /* loopcont20 */
  let post;
  db.exec('BEGIN IMMEDIATE');
  try {
    const info = db.prepare(`INSERT INTO forum_posts (board_id, user_id, title, body, meta, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?)`).run(boardId, userId, title, body, metaJson, now, now); /* loop135 */
    post = getPost(db, info.lastInsertRowid);
    /* loopcont20: mentions were stored and never read — @someone
       notified nobody. Hand the ids to the caller to notify. */
    post._mentions20 = extractMentions(db, 'post', post.id, `${title}\n${body}`, userId);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
  return post;
}

export function createReply(db, { postId, userId, body }) {
  /* loop135: a reply to a nonexistent/deleted post minted an orphan
     row (FKs are declared but not enforced); the route pre-checks,
     this closes the delete-between-check-and-insert race too. */
  if (!posInt135(postId) || !posInt135(userId)) throw new Error('gone');
  const parent135 = getPost(db, postId);
  if (!parent135 || parent135.deleted_at) throw new Error('gone');
  if (typeof body !== 'string' || !body.trim() || body.length > BODY_MAX) throw new Error('invalid');
  const now = Date.now();
  /* loop137: same double-submit/partial-commit class as createPost. */
  const dupe = db.prepare(`SELECT * FROM forum_replies WHERE post_id = ? AND user_id = ?
    AND body = ? AND deleted_at IS NULL AND created_at >= ? ORDER BY id DESC LIMIT 1`)
    .get(postId, userId, body, now - DEDUPE_MS137);
  if (dupe) return dupe;
  if (!forumRateOk20(db, userId, now)) throw new Error('rate_limited'); /* loopcont20 */
  let reply;
  db.exec('BEGIN IMMEDIATE');
  try {
    const info = db.prepare(`INSERT INTO forum_replies (post_id, user_id, body, created_at, updated_at)
      VALUES (?,?,?,?,?)`).run(postId, userId, body, now, now);
    const mentions20 = extractMentions(db, 'reply', Number(info.lastInsertRowid), body, userId); /* loopcont20 */
    reply = db.prepare('SELECT * FROM forum_replies WHERE id = ?').get(info.lastInsertRowid);
    reply._mentions20 = mentions20;
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
  return reply;
}

// ---------- Announcements ----------
// Visible set (E5): published, not taken down, region=all union the current request region; ordering = pinned (sort ascending) -> published time descending.
// Language fallback: requested language -> en -> any row.
/* loop135: visibility was "published_at IS NOT NULL AND offline_at
   IS NULL" on ANY row of the id, then the language row was picked
   unchecked — a future-dated (scheduled) or garbage-text
   published_at showed immediately on the public list and detail,
   and a drifted language row (offline / other region) was listed
   while its detail page 404'd. One predicate, applied to the row
   actually shown: published_at a finite past time (+60s clock
   tolerance), offline_at absent or a finite future time (a garbage
   offline value stays hidden, as before), region all-or-current. */
export function isAnnouncementVisible(row, region, now = Date.now()) {
  if (!row || typeof row !== 'object') return false;
  const t = Number(now);
  if (!Number.isFinite(t)) return false;
  if (typeof row.published_at !== 'number' || !Number.isFinite(row.published_at)
    || row.published_at <= 0 || row.published_at > t + 60000) return false;
  if (row.offline_at !== null && row.offline_at !== undefined
    && (typeof row.offline_at !== 'number' || !Number.isFinite(row.offline_at) || row.offline_at <= t)) return false;
  return row.region === 'all' || row.region === region;
}
export function visibleAnnouncements(db, region, lang, now = Date.now()) {
  const rows = db.prepare('SELECT * FROM announcements WHERE published_at IS NOT NULL ORDER BY id, lang').all()
    .filter((r) => isAnnouncementVisible(r, region, now)); /* loop135 */
  const byId = new Map();
  for (const r of rows) { if (!byId.has(r.id)) byId.set(r.id, []); byId.get(r.id).push(r); }
  const out = [];
  for (const group of byId.values()) {
    const row = group.find(r => r.lang === lang) || group.find(r => r.lang === 'en') || group[0];
    out.push({ ...row, langs: group.map(r => r.lang) });
  }
  /* loopnight97: sort is "within pinned" per its label — unpinning
     used to keep the sort boost over newer posts (ordering kept). */
  out.sort((a, b) => ((Number(b.pinned) || 0) - (Number(a.pinned) || 0))
    || ((a.pinned ? Number(a.sort) || 0 : 0) - (b.pinned ? Number(b.sort) || 0 : 0))
    || (b.published_at - a.published_at) || (b.id - a.id));
  return out;
}

export const unreadAnnCount = (db, userId, region, now = Date.now()) => {
  if (!posInt135(userId) || !Number.isFinite(Number(now))) return 0;
  /* loop135: same predicate as isAnnouncementVisible, in SQL — this
     runs per request for the announcement dot, so no full scan in
     JS. An id counts when any of its rows is visible (list parity). */
  const t = Number(now);
  return db.prepare(`SELECT COUNT(DISTINCT a.id) AS n FROM announcements a
    WHERE typeof(a.published_at) IN ('integer','real') AND a.published_at > 0 AND a.published_at <= ?
    AND (a.offline_at IS NULL OR (typeof(a.offline_at) IN ('integer','real') AND a.offline_at > ?))
    AND (a.region = 'all' OR a.region = ?)
    AND NOT EXISTS (SELECT 1 FROM announcement_reads r WHERE r.user_id = ? AND r.announcement_id = a.id)`)
    .get(t + 60000, t, region, userId).n;
};

export function markAnnRead(db, userId, ids) {
  if (!posInt135(userId) || !Array.isArray(ids)) return; /* loop135 */
  /* loopnight33: ids were trusted — marking a future/nonexistent id
     pre-read that announcement when saveAnnouncement later reused the
     id (MAX+1), and NaN ids wrote junk rows. Existing ids only. */
  const stmt = db.prepare(`INSERT OR IGNORE INTO announcement_reads (user_id, announcement_id, read_at)
    SELECT ?, id, ? FROM announcements WHERE id = ? LIMIT 1`);
  const seen = new Set();
  for (const id of ids.slice(0, 200)) {
    const n = Number(id);
    if (!Number.isSafeInteger(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    stmt.run(userId, Date.now(), n);
  }
}

export const annRows = (db, id) => (posInt135(Number(id)) && String(Number(id)) === String(id).trim()
  ? db.prepare('SELECT * FROM announcements WHERE id = ? ORDER BY lang').all(Number(id)) : []); /* loop135 */
export function listAnnouncementsAdmin(db) {
  return db.prepare(`SELECT id, COUNT(*) AS lang_n, MAX(title) AS any_title, MAX(region) AS region,
    MAX(pinned) AS pinned, MAX(sort) AS sort, MAX(published_at) AS published_at, MAX(offline_at) AS offline_at,
    MAX(updated_at) AS updated_at FROM announcements GROUP BY id ORDER BY pinned DESC, CASE WHEN pinned THEN sort ELSE 0 END ASC, id DESC`).all(); /* loopnight97 */
}

// Write one post as multiple rows: post-level fields share one transaction and one value (F3 final). rows = [{lang, title, body}] (languages with an empty title get no row).
export function saveAnnouncement(db, id, metaFields, rows) {
  const now = Date.now();
  /* loopnight33: float/negative ids wrote fractional announcement rows;
     duplicate lang rows died on the PK mid-transaction; and the new id
     (MAX+1) was computed BEFORE BEGIN IMMEDIATE, so two concurrent HQ
     saves could mint the same id and delete each other's rows. */
  if (id && (!Number.isSafeInteger(Number(id)) || Number(id) <= 0)) throw new Error('bad_id');
  if (!metaFields || typeof metaFields !== 'object') throw new Error('empty');
  /* loop135: region/time/lang shapes were trusted — an object region
     or text publishedAt threw a raw bind error (or, stored, widened
     or pre-published the announcement), and object titles / 50-char
     langs were stringified into rows no language face can pick.
     Region must be one of the three HQ values (never widened to
     'all'), times null or finite positive, lang the 2-letter shape
     every LANGS entry has, title/body strings. */
  if (!['all', 'cn', 'intl'].includes(metaFields.region)) throw new Error('bad_region');
  const time135 = (v) => {
    if (v === null || v === undefined) return null;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new Error('bad_time');
    return Math.floor(v);
  };
  const publishedAt135 = time135(metaFields.publishedAt);
  const offlineAt135 = time135(metaFields.offlineAt);
  const byLang = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (r && typeof r.lang === 'string' && /^[a-z]{2}$/.test(r.lang)
      && typeof r.title === 'string' && r.title.trim()
      && (r.body === undefined || r.body === null || typeof r.body === 'string')) byLang.set(r.lang, r);
  }
  const kept = [...byLang.values()];
  if (!kept.length) throw new Error('empty');
  let annId = id ? Number(id) : 0;
  const tx = () => {
    if (!annId) annId = db.prepare('SELECT COALESCE(MAX(id),0)+1 AS n FROM announcements').get().n;
    const existing = id ? annRows(db, annId)[0] : null;
    db.prepare('DELETE FROM announcements WHERE id = ?').run(annId);
    const ins = db.prepare(`INSERT INTO announcements (id, lang, title, body, region, pinned, sort, published_at, offline_at, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`);
    for (const r of kept) {
      ins.run(annId, r.lang, r.title.trim(), r.body || '',
        metaFields.region, metaFields.pinned ? 1 : 0, Math.max(-100000, Math.min(100000, Math.floor(Number(metaFields.sort)) || 0)), /* loopnight97: |0 wrapped huge sorts negative */
        publishedAt135, offlineAt135, /* loop135 */
        existing ? existing.created_at : now, now);
    }
  };
  db.exec('BEGIN IMMEDIATE'); /* loopnight23 */
  try { tx(); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
  return annId;
}

// ---------- Reports ----------
// Public-surface reports: evidence stores a snapshot of the target's content at report time (title/body excerpt + author id), so a ruling is still possible after soft deletion.
// E2EE DM reports (kind=dm, phase 3): the platform cannot read ciphertext, so evidence holds only the decrypted message originals the reporter's client selected and
// confirmed twice before submitting (linkage E6) — targetRef = the peer's user_id; message count/length caps are hard-coded here,
// and the ruling threshold (single report = record + warning; repeated reports by multiple people = ban) is HQ's ruling policy (design section 9.10).
export const DM_REPORT_MAX_MSGS = 20;
export const DM_REPORT_MSG_MAX = 2000;
export function createReport(db, { reporterId, targetKind, targetRef, reason, dmEvidence = null }) {
  /* loop135: a string reporter rode affinity into the queue and
     object reason/evidence bodies were stringified into the
     evidence snapshot. Ids are positive integers, text is text. */
  if (!posInt135(reporterId) || !posInt135(Number(targetRef)) || String(Number(targetRef)) !== String(targetRef).trim()) throw new Error('gone');
  if (typeof reason !== 'string') reason = '';
  let snapshot = {};
  if (targetKind === 'dm') {
    const peerId = Number(targetRef);
    if (!peerId || peerId === reporterId) throw new Error('gone');
    if (!getProfile(db, peerId)) throw new Error('gone');
    const msgs = Array.isArray(dmEvidence?.messages) ? dmEvidence.messages : [];
    const clean = [];
    for (const m of msgs.slice(0, DM_REPORT_MAX_MSGS)) {
      if (typeof m?.body !== 'string') continue; /* loop135 */
      const body = truncateChars(m.body, DM_REPORT_MSG_MAX); /* loopnight23 */
      if (!body) continue;
      clean.push({ from: m?.from === 'me' ? 'me' : 'peer', body, ts: Number.isFinite(Number(m?.ts)) ? Number(m.ts) : 0 });
    }
    if (!clean.length) throw new Error('gone');
    snapshot = {
      kind: 'dm',
      authorId: peerId,
      messages: clean,
      peerFingerprint: typeof dmEvidence?.peerFingerprint === 'string' ? dmEvidence.peerFingerprint.slice(0, 80) : '', /* loop135 */
      excerpt: plainExcerpt((clean.find(x => x.from === 'peer') || clean[0]).body),
    };
  } else if (targetKind === 'post') {
    const p = getPost(db, targetRef);
    if (!p || p.deleted_at) throw new Error('gone');
    snapshot = { title: p.title, excerpt: plainExcerpt(p.body), authorId: p.user_id };
  } else if (targetKind === 'reply') {
    const r = db.prepare('SELECT * FROM forum_replies WHERE id = ?').get(Number(targetRef));
    if (!r || r.deleted_at) throw new Error('gone');
    snapshot = { excerpt: plainExcerpt(r.body), authorId: r.user_id, postId: r.post_id };
  } else if (targetKind === 'gmsg') {
    // Group messages (phase 2): the reporter must be a member of that group (a private group's existence must not leak; non-members always get gone)
    const r = db.prepare('SELECT * FROM group_messages WHERE id = ?').get(Number(targetRef));
    if (!r || r.deleted_at) throw new Error('gone');
    const mem = db.prepare('SELECT user_id FROM group_members WHERE group_id = ? AND user_id = ?').get(r.group_id, reporterId);
    if (!mem) throw new Error('gone');
    snapshot = { excerpt: plainExcerpt(r.body), authorId: r.user_id, groupId: r.group_id };
  } else throw new Error('bad_kind');
  /* loopcont20: self-reports (the DM branch always refused them;
     post/reply/gmsg did not) only inflate the HQ queue and any
     multi-reporter ruling count. Same gone shape as the UI hiding
     the report link on your own content. */
  if (snapshot.authorId != null && Number(snapshot.authorId) === Number(reporterId)) throw new Error('gone');
  /* loop137: double-submit minted twin open reports for one target,
     inflating the HQ queue and any multi-reporter ruling count. */
  const dupe = db.prepare(`SELECT * FROM community_reports WHERE reporter_id = ? AND target_kind = ?
    AND target_ref = ? AND status = 'open' ORDER BY id DESC LIMIT 1`).get(reporterId, targetKind, Number(targetRef));
  if (dupe) return dupe;
  /* loopcont20: reports were unlimited across distinct targets —
     one account could flood the HQ queue. 20/hour/reporter,
     DB-counted, after the dupe check. */
  const recent20 = db.prepare('SELECT COUNT(*) AS n FROM community_reports WHERE reporter_id = ? AND created_at >= ?')
    .get(reporterId, Date.now() - 3600000).n;
  if (recent20 >= 20) throw new Error('rate_limited');
  const info = db.prepare(`INSERT INTO community_reports (reporter_id, target_kind, target_ref, reason, evidence, created_at)
    VALUES (?,?,?,?,?,?)`).run(reporterId, targetKind, Number(targetRef), truncateChars(reason || '', 500) /* loopnight23 */, JSON.stringify(snapshot), Date.now());
  return db.prepare('SELECT * FROM community_reports WHERE id = ?').get(info.lastInsertRowid);
}

export const getReport = (db, id) => (posInt135(Number(id)) && String(Number(id)) === String(id).trim()
  ? db.prepare('SELECT * FROM community_reports WHERE id = ?').get(Number(id)) : undefined); /* loop135 */
export const listReports = (db, status = '') => (typeof status === 'string' && status
  ? db.prepare('SELECT * FROM community_reports WHERE status = ? ORDER BY id DESC LIMIT 100').all(status)
  : db.prepare('SELECT * FROM community_reports ORDER BY id DESC LIMIT 100').all());

// Post-case retention (E6): configured on the HQ surface as communityReportEvidenceDays (default 90 days); on expiry the evidence body is cleared,
// leaving only the ruling record (status/resolution/decided_* are untouched).
export const reportEvidenceDays = (db) => {
  const raw = getSetting(db, 'communityReportEvidenceDays');
  if (raw === '') return 90;
  const n = Number(raw);
  /* loopnight33: 1e308 days made the expiry cutoff -Infinity (every
     decided report's evidence wiped at once). Cap at ten years. */
  return Number.isFinite(n) && n > 0 ? Math.min(3650, Math.floor(n)) : 90;
};
export function expireReportEvidence(db, now = Date.now()) {
  if (!Number.isFinite(Number(now))) return 0; /* loopnight33 */
  /* loop135: a far-future "now" (clock jump / bad caller) wiped
     every decided report's evidence at once, retention be damned.
     Evidence clearing only ever runs at real time (+60s tolerance). */
  if (Number(now) > Date.now() + 60000 || Number(now) <= 0) return 0;
  const cutoff = Number(now) - reportEvidenceDays(db) * 86400000;
  const info = db.prepare(`UPDATE community_reports SET evidence = '' WHERE status != 'open'
    AND decided_at IS NOT NULL AND decided_at <= ? AND evidence != ''`).run(cutoff);
  return Number(info.changes);
}
