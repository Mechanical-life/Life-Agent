// Per-household workspace + spaces hosting + team invites (2026-12-13,
// Liam approved). A household is one account's independent workspace:
// projects/team/artifacts/devices integrate through their existing APIs,
// and hosted mini apps/pages ("spaces") live here with private-by-default
// data isolation. Small products are never public: only the household
// owner / product creator, or household team members after the owner
// explicitly opens that product to the team. Invites never auto-join:
// invitee accepts; non-admin members only propose, an admin approves
// before any invitation is sent, then the invitee still consents.
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { cleanDisplayName } from './name-clean.js';
import { ensureSpacesDdlTables } from './schema-registry.js'; /* decouple-d11 */
import { pick, LANGS } from './i18n.js'; /* loop58 notification localization */
import { sanitizeSummary } from './run-failure.js'; /* loop61 summary localization */

const id = (p) => `${p}_${randomBytes(9).toString('base64url')}`;
const clean = (v, max) => { /* loop118: slice split surrogate pairs (stored U+FFFD) */
  if (typeof v !== 'string') return '';
  let s = v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const c = s.charCodeAt(s.length - 1);
  if (c >= 0xd800 && c <= 0xdbff) s = s.slice(0, -1);
  return s;
};
export const SPACE_QUOTAS = {
  spacesPerHousehold: 20, htmlBytes: 512 * 1024, versionsKept: 10,
  dataKeysPerSpace: 200, dataValueBytes: 64 * 1024, dataBytesPerHousehold: 5 * 1024 * 1024,
  membersPerHousehold: 20, inviteDays: 7,
};
export const HOUSEHOLD_ROLES = ['owner', 'admin', 'editor', 'viewer'];
const rank = (r) => ({ viewer: 1, editor: 2, member: 2, admin: 3, owner: 4 }[r] || 0);

export function ensureSpacesTables(db) {
  ensureSpacesDdlTables(db); /* decouple-d11: DDL in schema-registry leaf */
  // Privacy migration (2026-12-13): public publishing is removed. Lock
  // every legacy published product, close team access, and rotate its
  // data token so copied pages/links lose data access immediately.
  const legacy = db.prepare('SELECT id,household_id,data_token_hash FROM bw_spaces WHERE published != 0 OR public_data != 0').all();
  for (const sp of legacy) {
    db.prepare('UPDATE bw_spaces SET published=0, public_data=0, team_open=0, data_token_hash=?, updated_at=? WHERE id=?')
      .run(String(tokenVersion(sp) + 1), Date.now(), sp.id);
    audit(db, 'household', sp.household_id, 0, 'space_public_locked', sp.id);
  }
}
function audit(db, scope, scopeId, actor, action, detail = '') {
  try {
    db.prepare('INSERT INTO bw_workspace_audit (scope,scope_id,actor_user_id,action,detail,created_at) VALUES (?,?,?,?,?,?)')
      .run(scope, scopeId || '', actor || 0, action, String(detail).slice(0, 300), Date.now());
  } catch { /* audit never breaks the op */ }
}
/* loop58: render-time localization. Rows store kind + the text as
   written at send time (often English, or the sender-side tg_prefs
   language for task notices); the reader's UI language wins at read
   time for every known kind. Unknown kinds / user-authored text
   (reminders) pass through untouched. */
export function localizeNotification58(n, lang) {
  const L = LANGS.includes(lang) ? lang : 'en';
  const title = String(n.title ?? ''), body = String(n.body ?? '');
  const kind = String(n.kind || '');
  if (kind === 'task_done' || kind === 'task_failed') {
    const key = kind === 'task_done' ? 'notifDone' : 'notifFailed';
    let summary = title;
    for (const lg of LANGS) {
      const tpl = pick('miniapp', lg)?.bot?.[key] || '';
      const pre = tpl.split('{summary}')[0];
      if (pre && title.startsWith(pre)) { summary = title.slice(pre.length); break; }
    }
    const tpl = pick('miniapp', L)?.bot?.[key] || title;
    /* loop61 exp P2: the summary inside the localized title stayed
       raw English (Run failed (overloaded)… / Image generation is
       not configured…). Same sanitize face as session titles. */
    summary = sanitizeSummary(summary, pick('chat', L));
    return { title: tpl.replace('{summary}', () => summary),
             body: body ? sanitizeSummary(body, pick('chat', L)) : body };
  }
  const d = pick('chat', L);
  const role = (body.match(/join as ([A-Za-z]+)/) || body.match(/inviting a teammate as ([A-Za-z]+)/) || [])[1] || '';
  const role118 = ['owner', 'admin', 'editor', 'viewer', 'member'].includes(role) ? role : 'member'; /* loop118: unbounded role text rode into the localized body */
  const fill = (t) => String(t || '').replace('{role}', () => role118);
  const MAP = {
    invite: ['ntfInviteT58', 'ntfInviteB58'],
    invite_proposal: ['ntfProposalT58', 'ntfProposalB58'],
    invite_proposal_approved: ['ntfInviteAcceptedT58', 'ntfInviteAcceptedB58'],
    invite_proposal_rejected: ['ntfInviteDeclinedT58', 'ntfInviteDeclinedB58'],
    invite_accepted: ['ntfInviteAcceptedT58', 'ntfInviteAcceptedB58'],
    invite_declined: ['ntfInviteDeclinedT58', 'ntfInviteDeclinedB58'],
    invite_revoked: ['ntfInviteRevokedT58', 'ntfInviteRevokedB58'],
    group_invite: ['ntfGroupInviteT58', 'ntfGroupInviteB58'],
    group_invite_accepted: ['ntfInviteAcceptedT58', 'ntfInviteAcceptedB58'],
    group_invite_declined: ['ntfInviteDeclinedT58', 'ntfInviteDeclinedB58'],
    group_invite_revoked: ['ntfInviteRevokedT58', 'ntfInviteRevokedB58'],
    forum_mention: ['ntfMentionT58', 'ntfMentionB58'],
    dm_invite: ['ntfDmInviteT58', 'ntfDmInviteB58'],
  };
  const m = MAP[kind];
  if (m && d[m[0]]) return { title: d[m[0]], body: fill(d[m[1]]) };
  return { title, body };
}

