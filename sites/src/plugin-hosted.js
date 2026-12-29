// Hosted plugin narrow gate — batch B, the sites side (2026-11-22).
// Design: hosted-plugin-narrow-gate-design-2026-11-22.md; framework
// side (batch A) is live since framework 1.8.2 with the four-action
// face deliberately dark (its server-main does not pass marketBaseUrl
// until this batch's wiring is deployed — see the go-live checklist in
// the batch report).
//
// What lives here:
//   - Entitlement assertions: sites SIGNS short-lived HMAC assertions
//     ("plugin-entitlement-v1|botId|pluginId|exp", the framework's
//     pinned wire format — agent-framework/src/plugins/entitlement.ts)
//     with cfg.pluginEntitlementSecret, an independent slot that is
//     never shared with the hosted ticket key. The framework only
//     verifies; the official endpoints verify here too.
//   - The four-action driver: the market's point-install surface calls
//     the framework's hosted-ticket plugin face (POST
//     /api/plugins/install, DELETE /api/plugins/:id, POST
//     /api/plugins/:id/disable|enable) with a per-bot hosted ticket.
//     Ownership is checked here first (the hosted_bots book) and again
//     inside the framework handler — two layers, by design.
//   - The sites ledger of driven actions (hosted_plugin_installs) and
//     the one-shot paid-bundle fetch grants (plugin_install_grants).
//   - The entitlement refresh face (/internal/plugins/*): loopback +
//     shared-secret, the same self-authenticating discipline as the
//     shop/billing internal faces. The framework's call-time refresher
//     (batch A's EntitlementRefresher hook) is pointed here once the
//     framework assembly wires it (go-live checklist).
import { createHmac, timingSafeEqual } from 'node:crypto';
import { FW_BASE_URL } from './endpoints.js'; // decouple D1
import { signHostedTicket } from './hosted-ticket.js'; // decouple D4 leaf
import { activeEntitlement } from './sub-orders.js';
import { siteSubject } from './billing.js';
import { cleanDisplayName, truncateChars } from './name-clean.js'; /* loopnight29 */

export const PLUGIN_ENTITLEMENT_DOMAIN = 'plugin-entitlement-v1';
// Assertion lifetime: short by design (the framework treats exp as the
// freshness window). 30 minutes matches the hosted ticket's own TTL —
// long enough for an install plus a first run, short enough that a
// leaked assertion is a small, auditable risk.
export const ASSERTION_TTL_MS = 30 * 60 * 1000;
// Fetch-grant lifetime: the framework fetches the paid bundle seconds
// after the gateway starts the install; two minutes is generous slack
// for a same-box hop and nothing more.
export const GRANT_TTL_MS = 2 * 60 * 1000;
const FW_TIMEOUT_MS = 15000;

// ---------- Entitlement assertions (sign + verify, one shape) ----------

export function entitlementSigningPayload(botId, pluginId, exp) {
  return `${PLUGIN_ENTITLEMENT_DOMAIN}|${botId}|${pluginId}|${exp}`;
}

// Sign a fresh assertion for (botId, pluginId). Returns { exp, sig } or
// null when the secret slot is unconfigured (assertions off — callers
// proceed on the remaining proofs, exactly as the framework does).
/* loopnight29: the pinned wire payload is '|'-joined, so an id
   carrying '|' could cross-bind (bot 'a|b'+plugin 'c' == bot 'a' +
   plugin 'b|c'). Legitimate ids never contain it; refuse to sign or
   verify such shapes instead of changing the framework's format. */
const idShapeOk = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 128 && !/[|\u0000-\u001F\u007F]/.test(v);
export function signPluginEntitlement(cfg, botId, pluginId, now = Date.now()) {
  const secret = cfg?.pluginEntitlementSecret || '';
  if (!secret || !idShapeOk(botId) || !idShapeOk(pluginId)) return null;
  const exp = now + ASSERTION_TTL_MS;
  const sig = createHmac('sha256', secret).update(entitlementSigningPayload(botId, pluginId, exp)).digest('base64url');
  return { exp, sig };
}

