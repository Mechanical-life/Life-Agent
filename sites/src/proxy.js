// BYOK relay (T-94, user ruling 2026-11-13 15:35): browsers cannot
// reach endpoints that send no CORS headers, so a signed-in user may
// opt a BYOK entry into relay mode — the browser hands the target
// URL, method, headers and body to this site, and this server
// forwards them in memory and streams the reply back (SSE included).
//
// Hard rules (the ruling's own wording): the key exists ONLY in this
// request's memory — never written to disk, never logged, never put
// in an error message. This module therefore has no logging at all:
// failures answer with a bare error code, and nothing here touches
// the database. Guards:
//   - sign-in session required (checked by the caller-visible flow
//     below) + the site-wide CSRF token (header form, like every
//     fetch surface);
//   - https targets only; the hostname must resolve exclusively to
//     public addresses (SSRF: literal IPs and DNS answers in private,
//     loopback, link-local, CGNAT, multicast or reserved ranges are
//     refused), and the TLS connection is pinned to a validated
//     address with SNI/cert name = the hostname, so a rebind between
//     check and connect has no window;
//   - redirects are never followed (a 3xx is passed through as-is);
//   - per-user rate limit and a 10 MB request cap (attachment parity).
import { request as httpsRequest } from 'node:https';
import { lookup } from 'node:dns/promises';
import { csrfValid } from './csrf.js';
import { capMap } from './client-ip.js';
import { safeContentType, safeHeaderValue } from './http-headers.js';

export const PROXY_PATH = '/api/byok-proxy';
const MAX_BODY = 10 * 1024 * 1024;
const RATE_MAX = 60;               // requests per window per user
const RATE_WINDOW = 60 * 1000;
const UPSTREAM_TIMEOUT = 180 * 1000;

const rate = new Map(); // userId -> {first, count}
function rateHit(userId) {
  const now = Date.now();
  const rec = rate.get(userId);
  if (!rec || now - rec.first > RATE_WINDOW) { rate.delete(userId); rate.set(userId, { first: now, count: 1 }); capMap(rate, 10000, (r) => now - r.first > RATE_WINDOW); return false; }
  rec.count += 1;
  return rec.count > RATE_MAX;
}

// ---- address classification: unified in plugin-ssrf.js (loopfix8) ----
export { isPrivateIp } from './plugin-ssrf.js';
import { isPrivateIp } from './plugin-ssrf.js';

function literalIp(host) {
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return host;
  if (host.startsWith('[') && host.endsWith(']')) return host.slice(1, -1);
  if (host.includes(':')) return host; // bare IPv6 literal
  return null;
}

// Default target resolution + transport; tests inject fakes through
// handleByokProxy's deps so the full guard chain runs without a real
// public endpoint.
async function defaultResolve(hostname) {
  const rows = await lookup(hostname, { all: true, verbatim: true });
  return rows.map(r => ({ address: r.address, family: r.family }));
}
function defaultTransport(opts, bodyBuf) {
  const { onResponse, ...reqOpts } = opts;
  return httpsRequest(reqOpts, onResponse);
}

function jsonErr(res, status, code) {
  if (res.headersSent) { try { res.end(); } catch { /* noop */ } return; }
  const body35 = JSON.stringify({ error: code });
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Length': Buffer.byteLength(body35) }); /* loopcont35 */
  res.end(body35);
}

async function readRawBody(req, cap) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > cap) { const e = new Error('too large'); e.code = 'too_large'; throw e; }
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

