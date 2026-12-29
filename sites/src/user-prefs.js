// User-choiceable preferences + retention (loopnight4, Liam
// 2026-12-19: "whatever can be user-chosen, let users choose, with
// sensible defaults"). One account-scoped prefs row carries:
//   compact   — context auto-compression switch + trigger percent
//   retention — per-category days (7/30/90, 0 = keep forever)
// Important data (artifacts, space version backups) defaults to
// forever and is only ever auto-cleaned when the user explicitly
// picked a finite period. Cleanup always previews first in the UI;
// the hourly sweep applies the same policy the preview showed.
// Platform retention stays platform-owned and is NOT user-settable
// here (report evidence 90d HQ, pool usage hourly 8d/daily 90d,
// kb-telemetry + waffo-capture 7d) — the settings copy says so.

import { cleanDisplayName } from './name-clean.js'; /* loopnight28 */
import { ensurePrefsTable } from './schema-registry.js'; /* decouple D7: DDL in schema-registry */
export { ensurePrefsTable };

export const RETENTION_CATS = ['cache', 'feed', 'temp', 'artifacts', 'logs', 'backups'];
export const RETENTION_DAYS = [7, 30, 90, 0]; // 0 = forever
export const PREF_DEFAULTS = {
  compact: { on: true, pct: 80 },
  retention: { cache: 30, feed: 30, temp: 7, artifacts: 0, logs: 90, backups: 0 },
};


export function normalizePrefs(raw) {
  const out = JSON.parse(JSON.stringify(PREF_DEFAULTS));
  if (!raw || typeof raw !== 'object') return out;
  const c = raw.compact;
  if (c && typeof c === 'object') {
    if (typeof c.on === 'boolean') out.compact.on = c.on;
    /* loop126: pct:true read as Number(true)=1 and clamped to 50 —
       a boolean is not a percent; only a real number counts. */
    if (typeof c.pct === 'number' && Number.isFinite(c.pct)) out.compact.pct = Math.min(95, Math.max(50, Math.round(c.pct)));
  }
  const r = raw.retention;
  if (r && typeof r === 'object') {
    for (const cat of RETENTION_CATS) {
      if (typeof r[cat] === 'number' && RETENTION_DAYS.includes(r[cat])) out.retention[cat] = r[cat]; /* loop126: "30"/true are not a chosen period */
    }
  }
  return out;
}

export function getUserPrefs(db, userId) {
  ensurePrefsTable(db);
  try {
    const row = db.prepare('SELECT prefs_json FROM bw_user_prefs WHERE user_id=?').get(userId);
    if (row) return normalizePrefs(JSON.parse(row.prefs_json || '{}'));
  } catch { /* unreadable prefs read as defaults, never crash a page */ }
  return normalizePrefs(null);
}

export function saveUserPrefs(db, userId, patch) {
  ensurePrefsTable(db);
  const cur = getUserPrefs(db, userId);
  const plain = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {}); /* loopnight28 */
  const next = normalizePrefs({
    compact: { ...cur.compact, ...plain(patch && patch.compact) },
    retention: { ...cur.retention, ...plain(patch && patch.retention) },
  });
  db.prepare(`INSERT INTO bw_user_prefs (user_id,prefs_json,updated_at) VALUES (?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET prefs_json=excluded.prefs_json,updated_at=excluded.updated_at`)
    .run(userId, JSON.stringify(next), Date.now());
  return next;
}

/* ---------------- retention: occupancy / preview / clean ----------------
   Category -> the real per-user rows it governs:
     cache     feed read marks (bw_feed_profile.read_json entries)
     feed      interest signals (bw_feed_prefs less/blocked rows)
     temp      expired share snapshots + expired download links +
               expired ext actions (already dead rows, row cleanup)
     artifacts p69_artifacts (default forever)
     logs      slot_usage_daily dispatch counts (default 90d,
               aligned with pool daily usage retention)
     backups   bw_space_versions history (default forever; the
               newest version of each space is never deleted)   */

const DAY = 86400000;
function tableOk(db, name) {
  try { return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name); } catch { return false; }
}
function rows(db, sql, ...a) { try { return db.prepare(sql).all(...a); } catch { return []; } }
function one(db, sql, ...a) { try { return db.prepare(sql).get(...a); } catch { return null; } }
const bytesOf = (s) => Buffer.byteLength(String(s || ''));

