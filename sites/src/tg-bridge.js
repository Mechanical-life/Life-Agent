// TG Mini App bridge core (T-32; design source of truth: goals/agent/hidden_files/t159-tg-miniapp-design.md):
// - initData verification: the WebApp algorithm (secret = HMAC_SHA256(bot_token, "WebAppData")), a different set from auth.js's
//   Login Widget algorithm (secret = SHA256(bot_token)); the two must never be mixed or interchanged.
// - Binding tickets: when initData verifies but the identity is unbound, the bridge issues a short-lived signed ticket (cookie); bind forms write identities with the ticket.
// - Framework client: 8787 listens only on localhost with no auth, and the bridge is the only external surface; this layer makes JSON calls only — the streaming proxy is in pages-app.
// - Approval summarization (items 51/53 boundary sanitization): detail.summary is the plain-language summary carried by the framework approval request itself and is preferred;
//   raw parameters such as detail.args are always stripped at the bridge layer and never sent to the frontend or into TG notification bodies.
// - Notification poller (section 3.3 v1): low-frequency polling of the framework aggregate surface for run terminal states only
//   (in-process state-transition detection; after a restart the current state is the baseline, old terminal states are not re-sent).
//   Pending-approval pushes were removed 2026-11-20 — the TG gateway is the single approval face; see createTgNotifier's scope note.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { FW_BASE_URL } from './endpoints.js'; // decouple D1
import net from 'node:net';
import { getSessionUser } from './auth.js';
import { parseHost, originMatchesHost } from './region.js';
import { pick, LANGS, normalizeLang } from './i18n.js'; /* loop120 */
import { mergeSubjects, tgSubject, siteSubject } from './billing.js';
import { signHostedTicket } from './hosted-ticket.js'; // decouple D4 leaf
import { pushBotBook } from './tg-gateway.js';
import { signDownloadToken, downloadLinkUrl, recordDownloadLink, revokeDownloadLink } from './download-links.js';
import { signComponentToken, componentLinkUrl, clampComponentTtlMs, COMPONENT_KIND_PLUGIN_BUY, COMPONENT_KIND_PLUGIN_MARKET } from './component-links.js';
import { cmpSemver } from './semver.js';
import { randomUUID } from 'node:crypto';
import { registerTgChat, tgGroupPolicy, recordTgGroupUse, claimDueChannelPosts, reportChannelPost } from './phase69.js';
import { tgClaimTicket, tgDecideTicket, tgDenyUnbound } from './quick-login.js';
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopcont14 */
import { notify as stationNotify37 } from './spaces.js'; /* loopcont37 */

// Read one framework bot profile with a hosted ticket signed for its
// owner (same discipline as the biz-bot face below); null on any
// failure — callers treat an unreadable bot as "not pushable yet", the
// bot-book heals on the next pull.
// loop112: streaming bounded text read (fw/tg replies are machine
// input; res.text()/res.json() buffered unbounded bodies).
async function readBoundedText112(res, cap) {
  if (!res.body) {
    const text = await res.text();
    return text.length <= cap ? text : null;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > cap) { try { await res.body.cancel(); } catch { /* noop */ } return null; }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
const plain112 = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : null);
const str112 = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
// loop112: strict id shapes — String() coercion turned [7]/{"x":1} into
// real ids / "[object Object]" rows on the internal face.
const uid112 = (v) => (typeof v === 'string' && /^[1-9]\d{0,18}$/.test(v) ? v
  : (Number.isSafeInteger(v) && v > 0 ? String(v) : ''));
const tgId112 = uid112;
const id112 = (v, max = 128) => (typeof v === 'string' && v.length >= 1 && v.length <= max && !/[\s\u0000-\u001f\u007f]/.test(v) ? v
  : (Number.isSafeInteger(v) ? String(v) : ''));
const chatId112 = (v) => (typeof v === 'string' && /^-?\d{1,20}$/.test(v) ? v
  : (Number.isSafeInteger(v) && v !== 0 ? String(v) : ''));

async function readFwBot(cfg, userId, fwBotId) {
  const base = String(cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
  const ticket = signHostedTicket(cfg, { uid: userId, botId: fwBotId });
  if (!ticket) return null;
  try {
    const r = await fetch(`${base}/api/bots/${encodeURIComponent(fwBotId)}`, {
      headers: { 'x-bw-hosted-ticket': ticket },
      signal: AbortSignal.timeout(8000),
    });
    if (r.status !== 200) return null;
    const text = await readBoundedText112(r, 1024 * 1024); /* loop112 */
    const bot = plain112(text ? JSON.parse(text)?.bot : null);
    if (!bot) return null;
    return { botId: str112(bot.botId, 128), name: str112(bot.name, 200), model: str112(bot.model, 200) };
  } catch { return null; }
}

// The device label in the sessions table for sessions established by Mini App ticket exchange (unbinding invalidates "TG-side bridge sessions" by this label)
export const TG_DEVICE = 'Telegram Mini App';

// Telegram language_code -> one of this site's 15 languages (the language source for bot replies and notifications; unmapped falls back to en)
export function mapTgLang(code) {
  return normalizeLang(code) || 'en'; /* loop120: in->id, cmn/yue, zh-TW-u-* like every face */
}

// Human-friendly formatting of wait durations (units are cross-language: s/m/h/d)
export function fmtDur(ms) {
  /* loopnight39: NaN/Infinity rendered 'NaNd'/'Infinityd'. */
  const raw = Number(ms);
  const sec = Number.isFinite(raw) && raw > 0 ? Math.floor(raw / 1000) : 0;
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h}h ${min % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

// —— initData verification (WebApp algorithm) ——
// data_check_string: all key-values except hash, sorted by key, joined with newlines as `k=v` (values are the URL-decoded originals).
// auth_date freshness <=24h (design section 3.4); hash compared in constant time.
export function verifyWebAppInitData(initDataRaw, botToken, { maxAgeSec = 86400, now = Date.now() } = {}) {
  if (typeof initDataRaw !== 'string' || !initDataRaw) return { ok: false, reason: 'missing' };
  if (!botToken) return { ok: false, reason: 'bot_not_configured' };
  let params;
  try { params = new URLSearchParams(initDataRaw); } catch { return { ok: false, reason: 'malformed' }; }
  const hash = params.get('hash');
  if (!hash) return { ok: false, reason: 'missing_hash' };
  const pairs = [];
  const seenKeys112 = new Set(); /* loop112: duplicate keys never come from Telegram */
  for (const [k, v] of params.entries()) {
    if (seenKeys112.has(k)) return { ok: false, reason: 'malformed' };
    seenKeys112.add(k);
    if (k !== 'hash') pairs.push([k, v]);
  }
  pairs.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const checkString = pairs.map(([k, v]) => `${k}=${v}`).join('\n');
  const secret = createHmac('sha256', 'WebAppData').update(botToken).digest();
  const computed = createHmac('sha256', secret).update(checkString).digest('hex');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(String(hash).toLowerCase(), 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad_hash' };
  const authDate = Number(params.get('auth_date') || 0);
  // loop112: a future auth_date passed the age check for years; allow
  // only a small clock skew. Id/name fields get strict shapes too —
  // they land in identities/tickets verbatim.
  if (!Number.isInteger(authDate) || authDate <= 0
    || authDate - now / 1000 > 300 || now / 1000 - authDate > maxAgeSec) return { ok: false, reason: 'stale' };
  let user = null;
  try { user = JSON.parse(params.get('user') || 'null'); } catch { user = null; }
  user = plain112(user);
  const userId112 = user ? tgId112(user.id) : '';
  if (!userId112) return { ok: false, reason: 'no_user' };
  return {
    ok: true,
    user: {
      id: userId112,
      username: str112(user.username, 64),
      firstName: str112(user.first_name, 64),
      lastName: str112(user.last_name, 64),
      languageCode: str112(user.language_code, 16),
    },
    authDate,
    startParam: str112(params.get('start_param') || '', 512),
  };
}

// —— Binding tickets ——
// initData is used only for the first ticket exchange: when unbound, the bridge packs the "verified TG identity" into a 30-minute signed ticket
// (HttpOnly cookie), and bind forms (sign-in/sign-up) write identities with the ticket. The ticket key shares its source with the code HMAC
// (cfg.codeHmacKey); when unconfigured it is random per process (dies on restart, same policy as codes.js).
let ticketFallback = null;
function ticketKey(cfg) {
  if (cfg.codeHmacKey) return cfg.codeHmacKey;
  if (!ticketFallback) ticketFallback = randomBytes(32).toString('hex');
  return ticketFallback;
}
export function signTgTicket(cfg, { tgId, username = '', lang = '' }, ttlMs = 30 * 60 * 1000) {
  // loop112: clamp ttl and shape fields at mint time.
  const ttl112 = Number.isFinite(ttlMs) ? Math.min(24 * 3600 * 1000, ttlMs) : 30 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ tg: tgId112(tgId), un: str112(username, 64), lang: str112(lang, 16), exp: Date.now() + ttl112 }), 'utf8').toString('base64url');
  const sig = createHmac('sha256', ticketKey(cfg)).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
export function verifyTgTicket(cfg, ticket) {
  if (!ticket || typeof ticket !== 'string' || ticket.length > 2048) return null;
  const parts112 = ticket.split('.'); /* loop112: exactly two segments */
  if (parts112.length !== 2) return null;
  const [payload, sig] = parts112;
  const expected = createHmac('sha256', ticketKey(cfg)).update(payload).digest('base64url');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(sig || ''), 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const obj = plain112(JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')));
    const tgId = obj ? tgId112(obj.tg) : '';
    if (!tgId || !Number.isFinite(obj.exp) || Date.now() > obj.exp) return null; /* loop112 */
    return { tgId, username: str112(obj.un, 64), lang: str112(obj.lang, 16) };
  } catch { return null; }
}

// —— Framework 8787 JSON client ——
// fetch injection order (same policy as upstream/domainProbe): explicit parameter > globalThis.fetch.tgBridgeStub > real fetch.
export async function fwCall(cfg, path, { method = 'GET', body, timeoutMs = 8000, fetchImpl } = {}) {
  const f = fetchImpl || globalThis.fetch.tgBridgeStub || globalThis.fetch;
  // loop112: NaN timeout threw RangeError; path must stay a local path;
  // the reply body is read with a hard cap (sessions lists included).
  const timeout112 = Number.isFinite(timeoutMs) ? Math.min(60000, Math.max(100, Math.floor(timeoutMs))) : 8000;
  const path112 = typeof path === 'string' && path.startsWith('/') && !path.startsWith('//') ? path : '/';
  const res = await f(`${String(cfg.botworkApiUrl || '').replace(/\/+$/, '')}${path112}`, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout112),
  });
  const text = (await readBoundedText112(res, 8 * 1024 * 1024)) ?? '';
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON responses are returned as the raw text */ }
  return { status: res.status, json, text };
}