export function notify(db, userId, kind, title, body = '', refId = '') {
  /* loop118: no shape gate — uid 0/-5/1.5/'1e3'(->1000 phantom)/
     Infinity/1e18 (poisons later reads with RangeError), kind
     5000 chars/123/'', ref 5000 chars and blank titles all landed
     rows + device mirrors; object kind/ref threw into callers.
     A malformed notice is dropped (''), never thrown, never stored. */
  if (!Number.isSafeInteger(userId) || userId <= 0) return '';
  if (typeof kind !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(kind)) return '';
  const title118 = clean(title, 160), body118 = clean(body, 400);
  const ref118 = typeof refId === 'string' ? refId.slice(0, 256) : '';
  if (!title118) return '';
  ensureSpacesTables(db);
  /* loop58 dedupe: an identical UNREAD notice (same user/kind/ref/
     title) refreshes its timestamp instead of stacking another row —
     repeated task/invite notices piled up 100+ unread duplicates.
     A read row never suppresses a genuinely new notice. */
  /* loop58b: task notices dedupe by kind+title across sessions —
     the same summary from 30 different sessions is one unread fact,
     not 30 (prod verify: 90 unread, mostly identical task titles).
     The newest ref wins so the row still opens the latest session. */
  const taskKind58 = kind === 'task_done' || kind === 'task_failed';
  const dup58 = taskKind58
    ? db.prepare(`SELECT id,body FROM bw_notifications
        WHERE user_id=? AND kind=? AND title=? AND read_at IS NULL
        ORDER BY created_at DESC LIMIT 1`).get(userId, kind, title118)
    : db.prepare(`SELECT id,body FROM bw_notifications
        WHERE user_id=? AND kind=? AND ref_id=? AND title=? AND read_at IS NULL
        ORDER BY created_at DESC LIMIT 1`).get(userId, kind, ref118, title118);
  /* loop118: the device mirror bypassed createDispatch's 100-pending
     cap — 150 reminder mirrors pushed a pending approval out of the
     100-row dispatch list entirely. Centre row always lands; the
     mirror respects the same cap. */
  const mirror118 = (ntfId) => {
    try {
      const pending118 = db.prepare("SELECT COUNT(*) AS n FROM p69_dispatch WHERE user_id=? AND status IN ('pending','approved')").get(userId).n;
      if (pending118 >= 100) return;
      db.prepare(`INSERT INTO p69_dispatch (id,user_id,device_id,kind,title,payload_json,status,created_at,updated_at)
        VALUES (?,?,?,'notify',?,?,'pending',?,?)`)
        .run(id('dsp'), userId, '', title118, JSON.stringify({ text: body118, ntfKind: kind, ntfId }), Date.now(), Date.now());
    } catch { /* p69 tables may not exist yet in unit contexts */ }
  };
  if (dup58) {
    db.prepare('UPDATE bw_notifications SET created_at=?, body=?, ref_id=? WHERE id=?')
      .run(Date.now(), body118, ref118, dup58.id);
    /* loop118: a dedupe refresh with a CHANGED body (invite resend:
       editor->admin / Reminder:) updated the centre but the device
       mirror kept the stale text and never re-surfaced. Refresh the
       pending mirror in place; if it was already consumed, mirror
       again. Same-body repeats (task summaries) stay silent. */
    if (body118 !== (dup58.body || '')) {
      let updated118 = 0;
      try {
        updated118 = db.prepare(`UPDATE p69_dispatch SET title=?, payload_json=?, updated_at=?
          WHERE user_id=? AND kind='notify' AND status='pending' AND instr(payload_json, ?) > 0`)
          .run(title118, JSON.stringify({ text: body118, ntfKind: kind, ntfId: dup58.id }),
            Date.now(), userId, `"ntfId":"${dup58.id}"`).changes;
      } catch { /* p69 tables may not exist yet */ }
      if (!updated118) mirror118(dup58.id);
    }
    return dup58.id;
  }
  const nid = id('ntf');
  db.prepare('INSERT INTO bw_notifications (id,user_id,kind,title,body,ref_id,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(nid, userId, kind, title118, body118, ref118, Date.now());
  // Existing device channel: a dispatch row surfaces in the invitee's
  // device panel (and notification permission flow) without new plumbing.
  mirror118(nid); /* loop71: keep kind for read-time localisation */
  return nid;
}

/* ---------- household ---------- */
export function ensureHousehold(db, userId, displayName = '') {
  ensureSpacesTables(db);
  let row = db.prepare('SELECT * FROM bw_households WHERE owner_user_id = ?').get(userId);
  if (!row) {
    const hid = id('hh'); const now = Date.now();
    db.prepare('INSERT INTO bw_households (id,owner_user_id,name,created_at,updated_at) VALUES (?,?,?,?,?)')
      .run(hid, userId, cleanDisplayName(displayName, 60), now, now); // loopnight15 bidi strip
    db.prepare("INSERT INTO bw_household_members (household_id,user_id,role,created_at) VALUES (?,?,'owner',?)")
      .run(hid, userId, now);
    row = db.prepare('SELECT * FROM bw_households WHERE id = ?').get(hid);
  }
  return row;
}
function householdCtx(db, householdId, userId) {
  const hh = db.prepare('SELECT * FROM bw_households WHERE id = ?').get(String(householdId || ''));
  if (!hh) return null;
  const m = db.prepare('SELECT role FROM bw_household_members WHERE household_id = ? AND user_id = ?').get(hh.id, userId);
  if (!m) return null; // foreign household == missing
  return { hh, role: m.role };
}
function membersOf(db, householdId) {
  return db.prepare(`SELECT m.user_id, m.role, m.created_at, u.email, u.display_name
    FROM bw_household_members m LEFT JOIN users u ON u.id = m.user_id
    WHERE m.household_id = ? ORDER BY m.created_at`).all(householdId)
    .map((r) => ({ userId: r.user_id, role: r.role, email: r.email || '', displayName: r.display_name || '', joinedAt: r.created_at }));
}
function countOr0(db, sql, ...args) { try { return db.prepare(sql).get(...args)?.n || 0; } catch { return 0; } }
export function listNotifications(db, userId, limit = 30, lang = 'en') {
  ensureSpacesTables(db);
  /* loop58: collapse legacy duplicates (same kind/ref/title, all
     unread or all read) into one row with a count, so pre-dedupe
     piles render once. Newest row wins. loop118: collapse in SQL —
     the fetch-window version (cap*4 rows) let 120 duplicates crowd
     an older distinct notice out of a 30-row list entirely (unread
     badge said 2, list showed 1) and capped the count at the window. */
  const cap58 = Math.min(100, Math.max(1, Math.trunc(Number(limit)) || 30));
  const rows = db.prepare(`SELECT *, COUNT(*) AS c118, MAX(created_at) AS mc118
      FROM bw_notifications WHERE user_id = ?
      GROUP BY kind, CASE WHEN kind IN ('task_done','task_failed') THEN '' ELSE ref_id END,
        title, (read_at IS NULL)
      ORDER BY mc118 DESC, rowid DESC LIMIT ?`).all(userId, cap58);
  return rows.map((n) => {
    const loc58 = localizeNotification58(n, lang);
    const row58 = { id: n.id, kind: n.kind, title: loc58.title, body: loc58.body, refId: n.ref_id, read: !!n.read_at, createdAt: n.created_at };
    if (n.c118 > 1) row58.count = n.c118;
    return row58;
  });
}
export function workspaceSummary(db, userId, lang = 'en') {
  const own = ensureHousehold(db, userId);
  const households = db.prepare(`SELECT h.*, m.role AS my_role FROM bw_households h
    JOIN bw_household_members m ON m.household_id = h.id AND m.user_id = ?
    ORDER BY (h.id = ?) DESC, h.created_at`).all(userId, own.id);
  const out = households.map((h) => ({
    id: h.id, name: h.name, ownerUserId: h.owner_user_id, myRole: h.my_role,
    members: membersOf(db, h.id),
    spaces: listSpaces(db, h.id, userId),
    counts: {
      /* loop131: spaces count included other members' PRIVATE
         products the list hides (count != what opens, and it leaked
         how many private products exist); artifacts/devices rows
         open the viewer's OWN lists but counted 0 in a joined
         household. Count what the tap actually shows. */
      spaces: listSpaces(db, h.id, userId).length,
      artifacts: countOr0(db, 'SELECT COUNT(*) AS n FROM p69_artifacts WHERE user_id = ?', userId),
      devices: countOr0(db, 'SELECT COUNT(*) AS n FROM p69_devices WHERE user_id = ?', userId),
      orgs: countOr0(db, 'SELECT COUNT(*) AS n FROM p69_org_members WHERE user_id = ?', userId),
    },
    quotas: SPACE_QUOTAS,
  }));
  const invites = listInvitesForUser(db, userId);
  /* loopnight95: the list is the latest 30 — the client needs the
     true totals or its unread count / hidden remainder lies. */
  const notifTotal95 = countOr0(db, 'SELECT COUNT(*) AS n FROM bw_notifications WHERE user_id=?', userId);
  const notifUnread95 = countOr0(db, 'SELECT COUNT(*) AS n FROM (SELECT 1 FROM bw_notifications WHERE user_id=? AND read_at IS NULL GROUP BY kind, CASE WHEN kind IN (\'task_done\',\'task_failed\') THEN \'\' ELSE ref_id END, title)', userId);
  return { households: out, invites, notifications: listNotifications(db, userId, 30, lang),
    notificationsTotal: notifTotal95, notificationsUnread: notifUnread95 };
}

/* ---------- spaces ---------- */
const slugOk = (s) => /^[a-z0-9][a-z0-9-]{2,47}$/.test(s);
function freshSlug(db, title) {
  let base = clean(title, 60).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);
  if (!slugOk(base)) base = 'space';
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 && slugOk(base) ? base : `${base}-${randomBytes(3).toString('hex')}`;
    if (!db.prepare('SELECT 1 FROM bw_spaces WHERE slug = ?').get(slug)) return slug;
  }
  return `space-${randomBytes(6).toString('hex')}`;
}
// Data token is a short-lived capability bound to one authorized user:
// HMAC(serverSecret, spaceId:tokenVersion:userId:expiry). The sandboxed
// page cannot send the session cookie, so the token carries the viewer
// identity; spaceData re-checks that user is still owner/team-authorized
// on every request. Closing team access rotates tokenVersion.
const tokenVersion = (sp) => Math.max(1, parseInt(sp.data_token_hash, 10) || 1);
export const spaceToken = (secret, sp, userId = sp.created_by, now = Date.now()) => {
  const uid = Number(userId) || 0;
  const exp = Math.floor(now / 1000) + 12 * 3600;
  const sig = createHmac('sha256', String(secret || 'bw-space'))
    .update(`${sp.id}:${tokenVersion(sp)}:${uid}:${exp}`).digest('base64url');
  return `${uid}.${exp}.${sig}`;
};
function spaceRow(r, { withHtml = false } = {}) {
  const o = {
    id: r.id, householdId: r.household_id, slug: r.slug, title: r.title, kind: r.kind,
    description: r.description, published: false, publicData: false, teamOpen: !!r.team_open,
    visibility: r.team_open ? 'team' : 'private',
    views: r.views, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
    htmlBytes: Buffer.byteLength(r.html || ''),
  };
  if (withHtml) o.html = r.html;
  return o;
}
export function listSpaces(db, householdId, userId = 0) {
  ensureSpacesTables(db);
  return db.prepare('SELECT * FROM bw_spaces WHERE household_id = ? ORDER BY updated_at DESC LIMIT 100')
    .all(householdId).filter((r) => canViewSpace(db, r, userId)).map((r) => spaceRow(r));
}
const STARTER_HTML = (title) => `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f7f7f5"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#111111"><title>${title.replace(/[<>&"]/g, '')}</title>
<style>html{-webkit-text-size-adjust:100%;text-size-adjust:100%}:root{color-scheme:light dark}body{font-family:system-ui,sans-serif;margin:0;padding:32px 20px;background:#111;color:#f5f5f6}
@media(prefers-color-scheme:light){body{background:#f7f7f5;color:#17171a}}
h1{font-size:24px}button{font:inherit;padding:10px 18px;border-radius:999px;border:0;background:#8884;cursor:pointer}</style></head>
<body><h1>${title.replace(/[<>&"]/g, '')}</h1><p id="out">…</p><button type="button" id="b">+1</button>
<script>
const S=window.BW_SPACE||{};let n=0;
async function load(){try{const r=await fetch(S.dataUrl+'?key=count',{headers:{'x-space-token':S.token},signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(15000):undefined});
const j=await r.json();n=Number(j.value||0);}catch(e){}render();}
function render(){document.getElementById('out').textContent='count: '+n;}
document.getElementById('b').onclick=async()=>{n++;render();
try{await fetch(S.dataUrl+'?key=count',{method:'POST',headers:{'x-space-token':S.token,'Content-Type':'application/json'},body:JSON.stringify({value:String(n)}),signal:typeof AbortSignal!=='undefined'&&AbortSignal.timeout?AbortSignal.timeout(15000):undefined});}catch(e){}};
load();
</script></body></html>`;
export function createSpace(db, userId, input = {}) {
  ensureSpacesTables(db);
  /* loop69 P3: stated slug/teamOpen/published/unknown fields were
     silently dropped behind a 201 — live-proven: teamOpen:true
     created a PRIVATE space under a different slug. Create takes
     exactly the five fields the client sends. */
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((k) => !['householdId', 'title', 'kind', 'description', 'html'].includes(k)))
    return { error: 'invalid_space' };
  const { householdId, title, kind, description, html } = input;
  const ctx = householdCtx(db, householdId || ensureHousehold(db, userId).id, userId);
  if (!ctx) return { error: 'household_not_found' };
  if (rank(ctx.role) < rank('editor')) return { error: 'forbidden_role' };
  const t = cleanDisplayName(title, 80); // loopnight15: space title is team-visible
  if (!t) return { error: 'invalid_title' };
  /* loop131: non-string html silently became the starter page and a
     bogus kind silently became 'app' — the create claimed the
     caller's product while storing a different one. */
  if (html !== undefined && typeof html !== 'string') return { error: 'invalid_html' };
  if (kind !== undefined && !['app', 'page', 'tool', 'game'].includes(kind)) return { error: 'invalid_kind' };
  if (description !== undefined && typeof description !== 'string') return { error: 'invalid_description' };
  /* loop153: over-cap title/description were truncated behind
     the 201 (client maxlengths are 80/200). */
  if (typeof title === 'string' && Array.from(cleanDisplayName(title, 81)).length > 80)
    return { error: 'invalid_title' };
  if (typeof description === 'string' && Array.from(cleanDisplayName(description, 201)).length > 200)
    return { error: 'invalid_description' };
  if (householdId !== undefined && typeof householdId !== 'string') return { error: 'household_not_found' };
  const n = db.prepare('SELECT COUNT(*) AS n FROM bw_spaces WHERE household_id = ?').get(ctx.hh.id).n;
  if (n >= SPACE_QUOTAS.spacesPerHousehold) return { error: 'space_limit' };
  const body = typeof html === 'string' && html.trim() ? html : STARTER_HTML(t);
  if (Buffer.byteLength(body) > SPACE_QUOTAS.htmlBytes) return { error: 'html_too_large' };
  const sid = id('spc'); const now = Date.now();
  db.prepare(`INSERT INTO bw_spaces (id,household_id,slug,title,kind,description,html,published,team_open,public_data,data_token_hash,created_by,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,0,0,0,?,?,?,?)`)
    .run(sid, ctx.hh.id, freshSlug(db, t), t, ['app', 'page', 'tool', 'game'].includes(kind) ? kind : 'app',
      cleanDisplayName(description, 200), body, '1', userId, now, now);
  snapshot(db, sid, t, body, userId);
  audit(db, 'household', ctx.hh.id, userId, 'space_create', sid);
  return { space: spaceRow(db.prepare('SELECT * FROM bw_spaces WHERE id = ?').get(sid), { withHtml: true }) };
}
function snapshot(db, spaceId, title, html, userId) {
  db.prepare('INSERT INTO bw_space_versions (id,space_id,title,html,created_by,created_at) VALUES (?,?,?,?,?,?)')
    .run(id('ver'), spaceId, title, html, userId, Date.now());
  const rows = db.prepare('SELECT id FROM bw_space_versions WHERE space_id = ? ORDER BY created_at DESC, rowid DESC').all(spaceId); /* loopnight27: same-ms snapshots pruned arbitrary rows */
  for (const r of rows.slice(SPACE_QUOTAS.versionsKept)) {
    db.prepare('DELETE FROM bw_space_versions WHERE id = ?').run(r.id);
  }
}
function isSpaceOwner(sp, hh, userId) {
  return !!userId && (hh.owner_user_id === userId || sp.created_by === userId);
}
function spaceCtx(db, spaceId, userId, need = 'viewer') {
  const sp = db.prepare('SELECT * FROM bw_spaces WHERE id = ?').get(String(spaceId || ''));
  if (!sp) return null;
  const ctx = householdCtx(db, sp.household_id, userId);
  if (!ctx) return null;
  const owner = isSpaceOwner(sp, ctx.hh, userId);
  if (!owner && !sp.team_open) return null; // private == missing to team
  if (!owner && rank(ctx.role) < rank(need)) return null;
  return { sp, role: ctx.role, hh: ctx.hh, owner };
}
export function getSpace(db, userId, spaceId) {
  ensureSpacesTables(db);
  const c = spaceCtx(db, spaceId, userId);
  if (!c) return null;
  const versions = db.prepare('SELECT id,title,created_by,created_at,length(CAST(html AS BLOB)) AS bytes FROM bw_space_versions WHERE space_id = ? ORDER BY created_at DESC, rowid DESC')
    .all(c.sp.id).map((v) => ({ id: v.id, title: v.title, createdBy: v.created_by, createdAt: v.created_at, bytes: v.bytes }));
  return { space: spaceRow(c.sp, { withHtml: true }), versions, myRole: c.role, isOwner: c.owner };
}
export function updateSpace(db, userId, spaceId, patch = {}) {
  ensureSpacesTables(db);
  const c = spaceCtx(db, spaceId, userId, 'editor');
  if (!c) return null;
  /* loop131: wrong-typed fields were silently dropped while the
     rest saved (html:{} kept the old page, teamOpen:"false" kept
     the old visibility) and an empty patch bumped updated_at,
     reordering the list on a save that changed nothing. */
  const known131 = ['title', 'slug', 'kind', 'description', 'html', 'teamOpen'];
  if (!patch || typeof patch !== 'object' || !known131.some((k) => patch[k] !== undefined)) return { error: 'empty_patch' };
  if (patch.title !== undefined && typeof patch.title !== 'string') return { error: 'invalid_title' };
  if (patch.slug !== undefined && typeof patch.slug !== 'string') return { error: 'invalid_slug' };
  if (patch.kind !== undefined && !['app', 'page', 'tool', 'game'].includes(patch.kind)) return { error: 'invalid_kind' };
  if (patch.description !== undefined && typeof patch.description !== 'string') return { error: 'invalid_description' };
  if (patch.html !== undefined && typeof patch.html !== 'string') return { error: 'invalid_html' };
  if (patch.teamOpen !== undefined && typeof patch.teamOpen !== 'boolean') return { error: 'invalid_team_open' };
  /* loop153: over-cap title/description truncated silently. */
  if (typeof patch.title === 'string' && Array.from(cleanDisplayName(patch.title, 81)).length > 80)
    return { error: 'invalid_title' };
  if (typeof patch.description === 'string' && Array.from(cleanDisplayName(patch.description, 201)).length > 200)
    return { error: 'invalid_description' };
  const title = patch.title !== undefined ? cleanDisplayName(patch.title, 80) : c.sp.title;
  if (!title) return { error: 'invalid_title' };
  let slug = c.sp.slug;
  if (patch.slug !== undefined && patch.slug !== c.sp.slug) {
    slug = clean(patch.slug, 48).toLowerCase();
    if (!slugOk(slug)) return { error: 'invalid_slug' };
    if (db.prepare('SELECT 1 FROM bw_spaces WHERE slug = ? AND id != ?').get(slug, c.sp.id)) return { error: 'slug_taken' };
  }
  const html = typeof patch.html === 'string' ? patch.html : c.sp.html;
  if (Buffer.byteLength(html) > SPACE_QUOTAS.htmlBytes) return { error: 'html_too_large' };
  // Public publishing no longer exists: legacy published/publicData
  // patches are ignored (forced off). Team access is owner-only.
  if (typeof patch.teamOpen === 'boolean' && patch.teamOpen !== !!c.sp.team_open && !c.owner) {
    return { error: 'owner_only' };
  }
  const teamOpen = typeof patch.teamOpen === 'boolean' ? (patch.teamOpen ? 1 : 0) : (c.sp.team_open ? 1 : 0);
  // Any visibility change rotates the data token: copied pages lose
  // data access immediately, and reopening issues fresh tokens only.
  let hash = c.sp.data_token_hash;
  if (teamOpen !== (c.sp.team_open ? 1 : 0) || c.sp.published || c.sp.public_data) {
    hash = String(tokenVersion(c.sp) + 1);
  }
  const kind131 = patch.kind !== undefined ? patch.kind : c.sp.kind;
  const desc131 = patch.description !== undefined ? cleanDisplayName(patch.description, 200) : c.sp.description;
  /* loop131: a save with no actual change (editor Save untouched)
     still bumped updated_at + wrote audit, floating the product to
     the top of the list. No change = no write. Legacy published/
     public_data rows still get locked by the write below. */
  if (title === c.sp.title && slug === c.sp.slug && kind131 === c.sp.kind && desc131 === c.sp.description
    && html === c.sp.html && teamOpen === (c.sp.team_open ? 1 : 0) && !c.sp.published && !c.sp.public_data) {
    return { space: spaceRow(c.sp, { withHtml: true }) };
  }
  db.prepare(`UPDATE bw_spaces SET title=?,slug=?,kind=?,description=?,html=?,published=0,team_open=?,public_data=0,data_token_hash=?,updated_at=? WHERE id=?`)
    .run(title, slug, kind131, desc131, html, teamOpen, hash, Date.now(), c.sp.id);
  if (html !== c.sp.html || title !== c.sp.title) snapshot(db, c.sp.id, title, html, userId);
  audit(db, 'household', c.hh.id, userId, 'space_update', `${c.sp.id} teamOpen=${teamOpen}`);
  return { space: spaceRow(db.prepare('SELECT * FROM bw_spaces WHERE id = ?').get(c.sp.id), { withHtml: true }) };
}
export function deleteSpace(db, userId, spaceId) {
  ensureSpacesTables(db);
  // loopfix8: deleting a space is owner-only (household owner or the
  // space's creator); an editor on a team-open space may edit, not delete.
  const c = spaceCtx(db, spaceId, userId, 'viewer');
  if (!c) return null;
  if (!c.owner) return { error: 'owner_only' };
  db.prepare('DELETE FROM bw_space_data WHERE space_id = ?').run(c.sp.id);
  db.prepare('DELETE FROM bw_space_versions WHERE space_id = ?').run(c.sp.id);
  db.prepare('DELETE FROM bw_spaces WHERE id = ?').run(c.sp.id);
  audit(db, 'household', c.hh.id, userId, 'space_delete', c.sp.id);
  return { ok: true, deleted: true };
}
export function rollbackSpace(db, userId, spaceId, versionId) {
  ensureSpacesTables(db);
  const c = spaceCtx(db, spaceId, userId, 'editor');
  if (!c) return null;
  const v = db.prepare('SELECT * FROM bw_space_versions WHERE id = ? AND space_id = ?').get(String(versionId || ''), c.sp.id);
  if (!v) return { error: 'version_not_found' };
  /* loop131: rolling back to the version already live snapshotted a
     duplicate and pruned the oldest real version — repeated taps
     ate the history. Identical = already there, no write. */
  if (v.title === c.sp.title && v.html === c.sp.html) return { space: spaceRow(c.sp, { withHtml: true }) };
  db.prepare('UPDATE bw_spaces SET title=?,html=?,updated_at=? WHERE id=?').run(v.title, v.html, Date.now(), c.sp.id);
  snapshot(db, c.sp.id, v.title, v.html, userId);
  audit(db, 'household', c.hh.id, userId, 'space_rollback', `${c.sp.id} -> ${v.id}`);
  return { space: spaceRow(db.prepare('SELECT * FROM bw_spaces WHERE id = ?').get(c.sp.id), { withHtml: true }) };
}

