// Chat share snapshots (T-231 B7, 2026-12-09): a signed-in user can
// publish a read-only snapshot of a conversation (whole thread or a
// single assistant message) behind a signed short token. The token
// model mirrors component-links.js / download-links.js: the payload
// { v:1, k:'cs', j:<row id>, exp } is HMAC-signed with a key derived
// from cfg.tgGatewaySecret under its own purpose string (domain
// separation — a share token can never be replayed as a download or
// component token), fail-closed when the secret is unconfigured.
// Display data lives server-side in the chat_shares row, never in
// the token, so a forwarded link cannot alter what the page shows.
//
// Snapshot content: conversation messages live client-side by
// architecture (localStorage per account; BYOK has no server copy at
// all), so the client submits the messages and the server builds
// the snapshot from a strict whitelist projection — role + scrubbed
// text + timestamp only, hard caps on count and size, brand scrub on
// every string. Raw client HTML or extra fields never reach the
// row. The sharer publishes their own conversation; the projection
// is what keeps that from becoming an arbitrary-HTML host.
//
// Lifecycle: default TTL 7 days (clamped 1h..30d), owner-revocable,
// expired/revoked links render an explicit gone page. Per-user caps
// bound abuse: at most 50 live shares, at most 30 created per day.
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { page, esc } from './chrome.js';
import { pick } from './i18n.js';
import { scrubBrandLeaks } from './brand.js';
import { renderMarkdown } from './markdown.js';
import { csrfValid } from './csrf.js';
import { truncateChars, cleanDisplayName } from './name-clean.js'; /* loopnight23/28 */
import { pathFor } from './pathmap.js';

export const SHARE_PURPOSE = 'bw-chat-share-v1';
export const SHARE_TTL_DEFAULT_MS = 7 * 24 * 3600 * 1000;
export const SHARE_TTL_MIN_MS = 3600 * 1000;
export const SHARE_TTL_MAX_MS = 30 * 24 * 3600 * 1000;
export const SHARE_MAX_MESSAGES = 200;
export const SHARE_MAX_MSG_CHARS = 20000;
export const SHARE_MAX_TOTAL_CHARS = 300000;
export const SHARE_MAX_LIVE_PER_USER = 50;
export const SHARE_MAX_PER_DAY = 30;
const SHARE_BODY_CAP = 1024 * 1024;

function shareKey(cfg) {
  const secret = cfg && cfg.tgGatewaySecret;
  if (!secret) return null;
  return createHmac('sha256', String(secret)).update(SHARE_PURPOSE).digest();
}

const b64url = (buf) => Buffer.from(buf).toString('base64url');

export function clampShareTtlMs(ttlMs) {
  const n = typeof ttlMs === 'number' ? ttlMs : NaN; /* loop127: ttl:true/"7d" was clamped to 1h, not the default */
  if (!Number.isFinite(n) || n <= 0) return SHARE_TTL_DEFAULT_MS;
  return Math.min(SHARE_TTL_MAX_MS, Math.max(SHARE_TTL_MIN_MS, Math.floor(n)));
}

export function signShareToken(cfg, { id, expiresAt } = {}) {
  const key = shareKey(cfg);
  if (!key || !id || !Number.isFinite(expiresAt)) return null;
  const body = b64url(JSON.stringify({ v: 1, k: 'cs', j: String(id), exp: expiresAt }));
  const sig = b64url(createHmac('sha256', key).update(body).digest());
  return `${body}.${sig}`;
}

