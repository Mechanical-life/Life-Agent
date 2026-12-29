// Life four surfaces batch1 (2026-12-19): Feed / Ideas / Goals / Library.
// Deterministic own events + public trend sources (title/heat/link only,
// cached, source+fetchedAt shown, honest per-source failure) + explicit
// interest profile (account-scoped, viewable/clearable/disable-able).
// No platform key is ever used here: generated summaries ride the user's
// own fast slot on the client; unconfigured = original titles only.
import { randomBytes, createHash } from 'node:crypto'; /* loop122: idempotent goal create */
import { foldSearch, searchHit } from './search-fold.js';
import { readFileSync, statSync } from 'node:fs'; /* loopnight95: app-version mtime */
import { join } from 'node:path';
import { ensureSpacesTables, localizeNotification58 } from './spaces.js'; /* loop58 */
import { ensurePhase69Tables } from './phase69.js';
import { ensureFourDdlTables } from './schema-registry.js'; /* decouple D9 */
import { assertPublicHttpUrl, resolvePublicAddresses, pinnedFetch } from './plugin-ssrf.js';
import { signShareToken } from './chat-share.js';
import { getUserPrefs, saveUserPrefs, retentionView, cleanRetention, RETENTION_CATS, RETENTION_DAYS } from './user-prefs.js'; /* loop126; loop67 RETENTION_DAYS */
import { metaContentOf } from './meta-tags.js'; /* loopnight24 */
import { truncateChars, cleanDisplayName } from './name-clean.js'; /* loopnight24/27 */
import { pick } from './i18n.js'; /* loop291: retention/clean stated-field refusal message */

export const FOUR_PREFIX = '/agent/four';
const id = (p) => `${p}_${randomBytes(9).toString('base64url')}`;
const clean = (v, n) => truncateChars(String(v == null ? '' : v).replace(/\s+/g, ' ').trim(), n); /* loopnight24: slice split emoji */
/* loop153: stated over-cap text was silently truncated behind a
   success (client maxlengths already state these caps). Detect
   over-cap on the cleaned value, refuse instead of cutting. */
const nameOver153 = (v, cap) => Array.from(cleanDisplayName(v, cap + 1)).length > cap;
const textOver153 = (v, cap) => clean(v, cap + 1).length > cap;
function linksOk153(v) {
  return Array.isArray(v) && v.length <= 12 && v.every((x) => x && typeof x === 'object' && !Array.isArray(x)
    && (x.kind === undefined || (typeof x.kind === 'string' && !textOver153(x.kind, 24)))
    && (x.id === undefined || (typeof x.id === 'string' && !textOver153(x.id, 120)))
    && (x.title === undefined || (typeof x.title === 'string' && !nameOver153(x.title, 160)))
    && (clean(x.id, 120) || cleanDisplayName(String(x.title ?? ''), 160)));
}
/* loopnight18: upstream trend urls/covers are untrusted data headed
   for link.href/window.open/img-proxy. http(s) only, length-capped,
   no whitespace/control smuggling; anything else drops to ''. */
const httpUrlOr = (v) => {
  const s = String(v == null ? '' : v).trim();
  return s.length <= 2048 && /^https?:\/\/[^\s\u0000-\u001f\u007f]+$/i.test(s) ? s : '';
};
const now = () => Date.now();

/* decouple D9: DDL body lives in schema-registry leaf
   (ensureFourDdlTables); cross-ensure order unchanged. */
export function ensureFourTables(db) {
  ensureSpacesTables(db); ensurePhase69Tables(db);
  ensureFourDdlTables(db);
}
function tableOk(db, name) {
  try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name); } catch { return false; }
}
function rows(db, sql, ...a) { try { return db.prepare(sql).all(...a); } catch { return []; } }
function one(db, sql, ...a) { try { return db.prepare(sql).get(...a); } catch { return null; } }

/* ---------------- goals ---------------- */
/* loop122: goalRow passed legacy rows raw — unbounded/bidi title,
   status and an uncapped links array (client joins every title
   into one row). Sanitize on the way out like every other surface. */
const goalRow = (r) => ({ id: r.id, title: cleanDisplayName(String(r.title ?? ''), 160), status: clean(r.status, 240), done: !!r.done,
  autoUpdate: !!r.auto_update, pendingStatus: clean(r.pending_status, 240), pendingBy: clean(r.pending_by, 60),
  links: normLinks(safeJson(r.links_json, [])), createdAt: r.created_at, updatedAt: r.updated_at });
function safeJson(s, d) { try { const v = JSON.parse(s || ''); return v == null ? d : v; } catch { return d; } }
export function listGoals(db, userId) {
  ensureFourTables(db);
  return rows(db, 'SELECT * FROM bw_goals WHERE user_id=? AND deleted_at IS NULL ORDER BY done ASC, updated_at DESC, created_at DESC, id ASC LIMIT 200' /* loop122: stable tie-break */, userId).map(goalRow); /* loopnight93 */
}
export function goalAction(db, userId, b = {}) {
  ensureFourTables(db);
  const act = String(b.action || '');
  if (act === 'create') {
    /* loop67 P3: title:123 created a goal literally titled "123"
       (live-proven); status/links/cid coerced or silently dropped
       the same way. Stated fields must carry their real types. */
    if (b.title !== undefined && typeof b.title !== 'string') return { error: 'title_required', status: 400 };
    if (b.status !== undefined && typeof b.status !== 'string') return { error: 'invalid_status', status: 400 };
    if (b.links !== undefined && !linksOk153(b.links)) return { error: 'invalid_links', status: 400 }; /* loop153: >12/invalid entries were dropped silently */
    if (b.cid !== undefined && typeof b.cid !== 'string') return { error: 'invalid_cid', status: 400 };
    if (typeof b.title === 'string' && nameOver153(b.title, 160)) return { error: 'invalid_title', status: 400 }; /* loop153 */
    if (typeof b.status === 'string' && textOver153(b.status, 240)) return { error: 'invalid_status', status: 400 }; /* loop153 */
    const title = cleanDisplayName(String(b.title ?? ''), 160); if (!title) return { error: 'title_required', status: 400 }; /* loopnight27 bidi */
    const n = one(db, 'SELECT COUNT(*) n FROM bw_goals WHERE user_id=? AND deleted_at IS NULL', userId)?.n || 0; /* loopnight93: tombstones do not eat the cap */
    const cidPre122 = clean(b.cid, 64);
    const prevPre122 = cidPre122 ? one(db, 'SELECT id FROM bw_goals WHERE id=? AND user_id=? AND deleted_at IS NULL', 'goal_' + createHash('sha256').update(userId + ':' + cidPre122).digest('base64url').slice(0, 18), userId) : null;
    if (n >= 200 && !prevPre122) return { error: 'goal_limit', status: 400 }; /* loop122: a deduped retry is not a new goal */
    /* loop122: create had no idempotency — a weak-net retry after
       the 60s client timeout (or a second tab) built a duplicate
       goal. New clients send a per-attempt cid; the id derives
       from it, so a retry lands on the same row. Old shells
       without cid keep the random id. */
    const cid122 = clean(b.cid, 64);
    const gid = cid122 ? 'goal_' + createHash('sha256').update(userId + ':' + cid122).digest('base64url').slice(0, 18) : id('goal');
    const prev122 = cid122 ? one(db, 'SELECT * FROM bw_goals WHERE id=? AND user_id=?', gid, userId) : null;
    if (prev122 && !prev122.deleted_at) return { goal: goalRow(prev122), deduped: true };
    /* D9: resurrecting a tombstone via create must apply the
       create payload, not revive the deleted goal's old
       title/status/links/done/pending as if nothing changed. */
    if (prev122) db.prepare('UPDATE bw_goals SET deleted_at=NULL,title=?,status=?,links_json=?,done=0,pending_status=\'\',pending_by=\'\',updated_at=? WHERE id=? AND user_id=?')
      .run(title, clean(b.status, 240), JSON.stringify(normLinks(b.links)), now(), gid, userId);
    else db.prepare('INSERT INTO bw_goals (id,user_id,title,status,links_json,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
      .run(gid, userId, title, clean(b.status, 240), JSON.stringify(normLinks(b.links)), now(), now());
    return { goal: goalRow(one(db, 'SELECT * FROM bw_goals WHERE id=? AND user_id=?', gid, userId)) };
  }
  const gid = clean(b.id, 80);
  const cur = one(db, 'SELECT * FROM bw_goals WHERE id=? AND user_id=?', gid, userId);
  if (!cur) return { error: 'goal_not_found', status: 404 };
  /* loopnight93: soft-delete + restore (was hard DELETE, no undo).
     A tombstoned goal answers only restore/delete; every other
     action is goal_not_found so a stale tab cannot edit a ghost. */
  if (act === 'delete') { db.prepare('UPDATE bw_goals SET deleted_at=COALESCE(deleted_at,?) WHERE id=? AND user_id=?').run(now(), gid, userId); return { ok: true, deleted: true }; }
  if (act === 'restore') {
    /* loop122: restore skipped the 200 cap (delete→create→restore
       made 201, list LIMIT 200 then hid one) and never bumped
       updated_at, so a restored goal sank to its old position. */
    if (cur.deleted_at) {
      const n122 = one(db, 'SELECT COUNT(*) n FROM bw_goals WHERE user_id=? AND deleted_at IS NULL', userId)?.n || 0;
      if (n122 >= 200) return { error: 'goal_limit', status: 400 };
      db.prepare('UPDATE bw_goals SET deleted_at=NULL,updated_at=? WHERE id=? AND user_id=?').run(now(), gid, userId);
    }
    return { ok: true, restored: true, goal: goalRow(one(db, 'SELECT * FROM bw_goals WHERE id=? AND user_id=?', gid, userId)) };
  }
  if (cur.deleted_at) return { error: 'goal_not_found', status: 404 };
  /* loopnight44: a flip is not idempotent — a double-tap, a weak-net
     retry, or a stale second tab flipped the goal back. New clients
     send the desired state; the bare flip stays only for old shells. */
  if (act === 'toggle') {
    /* loop67 P3: done:"false" flipped the goal TO done (live). A
       stated done must be boolean; omitted keeps the old-shell flip. */
    if (b.done !== undefined && typeof b.done !== 'boolean') return { error: 'invalid_done', status: 400 };
    const want122 = typeof b.done === 'boolean' ? (b.done ? 1 : 0) : (cur.done ? 0 : 1);
    /* loop122: re-sending the current state bumped updated_at and
       jumped the goal to the top; completing left a pending model
       status card on a done goal. No-op stays put, done clears it. */
    if (want122 !== (cur.done ? 1 : 0)) db.prepare("UPDATE bw_goals SET done=?,pending_status=CASE WHEN ?=1 THEN '' ELSE pending_status END,pending_by=CASE WHEN ?=1 THEN '' ELSE pending_by END,updated_at=? WHERE id=? AND user_id=?")
      .run(want122, want122, want122, now(), gid, userId);
  }
  else if (act === 'update') {
    /* loopnight98: omitted status was wiped to '' and an empty
       title silently kept the old one while reporting success.
       Partial means partial; empty title is refused like create. */
    /* loop67 P3: title:true saved as "true", status:123 as "123",
       links:"bogus" silently wiped the links (all live-proven). */
    /* loop153: an empty/unknown-only update answered success
       changing nothing; unknown fields beside a valid one were
       dropped behind the save. */
    if (Object.keys(b).some((k) => !['action', 'id', 'title', 'status', 'links', '_csrf'].includes(k)) /* loop292: _csrf transport */
        || (b.title === undefined && b.status === undefined && b.links === undefined))
      return { error: 'invalid_patch', status: 400 };
    if (b.title !== undefined && typeof b.title !== 'string') return { error: 'title_required', status: 400 };
    if (b.status !== undefined && typeof b.status !== 'string') return { error: 'invalid_status', status: 400 };
    if (b.links !== undefined && !linksOk153(b.links)) return { error: 'invalid_links', status: 400 };
    if (typeof b.title === 'string' && nameOver153(b.title, 160)) return { error: 'invalid_title', status: 400 }; /* loop153 */
    if (typeof b.status === 'string' && textOver153(b.status, 240)) return { error: 'invalid_status', status: 400 }; /* loop153 */
    const title98 = b.title === undefined ? cur.title : cleanDisplayName(String(b.title ?? ''), 160);
    if (!title98) return { error: 'title_required', status: 400 };
    const st122 = b.status === undefined ? cur.status : clean(b.status, 240);
    const lk122 = JSON.stringify(normLinks(b.links ?? safeJson(cur.links_json, [])));
    if (title98 !== cur.title || st122 !== cur.status || lk122 !== JSON.stringify(normLinks(safeJson(cur.links_json, []))))
      db.prepare('UPDATE bw_goals SET title=?,status=?,links_json=?,updated_at=? WHERE id=? AND user_id=?')
        .run(title98, st122, lk122, now(), gid, userId); /* loop122: identical save must not reorder */
  }
  else if (act === 'model_status') { // model-proposed status waits for user confirm/correct
    /* loop153: status:123 was stored as "123" pending; by:123
       likewise. Stated fields must carry their real types. */
    if ((b.status !== undefined && typeof b.status !== 'string')
        || (b.by !== undefined && typeof b.by !== 'string'))
      return { error: 'invalid_status', status: 400 };
    if (typeof b.status === 'string' && textOver153(b.status, 240)) return { error: 'invalid_status', status: 400 };
    if (!cur.auto_update) return { error: 'auto_update_off', status: 400 };
    if (cur.done) return { error: 'goal_done', status: 400 }; /* loop122: no pending card on a completed goal */
    const ps122 = clean(b.status, 240), pb122 = ps122 ? (clean(b.by, 60) || 'model') : ''; /* D9: empty status clears the pending pair, no dangling pendingBy */
    if (ps122 !== cur.pending_status || pb122 !== cur.pending_by)
      db.prepare('UPDATE bw_goals SET pending_status=?,pending_by=?,updated_at=? WHERE id=? AND user_id=?')
        .run(ps122, pb122, now(), gid, userId);
  } else if (act === 'confirm') {
    /* loop153: confirming with nothing pending fake-succeeded
       (stale tab / double-tap read as landed). */
    if (!cur.pending_status) return { error: 'no_pending', status: 400 };
    db.prepare("UPDATE bw_goals SET status=pending_status,pending_status='',pending_by='',updated_at=? WHERE id=? AND user_id=?").run(now(), gid, userId); }
  else if (act === 'correct') {
    /* loop153: a missing/garbage status silently cleared the
       current status (clean() coerced 123 to "123"). */
    if (typeof b.status !== 'string' || textOver153(b.status, 240)) return { error: 'invalid_status', status: 400 };
    const cs122 = clean(b.status, 240); if (cs122 !== cur.status || cur.pending_status) db.prepare("UPDATE bw_goals SET status=?,pending_status='',pending_by='',updated_at=? WHERE id=? AND user_id=?").run(cs122, now(), gid, userId); }
  /* loopnight44: b.on === 'false' (string) used to turn auto-update ON. */
  else if (act === 'auto') { /* loop67 P3: on:"yes" silently saved OFF */
    /* loop152: omitted on fell through to 0 and silently turned
       auto-update OFF (skills/autosettle shape, loop151). The
       client always states it; missing is a 400, no write. */
    if (typeof b.on !== 'boolean' && b.on !== 1 && b.on !== 0)
      return { error: 'invalid_on', status: 400 };
    const on122 = b.on === true || b.on === 1 ? 1 : 0; if (on122 !== (cur.auto_update ? 1 : 0)) db.prepare('UPDATE bw_goals SET auto_update=?,updated_at=? WHERE id=? AND user_id=?').run(on122, now(), gid, userId); } /* loop122: same-value toggle reordered the list */
  else return { error: 'bad_action', status: 400 };
  return { goal: goalRow(one(db, 'SELECT * FROM bw_goals WHERE id=? AND user_id=?', gid, userId)) };
}
function normLinks(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 12).map((x) => ({ kind: clean(x?.kind, 24) || 'chat', id: clean(x?.id, 120), title: cleanDisplayName(String(x?.title ?? ''), 160) })).filter((x) => x.id || x.title);
}

