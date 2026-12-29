// Region layer (finalized 2026-11-11):
// - Host shapes: international sites have no prefix (home/auth/bute/help/shop/hq.botswork.me; the bare domain = home);
//   CN sites carry the cn. prefix (cn.<site>.botswork.me); cn.botswork.me itself is a region-routing springboard, not any site's homepage;
//   HQ exception: one global entry at hq.botswork.me; there is no cn.hq (cn.hq.* always redirects to hq.).
// - Region is determined by IP: production uses Cloudflare's CF-IPCountry header; local/test can inject the X-Test-Region header
//   (only when cfg.allowTestRegion is explicitly enabled — production default off, the header is then ignored entirely) or
//   the regionOverride config. Precedence: X-Test-Region (gated) > regionOverride > CF-IPCountry > default international.
// - No region switcher inside the sites; anti-bypass is enforced per site at the server layer (see enforceRegion in server.js).

export const SITES = ['home', 'chat', 'auth', 'bute', 'docs', 'api', 'community', 'help', 'shop', 'hq', 'app', 'plugin'];
// T-117 alias (design section 4.1, plan B): the store's public hostname was renamed shop -> store on the CF side.
// The internal site key stays 'shop' (routes / CSRF / rate-limit buckets / i18n namespace all key on it, zero change);
// 'store' is only a host alias resolving to the 'shop' site, and hostFor('shop', ...) emits the store. hostname.
const HOST_SITE = { '': 'home', www: 'home', home: 'home', auth: 'auth', bute: 'bute', help: 'help', hq: 'hq', chat: 'chat', shop: 'shop', store: 'shop', docs: 'docs', api: 'api', community: 'community', app: 'app', plugin: 'plugin' };

const ownSite = (label) => (Object.hasOwn(HOST_SITE, label) ? HOST_SITE[label] : null); /* loopnight31 */
const normHost = (host) => String(host || '').toLowerCase().trim().replace(/\.+$/, ''); /* loopnight31: trailing-dot FQDN is the same host */
/* loopnight78: Node's HTTP parser accepts almost anything in Host
   ('a;b.com', 'x; script-src *', quotes, slashes). loopnight24
   pinned rootOfHost/siteUrl, but server.js selfOrigin still
   interpolated the raw header into canonical/hreflang, the space
   page's CSP connect-src (directive injection via ';'), download
   link URLs and the TG open-app button. Validate the shape —
   hostname labels / IPv4 / bracketed IPv6, optional sane port —
   and return the normalized form, or '' when it is not a host at
   all. Valid off-family hosts (preview mirror, loopback harness)
   keep working exactly as before. */
export function safeHostHeader(host) {
  const raw = String(host || '').trim().toLowerCase();
  if (!raw || raw.length > 300) return '';
  const portOk = (p) => p === undefined || (/^\d{1,5}$/.test(p) && Number(p) >= 1 && Number(p) <= 65535);
  const v6 = /^\[([0-9a-f:]+(?:\.\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})?)\](?::(\d+))?$/.exec(raw);
  if (v6) {
    if (!v6[1].includes(':') || !portOk(v6[2])) return '';
    try { new URL(`http://[${v6[1]}]`); } catch { return ''; }
    return `[${v6[1]}]${v6[2] ? `:${Number(v6[2])}` : ''}`;
  }
  const m = /^([a-z0-9_.-]+)(?::(\d+))?$/.exec(raw);
  if (!m || !portOk(m[2])) return '';
  const name = m[1].replace(/\.+$/, '');
  if (!name || name.length > 253 || name.startsWith('.') || name.includes('..')) return '';
  const labels = name.split('.');
  if (!labels.every((l) => /^[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?$/.test(l))) return '';
  if (/^\d+\.\d+\.\d+\.\d+$/.test(name) && !name.split('.').every((o) => Number(o) <= 255 && String(Number(o)) === o)) return ''; /* leading-zero octets are octal to URL parsers */
  return `${name}${m[2] ? `:${Number(m[2])}` : ''}`;
}
export function rootOfHost(host, rootDomain) {
  const h = normHost(host).split(':')[0];
  const root = String(rootDomain || 'botswork.me').toLowerCase();
  if (!h || h === 'localhost' || /^\d+\.\d+\.\d+\.\d+$/.test(h)) return root;
  if (h === root || h.endsWith('.' + root)) return root;
  /* loopnight24: an unknown Host used to become its own root
     ('evil.co.uk' -> root 'co.uk'), so canonical/OG/sitemap and the
     shop/hq/app/plugin links were minted under a domain the
     requester chose — cache/SEO poisoning for anyone who can get a
     crafted Host to the origin. The page may still render (preview
     mirrors), but every absolute URL pins to the configured root. */
  return root;
}

