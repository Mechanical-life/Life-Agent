// Quick sign-in for the Life app (quicklogin1, 2026-12-19, Liam-approved):
// three extra doors into the SAME app session the password login mints
// (app_tokens family + mlf-ai-native#<deviceId> web session + 90d cookie),
// so refresh rotation, device revocation and logout behave identically
// no matter which door was used.
//
//   1. OAuth app authorization (browser already signed in -> one tap):
//      GET  auth.botswork.me/oauth/app-authorize?client_id=life-android
//           &redirect_uri=me.botswork.app://oauth/callback&state=
//           &code_challenge=&code_challenge_method=S256&device=
//      Signed in: consent page (CSRF + sealed ticket). Signed out: 302 to
//      the web login with next= back here, params intact. Approve -> 302
//      me.botswork.app://oauth/callback?code=&state= ; cancel -> same
//      callback with error=access_denied. Code: 256-bit random, SHA-256
//      stored, 5 min, single use, bound to user/client/redirect/PKCE.
//      Optional &provider=github|google|telegram (pwfix1): when the
//      browser is signed out, skip the login page and go straight to
//      that provider's /auth/<provider> leg with next= back here, so
//      an app row tap lands on the provider; after the provider
//      callback the flow returns here signed in for consent, then
//      the same deep-link code + token exchange. A stated provider
//      outside the allowlist is a 400 error page (never reflected
//      into a redirect); a provider whose credentials are incomplete
//      falls back to the normal login page (password/other doors
//      stay reachable, no dead end). Signed-in requests ignore it.
//      POST /api/app/oauth/token {code, code_verifier, redirect_uri,
//      deviceId, deviceName} -> login shape {ok,token,expiresAt,
//      csrfToken,user} + bw_session cookie. PKCE S256 is mandatory;
//      client_id allowlist is exactly life-android; redirect_uri must
//      match character-for-character (never redirect to anything else).
//   2. Email magic link (Resend channel; configured in HQ settings):
//      POST /api/app/magic/request {email, lang?} -> always {ok:true}
//      (anti-enumeration; mail only when the account exists). Token:
//      256-bit, hashed, 15 min, single use, bound to the account.
//      GET /app-magic?t= landing page never consumes the token (mail
//      scanners prefetch); its button deep-links me.botswork.app://magic.
//      POST /api/app/magic/redeem {token, deviceId, deviceName} -> login
//      shape; expired 410, replay 409. No mail channel configured ->
//      request answers 501 magic_unavailable so the app hides the entry.
//   3. Telegram confirm (bound @botworkai account):
//      POST /api/app/telegram/start {deviceId, deviceName} ->
//      {ok, code, url:https://t.me/botworkai?start=applogin_<code>,
//      expiresIn:300}. Ticket hashed, 5 min, single use. The bot claims
//      it via the loopback internal face (src/tg-bridge.js) after looking
//      up the binding, shows confirm/cancel buttons, and the decision
//      lands back here. POST /api/app/telegram/redeem {code, deviceId,
//      deviceName} polls: pending/claimed 202, approved -> login shape,
//      denied 403, expired/unknown 410, replay 409. Unbound Telegram
//      accounts get a human bind-first reply in the bot and the ticket
//      is denied, so the app stops polling with a clear reason.
import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { createSession, noteLoginSighting } from './auth.js';
import { csrfToken } from './csrf.js';
import { clientIp, capMap } from './client-ip.js';
import { ensureQuickLoginTables } from './schema-registry.js'; /* decouple D10 */
export { ensureQuickLoginTables };
import { page, esc } from './chrome.js';
import { pick, negotiateLang, normalizeLang } from './i18n.js'; /* loop120 */
import { sendMail } from './mailer.js';
import { normalizeEmailInput, emailOk } from './ident-norm.js'; /* loopnight43 */

export const QUICK_API_PATHS = [
  '/api/app/oauth/token',
  '/api/app/magic/request',
  '/api/app/magic/redeem',
  '/api/app/telegram/start',
  '/api/app/telegram/redeem',
];
export const APP_CLIENT_ID = 'life-android';
export const APP_REDIRECT_URI = 'me.botswork.app://oauth/callback';
const TOKEN_TTL_MS = 90 * 24 * 3600 * 1000;
const CODE_TTL_MS = 5 * 60 * 1000;
const MAGIC_TTL_MS = 15 * 60 * 1000;
const TG_TTL_MS = 5 * 60 * 1000;

const sha256hex = (s) => createHash('sha256').update(String(s)).digest('hex');
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
/* loopnight43: emailOk shared from ident-norm (was a 1-char-TLD variant) */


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

// Consent ticket sealing, same discipline as pages-oauth.js: the POST
// trusts only the sealed payload (bound to the signed-in user, 10 min),
// never the form's copies of the authorize parameters.
let ticketFallback = null;
function ticketKey(cfg) {
  if (cfg?.codeHmacKey) return cfg.codeHmacKey;
  if (cfg?.csrfSecret) return cfg.csrfSecret;
  if (!ticketFallback) ticketFallback = randomBytes(32).toString('hex');
  return ticketFallback;
}
function sealTicket(cfg, v, userId, now = Date.now()) {
  const payload = { uid: userId, state: v.state, chal: v.codeChallenge, device: v.device, exp: now + 10 * 60 * 1000 };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', ticketKey(cfg)).update(`app-consent|${body}`).digest('base64url');
  return `${body}.${sig}`;
}
function openTicket(cfg, ticket, userId, now = Date.now()) {
  /* loopnight31: exactly two segments and a bounded length —
     trailing segments were ignored and the HMAC ran over an
     unbounded form value. */
  const raw = String(ticket || '');
  if (raw.length > 4096) return null;
  const parts = raw.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!body || !sig) return null;
  const expect = createHmac('sha256', ticketKey(cfg)).update(`app-consent|${body}`).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expect, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return null; }
  if (!payload || payload.uid !== userId || now > Number(payload.exp || 0)) return null;
  return payload;
}