// Verify an assertion against the CURRENT call's binding. Mirrors the
// framework's verifyEntitlementAssertion order: shape → binding →
// signature → expiry, fail-closed throughout. Returns true/false only;
// the failure reason never leaves this process.
export function verifyPluginEntitlement(cfg, assertion, expected, now = Date.now()) {
  const secret = cfg?.pluginEntitlementSecret || '';
  if (!secret) return false;
  if (!assertion || typeof assertion !== 'object') return false;
  const { botId, pluginId, exp, sig } = assertion;
  if (!idShapeOk(botId) || !idShapeOk(pluginId)) return false; /* loopnight29 */
  if (typeof exp !== 'number' || !Number.isFinite(exp) || exp > now + ASSERTION_TTL_MS + 300000) return false; /* loopnight29: signer mints 30m only */
  if (typeof sig !== 'string' || !sig) return false;
  if (botId !== expected.botId || pluginId !== expected.pluginId) return false;
  const want = createHmac('sha256', secret).update(entitlementSigningPayload(botId, pluginId, exp)).digest();
  let given;
  try { given = Buffer.from(sig, 'base64url'); } catch { return false; }
  if (given.length !== want.length || !timingSafeEqual(given, want)) return false;
  return exp > now;
}

// ---------- Framework calls ----------

function fwBase(cfg) { return String(cfg.botworkApiUrl || FW_BASE_URL).replace(/\/+$/, ''); }

// One hosted-ticket call to the framework for one of the user's bots.
// Returns { status, json } — transport failures throw and callers map
// them to a plain failure (never a half-state).
export async function fwHostedCall(cfg, userId, fwBotId, path, { method = 'GET', body } = {}) {
  /* loopnight29: callers pass fixed /api/ paths; anything else is a bug
     or an injection, never a request to make. */
  if (typeof path !== 'string' || !path.startsWith('/api/') || path.includes('..')) throw new Error('bad_fw_path');
  const ticket = signHostedTicket(cfg, { uid: userId, botId: fwBotId });
  const res = await fetch(`${fwBase(cfg)}${path}`, {
    method,
    headers: {
      'x-bw-hosted-ticket': ticket || '',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(FW_TIMEOUT_MS),
  });
  /* loopnight29: bounded read — a runaway framework response must not
     be buffered whole into this process. */
  let text = '';
  if (res.body) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024 * 1024) { try { await reader.cancel(); } catch {} throw new Error('fw_body_too_large'); }
      text += dec.decode(value, { stream: true });
    }
    text += dec.decode();
  }
  let json = null;
  try { json = JSON.parse(text); } catch { /* non-JSON passes as null */ }
  return { status: res.status, json };
}

// The framework's local trusted face (loopback, no ticket) — the same
// hop the hosted gateway's skills surface uses. Used ONLY to read the
// process-wide installed-plugin list for existence reconciliation on
// the "my plugins" page; nothing user-facing is decided from it alone.
export async function fwLocalPluginList(cfg) {
  try {
    const res = await fetch(`${fwBase(cfg)}/api/plugins`, { signal: AbortSignal.timeout(FW_TIMEOUT_MS) });
    if (!res.ok) return null;
    const json = await res.json().catch(() => null);
    return Array.isArray(json?.plugins) ? json.plugins : null;
  } catch { return null; }
}

// The signed-in user's hosted bots, with display names read from the
// framework per bot (each read carries that bot's own ticket, like the
// hosted gateway's /bots). A bot the framework no longer answers for
// keeps its book row but renders with an empty name (the caller falls
// back to a generic label); a transport failure yields name '' too —
// names are presentation, never a gate.
export async function listUserBots(db, cfg, userId) {
  const rows = db.prepare('SELECT local_bot_id, fw_bot_id FROM hosted_bots WHERE user_id = ? ORDER BY created_at ASC, local_bot_id ASC LIMIT 200').all(userId); /* loopnight29 cap */
  const bots = new Array(rows.length);
  /* loopnight29: sequential per-bot reads each carried a 15s timeout —
     an account with many bots (or a sick framework) hung the market
     page for minutes. Bounded concurrency, order preserved. */
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const i = next++;
      const row = rows[i];
      let name = '';
      try {
        const r = await fwHostedCall(cfg, userId, row.fw_bot_id, `/api/bots/${encodeURIComponent(row.fw_bot_id)}`);
        if (r.status === 200 && r.json?.bot) name = cleanDisplayName(String(r.json.bot.name || ''), 80);
      } catch { /* name stays empty */ }
      bots[i] = { localBotId: row.local_bot_id, fwBotId: row.fw_bot_id, name };
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, rows.length) }, worker));
  return bots;
}