/* ---------- private / team serving + data ---------- */
export function spaceBySlug(db, slug) {
  ensureSpacesTables(db);
  return db.prepare('SELECT * FROM bw_spaces WHERE slug = ?').get(String(slug || '')) || null;
}
export function canViewSpace(db, sp, userId) {
  if (!sp || !userId) return false; // anonymous/outsider: never
  const ctx = householdCtx(db, sp.household_id, userId);
  if (!ctx) return false;
  return isSpaceOwner(sp, ctx.hh, userId) || !!sp.team_open;
}
function tokenUser(secret, sp, token) {
  const m = String(token || '').match(/^(\d+)\.(\d+)\.([A-Za-z0-9_-]+)$/);
  if (!m) return 0;
  const uid = Number(m[1]); const exp = Number(m[2]);
  if (!uid || exp * 1000 < Date.now()) return 0;
  const expected = createHmac('sha256', String(secret || 'bw-space'))
    .update(`${sp.id}:${tokenVersion(sp)}:${uid}:${exp}`).digest('base64url');
  const a = Buffer.from(m[3]); const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b) ? uid : 0;
}
export function spaceData(db, sp, { method, key, value, token, userId, secret }) {
  ensureSpacesTables(db);
  const sessionAllowed = canViewSpace(db, sp, userId);
  const tokenUid = tokenUser(secret, sp, token);
  const tokenAllowed = tokenUid > 0 && canViewSpace(db, sp, tokenUid);
  const member = sessionAllowed || tokenAllowed;
  if (!member) return { error: 'space_not_found', status: 404 };
  // loopfix8: writes/deletes need editor+ (or space/household owner);
  // a viewer on a team-open space reads only. The token carries the
  // issuing user's identity, so it inherits that user's role.
  const actorId = sessionAllowed ? userId : tokenUid;
  const actorCtx = householdCtx(db, sp.household_id, actorId);
  const canWrite = Boolean(actorCtx)
    && (isSpaceOwner(sp, actorCtx.hh, actorId) || rank(actorCtx.role) >= rank('editor'));
  /* loop131: clean() sliced keys to 120 chars and rewrote control
     chars to spaces, so two distinct keys silently collided into
     one row (and the control-char check below could never fire).
     Reject instead of rewriting. */
  const rawKey131 = typeof key === 'string' ? key.trim() : '';
  const k = rawKey131.length <= 120 && !/[\u0000-\u001f\u007f]/.test(rawKey131) ? rawKey131 : '\u0000invalid';
  if (method === 'GET' && !k) {
    // Enumerating keys needs an authorized owner/team session or token.
    if (!member) return { error: 'forbidden', status: 403 };
    const rows = db.prepare('SELECT key,value,updated_at FROM bw_space_data WHERE space_id = ? ORDER BY key LIMIT 200').all(sp.id);
    return { ok: true, data: Object.fromEntries(rows.map((r) => [r.key, r.value])) };
  }
  if (!k || /[\u0000-\u001f]/.test(k) || ['__proto__', 'constructor', 'prototype'].includes(k)) return { error: 'invalid_key', status: 400 }; /* loopnight27 */
  if (method === 'GET') {
    const r = db.prepare('SELECT value,updated_at FROM bw_space_data WHERE space_id = ? AND key = ?').get(sp.id, k);
    return { ok: true, key: k, value: r ? r.value : null, updatedAt: r ? r.updated_at : null };
  }
  if (method === 'DELETE') {
    if (!canWrite) return { error: 'forbidden', status: 403 };
    const del131 = db.prepare('DELETE FROM bw_space_data WHERE space_id = ? AND key = ?').run(sp.id, k);
    return { ok: true, deleted: del131.changes > 0 }; /* loop131: missing key claimed deleted */
  }
  if (method === 'POST' || method === 'PUT') {
    if (!canWrite) return { error: 'forbidden', status: 403 };
    /* loop131: a POST with no value stored the string "null" and
       claimed saved — the app read back a value it never wrote. */
    if (value === undefined) return { error: 'invalid_value', status: 400 };
    const v = typeof value === 'string' ? value : JSON.stringify(value ?? null);
    if (Buffer.byteLength(v) > SPACE_QUOTAS.dataValueBytes) return { error: 'value_too_large', status: 413 };
    const existing = db.prepare('SELECT value FROM bw_space_data WHERE space_id = ? AND key = ?').get(sp.id, k);
    if (!existing) {
      const n = db.prepare('SELECT COUNT(*) AS n FROM bw_space_data WHERE space_id = ?').get(sp.id).n;
      if (n >= SPACE_QUOTAS.dataKeysPerSpace) return { error: 'data_key_limit', status: 409 };
    }
    const total = db.prepare(`SELECT COALESCE(SUM(length(CAST(d.value AS BLOB))),0) AS n FROM bw_space_data d
      JOIN bw_spaces s ON s.id = d.space_id WHERE s.household_id = ?`).get(sp.household_id).n;
    const delta = Buffer.byteLength(v) - (existing ? Buffer.byteLength(existing.value) : 0);
    if (total + delta > SPACE_QUOTAS.dataBytesPerHousehold) return { error: 'data_quota', status: 409 };
    db.prepare(`INSERT INTO bw_space_data (space_id,key,value,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(space_id,key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`)
      .run(sp.id, k, v, Date.now());
    return { ok: true, key: k };
  }
  return { error: 'method_not_allowed', status: 405 };
}

