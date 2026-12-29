// botswork-sites main service: zero-dependency Node, routing multiple subdomains by Host.
// Sites: home (including bare domain/www) / auth / bute / help / hq / chat / shop; CN shapes carry the cn. prefix;
// cn.<root domain> is a region-routing springboard; region is determined by IP (CF-IPCountry) and every site force-checks region against bypass.
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { readFileSync, createReadStream, statSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { loadConfig, publicProto } from './config.js';
import { openDb, purgeExpiredDeletions, purgeExpiredCredentials, audit } from './db.js';
import { getSessionUser, markSessionCookieIssued } from './auth.js';
import { parseHost, detectRegion, hostFor, rootOfHost, safeHostHeader } from './region.js'; /* loopnight78 */
import { TARGETS, segForLang, langForSeg, pathFor, ownerOf, apiOwnerOf, targetForSite, parsePathStyle, rewriteRootUrl, rewriteHtmlLinks } from './pathmap.js';
import { homePage, pricingPage } from './pages-home.js';
import { appsPage } from './pages-apps.js';
import { modulesPage } from './pages-modules.js';
import { authRoutes } from './pages-auth.js';
import { subRoutes } from './pages-subscription.js';
import { walletRoutes } from './pages-wallet.js';
import { shopOrderRoutes } from './pages-shop-order.js';
import { chatRoutes } from './pages-chat.js';
import { hqRoutes } from './hq.js';
import { applyDbSettings } from './settings.js';
import { shopRoutes } from './shop.js';
import { butePage, helpPage, unregisteredHostPage, buildManifest, loadStatus, startStatusWriter } from './pages-sites.js';
import { serveDownload, serveUpdateFile } from './downloads.js';
import { docsPage } from './pages-docs.js';
import { connectPage } from './pages-connect.js';
import { apiLandingPage } from './pages-api.js';
import { communityRoutes } from './pages-community.js';
import { groupRoutes } from './pages-groups.js';
import { dmRoutes } from './pages-dm.js';
import { appRoutes, registerTgWebhook, handleAppUpload, handleAppWorkspaceUpload } from './pages-app.js';
import { pluginRoutes } from './pages-plugin.js';
import { createTgNotifier, handleViewerUpgrade, createTgInternal, TG_INTERNAL_PREFIX } from './tg-bridge.js';
import { writeGatewayConfig, createTgGatewayStatusPoller } from './tg-gateway.js';
import { GroupHub, handleGroupUpgrade } from './ws.js';
import { unreadAnnCount, expireReportEvidence } from './community.js';
import { expireMailbox } from './e2ee.js';
import { cleanupPoolUsage } from './pool-attribution.js';
import { applyRetentionSweep } from './user-prefs.js'; // loopnight4 user retention policies
import { page, ASSET_V, CSS_V, noindexErrorHtml } from './chrome.js'; /* loop143 */
import { isLang, normalizeLang, pick, negotiateLang } from './i18n.js'; /* loop59 */
import { csrfIssue, csrfValid, csrfRequired } from './csrf.js';
import { handleByokProxy, PROXY_PATH } from './proxy.js';
import { handleHosted, HOSTED_PREFIX } from './hosted.js';
import { spaceBySlug, canViewSpace, spaceToken, spaceData } from './spaces.js';
import { handleChatShareApi } from './chat-share.js';
import { createAppApi, APP_API_PREFIX } from './app-api.js';
import { createQrApi, QR_API_PREFIX } from './qr-login.js';
import { createQuickLoginApi, QUICK_API_PATHS, quickLoginRoutes } from './quick-login.js';
import { createShopInternal, SHOP_INTERNAL_PREFIX } from './shop-internal.js';
import { createExtAppsInternal, EXT_APPS_INTERNAL_PREFIX } from './ext-apps.js';
import { createBillingInternal, BILLING_INTERNAL_PREFIX } from './billing-internal.js';
import { createFactsInternal, FACTS_INTERNAL_PREFIX } from './facts-internal.js';
import { createTrendsInternal, TRENDS_INTERNAL_PREFIX } from './trends-internal.js';
import { oauthRoutes } from './pages-oauth.js';
import { createExtInternal, EXT_INTERNAL_PREFIX } from './ext-internal.js';
import { createPluginInternal, PLUGIN_INTERNAL_PREFIX } from './plugin-hosted.js';
import { createSearchProxy, SEARCH_PROXY_PREFIX } from './search-proxy.js';
import { createMarketInternal, MARKET_INTERNAL_PREFIX } from './market-internal.js';
import { createCreemWebhook, CREEM_WEBHOOK_PATH } from './creem-webhook.js';
import { createWaffoWebhook, WAFFO_WEBHOOK_PATH } from './waffo-webhook.js';
import { createNowPaymentsWebhook, NOWPAYMENTS_WEBHOOK_PATH } from './nowpayments-webhook.js';
import { gzip, brotliCompress, constants as ZLIB_CONSTANTS } from 'node:zlib';
import { clientIp, internalBlocked, capMap } from './client-ip.js';

const GZ_CACHE = new Map();
const BR_CACHE = new Map();
/* perf1 (2026-12-19): shell assets are brotli-q11 precompressed in the
   background after listen (async zlib = libuv threadpool, event loop
   never blocks; sequential so the pool is not saturated). q11 is ~11%
   smaller than the on-demand q6 on agent-chat.js (286581 -> ~254502)
   but takes ~4.9s of CPU, so it must never run synchronously or on
   the request path. On-demand misses compress async at q6 and only
   fill an empty cache slot, so they never overwrite a q11 entry.
   Cache keys mirror the static handler: path + ':' + mtimeMs + ':' + size. */
/* loopcont30: canonical-static test for the segment redirect —
   same allowlist shape as the static handler below. */
const STATIC_ASSET_RE30 = /^\/(app-version\.json|desktop-version\.json|BotWork-[0-9.]+\.apk|BotWork-[0-9.]+-win32-x64\.zip|app\.css|app\.js|ui\.js|bw-motion\.js|agent-chat\.js|sheet\.js|group-chat\.js|miniapp\.js|e2ee-core\.js|e2ee-dm\.js|morph\.js|navfollow\.js|paste-md\.js|bw-group\.js|phase1a\.js|phase45\.js|phase69\.js|spaces\.js|four-surfaces\.js|ext-apps\/(?:gms\/)?[A-Za-z0-9.-]+\.apk|composer-segments\.js|voice-call\.js|p0-panels\.js|season-fx\.js|v2\.js|nav-registry\.js|connectors\.js|market\.js|qr\.js|logo\.jpg|sw\.js|pwa\.webmanifest|icon-192\.png|icon-512\.png|icon-512-maskable\.png|icon-180\.png|icon-192-v2\.png|icon-512-v2\.png|icon-512-maskable-v2\.png|icon-180-v2\.png|app-icons\/(?:mlf-ai|life-browser|life-browser-dark|cloud-space|egame|windows)\.png|pimg\/placeholder\.svg|pimg\/(?:brands|og|pay)\/[a-z0-9-]+\.(?:svg|jpg|png))$/;
const PREWARM_ASSETS = ['/agent-chat.js', '/app.css', '/ui.js', '/spaces.js', '/phase1a.js', '/v2.js', '/p0-panels.js', '/miniapp.js', '/app.js', '/sheet.js', '/morph.js', '/bw-motion.js', '/nav-registry.js', '/connectors.js', '/group-chat.js', '/bw-group.js', '/phase45.js', '/phase69.js', '/composer-segments.js', '/voice-call.js', '/four-surfaces.js', '/market.js', '/e2ee-core.js', '/e2ee-dm.js', '/navfollow.js', '/paste-md.js'];
function prewarmStaticCompression(root) {
  (async () => {
    for (const path of PREWARM_ASSETS) {
      try {
        const file = join(root, 'public', path.slice(1));
        const fst = statSync(file);
        const cacheKey = path + ':' + fst.mtimeMs + ':' + fst.size;
        if (BR_CACHE.has(cacheKey)) continue;
        let data = await readFile(file);
        if (path === '/app.css') data = Buffer.from(stripCssComments(data.toString('utf8')));
        if (data.length <= 1024) continue;
        const br = await new Promise((resolve, reject) =>
          brotliCompress(data, { params: { [ZLIB_CONSTANTS.BROTLI_PARAM_QUALITY]: 11 } }, (e, out) => (e ? reject(e) : resolve(out))));
        BR_CACHE.set(cacheKey, br);
      } catch { /* asset absent/unreadable: on-demand path still serves it */ }
    }
  })().catch(() => {});
}

// VPS collector token file (previously served publicly from the SA static directory; after SA's retirement this site serves it, filename unchanged)
export const COLLECTOR_FILE = 'm-5ddf9618ba3248890cf481d9.json';

export { siteOfHost } from './region.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8', '.apk': 'application/vnd.android.package-archive' };

// RFC 9116 security contact file. Contact channels are the site's existing
// public ones only (the Telegram channel from the footer socials and the
// help page); no mailbox is published here that is not already public.
function securityTxt(root) {
  return `# Bot Work security contact
Contact: https://t.me/botwork_Official
Contact: https://${root}/help/en-US/
Preferred-Languages: en, zh
Canonical: https://${root}/.well-known/security.txt
Expires: 2027-11-20T00:00:00.000Z
`;
}