// Validate an app-authorize request. Returns {error} or the normalized
// request. Any failure renders a local error page — an unvalidated
// redirect target is never redirected to, not even with an error.
export function validateAppAuthorize(q) {
  if (String(q.client_id || '') !== APP_CLIENT_ID) return { error: 'invalid_client' };
  if (String(q.redirect_uri || '') !== APP_REDIRECT_URI) return { error: 'invalid_redirect' };
  const state = String(q.state || '');
  if (state.length < 8 || state.length > 256 || /[\s\u0000-\u001f\u007f]/.test(state)) return { error: 'invalid_state' };
  if (String(q.code_challenge_method || '') !== 'S256') return { error: 'invalid_pkce' };
  const challenge = String(q.code_challenge || '');
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge)) return { error: 'invalid_pkce' };
  /* pwfix1: stated provider must be a real channel; absent = the
     classic login-page leg. */
  const provider = String(q.provider || '');
  if (provider && !['github', 'google', 'telegram'].includes(provider)) return { error: 'invalid_provider' };
  return { state, codeChallenge: challenge, device: clean(q.device, 80), provider };
}

function shellPage(ctx, l, title, inner) {
  const body = `<div class="narrow"><div class="form-card ql-card"><h1>${esc(title)}</h1>${inner}</div></div>`;
  return page({ ...ctx, site: 'auth', title, body });
}

function authorizeGet(ctx) {
  ensureQuickLoginTables(ctx.db);
  const l = pick('auth', ctx.lang);
  const v = validateAppAuthorize(ctx.query);
  if (v.error) {
    return ctx.html(400, shellPage(ctx, l, l.qlErrTitle, `<p class="mut small">${esc(l.qlErrBody)}</p>`));
  }
  if (!ctx.user) {
    const root = String(ctx.cfg.rootDomain || 'botswork.me');
    const params = new URLSearchParams({
      client_id: APP_CLIENT_ID,
      redirect_uri: APP_REDIRECT_URI,
      state: v.state,
      code_challenge: v.codeChallenge,
      code_challenge_method: 'S256',
      ...(v.device ? { device: v.device } : {}),
    });
    const self = `https://auth.${root}/oauth/app-authorize?${params.toString()}`;
    /* pwfix1: direct provider leg (see header). The provider start
       endpoint stores next in its own cookie and the callback
       returns here; credentials incomplete -> login page fallback. */
    if (v.provider && ctx.cfg.oauthEnabled?.[v.provider]) {
      return ctx.redirectTo(`/auth/${v.provider}?next=${encodeURIComponent(self)}`, 302);
    }
    return ctx.redirectTo(`/?next=${encodeURIComponent(self)}`, 302);
  }
  const account = ctx.user.email || ctx.user.display_name || '';
  const inner = `
    <p class="mut small">${esc(l.qlConsentIntro)}</p>
    <div class="ql-rows">
      <p><span class="mut">${esc(l.qlAccount)}</span><strong>${esc(account)}</strong></p>
      ${v.device ? `<p><span class="mut">${esc(l.qlDevice)}</span><strong>${esc(v.device)}</strong></p>` : ''}
    </div>
    <p class="kicker" style="margin:18px 0 8px">${esc(l.qlPermHead)}</p>
    <ul class="ql-perms">
      <li>${esc(l.qlPerm1)}</li>
      <li>${esc(l.qlPerm2)}</li>
    </ul>
    <form method="post" action="/oauth/app-authorize" class="ql-actions">
      <input type="hidden" name="ticket" value="${esc(sealTicket(ctx.cfg, v, ctx.user.id))}">
      <button class="btn primary ql-btn" type="submit" name="decision" value="approve">${esc(l.qlApprove)}</button>
      <button class="btn ql-btn" type="submit" name="decision" value="deny">${esc(l.qlCancel)}</button>
    </form>`;
  return ctx.html(200, shellPage(ctx, l, l.qlConsentTitle, inner));
}

function authorizePost(ctx) {
  ensureQuickLoginTables(ctx.db);
  const l = pick('auth', ctx.lang);
  if (!ctx.user) return ctx.html(400, shellPage(ctx, l, l.qlErrTitle, `<p class="mut small">${esc(l.qlErrBody)}</p>`));
  /* loop295: any stated field outside the consent
     form's own {ticket, decision} (plus the injected
     _csrf transport field) was swallowed and the
     decision really executed -- the consent page POSTs
     only the sealed ticket and decision=approve|deny,
     yet JSON/form keep=false/"0"/0/null/["yes"]/{}/true,
     a stated cancel=true/dry_run=true/preview=true/
     confirm=false/approve=false/silent=/notify=, a body
     userId naming another account, a stated
     client_id=/redirect_uri=/state=/scope= the handler
     never reads, or a garbage key beside
     decision=approve still minted a real 256-bit app
     OAuth code (app_oauth_codes row + app_oauth_code_
     issued audit row) and redirected to the app
     callback with it; bracket keys keep[]=false /
     keep[x]="0" / userId[x]=... / ticket[x]=... /
     decision[x]=... / _csrf[x]=... beside a valid
     approve and form keep=0 / keep[]=0 did the same;
     decision=deny beside a stated field still answered
     access_denied with the stated part dropped; and a
     lone stated field (keep=false with no ticket) fell
     into the generic qlErrBody page with no stated
     answer. A stated "do not approve / preview only"
     really issuing a login code is this face's worst
     shape. Refuse whole (400 badappauthorizepage295 +
     errBadAppAuthorizePage295, no code minted, no audit
     row, no callback redirect either way) after the
     signed-in gate and before openTicket, so a
     signed-out request keeps its generic 400 page and
     leaks nothing; a clean request (form or JSON,
     ticket + decision + _csrf only), approve (code +
     callback), deny and garbage/absent decision
     (access_denied) and a bad/expired ticket (generic
     qlErrBody page) are unchanged. Wallet points-buy/
     subscribe stay registered for later rounds
     (hosted-stop, not really executing).
     Non-object/malformed JSON bodies are folded to {}
     by readBody in server.js (outside this tree) and
     stay indistinguishable from empty. */
  const form295 = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (Object.keys(form295).some((k295) => k295 !== 'ticket'
      && k295 !== 'decision' && k295 !== '_csrf'))
    return ctx.html(400, shellPage(ctx, l, l.qlErrTitle,
      `<p class="mut small" data-error="badappauthorizepage295">${esc(l.errBadAppAuthorizePage295)}</p>`));
  const t = openTicket(ctx.cfg, ctx.form.ticket, ctx.user.id);
  if (!t) return ctx.html(400, shellPage(ctx, l, l.qlErrTitle, `<p class="mut small">${esc(l.qlErrBody)}</p>`));
  const cb = new URL(APP_REDIRECT_URI);
  if (ctx.form.decision !== 'approve') {
    cb.searchParams.set('error', 'access_denied');
    cb.searchParams.set('state', t.state);
    return ctx.redirectTo(cb.toString(), 302);
  }
  const now = Date.now();
  const code = randomBytes(32).toString('base64url'); // 256-bit
  try { ctx.db.prepare('DELETE FROM app_oauth_codes WHERE expires_at < ?').run(now - 24 * 3600 * 1000); } catch { /* sweep best effort */ }
  ctx.db.prepare(`INSERT INTO app_oauth_codes
    (code_hash, user_id, client_id, redirect_uri, code_challenge, device_label, created_at, expires_at)
    VALUES (?,?,?,?,?,?,?,?)`)
    .run(sha256hex(code), ctx.user.id, APP_CLIENT_ID, APP_REDIRECT_URI, t.chal, t.device || '', now, now + CODE_TTL_MS);
  try {
    ctx.db.prepare('INSERT INTO audit_log (actor, action, detail, created_at) VALUES (?,?,?,?)')
      .run(`user:${ctx.user.id}`, 'app_oauth_code_issued', `device=${t.device || ''}`, now);
  } catch { /* audit never breaks auth */ }
  cb.searchParams.set('code', code);
  cb.searchParams.set('state', t.state);
  return ctx.redirectTo(cb.toString(), 302);
}