// —— Avatar policy (mirroring the framework runtime/avatars.ts policy): letter-avatar background colors are derived deterministically from the name ——
const AVATAR_COLORS = ['violet', 'teal', 'amber', 'blue', 'pink', 'red', 'gray', 'lime'];
export function avatarForName(name) {
  const s = String(name || '?');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return { kind: 'letter', value: AVATAR_COLORS[h % AVATAR_COLORS.length] };
}

// —— Approval summarization and boundary sanitization (items 51/53) ——
// summarizeInterrupt: turn an interrupt card into one plain-language sentence. approval prefers detail.summary (the plain-language summary carried by the framework approval
// request itself, source LoopApprovalRequest.summary); without it, fall back to "wants to use a tool + tool name"
// (a tool name is a registry identifier, not code/a command). login uses reason + domain; sensitive-confirm prefers the summary like approval;
// takeover gives only the guidance sentence pointing to the live-card page. Raw errors and parameter bodies never enter summaries.
export function summarizeInterrupt(dict, iv) {
  const d = (iv && iv.detail) || {};
  const summary = typeof d.summary === 'string' ? d.summary.trim() : '';
  if (iv.kind === 'approval' || iv.kind === 'sensitive-confirm') {
    if (summary) return summary.slice(0, 300);
    if (iv.kind === 'sensitive-confirm') return dict.apprSensitive;
    const tool = typeof d.tool === 'string' && /^[\w.\-: ]{1,64}$/.test(d.tool) ? d.tool : '';
    return tool ? `${dict.apprToolFallback}: ${tool}` : dict.apprToolFallback;
  }
  if (iv.kind === 'login') {
    const line = d.reason === 'captcha-wall' ? dict.apprCaptchaWall : dict.apprLoginWall;
    const domain = typeof d.domain === 'string' && /^[\w.\-]{1,128}$/.test(d.domain) ? d.domain : '';
    return domain ? `${line} (${domain})` : line;
  }
  if (iv.kind === 'takeover') return dict.apprTakeoverNote;
  return dict.apprToolFallback;
}

// sanitizeInterrupt: before delivering to the frontend/bot, strip raw parameters (args/editedArgs); all other fields pass through unchanged.
export function sanitizeInterrupt(iv) {
  if (!iv || typeof iv !== 'object') return iv;
  // loop112: args/editedArgs leaked at the top level and nested under
  // detail.meta — strip them at every depth (cycle/depth bounded).
  const strip112 = (v, depth) => {
    if (!v || typeof v !== 'object' || depth > 6) return v;
    if (Array.isArray(v)) return v.map((x) => strip112(x, depth + 1));
    const out112 = {};
    for (const [k, val] of Object.entries(v)) {
      if (k === 'args' || k === 'editedArgs') continue;
      out112[k] = strip112(val, depth + 1);
    }
    return out112;
  };
  const clean112 = strip112(iv, 0);
  return { ...clean112, detail: plain112(clean112.detail) || {} };
}

// —— Notification preferences (tg_prefs; no row = all three switches on) ——
export function getTgPrefs(db, userId) {
  const row = db.prepare('SELECT approval, done, failed, lang FROM tg_prefs WHERE user_id = ?').get(userId);
  if (!row) return { approval: true, done: true, failed: true, lang: '' };
  return { approval: !!row.approval, done: !!row.done, failed: !!row.failed, lang: row.lang || '' };
}
export function setTgPrefs(db, userId, prefs) {
  const p112 = plain112(prefs) || {}; /* loop112: null prefs threw */
  const bool112 = (v) => !!v && v !== 'false' && v !== '0';
  const cur = getTgPrefs(db, userId);
  const next = {
    approval: p112.approval !== undefined ? bool112(p112.approval) : cur.approval,
    done: p112.done !== undefined ? bool112(p112.done) : cur.done,
    failed: p112.failed !== undefined ? bool112(p112.failed) : cur.failed,
    lang: p112.lang !== undefined ? (LANGS.includes(p112.lang) ? p112.lang : '') : cur.lang,
  };
  db.prepare(`INSERT INTO tg_prefs (user_id, approval, done, failed, lang, updated_at) VALUES (?,?,?,?,?,?)
    ON CONFLICT(user_id) DO UPDATE SET approval = excluded.approval, done = excluded.done,
      failed = excluded.failed, lang = excluded.lang, updated_at = excluded.updated_at`)
    .run(userId, next.approval ? 1 : 0, next.done ? 1 : 0, next.failed ? 1 : 0, next.lang, Date.now());
  return next;
}

// —— WebApp initData verification key (2026-11-20 ruling: binding moves to app.) ——
// The live bot is @botworkai, whose token sits in the HQ tgAiBotToken slot
// (cfg.tgBots.aiToken). WebApp initData is signed with the token of the bot
// that opened the WebApp, so verification must use the AI bot's token first;
// the legacy oauth slot (cfg.oauth.telegram.botToken, the old in-app bot
// backend) is only a fallback for deployments that still run that bot.
// Tokens are read from HQ-applied config only — never hard-coded.
export const webAppBotToken = (cfg) => cfg.tgBots?.aiToken || cfg.oauth?.telegram?.botToken || '';
export const bindBotConfigured = (cfg) => Boolean(webAppBotToken(cfg));

