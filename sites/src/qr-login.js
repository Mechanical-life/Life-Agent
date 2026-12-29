// QR sign-in (sso1, 2026-12-19, Liam-approved): the web login page
// shows a short-lived ticket as a QR code; the signed-in Life app
// scans it, shows who/where is signing in, and only an explicit
// confirm lets the browser redeem the ticket for a web session
// (WeChat/Telegram behaviour: scan alone never signs anyone in).
//
// Contract (app side implements against this):
//   POST /api/auth/qr/create   (anonymous, rate-limited)
//     -> {ok, ticket, expiresIn:120, qrUrl} + Set-Cookie qr_bind
//   GET  /api/auth/qr/status?ticket=   (qr_bind cookie must match)
//     -> {ok, state:pending|scanned|approved|redeemed|expired, userHint?}
//   POST /api/auth/qr/scan     (Bearer or bw_session cookie) {ticket}
//     -> {ok, state:'scanned', browser:{ua,ip,country}, expiresIn}
//   POST /api/auth/qr/confirm  (signed-in) {ticket, approve}
//     -> {ok, state:'approved'|'expired'}
//   POST /api/auth/qr/redeem   {ticket} + qr_bind cookie
//     -> {ok, state:'redeemed', next, user, csrfToken} + bw_session
// Tickets are 128-bit random, stored only as SHA-256, live 120s, and
// redeem exactly once. qr_bind is a second random value held only by
// the browser that created the ticket (HttpOnly cookie, hash stored),
// so a photographed QR code cannot be polled or redeemed elsewhere.
import { randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { createSession, getSessionUser, deviceLabel } from './auth.js';
import { csrfToken } from './csrf.js';
import { clientIp, capMap } from './client-ip.js';
import { resolveAppBearer } from './app-api.js';
import { ensureAppTables, ensureQrTables } from './schema-registry.js'; /* decouple D10 */
export { ensureQrTables };
import { safeHostHeader } from './region.js'; /* loopnight78 */
import { safeNextUrl } from './next-url.js'; /* loopnight101: one validator, one cap */
import { pick, negotiateLang, normalizeLang } from './i18n.js'; /* loop304 */

export const QR_API_PREFIX = '/api/auth/qr';
const TICKET_TTL_MS = 120 * 1000;
const sha256hex = (s) => createHash('sha256').update(String(s)).digest('hex');


function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) { try { out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* ignore */ } }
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
// Coarse browser description for the app confirm screen: device class
// + browser family, never the raw UA string.
export function uaSummary(ua = '') {
  const s = String(ua);
  const os = /iphone|ipad/i.test(s) ? 'iOS' : /android/i.test(s) ? 'Android' : /macintosh|mac os/i.test(s) ? 'Mac' : /windows/i.test(s) ? 'Windows' : /linux/i.test(s) ? 'Linux' : 'Unknown device';
  const br = /edg\//i.test(s) ? 'Edge' : /opr\/|opera/i.test(s) ? 'Opera' : /firefox/i.test(s) ? 'Firefox' : /chrome|chromium/i.test(s) ? 'Chrome' : /safari/i.test(s) ? 'Safari' : 'Browser';
  return `${os} · ${br}`;
}
export function coarseIp(ip = '') {
  const v = String(ip || '').trim();
  if (/^\d+\.\d+\.\d+\.\d+$/.test(v)) { const p = v.split('.'); return `${p[0]}.${p[1]}.x.x`; }
  if (v.includes(':')) return v.split(':').slice(0, 2).join(':') + '::';
  return '';
}
const maskEmail = (e) => {
  const s = String(e || '');
  const i = s.indexOf('@');
  if (i < 1) return '';
  return `${s.slice(0, 1)}***${s.slice(i)}`;
};