export function userOwnsBot(db, userId, fwBotId) {
  return Boolean(db.prepare('SELECT 1 FROM hosted_bots WHERE user_id = ? AND fw_bot_id = ?').get(userId, fwBotId));
}

export function botOwner(db, fwBotId) {
  const row = db.prepare('SELECT user_id FROM hosted_bots WHERE fw_bot_id = ?').get(fwBotId);
  return row ? Number(row.user_id) : null;
}

// ---------- The driven-actions ledger ----------

export function ledgerRow(db, userId, fwBotId, pluginId) {
  return db.prepare('SELECT * FROM hosted_plugin_installs WHERE user_id = ? AND fw_bot_id = ? AND plugin_id = ?')
    .get(userId, fwBotId, pluginId) || null;
}

export function ledgerForUser(db, userId) {
  return db.prepare('SELECT * FROM hosted_plugin_installs WHERE user_id = ? ORDER BY fw_bot_id ASC, plugin_id ASC LIMIT 500').all(userId); /* loopnight29 */
}

// This plugin on ANY of the user's bots (the transfer hint reads it:
// installing here moves the attribution away from that bot).
export function ledgerForPlugin(db, userId, pluginId) {
  return db.prepare('SELECT * FROM hosted_plugin_installs WHERE user_id = ? AND plugin_id = ? ORDER BY updated_at DESC').all(userId, pluginId);
}

export function ledgerPut(db, userId, fwBotId, pluginId, state, version, now = Date.now()) {
  /* loopnight29: state is a two-value ledger, version a short label —
     neither is a free-text column for framework payloads. */
  const st = state === 'disabled' ? 'disabled' : 'installed';
  db.prepare(`INSERT INTO hosted_plugin_installs (user_id, fw_bot_id, plugin_id, state, version, updated_at)
    VALUES (?,?,?,?,?,?) ON CONFLICT(user_id, fw_bot_id, plugin_id)
    DO UPDATE SET state = excluded.state, version = excluded.version, updated_at = excluded.updated_at`)
    .run(userId, fwBotId, pluginId, st, truncateChars(String(version || ''), 64), now);
}

export function ledgerDelete(db, userId, fwBotId, pluginId) {
  db.prepare('DELETE FROM hosted_plugin_installs WHERE user_id = ? AND fw_bot_id = ? AND plugin_id = ?')
    .run(userId, fwBotId, pluginId);
}

// ---------- One-shot paid-bundle fetch grants ----------

export function createInstallGrant(db, { pluginId, fwBotId, userId }, now = Date.now()) {
  /* loopnight29: expired/used grant rows accumulated forever. */
  db.prepare('DELETE FROM plugin_install_grants WHERE exp < ?').run(now - 3600000);
  const info = db.prepare('INSERT INTO plugin_install_grants (plugin_id, fw_bot_id, user_id, exp, used_at, created_at) VALUES (?,?,?,?,NULL,?)')
    .run(pluginId, fwBotId, userId, now + GRANT_TTL_MS, now);
  return Number(info.lastInsertRowid);
}

export function dropInstallGrant(db, id) {
  db.prepare('DELETE FROM plugin_install_grants WHERE id = ?').run(id);
}

// Consume the live grant for a plugin (newest first). Atomic: the
// conditional UPDATE lands only while the row is still unused and
// unexpired, so two racing fetches can never both be served.
export function consumeInstallGrant(db, pluginId, now = Date.now()) {
  const row = db.prepare('SELECT * FROM plugin_install_grants WHERE plugin_id = ? AND used_at IS NULL AND exp > ? ORDER BY id DESC')
    .get(pluginId, now);
  if (!row) return null;
  const upd = db.prepare('UPDATE plugin_install_grants SET used_at = ? WHERE id = ? AND used_at IS NULL AND exp > ?')
    .run(now, row.id, now);
  return upd.changes ? row : null;
}

