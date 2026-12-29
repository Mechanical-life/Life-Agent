// Life native app login API (2026-12-12, Liam-approved production change).
//
// Contract (native client):
//   POST /api/app/login  JSON {email, password, deviceId, deviceName}
//     -> 200 {ok:true, token, expiresAt, csrfToken, user:{id,email,displayName}}
//        + Set-Cookie bw_session (the existing web session cookie) so the
//        native client can call the existing /agent/hosted/* APIs with
//        cookie + x-csrf-token exactly like the web chat does.
//   GET  /api/app/me     Authorization: Bearer <token>  (or bw_session cookie)
//     -> 200 {ok:true, user:{id,email,displayName}, csrfToken?}
//   POST /api/app/register/code    JSON {email, password, displayName?, tos:true}
//     -> 200 {ok:true, pendingToken, expiresIn:600, resendAfter:60}
//        Same answer whether or not the email is already registered
//        (anti-enumeration, magic-link discipline): a registered
//        address gets a decoy pending + an unmailed code, so shape,
//        cooldown and daily caps are indistinguishable. No mail
//        channel configured (production) -> 501 register_unavailable
//        so the app hides the entry. Password >= 10 chars; the
//        pending payload parks only the scrypt pwHash, never the
//        plaintext (same shape as web /register/code).
//   POST /api/app/register/verify  JSON {pendingToken, code, deviceId, deviceName}
//     -> 200 login shape {ok:true, token, expiresAt, csrfToken,
//        user} + bw_session cookie, exactly like /api/app/login.
//        Wrong/exhausted code -> 400 badcode; expired pending/code
//        -> 400 expired. A decoy pending (already-registered email)
//        or an account created in between answers badcode too.
//   POST /api/app/logout Authorization: Bearer <token>
//     -> 200 {ok:true}; revokes the app token AND its linked web session.
//   Errors are always JSON {ok:false, error, message}: 401 generic bad
//   credentials (no user enumeration), 429 rate limited (+Retry-After).
//
// Security shape:
//   - Passwords verify through the existing scrypt verifyPassword; unknown
//     email / passwordless account / blocked account all take the same
//     generic 401 path, with a dummy scrypt verify so timing does not
//     reveal whether the account exists. Web login + Turnstile untouched.
//   - App tokens are 48 random bytes; only their SHA-256 hash is stored
//     (app_tokens), expiry 90 days, revocable, one live token per
//     user+device (a fresh login on the same device revokes the old one
//     and, via createSession's per-device dedupe, its web session too).
//   - The linked web session uses device label 'mlf-ai-native#<deviceId>'
//     so it never replaces (or is replaced by) a browser session.
//   - Rate limit: 5 failures per IP+email per 15 min -> lockout, doubling
//     on repeat (15m, 30m, 1h, ... capped 4h); plus 20 failures per IP
//     per 15 min across emails (spray guard). In-memory like server.js's
//     existing auth limiter; a restart clears it, successes clear the
//     IP+email bucket. Every outcome lands in audit_log (no passwords,
//     no tokens, email only as a truncated hash on failures).
//   - CSRF: login is a credential POST from a non-browser client (same
//     class as the web /login exemption in csrf.js); logout requires the
//     Bearer token, or cookie + valid x-csrf-token, so a cross-site form
//     cannot log the app out. This handler is intercepted in server.js
//     before the site/CSRF layers, like the other machine faces.
import { randomBytes, createHash } from 'node:crypto';
import { verifyPasswordAsync, hashPasswordAsync, maybeUpgradePasswordHash, DUMMY_PASSWORD_HASH, createSession, getSessionUser, destroySession, noteLoginSighting } from './auth.js'; /* pwfix1 */
import { issueCode, verifyCode, voidIssuedCode, createPending, getPending, dropPending, CODE_TTL_MS, CODE_RESEND_MS } from './codes.js'; /* pwfix1 */
import { cleanDisplayName } from './name-clean.js'; /* pwfix1 */
import { csrfToken, csrfValid } from './csrf.js';
import { clientIp, capMap } from './client-ip.js';
import { normalizeEmailInput, emailOk } from './ident-norm.js'; /* loopnight43 */ /* pwfix1 */
import { pick, negotiateLang, normalizeLang } from './i18n.js'; /* loop296 */
import { ensureAppTables } from './schema-registry.js'; /* decouple D10 */
export { ensureAppTables };

export const APP_API_PREFIX = '/api/app';
const TOKEN_TTL_MS = 90 * 24 * 3600 * 1000;
const FAIL_LIMIT = 5;               // per IP+email
const IP_FAIL_LIMIT = 20;           // per IP, all emails
const WINDOW_MS = 15 * 60 * 1000;
const MAX_LOCK_MS = 4 * 3600 * 1000;
/* pwfix1: the local DUMMY_HASH copy (stale N=16384, unused — login
   verifies against auth.js DUMMY_PASSWORD_HASH) is removed so the
   dummy's N can never drift from the target again. */

const sha256hex = (s) => createHash('sha256').update(String(s)).digest('hex');
/* loop132: slice by code point — UTF-16 slice split surrogate pairs
   in deviceId/deviceName into lone surrogates stored in app_tokens. */
const clean = (v, max) => [...String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().toWellFormed()].slice(0, max).join('');


// Shared Bearer resolution for sibling machine faces (qr-login).
/* loopnight20: bounded audit/console throttling for reject paths
   an unauthenticated caller can repeat without limit. */
