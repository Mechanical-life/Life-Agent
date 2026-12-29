// Timed download links (2026-11-20, user-approved parameters): a bearer
// URL https://app.botswork.me/d/<token> that downloads ONE file without a
// site session, valid 72h max, unlimited downloads inside the window.
// The token is a signed payload: { v, k, u, p, b?, j?, exp } — k='dl'
// an undelivered-files registry entry (u = the gateway delivery key: a
// site uid or tg-<TG id>), k='ws' a workspace file (u = site uid,
// b = local_bot_id). Ownership is enforced AGAIN at fetch time (the
// gateway registry check for 'dl', the hosted_bots slot lookup for
// 'ws'), so a token can never reach a file its payload does not name.
//
// 2026-12-13 (file direct-download-link completion): tokens are now v2
// and carry a jti; every mint is recorded in download_links and every
// redeem/revoke is audit-logged, so the owner can revoke a live link
// before expiry. Reissue mints a NEW link — old links stay valid until
// they expire or are revoked (they coexist by design; revoke is the
// explicit kill switch). Legacy v1 tokens (no jti, minted before this
// change) still verify until their ≤72h expiry but cannot be revoked;
// no new v1 tokens are minted. There is no public listing of links:
// rows are only ever read back scoped to their owner uid.
//
// Signing key: derived from cfg.tgGatewaySecret (the site<->gateway
// shared secret that already gates the deliveries face) with a purpose
// label — NOT cfg.codeHmacKey, which falls back to a per-process random
// value when unconfigured and would kill every live link on restart.
// No tgGatewaySecret configured = the whole feature is closed
// (fail-closed, same policy as the other internal faces).
import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { audit } from './db.js';
import { ensureDownloadLinksTable } from './schema-registry.js'; /* decouple D7: DDL in schema-registry */
export { ensureDownloadLinksTable };

export const DL_TTL_MS = 72 * 3600 * 1000; // user-set cap: 48–72h, build takes the 72h ceiling
const PURPOSE = 'bw-download-link-v1';