function magicLanding(ctx) {
  const l = pick('auth', ctx.lang);
  const t = String(ctx.query.t || '');
  const valid = /^[A-Za-z0-9_-]{32,64}$/.test(t);
  const root = String(ctx.cfg.rootDomain || 'botswork.me');
  // GET never consumes the token: mail scanners prefetch links, and the
  // single use must survive until the app redeems it.
  const inner = valid ? `
    <p class="mut small">${esc(l.qlMagicHint)}</p>
    <div class="ql-actions">
      <a class="btn primary ql-btn" href="me.botswork.app://magic?t=${encodeURIComponent(t)}">${esc(l.qlMagicOpen)}</a>
    </div>
    <p class="small" style="margin-top:16px">${esc(l.qlMagicNoApp)}</p>
    <p class="switch-line"><a href="https://${esc(root)}/apps">${esc(l.qlMagicDownload)}</a> · <a href="https://auth.${esc(root)}/">${esc(l.qlMagicWeb)}</a></p>`
    : `<p class="mut small">${esc(l.qlMagicInvalid)}</p>
    <p class="switch-line"><a href="https://auth.${esc(root)}/">${esc(l.qlMagicWeb)}</a></p>`;
  return ctx.html(200, shellPage(ctx, l, l.qlMagicTitle, inner));
}

export const quickLoginRoutes = [
  ['GET', /^\/oauth\/app-authorize$/, (ctx) => authorizeGet(ctx)],
  ['POST', /^\/oauth\/app-authorize$/, (ctx) => authorizePost(ctx)],
  ['GET', /^\/app-magic$/, (ctx) => magicLanding(ctx)],
];

// ————— Telegram ticket decisions (called from the tg internal face) —————
// The bot has already resolved the Telegram binding to a site uid; these
// functions only move the ticket state machine and never mint sessions.
export function tgClaimTicket(db, { code, uid, tgId }) {
  ensureQuickLoginTables(db);
  const row = db.prepare('SELECT * FROM app_login_tickets WHERE code_hash = ?').get(sha256hex(String(code || '')));
  if (!row) return { ok: false, error: 'not_found' };
  const now = Date.now();
  if (row.expires_at <= now && ['pending', 'claimed'].includes(row.state)) {
    db.prepare("UPDATE app_login_tickets SET state = 'expired' WHERE id = ?").run(row.id);
    return { ok: false, error: 'expired' };
  }
  if (row.state === 'claimed' && Number(row.user_id) === Number(uid)) {
    return { ok: true, deviceName: row.device_name || '', already: true };
  }
  if (row.state !== 'pending') return { ok: false, error: row.state };
  const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(Number(uid));
  if (!user || (user.status && user.status !== 'active')) return { ok: false, error: 'no_user' };
  const info = db.prepare("UPDATE app_login_tickets SET state = 'claimed', user_id = ?, tg_id = ? WHERE id = ? AND state = 'pending'")
    .run(user.id, String(tgId || '').slice(0, 32), row.id); /* loopnight31: tg_id was stored unbounded */
  if (!Number(info.changes)) return { ok: false, error: 'conflict' };
  return { ok: true, deviceName: row.device_name || '' };
}

export function tgDecideTicket(db, { code, uid, approve }) {
  ensureQuickLoginTables(db);
  const row = db.prepare('SELECT * FROM app_login_tickets WHERE code_hash = ?').get(sha256hex(String(code || '')));
  if (!row) return { ok: false, error: 'not_found' };
  const now = Date.now();
  if (row.expires_at <= now && ['pending', 'claimed'].includes(row.state)) {
    db.prepare("UPDATE app_login_tickets SET state = 'expired' WHERE id = ?").run(row.id);
    return { ok: false, error: 'expired' };
  }
  if (row.state !== 'claimed' || Number(row.user_id) !== Number(uid)) return { ok: false, error: 'not_claimed' };
  const next = approve ? 'approved' : 'denied';
  const info = db.prepare('UPDATE app_login_tickets SET state = ?, decided_at = ?, deny_reason = ? WHERE id = ? AND state = ? AND user_id = ?')
    .run(next, now, approve ? '' : 'cancelled', row.id, 'claimed', row.user_id);
  if (!Number(info.changes)) return { ok: false, error: 'conflict' };
  return { ok: true, state: next };
}