function candidates(db, userId, cat, now = Date.now()) { /* loop127: one clock per decision */
  const out = [];
  if (cat === 'cache') {
    const r = one(db, 'SELECT read_json FROM bw_feed_profile WHERE user_id=?', userId);
    let read = {};
    try { read = JSON.parse((r && r.read_json) || '{}') || {}; } catch { read = {}; }
    if (!read || typeof read !== 'object' || Array.isArray(read)) read = {}; /* loopnight28 */
    for (const [k, at] of Object.entries(read)) {
      if (k === '__all') continue;
      out.push({ id: k, title: k, at: Number(at) || 0, bytes: bytesOf(k) + 16 });
    }
  } else if (cat === 'feed') {
    for (const r of rows(db, 'SELECT topic,state,updated_at FROM bw_feed_prefs WHERE user_id=?', userId)) {
      out.push({ id: r.topic, title: `${r.topic} · ${r.state}`, at: r.updated_at || 0, bytes: bytesOf(r.topic) + 32 });
    }
  } else if (cat === 'temp') {
    for (const r of rows(db, 'SELECT id,title,length(CAST(payload AS BLOB)) AS n,expires_at,revoked_at FROM chat_shares WHERE user_id=? AND (revoked_at<>0 OR expires_at<=?)', userId, now)) {
      /* loopnight28: retention clock starts when the share died
         (revoke), not its would-have-been expiry; byte count in SQL
         instead of loading every payload into memory. */
      out.push({ id: `share:${r.id}`, title: r.title || 'share', at: r.revoked_at || r.expires_at || 1, bytes: r.n || 0 }); /* loop126: already-dead row, unknown death time = due, not immortal */
    }
    if (tableOk(db, 'download_links')) {
      for (const r of rows(db, 'SELECT jti,path,expires_at,length(CAST(path AS BLOB)) AS n FROM download_links WHERE uid=? AND expires_at<=?', String(userId), now)) {
        out.push({ id: `dl:${r.jti}`, title: r.path || 'download', at: r.expires_at || 1, bytes: (r.n || 0) + 64 }); /* loopnight28/126 */
      }
    }
    if (tableOk(db, 'bw_ext_app_actions')) {
      for (const r of rows(db, "SELECT id,target,expires_at,length(CAST(target AS BLOB)) AS n FROM bw_ext_app_actions WHERE user_id=? AND status='expired'", userId)) {
        out.push({ id: `ext:${r.id}`, title: r.target || 'action', at: r.expires_at || 1, bytes: (r.n || 0) + 64 }); /* loopnight28/126 */
      }
    }
  } else if (cat === 'artifacts') {
    if (tableOk(db, 'p69_artifacts')) {
      for (const r of rows(db, 'SELECT id,title,updated_at,length(CAST(content AS BLOB))+length(CAST(title AS BLOB)) AS n FROM p69_artifacts WHERE user_id=?', userId)) {
        out.push({ id: r.id, title: r.title || '', at: r.updated_at || 0, bytes: r.n || 0 }); /* loopnight28: no full-content load */
      }
    }
  } else if (cat === 'logs') {
    if (tableOk(db, 'slot_usage_daily')) {
      for (const r of rows(db, 'SELECT day,slot,source,dispatches FROM slot_usage_daily WHERE user_id=?', userId)) {
        const at = Date.parse(`${r.day}T00:00:00Z`) || 0;
        out.push({ id: `${r.day}|${r.slot}|${r.source}`, day: r.day, slot: r.slot, source: r.source, title: `${r.day} · ${r.slot} ×${r.dispatches}`, at, bytes: 48 }); /* loopnight28: structured delete key */
      }
    }
  } else if (cat === 'backups') {
    if (tableOk(db, 'bw_space_versions')) {
      const all = rows(db, 'SELECT id,space_id,title,created_at,length(CAST(html AS BLOB)) AS n FROM bw_space_versions WHERE created_by=? ORDER BY created_at ASC, rowid ASC', userId); /* loopnight28: same-ms newest tie + no html load */
      const newest = new Map();
      for (const r of all) newest.set(r.space_id, r.id);
      for (const r of all) {
        /* loop126: the newest version of each space was excluded
           from candidates entirely, so occupancy under-reported
           count and bytes. It counts; it is just never due. */
        out.push({ id: r.id, title: r.title || '', at: r.created_at || 0, bytes: r.n || 0, protected: newest.get(r.space_id) === r.id });
      }
    }
  }
  out.sort((a, b) => a.at - b.at);
  /* loopnight32: unbounded candidate lists (every artifact/version
     row) loaded on each retention view/sweep. Oldest-first cap —
     cleaning drains 5000 per pass and the next sweep continues.
     loop126: the cap silently presented 5000 as the exact total;
     carry the real totals + a truncated flag on the array. */
  /* loop127: the oldest-first page was poisoned by never-due rows —
     5000 protected newest versions (or at=0 unknown-time rows) sorted
     first and hid every due row behind the cap forever (preview
     dueCount 0, clean 0, sweep never progresses). The page carries
     due-eligible rows only; totals still count everything. */
  const eligible = out.filter((x) => !x.protected && x.at > 0);
  const capped = eligible.slice(0, 5000);
  capped.totalCount = out.length;
  capped.totalBytes = out.reduce((s, x) => s + x.bytes, 0);
  capped.truncated = eligible.length > capped.length;
  return capped;
}

