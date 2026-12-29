// community DM E2EE user surface + directory/mailbox API (T-35 phase 3).
// Design source of truth: goals/bot-work-site-group/hidden_files/t35-community-design.md sections 3.2/4/11.
// Pages only do the shell and device management (server-rendered); all encryption/decryption happens in the browser in public/e2ee-dm.js +
// public/e2ee-core.js; private keys never pass through this file. The APIs all require sign-in + a handle;
// the directory is rate-limited per account (E9); WS only pushes {type:'dm'} signals, and bodies fetch ciphertext over HTTP (section 3.2).
import { createHash } from 'node:crypto';
import { page, rv, esc, ASSET_V } from './chrome.js'; /* loopnight47: e2ee-dm.js was pinned ?v=loopnight25 while ASSET_V moved on */
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { pick } from './i18n.js';
import { audit } from './db.js';
import { getProfile, profileByHandle, isActiveUser, createReport } from './community.js';
import { capMap } from './client-ip.js';
import { loginGateUrl } from './next-url.js'; /* loopnight101 */
import { notify } from './spaces.js'; /* loopnight116 */
import {
  getIdentity, listDevices, registerIdentity, migrateIdentity, registerDevice,
  replenishPrekeys, revokeDevice, fetchBundle, deposit, fetchMailbox, ackMailbox,
  createInvite, listInvitesFor, clearInvitesFor, dismissInvite,
  depositPerMin, depositPairDaily, bundleTargetPerHour, countOneTimeLeft,
} from './e2ee.js';

const C = (ctx) => pick('community', ctx.lang);
const D = (ctx) => C(ctx).dm;
const fmtD = (ts) => bwTs(ts, 'date'); /* loopnight88 */
const shell = (ctx, title, body, extra = {}) => page({ ...ctx, site: 'community', title, body, ...extra });
const b64 = (buf) => (buf == null ? null : Buffer.from(buf).toString('base64url'));
const unb64 = (s) => {
  if (typeof s !== 'string' || !s || s.length > 512) return null;
  try { const b = Buffer.from(s, 'base64url'); return b.length ? b : null; } catch { return null; }
};
const unb64Env = (s) => {
  if (typeof s !== 'string' || !s || s.length > 128 * 1024) return null;
  try { return Buffer.from(s, 'base64url'); } catch { return null; }
};
// Fingerprint uses the same algorithm as the client's e2ee-core.js fingerprintOf (sha256(domain string concatenated with public key), first 8 bytes, hex grouped)
export function fingerprintHex(pub) {
  const h = createHash('sha256').update(Buffer.concat([Buffer.from('BW-E2EE-FP1', 'utf8'), Buffer.from(pub)])).digest();
  return h.subarray(0, 8).toString('hex').toUpperCase().replace(/(.{4})(?=.)/g, '$1 ');
}

function gateUser(ctx) {
  if (!ctx.user) { ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */; return null; }
  if (!isActiveUser(ctx.db, ctx.user.id)) {
    ctx.html(403, shell(ctx, '403', `<div class="narrow" style="padding-top:56px"><div class="card"><p>${esc(C(ctx).writeBlocked)}</p></div></div>`));
    return null;
  }
  return ctx.user;
}
function gateProfile(ctx) {
  const u = gateUser(ctx);
  if (!u) return null;
  const prof = getProfile(ctx.db, u.id);
  if (!prof) { ctx.redirect('/handle'); return null; }
  return prof;
}
const apiUser = (ctx) => {
  if (!ctx.user) { ctx.json(401, { ok: false, error: 'unauthorized' }); return null; }
  if (!isActiveUser(ctx.db, ctx.user.id)) { ctx.json(403, { ok: false, error: 'blocked' }); return null; }
  return ctx.user;
};
const apiFail = (ctx, e) => {
  const map = {
    blocked: [403, 'blocked'], bad_key: [400, 'bad_key'], bad_sig: [400, 'bad_sig'],
    bad_prekey: [400, 'bad_prekey'], exists: [409, 'exists'], gone: [404, 'gone'],
    no_identity: [409, 'no_identity'], already_enabled: [409, 'already_enabled'],
    full: [429, 'mailbox_full'], too_large: [413, 'too_large'],
    rate_limited: [429, 'rate_limited'], too_many_devices: [409, 'too_many_devices'],
  };
  const [status, code] = map[e.message] || [400, 'bad_request'];
  return ctx.json(status, { ok: false, error: code });
};

// Fixed-window token bucket (in-process counting, same discipline as the directory bucket): count within the window, reject over the limit.
function windowBucket(map, key, limit, windowMs) {
  const now = Date.now();
  let b = map.get(key);
  if (!b || now - b.first > windowMs) { b = { first: now, count: 0 }; map.delete(key); map.set(key, b); capMap(map, 20000); } // loopnight14: pair keys were unbounded
  b.count += 1;
  return b.count <= limit;
}

// Directory rate limiting (E9: per-account token bucket, 60 bundle fetches / directory lookups per minute, in-process counting)
const bundleBuckets = new Map();
const bundleRateOk = (userId) => windowBucket(bundleBuckets, userId, 60, 60000);
// Directory target-dimension aggregate rate limit (audit P2-5): aggregated by **target**, summed across requesters, preventing multiple accounts from
// taking turns fetching bundles to exhaust the same victim's OTPKs and force new sessions into degradation. The limit is configured on the HQ surface.
const bundleTargetBuckets = new Map();
const bundleTargetRateOk = (db, targetUserId) =>
  windowBucket(bundleTargetBuckets, targetUserId, bundleTargetPerHour(db), 3600000);