// { ok:true, id, exp } | { ok:false, reason }
export function verifyShareToken(cfg, token) {
  const key = shareKey(cfg);
  if (!key) return { ok: false, reason: 'unconfigured' };
  const s = String(token || '');
  const dot = s.indexOf('.');
  if (dot <= 0 || dot === s.length - 1) return { ok: false, reason: 'malformed' };
  const body = s.slice(0, dot);
  const sig = s.slice(dot + 1);
  const expected = b64url(createHmac('sha256', key).update(body).digest());
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'bad_sig' };
  let payload = null;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); } catch { return { ok: false, reason: 'malformed' }; }
  if (!payload || payload.v !== 1 || payload.k !== 'cs' || typeof payload.j !== 'string' || !payload.j) {
    return { ok: false, reason: 'malformed' };
  }
  if (!Number.isFinite(payload.exp) || payload.exp <= Date.now()) return { ok: false, reason: 'expired' };
  return { ok: true, id: payload.j, exp: payload.exp };
}

// Whitelist projection of client-submitted messages. Returns
// { ok:true, messages } | { ok:false, error }.
export function projectShareMessages(raw) {
  if (!Array.isArray(raw) || !raw.length) return { ok: false, error: 'empty' };
  if (raw.length > SHARE_MAX_MESSAGES) return { ok: false, error: 'too_many' };
  const out = [];
  let total = 0;
  let truncated = 0; /* loopnight94: 20k-char shortening was silent */
  for (const m of raw) {
    /* loop153: invalid entries were silently dropped and the
       rest published — a partial snapshot read as the whole.
       The client projection already filters; stated entries
       must all be publishable. */
    if (!m || typeof m !== 'object' || Array.isArray(m)) return { ok: false, error: 'invalid_message' };
    const role = m.role === 'user' ? 'user' : m.role === 'assistant' ? 'assistant' : null;
    if (!role || typeof m.text !== 'string' || !m.text.trim()) return { ok: false, error: 'invalid_message' };
    const scrubbed94 = scrubBrandLeaks(typeof m.text === 'string' ? m.text : '').text; /* loop127: object/number text published as [object Object] */
    const text = truncateChars(scrubbed94, SHARE_MAX_MSG_CHARS); /* loopnight23 */
    if (text.length < scrubbed94.length) truncated++;
    if (!text.trim()) return { ok: false, error: 'invalid_message' }; /* loop153 */
    total += text.length;
    if (total > SHARE_MAX_TOTAL_CHARS) return { ok: false, error: 'too_large' };
    const tsRaw = typeof m.ts === 'number' ? m.ts : NaN; /* loop127 */ const ts = Number.isFinite(tsRaw) && tsRaw > 0 && tsRaw <= Date.now() + 86400000 ? Math.floor(tsRaw) : 0; /* loopnight28: future ts */
    out.push({ role, text, ts });
  }
  if (!out.length) return { ok: false, error: 'empty' };
  return { ok: true, messages: out, truncated };
}