/* ---------------- library ---------------- */
/* loop121: library consistency. Before: each source was capped at
   200/100 rows BEFORE counting/searching/slicing, so cat counts and
   totalBytes under-reported, the summary badge (full COUNT) never
   agreed with the cat menu, older workspace files were unfindable
   by search, and 700 rows x 4000-char previews were built to show
   200. The cumulative upload-traffic ledger was listed as a file
   ("Uploaded files", empty preview, bytes only ever grow) and
   inflated usage. Same workspace path under two clients produced
   duplicate ids/rows. Artifact text kinds titled "x.png"/"y.zip"
   were filed as image/system. Titles/subs were raw/unbounded.
   Now: light rows for every item (counts/bytes/search/sort exact),
   preview hydrated only for the 200 shown, search spans all cats,
   data-URL image content previews as an image. */
const CAT_OF = (kind, name, source) => {
  /* loopnight58: words classify the KIND only; the name classifies
     by its extension alone. */
  const k = String(kind || '').toLowerCase();
  const n = String(name || '').trim().toLowerCase();
  /* loop121: artifact kinds are text kinds (note/report/table/code/
     link) — a note titled "chart.png" is a document, not an image. */
  if (source === 'artifact' && ['note', 'report', 'table', 'code', 'link'].includes(k)) return 'doc';
  if (/\.(png|jpe?g|gif|webp|svg|bmp|avif)$/.test(n) || /image|photo|picture/.test(k)) return 'image';
  if (/\.(mp4|mov|webm|mkv|avi)$/.test(n) || /video/.test(k)) return 'video';
  if (/\.(mp3|wav|m4a|ogg|flac)$/.test(n) || /podcast|audio|voice/.test(k)) return 'podcast';
  if (/\.(zip|tgz|tar|gz|apk|exe|dmg|bin|log|json|ya?ml|toml|env)$/.test(n) || /system|backup|export|config/.test(k)) return 'system';
  return 'doc';
};
const LIB_CATS121 = ['space', 'doc', 'image', 'video', 'podcast', 'system'];
export function libraryItems(db, userId, root, cfg, opts = {}) {
  ensureFourTables(db);
  const all = [];
  for (const r of rows(db, `SELECT s.id,substr(COALESCE(s.title,''),1,500) AS title,
        substr(COALESCE(s.description,''),1,2000) AS description,s.kind,s.slug,s.updated_at,
        length(CAST(COALESCE(s.html,'') AS BLOB)) AS nbytes
      FROM bw_spaces s JOIN bw_household_members m ON m.household_id=s.household_id AND m.user_id=?
      WHERE s.created_by=? OR s.team_open=1`, userId, userId)) {
    all.push({ id: `space:${r.id}`, cat: 'space', title: cleanDisplayName(r.title, 200) || clean(r.kind, 60) || '—',
      sub: clean(r.description, 240), kind: clean(r.kind, 60) || 'app',
      bytes: r.nbytes || 0, at: r.updated_at, href: `/s/${r.slug}`, source: 'space',
      preview: clean(r.description, 600), previewTruncated: String(r.description || '').length > 600,
      share: `/s/${r.slug}` });
  }
  for (const r of rows(db, `SELECT id,substr(COALESCE(title,''),1,500) AS title,kind,updated_at,
        length(CAST(COALESCE(content,'') AS BLOB)) AS nbytes
      FROM p69_artifacts WHERE user_id=?`, userId)) {
    all.push({ id: `art:${r.id}`, cat: CAT_OF(r.kind, r.title, 'artifact'),
      title: cleanDisplayName(r.title, 200) || clean(r.kind, 60) || '—', sub: clean(r.kind, 60), kind: clean(r.kind, 60),
      bytes: r.nbytes || 0, at: r.updated_at, source: 'artifact', preview: '', share: '', _raw: r.id });
  }
  if (tableOk(db, 'ext_workspace_files')) {
    for (const r of rows(db, `SELECT subject,client_id,path,size,updated_at
        FROM ext_workspace_files WHERE subject IN (?,?)`, `u:${userId}`, String(userId))) {
      /* loopcont34: same hidden/meta class as loopcont33 hosted
         aggregation — ext-workspace rows bypassed that filter. */
      if (String(r.path).split('/').some((seg) => seg.startsWith('.'))) continue;
      if (/(^|\/)inbox\/meta\.json$/.test(String(r.path))) continue;
      const base121 = String(r.path).split('/').pop() || r.path;
      all.push({ id: `ws:${clean(r.client_id, 80)}:${r.path}`, cat: CAT_OF('', r.path, 'workspace'),
        title: cleanDisplayName(base121, 200) || '—',
        sub: clean(r.path, 240) + (r.client_id ? ` · ${clean(r.client_id, 80)}` : ''),
        kind: 'file', bytes: r.size || 0, at: r.updated_at, source: 'workspace',
        preview: '', share: '', _subject: r.subject, _client: r.client_id, _path: r.path });
    }
  }
  if (tableOk(db, 'chat_shares')) {
    for (const r of rows(db, `SELECT id,substr(COALESCE(title,''),1,500) AS title,bot_name,created_at,expires_at,
          length(CAST(COALESCE(payload,'') AS BLOB)) AS nbytes
        FROM chat_shares WHERE user_id=? AND revoked_at=0 AND expires_at>?`, userId, now())) {
      all.push({ id: `share:${r.id}`, cat: 'doc', title: cleanDisplayName(r.title, 200) || 'Shared chat',
        sub: clean(r.bot_name, 120), kind: 'share', bytes: r.nbytes || 0, at: r.created_at,
        source: 'chat', preview: '', href: '', share: '', _raw: r.id, _expires: r.expires_at });
    }
  }
  try {
    const v = JSON.parse(readFileSync(join(root || '.', 'public', 'app-version.json'), 'utf8'));
    if (v && v.versionName) all.push({ id: 'sys:app', cat: 'system', title: `Life ${clean(v.versionName, 40)}`, sub: 'Android', kind: 'app',
      bytes: 0, at: 0, source: 'system', preview: '', href: httpUrlOr(v.apkUrl), share: httpUrlOr(v.apkUrl) });
  } catch { /* no release file: omit, never invent */ }
  /* loopcont32: hosted workspace/upload items merged before
     counts/search/sort so categories and totals include them. */
  if (Array.isArray(opts.extra)) {
    for (const x of opts.extra) {
      if (!x || typeof x !== 'object') continue;
      x.cat = CAT_OF(x.kind, x._name32 || x.title, x.source);
      delete x._name32;
      all.push(x);
    }
  }
  const counts = {}; let totalBytes = 0;
  for (const x of all) { counts[x.cat] = (counts[x.cat] || 0) + 1; totalBytes += x.bytes || 0; }
  const q = foldSearch(clean(opts.q, 80));
  const cat = LIB_CATS121.includes(opts.cat) ? opts.cat : '';
  /* loop121: search spans the whole library (Drive/Telegram file
     search is global); a filename in another cat is findable. */
  let items = q ? all.filter((x) => searchHit(`${x.title} ${x.sub} ${x.kind} ${x.cat} ${x.source}`, q))
    : cat ? all.filter((x) => x.cat === cat) : all;
  items.sort((a, b) => (b.at || 0) - (a.at || 0) || String(a.id).localeCompare(String(b.id)));
  const total = items.length;
  /* loopcont35: real pagination + slim list previews. 200 rows x
     4000-char previews made an ~800KB JSON body the channel kept
     dropping (30+ empty-body library responses); the list now pages
     (default 100, cap 200) and previews cap at 800 chars — full text
     stays one tap away on the owner-checked file endpoint. */
  const limit35 = Math.min(200, Math.max(1, Math.floor(Number(opts.limit) || 100)));
  const offset35 = Math.max(0, Math.floor(Number(opts.offset) || 0));
  items = items.slice(offset35, offset35 + limit35);
  /* Hydrate previews only for shown rows. */
  for (const x of items) {
    try {
      if (x.source === 'artifact' || x.source === 'workspace') {
        /* loopcont21: the list used to inline every data-URL image
           (up to 200 shown x 3MB = a ~600MB JSON body the phone
           then had to parse), and video/audio/doc files had no
           href at all — preview was a text slice, download and
           share were dead (share even tried to copy the data:
           URL and failed). One owner-checked file endpoint now
           serves the single item on tap; the list stays light. */
        x.href = x.source === 'artifact'
          ? `/agent/four/file?src=artifact&id=${encodeURIComponent(x._raw)}`
          : `/agent/four/file?src=workspace&client=${encodeURIComponent(x._client || '')}&path=${encodeURIComponent(x._path || '')}`;
        const r = x.source === 'artifact'
          ? one(db, 'SELECT substr(COALESCE(content,\'\'),1,800) AS prev, length(COALESCE(content,\'\')) AS nchars FROM p69_artifacts WHERE id=? AND user_id=?', x._raw, userId)
          : one(db, 'SELECT substr(COALESCE(content,\'\'),1,800) AS prev, length(COALESCE(content,\'\')) AS nchars FROM ext_workspace_files WHERE subject=? AND client_id=? AND path=?', x._subject, x._client, x._path);
        const prev = r?.prev || '';
        if (/^data:(?:(?:image|audio|video)\/[^;,]+|application\/pdf)[;,]/i.test(prev.trim())) { /* loopcont21 */
          x.preview = ''; x.previewTruncated = false; /* media renders from href */
        } else {
          x.preview = prev.slice(0, 800); /* loopcont35 */
          x.previewTruncated = (r?.nchars || 0) > 800;
        }
      } else if (x.source === 'chat') {
        const r = one(db, 'SELECT payload FROM chat_shares WHERE id=? AND user_id=?', x._raw, userId);
        let joined = '';
        try {
          const msgs = JSON.parse(r?.payload || '[]');
          joined = (Array.isArray(msgs) ? msgs : []).map((m) => String(m.text || '')).filter(Boolean).join('\n\n');
        } catch { joined = ''; }
        x.preview = joined.slice(0, 800); /* loopcont35 */
        x.previewTruncated = joined.length > 800;
        const token = cfg ? signShareToken(cfg, { id: x._raw, expiresAt: x._expires }) : null;
        x.href = token ? `/share/${token}` : ''; x.share = x.href;
      }
    } catch { /* preview failure never breaks the list */ }
    delete x._raw; delete x._subject; delete x._client; delete x._path; delete x._expires;
  }
  return { items, counts, totalBytes, total, limit: limit35, offset: offset35, hasMore: offset35 + items.length < total }; /* loopcont35 */
}