const auditThrottleAt = new Map(); // key -> ts
function auditThrottleDue(key) {
  const now = Date.now();
  if (now - (auditThrottleAt.get(key) || 0) < 60000) return false;
  auditThrottleAt.delete(key); auditThrottleAt.set(key, now);
  if (auditThrottleAt.size > 10000) capMap(auditThrottleAt, 10000);
  return true;
}
/* loopnight20: last_used_at was rewritten on every bearer request
   (web sessions already throttle last_seen to 60s in auth.js) —
   pure WAL churn under polling. Same 60s discipline. */
function touchAppToken(db, row) {
  const now = Date.now();
  if (now - Number(row.last_used_at || 0) > 60000) {
    db.prepare('UPDATE app_tokens SET last_used_at = ? WHERE id = ?').run(now, row.id);
    row.last_used_at = now;
  }
}

/* loop132: a token row is live only in the exact shape login/refresh
   write — revoked_at NULL (0 tolerated for legacy rows) and a finite
   numeric future expires_at. Garbage shapes failed OPEN before:
   expires_at='abc' made `<= Date.now()` a NaN comparison (immortal
   token, and me() 500'd on new Date('abc').toISOString()), and
   revoked_at='' read as not-revoked. Fail closed on shape. */
function tokenRowLive(row, now = Date.now()) {
  return !!row
    && (row.revoked_at === null || row.revoked_at === undefined || row.revoked_at === 0)
    && typeof row.expires_at === 'number' && Number.isFinite(row.expires_at)
    && row.expires_at > now;
}
function tokenRowRevoked(row) {
  return !!row && row.revoked_at !== null && row.revoked_at !== undefined && row.revoked_at !== 0;
}

// Returns {row,user} or null; revoked/expired/blocked collapse to null.
export function resolveAppBearer(db, token) {
  if (!token) return null;
  ensureAppTables(db);
  const row = db.prepare('SELECT * FROM app_tokens WHERE token_hash = ?').get(sha256hex(token));
  if (!tokenRowLive(row)) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
  if (!user || user.status === 'blocked') return null;
  touchAppToken(db, row); /* loopnight20 */
  return { row, user };
}

// Failure guard with progressive lockout. Exported for tests; `now` is
// injectable so lockout timing can be pinned without sleeping.
export function createLoginGuard(nowFn = () => Date.now()) {
  const buckets = new Map(); // key -> {fails:[ts], lockedUntil, strikes}
  const prune = (b, now) => { b.fails = b.fails.filter((t) => now - t < WINDOW_MS); };
  function bucket(key) {
    let b = buckets.get(key);
    if (!b) {
      b = { fails: [], lockedUntil: 0, strikes: 0 };
      buckets.set(key, b);
      // loopfix8: hard cap — sweep dead buckets, then evict oldest
      // non-locked first so flooding unique keys cannot reset locks.
      if (buckets.size > 10000) {
        const now = nowFn();
        capMap(buckets, 10000, (x) => x.lockedUntil <= now && !x.fails.some((t) => now - t < WINDOW_MS));
        if (buckets.size > 10000) {
          for (const [k, x] of buckets) {
            if (buckets.size <= 10000) break;
            if (k !== key && x.lockedUntil <= now) buckets.delete(k);
          }
        }
        capMap(buckets, 10000);
      }
    }
    return b;
  }
  return {
    // Seconds until retry allowed, or 0 when not locked.
    retryAfter(keys) {
      const now = nowFn();
      let wait = 0;
      for (const k of keys) {
        const b = buckets.get(k);
        if (b && b.lockedUntil > now) wait = Math.max(wait, Math.ceil((b.lockedUntil - now) / 1000));
      }
      return wait;
    },
    remaining(key, limit) {
      const b = buckets.get(key);
      if (!b) return limit;
      prune(b, nowFn());
      return Math.max(0, limit - b.fails.length);
    },
    fail(key, limit) {
      const now = nowFn();
      const b = bucket(key);
      prune(b, now);
      b.fails.push(now);
      if (b.fails.length >= limit) {
        b.strikes += 1;
        const lock = Math.min(WINDOW_MS * 2 ** (b.strikes - 1), MAX_LOCK_MS);
        b.lockedUntil = now + lock;
        b.fails = [];
        return Math.ceil(lock / 1000);
      }
      return 0;
    },
    succeed(key) { buckets.delete(key); },
    // Test/ops introspection only.
    _size: () => buckets.size,
  };
}


// Bucket key for an IP: IPv6 privacy addresses rotate inside a /64, so
// the guard keys on the /64 prefix; IPv4 keys on the full address.
export function ipBucketKey(ip) {
  const v = String(ip || '').trim().toLowerCase().split('%')[0];
  /* loopnight31: IPv4-mapped IPv6 keys on the embedded IPv4 —
     the /64 slice put every mapped client in one shared bucket. */
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return mapped[1];
  const mappedHex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(v);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  if (!v.includes(':')) return v;
  const [head, tail] = v.split('::');
  const h = head ? head.split(':') : [];
  const t = tail ? tail.split(':') : [];
  const groups = [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t];
  return groups.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':') + '::/64'; /* loopnight31: canonical hex groups */
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* malformed cookie: ignore */ } }
  }
  return out;
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > 16 * 1024) throw new Error('body too large');
    chunks.push(c);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  const v = JSON.parse(raw);
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('bad json');
  return v;
}