// Row-level identity link (same conflict semantics as the app bind forms):
// '' = linked (or already linked to this same account), 'account_has_tg' =
// the account already holds a different telegram id, 'tg_bound_elsewhere' =
// the telegram id belongs to another account.
export function linkIdentityRow(db, userId, tgId, username = '') {
  // loop112: empty/object tgId inserted '' / "[object Object]" identity
  // rows; an object username threw inside the insert and was misread
  // as tg_bound_elsewhere. Strict shapes first.
  const uid = uid112(userId);
  const tg = tgId112(tgId);
  if (!uid || !tg) return 'invalid_identity';
  const name112 = str112(username, 64);
  const mine = db.prepare("SELECT provider_uid FROM identities WHERE user_id = ? AND provider = 'telegram'").get(uid);
  if (mine && String(mine.provider_uid) !== tg) return 'account_has_tg';
  if (mine) {
    if (name112) db.prepare("UPDATE identities SET username = ? WHERE user_id = ? AND provider = 'telegram'").run(name112, uid);
    return '';
  }
  try {
    db.prepare("INSERT INTO identities (user_id, provider, provider_uid, username, created_at) VALUES (?, 'telegram', ?, ?, ?)")
      .run(uid, tg, name112, Date.now());
  } catch {
    const other = db.prepare("SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_uid = ?").get(tg);
    if (!other || Number(other.user_id) !== Number(uid)) return 'tg_bound_elsewhere';
  }
  return '';
}

// —— TG identity internal face (gateway -> sites sync, 2026-11-20) ——
// The gateways learn about bindings completed inside app. (and unbinds done
// in the bots) through this face, so the sites identities table and the
// gateways' shared bindings store stay two views of one fact. Same access
// discipline as the shop internal face: loopback peer + shared-secret header
// (x-bw-internal-secret vs cfg.shopInternalSecret — the secret the gateways
// already hold for the sites client), fail-closed 404 when unconfigured.
export const TG_INTERNAL_PREFIX = '/internal/tg';