/* ---------------- feed: profile + prefs ---------------- */
export function getProfile(db, userId) {
  ensureFourTables(db);
  const r = one(db, 'SELECT * FROM bw_feed_profile WHERE user_id=?', userId);
  /* loopnight18: null-prototype maps so a '__proto__'/'constructor'
     topic is stored like any other key instead of hitting setters. */
  const nullMap = (v) => Object.assign(Object.create(null), v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const rawTags = r ? safeJson(r.tags_json, []) : [];
  /* loop123: legacy profile rows went out raw — unbounded/bidi
     tags and unclamped weights (a stored 1e9 pinned its topic to
     the top forever). Sanitize/clamp on read like goalRow. */
  const cleanWeights123 = (v) => { const m = nullMap(v); for (const k of Object.keys(m)) { const n = Number(m[k]); if (!isFinite(n) || n === 0) delete m[k]; else m[k] = Math.max(-6, Math.min(6, n)); }
    /* loop119: legacy weights/read had no key cap (5000+5000 proven)
       and rode every saveProfile rewrite. Weights only ever read for
       the 8 trend topics; keep those first, cap 200 like the writer.
       Read ledger caps at the writer's 400, newest kept, __all kept. */
    const wk119 = Object.keys(m);
    if (wk119.length > 200) { const keep119 = new Set([...new Set([...wk119.filter((k) => ['ai','tech','game','video','finance','sports','life','news'].includes(k)), ...wk119])].slice(0, 200));
      for (const k of wk119) if (!keep119.has(k)) delete m[k]; }
    return m; };
  const cleanRead119 = (v) => { const m = nullMap(v);
    for (const k of Object.keys(m)) { const n = Number(m[k]); if (!isFinite(n) || n <= 0) delete m[k]; else m[k] = n; }
    const ks119 = Object.keys(m).filter((k) => k !== '__all');
    if (ks119.length > 400) ks119.sort((a, b) => m[a] - m[b]).slice(0, ks119.length - 400).forEach((k) => delete m[k]);
    return m; };
  const base = !r ? { enabled: true, tags: [], weights: nullMap(), read: nullMap() }
    : { enabled: !!r.enabled, tags: Array.isArray(rawTags) ? [...new Set(rawTags.map((x) => cleanDisplayName(String(x ?? ''), 32)).filter(Boolean))].slice(0, 24) : [], weights: cleanWeights123(safeJson(r.weights_json, {})), read: cleanRead119(safeJson(r.read_json, {})) }; /* loopnight27 legacy shape; loop119 read cap */
  // loopnight5: less/block choices are visible + undoable in the
  // profile card (before, blocking a topic was a one-way door
  // short of clearing the whole profile).
  base.prefs = prefsOf(db, userId);
  return base;
}
function saveProfile(db, userId, p) {
  db.prepare(`INSERT INTO bw_feed_profile (user_id,enabled,tags_json,weights_json,read_json,updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET enabled=excluded.enabled,tags_json=excluded.tags_json,
    weights_json=excluded.weights_json,read_json=excluded.read_json,updated_at=excluded.updated_at`)
    .run(userId, p.enabled ? 1 : 0, JSON.stringify(p.tags || []), JSON.stringify(p.weights || {}), JSON.stringify(p.read || {}), now());
}
/* loopnight95: feed read state lived in three ledgers that never
   agreed — profile.read/__all (feed), bw_notifications.read_at
   (spaces) and announcement_reads (community). Opening the feed
   (read_all) never marked notifications/announcements read, and
   ownEvents forced ntf unread from read_at alone, so the drawer
   badge could never clear while any notification was unread;
   reading announcements in the community likewise never cleared
   the feed dot. One write path now updates every ledger. */
function markOwnRead95(db, userId, itemId) {
  try {
    if (itemId) {
      const m = /^(ntf|ann):(.+)$/.exec(String(itemId));
      if (!m) return;
      if (m[1] === 'ntf') db.prepare('UPDATE bw_notifications SET read_at=? WHERE user_id=? AND id=? AND read_at IS NULL').run(now(), userId, m[2]);
      else if (tableOk(db, 'announcement_reads'))
        db.prepare('INSERT OR IGNORE INTO announcement_reads (user_id,announcement_id,read_at) SELECT ?,id,? FROM announcements WHERE id=? LIMIT 1').run(userId, now(), Number(m[2]));
    }
    /* loopcont13: the unbounded else-branch is gone. Opening the feed
       used to mark EVERY notification and EVERY announcement (all
       regions, all ages, arrivals after the paint) read in the shared
       ledgers, while the feed itself only ever shows <=5 notifications
       and <=2 announcements — spaces/community unread counts silently
       cleared for rows the user never saw. read_all now marks only the
       own items it actually showed (see profileAction). */
  } catch { /* read marking must never break the feed action */ }
}
export function profileAction(db, userId, b = {}, opts13 = {}) {
  ensureFourTables(db);
  const p = getProfile(db, userId); const act = String(b.action || '');
  if (act === 'tags') { if (!Array.isArray(b.tags)) return { error: 'bad_tags', status: 400 }; /* D9: junk payload must not wipe tags */
    /* loop68 P3: [123,true,{},["x"]] saved as ["123","true",
       "[object Object]","x"] (live-proven, restored after). */
    if (b.tags.some((x) => typeof x !== 'string')) return { error: 'bad_tags', status: 400 };
    /* loop153: tags past 24 / chars past 32 / empty entries were
       silently dropped (the client already refuses with the
       limit copy); the server now agrees instead of truncating. */
    if (b.tags.length > 24 || b.tags.some((x) => !cleanDisplayName(x, 32) || nameOver153(x, 32)))
      return { error: 'bad_tags', status: 400 };
    p.tags = [...new Set(b.tags.map((x) => cleanDisplayName(x, 32)).filter(Boolean))].slice(0, 24); } /* loopnight27 dedupe; loop123 bidi */
  else if (act === 'enable') {
    /* loop68 P3: on:"yes" silently saved OFF (goals auto口径 loop67). */
    /* loop152: omitted on likewise disabled the feed profile. */
    if (typeof b.on !== 'boolean' && b.on !== 1 && b.on !== 0)
      return { error: 'bad_on', status: 400 };
    p.enabled = b.on === true || b.on === 1;
  }
  else if (act === 'clear') { p.tags = []; p.weights = {}; p.read = {}; db.prepare('DELETE FROM bw_feed_prefs WHERE user_id=?').run(userId); }
  else if (act === 'signal') { // open/dwell/useful/less/block adjust topic weight
    /* loop68 P3: topic/itemId numbers String()-coerced via clean(). */
    if ((b.topic !== undefined && typeof b.topic !== 'string')
        || (b.itemId !== undefined && typeof b.itemId !== 'string'))
      return { error: 'bad_signal', status: 400 };
    const topic = clean(b.topic, 48); if (!topic) return { error: 'topic_required', status: 400 };
    const delta = { open: 0.6, dwell: 1, useful: 1.5, less: -2.5, block: -99 }[String(b.signal || '')];
    if (delta == null) return { error: 'bad_signal', status: 400 };
    /* loopnight27: weights/prefs were unbounded by arbitrary topic
       strings (one row/key per signal forever). Cap both at 200,
       pruning the oldest pref; a brand-new weight topic past the
       cap is dropped, existing topics still adjust. */
    /* loopnight44: the same item signalled twice (double-tap on
       useful, detail reopen, discuss after open) stacked the delta
       each time until the topic pinned at the cap. One item+signal
       counts once; a different item on the topic still counts. */
    const prevW93 = (topic in p.weights && isFinite(Number(p.weights[topic]))) ? Number(p.weights[topic]) : 0; /* loopnight93: before delta */
    const sigKey = b.itemId ? `__sig:${String(b.signal)}:${clean(b.itemId, 120)}` : '';
    const sigSeen = sigKey && p.read[sigKey];
    if (sigKey && p.enabled) p.read[sigKey] = now();
    /* loop123: own-card topics (task/usage/version) are not trend
       topics — less/block/useful on them wrote prefs/weights that
       nothing ever reads, so the card came straight back and the
       profile listed a meaningless muted topic. Only trend topics
       carry ranking state; open still marks own cards read below. */
    const trendTopic123 = ['ai','tech','game','video','finance','sports','life','news'].includes(topic);
    if (!sigSeen && trendTopic123 && p.enabled && (topic in p.weights || Object.keys(p.weights).length < 200)) {
      p.weights[topic] = Math.max(-6, Math.min(6, (Number(p.weights[topic]) || 0) + delta));
    }
    if (trendTopic123 && (b.signal === 'less' || b.signal === 'block')) {
      const prefN = one(db, 'SELECT COUNT(*) n FROM bw_feed_prefs WHERE user_id=?', userId)?.n || 0;
      if (prefN >= 200 && !one(db, 'SELECT 1 x FROM bw_feed_prefs WHERE user_id=? AND topic=?', userId, topic)) {
        db.prepare(`DELETE FROM bw_feed_prefs WHERE user_id=? AND topic IN
          (SELECT topic FROM bw_feed_prefs WHERE user_id=? ORDER BY updated_at ASC LIMIT ?)`).run(userId, userId, prefN - 199);
      }
      /* loopnight93: remember the weight BEFORE the first less/block
         so undo restores it exactly (was: negative clamped to 0, a
         liked topic stayed demoted / a blocked one lost its prior
         positive weight). Conflict keeps the original prev. */
      db.prepare(`INSERT INTO bw_feed_prefs (user_id,topic,state,weight,updated_at,prev_weight) VALUES (?,?,?,?,?,?)
        ON CONFLICT(user_id,topic) DO UPDATE SET state=excluded.state,updated_at=excluded.updated_at`)
        .run(userId, topic, b.signal === 'block' ? 'blocked' : 'less', delta, now(), prevW93);
    }
    /* loopnight95: opening a notification/announcement card marks
       the shared ledger read (spaces/community agree), profile
       on or off — read state is not a ranking signal. */
    if (b.signal === 'open' && b.itemId) markOwnRead95(db, userId, clean(b.itemId, 120));
    /* loopnight27: profile disabled still recorded every read item —
       "off" must mean off. less/block above stay: explicit choices. */
    if (b.itemId && p.enabled) { p.read[clean(b.itemId, 120)] = now();
      // loopnight5: prune oldest BY TIMESTAMP (insertion order kept
      // a re-read item's old slot, so fresh reads could be pruned).
      const ks = Object.keys(p.read).filter((k) => k !== '__all');
      if (ks.length > 400) ks.sort((a, b2) => (p.read[a] || 0) - (p.read[b2] || 0)).slice(0, ks.length - 400).forEach((k) => delete p.read[k]); }
  } else if (act === 'undo_pref') {
    /* loop119: object/number topic String()-coerced via clean()
       (signal already refuses); stated topic must be a string. */
    if (b.topic !== undefined && typeof b.topic !== 'string') return { error: 'bad_signal', status: 400 };
    const topic = clean(b.topic, 48); if (!topic) return { error: 'topic_required', status: 400 };
    const pref93 = one(db, 'SELECT prev_weight FROM bw_feed_prefs WHERE user_id=? AND topic=?', userId, topic);
    db.prepare('DELETE FROM bw_feed_prefs WHERE user_id=? AND topic=?').run(userId, topic);
    /* loopnight93 exact restore; legacy rows (prev_weight NULL)
       keep the old zero-clamp. */
    if (pref93 && pref93.prev_weight != null && isFinite(Number(pref93.prev_weight))) {
      if (Number(pref93.prev_weight) === 0) delete p.weights[topic];
      else p.weights[topic] = Math.max(-6, Math.min(6, Number(pref93.prev_weight)));
    } else if (p.weights[topic] < 0) p.weights[topic] = 0;
  } else if (act === 'read_all') {
    /* loopcont13: bound the shared-ledger writes to the own items the
       feed actually showed. The client sends their ids; an old shell
       without ids falls back to the server's own current own-events
       window (same caps), never to the whole ledger. The __all stamp
       stays feed-local (trend/badge clearing) as before. */
    /* loop119: stated ids must be the shown-id array (<=64 strings);
       a string/5000-entry ids silently fell back or partial-marked
       while answering success. Omitted ids keep the old-shell path. */
    if (b.ids !== undefined && (!Array.isArray(b.ids) || b.ids.length > 64
        || b.ids.some((x) => typeof x !== 'string' || x.length > 120)))
      return { error: 'bad_ids', status: 400 };
    const shown13 = Array.isArray(b.ids)
      ? [...new Set(b.ids.map((x) => clean(x, 120)).filter((x) => /^(ntf|ann):/.test(x)))].slice(0, 64)
      : ownEvents(db, userId, opts13.lang || 'en', opts13.root || null, p.read)
        .map((x) => x.id).filter((x) => /^(ntf|ann):/.test(String(x)));
    p.read.__all = now();
    for (const id13 of shown13) markOwnRead95(db, userId, id13);
    /* loop123: read_all was only a timestamp, but trend items
       carry at=fetchedAt — every 15-min cache refresh made the
       SAME X/Weibo items (at=0 upstream) newer than __all, so
       the badge resurrected with nothing new. Snapshot the
       currently cached trend ids as read; genuinely new items
       (new ids) still badge. */
    try {
      for (const r123 of rows(db, 'SELECT source,payload_json FROM bw_feed_cache')) {
        const src123 = String(r123.source || '').split(':')[0];
        const arr123 = safeJson(r123.payload_json, []);
        if (!Array.isArray(arr123)) continue;
        for (const x123 of arr123) if (x123 && x123.url) p.read[extId123(src123, String(x123.url))] = now();
      }
      const ks123 = Object.keys(p.read).filter((k) => k !== '__all');
      if (ks123.length > 400) ks123.sort((a, b2) => (p.read[a] || 0) - (p.read[b2] || 0)).slice(0, ks123.length - 400).forEach((k) => delete p.read[k]);
    } catch { /* read marking must never break the feed action */ }
  }
  else return { error: 'bad_action', status: 400 };
  saveProfile(db, userId, p);
  return { profile: profileView123(getProfile(db, userId)) }; /* loop123 */
}
/* loop123: the old id was base64url(url).slice(0,24) — every X
   search url (and every Weibo search url) shares that encoded
   prefix, so ALL X items had one identical id: reading/signalling
   one marked them all, per-item signal dedupe collapsed across
   items. Hash the whole url; one formula for scoring + snapshot. */
const extId123 = (source, url) => `ext:${source}:${createHash('sha256').update(String(url)).digest('base64url').slice(0, 24)}`;
/* loop123: the full profile (400 read keys incl. __sig: entries +
   weights) rode every feed response; the client only ever reads
   enabled/tags/prefs. Ship the view, keep the ledger server-side. */
const profileView123 = (p) => ({ enabled: p.enabled, tags: p.tags, prefs: p.prefs });
function prefsOf(db, userId) {
  const m = Object.create(null); /* loopnight18: '__proto__' topic */
  /* loop119: legacy arbitrary-topic pref rows shipped in every
     profile view yet can never match a trend topic; only the 8
     ranking topics are live prefs (undo still deletes any row). */
  for (const r of rows(db, 'SELECT * FROM bw_feed_prefs WHERE user_id=? ORDER BY updated_at ASC, topic ASC', userId))
    if (['ai','tech','game','video','finance','sports','life','news'].includes(r.topic)) m[r.topic] = r.state; /* loop123: muted list order shuffled per load */
  return m;
}

/* ---------------- feed: external trend sources ---------------- */
// Public JSON/RSS endpoints only; title + heat + link back to source,
// no article body, 15-min cache, identifying UA, per-source failure
// is reported (never faked). See REPORT for the compliance list.
const UA = 'BotWork-Life/1.0 (+https://botswork.me; trend titles with source link)';
/* loopnight17: byte-capped fetch body. The timeout bounds time, not
   bytes — a fast or gzip-bombed upstream body buffered unbounded
   into memory (trend JSON, trends24/reddit HTML, GitHub README). */
async function readFetchTextCapped(r, cap) {
  if (r.body && typeof r.body.getReader === 'function') {
    const reader = r.body.getReader(); const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) { try { await reader.cancel(); } catch { /* gone */ } throw new Error('body_too_large'); }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  const txt = await r.text();
  if (txt.length > cap) throw new Error('body_too_large');
  return txt;
}
async function fetchJson(url, ms = 6000, extra = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json', ...extra }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`http_${r.status}`);
  return JSON.parse(await readFetchTextCapped(r, 1024 * 1024));
}
/* loop119: latin tokens were bare substrings — "said"/"email"/
   "Thailand"/"Aircraft" classified ai and "Apple" tech, so blocking
   ai deleted unrelated stories. Latin words match on boundaries
   (gpt keeps a prefix so GPT-5/GPT5 hit); CJK tokens unchanged. */
const TOPIC_RULES = [
  ['ai', /\b(ai|llm|models?|openai|claude|gemini|agents?)\b|\bgpt|人工智能|大模型|智能体/i],
  ['tech', /\b(code|coding|github|software|apps?|whatsapp|phones?|chips?)\b|芯片|手机|科技|互联网|程序/i],
  ['game', /\b(games?|gaming|esports?)\b|游戏|电竞/i], ['video', /\b(videos?|films?|movies?)\b|视频|电影|剧/i],
  ['finance', /\b(stocks?|markets?|money)\b|股票|股市|财经|经济/i], ['sports', /\b(sports?|football|nba)\b|体育|足球|篮球/i],
  ['life', /\b(food|travel|health|healthy)\b|美食|旅行|健康|生活/i], ['news', /.*/],
];
const topicOf = (title) => (TOPIC_RULES.find(([, re]) => re.test(title)) || ['news'])[0];

/* Cover enrichment (2026-12-19 device report: every card was a big
   placeholder glyph). Real covers only, in source order of honesty:
   list-payload image fields first (Bilibili pic, DEV cover_image,
   Zhihu children thumbnail, Reddit media:thumbnail), GitHub's own
   opengraph card image, then og:image from the item page (HN).
   Weibo/X trend lists carry no per-item image and their search
   pages serve no og:image without login (probed 2026-12-19: Weibo
   redirects to passport, X returns a login shell) — those cards
   keep the compact placeholder, never a generic logo blown up.
   All page fetches ride the SSRF-guarded pinned fetch (public-IP
   validated + DNS-pinned per hop), byte-capped, short timeout. */
async function readCapped(res, maxBytes) {
  const chunks = []; let total = 0;
  for await (const chunk of res) {
    total += chunk.byteLength;
    if (total > maxBytes) { res.destroy(); break; }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
async function ogImage(rawUrl) {
  let current = rawUrl;
  for (let hop = 0; hop < 3; hop++) {
    const u = await assertPublicHttpUrl(current);
    const addresses = await resolvePublicAddresses(u.hostname);
    const res = await pinnedFetch(u, addresses, { timeoutMs: 3500, headers: {
      'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity' } });
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      const next = new URL(res.headers.location, u.href).href; res.destroy(); current = next; continue;
    }
    if (res.statusCode !== 200) { res.destroy(); return ''; }
    const ct = String(res.headers['content-type'] || '').toLowerCase();
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) { res.destroy(); return ''; }
    const html = (await readCapped(res, 256 * 1024)).toString('utf8');
    /* loopnight24: linear meta scan — the regex pair backtracked
       quadratically on a crafted 256KB page (event-loop freeze). */
    const rawImg = metaContentOf(html, ['og:image', 'og:image:url', 'twitter:image']);
    if (!rawImg) return '';
    try {
      const img = new URL(rawImg.replace(/&amp;/g, '&'), u.href);
      return (img.protocol === 'https:' || img.protocol === 'http:') ? img.href : '';
    } catch { return ''; }
  }
  return '';
}
async function enrichCovers(items) {
  const todo = items.filter((x) => !x.cover && x.url && !/news\.ycombinator\.com|reddit\.com/.test(x.url)); /* loopcont20: reddit pages are a login shell without auth — og fetch only burns the refresh */
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
    while (i < todo.length) {
      const item = todo[i++];
      try { item.cover = await ogImage(item.url); } catch { item.cover = ''; }
    }
  }));
  return items;
}