// Deposit rate limiting (audit P1-1): per-sender per-minute rate + per (sender -> receiver) daily quota;
// both limits are configured on the HQ surface (communityE2eeDepositPerMin / ...PairDaily).
const depositBuckets = new Map();
const depositRateOk = (db, fromUserId) =>
  windowBucket(depositBuckets, fromUserId, depositPerMin(db), 60000);
const depositPairBuckets = new Map();
const depositPairOk = (db, fromUserId, toUserId) =>
  windowBucket(depositPairBuckets, `${fromUserId}:${toUserId}`, depositPairDaily(db), 86400000);
/* loopnight25: invites had no rate limit at all and notified on every
   repeat — 20/hour per sender, and only a newly stored row notifies. */
const inviteBuckets = new Map();
const inviteRateOk = (userId) => windowBucket(inviteBuckets, userId, 20, 3600000);
/* loop243: device revoke takes no fields at all on either entry
   (the devices-page form POSTs only the injected _csrf transport
   field, and no client in the tree calls the API entry), but any
   stated field was swallowed and the device was really revoked
   behind the plain redirect / 200 ok -- JSON or form
   confirm:false/"0"/0/null/["yes"]/{}/true, a stated
   keep=/silent=/notify=, a body deviceId naming another device,
   or bracket confirm[]=false / confirm[x]="0" set revoked_at
   and deleted the device's prekeys and undelivered mailbox
   ciphertext with the stated part dropped. Refuse whole
   (baddmdevrevoke243, device kept, prekeys/mailbox untouched)
   after each entry's signed-in/active gate and before the
   revoke, so a signed-out/blocked request and a gone/not-owner
   device leak nothing new; a clean empty body or lone _csrf
   transport field is unchanged on both entries, an already
   revoked device keeps its desired-state answer, and the form
   entry's silent redirect for gone/not-owner is unchanged.
   Non-object/malformed JSON bodies are folded to {} by readBody
   in server.js (outside this tree) and stay indistinguishable
   from empty. */
const badDevRevoke243 = (ctx) =>
  Object.keys(ctx.form || {}).some((k243) => k243 !== '_csrf');

// ================= Pages =================
function dmHomePage(ctx) {
  const u = gateUser(ctx);
  if (!u) return;
  const d = D(ctx);
  const prof = getProfile(ctx.db, u.id);
  if (!prof) {
    // No community handle yet: soften the old hard redirect to /handle
    // (audit 3.7) — the messages page explains itself inline and offers
    // the claim as its primary action, in context.
    const body = `<div class="wrap" style="padding-top:48px">
    <p class="tiny"><a href="/">← ${esc(C(ctx).backHome)}</a></p>
    ${rv(`<h1 style="font-size:clamp(26px,4vw,36px);margin:6px 0 8px">${esc(d.title)}</h1><p class="lede">${esc(d.sub)}</p>`, 0)}
    <div class="card" style="margin-top:20px">
      <h2 class="card-t">${esc(d.needHandleT)}</h2>
      <p class="mut small" style="margin-top:6px">${esc(d.needHandleB)}</p>
      <p style="margin-top:14px"><a class="btn primary" href="/handle">${esc(C(ctx).handleClaim)}</a></p>
    </div>
  </div>`;
    return ctx.html(200, shell(ctx, `${d.title} · Bot Work`, body));
  }
  const db = ctx.db;
  const idn = getIdentity(db, ctx.user.id);
  const invites = listInvitesFor(db, ctx.user.id).map(inv => {
    const from = inv.from_user_id ? getProfile(db, inv.from_user_id) : null;
    return { handle: from ? from.handle : null, createdAt: inv.created_at };
  }).filter(x => x.handle);
  const clientJson = JSON.stringify({
    mode: 'home',
    me: { id: ctx.user.id, handle: prof.handle },
    serverEnabled: Boolean(idn && !idn.revoked_at),
    invites,
    dict: { ...d, declineLbl: C(ctx).groups.decline,
      baddminvitedismiss242: C(ctx).groups.errBadDmInviteDismiss242,
      baddmidentity245: C(ctx).groups.errBadDmIdentity245,
      baddmmailboxack246: C(ctx).groups.errBadDmMailboxAck246,
      baddmdevice247: C(ctx).groups.errBadDmDevice247,
      baddmprekeys248: C(ctx).groups.errBadDmPrekeys248,
      baddmdeposit249: C(ctx).groups.errBadDmDeposit249 }, /* loopnight116: dismiss reuses the groups decline word; loop242/245/246/247/248/249: fetch error code reads dict[code] */
  }).replace(/</g, '\\u003c');
  const body = `<div class="wrap" style="padding-top:48px">
    <p class="tiny"><a href="/">← ${esc(C(ctx).backHome)}</a></p>
    ${rv(`<h1 style="font-size:clamp(26px,4vw,36px);margin:6px 0 8px">${esc(d.title)}</h1><p class="lede">${esc(d.sub)}</p>`, 0)}
    <div data-dm-root>
      <div class="card" style="margin-top:20px"><p class="mut small" style="margin:0">${esc(d.loading)}</p></div>
    </div>
    <noscript><div class="card" style="margin-top:16px"><p class="small">${esc(d.needJs)}</p></div></noscript>
  </div>
  <script>window.__BW_DM=${clientJson};</script>
  <script src="/e2ee-dm.js?v=${ASSET_V}" type="module"></script>`;
  return ctx.html(200, shell(ctx, `${d.title} · Bot Work`, body));
}