export function createShare(db, cfg, userId, { title = '', botName = '', scope = 'chat', messages, ttlMs, cid } = {}, now = Date.now()) {
  if (!shareKey(cfg)) return { ok: false, error: 'unconfigured' };
  /* loop153: stated-but-invalid scope/ttl/title/botName/cid were
     silently rewritten (scope->chat, ttl->7d default/clamp,
     title dropped, malformed cid dropped so a retry minted a
     duplicate). The client sends exact values; refuse garbage.
     Omitted fields keep their defaults. */
  if (scope !== 'chat' && scope !== 'message') return { ok: false, error: 'invalid_scope' };
  if (ttlMs !== undefined && (typeof ttlMs !== 'number' || !Number.isFinite(ttlMs)
      || ttlMs < SHARE_TTL_MIN_MS || ttlMs > SHARE_TTL_MAX_MS)) return { ok: false, error: 'invalid_ttl' };
  if (typeof title !== 'string' || typeof botName !== 'string') return { ok: false, error: 'invalid_title' };
  if (cid !== undefined && (typeof cid !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(cid)))
    return { ok: false, error: 'invalid_cid' };
  const proj = projectShareMessages(messages);
  if (!proj.ok) return proj;
  /* loop127 idempotency: a create whose response was lost (timeout /
     weak network) retried with the same client cid returns the SAME
     live link instead of minting a duplicate that burns the live/day
     caps. Deterministic id from (user,cid); a revoked/expired prior
     row falls through to a fresh random id so re-sharing still works. */
  const cleanTitle = cleanDisplayName(scrubBrandLeaks(typeof title === 'string' ? title : '').text, 200); /* loop127 */ /* loopnight23/28: public page title bidi */
  const cleanBot = cleanDisplayName(scrubBrandLeaks(typeof botName === 'string' ? botName : '').text, 80); /* loop127 */ /* loopnight23/28 */
  const cleanScope = scope === 'message' ? 'message' : 'chat';
  const payloadJson = JSON.stringify(proj.messages);
  const ttlClamped = clampShareTtlMs(ttlMs);
  const cidOk = typeof cid === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(cid) ? cid : '';
  const cidBase = cidOk ? createHash('sha256').update(`${userId}:${cidOk}`).digest('base64url').slice(0, 22) : '';
  let cidGen = -1;
  if (cidBase) {
    /* loop123: dedupe only a live snapshot identical in title/bot/
       scope/payload/ttl — the client cid fingerprint covers just
       scope|ttl|title|len|first200|last200, so an edited middle
       message (or a new ttl/title) reused the cid and silently got
       the OLD link back. Generation ids (base, base-1, ...) keep
       retries idempotent after revoke/expiry instead of minting a
       fresh random link per retry. */
    const rows = db.prepare('SELECT * FROM chat_shares WHERE id = ? OR substr(id, 1, ?) = ?')
      .all(cidBase, cidBase.length + 1, `${cidBase}-`);
    let maxGen = -1;
    for (const r of rows) {
      const suffix = r.id === cidBase ? '0' : r.id.slice(cidBase.length + 1);
      if (!/^\d+$/.test(suffix)) continue;
      maxGen = Math.max(maxGen, Number(suffix));
      if (r.user_id === userId && !r.revoked_at && r.expires_at > now
        && r.title === cleanTitle && r.bot_name === cleanBot && r.scope === cleanScope
        && r.payload === payloadJson && r.expires_at - r.created_at === ttlClamped) {
        return { ok: true, id: r.id, token: signShareToken(cfg, { id: r.id, expiresAt: r.expires_at }),
          expiresAt: r.expires_at, scope: r.scope, truncated: 0, deduped: true };
      }
    }
    cidGen = maxGen + 1;
  }
  const live = db.prepare('SELECT COUNT(*) AS n FROM chat_shares WHERE user_id = ? AND revoked_at = 0 AND expires_at > ?').get(userId, now).n;
  if (live >= SHARE_MAX_LIVE_PER_USER) return { ok: false, error: 'too_many_live' };
  const today = db.prepare('SELECT COUNT(*) AS n FROM chat_shares WHERE user_id = ? AND created_at > ?').get(userId, now - 24 * 3600 * 1000).n;
  if (today >= SHARE_MAX_PER_DAY) return { ok: false, error: 'rate_limited' };
  let id = cidBase ? (cidGen === 0 ? cidBase : `${cidBase}-${cidGen}`) : randomBytes(16).toString('base64url'); /* loop123 */
  while (cidBase && db.prepare('SELECT id FROM chat_shares WHERE id = ?').get(id)) { cidGen++; id = `${cidBase}-${cidGen}`; } /* loop123: unrelated row already holds the candidate */
  const expiresAt = now + ttlClamped;
  db.prepare('INSERT INTO chat_shares (id, user_id, title, bot_name, scope, payload, created_at, expires_at, revoked_at) VALUES (?,?,?,?,?,?,?,?,0)')
    .run(id, userId, cleanTitle, cleanBot, cleanScope, payloadJson, now, expiresAt);
  const token = signShareToken(cfg, { id, expiresAt });
  return { ok: true, id, token, expiresAt, scope: cleanScope, truncated: proj.truncated || 0 };
}