/* Image proxy cache: bounded memory LRU (24MB total, 1.5MB/entry,
   6h TTL, 10min negative). Covers are hotlink-protected on several
   CDNs (Bilibili/Zhihu/Weibo check Referer), so the browser loads
   them same-origin through /agent/four/img and we send the source
   site's own Referer. SSRF discipline = plugin-ssrf pinned fetch on
   every hop; image content-types only (SVG refused: scriptable). */
const IMG_CACHE = new Map(); let imgCacheBytes = 0;
const IMG_CACHE_MAX = 24 * 1024 * 1024, IMG_ENTRY_MAX = 1536 * 1024;
function imgCacheGet(url) {
  const e = IMG_CACHE.get(url);
  if (!e) return null;
  if (Date.now() - e.at > (e.buf ? 6 * 3600e3 : 600e3)) { IMG_CACHE.delete(url); imgCacheBytes -= e.buf ? e.buf.length : 0; return null; }
  IMG_CACHE.delete(url); IMG_CACHE.set(url, e); return e;
}
function imgCacheSet(url, entry) {
  const old = IMG_CACHE.get(url);
  if (old && old.buf) imgCacheBytes -= old.buf.length;
  IMG_CACHE.set(url, entry);
  if (entry.buf) imgCacheBytes += entry.buf.length;
  while (imgCacheBytes > IMG_CACHE_MAX && IMG_CACHE.size > 1) {
    const k = IMG_CACHE.keys().next().value; const v = IMG_CACHE.get(k);
    if (v && v.buf) imgCacheBytes -= v.buf.length;
    IMG_CACHE.delete(k);
  }
  /* loopnight14: negative entries carry no bytes, so the byte cap
     never evicted them — distinct failing cover URLs (any signed-in
     user can mint them) grew the Map without bound. Cap entries. */
  while (IMG_CACHE.size > 600) {
    const k = IMG_CACHE.keys().next().value; const v = IMG_CACHE.get(k);
    if (v && v.buf) imgCacheBytes -= v.buf.length;
    IMG_CACHE.delete(k);
  }
}
function refererFor(host) {
  if (/(^|\.)hdslb\.com$|(^|\.)bilibili\.com$/.test(host)) return 'https://www.bilibili.com/';
  if (/(^|\.)zhimg\.com$|(^|\.)zhihu\.com$/.test(host)) return 'https://www.zhihu.com/';
  if (/(^|\.)sinaimg\.cn$|(^|\.)weibo\.com$/.test(host)) return 'https://weibo.com/';
  if (/(^|\.)redd\.it$|(^|\.)redditmedia\.com$/.test(host)) return 'https://www.reddit.com/';
  return '';
}
const coverInflight = new Map(); /* loopnight24 */
export async function fetchCoverImage(rawUrl) {
  const hit = imgCacheGet(rawUrl);
  if (hit) return hit.buf ? hit : null;
  /* loopnight24: concurrent opens of the same cover each fetched
     upstream (cache only helps after the first lands). */
  if (coverInflight.has(rawUrl)) return coverInflight.get(rawUrl);
  const run = fetchCoverImageInner(rawUrl);
  coverInflight.set(rawUrl, run);
  try { return await run; } finally { coverInflight.delete(rawUrl); }
}
async function fetchCoverImageInner(rawUrl) {
  let current = rawUrl;
  try {
    for (let hop = 0; hop < 3; hop++) {
      const u = await assertPublicHttpUrl(current);
      const addresses = await resolvePublicAddresses(u.hostname);
      const ref = refererFor(u.hostname);
      const res = await pinnedFetch(u, addresses, { timeoutMs: 6000, headers: {
        'user-agent': UA, accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif',
        'accept-encoding': 'identity', ...(ref ? { referer: ref } : {}) } });
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = new URL(res.headers.location, u.href).href; res.destroy(); current = next; continue;
      }
      const ct = String(res.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
      if (res.statusCode !== 200 || !/^image\/(png|jpeg|jpg|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/.test(ct)) {
        res.destroy(); imgCacheSet(rawUrl, { buf: null, at: Date.now() }); return null;
      }
      const buf = await readCapped(res, IMG_ENTRY_MAX + 1);
      if (!buf.length || buf.length > IMG_ENTRY_MAX) { imgCacheSet(rawUrl, { buf: null, at: Date.now() }); return null; }
      const entry = { buf, ct, at: Date.now() };
      imgCacheSet(rawUrl, entry);
      return entry;
    }
  } catch { /* fall through to negative cache */ }
  imgCacheSet(rawUrl, { buf: null, at: Date.now() });
  return null;
}

/* Zhihu covers arrive as full-size png/jpg (270-815KB probed
   2026-12-19); the same image on picx /80/ as _720w.webp is
   13-30KB. Rewrite only the known v2-<hash> shape, else keep
   the original URL untouched. */
function zhihuCover(raw) {
  const m = String(raw || '').match(/zhimg\.com\/(?:80\/)?(v2-[0-9a-f]{32})(?:_[a-z0-9]+)?\.(?:png|jpe?g|webp|gif)/i);
  return m ? `https://picx.zhimg.com/80/${m[1]}_720w.webp` : (raw || '');
}
/* loopnight39: Zhihu detail_text is '1234 万热度' / '1.2 亿热度' —
   stripping non-digits read 1234 and 12, so the card showed heat
   1234 (not 12.34M) and ranking under-scored every Zhihu item. */
function zhihuHeat(text) {
  const m = String(text || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)\s*(亿|万|千|[kKmM])?/);
  if (!m) return 0;
  const mult = { '亿': 1e8, '万': 1e4, '千': 1e3, k: 1e3, K: 1e3, m: 1e6, M: 1e6 }[m[2]] || 1;
  return Math.round(parseFloat(m[1]) * mult) || 0;
}
/* loopnight39: X/Reddit titles decoded only &amp; — &#39;/&quot;/
   &lt; stayed literal on the card. Single pass, like metaContent. */