/* ---------- invites: consent flow (household + org) ---------- */
function scopeCtx(db, scope, scopeId, userId) {
  if (scope === 'household') {
    const c = householdCtx(db, scopeId, userId);
    return c ? { role: c.role, name: c.hh.name || '', ownerId: c.hh.owner_user_id } : null;
  }
  if (scope === 'org') {
    try {
      const org = db.prepare('SELECT * FROM p69_orgs WHERE id = ?').get(String(scopeId || ''));
      if (!org) return null;
      const m = db.prepare('SELECT role FROM p69_org_members WHERE org_id = ? AND user_id = ?').get(org.id, userId);
      return m ? { role: m.role, name: org.name, ownerId: org.owner_user_id, seats: org.seats } : null;
    } catch { return null; }
  }
  return null;
}
function isMember(db, scope, scopeId, userId) {
  if (scope === 'household') {
    return !!db.prepare('SELECT 1 FROM bw_household_members WHERE household_id = ? AND user_id = ?').get(scopeId, userId);
  }
  try { return !!db.prepare('SELECT 1 FROM p69_org_members WHERE org_id = ? AND user_id = ?').get(scopeId, userId); }
  catch { return false; }
}
function inviteRow(db, r, viewerId = 0) {
  const inviter = r.invited_by || r.proposed_by;
  const u = inviter ? db.prepare('SELECT display_name FROM users WHERE id = ?').get(inviter) : null;
  const invitee = db.prepare('SELECT display_name FROM users WHERE id = ?').get(r.invitee_user_id);
  const ctxName = r.scope === 'household'
    ? (db.prepare('SELECT name FROM bw_households WHERE id = ?').get(r.scope_id)?.name || '')
    : (() => { try { return db.prepare('SELECT name FROM p69_orgs WHERE id = ?').get(r.scope_id)?.name || ''; } catch { return ''; } })();
  return {
    id: r.id, scope: r.scope, scopeId: r.scope_id, scopeName: ctxName,
    /* loopnight27: inviteeEmail/from-email dropped — proposing an
       invite by sequential userId harvested arbitrary accounts'
       emails (and the invitee learned the inviter's). The mail
       channel looks the address up server-side in hosted.js. */
    inviteeUserId: r.invitee_user_id, inviteeName: invitee?.display_name || '',
    role: r.role, status: r.status, proposedBy: r.proposed_by, invitedBy: r.invited_by,
    fromName: u?.display_name || '', note: r.note,
    /* loopnight116: the client guessed manage rights from the
       household on screen — org invites rendered in every household
       with household-admin buttons the server then forbade, and a
       proposer's own withdraw button always 403'd. Say it plainly. */
    canManage: viewerId ? (() => { const c = scopeCtx(db, r.scope, r.scope_id, viewerId); return !!c && rank(c.role) >= rank('admin'); })() : false,
    expiresAt: r.expires_at, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}
export function sweepInvites(db) {
  ensureSpacesTables(db);
  db.prepare("UPDATE bw_invites SET status='expired', updated_at=? WHERE status IN ('pending','proposed') AND expires_at < ?")
    .run(Date.now(), Date.now());
}
// Admin/owner: direct invitation (pending, invitee consents).
// Non-admin member: proposal only — no invitation exists until an admin
// approves, and even then the invitee must accept. Nobody auto-joins.
const activeUser116 = (db, uid) => db.prepare('SELECT status FROM users WHERE id = ?').get(uid)?.status === 'active';
export function createInvite(db, userId, input = {}) {
  ensureSpacesTables(db); sweepInvites(db);
  /* loop69 P2: inviteeUserId:true was Number()-coerced to userId 1 and
     a real pending invite minted live (201; revoked in cleanup);
     role:"vewer"/"owner"/123 silently defaulted to editor — wider
     than the stated viewer; email+inviteeUserId together silently
     invited the id, not the address. Stated fields are strict now,
     before scope/target lookup; omitted role keeps the old default. */
  if (!input || typeof input !== 'object' || Array.isArray(input)
      || Object.keys(input).some((k) => !['scope', 'scopeId', 'email', 'inviteeUserId', 'role', 'note'].includes(k)))
    return { error: 'invalid_invite' };
  const { scope = 'household', scopeId, email, inviteeUserId, role, note } = input;
  if (!['household', 'org'].includes(scope)) return { error: 'invalid_scope' };
  if (scopeId !== undefined && typeof scopeId !== 'string') return { error: 'invalid_scope' };
  if (email !== undefined && typeof email !== 'string') return { error: 'invalid_invitee' };
  if (inviteeUserId !== undefined
      && (typeof inviteeUserId !== 'number' || !Number.isInteger(inviteeUserId) || inviteeUserId <= 0))
    return { error: 'invalid_invitee' };
  if (email !== undefined && inviteeUserId !== undefined) return { error: 'invalid_invitee' };
  if (note !== undefined && typeof note !== 'string') return { error: 'invalid_invite' };
  const validRoles69 = scope === 'household' ? HOUSEHOLD_ROLES : ['admin', 'member', 'viewer'];
  if (role !== undefined && (!validRoles69.includes(role) || role === 'owner'))
    return { error: 'invalid_role' };
  /* loopnight116: group/DM invites re-read the inviter's account
     status; spaces/org never did — a restricted account could keep
     minting invites/proposals (each = notify + device + email). */
  if (!activeUser116(db, userId)) return { error: 'blocked' };
  const sid = scope === 'household' && !scopeId ? ensureHousehold(db, userId).id : String(scopeId || '');
  const ctx = scopeCtx(db, scope, sid, userId);
  if (!ctx) return { error: 'scope_not_found' };
  const wantRole = role !== undefined ? role : (scope === 'household' ? 'editor' : 'member'); /* loop69: stated role validated above */
  // Role-escalation guard: a direct invitation may not be at/above the
  // inviter's rank unless owner (owner may invite admins). A proposal
  // may name any non-owner role — the approving admin is re-checked.
  const actorIsAdmin = rank(ctx.role) >= rank('admin');
  if (actorIsAdmin && ctx.role !== 'owner' && rank(wantRole) >= rank(ctx.role)) return { error: 'role_escalation' };
  let target = null;
  if (inviteeUserId) target = db.prepare('SELECT id,email FROM users WHERE id = ?').get(Number(inviteeUserId));
  else if (email) target = db.prepare('SELECT id,email FROM users WHERE lower(email) = lower(?)').get(clean(email, 200));
  if (!target) return { error: 'user_not_found' };
  /* loopnight27: a blocked/deleted account cannot consent; inviting
     it only minted notification+mail spam rows. */
  const tStatus = db.prepare('SELECT status FROM users WHERE id = ?').get(target.id)?.status;
  if (tStatus && tStatus !== 'active') return { error: 'user_not_found' };
  if (target.id === userId) return { error: 'cannot_invite_self' };
  if (isMember(db, scope, sid, target.id)) return { error: 'already_member' };
  const dup = db.prepare(`SELECT id FROM bw_invites WHERE scope=? AND scope_id=? AND invitee_user_id=?
    AND status IN ('pending','proposed')`).get(scope, sid, target.id);
  if (dup) return { error: 'invite_exists', inviteId: dup.id };
  /* loopnight27: active-invite caps. Member/seat caps only counted
     joined members, so one member could mint unbounded pending
     invites (each = notification + device dispatch + email). */
  const activeScope = db.prepare(`SELECT COUNT(*) AS n FROM bw_invites WHERE scope=? AND scope_id=?
    AND status IN ('pending','proposed')`).get(scope, sid).n;
  const activeMine = db.prepare(`SELECT COUNT(*) AS n FROM bw_invites WHERE scope=? AND scope_id=?
    AND status IN ('pending','proposed') AND (proposed_by=? OR invited_by=?)`).get(scope, sid, userId, userId).n;
  if (activeScope >= 50 || activeMine >= 20) return { error: 'invite_limit' };
  if (scope === 'household') {
    const n = db.prepare('SELECT COUNT(*) AS n FROM bw_household_members WHERE household_id = ?').get(sid).n;
    if (n >= SPACE_QUOTAS.membersPerHousehold) return { error: 'member_limit' };
  } else if (scope === 'org') {
    /* loopnight116: household invites pre-checked the member cap,
       org invites (direct API path) only failed at accept time. */
    try {
      const org = db.prepare('SELECT seats FROM p69_orgs WHERE id = ?').get(sid);
      const used = db.prepare('SELECT COUNT(*) AS n FROM p69_org_members WHERE org_id = ?').get(sid).n;
      if (org && used >= org.seats) return { error: 'seats_full' };
    } catch { /* org tables absent in unit contexts */ }
  }
  const isAdmin = actorIsAdmin;
  const now = Date.now();
  const inv = {
    id: id('inv'), scope, scope_id: sid, invitee_user_id: target.id, role: wantRole,
    status: isAdmin ? 'pending' : 'proposed',
    proposed_by: isAdmin ? 0 : userId, invited_by: isAdmin ? userId : 0,
    note: cleanDisplayName(note, 200), expires_at: now + SPACE_QUOTAS.inviteDays * 86400000,
    created_at: now, updated_at: now,
  };
  db.prepare(`INSERT INTO bw_invites (id,scope,scope_id,invitee_user_id,role,status,proposed_by,invited_by,note,expires_at,created_at,updated_at)
    VALUES (@id,@scope,@scope_id,@invitee_user_id,@role,@status,@proposed_by,@invited_by,@note,@expires_at,@created_at,@updated_at)`).run(inv);
  audit(db, scope, sid, userId, isAdmin ? 'invite_sent' : 'invite_proposed', `invitee=${target.id} role=${wantRole}`);
  if (isAdmin) {
    notify(db, target.id, 'invite', 'Team invitation', `You were invited to join as ${wantRole}. Open My Space to accept or decline.`, inv.id);
  } else {
    // Tell admins/owner a proposal waits; invitee hears nothing yet.
    const admins = scope === 'household'
      ? db.prepare("SELECT user_id FROM bw_household_members WHERE household_id=? AND role IN ('owner','admin')").all(sid)
      : db.prepare("SELECT user_id FROM p69_org_members WHERE org_id=? AND role IN ('owner','admin')").all(sid);
    for (const a of admins) notify(db, a.user_id, 'invite_proposal', 'Invite proposal', `A member proposed inviting a teammate as ${wantRole}. Review it in My Space.`, inv.id);
  }
  return { invite: inviteRow(db, db.prepare('SELECT * FROM bw_invites WHERE id = ?').get(inv.id), userId), proposal: !isAdmin };
}
export function listInvitesForUser(db, userId) {
  ensureSpacesTables(db); sweepInvites(db);
  const incoming = db.prepare("SELECT * FROM bw_invites WHERE invitee_user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 100")
    .all(userId).map((r) => inviteRow(db, r, userId)); /* loopnight116: incoming was the one unbounded invite list */
  // Proposals + pending invites in scopes where the user is admin/owner,
  // plus own proposals anywhere.
  const managed = db.prepare(`SELECT i.* FROM bw_invites i WHERE i.status IN ('pending','proposed') AND (
      i.proposed_by = ? OR i.invited_by = ?
      OR (i.scope='household' AND EXISTS (SELECT 1 FROM bw_household_members m WHERE m.household_id=i.scope_id AND m.user_id=? AND m.role IN ('owner','admin')))
      OR (i.scope='org' AND EXISTS (SELECT 1 FROM p69_org_members m WHERE m.org_id=i.scope_id AND m.user_id=? AND m.role IN ('owner','admin')))
    ) ORDER BY i.created_at DESC LIMIT 100`).all(userId, userId, userId, userId)
    .map((r) => inviteRow(db, r, userId));
  return { incoming, managed };
}
function inviteById(db, inviteId) {
  sweepInvites(db);
  return db.prepare('SELECT * FROM bw_invites WHERE id = ?').get(String(inviteId || '')) || null;
}
export function decideInvite(db, userId, inviteId, action) {
  ensureSpacesTables(db);
  const inv = inviteById(db, inviteId);
  if (!inv) return null;
  const now = Date.now();
  const setStatus = (status, extra = '') => {
    db.prepare(`UPDATE bw_invites SET status=?, decided_by=?, updated_at=? ${extra} WHERE id=?`).run(status, userId, now, inv.id);
    return { invite: inviteRow(db, db.prepare('SELECT * FROM bw_invites WHERE id = ?').get(inv.id), userId) };
  };
  if (action === 'accept' || action === 'decline') {
    if (inv.invitee_user_id !== userId || inv.status !== 'pending') return { error: 'invite_not_pending' };
    if (action === 'decline') {
      audit(db, inv.scope, inv.scope_id, userId, 'invite_declined', inv.id);
      if (inv.invited_by) notify(db, inv.invited_by, 'invite_declined', 'Invitation declined', 'The invitation was declined.', inv.id);
      /* loopnight116: the proposer who started a proposal flow was
         never told the outcome (only the approving admin was). */
      if (inv.proposed_by && inv.proposed_by !== inv.invited_by) notify(db, inv.proposed_by, 'invite_declined', 'Invitation declined', 'The invitation was declined.', inv.id);
      return setStatus('declined');
    }
    /* loopnight116: declining stays open to a restricted account
       (exit), accepting mints a membership — group accept already
       gated this, spaces/org accept did not. */
    if (!activeUser116(db, userId)) return { error: 'blocked' };
    if (isMember(db, inv.scope, inv.scope_id, userId)) return setStatus('accepted');
    /* loopnight27: scope deleted since the invite / legacy owner
       role must not mint a membership in a ghost scope. */
    const scopeAlive = inv.scope === 'household'
      ? !!db.prepare('SELECT 1 FROM bw_households WHERE id=?').get(inv.scope_id)
      : !!db.prepare('SELECT 1 FROM p69_orgs WHERE id=?').get(inv.scope_id);
    if (!scopeAlive || inv.role === 'owner') return setStatus('revoked');
    if (inv.scope === 'household') {
      const n = db.prepare('SELECT COUNT(*) AS n FROM bw_household_members WHERE household_id = ?').get(inv.scope_id).n;
      if (n >= SPACE_QUOTAS.membersPerHousehold) return { error: 'member_limit' };
      db.prepare('INSERT INTO bw_household_members (household_id,user_id,role,created_at) VALUES (?,?,?,?)')
        .run(inv.scope_id, userId, inv.role, now);
    } else {
      const org = db.prepare('SELECT seats FROM p69_orgs WHERE id = ?').get(inv.scope_id);
      const used = db.prepare('SELECT COUNT(*) AS n FROM p69_org_members WHERE org_id = ?').get(inv.scope_id).n;
      if (org && used >= org.seats) return { error: 'seats_full' };
      db.prepare('INSERT INTO p69_org_members (org_id,user_id,role,created_at) VALUES (?,?,?,?)')
        .run(inv.scope_id, userId, inv.role, now);
    }
    audit(db, inv.scope, inv.scope_id, userId, 'invite_accepted', `role=${inv.role}`);
    if (inv.invited_by) notify(db, inv.invited_by, 'invite_accepted', 'Invitation accepted', 'Your teammate joined.', inv.id);
    if (inv.proposed_by && inv.proposed_by !== inv.invited_by) notify(db, inv.proposed_by, 'invite_accepted', 'Invitation accepted', 'Your teammate joined.', inv.id); /* loopnight116 */
    return setStatus('accepted');
  }
  /* loopnight116: a proposer could not withdraw their own proposal
     — the client rendered Revoke for it and the server always
     answered forbidden_role (admin-only). Withdrawal is an exit,
     like declining: no admin rank, no active-status gate. */
  if (action === 'revoke' && inv.status === 'proposed' && inv.proposed_by === userId) {
    audit(db, inv.scope, inv.scope_id, userId, 'invite_proposal_withdrawn', inv.id);
    return setStatus('revoked');
  }
  // Admin actions on proposals / pending invites.
  const ctx = scopeCtx(db, inv.scope, inv.scope_id, userId);
  if (!ctx || rank(ctx.role) < rank('admin')) return { error: 'forbidden_role' };
  if (!activeUser116(db, userId)) return { error: 'blocked' }; /* loopnight116: restricted admin kept approving/resending */
  if (action === 'approve') {
    if (inv.status !== 'proposed') return { error: 'invite_not_proposed' };
    /* loopnight27: proposer promoted to admin since proposing must
       not approve their own proposal (two-person rule); the owner
       still can. */
    if (inv.proposed_by === userId && ctx.role !== 'owner') return { error: 'forbidden_role' };
    if (ctx.role !== 'owner' && rank(inv.role) >= rank(ctx.role)) return { error: 'role_escalation' };
    /* loopnight116: approve never re-read the invitee — someone who
       had since joined (or been restricted) still got a fresh
       pending invite + notify + email, failing only at accept. */
    if (isMember(db, inv.scope, inv.scope_id, inv.invitee_user_id)) return setStatus('accepted');
    if (!activeUser116(db, inv.invitee_user_id)) return { error: 'user_not_found' };
    if (inv.scope === 'household') {
      const n = db.prepare('SELECT COUNT(*) AS n FROM bw_household_members WHERE household_id = ?').get(inv.scope_id).n;
      if (n >= SPACE_QUOTAS.membersPerHousehold) return { error: 'member_limit' };
    } else {
      try {
        const org = db.prepare('SELECT seats FROM p69_orgs WHERE id = ?').get(inv.scope_id);
        const used = db.prepare('SELECT COUNT(*) AS n FROM p69_org_members WHERE org_id = ?').get(inv.scope_id).n;
        if (org && used >= org.seats) return { error: 'seats_full' };
      } catch { /* org tables absent */ }
    }
    db.prepare("UPDATE bw_invites SET status='pending', invited_by=?, decided_by=?, expires_at=?, updated_at=? WHERE id=?")
      .run(userId, userId, now + SPACE_QUOTAS.inviteDays * 86400000, now, inv.id);
    audit(db, inv.scope, inv.scope_id, userId, 'invite_proposal_approved', inv.id);
    notify(db, inv.invitee_user_id, 'invite', 'Team invitation', `You were invited to join as ${inv.role}. Open My Space to accept or decline.`, inv.id);
    if (inv.proposed_by) notify(db, inv.proposed_by, 'invite_proposal_approved', 'Proposal approved', 'The invitation was sent.', inv.id);
    return { invite: inviteRow(db, db.prepare('SELECT * FROM bw_invites WHERE id = ?').get(inv.id), userId) };
  }
  if (action === 'reject') {
    if (inv.status !== 'proposed') return { error: 'invite_not_proposed' };
    audit(db, inv.scope, inv.scope_id, userId, 'invite_proposal_rejected', inv.id);
    if (inv.proposed_by) notify(db, inv.proposed_by, 'invite_proposal_rejected', 'Proposal rejected', 'An admin rejected the invite proposal.', inv.id);
    return setStatus('rejected');
  }
  if (action === 'revoke') {
    if (!['pending', 'proposed'].includes(inv.status)) return { error: 'invite_not_active' };
    audit(db, inv.scope, inv.scope_id, userId, 'invite_revoked', inv.id);
    /* loopnight116: revoke told nobody — the invitee's card just
       vanished (stale taps answered invite_not_pending), the
       proposer never learned their proposal was killed. */
    if (inv.status === 'pending') notify(db, inv.invitee_user_id, 'invite_revoked', 'Invitation revoked', 'The invitation was withdrawn.', inv.id);
    if (inv.proposed_by && inv.proposed_by !== userId) notify(db, inv.proposed_by, 'invite_revoked', 'Invitation revoked', 'The invitation was withdrawn.', inv.id);
    return setStatus('revoked');
  }
  if (action === 'resend') {
    if (inv.status !== 'pending') return { error: 'invite_not_pending' };
    /* loopnight27: resend re-notifies + re-emails every tap; one
       reminder per day (expiry was just extended to +7d on send). */
    if (inv.expires_at > now + 6 * 86400000) return { error: 'resend_too_soon' };
    /* loopnight116: resend re-notified + re-emailed people who had
       already joined or been restricted since the invite. */
    if (isMember(db, inv.scope, inv.scope_id, inv.invitee_user_id)) return setStatus('accepted');
    if (!activeUser116(db, inv.invitee_user_id)) return { error: 'user_not_found' };
    db.prepare('UPDATE bw_invites SET expires_at=?, updated_at=? WHERE id=?')
      .run(now + SPACE_QUOTAS.inviteDays * 86400000, now, inv.id);
    audit(db, inv.scope, inv.scope_id, userId, 'invite_resent', inv.id);
    notify(db, inv.invitee_user_id, 'invite', 'Team invitation', `Reminder: you were invited to join as ${inv.role}. Open My Space to accept or decline.`, inv.id);
    return { invite: inviteRow(db, db.prepare('SELECT * FROM bw_invites WHERE id = ?').get(inv.id), userId) };
  }
  return { error: 'invalid_action' };
}
export function revokeIssuedInvites116(db, scope, scopeId, issuerId) {
  ensureSpacesTables(db);
  const rows = db.prepare(`SELECT * FROM bw_invites WHERE scope=? AND scope_id=? AND status IN ('pending','proposed')
    AND (invited_by=? OR proposed_by=?)`).all(scope, scopeId, issuerId, issuerId);
  for (const inv of rows) {
    db.prepare("UPDATE bw_invites SET status='revoked', updated_at=? WHERE id=?").run(Date.now(), inv.id);
    if (inv.status === 'pending') notify(db, inv.invitee_user_id, 'invite_revoked', 'Invitation revoked', 'The invitation was withdrawn.', inv.id);
  }
  return rows.length;
}
export function removeHouseholdMember(db, userId, householdId, memberUserId) {
  ensureSpacesTables(db);
  /* loop69 P3: Number([19])===19, Number("19")===19, Number(true)===1 —
     a mistyped remove could evict a real member (client sends a
     number). Stated target must be a positive integer number. */
  if (typeof memberUserId !== 'number' || !Number.isInteger(memberUserId) || memberUserId <= 0)
    return { error: 'invalid_member' };
  const ctx = householdCtx(db, householdId, userId);
  if (!ctx) return null;
  const target = memberUserId;
  if (target === ctx.hh.owner_user_id) return { error: 'owner_cannot_leave' };
  if (target !== userId && rank(ctx.role) < rank('admin')) return { error: 'forbidden_role' };
  /* loopnight27: an admin could remove a peer admin; only the
     household owner removes admins (self-leave still allowed). */
  if (target !== userId && ctx.role !== 'owner') {
    const tRole = db.prepare('SELECT role FROM bw_household_members WHERE household_id=? AND user_id=?').get(ctx.hh.id, target)?.role;
    if (rank(tRole) >= rank('admin')) return { error: 'forbidden_role' };
  }
  const u = db.prepare('DELETE FROM bw_household_members WHERE household_id = ? AND user_id = ?').run(ctx.hh.id, target);
  if (!u.changes) return { error: 'member_not_found' };
  /* loopnight116: a removed admin's pending invites stayed
     acceptable — access granted by someone just thrown out.
     Self-leave keeps invites (the remaining admins can revoke). */
  if (target !== userId) revokeIssuedInvites116(db, 'household', ctx.hh.id, target);
  audit(db, 'household', ctx.hh.id, userId, 'member_remove', `user=${target}`);
  return { ok: true };
}
export function renameHousehold(db, userId, householdId, name) {
  ensureSpacesTables(db);
  const ctx = householdCtx(db, householdId, userId);
  if (!ctx) return null;
  if (rank(ctx.role) < rank('admin')) return { error: 'forbidden_role' };
  /* loop153: over-cap household name truncated silently. */
  if (typeof name === 'string' && Array.from(cleanDisplayName(name, 61)).length > 60)
    return { error: 'invalid_name' };
  const n = cleanDisplayName(name, 60);
  if (!n) return { error: 'invalid_name' }; /* loopnight98: empty rename stored '' (group/space already refuse) */
  db.prepare('UPDATE bw_households SET name=?, updated_at=? WHERE id=?').run(n, Date.now(), ctx.hh.id);
  return { ok: true, name: n };
}

/* ---------- hosted-gateway dispatch (/agent/hosted/household|spaces|invites) ---------- */
export const isSpacesRest = (rest) => ['/household', '/spaces', '/invites', '/notifications']
  .some((p) => rest === p || rest.startsWith(p + '/'));
export function handleSpaces(db, userId, method, rest, body = {}, lang = 'en') { /* loop58: reader language */
  ensureSpacesTables(db);
  const ok = (json, status = 200) => ({ status, json });
  const err = (code, status = 400) => ({ status, json: { error: code } });
  let m;
  if (rest === '/household' && method === 'GET') return ok(workspaceSummary(db, userId, lang));
  if ((m = rest.match(/^\/household\/([A-Za-z0-9_-]+)\/rename$/)) && method === 'POST') {
    if (Object.keys(body).some((k) => k !== 'name')) return err('invalid_name'); /* loop69 */
    const r = renameHousehold(db, userId, m[1], body.name);
    /* loop131: invalid_name answered 403 (a validation failure
       dressed as a permission failure). */
    return !r ? err('household_not_found', 404) : r.error ? err(r.error, r.error === 'forbidden_role' ? 403 : 400) : ok(r);
  }
  if ((m = rest.match(/^\/household\/([A-Za-z0-9_-]+)\/members$/)) && method === 'POST') {
    if (Object.keys(body).some((k) => k !== 'remove')) return err('invalid_member'); /* loop69 */
    const r = removeHouseholdMember(db, userId, m[1], body.remove);
    return !r ? err('household_not_found', 404)
      : r.error ? err(r.error, r.error === 'member_not_found' ? 404 : r.error === 'forbidden_role' ? 403 : 400) : ok(r); /* loop131 */
  }
  if (rest === '/spaces' && method === 'POST') {
    const r = createSpace(db, userId, body);
    return r.error ? err(r.error, r.error === 'household_not_found' ? 404 : r.error === 'forbidden_role' ? 403 : 400) : ok(r, 201);
  }
  if ((m = rest.match(/^\/spaces\/([A-Za-z0-9_-]+)$/))) {
    if (method === 'GET') { const r = getSpace(db, userId, m[1]); return r ? ok(r) : err('space_not_found', 404); }
    if (method === 'POST') {
      const r = updateSpace(db, userId, m[1], body);
      return !r ? err('space_not_found', 404) : r.error ? err(r.error, r.error === 'owner_only' ? 403 : 400) : ok(r);
    }
    if (method === 'DELETE') { const r = deleteSpace(db, userId, m[1]); return !r ? err('space_not_found', 404) : r.error ? err(r.error, r.error === 'owner_only' ? 403 : 400) : ok(r); }
  }
  if ((m = rest.match(/^\/spaces\/([A-Za-z0-9_-]+)\/rollback$/)) && method === 'POST') {
    const r = rollbackSpace(db, userId, m[1], body.versionId);
    return !r ? err('space_not_found', 404) : r.error ? err(r.error, r.error === 'version_not_found' ? 404 : 400) : ok(r); /* loop131 */
  }
  if (rest === '/invites' && method === 'GET') return ok(listInvitesForUser(db, userId));
  if (rest === '/invites' && method === 'POST') {
    const r = createInvite(db, userId, body);
    return r.error ? err(r.error, r.error === 'scope_not_found' || r.error === 'user_not_found' ? 404 : r.error === 'blocked' ? 403 : 400) : ok(r, 201); /* loopnight116 */
  }
  if ((m = rest.match(/^\/invites\/([A-Za-z0-9_-]+)$/)) && method === 'POST') {
    /* loop69 P3: action:123 / unknown fields were masked by
       invite_not_found; a stated action must be a known verb. */
    if (Object.keys(body).some((k) => k !== 'action')
        || !['accept', 'decline', 'approve', 'reject', 'revoke', 'resend'].includes(body.action))
      return err('invalid_action');
    const r = decideInvite(db, userId, m[1], body.action);
    return !r ? err('invite_not_found', 404) : r.error ? err(r.error, r.error === 'forbidden_role' || r.error === 'blocked' ? 403 : 400) : ok(r); /* loopnight116 */
  }
  if (rest === '/notifications/unread' && method === 'GET') {
    /* loopcont13: count-only face for the sidebar badge — the list
       face ships 30 rows the badge never reads. Same ledger, same
       count as the workspace title. */
    const unread = db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM bw_notifications WHERE user_id=? AND read_at IS NULL GROUP BY kind, CASE WHEN kind IN (\'task_done\',\'task_failed\') THEN \'\' ELSE ref_id END, title)').get(userId).n;
    return ok({ unread });
  }
  if (rest === '/notifications' && method === 'GET') {
    const notifications = listNotifications(db, userId, 30, lang);
    /* loopnight27: unread counted only the latest-30 page. */
    const unread = db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM bw_notifications WHERE user_id=? AND read_at IS NULL GROUP BY kind, CASE WHEN kind IN (\'task_done\',\'task_failed\') THEN \'\' ELSE ref_id END, title)').get(userId).n;
    return ok({ notifications, unread });
  }
  if (rest === '/notifications/read' && method === 'POST') {
    /* loop131: mark-all also swallowed notifications that arrived
       after the list was loaded — never seen, already read. The
       client now bounds it to the newest row it actually showed;
       an unbounded call (old shell) keeps the old behaviour. */
    /* loop68 P2: a stated-but-invalid bound (before:"123"/true/-5,
       ids:"x") silently fell through to MARK-ALL-READ — notifications
       the caller never saw lost their unread state (same widening
       class as loop67 KB scope; unread was 14 on the test account,
       so this was unit-proven, not live-fired). Stated bounds must
       be valid; omitted bounds keep the old-shell mark-all. */
    if (Object.keys(body).some((k) => !['before', 'ids'].includes(k))
        || (body.before !== undefined
            && (typeof body.before !== 'number' || !Number.isInteger(body.before) || body.before <= 0
                /* loop118: a far-future bound marked rows that arrived
                   after the list painted (never seen) read — the bound
                   is the newest SHOWN row, so it cannot be future. */
                || body.before > Date.now() + 60000))
        || (body.ids !== undefined
            && (!Array.isArray(body.ids) || body.ids.length > 100
                || body.ids.some((x) => typeof x !== 'string' || x.length > 80))))
      return err('invalid_read_bound');
    const before131 = typeof body.before === 'number' && body.before > 0 ? body.before : null;
    /* loopcont13: a notification arriving after the paint in the SAME
       millisecond as the newest shown row was still swallowed by
       created_at<=before. The client now also sends the shown ids:
       everything older than the newest shown row marks (mark-all
       still reaches past the 30-row page), same-ms rows mark only
       when they were actually shown. */
    const shown13 = Array.isArray(body.ids)
      ? [...new Set(body.ids.filter(Boolean))] : null; /* loop68/118: entries shape-checked above */
    if (before131 && shown13) {
      const ph13 = shown13.length ? shown13.map(() => '?').join(',') : "''";
      db.prepare(`UPDATE bw_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL
        AND (created_at<? OR (created_at=? AND id IN (${ph13})))`)
        .run(Date.now(), userId, before131, before131, ...shown13);
    } else if (before131) {
      db.prepare('UPDATE bw_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND created_at<=?')
        .run(Date.now(), userId, before131);
    } else if (shown13) {
      /* loop68 P2: stated ids without before were ignored and
         EVERYTHING marked read. Mark exactly the stated ids. */
      if (shown13.length) {
        const ph68 = shown13.map(() => '?').join(',');
        db.prepare(`UPDATE bw_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL AND id IN (${ph68})`)
          .run(Date.now(), userId, ...shown13);
      }
    } else {
      db.prepare('UPDATE bw_notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').run(Date.now(), userId);
    }
    const unread13 = db.prepare('SELECT COUNT(*) AS n FROM (SELECT 1 FROM bw_notifications WHERE user_id=? AND read_at IS NULL GROUP BY kind, CASE WHEN kind IN (\'task_done\',\'task_failed\') THEN \'\' ELSE ref_id END, title)').get(userId).n;
    return ok({ ok: true, unread: unread13 }); /* loopcont13: badge settles from the same answer */
  }
  return null;
}