export function tgDenyUnbound(db, { code }) {
  ensureQuickLoginTables(db);
  const row = db.prepare('SELECT * FROM app_login_tickets WHERE code_hash = ?').get(sha256hex(String(code || '')));
  if (!row) return { ok: false, error: 'not_found' };
  /* loopnight31: report the state that actually holds — an expired
     pending ticket read 'denied', and an already claimed/approved
     ticket (another account won the race) also claimed 'denied',
     so the bot told the user to bind while sign-in proceeded. */
  if (row.state === 'pending' && row.expires_at <= Date.now()) {
    db.prepare("UPDATE app_login_tickets SET state = 'expired' WHERE id = ? AND state = 'pending'").run(row.id);
    return { ok: false, error: 'expired' };
  }
  if (row.state === 'pending') {
    const info = db.prepare("UPDATE app_login_tickets SET state = 'denied', deny_reason = 'unbound', decided_at = ? WHERE id = ? AND state = 'pending'")
      .run(Date.now(), row.id);
    if (Number(info.changes)) return { ok: true, state: 'denied' };
    const fresh = db.prepare('SELECT state FROM app_login_tickets WHERE id = ?').get(row.id);
    return { ok: false, error: fresh?.state || 'conflict' };
  }
  return { ok: false, error: row.state };
}