export function createTgInternal({ db, cfg } = {}) {
  const send = (res, code, obj) => {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  };
  const isLoopback = (addr) => {
    const a = String(addr || '');
    return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
  };
  const secretEq = (a, b) => {
    const ba = Buffer.from(String(a || ''), 'utf8');
    const bb = Buffer.from(String(b || ''), 'utf8');
    return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
  };
  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > 64 * 1024) return null; chunks.push(c); }
    /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }

    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/bind-identity`) {
      const body = await readBody(req);
      const uid = uid112(body?.uid); /* loop112 strict shapes */
      const externalId = tgId112(body?.externalId);
      if (!uid || !externalId) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(uid);
      if (!user || user.status === 'blocked') { send(res, 404, { ok: false, error: 'no_user' }); return true; }
      const err = linkIdentityRow(db, user.id, externalId, str112(body.username, 64));
      if (err) { send(res, 409, { ok: false, error: err }); return true; }
      // Subscription merge (2026-11-20, identity ruling): a Telegram-only entitlement held
      // under tg:<id> merges into this account's subject the moment the binding lands —
      // idempotent, and a merge hiccup must never fail the binding itself.
      try { mergeSubjects(db, cfg, tgSubject(externalId), siteSubject(user.id), { actor: 'tg-bind' }); } catch { /* binding stands */ }
      send(res, 200, { ok: true });
      return true;
    }
    // quicklogin1: Life app sign-in via Telegram confirm. The bot has
    // already resolved the binding (uid); here the ticket state machine
    // moves only — sessions are minted solely by the app redeem call.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/app-login/claim`) {
      const body = await readBody(req);
      const r = tgClaimTicket(db, { code: id112(body?.code), uid: uid112(body?.uid), tgId: tgId112(body?.tgId) }); /* loop112 */
      send(res, r.ok ? 200 : 409, r);
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/app-login/decide`) {
      const body = await readBody(req);
      /* loop152: omitted/garbage approve decided as a denial. */
      if (typeof body?.approve !== 'boolean') { send(res, 400, { ok: false, error: 'invalid_approve' }); return true; }
      const r = tgDecideTicket(db, { code: id112(body?.code), uid: uid112(body?.uid), approve: body.approve }); /* loop112 */
      send(res, r.ok ? 200 : 409, r);
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/app-login/deny-unbound`) {
      const body = await readBody(req);
      const r = tgDenyUnbound(db, { code: id112(body?.code) }); /* loop112 */
      send(res, r.ok ? 200 : 404, r);
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/unbind-identity`) {
      const body = await readBody(req);
      const uid = uid112(body?.uid); /* loop112 */
      const externalId = tgId112(body?.externalId);
      let userId = null;
      if (uid) {
        const user = db.prepare('SELECT id FROM users WHERE id = ?').get(uid);
        if (user) userId = user.id;
        // loop112: a named-but-unknown uid used to fall through to the
        // externalId lookup and unbind a DIFFERENT account. The pair
        // must match; fallback is only for uid-less calls.
        else { send(res, 200, { ok: true, wasBound: false }); return true; }
      }
      if (userId == null && externalId) {
        const link = db.prepare("SELECT user_id FROM identities WHERE provider = 'telegram' AND provider_uid = ?").get(externalId);
        if (link) userId = link.user_id;
      }
      if (userId == null) { send(res, 200, { ok: true, wasBound: false }); return true; }
      // Only delete when the row matches the caller's pair (a stale unbind
      // for tg A must not wipe a fresh rebind to tg B on the same account).
      if (externalId) {
        const row = db.prepare("SELECT provider_uid FROM identities WHERE user_id = ? AND provider = 'telegram'").get(userId);
        if (row && String(row.provider_uid) !== externalId) { send(res, 200, { ok: true, wasBound: false }); return true; }
      }
      const was = unbindTelegram(db, userId);
      send(res, 200, { ok: true, wasBound: was });
      return true;
    }
    // Secretary profile ensure (secretary productization, 2026-11-20): the TG gateway
    // never writes framework profiles directly — this face creates the per-user
    // secretary bot on the framework (hosted ticket, same discipline as hosted.js
    // ensureBot) and records the mapping under localBotId 'secretary', so gateway
    // biz runs always carry the user's own secretary profile, never the daily one.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/biz-bot`) {
      const body = await readBody(req);
      const uid = uid112(body?.uid); /* loop112 */
      if (!uid) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(uid);
      if (!user || user.status === 'blocked') { send(res, 404, { ok: false, error: 'no_user' }); return true; }
      const name = cleanDisplayName(body.name, 80) || 'Bot Work'; /* loopcont14 */
      const persona = typeof body.persona === 'string' ? truncateChars(body.persona, 20000) : '';
      const base = String(cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
      const fwCall = async (path2, { method = 'GET', botId, payload } = {}) => {
        const ticket = signHostedTicket(cfg, { uid: user.id, botId });
        if (!ticket) return { status: 0, json: null };
        try {
          const r = await fetch(`${base}${path2}`, {
            method,
            headers: { 'x-bw-hosted-ticket': ticket, ...(payload !== undefined ? { 'content-type': 'application/json' } : {}) },
            body: payload !== undefined ? JSON.stringify(payload) : undefined,
            signal: AbortSignal.timeout(15000),
          });
          const text112 = await readBoundedText112(r, 1024 * 1024); /* loop112 */
          let json = null;
          try { json = text112 ? JSON.parse(text112) : null; } catch { json = null; }
          return { status: r.status, json };
        } catch { return { status: 0, json: null }; }
      };
      // Secretary profiles must never feed long-term memory extraction
      // (framework 1.6.3 per-bot governance leaf memory.extractFacts=false).
      // The hosted ticket cannot write profile partitions — the framework's
      // faces grading denies profile subpath writes to hosted actors by
      // design — so this one hop goes through the framework's local trusted
      // face (no ticket; framework and this service are co-hosted and
      // botworkApiUrl is loopback). The payload is a hard-coded constant:
      // no request input flows into it, and the profile store merges
      // leaf-level, so name/persona and every other partition stay exactly
      // as they were. Failure answers 502 below, which keeps the gateway's
      // botSyncPending set so the setting is retried on the next save/run
      // instead of silently leaving extraction on.
      const fwProfileExtractOff = async (botId) => {
        try {
          const r = await fetch(`${base}/api/bots/${encodeURIComponent(botId)}/profile`, {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ memory: { extractFacts: false } }),
            signal: AbortSignal.timeout(15000),
          });
          try { await r.body?.cancel(); } catch { /* loop112: drain nothing */ }
          return r.status >= 200 && r.status < 300;
        } catch { return false; }
      };
      const mapping = db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
        .get(user.id, 'secretary');
      if (mapping) {
        const fwBotId = String(mapping.fw_bot_id);
        const up = await fwCall(`/api/bots/${encodeURIComponent(fwBotId)}`, { method: 'PUT', botId: fwBotId, payload: { name, persona } });
        if (up.status === 404 && up.json?.error !== 'bot-not-found') {
          // NOT a vanished profile: the framework's hosted face grading
          // (hostedFaceAccessAllowed) does not whitelist PUT /api/bots/:id
          // for hosted tickets at all and answers every such call with a
          // disguised 404 {error:'not-found'} — indistinguishable from a
          // dead face, but the bot is alive (a GET with the same ticket
          // reads it fine). Deleting the mapping and recreating here would
          // mint a brand-new bot on EVERY name/persona edit: the gateway's
          // session domain follows the bot id, so each edit would orphan
          // the previous bot and strand its sessions. Answer honestly
          // instead — 502 keeps the mapping and the existing bot untouched
          // and leaves the gateway's botSyncPending set for a later retry;
          // this branch starts succeeding unchanged the moment the
          // framework grading admits PUT for the ticket's own bot.
          send(res, 502, { ok: false, error: 'runtime_offline' });
          return true;
        }
        if (up.status === 404) {
          // Profile vanished framework-side (bot-not-found): fall through to recreation below.
          db.prepare('DELETE FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?').run(user.id, 'secretary');
        } else if (up.status >= 200 && up.status < 300) {
          if (!(await fwProfileExtractOff(fwBotId))) { send(res, 502, { ok: false, error: 'runtime_offline' }); return true; }
          send(res, 200, { ok: true, fwBotId, created: false });
          return true;
        } else {
          send(res, 502, { ok: false, error: 'runtime_offline' });
          return true;
        }
      }
      const created = await fwCall('/api/bots', { method: 'POST', payload: { name, ...(persona ? { persona } : {}) } });
      const fwBotId = id112(created.json?.bot?.botId); /* loop112 */
      if (created.status !== 201 || !fwBotId) { send(res, 502, { ok: false, error: 'runtime_offline' }); return true; }
      db.prepare('INSERT OR IGNORE INTO hosted_bots (user_id, local_bot_id, fw_bot_id, created_at) VALUES (?,?,?,?)')
        .run(user.id, 'secretary', fwBotId, Date.now());
      const settled = db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
        .get(user.id, 'secretary');
      const finalId = settled ? String(settled.fw_bot_id) : fwBotId;
      if (!(await fwProfileExtractOff(finalId))) { send(res, 502, { ok: false, error: 'runtime_offline' }); return true; }
      send(res, 200, { ok: true, fwBotId: finalId, created: true });
      return true;
    }
    // Binding adoption (TG tenant batch 3, 2026-11-20): a TG-only user
    // who binds this account keeps their tenant bot — ownership moves,
    // the bot does not. Memory, workspace and skills are keyed by the
    // framework bot id, so registering the bot under the 'tg-default'
    // slot preserves everything with zero migration. If the user also
    // built a secretary bot on the TG side, it takes the 'secretary'
    // slot when free; when the slot is taken the site's secretary wins
    // and the reply names it (slots.secretaryBotId) so the gateway can
    // repoint its config. The identities row must match (uid, tgId)
    // exactly — verified on this side as well, not just by the caller.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/adopt-tenant`) {
      const body = await readBody(req);
      // loop112: object/array bot ids poisoned the first-wins slots
      // with "[object Object]" forever. Strict shapes or missing.
      const uid = uid112(body?.uid);
      const tgId = tgId112(body?.tgId);
      const fwBotId = body?.fwBotId != null && body.fwBotId !== '' ? id112(body.fwBotId) : '';
      const secReq = body?.secretaryBotId != null && body.secretaryBotId !== '' ? id112(body.secretaryBotId) : '';
      if ((body?.fwBotId != null && body.fwBotId !== '' && !fwBotId)
        || (body?.secretaryBotId != null && body.secretaryBotId !== '' && !secReq)) {
        send(res, 400, { ok: false, error: 'missing' }); return true;
      }
      // fwBotId is optional: a secretary-only TG user (never chatted,
      // no tenant bot) adopts with just a secretary bot — at least one
      // of the two bots must be present.
      if (!uid || !tgId || (!fwBotId && !secReq)) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(uid);
      if (!user || user.status === 'blocked') { send(res, 404, { ok: false, error: 'no_user' }); return true; }
      const link = db.prepare("SELECT provider_uid FROM identities WHERE user_id = ? AND provider = 'telegram'").get(user.id);
      if (!link || String(link.provider_uid) !== tgId) { send(res, 409, { ok: false, error: 'identity_mismatch' }); return true; }
      const slotGet = (slot) => db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?').get(user.id, slot);
      const slotPut = (slot, botId) => db.prepare('INSERT OR IGNORE INTO hosted_bots (user_id, local_bot_id, fw_bot_id, created_at) VALUES (?,?,?,?)')
        .run(user.id, slot, botId, Date.now());
      // tg-default slot: the first adopted bot wins and stays (INSERT
      // OR IGNORE). A different tenant bot arriving later (a second TG
      // account bound to the same site account) is reported as
      // 'occupied', never swapped in silently.
      let tgDefault = 'skipped';
      if (fwBotId) {
        const beforeDefault = slotGet('tg-default');
        slotPut('tg-default', fwBotId);
        tgDefault = !beforeDefault ? 'registered'
          : (String(beforeDefault.fw_bot_id) === fwBotId ? 'exists' : 'occupied');
      }
      // Secretary slot: register the TG secretary bot when free; on
      // conflict the site's secretary stays and is named in the reply.
      let secretary = 'skipped';
      if (secReq) {
        const beforeSec = slotGet('secretary');
        if (!beforeSec) { slotPut('secretary', secReq); secretary = 'registered'; }
        else secretary = String(beforeSec.fw_bot_id) === secReq ? 'exists' : 'conflict';
      }
      const secRow = slotGet('secretary');
      const secretaryBotId = secRow ? String(secRow.fw_bot_id) : null;
      // Bot-book push (awaited): the gateway's default-profile
      // resolution reads its account_bots, and it serves the user's
      // next message as this account the moment adoption returns — so
      // the book must have landed by then. A failed push does not fail
      // the adoption (the book heals on the next /bots pull).
      const rows = db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? ORDER BY created_at ASC, local_bot_id ASC').all(user.id);
      const bots = [];
      for (const row of rows) {
        const bot = await readFwBot(cfg, user.id, String(row.fw_bot_id));
        if (bot) bots.push({ fwBotId: String(bot.botId || row.fw_bot_id), name: bot.name || '', model: bot.model || '' });
      }
      let bookPushed = false;
      if (bots.length) { try { bookPushed = await pushBotBook(cfg, user.id, bots); } catch { bookPushed = false; } }
      send(res, 200, { ok: true, slots: { tgDefault, secretary, secretaryBotId }, bookPushed });
      return true;
    }
    // Timed download link minting (2026-11-20): the AI gateway registers
    // files Telegram would not take under the recipient's delivery key
    // (a site uid, or tg-<TG id> for unbound tenant users) and asks this
    // face for a bearer download URL to put in the delivery note. The
    // caller is the gateway itself (loopback + shared secret, same gate
    // as every face here) and it only ever mints for keys it just wrote
    // registry rows under; fetch-time ownership is enforced again by
    // the gateway's own registry check when /d/ redeems the token.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/download-link`) {
      const body = await readBody(req);
      // loop112: uid is a site uid or tg-<id> key; path is a string.
      const uidRaw112 = typeof body?.uid === 'string' ? body.uid : uid112(body?.uid);
      const uid = (/^[1-9]\d{0,18}$/.test(uidRaw112) || /^tg-\d{1,20}$/.test(uidRaw112)) ? uidRaw112 : '';
      const filePath = typeof body?.path === 'string' && body.path.length <= 1024 ? body.path : '';
      if (!uid || !filePath) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      // Workspace reissue (2026-12-13): the framework's file_download_link
      // tool asks here when a user says the in-app download failed and
      // wants a direct link. fwBotId names the run's own framework bot;
      // the hosted_bots book must show that bot belongs to uid (owner-
      // only minting — another account's bot 404s), and the file must
      // actually exist in that bot's workspace (checked with the owner's
      // hosted ticket; the framework's workspace guard owns traversal
      // safety) so the bot never hands out a dead link.
      const fwBotId = body?.fwBotId != null && body.fwBotId !== '' ? id112(body.fwBotId) : ''; /* loop112 */
      if (body?.fwBotId != null && body.fwBotId !== '' && !fwBotId) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      if (fwBotId) {
        const slot = db.prepare('SELECT local_bot_id FROM hosted_bots WHERE user_id = ? AND fw_bot_id = ?')
          .get(Number(uid), fwBotId);
        if (!slot) { send(res, 404, { ok: false, error: 'bot_not_found' }); return true; }
        const ticket = signHostedTicket(cfg, { uid: Number(uid), botId: fwBotId });
        if (!ticket) { send(res, 503, { ok: false, error: 'hosted_not_configured' }); return true; }
        const base = String(cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, '');
        let meta;
        try {
          meta = await fetch(`${base}/api/workspace/file?path=${encodeURIComponent(filePath)}`, {
            headers: { 'x-bw-hosted-ticket': ticket },
            signal: AbortSignal.timeout(15000),
          });
        } catch { send(res, 502, { ok: false, error: 'runtime_offline' }); return true; }
        try { await meta.body?.cancel(); } catch { /* loop112 */ }
        if (meta.status !== 200) { send(res, 404, { ok: false, error: 'file_not_found' }); return true; }
        const signedWs = signDownloadToken(cfg, {
          kind: 'ws', uid, path: filePath, bot: slot.local_bot_id, hours: body?.hours,
        });
        if (!signedWs) { send(res, 503, { ok: false, error: 'links_not_configured' }); return true; }
        recordDownloadLink(db, {
          jti: signedWs.jti, uid, kind: 'ws', bot: slot.local_bot_id, path: filePath,
          expiresAt: signedWs.expiresAt, source: 'bot-tool',
        });
        send(res, 200, { ok: true, url: downloadLinkUrl(cfg, signedWs.token), expiresAt: signedWs.expiresAt, jti: signedWs.jti });
        return true;
      }
      const signed = signDownloadToken(cfg, { kind: 'dl', uid, path: filePath, hours: body?.hours });
      if (!signed) { send(res, 503, { ok: false, error: 'links_not_configured' }); return true; }
      recordDownloadLink(db, {
        jti: signed.jti, uid, kind: 'dl', path: filePath,
        expiresAt: signed.expiresAt, source: 'tg-delivery',
      });
      send(res, 200, { ok: true, url: downloadLinkUrl(cfg, signed.token), expiresAt: signed.expiresAt, jti: signed.jti });
      return true;
    }
    // Owner-scoped revoke for the bot tool (same gate as minting above):
    // a jti belonging to another uid 404s, existence never confirmed.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/download-link/revoke`) {
      const body = await readBody(req);
      const uidRaw112 = typeof body?.uid === 'string' ? body.uid : uid112(body?.uid); /* loop112 */
      const uid = (/^[1-9]\d{0,18}$/.test(uidRaw112) || /^tg-\d{1,20}$/.test(uidRaw112)) ? uidRaw112 : '';
      const jti = id112(body?.jti);
      if (!uid || !jti) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      if (!revokeDownloadLink(db, { uid, jti })) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      send(res, 200, { ok: true, revoked: true });
      return true;
    }
    // Web component link minting (plugin market batch 1, design section 4.4):
    // the AI gateway asks this face for an approval-card page URL when a
    // pending approval needs the web component. The display data (tool,
    // summary, effect) is stored server-side in component_links — the token
    // carries only the row id (jti) — and the row is the link's single-use
    // lifecycle record. Same gate as every face here (loopback + shared
    // secret); unconfigured secret fails closed with 503.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/component-link`) {
      const body = await readBody(req);
      /* loopnight29: bounded id shapes for the stored row.
         loop112: strict types too — objects stored "[object Object]". */
      const uid = uid112(body?.uid) || (typeof body?.uid === 'string' && /^tg-\d{1,20}$/.test(body.uid) ? body.uid : '');
      const interruptId = id112(body?.interruptId);
      const sessionId = id112(body?.sessionId);
      if (!uid || !interruptId || !sessionId) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      const jti = randomUUID();
      const ttlMs = clampComponentTtlMs(body?.ttlMinutes != null ? Number(body.ttlMinutes) * 60000 : undefined);
      const signed = signComponentToken(cfg, { jti, ttlMs, deadlineMs: body?.deadlineMs });
      if (!signed) { send(res, 503, { ok: false, error: 'links_not_configured' }); return true; }
      const lang = body?.lang != null && LANGS.includes(String(body.lang)) ? String(body.lang) : 'en';
      db.prepare(`INSERT INTO component_links (jti, kind, uid, interrupt_id, session_id, chat_id, tool, summary, effect, tier, lang, expires_at, used_at, created_at)
        VALUES (?, 'ap', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`)
        .run(jti, uid, interruptId, sessionId,
          chatId112(body?.chatId), /* loop112 */
          body?.tool != null ? String(body.tool).slice(0, 200) : '',
          body?.summary != null ? String(body.summary).slice(0, 4000) : '',
          body?.effect != null ? String(body.effect).slice(0, 1000) : '',
          body?.tier != null ? String(body.tier).slice(0, 40) : '',
          lang, signed.expiresAt, Date.now());
      send(res, 200, { ok: true, url: componentLinkUrl(cfg, signed.token), expiresAt: signed.expiresAt });
      return true;
    }
    // Plugin-buy component link minting (in-chat paid component, 2026-11-21,
    // design section 3): the gateway asks for a buy-page URL after an
    // approved paid install comes back purchase-required. The price is
    // NEVER taken from the caller — the row is picked exactly the way
    // createPluginOrder picks it (latest published version per cmpSemver,
    // created_at tiebreak) and name/priceCents in the reply are that row's
    // own values, so the gateway's button message cannot drift from what
    // the page will charge. Free plugins get no buy link (422 not_paid);
    // unknown/unpublished ids 404. Unlike 'ap' rows, a 'pb' row is NOT
    // single-use: used_at stays NULL and the lifecycle is expires_at only
    // (the purchase flow is multi-step: login -> order -> pay -> use).
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/plugin-buy-link`) {
      const body = await readBody(req);
      const uid = uid112(body?.uid) || (typeof body?.uid === 'string' && /^tg-\d{1,20}$/.test(body.uid) ? body.uid : ''); /* loop112 */
      const pluginId = id112(body?.pluginId);
      if (!uid || !pluginId) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      const row = db.prepare(`SELECT * FROM market_plugins WHERE id = ? AND review_status = 'published'`).all(pluginId)
        .sort((a, b) => cmpSemver(b.version, a.version) || (Number(b.created_at) || 0) - (Number(a.created_at) || 0))[0];
      if (!row) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      const priceCents = Number(row.price_cents) || 0;
      if (priceCents <= 0) { send(res, 422, { ok: false, error: 'not_paid' }); return true; }
      const jti = randomUUID();
      const ttlMs = clampComponentTtlMs(body?.ttlMinutes != null ? Number(body.ttlMinutes) * 60000 : undefined);
      const signed = signComponentToken(cfg, { jti, ttlMs, kind: COMPONENT_KIND_PLUGIN_BUY });
      if (!signed) { send(res, 503, { ok: false, error: 'links_not_configured' }); return true; }
      const lang = body?.lang != null && LANGS.includes(String(body.lang)) ? String(body.lang) : 'en';
      db.prepare(`INSERT INTO component_links (jti, kind, uid, interrupt_id, session_id, chat_id, tool, summary, effect, tier, lang, expires_at, used_at, created_at, plugin_id)
        VALUES (?, 'pb', ?, '', ?, ?, '', '', '', '', ?, ?, NULL, ?, ?)`)
        .run(jti, uid,
          id112(body?.sessionId), /* loop112 */
          chatId112(body?.chatId),
          lang, signed.expiresAt, Date.now(), row.id);
      send(res, 200, { ok: true, url: componentLinkUrl(cfg, signed.token), expiresAt: signed.expiresAt, name: row.name, priceCents });
      return true;
    }
    // Plugin-market component link minting (T-176 batch 3): the AI
    // gateway's /plugins command asks for a market-page URL. Unlike
    // the buy face there is NO plugin bound — the page renders the
    // whole catalog for the viewer's own signed-in session; the
    // row's uid is provenance only and the page never trusts it as
    // identity. Like 'pb' rows, a 'pm' row is not single-use.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/plugin-market-link`) {
      const body = await readBody(req);
      const uid = uid112(body?.uid) || (typeof body?.uid === 'string' && /^tg-\d{1,20}$/.test(body.uid) ? body.uid : ''); /* loop112 */
      if (!uid) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      const jti = randomUUID();
      const ttlMs = clampComponentTtlMs(body?.ttlMinutes != null ? Number(body.ttlMinutes) * 60000 : undefined);
      const signed = signComponentToken(cfg, { jti, ttlMs, kind: COMPONENT_KIND_PLUGIN_MARKET });
      if (!signed) { send(res, 503, { ok: false, error: 'links_not_configured' }); return true; }
      const lang = body?.lang != null && LANGS.includes(String(body.lang)) ? String(body.lang) : 'en';
      db.prepare(`INSERT INTO component_links (jti, kind, uid, interrupt_id, session_id, chat_id, tool, summary, effect, tier, lang, expires_at, used_at, created_at, plugin_id)
        VALUES (?, 'pm', ?, '', ?, ?, '', '', '', '', ?, ?, NULL, ?, '')`)
        .run(jti, uid,
          id112(body?.sessionId), /* loop112 */
          chatId112(body?.chatId),
          lang, signed.expiresAt, Date.now());
      send(res, 200, { ok: true, url: componentLinkUrl(cfg, signed.token), expiresAt: signed.expiresAt });
      return true;
    }
    // Phase 6 Telegram governance (gateway-only, loopback+secret above):
    // group/channel registration (gateway verified admin rights via the
    // Bot API first), per-group policy + usage attribution, and the
    // approved channel-post queue the gateway drains.
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/group-register`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'missing' }); return true; } /* loop112 */
      const user = db.prepare('SELECT id, status FROM users WHERE id = ?').get(uid112(body.uid) || -1);
      if (!user || user.status === 'blocked') { send(res, 404, { ok: false, error: 'no_user' }); return true; }
      const chat = registerTgChat(db, { chatId: chatId112(body.chatId), ownerUserId: user.id, kind: body.kind, title: body.title });
      if (!chat) { send(res, 400, { ok: false, error: 'invalid_chat' }); return true; }
      if (chat.conflict) { send(res, 409, { ok: false, error: 'chat_owned_elsewhere' }); return true; }
      send(res, 200, { ok: true, chat });
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/group-policy`) {
      const body = await readBody(req);
      // loop112: subject is a bounded token, never a coerced array/object.
      const actorSubject112 = typeof body?.actorSubject === 'string' && /^[A-Za-z0-9:_-]{1,64}$/.test(body.actorSubject) ? body.actorSubject : '';
      const policy = tgGroupPolicy(db, { chatId: chatId112(body?.chatId), actorTgId: tgId112(body?.actorTgId), actorSubject: actorSubject112 });
      send(res, 200, { ok: true, policy });
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/group-use`) {
      const body = await readBody(req);
      // loop112: usage rows were unbounded/object-coerced.
      const chatIdUse112 = chatId112(body?.chatId);
      const billingSubject112 = typeof body?.billingSubject === 'string' && /^[A-Za-z0-9:_-]{1,64}$/.test(body.billingSubject) ? body.billingSubject : '';
      if (!chatIdUse112) { send(res, 400, { ok: false, error: 'missing' }); return true; }
      recordTgGroupUse(db, { chatId: chatIdUse112, actorTgId: tgId112(body?.actorTgId), billingSubject: billingSubject112 });
      send(res, 200, { ok: true });
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/channel-posts/due`) {
      const body = await readBody(req);
      send(res, 200, { ok: true, posts: claimDueChannelPosts(db, Number(body?.limit) || 10) });
      return true;
    }
    if (req.method === 'POST' && path === `${TG_INTERNAL_PREFIX}/channel-posts/report`) {
      const body = await readBody(req);
      send(res, 200, { ok: true, ...reportChannelPost(db, id112(body?.id, 64), body?.ok === true, str112(body?.error, 300)) }); /* loop112 */
      return true;
    }
    send(res, 404, { ok: false, error: 'not_found' });
    return true;
  }
  return handle;
}