// Parse Host -> { site, prefix, isRoot, isGate, isWww, local }
// site=null means an unregistered subdomain (404 fallback).
export function parseHost(host, rootDomain) {
  /* loopnight31: strip port without mangling bracketed IPv6, and
     treat a trailing dot as the same host (auth.botswork.me. used
     to fall into the unknown-root guess). */
  const rawHost = normHost(host);
  const h = rawHost.startsWith('[') ? rawHost.slice(1, rawHost.indexOf(']') > 0 ? rawHost.indexOf(']') : undefined)
    : rawHost.split(':')[0];
  const root = String(rootDomain || 'botswork.me').toLowerCase();
  if (!h || h === 'localhost' || h === '::1' || /^\d+\.\d+\.\d+\.\d+$/.test(h)) {
    return { site: 'home', prefix: false, isRoot: false, isGate: false, isWww: false, local: true };
  }
  if (h === root) return { site: 'home', prefix: false, isRoot: true, isGate: false, isWww: false, local: false };
  if (h === 'cn.' + root) return { site: 'gate', prefix: true, isRoot: false, isGate: true, isWww: false, local: false };
  if (h.endsWith('.' + root)) {
    const labels = h.slice(0, -(root.length + 1)).split('.');
    if (labels[0] === 'cn') {
      if (labels.length === 2 && ownSite(labels[1]) && labels[1] !== 'www') {
        return { site: ownSite(labels[1]), prefix: true, isRoot: false, isGate: false, isWww: false, local: false };
      }
      return { site: null, prefix: true, isRoot: false, isGate: false, isWww: false, local: false };
    }
    if (labels.length === 1) {
      const site = ownSite(labels[0]); /* loopnight31: 'constructor' label returned the Object constructor as site */
      return { site, prefix: false, isRoot: false, isGate: false, isWww: labels[0] === 'www', local: false };
    }
    return { site: null, prefix: false, isRoot: false, isGate: false, isWww: false, local: false };
  }
  // Unknown root domain (custom domain for local integration): guess the subdomain from the first label (legacy behavior carried over)
  const first = h.split('.')[0];
  return { site: ownSite(first) ?? 'home', prefix: false, isRoot: false, isGate: false, isWww: first === 'www', local: false };
}

// Legacy-export compatibility: take only the site name
export function siteOfHost(host, rootDomain) {
  return parseHost(host, rootDomain).site;
}

const normRegion = (v) => {
  const s = String(v || '').trim().toLowerCase();
  if (s === 'cn' || s === 'china') return 'cn';
  if (s === 'intl' || s === 'global' || s === 'international') return 'intl';
  return null;
};

// Decide the visitor's region: 'cn' | 'intl'
export function detectRegion(req, cfg) {
  if (cfg?.allowTestRegion) {
    const test = normRegion(req?.headers?.['x-test-region']);
    if (test) return test;
  }
  const override = normRegion(cfg?.regionOverride);
  if (override) return override;
  const cc = String(req?.headers?.['cf-ipcountry'] || '').trim().toUpperCase();
  if (cc) return cc === 'CN' ? 'cn' : 'intl';
  return 'intl';
}

// The hostname of a site in a given region (no protocol). home: international shape = bare domain, CN shape = cn.home.; hq never has a prefix.
// T-117: the shop site's public label is 'store' (see HOST_SITE note); every generated link / region redirect therefore points at store.,
// while the old shop. hostname keeps resolving to the same site and is 301'd to store. at the deployment layer.
export function hostFor(site, region, rootDomain) {
  const root = String(rootDomain || 'botswork.me').toLowerCase();
  if (site === 'hq') return `hq.${root}`;
  const label = site === 'shop' ? 'store' : site;
  if (region === 'cn') return `cn.${label}.${root}`;
  return site === 'home' ? root : `${label}.${root}`;
}

// WS upgrade same-origin check (T-74, CSWSH defense): browser WebSocket handshakes always carry an Origin,
// whose host must match the request Host character-for-character (this site routes multiple subdomains by Host, so the comparison is against this request's own
// Host; no domain is hard-coded). A missing or unparseable Origin always counts as a mismatch — this site's legitimate WS
// clients are all browsers (always with Origin); non-browser clients must supply their own Origin to connect.
export function originMatchesHost(req) {
  const origin = req?.headers?.origin;
  if (!origin) return false;
  let parsed;
  try { parsed = new URL(String(origin)); } catch { return false; }
  /* loopnight31: scheme must be http(s) (a file:/ws: Origin with a
     matching host string is not a browser page origin), and the
     comparison ignores case, a trailing dot, and the scheme's
     default port on either side (Origin omits :443, Host may not). */
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  const canon = (hostPort, scheme) => {
    let v = String(hostPort || '').toLowerCase().trim().replace(/\.+$/, '');
    const def = scheme === 'https:' ? ':443' : ':80';
    if (v.endsWith(def)) v = v.slice(0, -def.length);
    return v.replace(/\.+$/, '');
  };
  return canon(parsed.host, parsed.protocol) === canon(req?.headers?.host, parsed.protocol)
    && canon(parsed.host, parsed.protocol) !== '';
}