// Sitemap of the real public pages only (each entry reconciled with the
// route tables: home/modules, chat AI public page, docs five pages, api
// landing, bute, community, help, account + legal, storefront + order
// lookup). The chat /agent surface is sign-in-gated (303 to account when
// signed out) and stays out, as do HQ (admin) and app (Mini App entry).
// Canonical en-US shapes.
function sitemapXml(proto, root, reviewHide = false) {
  const seg = 'en-US';
  const bare = `${proto}://${root}`;
  const urls = [
    `${bare}/home/${seg}/`, `${bare}/home/${seg}/modules`, `${bare}/home/${seg}/pricing`,
    `${bare}/chat/${seg}/ai`,
    `${bare}/docs/${seg}/`, `${bare}/docs/${seg}/guide`, `${bare}/docs/${seg}/dev`, `${bare}/docs/${seg}/api`, `${bare}/docs/${seg}/quota`,
    `${bare}/api/${seg}/`,
    `${bare}/bute/${seg}/`,
    `${bare}/community/${seg}/`,
    `${bare}/help/${seg}/`,
    `${bare}/account/${seg}/`, `${bare}/account/${seg}/terms`, `${bare}/account/${seg}/privacy`,
    `${bare}/apps/${seg}/`,
    // loop141: the store is login-visible only (anonymous 404, public
    // discovery hidden) in every mode, not just review-hide — its URLs
    // never belong in the sitemap a crawler is handed.
  ];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map(u => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`;
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const raw = part.slice(i + 1).trim();
    /* loopnight12: decodeURIComponent('%zz') throws URIError — one
       malformed cookie (set by anything on a sibling subdomain)
       500ed every page for that browser. Keep the raw value, like
       app-api/qr-login already did. */
    try { out[part.slice(0, i).trim()] = decodeURIComponent(raw); }
    catch { out[part.slice(0, i).trim()] = raw; }
  }
  return out;
}
/* loopnight12: Accept-Encoding q values were ignored — a client
   sending "gzip;q=0" (explicitly refusing gzip) still got gzip.
   Exact token wins over *, q=0 means not acceptable. */
function encodingQ(header, token) {
  let star = null;
  for (const part of String(header || '').split(',')) {
    const seg = part.trim().split(';');
    const name = (seg[0] || '').trim().toLowerCase();
    if (!name) continue;
    let q = 1;
    for (const prm of seg.slice(1)) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/.exec(prm);
      if (m) q = Math.min(1, Math.max(0, parseFloat(m[1]) || 0));
    }
    if (name === token) return q;
    if (name === '*') star = q;
  }
  return star != null ? star : 0;
}
function acceptsEncoding(header, token) { return encodingQ(header, token) > 0; }
/* loopnight41: q was only a refusal gate — "gzip;q=1, br;q=0.1" still
   got br. Pick the higher-q coding; ties keep the br preference. */
function preferredEncoding(header) {
  const br = encodingQ(header, 'br'), gz = encodingQ(header, 'gzip');
  if (br <= 0 && gz <= 0) return '';
  return gz > br ? 'gzip' : 'br';
}
function etagMatches(header, etag) {
  if (!header || !etag) return false;
  return String(header).split(',').some((t) => {
    const v = t.trim().replace(/^W\//, '');
    return v === '*' || v === etag;
  });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  /* loopnight18: byte cap without a time cap let a trickling body
     hold the handler until the 300s requestTimeout. 64KB in 60s. */
  const deadline = setTimeout(() => { try { req.destroy(new Error('body timeout')); } catch { /* gone */ } }, 60000);
  try {
    for await (const c of req) { size += c.length; if (size > 64 * 1024) throw new Error('body too large'); chunks.push(c); }
  } finally { clearTimeout(deadline); }
  const raw = Buffer.concat(chunks).toString('utf8');
  if (String(req.headers['content-type'] || '').includes('application/json')) {
    /* loopnight13: JSON 'null'/'"x"'/123 spread into index keys or
       vanish; a form body is a plain object or it is empty. */
    try { const v = JSON.parse(raw || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; }
  }
  return Object.fromEntries(new URLSearchParams(raw));
}

// Simple rate limiting for sign-in / code-issuing endpoints: after 10 failures from the same IP within 10 minutes, briefly reject.
// Failure buckets are keyed by surface (T-73): auth/hq/shop-lookup each get their own bucket — same policy, no cross-contamination
// (an IP spraying auth sign-ins must not lock out shop order lookup as collateral, and vice versa; both availability and brute-force defense matter).
const attempts = new Map();
const ATTEMPTS_CAP = 10000;
let attemptsSweptAt = 0;
function sweepAttempts(now) {
  if (now - attemptsSweptAt < 60000 && attempts.size <= ATTEMPTS_CAP) return;
  attemptsSweptAt = now;
  capMap(attempts, ATTEMPTS_CAP, (rec) => now - rec.first > 10 * 60 * 1000);
}
function rateLimited(ip, bucket = 'auth') {
  const now = Date.now();
  const key = `${bucket}|${ip}`;
  const rec = attempts.get(key);
  if (!rec) return false;
  if (now - rec.first > 10 * 60 * 1000) { attempts.delete(key); return false; }
  return rec.count >= 10;
}
function noteAttempt(ip, failed, bucket = 'auth') {
  const key = `${bucket}|${ip}`;
  /* loopnight30: a success wiped the HQ failure bucket — anyone
     holding one valid HQ credential step (or alternating a known
     password with guesses at the other factor) reset the counter
     at will. HQ failures now only age out of the 10-minute window;
     auth/shop keep the forgiving reset for shared addresses. */
  if (!failed) { if (bucket !== 'hq') attempts.delete(key); return; }
  const now = Date.now();
  const rec = attempts.get(key) || { first: now, count: 0 };
  rec.count += 1;
  attempts.delete(key); attempts.set(key, rec); // refresh eviction order
  sweepAttempts(now);
}
// loopfix8 internal-face abuse accounting (see the /internal gate in
// createApp): proxied probes are audited at most once a minute per
// face+source so the audit log itself cannot be flooded; secret
// failures lock a face+source after 60 in 10 minutes for 10 minutes.
const internalProbes = new Map(); // key -> last audit ts
const internalSecretFails = new Map(); // key -> {first,count,lockedUntil}
const internalFaceOf = (path) => path.split('/').slice(0, 3).join('/');
function noteInternalProbe(db, path, src) {
  const key = `${internalFaceOf(path)}|${src}`;
  const now = Date.now();
  if (now - (internalProbes.get(key) || 0) < 60000) return;
  internalProbes.delete(key); internalProbes.set(key, now);
  capMap(internalProbes, 10000, (ts) => now - ts > 3600000);
  try { audit(db, 'internal-gate', 'internal_public_probe', `face=${internalFaceOf(path)} ip=${src}`); } catch { /* audit never breaks the gate */ }
}
function internalSecretLocked(path, src) {
  const rec = internalSecretFails.get(`${internalFaceOf(path)}|${src}`);
  return Boolean(rec && rec.lockedUntil > Date.now());
}
function noteInternalSecretFailure(db, path, src) {
  const key = `${internalFaceOf(path)}|${src}`;
  const now = Date.now();
  let rec = internalSecretFails.get(key);
  if (!rec || now - rec.first > 10 * 60 * 1000) rec = { first: now, count: 0, lockedUntil: 0 };
  rec.count += 1;
  if (rec.count >= 60 && rec.lockedUntil <= now) {
    rec.lockedUntil = now + 10 * 60 * 1000;
    rec.count = 0; rec.first = now;
    try { audit(db, 'internal-gate', 'internal_secret_lock', `face=${internalFaceOf(path)} ip=${src}`); } catch { /* audit never breaks the gate */ }
  }
  internalSecretFails.delete(key); internalSecretFails.set(key, rec);
  capMap(internalSecretFails, 10000, (r) => now - r.first > 3600000 && r.lockedUntil <= now);
}
/* loopcont23: credential-bearing account posts (change password,
   email-change code, account deletion) join the same per-IP failure
   bucket — step-up password guesses must not be unlimited. */
const RATE_PATHS = new Set(['/login', '/register/code', '/register/verify', '/forgot', '/forgot/verify', '/hq/login', '/init', '/order', '/order/after-sale', '/order/cancel-order', '/order/pay-balance', '/account/password', '/account/email/code', '/account/delete']);
// HQ sign-in-surface rate-limit set (T-73 S-4 added failure counting for /2fa and /login: previously the pre-check existed but counting was not wired,
// so /2fa allowed unlimited code attempts; now it follows the /init policy — failure redirects containing error= count into the same-IP bucket)
const HQ_RATE_PATHS = new Set(['/login', '/init', '/2fa']);

// Server-rendered POST forms get CSRF hidden fields injected uniformly (T-73 S-1): handled at the ctx.html exit,
// covering every page template with zero template changes; forms whose method is not post (GET searches, JS-taken-over shell forms) are not injected,
// so tokens never leak into URLs or disturb client-side serialization.
// —— Preview prefix (/deta test surface, 2026-11-23): outbound half.
// Inbound, the request handler strips cfg.previewPrefix before every
// site layer; outbound, root-relative URLs in rendered HTML gain the
// prefix back at the single ctx.html exit, redirects at ctx.redirectTo,
// and window.BW_BASE tells client JS to prefix its own fetch/WS URLs
// the same way. Only href/src/action attributes are rewritten — the
// same conservative surface as rewriteHtmlLinks (no text content, no
// already-absolute or protocol-relative URLs, no double-prefixing).
/* loopfix4 perf: strip CSS comments at serve time (app.css carries
   ~98KB of them; file on disk untouched). String-aware scanner:
   comment markers inside quoted strings are preserved verbatim. */
function stripCssComments(css) {
  let out = '', i = 0, q = null;
  while (i < css.length) {
    const ch = css[i], nx = css[i + 1];
    if (q) {
      out += ch;
      if (ch === '\\') { out += nx || ''; i += 2; continue; }
      if (ch === q) q = null;
      i++; continue;
    }
    if (ch === '"' || ch === "'") { q = ch; out += ch; i++; continue; }
    if (ch === '/' && nx === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 2;
      continue;
    }
    out += ch; i++;
  }
  return out;
}
function prefixRootUrls(html, prefix) {
  return html.replace(/\b(href|src|action)="(\/[^"]*)"/g, (m, attr, url) => {
    if (url.startsWith('//')) return m; // protocol-relative: another origin's business
    if (url === prefix || url.startsWith(`${prefix}/`)) return m; // never double-prefix
    return `${attr}="${prefix}${url}"`;
  });
}
function injectPreviewBase(html, prefix) {
  const tag = `<script>window.BW_BASE=${JSON.stringify(prefix)}</script>`;
  const i = html.indexOf('<head>');
  return i === -1 ? tag + html : html.slice(0, i + 6) + tag + html.slice(i + 6);
}

function injectCsrfFields(body, token) {
  if (!token) return body;
  return body.replace(/<form\b[^>]*>/gi, (tag) =>
    /method\s*=\s*["']?post/i.test(tag) ? `${tag}<input type="hidden" name="_csrf" value="${token}">` : tag);
}

export function createApp(cfgOverrides = {}) {
  const cfg = loadConfig(cfgOverrides);
  const db = openDb(cfg.dbPath);
  // Group-chat realtime Hub (phase 2): in-process singleton, shared by the HTTP handling surface (kicks) and WS broadcasts.
  const hub = new GroupHub(db);
  // Credentials stored via the HQ official settings surface overwrite the effective config (DB takes precedence over config.json)
  applyDbSettings(db, cfg);
  // T-194: codeHmacKey is the root secret for the CSRF tokens, e-mail
  // codes, human-check, shop and download-link HMACs. When it is empty
  // every one of those surfaces silently falls back to a per-process
  // random secret — and the next restart invalidates every open page
  // (this is exactly how a routine deploy once killed in-flight chats
  // with a bogus "credentials invalid" error). Never let that pass
  // unnoticed again: shout at boot.
  if (!cfg.codeHmacKey) {
    console.error('[botswork-sites] WARNING: codeHmacKey is NOT configured — CSRF/code/link HMACs are per-process random and will break on every restart. Set codeHmacKey in config.json.');
  }
  // Real deletion when the account-deletion cooling-off period expires: scan once at startup, then hourly (simple implementation, in-process)
  /* loopnight23: one shared try meant the first throwing job (a
     poison row, a not-yet-created table) silently cancelled every
     later job that hour — and every hour after, forever. Isolate
     each job; a failure is logged with its name and the rest run. */
  const sweep = () => {
    const jobs = [
      ['purgeExpiredDeletions', () => purgeExpiredDeletions(db)],
      ['purgeExpiredCredentials', () => purgeExpiredCredentials(db)], /* loopnight19 */
      ['expireReportEvidence', () => expireReportEvidence(db, Date.now())],
      ['expireMailbox', () => expireMailbox(db, Date.now())],
      ['cleanupPoolUsage', () => cleanupPoolUsage(db, Date.now())],
      ['applyRetentionSweep', () => applyRetentionSweep(db, Date.now())],
    ];
    for (const [name, job] of jobs) {
      try { job(); } catch (e) { console.error(`[botswork-sites] sweep job ${name} failed`, e); }
    }
  };
  sweep();
  const timer = setInterval(sweep, 3600 * 1000);
  timer.unref?.();

  const handleShopInternal = createShopInternal({ db, cfg });
  const handleExtAppsInternal = createExtAppsInternal({ db, cfg });
  const handleBillingInternal = createBillingInternal({ db, cfg });
  const handleFactsInternal = createFactsInternal({ db, cfg });
  const handleTrendsInternal = createTrendsInternal({ db, cfg });
  const handleExtInternal = createExtInternal({ db, cfg });
  const handlePluginInternal = createPluginInternal({ db, cfg });
  const handleTgInternal = createTgInternal({ db, cfg });
  const handleSearchProxy = createSearchProxy({ cfg });
  const handleMarketInternal = createMarketInternal({ db, cfg });
  const handleCreemWebhook = createCreemWebhook({ db, cfg });
  const handleWaffoWebhook = createWaffoWebhook({ db, cfg });
  const handleNowPaymentsWebhook = createNowPaymentsWebhook({ db, cfg });
  const handleAppApi = createAppApi({ db, cfg });
  const handleQrApi = createQrApi({ db, cfg });
  const handleQuickLoginApi = createQuickLoginApi({ db, cfg });
  const server = createServer(async (req, res) => {
    const reqT0 = Date.now();
    try {
      // —— Security response headers (external-audit fix, 2026-11-20; moved to
      // the handler entrance loop144): applied at the single exit by wrapping
      // res.writeHead, so every surface (pages, JSON, statics, downloads,
      // streams, and the early-intercepted machine faces below) carries them
      // with no per-handler edits. A header a handler sets explicitly (via
      // setHeader or the writeHead argument) still wins. Two deliberate
      // limits: the Mini App surface (app.) is framed by the Telegram
      // client, so both frame-blocking headers are withheld there; HSTS is
      // asserted only when the public face is HTTPS. CSP ships Report-Only
      // — the pages rely on inline bootstrap scripts and there is no
      // violation collector yet, so enforcement waits until reports can be
      // observed.
      const secSite144 = parseHost(req.headers.host || '', cfg.rootDomain).site;
      const secHeaders = {
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
        'Permissions-Policy': 'camera=(self), microphone=(self), geolocation=(self), payment=(), usb=()', // mic/camera: chat voice + camera share need self; () silently broke getUserMedia (audit 2026-12-13)
        'Content-Security-Policy-Report-Only': "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data:; connect-src 'self' https: wss:;" + (secSite144 === 'app' ? '' : " frame-ancestors 'self';") + " base-uri 'self'; form-action 'self'",
      };
      if (publicProto(req) === 'https') secHeaders['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
      if (secSite144 !== 'app') secHeaders['X-Frame-Options'] = 'SAMEORIGIN';
      const rawWriteHead = res.writeHead.bind(res);
      res.writeHead = (status, ...rest) => {
        if (!res.headersSent) {
          for (const [k, v] of Object.entries(secHeaders)) if (!res.hasHeader(k)) res.setHeader(k, v);
          // T-144 B6 nav probe: HTML responses carry their server-side
          // render time as Server-Timing so the client probe can split
          // network wait from SSR (see BwNavProbe in public/app.js).
          try {
            const hdrs = rest.find((a) => a && typeof a === 'object' && !Array.isArray(a));
            const ct = (hdrs && (hdrs['Content-Type'] || hdrs['content-type'])) || res.getHeader('Content-Type') || '';
            if (String(ct).includes('text/html') && !res.hasHeader('Server-Timing')) {
              res.setHeader('Server-Timing', `ssr;dur=${Math.max(0, Date.now() - reqT0)}`);
            }
          } catch { /* a timing header never breaks a response */ }
        }
        return rawWriteHead(status, ...rest);
      };
      const url = new URL(req.url, 'http://internal');
      let path = url.pathname;
      /* loopnight13: a malformed % escape in the path (%zz, truncated
         UTF-8) made every route handler's decodeURIComponent throw
         URIError -> 500. One central check: undecodable path = 404,
         before any machine/site layer. Valid escapes (%2F, %25zz)
         decode fine and pass untouched. */
      try { decodeURIComponent(path); } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end('not found'); return;
      }
      // loopfix8: /internal/* is loopback-only, but nginx proxies the
      // public internet onto this same loopback listener — a proxied
      // request (forwarding headers naming a non-loopback client) gets
      // a plain 404 before any internal handler or secret check runs.
      // Direct loopback callers send no forwarding headers and are
      // unaffected. Repeated secret failures from one source are
      // counted from handler 401s; past the threshold the face closes
      // (404) for that source and the lock is audited once.
      if (path === '/internal' || path.startsWith('/internal/')) {
        const src = clientIp(req);
        if (internalBlocked(req)) {
          noteInternalProbe(db, path, src);
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); /* loopnight23 */
          res.end(JSON.stringify({ ok: false, error: 'not_found' }));
          return;
        }
        if (internalSecretLocked(path, src)) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); /* loopnight23 */
          res.end(JSON.stringify({ ok: false, error: 'not_found' }));
          return;
        }
        const origWriteHead = res.writeHead.bind(res);
        res.writeHead = (status, ...rest) => {
          if (status === 401) noteInternalSecretFailure(db, path, src);
          return origWriteHead(status, ...rest);
        };
      }
      // Shop internal JSON face (T3): the store Telegram gateway's machine surface. Intercepted
      // before every site layer (host parsing / region redirect / CSRF / sessions) because it
      // authenticates itself — loopback peer + shared-secret header, fail-closed when unconfigured
      // (src/shop-internal.js). It exists on the loopback listener only in practice: the process
      // binds 127.0.0.1 and the handler additionally requires a loopback peer.
      if (path === SHOP_INTERNAL_PREFIX || path.startsWith(`${SHOP_INTERNAL_PREFIX}/`)) {
        await handleShopInternal(req, res);
        return;
      }
      // External-apps internal face (framework tool -> catalog/actions):
      // same loopback + shared-secret discipline, fail-closed.
      if (path === EXT_APPS_INTERNAL_PREFIX || path.startsWith(`${EXT_APPS_INTERNAL_PREFIX}/`)) {
        await handleExtAppsInternal(req, res);
        return;
      }
      // Billing internal JSON face (subscription build): the AI gateway's subscription /
      // credits surface. Same self-authenticating discipline as the shop face above.
      if (path === BILLING_INTERNAL_PREFIX || path.startsWith(`${BILLING_INTERNAL_PREFIX}/`)) {
        await handleBillingInternal(req, res);
        return;
      }
      // Account-facts internal JSON face (body-completion B2): the AI
      // gateway fetches the per-account run facts assembled by the
      // website face's own function (src/facts-internal.js). Same
      // self-authenticating discipline as the billing face above.
      if (path === FACTS_INTERNAL_PREFIX || path.startsWith(`${FACTS_INTERNAL_PREFIX}/`)) {
        await handleFactsInternal(req, res);
        return;
      }
      // Trends internal JSON face (2026-12-19): the framework
      // trend_hot tool reads the Life 动态 trend pipeline here.
      // Same self-authenticating discipline as the facts face.
      if (path === TRENDS_INTERNAL_PREFIX || path.startsWith(`${TRENDS_INTERNAL_PREFIX}/`)) {
        await handleTrendsInternal(req, res);
        return;
      }
      // External-connections internal JSON face (A2A+MCP P0/P1): botwork-ext's
      // only path into the books. Same self-authenticating discipline as the
      // billing face above (loopback peer + shared secret, fail-closed).
      if (path === EXT_INTERNAL_PREFIX || path.startsWith(`${EXT_INTERNAL_PREFIX}/`)) {
        await handleExtInternal(req, res);
        return;
      }
      // TG identity internal face (gateway -> sites binding sync): same
      // self-authenticating discipline as the shop face above.
      if (path === TG_INTERNAL_PREFIX || path.startsWith(`${TG_INTERNAL_PREFIX}/`)) {
        await handleTgInternal(req, res);
        return;
      }
      // Plugin entitlement refresh face (narrow gate batch B): the framework
      // re-signs expired paid-plugin assertions here. Same self-authenticating
      // discipline as the shop face above.
      if (path === PLUGIN_INTERNAL_PREFIX || path.startsWith(`${PLUGIN_INTERNAL_PREFIX}/`)) {
        await handlePluginInternal(req, res);
        return;
      }
      // Search proxy face (framework web_search -> local SearXNG):
      // capability-path authenticated, fail-closed when unconfigured
      // (src/search-proxy.js). Before every site layer like the other
      // machine faces — the framework fetcher sends no cookies/CSRF.
      if (path === SEARCH_PROXY_PREFIX || path.startsWith(`${SEARCH_PROXY_PREFIX}/`)) {
        await handleSearchProxy(req, res);
        return;
      }
      // Plugin market directory face (T-176): capability-path
      // authenticated like the search proxy — serves the framework's
      // market client (catalog/entry/bundle) while reviewHide keeps
      // the human plugin pages hidden (src/market-internal.js).
      if (path === MARKET_INTERNAL_PREFIX || path.startsWith(`${MARKET_INTERNAL_PREFIX}/`)) {
        await handleMarketInternal(req, res);
        return;
      }
      // Creem webhook face (botpay P1): the one PUBLIC machine face —
      // Creem's servers POST subscription events here from the internet,
      // so it authenticates by HMAC signature over the raw body instead of
      // a loopback peer (src/creem-webhook.js), and 404s when no webhook
      // secret is configured. Before every site layer like the other
      // machine faces; reachable on any host of this process, the
      // registered URL is https://botswork.me/webhooks/creem.
      if (path === CREEM_WEBHOOK_PATH) {
        await handleCreemWebhook(req, res);
        return;
      }
      // Waffo webhook face (botpay dual-track): public like Creem's, but
      // authenticated by RSA-SHA256 signature against the platform's
      // Webhook Public Key (no shared secret exists in Waffo's design),
      // and 404s when no public key is configured. Registered URL is
      // https://botswork.me/webhooks/waffo.
      if (path === WAFFO_WEBHOOK_PATH) {
        await handleWaffoWebhook(req, res);
        return;
      }
      // NOWPayments IPN face (botpay dual-track): public like Creem's,
      // authenticated by the HMAC-SHA512 IPN signature, and 404s when no
      // IPN secret is configured. The callback URL is handed to
      // NOWPayments per invoice: https://botswork.me/webhooks/nowpayments.
      if (path === NOWPAYMENTS_WEBHOOK_PATH) {
        await handleNowPaymentsWebhook(req, res);
        return;
      }
      // —— Preview prefix (/deta test surface, 2026-11-23): when
      // cfg.previewPrefix is set, the whole site group is ALSO served
      // under that prefix on this same process. The prefix is stripped
      // here — after the machine faces above (they stay unreachable
      // under the prefix by construction) and before host parsing — so
      // every downstream consumer (path-style layer, statics, hosted,
      // groups, route tables) sees the ordinary inner shape, and the
      // unprefixed production surface is untouched. ctx.previewPrefix
      // carries the fact to the outbound exits (html / redirectTo).
      let previewPrefix = '';
      if (cfg.previewPrefix && (path === cfg.previewPrefix || path.startsWith(`${cfg.previewPrefix}/`))) {
        previewPrefix = cfg.previewPrefix;
        path = path.slice(cfg.previewPrefix.length) || '/';
      }
      // MLF-Ai native app login API (2026-12-12): POST /api/app/login,
      // GET /api/app/me, POST /api/app/logout (src/app-api.js). Intercepted
      // before the site layers like the machine faces — it is a JSON
      // credential surface for the native client, not a page: no region
      // redirect, no path-style rewrite, its own rate limit + audit. Host
      // is pinned to the root domain family (plus loopback for tests) so
      // the credential endpoint does not answer on unrelated hosts.
      // quicklogin1 machine face (/api/app/oauth|magic|telegram/*,
      // src/quick-login.js): exact-path interception BEFORE the generic
      // app-api prefix so the older handler never 404s these routes.
      // Same host pinning as the app API.
      if (QUICK_API_PATHS.includes(path)) {
        const hn = String(req.headers.host || '').toLowerCase().split(':')[0];
        const rootDomain = String(cfg.rootDomain || '').toLowerCase();
        if (hn === rootDomain || hn.endsWith(`.${rootDomain}`) || hn === 'localhost' || hn === '127.0.0.1') {
          await handleQuickLoginApi(req, res);
          return;
        }
      }
      if (path === APP_API_PREFIX || path.startsWith(`${APP_API_PREFIX}/`)) {
        const hn = String(req.headers.host || '').toLowerCase().split(':')[0];
        const rootDomain = String(cfg.rootDomain || '').toLowerCase();
        if (hn === rootDomain || hn.endsWith(`.${rootDomain}`) || hn === 'localhost' || hn === '127.0.0.1') {
          await handleAppApi(req, res);
          return;
        }
      }
      // sso1 QR sign-in machine face (/api/auth/qr/*, src/qr-login.js):
      // same host pinning and pre-site interception as the app API.
      if (path === QR_API_PREFIX || path.startsWith(`${QR_API_PREFIX}/`)) {
        const hn = String(req.headers.host || '').toLowerCase().split(':')[0];
        const rootDomain = String(cfg.rootDomain || '').toLowerCase();
        if (hn === rootDomain || hn.endsWith(`.${rootDomain}`) || hn === 'localhost' || hn === '127.0.0.1') {
          await handleQrApi(req, res);
          return;
        }
      }
      const host = req.headers.host || '';
      const parsed = parseHost(host, cfg.rootDomain);
      let site = parsed.site;
      const root = rootOfHost(host, cfg.rootDomain);
      const region = detectRegion(req, cfg);
      const cookies = parseCookies(req);
      const proto = publicProto(req);
      // —— Path-style layer, structural half (T-116 batch 4): on the bare domain (and its www alias) the first
      // path element may name a target segment and the second the locale segment. A canonical hit rewrites
      // (site, path) to the target site's inner request shape, so every downstream consumer (session, CSRF,
      // rate limits, route tables) sees exactly the shape it always did. API-shaped no-segment paths dispatch
      // to their owning site as-is; no-segment form posts dispatch by path ownership. Redirects live further
      // down, after the machine surfaces (statics, status feed, health) have been served.
      const onRootHost = parsed.isRoot || parsed.isWww;
      let psInfo = null;
      let apiSite = null;
      if (onRootHost) {
        apiSite = apiOwnerOf(path);
        if (apiSite) site = apiSite;
        else {
          psInfo = parsePathStyle(path);
          if (psInfo && psInfo.status === 'ok') {
            site = TARGETS[psInfo.target].site;
            path = psInfo.inner === '/' && TARGETS[psInfo.target].rootInner ? TARGETS[psInfo.target].rootInner : psInfo.inner;
          } else if (psInfo && req.method !== 'GET') {
            // Non-GET traffic is never redirected (a 302 would drop the body): dispatch by the parsed
            // target even when the segment is an alias/invalid one; the response's own links stay legacy.
            site = TARGETS[psInfo.target].site;
            path = psInfo.inner === '/' && TARGETS[psInfo.target].rootInner ? TARGETS[psInfo.target].rootInner : psInfo.inner;
          } else if (!psInfo && req.method !== 'GET') {
            const owner = ownerOf(path, null);
            if (owner) site = TARGETS[owner].site;
          }
        }
      }
      const segLang = psInfo && psInfo.status === 'ok' ? psInfo.lang : null;
      // Language decision chain (F-4, revised in T-72): the ?lang= parameter wins (language-version URLs for hreflang/share links;
      // a hit plants a cookie); otherwise the cookie; otherwise Accept-Language negotiation (first hit among 15 languages, primary-tag
      // matching; a hit renders and plants a cookie by the same policy, aligned with the complay site's established order); finally the regional default
      // (cn. prefix or CN region defaults to Chinese, international defaults to English). The old version lacked the AL step: international visitors with a Japanese browser language
      // were judged English directly (finding F-4).
      // T-116 batch 4: on a canonical path-style surface the locale segment is the language authority —
      // it outranks ?lang= and the cookie, and neither is planted from such a surface.
      const qLangRaw56 = normalizeLang(url.searchParams.get('lang')); /* loop56-exp; loop59 locale tags normalize */
      const qLang = !segLang && qLangRaw56 ? qLangRaw56 : null;
      const cookieLang59 = normalizeLang(cookies.bw_lang); /* loop59 P1: zh-CN cookie = zh, not English */
      const alLang = !segLang && !qLang && !cookieLang59 ? negotiateLang(req.headers['accept-language']) : null;
      const lang = segLang || qLang || cookieLang59
        || (alLang || (parsed.prefix || region === 'cn' ? 'zh' : 'en'));
      const ip = clientIp(req);
      const token = cookies.bw_session || '';
      const userRow = site && site !== 'hq' ? getSessionUser(db, token) : null;
      const user = userRow ? { id: userRow.id, email: userRow.email, display_name: userRow.display_name, created_at: userRow.created_at, status: userRow.status, deletion_requested_at: userRow.deletion_requested_at, train_consent: userRow.train_consent, welcome_done_at: userRow.welcome_done_at } : null;
      // Path-style account segment root is one URL with two states (sign-in surface when signed out,
      // account page when signed in): fold the signed-in case onto the auth site's /account route
      // here, once the session is known. (The auth root route would bounce via a redirect instead.)
      if (psInfo && psInfo.status === 'ok' && psInfo.target === 'account' && path === '/' && user) path = '/account';
      /* loopnight78: raw Host reached canonical/CSP/download/TG
         URLs (see safeHostHeader). A malformed Host pins to the
         bare root origin like every other absolute URL. */
      const safeHost = safeHostHeader(host);
      const selfOrigin = safeHost ? `${proto}://${safeHost}` : `${proto}://${root}`;
      // Cross-surface links (T-116 batch 4): every surface except HQ, the store and the Mini App is
      // addressed by its path-style URL on the bare domain (/<target>/<locale-seg>). The exceptions keep
      // their subdomain shapes: HQ and the store by user ruling, the Mini App because Telegram pins its
      // entry URL. Generated for the current region as before (the exception hosts keep cn. shapes).
      const regionKey = parsed.prefix || region === 'cn' ? 'cn' : 'intl';
      const seg = segForLang(lang);
      const bareBase = `${proto}://${root}`;
      /* simfix1 P1-2: cross-surface links are absolute to the bare
         root domain. On the root family (bare + subdomains) the
         session cookie Domain covers them; on any other host
         (preview mirror, loopback harness, future alias) the same
         absolute links would leave the serving origin and land on
         the login page without the session. Link to the serving
         origin there; canonical origin stays bareBase. */
      const hostName = safeHost.startsWith('[') ? safeHost : safeHost.split(':')[0]; /* loopnight78 normalized */
      const linkBase = (hostName === root || hostName.endsWith(`.${root}`)) ? bareBase : selfOrigin;
      const links = {
        home: `${linkBase}/home/${seg}`,
        chat: `${linkBase}/chat/${seg}`,
        connectors: `${linkBase}/chat/${seg}/connectors`,
        auth: `${linkBase}/account/${seg}`,
        // The subscription purchase face is the account page's
        // #subscription section (tier cards with Stars / web pay).
        // Every "upgrade" jump site-wide lands HERE — never on the
        // product store (store.botswork.me sells accounts/API goods;
        // sending an "upgrade your plan" tap there was the
        // wrong-destination defect reported 2026-11-28).
        sub: `${linkBase}/account/${seg}#subscription`,
        bute: `${linkBase}/bute/${seg}`,
        docs: `${linkBase}/docs/${seg}`,
        api: `${linkBase}/api/${seg}`,
        community: `${linkBase}/community/${seg}`,
        help: `${linkBase}/help/${seg}`,
        shop: `${proto}://${hostFor('shop', regionKey, root)}`,
        hq: `${proto}://${hostFor('hq', regionKey, root)}`,
        app: `${proto}://${hostFor('app', regionKey, root)}`,
        plugin: `${proto}://${hostFor('plugin', regionKey, root)}`,
        messages: `${linkBase}/messages/${seg}`,
        modules: `${linkBase}/modules/${seg}`,
        apps: `${linkBase}/apps/${seg}`,
      };
      // The OAuth callbacks registered with the providers live on the auth subdomain and are pinned
      // (user ruling 2026-11-11): every flow, from any surface, must name this exact origin.
      const pinnedAuthOrigin = `https://${hostFor('auth', 'intl', root)}`;
      // Canonical target for SEO: path-style surfaces canonicalize to themselves; legacy subdomain
      // surfaces canonicalize to their path-style form; HQ/store/app keep the legacy self-canonical.
      const canonTarget = psInfo && psInfo.status === 'ok' ? psInfo.target
        : (site && site !== 'hq' && site !== 'shop' && site !== 'app' ? targetForSite(site, path) : null);
      const canonInner = canonTarget ? (psInfo && psInfo.status === 'ok' ? psInfo.inner : path) : '';

      const pendingCookies = [];
      let lastRedirect = '';
      const domainAttr = cfg.cookieDomain ? `; Domain=${cfg.cookieDomain}` : '';
      if (qLang) pendingCookies.push(`bw_lang=${qLang}; Path=/${domainAttr}; SameSite=Lax; Max-Age=31536000`);
      else if (segLang && qLangRaw56 && qLangRaw56 !== segLang) pendingCookies.push(`bw_lang=${qLangRaw56}; Path=/${domainAttr}; SameSite=Lax; Max-Age=31536000`); /* loop56-exp: inbound ?lang wins via segment redirect below */
      /* loop120: an Accept-Language guess must not mint a 1-year
         preference on the app/MiniApp face (the shell's own Set-Cookie
         made miniapp.js believe a language was already chosen, so the
         Telegram language follow never fired when AL was present) nor
         on the machine health face. Rendering still follows AL; an
         explicit pick (?lang=/segment/switcher) still plants. */
      else if (alLang && site !== 'app' && !(site === 'chat' && path === '/health')) pendingCookies.push(`bw_lang=${alLang}; Path=/${domainAttr}; SameSite=Lax; Max-Age=31536000`);
      // i18n50c: a canonical segment surface syncs the cookie to the
      // segment language. The old rule (never overwrite an existing
      // cookie) left cookie=vi + segment=zh showing a Chinese UI whose
      // language row read Tiếng Việt, and every non-segment surface
      // (shop/app/plugin subdomains) reverted to the stale cookie.
      // Displayed language must equal effective language everywhere,
      // the same contract ?lang= already had.
      else if (segLang && cookies.bw_lang !== segLang) pendingCookies.push(`bw_lang=${segLang}; Path=/${domainAttr}; SameSite=Lax; Max-Age=31536000`); /* loop59 P2-7 verified: segment syncs via Set-Cookie incl. non-canonical cookie values */
      // sso1: slide the bw_session cookie itself for active users
      // (auth.js flags <15d remaining or >24h since last issue; web
      // 30d, app-linked 90d). Pushed before handler cookies, so a
      // login/logout Set-Cookie later in the array still wins.
      if (userRow && userRow._cookieRenew && token) {
        const secureAttr = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '') : (cfg.cookieSecure === 'true' ? '; Secure' : '');
        pendingCookies.push(`bw_session=${encodeURIComponent(token)}; Path=/${domainAttr}; HttpOnly; SameSite=Lax; Max-Age=${userRow._cookieMaxAge}${secureAttr}`);
        markSessionCookieIssued(db, userRow.sid, userRow._cookieMaxAge);
      }
      // —— Browser identity (T-143): a long-lived random cookie naming THIS browser (one cookie jar),
      // not the device class. Session dedupe keys on device-label + browser id (see startSession in
      // pages-auth.js), so Safari and the home-screen PWA on the same phone hold separate sessions
      // instead of killing each other at every sign-in. The value is an opaque identifier only — it
      // carries no account information and grants nothing by itself. Issued when absent or malformed;
      // an existing well-formed value is kept as-is (never rotated here).
      const bwBrowserRaw = String(cookies.bw_browser || '');
      const browserId = /^[A-Za-z0-9_-]{16,64}$/.test(bwBrowserRaw) ? bwBrowserRaw : randomBytes(16).toString('base64url');
      if (browserId !== bwBrowserRaw) {
        const secureAttr = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '') : (cfg.cookieSecure === 'true' ? '; Secure' : '');
        pendingCookies.push(`bw_browser=${browserId}; Path=/${domainAttr}; HttpOnly; SameSite=Lax; Max-Age=31536000${secureAttr}`);
      }
      /* loopfix4 perf: HTML/JSON compress at origin too (statics
         already did). Same negotiation as statics: br preferred,
         gzip fallback, >1KB only, cookies/status untouched. */
      /* loopnight15: HTML/JSON compression was synchronous — a
         430KB JSON answer blocked the event loop ~13ms in
         brotliCompressSync, serialising every other request behind
         it (the static face went async in perf1 for the same
         reason). Compress on the threadpool; cookies are snapshotted
         now so a later setCookie cannot ride this response, and a
         second sendText on one request is dropped instead of
         throwing on writeHead after headers. */
      let textSent = false;
      const sendText = (status, type, body) => {
        if (textSent || res.writableEnded) return;
        textSent = true;
        const buf = Buffer.isBuffer(body) ? body : Buffer.from(String(body ?? ''));
        const ae = String(req.headers['accept-encoding'] || '');
        const head = { 'Content-Type': type, 'Cache-Control': 'no-store', ...(pendingCookies.length ? { 'Set-Cookie': [...pendingCookies] } : {}) };
        /* loopnight12: HEAD mirrors GET headers, no body, no wasted
           compression; q=0 refusals are honoured below. */
        if (req.method === 'HEAD') { res.writeHead(status, { ...head, 'Content-Length': buf.length }); res.end(); return; }
        const finish = (enc, out) => {
          if (res.writableEnded || res.destroyed) return;
          if (enc && out) {
            res.writeHead(status, { ...head, 'Content-Encoding': enc, 'Content-Length': out.length, Vary: 'Accept-Encoding' });
            res.end(out);
          } else {
            res.writeHead(status, { ...head, 'Content-Length': buf.length }); res.end(buf);
          }
        };
        const wantEnc = buf.length > 1024 ? preferredEncoding(ae) : '';
        if (wantEnc === 'br') {
          brotliCompress(buf, { params: { [ZLIB_CONSTANTS.BROTLI_PARAM_QUALITY]: 5 } },
            (e, out) => finish(e ? '' : 'br', out));
          return;
        }
        if (wantEnc === 'gzip') {
          gzip(buf, { level: 6 }, (e, out) => finish(e ? '' : 'gzip', out));
          return;
        }
        finish('', null);
      };
      const ctx = {
        cfg, db, hub, lang, links, supportEmail: cfg.supportEmail, user, token, ip, ua: req.headers['user-agent'] || '', path,
        /* loopcont30: a session cookie that no longer resolves
           (signed in elsewhere / revoked / expired) — the login
           page says so instead of silently looking logged out. */
        sessionStale: Boolean(token && !user),
        /* loopcont29: was the language actually signalled (segment /
           ?lang= / cookie / Accept-Language) or just the regional
           default? The reply-language anchor must only ride a real
           signal — anchoring the default 'en' overrode the user's
           own input language (Chinese task, English preamble). */
        langExplicit: !!(segLang || qLang || cookieLang59 || alLang), /* loop59 */
        req, res, browserId,
        query: Object.fromEntries(url.searchParams), cookies, selfOrigin,
        region, prefix: parsed.prefix, siteHost: parsed, rootDomain: root,
        // Path-style surface facts (T-116 batch 4): chrome builds canonicals and the client
        // language switcher from these; they stay empty/null on legacy subdomain surfaces.
        pathBase: psInfo && psInfo.status === 'ok' ? `/${psInfo.target}/${psInfo.seg}` : '',
        localeSeg: psInfo && psInfo.status === 'ok' ? psInfo.seg : null,
        pathTarget: psInfo && psInfo.status === 'ok' ? psInfo.target : null,
        // Preview prefix (/deta): '' on the production surface; the
        // stripped prefix on the preview surface. Templates may read it,
        // but the prefixing itself happens at the exits below.
        previewPrefix,
        canonOrigin: bareBase, canonTarget, canonInner,
        form: {},
        // Outbound link rewriting on path-style surfaces: root-relative hrefs/actions rendered by
        // the page templates (which still speak inner paths) gain their target segment + locale
        // segment at this single exit, so no template needed a per-link edit.
        rewriteLinks(body) {
          if (!psInfo || psInfo.status !== 'ok' || typeof body !== 'string') return body;
          return rewriteHtmlLinks(body, { target: psInfo.target, lang, authOrigin: pinnedAuthOrigin });
        },
        // Preview-prefix outbound decoration (single exit, like
        // rewriteLinks): path-style rewriting first (it produces the
        // canonical root-relative URLs), then the preview prefix goes
        // in front of every root-relative href/src/action, and
        // window.BW_BASE is injected so client JS prefixes its own
        // fetch/WS URLs identically.
        decorateHtml(body) {
          let out = ctx.rewriteLinks(body);
          if (!previewPrefix || typeof out !== 'string') return out;
          return injectPreviewBase(prefixRootUrls(out, previewPrefix), previewPrefix);
        },
        html(status, body) { const out143 = typeof body === 'string' ? injectCsrfFields(ctx.decorateHtml(body), ctx.csrfToken) : body; sendText(status, 'text/html; charset=utf-8', status >= 400 ? noindexErrorHtml(out143) : out143); }, /* loop143 */
        json(status, obj) { sendText(status, 'application/json; charset=utf-8', JSON.stringify(obj ?? {}, null, 2)); }, /* loopcont35: undefined obj used to send an empty body */
        text(status, body) { res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...(pendingCookies.length ? { 'Set-Cookie': pendingCookies } : {}) }); res.end(body); },
        redirect(loc) { this.redirectTo(loc, 303); },
        redirectTo(loc, status = 302) {
          // On path-style surfaces, site-relative redirect targets gain their segment here,
          // at the single exit — handlers keep speaking inner paths (e.g. the auth flow's
          // '/account' lands on /account/<seg>/, its '/' on the segment root).
          if (psInfo && psInfo.status === 'ok' && typeof loc === 'string' && loc.startsWith('/') && !loc.startsWith('//')) {
            loc = rewriteRootUrl(loc, { target: psInfo.target, lang, authOrigin: pinnedAuthOrigin });
          }
          // Preview surface: the prefix goes in front of the (possibly
          // segment-rewritten) site-relative target, so a redirect never
          // bounces the tester back onto the production surface.
          if (previewPrefix && typeof loc === 'string' && loc.startsWith('/') && !loc.startsWith('//')
            && loc !== previewPrefix && !loc.startsWith(`${previewPrefix}/`)) {
            loc = previewPrefix + loc;
          }
          lastRedirect = loc;
          /* loopnight23: 302/303 landings depend on session/language/
             region — without no-store a shared cache may replay one
             visitor's landing (and its Set-Cookie shape) to another.
             301 address-shape retirements stay cacheable by design. */
          res.writeHead(status, { Location: loc, ...(status === 301 ? {} : { 'Cache-Control': 'no-store' }), ...(pendingCookies.length ? { 'Set-Cookie': pendingCookies } : {}) }); res.end();
        },
        notFound() { const s404 = pick('chrome', lang); this.html(404, page({ ...this, site: site || 'home', title: '404 · Bot Work', noindex: true, body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1 style="font-size:34px">404</h1><p class="mut">${s404.notFound}</p><div class="btnrow" style="justify-content:center;margin-top:18px"><a class="btn primary" href="${this.links?.home || '/'}">${s404.nav?.home || 'Home'}</a></div></div>` })); }, /* loop142 */
        setCookie(name, val, maxAgeSec) {
          const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '') : (cfg.cookieSecure === 'true' ? '; Secure' : '');
          pendingCookies.push(`${name}=${encodeURIComponent(val)}; Path=/${domainAttr}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`);
        },
        clearCookie(name) { const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '') : (cfg.cookieSecure === 'true' ? '; Secure' : ''); pendingCookies.push(`${name}=; Path=/${domainAttr}; HttpOnly; SameSite=Lax; Max-Age=0${secure}`); }, /* loopnight16 */
        setSessionCookie(t) { this.setCookie('bw_session', t, 30 * 24 * 3600); },
        clearSessionCookie() { this.clearCookie('bw_session'); },
        /* loopnight102: draft-clear signal the landing page's app.js
           can read (the other cookies are HttpOnly by design). Carries
           only the draft key (form name + account id), 10 minutes. */
        clearDraftCookie(key) { const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '') : (cfg.cookieSecure === 'true' ? '; Secure' : ''); pendingCookies.push(`bw_draft_clear=${encodeURIComponent(key)}; Path=/; SameSite=Lax; Max-Age=600${secure}`); },
        setTempCookie(name, val) { const secure = cfg.cookieSecure === 'auto' ? (proto === 'https' ? '; Secure' : '') : (cfg.cookieSecure === 'true' ? '; Secure' : ''); pendingCookies.push(`${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=600${secure}`); }, /* loopnight16: pending/oauth-state cookies were plantable over plain http */
      };
      // —— CSRF token issuing (T-73 S-1): with a session cookie the token binds to the session; for pure visitors (shop guests,
      // pre-sign-in pages) a random HttpOnly binding cookie bw_anon is issued and the token is computed from it. Verification only honors cookies the request
      // actually brought — the anon cookie newly issued by this response serves only this page's rendering, and an impersonator cannot predict its value.
      let csrfCookies = cookies;
      if (!cookies.bw_session && !cookies.bw_hq && !cookies.bw_anon) {
        const anon = randomBytes(24).toString('base64url');
        ctx.setCookie('bw_anon', anon, 30 * 24 * 3600);
        csrfCookies = { ...cookies, bw_anon: anon };
      }
      ctx.csrfToken = csrfIssue(cfg, csrfCookies);
      // T-35 announcement unread dot (design section 11 E8): read state lives in the single announcement_reads table — after the community announcements page
      // marks them read, the header dot disappears on every site in sync; not shown when signed out. The hq shell has no such nav slot and skips the computation.
      ctx.annDot = Boolean(user && site && site !== 'hq' && unreadAnnCount(db, user.id, region) > 0);

      // Security headers: installed at the handler entrance (loop144, above).

      // BYOK relay (T-94): intercepted BEFORE the generic body reader —
      // that reader caps form bodies at 64 KB, while a relayed chat
      // payload may carry up to the 10 MB attachment parity cap. The
      // handler runs its own sign-in + CSRF + SSRF gates (src/proxy.js)
      // and never logs or stores anything it forwards.
      if (site === 'chat' && req.method === 'POST' && path === PROXY_PATH) { await handleByokProxy(ctx); return; }

      // Hosted agent gateway (T-108 batch 31): same early interception for the same
      // reason — uploads are raw bytes past the generic reader's cap and the events
      // route is a long-lived SSE stream. The handler runs its own sign-in gate,
      // CSRF check and whitelist dispatch (src/hosted.js).
      if (site === 'chat' && (path === HOSTED_PREFIX || path.startsWith(`${HOSTED_PREFIX}/`))) { await handleHosted(ctx); return; }

      // Spaces hosting (2026-12-13): /s/<slug> serves a household's
      // mini app/page; /s/<slug>/data is its isolated key-value store.
      // Never public: only the owner/creator, or household team members
      // after the owner opens that product to the team. Anonymous and
      // outside-team requests answer the same 404 as missing. The
      // page runs under a CSP sandbox with an opaque origin: no access
      // to BotWork cookies, DOM, or other households; the only network
      // egress is back to this origin's data endpoint, gated by the
      // per-space capability token embedded in the served page.
      const spaceMatch = path.match(/^\/s\/([a-z0-9][a-z0-9-]{2,47})(\/data)?$/);
      if (spaceMatch && site !== 'hq') {
        const sp = spaceBySlug(db, spaceMatch[1]);
        const secret = cfg.hostedTicketKey || cfg.codeHmacKey || 'bw-space';
        const notFound = () => { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); res.end('not found'); };
        if (!sp) { notFound(); return; }
        if (spaceMatch[2]) {
          const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,x-space-token', 'Cache-Control': 'no-store' };
          if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
          let body = {};
          if (['POST', 'PUT'].includes(req.method)) {
            const chunks = []; let size = 0;
            for await (const c of req) { size += c.length; if (size > 128 * 1024) { res.writeHead(413, { ...cors, 'Content-Type': 'application/json' }); res.end('{"error":"too_large"}'); return; } chunks.push(c); }
            try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); body = v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { body = {}; } /* loopnight13 shape */
          }
          const r = spaceData(db, sp, { method: req.method, key: url.searchParams.get('key') || body.key || '',
            value: body.value, token: req.headers['x-space-token'] || url.searchParams.get('t') || '',
            userId: user?.id || 0, secret });
          res.writeHead(r.status || 200, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify(r)); return;
        }
        if (req.method !== 'GET' || !canViewSpace(db, sp, user?.id || 0)) { notFound(); return; }
        /* loop131: the editor preview iframe loads this same URL;
           counting it inflated 'opens' on every edit session. */
        if (url.searchParams.get('preview') !== '1') {
          try { db.prepare('UPDATE bw_spaces SET views = views + 1 WHERE id = ?').run(sp.id); } catch { /* counter only */ }
        }
        const boot = `<script>window.BW_SPACE=${JSON.stringify({ slug: sp.slug, title: sp.title,
          dataUrl: `${selfOrigin}/s/${sp.slug}/data`, token: spaceToken(secret, sp, user.id) }).replace(/</g, '\\u003c')};</script>`;
        const csp = ["sandbox allow-scripts allow-forms allow-modals",
          "default-src 'none'", "script-src 'unsafe-inline'", "style-src 'unsafe-inline'",
          'img-src data: blob: https:', 'media-src data: blob: https:', 'font-src data: https:',
          `connect-src ${selfOrigin}`, "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'"].join('; ');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store',
          'Content-Security-Policy': csp, 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
        res.end(boot + sp.html); return;
      }

      // Chat share API (T-231 B7): same early interception — a long
      // conversation snapshot is past the generic reader's cap. The
      // handler runs its own sign-in + CSRF gates (src/chat-share.js).
      if (site === 'chat' && (path === '/agent/share' || path.startsWith('/agent/share/'))) { await handleChatShareApi(ctx); return; }

      // Mini App composer uploads (2026-11-22): same early interception, same
      // reason — the upload body is raw bytes past the generic reader's 64 KB
      // cap. The handler runs its own sign-in + CSRF gates (src/pages-app.js).
      if (site === 'app' && req.method === 'POST' && path === '/api/uploads') { await handleAppUpload(ctx); return; }

      // Mini App workspace persistent uploads (2026-11-23): same early
      // interception — the durable-store body is raw bytes up to the
      // persistent channel's own 50 MB cap, far past the generic reader.
      // The handler runs its own sign-in + CSRF gates and signs the
      // per-bot ticket from the caller's own hosted_bots row.
      if (site === 'app' && req.method === 'POST' && path === '/api/workspace/upload') { await handleAppWorkspaceUpload(ctx); return; }

      // Static files (public/): region-independent, shared by all regional sites.
      // New public assets must be added to this allowlist AND to the sw.js
      // versioned cache list — wave 2's morph.js missed both and 404'd
      // silently until boxcheck caught it (pin: test/ui-wave2.test.mjs).
      // -68 recurrence: bw-group.js (BW-group batch) and
      // composer-segments.js (T-166) missed both lists the same way —
      // the latter silently disabled the @/# mention panel on every
      // real device. The derived-list guard is
      // test/static-assets-guard.test.mjs; do not hand-list assets in
      // new pins, derive them from the rendered page like it does.
      /* loopcont30: static dual-version. The same asset answered
         under /agent-chat.js AND /chat/<seg>/agent-chat.js (and
         every other target segment), each URL shape its own
         browser/CDN cache entry — after a deploy the shapes could
         hold different generations (test-account: 339KB vs 466KB).
         Segmented static URLs 301 to the one canonical root URL
         (?v= preserved); unversioned code assets below revalidate
         (no-cache + ETag) instead of sitting a day in cache. */
      if ((req.method === 'GET' || req.method === 'HEAD') && psInfo && psInfo.inner && psInfo.inner !== '/'
        && (psInfo.status === 'ok' || psInfo.status === 'missing' || psInfo.status === 'alias' || psInfo.status === 'bad' || psInfo.status === 'double')
        && STATIC_ASSET_RE30.test(psInfo.inner)) {
        const v30 = url.searchParams.get('v');
        res.writeHead(301, { Location: `${previewPrefix}${psInfo.inner}${v30 ? `?v=${encodeURIComponent(v30)}` : ''}`,
          'Cache-Control': 'public, max-age=86400' });
        res.end(); return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && /^\/(app-version\.json|desktop-version\.json|BotWork-[0-9.]+\.apk|BotWork-[0-9.]+-win32-x64\.zip|app\.css|app\.js|ui\.js|bw-motion\.js|agent-chat\.js|sheet\.js|group-chat\.js|miniapp\.js|e2ee-core\.js|e2ee-dm\.js|morph\.js|navfollow\.js|paste-md\.js|bw-group\.js|phase1a\.js|phase45\.js|phase69\.js|spaces\.js|four-surfaces\.js|ext-apps\/(?:gms\/)?[A-Za-z0-9.-]+\.apk|composer-segments\.js|voice-call\.js|p0-panels\.js|season-fx\.js|v2\.js|nav-registry\.js|connectors\.js|market\.js|qr\.js|logo\.jpg|sw\.js|offline\.html|pwa\.webmanifest|icon-192\.png|icon-512\.png|icon-512-maskable\.png|icon-180\.png|icon-192-v2\.png|icon-512-v2\.png|icon-512-maskable-v2\.png|icon-180-v2\.png|app-icons\/(?:mlf-ai|life-browser|life-browser-dark|cloud-space|egame|windows)\.png|pimg\/placeholder\.svg|pimg\/(?:brands|og|pay)\/[a-z0-9-]+\.(?:svg|jpg|png))$/.test(path)) {
        const file = join(cfg.root, 'public', normalize(path).replace(/^\/+/, ''));
          // Ext-apps catalog packages are workspace-only: anonymous
        // direct links must not drain hosted APK bandwidth (the
        // in-app download manager sends the session cookie).
        if (path.startsWith('/ext-apps/gms/')) { ctx.notFound(); return; } // GMS removed from catalog 2026-12-13
        if (path.startsWith('/ext-apps/') && !user) { ctx.notFound(); return; }
        if (path.endsWith('.apk') || path.endsWith('.zip')) {
          // Hosted packages (ext-apps, 60-115MB): stream with Range, never buffer whole file.
          let st = null;
          try { st = statSync(file); } catch { /* fall through to 404 below */ }
          if (!st) { ctx.notFound(); return; }
          const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
          let start = 0, end = st.size - 1, status = 200;
          /* loopnight14: If-Range — a resuming downloader whose
             validator no longer matches (package replaced under the
             same name) must get the whole new file, not a 206 slice
             of it spliced onto the old bytes. We send no ETag on
             this face, so a date validator is judged against mtime
             (second granularity, per RFC 9110) and any other
             validator simply does not match. */
          /* loopnight15: issue validators (ETag + Last-Modified) so
             revalidation is a 304 instead of re-downloading a
             60-130MB package after the day cache expires, and an
             ETag If-Range can match. */
          const pkgTag = `"${st.size}-${Math.floor(st.mtimeMs)}"`;
          /* loopnight23: ext-apps packages are login-gated above, but
             answered 'public' — a shared cache/CDN could store one
             signed-in download and serve it to anonymous requests,
             bypassing the gate (and its bandwidth intent). Gated
             packages are private; public BotWork packages stay public. */
          const pkgCc = path.startsWith('/ext-apps/') ? 'private, max-age=86400' : 'public, max-age=86400';
          const pkgModified = new Date(st.mtimeMs).toUTCString();
          {
            const inm = req.headers['if-none-match'];
            const ims = Date.parse(req.headers['if-modified-since'] || '');
            /* loopnight40: If-None-Match outranks Range (a matching
               validator is a 304, not a 206 slice); a future
               If-Modified-Since (skewed/forged clock) must not bless
               a stale package until that date arrives. */
            if (etagMatches(inm, pkgTag)
              || (!inm && !req.headers.range && Number.isFinite(ims) && ims <= Date.now() + 60000 && Math.floor(st.mtimeMs / 1000) <= Math.floor(ims / 1000))) {
              res.writeHead(304, { ETag: pkgTag, 'Last-Modified': pkgModified, 'Cache-Control': pkgCc }); /* loopnight23 */
              res.end(); return;
            }
          }
          const ifRange = req.headers['if-range'];
          /* loopnight40: If-Range is a STRONG comparison — the weak
             W/ form must not match (loopnight38 fixed downloads.js,
             this package face kept stripping it), and a date
             validator must equal Last-Modified exactly, not merely
             be after it (a restored older file or a future date
             otherwise splices a slice onto different bytes). */
          const ifRangeOk = !ifRange || ifRange.trim() === pkgTag || (() => {
            const t = Date.parse(ifRange);
            return Number.isFinite(t) && Math.floor(st.mtimeMs / 1000) === Math.floor(t / 1000);
          })();
          if (range && (range[1] || range[2]) && ifRangeOk) {
            /* loopnight11: a range starting past EOF was clamped to
               the last byte and answered 206 — a resuming downloader
               then appends a wrong byte instead of learning the file
               changed/shrank. Past-EOF (and suffix -0) is 416. */
            if (range[1] && parseInt(range[1], 10) >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
            if (!range[1] && range[2] && parseInt(range[2], 10) === 0) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
            if (range[1]) start = Math.min(parseInt(range[1], 10), st.size - 1);
            if (range[2]) end = Math.min(parseInt(range[2], 10), st.size - 1);
            if (!range[1] && range[2]) { start = Math.max(0, st.size - parseInt(range[2], 10)); end = st.size - 1; }
            if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return; }
            status = 206;
          }
          res.writeHead(status, {
            'Content-Type': path.endsWith('.zip') ? 'application/zip' : 'application/vnd.android.package-archive',
            'Content-Length': end - start + 1,
            'Accept-Ranges': 'bytes',
            ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${st.size}` } : {}),
            'Cache-Control': pkgCc, /* loopnight23 */
            ETag: pkgTag, 'Last-Modified': pkgModified,
            'Content-Disposition': `attachment; filename="${path.split('/').pop()}"`,
          });
          if (req.method === 'HEAD' || st.size === 0) { res.end(); return; } /* loopnight12 headers only; loopnight18: zero-byte package, createReadStream({end:-1}) throws */
          /* loopnight14: an unhandled read-stream 'error' (file
             replaced/removed between stat and open, disk fault)
             is an uncaught exception that kills the whole sites
             process. Fail only this download. */
          const rs = createReadStream(file, { start, end });
          rs.on('error', () => { try { res.destroy(); } catch { /* already gone */ } });
          /* loopnight72: mirror downloads.js loopnight31 — a client
             disconnecting mid-package left this read stream (and fd)
             running to EOF; the update-file face already destroyed
             on close, the static package face did not. */
          res.on('close', () => { try { rs.destroy(); } catch { /* gone */ } });
          rs.pipe(res);
          return;
        }
        /* perf1: compressed-cache hit serves without reading the file
           or stripping CSS comments (previously every request re-read
           up to 1.1MB and re-stripped 491KB of CSS even on a hit).
           Manifest excluded: review-hide may rewrite its bytes. */
        const earlyType = MIME[extname(file)] || 'application/octet-stream';
        const earlyAccept = String(req.headers['accept-encoding'] || '');
        if (path !== '/pwa.webmanifest' && /^(text\/|application\/(json|manifest\+json)|image\/svg\+xml)/.test(earlyType)) {
          let efst = null; try { efst = statSync(file); } catch { }
          if (efst && efst.size > 1024) {
            const eKey = path + ':' + efst.mtimeMs + ':' + efst.size;
            const eV = url.searchParams.get('v');
            const eVersioned = (eV !== null && (eV === ASSET_V || eV === CSS_V)) || path === '/logo.jpg';
            /* loopcont30: unversioned/stale-version code revalidates */
            const eCc = /\/(sw\.js|(?:app-version|desktop-version)\.json)$/.test(path) || (!eVersioned && /\.(?:js|css|json)$/.test(path)) ? 'no-cache' : (eVersioned ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
            const eCdn = eCc === 'no-cache' ? { 'CDN-Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store' } : {};
            /* loopnight41: only the q-preferred coding may serve from
               cache; a warm br cache must not override gzip;q=1,br;q=0.1
               (fall through and compress/cache the preferred one). */
            const ePref = preferredEncoding(earlyAccept);
            const hitBr = ePref === 'br' ? BR_CACHE.get(eKey) : undefined;
            const hitGz = ePref === 'gzip' ? GZ_CACHE.get(eKey) : undefined;
            if (hitBr || hitGz) {
              const hit = hitBr || hitGz;
              const eTag = `"${efst.size}-${Math.floor(efst.mtimeMs)}-${hitGz ? 'gzip' : 'br'}"`;
              /* loopnight12: no-cache assets revalidated with a full
                 re-download every time (no ETag was ever sent). */
              const eModified = new Date(efst.mtimeMs).toUTCString();
              const eIms = Date.parse(req.headers['if-modified-since'] || '');
              if (etagMatches(req.headers['if-none-match'], eTag)
                || (!req.headers['if-none-match'] && Number.isFinite(eIms) && eIms <= Date.now() + 60000 /* loopnight40 future IMS */
                  && Math.floor(efst.mtimeMs / 1000) <= Math.floor(eIms / 1000))) {
                res.writeHead(304, { ETag: eTag, 'Last-Modified': eModified, 'Cache-Control': eCc, ...eCdn, Vary: 'Accept-Encoding' }); res.end(); return;
              }
              res.writeHead(200, { 'Content-Type': earlyType, 'Cache-Control': eCc, ...eCdn, 'Content-Encoding': hitGz ? 'gzip' : 'br', 'Content-Length': hit.length, ETag: eTag, 'Last-Modified': eModified, Vary: 'Accept-Encoding' });
              res.end(req.method === 'HEAD' ? undefined : hit); return;
            }
          }
        }
        let data = await readFile(file).catch(() => null);
        if (!data) { ctx.notFound(); return; }
        // Review-hide: the install manifest's description names the
        // store ("…downloads and store"); serve the store-free text
        // while the switch is on. The file on disk is untouched.
        if (cfg.reviewHide && path === '/pwa.webmanifest') {
          try {
            const manifest = JSON.parse(data.toString('utf8'));
            manifest.description = 'Bot Work by Complay — Agent client, accounts and downloads.';
            data = Buffer.from(JSON.stringify(manifest));
          } catch { /* unparsable manifest: serve as-is */ }
        }
        // Long caching for the static shell (item 122): css/js use ?v= versioned URLs (chrome.js ASSET_V for js, CSS_V for css), so a new version means a new URL;
        // the logo is a brand asset under the same policy. Page HTML itself still uses no-store (ctx.html).
        // PWA exception (D-16): sw.js and the install manifest use no-cache and revalidate every time — long caching would delay a new SW,
        // and an old shell topping a new version is exactly the v0.3.1/v0.5.1 failure root cause; icons use long caching (version bumps rename them).
        // T-94: versioned assets (?v= URLs and the renamed -v2 icons) are immutable for a year — the URL IS the version;
        // everything else keeps the previous day-long public caching.
        /* simfix1 B3: an old ?v= must not label NEW bytes immutable
           under the old key (mixed-shell masking + rollback poison).
           Only the current ASSET_V/CSS_V earns the immutable year;
           a stale version still serves, with the day cache. */
        const vParam = url.searchParams.get('v');
        const versioned = (vParam !== null && (vParam === ASSET_V || vParam === CSS_V))
          || /icon-\d+-v2\.png$/.test(path) || path === '/logo.jpg';
        /* loopcont30: unversioned/stale-version code revalidates
           (no-cache + ETag 304) — a day-long cache on a bare
           /agent-chat.js is how two generations coexisted. */
        const cc = /\/(sw\.js|pwa\.webmanifest|(?:app-version|desktop-version)\.json)$/.test(path) || (!versioned && /\.(?:js|css|json)$/.test(path)) ? 'no-cache' : (versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=86400');
        const cdnCc = cc === 'no-cache' ? { 'CDN-Cache-Control': 'no-store', 'Cloudflare-CDN-Cache-Control': 'no-store' } : {};
        let fst = null; try { fst = statSync(file); } catch { }
        const cacheKey = path + ':' + (fst ? fst.mtimeMs + ':' + fst.size : data.length);
        const type = MIME[extname(file)] || 'application/octet-stream';
        // T-94: gzip for text assets (node:zlib, still zero-dependency) —
        // app.css/agent-chat.js used to travel uncompressed. The encoding
        // is negotiated per response via Accept-Encoding; the service
        // worker caches per URL exactly as before and is unaffected.
        // 2026-11-22: brotli is preferred when the client offers it
        // (~16% smaller than gzip on app.css); BR_CACHE mirrors GZ_CACHE
        // (compressed once per path per process). Clients without br get
        // exactly the previous behaviour.
        if (path === '/app.css') data = Buffer.from(stripCssComments(data.toString('utf8')));
        const compressible = /^(text\/|application\/(json|manifest\+json)|image\/svg\+xml)/.test(type) && data.length > 1024;
        const acceptEncoding = String(req.headers['accept-encoding'] || '');
        const enc = compressible ? preferredEncoding(acceptEncoding) : ''; /* loopnight41 q order */
        const sTag = fst ? `"${fst.size}-${Math.floor(fst.mtimeMs)}-${enc || 'id'}${path === '/pwa.webmanifest' && cfg.reviewHide ? '-rh' : ''}"` : null;
        /* loopnight15: Last-Modified + If-Modified-Since fallback for
           clients that revalidate by date only. The manifest is
           excluded: review-hide rewrites its bytes without touching
           mtime, so a date validator could bless the wrong variant
           (its ETag carries the -rh suffix for that reason). */
        const sModified = fst ? new Date(fst.mtimeMs).toUTCString() : null;
        const sIms = Date.parse(req.headers['if-modified-since'] || '');
        if ((sTag && etagMatches(req.headers['if-none-match'], sTag))
          || (fst && path !== '/pwa.webmanifest' && !req.headers['if-none-match']
            && Number.isFinite(sIms) && sIms <= Date.now() + 60000 /* loopnight40 future IMS */ && Math.floor(fst.mtimeMs / 1000) <= Math.floor(sIms / 1000))) {
          res.writeHead(304, { ...(sTag ? { ETag: sTag } : {}), ...(sModified ? { 'Last-Modified': sModified } : {}), 'Cache-Control': cc, ...cdnCc, ...(compressible ? { Vary: 'Accept-Encoding' } : {}) });
          res.end(); return;
        }
        const sHead = { 'Content-Type': type, 'Cache-Control': cc, ...cdnCc, ...(sTag ? { ETag: sTag } : {}), ...(sModified ? { 'Last-Modified': sModified } : {}), ...(compressible ? { Vary: 'Accept-Encoding' } : {}) };
        if (enc === 'br') {
          let br = BR_CACHE.get(cacheKey);
          if (!br) {
            // perf1: async (threadpool) - the sync q6 of agent-chat.js
            // blocked the event loop ~111ms on the first hit per restart.
            br = await new Promise((resolve, reject) =>
              brotliCompress(data, { params: { [ZLIB_CONSTANTS.BROTLI_PARAM_QUALITY]: 6 } }, (e, out) => (e ? reject(e) : resolve(out))));
            if (!BR_CACHE.has(cacheKey)) { BR_CACHE.set(cacheKey, br); capMap(BR_CACHE, 64); } // loopnight14: key carries mtime, cap entries
          }
          res.writeHead(200, { ...sHead, 'Content-Encoding': 'br', 'Content-Length': br.length });
          res.end(req.method === 'HEAD' ? undefined : br); return;
        }
        if (enc === 'gzip') {
          // Compressed once per path per process (statics change only
          // on deploy, which restarts the process anyway).
          let gz = GZ_CACHE.get(cacheKey);
          if (!gz) {
            gz = await new Promise((resolve, reject) =>
              gzip(data, { level: 6 }, (e, out) => (e ? reject(e) : resolve(out))));
            if (!GZ_CACHE.has(cacheKey)) { GZ_CACHE.set(cacheKey, gz); capMap(GZ_CACHE, 64); }
          }
          res.writeHead(200, { ...sHead, 'Content-Encoding': 'gzip', 'Content-Length': gz.length });
          res.end(req.method === 'HEAD' ? undefined : gz); return;
        }
        res.writeHead(200, { ...sHead, 'Content-Length': data.length });
        res.end(req.method === 'HEAD' ? undefined : data); return;
      }
      if (path === '/favicon.ico') { res.writeHead(302, { Location: `${previewPrefix}/logo.jpg` }); res.end(); return; }

      // iOS home-screen fallback paths (T-98): when the apple-touch-icon
      // link is missing, blocked or fails for any reason, Safari requests
      // these two root paths directly; answering them with the pinned
      // icon keeps the home-screen icon correct even if the link chain
      // breaks (the letter-placeholder icon only appears when BOTH the
      // link and these fallbacks fail). Unversioned path -> day cache,
      // same as the other unversioned statics.
      if ((req.method === 'GET' || req.method === 'HEAD') && (path === '/apple-touch-icon.png' || path === '/apple-touch-icon-precomposed.png')) {
        const data = await readFile(join(cfg.root, 'public', 'icon-180-v2.png')).catch(() => null);
        if (data) { res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400', 'Content-Length': data.length }); res.end(req.method === 'HEAD' ? undefined : data); return; }
        ctx.notFound(); return;
      }

      // Unregistered subdomains: English teaser page + 404 (a wildcard returning 200 would be indexed as a soft 404)
      if (site === null) { ctx.html(404, unregisteredHostPage(ctx)); return; }

      // Footer status-dot data source (F36 set 8, T-72): same source as the help page status cards (data/status.json
      // agreed format); with no data ok=null and the footer keeps a neutral dot without guessing. Any registered host may read it.
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/status.json') {
        const st = loadStatus(cfg);
        const ok = !st ? null : st.services.every(s => String(s.status || '').toLowerCase() === 'up');
        return ctx.json(200, { ok, updatedAt: st ? (st.updatedAt || null) : null });
      }

      // Public machine-readable site files (external-audit fix, 2026-11-20): the RFC 9116
      // security contact and the sitemap. Served on every registered host, before the
      // region/path-style redirect layers so crawlers reach them in one hop.
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/.well-known/security.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        res.end(securityTxt(root)); return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/robots.txt') {
        // loop141: origin robots — the Cloudflare managed block in front
        // of the apex carries no Sitemap pointer, and non-CF hosts served
        // an HTML 404 to crawlers. Public pages stay crawlable; private
        // share links keep their noindex meta (not Disallow, which would
        // stop crawlers ever seeing that noindex).
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        res.end(`User-agent: *\nAllow: /\n\nSitemap: ${proto}://${root}/sitemap.xml\n`); return;
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && path === '/sitemap.xml') {
        res.writeHead(200, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=3600' });
        res.end(sitemapXml(proto, root, cfg.reviewHide)); return;
      }

      // —— SA retirement hand-over (before the region layer: probes/collectors are machine traffic and skip region redirects) ——
      if (site === 'chat' && (req.method === 'GET' || req.method === 'HEAD') && path === '/health') {
        return ctx.json(200, { ok: true, service: 'botswork-sites', site: 'chat' });
      }
      if (site === 'chat' && req.method === 'GET' && path === `/${COLLECTOR_FILE}`) {
        let data = null;
        try { data = readFileSync(cfg.collectorPath, 'utf8'); JSON.parse(data); } catch { data = null; }
        if (data === null) { ctx.notFound(); return; }
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        res.end(data); return;
      }

      // —— Region layer: springboard and anti-bypass (local/integration hosts are not blocked) ——
      // T-116 batch 4: the bare domain is the path-style surface now — region stays an IP decision
      // (ctx.region, content selection) but its host-shape enforcement retires there; a segmented
      // www URL is likewise exempt (it 301s to the bare domain just below).
      if (!parsed.local && !parsed.isRoot && site !== 'app' && !(parsed.isWww && psInfo && psInfo.status === 'ok')) {
        const pathQ = path + url.search;
        if (parsed.isGate) {
          // cn.<root domain> is only a springboard: CN visitors go to cn.home., non-CN back to international home (bare domain), preserving path and query string
          return ctx.redirectTo(region === 'cn' ? `${proto}://cn.home.${root}${pathQ}` : `${proto}://${root}${pathQ}`);
        }
        if (site === 'hq' && parsed.prefix) {
          // HQ is a single global entry: cn.hq.* always returns to hq.
          return ctx.redirectTo(`${proto}://hq.${root}${pathQ}`);
        }
        if (parsed.prefix && region !== 'cn') {
          // Non-CN visitors hitting a cn. site directly -> redirect back to the unprefixed site, preserving path and query string
          return ctx.redirectTo(`${proto}://${hostFor(site, 'intl', root)}${pathQ}`);
        }
        if (!parsed.prefix && region === 'cn' && site !== 'hq') {
          // CN visitors hitting an unprefixed site directly -> bare domain/www pass the springboard first; other sites go straight to the corresponding cn. site, preserving path and query string
          if (parsed.isRoot || parsed.isWww) return ctx.redirectTo(`${proto}://cn.${root}${pathQ}`);
          return ctx.redirectTo(`${proto}://${hostFor(site, 'cn', root)}${pathQ}`);
        }
      }

      // —— Path-style layer, redirect half (T-116 batch 4) ——
      // Status-code policy: permanent address-shape retirements are 301 (legacy subdomain pages,
      // www aliasing, a segment root's missing trailing slash); landings that depend on the
      // visitor's language decision are 302 (root, no-segment pages, non-canonical segments) so
      // no cache can pin a visitor to one language's address.
      if (psInfo) {
        if (req.method === 'GET' && psInfo.status === 'double') return ctx.redirectTo(`${pathFor(psInfo.target, psInfo.lang, psInfo.inner)}${url.search}`, 302);
        if (req.method === 'GET' && psInfo.status === 'alias') return ctx.redirectTo(`${pathFor(psInfo.target, psInfo.lang, psInfo.inner)}${url.search}`, 302);
        if (req.method === 'GET' && psInfo.status !== 'ok') return ctx.redirectTo(`${pathFor(psInfo.target, lang, psInfo.inner)}${url.search}`, 302);
        /* loop56-exp: share-link ?lang= on a segment surface used to be
           silently ignored (segment outranked it, no redirect). Land on
           that language's segment instead; other params preserved. */
        if (req.method === 'GET' && psInfo.status === 'ok' && qLangRaw56 && qLangRaw56 !== segLang) {
          const sp56 = new URLSearchParams(url.search); sp56.delete('lang');
          const qs56 = sp56.toString();
          return ctx.redirectTo(`${pathFor(psInfo.target, qLangRaw56, psInfo.inner)}${qs56 ? `?${qs56}` : ''}`, 302);
        }
        if (psInfo.status === 'ok' && parsed.isWww) return ctx.redirectTo(`${proto}://${root}${url.pathname}${url.search}`, 301);
        if (psInfo.status === 'ok' && psInfo.inner === '/' && !url.pathname.endsWith('/')) return ctx.redirectTo(`${pathFor(psInfo.target, lang, '/')}${url.search}`, 301);
      } else if (onRootHost && !apiSite) {
        if (req.method === 'GET') {
          if (parsed.isWww) {
            const t = targetForSite('home', path) || 'home';
            return ctx.redirectTo(`${proto}://${root}${pathFor(t, lang, path)}${url.search}`, 301);
          }
          // Botswork upgrade (user plan 2026-11-18, item 1): opening the bare domain lands
          // directly in the conversation window — the apex root goes to the chat segment's
          // /agent, not the home whitepaper (which stays reachable at /home/<seg>/).
          if (path === '/') return ctx.redirectTo(pathFor('chat', lang, '/agent'), 302);
          if (path === '/download' || path === '/apps') return ctx.redirectTo(pathFor('apps', lang, '/apps'), 302);
          const owner = ownerOf(path, null);
          if (owner) return ctx.redirectTo(`${pathFor(owner, lang, path)}${url.search}`, 302);
          // Legacy shop lookup address (T-227): /order and its form
          // companions were the guest order-lookup page's home before
          // lookup moved behind sign-in (order cards / the in-chat
          // order list / the per-order page). Stale links still point
          // here — send them to the current chat entry, where signed-in
          // buyers find their orders, instead of a bare 404. GET only:
          // the old form posts have no live counterpart to preserve.
          if (path === '/order' || path.startsWith('/order/')) {
            return ctx.redirectTo(`${pathFor('chat', lang, '/agent')}${url.search}`, 302);
          }
        }
      } else if (!onRootHost && !parsed.local && req.method === 'GET' && site && site !== 'hq' && site !== 'shop' && site !== 'app' && site !== 'plugin'
        && !(site === 'auth' && (path.startsWith('/auth/') || path.startsWith('/oauth/') || path === '/.well-known/oauth-authorization-server'))
        && !(site === 'bute' && (path === '/manifest.json' || path.startsWith('/download/')))) {
        // Legacy subdomain page addresses permanently move to their path-style form (301).
        // Non-GET traffic keeps being served on the subdomain (a redirect would drop form
        // bodies), and the exempt faces never move: HQ/store/app by ruling, the pinned OAuth
        // paths on auth (provider callbacks under /auth/*, and the OAuth 2.1 authorization
        // server under /oauth/* plus its discovery document — the issuer origin is pinned
        // by the AS design, clients will not follow a 301 to a different origin's address),
        // and the download machine surface on bute.
        const t = targetForSite(site, path);
        if (t) {
          // T-236: an auth-subdomain URL that already wears the
          // path-style shape (/account/<seg>/...) must not be run
          // through pathFor — canonInner strips the native '/account'
          // prefix and the locale segment is then re-read as an inner
          // path, emitting the doubled /account/<seg>/<seg>/... form
          // (which 404s). The collision is unique to the account
          // target (its segment name IS the auth site's native
          // prefix); such an address only needs its host corrected
          // to the bare domain, path untouched.
          const alreadySeg = site === 'auth' ? /^\/account\/([a-z]{2,3}(?:[-_][a-z0-9]{2,8}){0,2})(\/.*)?$/i.exec(path) : null; /* loop61; loop62 three-segment */
          if (alreadySeg && langForSeg(alreadySeg[1])) {
            return ctx.redirectTo(`${proto}://${root}${path}${url.search}`, 301);
          }
          return ctx.redirectTo(`${proto}://${root}${pathFor(t, lang, path)}${url.search}`, 301);
        }
      }

      if (req.method === 'POST') ctx.form = await readBody(req).catch(() => ({}));

      // Store login-only gate, ahead of CSRF (see the shop route block
      // below for the full rationale): an anonymous POST to the store
      // under reviewHide must read as the same 404 as an anonymous GET,
      // not as a CSRF 403 that confirms the route exists.
      if (site === 'shop' && cfg.reviewHide && !user) { ctx.notFound(); return; }

      // —— CSRF enforcement (T-73 S-1): the enforced set and exemption list live in csrf.js (each entry justified).
      // A failed check always returns 403 and enters no route at all — zero write execution. The token comes from the _csrf form field
      // (injected by injectCsrfFields into server-rendered forms) or the X-CSRF-Token header (fetch surfaces).
      if (req.method === 'POST' && csrfRequired(site, path) && !csrfValid(cfg, cookies, ctx.form._csrf || req.headers['x-csrf-token'])) {
        /* loopcont33: csrf refusal carries localized copy, never bare English */
        const csrfMsg33 = pick('chat', lang).failStale;
        if (path.startsWith('/api/') || path.startsWith('/tg/')) return ctx.json(403, { error: 'csrf', ...(csrfMsg33 ? { message: csrfMsg33 } : {}) });
        return ctx.text(403, csrfMsg33 || 'Forbidden');
      }

      // —— Per-site routes ——
      if (site === 'home') {
        if (path === '/' || path === '') return ctx.html(200, homePage(ctx));
        // T-80: free-modules page, home only. Other sites have no /modules
        // route and answer 404 (verified by test).
        if (path === '/modules') return ctx.html(200, modulesPage(ctx));
        // Public pricing (2026-12-01): signed-out reachable, footer-linked,
        // and deliberately NOT gated by reviewHide — pricing is exactly
        // what a payment review is supposed to see.
        if (path === '/pricing') return ctx.html(200, pricingPage(ctx));
        if (path === '/apps') return ctx.html(200, await appsPage(ctx));
        return ctx.notFound();
      }
      if (site === 'auth') {
        if (RATE_PATHS.has(path) && rateLimited(ip)) {
          res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '600' }); res.end('Too many attempts. Try again later.'); return; /* loopnight23 */
        }
        // T-193: the route tables register the auth site's native shape
        // (/account/subscription/pay, /account/wallet, …), but on the
        // path-style account surface the canonical inner path drops the
        // '/account' prefix the segment already carries
        // (/account/<seg>/subscription/pay -> inner /subscription/pay).
        // The non-localized hand-scattered form (/account/subscription/pay
        // on the bare domain) also lands here with that stripped inner.
        // Match the request path as-is first (native shape, doubled
        // path-style shape), then its '/account'-prefixed expansion —
        // both address forms serve the same routes.
        const authCandidates = path.startsWith('/account/') || path === '/account' || path === '/'
          ? [path] : [path, `/account${path}`];
        for (const p of authCandidates) {
          for (const [method, re, handler] of [...quickLoginRoutes, ...oauthRoutes, ...authRoutes]) {
            if (method !== req.method) continue;
            const m = p.match(re);
            if (m) {
              await handler(ctx, m);
              if (RATE_PATHS.has(path)) noteAttempt(ip, lastRedirect.includes('error='));
              return;
            }
          }
          // Subscription surfaces (2026-11-20): account-page payment flows under
          // /account/subscription/* — same site, same session + CSRF discipline.
          // Wallet surfaces (T-175 W2) ride the same dispatch.
          // Shop-order pages (T-221): the hosted-payment return surface
          // /account/orders/<no> rides it too.
          for (const [method, re, handler] of [...subRoutes, ...walletRoutes, ...shopOrderRoutes]) {
            if (method !== req.method) continue;
            const m = p.match(re);
            if (m) { await handler(ctx, m); return; }
          }
        }
        return ctx.notFound();
      }
      if (site === 'hq') {
        // Same-grade rate limiting for /login, /init, /2fa: once the failure count reaches the threshold, return 429 first (T-73 S-4 completed the counting wiring)
        if (req.method === 'POST' && HQ_RATE_PATHS.has(path) && rateLimited(ip, 'hq')) {
          res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '600' }); res.end('Too many attempts. Try again later.'); return; /* loopnight23 */
        }
        for (const [method, re, handler] of hqRoutes) {
          if (method !== req.method) continue;
          const m = path.match(re);
          if (m) {
            await handler(ctx, m);
            if (req.method === 'POST' && HQ_RATE_PATHS.has(path)) noteAttempt(ip, lastRedirect.includes('error='), 'hq');
            return;
          }
        }
        return ctx.notFound();
      }
      if (site === 'chat') {
        for (const [method, re, handler] of chatRoutes) {
          if (method !== req.method) continue;
          const m = path.match(re);
          if (m) { await handler(ctx, m); return; }
        }
        return ctx.notFound();
      }
      if (site === 'bute') {
        if (path === '/manifest.json') return ctx.json(200, buildManifest(cfg));
        if (path.startsWith('/download/updates/') && serveUpdateFile(ctx, path)) return;
        if (path.startsWith('/download/') && serveDownload(ctx, path)) return;
        if (path === '/') return ctx.html(200, butePage(ctx));
        return ctx.notFound();
      }
      if (site === 'help') { if (path === '/') return ctx.html(200, helpPage(ctx)); return ctx.notFound(); }
      if (site === 'shop') {
        // Review-hide (cfg.reviewHide), store visibility decision
        // 2026-12-12: the store is login-only. Anonymous visitors keep
        // getting 404 on every store route (the public face stays
        // hidden — sitemap, nav and other discovery surfaces are
        // untouched), while a valid session serves the store. The one
        // bw_session cookie covers both entries: web sign-in, and the
        // MLF-Ai native login (POST /api/app/login mints the same
        // session cookie with Domain=.botswork.me, which the app
        // WebView carries to store.botswork.me). `user` is resolved
        // above via getSessionUser, so blocked accounts (null) stay
        // locked out. The shop internal JSON face above (the TG store
        // gateway's machine surface) is not a web surface and keeps
        // working untouched; the plugin host gate below is unchanged.
        if (cfg.reviewHide && !user) { ctx.notFound(); return; }
        // Order-lookup three-path IP rate limiting (T-73 S-2): same policy as the sign-in surface, an independent shop bucket; failures are flagged by handlers via ctx.rateFail
        if (req.method === 'POST' && RATE_PATHS.has(path) && rateLimited(ip, 'shop')) {
          res.writeHead(429, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '600' }); res.end('Too many attempts. Try again later.'); return; /* loopnight23 */
        }
        for (const [method, re, handler] of shopRoutes) {
          if (method !== req.method) continue;
          const m = path.match(re);
          if (m) {
            await handler(ctx, m);
            if (req.method === 'POST' && RATE_PATHS.has(path)) noteAttempt(ip, ctx.rateFail === true, 'shop');
            return;
          }
        }
        return ctx.notFound();
      }
      if (site === 'docs') {
        if (path === '/' || path === '') return ctx.html(200, docsPage(ctx, 'index'));
        if (path === '/guide') return ctx.html(200, docsPage(ctx, 'guide'));
        if (path === '/dev') return ctx.html(200, docsPage(ctx, 'dev'));
        if (path === '/api') return ctx.html(200, docsPage(ctx, 'api'));
        if (path === '/quota') return ctx.html(200, docsPage(ctx, 'quota'));
        if (path === '/connect') return ctx.html(200, connectPage(ctx));
        return ctx.notFound();
      }
      if (site === 'api') {
        if (path === '/' || path === '') return ctx.html(200, await apiLandingPage(ctx));
        return ctx.notFound();
      }
      if (site === 'community') {
        for (const [method, re, handler] of [...communityRoutes, ...groupRoutes, ...dmRoutes]) {
          if (method !== req.method) continue;
          const m = path.match(re);
          if (m) { await handler(ctx, m); return; }
        }
        return ctx.notFound();
      }
      if (site === 'app') {
        // Download face (Liam 2026-12-13): app.botswork.me is the
        // public app-download address. Plain browser visits to the
        // root (and /apps, /download) serve the same download page
        // as botswork.me/apps. The Telegram Mini App keeps this host:
        // ?startapp= deep links fall through to appRoutes below, and
        // a WebApp launch carries #tgWebAppData in the fragment
        // (invisible to the server), so the download page bounces
        // that case client-side to /miniapp with search+hash intact.
        if (req.method === 'GET' && (path === '/apps' || path === '/apps/' || path === '/download'
          || (path === '/' && !url.searchParams.has('startapp')))) {
          const dl = await appsPage(ctx);
          const bounce = '<script>(function(){var h=location.hash||"";'
            + 'if(/tgWebApp(Data|Version|Platform)=/.test(h))'
            + 'location.replace("/miniapp"+location.search+h);})();</script>';
          return ctx.html(200, dl.replace('<head>', '<head>' + bounce));
        }
        // Legacy payment-return address (T-227): the pre-T-221 card
        // checkout success URL pointed at app./agent, but this host
        // never had an /agent page — the first real card buyer landed
        // on a bare 404 right after paying. Mirror the apex (which
        // 302s /agent to the chat entry) so a stale return or
        // bookmark lands in the conversation, where the order card
        // shows the delivery.
        if (req.method === 'GET' && (path === '/agent' || path === '/agent/')) {
          return ctx.redirectTo(`${proto}://${root}${pathFor('chat', lang, '/agent')}${url.search}`, 302);
        }
        for (const [method, re, handler] of appRoutes) {
          if (method !== req.method) continue;
          const m = path.match(re);
          if (m) { await handler(ctx, m); return; }
        }
        return ctx.notFound();
      }
      if (site === 'plugin') {
        // Review-hide (cfg.reviewHide): the plugin host's whole web
        // face (market, plugin pages, submission) is not served —
        // every route 404s, signed in or out. The plugin entitlement
        // machine face (PLUGIN_INTERNAL_PREFIX, loopback + shared
        // secret) is separate and keeps working untouched.
        // T-176 batch 3口径变化 (design §八.8): the signed-token
        // component faces under /c/ stay served under reviewHide.
        // They are not public display — every one needs an
        // HMAC-signed, expiring token minted for one user/chat, and
        // the TG bots' approval cards, plugin-buy cards and the
        // /plugins market page all deep-link here; hiding them
        // would break the conversational surfaces the hidden pages
        // were moved INTO, while a tokenless visitor still gets the
        // same 404 terminal (an invalid token renders not-found).
        if (cfg.reviewHide && !path.startsWith('/c/')) { ctx.notFound(); return; }
        for (const [method, re, handler] of pluginRoutes) {
          if (method !== req.method) continue;
          const m = path.match(re);
          if (m) { await handler(ctx, m); return; }
        }
        return ctx.notFound();
      }
      return ctx.notFound();
    } catch (e) {
      /* loopnight14: after headers are out (SSE stream, download,
         partial HTML) appending the words 'Internal error' corrupts
         the payload the client is already consuming; after a normal
         end it is noise. Only a fresh response gets the 500 body —
         a started one is cut so the client sees truncation, not
         forged tail bytes. */
      try {
        if (!res.headersSent && !res.writableEnded) {
          res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); /* loopnight23 */
          res.end('Internal error');
        } else if (!res.writableEnded) res.destroy();
      } catch { /* socket already gone */ }
      console.error('[botswork-sites]', e);
    }
  });
  // WS upgrade split: the live-card viewer proxy (app subdomain /api/viewer/ws, T-32) takes precedence,
  // then group chat (community subdomain /ws, src/ws.js); anything belonging to no layer is destroyed (no half-open connections left).
  server.on('upgrade', (req, socket, head) => {
    try {
      // Preview surface: group-chat / DM clients connect to
      // <prefix>/ws (window.BW_BASE); strip the prefix so the WS
      // handlers see their ordinary path.
      if (cfg.previewPrefix && typeof req.url === 'string'
        && (req.url === cfg.previewPrefix || req.url.startsWith(`${cfg.previewPrefix}/`))) {
        req.url = req.url.slice(cfg.previewPrefix.length) || '/';
      }
      if (handleViewerUpgrade(req, socket, head, { db, cfg })) return;
      if (!handleGroupUpgrade(req, socket, head, { db, cfg, hub })) socket.destroy();
    } catch (e) {
      console.error('[botswork-sites] ws upgrade failed', e);
      try { socket.destroy(); } catch { /* noop */ }
    }
  });
  return { server, cfg, db, hub };
}