// Unbind (shared by P5 and the bot's /unbind): delete the telegram row in identities + invalidate TG-side bridge sessions.
export function unbindTelegram(db, userId) {
  const info = db.prepare("DELETE FROM identities WHERE user_id = ? AND provider = 'telegram'").run(userId);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND device = ?').run(userId, TG_DEVICE);
  return Number(info.changes) > 0;
}

// —— Bot API client ——
// fetch injection: explicit parameter > globalThis.fetch.tgBotStub > real fetch (kept separate from tgBridgeStub; they never interfere).
export async function tgApi(cfg, method, payload, fetchImpl) {
  const token = cfg.oauth?.telegram?.botToken || '';
  if (!token) return { ok: false, error: 'bot_not_configured' };
  // loop112: method is a Bot API name, never a path fragment.
  if (typeof method !== 'string' || !/^[A-Za-z]{1,64}$/.test(method)) return { ok: false, error: 'bad_method' };
  const f = fetchImpl || globalThis.fetch.tgBotStub || globalThis.fetch;
  try {
    const res = await f(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(plain112(payload) || {}),
      signal: AbortSignal.timeout(10000),
    });
    const text112 = await readBoundedText112(res, 1024 * 1024); /* loop112 */
    let json = null;
    try { json = text112 ? JSON.parse(text112) : null; } catch { json = null; }
    return { ok: Boolean(json?.ok), result: json?.result, description: str112(json?.description, 300), status: res.status };
  } catch {
    // loop112: undici error messages embed the request URL — bot token
    // included. Never echo them to callers/logs.
    return { ok: false, error: 'network_error' };
  }
}