// Handles POST /api/byok-proxy on the chat site. The caller (server.js)
// invokes this BEFORE the generic body reader (whose 64 KB form cap
// cannot carry chat payloads); this handler does its own CSRF check
// against the token header, exactly like the global gate does for
// /api/* paths.
export async function handleByokProxy(ctx, deps = {}) {
  const { req, res, cfg, cookies, user } = ctx;
  if (!user) return jsonErr(res, 401, 'login_required');
  if (!csrfValid(cfg, cookies, req.headers['x-csrf-token'])) return jsonErr(res, 403, 'csrf');
  if (rateHit(user.id)) return jsonErr(res, 429, 'rate_limited');

  let raw;
  try { raw = await readRawBody(req, MAX_BODY); }
  catch (e) { return jsonErr(res, e.code === 'too_large' ? 413 : 400, e.code === 'too_large' ? 'body_too_large' : 'bad_request'); }
  let spec;
  try { spec = JSON.parse(raw.toString('utf8') || '{}'); } catch { return jsonErr(res, 400, 'bad_request'); }
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return jsonErr(res, 400, 'bad_request'); /* loopnight13: spec.method threw on null */

  const method = String(spec.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') return jsonErr(res, 405, 'method_not_allowed');
  let target;
  try { target = new URL(String(spec.url || '')); } catch { return jsonErr(res, 400, 'bad_url'); }
  if (target.protocol !== 'https:') return jsonErr(res, 400, 'https_required');
  const hostname = target.hostname.toLowerCase().replace(/\.$/, ''); /* loopnight32: trailing-dot localhost/.local. bypassed the name gate */
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    return jsonErr(res, 403, 'forbidden_host');
  }
  /* loopnight32: embedded credentials were silently dropped while the
     request went out unauthenticated — refuse instead of misleading. */
  if (target.username || target.password) return jsonErr(res, 400, 'bad_url');

  // SSRF gate: every address the name resolves to must be public.
  const resolve = deps.resolve || defaultResolve;
  let addrs;
  const lit = literalIp(hostname);
  if (lit) addrs = [{ address: lit, family: lit.includes(':') ? 6 : 4 }];
  else {
    try { addrs = await resolve(hostname); } catch { return jsonErr(res, 502, 'dns_failed'); }
    if (!addrs || !addrs.length) return jsonErr(res, 502, 'dns_failed');
  }
  if (addrs.some(a => isPrivateIp(a.address))) return jsonErr(res, 403, 'forbidden_host');
  const pinned = addrs[0];

  // Forward ONLY the headers the client put in the payload — never
  // this request's own headers (the browser's site cookies must not
  // leak to a third-party endpoint). Hop-by-hop and framing headers
  // are rebuilt here.
  const headers = {};
  /* loopnight32: headers must be a plain object with token names and
     CRLF-free values, bounded in count — a string/array spec minted
     index headers, case-variant duplicates sent both spellings, and
     10MB of tiny headers amplified into the upstream request. */
  const specHeaders = spec.headers && typeof spec.headers === 'object' && !Array.isArray(spec.headers) ? spec.headers : {};
  const seenHeader = new Set();
  for (const [k, v] of Object.entries(specHeaders)) {
    if (seenHeader.size >= 64) break;
    const lk = String(k).toLowerCase();
    if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/.test(lk)) continue;
    if (seenHeader.has(lk)) continue;
    if (['host', 'connection', 'content-length', 'transfer-encoding', 'cookie', 'origin', 'referer'].includes(lk)) continue;
    if (typeof v === 'string' && v.length <= 8192 && !/[\r\n\0]/.test(v)) { headers[k] = v; seenHeader.add(lk); }
  }
  const bodyBuf = method === 'POST' && typeof spec.body === 'string' ? Buffer.from(spec.body, 'utf8') : null;
  if (bodyBuf) headers['Content-Length'] = String(bodyBuf.length);
  headers.Host = target.host;

  const transport = deps.transport || defaultTransport;
  await new Promise((resolveDone) => {
    let upReq;
    const opts = {
      host: pinned.address, family: pinned.family,
      servername: hostname,
      port: target.port ? Number(target.port) : 443,
      path: target.pathname + target.search,
      method, headers,
      timeout: UPSTREAM_TIMEOUT,
      onResponse(up) {
        const out = {
          'Content-Type': safeContentType(up.headers['content-type']), // loopnight15: user-chosen upstream, header must stay writable
          'Cache-Control': 'no-store',
          'X-BW-Proxy': '1',
        };
        if (safeHeaderValue(up.headers.location)) out.Location = safeHeaderValue(up.headers.location);
        res.writeHead(up.statusCode || 502, out);
        up.on('data', (c) => { if (!res.write(c)) up.pause(); });
        res.on('drain', () => up.resume());
        up.on('end', () => { res.end(); resolveDone(); });
        up.on('aborted', () => { try { res.end(); } catch { /* noop */ } resolveDone(); });
        up.on('error', () => { try { res.end(); } catch { /* noop */ } resolveDone(); });
      },
    };
    try { upReq = transport(opts, bodyBuf); } catch { jsonErr(res, 502, 'upstream_failed'); return resolveDone(); }
    upReq.on('error', () => { if (!res.headersSent) jsonErr(res, 502, 'upstream_failed'); else { try { res.end(); } catch { /* noop */ } } resolveDone(); });
    upReq.on('timeout', () => { try { upReq.destroy(); } catch { /* noop */ } if (!res.headersSent) jsonErr(res, 504, 'upstream_timeout'); resolveDone(); });
    req.on('close', () => { try { upReq.destroy(); } catch { /* noop */ } });
    /* loopnight32: downstream disconnect while paused on drain held
       the upstream socket until the 180s timeout. */
    res.on('close', () => { try { upReq.destroy(); } catch { /* noop */ } resolveDone(); });
    if (bodyBuf) upReq.write(bodyBuf);
    upReq.end();
  });
}
