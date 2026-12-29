// Account and session core: scrypt passwords, session tokens, Telegram sign-in (OIDC authorization-code flow), OAuth skeleton.
import { scrypt, scryptSync, randomBytes, createHash, createHmac, timingSafeEqual, createVerify, createPublicKey } from 'node:crypto';
import { promisify } from 'node:util';
const scryptAsync = promisify(scrypt);
import { cleanDisplayName } from './name-clean.js';
import { ensureAuthSessionCols } from './schema-registry.js';

/* pwfix1 (2026-12-28, Liam-approved): scrypt N 16384 -> 65536.
   The stored shape already carries N (scrypt$N$salt$hash), so old
   rows verify at their own N and are rehashed to the target on the
   next successful sign-in (maybeUpgradePasswordHash below) — no
   batch migration, no downtime, and rolling this code back does
   not strand upgraded rows (their N travels in the row; the old
   verify path reads it, subject to the maxmem note below).
   maxmem MUST be explicit: N=65536,r=8 needs 128*N*r = 64MiB,
   above Node's 32MiB default, so scrypt throws
   ERR_CRYPTO_INVALID_SCRYPT_PARAMS without it (verified locally).
   Verify sizes maxmem from the row's own N, capped: a planted
   absurd-N row must not become a memory lever. */
const SCRYPT = { N: 65536, r: 8, p: 1, keylen: 64 };
export const SCRYPT_TARGET_N = SCRYPT.N;
const scryptOpts = (N) => ({ N, r: SCRYPT.r, p: SCRYPT.p, maxmem: Math.min(512 * 1024 * 1024, 128 * N * SCRYPT.r + 32 * 1024 * 1024) });

/* loopnight16: request-path hashing/verification goes async — one
   scryptSync blocks the event loop ~50ms, so a handful of sign-ins
   (or a credential-stuffing trickle under the per-IP rate limit)
   serialised every other request behind them, the same defect
   loopnight15 fixed for compression. The sync pair stays for the
   one-time HQ init / CLI only. */
export async function hashPasswordAsync(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(String(password ?? ''), salt, SCRYPT.keylen, scryptOpts(SCRYPT.N));
  return `scrypt$${SCRYPT.N}$${salt.toString('hex')}$${hash.toString('hex')}`;
}
// Valid-format hash of a throwaway password: unknown-account sign-ins
// verify against it so response timing does not reveal whether the
// email is registered (app-api already did this locally; the web /
// MiniApp / HQ faces short-circuited and leaked it).
export const DUMMY_PASSWORD_HASH = 'scrypt$65536$00000000000000000000000000000000$00000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';
export async function verifyPasswordAsync(password, stored) {
  const parsed = parseStoredHash(stored);
  if (!parsed) return false;
  try {
    const actual = await scryptAsync(String(password ?? ''), parsed.salt, parsed.expected.length, scryptOpts(parsed.N));
    return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected);
  } catch { return false; }
}
function parseStoredHash(stored) {
  if (!stored || typeof stored !== 'string' || !stored.startsWith('scrypt$')) return null;
  const [, nStr, saltHex, hashHex] = stored.split('$');
  const N = Number(nStr);
  if (!Number.isInteger(N) || N < 1024 || N > 262144 /* pwfix1: 4x target headroom; beyond that is not a row we wrote */ || (N & (N - 1)) !== 0) return null;
  if (!/^[0-9a-fA-F]+$/.test(saltHex || '') || !/^[0-9a-fA-F]+$/.test(hashHex || '')) return null;
  const expected = Buffer.from(hashHex, 'hex');
  const salt = Buffer.from(saltHex, 'hex');
  if (salt.length < 8 || salt.length > 64 || expected.length < 16 || expected.length > 128) return null;
  return { N, salt, expected };
}