function dlKey(cfg) {
  const secret = String(cfg?.tgGatewaySecret || '');
  if (!secret) return null;
  return createHmac('sha256', secret).update(PURPOSE).digest();
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

/* loop128: uid is a site uid or a tg-<id> delivery key (tg-bridge already
   enforces exactly these shapes at its face); bot/jti are bounded plain
   strings. The signer/verifier/registry previously String()-coerced
   arrays/objects/floats/padded strings into shapes no producer emits. */
const validDlUid128 = (u) => typeof u === 'string'
  && (/^[1-9]\d{0,18}$/.test(u) || /^tg-\d{1,20}$/.test(u));
const normDlUid128 = (uid) => {
  if (typeof uid === 'number' && Number.isSafeInteger(uid) && uid > 0) return String(uid);
  return validDlUid128(uid) ? uid : '';
};
const validDlId128 = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 128
  && !/[\u0000-\u001f\u007f]/.test(v);

/**
 * Mint a token. Returns null when the feature is unconfigured.
 * hours is clamped to [1, 72]; default is the 72h ceiling.
 * v2 payloads carry j (jti) so the mint can be recorded and revoked.
 */
/* loopcont11: a download token is a bearer capability for ONE
   workspace/registry file. Minting accepted any path shape —
   '../' segments, absolute paths, backslashes, control chars —
   so a token could name something outside the file it was minted
   for and relied entirely on downstream confinement. Only plain
   relative posix paths (the shape every producer emits) mint or
   verify now. */
export function validDownloadPath11(p) {
  if (typeof p !== 'string' || !p || p.length > 2048) return false;
  if (/[\u0000-\u001f\u007f\\]/.test(p) || p.startsWith('/') || /^[a-zA-Z]:/.test(p)) return false;
  return p.split('/').every((seg) => seg && seg !== '.' && seg !== '..');
}

export function signDownloadToken(cfg, { kind, uid, path, bot = '', hours } = {}) {
  const key = dlKey(cfg);
  if (!key) return null;
  if (kind !== 'dl' && kind !== 'ws') return null;
  const u = normDlUid128(uid);
  const p = typeof path === 'string' ? path : '';
  if (!u || !validDownloadPath11(p)) return null; /* loopnight28 + loopcont11 + loop128 */
  if (bot !== '' && bot !== undefined && !validDlId128(bot)) return null; /* loop128 */
  if (kind === 'ws' && !validDlId128(bot)) return null;
  /* loop128: null/'' mean "default" (fw file_download_link loop79), but
     garbage must not silently become the 72h maximum nor 1h via
     Number([])/Number(true) coercion — fail closed instead. */
  let h = 72;
  if (hours !== undefined && hours !== null && hours !== '') {
    const raw128 = (typeof hours === 'number' || typeof hours === 'string') ? Number(hours) : NaN;
    if (!Number.isFinite(raw128)) return null;
    h = Math.min(72, Math.max(1, raw128));
  }
  const exp = Date.now() + h * 3600 * 1000;
  const jti = randomUUID();
  const payload = { v: 2, k: kind, u, p, ...(kind === 'ws' ? { b: String(bot) } : {}), j: jti, exp };
  const body = b64url(JSON.stringify(payload));
  const sig = b64url(createHmac('sha256', key).update(body).digest());
  return { token: `${body}.${sig}`, expiresAt: exp, jti };
}

/**
 * Verify a token. { ok:true, payload } | { ok:false, reason }
 * reason: 'unconfigured' | 'malformed' | 'bad_sig' | 'expired'.
 * Signature + expiry only — revocation is a DB check the caller runs
 * via checkDownloadLinkRow for v2 payloads (payload.j present).
 */
export function verifyDownloadToken(cfg, token) {
  const key = dlKey(cfg);
  if (!key) return { ok: false, reason: 'unconfigured' };
  const s = String(token || '');
  if (s.length > 4096) return { ok: false, reason: 'malformed' }; /* loopnight31 */
  const dot = s.indexOf('.');
  if (dot <= 0 || dot === s.length - 1) return { ok: false, reason: 'malformed' };
  const body = s.slice(0, dot);
  const sig = s.slice(dot + 1);
  const expected = b64url(createHmac('sha256', key).update(body).digest());
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad_sig' };
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return { ok: false, reason: 'malformed' }; }
  /* loop128: accept only shapes this signer produces (loopnight42
     precedent) — a v1 payload carrying j would skip the registry/
     revocation gate in the caller, a dl payload carrying b and unknown
     extra fields are likewise not signer shapes. */
  const keys128 = payload && typeof payload === 'object' && !Array.isArray(payload)
    ? Object.keys(payload).sort().join(',') : '';
  const want128 = !payload ? '' : [
    'exp,k,p,u,v',
    ...(payload.k === 'ws' ? ['b,exp,k,p,u,v'] : []),
    ...(payload.v === 2 ? [payload.k === 'ws' ? 'b,exp,j,k,p,u,v' : 'exp,j,k,p,u,v'] : []),
  ].includes(keys128) ? keys128 : '';
  if (!payload || (payload.v !== 1 && payload.v !== 2) || (payload.k !== 'dl' && payload.k !== 'ws')
    || !want128
    || (payload.v === 1 && 'j' in payload) || (payload.k === 'dl' && 'b' in payload)
    || !validDlUid128(payload.u)
    || typeof payload.p !== 'string' || !validDownloadPath11(payload.p) /* loopcont11 */
    || (payload.k === 'ws' && !validDlId128(payload.b))
    || (payload.v === 2 && !validDlId128(payload.j))
    || !Number.isSafeInteger(payload.exp)) {
    return { ok: false, reason: 'malformed' };
  }
  /* loopnight42: mirror component/bundle (loopnight29) — the signer
     never mints past 72h (+ clock skew); a far-future exp is not a
     shape this signer produces, legacy v1 included. */
  if (payload.exp > Date.now() + DL_TTL_MS + 300000) return { ok: false, reason: 'malformed' };
  if (Date.now() > payload.exp) return { ok: false, reason: 'expired' };
  return { ok: true, payload };
}

export function downloadLinkUrl(cfg, token) {
  /* loop128: a rootDomain carrying '/', '@', ':' or spaces would move
     the bearer link to another host/path — hostname shape or default. */
  const raw128 = String(cfg?.rootDomain || '').toLowerCase();
  const root = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(raw128)
    ? raw128 : 'botswork.me';
  return `https://app.${root}/d/${token}`;
}

/* loopnight20: per-link audit throttle (see redeem check). */
const redeemAuditAt = new Map(); // jti -> ts
function redeemAuditDue(jti) {
  const now = Date.now();
  if (now - (redeemAuditAt.get(jti) || 0) < 60000) return false;
  redeemAuditAt.delete(jti); redeemAuditAt.set(jti, now);
  if (redeemAuditAt.size > 10000) redeemAuditAt.delete(redeemAuditAt.keys().next().value);
  return true;
}

// ---------- Link registry: record / revoke / redeem-check ----------
// One row per v2 mint. The row stores no token material — the jti in
// the signed payload is the join key, and the path is the owner's own
// workspace/registry path (never projected to anyone but the owner).

