// Chain-aware client IP extraction (loopfix8, 2026-12-18).
//
// Production chain (verified against live nginx -T, no real_ip module,
// botswork.conf wins the conflicting server_name and does NOT set
// X-Real-IP; the wildcard block sets X-Real-IP=$remote_addr):
//   CF -> nginx:  CF appends the true client to X-Forwarded-For, nginx
//                 $proxy_add_x_forwarded_for appends the CF edge IP.
//                 XFF = [spoof..., client, cfEdge]. X-Real-IP is either
//                 client-supplied pass-through (main hosts, spoofable)
//                 or the CF edge (wildcard hosts, one bucket for many
//                 users) — it is never trusted here.
//   direct->nginx: XFF = [spoof..., truePeer] (nginx appends the peer).
//   kr rescue:    client -> kr nginx appends client -> main nginx
//                 appends the kr Tailscale address (<internal-address>/10).
//   internal:     direct loopback to the app, no XFF at all.
// Rule: if the LAST XFF hop is a trusted proxy (Cloudflare range, or
// loopback/private/CGNAT infra), the client is the hop before it (the
// address that trusted proxy itself appended). Otherwise the last hop
// IS the true peer nginx saw. Anything earlier is client-supplied and
// ignored. If Cloudflare ranges ever drift, extraction degrades to the
// CF edge bucket (availability), never to a spoofable value.
import { isIP } from 'node:net';

// Cloudflare published ranges (cloudflare.com/ips-v4 + ips-v6, checked
// 2026-12-18). Update when Cloudflare republishes.
const CF_V4 = [
  '173.245.48.0/20', '103.21.244.0/22', '103.22.200.0/22', '103.31.4.0/22',
  '141.101.64.0/18', '108.162.192.0/18', '190.93.240.0/20', '188.114.96.0/20',
  '197.234.240.0/22', '198.41.128.0/17', '162.158.0.0/15', '104.16.0.0/13',
  '104.24.0.0/14', '172.64.0.0/13', '131.0.72.0/22',
];
const CF_V6 = [
  '2400:cb00::/32', '2606:4700::/32', '2803:f800::/32', '2405:b500::/32',
  '2405:8100::/32', '2a06:98c0::/29', '2c0f:f248::/32',
];