export function getShare(db, cfg, token, now = Date.now()) {
  const v = verifyShareToken(cfg, token);
  if (!v.ok) return { ok: false, reason: v.reason };
  const row = db.prepare('SELECT * FROM chat_shares WHERE id = ?').get(v.id);
  if (!row) return { ok: false, reason: 'not_found' };
  if (row.revoked_at) return { ok: false, reason: 'revoked' };
  if (row.expires_at <= now) return { ok: false, reason: 'expired' };
  let messages = [];
  try { messages = JSON.parse(row.payload) || []; } catch { messages = []; }
  /* loopnight28: a legacy/malformed payload (null rows, non-string
     text) crashed the public share page render. Re-project shape. */
  /* loop123: the re-projection capped count/per-message but not the
     total — a legacy 200x20k payload rendered 4M chars publicly.
     Enforce SHARE_MAX_TOTAL_CHARS here too, and clean title/botName
     on read exactly as create does (legacy bidi/newline rode raw). */
  const projected = [];
  let totalChars = 0;
  for (const m of (Array.isArray(messages) ? messages : [])) {
    if (projected.length >= SHARE_MAX_MESSAGES || totalChars >= SHARE_MAX_TOTAL_CHARS) break;
    if (!m || typeof m !== 'object' || (m.role !== 'user' && m.role !== 'assistant')
      || typeof m.text !== 'string' || !m.text.trim()) continue;
    const text = truncateChars(m.text, Math.min(SHARE_MAX_MSG_CHARS, SHARE_MAX_TOTAL_CHARS - totalChars));
    if (!text.trim()) continue;
    totalChars += text.length;
    projected.push({ role: m.role, text,
      ts: Number.isFinite(Number(m.ts)) && Number(m.ts) > 0 && Number(m.ts) <= now + 86400000 ? Math.floor(Number(m.ts)) : 0 });
  }
  messages = projected;
  return { ok: true, share: { id: row.id,
    title: cleanDisplayName(scrubBrandLeaks(String(row.title || '')).text, 200),
    botName: cleanDisplayName(scrubBrandLeaks(String(row.bot_name || '')).text, 80),
    scope: row.scope, messages, createdAt: row.created_at, expiresAt: row.expires_at } };
}

export function revokeShare(db, userId, id, now = Date.now()) {
  const r = db.prepare('UPDATE chat_shares SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at = 0').run(now, String(id || ''), userId);
  return { ok: r.changes > 0 };
}

export function shareTotal127(db, userId) {
  return db.prepare('SELECT COUNT(*) AS n FROM chat_shares WHERE user_id = ?').get(userId).n;
}
export function listShares(db, userId, now = Date.now(), cfg = null) {
  return db.prepare(`SELECT id, title, bot_name, scope, created_at, expires_at, revoked_at FROM chat_shares WHERE user_id = ? ORDER BY CASE WHEN revoked_at = 0 AND expires_at > ? THEN 0 ELSE 1 END, created_at DESC, rowid DESC LIMIT 50`).all(userId, now) /* loopnight28: live shares stay revocable, not squeezed out by dead history */

    .map((r) => ({ id: r.id, title: r.title, botName: r.bot_name, scope: r.scope, createdAt: r.created_at, expiresAt: r.expires_at, revoked: Boolean(r.revoked_at), expired: r.expires_at <= now,
      /* loop127: owner list re-issues the live link (lost link used
         to force a duplicate create); dead rows get no token. */
      token: cfg && !r.revoked_at && r.expires_at > now ? signShareToken(cfg, { id: r.id, expiresAt: r.expires_at }) : null }));
}