export function createQrApi({ db, cfg }) {
  ensureQrTables(db);
  ensureAppTables(db);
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
  const fail = (res, status, error, message, extra = {}) => send(res, status, { ok: false, error, message, ...extra });
  function cookieAttrs(req) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase()
      || (req.headers['cf-ray'] ? 'https' : 'http');
    const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '')
      : (cfg.cookieSecure === 'true' ? '; Secure' : '');
    const domain = cfg.cookieDomain ? `; Domain=${cfg.cookieDomain}` : '';
    return { secure, domain };
  }
  const bindCookie = (req, value, maxAge) => {
    const { secure, domain } = cookieAttrs(req);
    return `qr_bind=${encodeURIComponent(value)}; Path=/${domain}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
  };
  const sessionCookie = (req, value, maxAge) => {
    const { secure, domain } = cookieAttrs(req);
    return `bw_session=${encodeURIComponent(value)}; Path=/${domain}; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
  };
  const safeNext = (raw) => safeNextUrl({ cfg }, raw);
  // Load a ticket and lazily expire it. Returns row or null.
  function loadTicket(ticket) {
    if (!ticket || typeof ticket !== 'string' || ticket.length > 200) return null;
    const row = db.prepare('SELECT * FROM qr_login_tickets WHERE ticket_hash = ?').get(sha256hex(ticket));
    if (!row) return null;
    if (['pending', 'scanned', 'approved'].includes(row.state) && row.expires_at <= Date.now()) {
      db.prepare("UPDATE qr_login_tickets SET state = 'expired' WHERE id = ? AND state = ?").run(row.id, row.state);
      row.state = 'expired';
    }
    return row;
  }
  const publicState = (row) => (row.state === 'cancelled' ? 'expired' : row.state);
  function bindOk(req, row) {
    const presented = parseCookies(req).qr_bind || '';
    if (!presented) return false;
    const a = Buffer.from(sha256hex(presented), 'utf8');
    const b = Buffer.from(row.bind_hash, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  }
  /* loopnight31: scan/confirm accept the bw_session cookie on a
     POST with no CSRF token. SameSite=Lax stops cross-SITE posts,
     but a same-site subdomain page can still POST with the cookie
     attached. Browsers always send Origin on POST: when present
     it must name this host (Bearer <redacted> app calls send no Origin
     and are unaffected — they carry no ambient credential). */
  function originOk(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    try {
      const u = new URL(String(origin));
      /* loopnight78: compare normalized hosts — a trailing-dot
         FQDN or an explicit default port (proxy spelling) is the
         same origin, but string equality 403ed the legitimate
         scan/confirm. A malformed Host never matches. */
      const stripDefault = (h, proto) => h.replace(proto === 'https:' ? /:443$/ : /:80$/, '');
      const want = stripDefault(safeHostHeader(req.headers.host), u.protocol);
      return (u.protocol === 'https:' || u.protocol === 'http:')
        && want !== '' && stripDefault(u.host.toLowerCase().replace(/\.(?=:|$)/, ''), u.protocol) === want;
    } catch { return false; }
  }
  function signedInUser(req) {
    const h = String(req.headers.authorization || '');
    const m = /^Bearer\s+([A-Za-z0-9_-]{20,200})$/i.exec(h.trim());
    if (m) {
      const via = resolveAppBearer(db, m[1]);
      if (via) return via.user;
    }
    const cookies = parseCookies(req);
    if (cookies.bw_session) {
      const u = getSessionUser(db, cookies.bw_session);
      if (u) return u;
    }
    return null;
  }

  async function create(req, res, ip) {
    let body = {};
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop307: the QR-create contract is exactly {next}
       (header; pages-auth.js POSTs {next:C.next}, no other
       client in the tree sends this face more, anonymous
       machine face carries no _csrf transport field), yet
       any other stated field was swallowed and creation
       really executed -- stated keep=false/"0"/0/null/
       ["yes"]/{}/true, cancel/dry_run/preview=true,
       confirm/approve/login/redeem/scan=false, body
       userId/email naming an account, ticket=/token=/
       lang=/scope=/role=/admin=/_csrf= handler never
       reads, or garbage key still minted a pending
       ticket row, set qr_bind (overwriting the browser's
       existing bind, orphaning its live ticket from
       status/redeem), swept long-expired rows and burned
       the 10/min create budget; bracket keep[]/keep[x]/
       userId[x]/next[x]/ticket[x] same. Worst: stated
       cancel/dry_run/preview both created a sign-in
       ticket AND clobbered the caller's qr_bind cookie.
       Refuse whole (400 badqrcreatepage307 +
       errBadQrCreatePage307, no ticket row, no cookie
       set or overwritten, no sweep) right after JSON
       parse and before rate-limit accounting, the sweep
       and the insert, so refusal looks nothing up (no
       oracle) and never burns create budget; clean {}
       / {next} and every existing verdict (200 ticket+
       qr_bind, 429 rate_limited, malformed/non-object/
       form bad_request) unchanged. wallet points-buy/
       subscribe registered (hosted-stop); prefs _csrf
       form shape registered separately. */
    if (Object.keys(body).some((k307) => k307 !== 'next')) {
      const cookieLang307 = (() => {
        const m307 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m307) return null;
        try { return normalizeLang(decodeURIComponent(m307[1])); } catch { return normalizeLang(m307[1]); }
      })();
      const lang307 = cookieLang307
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badqrcreatepage307',
        pick('auth', lang307).errBadQrCreatePage307,
        { code: 'badqrcreatepage307' });
    }
    if (limited(`create|${ip}`, 10, 60 * 1000)) {
      return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.', { state: 'expired' });
    }
    const now = Date.now();
    try { db.prepare('DELETE FROM qr_login_tickets WHERE expires_at < ?').run(now - 24 * 3600 * 1000); } catch { /* sweep is best effort */ }
    const ticket = randomBytes(16).toString('base64url'); // 128-bit
    const bind = randomBytes(32).toString('base64url');
    db.prepare(`INSERT INTO qr_login_tickets
      (ticket_hash, bind_hash, state, return_to, browser_ua, browser_ip, browser_country, created_at, expires_at)
      VALUES (?,?,?,?,?,?,?,?,?)`)
      .run(sha256hex(ticket), sha256hex(bind), 'pending', safeNext(body.next),
        String(req.headers['user-agent'] || '').slice(0, 300), ip,
        String(req.headers['cf-ipcountry'] || '').toUpperCase().slice(0, 2), now, now + TICKET_TTL_MS);
    const root = String(cfg.rootDomain || 'botswork.me');
    return send(res, 200, {
      ok: true,
      ticket,
      expiresIn: TICKET_TTL_MS / 1000,
      qrUrl: `https://${root}/qr-login?t=${ticket}`,
    }, { 'Set-Cookie': bindCookie(req, bind, 180) });
  }

  function status(req, res, ip, url) {
    if (limited(`status|${ip}`, 180, 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.');
    const row = loadTicket(url.searchParams.get('ticket') || '');
    if (!row) return send(res, 200, { ok: true, state: 'expired' });
    if (!bindOk(req, row)) return fail(res, 403, 'bind_mismatch', 'This code belongs to another browser.', { state: 'expired' });
    const out = {
      ok: true,
      state: publicState(row),
      expiresIn: Math.max(0, Math.ceil((row.expires_at - Date.now()) / 1000)),
    };
    if (row.state === 'cancelled') out.denied = true;
    if ((row.state === 'scanned' || row.state === 'approved') && row.user_id) {
      const u = db.prepare('SELECT display_name, email FROM users WHERE id = ?').get(row.user_id);
      if (u) out.userHint = { displayName: u.display_name || '', emailMasked: maskEmail(u.email) };
    }
    return send(res, 200, out);
  }

  async function scan(req, res, ip) {
    if (!originOk(req)) return fail(res, 403, 'bad_origin', 'Bad origin.');
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    const user = signedInUser(req);
    if (!user) return fail(res, 401, 'unauthorized', 'Not signed in.');
    /* loop306: the QR-scan contract is exactly {ticket}
       (header; pages-auth.js POSTs {ticket:C.t}, no other
       client in the tree sends this face more, machine
       face carries no _csrf transport field), yet any
       other stated field was swallowed and the scan
       really executed -- stated keep=false/"0"/0/null/
       ["yes"]/{}/true, cancel/dry_run/preview=true,
       confirm/deny/reject/login/redeem=false,
       approve=true/false, body userId/email naming
       another account, token=/lang=/next=/scope=/role=/
       admin=/_csrf= handler never reads, or garbage key
       beside a pending ticket still scanned it (state
       scanned, bound to caller user_id, scanned_at,
       qr_login_scanned audit, browser ua/ip/country
       disclosed -- ticket now confirmable by caller);
       bracket keep[]/keep[x]/userId[x]/ticket[x]/
       approve[x] same. Worst: stated cancel/dry_run/
       preview both bound ticket to caller AND filed
       audit. Stated field beside own scanned/approved
       returned 200+browser disclosure, beside other-
       account scanned/approved disclosed already_scanned
       + live state, beside expired pending flipped it
       expired in loadTicket, beside cancelled/redeemed/
       unknown or lone fell into generic expired, no
       stated answer, oracling state/ownership. Refuse
       whole (400 badqrscanpage306 + errBadQrScanPage306,
       not scanned/bound/flipped, scanned_at untouched,
       no state/browser disclosed, no audit) after origin
       and sign-in gates (403/401 precedence unchanged)
       and before rate-limit accounting, ticket lookup
       and binding, so refusal cannot oracle ticket
       validity/state/ownership and never burns scan
       budget; clean {ticket} and every existing verdict
       (pending scan, own scanned/approved replay,
       already_scanned other-account, expired unknown/
       cancelled/redeemed, 429, malformed/non-object/
       form bad_request) unchanged. qr create machine
       face stays registered; wallet points-buy/
       subscribe registered (hosted-stop); prefs _csrf
       form shape registered separately. */
    if (Object.keys(body).some((k306) => k306 !== 'ticket')) {
      const cookieLang306 = (() => {
        const m306 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m306) return null;
        try { return normalizeLang(decodeURIComponent(m306[1])); } catch { return normalizeLang(m306[1]); }
      })();
      const lang306 = cookieLang306
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badqrscanpage306',
        pick('auth', lang306).errBadQrScanPage306,
        { code: 'badqrscanpage306' });
    }
    if (limited(`scan|${ip}|${user.id}`, 30, 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.');
    const row = loadTicket(body.ticket);
    if (!row || row.state === 'expired' || row.state === 'cancelled' || row.state === 'redeemed') {
      return fail(res, 410, 'expired', 'This code has expired. Refresh it and scan again.', { state: 'expired' });
    }
    if ((row.state === 'scanned' || row.state === 'approved') && row.user_id !== user.id) {
      return fail(res, 409, 'already_scanned', 'This code was already scanned by another account.', { state: publicState(row) });
    }
    if (row.state === 'pending') {
      const info = db.prepare("UPDATE qr_login_tickets SET state = 'scanned', user_id = ?, scanned_at = ? WHERE id = ? AND state = 'pending'")
        .run(user.id, Date.now(), row.id);
      if (!Number(info.changes)) return fail(res, 409, 'already_scanned', 'This code was already scanned.', { state: 'scanned' });
      audit(`user:${user.id}`, 'qr_login_scanned', `ip=${ip}`);
    }
    return send(res, 200, {
      ok: true,
      state: row.state === 'approved' ? 'approved' : 'scanned',
      browser: { ua: uaSummary(row.browser_ua), ip: coarseIp(row.browser_ip), country: row.browser_country || '' },
      expiresIn: Math.max(0, Math.ceil((row.expires_at - Date.now()) / 1000)),
    });
  }

  async function confirm(req, res, ip) {
    if (!originOk(req)) return fail(res, 403, 'bad_origin', 'Bad origin.');
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    const user = signedInUser(req);
    if (!user) return fail(res, 401, 'unauthorized', 'Not signed in.');
    /* loop305: the QR-confirm contract is exactly
       {ticket, approve} (header; the qr-login page
       POSTs exactly that, no other client in the tree
       sends this face more, and the machine face
       carries no _csrf transport field), yet any
       other stated field was swallowed and the
       decision really executed -- a stated
       keep=false/"0"/0/null/["yes"]/{}/true, a stated
       cancel=true/dry_run=true/preview=true/
       confirm=false/deny=false/reject=false/
       login=false/redeem=false, a body userId/email
       naming another account, a stated token=/lang=/
       next=/scope=/role=/admin=/_csrf= the handler
       never reads, or a garbage key beside
       approve=true on an own scanned ticket still
       approved it (state approved, approved_at
       stamped, qr_login_approved filed -- the
       browser may then redeem and sign in), and
       beside approve=false still cancelled it
       (state cancelled, qr_login_denied filed);
       bracket keys keep[]=false / keep[x]="0" /
       userId[x]=... / ticket[x]=... /
       approve[x]=... did the same. Worst shapes: a
       stated cancel/dry_run/preview beside
       approve=true both approved the sign-in AND
       filed the approval audit, and beside
       approve=false burned the ticket as denied.
       A stated field beside an invalid/omitted
       approve fell into invalid_approve with the
       live state, beside a pending or
       other-account scanned ticket disclosed the
       live state (not_scanned + state), beside an
       expired scanned ticket flipped it to expired
       in loadTicket, beside an already-approved
       ticket returned the approved success, and
       beside a cancelled/redeemed/unknown ticket
       or as a lone stated field fell into the
       generic expired verdict with no stated
       answer, oracling ticket state/ownership.
       Refuse whole (400 badqrconfirmpage305 +
       errBadQrConfirmPage305, ticket not approved,
       cancelled or flipped, approved_at untouched,
       no state disclosed, no audit row) after the
       origin and sign-in gates (bad_origin 403 /
       unauthorized 401 precedence unchanged, so a
       signed-out or cross-origin request leaks
       nothing new) and before rate-limit
       accounting, ticket lookup and the decision,
       so the refusal cannot oracle ticket
       validity/state/ownership and stated refusals
       never burn the confirm budget; a clean
       request ({ticket, approve} only) and every
       existing verdict (approve true/false
       decisions, invalid_approve, not_scanned
       pending/other-account, approved replay,
       expired unknown/cancelled/redeemed, 429 rate
       limit, and the malformed/non-object/
       form-encoded bodies readJson already refuses
       as bad_request -- no encoding ever executed)
       are unchanged. The qr create/scan machine
       faces stay registered for later rounds;
       wallet points-buy/subscribe stay registered
       (hosted-stop, not really executing); the
       four/prefs _csrf form shape stays registered
       separately (a transport field refused, not a
       stated field swallowed). */
    if (Object.keys(body).some((k305) => k305 !== 'ticket'
        && k305 !== 'approve')) {
      const cookieLang305 = (() => {
        const m305 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m305) return null;
        try { return normalizeLang(decodeURIComponent(m305[1])); } catch { return normalizeLang(m305[1]); }
      })();
      const lang305 = cookieLang305
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badqrconfirmpage305',
        pick('auth', lang305).errBadQrConfirmPage305,
        { code: 'badqrconfirmpage305' });
    }
    if (limited(`confirm|${ip}|${user.id}`, 30, 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.');
    const row = loadTicket(body.ticket);
    if (!row || row.state === 'expired' || row.state === 'cancelled' || row.state === 'redeemed') {
      return fail(res, 410, 'expired', 'This code has expired. Refresh it and scan again.', { state: 'expired' });
    }
    if (row.state === 'pending' || row.user_id !== user.id) {
      return fail(res, 409, 'not_scanned', 'Scan the code first, then confirm.', { state: publicState(row) });
    }
    if (row.state === 'approved') return send(res, 200, { ok: true, state: 'approved' });
    /* loop152: omitted/garbage approve fell into the deny branch
       and cancelled the ticket as if the user had refused. The
       decision must be stated as a boolean; otherwise 400 and
       the ticket stays scanned. */
    if (typeof body.approve !== 'boolean') {
      return fail(res, 400, 'invalid_approve', 'State approve as true or false; nothing was decided.', { state: publicState(row) });
    }
    if (body.approve === true) {
      const info = db.prepare("UPDATE qr_login_tickets SET state = 'approved', approved_at = ? WHERE id = ? AND state = 'scanned' AND user_id = ?")
        .run(Date.now(), row.id, user.id);
      if (!Number(info.changes)) return fail(res, 409, 'conflict', 'This code changed state. Try again.', { state: 'expired' });
      audit(`user:${user.id}`, 'qr_login_approved', `ip=${ip}`);
      return send(res, 200, { ok: true, state: 'approved' });
    }
    db.prepare("UPDATE qr_login_tickets SET state = 'cancelled' WHERE id = ? AND state = 'scanned' AND user_id = ?").run(row.id, user.id);
    audit(`user:${user.id}`, 'qr_login_denied', `ip=${ip}`);
    return send(res, 200, { ok: true, state: 'expired', denied: true });
  }

  async function redeem(req, res, ip) {
    let body;
    try { body = await readJson(req); } catch { return fail(res, 400, 'bad_request', 'Invalid request.'); }
    /* loop304: the QR-redeem contract is exactly {ticket}
       (header; the login page POSTs exactly that, no other
       client in the tree sends this face more, and the
       machine face carries no _csrf transport field), yet
       any other stated field was swallowed and the redeem
       really executed -- a stated keep=false/"0"/0/null/
       ["yes"]/{}/true, a stated cancel=true/dry_run=true/
       preview=true/confirm=false/approve=false/
       redeem=false/login=false, a body userId/email
       naming another account, a stated token=/lang=/
       next=/scope=/role=/admin=/_csrf= the handler never
       reads, or a garbage key beside an approved ticket
       (with the qr_bind cookie) still claimed the
       single-use ticket (state redeemed), minted a web
       session, set bw_session, cleared qr_bind and filed
       qr_login_redeemed; bracket keys keep[]=false /
       keep[x]="0" / userId[x]=... / ticket[x]=... did
       the same. Worst shapes: a stated cancel beside an
       approved ticket both spent the one-time ticket AND
       signed in; a stated field beside an approved
       ticket whose account is no longer active still
       reached the account check (401) after the lookup
       flipped/kept state with no stated answer; a stated
       field beside an expired pending/scanned/approved
       ticket flipped it to expired in loadTicket, beside
       a pending/scanned ticket it disclosed the live
       state (not_approved + state), beside a redeemed
       ticket already_redeemed, and with a wrong/absent
       qr_bind it filed qr_login_bind_mismatch and
       disclosed publicState. A lone stated field or one
       beside an unknown ticket fell into the generic
       expired verdict with no stated answer and oracled
       the ticket state. Refuse whole (400
       badqrredeempage304 + errBadQrRedeemPage304, ticket
       not claimed or flipped, no session created, no
       cookie set or cleared, no state disclosed, no
       audit row) before rate-limit accounting, ticket
       lookup, the bind check and the claim, so the
       refusal cannot oracle ticket validity/state/bind
       and stated refusals never burn the redeem budget;
       a clean request ({ticket} only) and every existing
       verdict (approved redeem shape, bind_mismatch 403,
       not_approved 410, already_redeemed replay 409,
       expired unknown 410, unauthorized inactive
       account, 429 rate limit, and the malformed/
       non-object/form-encoded bodies readJson already
       refuses as bad_request -- no encoding ever
       executed) are unchanged. The qr create/scan/
       confirm machine faces stay registered for later
       rounds; wallet points-buy/subscribe stay
       registered (hosted-stop, not really executing);
       the four/prefs _csrf form shape stays registered
       separately (a transport field refused, not a
       stated field swallowed). */
    if (Object.keys(body).some((k304) => k304 !== 'ticket')) {
      const cookieLang304 = (() => {
        const m304 = /(?:^|;\s*)bw_lang=([^;]*)/.exec(String(req.headers.cookie || ''));
        if (!m304) return null;
        try { return normalizeLang(decodeURIComponent(m304[1])); } catch { return normalizeLang(m304[1]); }
      })();
      const lang304 = cookieLang304
        || negotiateLang(req.headers['accept-language']) || 'en';
      return fail(res, 400, 'badqrredeempage304',
        pick('auth', lang304).errBadQrRedeemPage304,
        { code: 'badqrredeempage304' });
    }
    if (limited(`redeem|${ip}`, 30, 60 * 1000)) return fail(res, 429, 'rate_limited', 'Too many attempts. Try again later.');
    const row = loadTicket(body.ticket);
    if (!row) return fail(res, 410, 'expired', 'This code has expired. Refresh it and scan again.', { state: 'expired' });
    if (!bindOk(req, row)) {
      audit('anon', 'qr_login_bind_mismatch', `ip=${ip}`);
      return fail(res, 403, 'bind_mismatch', 'This code belongs to another browser.', { state: publicState(row) });
    }
    if (row.state !== 'approved') {
      const st = publicState(row);
      return fail(res, row.state === 'redeemed' ? 409 : 410, row.state === 'redeemed' ? 'already_redeemed' : 'not_approved',
        'This code is not ready to sign in.', { state: st });
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || (user.status && user.status !== 'active')) return fail(res, 401, 'unauthorized', 'Not signed in.', { state: 'expired' }); /* loopnight31: any non-active status, not only 'blocked' */
    // Single-use: claim the ticket atomically before minting a session.
    const info = db.prepare("UPDATE qr_login_tickets SET state = 'redeemed', redeemed_at = ? WHERE id = ? AND state = 'approved'")
      .run(Date.now(), row.id);
    if (!Number(info.changes)) return fail(res, 409, 'already_redeemed', 'This code was already used.', { state: 'redeemed' });
    const device = `${deviceLabel(row.browser_ua)}#qr${row.bind_hash.slice(0, 12)}`;
    const sessionToken = createSession(db, user.id, device, ip);
    audit(`user:${user.id}`, 'qr_login_redeemed', `ip=${ip}`);
    return send(res, 200, {
      ok: true,
      state: 'redeemed',
      next: row.return_to || '',
      csrfToken: csrfToken(cfg, 'user', sessionToken),
      user: { id: user.id, email: user.email || null, displayName: user.display_name || '' },
    }, { 'Set-Cookie': [sessionCookie(req, sessionToken, 30 * 24 * 3600), bindCookie(req, '', 0)] });
  }

  return async function handleQrApi(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const ip = clientIp(req);
    try {
      if (req.method === 'POST' && path === `${QR_API_PREFIX}/create`) return await create(req, res, ip);
      if (req.method === 'GET' && path === `${QR_API_PREFIX}/status`) return status(req, res, ip, url);
      if (req.method === 'POST' && path === `${QR_API_PREFIX}/scan`) return await scan(req, res, ip);
      if (req.method === 'POST' && path === `${QR_API_PREFIX}/confirm`) return await confirm(req, res, ip);
      if (req.method === 'POST' && path === `${QR_API_PREFIX}/redeem`) return await redeem(req, res, ip);
      return fail(res, 404, 'not_found', 'Not found.');
    } catch (e) {
      console.error('[qr-login]', e);
      if (!res.headersSent) return fail(res, 500, 'internal', 'Internal error.');
      try { res.end(); } catch { /* noop */ }
      return undefined;
    }
  };
}