function decodeBasicEntities(s) {
  return String(s || '').replace(/&(amp|quot|lt|gt|apos|nbsp);|&#0?39;/gi,
    (m, name) => (name ? { amp: '&', quot: '"', lt: '<', gt: '>', apos: "'", nbsp: ' ' }[name.toLowerCase()] : "'"));
}
let redditTok113 = { token: '', exp: 0 }; /* loopnight113 */
const SOURCES = {
  x: { name: 'X', home: 'https://x.com/explore', async load() {
    // No free official trends API and no account cookie is ever used:
    // the public trends24 mirror lists the same public trend names;
    // cards link back to X search. Rate-limit/block = honest degrade.
    try {
      const r = await fetch('https://trends24.in/united-states/', { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`http_${r.status}`);
      const html = await readFetchTextCapped(r, 1024 * 1024); /* loopnight17 */
      const out = []; const re = /href="https:\/\/twitter\.com\/search\?q=([^"]+)" class=trend-link>([^<]+)</g; let m;
      while ((m = re.exec(html)) && out.length < 15) {
        const title = decodeBasicEntities(m[2]).trim();
        if (title && !out.some((o) => o.title === title)) out.push({ title, url: `https://x.com/search?q=${m[1]}`, heat: 0, at: 0 });
      }
      return out;
    } catch (e) { throw e; }
  } },
  reddit: { name: 'Reddit', home: 'https://www.reddit.com/r/popular/', async load() {
    /* loopnight113 (Liam 2026-12-20): unauthenticated Reddit is
       closed — measured same day from VM/US/KR egress alike:
       www .rss (popular/all/subreddit) 404 Not-Found atom,
       .json 403 HTML, old.reddit 302 to login. Not IP reputation,
       not UA: endpoint policy. No cookie, no fingerprint games.
       The legitimate path is the official API with the operator's
       own app credentials (env REDDIT_CLIENT_ID/SECRET, app-only
       client_credentials, default OFF when unset): token cached
       to expiry, 429 honours Retry-After once, failure degrades
       honestly via the generic source backoff below.
       loopcont20: unset credentials are NOT a fetch failure — the
       source reports not_configured so the feed chip can say
       "not enabled" instead of a perpetual red "fetch failed";
       bodies are byte-capped like every other source
       (loopnight17 missed these two), a 401 re-auths once instead
       of backing off 15min on a revoked/early-expired token, and
       stickied/NSFW posts never enter the general feed. Optional
       REDDIT_USER_AGENT overrides the UA (Reddit asks apps for a
       unique descriptive UA). */
    const cid = process.env.REDDIT_CLIENT_ID || '';
    const secret = process.env.REDDIT_CLIENT_SECRET || '';
    if (!cid || !secret) throw new Error('not_configured');
    const ua20 = process.env.REDDIT_USER_AGENT || UA;
    const auth20 = async () => {
      const tr = await fetch('https://www.reddit.com/api/v1/access_token', {
        method: 'POST', signal: AbortSignal.timeout(8000),
        headers: { 'User-Agent': ua20, 'Content-Type': 'application/x-www-form-urlencoded',
          Authorization: 'Basic ' + Buffer.from(cid + ':' + secret).toString('base64') },
        body: 'grant_type=client_credentials',
      });
      if (!tr.ok) throw new Error(`reddit_auth_http_${tr.status}`);
      const tj = JSON.parse(await readFetchTextCapped(tr, 64 * 1024).catch(() => 'null'));
      if (!tj || !tj.access_token) throw new Error('reddit_auth_empty');
      redditTok113 = { token: String(tj.access_token), exp: Date.now() + Math.max(60, Number(tj.expires_in) || 3600) * 1000 };
    };
    if (!redditTok113.token || redditTok113.exp < Date.now() + 30000) await auth20();
    const fetchHot = () => fetch('https://oauth.reddit.com/r/popular/hot?limit=25&raw_json=1', {
      headers: { 'User-Agent': ua20, Authorization: 'Bearer ' + redditTok113.token },
      signal: AbortSignal.timeout(8000) });
    let r = await fetchHot();
    if (r.status === 401) { /* loopcont20: one re-auth + retry */
      await r.text().catch(() => '');
      redditTok113 = { token: '', exp: 0 };
      await auth20();
      r = await fetchHot();
    }
    if (r.status === 429) {
      const wait = Math.min(5000, Math.max(500, (Number(r.headers.get('retry-after')) || 2) * 1000));
      await r.text().catch(() => '');
      await new Promise((res) => setTimeout(res, wait));
      r = await fetchHot();
    }
    if (!r.ok) throw new Error(`http_${r.status}`);
    const j = JSON.parse(await readFetchTextCapped(r, 1024 * 1024).catch(() => 'null'));
    const kids = (j && j.data && Array.isArray(j.data.children)) ? j.data.children : [];
    return kids.map((k) => k && k.data).filter(Boolean)
      .filter((d) => !d.stickied && !d.over_18) /* loopcont20 */
      .slice(0, 12).map((d) => ({
      title: String(d.title || ''),
      /* loopcont20: permalink is upstream data — only a plain
         in-site path may be concatenated onto the origin. */
      url: /^\/r\/[A-Za-z0-9_]+\/comments\/[A-Za-z0-9_]+\//.test(String(d.permalink || ''))
        ? 'https://www.reddit.com' + String(d.permalink) : '',
      heat: Number(d.score) || 0, at: (Number(d.created_utc) || 0) * 1000,
      cover: /^https:\/\/([a-z0-9-]+\.)*(redd\.it|redditmedia\.com)\//i.test(String(d.thumbnail || ''))
        ? String(d.thumbnail) : '',
    })).filter((x) => x.title && x.url);
  } },
  devto: { name: 'DEV Community', home: 'https://dev.to', async load() {
    const j = await fetchJson('https://dev.to/api/articles?top=1&per_page=10');
    return (Array.isArray(j) ? j : []).map((x) => ({ title: x.title, url: x.url, heat: x.positive_reactions_count || 0,
      at: Date.parse(x.published_at) || 0, cover: x.cover_image || '' }));
  } },
  hn: { name: 'Hacker News', home: 'https://news.ycombinator.com', async load() {
    const ids = await fetchJson('https://hacker-news.firebaseio.com/v0/topstories.json');
    const top = (Array.isArray(ids) ? ids.slice(0, 12) : []);
    const items = await Promise.all(top.map((i) => fetchJson(`https://hacker-news.firebaseio.com/v0/item/${i}.json`).catch(() => null)));
    return enrichCovers(items.filter((x) => x && x.title).map((x) => ({ title: x.title, url: x.url || `https://news.ycombinator.com/item?id=${x.id}`,
      heat: x.score || 0, at: (x.time || 0) * 1000, cover: '' })));
  } },
  github: { name: 'GitHub Trending', home: 'https://github.com/trending', async load() {
    const d = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
    const j = await fetchJson(`https://api.github.com/search/repositories?q=created:>${d}&sort=stars&order=desc&per_page=12`);
    return (j.items || []).map((x) => ({ title: x.full_name || '', body: clean(x.description, 240), url: x.html_url,
      heat: x.stargazers_count || 0, at: Date.parse(x.created_at) || 0, lang: x.language || '',
      cover: x.full_name ? `https://opengraph.githubassets.com/1/${x.full_name}` : '' }));
  } },
  bilibili: { name: '哔哩哔哩', home: 'https://www.bilibili.com', async load() {
    const j = await fetchJson('https://api.bilibili.com/x/web-interface/popular?ps=12&pn=1');
    return ((j.data && j.data.list) || []).map((x) => ({ title: x.title, url: `https://www.bilibili.com/video/${x.bvid}`,
      heat: (x.stat && x.stat.view) || 0, at: (x.pubdate || 0) * 1000,
      // hdslb CDN resize: 640x360 card size (~44KB vs ~385KB full)
      cover: x.pic ? String(x.pic).replace(/^http:/, 'https:') + '@640w_360h_1c.jpg' : '' }));
  } },
  weibo: { name: '微博热搜', home: 'https://s.weibo.com/top/summary', async load() {
    const j = await fetchJson('https://weibo.com/ajax/side/hotSearch', 6000, { Referer: 'https://weibo.com/' }); // public endpoint, no cookie; 403 without referer
    const list = (j.data && (j.data.realtime || j.data.hotgovs)) || [];
    // No public per-item image exists on this endpoint (icon is a
    // 新/荐 flag badge, topic pages redirect to passport login) —
    // carry the badge text as a tag; the card renders compact.
    return list.slice(0, 15).map((x) => ({ title: x.word || x.note || '', url: `https://s.weibo.com/weibo?q=${encodeURIComponent('#' + (x.word || '') + '#')}`,
      heat: x.num || x.raw_hot || 0, at: 0, tag: clean(x.icon_desc || x.label_name || '', 4) })).filter((x) => x.title);
  } },
  zhihu: { name: '知乎热榜', home: 'https://www.zhihu.com/hot', async load() {
    const j = await fetchJson('https://api.zhihu.com/topstory/hot-lists/total?limit=15');
    return (j.data || []).map((x) => { const t = x.target || {}; return { title: t.title || '',
      url: t.url ? t.url.replace('api.zhihu.com/questions', 'www.zhihu.com/question') : 'https://www.zhihu.com/hot',
      heat: zhihuHeat(x.detail_text), at: (t.created || 0) * 1000,
      cover: zhihuCover(t.image_url || (x.children && x.children[0] && x.children[0].thumbnail) || '') }; }).filter((x) => x.title);
  } },
};
export const SOURCE_LIST = Object.entries(SOURCES).map(([key, s]) => ({ key, name: s.name, home: s.home }));
const memCache = new Map();
const sourceFailAt113 = new Map(); /* loopnight113: failed sources back off 15min instead of refetching on every feed open */
// Cover fields landed 2026-12-19: bump the cache key so pre-cover
// payloads are not served for another 15 minutes after deploy.
const TREND_CACHE_V = ':cover3';
let trendInflight = null;
export async function trendItems(db, { force = false, cacheOnly = false } = {}) {
  ensureFourTables(db);
  // loopnight5: concurrent feed/summary opens shared nothing and
  // each re-fetched every source (stampede on weak networks and
  // against the public endpoints). One in-flight run serves all.
  if (!force && !cacheOnly && trendInflight) return trendInflight;
  const run = trendItemsInner(db, force, cacheOnly);
  if (!force && !cacheOnly) { trendInflight = run; run.finally(() => { if (trendInflight === run) trendInflight = null; }); }
  return run;
}
async function trendItemsInner(db, force, cacheOnly) {
  const out = []; const status = [];
  await Promise.all(Object.entries(SOURCES).map(async ([key, s]) => {
    const cachedRaw123 = memCache.get(key) || (() => { const r = one(db, 'SELECT * FROM bw_feed_cache WHERE source=?', key + TREND_CACHE_V);
      return r ? { items: safeJson(r.payload_json, []), at: r.fetched_at, ok: !!r.ok, error: r.error } : null; })();
    /* loop123: cached payloads were trusted raw — a legacy/corrupt
       row (non-array, missing url/title) crashed scoring
       (Buffer.from(undefined)) and 500'd the whole feed. Cached
       items pass the same normalization as fresh ones. */
    /* loop119: cached payload was unbounded and unclamped — 501
       items, rank:-100 (score 236), negative heat, year-3000 at/
       fetched_at (fresh forever) all proven. Same normalization
       bounds as fresh items: dedupe by url, cap 15/source, clamp
       heat/at/rank/body/lang/tag; a future fetched_at is not fresh
       and never reports as a future fetch time. */
    const norm119 = (x, i) => (x && typeof x === 'object' ? { ...x, title: clean(x.title, 200), url: httpUrlOr(x.url), cover: httpUrlOr(x.cover),
      body: clean(x.body, 300), lang: clean(x.lang, 24), tag: clean(x.tag, 8),
      heat: isFinite(Number(x.heat)) ? Math.min(1e12, Math.max(0, Number(x.heat))) : 0,
      at: isFinite(Number(x.at)) ? Math.min(now(), Math.max(0, Number(x.at))) : 0,
      rank: Math.min(15, Math.max(1, Math.floor(Number(x.rank)) || i + 1)) } : null);
    const dedupe119 = (list) => { const seen119 = new Set();
      return list.filter((x) => x && x.title && x.url && !seen119.has(x.url) && seen119.add(x.url)).slice(0, 15); };
    const cachedAt119 = cachedRaw123 ? Math.min(now(), Math.max(0, Number(cachedRaw123.at) || 0)) : 0;
    const cached = cachedRaw123 ? { ...cachedRaw123, at: cachedAt119,
      items: dedupe119((Array.isArray(cachedRaw123.items) ? cachedRaw123.items : []).map(norm119)) } : null;
    if (!force && cached && cachedAt119 && now() - cachedAt119 < 15 * 60 * 1000 && cached.items.length) {
      status.push({ key, name: s.name, ok: true, fetchedAt: cached.at, cached: true });
      cached.items.forEach((x) => out.push({ ...x, source: key, sourceName: s.name, fetchedAt: cached.at }));
      return;
    }
    const failRec20 = sourceFailAt113.get(key);
    if (!force && failRec20 && now() - (failRec20.at ?? failRec20) < 15 * 60 * 1000) {
      /* loopcont20: the backoff window used to forget WHY the source
         failed (error fell back to fetch_failed), so a not_configured
         Reddit read as a fetch failure 15 minutes at a time. */
      status.push({ key, name: s.name, ok: false, fetchedAt: cached?.at || 0, error: failRec20.error || cached?.error || 'fetch_failed', stale: !!(cached && cached.items.length), backoff: true });
      if (cached && cached.items.length) cached.items.forEach((x) => out.push({ ...x, source: key, sourceName: s.name, fetchedAt: cached.at, stale: true }));
      return;
    }
    if (cacheOnly) {
      // Badge path: stale cache counts, a cold cache counts as
      // nothing yet — never fetch external sources for a badge.
      status.push({ key, name: s.name, ok: !!(cached && cached.items.length), fetchedAt: cached?.at || 0, cached: true, stale: !!(cached && cached.items.length) });
      if (cached && cached.items.length) cached.items.forEach((x) => out.push({ ...x, source: key, sourceName: s.name, fetchedAt: cached.at, stale: true }));
      return;
    }
    try {
      const items = dedupe119((await s.load()).slice(0, 60).map((x, i) => norm119({ ...x, rank: i + 1 }, i))); /* loopnight18; loop119 clamp+dedupe */
      if (!items.length) throw new Error('empty');
      const at = now(); memCache.set(key, { items, at, ok: true }); sourceFailAt113.delete(key);
      db.prepare(`INSERT INTO bw_feed_cache (source,payload_json,fetched_at,ok,error) VALUES (?,?,?,1,'')
        ON CONFLICT(source) DO UPDATE SET payload_json=excluded.payload_json,fetched_at=excluded.fetched_at,ok=1,error=''`)
        .run(key + TREND_CACHE_V, JSON.stringify(items), at);
      status.push({ key, name: s.name, ok: true, fetchedAt: at, cached: false });
      items.forEach((x) => out.push({ ...x, source: key, sourceName: s.name, fetchedAt: at }));
    } catch (e) {
      const err = clean(e && e.message, 60) || 'fetch_failed';
      sourceFailAt113.set(key, { at: now(), error: err }); /* loopcont20 */
      status.push({ key, name: s.name, ok: false, fetchedAt: cached?.at || 0, error: err, stale: !!(cached && cached.items.length) });
      if (cached && cached.items.length) cached.items.forEach((x) => out.push({ ...x, source: key, sourceName: s.name, fetchedAt: cached.at, stale: true }));
    }
  }));
  /* loop123: sources finish in fetch order, so the source chips
     shuffled on every load. Report in fixed source order. */
  status.sort((a, b) => Object.keys(SOURCES).indexOf(a.key) - Object.keys(SOURCES).indexOf(b.key));
  return { items: out, status };
}


/* Feed detail (2026-12-19): summary for the card sheet. Only the
   page's own public meta (og:description / twitter:description /
   meta description) or, for GitHub repos, the public API
   description + README excerpt. Same SSRF discipline as covers
   (public-IP validated + DNS-pinned per hop), byte-capped, 1h
   memory cache, honest empty on any failure — never fabricated. */
const DETAIL_CACHE = new Map();
function metaContent(html, keys) {
  /* loopnight24: linear meta scan (see meta-tags.js) — the regex
     pair took ~2.4s on a crafted 100KB page, tens of seconds at the
     384KB read cap, blocking every other request in the process. */
  /* loopnight38: single pass — '&amp;quot;' must stay the literal
     '&quot;', not become a quote (double decode). */
  return decodeBasicEntities(metaContentOf(html, keys)).trim();
}
async function fetchPageMeta(rawUrl) {
  let current = rawUrl;
  for (let hop = 0; hop < 3; hop++) {
    const u = await assertPublicHttpUrl(current);
    const addresses = await resolvePublicAddresses(u.hostname);
    const res = await pinnedFetch(u, addresses, { timeoutMs: 5000, headers: {
      'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-encoding': 'identity' } });
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      const next = new URL(res.headers.location, u.href).href; res.destroy(); current = next; continue;
    }
    if (res.statusCode !== 200) { res.destroy(); return null; }
    const ct = String(res.headers['content-type'] || '').toLowerCase();
    if (!ct.includes('text/html') && !ct.includes('application/xhtml')) { res.destroy(); return null; }
    const html = (await readCapped(res, 384 * 1024)).toString('utf8');
    const desc = metaContent(html, ['og:description', 'twitter:description', 'description']);
    let cover = metaContent(html, ['og:image', 'og:image:url', 'twitter:image']);
    if (cover) { try { cover = new URL(cover, u.href).href; } catch { cover = ''; } }
    return { desc: clean(desc, 1200), cover: /^https?:\/\//.test(cover) ? cover : '' };
  }
  return null;
}
async function githubDetail(u) {
  const m = u.pathname.match(/^\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/?$/);
  if (!m) return null;
  const repo = await fetchJson(`https://api.github.com/repos/${m[1]}/${m[2]}`, 6000).catch(() => null);
  if (!repo) return null;
  let readme = '';
  try {
    const branch = String(repo.default_branch || 'main').split('/').map(encodeURIComponent).join('/'); /* loopnight36: API-supplied branch was spliced into the path raw */
    const r = await fetch(`https://raw.githubusercontent.com/${m[1]}/${m[2]}/${branch}/README.md`,
      { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(6000) }); /* loopnight17: was cleared at headers, body unbounded */
    if (r.ok) {
      const txt = (await readFetchTextCapped(r, 256 * 1024)).slice(0, 60000);
      /* loopnight24: bounded quantifiers — '![', '[' and '<'
         repeated through a crafted 60KB README made each unbounded
         class rescan to end-of-string (1.5-2.7s measured). */
      readme = txt.replace(/```[\s\S]*?```/g, ' ')
        .replace(/!\[[^\]]{0,300}\]\([^)]{0,2048}\)/g, ' ')
        .replace(/\[([^\]]{1,300})\]\([^)]{0,2048}\)/g, '$1')
        .replace(/<[^<>]{0,1000}>/g, ' ')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/\s+/g, ' ').trim().slice(0, 3000);
    }
  } catch { /* readme is best-effort */ }
  return { title: clean(repo.full_name || `${m[1]}/${m[2]}`, 200), desc: clean(repo.description || '', 600), readme,
    cover: `https://opengraph.githubassets.com/1/${m[1]}/${m[2]}` };
}
async function bilibiliDetail(u) {
  const m = u.pathname.match(/\/video\/(BV[0-9A-Za-z]+)/);
  if (!m) return null;
  const j = await fetchJson(`https://api.bilibili.com/x/web-interface/view?bvid=${m[1]}`, 6000,
    { Referer: 'https://www.bilibili.com/' }).catch(() => null);
  const d = j && j.data;
  if (!d) return null;
  return { title: clean(d.title || '', 300), desc: clean(d.desc || '', 1200), readme: '',
    cover: d.pic ? httpUrlOr(String(d.pic).replace(/^http:/, 'https:') + '@640w_360h_1c.jpg') : '' }; /* loop119: upstream pic scheme */
}
const detailInflight = new Map(); /* loopnight24 */
export async function feedDetail(rawUrl) {
  if (detailInflight.has(rawUrl)) return detailInflight.get(rawUrl);
  const run = feedDetailInner(rawUrl);
  detailInflight.set(rawUrl, run);
  try { return await run; } finally { detailInflight.delete(rawUrl); }
}
async function feedDetailInner(rawUrl) {
  const hit = DETAIL_CACHE.get(rawUrl);
  // loopnight5: a transient fetch failure used to cache the empty
  // detail for a full hour; failures retry after 5 minutes.
  const ttl = hit && (hit.v.desc || hit.v.readme) ? 3600e3 : 300e3;
  if (hit && Date.now() - hit.at < ttl) return hit.v;
  let v = { title: '', desc: '', readme: '', cover: '' };
  try {
    const u = new URL(rawUrl);
    if (!/^https?:$/.test(u.protocol)) throw new Error('bad_url');
    if (/(^|\.)github\.com$/.test(u.hostname)) v = (await githubDetail(u)) || v;
    else if (/(^|\.)bilibili\.com$/.test(u.hostname)) v = (await bilibiliDetail(u)) || v;
    if (!v.desc && !v.readme) {
      const meta = await fetchPageMeta(rawUrl).catch(() => null);
      if (meta) v = { title: v.title || '', desc: meta.desc, readme: '', cover: v.cover || zhihuCover(meta.cover) };
    }
  } catch { /* honest empty */ }
  while (DETAIL_CACHE.size >= 300) DETAIL_CACHE.delete(DETAIL_CACHE.keys().next().value);
  DETAIL_CACHE.set(rawUrl, { at: Date.now(), v });
  return v;
}

