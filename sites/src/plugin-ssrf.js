// SSRF-guarded fetch shared by weblink and submission probe.
// Exports isPrivateIp, assertPublicHttpUrl, ssrfFetch, and (T-170)
// pinnedRequest + ssrfPost for guarded JSON-RPC POSTs.
//
// DNS-rebinding discipline (audit fix 2026-11-22): validation and connection
// are NOT two independent resolutions. Each hop resolves the host once via
// resolvePublicAddresses (every answer must be public), and pinnedFetch then
// dials ONLY those validated addresses through a custom lookup — the address
// that was checked is the address that gets connected. (Implemented on
// node:http/https: this project is zero-dependency, so no undici package;
// the net-level custom lookup is the same pinning hook a Dispatcher would
// use.) The URL hostname is left untouched, so Host and TLS SNI/cert name
// stay the original host.

import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import zlib from 'node:zlib';

// Unified private/reserved classification (loopfix8: this is now the
// single source — proxy.js and user-api.js import it instead of keeping
// drifting copies). Covers loopback/private/link-local/CGNAT, multicast
// and reserved v4, documentation/benchmarking ranges, ULA/link-local/
// multicast/documentation v6, and the transition forms that embed an
// IPv4 address (v4-mapped, NAT64 64:ff9b::/96 + 64:ff9b:1::/48, 6to4
// 2002::/16, Teredo 2001::/32): embedded forms are judged by the IPv4
// they would actually reach. Anything unparseable is private (refuse).
function v4Private(o) {
  const [a, b, c] = o;
  return a === 0 || a === 10 || a === 127
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && (b === 0 || b === 168))
    || (a === 192 && b === 88 && c === 99)
    || (a === 198 && (b === 18 || b === 19 || b === 51))
    || (a === 203 && b === 0 && c === 113)
    || a >= 224; // multicast + reserved + broadcast
}
function parseV4(h) {
  const parts = h.split('.');
  if (parts.length !== 4) return null;
  const o = parts.map(Number);
  if (o.some((n, i) => !Number.isInteger(n) || n < 0 || n > 255 || String(n) !== String(Number(parts[i])))) return null;
  return o;
}
function parseV6Groups(h) {
  let s = h;
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (tail) {
    const o = parseV4(tail[1]);
    if (!o) return null;
    s = `${s.slice(0, tail.index)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if (halves.length === 1 && left.length !== 8) return null;
  if (left.length + right.length > 8) return null;
  const groups = [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  const nums = groups.map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return nums.some(Number.isNaN) ? null : nums;
}
const embeddedV4 = (hi, lo) => [hi >> 8, hi & 255, lo >> 8, lo & 255];
export function isPrivateIp(ip) {
  const h = String(ip || '').trim().replace(/^\[|\]$/g, '').toLowerCase();
  if (!h) return true;
  if (!h.includes(':')) {
    const o = parseV4(h);
    return o ? v4Private(o) : true;
  }
  const g = parseV6Groups(h);
  if (!g) return true;
  if (g.every((n) => n === 0)) return true; // :: unspecified
  if (g.slice(0, 7).every((n) => n === 0) && g[7] === 1) return true; // ::1
  // v4-mapped ::ffff:a.b.c.d and v4-compatible ::a.b.c.d
  if (g.slice(0, 5).every((n) => n === 0) && (g[5] === 0xffff || g[5] === 0)) {
    return v4Private(embeddedV4(g[6], g[7]));
  }
  if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
  if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true; /* loopnight33: fec0::/10 site-local (deprecated, still routed internally) */
  if (g[0] === 0x2001 && g[1] === 0x0002) return true; /* loopnight33: 2001:2::/48 benchmarking */
  if (g[0] === 0x2001 && (g[1] & 0xfff0) === 0x0020) return true; /* loopnight33: 2001:20::/28 ORCHIDv2 */
  if (g[0] === 0x5f00) return true; /* loopnight33: 5f00::/16 SRv6 SIDs */
  if ((g[0] & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (g[0] === 0x2001 && g[1] === 0x0db8) return true; // documentation
  if (g[0] === 0x0100 && (g[1] & 0xffc0) === 0) return true; // 100::/64 discard
  // NAT64 well-known + local-use: embedded v4 in the last 32 bits
  if (g[0] === 0x0064 && g[1] === 0xff9b && (g[2] === 0 || g[2] === 1)) {
    return v4Private(embeddedV4(g[6], g[7]));
  }
  if (g[0] === 0x2002) return v4Private(embeddedV4(g[1], g[2])); // 6to4
  if (g[0] === 0x2001 && g[1] === 0) return v4Private(embeddedV4(g[2], g[3])); // Teredo server
  return false;
}

export async function assertPublicHttpUrl(rawUrl) {
  let u;
  try {
    u = new URL(typeof rawUrl === 'string' ? rawUrl : String(rawUrl));
  } catch {
    const e = new Error('invalid url');
    e.code = 'bad_url';
    throw e;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    const e = new Error('scheme must be http or https');
    e.code = 'bad_scheme';
    throw e;
  }
  if (u.username || u.password) {
    const e = new Error('credentials not allowed');
    e.code = 'bad_url';
    throw e;
  }
  /* loopnight33: trailing-dot spellings (localhost. / x.local.) and the
     .localhost TLD slipped the name gate and relied on the resolver
     happening to answer loopback. Normalise the root dot first. */
  const host = u.hostname.replace(/\.+$/, ''); /* loop73: double trailing dot */
  if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local')) {
    const e = new Error('localhost or .local host rejected');
    e.code = 'private_address';
    throw e;
  }
  if (host.includes(':') || host.split('.').length === 4) {
    if (isPrivateIp(host)) {
      const e = new Error('private ip rejected');
      e.code = 'private_address';
      throw e;
    }
  } else {
    let addrs;
    try {
      addrs = await dns.lookup(host, { all: true });
    } catch {
      const e = new Error('cannot resolve host');
      e.code = 'unreachable';
      throw e;
    }
    for (const a of addrs) {
      if (isPrivateIp(a.address)) {
        const e = new Error('host resolves to private address');
        e.code = 'private_address';
        throw e;
      }
    }
  }
  return u;
}

function codeError(code, message) {
  const e = new Error(message);
  e.code = code;
  return e;
}

const isIpLiteral = (host) => {
  const bare = String(host || '').replace(/^\[|\]$/g, '');
  return bare.includes(':') || /^\d+\.\d+\.\d+\.\d+$/.test(bare);
};

// Resolve a host ONCE and validate every answer: returns the address list
// the connection must be pinned to. Throws the same coded errors as
// assertPublicHttpUrl ('unreachable' / 'private_address'). `lookupFn` is
// injectable for tests; production uses dns.lookup.
export async function resolvePublicAddresses(host, lookupFn) {
  const bare = String(host || '').replace(/^\[|\]$/g, '').replace(/\.+$/, ''); /* loopnight33 root-dot; loop73 double-dot */
  if (!bare || bare === 'localhost' || bare.endsWith('.localhost') || bare.endsWith('.local')) {
    throw codeError('private_address', 'localhost or .local host rejected');
  }
  if (isIpLiteral(bare)) {
    if (isPrivateIp(bare)) throw codeError('private_address', 'private ip rejected');
    return [{ address: bare, family: bare.includes(':') ? 6 : 4 }];
  }
  let addrs;
  try {
    addrs = await (lookupFn || dns.lookup)(bare, { all: true });
  } catch {
    throw codeError('unreachable', 'cannot resolve host');
  }
  if (!Array.isArray(addrs) || addrs.length === 0) throw codeError('unreachable', 'cannot resolve host');
  const out = addrs.map((a) => ({ address: a.address, family: a.family || (String(a.address).includes(':') ? 6 : 4) }));
  for (const a of out) {
    if (isPrivateIp(a.address)) throw codeError('private_address', 'host resolves to private address');
  }
  return out;
}

function mapFetchError(err) {
  if (err && err.code === 'timeout') return err;
  if (err && err.name === 'AbortError') return codeError('timeout', 'fetch timed out');
  if (err && err.code && String(err.code).startsWith('E')) return err;
  return codeError('unreachable', 'network error: ' + (err && err.message ? err.message : err));
}

// One HTTP(S) request whose TCP connection is pinned to `addresses`
// (already validated public): the custom lookup answers every resolution
// with the pinned set, so no second, unchecked resolution can steer the
// connection elsewhere. Resolves with the raw response stream once
// headers arrive; the timeout covers connect + headers (body reads are
// uncapped in time, as before with fetch).
/* loopnight33: numeric options were trusted blindly — NaN maxBytes made
   `total > maxBytes` permanently false (unbounded body), NaN/Infinity
   timeouts disabled or broke deadlines, Infinity maxRedirects looped
   forever. Sanitise every knob at the boundary. */
const optNum = (v, def, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
export function pinnedRequest(u, addresses, { timeoutMs = 10000, headers = {}, method = 'GET', body = null } = {}) {
  timeoutMs = optNum(timeoutMs, 10000, 100, 120000);
  return new Promise((resolve, reject) => {
    /* loopnight33: empty/invalid address list threw inside net's lookup
       callback (uncaught) instead of rejecting the request. */
    if (!Array.isArray(addresses) || !addresses.length || !addresses[0]?.address) {
      reject(codeError('unreachable', 'no validated addresses'));
      return;
    }
    const isHttps = u.protocol === 'https:';
    const lib = isHttps ? https : http;
    const lookup = (hostname, options, callback) => {
      if (typeof options === 'function') { callback = options; options = {}; }
      if (options && options.all) {
        callback(null, addresses.map((a) => ({ address: a.address, family: a.family })));
      } else {
        callback(null, addresses[0].address, addresses[0].family);
      }
    };
    let settled = false;
    let timer;
    const req = lib.request({
      protocol: u.protocol,
      hostname: u.hostname,
      port: u.port || (isHttps ? 443 : 80),
      path: u.pathname + u.search,
      method,
      /* loopcont8: agent:false — with NODE_USE_ENV_PROXY a default-agent
         request rides the env proxy, which re-resolves the hostname
         unchecked and defeats the pin (and leaks the target to the
         proxy). Pinning means dialing the validated address directly. */
      agent: false,
      lookup,
      servername: isHttps && !isIpLiteral(u.hostname) ? u.hostname : undefined,
      headers,
    }, (res) => {
      settled = true;
      clearTimeout(timer);
      resolve(res);
    });
    timer = setTimeout(() => {
      req.destroy(codeError('timeout', 'fetch timed out after ' + timeoutMs + ' ms'));
    }, timeoutMs);
    req.on('error', (err) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      reject(mapFetchError(err));
    });
    if (body !== null && body !== undefined) req.write(body);
    req.end();
  });
}

// GET-only predecessor of pinnedRequest, kept as the exact call shape
// the weblink/submission callers already use.
export function pinnedFetch(u, addresses, { timeoutMs = 10000, headers = {} } = {}) {
  return pinnedRequest(u, addresses, { timeoutMs, headers, method: 'GET' });
}

// One guarded JSON-RPC-style POST (T-170 linker test client): every hop
// re-validates AND re-resolves exactly like ssrfFetch (a redirect target
// gets the same treatment as the original URL), the body is re-sent
// verbatim per hop, and the response is read through the same byte cap.
// Unlike ssrfFetch there is NO content-type gate — JSON-RPC endpoints
// answer application/json or text/event-stream, both legitimate here.
// Redirects are followed only for 307/308 (method + body preserved by
// spec); a 301/302/303 on a POST is returned to the caller as-is rather
// than silently downgrading the request to a GET.
// Credential headers must not follow a redirect to another origin (or
// down from https to http): the MCP credential a user pasted for one
// endpoint would otherwise be handed to whoever that endpoint 307s to.
const CREDENTIAL_HEADERS = new Set(['authorization', 'x-api-key', 'api-key', 'x-auth-token', 'auth-token', 'cookie', 'mcp-session-id', 'proxy-authorization']);
export function stripCrossOriginHeaders(headers, fromUrl, toUrl) {
  /* loopnight33: non-object headers spread into index keys; credential
     names with stray whitespace / api-key spellings crossed origins. */
  const src = headers && typeof headers === 'object' && !Array.isArray(headers) ? headers : {};
  let from, to;
  try { from = new URL(fromUrl); to = new URL(toUrl); } catch { return { ...src }; }
  const downgrade = from.protocol === 'https:' && to.protocol !== 'https:';
  if (from.origin === to.origin && !downgrade) return { ...src };
  const out = {};
  for (const [k, v] of Object.entries(src)) {
    if (!CREDENTIAL_HEADERS.has(k.trim().toLowerCase())) out[k] = v;
  }
  return out;
}

export async function ssrfPost(rawUrl, { headers = {}, body = '', timeoutMs = 15000, maxBytes = 1024 * 1024, maxRedirects = 3 } = {}) {
  timeoutMs = optNum(timeoutMs, 15000, 100, 120000);
  maxBytes = optNum(maxBytes, 1024 * 1024, 1024, 64 * 1024 * 1024);
  maxRedirects = optNum(maxRedirects, 3, 0, 10);
  let currentUrl = rawUrl;
  let hopHeaders = headers;
  for (let hop = 0; ; hop++) {
    const u = await assertPublicHttpUrl(currentUrl);
    const addresses = await resolvePublicAddresses(u.hostname);
    const payload = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''), 'utf8');
    const res = await pinnedRequest(u, addresses, {
      timeoutMs,
      method: 'POST',
      headers: { ...hopHeaders, 'content-length': String(payload.byteLength) },
      body: payload,
    });
    const status = res.statusCode;
    if (status === 307 || status === 308) {
      const loc = res.headers.location;
      if (loc && hop >= maxRedirects) {
        res.destroy();
        throw codeError('too_many_redirects', 'exceeded ' + maxRedirects + ' redirects');
      }
      if (loc) {
        res.destroy();
        const next = new URL(loc, u.href).href;
        hopHeaders = stripCrossOriginHeaders(hopHeaders, u.href, next);
        currentUrl = next;
        continue;
      }
    }
    const text = await readResponseText(res, maxBytes, { timeoutMs });
    return { status, headers: res.headers, text, finalUrl: u.href };
  }
}

// Read a pinnedFetch response body as text with a hard byte cap, enforced
// on the decoded stream (as fetch did). gzip / deflate / br content
// encodings are decoded transparently.
export async function readResponseText(res, maxBytes, { timeoutMs = 15000 } = {}) {
  maxBytes = optNum(maxBytes, 1024 * 1024, 0, 64 * 1024 * 1024); /* loopnight33: NaN cap = unbounded */
  timeoutMs = optNum(timeoutMs, 15000, 0, 120000);
  let stream = res;
  const enc = String(res.headers?.['content-encoding'] || '').toLowerCase();
  if (enc) {
    let decoder = null;
    if (/\bgzip\b/.test(enc)) decoder = zlib.createGunzip();
    else if (/\bdeflate\b/.test(enc)) decoder = zlib.createInflate();
    else if (/\bbr\b/.test(enc)) decoder = zlib.createBrotliDecompress();
    if (decoder) {
      res.on('error', (e) => decoder.destroy(e));
      /* loopnight33: a decoder error left the upstream socket open
         (only the decoder died); tear the response down too. */
      decoder.on('error', () => { try { res.destroy(); } catch { /* noop */ } });
      stream = res.pipe(decoder);
    }
  }
  const chunks = [];
  let total = 0;
  // loopfix8: total body deadline — a slow-drip body previously held
  // the caller (and its socket) forever; headers had a timeout, the
  // body did not.
  let timedOut = false;
  let timer = null;
  const deadline = timeoutMs > 0 ? new Promise((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      try { res.destroy(); } catch { /* already gone */ }
      if (stream !== res) { try { stream.destroy(); } catch { /* noop */ } }
      reject(codeError('timeout', 'body read timed out after ' + timeoutMs + ' ms'));
    }, timeoutMs);
  }) : null;
  if (deadline) deadline.catch(() => { /* raced below; avoid unhandled */ });
  try {
    const iter = stream[Symbol.asyncIterator]();
    for (;;) {
      const { done, value: chunk } = deadline
        ? await Promise.race([iter.next(), deadline])
        : await iter.next();
      if (done) break;
      total += Buffer.isBuffer(chunk) ? chunk.byteLength : Buffer.byteLength(String(chunk)); /* loopnight33 */
      if (total > maxBytes) {
        res.destroy();
        throw codeError('too_large', 'body exceeds ' + maxBytes + ' bytes');
      }
      chunks.push(Buffer.from(chunk));
    }
  } catch (err) {
    if (timedOut) throw codeError('timeout', 'body read timed out after ' + timeoutMs + ' ms');
    if (err && err.code) throw err;
    throw codeError('unreachable', 'read error: ' + (err && err.message ? err.message : err));
  } finally {
    if (timer) clearTimeout(timer);
  }
  if (timedOut) throw codeError('timeout', 'body read timed out after ' + timeoutMs + ' ms');
  return Buffer.concat(chunks).toString('utf8');
}

export async function ssrfFetch(rawUrl, { timeoutMs = 10000, maxBytes = 2 * 1024 * 1024, maxRedirects = 3 } = {}) {
  timeoutMs = optNum(timeoutMs, 10000, 100, 120000);
  maxBytes = optNum(maxBytes, 2 * 1024 * 1024, 1024, 64 * 1024 * 1024);
  maxRedirects = optNum(maxRedirects, 3, 0, 10);
  let currentUrl = rawUrl;
  for (let hop = 0; ; hop++) {
    // Every hop re-validates AND re-resolves: a redirect target gets exactly
    // the same treatment as the original URL, and the connection is pinned
    // to the addresses this hop just validated.
    const u = await assertPublicHttpUrl(currentUrl);
    const addresses = await resolvePublicAddresses(u.hostname);
    const res = await pinnedFetch(u, addresses, {
      timeoutMs,
      headers: {
        'user-agent': 'BotWork-Weblink/1.0',
        'accept': 'text/html,application/xhtml+xml,text/plain',
        'accept-encoding': 'gzip, deflate, br',
      },
    });
    const status = res.statusCode;
    if (status >= 300 && status < 400) {
      const loc = res.headers.location;
      if (loc && hop >= maxRedirects) {
        res.destroy();
        throw codeError('too_many_redirects', 'exceeded ' + maxRedirects + ' redirects');
      }
      if (loc) {
        const next = new URL(loc, u.href).href;
        res.destroy();
        currentUrl = next;
        continue;
      }
      // A 3xx without a Location is a final response, not a hop: fall
      // through to the content-type gate and body read below. (The old
      // fetch-based code broke out of the loop here and returned
      // undefined; treating it as final is the honest shape.)
    }
    /* loopnight33: substring match let `application/json; x=text/html`
       and `text/html-evil` through the content-type gate. Compare the
       parsed media type exactly. */
    const ct = String(res.headers['content-type'] || '').toLowerCase();
    const mediaType = ct.split(';')[0].trim();
    if (!['text/html', 'text/plain', 'application/xhtml+xml'].includes(mediaType)) {
      res.destroy();
      throw codeError('bad_content_type', 'unsupported content-type: ' + ct);
    }
    const text = await readResponseText(res, maxBytes, { timeoutMs });
    return { status, contentType: ct, text, finalUrl: u.href };
  }
}