export function retentionView(db, userId, prefs, now = Date.now()) {
  const pol = normalizePrefs(prefs); /* loop127: malformed shape = defaults, never a throw */
  const cats = {};
  for (const cat of RETENTION_CATS) {
    const days = pol.retention[cat];
    const all = candidates(db, userId, cat, now);
    const cutoff = days > 0 ? now - days * DAY : null;
    const due = days > 0 ? all.filter((x) => !x.protected && x.at > 0 && x.at < cutoff) : [];
    cats[cat] = {
      days,
      count: all.totalCount,
      bytes: all.totalBytes,
      truncated: !!all.truncated,
      /* loop126: preview and clean must judge the same instant —
         the client hands this cutoff back to clean. */
      cutoff,
      dueCount: due.length,
      /* loop126: a full oldest-first page that is entirely due
         means more may be due beyond the cap; say so, not exact. */
      dueTruncated: !!all.truncated && due.length > 0 && all.every((x) => x.protected || (x.at > 0 && x.at < cutoff)),
      dueBytes: due.reduce((s, x) => s + x.bytes, 0),
      preview: due.slice(0, 30).map((x) => ({ title: cleanDisplayName(String(x.title), 80), at: x.at, bytes: x.bytes })), /* loopnight28 */
    };
  }
  return cats;
}

export function cleanRetention(db, userId, prefs, cat, now = Date.now(), cutoff = null) {
  /* loop126: a typo'd category used to fall through to cleaning
     EVERY category. null (the sweep) means all; an unknown string
     means nothing. */
  if (cat != null && !RETENTION_CATS.includes(cat)) return {};
  const pol = normalizePrefs(prefs); /* loop127: string days are not a deletion policy */
  const cats = cat ? [cat] : RETENTION_CATS;
  const result = {};
  for (const c of cats) {
    const days = pol.retention[c];
    if (!(days > 0)) { result[c] = 0; continue; }
    /* loop126: honour the preview cutoff (clamped to the live
       policy) so clean removes what was previewed, not whatever
       crossed the line — or was shortened elsewhere — since. */
    const limit = Math.min(now - days * DAY, Number.isFinite(cutoff) && cutoff > 0 ? cutoff : Infinity);
    const due = candidates(db, userId, c, now).filter((x) => !x.protected && x.at > 0 && x.at < limit);
    let n = 0;
    try {
      if (c === 'cache') {
        const r = one(db, 'SELECT read_json FROM bw_feed_profile WHERE user_id=?', userId);
        let read = {};
        try { read = JSON.parse((r && r.read_json) || '{}') || {}; } catch { read = {}; }
        if (!read || typeof read !== 'object' || Array.isArray(read)) read = {}; /* loopnight28 */
        for (const x of due) if (Object.prototype.hasOwnProperty.call(read, x.id) && delete read[x.id]) n++; /* loop127: delete absent = true, overcounted */
        if (n) db.prepare('UPDATE bw_feed_profile SET read_json=? WHERE user_id=?').run(JSON.stringify(read), userId);
      } else if (c === 'feed') {
        const stmt = db.prepare('DELETE FROM bw_feed_prefs WHERE user_id=? AND topic=?');
        for (const x of due) n += stmt.run(userId, x.id).changes;
      } else if (c === 'temp') {
        for (const x of due) {
          if (x.id.startsWith('share:')) n += db.prepare('DELETE FROM chat_shares WHERE id=? AND user_id=?').run(x.id.slice(6), userId).changes;
          else if (x.id.startsWith('dl:')) n += db.prepare('DELETE FROM download_links WHERE jti=? AND uid=?').run(x.id.slice(3), String(userId)).changes;
          else if (x.id.startsWith('ext:')) n += db.prepare("DELETE FROM bw_ext_app_actions WHERE id=? AND user_id=? AND status='expired'").run(x.id.slice(4), userId).changes;
        }
      } else if (c === 'artifacts') {
        const stmt = db.prepare('DELETE FROM p69_artifacts WHERE id=? AND user_id=?');
        for (const x of due) n += stmt.run(x.id, userId).changes;
      } else if (c === 'logs') {
        const stmt = db.prepare('DELETE FROM slot_usage_daily WHERE user_id=? AND day=? AND slot=? AND source=?');
        for (const x of due) { n += stmt.run(userId, x.day, x.slot, x.source || '').changes; } /* loopnight28: '|' in slot/source broke the split key */
      } else if (c === 'backups') {
        const stmt = db.prepare('DELETE FROM bw_space_versions WHERE id=? AND created_by=?');
        for (const x of due) n += stmt.run(x.id, userId).changes;
      }
    } catch { /* one category failing never blocks the rest */ }
    result[c] = n;
  }
  return result;
}