const v4Int = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0);
function v6Big(ip) {
  let s = ip.toLowerCase();
  const v4tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (v4tail) {
    const n = v4Int(v4tail[1]);
    s = `${s.slice(0, v4tail.index)}${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [left, right] = s.split('::');
  const lg = left ? left.split(':').filter(Boolean) : [];
  const rg = right ? right.split(':').filter(Boolean) : [];
  const groups = s.includes('::')
    ? [...lg, ...Array(Math.max(0, 8 - lg.length - rg.length)).fill('0'), ...rg]
    : lg;
  if (groups.length !== 8) return null;
  return groups.reduce((n, g) => (n << 16n) + BigInt(parseInt(g || '0', 16)), 0n);
}
function inCidr(ip, cidr) {
  const [base, bitsStr] = cidr.split('/');
  const bits = Number(bitsStr);
  if (isIP(ip) === 4 && isIP(base) === 4) {
    if (bits === 0) return true;
    const mask = (0xffffffff << (32 - bits)) >>> 0;
    return (v4Int(ip) & mask) === (v4Int(base) & mask);
  }
  if (isIP(ip) === 6 && isIP(base) === 6) {
    const a = v6Big(ip); const b = v6Big(base);
    if (a === null || b === null) return false;
    const shift = BigInt(128 - bits);
    return (a >> shift) === (b >> shift);
  }
  return false;
}
/* loopnight42: a v4-mapped spelling (::ffff:104.16.1.1, hex form
   ::ffff:6810:101) is the same address — nginx/Node dual-stack
   peers spell hops this way, but the CF/infra checks only matched
   the plain v4 form, so the mapped CF edge became the "client"
   bucket for everyone behind it and mapped private hops were
   never recognised as infra. Unwrap before classifying; clientIp
   also returns the unwrapped form so one client keeps one bucket
   however the chain spelled it. */
export function unwrapMappedV4(ip) {
  const s = String(ip || '').toLowerCase().split('%')[0];
  if (isIP(s) !== 6) return s;
  const n = v6Big(s);
  if (n === null || (n >> 32n) !== 0xffffn) return s;
  const v4 = Number(n & 0xffffffffn);
  return `${(v4 >>> 24) & 255}.${(v4 >>> 16) & 255}.${(v4 >>> 8) & 255}.${v4 & 255}`;
}
export const isCloudflareIp = (rawIp) => {
  const ip = unwrapMappedV4(rawIp);
  return (isIP(ip) === 4 ? CF_V4 : isIP(ip) === 6 ? CF_V6 : []).some((c) => inCidr(ip, c));
};

export function isLoopbackIp(ip) {
  const a = String(ip || '').toLowerCase().split('%')[0];
  if (isIP(a) === 4) return Number(a.split('.')[0]) === 127;
  if (isIP(a) === 6) {
    /* loopnight31: expanded/mapped spellings (0:0:…:1,
       ::ffff:7f00:1) are loopback too — string equality missed
       them wherever a peer/header spelled the address out. */
    const n = v6Big(a);
    if (n === 1n) return true;
    if (n !== null && (n >> 32n) === 0xffffn) return Number((n >> 24n) & 0xffn) === 127;
  }
  return false;
}
// Infra hops we operate: loopback, RFC1918, CGNAT/Tailscale, ULA, link-local.
function isInfraIp(rawIp) {
  const ip = unwrapMappedV4(rawIp); /* loopnight42 */
  if (isLoopbackIp(ip)) return true;
  if (isIP(ip) === 4) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254);
  }
  if (isIP(ip) === 6) {
    const s = ip.toLowerCase();
    return /^f[cd]/.test(s) || /^fe[89ab]/.test(s);
  }
  return false;
}

export function clientIp(req) {
  const remote = String(req?.socket?.remoteAddress || '');
  /* loopnight31: some proxies append ip:port (or [v6]:port / zone
     ids). Filtering those entries OUT shifted the chain: a spoofed
     first hop became the 'client' when the true client entry
     carried a port. Normalize each hop instead of dropping it. */
  const xff = String(req?.headers?.['x-forwarded-for'] || '')
    .split(',').map((s) => {
      let v = s.trim().toLowerCase();
      const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(v);
      if (bracket) v = bracket[1];
      else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(':'));
      return v.split('%')[0];
    }).filter((s) => isIP(s));
  if (!xff.length) return unwrapMappedV4(remote); /* loopnight42 */
  const last = xff[xff.length - 1];
  if (xff.length >= 2 && (isCloudflareIp(last) || isInfraIp(last))) {
    return unwrapMappedV4(xff[xff.length - 2]);
  }
  return unwrapMappedV4(last);
}

// /internal/* faces are loopback-only by design, but nginx proxies the
// public internet to the same loopback listener, so a loopback peer
// alone proves nothing. A request that arrived through a proxy carries
// forwarding headers naming a non-loopback client; direct internal
// callers (framework/TG/ext on this host) send none. Capability-path
// faces (/bw-search, /bw-market) are intentionally public and are NOT
// gated by this rule.
export function internalBlocked(req) {
  const remote = String(req?.socket?.remoteAddress || '');
  if (!isLoopbackIp(remote)) return true;
  const h = req?.headers || {};
  /* loop121: presence, not truthiness — an empty X-Forwarded-For, a
     Forwarded-only or X-Forwarded-Host/Proto-only proxied request
     read as "direct" and passed the internal gate. Direct internal
     callers (framework/TG/ext on this host) send none of these. */
  const proxied = ['x-forwarded-for', 'x-real-ip', 'cf-connecting-ip',
    'forwarded', 'x-forwarded-host', 'x-forwarded-proto', 'x-forwarded-port']
    .some((k) => k in h);
  if (!proxied) return false;
  /* loopnight31: forwarding headers WITHOUT XFF (a vhost that sets
     only X-Real-IP/CF-Connecting-IP) left clientIp() = the loopback
     peer, so a public proxied request passed the internal gate.
     Direct internal callers send no forwarding headers at all. */
  if (!h['x-forwarded-for']) return true;
  /* loopnight35: an XFF header with no valid IP hop at all (garbage
     only) made clientIp() fall back to the loopback peer, so a
     proxied request passed the internal gate. Forwarding headers
     present + no parseable hop = proxied, block. */
  const hops = String(h['x-forwarded-for']).split(',').map((s) => {
    let v = s.trim().toLowerCase();
    const bracket = /^\[([^\]]+)\](?::\d+)?$/.exec(v);
    if (bracket) v = bracket[1];
    else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(v)) v = v.slice(0, v.lastIndexOf(':'));
    return v.split('%')[0];
  }).filter((s) => isIP(s));
  if (!hops.length) return true;
  /* loop121: a single XFF hop naming loopback proves nothing — a
     passthrough vhost (or any proxy that forwards instead of
     appending) lets a public caller spell it verbatim, and it is
     indistinguishable from nginx appending a loopback peer. The
     proven form is [loopback, trustedProxy] (the trusted hop
     appended the loopback client itself); direct callers send no
     forwarding headers at all and never reach here. */
  if (hops.length < 2) return true;
  return !isLoopbackIp(clientIp(req));
}

// Bound an abuse-tracking Map: sweep expired entries first, then evict
// oldest-inserted until at cap. Callers refresh insertion order on
// update (delete+set) so eviction is least-recently-touched first.
export function capMap(map, cap, isExpired) {
  if (map.size <= cap) return;
  if (isExpired) {
    for (const [k, v] of map) if (isExpired(v)) map.delete(k);
  }
  for (const k of map.keys()) {
    if (map.size <= cap) break;
    map.delete(k);
  }
}
