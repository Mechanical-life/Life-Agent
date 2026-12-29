// External apps in the workspace (2026-12-13, Liam): Telegram /
// WhatsApp / WeChat / QQ / Douyin / TikTok / Instagram /
// Facebook as a catalog inside My Space. Nothing is bundled into
// MLF-Ai and nothing is repackaged, re-signed or modified.
//
// Package policy (one-tap download/install from the catalog):
// - Hosted here ONLY where redistribution is allowed and the package
//   was obtained from the official source and signature-checked:
//   Telegram's official direct APK (org.telegram.messenger.web,
//   GPL-3.0 client) fetched from telegram.org, cert SHA-256 pinned
//   below, file SHA-256 shown in the catalog. Updates replace the
//   file only when the signer cert still matches the pin.
// - Official direct APK link where the vendor offers one but does
//   not license redistribution (WhatsApp): one tap downloads the
//   vendor's own file from the vendor's domain.
// - Official download page otherwise (WeChat, QQ, Douyin, TikTok,
//   Instagram, Facebook). Split bundles the user obtained
//   themselves install via an SAI-style split installer into
//   MLF-Ai 空间 — we never mirror split bundles, and no catalog
//   app requires GMS or Google Play (web fallback where listed).
//
// Install route: the downloaded APK is imported into the device
// virtual space (MLF-Ai 空间 deep link mlfspace://app/<pkg>), or
// the app is used as a web session in the internal browser where a
// real web client exists. Login happens on the device / in the
// user's own browser session only; this server stores no account
// credentials and no session data — only catalog state the user
// confirms (downloaded / in-space / removed, reported storage),
// AI action requests awaiting approval, and an audit log.
//
// AI action tiers: open/read = auto (audit only), draft = approval
// in the workspace, send/post/delete = explicit approval every
// time. No credential extraction, no mass automation: per-user
// daily caps below, and execution stays in the Life internal space on the user's
// device (persistent WebView session; never the framework's
// generic browser profile, which is a different login).
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopnight27 */
import { cmpSemver } from './semver.js';
import { ensureExtAppsTables } from './schema-registry.js'; /* decouple D8: DDL in schema-registry */
export { ensureExtAppsTables };

