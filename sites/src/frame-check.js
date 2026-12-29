// Frameability probe for the in-chat browser (2026-12-13).
// The chat browser embeds pages in an iframe; sites that send
// X-Frame-Options or CSP frame-ancestors (e.g. chat.z.ai:
// SAMEORIGIN) render as ERR_BLOCKED_BY_RESPONSE inside the frame.
// Cross-origin JS cannot read those headers, so the server probes
// them here (SSRF-guarded, pinned DNS like plugin-ssrf) and the
// client reopens blocked pages top-level instead of showing a
// dead error page. Headers only: the body is never read.

import { assertPublicHttpUrl, resolvePublicAddresses, pinnedRequest } from './plugin-ssrf.js';
import { capMap } from './client-ip.js';

const ANCESTOR = 'https://botswork.me';
const cache = new Map(); // url -> {at, result}
const CACHE_MS = 10 * 60 * 1000;

/* loop124: 'self' / SAMEORIGIN mean the target origin IS the
   ancestor origin (https://botswork.me) — a subdomain, an http
   spelling or a non-default port is a different origin and the
   browser blocks the frame; claiming otherwise (any *.botswork.me)
   sent the client into a dead iframe. */
function selfOrigin(target) {
  return target.protocol === 'https:' && target.hostname === 'botswork.me'
    && (target.port === '' || target.port === '443');
}

function cspAllows(headers, target) {
  const raw = headers['content-security-policy'];
  if (!raw) return null;
  /* loop124: repeated CSP headers arrive comma-joined from Node
     ("frame-ancestors 'none', frame-ancestors *") and browsers
     enforce EVERY policy (intersection). Parsing the joined string
     as one policy merged the second policy's sources into the
     first — a '*' there overrode a 'none', and a restrictive
     second policy after a default-src first was skipped whole.
     Source expressions never contain commas, so split policies on
     commas first; each must allow. */
  const policies = (Array.isArray(raw) ? raw : [raw])
    .flatMap((policy) => String(policy).split(','));
  let sawDirective = false;
  for (const policy of policies) {
    for (const part of String(policy).split(';')) {
      const tokens = part.trim().split(/\s+/).filter(Boolean);
      if (!tokens.length || tokens[0].toLowerCase() !== 'frame-ancestors') continue;
      sawDirective = true;
      const sources = tokens.slice(1);
      const ok = sources.some((src) => {
        const s = src.toLowerCase();
        if (s === '*') return true;
        if (s === "'self'") return selfOrigin(target);
        if (s === 'https:' || s === 'https://*') return true;
        /* loopnight38: CSP scheme-part matching upgrades — an
           'http:' source (or http://botswork.me host source) DOES
           match an https ancestor; claiming otherwise sent
           frameable pages top-level for no reason. */
        if (s === 'http:' || s === 'http://*' || s === 'http://botswork.me' || s === 'http://botswork.me:80') return true;
        /* loopnight31: *.botswork.me does NOT match the apex
           ancestor https://botswork.me in CSP host-source matching
           — claiming it did sent the client into a dead iframe.
           Exact apex (with/without default port) still allows. */
        if (s === ANCESTOR || s === `${ANCESTOR}:443` || s === 'botswork.me' || s === 'botswork.me:443') return true;
        /* loop124: wildcard port-part, and http scheme-part with the
           ancestor's actual port (scheme upgrade matching). */
        if (s === `${ANCESTOR}:*` || s === 'botswork.me:*' || s === 'http://botswork.me:443') return true;
        return false;
      });
      if (!ok) return false;
    }
  }
  return sawDirective ? true : null;
}

function xfoAllows(headers, target) {
  const raw = headers['x-frame-options'];
  if (!raw) return null;
  /* loopnight31: token match, not substring — a garbage value
     merely containing the letters DENY/SAMEORIGIN is not a policy. */
  const tokens = (Array.isArray(raw) ? raw.join(',') : String(raw)).toUpperCase()
    .split(/[\s,]+/).filter(Boolean);
  if (tokens.includes('DENY')) return false;
  if (tokens.includes('SAMEORIGIN')) return selfOrigin(target); /* loop124 */
  return null;
}