/* ---------------- feed: own deterministic events ---------------- */
export function ownEvents(db, userId, lang, root, readMap95) {
  ensureFourTables(db);
  const out = [];
  /* loopnight95: unread = no ledger says read. Legacy read_all
     (profile __all / per-item) counts too, so the badge does not
     resurrect notifications read before the ledgers were unified. */
  const rm95 = readMap95 || {};
  const seen95 = (id, at) => !!(rm95[id] || (at && Number(rm95.__all) >= at));
  /* loopnight106 (Liam device feedback): own cards must earn their
     place —宁缺毋滥, trends lead. Only: pending items, task results
     (done WITH a result, or failed), goal progress awaiting the
     user, usage anomalies, and version/announcement cards with
     real user benefit (big feature / user-facing change, benefit
     stated in the body; small-fix internal changelog never pushes).
     Everything expires; nothing pads an empty feed. */
  const DAY106 = 86400e3, t106 = now();
  const fixOnly106 = (txt) => {
    const x = String(txt || '');
    const fix = /(修了|修复|小修|内部|重构|bug\s?fix|hotfix|\bfixed\b|\bfix\b|chore|refactor)/i.test(x);
    const gain = /(新增|支持|可以|现在能|上线|推出|开放|new\b|support|now you can|introduc|launch)/i.test(x);
    return fix && !gain;
  };
  const benefit106 = (txt) => clean(txt, 300).length >= 12 && !fixOnly106(txt);
  const seenTitle106 = new Set();
  const push106 = (item) => {
    const k = String(item.title || item.titleKey || item.id).toLowerCase().replace(/\s+/g, '');
    if (seenTitle106.has(k)) return false; /* loop118: caller counts only landed cards */
    seenTitle106.add(k); out.push(item); return true;
  };
  // 待处理: unread notifications (read ones only within a day)
  let ntf106 = 0;
  /* loop118: 30 raw rows could be one duplicated title — distinct
     notices never reached the feed and title-dupes still consumed
     the 5 slots. Collapse like the notification centre. */
  /* loop119: the LIMIT window ran before eligibility — 30 read-and-
     expired groups evicted an older unread pending invite (feed
     empty, proven). Eligible groups only enter the window; same
     class fixed for dispatch/goals/announcements below. */
  for (const r of rows(db, `SELECT *, MAX(created_at) AS mc118 FROM bw_notifications WHERE user_id=?
      AND (read_at IS NULL OR created_at>?)
      GROUP BY kind, CASE WHEN kind IN ('task_done','task_failed') THEN '' ELSE ref_id END, title, (read_at IS NULL)
      ORDER BY mc118 DESC LIMIT 30`, userId, t106 - DAY106)) {
    const unread = !r.read_at && !seen95(`ntf:${r.id}`, r.created_at);
    if (!unread && t106 - r.created_at > DAY106) continue;
    if (ntf106 >= 5) break;
    const loc58 = localizeNotification58(r, lang); /* loop58: reader-language title/body */
    if (push106({ id: `ntf:${r.id}`, kind: 'task', topic: 'task', title: cleanDisplayName(loc58.title, 200), body: clean(loc58.body, 300), at: r.created_at, unread, pending: unread, why: 'whyTask' })) ntf106++; /* loop123: raw unbounded/bidi */
  }
  // 任务完成带结果 / 失败待处理; done-without-result is filler
  let dsp106 = 0;
  for (const r of rows(db, `SELECT * FROM p69_dispatch WHERE user_id=? AND status IN ('done','completed','failed')
      AND updated_at>? AND (status='failed' OR TRIM(COALESCE(result,''))<>'')
      ORDER BY updated_at DESC LIMIT 20`, userId, t106 - 7 * DAY106)) { /* loop119 eligible window */
    const body = clean(r.result, 240);
    if (r.status !== 'failed' && !body) continue;
    if (dsp106 >= 5) break;
    /* loop119: cap counts landed cards — a title-dupe dispatch ate
       a slot (ntf fixed loop118, dsp/goal/ver were not). */
    if (push106({ id: `dsp:${r.id}`, kind: 'task', topic: 'task', title: cleanDisplayName(String(r.title ?? ''), 200), body, at: r.updated_at, pending: r.status === 'failed', why: 'whyTask' })) dsp106++; /* loop123 */
  }
  // 目标进展: model-proposed status awaiting confirmation, or just done
  let goal106 = 0;
  for (const r of rows(db, `SELECT * FROM bw_goals WHERE user_id=? AND deleted_at IS NULL
      AND ((done=0 AND TRIM(COALESCE(pending_status,''))<>'')
        OR (done=1 AND updated_at>? AND TRIM(COALESCE(status,''))<>''))
      ORDER BY updated_at DESC LIMIT 50`, userId, t106 - 7 * DAY106)) { /* loop119 eligible window */
    const pendingGoal = !r.done && clean(r.pending_status, 300);
    const justDone = r.done && t106 - r.updated_at <= 7 * DAY106 && clean(r.status, 300);
    if (!pendingGoal && !justDone) continue;
    if (goal106 >= 3) break;
    if (push106({ id: `goal:${r.id}:${r.updated_at}`, kind: 'goal', topic: 'task', title: cleanDisplayName(String(r.title ?? ''), 160), /* loop122 */
      body: pendingGoal || clean(r.status, 300), at: r.updated_at, pending: !!pendingGoal, why: 'whyGoal' })) goal106++; /* loop119 landed-only cap */
  }
  // 用量异常 only: today far above the user's own recent baseline.
  // A normal day's count is not news.
  const day = new Date().toISOString().slice(0, 10);
  const useRows106 = rows(db, "SELECT day, SUM(dispatches) n FROM slot_usage_daily WHERE user_id=? AND day>=date('now','-7 days') AND day<=date('now') GROUP BY day", userId); /* loop117: future-dated rows inflated the baseline and suppressed the anomaly card */
  const today106 = Number((useRows106.find((r) => r.day === day) || {}).n) || 0;
  const prev106 = useRows106.filter((r) => r.day !== day && r.n > 0).map((r) => Number(r.n));
  const avg106 = prev106.length ? prev106.reduce((a, b) => a + b, 0) / prev106.length : 0;
  if (today106 >= 20 && (avg106 ? today106 >= 3 * avg106 : today106 >= 100)) {
    push106({ id: `use:${day}`, kind: 'usage', topic: 'usage', title: '', titleKey: 'evUsageT',
      body: '', bodyVars: { n: today106 }, at: t106, why: 'whyUsage' }); /* loopcont15: UTC-midnight stamp displayed as yesterday west of UTC */
  }
  // 版本公告按价值分级: pinned by the operator, or recent with a
  // stated user benefit. Small-fix changelog cards never push.
  let ver106 = 0;
  const ann = rows(db, `SELECT * FROM announcements WHERE lang IN (?, 'en') AND published_at IS NOT NULL
    AND (offline_at IS NULL OR offline_at>?) ORDER BY pinned DESC, published_at DESC, (lang=?) DESC LIMIT 50`, lang || 'en', t106, lang || 'en'); /* loop123: localized row wins over en twin; loop119: 10 fix-only rows evicted a benefit card */
  const seenAnn = new Set();
  let annRead95 = new Set();
  try {
    if (tableOk(db, 'announcement_reads'))
      annRead95 = new Set(rows(db, 'SELECT announcement_id FROM announcement_reads WHERE user_id=?', userId).map((r) => r.announcement_id));
  } catch { /* degrade to profile read state */ }
  for (const r of ann) { if (seenAnn.has(r.id)) continue; seenAnn.add(r.id);
    if (ver106 >= 2) break;
    const recent106 = t106 - r.published_at <= 14 * DAY106;
    if (!r.pinned && !(recent106 && benefit106(r.body || r.title))) continue;
    if (r.pinned && !recent106 && annRead95.has(r.id)) continue; /* old pinned already read: settled */
    if (push106({ id: `ann:${r.id}`, kind: 'version', topic: 'version', title: cleanDisplayName(String(r.title ?? ''), 200), body: clean(r.body, 300), at: r.published_at, /* loop123 */
      unread: !annRead95.has(r.id) && !seen95(`ann:${r.id}`, r.published_at), why: 'whyVersion' })) ver106++; } /* loop119 landed-only cap */
  try {
    const vf95 = join(root || '.', 'public', 'app-version.json');
    const v = JSON.parse(readFileSync(vf95, 'utf8'));
    let vat95 = 0; try { vat95 = Math.floor(statSync(vf95).mtimeMs); } catch { /* keep 0 */ }
    const changelog106 = (v && v.changelog_i18n && (v.changelog_i18n[lang] || v.changelog_i18n.en)) || (v && v.changelog) || '';
    /* loopnight106: a release card only while the release is fresh
       and its changelog states a user benefit — not "the version
       you use" filler, not a small-fix note. */
    if (v && v.versionName && ver106 < 2 && vat95 && t106 - vat95 <= 14 * DAY106 && benefit106(changelog106)) {
      push106({ id: `app:${v.versionName}`, kind: 'version', topic: 'version',
        title: `Life ${v.versionName}`, body: clean(changelog106, 300),
        at: vat95, url: httpUrlOr(v.apkUrl), why: 'whyVersion' });
    }
  } catch { /* omit */ }
  // Own cards are a minority by design: pending first, then freshest.
  return out.sort((a, b) => ((b.pending ? 1 : 0) - (a.pending ? 1 : 0)) || ((b.at || 0) - (a.at || 0))).slice(0, 8);
}

/* Preference scoring shared by the feed and the internal trends
   face (framework trend_hot): same profile weights, tag boosts,
   less-demotion and blocked-topic filtering — one ranking, two
   readers. Returns trend cards unsorted (callers sort); blocked
   topics are already removed. */
export function scoreTrendItems(db, userId, trendList) {
  const profile = getProfile(db, userId);
  const prefs = prefsOf(db, userId);
  const tagSet = new Set((profile.tags || []).map((t) => String(t).toLowerCase()));
  /* loop119: null/non-array entries crashed scoring, rank:-50
     scored 160 and heat:Infinity shipped as JSON null. Hostile
     entries drop/clamp like cached rows (norm119 bounds). */
  const ext = (Array.isArray(trendList) ? trendList : []).filter((x) => x && typeof x === 'object').map((x) => {
    const title123 = clean(x.title, 200); /* loop123: corrupt cache row must not crash scoring */
    const topic = topicOf(title123);
    const heat119 = isFinite(Number(x.heat)) ? Math.min(1e12, Math.max(0, Number(x.heat))) : 0;
    const rank119 = Math.min(15, Math.max(1, Math.floor(Number(x.rank)) || 1));
    const heatScore = Math.min(30, Math.log10(heat119 + 10) * 6);
    /* loop123: position bonus used the global index in fetch-
       completion order — whichever source answered last lost its
       bonus at random and the ranking reshuffled per load. The
       bonus belongs to the item's rank inside its own source. */
    let score = heatScore + Math.max(0, 12 - (rank119 - 1) * 2) + ({ x: 16, weibo: 16, hn: 8, github: 8, reddit: 7, devto: 5, bilibili: 2, zhihu: 2 }[x.source] || 0);
    // loopnight5: freshness counts — a stale list (fetch failed)
    // and day-old items no longer outrank this hour's own events
    // purely on heat.
    if (x.stale) score -= 10;
    const ageH = x.at ? (Date.now() - x.at) / 3600e3 : 0;
    if (ageH > 6) score -= Math.min(12, (ageH - 6) * 0.8);
    let why = 'whyHot';
    if (profile.enabled) {
      const w = Number(profile.weights[topic]) || 0;
      score += w * 4; if (w > 0.5) why = 'whyLiked';
      const titleLc = title123.toLowerCase();
      for (const t of tagSet) {
        if (!t) continue;
        // Short latin tags match on word boundaries only: tag "ai"
        // used to boost any title containing the letters (e.g. an
        // "AI MV" music video, "said", "email").
        const hit = /^[a-z0-9 ]{1,3}$/.test(t)
          ? new RegExp('(^|[^a-z0-9])' + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)').test(titleLc)
          : titleLc.includes(t);
        if (hit) { score += 14; why = 'whyTag'; }
      }
      if (tagSet.has(topic)) { score += 10; why = 'whyTag'; }
    }
    if (prefs[topic] === 'less') score -= 18;
    const fetched119 = isFinite(Number(x.fetchedAt)) ? Math.min(Date.now(), Math.max(0, Number(x.fetchedAt))) : 0;
    return { id: extId123(clean(x.source, 32), x.url || ''), kind: 'trend', topic,
      title: title123, body: clean(x.body, 300), url: httpUrlOr(x.url), heat: heat119, cover: httpUrlOr(x.cover), lang: clean(x.lang, 24), /* loopnight18: cached payloads predate the filter */
      rank: rank119, tag: clean(x.tag, 8),
      source: clean(x.source, 32), sourceName: clean(x.sourceName, 60), fetchedAt: fetched119, stale: !!x.stale,
      at: Math.min(Math.max(0, Number(x.at) || fetched119 || 0), Date.now()), why, score }; /* loop123: future timestamps (clock skew) read as now, not tomorrow */
  });
  const blocked = new Set(Object.entries(prefs).filter(([, v]) => v === 'blocked').map(([k]) => k));
  return ext.filter((x) => !blocked.has(x.topic));
}