export function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, SCRYPT.keylen, scryptOpts(SCRYPT.N));
  return `scrypt$${SCRYPT.N}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || typeof stored !== 'string' || !stored.startsWith('scrypt$')) return false;
  /* loopnight14: a malformed stored row (truncated fields, non-hex,
     N not a sane power of two) made scryptSync/Buffer.from throw,
     turning one bad row into a 500 on every sign-in attempt for
     that account — and an absurd N would be a memory/CPU lever.
     Anything our own hashPassword could not have written is simply
     not a match. */
  const [, nStr, saltHex, hashHex] = stored.split('$');
  const N = Number(nStr);
  if (!Number.isInteger(N) || N < 1024 || N > 262144 /* pwfix1: 4x target headroom; beyond that is not a row we wrote */ || (N & (N - 1)) !== 0) return false;
  if (!/^[0-9a-fA-F]+$/.test(saltHex || '') || !/^[0-9a-fA-F]+$/.test(hashHex || '')) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const salt = Buffer.from(saltHex, 'hex');
  if (salt.length < 8 || salt.length > 64 || expected.length < 16 || expected.length > 128) return false;
  try {
    const actual = scryptSync(String(password ?? ''), salt, expected.length, scryptOpts(N));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}

/* pwfix1: sign-in-time upgrade. Call ONLY after a successful
   verify with the plaintext in hand; if the row's N is below the
   target, rehash and store. Conditional UPDATE on the exact old
   hash so a concurrent password change is never overwritten.
   Best-effort: any failure leaves the old (still valid) hash and
   must never fail the sign-in. Returns true when upgraded. */
export async function maybeUpgradePasswordHash(db, userId, password, stored) {
  try {
    const parsed = parseStoredHash(stored);
    if (!parsed || parsed.N >= SCRYPT.N) return false;
    const next = await hashPasswordAsync(password);
    const info = db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND password_hash = ?')
      .run(next, userId, stored);
    return Number(info.changes) > 0;
  } catch { return false; }
}

const sha256hex = (s) => createHash('sha256').update(s).digest('hex');

// —— Sessions ——
// Only the newest session per device survives: older sessions with the same user + same device label are replaced when a new one is created; different devices coexist (the account center can kick them).
// T-143: for web sign-ins the stored device label is composite — '<deviceLabel>#<browserId>' (built in
// startSession, pages-auth.js) — so "per device" actually means per browser jar: Safari and the
// home-screen PWA on one phone no longer replace each other. Rows stored before T-143 carry the bare
// label and never match a composite key, so they are never replaced by new sign-ins. Display/naming
// always strips the suffix (see deviceKey below). TG Mini App rows keep the exact TG_DEVICE label.
// Server-side session expiry (strict audit 2026-12-13): 30-day sliding
// window. The cookie Max-Age alone never killed a stolen token; the row
// now carries expires_at, renewed to now+30d once less than half the
// window remains (active users never notice, idle/stolen tokens die).
// Rows predating the column (expires_at NULL) get one grace renewal on
// first sight instead of a mass logout at deploy.
export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
const sessionColsCache = new WeakMap();
function sessionCols(db) {
  let v = sessionColsCache.get(db);
  if (v === undefined) {
    v = ensureAuthSessionCols(db);
    sessionColsCache.set(db, v);
  }
  return v;
}
function sessionHasExpiry(db) { return sessionCols(db).has('expires_at'); }
export function createSession(db, userId, device, ip) {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  /* loopnight30: device label embeds a client-supplied browser id —
     unbounded, every sign-in could park a 64KB label and mint a
     fresh never-replaced session row. Cap the label/ip, and sweep
     this user's expired rows at sign-in (they were only deleted
     when presented, so dead rows accumulated per device). */
  device = String(device || '').slice(0, 200);
  ip = String(ip || '').slice(0, 64);
  if (sessionHasExpiry(db)) {
    try { db.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at IS NOT NULL AND expires_at <= ?').run(userId, now); } catch { /* sweep is hygiene */ }
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND device = ?').run(userId, device);
  if (sessionHasExpiry(db) && sessionCols(db).has('cookie_issued_at')) {
    db.prepare('INSERT INTO sessions (user_id, token_hash, device, ip, created_at, last_seen, expires_at, cookie_issued_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(userId, sha256hex(token), device || '', ip || '', now, now, now + SESSION_TTL_MS, now);
  } else if (sessionHasExpiry(db)) {
    db.prepare('INSERT INTO sessions (user_id, token_hash, device, ip, created_at, last_seen, expires_at) VALUES (?,?,?,?,?,?,?)')
      .run(userId, sha256hex(token), device || '', ip || '', now, now, now + SESSION_TTL_MS);
  } else {
    db.prepare('INSERT INTO sessions (user_id, token_hash, device, ip, created_at, last_seen) VALUES (?,?,?,?,?,?)')
      .run(userId, sha256hex(token), device || '', ip || '', now, now);
  }
  /* loopcont23: per-account session cap. The dedupe key embeds a
     client-supplied browser id, so distinct labels minted unbounded
     live sessions (listSessions only capped the DISPLAY at 100).
     Keep the 50 most recently seen; evicted rows lose their linked
     app tokens too, like every other revocation path. */
  try {
    const stale23 = db.prepare(`SELECT id, token_hash FROM sessions WHERE user_id = ?
      AND token_hash != ? ORDER BY last_seen DESC, id DESC LIMIT -1 OFFSET 49`).all(userId, sha256hex(token));
    for (const r of stale23) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(r.id);
      revokeAppTokens(db, { sessionHash: r.token_hash });
    }
  } catch { /* cap is hygiene; never block sign-in */ }
  return token;
}

export function getSessionUser(db, token) {
  if (!token) return null;
  const hasExp = sessionHasExpiry(db);
  const hasIssued = sessionCols(db).has('cookie_issued_at');
  const row = db.prepare(`SELECT s.id AS sid, s.last_seen AS s_last_seen, s.device AS s_device, s.created_at AS s_created_at${hasExp ? ', s.expires_at AS s_expires_at' : ''}${hasIssued ? ', s.cookie_issued_at AS s_cookie_issued_at' : ''}, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`)
    .get(sha256hex(token));
  if (!row) return null;
  if (row.status === 'blocked') return null; // a blocked account's sessions die immediately
  const now = Date.now();
  if (hasExp) {
    const exp = row.s_expires_at;
    if (exp != null && now > exp) {
      db.prepare('DELETE FROM sessions WHERE id = ?').run(row.sid);
      return null; // idle past the 30-day sliding window: server-side death
    }
    // Sliding renewal at half-life (and one grace renewal for
    // pre-migration NULL rows); last_seen writes throttled to 60s.
    const renew = exp == null || exp - now < SESSION_TTL_MS / 2;
    if (renew || now - row.s_last_seen > 60000) {
      db.prepare('UPDATE sessions SET last_seen = ?, expires_at = ? WHERE id = ?')
        .run(now, renew ? now + SESSION_TTL_MS : exp, row.sid);
    }
  } else if (now - row.s_last_seen > 60000) {
    db.prepare('UPDATE sessions SET last_seen = ? WHERE id = ?').run(now, row.sid);
  }
  // sso1: cookie sliding renewal signal for the server exit. Renew
  // when the server row has <15d left or the cookie was last issued
  // >24h ago (legacy rows: created_at is the best issue estimate).
  // App-linked sessions keep their 90d cookie; web sessions slide 30d.
  const issuedAt = row.s_cookie_issued_at || row.s_created_at || 0;
  const remaining = hasExp && row.s_expires_at != null ? row.s_expires_at - now : SESSION_TTL_MS;
  row._cookieRenew = remaining < SESSION_TTL_MS / 2 || now - issuedAt > 24 * 3600 * 1000;
  row._cookieMaxAge = String(row.s_device || '').startsWith('mlf-ai-native#') ? 90 * 24 * 3600 : 30 * 24 * 3600;
  return row;
}

/* loopnight21: read-only liveness for long-lived connections (WS).
   getSessionUser slides expiry/last_seen — using it for periodic
   revalidation would keep a forgotten tab's session alive forever.
   This checks row existence + blocked + expiry without renewing. */
export function sessionAlive(db, token) {
  if (!token) return false;
  const hasExp = sessionHasExpiry(db);
  const row = db.prepare(`SELECT u.status AS status${hasExp ? ', s.expires_at AS exp' : ''} FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`)
    .get(sha256hex(token));
  if (!row || row.status === 'blocked') return false;
  if (hasExp && row.exp != null && Date.now() > row.exp) return false;
  return true;
}

export function listSessions(db, userId, currentToken) {
  // loopnight6: expired sessions are dead (getSessionUser rejects
  // them) — listing them inflated the device count and offered a
  // revoke button for a session that no longer exists.
  const expFilter = sessionHasExpiry(db) ? ' AND (expires_at IS NULL OR expires_at > ?)' : '';
  const args = sessionHasExpiry(db) ? [userId, Date.now()] : [userId];
  const rows = db.prepare(`SELECT id, device, ip, created_at, last_seen, token_hash FROM sessions WHERE user_id = ?${expFilter} ORDER BY last_seen DESC LIMIT 100`)
    .all(...args); /* loopnight30: was unbounded per account */
  const curHash = currentToken ? sha256hex(currentToken) : '';
  return rows.map(r => ({ id: r.id, device: r.device, ip: r.ip, createdAt: r.created_at, lastSeen: r.last_seen, current: r.token_hash === curHash }));
}

// —— Seen-device / seen-region records for sign-ins ——
// Called at sign-in: decide whether this sign-in is a "new device" or "new region", and record it.
// New device = the user has never signed in with this device label; new region = the device is known but has never signed in from this region.
// Sign-up / first account creation: the caller uses seedOnly to record only, without alerting (see startSession in pages-auth).
export function noteLoginSighting(db, userId, device, region, ip) {
  const dev = String(device || '').slice(0, 200); /* loopnight30 */
  const reg = String(region || '').slice(0, 64);
  ip = String(ip || '').slice(0, 64);
  const now = Date.now();
  const devSeen = db.prepare('SELECT COUNT(*) AS n FROM device_sightings WHERE user_id = ? AND device = ?').get(userId, dev).n > 0;
  const regSeen = devSeen && db.prepare('SELECT COUNT(*) AS n FROM device_sightings WHERE user_id = ? AND device = ? AND region = ?').get(userId, dev, reg).n > 0;
  db.prepare(`INSERT INTO device_sightings (user_id, device, region, ip, first_seen, last_seen) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id, device, region) DO UPDATE SET ip = excluded.ip, last_seen = excluded.last_seen`)
    .run(userId, dev, reg, ip || '', now, now);
  return { isNewDevice: !devSeen, isNewRegion: devSeen && !regSeen };
}

// sso1: revocation consistency — app_tokens must die with the web
// sessions they are linked to (password reset / kick / logout used to
// leave Bearer tokens alive for up to 90d). Table may not exist in
// unit contexts that never created the app API; guard every call.
export function revokeAppTokens(db, { userId = null, sessionHash = null, exceptSessionHash = null, tokenHash = null } = {}) {
  try {
    const now = Date.now();
    if (tokenHash) {
      const row = db.prepare('SELECT session_token_hash FROM app_tokens WHERE token_hash = ?').get(tokenHash);
      const info = db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL').run(now, tokenHash);
      if (row?.session_token_hash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(row.session_token_hash);
      return Number(info.changes);
    }
    if (sessionHash) {
      return Number(db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE session_token_hash = ? AND revoked_at IS NULL').run(now, sessionHash).changes);
    }
    if (userId != null && exceptSessionHash) {
      return Number(db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE user_id = ? AND session_token_hash != ? AND revoked_at IS NULL').run(now, userId, exceptSessionHash).changes);
    }
    if (userId != null) {
      return Number(db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL').run(now, userId).changes);
    }
  } catch { /* app_tokens absent: nothing to revoke */ }
  return 0;
}
/* loopnight19: outstanding sign-in tickets must die with the
   credential event that invalidates them — password reset and
   account block left magic links / app OAuth codes / login and QR
   tickets redeemable; an email change left magic links sent to the
   OLD mailbox able to sign in. Tables are lazy-created; guard each. */
export function revokeLoginTickets(db, userId, { magicOnly = false } = {}) {
  let n = 0;
  const tables = magicOnly
    ? ['app_magic_tokens']
    : ['app_magic_tokens', 'app_oauth_codes', 'app_login_tickets', 'qr_login_tickets'];
  for (const t of tables) {
    try { n += Number(db.prepare(`DELETE FROM ${t} WHERE user_id = ?`).run(userId).changes); }
    catch { /* table absent: nothing to revoke */ }
  }
  return n;
}
export function markSessionCookieIssued(db, sid, maxAgeSec) {
  try {
    const now = Date.now();
    const sets = [];
    if (sessionCols(db).has('cookie_issued_at')) sets.push('cookie_issued_at = ' + now);
    if (sessionHasExpiry(db)) sets.push('expires_at = MAX(COALESCE(expires_at, 0), ' + (now + maxAgeSec * 1000) + ')');
    if (sets.length) db.prepare(`UPDATE sessions SET ${sets.join(', ')} WHERE id = ?`).run(sid);
  } catch { /* renewal bookkeeping must never break a request */ }
}

export function destroySession(db, token) {
  if (!token) return;
  const hash = sha256hex(token);
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
  revokeAppTokens(db, { sessionHash: hash });
}

export function destroyOtherSessions(db, userId, keepToken) {
  const keep = keepToken ? sha256hex(keepToken) : '__none__';
  const info = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, keep);
  revokeAppTokens(db, { userId, exceptSessionHash: keep });
  return Number(info.changes);
}

export function destroySessionById(db, userId, sessionId) {
  const row = db.prepare('SELECT token_hash FROM sessions WHERE user_id = ? AND id = ?').get(userId, sessionId);
  const info = db.prepare('DELETE FROM sessions WHERE user_id = ? AND id = ?').run(userId, sessionId);
  if (row) revokeAppTokens(db, { sessionHash: row.token_hash });
  return Number(info.changes) > 0;
}

// —— Users and third-party identities ——
export function findOrCreateIdentityUser(db, provider, providerUid, username, displayName) {
  const link = db.prepare('SELECT user_id FROM identities WHERE provider = ? AND provider_uid = ?').get(provider, String(providerUid));
  if (link) {
    const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(link.user_id);
    if (existing) return existing;
    /* loopnight15: orphan identity row (user gone, link left) used
       to return undefined and crash the OAuth callback on user.id.
       Drop the dangling link and fall through to a fresh account. */
    db.prepare('DELETE FROM identities WHERE provider = ? AND provider_uid = ?').run(provider, String(providerUid));
  }
  const now = Date.now();
  /* loopnight15: provider profile names bypassed the loopnight14
     name hygiene — a GitHub/Google/Telegram display name carrying
     bidi controls landed in users.display_name verbatim. */
  const name = cleanDisplayName(displayName, 40) || cleanDisplayName(username, 40);
  /* loopnight30: user+identity inserts were two bare statements —
     a concurrent first sign-in for the same identity hit the
     UNIQUE(provider, provider_uid) constraint AFTER inserting its
     user row, leaving an orphan account and a 500 callback. One
     IMMEDIATE unit; on a lost race, return the winner's account. */
  db.exec('BEGIN IMMEDIATE');
  try {
    const raced = db.prepare('SELECT user_id FROM identities WHERE provider = ? AND provider_uid = ?').get(provider, String(providerUid));
    if (raced) {
      const winner = db.prepare('SELECT * FROM users WHERE id = ?').get(raced.user_id);
      db.exec('COMMIT');
      if (winner) return winner;
      db.prepare('DELETE FROM identities WHERE provider = ? AND provider_uid = ?').run(provider, String(providerUid));
      db.exec('BEGIN IMMEDIATE');
    }
    const info = db.prepare('INSERT INTO users (email, password_hash, display_name, created_at) VALUES (NULL, NULL, ?, ?)')
      .run(name, now);
    db.prepare('INSERT INTO identities (user_id, provider, provider_uid, username, created_at) VALUES (?,?,?,?,?)')
      .run(info.lastInsertRowid, provider, String(providerUid), cleanDisplayName(username, 120), now);
    const created = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    db.exec('COMMIT');
    return created;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
}

export function listIdentities(db, userId) {
  return db.prepare('SELECT provider, username, created_at FROM identities WHERE user_id = ? ORDER BY created_at').all(userId);
}

// —— Telegram Login Widget verification (legacy channel) ——
// [T-72 F-2] The sign-in page now uses OIDC (see the section below); this function is no longer called by the sign-in chain. It is kept because
// historical vector tests outside the Mini App still pin the official algorithm, and the algorithm itself is correct — confirm there are no references before deleting.
// Algorithm: secret_key = SHA256(bot_token); check_string is every field except hash, sorted by key, joined line by line as "k=v";
// hash must equal the hex of HMAC_SHA256(check_string, secret_key).
export function verifyTelegramAuth(data, botToken, maxAgeSec = 86400) {
  if (!data || typeof data !== 'object' || !data.hash || !data.id) return { ok: false, reason: 'missing_fields' };
  const { hash, ...rest } = data;
  /* loopnight30: non-scalar field values stringified into the check
     string ("[object Object]") — a shape the widget never sends. */
  if (Object.values(rest).some(v => v !== undefined && typeof v !== 'string' && typeof v !== 'number')) {
    return { ok: false, reason: 'bad_fields' };
  }
  const checkString = Object.keys(rest)
    .filter(k => rest[k] !== undefined && rest[k] !== '')
    .sort()
    .map(k => `${k}=${rest[k]}`)
    .join('\n');
  const secret = createHash('sha256').update(botToken).digest();
  const computed = createHmac('sha256', secret).update(checkString).digest('hex');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(String(hash), 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad_hash' };
  /* loopnight30: a future auth_date never went stale. */
  if (rest.auth_date && Math.abs(Date.now() / 1000 - Number(rest.auth_date)) > maxAgeSec) return { ok: false, reason: 'stale' };
  return { ok: true, telegramId: String(rest.id), username: rest.username || '', displayName: [rest.first_name, rest.last_name].filter(Boolean).join(' ') };
}

// —— OAuth authorization links (only called when credentials are complete) ——
export function githubAuthorizeUrl(clientId, redirectUri, state) {
  const u = new URL('https://github.com/login/oauth/authorize');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('scope', 'read:user user:email');
  u.searchParams.set('state', state);
  return u.toString();
}

export function googleAuthorizeUrl(clientId, redirectUri, state) {
  const u = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid email profile');
  u.searchParams.set('state', state);
  return u.toString();
}

// —— Telegram sign-in OIDC (F-2, T-72 group 4; same approach as the main site's egame routes/auth.js) ——
// Authorization code + PKCE (S256) + state stored in the DB (pending_flows, routing layer) + JWKS verification of id_token.
// iss is pinned to https://oauth.telegram.org; any JWKS fetch failure is fail-closed (prefer a failed sign-in
// over accepting an unverified token). The old Login Widget's iframe had a fixed width that ignored its container and showed black blocks on narrow screens,
// and its verification surface (bot-token HMAC) was coupled to the sign-in surface — this flow replaces it entirely.
export const TG_OIDC_ISSUER = 'https://oauth.telegram.org';
export const TG_OIDC_JWKS_URL = `${TG_OIDC_ISSUER}/.well-known/jwks.json`;

// PKCE：challenge = BASE64URL(SHA256(verifier))（RFC 7636 §4.2）。
export const pkceChallenge = (verifier) => createHash('sha256').update(String(verifier)).digest('base64url');
export const newPkceVerifier = () => randomBytes(32).toString('base64url');

export function telegramOidcAuthorizeUrl({ clientId, redirectUri, state, codeChallenge }) {
  const u = new URL(`${TG_OIDC_ISSUER}/auth`);
  u.searchParams.set('client_id', clientId);
  u.searchParams.set('redirect_uri', redirectUri);
  u.searchParams.set('response_type', 'code');
  u.searchParams.set('scope', 'openid profile');
  u.searchParams.set('state', state);
  u.searchParams.set('code_challenge', codeChallenge);
  u.searchParams.set('code_challenge_method', 'S256');
  return u.toString();
}

// Pure function: verify an id_token against a given JWKS document (RS256 signature + iss/aud/exp). Unit-testable —
// tests self-sign tokens with a local RSA key and supply their own JWKS document for the full path and negative cases.
export function verifyIdTokenWithJwks(idToken, jwks, { clientId, now = Date.now(), issuer = TG_OIDC_ISSUER } = {}) {
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) return { ok: false, reason: 'malformed' };
  let header, claims;
  try {
    header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch { return { ok: false, reason: 'malformed' }; }
  if (!header || header.alg !== 'RS256' || !header.kid) return { ok: false, reason: 'bad_header' };
  const jwk = (jwks && Array.isArray(jwks.keys) ? jwks.keys : []).find(k => k.kid === header.kid && (k.kty === 'RSA' || !k.kty));
  if (!jwk) return { ok: false, reason: 'unknown_kid' };
  let verified = false;
  try {
    const key = createPublicKey({ key: jwk, format: 'jwk' });
    verified = createVerify('RSA-SHA256').update(`${parts[0]}.${parts[1]}`).verify(key, Buffer.from(parts[2], 'base64url'));
  } catch { return { ok: false, reason: 'verify_error' }; }
  if (!verified) return { ok: false, reason: 'bad_signature' };
  /* loopnight30: claims could be null/an array (claims.iss threw)
     and a non-scalar sub stringified to "[object Object]" — one
     shared identity for every such token. */
  if (!claims || typeof claims !== 'object' || Array.isArray(claims)) return { ok: false, reason: 'malformed' };
  if (claims.iss !== issuer) return { ok: false, reason: 'bad_iss' };
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!aud.includes(clientId)) return { ok: false, reason: 'bad_aud' };
  if (!claims.exp || Number(claims.exp) * 1000 <= now) return { ok: false, reason: 'expired' };
  if (claims.nbf && Number(claims.nbf) * 1000 > now + 60000) return { ok: false, reason: 'not_yet_valid' };
  const sub = claims.sub || claims.id;
  if ((typeof sub !== 'string' && typeof sub !== 'number') || !String(sub)) return { ok: false, reason: 'no_subject' };
  const str = (v) => (typeof v === 'string' ? v : '');
  return {
    ok: true,
    telegramId: String(sub),
    username: str(claims.preferred_username) || str(claims.username),
    displayName: str(claims.name) || [str(claims.given_name), str(claims.family_name)].filter(Boolean).join(' '),
    claims,
  };
}

// JWKS fetch (in-process cache of 1 hour, same policy as the main site); failures throw and the caller fails closed.
let jwksCache = { at: 0, doc: null };
let jwksInflight = null;
export async function fetchTelegramJwks(fetchFn = fetch) {
  if (jwksCache.doc && Date.now() - jwksCache.at < 3600 * 1000) return jwksCache.doc;
  /* loopnight17: no timeout (a stalled JWKS endpoint hung Telegram
     sign-in indefinitely) and every concurrent cache-miss fetched
     its own copy. One in-flight fetch serves all, 10s bound. */
  if (jwksInflight) return jwksInflight;
  jwksInflight = (async () => {
    const res = await fetchFn(TG_OIDC_JWKS_URL, { signal: AbortSignal.timeout(10000) });
    if (!res || !res.ok) throw new Error('jwks_fetch_failed');
    const doc = await res.json();
    if (!doc || !Array.isArray(doc.keys) || doc.keys.length > 50) throw new Error('jwks_bad_shape'); /* loopnight30 */
    jwksCache = { at: Date.now(), doc };
    return doc;
  })();
  try { return await jwksInflight; } finally { jwksInflight = null; }
}

export async function verifyTelegramIdToken(idToken, clientId, { fetchFn = fetch } = {}) {
  try {
    const jwks = await fetchTelegramJwks(fetchFn);
    return verifyIdTokenWithJwks(idToken, jwks, { clientId });
  } catch {
    return { ok: false, reason: 'jwks_unavailable' }; // fail-closed
  }
}

// Exchange the authorization code for a token: POST /token, Basic(client_id:client_secret) + code + redirect_uri + code_verifier.
export async function exchangeTelegramCode({ clientId, clientSecret, code, redirectUri, codeVerifier }, fetchFn = fetch) {
  try {
    const res = await fetchFn(`${TG_OIDC_ISSUER}/token`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
      },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: codeVerifier }),
      redirect: 'error', /* loopnight36: Basic client_secret must not follow a redirect */
      signal: AbortSignal.timeout(10000), /* loopnight17: was unbounded */
    });
    if (!res || !res.ok) return null;
    const doc = await res.json();
    return doc && typeof doc.id_token === 'string' && doc.id_token.length <= 16384 ? doc : null; /* loopnight30 */
  } catch { return null; }
}

export const newState = () => randomBytes(16).toString('base64url');
export const deviceLabel = (ua = '') =>
  /iphone|ipad/i.test(ua) ? 'ios' : /android/i.test(ua) ? 'android' : /mac/i.test(ua) ? 'mac' : /windows/i.test(ua) ? 'windows' : /linux/i.test(ua) ? 'linux' : 'unknown';
// Device labels are stored only as stable keys (the return value of the formula above); rendering localizes them by page language.
// Chinese labels already stored in old databases (written before 2026-11-12) are mapped at the render layer too; no data migration.
const DEVICE_LEGACY = { 'iOS 设备': 'ios', 'Android 设备': 'android', 'Mac': 'mac', 'Windows PC': 'windows', 'Linux': 'linux', '未知设备': 'unknown' };
// T-143: session rows may carry a per-browser suffix ('ios#<browserId>'); the device key used for
// naming is always the base class before '#'. Legacy Chinese labels are mapped on the base too.
export const deviceKey = (stored) => {
  const base = String(stored || '').split('#')[0];
  return DEVICE_LEGACY[base] || base;
};
// names = { ios, android, mac, windows, linux, unknown } (callers take the auth.device* entries from the dictionary for the page language).
export function deviceDisplayName(stored, names) {
  const key = deviceKey(stored);
  return (names && names[key]) || stored || '—';
}