export function frameVerdict(headers, targetUrl) {
  const target = new URL(targetUrl);
  const csp = cspAllows(headers, target);
  if (csp === false) return { frameable: false, reason: 'csp-frame-ancestors' };
  const xfo = xfoAllows(headers, target);
  if (xfo === false) return { frameable: false, reason: 'x-frame-options' };
  /* loop124: an http final URL inside the https ancestor is a
     mixed-content frame — the browser blocks it whatever the
     framing headers say, so it must reopen top-level like a
     framing denial instead of landing on a dead pane. */
  if (target.protocol !== 'https:') return { frameable: false, reason: 'mixed-content' };
  return { frameable: true, reason: csp === true || xfo === true ? 'allowed' : 'no-restriction' };
}

const inflight = new Map(); /* loopnight24 */
export async function probeFrameable(rawUrl) {
  const hit = cache.get(rawUrl);
  if (hit && Date.now() - hit.at < CACHE_MS) {
    if (hit.error) throw hit.error; /* loopnight24: negative cache */
    return hit.result;
  }
  /* loopnight24: failures were never cached and concurrent probes
     of the same URL each fetched upstream (60/min/user of 6s
     pinned sockets against a dead target). */
  if (inflight.has(rawUrl)) return inflight.get(rawUrl);
  const run = probeFrameableInner(rawUrl);
  inflight.set(rawUrl, run);
  try { return await run; } finally { inflight.delete(rawUrl); }
}
async function probeFrameableInner(rawUrl) {
  try {
    return await probeFrameableFetch(rawUrl);
  } catch (e) {
    cache.set(rawUrl, { at: Date.now() - CACHE_MS + 60000, error: e });
    if (cache.size > 500) cache.delete(cache.keys().next().value);
    throw e;
  }
}
async function probeFrameableFetch(rawUrl) {
  let current = rawUrl;
  let result;
  for (let hop = 0; hop <= 5; hop++) {
    const u = await assertPublicHttpUrl(current);
    const addresses = await resolvePublicAddresses(u.hostname);
    const res = await pinnedRequest(u, addresses, {
      timeoutMs: 6000,
      method: 'GET',
      headers: {
        'user-agent': 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36',
        accept: 'text/html,application/xhtml+xml',
      },
    });
    const status = res.statusCode || 0;
    const loc = res.headers.location;
    res.destroy();
    if ([301, 302, 303, 307, 308].includes(status) && loc) {
      if (hop === 5) throw Object.assign(new Error('too many redirects'), { code: 'too_many_redirects' });
      current = new URL(loc, u.href).href;
      continue;
    }
    result = { ...frameVerdict(res.headers, u.href), finalUrl: u.href, status };
    break;
  }
  cache.set(rawUrl, { at: Date.now(), result });
  if (cache.size > 500) cache.delete(cache.keys().next().value);
  return result;
}

const hits = new Map();
export async function frameCheckRoute(ctx) {
  if (!ctx.user) return ctx.json(401, { error: 'login_required' });
  const now = Date.now();
  const key = String(ctx.user.id || ctx.ip || 'anon');
  const list = (hits.get(key) || []).filter((t) => now - t < 60000);
  if (list.length >= 60) return ctx.json(429, { error: 'rate_limited' });
  list.push(now); hits.delete(key); hits.set(key, list);
  capMap(hits, 10000); // loopnight14
  const url = ctx.query && ctx.query.url ? String(ctx.query.url) : '';
  if (!/^https?:\/\//i.test(url) || url.length > 2048) return ctx.json(400, { error: 'bad_url' });
  try {
    const r = await probeFrameable(url);
    return ctx.json(200, { ok: true, frameable: r.frameable, reason: r.reason, finalUrl: r.finalUrl, status: r.status });
  } catch (e) {
    // loopnight3: probe failure is NOT frameable — the client
    // used to iframe GitHub/X into a dead ERR_BLOCKED page.
    return ctx.json(200, { ok: false, frameable: false, reason: 'probe_failed' });
  }
}