export const EXT_APPS = [
  {
    id: 'telegram', builtin: true, route: 'builtin', name: 'Telegram', pkg: 'org.telegram.messenger.web',
    playPkg: 'org.telegram.messenger',
    officialUrl: 'https://telegram.org/android',
    download: {
      kind: 'hosted', url: '/ext-apps/telegram-13.4.6.apk',
      versionName: '13.4.6', versionCode: 74219, sizeBytes: 98112194,
      sha256: 'aea96bd8cbd9149009215cace1f98665e52b7d46967ca2e1a29e57967a241520',
      certSha256: '49c1522548ebacd46ce322b6fd47f6092bb745d0f88082145caf35e14dcc38e1',
      source: 'telegram.org',
    },
    webUrl: 'https://web.telegram.org/', webKind: 'full',
    ai: { open: 'web', read: 'web', draft: 'queue', send: 'queue' },
    limit: 'limitTelegram',
  },
  {
    id: 'whatsapp', builtin: true, route: 'builtin', name: 'WhatsApp', pkg: 'com.whatsapp',
    officialUrl: 'https://www.whatsapp.com/android/',
    download: {
      kind: 'official-apk', url: 'https://www.whatsapp.com/android/current/WhatsApp.apk',
      source: 'whatsapp.com',
    },
    webUrl: 'https://web.whatsapp.com/', webKind: 'full',
    ai: { open: 'web', read: 'web', draft: 'queue', send: 'queue' },
    limit: 'limitWhatsapp',
  },
  {
    id: 'wechat', builtin: true, route: 'builtin', name: '微信 WeChat', pkg: 'com.tencent.mm',
    officialUrl: 'https://weixin.qq.com/',
    download: { kind: 'official-page', url: 'https://weixin.qq.com/', source: 'weixin.qq.com' },
    webUrl: null, webKind: 'none',
    ai: { open: 'device', read: 'device', draft: 'queue', send: 'queue' },
    limit: 'limitWechat',
  },
  {
    id: 'qq', builtin: true, route: 'builtin', name: 'QQ', pkg: 'com.tencent.mobileqq',
    officialUrl: 'https://im.qq.com/download/',
    download: { kind: 'official-page', url: 'https://im.qq.com/download/', source: 'im.qq.com' },
    webUrl: null, webKind: 'none',
    ai: { open: 'device', read: 'device', draft: 'queue', send: 'queue' },
    limit: 'limitQq',
  },
  {
    id: 'douyin', name: '抖音 Douyin', pkg: 'com.ss.android.ugc.aweme',
    officialUrl: 'https://www.douyin.com/download',
    download: { kind: 'official-page', url: 'https://www.douyin.com/download', source: 'douyin.com' },
    webUrl: 'https://www.douyin.com/', webKind: 'view',
    ai: { open: 'web', read: 'web', draft: 'queue', send: 'queue' },
    limit: 'limitDouyin',
  },
  {
    id: 'tiktok', name: 'TikTok', pkg: 'com.zhiliaoapp.musically',
    officialUrl: 'https://www.tiktok.com/download',
    download: { kind: 'official-page', url: 'https://www.tiktok.com/download', source: 'tiktok.com' },
    webUrl: 'https://www.tiktok.com/', webKind: 'view', route: 'web', frameDenied: true, deepLink: 'snssdk1233://',
    ai: { open: 'web', read: 'web', draft: 'queue', send: 'queue' },
    limit: 'limitTiktok',
  },
  {
    id: 'instagram', name: 'Instagram', pkg: 'com.instagram.android',
    officialUrl: 'https://www.instagram.com/',
    download: { kind: 'official-page', url: 'https://www.instagram.com/', source: 'instagram.com' },
    webUrl: 'https://www.instagram.com/', webKind: 'full', route: 'web', frameDenied: true, deepLink: 'instagram://app',
    ai: { open: 'web', read: 'web', draft: 'queue', send: 'queue' },
    limit: 'limitInstagram',
  },
  {
    id: 'facebook', name: 'Facebook', pkg: 'com.facebook.katana',
    officialUrl: 'https://www.facebook.com/',
    download: { kind: 'official-page', url: 'https://www.facebook.com/', source: 'facebook.com' },
    webUrl: 'https://www.facebook.com/', webKind: 'full', route: 'web', frameDenied: true, deepLink: 'fb://feed',
    ai: { open: 'web', read: 'web', draft: 'queue', send: 'queue' },
    limit: 'limitFacebook',
  },
];

// No GMS / YouTube / Google Play in the default catalog (Liam
// 2026-12-13): Google apps are skipped, nothing here needs GMS.
// Variant matrix per device profile + auto-swap guardrails. The AI
// may choose an alternate verified variant when a version/device
// proves incompatible: official signature only, user approval card
// naming version + reason, max 3 attempts, every attempt audited,
// rollback (remove from space) on launch failure, never loop, and
// nothing below the security floor without an explicit warning.
export const EXT_VARIANTS = {
  telegram: [
    { variant: 'official-direct', arch: 'arm64-v8a', dpi: 'nodpi', minAndroid: 6, source: 'hosted', floor: '13.0' },
  ],
};
export const EXT_MAX_INSTALL_ATTEMPTS = 3;

export const extAppById = (id) => EXT_APPS.find((a) => a.id === String(id || '')) || null;

export const EXT_ACTION_KINDS = ['open', 'read', 'draft', 'send', 'post', 'delete', 'install'];
// Tier per kind: auto = runs/audits immediately, approve = workspace
// approval, explicit = fresh approval every single time (never
// remembered, never promoted).
export const extActionTier = (kind) => (
  kind === 'open' || kind === 'read' ? 'auto'
    : kind === 'draft' ? 'approve' : 'explicit');
/* loopnight27: open/read were uncapped — each mints an action+audit
   row, so the auto tier was an unbounded write loop. */
export const EXT_DAILY_CAPS = { open: 200, read: 200, draft: 50, send: 20, post: 20, delete: 10, install: 10 };
export const EXT_STATUSES = ['none', 'downloaded', 'in_space', 'web', 'removed'];

