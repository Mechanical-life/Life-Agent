// CSRF protection (T-73 S-1): session-bound synchronizer tokens.
// Token = HMAC-SHA256(server key, 'csrf|<kind>:<raw cookie value>'), bound to the session material already present in the request cookies:
// HQ session bw_hq / user session bw_session / visitor binding bw_anon.
// The server key never leaves the server: an attacker on a sibling subdomain or another site can neither read the HttpOnly cookie value
// nor compute the HMAC — tokens are unforgeable and cannot be carried across sessions (change the session and the token dies).
// Tokens are not issued per-subdomain: the same cookie yields the same value on every subdomain, and tokens issued by any site's pages work site-wide,
// which fits the established single-account-across-subdomains architecture. The key policy matches codes.js/shop.js:
// cfg.codeHmacKey takes precedence; when unconfigured, a per-process random fallback applies (old pages' tokens die on process restart; a refresh heals it).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

let fallbackSecret = null;
function secret(cfg) {
  /* loop134: a non-string key shape (number/object from a hand-edited
     config) made createHmac throw out of every issue/verify — all
     POSTs 500. Only a non-empty string key counts; anything else
     takes the documented per-process fallback. */
  if (cfg && typeof cfg.codeHmacKey === 'string' && cfg.codeHmacKey) return cfg.codeHmacKey;
  if (cfg && typeof cfg.csrfSecret === 'string' && cfg.csrfSecret) return cfg.csrfSecret;
  if (!fallbackSecret) fallbackSecret = randomBytes(32).toString('hex');
  return fallbackSecret;
}

export function csrfToken(cfg, kind, binding) {
  if (typeof binding !== 'string' || !binding) return ''; /* loop134: array/object bindings stringified into a known-shape token */
  return createHmac('sha256', secret(cfg)).update(`csrf|${kind}:${binding}`).digest('hex');
}

// Bindings available in the request cookies (priority hq > user > anon; issuing AND verification both
// use the strongest one only — loopnight30: verification used to try every binding, so a token bound to
// a bw_anon value the attacker chose (cookie tossing from a sibling subdomain, then fetching a page
// with that same anon cookie to be issued its token) validated POSTs that also carried the victim's
// bw_session/bw_hq. The weaker binding must never outrank a stronger cookie present in the request.
// Cost: a form rendered before sign-in and submitted after it fails once; a refresh re-issues.)
export function csrfBindings(cookies = {}) {
  /* loop134: null/non-object cookies threw; non-string cookie values
     (array/object from a JSON-shaped caller) stringified into a
     predictable binding. Cookie values are strings or they are absent. */
  if (!cookies || typeof cookies !== 'object') return [];
  const out = [];
  if (typeof cookies.bw_hq === 'string' && cookies.bw_hq) out.push(['hq', cookies.bw_hq]);
  if (typeof cookies.bw_session === 'string' && cookies.bw_session) out.push(['user', cookies.bw_session]);
  if (typeof cookies.bw_anon === 'string' && cookies.bw_anon) out.push(['anon', cookies.bw_anon]);
  return out;
}

// Issue: compute a token for the current request's strongest binding (shared by page meta / hidden fields / JSON responses).
export function csrfIssue(cfg, cookies) {
  const b = csrfBindings(cookies)[0];
  return b ? csrfToken(cfg, b[0], b[1]) : '';
}

// Verify: only cookies the request actually brought count (not the anon cookie newly issued by this
// response), and only the strongest of them (loopnight30, see above).
export function csrfValid(cfg, cookies, presented) {
  /* loop134: presented must be the issued string itself — an array
     wrapping the token ([token] via a JSON form body) used to pass. */
  if (typeof presented !== 'string') return false;
  const p = presented;
  if (!p || p.length > 128) return false;
  const strongest = csrfBindings(cookies)[0];
  if (!strongest) return false;
  const pb = Buffer.from(p, 'utf8');
  const exp = Buffer.from(csrfToken(cfg, strongest[0], strongest[1]), 'utf8');
  return exp.length === pb.length && timingSafeEqual(exp, pb);
}

// —— Exemption list (explicit and complete, each entry justified; every other POST requires a token) ——
// The five auth entry paths (/login, /register/*, /forgot/*): signed-out requests have no session to bind; the request itself carries
//   password / email-code credentials + the human gate, and sign-in paths additionally have IP failure rate limiting (server.js RATE_PATHS).
// hq /login, /init: likewise signed-out entries (credentials + IP rate limiting; /init additionally has the open-window marker gate + one-time use).
//   From /2fa on, a stage session is held, so no exemption.
// app /tg/auth: Telegram initData is verified by bot-token HMAC; the signature itself is the credential and cannot be forged.
// app /tg/bind/*: signed ticket cookie (30 minutes, HMAC-issued) + password/email code + human gate.
// app /tg/hook/<random segment>: machine webhook — a secret random-segment path + only Telegram's servers know the URL,
//   and it carries no cookie session (see the sleep and constant-time comparison implementation in tg-bridge/pages-app).
// plugin /c/<token>/decide|act: capability-token component routes — the unguessable token in the URL path is itself the
//   credential (same class as tg/hook above); the pages carry no session of their own and cannot present a CSRF token.
// plugin /official/<slug>/tools/<tool>: machine JSON surface called server-to-server by the framework / AI callers —
//   it carries no cookie session; the credential travels in the body (a signed entitlement assertion, or the buyer's
//   license key), and free tools are IP-rate-limited in the handler. A browser page never posts here.
//   (The plugin site's /internal/plugins/* face never reaches this gate: server.js dispatches it before host parsing.)
// Static/read-only sites (home/bute/help/docs/api) have no POST routes and are outside the enforced set.
const POST_SITES = new Set(['auth', 'hq', 'shop', 'chat', 'community', 'app', 'plugin']);
const EXEMPT_PATHS = {
  auth: new Set([
    '/login', '/register/code', '/register/verify', '/forgot', '/forgot/verify',
    // OAuth machine endpoints (A2A+MCP P0): non-browser clients that cannot hold a CSRF
    // cookie pair; each request self-proves with PKCE / client secret / the token itself.
    '/oauth/token', '/oauth/revoke', '/oauth/register',
  ]),
  hq: new Set(['/login', '/init']),
};
export function csrfRequired(site, path) {
  /* loop134: exemption prefixes were broader than the routes they
     exempt (any path under /c/, /tg/bind/, /tg/hook/, official slugs/tools
     the router rejects) — a future route under those prefixes would
     silently inherit the exemption, and a non-string path threw.
     Exemptions now match the exact route shapes; site is matched
     case-insensitively so a casing slip cannot switch CSRF off. */
  const s = typeof site === 'string' ? site.toLowerCase() : '';
  if (!POST_SITES.has(s)) return false;
  if (typeof path !== 'string') return true;
  if (s === 'app' && (path === '/tg/auth' || /^\/tg\/bind\/(login|code|verify)$/.test(path) || /^\/tg\/hook\/[^/]+$/.test(path))) return false;
  if (s === 'plugin' && (/^\/c\/[A-Za-z0-9._-]+\/(decide|act)$/.test(path) || /^\/official\/[a-z0-9-]+\/tools\/[a-z][a-z0-9_]*$/.test(path))) return false;
  if (EXEMPT_PATHS[s]?.has(path)) return false;
  return true;
}