/** Record a mint + audit it. source: 'files-page' | 'chat-files' | 'bot-tool' | 'tg-delivery'. */
export function recordDownloadLink(db, { jti, uid, kind, bot = '', path, expiresAt, source = '' }) {
  ensureDownloadLinksTable(db);
  /* loop128: silent slice() truncation recorded a row that could never
     match the payload (dead link, mint still reported success), and a
     non-finite expiresAt recorded an already-dead row. Fail loud before
     insert so callers never disclose an unrecorded/unrevocable token. */
  const u128 = normDlUid128(uid);
  if (!validDlId128(jti) || !u128 || (kind !== 'dl' && kind !== 'ws')
    || (kind === 'ws' ? !validDlId128(bot) : (bot !== '' && !validDlId128(bot)))
    || !validDownloadPath11(path)
    || typeof source !== 'string' || source.length > 64
    || typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || expiresAt <= 0) {
    throw new TypeError('recordDownloadLink: invalid link record');
  }
  const expMs = expiresAt;
  db.prepare(`INSERT INTO download_links (jti, uid, kind, bot, path, source, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(jti, u128, kind, bot || '', path, source, expMs, Date.now()); /* loopnight28 + loop128 */
  /* loopnight31: an invalid expiresAt made toISOString throw
     AFTER the row was inserted — mint reported failure for a live
     link. Audit the raw value when it is not a real date. */
  const expDate = new Date(expMs);
  audit(db, `user:${uid}`, 'download_link_mint', `jti=${jti} kind=${kind} source=${source || '-'} exp=${Number.isFinite(expDate.getTime()) ? expDate.toISOString() : 'invalid'}`);
}

/**
 * Revoke one link. Owner-scoped: a jti that is not the caller's (or
 * does not exist) returns false — other users cannot revoke, probe, or
 * even confirm existence. Already-revoked returns true (idempotent).
 */
export function revokeDownloadLink(db, { uid, jti }) {
  ensureDownloadLinksTable(db);
  const u128 = normDlUid128(uid);
  if (!u128 || !validDlId128(jti)) return false; /* loop128: no array/object coercion */
  /* loop128: atomic transition — concurrent revokes across processes
     sharing the DB audit once and never move revoked_at. */
  const upd128 = db.prepare(`UPDATE download_links SET revoked_at = ?
    WHERE jti = ? AND uid = ? AND (revoked_at IS NULL OR revoked_at = 0)`)
    .run(Date.now(), jti, u128);
  if (upd128.changes === 1) {
    audit(db, `user:${u128}`, 'download_link_revoke', `jti=${jti}`);
    return true;
  }
  const row = db.prepare('SELECT jti FROM download_links WHERE jti = ? AND uid = ?').get(jti, u128);
  return !!row; // already revoked = idempotent true; not owner's = false
}

/**
 * Redeem-time registry check for a verified v2 payload. The row must
 * exist, be unrevoked, and match the payload's uid/kind/path exactly —
 * a row/payload mismatch is treated as invalid, never widened.
 * Returns 'ok' | 'revoked' | 'invalid'. On 'ok' the use is counted
 * and audit-logged (jti + kind only, no path, no token).
 */
export function checkDownloadLinkRow(db, payload) {
  ensureDownloadLinksTable(db);
  if (!payload || !validDlId128(payload.j) || !validDlUid128(payload.u)
    || (payload.k !== 'dl' && payload.k !== 'ws') || !validDownloadPath11(payload.p)
    || (payload.k === 'ws' && !validDlId128(payload.b))) return 'invalid'; /* loop128 */
  /* loop128: several processes share this DB (db.js) — the old
     SELECT-then-UPDATE let a revoke/delete/expiry committing between
     the two statements still return 'ok' and serve the file after the
     owner was told the link is dead. One conditional UPDATE is the
     gate; classification re-reads only on a miss. */
  const now128 = Date.now();
  const upd128 = db.prepare(`UPDATE download_links
    SET use_count = use_count + 1, last_used_at = ?
    WHERE jti = ? AND uid = ? AND kind = ? AND path = ?
      AND (? = 'dl' OR bot = ?)
      AND (revoked_at IS NULL OR revoked_at = 0) AND expires_at > ?`)
    .run(now128, payload.j, payload.u, payload.k, payload.p,
      payload.k, payload.k === 'ws' ? payload.b : '', now128);
  if (upd128.changes !== 1) {
    const row = db.prepare('SELECT uid, kind, bot, path, revoked_at, expires_at FROM download_links WHERE jti = ?') /* loopnight28 */
      .get(payload.j);
    if (!row) return 'invalid';
    if (row.uid !== payload.u || row.kind !== payload.k || row.path !== payload.p
      || (payload.k === 'ws' && row.bot !== payload.b)) return 'invalid';
    if (row.revoked_at) return 'revoked';
    return 'invalid'; /* loopnight28: row expiry is a gate too */
  }
  /* loopnight20: a link holder could redeem in a loop and grow
     audit_log without limit; use_count still counts every redeem,
     the audit row is at most one per minute per link. */
  if (redeemAuditDue(String(payload.j))) {
    audit(db, `user:${payload.u}`, 'download_link_redeem', `jti=${payload.j} kind=${payload.k}`);
  }
  return 'ok';
}