const id = (p) => `${p}_${randomBytes(9).toString('base64url')}`;
const clean = (v, max) => (typeof v === 'string'
  ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');

export const EXT_PENDING_TTL_MS = 10 * 60 * 1000;
export const EXT_APPROVED_TTL_MS = 5 * 60 * 1000;
export const extActionDigest = (appId, kind, target, text) =>
  createHash('sha256').update([appId, kind, target, text].join('\n')).digest('hex');
// Lazy expiry: pending/approved/claimed past expires_at become
// expired (fail closed, audited, dispatch resolved). Returns count.
export function expireExtActions(db, userId, now = Date.now()) {
  ensureExtAppsTables(db);
  const rows = db.prepare(`SELECT * FROM bw_ext_app_actions WHERE user_id=?
    AND status IN ('pending','approved','claimed')
    AND expires_at IS NOT NULL AND expires_at < ?`).all(userId, now);
  for (const r of rows) {
    /* loopnight27: a claimed action past expiry may already have
       executed on the device — calling it "expired" invites a
       duplicate resend. It lands as unknown, like a device report. */
    const st = r.status === 'claimed' ? 'unknown' : 'expired';
    db.prepare('UPDATE bw_ext_app_actions SET status=?, decided_at=? WHERE id=?').run(st, now, r.id);
    audit(db, userId, r.app_id, `action_${r.kind}_${st}`, r.target);
    resolveLinkedDispatch(db, userId, r.id, 'failed', st);
  }
  return rows.length;
}
function resolveLinkedDispatch(db, userId, actionId, status, result) {
  try {
    const rows = db.prepare(`SELECT id FROM p69_dispatch WHERE user_id=? AND kind='ext_app_action'
      AND status='pending' AND payload_json LIKE ? ESCAPE '\\'`).all(userId, `%"actionId":"${String(actionId).replace(/[\\%_]/g, (c) => '\\' + c)}"%`); /* loopnight13: _/% in an id matched other actions */
    for (const r of rows) {
      db.prepare('UPDATE p69_dispatch SET status=?,result=?,updated_at=? WHERE id=?')
        .run(status, String(result || '').slice(0, 200), Date.now(), r.id);
    }
  } catch { /* dispatch table may not exist in unit contexts */ }
}
function audit(db, userId, appId, action, detail = '') {
  try {
    db.prepare('INSERT INTO bw_ext_app_audit (user_id,app_id,action,detail,created_at) VALUES (?,?,?,?,?)')
      .run(userId, appId || '', action, String(detail).slice(0, 200), Date.now());
  } catch { /* audit never breaks the op */ }
}

function catalogView(db, userId) {
  ensureExtAppsTables(db);
  const rows = db.prepare('SELECT * FROM bw_ext_apps WHERE user_id = ?').all(userId);
  const byId = Object.fromEntries(rows.map((r) => [r.app_id, r]));
  return EXT_APPS.map((a) => {
    const st = byId[a.id];
    const status = st?.status || 'none';
    const installedVersion = st?.installed_version || '';
    /* loopnight27: != offered a downgrade as an "update" when the
       installed build was newer than the catalog pin. */
    const updateAvailable = Boolean(
      a.download.versionName && installedVersion
      && cmpSemver(installedVersion, a.download.versionName) < 0
      && status === 'in_space');
    // Launcher contract (icon grid): tap = primary honest action for
    // the confirmed state, longPress = manage-sheet action ids.
    // No catalog app requires GMS; package readiness says exactly
    // what a tap can deliver (verified hosted file, vendor APK, or
    // official page + web fallback only).
    const readiness = a.builtin ? 'builtin'
      : a.route === 'web' ? 'web_version'
      : a.download.kind === 'hosted' ? 'hosted_verified'
      : a.download.kind === 'official-apk' ? 'official_apk_unpinned'
      : 'official_page_only';
    let tap;
    if (a.builtin) tap = 'open_builtin';
    else if (a.route === 'web') tap = 'open_web';
    else if (status === 'in_space') tap = 'open_space';
    else if (status === 'downloaded') tap = 'install_to_space';
    else if (a.download.kind === 'hosted' || a.download.kind === 'official-apk') tap = 'download';
    else if (a.webUrl) tap = 'open_web';
    else tap = 'open_official';
    const longPress = a.builtin
      ? ['open_builtin', 'official_page']
      : a.route === 'web'
      ? ['open_web', 'open_external', 'open_installed', 'official_page']
      : [
      ...(status === 'in_space' ? ['open_space'] : []),
      ...(a.webUrl ? ['open_web'] : []),
      ...(status !== 'in_space' ? ['download', 'install_to_space'] : []),
      ...(updateAvailable ? ['update'] : []),
      'mark_downloaded', 'mark_in_space',
      ...(status !== 'none' && status !== 'removed' ? ['remove'] : []),
      'official_page',
    ];
    return {
      ...a, needsGms: false, gmsRequired: false, readiness,
      spaceUrl: `mlfspace://app/${a.pkg}`,
      state: {
        status, installedVersion,
        storageBytes: st?.storage_bytes || 0,
        updatedAt: st?.updated_at || null,
        updateAvailable,
        source: st ? 'user_confirmed' : 'none', verified: false,
      },
      launcher: {
        tap, longPress, promptGms: false,
        badge: a.builtin ? 'builtin'
          : updateAvailable ? 'update'
          : status === 'in_space' ? 'installed'
          : status === 'downloaded' ? 'downloaded'
          : status === 'web' ? 'web' : null,
      },
    };
  });
}
function actionRow(r) {
  return {
    id: r.id, appId: r.app_id, kind: r.kind, tier: r.tier, target: r.target,
    text: r.text, status: r.status, source: r.source,
    createdAt: r.created_at, decidedAt: r.decided_at, doneAt: r.done_at,
    expiresAt: r.expires_at || null, claimedAt: r.claimed_at || null,
    deviceId: r.device_id || '', result: r.result || '',
    digest: r.digest ? r.digest.slice(0, 12) : '',
  };
}
export function extAppsSummary(db, userId) {
  ensureExtAppsTables(db);
  expireExtActions(db, userId);
  /* loopnight27: pending approvals were the newest-30 window — 30
     auto open/read rows pushed a pending send out of the approval
     list until it expired. Open actions always ride first. */
  const open = db.prepare(`SELECT * FROM bw_ext_app_actions WHERE user_id = ?
    AND status IN ('pending','approved','claimed') ORDER BY created_at ASC LIMIT 50`).all(userId);
  const recent = db.prepare(
    'SELECT * FROM bw_ext_app_actions WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
  ).all(userId);
  const seenAct = new Set();
  const actions = [...open, ...recent].filter((r) => !seenAct.has(r.id) && seenAct.add(r.id)).map(actionRow);
  const auditRows = db.prepare(
    'SELECT app_id, action, detail, created_at FROM bw_ext_app_audit WHERE user_id = ? ORDER BY created_at DESC LIMIT 30',
  ).all(userId).map((r) => ({
    appId: r.app_id, action: r.action, detail: r.detail, createdAt: r.created_at,
  }));
  return { apps: catalogView(db, userId), gms: null, variants: EXT_VARIANTS, maxInstallAttempts: EXT_MAX_INSTALL_ATTEMPTS, actions, audit: auditRows };
}

export function setExtAppState(db, userId, appId, patch = {}) {
  ensureExtAppsTables(db);
  const app = extAppById(appId);
  if (!app) return { error: 'app_not_found' };
  const status = EXT_STATUSES.includes(patch.status) ? patch.status : null;
  if (!status) return { error: 'invalid_status' };
  /* loop68 P3: installedVersion:123 dropped to '' (kept old version)
     and storageBytes:"abc" to 0 (kept old bytes) behind a 200. */
  if ((patch.installedVersion !== undefined && typeof patch.installedVersion !== 'string')
      || (patch.storageBytes !== undefined
          && (typeof patch.storageBytes !== 'number' || !Number.isFinite(patch.storageBytes)
              || patch.storageBytes < 0)))
    return { error: 'invalid_state' };
  const version = clean(patch.installedVersion, 40);
  const storage = Number.isFinite(Number(patch.storageBytes))
    ? Math.max(0, Math.min(64 * 1024 * 1024 * 1024, Math.floor(Number(patch.storageBytes)))) : 0;
  const now = Date.now();
  db.prepare(`INSERT INTO bw_ext_apps (user_id,app_id,status,installed_version,storage_bytes,updated_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id,app_id) DO UPDATE SET status=excluded.status,
      installed_version=CASE WHEN excluded.installed_version='' THEN bw_ext_apps.installed_version ELSE excluded.installed_version END,
      storage_bytes=CASE WHEN excluded.storage_bytes=0 THEN bw_ext_apps.storage_bytes ELSE excluded.storage_bytes END,
      updated_at=excluded.updated_at`)
    .run(userId, app.id, status, status === 'removed' ? '' : version,
      status === 'removed' ? 0 : storage, now);
  if (status === 'removed') {
    db.prepare("UPDATE bw_ext_apps SET installed_version='', storage_bytes=0 WHERE user_id=? AND app_id=?")
      .run(userId, app.id);
  }
  audit(db, userId, app.id, `state_${status}`, version);
  return { ok: true, apps: catalogView(db, userId), gms: null };
}

export function createExtAction(db, userId, input = {}, source = 'workspace') {
  ensureExtAppsTables(db);
  const app = extAppById(input.appId);
  if (!app) return { error: 'app_not_found' };
  const kind = EXT_ACTION_KINDS.includes(input.kind) ? input.kind : null;
  if (!kind) return { error: 'invalid_kind' };
  const tier = extActionTier(kind);
  /* loopnight27: target is shown on the approval card (bidi-clean
     like other names); text keeps its line breaks — clean() turned
     a multi-line send/post into one line, so what was approved was
     not what the user wrote. Other controls still stripped. */
  const target = cleanDisplayName(input.target, 200);
  const text = typeof input.text === 'string'
    ? truncateChars(input.text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ').trim(), 4000) : '';
  if ((kind === 'send' || kind === 'post' || kind === 'draft') && !text) {
    return { error: 'text_required' };
  }
  if (kind === 'delete' && !target) return { error: 'target_required' };
  if (kind === 'install') {
    // Auto version-swap guardrail: at most 3 install attempts per
    // app per day, each one a fresh explicit approval naming the
    // chosen variant/version + reason in target; never loop.
    if (!target) return { error: 'target_required' };
    const since = Date.now() - 24 * 3600 * 1000;
    const attempts = db.prepare(
      "SELECT COUNT(*) AS n FROM bw_ext_app_actions WHERE user_id=? AND app_id=? AND kind='install' AND created_at>?",
    ).get(userId, app.id, since).n;
    if (attempts >= EXT_MAX_INSTALL_ATTEMPTS) return { error: 'attempt_limit', cap: EXT_MAX_INSTALL_ATTEMPTS };
  }
  // No mass automation: hard per-user daily caps on write kinds.
  const cap = EXT_DAILY_CAPS[kind];
  if (cap) {
    const since = Date.now() - 24 * 3600 * 1000;
    const n = db.prepare(
      'SELECT COUNT(*) AS n FROM bw_ext_app_actions WHERE user_id=? AND kind=? AND created_at>?',
    ).get(userId, kind, since).n;
    if (n >= cap) return { error: 'daily_cap', cap };
  }
  const now = Date.now();
  // Auto tier never queues. A framework call already passed its
  // approval card (parked tool), so it lands approved; a workspace
  // request waits for the user's explicit tap. Either way nothing
  // is sent server-side — execution is device/web-session only.
  const status = tier === 'auto' ? 'done'
    : source === 'framework' ? 'approved' : 'pending';
  const row = {
    id: id('exa'), user_id: userId, app_id: app.id, kind, tier, target, text,
    status, source, created_at: now,
    decided_at: status === 'pending' ? null : now,
    done_at: status === 'done' ? now : null,
    expires_at: status === 'pending' ? now + EXT_PENDING_TTL_MS
      : status === 'approved' ? now + EXT_APPROVED_TTL_MS : null,
    digest: extActionDigest(app.id, kind, target, text),
  };
  db.prepare(`INSERT INTO bw_ext_app_actions
    (id,user_id,app_id,kind,tier,target,text,status,source,created_at,decided_at,done_at,expires_at,digest)
    VALUES (@id,@user_id,@app_id,@kind,@tier,@target,@text,@status,@source,@created_at,@decided_at,@done_at,@expires_at,@digest)`)
    .run(row);
  audit(db, userId, app.id, `action_${kind}_${status}`, target);
  // Device approval return: surface pending/approved packets in the
  // existing device dispatch panel (notification only, no payload
  // credentials ever — target + kind only, text stays in workspace).
  if (status !== 'done') {
    try {
      db.prepare(`INSERT INTO p69_dispatch (id,user_id,device_id,kind,title,payload_json,status,created_at,updated_at)
        VALUES (?,?,?,'ext_app_action',?,?,'pending',?,?)`)
        .run(id('dsp'), userId, '', `${app.name}: ${kind}`,
          JSON.stringify({ appId: app.id, actionId: row.id, kind, tier, execution: app.webUrl ? 'life_space' : 'device', spaceUrl: `mlfspace://app/${app.id}?action=${row.id}` }), now, now);
    } catch { /* p69 tables may not exist yet in unit contexts */ }
  }
  return {
    action: actionRow(row),
    app: { id: app.id, name: app.name, webUrl: app.webUrl, spaceUrl: `mlfspace://app/${app.id}?action=${row.id}` },
    // Life-space session only: the device WebView cookies are the
    // login the user sees in My Space. The framework generic
    // browser has a separate profile and must not be used here.
    execution: app.webUrl ? 'life_space' : 'device',
    session: app.webUrl ? 'life_internal_space' : 'device_app',
  };
}

export function decideExtAction(db, userId, actionId, decision, opts = {}) {
  ensureExtAppsTables(db);
  expireExtActions(db, userId);
  const row = db.prepare('SELECT * FROM bw_ext_app_actions WHERE id=? AND user_id=?')
    .get(String(actionId || ''), userId);
  if (!row) return null;
  const now = Date.now();
  const result = clean(opts.result, 200);
  const deviceId = clean(opts.deviceId, 80);
  const set = (status, extra = '', params = []) => {
    db.prepare(`UPDATE bw_ext_app_actions SET status=?, decided_at=? ${extra} WHERE id=?`)
      .run(status, now, ...params, row.id);
    audit(db, userId, row.app_id, `action_${row.kind}_${status}`,
      [row.target, deviceId ? `device=${deviceId}` : '', result].filter(Boolean).join(' ').slice(0, 200));
    if (['done', 'rejected', 'revoked'].includes(status)) {
      resolveLinkedDispatch(db, userId, row.id, status === 'done' ? 'done' : 'rejected', status);
    }
    if (['failed', 'unknown'].includes(status)) {
      resolveLinkedDispatch(db, userId, row.id, 'failed', status);
    }
    return { action: actionRow(db.prepare('SELECT * FROM bw_ext_app_actions WHERE id=?').get(row.id)) };
  };
  if (decision === 'approve') {
    if (row.status !== 'pending') return { error: 'action_not_pending' };
    return set('approved', ', expires_at=?', [now + EXT_APPROVED_TTL_MS]);
  }
  if (decision === 'reject') {
    if (row.status !== 'pending') return { error: 'action_not_pending' };
    return set('rejected');
  }
  if (decision === 'revoke') {
    // Revocation blocks pending/approved work; once claimed the
    // effect may already be in flight, so it must finish as
    // done/failed/unknown instead of pretending it never ran.
    if (!['pending', 'approved'].includes(row.status)) return { error: 'action_not_revocable' };
    return set('revoked');
  }
  if (decision === 'claim') {
    if (row.status !== 'approved') return { error: 'action_not_approved' };
    return set('claimed', ', claimed_at=?, device_id=?, expires_at=?',
      [now, deviceId, now + EXT_APPROVED_TTL_MS]);
  }
  if (['done', 'failed', 'unknown'].includes(decision)) {
    if (!['approved', 'claimed'].includes(row.status)) return { error: 'action_not_approved' };
    // A claimed action reports from its claiming device when one is named.
    if (row.status === 'claimed' && row.device_id && deviceId && row.device_id !== deviceId) {
      return { error: 'device_mismatch' };
    }
    return set(decision, ', done_at=?, result=?', [now, result || (decision === 'done' ? 'user_reported' : decision)]);
  }
  return { error: 'invalid_decision' };
}

/* ---------- hosted-gateway dispatch (/agent/hosted/ext-apps) ---------- */
export const isExtAppsRest = (rest) => rest === '/ext-apps' || rest.startsWith('/ext-apps/');
export function handleExtApps(db, userId, method, rest, body = {}) {
  ensureExtAppsTables(db);
  const ok = (json, status = 200) => ({ status, json });
  const err = (code, status = 400) => ({ status, json: { error: code } });
  let m;
  if (rest === '/ext-apps' && method === 'GET') return ok(extAppsSummary(db, userId));
  if ((m = rest.match(/^\/ext-apps\/([a-z]+)\/state$/)) && method === 'POST') {
    const r = setExtAppState(db, userId, m[1], body);
    return r.error ? err(r.error, r.error === 'app_not_found' ? 404 : 400) : ok(r);
  }
  if (rest === '/ext-apps/actions' && method === 'POST') {
    const r = createExtAction(db, userId, body, 'workspace');
    return r.error ? err(r.error, r.error === 'daily_cap' ? 429 : 400) : ok(r, 201);
  }
  if (rest === '/ext-apps/attempt' && method === 'POST') {
    const appId = clean(body.appId, 40);
    const outcome = ['installed', 'launch_ok', 'launch_failed', 'rolled_back', 'failed'].includes(body.outcome)
      ? body.outcome : null;
    if (!appId || !outcome) return err('invalid_attempt');
    if (!extAppById(appId)) return err('app_not_found', 404);
    /* loopnight27: attempt reports were an unbounded audit-write. */
    const attN = db.prepare(`SELECT COUNT(*) AS n FROM bw_ext_app_audit WHERE user_id=?
      AND action LIKE 'attempt_%' AND created_at>?`).get(userId, Date.now() - 86400000).n;
    if (attN >= 100) return err('daily_cap', 429);
    audit(db, userId, appId, `attempt_${outcome}`, clean(body.detail, 200));
    return ok({ ok: true });
  }
  if ((m = rest.match(/^\/ext-apps\/actions\/([A-Za-z0-9_-]+)$/)) && method === 'GET') {
    expireExtActions(db, userId);
    const row = db.prepare('SELECT * FROM bw_ext_app_actions WHERE id=? AND user_id=?').get(m[1], userId);
    if (!row) return err('action_not_found', 404);
    const app = extAppById(row.app_id);
    return ok({ action: actionRow(row), app: app ? { id: app.id, name: app.name, webUrl: app.webUrl } : null,
      execution: app && app.webUrl ? 'life_space' : 'device',
      spaceUrl: app ? `mlfspace://app/${app.id}?action=${row.id}` : null });
  }
  if ((m = rest.match(/^\/ext-apps\/actions\/([A-Za-z0-9_-]+)$/)) && method === 'POST') {
    const r = decideExtAction(db, userId, m[1], String(body.decision || ''), { result: body.result, deviceId: body.deviceId });
    return !r ? err('action_not_found', 404) : r.error ? err(r.error) : ok(r);
  }
  return null;
}

/* ---------- internal face for the framework tool ----------
 * Loopback + shared secret (same discipline as shop-internal),
 * fail-closed when unconfigured. Identity is uid + fwBotId checked
 * against hosted_bots, so a tool call can only touch its own
 * user's catalog/actions. */
export const EXT_APPS_INTERNAL_PREFIX = '/internal/ext-apps';
const isLoopback = (addr) => ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(String(addr || ''));
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};
export function createExtAppsInternal({ db, cfg } = {}) {
  const send = (res, code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  };
  async function readBody(req) {
    const chunks = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > 64 * 1024) return null; chunks.push(c); }
    /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }
  return async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    if (!cfg.shopInternalSecret) return send(res, 404, { ok: false, error: 'not_found' });
    if (!isLoopback(req.socket?.remoteAddress)) return send(res, 403, { ok: false, error: 'forbidden' });
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) {
      return send(res, 401, { ok: false, error: 'unauthorized' });
    }
    const body = req.method === 'POST' ? await readBody(req) : {};
    if (body === null) return send(res, 400, { ok: false, error: 'invalid_json' });
    const uid = Number(body.uid);
    const fwBotId = String(body.fwBotId || '');
    const bot = Number.isInteger(uid) && uid > 0 && fwBotId
      ? db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id=? AND fw_bot_id=?').get(uid, fwBotId)
      : null;
    if (!bot) return send(res, 403, { ok: false, error: 'user_invalid' });
    if (req.method === 'POST' && url.pathname === `${EXT_APPS_INTERNAL_PREFIX}/catalog`) {
      return send(res, 200, { ok: true, ...extAppsSummary(db, uid) });
    }
    if (req.method === 'POST' && url.pathname === `${EXT_APPS_INTERNAL_PREFIX}/action`) {
      const r = createExtAction(db, uid, body, 'framework');
      if (r.error) return send(res, r.error === 'daily_cap' ? 429 : 400, { ok: false, error: r.error, cap: r.cap });
      return send(res, 201, { ok: true, ...r });
    }
    if (req.method === 'POST' && url.pathname === `${EXT_APPS_INTERNAL_PREFIX}/state`) {
      const r = setExtAppState(db, uid, body.appId, body);
      if (r.error) return send(res, 400, { ok: false, error: r.error });
      return send(res, 200, { ok: true, apps: r.apps });
    }
    return send(res, 404, { ok: false, error: 'not_found' });
  };
}