export const botConfigured = (cfg) => Boolean(cfg.oauth?.telegram?.botToken);
export const appBaseUrl = (cfg) => `https://app.${String(cfg.rootDomain || 'botswork.me').toLowerCase()}`;

// —— Notification poller (design section 3.3 v1) ——
// Cadence: one round every 5 seconds; users with no binding do not poll the framework.
// Scope (2026-11-20 narrowed): run terminal states only. Pending-approval
// pushes were REMOVED — the TG gateway is the single approval face (its
// cards decide in-chat), while this poller's approval branch duplicated
// every gateway card with an app-only "Open" button (users were pushed
// into the Mini App for a second confirmation) and broadcast the GLOBAL
// pending list to every bound user with no owner scoping. Historical
// tg_notified int:* rows stay as an audit trail; nothing writes them now.
// Run terminal states use in-process state transitions (the first round
// only establishes the baseline). Delivery is OWNER-ONLY (2026-11-21
// fix): a finished session notifies solely the user the hosted face
// booked it under in hosted_sessions — never a broadcast to every
// bound user — and only when it carries a real summary; sentinel or
// empty summaries are not sent at all. The owner receives the message
// per their own preferences and language (tg_prefs.lang, default en).
export function createTgNotifier({ db, cfg, fetchImpl, botFetch } = {}) {
  const seenSessions = new Map();
  const retry112 = new Map(); // loop112: sessionId -> {attempts, nextAt}
  let primed = false;
  let ticking = false; // loopnight6: overlapping ticks could double-notify (check-then-send race)
  let timer = null;

  const boundUsers = () => db.prepare(
    `SELECT i.user_id AS userId, i.provider_uid AS tgId FROM identities i
     JOIN users u ON u.id = i.user_id
     WHERE i.provider = 'telegram' AND u.status != 'blocked'`).all();

  // Session ownership (2026-11-21 fix): the hosted face books every
  // framework session the site creates in hosted_sessions with its
  // owning user — that book is the ONLY ownership evidence this
  // poller trusts. A finished session with no book row has no
  // attributable owner on this side (TG gateway sessions are created
  // gateway-side and never booked here) and is never notified:
  // fail-closed, no broadcast — and TG-origin runs, whose final
  // answer the gateway already delivered in-chat, never produce a
  // duplicate completion card on this face.
  const sessionOwner = (fwSessionId) => {
    const row = db.prepare('SELECT user_id FROM hosted_sessions WHERE fw_session_id = ?').get(fwSessionId);
    return row ? row.user_id : null;
  };
  const boundTgId = (userId) => {
    const row = db.prepare(
      `SELECT i.provider_uid AS tgId FROM identities i
       JOIN users u ON u.id = i.user_id
       WHERE i.user_id = ? AND i.provider = 'telegram' AND u.status != 'blocked'`).get(userId);
    return row ? row.tgId : null;
  };

  async function notifyOwner(userId, kind, key, buildText, startapp) {
    const tgId = boundTgId(userId);
    if (!tgId) return 0;
    const prefs = getTgPrefs(db, userId);
    if (!prefs[kind]) return 0;
    if (key) {
      const seen = db.prepare('SELECT 1 AS x FROM tg_notified WHERE user_id = ? AND key = ?').get(userId, key);
      if (seen) return 0;
    }
    // loop112: returns 1 sent / 0 definitive skip / -1 send failed
    // (caller may retry; the dedup row is only written on success).
    const lang = prefs.lang && LANGS.includes(prefs.lang) ? prefs.lang : 'en';
    const dict = pick('miniapp', lang);
    const text = buildText(dict);
    const markup = startapp
      ? { inline_keyboard: [[{ text: dict.bot.notifOpen, web_app: { url: `${appBaseUrl(cfg)}/?startapp=${encodeURIComponent(startapp)}` } }]] }
      : undefined;
    const r = await tgApi(cfg, 'sendMessage', { chat_id: tgId, text, ...(markup ? { reply_markup: markup } : {}) }, botFetch);
    if (!r.ok) return -1; /* loop112 */
    if (key) db.prepare('INSERT OR IGNORE INTO tg_notified (user_id, key, created_at) VALUES (?,?,?)').run(userId, key, Date.now());
    return 1;
  }

  async function tick() {
    if (ticking) return { skipped: 'in_flight', sent: 0 };
    ticking = true;
    try { return await tickInner(); } finally { ticking = false; }
  }
  /* loopcont37: reminder due-queue drain. Runs even when the TG bot
     is unconfigured / nobody is bound: station notifications are the
     always-on face; TG is an extra push for bound users. The queue
     lives framework-side; ack only after station write succeeds. */
  async function drainPersonal37() {
    let items = [];
    try {
      const r = await fwCall(cfg, '/api/personal/internal/due', { fetchImpl });
      if (r.status === 200 && Array.isArray(r.json?.notifications)) items = r.json.notifications;
    } catch { return 0; }
    if (!items.length) return 0;
    const acked = [];
    let sent = 0;
    for (const it of items.slice(0, 50)) {
      if (!plain112(it)) continue; /* loop112 */
      const m = /^bw:([1-9]\d*)$/.exec(typeof it.userKey === 'string' ? it.userKey : '');
      const itemId112 = (typeof it.id === 'string' && it.id) || Number.isSafeInteger(it.id) ? it.id : null;
      if (!m) { if (itemId112 != null) acked.push(itemId112); continue; } // unattributable: drop, never broadcast
      const userId = Number(m[1]);
      try {
        stationNotify37(db, userId, 'reminder', str112(it.title, 500), str112(it.body, 2000), str112(it.refId, 128));
      } catch { continue; } // leave queued, retry next tick
      if (itemId112 != null) acked.push(itemId112);
      // loop112: id-less items shared the dedup key reminder:undefined
      // and suppressed each other; fall back to ref/title identity.
      const dedup112 = itemId112 != null ? `reminder:${itemId112}`
        : `reminder:ref:${str112(it.refId, 128) || str112(it.title, 120)}`;
      const sentOne112 = await notifyOwner(userId, 'done', dedup112,
        () => `${str112(it.title, 500)}${it.body ? `\n${str112(it.body, 2000)}` : ''}`.slice(0, 500), null)
        .catch(() => 0);
      if (sentOne112 > 0) sent += sentOne112;
    }
    if (acked.length) {
      try { await fwCall(cfg, '/api/personal/internal/due/ack', { method: 'POST', body: { ids: acked }, fetchImpl }); }
      catch { /* redelivery deduped by tg_notified key + station ref */ }
    }
    return sent;
  }

  async function tickInner() {
    let sent = 0;
    try { sent += await drainPersonal37(); } catch { /* personal drain never blocks run notices */ }
    if (!botConfigured(cfg)) return { skipped: 'bot_not_configured', sent };
    if (!boundUsers().length) return { skipped: 'no_bound_users', sent };
    // Run terminal states (in-process transition detection). Approval
    // notifications intentionally absent — see the scope note above.
    let sessions = null;
    try {
      const r = await fwCall(cfg, '/api/sessions', { fetchImpl });
      if (r.status === 200 && Array.isArray(r.json?.sessions)) sessions = r.json.sessions;
    } catch { sessions = null; }
    if (sessions) {
      for (const s of sessions) {
        // loop112: one malformed entry threw the whole tick and left
        // primed=false forever (every later finish became baseline).
        if (!plain112(s) || (typeof s.id !== 'string' && !Number.isSafeInteger(s.id)) || s.id === '') continue;
        const prev = seenSessions.get(s.id);
        if (!primed || prev === undefined || prev === 'finished' || s.status !== 'finished') {
          seenSessions.set(s.id, s.status);
          continue;
        }
        // loop112: a transient TG failure used to consume the
        // transition (prev became finished) and the done notice was
        // lost forever. Hold the transition and retry with backoff;
        // dedup keys make station/TG replays idempotent.
        const retryState112 = retry112.get(s.id);
        if (retryState112 && Date.now() < retryState112.nextAt) continue;
        const failed = s.runStatus === 'failed';
        const kind = failed ? 'failed' : 'done';
        // No real summary, no notification (2026-11-21 fix, spec
        // section 4.3): the framework's hard-coded sentinel ("Task
        // completed", agent-loop) and empty summaries carry zero
        // information and name nothing openable — the old fallback
        // that localized the sentinel into a generic task label was
        // pure noise next to the gateway's in-chat final answer.
        const summary = typeof s.summary === 'string' ? s.summary.trim() : '';
        if (!summary || summary === 'Task completed') { seenSessions.set(s.id, s.status); continue; }
        // Owner-only delivery: unbooked sessions (TG-origin or
        // foreign) resolve to no owner and are skipped fail-closed.
        const ownerId = sessionOwner(s.id);
        if (ownerId == null) { seenSessions.set(s.id, s.status); continue; }
        // Dedup per terminal run: session id + the terminal state's
        // updatedAt, so a later run of the same session notifies
        // again while this finish can never be sent twice.
        const key = `${kind}:${s.id}:${Number(s.updatedAt) || 0}`;
        /* loopcont37 long-task completion: station face first (works
           unbound), honoring the user's notify toggle + quiet hours
           from the framework personal prefs; TG push stays as before. */
        try {
          const pr = await fwCall(cfg, `/api/personal/internal/prefs?uid=${encodeURIComponent(ownerId)}`, { fetchImpl });
          const prefs37 = pr.status === 200 ? pr.json?.prefs : null;
          const quiet37 = prefs37 && prefs37.quietStart && prefs37.quietEnd && (() => {
            const off = Number(prefs37.tzOffsetMin) || 0;
            const d = new Date(Date.now() + off * 60000);
            const cur = String(d.getUTCHours()).padStart(2, '0') + ':' + String(d.getUTCMinutes()).padStart(2, '0');
            return prefs37.quietStart <= prefs37.quietEnd
              ? (cur >= prefs37.quietStart && cur < prefs37.quietEnd)
              : (cur >= prefs37.quietStart || cur < prefs37.quietEnd);
          })();
          if (!prefs37 || (prefs37.notifyEnabled !== false && !quiet37)) {
            const seen37 = db.prepare('SELECT 1 AS x FROM tg_notified WHERE user_id = ? AND key = ?').get(ownerId, 'station:' + key);
            if (!seen37) {
              const prefsLang37 = getTgPrefs(db, ownerId).lang;
              const dict37 = pick('miniapp', prefsLang37 && LANGS.includes(prefsLang37) ? prefsLang37 : 'en'); /* i18n50c: station notice was hardcoded English; use the same tg_prefs language as the TG push */
              stationNotify37(db, ownerId, kind === 'failed' ? 'task_failed' : 'task_done',
                (failed ? dict37.bot.notifFailed : dict37.bot.notifDone).replace('{summary}', () => summary.slice(0, 160)),
                '', String(s.id));
              db.prepare('INSERT OR IGNORE INTO tg_notified (user_id, key, created_at) VALUES (?,?,?)')
                .run(ownerId, 'station:' + key, Date.now());
            }
          }
        } catch { /* station face is best-effort beside TG push */ }
        const outcome112 = await notifyOwner(ownerId, kind, key,
          (dict) => (failed ? dict.bot.notifFailed : dict.bot.notifDone)
            .replace('{summary}', () => summary.slice(0, 300)),
          `session_${s.id}`).catch(() => -1);
        if (outcome112 > 0) sent += outcome112;
        if (outcome112 < 0) {
          const attempts112 = (retry112.get(s.id)?.attempts || 0) + 1;
          if (attempts112 >= 8) { retry112.delete(s.id); seenSessions.set(s.id, s.status); }
          else retry112.set(s.id, { attempts: attempts112, nextAt: Date.now() + Math.min(60000, 5000 * 2 ** attempts112) });
          continue; // transition held for retry (seen stays pre-finish)
        }
        retry112.delete(s.id);
        seenSessions.set(s.id, s.status);
      }
      // Clear baselines for sessions that no longer exist, so the Map cannot grow forever
      const alive = new Set(sessions.filter((x) => plain112(x)).map(s => s.id));
      for (const id of [...seenSessions.keys()]) if (!alive.has(id)) seenSessions.delete(id);
      for (const id of [...retry112.keys()]) if (!alive.has(id)) retry112.delete(id); /* loop112 */
    }
    primed = true;
    return { sent };
  }

  return {
    tick,
    start(intervalMs = 5000) {
      if (timer) return;
      timer = setInterval(() => { tick().catch(() => {}); }, intervalMs);
      timer.unref?.();
    },
    stop() { if (timer) { clearInterval(timer); timer = null; } },
  };
}