function dmChatPage(ctx, m) {
  const prof = gateProfile(ctx);
  if (!prof) return;
  const d = D(ctx);
  const peer = profileByHandle(ctx.db, m[1]);
  if (!peer) return ctx.notFound();
  if (peer.user_id === ctx.user.id) return ctx.redirect('/dm');
  const clientJson = JSON.stringify({
    mode: 'chat',
    me: { id: ctx.user.id, handle: prof.handle },
    peer: { id: peer.user_id, handle: peer.handle },
    /* loopnight107: outbox queue copy rides the chat dictionary */
    dict: { ...d,
      queuedLbl: pick('chat', ctx.lang).queuedLbl, qOfflineQueued: pick('chat', ctx.lang).qOfflineQueued,
      qStateFailed: pick('chat', ctx.lang).qStateFailed, retryB: pick('chat', ctx.lang).retryB,
      p1MemDelete: pick('chat', ctx.lang).p1MemDelete, qOutboxFull: pick('chat', ctx.lang).qOutboxFull,
      qSaveFailed: pick('chat', ctx.lang).qSaveFailed, sfBusyQueued: pick('chat', ctx.lang).sfBusyQueued,
      qStateSending: pick('chat', ctx.lang).qStateSending, qStatePaused: pick('chat', ctx.lang).qStatePaused, /* loop154 */
      qOtherSessions: pick('chat', ctx.lang).qOtherSessions,
      baddminvite241: C(ctx).groups.errBadDmInvite241,
      baddmmailboxack246: C(ctx).groups.errBadDmMailboxAck246,
      baddmprekeys248: C(ctx).groups.errBadDmPrekeys248,
      baddmdeposit249: C(ctx).groups.errBadDmDeposit249,
      baddmreport250: C(ctx).groups.errBadDmReport250 }, /* loop241/246/248/249/250: fetch error code reads dict[code] */
    reportDict: { report: C(ctx).report },
  }).replace(/</g, '\\u003c');
  const body = `<div class="narrow" style="padding-top:40px">
    <p class="tiny"><a href="/dm">← ${esc(d.title)}</a></p>
    <div style="display:flex;gap:10px;align-items:baseline;flex-wrap:wrap">
      <h1 style="font-size:clamp(24px,3.6vw,32px);margin:6px 0 4px">@${esc(peer.handle)}</h1>
      <span class="pill warn">${esc(d.e2eeBadge)}</span>
    </div>
    <div data-dm-root>
      <div class="card" style="margin-top:16px"><p class="mut small" style="margin:0">${esc(d.loading)}</p></div>
    </div>
    <noscript><div class="card" style="margin-top:16px"><p class="small">${esc(d.needJs)}</p></div></noscript>
  </div>
  <script>window.__BW_DM=${clientJson};</script>
  <script src="/e2ee-dm.js?v=${ASSET_V}" type="module"></script>`;
  return ctx.html(200, shell(ctx, `@${peer.handle} · ${d.title} · Bot Work`, body));
}

