// Signed web-component links (plugin market batch 1, 2026-11-21): the
// approval-card web page lives at plugin.botswork.me/c/<token>. The token
// model deliberately mirrors download-links.js — a dedicated key derived
// from the shared TG gateway secret by HMAC with a purpose string (domain
// separation: a download token can never be replayed as a component token
// and vice versa), fail-closed when the secret is unconfigured.
//
// Token shape: `${body}.${sig}` where body = base64url(JSON payload) and
// sig = HMAC-SHA256(derivedKey, body). Payload v1:
//   { v:1, k:'ap' (approval component), j:<jti>, exp:<ms epoch> }
// The jti is the component_links row id: display data (tool, summary,
// effect) lives server-side in that row, never in the token, so a forwarded
// link cannot alter what the page shows. Read (GET) and decide (POST) are
// authorized separately: the page renders per-decision confirm values
// HMAC(key, 'confirm:'+jti+':'+decision) that only someone who actually
// opened the page can present, and the jti is single-use (consumed by the
// sites layer before the decision is relayed).
import { createHmac, timingSafeEqual } from 'node:crypto';

export const COMPONENT_PURPOSE = 'bw-component-link-v1';
export const COMPONENT_KIND_APPROVAL = 'ap';
// In-chat paid component (2026-11-21): the plugin-buy page token. Same
// signing domain as 'ap' (one component surface), but the kind rides in
// the payload and each page asserts the kind it expects — an approval
// token can never open the buy page and vice versa.
export const COMPONENT_KIND_PLUGIN_BUY = 'pb';
// Plugin market page (T-176 batch 3): the /plugins command in the TG
// AI bot opens this kind — a browsable catalog + install management
// page for the viewer's own bots. Same signing domain, kind asserted
// per page like the others; like 'pb' rows it is NOT single-use
// (browsing is multi-step; the lifecycle is expires_at only, and
// every state-changing POST still needs its per-action confirm).
export const COMPONENT_KIND_PLUGIN_MARKET = 'pm';
export const COMPONENT_KINDS = new Set([COMPONENT_KIND_APPROVAL, COMPONENT_KIND_PLUGIN_BUY, COMPONENT_KIND_PLUGIN_MARKET]);
export const COMPONENT_TTL_DEFAULT_MS = 30 * 60 * 1000;
export const COMPONENT_TTL_MIN_MS = 5 * 60 * 1000;
export const COMPONENT_TTL_MAX_MS = 24 * 3600 * 1000;

// The component key: HMAC(secret, purpose). Exported for tests and for the
// confirm-value derivation below; the secret itself never leaves config.
export function componentKey(cfg) {
  const secret = cfg && cfg.tgGatewaySecret;
  if (!secret) return null;
  return createHmac('sha256', String(secret)).update(COMPONENT_PURPOSE).digest();
}