// —— viewer WS upgrade proxy (P4 live-card frame stream) ——
// The framework's /api/viewer/ws lives on 8787 and the Mini App can only reach it via the bridge. The bridge first verifies the cookie by the site's
// single session discipline (no session = 401), then verifies Origin same-origin (T-74 CSWSH defense, same policy as group chat /ws:
// after the session and before forwarding, the Origin host must match the request Host; missing means reject), and finally forwards the upgrade request
// verbatim to local 8787 and passes bytes both ways.
// Returning true = this function has taken over (success or rejection); false = not a viewer path, hand back to the caller.
export function handleViewerUpgrade(req, socket, head, { cfg, db }) {
  let url;
  try { url = new URL(req.url || '/', 'http://internal'); } catch { return false; }
  // Two entry shapes, one upstream: the Mini App's /api/viewer/ws
  // (app subdomain, path forwarded verbatim) and the hosted chat's
  // /agent/hosted/viewer/ws (T-194 residual — chat subdomain or the
  // path-style bare domain; the path is re-based onto the framework's
  // own /api/viewer/ws, the query — wsKey + user — rides unchanged
  // and the framework validates both itself).
  const isAppShape = url.pathname === '/api/viewer/ws';
  const isHostedShape = url.pathname === '/agent/hosted/viewer/ws';
  if (!isAppShape && !isHostedShape) return false;
  const parsed = parseHost(req.headers.host || '', cfg.rootDomain);
  if (isAppShape && parsed.site !== 'app') return false;
  if (isHostedShape && parsed.site !== 'chat' && !parsed.isRoot) return false;
  const cookies = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    try { cookies[part.slice(0, i).trim()] = decodeURIComponent(raw); } /* loopnight12: malformed % must not throw */
    catch { cookies[part.slice(0, i).trim()] = raw; }
  }
  const user = getSessionUser(db, cookies.bw_session || '');
  if (!user) {
    try { socket.write('HTTP/1.1 401 Unauthorized\r\nconnection: close\r\n\r\n'); } catch { /* already disconnected */ }
    socket.destroy();
    return true;
  }
  if (!originMatchesHost(req)) {
    try { socket.write('HTTP/1.1 403 Forbidden\r\nconnection: close\r\n\r\n'); } catch { /* already disconnected */ }
    socket.destroy();
    return true;
  }
  let upstream;
  try { upstream = new URL(cfg.botworkApiUrl); } catch { /* loop112 */
    try { socket.write('HTTP/1.1 502 Bad Gateway\r\nconnection: close\r\n\r\n'); } catch { /* gone */ }
    socket.destroy();
    return true;
  }
  const up = net.connect(Number(upstream.port || 80), upstream.hostname, () => {
    const raw = req.rawHeaders || [];
    const requestTarget = isHostedShape ? `/api/viewer/ws${url.search}` : req.url;
    const lines = [`${req.method} ${requestTarget} HTTP/1.1`];
    for (let i = 0; i + 1 < raw.length; i += 2) {
      if (String(raw[i]).toLowerCase() === 'host') continue;
      lines.push(`${raw[i]}: ${raw[i + 1]}`);
    }
    lines.push(`host: ${upstream.host}`);
    up.write(lines.join('\r\n') + '\r\n\r\n');
    if (head && head.length) up.write(head);
    socket.pipe(up);
    up.pipe(socket);
  });
  // Close propagation: one side disconnecting must take the other side with it, or half-open connections pile up handles (a measured lesson).
  // Note: after bidirectional piping, a socket emits only 'end', not 'close' (the write side is held up by the other direction's pipe, and both
  // sides waiting on each other deadlocks), so any of end/error/close triggers a bidirectional destroy — WS has its own close frames;
  // TCP half-close semantics are not needed here.
  const kill = () => { try { socket.destroy(); } catch { /* already disconnected */ } try { up.destroy(); } catch { /* already disconnected */ } };
  up.on('error', kill); up.on('close', kill); up.on('end', kill);
  socket.on('error', kill); socket.on('close', kill); socket.on('end', kill);
  return true;
}