export function createAppApi({ db, cfg }) {
  ensureAppTables(db);
  const guard = createLoginGuard();
  const inflight = new Map(); // loopnight31: concurrent verify reservations
  const loginInflight = (key, cap) => {
    const n = inflight.get(key) || 0;
    if (n >= cap) return false;
    inflight.set(key, n + 1);
    return true;
  };
  const loginRelease = (key) => {
    const n = (inflight.get(key) || 0) - 1;
    if (n <= 0) inflight.delete(key); else inflight.set(key, n);
  };
  const audit = (actor, action, detail) => {
    try {
      db.prepare('INSERT INTO audit_log (actor, action, detail, created_at) VALUES (?,?,?,?)')
        .run(String(actor || ''), action, String(detail || '').slice(0, 300), Date.now());
    } catch { /* audit must never break auth */ }
  };
  const userView = (u) => ({ id: u.id, email: u.email || null, displayName: u.display_name || '' });

  function send(res, status, obj, extraHeaders = {}) {
    const body35 = JSON.stringify(obj ?? {}); /* loopcont35: never an empty body */
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Length': Buffer.byteLength(body35), /* loopcont35 */
      ...extraHeaders,
    });
    res.end(body35);
  }
  const fail = (res, status, error, message, headers) => send(res, status, { ok: false, error, message }, headers);

  function sessionCookie(req, value, maxAgeSec) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
      || (req.headers['cf-ray'] ? 'https' : 'http');
    const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '')
      : (cfg.cookieSecure === 'true' ? '; Secure' : '');
    const domain = cfg.cookieDomain ? `; Domain=${cfg.cookieDomain}` : '';
    return `bw_session=${encodeURIComponent(value)}; Path=/${domain}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
  }

  function bearerToken(req) {
    const h = String(req.headers.authorization || '');
    const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/i.exec(h.trim());
    return m ? m[1] : '';
  }

  // Resolve a Bearer app token to {row, user} or null (unknown / revoked /
  // expired / blocked all collapse to null — no oracle).
  function userByBearer(token) {
    if (!token) return null;
    const row = db.prepare('SELECT * FROM app_tokens WHERE token_hash = ?').get(sha256hex(token));
    if (!tokenRowLive(row)) return null; /* loop132: shape fail-closed, as resolveAppBearer */
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || user.status === 'blocked') return null;
    touchAppToken(db, row); /* loopnight20 */
    return { row, user };
  }

  async function login(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop296: any stated field outside the app login
       contract {email, password, deviceId, deviceName}
       was swallowed and the login really executed --
       register/code and register/verify already refuse
       stated extras (statedBad, pwfix1), but this door
       did not: JSON keep=false/"0"/0/null/["yes"]/{}/true,
       a stated cancel=true/dry_run=true/preview=true/
       confirm=false/login=false, a body userId naming
       another account, a stated scope=/role=/admin=/
       lang=/tos= the handler never reads, or a garbage
       key beside valid credentials still minted a real
       90-day app token + linked web session, revoked the
       predecessor token on the same device, and filed
       the app_login_success audit row; bracket keys
       keep[]=false / keep[x]="0" / userId[x]=... /
       email[x]=... / deviceId[x]=... beside valid
       credentials did the same; and a lone stated field
       (keep=false with no credentials) fell into the
       generic 401 invalid_credentials with no stated
       answer. A stated "do not log in / preview only"
       really minting a session (and killing the old
       device token) is this face's worst shape. Refuse
       whole (400 badapplogin296 + errBadAppLogin296, no
       token/session minted, no predecessor revoked, no
       audit row, no login-guard attempt burned) right
       after readJson and before any credential read,
       rate bucket or account lookup, so the refusal
       itself cannot enumerate accounts; a clean request
       ({email, password, deviceId?, deviceName?} only)
       and every existing verdict (401 generic, 429
       lockout, 400 bad_request on malformed/non-object
       JSON -- a form-encoded body is not JSON and
       already refuses there, never executes) are
       unchanged. Wallet points-buy/subscribe stay
       registered for later rounds (hosted-stop, not
       really executing); the four/prefs _csrf form
       shape stays registered separately (a transport
       field refused, not a stated field swallowed). */
    if (Object.keys(body).some((k296) => k296 !== 'email'
        && k296 !== 'password' && k296 !== 'deviceId'
        && k296 !== 'deviceName')) {
      const cookieLang296 = (() => {
        const m296 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m296) return null;
        try { return normalizeLang(decodeURIComponent(m296[1])); } catch { return normalizeLang(m296[1]); }
      })();
      const lang296 = cookieLang296
        || negotiateLang(req.headers['accept-language']) || 'en';
      return send(res, 400, { ok: false, error: 'badapplogin296',
        code: 'badapplogin296',
        message: pick('auth', lang296).errBadAppLogin296 });
    }
    const email = normalizeEmailInput(body.email); /* loopnight43: fullwidth-typed email finds the account; no silent truncation */
    const password = typeof body.password === 'string' ? body.password : '';
    const deviceId = clean(body.deviceId, 128) || 'unknown';
    const deviceName = clean(body.deviceName, 80);
    if (!email || !password || password.length > 512) {
      return fail(res, 401, 'invalid_credentials', 'Invalid email or password.');
    }
    const ipKeyBase = ipBucketKey(ip);
    const pairKey = `pair|${ipKeyBase}|${email}`;
    const ipKey = `ip|${ipKeyBase}`;
    const wait = guard.retryAfter([pairKey, ipKey]);
    const rateHeaders = () => ({
      'X-RateLimit-Limit': String(FAIL_LIMIT),
      'X-RateLimit-Remaining': String(guard.remaining(pairKey, FAIL_LIMIT)),
    });
    if (wait > 0) {
      /* loopnight20: this audit ran on every request WHILE locked
         out — the lockout itself became an unauthenticated
         audit_log write amplifier. One row per minute per
         ip+account; the 429 answer is unchanged. */
      if (auditThrottleDue(`app_login_rate_limited|${ip}|${sha256hex(email).slice(0, 16)}`)) {
        audit('anon', 'app_login_rate_limited', `ip=${ip} emailHash=${sha256hex(email).slice(0, 16)}`);
      }
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.',
        { 'Retry-After': String(wait), ...rateHeaders() });
    }
    /* loopnight31: the guard only records failures AFTER the
       scrypt await, so a parallel burst all passed the lock check
       before any failure landed (guessing burst + scrypt CPU).
       Reserve in-flight slots per pair/IP for the verify window. */
    const pairReserved = loginInflight(pairKey, 3);
    const ipReserved = pairReserved && loginInflight(ipKey, 10);
    if (!pairReserved || !ipReserved) {
      if (pairReserved) loginRelease(pairKey);
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.',
        { 'Retry-After': '5', ...rateHeaders() });
    }
    let passwordOk;
    const u = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    try {
      passwordOk = await verifyPasswordAsync(password, u?.password_hash || DUMMY_PASSWORD_HASH); /* loopnight16 */
    } finally { loginRelease(pairKey); loginRelease(ipKey); }
    if (!u || !u.password_hash || !passwordOk || u.status === 'blocked') {
      const lockPair = guard.fail(pairKey, FAIL_LIMIT);
      const lockIp = guard.fail(ipKey, IP_FAIL_LIMIT);
      audit('anon', 'app_login_failed', `ip=${ip} emailHash=${sha256hex(email).slice(0, 16)} device=${deviceName}`);
      const lock = Math.max(lockPair, lockIp);
      if (lock > 0) {
        return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.',
          { 'Retry-After': String(lock), ...rateHeaders() });
      }
      return fail(res, 401, 'invalid_credentials', 'Invalid email or password.', rateHeaders());
    }
    guard.succeed(pairKey);
    /* pwfix1: rehash-on-sign-in (old N rows upgrade in place). */
    await maybeUpgradePasswordHash(db, u.id, password, u.password_hash);
    return mintAppSession(req, res, ip, u, deviceId, deviceName, 'app_login_success', rateHeaders());
  }

  // Mint the exact session /api/app/login mints (app token family +
  // linked mlf-ai-native#<deviceId> web session + 90d cookie).
  // Register-verify reuses it so a fresh account lands signed in
  // with identical refresh/revocation behaviour.
  function mintAppSession(req, res, ip, u, deviceId, deviceName, auditAction, extraHeaders = {}) {
    const now = Date.now();
    const expiresAt = now + TOKEN_TTL_MS;
    // One live token per user+device: revoke predecessors (their linked
    // web session dies via createSession's same-device dedupe below).
    db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL')
      .run(now, u.id, deviceId);
    /* loop132: this sweep ran on EVERY login (any user) and deleted
       rotated-out rows the moment their own expires_at passed — erasing
       the reuse evidence refresh() needs while the family successor
       (minted at rotation, +90d) still lives, so a stolen rotated token
       presented after an unrelated login no longer revoked the family.
       Keep rotated rows until rotated_at + TOKEN_TTL (successor dead by
       then); garbage-shape non-rotated rows are dead under tokenRowLive
       and sweep with the expired ones. */
    db.prepare(`DELETE FROM app_tokens
      WHERE (rotated_at IS NULL
              AND (typeof(expires_at) NOT IN ('integer','real') OR expires_at <= ?))
         OR (typeof(rotated_at) IN ('integer','real') AND rotated_at <= ?)`)
      .run(now, now - TOKEN_TTL_MS);

    const region = String(req.headers['cf-ipcountry'] || '').toUpperCase() === 'CN' ? 'cn' : 'intl';
    const sight = noteLoginSighting(db, u.id, 'mlf-ai-native', region, ip);
    const sessionToken = createSession(db, u.id, `mlf-ai-native#${deviceId}`, ip);
    const token = randomBytes(48).toString('base64url');
    const familyId = randomBytes(16).toString('base64url');
    db.prepare(`INSERT INTO app_tokens
      (user_id, token_hash, session_token_hash, device_id, device_name, ip, created_at, expires_at, last_used_at, family_id)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(u.id, sha256hex(token), sha256hex(sessionToken), deviceId, deviceName, ip, now, expiresAt, now, familyId);
    audit(`user:${u.id}`, auditAction, `ip=${ip} device=${deviceName}`);
    if ((sight.isNewDevice || sight.isNewRegion) && u.email && now - u.created_at > 10 * 60 * 1000) {
      // Same new-device alert as web sign-in (best effort, never blocks).
      import('./mailer.js')
        .then((m) => m.sendLoginAlertMail(cfg, { to: u.email, device: 'Life app', region, ip }))
        .catch(() => {});
    }
    return send(res, 200, {
      ok: true,
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      csrfToken: csrfToken(cfg, 'user', sessionToken),
      user: userView(u),
    }, { 'Set-Cookie': sessionCookie(req, sessionToken, TOKEN_TTL_MS / 1000), ...extraHeaders });
  }

  /* pwfix1: app registration (email code), reusing codes.js +
     pending pwHash exactly like web /register/code|verify, with
     the loop276/280 stated-field discipline in JSON form: only
     the named fields may be stated, known fields must be stated
     as their real type, anything else refuses whole (400
     bad_register_fields, no code, no pending, no mail, no rate
     burn beyond the shape check) before any lookup — so the
     refusal itself cannot enumerate accounts. */
  const regHits = new Map();
  function regLimited(key, limit, windowMs) {
    const now = Date.now();
    const arr = (regHits.get(key) || []).filter((t) => now - t < windowMs);
    regHits.delete(key);
    if (arr.length >= limit) { regHits.set(key, arr); return true; }
    arr.push(now);
    regHits.set(key, arr);
    if (regHits.size > 10000) capMap(regHits, 10000);
    return false;
  }
  function statedBad(body, allowed, stringFields) {
    if (Object.keys(body).some((k) => !allowed.includes(k))) return true;
    return stringFields.some((f) => body[f] !== undefined && typeof body[f] !== 'string');
  }

  async function registerCode(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    if (statedBad(body, ['email', 'password', 'displayName', 'tos'], ['email', 'password', 'displayName'])) {
      return fail(res, 400, 'bad_register_fields', 'Invalid request.');
    }
    const email = normalizeEmailInput(body.email);
    const password = typeof body.password === 'string' ? body.password : '';
    if (!emailOk(email)) return fail(res, 400, 'email', 'Please enter a valid email address.');
    if (password.length < 10 || password.length > 512) {
      return fail(res, 400, 'pw', 'Password must be at least 10 characters.');
    }
    if (body.tos !== true) return fail(res, 400, 'tos', 'Please accept the terms to continue.');
    /* loop160 shape: a stated over-long name refuses, never truncates. */
    if (Array.from(cleanDisplayName(body.displayName, 41)).length > 40) {
      return fail(res, 400, 'name_too_long', 'Display name is too long.');
    }
    const name = cleanDisplayName(body.displayName, 40);
    if (!cfg.resendApiKey && cfg.mode === 'production') {
      return fail(res, 501, 'register_unavailable', 'Registration is not available right now.');
    }
    const ipKeyBase = ipBucketKey(ip);
    if (regLimited(`reg-code|ip|${ipKeyBase}`, 10, 15 * 60 * 1000)
      || regLimited(`reg-code|email|${sha256hex(email).slice(0, 24)}`, 5, 15 * 60 * 1000)) {
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.', { 'Retry-After': '60' });
    }
    /* scrypt is the expensive leg: reserve in-flight slots like
       login (loopnight31) so a parallel burst cannot queue
       unbounded hashing behind the rate checks. */
    const pairKey = `reg|${ipKeyBase}|${email}`;
    const ipKey = `regip|${ipKeyBase}`;
    const pairReserved = loginInflight(pairKey, 3);
    const ipReserved = pairReserved && loginInflight(ipKey, 10);
    if (!pairReserved || !ipReserved) {
      if (pairReserved) loginRelease(pairKey);
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.', { 'Retry-After': '5' });
    }
    try {
      const exists = Boolean(db.prepare('SELECT id FROM users WHERE email = ?').get(email));
      /* Hash even on the decoy leg: timing must not split
         registered from unregistered. Only the hash is parked. */
      const pwHash = await hashPasswordAsync(password);
      const issued = issueCode(db, cfg, { email, purpose: 'register', ip });
      if (!issued.ok) {
        const retry = issued.error === 'cooldown' ? String(issued.retryAfterSec || 60) : '3600';
        return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.', { 'Retry-After': retry });
      }
      const payload = exists ? { decoy: true } : { pwHash, name };
      const devEcho = !cfg.resendApiKey && cfg.mode !== 'production';
      if (devEcho && !exists) payload.devCode = issued.code;
      const pendingToken = createPending(db, { kind: 'app_register', email, payload });
      audit('anon', 'app_register_code_requested', `ip=${ip} emailHash=${sha256hex(email).slice(0, 16)}`);
      if (!exists && cfg.resendApiKey) {
        /* Fire-and-forget like magic-request: awaiting the provider
           would split real from decoy by timing and by honest-fail
           shape. On failure void the code + drop the pending so an
           immediate retry is not cooldown-blocked (loopcont1). */
        import('./mailer.js')
          .then((m) => m.sendCodeMail(cfg, { to: email, code: issued.code, purpose: 'register' }))
          .then((r) => {
            if (!r.ok) {
              dropPending(db, pendingToken);
              voidIssuedCode(db, cfg, { email, purpose: 'register', code: issued.code, ip });
            }
            audit('anon', r.ok ? 'app_register_code_sent' : 'app_register_code_send_failed',
              `ip=${ip} emailHash=${sha256hex(email).slice(0, 16)}`);
          })
          .catch(() => {
            dropPending(db, pendingToken);
            voidIssuedCode(db, cfg, { email, purpose: 'register', code: issued.code, ip });
            audit('anon', 'app_register_code_send_failed', `ip=${ip} emailHash=${sha256hex(email).slice(0, 16)}`);
          });
      }
      return send(res, 200, {
        ok: true,
        pendingToken,
        expiresIn: CODE_TTL_MS / 1000,
        resendAfter: CODE_RESEND_MS / 1000,
        ...(payload.devCode ? { devCode: payload.devCode } : {}),
      });
    } finally { loginRelease(pairKey); loginRelease(ipKey); }
  }

  async function registerVerify(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    if (statedBad(body, ['pendingToken', 'code', 'deviceId', 'deviceName'],
      ['pendingToken', 'code', 'deviceId', 'deviceName'])) {
      return fail(res, 400, 'bad_register_fields', 'Invalid request.');
    }
    const deviceId = clean(body.deviceId, 128) || 'unknown';
    const deviceName = clean(body.deviceName, 80);
    if (regLimited(`reg-verify|ip|${ipBucketKey(ip)}`, 30, 10 * 60 * 1000)
      || regLimited(`reg-verify|tok|${sha256hex(String(body.pendingToken || '')).slice(0, 24)}`, 10, 10 * 60 * 1000)) {
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.', { 'Retry-After': '60' });
    }
    const pending = getPending(db, body.pendingToken, 'app_register');
    if (!pending) return fail(res, 400, 'expired', 'This code has expired. Please request a new one.');
    const v = verifyCode(db, cfg, { email: pending.email, purpose: 'register', code: body.code || '' });
    if (!v.ok) {
      audit('anon', 'app_register_verify_failed',
        `ip=${ip} emailHash=${sha256hex(pending.email).slice(0, 16)} reason=${v.error}`);
      return v.error === 'expired'
        ? fail(res, 400, 'expired', 'This code has expired. Please request a new one.')
        : fail(res, 400, 'badcode', 'That code is not correct. Please check it or request a new one.');
    }
    /* Decoy (already registered at code time) or an account created
       in between: same badcode answer, pending dropped, nothing
       created — the code leg must not become an existence oracle. */
    if (pending.payloadObj.decoy || !pending.payloadObj.pwHash
      || db.prepare('SELECT id FROM users WHERE email = ?').get(pending.email)) {
      dropPending(db, pending.token);
      audit('anon', 'app_register_verify_failed',
        `ip=${ip} emailHash=${sha256hex(pending.email).slice(0, 16)} reason=decoy`);
      return fail(res, 400, 'badcode', 'That code is not correct. Please check it or request a new one.');
    }
    const info = db.prepare('INSERT INTO users (email, password_hash, display_name, created_at) VALUES (?,?,?,?)')
      .run(pending.email, pending.payloadObj.pwHash, pending.payloadObj.name || '', Date.now());
    dropPending(db, pending.token);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    /* First-bot seed like web sign-up, fire-and-forget (skills
       routes lazy-ensure if it fails); never blocks sign-in. */
    import('./hosted.js').then((m) => m.seedHostedBot(db, cfg, user.id)).catch(() => {});
    return mintAppSession(req, res, ip, user, deviceId, deviceName, 'app_register_success');
  }

  function me(req, res) {
    const viaBearer = userByBearer(bearerToken(req));
    const cookies = parseCookies(req);
    const viaCookie = !viaBearer && cookies.bw_session ? getSessionUser(db, cookies.bw_session) : null;
    const user = viaBearer?.user || viaCookie;
    if (!user) return fail(res, 401, 'unauthorized', 'Not signed in.');
    const out = { ok: true, user: userView(user) };
    /* loopnight31: only mint a CSRF token for the cookie session
       when it belongs to the SAME account the answer names — a
       Bearer <redacted> for A beside a cookie for B returned A's profile
       with B's CSRF token. */
    if (cookies.bw_session && (!viaBearer || (viaCookie && viaCookie.id === user.id)
      || (getSessionUser(db, cookies.bw_session)?.id === user.id))) {
      out.csrfToken = csrfToken(cfg, 'user', cookies.bw_session);
    }
    if (viaBearer) out.expiresAt = new Date(viaBearer.row.expires_at).toISOString();
    return send(res, 200, out);
  }

  async function logout(req, res, ip) {
    /* loop297: the app logout contract is Bearer (or
       cookie + x-csrf-token) with NO body fields at
       all, yet the body was drained and wholly ignored
       and the logout really executed -- a stated
       keep=true/"1"/1/null/["yes"]/{}/false, a stated
       cancel=true/dry_run=true/preview=true/
       confirm=false/logout=false, a body userId naming
       another account, a stated scope=/role=/admin=/
       lang=/deviceId=/_csrf= the handler never reads,
       or a garbage key beside a valid Bearer still
       revoked the app token, deleted its linked web
       session, destroyed the cookie session, cleared
       the cookie and filed the app_logout audit row;
       bracket keys keep[]=true / keep[x]="1" /
       userId[x]=... did the same, and so did a
       form-encoded keep=1/cancel=1 body (this face
       never parsed the body, so no encoding was ever
       refused); a lone stated field with no credential
       fell into the generic 401 unauthorized with no
       stated answer. A stated "keep me signed in /
       preview only" really revoking the token is this
       face's worst shape (login was guarded in
       loop296; this door was not). Refuse whole (400
       badapplogout297 + errBadAppLogout297, no token
       revoked, no session destroyed, no cookie
       cleared, no audit row) before any bearer/cookie
       resolution, so the refusal itself cannot oracle
       token validity; a clean request (no body, empty
       body, or {} -- the only shapes the contract
       allows) and every existing verdict (401 generic
       with no credential, cookie+csrf path, the
       documented empty/invalid-body-is-fine shapes:
       unparseable garbage and non-object JSON state
       no field and keep executing exactly as before)
       are unchanged. Refresh and the quick-login
       machine faces stay registered for later rounds;
       wallet points-buy/subscribe stay registered
       (hosted-stop, not really executing); the
       four/prefs _csrf form shape stays registered
       separately (a transport field refused, not a
       stated field swallowed). */
    {
      const chunks297 = [];
      let size297 = 0;
      let over297 = false;
      for await (const c297 of req) {
        size297 += c297.length;
        if (size297 > 16 * 1024) over297 = true;
        else chunks297.push(c297);
      }
      const raw297 = over297 ? '' : Buffer.concat(chunks297).toString('utf8').trim();
      let stated297 = false;
      if (raw297) {
        let parsed297 = null;
        try { parsed297 = JSON.parse(raw297); } catch { /* not JSON: form shape below */ }
        if (parsed297 && typeof parsed297 === 'object' && !Array.isArray(parsed297)) {
          stated297 = Object.keys(parsed297).length > 0;
        } else if (parsed297 === null) {
          stated297 = /^[^\s=&]+=[^&]*(&[^\s=&]+=[^&]*)*$/.test(raw297);
        }
      }
      if (stated297) {
        const cookieLang297 = (() => {
          const m297 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
          if (!m297) return null;
          try { return normalizeLang(decodeURIComponent(m297[1])); } catch { return normalizeLang(m297[1]); }
        })();
        const lang297 = cookieLang297
          || negotiateLang(req.headers['accept-language']) || 'en';
        return send(res, 400, { ok: false, error: 'badapplogout297',
          code: 'badapplogout297',
          message: pick('auth', lang297).errBadAppLogout297 });
      }
    }
    const token = bearerToken(req);
    const cookies = parseCookies(req);
    const viaBearer = userByBearer(token);
    const cookieOk = cookies.bw_session && csrfValid(cfg, cookies, req.headers['x-csrf-token']);
    if (!viaBearer && !cookieOk) {
      return fail(res, 401, 'unauthorized', 'Not signed in.');
    }
    const now = Date.now();
    if (viaBearer) {
      db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE id = ?').run(now, viaBearer.row.id);
      if (viaBearer.row.session_token_hash) {
        db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(viaBearer.row.session_token_hash);
      }
      audit(`user:${viaBearer.user.id}`, 'app_logout', `ip=${ip} device=${viaBearer.row.device_name || ''}`);
    }
    /* loopnight31: a Bearer <redacted> logout must not also destroy a
       DIFFERENT account's cookie session riding the same request. */
    if (cookieOk && (!viaBearer || getSessionUser(db, cookies.bw_session)?.id === viaBearer.user.id)) {
      destroySession(db, cookies.bw_session);
    }
    return send(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }

  // sso1: POST /api/app/refresh — Bearer rotation. Old token dies at
  // once; presenting a rotated-out token again is treated as theft
  // and revokes the whole device token family (+ linked sessions).
  const refreshHits = new Map(); // key -> [ts]
  function refreshLimited(key, limit, windowMs) {
    const now = Date.now();
    const arr = (refreshHits.get(key) || []).filter((t) => now - t < windowMs);
    /* loop132: delete+set refreshes insertion order — a plain set left an
       actively-limited bucket oldest-inserted, so capMap eviction under
       a unique-key flood reset its limit first. */
    refreshHits.delete(key);
    if (arr.length >= limit) { refreshHits.set(key, arr); return true; } /* loopnight31: see qr-login limiter */
    arr.push(now);
    refreshHits.set(key, arr);
    if (refreshHits.size > 10000) capMap(refreshHits, 10000);
    return false;
  }
  async function refresh(req, res, ip) {
    /* loop298: the app refresh contract is Bearer only
       with NO body fields at all, yet the body was
       drained and wholly ignored and the rotation
       really executed -- a stated keep=true/"1"/1/
       null/["yes"]/{}/false (keep the old token), a
       stated cancel=true/dry_run=true/preview=true/
       confirm=false/refresh=false/rotate=false, a body
       userId naming another account, a stated scope=/
       role=/admin=/lang=/deviceId=/_csrf= the handler
       never reads, or a garbage key beside a valid
       Bearer still revoked the old token at once,
       minted its successor, created a fresh web
       session, set the cookie and filed the
       app_refresh_success audit row; bracket keys
       keep[]=true / keep[x]="1" / userId[x]=... did
       the same, and so did a form-encoded keep=1/
       cancel=1 body (this face never parsed the body,
       so no encoding was ever refused). Worst shape:
       a stated cancel=true beside an already-rotated
       token was swallowed into the theft path and
       revoked the whole device token family plus its
       linked sessions. A lone stated field with no
       credential fell into the generic 401 unauthorized
       with no stated answer. Refuse whole (400
       badapprefresh298 + errBadAppRefresh298, no token
       revoked or minted, no session created, no cookie
       set, no audit row, no family revocation) before
       any bearer resolution or rate-limit accounting,
       so the refusal itself cannot oracle token
       validity and stated refusals never burn the
       refresh budget; a clean request (no body, empty
       body, or {} -- the only shapes the contract
       allows) and every existing verdict (401 generic
       with no/bad credential, 429 rate limit, the
       rotated-token reuse family revocation on a clean
       presentation, the documented empty/invalid-body-
       is-fine shapes: unparseable garbage and
       non-object JSON state no field and keep executing
       exactly as before) are unchanged. The quick-login
       machine faces (oauth/token, magic/request,
       magic/redeem, telegram/start, telegram/redeem)
       stay registered for later rounds; wallet
       points-buy/subscribe stay registered (hosted-
       stop, not really executing); the four/prefs
       _csrf form shape stays registered separately (a
       transport field refused, not a stated field
       swallowed). */
    {
      const chunks298 = [];
      let size298 = 0;
      let over298 = false;
      for await (const c298 of req) {
        size298 += c298.length;
        if (size298 > 16 * 1024) over298 = true;
        else chunks298.push(c298);
      }
      const raw298 = over298 ? '' : Buffer.concat(chunks298).toString('utf8').trim();
      let stated298 = false;
      if (raw298) {
        let parsed298 = null;
        try { parsed298 = JSON.parse(raw298); } catch { /* not JSON: form shape below */ }
        if (parsed298 && typeof parsed298 === 'object' && !Array.isArray(parsed298)) {
          stated298 = Object.keys(parsed298).length > 0;
        } else if (parsed298 === null) {
          stated298 = /^[^\s=&]+=[^&]*(&[^\s=&]+=[^&]*)*$/.test(raw298);
        }
      }
      if (stated298) {
        const cookieLang298 = (() => {
          const m298 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
          if (!m298) return null;
          try { return normalizeLang(decodeURIComponent(m298[1])); } catch { return normalizeLang(m298[1]); }
        })();
        const lang298 = cookieLang298
          || negotiateLang(req.headers['accept-language']) || 'en';
        return send(res, 400, { ok: false, error: 'badapprefresh298',
          code: 'badapprefresh298',
          message: pick('auth', lang298).errBadAppRefresh298 });
      }
    }
    const token = bearerToken(req);
    if (!token) return fail(res, 401, 'unauthorized', 'Not signed in.');
    if (refreshLimited(`ip|${ipBucketKey(ip)}`, 120, 10 * 60 * 1000)
      || refreshLimited(`tok|${sha256hex(token).slice(0, 24)}`, 30, 10 * 60 * 1000)) {
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.', { 'Retry-After': '60' });
    }
    const row = db.prepare('SELECT * FROM app_tokens WHERE token_hash = ?').get(sha256hex(token));
    const now = Date.now();
    if (!row) return fail(res, 401, 'unauthorized', 'Not signed in.');
    /* loopnight31: reuse detection before expiry — a rotated-out
       token presented after ITS expiry is still a theft signal
       while the family successor lives; expiry-first skipped the
       family revocation entirely. */
    if (tokenRowRevoked(row)) { /* loop132: revoked_at='' is revoked, fail-closed */
      if (row.rotated_at) {
        // Reuse of a rotated token: revoke the family.
        const fam = row.family_id
          ? db.prepare('SELECT session_token_hash FROM app_tokens WHERE family_id = ?').all(row.family_id)
          : db.prepare('SELECT session_token_hash FROM app_tokens WHERE user_id = ? AND device_id = ?').all(row.user_id, row.device_id);
        if (row.family_id) db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE family_id = ? AND revoked_at IS NULL').run(now, row.family_id);
        else db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL').run(now, row.user_id, row.device_id);
        for (const f of fam) if (f.session_token_hash) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(f.session_token_hash);
        audit(`user:${row.user_id}`, 'app_refresh_reuse_revoked', `ip=${ip} device=${row.device_name || ''}`);
      }
      return fail(res, 401, 'unauthorized', 'Not signed in.');
    }
    if (!tokenRowLive(row, now)) return fail(res, 401, 'unauthorized', 'Not signed in.'); /* loop132: garbage expiry minted a fresh token */
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || (user.status && user.status !== 'active')) return fail(res, 401, 'unauthorized', 'Not signed in.');
    const familyId = row.family_id || randomBytes(16).toString('base64url');
    const expiresAt = now + TOKEN_TTL_MS;
    const sessionToken = createSession(db, user.id, `mlf-ai-native#${row.device_id || 'unknown'}`, ip);
    const next = randomBytes(48).toString('base64url');
    db.prepare('UPDATE app_tokens SET revoked_at = ?, rotated_at = ? WHERE id = ?').run(now, now, row.id);
    db.prepare(`INSERT INTO app_tokens
      (user_id, token_hash, session_token_hash, device_id, device_name, ip, created_at, expires_at, last_used_at, family_id)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(user.id, sha256hex(next), sha256hex(sessionToken), row.device_id, row.device_name, ip, now, expiresAt, now, familyId);
    audit(`user:${user.id}`, 'app_refresh_success', `ip=${ip} device=${row.device_name || ''}`);
    return send(res, 200, {
      ok: true,
      token: next,
      expiresAt: new Date(expiresAt).toISOString(),
      csrfToken: csrfToken(cfg, 'user', sessionToken),
      user: userView(user),
    }, { 'Set-Cookie': sessionCookie(req, sessionToken, TOKEN_TTL_MS / 1000) });
  }

  return async function handleAppApi(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const ip = clientIp(req);
    try {
      if (req.method === 'POST' && path === `${APP_API_PREFIX}/login`) return await login(req, res, ip);
      if (req.method === 'POST' && path === `${APP_API_PREFIX}/register/code`) return await registerCode(req, res, ip); /* pwfix1 */
      if (req.method === 'POST' && path === `${APP_API_PREFIX}/register/verify`) return await registerVerify(req, res, ip); /* pwfix1 */
      if (req.method === 'GET' && path === `${APP_API_PREFIX}/me`) return me(req, res);
      if (req.method === 'POST' && path === `${APP_API_PREFIX}/logout`) return await logout(req, res, ip);
      if (req.method === 'POST' && path === `${APP_API_PREFIX}/refresh`) return await refresh(req, res, ip);
      return fail(res, 404, 'not_found', 'Not found.');
    } catch (e) {
      console.error('[app-api]', e);
      if (!res.headersSent) return fail(res, 500, 'internal', 'Internal error.');
      try { res.end(); } catch { /* noop */ }
      return undefined;
    }
  };
}