// ---------- Official-endpoint entitlement verdict ----------
//
// The framework's L0 call carries context { pluginId, callId, botId,
// entitlement?: { exp, sig } } for paid hosted calls (batch A). When an
// assertion is PRESENTED, it alone decides — there is no silent fall
// back to the license-key path, because a presented-but-broken proof
// must never become a served call. When none is presented, this
// returns null and the caller runs its existing license-key path.
// A valid assertion still has to clear the live books: the bot must
// be a hosted bot whose owner CURRENTLY holds an active entitlement
// (a refund or revocation lands here, not just at install time).
export function endpointEntitlementVerdict(db, cfg, body, pluginId, now = Date.now()) {
  const ctx = body && typeof body.context === 'object' && body.context ? body.context : {};
  if (ctx.entitlement === undefined || ctx.entitlement === null) return null;
  const fail = (error) => ({ ok: false, error });
  const ent = ctx.entitlement && typeof ctx.entitlement === 'object' ? ctx.entitlement : {};
  // The framework's call context carries botId/pluginId at the top level
  // AND inside the assertion object itself; either binding source is
  // accepted, but both must agree with this endpoint's plugin.
  const botId = typeof ctx.botId === 'string' ? ctx.botId : (typeof ent.botId === 'string' ? ent.botId : '');
  const assertion = {
    botId, pluginId: typeof ctx.pluginId === 'string' ? ctx.pluginId : (typeof ent.pluginId === 'string' ? ent.pluginId : ''),
    exp: ent.exp, sig: ent.sig,
  };
  if (!botId || assertion.pluginId !== pluginId) {
    return fail('The entitlement proof for this call does not match this plugin or bot. Reinstall the plugin from the Bot Work market and try again.');
  }
  if (!verifyPluginEntitlement(cfg, assertion, { botId, pluginId }, now)) {
    return fail('The entitlement proof for this call could not be verified or has expired. Reinstall the plugin from the Bot Work market and try again.');
  }
  const owner = botOwner(db, botId);
  if (owner === null || !activeEntitlement(db, siteSubject(owner), pluginId)) {
    return fail('That license key is no longer active. If you believe this is a mistake, contact Bot Work support.');
  }
  return { ok: true, rateKey: `assert:${botId}|${pluginId}` };
}

// ---------- The entitlement refresh face (/internal/plugins/*) ----------
//
// The framework calls this when a stored assertion has expired: it
// names (botId, pluginId) and gets back a fresh { exp, sig } — but
// only while the bot's owner still holds an active entitlement, so a
// refund stops refresh at the same moment it stops everything else.
// Self-authenticating like the shop/billing faces: loopback peer +
// the shared internal secret, fail-closed when unconfigured.

export const PLUGIN_INTERNAL_PREFIX = '/internal/plugins';
const BODY_CAP = 64 * 1024;

const isLoopback = (addr) => {
  const a = String(addr || '');
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
};
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};

export function createPluginInternal({ db, cfg } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }
  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > BODY_CAP) return null; chunks.push(c); }
    /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }

    if (req.method === 'POST' && path === `${PLUGIN_INTERNAL_PREFIX}/entitlement-refresh`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const botId = String(body.botId || '');
      const pluginId = String(body.pluginId || '');
      if (!idShapeOk(botId) || !idShapeOk(pluginId)) { send(res, 400, { ok: false, error: 'bad_request' }); return true; } /* loopnight29 */
      const owner = botOwner(db, botId);
      if (owner === null) { send(res, 404, { ok: false, error: 'bot_not_found' }); return true; }
      if (!activeEntitlement(db, siteSubject(owner), pluginId)) {
        send(res, 403, { ok: false, error: 'not_entitled' }); return true;
      }
      const signed = signPluginEntitlement(cfg, botId, pluginId);
      if (!signed) { send(res, 503, { ok: false, error: 'not_configured' }); return true; }
      return send(res, 200, { ok: true, exp: signed.exp, sig: signed.sig });
    }

    send(res, 404, { ok: false, error: 'not_found' });
    return true;
  }

  return handle;
}