/* loopnight95: ONE feed computation feeds the list and the badge.
   The summary used to count every own event + every cached trend
   item (no dedupe, no 60-item slice, then a silent cap at 60), so
   the badge routinely promised more unread than the feed showed
   dots for — and the client's 99+ cap could never be reached. */
export function feedItems95(db, userId, lang, root, trendList) {
  const profile = getProfile(db, userId);
  const own = ownEvents(db, userId, lang, root, profile.read).map((x) => ({ ...x, source: 'own',
    // loopnight5: a task that just finished outranks trend heat;
    // yesterday's own events settle below fresh trends.
    /* loopnight106: external trends lead; only pending own items
       and fresh task results rise above them. */
    score: (x.pending ? 58 : (x.kind === 'usage' || x.kind === 'version') ? 34 : 42)
      + (x.unread ? 8 : 0) + (x.at && Date.now() - x.at < 3600e3 ? 15 : 0) }));
  const ext = scoreTrendItems(db, userId, trendList || []);
  const readAll = Number(profile.read.__all) || 0;
  /* loop123: dedupe keyed on url only, so the same story from two
     sources (different urls) stacked twice; and the server sliced
     60 while the client first page renders 40 — unread dots past
     40 were counted in the badge but never seen before read_all
     cleared them. Dedupe by url AND normalized title keeping the
     higher-scored copy; slice to the client's 40-card first page
     so badge count = dots the user can actually see. */
  const seenKey = new Set(); const seenTitle123 = new Set();
  const deduped = [...own, ...ext]
    .sort((a, b) => (b.score - a.score) || ((b.at || 0) - (a.at || 0)) || String(a.id).localeCompare(String(b.id)))
    .filter((x) => {
      const k = String(x.url || x.title || x.id).toLowerCase().replace(/\s+/g, '');
      const tk = String(x.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
      if (seenKey.has(k) || (tk.length >= 8 && seenTitle123.has(tk))) return false;
      seenKey.add(k); if (tk.length >= 8) seenTitle123.add(tk); return true;
    });
  const items = deduped
    .map((x) => ({ ...x, unread: x.unread != null ? x.unread : !(profile.read[x.id] || (x.at && x.at <= readAll)) }))
    .slice(0, 40);
  return { items, profile };
}
export async function buildFeed(db, userId, lang, root) {
  const [trend] = await Promise.all([trendItems(db)]);
  const { items, profile } = feedItems95(db, userId, lang, root, trend.items);
  return { items, sources: trend.status, profile: profileView123(profile), unread: items.filter((x) => x.unread).length, /* loop123 */
    generated: 'deterministic', note: 'fast-slot-summary-client-side' };
}

/* ---------------- ideas (static signal edition) ---------------- */
export function ideas(db, userId) {
  ensureFourTables(db);
  /* loop120: MCP rows used to fill all 6 slots in arbitrary row
     order, starving the goal/library ideas; duplicate names made
     duplicate cards; the raw name (unbounded, bidi controls) went
     straight into card + prefilled prompt; junk tools_json entries
     inflated the count; an enabled connection with zero usable
     tools produced no signal at all. Priority: broken first, then
     goal/library, then off, then healthy; MCP capped at 4. */
  const bad120 = [], off120 = [], ok120 = [], seen120 = new Set();
  const mcp = rows(db, 'SELECT name,enabled,tools_json,last_status FROM user_mcp_connections WHERE user_id=? ORDER BY created_at ASC, id ASC LIMIT 50', userId);
  for (const r of mcp) {
    const name120 = cleanDisplayName(String(r.name ?? ''), 80);
    if (!name120) continue;
    let tools = []; try { tools = JSON.parse(r.tools_json || '[]'); } catch { tools = []; }
    const n = Array.isArray(tools) ? tools.filter((x) => x && typeof x.name === 'string' && x.name).length : 0;
    const on120 = r.enabled === 1 || r.enabled === true;
    const kind120 = !on120 ? 'mcpOff' : (r.last_status === 'failed' || n === 0) ? 'mcpBad' : 'mcp';
    const key120 = `${kind120}:${name120.toLowerCase()}`;
    if (seen120.has(key120)) continue; seen120.add(key120);
    const card120 = { id: `idea:${kind120}:${clean(name120, 40)}`, kind: kind120, name: name120, tools: n,
      promptKey: { mcp: 'ideaMcpPrompt', mcpOff: 'ideaMcpOffPrompt', mcpBad: 'ideaMcpBadPrompt' }[kind120] };
    (kind120 === 'mcpBad' ? bad120 : kind120 === 'mcpOff' ? off120 : ok120).push(card120);
  }
  const out = [...bad120];
  const goals = listGoals(db, userId).filter((g) => !g.done);
  /* loop122: listGoals is most-recent-first, so goals[0] was the
     goal just touched — the one least needing a push. Offer the
     stalest active goal instead. */
  if (goals.length) out.push({ id: 'idea:goal', kind: 'goal', name: goals[goals.length - 1].title, tools: goals.length, promptKey: 'ideaGoalPrompt' });
  const arts = one(db, 'SELECT COUNT(*) n FROM p69_artifacts WHERE user_id=?', userId)?.n || 0;
  if (arts > 0) out.push({ id: 'idea:lib', kind: 'library', name: '', tools: arts, promptKey: 'ideaLibPrompt' });
  out.push(...off120, ...ok120);
  return out.slice(0, 6);
}

/* loopcont21: single library file, owner-checked. Content is the
   stored text; a data: URL (image/audio/video/pdf) decodes to its
   bytes, anything else ships as the exact stored text (html/svg
   stay text/plain — a library file must never run same-origin).
   25MB cap; the workspace writer already caps at 10MB. */
export function libraryFile21(db, userId, q = {}) {
  ensureFourTables(db);
  let name = '', content = null;
  if (q.src === 'artifact') {
    const r = one(db, 'SELECT title,content FROM p69_artifacts WHERE id=? AND user_id=?', clean(q.id, 200), userId);
    if (!r) return null;
    name = cleanDisplayName(String(r.title ?? ''), 160) || 'file'; content = String(r.content ?? '');
  } else if (q.src === 'workspace' && tableOk(db, 'ext_workspace_files')) {
    const r = one(db, 'SELECT path,content FROM ext_workspace_files WHERE subject IN (?,?) AND client_id=? AND path=?',
      `u:${userId}`, String(userId), String(q.client ?? '').slice(0, 200), String(q.path ?? '').slice(0, 512));
    if (!r) return null;
    name = String(r.path).split('/').pop() || 'file'; content = String(r.content ?? '');
  } else return null;
  if (content.length > 25 * 1024 * 1024) return { tooLarge: true };
  const m = /^data:(image\/(?:png|jpe?g|gif|webp|avif|bmp)|audio\/[a-z0-9.+-]+|video\/[a-z0-9.+-]+|application\/pdf);base64,([A-Za-z0-9+/=\s]+)$/i.exec(content.trim());
  if (m) return { name, ct: m[1].toLowerCase(), buf: Buffer.from(m[2].replace(/\s+/g, ''), 'base64') };
  const ext = (name.match(/\.([a-z0-9]{1,8})$/i) || [])[1]?.toLowerCase() || '';
  const ct = { txt: 'text/plain; charset=utf-8', md: 'text/markdown; charset=utf-8', json: 'application/json; charset=utf-8',
    csv: 'text/csv; charset=utf-8', log: 'text/plain; charset=utf-8' }[ext] || 'text/plain; charset=utf-8';
  return { name, ct, buf: Buffer.from(content, 'utf8') };
}
/* loopcont21: /img + /detail fetch arbitrary public URLs for any
   signed-in account and POST writes profile/goal rows — neither
   had any rate cap, so one account could burn upstream fetches
   and DB writes unbounded. Per-user minute buckets, in-memory. */
const fourRate21 = new Map();
function fourRateOk21(userId, kind, limit) {
  const key = `${kind}:${userId}`, t = now();
  const arr = (fourRate21.get(key) || []).filter((x) => t - x < 60000);
  if (arr.length >= limit) { fourRate21.set(key, arr); return false; }
  arr.push(t); fourRate21.set(key, arr);
  if (fourRate21.size > 5000) for (const [k, v] of fourRate21) if (!v.length || t - v[v.length - 1] >= 60000) fourRate21.delete(k);
  return true;
}

/* ---------------- HTTP handler (chat site, session + generic CSRF) ---------------- */
export async function handleFour(ctx) {
  const { db, user, path, req } = ctx;
  if (!user) return ctx.json(401, { error: 'sign_in_required' });
  /* loop71 P2: same []/duplicate query class as hosted — ?cat[]=
     / ?limit[]= became separate keys and library served the
     unfiltered first page (live 200). Refuse at the gate. */
  try {
    const seen71 = new Set();
    for (const k71 of new URL(req.url || '', 'http://x').searchParams.keys()) {
      if (k71.includes('[') || seen71.has(k71)) return ctx.json(400, { error: 'bad_args' });
      seen71.add(k71);
    }
  } catch { /* unparseable url: downstream routing 404s as before */ }
  ensureFourTables(db);
  const rest = path.slice(FOUR_PREFIX.length);
  const b = ctx.form || {};
  /* loop291: POST /retention/clean takes only cat and
     cutoff plus the injected _csrf riding as a transport
     field (the retention panel POSTs exactly
     {cat, cutoff} as JSON via apiJson, the cutoff being
     the previewed one, and no other client in the tree
     sends this face more; loop126 guarded a typo'd cat
     and loop152 a garbage cutoff, but not other stated
     fields here), yet any other stated field was
     swallowed and the clean really deleted behind
     {cleaned:{...}} -- JSON keep:false/"0"/0/null/
     ["yes"]/{}/true, a stated cancel=/dry_run=true/
     preview=true/confirm=false/delete=false/clean=false/
     silent=/notify=/mode=off, a body userId naming
     another account, a stated days=/retention=/
     compact= (prefs-sibling fields) or a garbage key
     beside a valid cat really deleted the due rows of
     that category (feed interest signals, cache read
     marks, expired temp rows, artifacts, logs, space
     version history), bracket keys keep[]=false /
     keep[x]="0" / userId[x]=... / _csrf[x]=... and form
     keep=0 / keep[]=0 did the same, a lone stated field
     (no cat at all) cleaned EVERY category, cat[]=
     cache / cat[x]=cache stated a category the handler
     never read and likewise cleaned every category, and
     a stated field beside an invalid cat or a garbage
     cutoff fell into the generic invalid_cat/
     invalid_cutoff verdict with no stated answer. A
     stated "keep / preview only / do not delete"
     really deleting is this face's worst shape. Refuse
     whole (400 badretentioncleanpage291 +
     errBadRetentionCleanPage291, nothing deleted, no
     POST rate attempt burned) after the sign-in and
     loop71 query gates and before the rate bucket,
     invalid_cat/invalid_cutoff checks and
     cleanRetention, so a signed-out request keeps its
     401 and leaks nothing; a clean request (JSON or
     form, cat/cutoff/_csrf only, cutoff null for the
     policy meaning, no cat for all categories) and the
     invalid_cat/invalid_cutoff verdicts are unchanged.
     The remaining agent/four faces (goals/feed),
     ai/chat and wallet points-buy/subscribe stay
     registered for later rounds. Non-object/malformed
     JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. */
  if (req.method === 'POST' && rest === '/retention/clean'
      && Object.keys(b).some((k291) => k291 !== 'cat'
          && k291 !== 'cutoff' && k291 !== '_csrf'))
    return ctx.json(400, { error: 'badretentioncleanpage291',
      message: pick('chat', ctx.lang).errBadRetentionCleanPage291 });
  /* loop292: POST /goals is an action face -- create
     {title,status,links,cid}, delete/restore/confirm {id},
     toggle {id,done}, update {id,title,status,links},
     model_status {id,status,by}, correct {id,status},
     auto {id,on}, plus the injected _csrf riding as a
     transport field (the goals panel POSTs exactly those
     shapes as JSON via api(); model_status has no client
     in the tree; loop67/152/153 guarded stated-field
     types, an omitted on and update's unknown keys, but
     not other stated fields on the remaining actions),
     yet any other stated field was swallowed and the
     action really executed behind a success -- JSON
     keep=false/"0"/0/null/["yes"]/{}/true, a stated
     cancel=/dry_run=true/preview=true/confirm=false/
     delete=false/silent=/notify=/mode=off, a body userId
     naming another account or a garbage key beside
     delete really deleted the goal, beside create really
     created one, beside toggle/auto/correct/confirm/
     restore/model_status really flipped/saved/restored
     it; cross-action fields were likewise swallowed
     (delete+title/done/on/status, create+id/done/on/by,
     toggle+title, auto+done, confirm+status, correct+by,
     model_status+done: the stated second intent never
     landed, the first executed); bracket keys
     keep[]=false / keep[x]="0" / userId[x]=... /
     _csrf[x]=... / action[]=delete beside a valid
     action and form keep=0 / keep[]=0 did the same; a
     lone stated field (keep=false, title=... with no
     action) or a stated field beside an unknown action
     fell into the generic goal_not_found/bad_action
     verdict with no stated answer; and a non-string
     action/id was String()-coerced by goalAction/clean,
     so action:["delete"] or id:["goal_..."] really
     deleted. A stated "keep / preview only / do not
     delete" really deleting is this face's worst shape.
     Refuse whole (400 badgoalpage292 + errBadGoalPage292,
     nothing written, no POST rate attempt burned) after
     the sign-in and loop71 query gates and before the
     rate bucket and goalAction, so a signed-out request
     keeps its 401 and leaks nothing; a clean request
     (JSON or form, per-action fields plus _csrf only)
     and the title_required/invalid-/goal_not_found/
     bad_action/no_pending/auto_update_off/goal_done/
     goal_limit verdicts are unchanged. The remaining
     agent/four face (feed), ai/chat and wallet
     points-buy/subscribe stay registered for later
     rounds. Non-object/malformed JSON bodies are folded
     to {} by readBody in server.js (outside this tree)
     and stay indistinguishable from empty. */
  if (req.method === 'POST' && rest === '/goals') {
    const goalFields292 = {
      create: ['action', 'title', 'status', 'links', 'cid', '_csrf'],
      delete: ['action', 'id', '_csrf'],
      restore: ['action', 'id', '_csrf'],
      toggle: ['action', 'id', 'done', '_csrf'],
      update: ['action', 'id', 'title', 'status', 'links', '_csrf'],
      model_status: ['action', 'id', 'status', 'by', '_csrf'],
      confirm: ['action', 'id', '_csrf'],
      correct: ['action', 'id', 'status', '_csrf'],
      auto: ['action', 'id', 'on', '_csrf'],
    };
    const goalAllow292 = (typeof b.action === 'string'
        && goalFields292[b.action]) || ['action', 'id', '_csrf'];
    if ((b.action !== undefined && typeof b.action !== 'string')
        || (b.id !== undefined && typeof b.id !== 'string')
        || Object.keys(b).some((k292) => !goalAllow292.includes(k292)))
      return ctx.json(400, { error: 'badgoalpage292',
        message: pick('chat', ctx.lang).errBadGoalPage292 });
  }
  /* loop293: POST /feed is an action face -- tags
     {tags}, enable {on}, clear {}, signal {topic,signal,
     itemId}, undo_pref {topic}, read_all {ids}, plus the
     injected _csrf riding as a transport field (no client
     in the tree POSTs this face more; loop68/119/152/153
     guarded stated-field types and an omitted on, but not
     other stated fields), yet any other stated field was
     swallowed and the action really executed behind a
     success -- JSON keep=false/"0"/0/null/["yes"]/{}/true,
     a stated cancel=/dry_run=true/preview=true/
     confirm=false/clear=false/silent=/notify=/mode=off,
     a body userId naming another account or a garbage key
     beside clear really wiped tags/weights/read/prefs,
     beside tags really overwrote them, beside enable
     really flipped the profile, beside signal really
     weighted/blocked the topic, beside undo_pref really
     dropped the pref, beside read_all really marked
     everything read; cross-action fields were likewise
     swallowed (clear+tags/on/topic/ids, tags+on/topic,
     enable+tags, signal+on/ids, undo_pref+signal,
     read_all+topic: the stated second intent never
     landed, the first executed); bracket keys
     keep[]=false / keep[x]="0" / userId[x]=... /
     _csrf[x]=... / action[]=clear beside a valid action
     and form keep=0 / keep[]=0 did the same; a lone
     stated field (keep=false, tags=... with no action)
     or a stated field beside an unknown action fell into
     the generic bad_action verdict with no stated
     answer; and a non-string action/signal was
     String()-coerced by profileAction, so
     action:["clear"] really wiped the profile and
     signal:["block"] really weighted the topic. A stated
     "keep / preview only / do not clear" really wiping
     the profile is this face's worst shape. Refuse whole
     (400 badfeedpage293 + errBadFeedPage293, nothing
     written, no POST rate attempt burned) after the
     sign-in and loop71 query gates and before the rate
     bucket and profileAction, so a signed-out request
     keeps its 401 and leaks nothing; a clean request
     (JSON or form, per-action fields plus _csrf only)
     and the bad_tags/bad_on/bad_signal/topic_required/
     bad_ids/bad_action verdicts are unchanged. ai/chat
     and wallet points-buy/subscribe stay registered for
     later rounds. Non-object/malformed JSON bodies are
     folded to {} by readBody in server.js (outside this
     tree) and stay indistinguishable from empty. */
  if (req.method === 'POST' && rest === '/feed') {
    const feedFields293 = {
      tags: ['action', 'tags', '_csrf'],
      enable: ['action', 'on', '_csrf'],
      clear: ['action', '_csrf'],
      signal: ['action', 'topic', 'signal', 'itemId', '_csrf'],
      undo_pref: ['action', 'topic', '_csrf'],
      read_all: ['action', 'ids', '_csrf'],
    };
    const feedAllow293 = (typeof b.action === 'string'
        && feedFields293[b.action]) || ['action', '_csrf'];
    if ((b.action !== undefined && typeof b.action !== 'string')
        || (b.signal !== undefined && typeof b.signal !== 'string')
        || Object.keys(b).some((k293) => !feedAllow293.includes(k293)))
      return ctx.json(400, { error: 'badfeedpage293',
        message: pick('chat', ctx.lang).errBadFeedPage293 });
  }
  try {
    if (req.method === 'POST' && !fourRateOk21(user.id, 'post', 180)) return ctx.json(429, { error: 'rate_limited' }); /* loopcont21 */
    if (req.method === 'GET' && rest === '/summary') {
      // loopnight5: the badge poll used to build the whole feed
      // (external trend fetch included) and the whole library just
      // to count. Count-only queries; unread = own unread events
      // plus trend items newer than the last read_all mark, from
      // cache when present (never force a fetch for a badge).
      /* loopnight95: badge = unread dots in the feed list itself
         (same dedupe/slice/ledgers), from cached trends only —
         a badge poll still never forces an external fetch. */
      let trendCache95 = [];
      try { trendCache95 = (await trendItems(db, { cacheOnly: true })).items || []; }
      catch { /* badge degrades to own events */ }
      const unread = feedItems95(db, user.id, ctx.lang, ctx.cfg.root, trendCache95)
        .items.filter((x) => x.unread).length;
      const libCount = (one(db, `SELECT COUNT(*) n FROM bw_spaces s JOIN bw_household_members m
          ON m.household_id=s.household_id AND m.user_id=? WHERE s.created_by=? OR s.team_open=1`, user.id, user.id)?.n || 0)
        + (one(db, 'SELECT COUNT(*) n FROM p69_artifacts WHERE user_id=?', user.id)?.n || 0)
        + (tableOk(db, 'ext_workspace_files') ? (one(db, 'SELECT COUNT(*) n FROM ext_workspace_files WHERE subject IN (?,?)', `u:${user.id}`, String(user.id))?.n || 0) : 0)
        + (tableOk(db, 'chat_shares') ? (one(db, 'SELECT COUNT(*) n FROM chat_shares WHERE user_id=? AND revoked_at=0 AND expires_at>?', user.id, now())?.n || 0) : 0)
        /* loop121: upload-traffic ledger is not a library file */
        + (() => { try { const v = JSON.parse(readFileSync(join(ctx.cfg.root || '.', 'public', 'app-version.json'), 'utf8')); return v && v.versionName ? 1 : 0; } catch { return 0; } })();
      return ctx.json(200, { unread, goals: one(db, 'SELECT COUNT(*) n FROM bw_goals WHERE user_id=? AND deleted_at IS NULL AND done=0', user.id)?.n || 0, /* loop122: badge counted through LIMIT 200 */
        library: libCount, ideas: ideas(db, user.id).length });
    }
    if (req.method === 'GET' && rest === '/goals') return ctx.json(200, { goals: listGoals(db, user.id) });
    if (req.method === 'POST' && rest === '/goals') { const r = goalAction(db, user.id, b); return ctx.json(r.status || 200, r); }
    if (req.method === 'GET' && rest === '/library') {
      /* loop67 P3: limit=abc/-1, offset=abc, cat=bogus silently
         served page 1 / everything (live-proven). Stated values
         must be valid (limit>200 still clamps, pageSize口径). */
      for (const k67 of ['limit', 'offset']) {
        if (ctx.query[k67] !== undefined
            && (!/^\d+$/.test(String(ctx.query[k67]))
                || (k67 === 'limit' && Number(ctx.query[k67]) < 1)))
          return ctx.json(400, { error: 'invalid_fields' });
      }
      if (ctx.query.cat !== undefined && ctx.query.cat !== ''
          && !LIB_CATS121.includes(String(ctx.query.cat)))
        return ctx.json(400, { error: 'invalid_cat' });
      /* loop121: counts/bytes/search judged on the full light set;
         q spans all cats (see libraryItems). loopcont32: merge
         hosted workspace + staged uploads (dynamic import avoids
         a static cycle with hosted.js); failure degrades to the
         previous set, never breaks the library. */
      let extra32 = [];
      try {
        const hosted32 = await import('./hosted.js');
        extra32 = await hosted32.hostedLibraryItems32(ctx);
      } catch { extra32 = []; }
      const lib121 = libraryItems(db, user.id, ctx.cfg.root, ctx.cfg,
        { cat: clean(ctx.query.cat, 16), q: ctx.query.q, extra: extra32,
          limit: ctx.query.limit, offset: ctx.query.offset }); /* loopcont35 */
      return ctx.json(200, lib121);
    }
    if (req.method === 'GET' && rest === '/feed') return ctx.json(200, await buildFeed(db, user.id, ctx.lang, ctx.cfg.root));
    if (req.method === 'POST' && rest === '/feed') { const r = profileAction(db, user.id, b, { lang: ctx.lang, root: ctx.cfg.root }); /* loopcont13 */ return ctx.json(r.status || 200, r); }
    if (req.method === 'GET' && rest === '/file') { /* loopcont21 */
      const f21 = libraryFile21(db, user.id, ctx.query || {});
      if (!f21) return ctx.json(404, { error: 'not_found' });
      if (f21.tooLarge) return ctx.json(413, { error: 'too_large' });
      const fn21 = f21.name.replace(/[\r\n"]/g, '_');
      ctx.res.writeHead(200, { 'content-type': f21.ct, 'content-length': f21.buf.length,
        'content-disposition': `${ctx.query.dl ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(fn21)}`,
        'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox" });
      ctx.res.end(f21.buf);
      return true;
    }
    if (req.method === 'GET' && rest === '/img') {
      if (!fourRateOk21(user.id, 'fetch', 120)) return ctx.json(429, { error: 'rate_limited' }); /* loopcont21 */
      const raw = clean(ctx.query.u, 2048);
      const img = raw ? await fetchCoverImage(raw) : null;
      if (!img) return ctx.json(404, { error: 'cover_unavailable' });
      ctx.res.writeHead(200, { 'content-type': img.ct, 'content-length': img.buf.length,
        'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'none'; sandbox" });
      ctx.res.end(img.buf);
      return true;
    }
    if (req.method === 'GET' && rest === '/detail') {
      if (!fourRateOk21(user.id, 'fetch', 120)) return ctx.json(429, { error: 'rate_limited' }); /* loopcont21 */
      const raw = clean(ctx.query.u, 2048);
      if (!raw) return ctx.json(400, { error: 'url_required' });
      return ctx.json(200, await feedDetail(raw));
    }
    if (req.method === 'GET' && rest === '/ideas') return ctx.json(200, { ideas: ideas(db, user.id), mode: 'static-signal' });
    // loopnight4: user-choiceable prefs (compact + retention) and
    // the retention occupancy/preview/clean surface. Preview and
    // clean judge by the same policy object, so what the user saw
    // is exactly what a clean (or the hourly sweep) removes.
    if (req.method === 'GET' && rest === '/prefs') return ctx.json(200, { prefs: getUserPrefs(db, user.id) });
    if (req.method === 'POST' && rest === '/prefs') {
      /* loop67 P3: pct:"30"/on:"false"/retention 999/"30"/unknown
         keys all answered 200 with the OLD prefs (live-proven) —
         the caller believed the save landed. Stated fields must
         be valid; omitted fields stay partial. */
      const plain67 = (v) => v && typeof v === 'object' && !Array.isArray(v);
      if (Object.keys(b).some((k) => !['compact', 'retention'].includes(k)))
        return ctx.json(400, { error: 'invalid_prefs' });
      if (b.compact !== undefined) {
        if (!plain67(b.compact)
            || Object.keys(b.compact).some((k) => !['on', 'pct'].includes(k))
            || (b.compact.on !== undefined && typeof b.compact.on !== 'boolean')
            || (b.compact.pct !== undefined
                && (typeof b.compact.pct !== 'number' || !Number.isFinite(b.compact.pct)
                    || b.compact.pct < 50 || b.compact.pct > 95))) /* loop153: out-of-range pct was clamped silently (slider is 50-95) */
          return ctx.json(400, { error: 'invalid_prefs' });
      }
      if (b.retention !== undefined) {
        if (!plain67(b.retention)
            || Object.entries(b.retention).some(([k, v]) =>
                 !RETENTION_CATS.includes(k) || !RETENTION_DAYS.includes(v)))
          return ctx.json(400, { error: 'invalid_prefs' });
      }
      /* loop152: {} / {compact:{}} / {retention:{}} answered 200
         with the old prefs — a save that saved nothing read as
         landed. At least one stated field must be present. */
      if (!Object.keys(b.compact || {}).length && !Object.keys(b.retention || {}).length)
        return ctx.json(400, { error: 'invalid_prefs' });
      return ctx.json(200, { prefs: saveUserPrefs(db, user.id, b) });
    }
    if (req.method === 'GET' && rest === '/retention') {
      const prefs = getUserPrefs(db, user.id);
      return ctx.json(200, { prefs, cats: retentionView(db, user.id, prefs) });
    }
    if (req.method === 'POST' && rest === '/retention/clean') {
      const cat126 = clean(b.cat, 16);
      if (cat126 && !RETENTION_CATS.includes(cat126)) return ctx.json(400, { error: 'invalid_cat' }); /* loop126: typo must not clean all */
      /* loop152: a stated garbage cutoff ("abc"/0/-1/{}) fell back
         to the policy cutoff and cleaned MORE than the preview the
         caller named. Stated cutoff must be a positive timestamp;
         null/omitted keeps the policy meaning. */
      if (b.cutoff !== undefined && b.cutoff !== null
          && (typeof b.cutoff !== 'number' || !Number.isFinite(b.cutoff) || b.cutoff <= 0))
        return ctx.json(400, { error: 'invalid_cutoff' });
      const prefs = getUserPrefs(db, user.id);
      const cleaned = cleanRetention(db, user.id, prefs, cat126 || null, Date.now(), Number(b.cutoff) > 0 ? Number(b.cutoff) : null);
      return ctx.json(200, { cleaned, prefs, cats: retentionView(db, user.id, prefs) });
    }
    return ctx.json(404, { error: 'not_found' });
  } catch (e) { return ctx.json(500, { error: 'four_failed', detail: clean(e && e.message, 120) }); }
}