function dmDevicesPage(ctx) {
  const prof = gateProfile(ctx);
  if (!prof) return;
  const d = D(ctx);
  const db = ctx.db;
  const idn = getIdentity(db, ctx.user.id);
  const devices = listDevices(db, ctx.user.id);
  const rows = devices.map(dev => `<div class="bw-postrow"><div class="grow">
      <span class="title">${esc(dev.label || d.deviceUnnamed)}</span>
      ${dev.revoked_at ? ` <span class="pill warn">${esc(d.revokedTag)}</span>` : ''}
      <p class="tiny mut" style="margin:3px 0 0">#${dev.id} · ${esc(d.createdAt)} ${fmtD(dev.created_at)} · <span class="mono">${esc(fingerprintHex(dev.device_pub))}</span></p></div>
      ${dev.revoked_at ? '' : `<form class="inline-form" method="post" action="/dm/devices/${dev.id}/revoke" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(d.revokeConfirm)}" data-confirm-ok="${esc(d.revoke)}"><button class="linkbtn danger" type="submit">${esc(d.revoke)}</button></form>`}
    </div>`).join('');
  const clientJson = JSON.stringify({
    mode: 'devices',
    me: { id: ctx.user.id, handle: prof.handle },
    serverEnabled: Boolean(idn && !idn.revoked_at),
    dict: { ...d, baddmdevrevoke243: C(ctx).groups.errBadDmDeviceRevoke243,
      baddmmigrate244: C(ctx).groups.errBadDmMigrate244,
      baddmdevice247: C(ctx).groups.errBadDmDevice247 }, /* loop243/244/247: fetch error code reads dict[code] */
  }).replace(/</g, '\\u003c');
  const body = `<div class="narrow" style="padding-top:44px">
    <p class="tiny"><a href="/dm">← ${esc(D(ctx).title)}</a></p>
    <h1 style="font-size:28px;margin:6px 0 8px">${esc(d.devicesT)}</h1>
    <p class="lede">${esc(d.devicesB)}</p>
    ${ctx.query.error === 'baddmdevrevoke243' ? `<div class="alert err">${esc(C(ctx).groups.errBadDmDeviceRevoke243)}</div>` : ''}
    ${idn ? `<div class="card" style="margin-top:18px"><p class="small" style="margin:0">${esc(d.yourFingerprint)}</p>
      <p class="mono" style="margin:8px 0 0;font-size:15px">${esc(fingerprintHex(idn.identity_pub))}</p></div>` : ''}
    <div class="card" style="margin-top:16px">${rows || `<p class="mut small">${esc(d.devicesEmpty)}</p>`}</div>
    <div data-dm-root></div>
    <noscript><div class="card" style="margin-top:16px"><p class="small">${esc(d.needJs)}</p></div></noscript>
  </div>
  <script>window.__BW_DM=${clientJson};</script>
  <script src="/e2ee-dm.js?v=${ASSET_V}" type="module"></script>`;
  return ctx.html(200, shell(ctx, `${d.devicesT} · Bot Work`, body));
}

function dmRevokeSubmit(ctx, m) {
  const u = gateUser(ctx);
  if (!u) return;
  if (badDevRevoke243(ctx)) return ctx.redirect('/dm/devices?error=baddmdevrevoke243'); /* loop243 */
  try { revokeDevice(ctx.db, u.id, Number(m[1])); } catch { /* nonexistent / not the owner: silently return to the list, leak nothing */ }
  return ctx.redirect('/dm/devices');
}

// ================= API =================
function apiMe(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  const db = ctx.db;
  const idn = getIdentity(db, u.id);
  const invites = listInvitesFor(db, u.id).map(inv => {
    const from = inv.from_user_id ? getProfile(db, inv.from_user_id) : null;
    return from ? { fromHandle: from.handle, createdAt: inv.created_at } : null;
  }).filter(Boolean);
  return ctx.json(200, {
    ok: true,
    enabled: Boolean(idn && !idn.revoked_at),
    identityPub: idn ? b64(idn.identity_pub) : null,
    identityDhPub: idn ? b64(idn.identity_dh_pub) : null,
    devices: listDevices(db, u.id).map(dev => ({
      id: dev.id, label: dev.label, createdAt: dev.created_at, revokedAt: dev.revoked_at || null,
      otpkLeft: countOneTimeLeft(db, dev.id),
    })),
    invites,
  });
}

function apiRegisterIdentity(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop245: this face takes only the three identity fields
     (the DM home client POSTs exactly {identityPub,
     identityDhPub, identityDhSig} as JSON, CSRF in the
     header; no other client in the tree sends it more), but
     any other stated field was swallowed and the identity
     was really registered behind 200 ok -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify=, a body userId/handle naming
     another account, or bracket confirm[]=false /
     confirm[x]="0" beside a valid signed first registration
     pinned the identity trust anchor (any later different
     identity then reads exists; rebinding needs the old-key
     migration) and cleared the account's invites with the
     stated part dropped, form confirm=0 / confirm[]=0
     likewise. Refuse whole (baddmidentity245, no identity
     row, invites untouched) after the signed-in/active gate
     and before the registration, so a signed-out/blocked
     request and an already-registered (exists) account leak
     nothing new; a clean registration with a lone _csrf
     transport field is unchanged, and missing/invalid
     identity fields keep their bad_key/bad_sig/exists
     answers. Non-object/malformed JSON bodies are folded to
     {} by readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form245 = ctx.form || {};
  if (Object.keys(form245).some((k245) => k245 !== '_csrf'
      && k245 !== 'identityPub' && k245 !== 'identityDhPub'
      && k245 !== 'identityDhSig'))
    return ctx.json(400, { ok: false, error: 'baddmidentity245', message: C(ctx).groups.errBadDmIdentity245 });
  try {
    const row = registerIdentity(ctx.db, u.id, {
      identityPub: unb64(ctx.form.identityPub),
      identityDhPub: unb64(ctx.form.identityDhPub),
      identityDhSig: unb64(ctx.form.identityDhSig),
    });
    clearInvitesFor(ctx.db, u.id);
    return ctx.json(200, { ok: true, identityPub: b64(row.identity_pub) });
  } catch (e) { return apiFail(ctx, e); }
}

function apiMigrateIdentity(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop244: this face takes only the four migration fields
     (the devices-page client POSTs exactly {newIdentityPub,
     newIdentityDhPub, newIdentityDhSig, migrationSig} as
     JSON, CSRF in the header; no other client in the tree
     sends it more), but any other stated field was swallowed
     and the identity was really migrated behind 200 ok --
     JSON confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify=, a body userId/handle naming
     another account, or bracket confirm[]=false /
     confirm[x]="0" beside a valid signed migration replaced
     the identity trust anchor, deleted every device, prekey
     and mailbox ciphertext row for the account, cleared its
     invites and wrote the audit row with the stated part
     dropped, form confirm=0 / confirm[]=0 likewise. Refuse
     whole (baddmmigrate244, identity/devices/prekeys/
     mailbox/invites untouched, no audit row) after the
     signed-in/active gate and before the migration, so a
     signed-out/blocked request and a gone (no-identity)
     account leak nothing new; a clean migration with a lone
     _csrf transport field is unchanged, and missing/invalid
     migration fields keep their gone/bad_key/bad_sig
     answers. Non-object/malformed JSON bodies are folded to
     {} by readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form244 = ctx.form || {};
  if (Object.keys(form244).some((k244) => k244 !== '_csrf'
      && k244 !== 'newIdentityPub' && k244 !== 'newIdentityDhPub'
      && k244 !== 'newIdentityDhSig' && k244 !== 'migrationSig'))
    return ctx.json(400, { ok: false, error: 'baddmmigrate244', message: C(ctx).groups.errBadDmMigrate244 });
  try {
    migrateIdentity(ctx.db, u.id, {
      newIdentityPub: unb64(ctx.form.newIdentityPub),
      newIdentityDhPub: unb64(ctx.form.newIdentityDhPub),
      newIdentityDhSig: unb64(ctx.form.newIdentityDhSig),
      migrationSig: unb64(ctx.form.migrationSig),
    });
    clearInvitesFor(ctx.db, u.id); /* loop131: re-enabling via migrate left invite cards forever; first registration already cleared them */
    audit(ctx.db, `user:${u.id}`, 'e2ee_identity_migrate', 'identity migrated with old-key signature');
    return ctx.json(200, { ok: true });
  } catch (e) { return apiFail(ctx, e); }
}

const parsePrekeyList = (list) => (Array.isArray(list) ? list : []).map(p => ({
  keyId: Number(p?.keyId), pub: unb64(p?.pub),
})).filter(p => Number.isInteger(p.keyId) && p.pub);
const parseSignedPrekey = (p) => (p ? { keyId: Number(p.keyId), pub: unb64(p.pub), sig: unb64(p.sig) } : null);

function apiRegisterDevice(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop247: this face takes only the six device fields
     (the DM home/devices client POSTs exactly {devicePub,
     deviceDhPub, certSig, label, signedPrekey,
     oneTimePrekeys} as JSON, CSRF in the header; no other
     client in the tree sends it more), but any other stated
     field was swallowed and the device was really
     registered behind 200 ok -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify=, a body userId/handle naming
     another account, or bracket confirm[]=false /
     confirm[x]="0" beside a valid identity-signed
     registration put a new device (with its signed and
     one-time prekeys) into the account's trust surface --
     the directory then distributes it in bundles and peers
     encrypt future messages to it -- and burned the
     live-device cap and the daily registration quota with
     the stated part dropped, form confirm=0 / confirm[]=0
     likewise. Refuse whole (baddmdevice247, no device or
     prekey row, no quota burned) after the signed-in/active
     gate and before the registration, so a signed-out/
     blocked request and a no-identity account leak nothing
     new; a clean registration with a lone _csrf transport
     field is unchanged, and missing/invalid device fields
     keep their no_identity/bad_key/bad_sig/bad_prekey
     answers. Non-object/malformed JSON bodies are folded to
     {} by readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form247 = ctx.form || {};
  if (Object.keys(form247).some((k247) => k247 !== '_csrf'
      && k247 !== 'devicePub' && k247 !== 'deviceDhPub'
      && k247 !== 'certSig' && k247 !== 'label'
      && k247 !== 'signedPrekey' && k247 !== 'oneTimePrekeys'))
    return ctx.json(400, { ok: false, error: 'baddmdevice247', message: C(ctx).groups.errBadDmDevice247 });
  try {
    const dev = registerDevice(ctx.db, u.id, {
      devicePub: unb64(ctx.form.devicePub),
      deviceDhPub: unb64(ctx.form.deviceDhPub),
      certSig: unb64(ctx.form.certSig),
      label: String(ctx.form.label || ''),
      signedPrekey: parseSignedPrekey(ctx.form.signedPrekey),
      oneTimePrekeys: parsePrekeyList(ctx.form.oneTimePrekeys),
    });
    return ctx.json(200, { ok: true, deviceId: dev.id });
  } catch (e) { return apiFail(ctx, e); }
}

function apiReplenish(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop248: this face takes only the four replenish fields
     (the DM home/chat mailbox-sync client POSTs exactly
     {deviceId, oneTimePrekeys, sig} as JSON, CSRF in the
     header; signedPrekey stays a known field for the
     server-accepted rotation shape; no other client in the
     tree sends it more), but any other stated field was
     swallowed and the prekeys were really replenished
     behind 200 ok -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true, a stated keep=/silent=/notify=, a body
     userId/handle naming another account, or bracket
     confirm[]=false / confirm[x]="0" beside a valid
     device-signed upload rotated the signed prekey (the old
     signed row is deleted and the new one distributed in
     bundles for peers' future sessions) and/or stuffed
     one-time prekeys into the device's trust surface (up to
     the unused cap) with the stated part dropped, form
     confirm=0 / confirm[]=0 likewise. Refuse whole
     (baddmprekeys248, no signed row rotated or deleted, no
     one-time row added) after the signed-in/active gate and
     before the replenish, so a signed-out/blocked request
     and a gone/not-owner device leak nothing new; a clean
     replenish with a lone _csrf transport field is
     unchanged, and missing/invalid fields keep their
     gone/no_identity/bad_sig/bad_prekey answers. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form248 = ctx.form || {};
  if (Object.keys(form248).some((k248) => k248 !== '_csrf'
      && k248 !== 'deviceId' && k248 !== 'signedPrekey'
      && k248 !== 'oneTimePrekeys' && k248 !== 'sig'))
    return ctx.json(400, { ok: false, error: 'baddmprekeys248', message: C(ctx).groups.errBadDmPrekeys248 });
  try {
    const added = replenishPrekeys(ctx.db, u.id, Number(ctx.form.deviceId), {
      signedPrekey: parseSignedPrekey(ctx.form.signedPrekey),
      oneTimePrekeys: parsePrekeyList(ctx.form.oneTimePrekeys),
      sig: unb64(ctx.form.sig),
    });
    return ctx.json(200, { ok: true, added });
  } catch (e) { return apiFail(ctx, e); }
}

function apiRevokeDevice(ctx, m) {
  const u = apiUser(ctx);
  if (!u) return;
  if (badDevRevoke243(ctx)) /* loop243 */
    return ctx.json(400, { ok: false, error: 'baddmdevrevoke243', message: C(ctx).groups.errBadDmDeviceRevoke243 });
  try {
    revokeDevice(ctx.db, u.id, Number(m[1]));
    return ctx.json(200, { ok: true });
  } catch (e) { return apiFail(ctx, e); }
}

function apiBundle(ctx, m) {
  const u = apiUser(ctx);
  if (!u) return;
  if (!bundleRateOk(u.id)) return ctx.json(429, { ok: false, error: 'rate_limited' });
  const prof = profileByHandle(ctx.db, m[1]);
  if (!prof) return ctx.json(404, { ok: false, error: 'gone' });
  if (!bundleTargetRateOk(ctx.db, prof.user_id)) return ctx.json(429, { ok: false, error: 'rate_limited' });
  const bundle = fetchBundle(ctx.db, prof.user_id);
  if (!bundle) return ctx.json(200, { ok: true, enabled: false, userId: prof.user_id, handle: prof.handle });
  return ctx.json(200, {
    ok: true, enabled: true, userId: bundle.userId, handle: prof.handle,
    identityPub: b64(bundle.identityPub),
    identityDhPub: b64(bundle.identityDhPub),
    identityDhSig: b64(bundle.identityDhSig),
    devices: bundle.devices.map(dev => ({
      deviceId: dev.deviceId,
      devicePub: b64(dev.devicePub),
      deviceDhPub: b64(dev.deviceDhPub),
      certSig: b64(dev.certSig),
      signedPrekey: dev.signedPrekey ? { keyId: dev.signedPrekey.keyId, pub: b64(dev.signedPrekey.pub), sig: b64(dev.signedPrekey.sig) } : null,
      oneTimePrekey: dev.oneTimePrekey ? { keyId: dev.oneTimePrekey.keyId, pub: b64(dev.oneTimePrekey.pub) } : null,
    })),
    revokedDeviceIds: bundle.revokedDeviceIds,
  });
}

function apiDeposit(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop249: this face takes only the three deposit fields
     (the DM chat client POSTs exactly {toUserId, toDeviceId,
     envelope} as JSON, CSRF in the header; no other client
     in the tree sends it more), but any other stated field
     was swallowed and the envelope was really deposited
     behind 200 ok -- JSON confirm:false/"0"/0/null/
     ["yes"]/{}/true, a stated keep=/silent=/notify=, a body
     userId/handle naming another account, or bracket
     confirm[]=false / confirm[x]="0" beside a valid
     toUserId/toDeviceId/envelope inserted the e2ee_mailbox
     ciphertext row for the peer device and pushed the
     {type:'dm'} live notify, burning both the per-sender
     minute bucket and the per-pair daily bucket, with the
     stated part dropped, form confirm=0 / confirm[]=0
     likewise. Refuse whole (baddmdeposit249, no mailbox
     row, nobody notified, no rate budget burned) after the
     signed-in/active gate and before the rate buckets, so
     a signed-out/blocked request and a gone/no_identity
     target leak nothing new; a clean deposit with a lone
     _csrf transport field is unchanged, and missing/invalid
     fields keep their blocked/no_identity/gone/too_large
     answers. Non-object/malformed JSON bodies are folded
     to {} by readBody in server.js (outside this tree) and
     stay indistinguishable from empty. */
  const form249 = ctx.form || {};
  if (Object.keys(form249).some((k249) => k249 !== '_csrf'
      && k249 !== 'toUserId' && k249 !== 'toDeviceId'
      && k249 !== 'envelope'))
    return ctx.json(400, { ok: false, error: 'baddmdeposit249', message: C(ctx).groups.errBadDmDeposit249 });
  const toUserId = Number(ctx.form.toUserId || 0);
  // Deposit rate limiting (audit P1-1): the sender rate bucket + the (sender -> receiver) daily quota bucket; either one over the limit
  // returns 429 directly without entering the data layer (the data layer separately has a sender-identity hard gate).
  if (!depositRateOk(ctx.db, u.id)) return ctx.json(429, { ok: false, error: 'rate_limited' });
  if (!depositPairOk(ctx.db, u.id, toUserId)) return ctx.json(429, { ok: false, error: 'rate_limited' });
  try {
    const row = deposit(ctx.db, u.id, {
      toUserId,
      toDeviceId: Number(ctx.form.toDeviceId || 0),
      envelope: unb64Env(ctx.form.envelope),
    });
    ctx.hub?.notifyUser(toUserId, { type: 'dm' });
    return ctx.json(200, { ok: true, id: row.id });
  } catch (e) { return apiFail(ctx, e); }
}

function apiMailbox(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  try {
    const rows = fetchMailbox(ctx.db, u.id, Number(ctx.query.deviceId || 0), Number(ctx.query.limit || 200));
    return ctx.json(200, {
      ok: true,
      messages: rows.map(r => {
        const from = r.from_user_id ? getProfile(ctx.db, r.from_user_id) : null;
        return {
          id: r.id, fromUserId: r.from_user_id, fromHandle: from ? from.handle : null,
          envelope: b64(r.envelope), createdAt: r.created_at,
        };
      }),
    });
  } catch (e) { return apiFail(ctx, e); }
}

function apiMailboxAck(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop246: this face takes only deviceId and ids (the DM
     mailbox-sync client POSTs exactly {deviceId, ids} as
     JSON, CSRF in the header, on the home and chat pages;
     no other client in the tree sends it more), but any
     other stated field was swallowed and the mailbox rows
     were really deleted behind 200 ok -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify=, a body userId/handle naming
     another account, or bracket confirm[]=false /
     confirm[x]="0" beside a valid deviceId+ids permanently
     deleted up to 500 undelivered-or-unread ciphertext rows
     (the server copy is the only copy) with the stated part
     dropped, form confirm=0 / confirm[]=0 likewise
     answered ok. Refuse whole (baddmmailboxack246, no row
     deleted) after the signed-in/active gate and before
     the ack, so a signed-out/blocked request and a
     gone/not-owner device leak nothing new; a clean ack
     with a lone _csrf transport field is unchanged, and
     missing/unknown device keeps gone, empty/non-array ids
     keep deleted:0. Non-object/malformed JSON bodies are
     folded to {} by readBody in server.js (outside this
     tree) and stay indistinguishable from empty. */
  const form246 = ctx.form || {};
  if (Object.keys(form246).some((k246) => k246 !== '_csrf'
      && k246 !== 'deviceId' && k246 !== 'ids'))
    return ctx.json(400, { ok: false, error: 'baddmmailboxack246', message: C(ctx).groups.errBadDmMailboxAck246 });
  try {
    const n = ackMailbox(ctx.db, u.id, Number(ctx.form.deviceId || 0), Array.isArray(ctx.form.ids) ? ctx.form.ids : []);
    return ctx.json(200, { ok: true, deleted: n });
  } catch (e) { return apiFail(ctx, e); }
}

function apiInvite(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop241: this face takes only handle (the DM chat client
     POSTs exactly {handle: peer.handle} as JSON, CSRF in the
     header; no other client in the tree sends it more), but
     any other stated field was swallowed and the invite was
     really sent behind 200 ok -- JSON confirm:false/"0"/0/
     null/["yes"]/{}/true, a stated silent=/notify=/pin= or
     bracket confirm[]=false / confirm[x]="0" beside a valid
     handle inserted the e2ee_invites row and notified the
     invitee with the stated part dropped, form confirm=0 /
     confirm[]=0 likewise, a stated non-string handle was
     String()-coerced (["alice"] -> "alice") and really
     invited, and a lone stated field read as the generic
     gone line. Refuse whole (baddminvite241, nothing
     invited, nobody notified, no rate budget burned) after
     the signed-in/active gate and before the handle lookup,
     so a signed-out/blocked request and a gone/self target
     leak nothing new; missing/empty/unknown handle keeps
     gone, a clean self-invite keeps bad_request, and a
     valid invite with a lone _csrf transport field is
     unchanged. Non-object/malformed JSON bodies are folded
     to {} by readBody in server.js (outside this tree) and
     stay indistinguishable from empty. */
  const form241 = ctx.form || {};
  if (Object.keys(form241).some((k241) => k241 !== '_csrf' && k241 !== 'handle')
      || (form241.handle !== undefined && typeof form241.handle !== 'string'))
    return ctx.json(400, { ok: false, error: 'baddminvite241', message: C(ctx).groups.errBadDmInvite241 });
  const prof = profileByHandle(ctx.db, String(ctx.form.handle || ''));
  if (!prof) return ctx.json(404, { ok: false, error: 'gone' });
  if (prof.user_id === u.id) return ctx.json(400, { ok: false, error: 'bad_request' });
  if (!inviteRateOk(u.id)) return ctx.json(429, { ok: false, error: 'rate_limited' });
  try {
    if (createInvite(ctx.db, u.id, prof.user_id)) {
      ctx.hub?.notifyUser(prof.user_id, { type: 'dm-invite' });
      /* loopnight116: live frame only — offline invitees found the
         invite solely by opening /dm; space/group invites persist. */
      try { notify(ctx.db, prof.user_id, 'dm_invite', 'Chat invitation', 'Someone invited you to enable encrypted chat. Open Messages to see who.', ''); } catch { /* best effort */ }
    }
    return ctx.json(200, { ok: true });
  } catch (e) { return apiFail(ctx, e); }
}
function apiInviteDismiss(ctx) {
  /* loopnight116: invitee exit — decline without enabling. A
     restricted account may still refuse (exit, not a write). */
  if (!ctx.user) return ctx.json(401, { ok: false, error: 'unauthorized' });
  /* loop242: this face takes only handle (the DM home client
     POSTs exactly {handle: inv.handle} as JSON, CSRF in the
     header; no other client in the tree sends it more), but
     any other stated field was swallowed and the invite was
     really dismissed behind 200 ok dismissed:true -- JSON
     confirm:false/"0"/0/null/["yes"]/{}/true, a stated
     keep=/silent=/notify= or bracket confirm[]=false /
     confirm[x]="0" beside a valid handle deleted the
     e2ee_invites row with the stated part dropped, form
     confirm=0 / confirm[]=0 likewise, a stated non-string
     handle was String()-coerced (["alice"] -> "alice") and
     really dismissed, and a lone stated field read as the
     generic gone line. Refuse whole (baddminvitedismiss242,
     invite kept, nobody notified) after the signed-in gate
     and before the handle lookup, so a signed-out request
     and a gone/self target leak nothing new; a restricted
     account may still refuse cleanly (exit, not a write),
     missing/empty/unknown handle keeps gone, a clean self
     handle keeps desired-state dismissed:false, and a valid
     dismissal with a lone _csrf transport field is
     unchanged. Non-object/malformed JSON bodies are folded
     to {} by readBody in server.js (outside this tree) and
     stay indistinguishable from empty. */
  const form242 = ctx.form || {};
  if (Object.keys(form242).some((k242) => k242 !== '_csrf' && k242 !== 'handle')
      || (form242.handle !== undefined && typeof form242.handle !== 'string'))
    return ctx.json(400, { ok: false, error: 'baddminvitedismiss242', message: C(ctx).groups.errBadDmInviteDismiss242 });
  const prof = profileByHandle(ctx.db, String(ctx.form.handle || ''));
  if (!prof) return ctx.json(404, { ok: false, error: 'gone' });
  /* loop151: discarded dismissInvite's boolean — ok:true whether or
     not an invite existed. Desired state still answers ok (the
     invite is gone either way), but the payload now says which. */
  const dismissed151 = dismissInvite(ctx.db, prof.user_id, ctx.user.id);
  return ctx.json(200, { ok: true, dismissed: dismissed151 });
}

// E2EE message-original reports: evidence holds only the decrypted messages the reporter checked in the client and confirmed twice
// (the dm branch of community.createReport cleans count/length and assembles the snapshot).
function apiReportDm(ctx) {
  const u = apiUser(ctx);
  if (!u) return;
  /* loop250: this face takes only the four report fields
     (the DM chat client POSTs exactly {peerUserId, reason,
     messages, peerFingerprint} as JSON, CSRF in the header;
     no other client in the tree sends it more), but any
     other stated field was swallowed and the report was
     really filed behind 200 ok -- JSON confirm:false/"0"/
     0/null/["yes"]/{}/true, a stated keep=/silent=/notify=,
     a body userId/handle naming another account, or bracket
     confirm[]=false / confirm[x]="0" beside a valid
     peerUserId/reason/messages/peerFingerprint inserted the
     community_reports row (decrypted-message evidence
     snapshot included) into the HQ queue and burned the
     reporter's 20-per-hour DB-counted budget, with the
     stated part dropped; form confirm=0 / confirm[]=0
     beside the same fields was likewise swallowed (a form
     body cannot carry the messages array, so it read as
     the generic gone line). Refuse whole (baddmreport250, no report row,
     nobody notified, no rate budget burned) after the
     signed-in/active gate and before createReport, so a
     signed-out/blocked request and a gone/self/no-profile
     target leak nothing new; a clean report with a lone
     _csrf transport field is unchanged, an open duplicate
     keeps returning the existing row, and missing/invalid
     fields keep their gone answers. Non-object/malformed
     JSON bodies are folded to {} by readBody in server.js
     (outside this tree) and stay indistinguishable from
     empty. */
  const form250 = ctx.form || {};
  if (Object.keys(form250).some((k250) => k250 !== '_csrf'
      && k250 !== 'peerUserId' && k250 !== 'reason'
      && k250 !== 'messages' && k250 !== 'peerFingerprint'))
    return ctx.json(400, { ok: false, error: 'baddmreport250', message: C(ctx).groups.errBadDmReport250 });
  try {
    const rep = createReport(ctx.db, {
      reporterId: u.id,
      targetKind: 'dm',
      targetRef: Number(ctx.form.peerUserId || 0),
      reason: String(ctx.form.reason || ''),
      dmEvidence: {
        messages: Array.isArray(ctx.form.messages) ? ctx.form.messages : [],
        peerFingerprint: String(ctx.form.peerFingerprint || ''),
      },
    });
    return ctx.json(200, { ok: true, reportId: rep.id });
  } catch (e) { return apiFail(ctx, e); }
}

export const dmRoutes = [
  ['GET', /^\/dm$/, (ctx) => dmHomePage(ctx)],
  ['GET', /^\/dm\/devices$/, (ctx) => dmDevicesPage(ctx)],
  ['POST', /^\/dm\/devices\/(\d+)\/revoke$/, (ctx, m) => dmRevokeSubmit(ctx, m)],
  ['GET', /^\/dm\/chat\/([a-z0-9_]{3,20})$/, (ctx, m) => dmChatPage(ctx, m)],
  ['GET', /^\/api\/e2ee\/me$/, (ctx) => apiMe(ctx)],
  ['POST', /^\/api\/e2ee\/identity$/, (ctx) => apiRegisterIdentity(ctx)],
  ['POST', /^\/api\/e2ee\/identity\/migrate$/, (ctx) => apiMigrateIdentity(ctx)],
  ['POST', /^\/api\/e2ee\/devices$/, (ctx) => apiRegisterDevice(ctx)],
  ['POST', /^\/api\/e2ee\/prekeys$/, (ctx) => apiReplenish(ctx)],
  ['POST', /^\/api\/e2ee\/devices\/(\d+)\/revoke$/, (ctx, m) => apiRevokeDevice(ctx, m)],
  ['GET', /^\/api\/e2ee\/bundle\/([a-z0-9_]{3,20})$/, (ctx, m) => apiBundle(ctx, m)],
  ['POST', /^\/api\/e2ee\/deposit$/, (ctx) => apiDeposit(ctx)],
  ['GET', /^\/api\/e2ee\/mailbox$/, (ctx) => apiMailbox(ctx)],
  ['POST', /^\/api\/e2ee\/mailbox\/ack$/, (ctx) => apiMailboxAck(ctx)],
  ['POST', /^\/api\/e2ee\/invite$/, (ctx) => apiInvite(ctx)],
  ['POST', /^\/api\/e2ee\/invite\/dismiss$/, (ctx) => apiInviteDismiss(ctx)], /* loopnight116 */
  ['POST', /^\/api\/e2ee\/report$/, (ctx) => apiReportDm(ctx)],
];