// Startup criterion: this file is the direct entry point, or it is launched by PM2 (the PM2 wrapper rewrites argv[1],
// so comparing import.meta.url alone would misjudge it as "not the entry" and exit silently — hit in production on 2026-11-11).
// Tests load this module via import without a pm_id environment, so they never trigger listening.
const launchedByPm2 = typeof process.env.pm_id !== 'undefined';
if (launchedByPm2 || import.meta.url === `file://${process.argv[1]}`) {
  /* loopnight71 process lifecycle (entry only, never test imports):
     - A stray unhandledRejection (fire-and-forget settle/mail/poll
       paths) used Node's default: kill the whole sites process and
       drop every user for one isolated async failure. Log it
       (throttled per message) and keep serving; the idempotent
       sweeps retry the work itself.
     - uncaughtException keeps the crash (state is unknown) but
       logs first and exits 1 so pm2 restarts a clean process
       instead of a half-dead one.
     - SIGINT/SIGTERM (pm2 restart sends SIGINT, SIGKILL after its
       kill timeout) drain instead of cutting in-flight requests:
       stop accepting, close idle sockets, give short requests a
       bounded grace, then force-close (SSE/WS clients reconnect
       and retry idempotently) and exit 0 inside pm2's window.
       A second signal exits at once. */
  const rejectionSeen = new Map();
  process.on('unhandledRejection', (reason) => {
    const msg = String((reason && reason.message) || reason || 'unknown').slice(0, 200);
    const now = Date.now();
    const prev = rejectionSeen.get(msg);
    if (prev && now - prev.at < 60000) { prev.n += 1; return; }
    if (prev && prev.n > 1) console.error(`[botswork-sites] unhandledRejection x${prev.n} suppressed: ${msg}`);
    rejectionSeen.set(msg, { at: now, n: 1 });
    if (rejectionSeen.size > 64) rejectionSeen.clear();
    console.error('[botswork-sites] unhandledRejection (kept serving)', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[botswork-sites] uncaughtException, exiting for clean restart', err);
    process.exit(1);
  });
  const { server, cfg, db } = createApp();
  let draining = false;
  const drain = (sig) => {
    if (draining) { console.error(`[botswork-sites] second ${sig}, exiting now`); process.exit(0); }
    draining = true;
    console.log(`[botswork-sites] ${sig}: draining (stop accepting, bounded grace)`);
    const force = setTimeout(() => {
      try { server.closeAllConnections?.(); } catch { /* noop */ }
      process.exit(0);
    }, 1000);
    /* A request finishing inside the grace turns idle keep-alive and
       would otherwise pin server.close until the force timer; sweep
       idle sockets through the drain so we exit as soon as the last
       in-flight request lands (well inside pm2's kill window). */
    const idleSweep = setInterval(() => { try { server.closeIdleConnections?.(); } catch { /* noop */ } }, 100);
    try {
      server.close(() => { clearTimeout(force); clearInterval(idleSweep); process.exit(0); });
      server.closeIdleConnections?.();
    } catch { clearTimeout(force); clearInterval(idleSweep); process.exit(0); }
  };
  process.on('SIGINT', () => drain('SIGINT'));
  process.on('SIGTERM', () => drain('SIGTERM'));
  // Self status writer (T-99): this process writes data/status.json itself (help status card +
  // footer status dot read it); started only on the real entry path, never on test imports.
  startStatusWriter(cfg, db);
  // TG notification poller (T-32): sleeps internally when no bot token is configured; webhook registration is best-effort once, failures only logged.
  createTgNotifier({ db, cfg }).start();
  // TG 双机器人网关桥（T4）：启动先把 HQ 已存的机器人配置写出到网关配置
  // 文件（冷启动下发，HQ 保存时另有一次写出），再起状态轮询写旁路行
  // （桥密钥未配时轮询器内部睡眠，HQ 状态卡显「尚未上报」）。
  writeGatewayConfig(cfg, (k, m) => console.log(`[botswork-sites] ${k}: ${m}`));
  createTgGatewayStatusPoller({ cfg, db, log: (k, ...a) => console.log(`[botswork-sites] ${k}`, ...a) }).start();
  registerTgWebhook(cfg)
    .then((r) => console.log(`[botswork-sites] tg webhook: ${r.skipped || (r.ok ? 'registered' : `failed (${r.description || ''})`)}`))
    .catch((e) => console.error('[botswork-sites] tg webhook register failed', e));
  server.listen(cfg.port, cfg.host, () => {
    console.log(`botswork-sites listening on ${cfg.host}:${cfg.port} (root domain: ${cfg.rootDomain})`);
    prewarmStaticCompression(cfg.root);
  });
}