/* loopnight23: the sweep read the same first 5000 prefs rows every
   hour (no ORDER BY, no cursor) — account 5001+ never had its
   retention policy applied. Rotate by user_id across sweeps: each
   run resumes after the last user it covered and wraps at the end,
   so every saved policy is reached within ceil(N/5000) hours. */
let retentionCursor = -1;
let retentionDefaultCursor = -1; /* loop127 */
export function applyRetentionSweep(db, now = Date.now(), limit = 5000) {
  limit = Math.min(5000, Math.max(1, Math.floor(Number(limit)) || 5000)); /* loopnight28: limit 0 crashed on batch[-1] */
  ensurePrefsTable(db);
  let users = 0;
  const batch = rows(db, 'SELECT user_id FROM bw_user_prefs WHERE user_id > ? ORDER BY user_id LIMIT ?', retentionCursor, limit);
  retentionCursor = batch.length >= limit ? batch[batch.length - 1].user_id : -1;
  for (const r of batch) {
    try {
      /* loop127: re-read at clean time — the batch snapshot overrode a
         mid-sweep switch to forever for users later in the batch. */
      cleanRetention(db, r.user_id, getUserPrefs(db, r.user_id), null, now);
      users++;
    } catch { /* keep sweeping */ }
  }
  /* loop127: finite defaults (cache/feed/temp/logs) are policy too —
     preview showed them due, but users who never saved prefs had no
     row and the sweep never reached them. Rotate over owners of the
     finite-default categories who have no prefs row; artifacts and
     backups default to forever and need no visit. */
  try {
    const src = [];
    if (tableOk(db, 'bw_feed_profile')) src.push('SELECT user_id FROM bw_feed_profile');
    if (tableOk(db, 'bw_feed_prefs')) src.push('SELECT user_id FROM bw_feed_prefs');
    if (tableOk(db, 'chat_shares')) src.push('SELECT user_id FROM chat_shares');
    if (tableOk(db, 'bw_ext_app_actions')) src.push('SELECT user_id FROM bw_ext_app_actions');
    if (tableOk(db, 'slot_usage_daily')) src.push('SELECT user_id FROM slot_usage_daily');
    if (tableOk(db, 'download_links')) src.push("SELECT CAST(uid AS INTEGER) AS user_id FROM download_links WHERE uid <> '' AND uid NOT GLOB '*[^0-9]*'");
    if (src.length) {
      const owners = rows(db, `SELECT DISTINCT user_id FROM (${src.join(' UNION ')})
        WHERE user_id > ? AND user_id NOT IN (SELECT user_id FROM bw_user_prefs)
        ORDER BY user_id LIMIT ?`, retentionDefaultCursor, limit);
      retentionDefaultCursor = owners.length >= limit ? owners[owners.length - 1].user_id : -1;
      for (const r of owners) {
        try { cleanRetention(db, r.user_id, normalizePrefs(null), null, now); users++; } catch { /* keep sweeping */ }
      }
    }
  } catch { /* default-policy pass is best-effort */ }
  try {
    if (tableOk(db, 'bw_feed_cache')) {
      db.prepare('DELETE FROM bw_feed_cache WHERE fetched_at>0 AND fetched_at<?').run(now - 7 * DAY);
    }
  } catch { /* shared cache prune is best-effort */ }
  return users;
}