function b64urlJsonEncode(obj) {
  return Buffer.from(JSON.stringify(obj), 'utf8').toString('base64url');
}
function b64urlJsonDecode(text) {
  try {
    return JSON.parse(Buffer.from(String(text), 'base64url').toString('utf8'));
  } catch {
    return null;
  }
}
function signWith(key, body) {
  return createHmac('sha256', key).update(body).digest('base64url');
}
function safeEq(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/* loop129: strict numeric shape — a number or numeric string only.
   Garbage (bool/array/object/NaN/'abc') used to coerce through Number():
   ttlMs 0/negative/'abc' silently became the 30min default (a caller
   asking for a dead/short approval link got a live one), [3600000]
   became 1h, true became the 5min floor. undefined = default; anything
   else unparseable or <= 0 is null so the mint fails closed (503 at
   the tg-bridge face) instead of issuing a differently-lived link. */
function strictMs129(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}
/* loop129: jti is a row id (randomUUID at every mint site). Colon/space/
   control shapes also fed the confirm HMAC ambiguity below. */
const JTI129 = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
function jti129(jti) {
  if (typeof jti === 'number') return Number.isSafeInteger(jti) && jti >= 0 ? String(jti) : null;
  return typeof jti === 'string' && JTI129.test(jti) ? jti : null;
}

// Clamp a requested TTL into [5min, 24h]; undefined gets the default,
// garbage/non-positive returns null (loop129, see strictMs129).
export function clampComponentTtlMs(ttlMs) {
  if (ttlMs === undefined) return COMPONENT_TTL_DEFAULT_MS;
  const n = strictMs129(ttlMs);
  if (n === null || n <= 0) return null;
  return Math.min(COMPONENT_TTL_MAX_MS, Math.max(COMPONENT_TTL_MIN_MS, Math.floor(n)));
}

// Mint a token for a component row. `kind` defaults to the approval kind
// so every existing caller is byte-identical; the buy page mints 'pb'.
// Returns { token, expiresAt } or null when unconfigured (fail-closed,
// same posture as download links).
export function signComponentToken(cfg, { jti, ttlMs, deadlineMs, kind = COMPONENT_KIND_APPROVAL } = {}) {
  const key = componentKey(cfg);
  /* loopnight29: jti is a row id — cap its shape; a deadline already
     past must fail closed instead of minting a dead link reported as
     success to the gateway. */
  if (!key || !COMPONENT_KINDS.has(kind)) return null;
  const j = jti129(jti); /* loop129: NaN/Infinity/float/colon jti minted before */
  if (!j) return null;
  const ttl = clampComponentTtlMs(ttlMs);
  if (ttl === null) return null; /* loop129 */
  let exp = Date.now() + ttl;
  if (deadlineMs !== undefined && deadlineMs !== null) {
    /* loop129: a garbage deadline ('abc'/[]/{}/0) was silently ignored,
       so the approval link lived its full TTL instead of the caller's
       cap. Present-but-unparseable now fails the mint closed. */
    const dl = strictMs129(deadlineMs);
    if (dl === null || dl <= 0) return null;
    exp = Math.min(exp, Math.floor(dl));
  }
  if (exp <= Date.now()) return null;
  const body = b64urlJsonEncode({ v: 1, k: kind, j, exp });
  return { token: `${body}.${signWith(key, body)}`, expiresAt: exp };
}

// Verify a token's signature and expiry. Outcomes:
//   { ok:true, payload }            — good token
//   { ok:false, error:'unconfigured' } — no gateway secret configured
//   { ok:false, error:'invalid' }   — malformed or bad signature
//   { ok:false, error:'expired' }   — past exp
export function verifyComponentToken(cfg, token) {
  const key = componentKey(cfg);
  if (!key) return { ok: false, error: 'unconfigured' };
  const text = String(token || '');
  if (text.length > 4096) return { ok: false, error: 'invalid' }; /* loopnight29 */
  const dot = text.lastIndexOf('.');
  if (dot <= 0) return { ok: false, error: 'invalid' };
  const body = text.slice(0, dot);
  const sig = text.slice(dot + 1);
  if (!safeEq(sig, signWith(key, body))) return { ok: false, error: 'invalid' };
  const payload = b64urlJsonDecode(body);
  /* loop129: verify accepts only the exact shape the signer mints
     ({v,k,j,exp}, jti shape, integer exp) — extra fields / float exp /
     colon jti are not signer shapes (mirror loop128 download-links). */
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 1
    || Object.keys(payload).length !== 4
    || !COMPONENT_KINDS.has(payload.k) || typeof payload.j !== 'string' || !JTI129.test(payload.j)) {
    return { ok: false, error: 'invalid' };
  }
  /* loopnight29: no minted token lives past the 24h cap (+ clock skew);
     a far-future exp is not a shape this signer produces. */
  if (!Number.isSafeInteger(payload.exp) || payload.exp > Date.now() + COMPONENT_TTL_MAX_MS + 300000) {
    return { ok: false, error: 'invalid' };
  }
  if (Date.now() > payload.exp) return { ok: false, error: 'expired' };
  return { ok: true, payload };
}

// The public URL of a component page (plugin subdomain, design section 4.1).
export function componentLinkUrl(cfg, token) {
  /* loop129: mirror loop128 downloadLinkUrl — a rootDomain carrying
     '/', '@' or ':' moved the bearer link to another host/path;
     hostname shape or default. Token segment-encoded. */
  const raw129 = String(cfg?.rootDomain || '').toLowerCase();
  const root = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(raw129)
    ? raw129 : 'botswork.me';
  return `https://plugin.${root}/c/${encodeURIComponent(String(token || ''))}`;
}

// The per-decision confirm value rendered into the page's forms. Bound to
// the jti and the decision, so a link holder who never opened the page
// cannot fabricate a submission, and an approve confirm cannot be replayed
// as a reject (or for another link).
export function componentConfirmValue(cfg, jti, decision) {
  const key = componentKey(cfg);
  const j = jti129(jti); /* loop129 */
  /* loop129: decision must be a non-empty control-free string (empty/
     object decisions minted a value before), and the HMAC input is
     length-prefixed: `confirm:a:b:c` used to be both (jti 'a:b',
     decision 'c') and (jti 'a', decision 'b:c') — market decisions
     themselves contain ':' (action:pluginId:botLocalId). Live forms
     rendered before deploy fail once; a refresh re-issues (same
     posture as the csrf binding change). */
  if (!key || !j || typeof decision !== 'string' || !decision || decision.length > 256
    || /[\u0000-\u001f\u007f]/.test(decision)) return '';
  return createHmac('sha256', key).update(`confirm:${j.length}:${j}:${decision}`).digest('base64url');
}
export function verifyComponentConfirm(cfg, jti, decision, presented) {
  const expected = componentConfirmValue(cfg, jti, decision);
  return Boolean(expected) && typeof presented === 'string' && safeEq(presented, expected); /* loop129 */
}
