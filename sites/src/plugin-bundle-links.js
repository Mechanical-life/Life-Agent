// Signed bundle-download links for paid plugins (plugin market batch 2,
// design section 4.3): a buyer whose framework has no site session fetches
// the bundle with a time-limited token instead. The token model mirrors
// component-links.js — a dedicated key derived from the shared TG gateway
// secret by HMAC with a purpose string (domain separation: component and
// download tokens can never be replayed as bundle tokens), fail-closed when
// the secret is unconfigured.
//
// Token shape: `${body}.${sig}`, body = base64url(JSON { v:1, p:<pluginId>,
// s:<subject>, exp:<ms epoch> }), sig = HMAC-SHA256(derivedKey, body).
// The subject binds the token to the buyer's entitlement: the bundle
// endpoint re-checks the entitlement at fetch time, so a forwarded token
// stops working the moment the entitlement is revoked.
import { createHmac, timingSafeEqual } from 'node:crypto';

export const BUNDLE_PURPOSE = 'bw-plugin-bundle-v1';
export const BUNDLE_TTL_DEFAULT_MS = 72 * 3600 * 1000;
export const BUNDLE_TTL_MAX_MS = 72 * 3600 * 1000;
export const BUNDLE_TTL_MIN_MS = 60 * 1000; /* loop129 */

export function bundleKey(cfg) {
  const secret = cfg && cfg.tgGatewaySecret;
  if (!secret) return null;
  return createHmac('sha256', String(secret)).update(BUNDLE_PURPOSE).digest();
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

/* loop129: plugin ids are dotted slugs (plugin-screen manifest rule);
   subjects are siteSubject 'u:<id>'-shaped. Space/slash/control shapes
   minted before and could never match a real row/entitlement. */
const PLUGIN129 = /^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)*$/;
const SUBJECT129 = /^[A-Za-z0-9][A-Za-z0-9:._-]{0,127}$/;
function strictMs129(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v.trim());
  return null;
}

// Mint a bundle token for one (plugin, subject). Returns { token, expiresAt }
// or null when unconfigured (fail-closed).
export function signBundleToken(cfg, { pluginId, subject, ttlMs } = {}) {
  const key = bundleKey(cfg);
  /* loopnight29: bounded id/subject shapes only. loop129: exact shapes. */
  if (!key || typeof pluginId !== 'string' || pluginId.length > 128 || !PLUGIN129.test(pluginId)
    || typeof subject !== 'string' || !SUBJECT129.test(subject)) return null;
  /* loop129: garbage/zero/negative ttlMs used to become the 72h MAXIMUM
     (default == max here), and ttlMs=1 minted a dead-on-arrival link
     reported as success. undefined = default; numeric clamps to
     [60s, 72h]; anything else fails the mint closed. */
  let ttl = BUNDLE_TTL_DEFAULT_MS;
  if (ttlMs !== undefined) {
    const n = strictMs129(ttlMs);
    if (n === null || n <= 0) return null;
    ttl = Math.min(BUNDLE_TTL_MAX_MS, Math.max(BUNDLE_TTL_MIN_MS, Math.floor(n)));
  }
  const exp = Date.now() + ttl;
  const body = b64urlJsonEncode({ v: 1, p: String(pluginId), s: String(subject), exp });
  return { token: `${body}.${signWith(key, body)}`, expiresAt: exp };
}

// Verify: { ok:true, payload } | { ok:false, error:'unconfigured'|'invalid'|'expired' }.
export function verifyBundleToken(cfg, token) {
  const key = bundleKey(cfg);
  if (!key) return { ok: false, error: 'unconfigured' };
  const text = String(token || '');
  if (text.length > 4096) return { ok: false, error: 'invalid' }; /* loopnight29 */
  const dot = text.lastIndexOf('.');
  if (dot <= 0) return { ok: false, error: 'invalid' };
  const body = text.slice(0, dot);
  const sig = text.slice(dot + 1);
  if (!safeEq(sig, signWith(key, body))) return { ok: false, error: 'invalid' };
  const payload = b64urlJsonDecode(body);
  /* loop129: only the exact signer shape ({v,p,s,exp}, slug plugin,
     subject shape, integer exp) verifies. */
  if (!payload || typeof payload !== 'object' || Array.isArray(payload) || payload.v !== 1
    || Object.keys(payload).length !== 4
    || typeof payload.p !== 'string' || payload.p.length > 128 || !PLUGIN129.test(payload.p)
    || typeof payload.s !== 'string' || !SUBJECT129.test(payload.s)) return { ok: false, error: 'invalid' };
  if (!Number.isSafeInteger(payload.exp) || payload.exp > Date.now() + BUNDLE_TTL_MAX_MS + 300000) {
    return { ok: false, error: 'invalid' }; /* loopnight29: signer never mints past 72h */
  }
  if (Date.now() > payload.exp) return { ok: false, error: 'expired' };
  return { ok: true, payload };
}

export function bundleLinkUrl(cfg, pluginId, token) {
  /* loop129: hostname-shaped rootDomain or default (mirror loop128);
     token query-encoded — a raw '&' in it injected extra params
     (e.g. entitled=1) into the bundle URL. */
  const raw129 = String(cfg?.rootDomain || '').toLowerCase();
  const root = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/.test(raw129)
    ? raw129 : 'botswork.me';
  return `https://plugin.${root}/api/plugins/${encodeURIComponent(pluginId)}/bundle?t=${encodeURIComponent(String(token || ''))}`;
}