// Public read-only snapshot page. No functional actions for anyone:
// the page is a rendering of the stored projection and nothing else.
export function sharePage(ctx, token) {
  const c = pick('chat', ctx.lang);
  const r = getShare(ctx.db, ctx.cfg, token);
  if (!r.ok) {
    const body = `<div class="narrow" style="padding:70px 20px;text-align:center"><h1 style="font-size:26px;margin:0 0 10px">${esc(c.shareExpiredT || 'This link is no longer valid')}</h1><p class="mut">${esc(c.shareExpiredP || '')}</p></div>`;
    return { status: 410, html: page({ ...ctx, site: 'chat', title: `${c.shareExpiredT || 'Gone'} · Bot Work`, body, noindex: true }) }; /* loop142 */
  }
  const s = r.share;
  const title = s.title || c.sharePageT || 'Shared conversation';
  const rows = s.messages.map((m) => {
    const who = m.role === 'user' ? (c.you || 'You') : (s.botName || c.model || 'Model');
    return `<div class="bw-share-msg ${m.role === 'user' ? 'is-user' : 'is-bot'}"><div class="bw-share-who">${esc(who)}</div><div class="md-body">${renderMarkdown(m.text)}</div></div>`;
  }).join('');
  const body = `<div class="narrow bw-share" style="padding-top:40px;padding-bottom:60px">
    <p class="kicker">${esc(c.shareReadOnly || 'Read-only snapshot')}</p>
    <h1 style="font-size:26px;margin:0 0 18px">${esc(title)}</h1>
    ${rows}
  </div>`;
  return { status: 200, html: page({ ...ctx, site: 'chat', title: `${title} · Bot Work`, body, noindex: true }) }; /* loop142 */
}

async function readJsonCapped(req, cap) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > cap) throw new Error('body too large');
    chunks.push(chunk);
  }
  /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}

// Early-intercepted API face (/agent/share*): own body cap past the
// generic 64 KB reader (a long conversation snapshot is larger),
// own sign-in + CSRF gates, same discipline as handleHosted.
export async function handleChatShareApi(ctx) {
  const { req, res, cfg, user, cookies } = ctx;
  const rest = ctx.path.slice('/agent/share'.length) || '/';
  if (!user) return ctx.json(401, { ok: false, error: 'login_required' });
  if (req.method === 'GET' && rest === '/') {
    const shares127 = listShares(ctx.db, user.id, Date.now(), cfg)
      .map((s) => ({ ...s, path: s.token ? pathFor('chat', ctx.lang, `/share/${s.token}`) : null }));
    return ctx.json(200, { ok: true, shares: shares127, total: shareTotal127(ctx.db, user.id) }); /* loop127: total past the 50-row page */
  }
  if (req.method !== 'POST') return ctx.json(404, { ok: false, error: 'not_found' });
  if (!csrfValid(cfg, cookies, req.headers['x-csrf-token'])) return ctx.json(403, { ok: false, error: 'csrf' });
  let body = null;
  try { body = await readJsonCapped(req, SHARE_BODY_CAP); } catch { return ctx.json(413, { ok: false, error: 'too_large' }); }
  if (!body || typeof body !== 'object') return ctx.json(400, { ok: false, error: 'bad_json' });
  if (rest === '/' || rest === '') {
    const r = createShare(ctx.db, cfg, user.id, body);
    if (!r.ok) return ctx.json(r.error === 'unconfigured' ? 503 : 400, { ok: false, error: r.error });
    return ctx.json(200, { ok: true, id: r.id, token: r.token, expiresAt: r.expiresAt, truncated: r.truncated || 0, deduped: Boolean(r.deduped), path: pathFor('chat', ctx.lang, `/share/${r.token}`) });
  }
  const revokeMatch = rest.match(/^\/([A-Za-z0-9_-]{8,64})\/revoke$/);
  if (revokeMatch) {
    const r = revokeShare(ctx.db, user.id, revokeMatch[1]);
    return ctx.json(r.ok ? 200 : 404, r.ok ? { ok: true } : { ok: false, error: 'not_found' });
  }
  return ctx.json(404, { ok: false, error: 'not_found' });
}