// ————— JSON machine face (/api/app/oauth|magic|telegram/*) —————
export function createQuickLoginApi({ db, cfg }) {
  ensureQuickLoginTables(db);
  const audit = (actor, action, detail) => {
    try {
      db.prepare('INSERT INTO audit_log (actor, action, detail, created_at) VALUES (?,?,?,?)')
        .run(String(actor || ''), action, String(detail || '').slice(0, 300), Date.now());
    } catch { /* audit must never break auth */ }
  };
  const hits = new Map();
  function limited(key, limit, windowMs) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
    /* loopnight31: pushing before the check let one key's array
       grow without bound inside the window (every rejected hit
       appended + refiltered: quadratic CPU, unbounded memory).
       Rejected hits are not recorded; the limit is unchanged. */
    if (arr.length >= limit) { hits.set(key, arr); return true; }
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 10000) capMap(hits, 10000);
    return false;
  }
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
  const fail = (res, status, error, message, extra = {}) =>
    send(res, status, { ok: false, error, code: error, message, ...extra });
  function sessionCookie(req, value, maxAgeSec) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
      || (req.headers['cf-ray'] ? 'https' : 'http');
    const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '')
      : (cfg.cookieSecure === 'true' ? '; Secure' : '');
    const domain = cfg.cookieDomain ? `; Domain=${cfg.cookieDomain}` : '';
    return `bw_session=${encodeURIComponent(value)}; Path=/${domain}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
  }
  const userView = (u) => ({ id: u.id, email: u.email || null, displayName: u.display_name || '' });

  // Mint the exact session the password login mints (app-api.js login):
  // one live token per user+device, fresh family, linked web session,
  // 90d cookie, new-device mail alert best-effort.
  function mintSession(req, res, ip, user, deviceId, deviceName, method) {
    const now = Date.now();
    const expiresAt = now + TOKEN_TTL_MS;
    db.prepare('UPDATE app_tokens SET revoked_at = ? WHERE user_id = ? AND device_id = ? AND revoked_at IS NULL')
      .run(now, user.id, deviceId);
    db.prepare('DELETE FROM app_tokens WHERE expires_at <= ?').run(now);
    const region = String(req.headers['cf-ipcountry'] || '').toUpperCase() === 'CN' ? 'cn' : 'intl';
    const sight = noteLoginSighting(db, user.id, 'mlf-ai-native', region, ip);
    const sessionToken = createSession(db, user.id, `mlf-ai-native#${deviceId}`, ip);
    const token = randomBytes(48).toString('base64url');
    const familyId = randomBytes(16).toString('base64url');
    db.prepare(`INSERT INTO app_tokens
      (user_id, token_hash, session_token_hash, device_id, device_name, ip, created_at, expires_at, last_used_at, family_id)
      VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .run(user.id, sha256hex(token), sha256hex(sessionToken), deviceId, deviceName, ip, now, expiresAt, now, familyId);
    audit(`user:${user.id}`, `app_${method}_login_success`, `ip=${ip} device=${deviceName}`);
    if ((sight.isNewDevice || sight.isNewRegion) && user.email && now - user.created_at > 10 * 60 * 1000) {
      import('./mailer.js')
        .then((m) => m.sendLoginAlertMail(cfg, { to: user.email, device: 'Life app', region, ip }))
        .catch(() => {});
    }
    return send(res, 200, {
      ok: true,
      token,
      expiresAt: new Date(expiresAt).toISOString(),
      csrfToken: csrfToken(cfg, 'user', sessionToken),
      user: userView(user),
    }, { 'Set-Cookie': sessionCookie(req, sessionToken, TOKEN_TTL_MS / 1000) });
  }

  async function oauthToken(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop299: the app OAuth token contract is exactly
       {code, code_verifier, redirect_uri, deviceId,
       deviceName} (header), yet any other stated field
       was swallowed and the exchange really executed --
       a stated keep=false/"0"/0/null/["yes"]/{}/true, a
       stated cancel=true/dry_run=true/preview=true/
       confirm=false/approve=false/login=false, a body
       userId naming another account, a stated scope=/
       role=/admin=/client_id=/grant_type=/lang=/_csrf=
       the handler never reads, or a garbage key beside
       a valid code+verifier still claimed the single-use
       code (used_at stamped), revoked the device's prior
       token, minted an app token + web session, set the
       cookie and filed app_oauth_login_success; bracket
       keys keep[]=false / keep[x]="0" / userId[x]=... /
       code[x]=... / deviceId[x]=... did the same. Worst
       shapes: a stated cancel beside a valid code both
       spent the one-time code AND signed in; a stated
       cancel beside a WRONG verifier still spent the
       code (the atomic claim runs before the PKCE check)
       and filed app_oauth_pkce_failed, so "cancel" alone
       burned the login; a stated field beside an expired
       code likewise stamped used_at before the expiry
       verdict. A lone stated field or one beside an
       unknown code fell into the generic invalid_grant
       with no stated answer. Refuse whole (400
       badappoauthtokenpage299 +
       errBadAppOAuthTokenPage299, code not claimed, no
       token revoked or minted, no session created, no
       cookie set, no audit row) before code extraction,
       rate-limit accounting, code lookup and the claim,
       so the refusal cannot oracle code validity and
       stated refusals never burn the exchange budget; a
       clean request (the five contract fields, device
       fields optional) and every existing verdict
       (invalid_grant unknown/replayed/mismatched code,
       expired_code, PKCE failure after claim, 429 rate
       limit, and the malformed/non-object/form-encoded
       bodies readJson already refuses as bad_request --
       no encoding ever executed) are unchanged. The
       remaining quick-login machine faces (magic/
       request, magic/redeem, telegram/start, telegram/
       redeem) stay registered for later rounds; wallet
       points-buy/subscribe stay registered (hosted-
       stop, not really executing); the four/prefs
       _csrf form shape stays registered separately (a
       transport field refused, not a stated field
       swallowed). */
    if (Object.keys(body).some((k299) => k299 !== 'code'
        && k299 !== 'code_verifier' && k299 !== 'redirect_uri'
        && k299 !== 'deviceId' && k299 !== 'deviceName')) {
      const cookieLang299 = (() => {
        const m299 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m299) return null;
        try { return normalizeLang(decodeURIComponent(m299[1])); } catch { return normalizeLang(m299[1]); }
      })();
      const lang299 = cookieLang299
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badappoauthtokenpage299',
        pick('auth', lang299).errBadAppOAuthTokenPage299);
    }
    const code = String(body.code || '');
    const verifier = String(body.code_verifier || '');
    const redirectUri = String(body.redirect_uri || '');
    const deviceId = clean(body.deviceId, 128) || 'unknown';
    const deviceName = clean(body.deviceName, 80);
    if (!code || code.length > 200) return fail(res, 400, 'invalid_grant', 'This sign-in code is invalid. Please try again.');
    if (limited(`oauth|ip|${ip}`, 30, 10 * 60 * 1000)
      || limited(`oauth|code|${sha256hex(code).slice(0, 24)}`, 10, 10 * 60 * 1000)) {
      return send(res, 429, { ok: false, error: 'rate_limited', code: 'rate_limited', message: 'Too many attempts. Try again later.' }, { 'Retry-After': '60' });
    }
    const row = db.prepare('SELECT * FROM app_oauth_codes WHERE code_hash = ?').get(sha256hex(code));
    if (!row) return fail(res, 400, 'invalid_grant', 'This sign-in code is invalid. Please try again.');
    // Claim atomically before any other check: a code is spent by the
    // first redemption attempt, pass or fail (oauth-as.js discipline).
    const claim = db.prepare('UPDATE app_oauth_codes SET used_at = ? WHERE id = ? AND used_at IS NULL').run(Date.now(), row.id);
    if (!Number(claim.changes)) return fail(res, 400, 'invalid_grant', 'This sign-in code was already used. Please try again.');
    if (row.expires_at <= Date.now()) return fail(res, 400, 'expired_code', 'This sign-in code has expired. Please try again.');
    if (row.client_id !== APP_CLIENT_ID || redirectUri !== row.redirect_uri || redirectUri !== APP_REDIRECT_URI) {
      return fail(res, 400, 'invalid_grant', 'This sign-in code does not match this app. Please try again.');
    }
    const computed = createHash('sha256').update(verifier).digest('base64url');
    const a = Buffer.from(computed, 'utf8');
    const b = Buffer.from(String(row.code_challenge), 'utf8');
    if (!verifier || a.length !== b.length || !timingSafeEqual(a, b)) {
      audit('anon', 'app_oauth_pkce_failed', `ip=${ip}`);
      return fail(res, 400, 'invalid_grant', 'Sign-in verification failed. Please try again.');
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || (user.status && user.status !== 'active')) return fail(res, 401, 'unauthorized', 'This account cannot sign in.');
    return mintSession(req, res, ip, user, deviceId, deviceName || row.device_label || '', 'oauth');
  }

  async function magicRequest(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop301: the app magic-request contract is exactly
       {email, lang?} (header), yet any other stated field
       was swallowed and the request really executed -- a
       stated keep=false/"0"/0/null/["yes"]/{}/true, a
       stated cancel=true/dry_run=true/preview=true/
       confirm=false/approve=false/send=false/login=false,
       a body userId naming another account, a stated
       token=/deviceId=/deviceName=/scope=/role=/admin=/
       _csrf= the handler never reads, or a garbage key
       beside a registered email still invalidated every
       outstanding magic token for the account (used_at
       stamped), minted a fresh single-use token, mailed
       the sign-in link and filed app_magic_sent; bracket
       keys keep[]=false / keep[x]="0" / userId[x]=... /
       email[x]=... / lang[x]=... did the same. Worst
       shape: a stated cancel beside a registered email
       both killed the link already in the inbox AND
       mailed a new one, so "cancel / do not send" sent.
       A lone stated field, or one beside an unknown or
       blocked account's email, fell into the constant
       {ok:true} anti-enumeration answer with no stated
       answer. Refuse whole (400
       badappmagicrequestpage301 +
       errBadAppMagicRequestPage301, no prior token
       invalidated, no token minted, no mail sent, no
       audit row) before the mail-channel check,
       rate-limit accounting and account lookup, so the
       refusal cannot oracle account existence, account
       status or mail-channel configuration (registered,
       unknown and blocked emails beside a stated field
       all answer alike) and stated refusals never burn
       the per-IP/per-email request budget; a clean
       request (email plus optional lang) and every
       existing verdict (constant {ok:true} for
       registered/unknown/blocked/invalid emails, 501
       magic_unavailable with no mail channel, 429 rate
       limit, and the malformed/non-object/form-encoded
       bodies readJson already refuses as bad_request --
       no encoding ever executed) are unchanged. The
       remaining quick-login machine faces (telegram/
       start, telegram/redeem) stay registered for later
       rounds; wallet points-buy/subscribe stay
       registered (hosted-stop, not really executing);
       the four/prefs _csrf form shape stays registered
       separately (a transport field refused, not a
       stated field swallowed). */
    if (Object.keys(body).some((k301) => k301 !== 'email'
        && k301 !== 'lang')) {
      const cookieLang301 = (() => {
        const m301 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m301) return null;
        try { return normalizeLang(decodeURIComponent(m301[1])); } catch { return normalizeLang(m301[1]); }
      })();
      const lang301 = normalizeLang(body.lang) || cookieLang301
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badappmagicrequestpage301',
        pick('auth', lang301).errBadAppMagicRequestPage301);
    }
    if (!cfg.resendApiKey) {
      return fail(res, 501, 'magic_unavailable', 'Email sign-in is not available right now.');
    }
    if (limited(`magic-req|ip|${ip}`, 10, 15 * 60 * 1000)) {
      return send(res, 429, { ok: false, error: 'rate_limited', code: 'rate_limited', message: 'Too many attempts. Try again later.' }, { 'Retry-After': '60' });
    }
    // Constant outward answer from here on: existence, validity and the
    // per-email cap are indistinguishable to the caller.
    const email = normalizeEmailInput(body.email); /* loopnight43 */
    /* loop120: body.lang is a locale tag from the app (zh-CN fell
       through the exact-code gate to an English mail), and a chosen
       bw_lang cookie outranks Accept-Language like every other face. */
    const cookieLang120 = (() => {
      const m = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
      if (!m) return null;
      try { return normalizeLang(decodeURIComponent(m[1])); } catch { return normalizeLang(m[1]); }
    })();
    const lang = normalizeLang(body.lang) || cookieLang120
      || (negotiateLang(req.headers['accept-language']) || 'en');
    if (emailOk(email) && !limited(`magic-req|email|${sha256hex(email).slice(0, 24)}`, 5, 15 * 60 * 1000)) {
      const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
      if (user && user.status !== 'blocked') {
        const now = Date.now();
        const token = randomBytes(32).toString('base64url');
        db.prepare('UPDATE app_magic_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL').run(now, user.id);
        db.prepare(`INSERT INTO app_magic_tokens (token_hash, user_id, email, lang, created_at, expires_at)
          VALUES (?,?,?,?,?,?)`).run(sha256hex(token), user.id, email, lang, now, now + MAGIC_TTL_MS);
        const root = String(cfg.rootDomain || 'botswork.me');
        const link = `https://${root}/app-magic?t=${token}`;
        const l = pick('auth', lang);
        const text = `${l.qlMailBody.replace('{min}', '15')}\n${link}\n\n${l.qlMailIgnore}`;
        const html = `<p>${esc(l.qlMailBody.replace('{min}', '15'))}</p><p><a href="${esc(link)}">${esc(l.qlMailBtn)}</a></p><p style="color:#666">${esc(l.qlMailIgnore)}</p>`;
        // Fire and forget: response timing must not reveal existence,
        // and a send failure is audited, never surfaced to the caller.
        sendMail(cfg, { to: email, subject: l.qlMailSubject, text, html })
          .then((r) => audit(`user:${user.id}`, r.ok ? 'app_magic_sent' : 'app_magic_send_failed', `ip=${ip} lang=${lang}`))
          .catch(() => audit(`user:${user.id}`, 'app_magic_send_failed', `ip=${ip} lang=${lang}`));
      }
    }
    return send(res, 200, { ok: true });
  }

  async function magicRedeem(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop300: the app magic-redeem contract is exactly
       {token, deviceId, deviceName} (header), yet any
       other stated field was swallowed and the redeem
       really executed -- a stated keep=false/"0"/0/
       null/["yes"]/{}/true, a stated cancel=true/
       dry_run=true/preview=true/confirm=false/
       approve=false/login=false, a body userId/email
       naming another account, a stated scope=/role=/
       admin=/lang=/_csrf= the handler never reads, or
       a garbage key beside a valid token still claimed
       the single-use magic token (used_at stamped),
       revoked the device's prior token, minted an app
       token + web session, set the cookie and filed
       app_magic_login_success; bracket keys
       keep[]=false / keep[x]="0" / userId[x]=... /
       token[x]=... / deviceId[x]=... did the same.
       Worst shapes: a stated cancel beside a valid
       token both spent the one-time link AND signed
       in; a stated cancel beside a token whose account
       is no longer active still spent the token (the
       atomic claim runs before the account check), so
       "cancel" alone burned the link. A lone stated
       field or one beside an unknown/expired/used
       token fell into the generic expired/already_used
       verdicts with no stated answer. Refuse whole
       (400 badappmagicredeempage300 +
       errBadAppMagicRedeemPage300, token not claimed,
       no token revoked or minted, no session created,
       no cookie set, no audit row) before token
       extraction, rate-limit accounting, token lookup
       and the claim, so the refusal cannot oracle
       token validity and stated refusals never burn
       the redeem budget; a clean request (the three
       contract fields, device fields optional) and
       every existing verdict (expired unknown/expired
       token, already_used replay, unauthorized
       inactive account after claim, 429 rate limit,
       and the malformed/non-object/form-encoded
       bodies readJson already refuses as bad_request --
       no encoding ever executed) are unchanged. The
       remaining quick-login machine faces (magic/
       request, telegram/start, telegram/redeem) stay
       registered for later rounds; wallet points-buy/
       subscribe stay registered (hosted-stop, not
       really executing); the four/prefs _csrf form
       shape stays registered separately (a transport
       field refused, not a stated field swallowed). */
    if (Object.keys(body).some((k300) => k300 !== 'token'
        && k300 !== 'deviceId' && k300 !== 'deviceName')) {
      const cookieLang300 = (() => {
        const m300 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m300) return null;
        try { return normalizeLang(decodeURIComponent(m300[1])); } catch { return normalizeLang(m300[1]); }
      })();
      const lang300 = cookieLang300
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badappmagicredeempage300',
        pick('auth', lang300).errBadAppMagicRedeemPage300);
    }
    const token = String(body.token || '');
    const deviceId = clean(body.deviceId, 128) || 'unknown';
    const deviceName = clean(body.deviceName, 80);
    if (!token || token.length > 200) return fail(res, 410, 'expired', 'This sign-in link has expired. Please request a new one.');
    if (limited(`magic-redeem|ip|${ip}`, 30, 10 * 60 * 1000)) {
      return send(res, 429, { ok: false, error: 'rate_limited', code: 'rate_limited', message: 'Too many attempts. Try again later.' }, { 'Retry-After': '60' });
    }
    const row = db.prepare('SELECT * FROM app_magic_tokens WHERE token_hash = ?').get(sha256hex(token));
    if (!row) return fail(res, 410, 'expired', 'This sign-in link has expired. Please request a new one.');
    if (row.used_at) return fail(res, 409, 'already_used', 'This sign-in link was already used. Please request a new one.');
    if (row.expires_at <= Date.now()) return fail(res, 410, 'expired', 'This sign-in link has expired. Please request a new one.');
    const claim = db.prepare('UPDATE app_magic_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').run(Date.now(), row.id);
    if (!Number(claim.changes)) return fail(res, 409, 'already_used', 'This sign-in link was already used. Please request a new one.');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || (user.status && user.status !== 'active')) return fail(res, 401, 'unauthorized', 'This account cannot sign in.');
    return mintSession(req, res, ip, user, deviceId, deviceName, 'magic');
  }

  async function telegramStart(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop302: the app telegram-start contract is exactly
       {deviceId, deviceName} (header), yet any other
       stated field was swallowed and the start really
       executed -- a stated keep=false/"0"/0/null/
       ["yes"]/{}/true, a stated cancel=true/dry_run=true/
       preview=true/confirm=false/approve=false/
       start=false/login=false, a body userId naming
       another account, a stated code=/token=/email=/
       lang=/scope=/role=/admin=/_csrf= the handler never
       reads, or a garbage key beside a device pair still
       swept long-expired tickets, minted a fresh pending
       128-bit login ticket bound to the device, filed
       app_telegram_started and handed back the code plus
       the t.me confirm URL, so "cancel / do not start"
       still created a live sign-in ticket anyone holding
       the code could claim in Telegram; bracket keys
       keep[]=false / keep[x]="0" / userId[x]=... /
       deviceId[x]=... / deviceName[x]=... did the same,
       and a lone stated field minted an unknown-device
       ticket with no stated answer. Refuse whole (400
       badapptelegramstartpage302 +
       errBadAppTelegramStartPage302, no sweep, no ticket
       minted, no code or URL handed back, no audit row)
       before rate-limit accounting, the sweep and the
       mint, so the refusal cannot oracle anything (this
       face looks up no account) and stated refusals
       never burn the per-IP start budget; a clean
       request (deviceId/deviceName, either optional)
       and every existing verdict (200 {ok, code, url,
       expiresIn}, 429 rate limit, and the malformed/
       non-object/form-encoded bodies readJson already
       refuses as bad_request -- no encoding ever
       executed) are unchanged. The remaining quick-login
       machine face (telegram/redeem) stays registered
       for a later round; wallet points-buy/subscribe
       stay registered (hosted-stop, not really
       executing); the four/prefs _csrf form shape stays
       registered separately (a transport field refused,
       not a stated field swallowed). */
    if (Object.keys(body).some((k302) => k302 !== 'deviceId'
        && k302 !== 'deviceName')) {
      const cookieLang302 = (() => {
        const m302 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m302) return null;
        try { return normalizeLang(decodeURIComponent(m302[1])); } catch { return normalizeLang(m302[1]); }
      })();
      const lang302 = cookieLang302
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badapptelegramstartpage302',
        pick('auth', lang302).errBadAppTelegramStartPage302);
    }
    if (limited(`tg-start|ip|${ip}`, 20, 10 * 60 * 1000)) {
      return send(res, 429, { ok: false, error: 'rate_limited', code: 'rate_limited', message: 'Too many attempts. Try again later.' }, { 'Retry-After': '60' });
    }
    const deviceId = clean(body.deviceId, 128) || 'unknown';
    const deviceName = clean(body.deviceName, 80);
    const now = Date.now();
    try { db.prepare('DELETE FROM app_login_tickets WHERE expires_at < ?').run(now - 24 * 3600 * 1000); } catch { /* sweep best effort */ }
    const code = randomBytes(16).toString('base64url'); // 128-bit
    db.prepare(`INSERT INTO app_login_tickets (code_hash, state, device_id, device_name, created_at, expires_at)
      VALUES (?, 'pending', ?, ?, ?, ?)`)
      .run(sha256hex(code), deviceId, deviceName, now, now + TG_TTL_MS);
    audit('anon', 'app_telegram_started', `ip=${ip} device=${deviceName}`);
    return send(res, 200, {
      ok: true,
      code,
      url: `https://t.me/botworkai?start=applogin_${code}`,
      expiresIn: TG_TTL_MS / 1000,
    });
  }

  async function telegramRedeem(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop303: the app telegram-redeem contract is exactly
       {code, deviceId, deviceName} (header), yet any other
       stated field was swallowed and the redeem really
       executed -- a stated keep=false/"0"/0/null/["yes"]/
       {}/true, a stated cancel=true/dry_run=true/
       preview=true/confirm=false/approve=false/
       redeem=false/login=false, a body userId/email
       naming another account, a stated token=/lang=/
       scope=/role=/admin=/_csrf= the handler never reads,
       or a garbage key beside an approved code still
       claimed the single-use ticket (state redeemed),
       revoked the device's prior token, minted an app
       token + web session, set the cookie and filed
       app_telegram_login_success; bracket keys
       keep[]=false / keep[x]="0" / userId[x]=... /
       code[x]=... / deviceId[x]=... did the same. Worst
       shapes: a stated cancel beside an approved code
       both spent the one-time ticket AND signed in; a
       stated cancel beside an approved code whose account
       is no longer active still spent the ticket (the
       atomic claim runs before the account check), so
       "cancel" alone burned the sign-in; a stated field
       beside an expired pending/claimed/approved ticket
       flipped it to expired, and beside a pending/claimed
       ticket it disclosed the live polling state (202).
       A lone stated field or one beside an unknown/
       denied/redeemed code fell into the generic expired/
       denied/already_used verdicts with no stated answer
       and oracled the ticket state. Refuse whole (400
       badapptelegramredeempage303 +
       errBadAppTelegramRedeemPage303, ticket not claimed
       or flipped, no token revoked or minted, no session
       created, no cookie set, no state disclosed, no
       audit row) before code extraction, rate-limit
       accounting, ticket lookup and the claim, so the
       refusal cannot oracle ticket validity/state and
       stated refusals never burn the redeem budget; a
       clean request (the three contract fields, device
       fields optional) and every existing verdict (202
       pending, approved login shape, denied/unbound 403,
       device_mismatch 403, expired unknown/expired 410,
       already_used replay 409, unauthorized inactive
       account after claim, 429 rate limit, and the
       malformed/non-object/form-encoded bodies readJson
       already refuses as bad_request -- no encoding ever
       executed) are unchanged. This was the last
       quick-login machine face; wallet points-buy/
       subscribe stay registered (hosted-stop, not really
       executing); the four/prefs _csrf form shape stays
       registered separately (a transport field refused,
       not a stated field swallowed). */
    if (Object.keys(body).some((k303) => k303 !== 'code'
        && k303 !== 'deviceId' && k303 !== 'deviceName')) {
      const cookieLang303 = (() => {
        const m303 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m303) return null;
        try { return normalizeLang(decodeURIComponent(m303[1])); } catch { return normalizeLang(m303[1]); }
      })();
      const lang303 = cookieLang303
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badapptelegramredeempage303',
        pick('auth', lang303).errBadAppTelegramRedeemPage303);
    }
    const code = String(body.code || '');
    const deviceId = clean(body.deviceId, 128) || 'unknown';
    const deviceName = clean(body.deviceName, 80);
    if (!code || code.length > 200) return fail(res, 410, 'expired', 'This sign-in request has expired. Please try again.', { state: 'expired' });
    if (limited(`tg-redeem|ip|${ip}`, 180, 60 * 1000)) {
      return send(res, 429, { ok: false, error: 'rate_limited', code: 'rate_limited', message: 'Too many attempts. Try again later.' }, { 'Retry-After': '30' });
    }
    const row = db.prepare('SELECT * FROM app_login_tickets WHERE code_hash = ?').get(sha256hex(code));
    if (!row) return fail(res, 410, 'expired', 'This sign-in request has expired. Please try again.', { state: 'expired' });
    if (row.state === 'redeemed') return fail(res, 409, 'already_used', 'This sign-in request was already used.', { state: 'redeemed' });
    if (['pending', 'claimed', 'approved'].includes(row.state) && row.expires_at <= Date.now()) {
      db.prepare("UPDATE app_login_tickets SET state = 'expired' WHERE id = ? AND state = ?").run(row.id, row.state);
      return fail(res, 410, 'expired', 'This sign-in request has expired. Please try again.', { state: 'expired' });
    }
    if (row.state === 'expired') return fail(res, 410, 'expired', 'This sign-in request has expired. Please try again.', { state: 'expired' });
    if (row.state === 'denied') {
      return fail(res, 403, row.deny_reason === 'unbound' ? 'telegram_unbound' : 'denied',
        row.deny_reason === 'unbound'
          ? 'This Telegram account is not linked yet. Link it in account settings, then try again.'
          : 'Sign-in was cancelled in Telegram.',
        { state: 'denied' });
    }
    if (row.state === 'pending' || row.state === 'claimed') {
      return send(res, 202, { ok: true, state: 'pending', expiresIn: Math.max(0, Math.ceil((row.expires_at - Date.now()) / 1000)) });
    }
    // approved: claim atomically, then mint. The ticket was bound to a
    // device at start; a different deviceId presenting the code is
    // refused (the code alone must not move the session elsewhere).
    if (row.device_id && row.device_id !== 'unknown' && row.device_id !== deviceId) {
      return fail(res, 403, 'device_mismatch', 'This sign-in request belongs to another device.', { state: 'denied' });
    }
    const claim = db.prepare("UPDATE app_login_tickets SET state = 'redeemed', redeemed_at = ? WHERE id = ? AND state = 'approved'")
      .run(Date.now(), row.id);
    if (!Number(claim.changes)) return fail(res, 409, 'already_used', 'This sign-in request was already used.', { state: 'redeemed' });
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || (user.status && user.status !== 'active')) return fail(res, 401, 'unauthorized', 'This account cannot sign in.');
    return mintSession(req, res, ip, user, deviceId, deviceName || row.device_name || '', 'telegram');
  }

  return async function handleQuickLoginApi(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const ip = clientIp(req);
    try {
      if (req.method === 'POST' && path === '/api/app/oauth/token') return await oauthToken(req, res, ip);
      if (req.method === 'POST' && path === '/api/app/magic/request') return await magicRequest(req, res, ip);
      if (req.method === 'POST' && path === '/api/app/magic/redeem') return await magicRedeem(req, res, ip);
      if (req.method === 'POST' && path === '/api/app/telegram/start') return await telegramStart(req, res, ip);
      if (req.method === 'POST' && path === '/api/app/telegram/redeem') return await telegramRedeem(req, res, ip);
      return fail(res, 404, 'not_found', 'Not found.');
    } catch (e) {
      console.error('[quick-login]', e);
      if (!res.headersSent) return fail(res, 500, 'internal', 'Internal error.');
      try { res.end(); } catch { /* noop */ }
      return undefined;
    }
  };
}
