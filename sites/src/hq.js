// hq.: the BotWork master console (single global entry, no regional split; region is only a filter dimension inside the console).
// No public registration: there is no sign-up route. root is created once by the src/hq-init.js CLI; once it exists, initialization closes itself;
// root's first sign-in forces TOTP 2FA enrollment before entering the console; later admins can only be created by root inside the console; there is no public recovery.
// Visualization modules port SA's admin surface and make them real (mapping in the delivery report): provider directory (providers-catalog shape),
// usage ledger (billing ledger/totals shape), to-do queue (approvals pending-list shape),
// team (hq_admins), system status (status + collector + DB statistics) — all fed BotWork's own real data;
// with no data they show an honest empty state, never a skeleton placeholder. Key material shows only status/masks, never the original.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { hashPassword, hashPasswordAsync, verifyPasswordAsync, DUMMY_PASSWORD_HASH, revokeAppTokens, revokeLoginTickets } from './auth.js';
import { revokeAllForSubject } from './oauth-as.js';
import { newTotpSecret, verifyTotpCounter, otpauthUrl } from './totp.js';
import { normalizeEmailInput, emailOk } from './ident-norm.js'; /* loopnight43 */
import { foldSearch, searchHit } from './search-fold.js'; /* loopnight63 */
import { audit } from './db.js';
import { page, rv, esc } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { pick, LANGS, htmlLang } from './i18n.js'; /* loop74 */
import { buildManifest, loadStatus } from './pages-sites.js';
import { SETTING_DEFS, SETTING_GROUPS, getSetting, setSetting, maskSecret, settingsView, applyDbSettings, BUNNY_BASE_URL_DEFAULT, HOSTED_MODEL_PROVIDERS, parseHostedModelKeys, serializeHostedModelKeys, hostedModelKeysView, derivePoolRoles } from './settings.js';
import { loadPoolHealth, poolUsageWindows, derivePoolDisplayState, clearPoolEntryHealth, deletePoolEntryStats } from './pool-attribution.js';
import { assertPublicHttpUrl, resolvePublicAddresses, pinnedFetch, readResponseText } from './plugin-ssrf.js';
import { isPoolBand } from './brand.js';
import { writeGatewayConfig, readBotStatusRow, readBizStatsRow, bizStopUser } from './tg-gateway.js';
import { confirmSubOrder, getSubOrder, executeSubOrderRollback } from './sub-orders.js';
import { walletAccountsList, walletLedgerList, walletRecentLedger, walletReconcile, walletState, walletAdjust, walletSetStatus, walletClearFlag, usdToCents } from './wallet.js';
import { pointsAccountsList, pointsLedgerList, pointsRecentLedger, pointsReconcile, pointsState, pointsAdjust, pointsSetStatus, pointsClearFlag } from './points.js';
import { queueSectionHtml, entitlementsSectionHtml } from './plugin-review-queue.js';
import { cmpSemver, parseSemverParts } from './semver.js'; /* loop119 */
import { runAiReview } from './plugin-ai-review.js';
import { providerDirectory } from './pages-chat.js';
import { classifyModelCaps50 } from './user-api.js'; /* loop147 */
import { upstreamConfigured, upstreamConfig, fetchUpstreamBalance } from './upstream.js';
import { listProducts, getProduct, parseFieldSpec, buildFieldSpec, fmtPrice, ORDER_STATUSES, STATUS_LABEL, setOrderStatus, BUFF_PRODUCT_FIELDS, FIELD_TYPES, refreshBuffOrder, parseBuffDetail, BUFF_LINE_LABEL, paymentInfo, AS_OPEN, getOpenAfterSale, listAfterSales, getAfterSale, openAfterSale, afterSaleKinds, changeFeeApplies, SHOP_CATEGORIES, isCategory, I18N_PRIMARY_LANGS, getProductI18n, upsertProductI18n, productI18nState, pullPriceFor, suggestCategory, productSources, listProductSources, upsertProductSource, removeProductSource, listUpstreamCalls, confirmOrderPaid, validRefundAddress } from './shop.js'; /* loopcont14 */
import { SHOP_PROVIDER_IDS, providerName, providerConfigured, configuredProviders, fetchProviderCatalog, fetchProviderBalanceRows, costToUsdt } from './shop-providers.js';
import { triggerProductTranslation } from './shop-i18n-ai.js';
import { triggerProductSearchKeys } from './shop-keys-ai.js';
import {
  listAnnouncementsAdmin, annRows, saveAnnouncement, listReports, getReport, getPost,
} from './community.js';
import {
  getGroup as getGroupRow, listMembers as listGroupMembers, dissolveGroup,
  kickMember as kickGroupMember, muteMember as muteGroupMember, transferOwnership,
} from './groups.js';

const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
/* loop103: HQ money grouped like shop/plugin (was $1234567.89,
   $-1.23 refunds, $0.00/$NaN for unknown balances). */
const fmtUsd103 = (dollars) => { if (dollars == null || typeof dollars === 'boolean' || (typeof dollars === 'string' && !dollars.trim())) return '—'; const v = Number(dollars); if (!Number.isFinite(v)) return '—'; const r = Math.round(v * 100); return `${r < 0 ? '-' : ''}$${(Math.abs(r) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const fmtCents103 = (cents) => (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim()) || !Number.isFinite(Number(cents)) ? '—' : fmtUsd103(Number(cents) / 100));
/* loop104: HQ sizes were KB-only (1.2GB db read 1234567.8 KB,
   unknown release size NaN KB) beside loop100 B/KB/MB/GB faces;
   counts bare beside loop103 grouped money. Unknown reads a
   dash, never NaN/0.0 KB; real 0 is 0 B like every face. */
const fmtSize104 = (n, lang) => { if (n == null || typeof n === 'boolean' || (typeof n === 'string' && !n.trim())) return '—'; const v = Number(n); if (!Number.isFinite(v) || v < 0) return '—'; const loc = htmlLang(lang); if (v < 1024) return `${Math.floor(v).toLocaleString(loc)} B`; const u = ['KB', 'MB', 'GB', 'TB']; let x = v / 1024, i = 0; while (x >= 1023.95 && i < 3) { x /= 1024; i++; } return `${x.toLocaleString(loc, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${u[i]}`; };
const fmtCnt104 = (n, lang) => { if (n == null || typeof n === 'boolean' || (typeof n === 'string' && !n.trim())) return '—'; const v = Number(n); return Number.isFinite(v) ? Math.round(v).toLocaleString(htmlLang(lang)) : '—'; };
/* loopnight16: pagers rendered one link per page (audit log grows
   forever — thousands of links in one page). Windowed numbers. */
const pagerNums = (pageNo, pages) => [...new Set([1, 2, pageNo - 1, pageNo, pageNo + 1, pages - 1, pages].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
/* loopnight30: decodeURIComponent('%zz') threw URIError out of the
   sub-order routes — a malformed order number is a miss, not a 500. */
const safeDecode = (v) => { try { return decodeURIComponent(String(v)); } catch { return String(v); } };
export const HQ_COOKIE = 'bw_hq';

export function createRootAdmin(db, email, password) {
  /* loopnight30: check-then-insert was not one unit — the web /init
     and the CLI racing (or two /init posts in two processes) could
     both pass the no-root check and mint two roots; role has no
     unique constraint to catch it. Hash first (slow), then claim
     inside IMMEDIATE. */
  const passwordHash = hashPassword(password);
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare(`SELECT id FROM hq_admins WHERE role = 'root'`).get()) throw new Error('root_exists');
    if (db.prepare('SELECT id FROM hq_admins WHERE email = ?').get(email)) throw new Error('email_exists');
    const info = db.prepare('INSERT INTO hq_admins (email, password_hash, role, created_at) VALUES (?,?,?,?)')
      .run(email, passwordHash, 'root', Date.now());
    const row = db.prepare('SELECT id, email, role FROM hq_admins WHERE id = ?').get(info.lastInsertRowid);
    db.exec('COMMIT');
    return row;
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* noop */ } throw e; }
}

// —— One-time web initialization (T-30, replacing the CLI as the main path; the CLI remains as a fallback) ——
// The form appears only when all three gates pass: 1) no root exists (existence makes /init a permanent 404, the same decision point as createRootAdmin);
// 2) the window marker data/.init-open (same directory as the db; deploy.sh writes a Unix-seconds timestamp, valid 30 minutes —
// the window-opening right = server file rights, no lower than the CLI threshold); 3) rate limiting / IP allowlist (server.js's hq section, same grade as sign-in).
const rootExists = (db) => Boolean(db.prepare(`SELECT id FROM hq_admins WHERE role = 'root'`).get());
const INIT_WINDOW_SEC = 30 * 60;
export function initWindowOpen(cfg, nowMs = Date.now()) {
  if (!cfg.dbPath || cfg.dbPath === ':memory:') return false;
  try {
    const marker = join(dirname(cfg.dbPath), '.init-open');
    if (statSync(marker).size > 64) return false; /* loopnight30: whole-file read of an unbounded marker */
    const ts = Number(readFileSync(marker, 'utf8').trim());
    if (!Number.isFinite(ts) || ts <= 0) return false;
    const ageSec = nowMs / 1000 - ts;
    return ageSec >= -60 && ageSec <= INIT_WINDOW_SEC; // tolerate 60 seconds of clock skew
  } catch { return false; }
}

function initPage(ctx, error = '') {
  const t = T(ctx);
  const body = `<div class="narrow"><div class="form-card">
    ${rv(`<h1>${t.init.title}</h1><p class="mut small">${t.init.sub}</p>
    ${error ? `<div class="alert err">${esc(error)}</div>` : ''}
    <form method="post" action="/init">
      <div class="field"><label>${t.init.email}</label><input autocapitalize="off" spellcheck="false" name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label>${t.init.password}</label><input name="password" type="password" autocomplete="new-password" required placeholder="${esc(t.init.pwPh || '')}"></div>
      <div class="field"><label>${t.init.confirm}</label><input name="confirm" type="password" autocomplete="new-password" required></div>
      <button class="submit" type="submit">${t.init.submit}</button>
    </form>
    <p class="switch-line"><a href="${ctx.links.home}">${t.login.backHome}</a></p>`, 0)}
  </div></div>`;
  return page({ ...ctx, site: 'hq', title: t.init.pageTitle, body });
}

function initClosedPage(ctx) {
  const t = T(ctx);
  const body = `<div class="narrow"><div class="form-card">
    ${rv(`<h1>${t.init.closedTitle}</h1><p class="mut small">${t.init.closedBody}</p>
    <p class="switch-line"><a href="${ctx.links.home}">${t.login.backHome}</a></p>`, 0)}
  </div></div>`;
  return page({ ...ctx, site: 'hq', title: t.init.pageTitle, body });
}

// —— HQ session validity (T-73 S-4 review gap-fill): previously hq_sessions rows had no server-side expiry at all;
// the cookie's 12h Max-Age was only a client constraint, so a copied token could be used on the server indefinitely;
// bind/verify stage sessions were valid forever and /2fa allowed unlimited code attempts. Two rules are now pinned:
// stage sessions (bind/verify) expire 30 minutes after creation (same policy as the 30-minute init window);
// full sessions expire after 12 idle hours (aligned with the cookie Max-Age). Expired rows are deleted and treated as signed out.
export const HQ_STAGE_TTL_MS = 30 * 60 * 1000;
export const HQ_FULL_IDLE_MS = 12 * 3600 * 1000;
function getHqSession(ctx) {
  const token = ctx.cookies[HQ_COOKIE];
  if (!token) return null;
  const row = ctx.db.prepare(`SELECT s.id AS sid, s.admin_id, s.stage, s.created_at, s.last_seen, a.email, a.role, a.totp_secret, a.totp_bound FROM hq_sessions s JOIN hq_admins a ON a.id = s.admin_id WHERE s.token_hash = ?`)
    .get(sha256hex(token));
  if (!row) return null;
  const now = Date.now();
  /* loopnight30: full sessions only had the 12h IDLE window — a
     copied token used at least once per 12h lived forever, while
     the cookie it came from dies at 12h regardless of activity.
     Absolute cap from creation, same 12h the cookie promises. */
  const expired = row.stage !== 'full'
    ? now - row.created_at > HQ_STAGE_TTL_MS
    : now - row.last_seen > HQ_FULL_IDLE_MS || now - row.created_at > HQ_FULL_IDLE_MS;
  if (expired) {
    ctx.db.prepare('DELETE FROM hq_sessions WHERE id = ?').run(row.sid);
    return null;
  }
  if (now - row.last_seen > 60000) ctx.db.prepare('UPDATE hq_sessions SET last_seen = ? WHERE id = ?').run(now, row.sid); /* loopnight20: was a write per HQ request; 60s throttle like web sessions (12h idle window unaffected in practice) */
  return row;
}

function startHqSession(ctx, admin) {
  /* loopnight30: every sign-in added a session row and prior
     stage (bind/verify) rows stayed redeemable for their 30
     minutes — a fresh password sign-in must supersede the pending
     2FA stage, and dead rows sweep here instead of accumulating. */
  try {
    ctx.db.prepare("DELETE FROM hq_sessions WHERE admin_id = ? AND stage != 'full'").run(admin.id);
    ctx.db.prepare('DELETE FROM hq_sessions WHERE created_at < ?').run(Date.now() - HQ_FULL_IDLE_MS);
  } catch { /* hygiene only */ }
  const token = randomBytes(32).toString('base64url');
  ctx.db.prepare('INSERT INTO hq_sessions (admin_id, token_hash, stage, created_at, last_seen) VALUES (?,?,?,?,?)')
    .run(admin.id, sha256hex(token), admin.totp_bound ? 'verify' : 'bind', Date.now(), Date.now());
  ctx.setCookie(HQ_COOKIE, token, 12 * 3600);
}

// Unified sub-page gate: signed out -> back to the sign-in page; 2FA not passed -> /2fa; passed -> return the session
function fullSess(ctx) {
  /* loopnight30: the IP allowlist gated only /login and /init —
     a session minted from an allowed address (or before the list
     was configured) used the whole console from any address.
     The list, when configured, gates the console itself. */
  if (!ipAllowed(ctx)) { ctx.text(403, 'Forbidden'); return null; }
  const sess = getHqSession(ctx);
  if (!sess) { ctx.redirect('/'); return null; }
  if (sess.stage !== 'full') { ctx.redirect('/2fa'); return null; }
  return sess;
}

// HQ copy uses the hq namespace dictionary (T-27 full extraction, 15 languages); T(ctx) takes the current language view.
const T = (ctx) => pick('hq', ctx.lang);
/* loop149-silly: HQ POST no-ops (stale state / empty required field /
   vanished row) redirected exactly like success. Pages that land
   with ?msg=invalid now show one localized error line; success
   redirects are unchanged. */
const hqErr149 = (ctx) => ctx.query.msg === 'invalid'
  ? `<div class="alert err" style="margin-bottom:14px">${esc(T(ctx).shell.errAction149)}</div>` : '';
const fmt = (ts) => bwTs(ts); /* loopnight88: was raw UTC, now local via app.js */

function loginPage(ctx, error = '') {
  const t = T(ctx);
  const body = `<div class="narrow"><div class="form-card">
    ${rv(`<h1>${t.login.title}</h1><p class="mut small">${t.login.sub}</p>
    ${error ? `<div class="alert err">${esc(error)}</div>` : ''}
    <form method="post" action="/login">
      <div class="field"><label>${t.login.email}</label><input autocapitalize="off" spellcheck="false" name="email" type="email" autocomplete="username" required></div>
      <div class="field"><label>${t.login.password}</label><input name="password" type="password" autocomplete="current-password" required></div>
      <button class="submit" type="submit">${t.login.submit}</button>
    </form>
    <p class="switch-line"><a href="${ctx.links.home}">${t.login.backHome}</a></p>`, 0)}
  </div></div>`;
  return page({ ...ctx, site: 'hq', title: t.login.pageTitle, body });
}

function twofaPage(ctx, sess, error = '') {
  const t = T(ctx);
  const binding = sess.stage === 'bind';
  const secret = sess.totp_secret;
  const body = `<div class="narrow"><div class="form-card">
    ${rv(`<h1>${t.twofa.title}</h1>
    <p class="mut small">${binding ? t.twofa.subBind : t.twofa.subVerify}</p>
    ${binding ? `<div class="card" style="margin-top:14px"><p class="tiny">${esc(t.twofa.secretLabel || 'Secret')}</p><p class="mono" style="word-break:break-all">${esc(secret)}</p><p class="tiny" style="margin-top:10px">${esc(t.twofa.linkLabel || '')}</p><p class="tiny" style="word-break:break-all">${esc(otpauthUrl(secret, sess.email))}</p></div>` : ''}
    ${error ? `<div class="alert err">${esc(error)}</div>` : ''}
    <form method="post" action="/2fa">
      <div class="field"><label>${t.twofa.code}</label><input autocapitalize="off" spellcheck="false" name="code" inputmode="numeric" autocomplete="one-time-code" required maxlength="12"></div>
      <button class="submit" type="submit">${t.twofa.submit}</button>
    </form>`, 0)}
  </div></div>`;
  return page({ ...ctx, site: 'hq', title: '2FA · Bot Work HQ', body });
}

// —— Master console shell (T-68 D-5 part 2, following the new HQ sketch): grouped sidebar on the left ——
// group mini-headings, selected-block highlighting, Settings/Help/Account pinned to the bottom, top and bottom fixed with a scrolling middle; the main area is on the right.
// NAV is the complete real route list (14 entries, none missing); the sidebar groups are only a presentation grouping of the same routes;
// Settings is pulled out of its group and pinned to the bottom (matching the sketch), and Help links to the help site (ctx.links.help).
const NAV = [
  ['/', 'dash'], ['/users', 'users'], ['/providers', 'providers'],
  ['/settings', 'settings'], ['/shop', 'shop'], ['/orders', 'orders'], ['/sub-orders', 'subOrders'], ['/wallet', 'wallet'], ['/plugins', 'plugins'],
  ['/after-sales', 'afterSales'],
  ['/usage', 'usage'], ['/feedback', 'feedback'], ['/tasks', 'tasks'],
  ['/system', 'system'],
  ['/community/announcements', 'announce'], ['/community/reports', 'reports'],
  ['/community/groups', 'groups'],
];
const NAV_BY_HREF = Object.fromEntries(NAV.map(([h, k]) => [h, [h, k]]));
const navPick = (...hrefs) => hrefs.map(h => NAV_BY_HREF[h]);
const NAV_GROUPS = [
  ['ops', navPick('/', '/tasks', '/feedback')],
  ['services', navPick('/providers', '/usage', '/system')],
  ['shop', navPick('/shop', '/orders', '/sub-orders', '/wallet', '/after-sales', '/plugins')],
  ['community', navPick('/community/announcements', '/community/reports', '/community/groups')],
  ['account', navPick('/users')],
];
// Sidebar count badges (Shopify style, computed live from the real queues; when a count cannot be obtained it is not shown — numbers are never fabricated)
function navBadge(ctx, href) {
  try {
    const db = ctx.db;
    const cnt = (sql) => db.prepare(sql).get().n;
    const OPEN_ORDERS = "SELECT COUNT(*) AS n FROM orders WHERE status IN ('pending_payment','processing','fulfill_error','refund_requested','refund_approved')";
    let n = 0;
    if (href === '/tasks') n = cnt(OPEN_ORDERS) + cnt("SELECT COUNT(*) AS n FROM after_sales WHERE status IN ('requested','processing','approved')") + cnt('SELECT COUNT(*) AS n FROM users WHERE deletion_requested_at IS NOT NULL');
    else if (href === '/orders') n = cnt(OPEN_ORDERS);
    else if (href === '/sub-orders') n = cnt("SELECT COUNT(*) AS n FROM sub_orders WHERE status = 'claimed'") + cnt("SELECT COUNT(*) AS n FROM sub_orders WHERE refund_state IN ('rollback_pending','rolling_back')");
    else if (href === '/wallet') n = cnt('SELECT COUNT(*) AS n FROM wallet_accounts WHERE flagged = 1');
    else if (href === '/community/reports') n = cnt("SELECT COUNT(*) AS n FROM community_reports WHERE status = 'open'");
    else if (href === '/providers') n = catalogEntries(ctx).length;
    else return '';
    return n > 0 ? `<span class="hq-cnt">${n}</span>` : '';
  } catch { return ''; }
}
// HQ-only styles and hover-detail script (injected via page()'s extraHead; app.css untouched;
// class names all carry the hq- prefix and share the site-wide skin tokens: spring/durations/porcelain white/functional blue).
const HQ_HEAD = `<style>
.hq-wrap{padding-top:22px;padding-bottom:44px}
.hq-shell{display:flex;gap:22px;align-items:flex-start}
.hq-side{width:248px;flex:none;background:var(--card);border:1px solid var(--line-2);border-radius:var(--radius);display:flex;flex-direction:column;position:sticky;top:76px;max-height:calc(100dvh - 96px);overflow:hidden}
.hq-brand{display:flex;align-items:center;gap:10px;padding:14px 14px 10px;flex:none;min-width:0}
.hq-logo{width:34px;height:34px;border-radius:10px;background:#05060A;color:#fff;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:14px;flex:none}
.hq-brand strong{font-size:14.5px;display:block;line-height:1.25}
.hq-brand small{font-size:11px;color:var(--ink-3);display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hq-nav{flex:1;overflow-y:auto;padding:2px 10px 10px;min-height:0;scrollbar-width:thin}
.hq-group{margin-top:12px}
.hq-group-t{font-size:11px;font-weight:700;letter-spacing:.08em;color:var(--ink-3);padding:0 10px;margin-bottom:5px}
.hq-it{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:10px;font-size:13.5px;color:var(--ink-2);text-decoration:none;transition:background var(--dur-2) ease,color var(--dur-2) ease}
.hq-it:hover{background:var(--chip);color:var(--ink)}
.hq-it:active{background:var(--line);color:var(--ink)}
.hq-it.on{background:var(--ink);color:var(--bg-soft);font-weight:600}
.hq-it.on:active{opacity:.82}
.hq-dot{width:7px;height:7px;border-radius:50%;background:var(--accent);flex:none;opacity:0}
.hq-it.on .hq-dot{opacity:1}
.hq-cnt{margin-left:auto;font-size:11px;background:var(--chip);border-radius:999px;padding:1px 7px;color:var(--ink-2);font-variant-numeric:tabular-nums;flex:none}
.hq-it.on .hq-cnt{background:rgba(140,140,140,.28);color:inherit}
.hq-foot{flex:none;border-top:1px solid var(--line-2);padding:10px}
.hq-acct{display:flex;align-items:center;gap:8px;padding:8px 10px 2px;font-size:12.5px;color:var(--ink-2);min-width:0}
.hq-avatar{width:28px;height:28px;border-radius:50%;background:var(--accent);color:var(--accent-ink);display:flex;align-items:center;justify-content:center;font-weight:700;font-size:12px;flex:none}
.hq-acct-tx{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hq-main{flex:1;min-width:0}
.hq-main .grid>*{min-width:0}
.hq-main .card{min-width:0}
.hq-top{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:18px}
.hq-num{font-variant-numeric:tabular-nums}
.pill.hq-ok{background:#E7F4E9;border-color:#BFE3C4;color:#1E7D32}
.pill.hq-dead{color:var(--ink-3);text-decoration:line-through}
.hq-bars{display:flex;align-items:flex-end;gap:5px;height:150px;padding:8px 2px 0}
.hq-bars-wrap{position:relative}
.hq-bar.hl{background:var(--accent)}
.hq-bar{flex:1;min-width:0;background:var(--accent);border-radius:4px 4px 0 0;min-height:3px;cursor:pointer}
.hq-bar.valley{background:var(--ink-3);opacity:.55}
.hq-bar-axis{display:flex;justify-content:space-between;font-size:11px;color:var(--ink-3);padding:4px 2px 0}
@media print{.hq-side,.hq-savebar,.hq-setools,.hq-tip,.hq-toast,.hq-drop-badge{display:none!important}.hq-shell{display:block}.hq-main{width:100%}.hq-gbody{display:block!important}.hq-chev{display:none}.hq-wrap{padding-top:0}.hq-bars{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
.hq-tip{position:fixed;z-index:90;pointer-events:none;background:var(--ink);color:var(--bg-soft);border-radius:10px;padding:8px 11px;font-size:12px;line-height:1.5;opacity:0;transition:opacity var(--dur-1) ease;max-width:230px;white-space:pre-line}
.hq-tip.show{opacity:1}
.hq-ring{width:44px;height:44px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;background:var(--chip);color:var(--ink-2)}
.hq-prov-logo{width:40px;height:40px;border-radius:12px;background:var(--ink);color:var(--bg-soft);display:flex;align-items:center;justify-content:center;font-weight:800;font-size:15px;flex:none}
.hq-prov-logo.off{background:var(--chip);color:var(--ink-3)}
.hq-prov.dragging{opacity:.55}
.hq-prov.drop-hint{outline:2px dashed var(--accent);outline-offset:-2px}
.hq-drop-badge{position:fixed;z-index:95;pointer-events:none;background:var(--ink);color:var(--bg-soft);font-size:12px;font-weight:700;border-radius:999px;padding:5px 12px;opacity:0;transform:translate(-50%,-160%);white-space:nowrap}
.hq-drop-badge.show{opacity:1}
.hq-toast{position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translate(-50%,16px);z-index:96;background:var(--ink);color:var(--bg-soft);font-size:13.5px;border-radius:999px;padding:10px 18px;opacity:0;transition:opacity var(--dur-2) ease,transform var(--dur-3) var(--spring);pointer-events:none}
.hq-toast.show{opacity:1;transform:translate(-50%,0)}
.hq-toast.err{border:1px solid var(--bad,#b3261e);border-inline-start:4px solid var(--bad,#b3261e)} /* loop106: failure wore the success pill */
.hq-set-form{padding-bottom:96px}
.hq-fl{margin-top:18px}
.hq-fl-wrap{position:relative}
.hq-num-lb{display:block;font-size:13.5px;font-weight:600;margin-bottom:6px}
.hq-fl input,.hq-fl textarea{width:100%;background:var(--field);border:1px solid var(--line);border-radius:var(--radius-s);padding:12px 13px;font:inherit;font-size:16px;color:var(--ink);outline:none;transition:border-color var(--dur-2) ease,box-shadow var(--dur-2) ease}
.hq-fl input:focus,.hq-fl textarea:focus{border-color:var(--accent);box-shadow:0 0 0 3px color-mix(in srgb, var(--ink) 18%, transparent)}
.hq-fl label.hq-fl-lb{position:absolute;left:10px;top:13px;font-size:14px;font-weight:500;color:var(--ink-3);pointer-events:none;transition:all var(--dur-2) var(--spring);background:var(--field);padding:0 4px;margin:0;max-width:calc(100% - 20px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hq-fl input:focus + label.hq-fl-lb,.hq-fl input:not(:placeholder-shown) + label.hq-fl-lb{top:-8px;font-size:11px;color:var(--accent-d);font-weight:600}
.hq-fl.secr input:placeholder-shown:not(:focus) + label.hq-fl-lb{opacity:0}
.hq-fl .hq-help{font-size:12px;color:var(--ink-3);margin:5px 0 0}
.hq-fl .hq-err{display:none;font-size:12px;color:var(--bad);margin:5px 0 0}
.hq-fl.invalid input{border-color:var(--bad)}
.hq-fl.invalid .hq-err{display:block}
.hq-savebar{position:sticky;bottom:12px;z-index:15;display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--card);border:1px solid var(--line);border-radius:var(--radius-s);padding:12px 16px;margin-top:18px;box-shadow:0 -6px 24px rgba(0,0,0,.06)}
.hq-gcard{scroll-margin-top:132px}
.hq-ghd{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;background:none;border:0;padding:0;font:inherit;color:inherit;cursor:pointer;text-align:start}
.hq-ghd:active{opacity:.6}
.hq-chev{flex:none;transition:transform var(--dur-2) var(--ease-slide);font-size:22px;line-height:1;color:var(--ink-3)}
.hq-gcard.is-open .hq-chev{transform:rotate(90deg)}
.hq-gbody{display:none;padding-top:14px}
.hq-gcard.is-open .hq-gbody{display:block}
.hq-setools{position:sticky;top:8px;z-index:30;display:flex;gap:10px;align-items:center;flex-wrap:wrap;background:var(--card);border:1px solid var(--line);border-radius:var(--radius-s);padding:10px 12px;margin-top:16px;box-shadow:var(--shadow-2)}
.hq-chips{display:flex;gap:6px;overflow-x:auto;flex:1 1 240px;padding-bottom:2px;scrollbar-width:none}
.hq-chips::-webkit-scrollbar{display:none}
.hq-chip{flex:none;background:var(--chip);border:1px solid var(--line);color:var(--ink);border-radius:999px;padding:6px 12px;font:inherit;font-size:13px;cursor:pointer}
.hq-chip:active{opacity:.55}
.hq-setsearch{flex:0 1 230px;min-width:150px;background:var(--field);border:1px solid var(--line);border-radius:999px;padding:8px 14px;font:inherit;font-size:16px;color:var(--ink)}
.hq-setnone{margin:14px 2px 0;color:var(--ink-2);font-size:14px}
.field.hq-nomatch{display:none}
.hq-gcard.hq-gnomatch{display:none}
.field.hq-hit{background:color-mix(in srgb, var(--accent) 8%, transparent);border-radius:10px}
@media (max-width:900px){
  .hq-shell{flex-direction:column;gap:14px}
  .hq-side{width:100%;position:static;max-height:none}
  .hq-nav{display:flex;gap:2px;overflow-x:auto;padding:2px 10px 10px}
  .hq-group{display:flex;align-items:center;gap:2px;margin-top:0;flex:none}
  .hq-group-t{padding:0 4px;margin:0;white-space:nowrap}
  .hq-it{white-space:nowrap;padding:7px 9px}
  .hq-cnt{margin-left:4px}
  .hq-foot{display:flex;gap:2px;align-items:center;flex-wrap:wrap}
  .hq-acct{flex:1;min-width:210px}
  .hq-main{width:100%}
}
@media (max-width:520px){.hq-bars{gap:3px;height:112px}}
</style>
<script>
// F28 wipe-read (T-72, final set 1 + set 3 interaction overlay): as the pointer moves across the bar chart, the reading line follows 1:1,
// adjacent bucket values interpolate in the same frame, the nearest bucket highlights; leaving the chart retracts it. The full discrete-hover copy remains in
// each bar's native title tooltip, so no information is lost.
document.addEventListener('DOMContentLoaded',function(){
  var tip=document.querySelector('.hq-tip');
  document.querySelectorAll('.hq-bars-wrap').forEach(function(wrap){
    var bars=Array.prototype.slice.call(wrap.querySelectorAll('.hq-bar'));
    if(!bars.length) return;
    var vals=bars.map(function(b){return parseFloat(b.getAttribute('data-v')||'0')});
    var cnts=bars.map(function(b){return parseFloat(b.getAttribute('data-c')||'NaN')});
    var line=wrap.querySelector('.hq-scrub-line');
    var unit=wrap.getAttribute('data-unit')||'';
    var countUnit=wrap.getAttribute('data-count-unit')||'';
    function fmtVal(v){ return unit==='USDT' ? v.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2}) : Math.round(v).toLocaleString('en-US'); } /* loop103 grouped like the bar tooltips */
    function hourTx(pos){
      var i0=Math.floor(pos), i1=Math.min(bars.length-1,i0+1), f=pos-i0;
      var h0=parseInt(bars[i0].getAttribute('data-h')||'0',10), h1=parseInt(bars[i1].getAttribute('data-h')||'0',10);
      if(h1<h0) h1+=24;
      var total=Math.round(((h0+f*(h1-h0))%24)*60);
      return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
    }
    wrap.addEventListener('pointermove',function(e){
      var box=wrap.querySelector('.hq-bars'); var r=box.getBoundingClientRect();
      if(!r.width) return;
      var frac=Math.min(1,Math.max(0,(e.clientX-r.left)/r.width));
      var pos=frac*(bars.length-1);
      var i0=Math.floor(pos), i1=Math.min(bars.length-1,i0+1), f=pos-i0;
      var v=vals[i0]+(vals[i1]-vals[i0])*f;
      wrap.classList.add('scrubbing');
      if(line) line.style.left=(frac*100)+'%';
      bars.forEach(function(b,i){ b.classList.toggle('hl', i===Math.round(pos)); });
      if(tip){
        var txt=hourTx(pos)+' · '+fmtVal(v)+(unit?' '+unit:'');
        if(!isNaN(cnts[i0])){ var c=Math.round(cnts[i0]+(cnts[i1]-cnts[i0])*f); txt=hourTx(pos)+' · '+c.toLocaleString('en-US')+(countUnit?' '+countUnit:'')+' · '+fmtVal(v)+(unit?' '+unit:''); } /* loop103 */
        tip.textContent=txt; tip.classList.add('show');
        tip.style.left=Math.min(window.innerWidth-190,Math.max(8,e.clientX-88))+'px';
        tip.style.top=(wrap.getBoundingClientRect().top-10)+'px'; tip.style.transform='translateY(-100%)';
      }
    });
    wrap.addEventListener('pointerleave',function(){
      wrap.classList.remove('scrubbing');
      bars.forEach(function(b){ b.classList.remove('hl'); });
      if(tip) tip.classList.remove('show');
    });
  });
});
</script>`;
function hqShell(ctx, sess, active, title, inner) {
  const t = T(ctx);
  const navName = (key) => esc(t.shell.nav[key] ?? (t.community && t.community[key]) ?? key);
  const item = ([href, key]) => `<a class="hq-it${active === href ? ' on' : ''}" href="${href}"><span class="hq-dot"></span>${navName(key)}${navBadge(ctx, href)}</a>`;
  const groups = NAV_GROUPS.map(([g, items]) => `<div class="hq-group"><div class="hq-group-t">${esc((t.shell.groups || {})[g] || g)}</div>${items.map(item).join('')}</div>`).join('');
  const helpName = esc(pick('chrome', ctx.lang).nav.help);
  const initial = esc(String(sess.email || 'R').slice(0, 1).toUpperCase());
  const body = `<div class="wrap hq-wrap"><div class="hq-shell">
    <aside class="hq-side">
      <div class="hq-brand"><span class="hq-logo">BW</span><span style="min-width:0"><strong>Bot Work HQ</strong><small>hq.${esc(ctx.cfg.rootDomain || 'botswork.me')}</small></span></div>
      <nav class="hq-nav">${groups}</nav>
      <div class="hq-foot">
        ${item(['/settings', 'settings'])}
        <a class="hq-it" href="${ctx.links.help}"><span class="hq-dot"></span>${helpName}</a>
        <div class="hq-acct"><span class="hq-avatar">${initial}</span><span class="hq-acct-tx">${esc(sess.email)} · ${esc(sess.role)}</span>
        <form class="inline-form" method="post" action="/logout" style="margin-left:auto;flex:none"><button class="linkbtn danger" type="submit">${t.shell.signOut}</button></form></div>
      </div>
    </aside>
    <div class="hq-main">
      <div class="hq-top"><h1 style="font-size:24px;margin:0">HQ · ${esc(title)}</h1></div>
      ${inner}
    </div>
  </div></div><div class="hq-tip" role="tooltip"></div>`;
  return page({ ...ctx, site: 'hq', title: `${title} · Bot Work HQ`, body, extraHead: HQ_HEAD });
}

// —— 24-hour bars (shared by the overview and the usage ledger; sketch HUD-style hover details): real data comes from the orders table's
// last-24-hour records, bucketed into 24 buckets by local time; n = order count, amt = completed USDT amount.
// Peak bars (= the maximum) are blue, valley bars (= the minimum and below the peak) are grey; with no data all buckets are flat low bars — no fabricated numbers.
function last24hOrders(db) {
  const start = Date.now() - 24 * 3600 * 1000;
  const rows = db.prepare('SELECT created_at, amount, currency, status FROM orders WHERE created_at >= ?').all(start);
  const buckets = Array.from({ length: 24 }, (_, i) => ({ t: start + i * 3600000, n: 0, amt: 0 }));
  for (const r of rows) {
    const idx = Math.max(0, Math.min(23, Math.floor((r.created_at - start) / 3600000)));
    buckets[idx].n += 1;
    if ((r.status === 'shipped' || r.status === 'completed') && r.currency === 'USDT') buckets[idx].amt += Number(r.amount) || 0;
  }
  return buckets;
}
const hhOf = (t) => String(new Date(t).getHours()).padStart(2, '0');
function hourBarsHtml(buckets, valueOf, tipOf, scrub) {
  const vals = buckets.map(valueOf);
  const max = Math.max(0, ...vals);
  const min = Math.min(...vals);
  const bars = buckets.map((b, i) => {
    const v = vals[i];
    const pct = max > 0 && v > 0 ? Math.max(2, Math.round((v / max) * 100)) : 0; /* loopnight99: zero drew a bar */
    const cls = max > 0 && v === max ? ' peak' : (max > 0 && v === min && min < max ? ' valley' : '');
    const tip = esc(tipOf(b, v));
    const cnt = scrub && scrub.countOf ? ` data-c="${Number(scrub.countOf(b)) || 0}"` : '';
    return `<div class="hq-bar${cls}" style="height:${pct}%" data-tip="${tip}" title="${tip}" data-v="${v}" data-h="${hhOf(b.t)}" data-bw-hour="${b.t}"${cnt}></div>`; /* loopnight88: app.js relabels to local hour */
  }).join('');
  const axis = [0, 6, 12, 18, 23].map(i => `<span data-bw-hour="${buckets[i].t}" data-bw-hour-text>${hhOf(buckets[i].t)}:00</span>`).join(''); /* loopnight88 */
  const attrs = scrub ? ` data-unit="${esc(scrub.unit || '')}" data-count-unit="${esc(scrub.countUnit || '')}"` : '';
  return `<div class="hq-bars-wrap"${attrs}><div class="hq-bars">${bars}</div><div class="hq-scrub-line" aria-hidden="true"></div><div class="hq-bar-axis">${axis}</div></div>`;
}

// —— Overview (dashboard) ——
function dashboardPage(ctx, sess) {
  const t = T(ctx);
  const db = ctx.db;
  const n = (sql, ...p) => db.prepare(sql).get(...p).n;
  const kpis = [
    [t.dash.users, n('SELECT COUNT(*) AS n FROM users'), `${t.dash.usersSub} ${n('SELECT COUNT(*) AS n FROM users WHERE created_at >= ?', Date.now() - 7 * 86400000)}`],
    [t.dash.products, n("SELECT COUNT(*) AS n FROM products WHERE status = 'on'"), `${t.dash.productsSub} ${n('SELECT COUNT(*) AS n FROM products')}`],
    [t.dash.orders, n('SELECT COUNT(*) AS n FROM orders'), `${t.dash.ordersSub} ${n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('pending_payment','processing','fulfill_error','refund_requested','refund_approved')")}`],
    [t.dash.feedback, n('SELECT COUNT(*) AS n FROM feedback'), `good ${n("SELECT COUNT(*) AS n FROM feedback WHERE rating = 'good'")} · bad ${n("SELECT COUNT(*) AS n FROM feedback WHERE rating = 'bad'")}`],
    [t.dash.admins, n('SELECT COUNT(*) AS n FROM hq_admins'), `root ${n("SELECT COUNT(*) AS n FROM hq_admins WHERE role = 'root'")}`],
    [t.dash.upstream, upstreamConfigured(db, ctx.cfg) ? t.common.configured : t.dash.upstreamOff, t.dash.upstreamSub],
  ];
  const buckets = last24hOrders(db);
  // Provider status rows (three states): configured/unconfigured computed live from catalogEntries' real configuration; the third state "deprecated" =
  // Turnstile (deprecated in T-45; D-5 removed it from the directory and settings surface); the denominator includes it = the full directory set.
  const provEntries = catalogEntries(ctx);
  const provOn = provEntries.filter(e => e.on);
  const provOff = provEntries.filter(e => !e.on);
  const provTotal = provEntries.length + 1;
  const provRow = (ring, name, names, pillHtml) => `<div style="display:flex;align-items:center;gap:12px"><div class="hq-ring">${ring}</div><div style="min-width:0"><b style="font-size:13.5px">${name}</b><p class="tiny" style="margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${names}</p></div>${pillHtml}</div>`;
  const fbLatest = db.prepare('SELECT * FROM feedback ORDER BY id DESC LIMIT 5').all();
  const fbRegion = db.prepare("SELECT COALESCE(NULLIF(region,''),'—') AS r, COUNT(*) AS n FROM feedback GROUP BY r ORDER BY n DESC").all();
  const st = loadStatus(ctx.cfg);
  const stUp = st ? st.services.filter(s => s.status === 'up').length : 0;
  const inner = `
    <div class="grid c3">${kpis.map((k, i) => rv(`<div class="card"><p class="tiny" style="margin:0">${k[0]}</p><p class="hq-num" style="font-size:30px;font-weight:800;margin:4px 0 2px">${k[1]}</p><p class="tiny" style="margin:0">${esc(k[2])}</p></div>`, i)).join('')}</div>
    <div class="grid c2" style="margin-top:16px">
      ${rv(`<div class="card"><h3 class="card-t">${t.dash.usage24}</h3>${hourBarsHtml(buckets, b => b.n, (b, v) => `${hhOf(b.t)}:00 · ${v} ${t.usage.ordersUnit}`, { unit: t.usage.ordersUnit })}</div>`, 6)}
      ${rv(`<div class="card"><h3 class="card-t">${t.dash.provStatus}</h3><div style="display:flex;flex-direction:column;gap:12px;margin-top:6px">
        ${provRow(`${provOn.length}/${provTotal}`, esc(t.common.configured), provOn.map(e => esc(e.name)).join(' · ') || '—', `<span class="pill hq-ok" style="margin-left:auto;flex:none">${esc(t.common.configured)}</span>`)}
        ${provRow(`${provOff.length}/${provTotal}`, esc(t.common.notConfigured), provOff.map(e => esc(e.name)).join(' · ') || '—', '')}
        ${provRow(`1/${provTotal}`, esc(t.dash.dead), esc((t.prov.entries[2] || {}).name || 'Turnstile'), `<span class="pill hq-dead" style="margin-left:auto;flex:none">${esc(t.dash.dead)}</span>`)}
      </div></div>`, 7)}
    </div>
    <div class="grid c2" style="margin-top:16px">
      ${rv(`<div class="card"><h3 class="card-t">${t.dash.latestFb}</h3>
        ${fbLatest.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${fbLatest.map(f => `<tr><td>${esc(f.rating || '—')}</td><td>${esc(String(f.text || '').slice(0, 80))}</td><td>${esc(f.region || '')}</td><td>${fmt(f.created_at)}</td></tr>`).join('')}</tbody></table></div>` : `<p class="mut small">${t.dash.noFb}</p>`}
        <p class="tiny" style="margin-top:10px">${t.dash.byRegion}：${fbRegion.map(r => `${esc(r.r)} ${r.n}`).join(' · ') || '—'} · <a href="/feedback">${t.dash.allFb} →</a></p></div>`, 8)}
      ${rv(`<div class="card"><h3 class="card-t">${t.dash.sysSummary}</h3>
        <div class="tbl-wrap"><table class="tbl"><tbody>
        <tr><th>${t.dash.services}</th><td>${st ? `${stUp}/${st.services.length} up` : t.dash.noStatus}</td></tr>
        <tr><th>${t.dash.buteLatest}</th><td>${esc(buildManifest(ctx.cfg).latest || '—')}</td></tr>
        <tr><th>${t.dash.openTasks}</th><td><a href="/tasks">${n("SELECT COUNT(*) AS n FROM orders WHERE status IN ('pending_payment','processing','fulfill_error','refund_requested','refund_approved')") + n('SELECT COUNT(*) AS n FROM users WHERE deletion_requested_at IS NOT NULL')} ${t.dash.openSuffix} →</a></td></tr>
        </tbody></table></div>
        <p class="tiny">${t.dash.secretNote}</p></div>`, 8)}
    </div>`;
  return hqShell(ctx, sess, '/', t.shell.titles.dash, inner);
}

// —— Accounts and users (roster + usage counts; porting the SA store roster list shape) ——
function usersPage(ctx, sess) {
  const t = T(ctx);
  const db = ctx.db;
  const q = String(ctx.query.q || '').trim();
  const pageNo = Math.min(1000000, Math.max(1, Math.floor(Number(ctx.query.page)) || 1)); /* loopnight13: page=1.5/Infinity/1e20 bound into OFFSET threw */
  const per = 50;
  /* loopnight63: name search found nobody (email only) and a
     fullwidth/accented query matched nothing; search both columns
     with the folded query, token-AND across the two. */
  const toks = foldSearch(q).split(/\s+/).filter(Boolean).slice(0, 6);
  /* loop132: folded tokens LIKE-matched the RAW email/name columns,
     so an accented display name ("café") was unfindable by "cafe"
     and a fullwidth query matched nothing — fold applied to the
     query only. Judge light rows in JS (same fold both sides,
     tokens may split across email+name), total stays exact, full
     rows fetched for the page slice only. %/_ are literal text. */
  const foldedQ132 = toks.join(' ');
  const light132 = db.prepare('SELECT id, email, display_name FROM users ORDER BY id DESC').all()
    .filter((u) => !foldedQ132 || searchHit(`${u.email || ''} ${u.display_name || ''}`, foldedQ132));
  const total = light132.length;
  const pages = Math.max(1, Math.ceil(total / per));
  const pageNo92 = Math.min(pageNo, pages); /* loopnight92: out-of-range page claimed no users */
  const pageIds132 = light132.slice((pageNo92 - 1) * per, pageNo92 * per).map((u) => u.id);
  const rowsById132 = new Map(pageIds132.length ? db.prepare(`SELECT u.*, (SELECT COUNT(*) FROM sessions s WHERE s.user_id = u.id) AS sess_n,
      (SELECT COUNT(*) FROM feedback f WHERE f.user_id = u.id) AS fb_n,
      (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS ord_n
    FROM users u WHERE u.id IN (${pageIds132.map(() => '?').join(',')})`).all(...pageIds132).map((u) => [u.id, u]) : []);
  const rows = pageIds132.map((id) => rowsById132.get(id)).filter(Boolean);
  const pager = pages > 1 ? `<p class="small" style="margin-top:12px">${pagerNums(pageNo92, pages).map((n) => `<a class="pill ${pageNo92 === n ? 'warn' : ''}" style="text-decoration:none" href="/users?q=${encodeURIComponent(q)}&page=${n}"${pageNo92 === n ? ' aria-current="page"' : ''}>${n}</a>`).join(' ')}</p>` : '';
  const inner = `${hqErr149(ctx)}
    ${rv(`<div class="card"><form method="get" action="/users" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end">
      <div class="field" style="flex:1;min-width:min(220px,100%);margin:0"><label>${t.users.searchLabel}</label><input name="q" value="${esc(q)}" type="search" autocomplete="off" enterkeyhint="search" autocapitalize="off" spellcheck="false"></div>
      <button class="btn primary" type="submit">${t.users.search}</button></form>
      <p class="tiny" style="margin-top:10px">${t.users.totalPre} ${total} ${t.users.totalSuf} · ${t.users.activeSessions} ${db.prepare('SELECT COUNT(*) AS n FROM sessions').get().n} · ${t.users.blocked} ${db.prepare("SELECT COUNT(*) AS n FROM users WHERE status = 'blocked'").get().n}</p></div>`, 0)}
    ${rv(`<div class="card" style="margin-top:16px"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>Email</th><th>${t.users.thName}</th><th>${t.users.thStatus}</th><th>${t.users.thSessions}</th><th>${t.users.thFeedback}</th><th>${t.users.thOrders}</th><th>${t.users.thConsent}</th><th>${t.users.thJoined}</th><th></th></tr></thead><tbody>
      ${rows.map(u => `<tr><td>${u.id}</td><td>${esc(u.email || '—')}</td><td>${esc(u.display_name || '')}</td><td>${esc(u.status)}${u.deletion_requested_at ? ' · ' + t.users.deleting : ''}</td><td>${u.sess_n}</td><td>${u.fb_n}</td><td>${u.ord_n}</td><td>${u.train_consent ? '✓' : '—'}</td><td>${fmt(u.created_at)}</td>
      <td><form class="inline-form" method="post" action="/users/${u.id}/block"><input type="hidden" name="next" value="${u.status === 'blocked' ? 'active' : 'blocked'}"><button class="linkbtn ${u.status === 'blocked' ? '' : 'danger'}" type="submit">${u.status === 'blocked' ? t.users.unblock : t.users.block}</button></form></td></tr>`).join('') || `<tr><td colspan="10">${t.users.noUsers}</td></tr>`}
      </tbody></table></div>${pager}</div>`, 1)}`;
  return hqShell(ctx, sess, '/users', t.shell.titles.users, inner);
}

// —— Provider directory (porting the SA providers-catalog tiled directory + capability-tag shape):
// one card per provider: purpose, configuration status, key mask; editing jumps to the matching official-settings group; upstream balance is queryable ——
// [T-68 D-5] The Turnstile entry is delisted: after T-45 deprecated it, it was only a dead hook; the overview now presents it via a "deprecated"
// status row (see dashboardPage) and the directory no longer lists a card (the prov.entries[2] dictionary entry is kept unused,
// to avoid shifting the 15-language array indexes wholesale). Each provider carries a stable id (language-independent); card-wall drag ordering persists by id
// into the settings key hqProviderOrder: the read side re-sorts by the saved order here, ignores unknown ids,
// and appends unlisted ones at the end in default order (hand-editing the same-named settings field also takes effect; the read side sanitizes uniformly).
function catalogEntries(ctx) {
  const db = ctx.db, cfg = ctx.cfg;
  const g = (k) => getSetting(db, k);
  const e = T(ctx).prov.entries;
  const all = [
    { id: 'upstream', name: e[0].name, cap: e[0].cap, on: upstreamConfigured(db, cfg), tail: maskSecret(g('shopUpstreamApiKey') || cfg.shopUpstreamApiKey), note: g('shopUpstreamBaseUrl') || cfg.shopUpstreamBaseUrl || '', edit: '#g-shop' },
    { id: 'resend', name: e[1].name, cap: e[1].cap, on: Boolean(g('resendApiKey') || cfg.resendApiKey), tail: maskSecret(g('resendApiKey') || cfg.resendApiKey), note: g('mailFrom') || cfg.mailFrom || '', edit: '#g-mail' },
    { id: 'github', name: e[3].name, cap: e[3].cap, on: Boolean(cfg.oauthEnabled?.github), tail: maskSecret(g('githubClientSecret') || cfg.oauth?.github?.clientSecret), note: g('githubClientId') || cfg.oauth?.github?.clientId || '', edit: '#g-oauth' },
    { id: 'google', name: e[4].name, cap: e[4].cap, on: Boolean(cfg.oauthEnabled?.google), tail: maskSecret(g('googleClientSecret') || cfg.oauth?.google?.clientSecret), note: g('googleClientId') || cfg.oauth?.google?.clientId || '', edit: '#g-oauth' },
    // Note: this entry is the "bot channel" status and looks at the bot username+token; sign-in OIDC is a separate credential set
    // (oauthEnabled.telegram has meant OIDC-complete since T-72) — one `on` must not be shared between them.
    { id: 'telegram', name: e[5].name, cap: e[5].cap, on: Boolean((g('telegramBotUsername') || cfg.oauth?.telegram?.botUsername) && (g('telegramBotToken') || cfg.oauth?.telegram?.botToken)), tail: maskSecret(g('telegramBotToken') || cfg.oauth?.telegram?.botToken), note: g('telegramBotUsername') || cfg.oauth?.telegram?.botUsername || '', edit: '#g-oauth' },
    { id: 'model', name: e[6].name, cap: e[6].cap, on: Boolean(g('modelApiUrl') || cfg.modelApiUrl), tail: '', note: g('modelApiUrl') || cfg.modelApiUrl || '', edit: '#g-ai' },
    { id: 'buff', name: e[7].name, cap: e[7].cap, on: upstreamConfigured(db, cfg), tail: maskSecret(g('shopUpstreamApiKey') || cfg.shopUpstreamApiKey), note: e[7].note, edit: '#g-shop' },
    // Bunny channels (T-117, owner-keyed in HQ 2026-11-17): brand names are language-neutral literals (same treatment as the
    // dictionary's Resend/GitHub entries); storage only so far — no supply wiring reads these keys yet.
    { id: 'bunny', name: 'Bunny', cap: e[0].cap, on: Boolean(g('bunnyApiKey') || cfg.bunnyApiKey), tail: maskSecret(g('bunnyApiKey') || cfg.bunnyApiKey), note: g('bunnyBaseUrl') || cfg.bunnyBaseUrl || BUNNY_BASE_URL_DEFAULT, edit: '#g-shop' },
    { id: 'bunnySheerId', name: 'Bunny SheerID', cap: '', on: Boolean(g('bunnySheerIdApiKey') || cfg.bunnySheerIdApiKey), tail: maskSecret(g('bunnySheerIdApiKey') || cfg.bunnySheerIdApiKey), note: '', edit: '#g-shop' },
    // Login-page Turnstile (owner-keyed in HQ 2026-11-17): reuses the dictionary's Turnstile entry for name/cap; "on" only when
    // BOTH the site key and the secret key are configured; the site-wide challenge lives on the Cloudflare side, not here.
    { id: 'turnstileLogin', name: e[2].name, cap: e[2].cap, on: Boolean((g('turnstileLoginSiteKey') || cfg.turnstileLoginSiteKey) && (g('turnstileLoginSecretKey') || cfg.turnstileLoginSecretKey)), tail: maskSecret(g('turnstileLoginSecretKey') || cfg.turnstileLoginSecretKey), note: g('turnstileLoginSiteKey') || cfg.turnstileLoginSiteKey || '', edit: '#g-ops' },
  ];
  const saved = String(g('hqProviderOrder') || '').split(',').map(s => s.trim()).filter(Boolean);
  const byId = Object.fromEntries(all.map(x => [x.id, x]));
  const ordered = [];
  for (const id of saved) if (byId[id] && !ordered.includes(byId[id])) ordered.push(byId[id]);
  for (const x of all) if (!ordered.includes(x)) ordered.push(x);
  return ordered;
}
// Provider card wall (sketch BoardUI style): logo slot, status pill, three-state readings (balance type / unknown; unreadable always
// shows "-" and never fabricates numbers); HTML5 drag ordering (desktop) shows an "insert position n/total" badge live while dragging;
// releasing POSTs to /providers/order to persist (settings key hqProviderOrder) and shows a toast on success.
const PROVIDERS_DND_JS = `<script>
(function(){
  var grid=document.getElementById('hqProvGrid'); if(!grid) return;
  var badge=document.getElementById('hqDropBadge'), toast=document.getElementById('hqToast');
  var dragCard=null;
  function cards(){ return Array.prototype.slice.call(grid.querySelectorAll('.hq-prov')); }
  function wrapOf(el){ while(el && el.parentElement!==grid) el=el.parentElement; return el; }
  var toastT76=0;
  function showToast(msg, err106){ if(!msg) return; toast.textContent=msg; toast.classList.toggle('err', !!err106); toast.setAttribute('role', err106 ? 'alert' : 'status'); toast.classList.add('show'); clearTimeout(toastT76); toastT76=setTimeout(function(){ toast.classList.remove('show'); }, err106 ? 8000 : 1800); } /* loopnight76 timer reset; loop106: failure is an alert that stays readable (8s), success stays a 1.8s receipt */
  grid.addEventListener('dragstart',function(e){
    var c=e.target.closest ? e.target.closest('.hq-prov') : null; if(!c) return;
    dragCard=c; c.classList.add('dragging');
    if(e.dataTransfer){ e.dataTransfer.effectAllowed='move'; try{ e.dataTransfer.setData('text/plain',c.getAttribute('data-prov')); }catch(_){ } }
  });
  grid.addEventListener('dragend',function(){
    if(dragCard) dragCard.classList.remove('dragging'); dragCard=null;
    badge.classList.remove('show'); cards().forEach(function(c){ c.classList.remove('drop-hint'); });
  });
  function targetOf(e){
    var list=cards(); var rest=list.filter(function(c){ return c!==dragCard; });
    var el=document.elementFromPoint(e.clientX,e.clientY);
    var c=el && el.closest ? el.closest('.hq-prov') : null;
    if(!c || c===dragCard) return { rest: rest, idx: rest.length };
    var r=c.getBoundingClientRect(); var after=(e.clientY-r.top) > r.height/2;
    return { rest: rest, idx: rest.indexOf(c) + (after ? 1 : 0) };
  }
  grid.addEventListener('dragover',function(e){
    if(!dragCard) return; e.preventDefault(); if(e.dataTransfer) e.dataTransfer.dropEffect='move';
    var tg=targetOf(e);
    cards().forEach(function(c){ c.classList.remove('drop-hint'); });
    if(tg.idx < tg.rest.length) tg.rest[tg.idx].classList.add('drop-hint');
    badge.textContent=(grid.getAttribute('data-drop-tpl')||'').replace('{n}', tg.idx + 1).replace('{total}', cards().length);
    badge.style.left=e.clientX+'px'; badge.style.top=e.clientY+'px'; badge.classList.add('show');
  });
  /* loopnight89: reorder was HTML5-drag only (desktop mouse) —
     touch and keyboard had no path at all. Move up/down buttons on
     each card swap with the neighbour and ride the same save /
     rollback / toast path as a drop. */
  function syncMoveBtns(){
    var list=cards();
    list.forEach(function(c,i){
      var up=c.querySelector('[data-move="-1"]'), dn=c.querySelector('[data-move="1"]');
      if(up) up.disabled=i===0;
      if(dn) dn.disabled=i===list.length-1;
    });
  }
  function saveOrder(prevOrder76){
    syncMoveBtns();
    var order=cards().map(function(c){ return c.getAttribute('data-prov'); }).join(',');
    if(window.__hqOrdCtl){try{window.__hqOrdCtl.abort();}catch(e){}} /* loopnight45: rapid drops raced, last arrival won over last drop */
    var oCtl=typeof AbortController!=='undefined'?new AbortController():null; window.__hqOrdCtl=oCtl;
    var abortT76=oCtl?setTimeout(function(){try{oCtl.abort();}catch(e){}},15000):0;
    fetch('/providers/order',{ method:'POST', headers:{ 'Content-Type':'application/x-www-form-urlencoded', 'X-CSRF-Token': (document.querySelector('meta[name="bw-csrf"]') || {}).content || '' }, body:'order='+encodeURIComponent(order), credentials:'same-origin', signal:oCtl?oCtl.signal:undefined })
      .then(function(r){
        clearTimeout(abortT76);
        if(r.ok){ showToast(grid.getAttribute('data-saved-txt')); return; }
        throw new Error('http_'+r.status);
      }).catch(function(){
        clearTimeout(abortT76);
        /* loopnight76: a failed save was silent and the grid kept
           showing the unsaved order — the page lied until reload.
           Roll back to the pre-drop order (only if this drop is
           still the latest; a newer drop owns the grid) and say so. */
        if(window.__hqOrdCtl!==oCtl) return;
        prevOrder76.forEach(function(w){ if(w) grid.appendChild(w); });
        syncMoveBtns();
        showToast(grid.getAttribute('data-fail-txt'), true); /* loop106 */
      });
  }
  grid.addEventListener('drop',function(e){
    if(!dragCard) return; e.preventDefault();
    var tg=targetOf(e); var dw=wrapOf(dragCard);
    var prevOrder76=cards().map(function(c){ return wrapOf(c); }); /* loopnight76: pre-drop order, for save-failure rollback */
    if(tg.idx >= tg.rest.length) grid.appendChild(dw); else grid.insertBefore(dw, wrapOf(tg.rest[tg.idx]));
    badge.classList.remove('show'); cards().forEach(function(c){ c.classList.remove('drop-hint'); });
    saveOrder(prevOrder76);
  });
  grid.addEventListener('click',function(e){
    var b=e.target.closest ? e.target.closest('[data-move]') : null; if(!b || b.disabled) return;
    var c=b.closest('.hq-prov'); if(!c) return;
    var list=cards(), i=list.indexOf(c), j=i+Number(b.getAttribute('data-move'));
    if(j<0 || j>=list.length) return;
    var prevOrder=cards().map(function(x){ return wrapOf(x); });
    var dw=wrapOf(c), tw=wrapOf(list[j]);
    if(j>i) grid.insertBefore(tw, dw); else grid.insertBefore(dw, tw);
    saveOrder(prevOrder);
    var nb=c.querySelector('[data-move="'+b.getAttribute('data-move')+'"]');
    if(nb && !nb.disabled) nb.focus({preventScroll:true});
    else { var alt=c.querySelector('[data-move="'+(j>i?'-1':'1')+'"]'); if(alt) alt.focus({preventScroll:true}); }
  });
  syncMoveBtns();
})();
</script>`;
function providersPage(ctx, sess, balance = null) {
  const t = T(ctx);
  const entries = catalogEntries(ctx);
  const inner = `
    <p class="mut small" style="margin:0 0 12px">${esc(t.prov.dragHint)}</p>
    <div class="grid c2" id="hqProvGrid" data-drop-tpl="${esc(t.prov.dropPos)}" data-saved-txt="${esc(t.prov.orderSaved)}" data-fail-txt="${esc(t.prov.orderSaveFailed || t.prov.orderSaved)}">${entries.map((e, i) => rv(`<div class="card hq-prov" draggable="true" data-prov="${e.id}">
      <div style="display:flex;gap:11px;align-items:center"><span class="hq-prov-logo${e.on ? '' : ' off'}">${esc(String(e.name || '?').slice(0, 1))}</span>
      <div style="min-width:0"><h3 class="card-t" style="margin:0">${esc(e.name)}</h3><span class="pill ${e.on ? 'warn' : ''}">${e.on ? t.common.configured : t.common.notConfigured}</span> <span class="pill">${esc(e.id === 'upstream' || e.id === 'buff' || e.id === 'bunny' ? t.usage.kindBalance : t.usage.kindUnknown)}</span></div>
      <span style="margin-left:auto;color:var(--ink-3);letter-spacing:2px;cursor:grab;user-select:none;flex:none" aria-hidden="true">⠿</span></div>
      <p class="mut small" style="margin:10px 0 4px">${esc(e.cap)}</p>
      ${e.note ? `<p class="tiny" style="margin:2px 0;word-break:break-all">${esc(e.note)}</p>` : ''}
      ${e.tail ? `<p class="tiny" style="margin:2px 0">Key ${esc(e.tail)}</p>` : ''}
      <p class="tiny" style="margin:6px 0 0">${esc(t.usage.thReading)}：<b>—</b></p>
      <p style="margin:12px 0 0;display:flex;gap:14px;align-items:center;flex-wrap:wrap"><a href="/settings${e.edit}">→ ${t.prov.configure}</a><span style="margin-left:auto;display:inline-flex;gap:6px"><button class="linkbtn" type="button" draggable="false" data-move="-1" aria-label="${esc(t.settings.hostedKeys.moveUp)}: ${esc(e.name)}"${i === 0 ? ' disabled' : ''}>↑ ${esc(t.settings.hostedKeys.moveUp)}</button><button class="linkbtn" type="button" draggable="false" data-move="1" aria-label="${esc(t.settings.hostedKeys.moveDown)}: ${esc(e.name)}"${i === entries.length - 1 ? ' disabled' : ''}>↓ ${esc(t.settings.hostedKeys.moveDown)}</button></span></p></div>`, i)).join('')}</div>
    <div class="hq-drop-badge" id="hqDropBadge"></div><div class="hq-toast" id="hqToast" role="status"></div>
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.prov.balanceT}</h3>
      ${upstreamConfigured(ctx.db, ctx.cfg)
        ? (balance === null
          ? `<p class="mut small">${t.prov.balanceIntro}</p><p><a class="btn" href="/providers/balance">${t.prov.balanceFetch}</a></p>`
          : balance.ok
            ? `<div class="tbl-wrap"><table class="tbl"><tbody>${Object.entries(balance.fields).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(String(v))}</td></tr>`).join('')}</tbody></table></div>`
            : `<div class="alert err">${esc(balance.error)}</div>`)
        : `<p class="mut small">${t.prov.balanceNone}</p>`}
    </div>`, 9)}`;
  return hqShell(ctx, sess, '/providers', t.shell.titles.providers, inner + PROVIDERS_DND_JS);
}

// —— Official settings surface (scope A): grouped forms; secret values use password inputs + masked placeholders; blank = unchanged; checking clear = delete ——
// [T-68 D-5 part 2 - form style 13] Floating labels + persistent help text + validate only on blur (errors sit directly under the field,
// stating how to fix them) + a fixed save bar at the bottom. The save flow is unchanged: POST /settings -> 303 /settings?saved=1;
// scroll-back-to-top on save (D-7) is the coordinator's global mechanism; this page adds no scroll hack.
// Help text: settings.help entries are chosen by field shape (secret/url/email/num/list/switch/text generic grades);
// fields whose purpose or source is not obvious from the label carry a dedicated per-field grade instead
// (what it is, where to get it, what happens when filled/cleared) — the generic grades remain only for
// self-explanatory numeric caps and link fields.
const SETTINGS_HELP_SPECIFIC = {
  resendApiKey: 'resendApiKey', shopPayAddress: 'shopPayAddress', telegramBotToken: 'telegramBotToken', modelApiUrl: 'modelApiUrl', hqProviderOrder: 'hqProviderOrder',
  bunnyBaseUrl: 'bunnyBaseUrl', bunnyApiKey: 'bunnyApiKey', bunnySheerIdApiKey: 'bunnySheerIdApiKey',
  turnstileLoginSiteKey: 'turnstileLoginSiteKey', turnstileLoginSecretKey: 'turnstileLoginSecretKey',
  shopUpstreamBaseUrl: 'shopUpstreamBaseUrl', shopUpstreamApiKey: 'shopUpstreamApiKey',
  hostedTicketKey: 'hostedTicketKey', pluginEntitlementSecret: 'pluginEntitlementSecret',
  telegramBotUsername: 'telegramBotUsername', telegramWebhookSecret: 'telegramWebhookSecret',
  telegramClientId: 'telegramClientId', telegramClientSecret: 'telegramClientSecret',
  githubClientId: 'githubClientId', githubClientSecret: 'githubClientSecret',
  googleClientId: 'googleClientId', googleClientSecret: 'googleClientSecret',
  modelName: 'modelName', mailFrom: 'mailFrom', shopPayNetwork: 'shopPayNetwork',
  hqIpAllowlist: 'hqIpAllowlist', buteDelisted: 'buteDelisted',
  tgAiBotToken: 'tgAiBotToken', tgAiBotEnabled: 'tgAiBotEnabled', tgAiBotWebhookSecret: 'tgAiBotWebhookSecret',
  tgStoreBotToken: 'tgStoreBotToken', tgStoreBotEnabled: 'tgStoreBotEnabled', tgStoreBotWebhookSecret: 'tgStoreBotWebhookSecret',
  tgSearchApiKey: 'tgSearchApiKey',
  waffoEnabled: 'waffoEnabled', waffoMerchantId: 'waffoMerchantId', waffoStoreId: 'waffoStoreId',
  waffoProductPlus: 'waffoProductPlus', waffoProductPro: 'waffoProductPro', waffoProductUltra: 'waffoProductUltra',
  waffoProductStore: 'waffoProductStore',
  waffoProductPoints: 'waffoProductPoints',
  waffoPrivateKey: 'waffoPrivateKey', waffoWebhookPublicKey: 'waffoWebhookPublicKey',
  nowpaymentsEnabled: 'nowpaymentsEnabled', nowpaymentsApiKey: 'nowpaymentsApiKey', nowpaymentsIpnSecret: 'nowpaymentsIpnSecret',
};
function settingsHelpKey(d) {
  if (SETTINGS_HELP_SPECIFIC[d.key]) return SETTINGS_HELP_SPECIFIC[d.key];
  if (d.secret) return 'secret';
  if (d.numeric) return 'num';
  if (d.key === 'leaderboardPublic' || d.key === 'humanCheckEnabled') return 'switch';
  if (d.key === 'hqIpAllowlist' || d.key === 'buteDelisted' || d.key === 'hqProviderOrder') return 'list';
  if (/Url$/.test(d.key)) return 'url';
  if (d.key === 'mailFrom' || d.key === 'supportEmail') return 'email';
  return 'text';
}
// Blur-validation grades: format only, never business rules (aligned with the server POST's lenient policy: empty always passes = unchanged/unconfigured;
// the server itself skips invalid numeric values, while the frontend intercepts them earlier and states how to fix them).
function settingsErrKind(d) {
  if (d.secret) return 'short';
  if (d.numeric) return 'num';
  if (/Url$/.test(d.key)) return 'url';
  // F-1 (T-72): mailFrom is not a pure email field — the system default itself is the "Bot Work <noreply@...>"
  // display-name format, which Resend accepts natively; the old version judged the default dead with a pure-email regex. It now uses the 'from' grade:
  // both a pure email and "Name <email>" pass, and the error copy states both forms.
  if (d.key === 'mailFrom') return 'from';
  if (d.key === 'supportEmail') return 'email';
  return '';
}
const SETTINGS_VALIDATE_JS = `<script>
(function(){
  var form=document.getElementById('hqSettingsForm'); if(!form) return;
  function check(wrap){
    var input=wrap.querySelector('input[name],textarea[name]'); if(!input) return true;
    var kind=wrap.getAttribute('data-err-kind')||''; if(!kind){ wrap.classList.remove('invalid'); return true; }
    var val=(input.value||'').trim(); var bad=false;
    if(kind==='url') bad = val!=='' && !/^https?:\\/\\//i.test(val);
    else if(kind==='email') bad = val!=='' && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(val);
    else if(kind==='from') bad = val!=='' && !(/^[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]{2,}$/.test(val) || /^[^<>]*<[^\\s@<>]+@[^\\s@<>]+\\.[^\\s@<>]{2,}>$/.test(val));
    else if(kind==='num'){ var mn=Number(wrap.getAttribute('data-num-min')||'1'); bad = val!=='' && !(/^\\d+$/.test(val) && Number(val)>=mn); }
    else if(kind==='short') bad = val!=='' && val.length<8;
    wrap.classList.toggle('invalid',bad); return !bad;
  }
  form.querySelectorAll('.hq-fl').forEach(function(wrap){
    var input=wrap.querySelector('input[name]'); if(!input) return;
    input.addEventListener('blur',function(){ check(wrap); });
    input.addEventListener('input',function(){ if(wrap.classList.contains('invalid')) check(wrap); });
  });
  form.addEventListener('submit',function(e){
    var firstBad=null;
    form.querySelectorAll('.hq-fl').forEach(function(wrap){ if(!check(wrap) && !firstBad) firstBad=wrap; });
    if(firstBad){ e.preventDefault(); var inp=firstBad.querySelector('[data-bw-wake],[data-bw-stepper],input'); if(inp) inp.focus(); }
  });
})();
</script>`;
// -68 settings-page navigation: collapsible groups (state in
// localStorage, a pure front-end preference), the sticky chip bar
// (tap = expand + smooth-scroll), and label/field-name search.
// Filtering and collapsing only ever toggle CSS classes — inputs are
// never disabled or removed, so every value keeps submitting with
// the form exactly as before (the no-value-loss rule of this page).
const SETTINGS_NAV_JS = `<script>
(function(){
  var bwFold=function(s){return String(s||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g,'').replace(/ß/g,'ss').replace(/æ/g,'ae').replace(/œ/g,'oe').replace(/ø/g,'o').replace(/đ/g,'d').replace(/ł/g,'l').replace(/þ/g,'th').replace(/ı/g,'i').replace(/ŋ/g,'n').replace(/ħ/g,'h').replace(/ŧ/g,'t').replace(/ƒ/g,'f').replace(/ə/g,'e');}; /* loopnight63 */
  var form=document.getElementById('hqSettingsForm'); if(!form) return;
  var KEY='bw-hq-set-open-v1';
  var store={}; try{ store=JSON.parse(localStorage.getItem(KEY)||'{}')||{}; }catch(e){ store={}; }
  var cards=[].slice.call(form.querySelectorAll('.hq-gcard'));
  function gidOf(card){ return card.getAttribute('data-gid'); }
  function setOpen(card, open, persist){
    card.classList.toggle('is-open', open);
    var btn=card.querySelector('.hq-ghd'); if(btn) btn.setAttribute('aria-expanded', open?'true':'false');
    if(persist){ store[gidOf(card)]=open; try{ localStorage.setItem(KEY, JSON.stringify(store)); }catch(e){} }
  }
  cards.forEach(function(card){
    var g=gidOf(card);
    if(Object.prototype.hasOwnProperty.call(store, g)) setOpen(card, !!store[g], false);
    var btn=card.querySelector('.hq-ghd');
    if(btn) btn.addEventListener('click', function(){ setOpen(card, !card.classList.contains('is-open'), true); });
  });
  [].slice.call(document.querySelectorAll('[data-goto]')).forEach(function(chip){
    chip.addEventListener('click', function(){
      var card=document.getElementById('g-'+chip.getAttribute('data-goto'));
      if(!card) return;
      setOpen(card, true, true);
      card.scrollIntoView({behavior:'smooth', block:'start'});
    });
  });
  [].slice.call(document.querySelectorAll('[data-goto-el]')).forEach(function(chip){
    chip.addEventListener('click', function(){
      var target=document.getElementById(chip.getAttribute('data-goto-el'));
      if(target) target.scrollIntoView({behavior:'smooth', block:'start'});
    });
  });
  var search=document.getElementById('hqSetSearch');
  var none=document.getElementById('hqSetNone');
  if(search){
    /* loopnight81: pinyin mid-composition filtered/expanded cards
       on every keystroke and Safari clear-x ('search') was ignored
       — the mirror every chat search already carries. */
    var setComposing=false;
    var setApply=function(){
      var q=bwFold(search.value.trim()); var qtoks=q.split(/\s+/).filter(Boolean); /* loopnight63 */
      var anyHit=false;
      cards.forEach(function(card, ci){
        var fields=[].slice.call(card.querySelectorAll('.field[data-search]'));
        if(!q){
          card.classList.remove('hq-gnomatch');
          fields.forEach(function(f){ f.classList.remove('hq-nomatch'); f.classList.remove('hq-hit'); });
          var g=gidOf(card);
          var open=Object.prototype.hasOwnProperty.call(store, g) ? !!store[g] : ci===0;
          setOpen(card, open, false);
          return;
        }
        var hits=0;
        fields.forEach(function(f){
          var hay=bwFold(f.getAttribute('data-search')||''); var hit=qtoks.every(function(t){return hay.indexOf(t)!==-1;}); /* loopnight63 token-AND */
          f.classList.toggle('hq-nomatch', !hit);
          f.classList.toggle('hq-hit', hit);
          if(hit) hits++;
        });
        card.classList.toggle('hq-gnomatch', hits===0);
        if(hits>0){ anyHit=true; setOpen(card, true, false); }
      });
      if(none) none.hidden = !q || anyHit;
    };
    /* loopnight96: Save-all reloads the page and the settings
       search that found the field was lost — checking the saved
       value meant retyping it. Session-scoped retention. */
    var setSave96=function(){ try{ sessionStorage.setItem('bw-hq-setq96', search.value); }catch(e){} };
    try{
      var setPrev96=sessionStorage.getItem('bw-hq-setq96');
      if(setPrev96 && !search.value){ search.value=setPrev96; setApply(); }
    }catch(e){}
    search.addEventListener('compositionstart', function(){ setComposing=true; });
    search.addEventListener('compositionend', function(){ setComposing=false; setSave96(); setApply(); });
    search.addEventListener('input', function(e){ if(setComposing||e.isComposing) return; setSave96(); setApply(); });
    search.addEventListener('search', function(){ if(!setComposing){ setSave96(); setApply(); } });
  }
})();
</script>`;
// —— Hosted model-key pool editor (2026-11-18): the pool lives in ONE settings row
// (hostedModelKeys, JSON) and is edited here, not through the generic settings form.
// Keys render masked only; the edit form's key field is blank = keep, like every
// other secret on this page. Provider choice is the in-house dropdown (no native
// select); the baseUrl row appears only for the providers whose pool entries
// may carry one (openai-compatible and anthropic — the settings.js parse rule).
function hostedProviderOptions(ctx) {
  const hk = T(ctx).settings.hostedKeys;
  const rows = providerDirectory(ctx.lang)
    .filter((p) => !p.info)
    .map((p) => ({ id: p.id, label: p.sub ? `${p.name} · ${p.sub}` : p.name }));
  rows.push({ id: 'openai-compatible', label: hk.customProvider });
  return rows;
}
function hostedProviderName(ctx, id) {
  const found = hostedProviderOptions(ctx).find((p) => p.id === id);
  return found ? found.label : id;
}
function hostedDdHtml(ctx, current, name = 'provider', opts = null) {
  const options = opts || hostedProviderOptions(ctx);
  const cur = options.find((p) => p.id === current) || options[0];
  return `<div class="hq-dd" data-dd><input type="hidden" name="${esc(name)}" value="${esc(cur.id)}">
    <button type="button" class="hq-dd-btn" data-dd-btn aria-haspopup="listbox" aria-expanded="false"><span>${esc(cur.label)}</span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></button>
    <div class="hq-dd-list" data-dd-list hidden role="listbox">${options.map((p) => `<button type="button" class="hq-dd-it${p.id === cur.id ? ' is-cur' : ''}" data-v="${esc(p.id)}" role="option" aria-selected="${p.id === cur.id ? 'true' : 'false'}" tabindex="-1">${esc(p.label)}</button>`).join('')}</div></div>`;
}
// Band picker (2026-11-22): the same in-house dropdown, naming the three
// user-facing bands by display name; '' = infer from the model name.
function hostedBandOptions(ctx) {
  const hk = T(ctx).settings.hostedKeys;
  return [
    { id: '', label: hk.bandAuto },
    { id: 'ucode', label: 'Ucode' },
    { id: 'scode', label: 'SCode' },
    { id: 'huil', label: 'Huil' },
  ];
}
function hostedBandDdHtml(ctx, current) {
  return hostedDdHtml(ctx, current || '', 'band', hostedBandOptions(ctx));
}
const HOSTED_KEYS_JS = `<script>
(function(){
  var bwFold=function(s){return String(s||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g,'').replace(/ß/g,'ss').replace(/æ/g,'ae').replace(/œ/g,'oe').replace(/ø/g,'o').replace(/đ/g,'d').replace(/ł/g,'l').replace(/þ/g,'th').replace(/ı/g,'i').replace(/ŋ/g,'n').replace(/ħ/g,'h').replace(/ŧ/g,'t').replace(/ƒ/g,'f').replace(/ə/g,'e');}; /* loopnight63 */
  document.querySelectorAll('[data-dd]').forEach(function(dd){
    var btn=dd.querySelector('[data-dd-btn]'), list=dd.querySelector('[data-dd-list]'), input=dd.querySelector('input[type=hidden]');
    var form=dd.closest('form'); var urlRow=form ? form.querySelector('[data-baseurl-row]') : null;
    function syncUrl(){ if(!form) return; var p = form.querySelector('input[name="provider"]'); var v = p ? p.value : input.value; var noKey = v === 'ollama';
      if(urlRow) urlRow.hidden = v !== 'openai-compatible' && v !== 'anthropic' && !noKey;
      var keyRow=form.querySelector('[data-key-row]'); if(keyRow) keyRow.hidden = noKey;
      var lb=form.querySelector('[data-baseurl-label]'); if(lb) lb.textContent = noKey ? lb.getAttribute('data-svc-label') : lb.getAttribute('data-url-label');
    }
    /* loopnight62: keyboard parity with BwUi.pickField + truthful
       aria-expanded/aria-selected (outside click and opening a
       sibling used to hide the list while expanded stayed true,
       options had no selected state for AT, Escape did nothing and
       picking dropped focus to <body>). */
    function ddClose(refocus){ var was=!list.hidden; list.hidden=true; btn.setAttribute('aria-expanded','false'); if(was&&refocus) btn.focus({preventScroll:true}); }
    function ddOpen(){ document.querySelectorAll('[data-dd]').forEach(function(o){ if(o!==dd){ var l=o.querySelector('[data-dd-list]'); if(l) l.hidden=true; var b=o.querySelector('[data-dd-btn]'); if(b) b.setAttribute('aria-expanded','false'); } });
      list.hidden=false; btn.setAttribute('aria-expanded','true');
      var sel=list.querySelector('[aria-selected="true"]')||list.querySelector('.hq-dd-it');
      if(sel){ try{ sel.focus({preventScroll:true}); }catch(e){ sel.focus(); } if(sel.scrollIntoView) sel.scrollIntoView({block:'nearest'}); } }
    btn.addEventListener('click',function(){ if(list.hidden) ddOpen(); else ddClose(true); });
    btn.addEventListener('keydown',function(e){ if((e.key==='ArrowDown'||e.key==='ArrowUp')&&list.hidden){ e.preventDefault(); ddOpen(); } });
    list.addEventListener('keydown',function(e){
      if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); ddClose(true); return; }
      if(['ArrowDown','ArrowUp','Home','End'].indexOf(e.key)<0) return;
      var items=Array.prototype.slice.call(list.querySelectorAll('.hq-dd-it'));
      var i=items.indexOf(document.activeElement); if(!items.length) return;
      e.preventDefault();
      var next=e.key==='Home'?0:e.key==='End'?items.length-1:e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i-1);
      items[next].focus({preventScroll:true}); if(items[next].scrollIntoView) items[next].scrollIntoView({block:'nearest'});
    });
    list.querySelectorAll('.hq-dd-it').forEach(function(it){
      it.addEventListener('click',function(){
        input.value=it.getAttribute('data-v');
        btn.querySelector('span').textContent=it.textContent;
        list.querySelectorAll('.hq-dd-it').forEach(function(x){ x.classList.toggle('is-cur', x===it); x.setAttribute('aria-selected', x===it?'true':'false'); });
        ddClose(true); syncUrl();
      });
    });
    syncUrl();
  });
  document.addEventListener('click',function(e){ if(!e.target.closest('[data-dd]')) document.querySelectorAll('[data-dd]').forEach(function(o){ var l=o.querySelector('[data-dd-list]'); var b=o.querySelector('[data-dd-btn]'); var hadFocus=l&&l.contains(document.activeElement); if(l) l.hidden=true; if(b){ b.setAttribute('aria-expanded','false'); if(hadFocus) b.focus({preventScroll:true}); } }); }); /* loopnight62 expanded truth + focus return */
  document.querySelectorAll('[data-hk-model]').forEach(function(inp){
    var f=inp.closest('form'); var dl=f ? f.querySelector('[data-hk-models-list]') : null; if(!dl) return;
    var hkComposing=false; /* loopnight81 IME mirror */
    var hkApply=function(){ var q=bwFold(inp.value.trim()); var qtoks=q.split(/\s+/).filter(Boolean); var any=false; /* loopnight63 */
      dl.querySelectorAll('.mdl-item').forEach(function(it){ var hay=bwFold(it.getAttribute('data-v')||it.textContent); /* loop147: filter by id, capability labels are not search text */ var hit=qtoks.every(function(t){return hay.indexOf(t)>=0;}); it.hidden=!hit; if(hit) any=true; });
      dl.hidden=!any; };
    inp.addEventListener('compositionstart',function(){ hkComposing=true; });
    inp.addEventListener('compositionend',function(){ hkComposing=false; hkApply(); });
    inp.addEventListener('input',function(e){ if(hkComposing||e.isComposing) return; hkApply(); });
    inp.addEventListener('focus',function(){ if(dl.children.length) dl.hidden=false; });
    /* loopnight89: agent-chat mdl mirror — arrows move, Enter picks
       (before, Enter submitted the whole settings form with the
       list open and arrows did nothing). */
    inp.addEventListener('keydown',function(e){
      if(hkComposing||e.isComposing||dl.hidden) return;
      var items=Array.prototype.filter.call(dl.querySelectorAll('.mdl-item'),function(it){ return !it.hidden&&!it.disabled; }); /* loop147 */
      if(!items.length) return;
      var cur=dl.querySelector('.mdl-item.is-cur:not([disabled])'), i=items.indexOf(cur); /* loop147 */
      if(e.key==='ArrowDown'||e.key==='ArrowUp'){
        e.preventDefault();
        var next=e.key==='ArrowDown'?Math.min(items.length-1,i+1):Math.max(0,i<0?0:i-1);
        items.forEach(function(it,j){ it.classList.toggle('is-cur',j===next); it.setAttribute('aria-selected',j===next?'true':'false'); });
        if(items[next].scrollIntoView) items[next].scrollIntoView({block:'nearest'});
      } else if(e.key==='Enter'&&cur){
        e.preventDefault(); cur.click();
      }
    });
  });
  document.addEventListener('click',function(e){ if(!e.target.closest('[data-hk-models-list]')&&!e.target.closest('[data-hk-model]')&&!e.target.closest('[data-hk-fetch-models]')) document.querySelectorAll('[data-hk-models-list]').forEach(function(l){ l.hidden=true; }); });
  document.addEventListener('keydown',function(e){ if(!e.isComposing&&e.keyCode!==229&&e.key==='Escape') document.querySelectorAll('[data-hk-models-list]').forEach(function(l){ l.hidden=true; }); }); /* loop170: model input composing */
  document.addEventListener('click',function(ev){ var b=ev.target.closest('[data-hk-fetch-models]'); if(!b||b.disabled) return; var f=b.closest('form'); if(!f) return; b.disabled=true; /* loopnight45 single-flight */
    var note=f.querySelector('[data-hk-models-note]'); var dl=f.querySelector('[data-hk-models-list]'); if(note) note.textContent='';
    var body={ provider:(f.querySelector('input[name="provider"]')||{}).value||'', baseUrl:(f.querySelector('input[name="baseUrl"]')||{}).value||'', key:(f.querySelector('input[name="apiKey"]')||{}).value||'', entryId:f.getAttribute('data-entry-id')||'' };
    var csrf=(f.querySelector('input[name="_csrf"]')||{}).value||'';
    var mCtl=typeof AbortController!=='undefined'?new AbortController():null; if(mCtl)setTimeout(function(){try{mCtl.abort();}catch(e){}},20000);
    fetch('/settings/hosted-keys/models',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':csrf},body:JSON.stringify(body),signal:mCtl?mCtl.signal:undefined}).then(function(r){return r.json();}).then(function(j){ b.disabled=false;
      if(j&&j.ok&&j.models&&dl){ dl.textContent=''; var capLab147={}; try{ capLab147=JSON.parse(b.getAttribute('data-caplabels147')||'{}'); }catch(e147){} var bad147={}; (j.bad147||[]).forEach(function(id){ bad147[id]=1; }); j.models.forEach(function(m){ var o=document.createElement('button'); o.type='button'; o.className='mdl-item'; o.setAttribute('role','option'); o.setAttribute('aria-selected','false'); o.setAttribute('data-v',m); var caps147=((j.caps147||{})[m]||[]).map(function(c){ return capLab147[c]||c; }); o.textContent=m+' \u00b7 '+(caps147.length?caps147.join(' \u00b7 '):(capLab147.unknown||'Capability unknown'))+(bad147[m]?' \u00b7 '+(b.getAttribute('data-nofit147')||'Not suited to the key pool (not a chat model)'):''); if(bad147[m]){ o.disabled=true; o.setAttribute('aria-disabled','true'); } o.addEventListener('click',function(){ var inp=f.querySelector('[data-hk-model]'); if(inp){ inp.value=m; inp.dispatchEvent(new Event('input',{bubbles:true})); inp.dispatchEvent(new Event('change',{bubbles:true})); } dl.hidden=true; }); dl.appendChild(o); }); dl.hidden=!j.models.length; } /* loop147: capability labels, known non-chat disabled (hand-typed fallback stays) */
      else if(note){ note.textContent=b.getAttribute('data-fail-note')||''; }
    }).catch(function(){ b.disabled=false; if(note) note.textContent=b.getAttribute('data-fail-note')||''; });
  });
})();
</script>`;
// ── Pool model-list fetch (T-169 phase 1, design §6.1) ──
// Asks the vendor for its model list so the operator picks a name instead
// of typing one (a typo'd model name otherwise surfaces only as dead runs).
// The key serves this one request only — never stored, never logged, never
// echoed. Every hop passes the SSRF public gate (validate → resolve → pin);
// any failure returns {ok:false} and the form falls back to manual entry.
// Exported for tests (fetchImpl is injectable there; production uses the
// pinned fetch).
export async function fetchHostedModels({ provider, baseUrl, key }, fetchImpl = null) {
  // Canonical per-vendor bases live in the provider directory (pages-chat);
  // an entry's own baseUrl (relay / self-hosted) outranks the directory.
  const dirBase = (providerDirectory('en').find((r) => r.id === provider) || {}).base || '';
  let url; let headers = {};
  if (provider === 'anthropic') {
    const base = (baseUrl || dirBase || 'https://api.anthropic.com/v1').replace(/\/+$/, '');
    url = `${base}/models`;
    headers = { 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  } else if (provider === 'google') {
    url = `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}&pageSize=200`;
  } else if (provider === 'ollama') {
    const base = (baseUrl || dirBase).replace(/\/+$/, '').replace(/\/v1$/, '');
    if (!base) return { ok: false };
    url = `${base}/api/tags`;
  } else {
    const base = (baseUrl || dirBase).replace(/\/+$/, '');
    if (!base) return { ok: false };
    url = `${base}/models`;
    headers = { authorization: `Bearer ${key}` };
  }
  try {
    let json;
    if (fetchImpl) {
      const r = await fetchImpl(url, { headers });
      if (!r || r.status < 200 || r.status >= 300) return { ok: false };
      json = await r.json();
    } else {
      const u = await assertPublicHttpUrl(url); // async gate — the await is load-bearing (an un-awaited call leaks its rejection)
      const addresses = await resolvePublicAddresses(u.hostname);
      const res = await pinnedFetch(u, addresses, { method: 'GET', headers, timeoutMs: 8000 });
      if (res.statusCode < 200 || res.statusCode >= 300) { res.resume?.(); return { ok: false }; }
      json = JSON.parse(await readResponseText(res, 512 * 1024));
    }
    /* loop147: keep the provider metadata long enough to classify.
       Bare ids made an embedding/image model indistinguishable from
       a chat model in the pool picker (account picker loop146 same
       shape); the pool only serves chat bands, so a model KNOWN to
       lack chat is marked bad147 and disabled in the list — the
       hand-typed input stays as the admin override. Unknown
       capability stays pickable, shown as unknown. */
    let raw147 = [];
    if (provider === 'ollama') raw147 = (json.models || []).map((m) => ({ id: m?.name, meta: m }));
    else if (provider === 'google') raw147 = (json.models || []).map((m) => ({ id: String(m?.name || '').replace(/^models\//, ''), meta: m }));
    else raw147 = (json.data || []).map((m) => ({ id: m?.id, meta: m }));
    const ids = [], caps147 = {}, bad147 = [], seen147 = new Set();
    const CAP147 = ['chat', 'vision', 'tools', 'image_gen', 'audio_in', 'audio_out', 'embedding', 'reasoning', 'rerank', 'video_gen', 'moderation', 'longctx'];
    for (const r147 of raw147) {
      const id = typeof r147.id === 'string' ? r147.id : '';
      if (!id || id.length > 200 || seen147.has(id)) continue; /* loopnight30 */
      seen147.add(id); ids.push(id);
      const cls147 = classifyModelCaps50(id, r147.meta && typeof r147.meta === 'object' ? r147.meta : {});
      const denied147 = Array.isArray(cls147.denied) ? cls147.denied : [];
      caps147[id] = (Array.isArray(cls147.caps) ? cls147.caps : [])
        .filter((c) => CAP147.includes(c) && !denied147.includes(c));
      if ((caps147[id].length && !caps147[id].includes('chat')) || denied147.includes('chat')) bad147.push(id);
      if (ids.length >= 500) break;
    }
    return ids.length ? { ok: true, models: ids, caps147, bad147 } : { ok: false };
  } catch { return { ok: false }; }
}

function hostedKeyFormFields(ctx, e) {
  const hk = T(ctx).settings.hostedKeys;
  /* loop147: capability labels reuse the chat dictionary (same
     labels the chat/account pickers use, loop146). */
  const capL147 = pick('chat', ctx.lang);
  const capLabels147 = esc(JSON.stringify({
    chat: capL147.modelCapChat, vision: capL147.modelCapVision, tools: capL147.modelCapTools,
    image_gen: capL147.capImageGen50, audio_in: capL147.capAudioIn50, audio_out: capL147.capAudioOut50,
    embedding: capL147.capEmbed50, reasoning: capL147.modelCapReasoning, rerank: capL147.capRerank66,
    video_gen: capL147.capVideoGen66, moderation: capL147.capModeration66, longctx: capL147.modelCapLongCtx,
    unknown: capL147.capUnknown50,
  }));
  const prov = e ? e.provider : 'deepseek';
  const noKey = prov === 'ollama'; // keyless local providers (design §6.2)
  const showBase = prov === 'openai-compatible' || prov === 'anthropic' || prov === 'ollama';
  return `<div class="field"><label>${hk.provider}</label>${hostedDdHtml(ctx, prov)}</div>
    <div class="field"><label>${hk.band}</label>${hostedBandDdHtml(ctx, e ? e.band : '')}</div>
    <div class="field"><label>${hk.model}</label><span style="display:flex;gap:8px;align-items:center;position:relative"><input name="model" data-hk-model value="${esc(e ? e.model : '')}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(hk.modelPh || '')}" style="flex:1"><button class="linkbtn" type="button" data-hk-fetch-models data-fail-note="${esc(hk.modelsFail)}" data-nofit147="${esc(hk.modelNoFit147 || 'Not suited to the key pool (not a chat model)')}" data-caplabels147="${capLabels147}">${esc(hk.fetchModels)}</button><span class="mdl-list" data-hk-models-list role="listbox" hidden></span></span><span class="mut small" data-hk-models-note></span></div>
    <div class="field" data-key-row${noKey ? ' hidden' : ''}><label>${hk.apiKey}</label><input type="password" name="apiKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(e ? `${e.masked} · ${hk.keepBlank}` : (hk.keyPh || ''))}"></div>
    <div class="field" data-baseurl-row${showBase ? '' : ' hidden'}><label data-baseurl-label data-svc-label="${esc(hk.svcAddr)}" data-url-label="${esc(hk.baseUrl)}">${noKey ? esc(hk.svcAddr) : esc(hk.baseUrl)}</label><input name="baseUrl" value="${esc(e ? e.baseUrl : '')}" autocomplete="off" autocapitalize="off" spellcheck="false" inputmode="url" placeholder="https://…/v1"></div>
    <div style="display:flex;gap:18px;flex-wrap:wrap;margin:4px 0 10px">
      <label class="tiny" style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="enabled" value="1" style="width:auto"${!e || e.enabled ? ' checked' : ''}> ${hk.enabled}</label>
      <label class="tiny" style="display:flex;gap:6px;align-items:center"><input type="checkbox" name="isDefault" value="1" style="width:auto"${e && e.isDefault ? ' checked' : ''}> ${hk.isDefault}</label>
    </div>`;
}
function hostedKeysCard(ctx, hkErr = '') {
  const t = T(ctx);
  const hk = t.settings.hostedKeys;
  const entries = hostedModelKeysView(getSetting(ctx.db, 'hostedModelKeys'));
  const errLine = hkErr ? `<div class="alert err">${esc(hk[hkErr] || hkErr)}</div>` : '';
  // Pool visibility (T-169 phase 1, design §5): per-entry role (order =
  // priority within the band), five-state health, 24h/7d usage — all
  // derived at render time from the attribution tables.
  const now = Date.now();
  const health = loadPoolHealth(ctx.db);
  const windows = poolUsageWindows(ctx.db, entries.map((e) => e.id), now);
  const roles = derivePoolRoles(loadHostedPool(ctx.db)); // raw entries — the view carries no keys to parse
  const failoverOn = getSetting(ctx.db, 'hostedPoolFailover') !== '0';
  const fmtTok = (n) => { n = Number(n); /* loopnight40: 999950 was '1000.0k', null/Infinity printed raw */ if (!isFinite(n) || n <= 0) return '0'; return n >= 999950000 ? `${(n / 1e9).toFixed(1)}B` : n >= 999950 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)); };
  const fmtAt = (ts) => bwTs(ts); /* loopnight88: was server-timezone zh-CN */
  const stateLabel = { active: hk.stActive, standby: hk.stStandby, impaired: hk.stImpaired, cooldown: hk.stCooldown, disabled: hk.stDisabled };
  const list = entries.length ? entries.map((e, idx) => {
    const role = roles.get(e.id) || { bandPos: 0, bandSize: 1, overLimit: false };
    const h = health.get(e.id) || null;
    const w = windows.get(e.id) || { calls24: 0, tokens24: 0, calls7d: 0, tokens7d: 0 };
    const state = derivePoolDisplayState({ entry: e, role, health: h, window: w, now });
    const roleTxt = role.bandPos === 1 ? hk.roleMain : String(hk.roleBackup || '').replace('{n}', String(Math.max(1, role.bandPos - 1)));
    let stateTxt = `${stateLabel[state] || state} · ${roleTxt}`;
    if (state === 'cooldown' && h) stateTxt += ` · ${Math.max(1, Math.ceil((Number(h.cooldown_until) - now) / 60000))} ${hk.minUnit}`;
    if (state === 'impaired' && h && h.reason_class) stateTxt += ` · ${h.reason_class}`;
    const usageTxt = `${hk.d24} ${w.calls24} ${hk.callsUnit} · ${fmtTok(w.tokens24)} tok | ${hk.d7} ${w.calls7d} ${hk.callsUnit} · ${fmtTok(w.tokens7d)} tok`;
    const lastTxt = `${esc(hk.lastCall)} ${h && h.last_call_at ? fmtAt(h.last_call_at) : esc(hk.neverUsed)}${h && h.last_error_at ? ` | ${esc(hk.lastErr)} ${fmtAt(h.last_error_at)}` : ''} | ${esc(hk.asOf)} ${fmtAt(now)}`; /* loopnight88: fmtAt is HTML now, labels escaped per part */
    return `<div class="hk-entry">
      <div class="hk-entry-hd"><b>${esc(hostedProviderName(ctx, e.provider))}</b><span class="mut small">${esc(e.model || '—')}</span>
      <span class="pill">${esc(e.masked)}</span>${e.band ? `<span class="pill">${esc(e.band === 'ucode' ? 'Ucode' : e.band === 'scode' ? 'SCode' : 'Huil')}</span>` : ''}${e.isDefault ? `<span class="pill warn">${hk.isDefault}</span>` : ''}${e.enabled ? '' : `<span class="pill">✕ ${esc(hk.enabled)}</span>`}</div>
      <div class="mut small" style="margin:2px 0">● ${esc(stateTxt)}${role.overLimit ? ` <span class="pill warn">${esc(hk.overLimit)}</span>` : ''}</div>
      <div class="mut small" style="margin:2px 0">${esc(usageTxt)}</div>
      <div class="mut small" style="margin:2px 0">${lastTxt}</div>
      <form method="post" action="/settings/hosted-keys/${esc(e.id)}/update" data-entry-id="${esc(e.id)}">${hostedKeyFormFields(ctx, e)}
      <div class="btnrow"><button class="btn" type="submit">${hk.save}</button></div></form>
      <div class="hk-actions">
        ${idx > 0 ? `<form method="post" action="/settings/hosted-keys/${esc(e.id)}/move"><input type="hidden" name="dir" value="-1"><button class="linkbtn" type="submit">${hk.moveUp}</button></form>` : ''}
        ${idx < entries.length - 1 ? `<form method="post" action="/settings/hosted-keys/${esc(e.id)}/move"><input type="hidden" name="dir" value="1"><button class="linkbtn" type="submit">${hk.moveDown}</button></form>` : ''}
        ${role.bandPos > 1 ? `<form method="post" action="/settings/hosted-keys/${esc(e.id)}/primary"><button class="linkbtn" type="submit">${hk.setPrimary}</button></form>` : ''}
        ${h && h.state !== 'ok' ? `<form method="post" action="/settings/hosted-keys/${esc(e.id)}/recover"><button class="linkbtn" type="submit">${hk.recover}</button></form>` : ''}
        ${e.isDefault ? '' : `<form method="post" action="/settings/hosted-keys/${esc(e.id)}/default"><button class="linkbtn" type="submit">${hk.setDefault}</button></form>`}
        <form method="post" action="/settings/hosted-keys/${esc(e.id)}/delete" data-bw-confirm data-confirm-danger="1" data-confirm-hold="1" data-confirm-title="${hk.del} ${esc(hostedProviderName(ctx, e.provider))} ${esc(e.model || '')}${ctx.lang === 'zh' || ctx.lang === 'tw' || ctx.lang === 'ja' ? '？' : '?'}" data-confirm-ok="${hk.del}"><button class="linkbtn danger" type="submit">${hk.del}</button></form>
      </div>
    </div>`;
  }).join('')
    : `<p class="mut small">${hk.empty}</p>`;
  return `<div class="card" id="g-hostedkeys" style="margin-top:16px"><h3 class="card-t">${esc(hk.title)}</h3>
    <p class="mut small" style="margin:0 0 6px">${esc(hk.intro)}</p>
    <form method="post" action="/settings/hosted-keys/failover" style="margin:0 0 10px"><input type="hidden" name="on" value="${failoverOn ? '0' : '1'}"><span class="tiny" style="display:inline-flex;gap:8px;align-items:center"><span>${esc(hk.failover)}</span><button class="linkbtn" type="submit">${failoverOn ? 'ON' : 'OFF'}</button></span></form>${errLine}${list}
    <h4 style="margin:18px 0 8px">${esc(hk.add)}</h4>
    <form method="post" action="/settings/hosted-keys">${hostedKeyFormFields(ctx, null)}
    <div class="btnrow"><button class="btn primary" type="submit">${hk.add}</button></div></form></div>`;
}
function loadHostedPool(db) { return parseHostedModelKeys(getSetting(db, 'hostedModelKeys')); }
function saveHostedPool(ctx, sess, entries, detail) {
  setSetting(ctx.db, 'hostedModelKeys', serializeHostedModelKeys(entries), sess.email);
  applyDbSettings(ctx.db, ctx.cfg);
  audit(ctx.db, sess.email, 'hosted_keys_update', detail); // ids/providers only, never key material
}
// Exactly one default at a time: naming an entry clears the flag elsewhere;
// naming none leaves the flags as they are (the gateway resolver falls back
// to the first enabled entry when nothing is flagged).
function settlePoolDefault(entries, defaultId) {
  if (!defaultId) return;
  for (const e of entries) e.isDefault = e.id === defaultId;
}
// Validate one pool form submission. cur = the entry being edited (null on
// add): a blank key field keeps the stored key, like every HQ secret.
function hostedKeyFormValues(ctx, cur) {
  const provider = String(ctx.form.provider || '');
  if (!HOSTED_MODEL_PROVIDERS.includes(provider)) return { error: 'invalid' };
  const model = String(ctx.form.model || '').trim();
  if (!model) return { error: 'needModel' };
  // Keyless providers (ollama, design §6.2): the key field is hidden in the
  // form; a stored placeholder keeps the pool-entry contract (key required)
  // without ever being dispatched (group resolution drops it).
  const key = String(ctx.form.apiKey || '').trim() || (cur ? cur.key : '') || (provider === 'ollama' ? 'ollama' : '');
  if (!key) return { error: 'needKey' };
  const baseUrl = String(ctx.form.baseUrl || '').trim();
  if (provider === 'openai-compatible' && !/^https?:\/\//i.test(baseUrl)) return { error: 'needBaseUrl' };
  // Length caps (dual-review round, 2026-11-22): the same limits the
  // user-side sanitizeUserCred enforces (key ≤ 512, model ≤ 200,
  // baseUrl ≤ 500) — an over-limit pool entry is refused with the
  // existing invalid verdict instead of being stored unbounded.
  if (model.length > 200 || key.length > 512 || baseUrl.length > 500) return { error: 'invalid' };
  // Band (2026-11-22): '' = infer from the model name at parse time; a
  // non-empty value outside huil/scode/ucode is refused outright.
  const band = String(ctx.form.band || '');
  if (band !== '' && !isPoolBand(band)) return { error: 'invalid' };
  /* loop154: enabled/isDefault render as value=1 checkboxes; a
     stated garbage value silently saved the entry disabled /
     not-default while the rest of the form landed. */
  if ((ctx.form.enabled !== undefined && ctx.form.enabled !== '1')
      || (ctx.form.isDefault !== undefined && ctx.form.isDefault !== '1'))
    return { error: 'invalid' };
  return {
    entry: {
      provider, model, key,
      baseUrl: provider === 'openai-compatible' || provider === 'anthropic' || provider === 'ollama' ? baseUrl : '',
      enabled: ctx.form.enabled === '1',
      isDefault: ctx.form.isDefault === '1',
      band,
    },
  };
}

// —— Telegram 机器人配置（双机器人 T1 批）：保存即向 Telegram getMe 核对
// 用户名，对不上响亮报错且该 token 不落库（其余字段照常保存）；核对结果
// 写旁路状态行 tgAiBotCheck / tgStoreBotCheck（不在 SETTING_DEFS 里，
// 不进通用表单渲染），状态卡在设置页表单下方只读展示。进程心跳与绑定
// 用户数由站点轮询网关 /internal/status 写 tgAiBotStatus /
// tgStoreBotStatus 旁路行（T4 已接线，见 tg-gateway.js）；无行＝尚未上报。
const TG_BOT_DEFS = [
  { key: 'ai', tokenKey: 'tgAiBotToken', checkKey: 'tgAiBotCheck', nameKey: 'aiName', usernames: ['botworkai', 'botworkaibot'] },
  { key: 'store', tokenKey: 'tgStoreBotToken', checkKey: 'tgStoreBotCheck', nameKey: 'storeName', usernames: ['storehubapp'] },
];
async function checkBotToken(fetchImpl, token) {
  try {
    /* loopnight17: deadline covers the json body too (was cleared at headers) */
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(8000) });
    const j = await res.json().catch(() => null);
    if (j && j.ok && j.result) return { ok: true, username: String(j.result.username || '') };
    return { ok: false, error: 'invalid' };
  } catch { return { ok: false, error: 'unreachable' }; }
}
function botCheckStatus(ctx, checkKey) {
  try { return JSON.parse(getSetting(ctx.db, checkKey) || 'null'); } catch { return null; }
}
function writeBotCheck(ctx, checkKey, rec, email) {
  ctx.db.prepare('INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
    .run(checkKey, JSON.stringify(rec), email, Date.now());
}
function botCheckLine(ctx, bot) {
  const t = T(ctx);
  const rec = botCheckStatus(ctx, bot.checkKey);
  if (!rec) return t.bots.notChecked;
  const at = bwTs(rec.at) || '—'; /* loopnight88: was server timezone */
  if (rec.ok) return `${t.bots.checkOk} · @${esc(rec.username)} · ${at}`;
  const reason = rec.error === 'invalid' ? t.bots.errInvalid : rec.error === 'unreachable' ? t.bots.errUnreachable : `${t.bots.errMismatch}（@${esc(rec.username || '?')}）`;
  return `${t.bots.checkBad} · ${reason} · ${at}`;
}
function botStatusLine(ctx, bot) {
  const t = T(ctx);
  const rec = readBotStatusRow(ctx.db, bot.key);
  if (!rec) return `${t.bots.heartbeat}：${t.bots.notReported} · ${t.bots.bindings}：${t.bots.notReported}`;
  const at = bwTs(rec.at) || '—'; /* loopnight88: was server timezone */
  if (!rec.ok) return `${t.bots.heartbeat}：${t.bots.stDown} · ${at}`;
  const state = rec.running ? t.bots.stRun : rec.enabled ? t.bots.stIdle : t.bots.stOff;
  const bindings = typeof rec.bindings === 'number' ? String(rec.bindings) : t.bots.notReported;
  return `${t.bots.heartbeat}：${state} · ${at} · ${t.bots.bindings}：${bindings}`;
}
function botConfigCard(ctx) {
  const t = T(ctx);
  const rows = TG_BOT_DEFS.map((bot) => `<div class="hk-row" style="align-items:flex-start">
      <div style="flex:1;min-width:min(220px,100%)"><b>${esc(t.bots[bot.nameKey])}</b>
      <div class="mut small">${t.bots.lastCheck}：${botCheckLine(ctx, bot)}</div>
      <div class="mut small">${botStatusLine(ctx, bot)}</div></div>
    </div>`).join('');
  return `<div class="card" id="g-bots-status" style="margin-top:16px"><h3 class="card-t">${esc(t.bots.title)}</h3>${rows}</div>`;
}
// 秘书模式运营卡（产品化批 §四）：聚合数来自网关 /internal/biz/stats
// 的状态轮询旁路行 tgBizStats；急停/恢复按 uid 走网关内部面（先停后
// 通知口径，操作留审计行）。
function bizCard(ctx) {
  /* i18n50c: this card was hardcoded Chinese in every HQ language. */
  const BIZ50 = {
    zh: ['秘书模式', '秘书数据尚未上报（网关状态轮询未跑或内部密钥未配）。', '秘书数据拉取失败（网关不可达），不显示旧数据。', '连接：共', '活跃', '待激活', '未认领', '已关闭', '今日代回', '条 · 平台总闸', '守卫命中', '更新于', '确定急停该用户的秘书？', '急停', '用户 uid', '急停该用户秘书', '恢复该用户秘书'],
    en: ['Secretary mode', 'Secretary data not reported yet (gateway status polling not running or internal key not configured).', 'Failed to fetch secretary data (gateway unreachable); old data is not shown.', 'Connections: total', 'active', 'pending', 'unclaimed', 'closed', 'Replies today', '· platform cap', 'guard hits', 'Updated', 'Emergency-stop this user’s secretary?', 'Stop', 'User uid', 'Emergency-stop this user’s secretary', 'Resume this user’s secretary'],
    tw: ['秘書模式', '秘書數據尚未上報（網關狀態輪詢未跑或內部金鑰未配）。', '秘書數據拉取失敗（網關不可達），不顯示舊數據。', '連接：共', '活躍', '待啟用', '未認領', '已關閉', '今日代回', '條 · 平台總閘', '守衛命中', '更新於', '確定急停該用戶的秘書？', '急停', '用戶 uid', '急停該用戶秘書', '恢復該用戶秘書'],
    ja: ['秘書モード', '秘書データはまだ報告されていません（ゲートウェイ状態ポーリング未実行または内部キー未設定）。', '秘書データの取得に失敗しました（ゲートウェイ到達不可）。古いデータは表示しません。', '接続：合計', 'アクティブ', '保留中', '未引き取り', 'クローズ済み', '本日の代返信', '件 · プラットフォーム上限', 'ガード命中', '更新', 'このユーザーの秘書を緊急停止しますか？', '停止', 'ユーザー uid', 'このユーザーの秘書を緊急停止', 'このユーザーの秘書を再開'],
    ko: ['비서 모드', '비서 데이터가 아직 보고되지 않았습니다(게이트웨이 상태 폴링 미실행 또는 내부 키 미설정).', '비서 데이터 가져오기 실패(게이트웨이 도달 불가). 오래된 데이터는 표시하지 않습니다.', '연결: 총', '활성', '대기 중', '미수령', '종료됨', '오늘 대리 답장', '건 · 플랫폼 상한', '가드 적중', '업데이트', '이 사용자의 비서를 긴급 중지하시겠습니까?', '중지', '사용자 uid', '이 사용자 비서 긴급 중지', '이 사용자 비서 재개'],
    es: ['Modo secretario', 'Datos del secretario aún no reportados (sondeo de estado de la pasarela no en marcha o clave interna no configurada).', 'No se pudieron obtener los datos del secretario (pasarela inalcanzable); no se muestran datos antiguos.', 'Conexiones: total', 'activas', 'pendientes', 'sin reclamar', 'cerradas', 'Respuestas hoy', '· límite de plataforma', 'aciertos del guardián', 'Actualizado', '¿Detener de emergencia el secretario de este usuario?', 'Detener', 'uid de usuario', 'Detener de emergencia el secretario de este usuario', 'Reanudar el secretario de este usuario'],
    fr: ['Mode secrétaire', 'Données du secrétaire pas encore rapportées (interrogation d’état de la passerelle non lancée ou clé interne non configurée).', 'Échec de récupération des données du secrétaire (passerelle injoignable) ; les anciennes données ne sont pas affichées.', 'Connexions : total', 'actives', 'en attente', 'non réclamées', 'fermées', 'Réponses aujourd’hui', '· plafond plateforme', 'déclenchements du garde', 'Mis à jour', 'Arrêter d’urgence le secrétaire de cet utilisateur ?', 'Arrêter', 'uid utilisateur', 'Arrêter d’urgence le secrétaire de cet utilisateur', 'Reprendre le secrétaire de cet utilisateur'],
    de: ['Sekretär-Modus', 'Sekretärdaten noch nicht gemeldet (Gateway-Status-Polling läuft nicht oder interner Schlüssel nicht konfiguriert).', 'Sekretärdaten konnten nicht abgerufen werden (Gateway nicht erreichbar); alte Daten werden nicht gezeigt.', 'Verbindungen: gesamt', 'aktiv', 'ausstehend', 'nicht beansprucht', 'geschlossen', 'Antworten heute', '· Plattformgrenze', 'Guard-Treffer', 'Aktualisiert', 'Sekretär dieses Nutzers notstoppen?', 'Stoppen', 'Nutzer-uid', 'Sekretär dieses Nutzers notstoppen', 'Sekretär dieses Nutzers fortsetzen'],
    ru: ['Режим секретаря', 'Данные секретаря ещё не поступили (опрос состояния шлюза не запущен или внутренний ключ не настроен).', 'Не удалось получить данные секретаря (шлюз недостижим); старые данные не показываются.', 'Соединения: всего', 'активных', 'ожидающих', 'невостребованных', 'закрытых', 'Ответов сегодня', '· лимит платформы', 'срабатываний стража', 'Обновлено', 'Аварийно остановить секретаря этого пользователя?', 'Стоп', 'uid пользователя', 'Аварийно остановить секретаря этого пользователя', 'Возобновить секретаря этого пользователя'],
    pt: ['Modo secretário', 'Dados do secretário ainda não reportados (sondagem de estado do gateway não em execução ou chave interna não configurada).', 'Falha ao obter dados do secretário (gateway inalcançável); dados antigos não são mostrados.', 'Ligações: total', 'ativas', 'pendentes', 'não reclamadas', 'fechadas', 'Respostas hoje', '· limite da plataforma', 'acertos do guardião', 'Atualizado', 'Parar de emergência o secretário deste utilizador?', 'Parar', 'uid do utilizador', 'Parar de emergência o secretário deste utilizador', 'Retomar o secretário deste utilizador'],
    it: ['Modalità segretario', 'Dati del segretario non ancora riportati (polling di stato del gateway non in esecuzione o chiave interna non configurata).', 'Recupero dati segretario fallito (gateway irraggiungibile); i vecchi dati non sono mostrati.', 'Connessioni: totale', 'attive', 'in attesa', 'non rivendicate', 'chiuse', 'Risposte oggi', '· limite piattaforma', 'colpi del guardiano', 'Aggiornato', 'Fermare d’emergenza il segretario di questo utente?', 'Ferma', 'uid utente', 'Ferma d’emergenza il segretario di questo utente', 'Riprendi il segretario di questo utente'],
    ar: ['وضع السكرتير', 'بيانات السكرتير لم تُبلّغ بعد (استطلاع حالة البوابة لا يعمل أو المفتاح الداخلي غير مضبوط).', 'فشل جلب بيانات السكرتير (البوابة غير قابلة للوصول)؛ لا تُعرض البيانات القديمة.', 'الاتصالات: المجموع', 'نشطة', 'قيد الانتظار', 'غير مطالب بها', 'مغلقة', 'ردود اليوم', '· حد المنصة', 'إصابات الحارس', 'حُدّث', 'إيقاف طارئ لسكرتير هذا المستخدم؟', 'إيقاف', 'uid المستخدم', 'إيقاف طارئ لسكرتير هذا المستخدم', 'استئناف سكرتير هذا المستخدم'],
    hi: ['सचिव मोड', 'सचिव डेटा अभी रिपोर्ट नहीं हुआ (गेटवे स्थिति पोलिंग नहीं चल रही या आंतरिक कुंजी सेट नहीं)।', 'सचिव डेटा लाने में विफल (गेटवे पहुँच से बाहर); पुराना डेटा नहीं दिखाया जाता।', 'कनेक्शन: कुल', 'सक्रिय', 'लंबित', 'अदावा', 'बंद', 'आज के जवाब', '· प्लेटफ़ॉर्म सीमा', 'गार्ड हिट', 'अपडेट', 'इस उपयोगकर्ता के सचिव को आपातकालीन रोकें?', 'रोकें', 'उपयोगकर्ता uid', 'इस उपयोगकर्ता के सचिव को आपातकालीन रोकें', 'इस उपयोगकर्ता के सचिव को फिर शुरू करें'],
    id: ['Mode sekretaris', 'Data sekretaris belum dilaporkan (polling status gateway tidak berjalan atau kunci internal belum diatur).', 'Gagal mengambil data sekretaris (gateway tidak terjangkau); data lama tidak ditampilkan.', 'Koneksi: total', 'aktif', 'tertunda', 'belum diklaim', 'tertutup', 'Balasan hari ini', '· batas platform', 'kena guard', 'Diperbarui', 'Hentikan darurat sekretaris pengguna ini?', 'Hentikan', 'uid pengguna', 'Hentikan darurat sekretaris pengguna ini', 'Lanjutkan sekretaris pengguna ini'],
    vi: ['Chế độ thư ký', 'Dữ liệu thư ký chưa được báo cáo (thăm dò trạng thái cổng chưa chạy hoặc khóa nội bộ chưa cấu hình).', 'Không lấy được dữ liệu thư ký (cổng không tới được); dữ liệu cũ không hiển thị.', 'Kết nối: tổng', 'đang hoạt động', 'đang chờ', 'chưa nhận', 'đã đóng', 'Trả lời hôm nay', '· giới hạn nền tảng', 'lượt chặn của guard', 'Cập nhật', 'Dừng khẩn cấp thư ký của người dùng này?', 'Dừng', 'uid người dùng', 'Dừng khẩn cấp thư ký của người dùng này', 'Tiếp tục thư ký của người dùng này'],
  };
  const b50 = BIZ50[ctx.lang] || BIZ50.en;
  const t120 = T(ctx);
  /* loop120: the emergency-stop/resume target was a hand-typed uid
     (a wrong digit stopped a stranger's secretary, a nonexistent uid
     still audited + showed saved). Candidates are the known user
     set: search (fold + token-AND over email/name/id, same口径 as
     the users page) + pick a row; each row carries its own
     stop/resume forms with the uid hidden. Cap 20 with the real
     total stated, never a silent truncation. */
  const bizq120 = String(ctx.query.bizq || '').trim().slice(0, 200);
  const bizToks120 = foldSearch(bizq120).split(/\s+/).filter(Boolean).slice(0, 6).join(' ');
  const bizUsers120 = ctx.db.prepare('SELECT id, email, display_name FROM users ORDER BY id DESC').all()
    .filter((u) => !bizToks120 || searchHit(`${u.id} ${u.email || ''} ${u.display_name || ''}`, bizToks120));
  const bizShown120 = bizUsers120.slice(0, 20);
  const bizRows120 = bizShown120.map((u) => `<div class="hk-row" style="align-items:center;gap:8px;flex-wrap:wrap">
      <span style="flex:1;min-width:min(200px,100%)">#${u.id} ${esc(u.email || '—')}${u.display_name ? ` · ${esc(u.display_name)}` : ''}</span>
      <form class="inline-form" method="post" action="/settings/biz-stop" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(b50[12])} #${u.id} ${esc(u.email || '')}" data-confirm-ok="${esc(b50[13])}"><input type="hidden" name="uid" value="${u.id}"><input type="hidden" name="bizq" value="${esc(bizq120)}"><button class="linkbtn danger" type="submit">${esc(b50[15])}</button></form>
      <form class="inline-form" method="post" action="/settings/biz-resume"><input type="hidden" name="uid" value="${u.id}"><input type="hidden" name="bizq" value="${esc(bizq120)}"><button class="linkbtn" type="submit">${esc(b50[16])}</button></form>
    </div>`).join('');
  const st = readBizStatsRow(ctx.db);
  let body;
  if (!st) body = `<div class="mut small">${esc(b50[1])}</div>`;
  else if (!st.ok) body = `<div class="mut small">${esc(b50[2])}</div>`;
  else {
    const c = st.connections || {};
    body = `<div class="mut small">${esc(b50[3])} ${c.total ?? 0} · ${esc(b50[4])} ${c.active ?? 0} · ${esc(b50[5])} ${c.pending ?? 0} · ${esc(b50[6])} ${c.unclaimed ?? 0} · ${esc(b50[7])} ${c.disabled ?? 0}</div>
    <div class="mut small">${esc(b50[8])}：${st.repliesToday ?? 0} ${esc(b50[9])}：${st.platformToday ?? 0} / ${st.platformCap ?? 5000} · ${esc(b50[10])}：${st.guardHitsToday ?? 0}</div>
    <div class="mut small">${esc(b50[11])} ${bwTs(st.at) || '—'}</div>`;
  }
  return `<div class="card" id="g-biz" style="margin-top:16px"><h3 class="card-t">${esc(b50[0])}</h3>${body}
    ${ctx.query.bizerr === '1' ? `<div class="alert err" style="margin-top:8px">${esc(b50[2])}</div>` : ''}
    <form method="get" action="/settings#g-biz" style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;margin-top:8px">
      <div class="field" style="flex:1;min-width:min(220px,100%);margin:0"><label>${esc(t120.users.searchLabel)}</label><input name="bizq" value="${esc(bizq120)}" type="search" autocomplete="off" enterkeyhint="search" autocapitalize="off" spellcheck="false" aria-label="${esc(b50[14])}"></div>
      <button class="btn primary" type="submit">${esc(t120.users.search)}</button></form>
    <p class="tiny" style="margin-top:8px">${esc(t120.users.totalPre)} ${bizUsers120.length} ${esc(t120.users.totalSuf)}${bizUsers120.length > bizShown120.length ? ` · ${bizShown120.length} / ${bizUsers120.length}` : ''}</p>
    ${bizRows120 || `<div class="mut small">${esc(t120.users.noUsers)}</div>`}</div>`;
}
async function bizStopRoute120(ctx, stopped) {
  const s = fullSess(ctx); if (!s) return;
  const uidNum = Number(String(ctx.form.uid || '').trim());
  const bizq = String(ctx.form.bizq || '').trim().slice(0, 200);
  const back = (extra) => ctx.redirect('/settings?' + extra
    + (bizq ? '&bizq=' + encodeURIComponent(bizq) : '') + '#g-biz');
  const exists = Number.isInteger(uidNum) && uidNum > 0
    && ctx.db.prepare('SELECT id FROM users WHERE id = ?').get(uidNum);
  if (!exists) return back('bizerr=1');
  const ok = await bizStopUser(ctx.cfg, String(uidNum), stopped);
  if (!ok) return back('bizerr=1');
  audit(ctx.db, s.email, stopped ? 'biz_stop' : 'biz_resume', String(uidNum));
  return back('saved=1');
}
function settingsPage(ctx, sess, saved = false, hkErr = '', botErr = '') {
  const t = T(ctx);
  const view = Object.fromEntries(settingsView(ctx.db).map(v => [v.key, v]));
  const groups = SETTING_GROUPS.map((gid) => {
    const gtitle = t.settings.groups[gid];
    const fields = SETTING_DEFS.filter(d => d.group === gid && !d.pool).map(d => {
      const v = view[d.key];
      const label = esc(t.settings.labels[d.labelKey] || d.labelKey);
      const help = (t.settings.help || {})[settingsHelpKey(d)] || '';
      const helpHtml = help ? `<p class="hq-help">${esc(help)}</p>` : '';
      const errKind = settingsErrKind(d);
      const errTxt = errKind ? (t.settings[`err${errKind[0].toUpperCase()}${errKind.slice(1)}`] || '') : '';
      const errHtml = errTxt ? `<p class="hq-err">${esc(errTxt)}</p>` : '';
      if (d.secret) return `<div class="field hq-fl secr" data-err-kind="${errKind}" data-search="${label} ${d.key}"><div class="hq-fl-wrap"><input type="password" name="${d.key}" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(v.configured ? `${v.masked} · ${t.settings.keepBlank}` : t.settings.notSet)}"><label class="hq-fl-lb">${label}</label></div>
        ${helpHtml}${errHtml}
        ${v.configured ? `<label class="tiny" style="display:block;margin-top:4px"><input type="checkbox" name="clear_${d.key}" value="1" style="width:auto"> ${t.settings.clearSecret}</label>` : ''}</div>`;
      // Non-secret: when the DB has no row, show the currently effective config/env value as a fallback so operations can see the status quo
      let shown = v.masked;
      if (!shown) {
        const cur = ctx.cfg[d.key];
        shown = Array.isArray(cur) ? cur.join(', ') : (cur != null ? String(cur) : '');
      }
      // Switch-type fields (F6 set 1, T-72): real switch shape; when unchecked the form does not carry the key,
      // and the POST handler defaults missing toggle fields to '0' (see the /settings route).
      if (d.toggle) {
        const on = shown === '1' || shown === 'true';
        return `<div class="field hq-fl" data-err-kind="" data-search="${label} ${d.key}"><div style="display:flex;align-items:center;gap:12px"><label class="bw-switch"><input type="checkbox" name="${d.key}" value="1"${on ? ' checked' : ''}><span class="tr"><span class="kn"></span></span></label><span style="font-weight:600">${label}</span></div>${helpHtml}</div>`;
      }
      if (d.multiline) return `<div class="field" data-search="${label} ${d.key}"><label>${label}</label><textarea name="${d.key}" rows="3" style="width:100%" placeholder="${esc((t.settings.placeholders || {})[d.key] || '')}">${esc(shown)}</textarea>${helpHtml}</div>`;
      // T-144 B5: numeric settings render as controls (wake slider /
      // stepper from ui.js), never as bare number inputs. The value rides
      // a hidden input with the same name, so the POST handler and the
      // blur validation keep working unchanged; a blank row shows the
      // code default (data-def) but still submits blank until touched.
      if (d.numeric && d.ctl === 'wake') {
        const [wMin, wMax] = d.numRange;
        const wShown = /^\d+$/.test(shown) ? shown : '';
        return `<div class="field hq-fl hq-num" data-err-kind="${errKind}" data-num-min="${wMin}" data-search="${label} ${d.key}"><div class="hq-num-lb">${label}</div><div class="bw-wake-row"><div class="bw-wake" data-bw-wake role="slider" tabindex="0" aria-label="${label}" data-min="${wMin}" data-max="${wMax}" data-step="${d.numStep}" data-def="${d.numDefault}" data-value="${wShown}" aria-valuemin="${wMin}" aria-valuemax="${wMax}" aria-valuenow="${wShown || d.numDefault}"><input type="hidden" name="${d.key}" value="${wShown}"></div><output class="bw-wake-out">${wShown || d.numDefault}</output></div>${helpHtml}${errHtml}</div>`;
      }
      if (d.numeric && d.ctl === 'stepper') {
        const sMin = d.numMin ?? 1;
        const sShown = /^\d+$/.test(shown) ? shown : '';
        return `<div class="field hq-fl hq-num" data-err-kind="${errKind}" data-num-min="${sMin}" data-search="${label} ${d.key}"><div class="hq-num-lb">${label}</div><span class="bw-stepper" data-bw-stepper data-min="${sMin}" data-def="${d.numDefault}" data-value="${sShown}"><input type="hidden" name="${d.key}" value="${sShown}"><button type="button" class="bw-step-m" aria-label="−">−</button><b class="bw-step-v">${sShown || d.numDefault}</b><button type="button" class="bw-step-p" aria-label="+">＋</button></span>${helpHtml}${errHtml}</div>`;
      }
      return `<div class="field hq-fl" data-err-kind="${errKind}" data-search="${label} ${d.key}"><div class="hq-fl-wrap"><input name="${d.key}" value="${esc(shown)}" placeholder=" " autocomplete="off"><label class="hq-fl-lb">${label}</label></div>${helpHtml}${errHtml}</div>`;
    }).join('');
    // -68 nav rework: every group is a collapsible card. The server
    // renders only the first group open; SETTINGS_NAV_JS then applies
    // the per-group localStorage preference. Collapsing is CSS-only
    // (display:none on the body) — hidden inputs still submit, so a
    // collapsed or search-filtered field can never lose its value.
    const open0 = gid === SETTING_GROUPS[0];
    return `<div class="card hq-gcard${open0 ? ' is-open' : ''}" id="g-${gid}" data-gid="${gid}" style="margin-top:16px"><h3 class="card-t" style="margin:0"><button type="button" class="hq-ghd" data-ghd="${gid}" aria-expanded="${open0}"><span>${esc(gtitle)}</span><span class="hq-chev" aria-hidden="true">›</span></button></h3><div class="hq-gbody">${fields}</div></div>`;
  }).join('');
  const navChips = SETTING_GROUPS.map((gid) => `<button type="button" class="hq-chip" data-goto="${gid}">${esc(t.settings.groups[gid])}</button>`).join('')
    + `<button type="button" class="hq-chip" data-goto-el="g-hostedkeys">${esc(t.settings.hostedKeys.title)}</button>`;
  const setToolbar = `<div class="hq-setools"><div class="hq-chips">${navChips}</div><input type="search" id="hqSetSearch" class="hq-setsearch" placeholder="${esc(t.settings.searchPh)}" aria-label="${esc(t.settings.searchPh)}" enterkeyhint="search" autocapitalize="off" spellcheck="false" autocomplete="off"><button class="btn primary" type="submit">${t.settings.saveAll}</button></div><p class="hq-setnone" id="hqSetNone" hidden>${esc(t.settings.searchNone)}</p>`;
  const botErrHtml = botErr ? `<div class="alert err">${TG_BOT_DEFS.filter((b) => botErr.split(',').includes(b.key)).map((b) => `${esc(t.bots[b.nameKey])}：${botCheckLine(ctx, b)}`).join('<br>')}</div>` : '';
  const inner = `${saved ? `<div class="alert ok">${t.settings.saved}</div>` : ''}${botErrHtml}
    <form method="post" action="/settings" id="hqSettingsForm" class="hq-set-form">${setToolbar}${groups}
    <div class="hq-savebar"><button class="btn primary" type="submit">${t.settings.saveAll}</button><span class="mut small">${esc(t.settings.footNote)}</span></div></form>
    ${SETTINGS_VALIDATE_JS}
    ${SETTINGS_NAV_JS}
    ${hostedKeysCard(ctx, hkErr)}
    ${botConfigCard(ctx)}
    ${bizCard(ctx)}
    ${HOSTED_KEYS_JS}`;
  return hqShell(ctx, sess, '/settings', t.shell.titles.settings, inner);
}

// —— Product management (scope B): dual-source list + local product creation + retail price changes / listing-delisting / deletion ——
const catName = (ctx, k) => pick('shop', ctx.lang).cats?.[k] || k;
function hqShopPage(ctx, sess, notice = '', noticeErr149 = false) {
  const t = T(ctx);
  const ti = t.products.i18n;
  const products = listProducts(ctx.db);
  const upOn = upstreamConfigured(ctx.db, ctx.cfg);
  const provsOn = configuredProviders(ctx.db, ctx.cfg);
  const rowsHtml = products.map(p => {
    const spec = parseFieldSpec(p.required_fields);
    const i18nState = productI18nState(ctx.db, p);
    const i18nOk = I18N_PRIMARY_LANGS.filter(l => i18nState[l] === 'ok').length;
    const i18nStale = I18N_PRIMARY_LANGS.some(l => i18nState[l] === 'stale');
    const catForm = `<details><summary class="linkbtn">${ti.edit}</summary><form method="post" action="/shop/products/${p.id}/category" style="margin-top:6px">
      <label class="tiny" style="display:block"><input type="radio" name="category" value="" ${!p.category ? 'checked' : ''}> —</label>
      ${SHOP_CATEGORIES.map(k => `<label class="tiny" style="display:block"><input type="radio" name="category" value="${k}" ${p.category === k ? 'checked' : ''}> ${esc(catName(ctx, k))}</label>`).join('')}
      <button class="linkbtn" type="submit">${ti.save}</button></form></details>`;
    const srcs = productSources(ctx.db, p);
    const srcHtml = srcs.length ? `<details><summary class="linkbtn">${srcs.map(x => esc(providerName(x.provider) || x.provider)).join(' + ')}</summary>
      ${srcs.map(x => `<div class="tiny" style="margin-top:4px;white-space:nowrap">${esc(providerName(x.provider) || x.provider)} · #${esc(x.upstreamId)} · ${x.role === 'primary' ? t.products.primary : t.products.secondary}
        ${x.role !== 'primary' ? `<form class="inline-form" method="post" action="/shop/products/${p.id}/sources/${x.provider}/promote"><button class="linkbtn" type="submit">${t.products.promote}</button></form>` : ''}
        <form class="inline-form" method="post" action="/shop/products/${p.id}/sources/${x.provider}/remove" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.products.unlink)}" data-confirm-ok="${esc(t.products.unlink)}"><button class="linkbtn danger" type="submit">${t.products.unlink}</button></form></div>`).join('')}
      </details>` : '—';
    return `<tr><td>${p.id}</td><td>${p.fulfillment === 'buff' ? t.products.srcBuff : (p.source === 'api' ? 'API' : t.products.srcLocal)}${p.upstream_id ? ` · #${esc(p.upstream_id)}` : ''}</td>
    <td>${srcHtml}</td>
    <td>${esc(p.name)}${p.upstream_name ? `<br><span class="tiny">${esc(p.upstream_name)}</span>` : ''}</td>
    <td>${p.category ? esc(catName(ctx, p.category)) : '—'}${catForm}</td>
    <td>${p.cost_price != null ? esc(fmtPrice(p.cost_price, p.cost_currency || p.currency)) : '—'}</td>
    <td><form class="inline-form" method="post" action="/shop/products/${p.id}/price"><input autocomplete="off" name="price" type="number" inputmode="decimal" step="any" min="0" required value="${p.price}" style="width:100px"> <button class="linkbtn" type="submit">${t.products.setPrice}</button></form></td>
    <td>${esc(p.currency)}</td><td>${p.status === 'on' ? t.products.on : t.products.off}</td>
    <td>${p.stock_cache == null ? '—' : `${p.stock_cache}${p.stock_synced_at ? `<br><span class="tiny">${fmt(p.stock_synced_at)}</span>` : ''}`}${p.upstream_missing_at ? `<br><span class="pill warn">${t.products.upstreamGone}</span>` : ''}</td>
    <td><a href="/shop/i18n">${i18nOk}/${I18N_PRIMARY_LANGS.length}</a>${i18nStale ? ` <span class="pill warn">${ti.stale}</span>` : ''}</td>
    <td>${spec.length}</td>
    <td style="white-space:nowrap"><form class="inline-form" method="post" action="/shop/products/${p.id}/toggle"><input type="hidden" name="next" value="${p.status === 'on' ? 'off' : 'on'}"><button class="linkbtn" type="submit">${p.status === 'on' ? t.products.off : t.products.toggleOn}</button></form>
    <form class="inline-form" method="post" action="/shop/products/${p.id}/delete" data-bw-confirm data-confirm-danger="1" data-confirm-hold="1" data-confirm-title="${esc(t.products.del)}：${esc(p.name)}" data-confirm-ok="${esc(t.products.del)}"><button class="linkbtn danger" type="submit">${t.products.del}</button></form></td></tr>`;
  }).join('');
  const fieldRows = [0, 1, 2, 3].map(i => `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">
    <label class="tiny" style="flex:1;min-width:110px">${t.products.fieldNameCap}<input name="f_name_${i}" placeholder="name (a-z0-9_)" pattern="[A-Za-z][A-Za-z0-9_]{0,31}" autocapitalize="off" spellcheck="false" autocomplete="off" style="width:100%;margin-top:3px"></label>
    <label class="tiny" style="flex:1;min-width:110px">${t.products.fieldLabelPh}<input autocomplete="off" name="f_label_${i}" maxlength="40" placeholder="${t.products.fieldLabelPh}" style="width:100%;margin-top:3px"></label>
    <span class="tiny" style="width:205px">${t.products.fieldTypeCap}<span style="display:block;margin-top:3px">${FIELD_TYPES.map(k => `<label class="tiny" style="margin-right:8px"><input type="radio" style="width:auto;display:inline-block;vertical-align:middle" name="f_type_${i}" value="${k}" ${k === 'text' ? 'checked' : ''}> ${k}</label>`).join('')}</span></span>
    <label class="tiny" style="align-self:center"><input type="checkbox" name="f_req_${i}" value="1"> ${t.products.fieldReq}</label></div>`).join('');
  const inner = `
    ${notice ? `<div class="alert ${noticeErr149 ? 'err' : 'ok'}">${esc(notice)}</div>` : ''}
    ${rv(`<div class="card"><h3 class="card-t">${t.products.apiT}</h3>
      ${provsOn.length ? `<p class="mut small">${t.products.apiOn}</p><p><a class="btn" href="/shop/upstream">${t.products.openUpstream} →</a></p>
      <form method="post" action="/shop/products/reprice" style="margin-top:4px"><button class="linkbtn" type="submit">${t.products.reprice}</button></form>`
      : `<p class="mut small">${t.products.apiOff}</p>`}</div>`, 0)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.products.allT}</h3>
      <p><a class="btn" href="/shop/i18n">${t.products.i18n.title} →</a></p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${t.products.thSource}</th><th>${t.products.thProvider}</th><th>${t.products.thName}</th><th>${t.products.thCategory}</th><th>${t.products.thCost}</th><th>${t.products.thRetail}</th><th>${t.products.thCur}</th><th>${t.products.thStatus}</th><th>${t.products.thStock}</th><th>${t.products.thI18n}</th><th>${t.products.thFields}</th><th></th></tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="13">${t.products.noProducts}</td></tr>`}</tbody></table></div></div>`, 1)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.products.newLocalT}</h3>
      <form method="post" action="/shop/products">
        <div class="field"><label>${t.products.fName}</label><input name="name" required maxlength="120" autocomplete="off"></div>
        <div class="field"><label>${t.products.fDesc}</label><input autocomplete="off" name="description" maxlength="300"></div>
        <div class="field"><label>${t.products.thCategory}</label><div>${['', ...SHOP_CATEGORIES].map(k => `<label class="tiny" style="margin-right:10px"><input type="radio" name="category" value="${k}" ${k === '' ? 'checked' : ''}> ${k ? esc(catName(ctx, k)) : '—'}</label>`).join('')}</div></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="flex:1;min-width:140px"><label>${t.products.fPrice}</label><input autocomplete="off" name="price" type="number" inputmode="decimal" step="any" min="0" required></div>
          <div class="field" style="width:160px"><label>${t.products.fCur}</label><div>${['USDT', 'USD'].map(k => `<label class="tiny" style="margin-right:10px;display:inline-block"><input type="radio" style="width:auto;display:inline-block;vertical-align:middle" name="currency" value="${k}" ${k === 'USDT' ? 'checked' : ''}> ${k}</label>`).join('')}</div></div>
        </div>
        <p class="tiny" style="margin:10px 0 0">${t.products.fieldSpecNote}</p>${fieldRows}
        <div class="btnrow" style="margin-top:16px"><button class="btn primary" type="submit">${t.products.createOff}</button></div>
      </form></div>`, 2)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.products.newBuffT}</h3>
      <p class="mut small">${t.products.newBuffP}</p>
      ${upOn ? '' : `<p class="tiny">${t.products.buffWarn}</p>`}
      <form method="post" action="/shop/products/buff">
        <div class="field"><label>${t.products.fName}</label><input name="name" required maxlength="120" autocomplete="off"></div>
        <div class="field"><label>${t.products.fDesc}</label><input autocomplete="off" name="description" maxlength="300"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="flex:1;min-width:140px"><label>${t.products.unitPrice}</label><input autocomplete="off" name="price" type="number" inputmode="decimal" step="any" min="0" required></div>
          <div class="field" style="width:160px"><label>${t.products.fCur}</label><div>${['USDT', 'USD'].map(k => `<label class="tiny" style="margin-right:10px;display:inline-block"><input type="radio" style="width:auto;display:inline-block;vertical-align:middle" name="currency" value="${k}" ${k === 'USDT' ? 'checked' : ''}> ${k}</label>`).join('')}</div></div>
        </div>
        <div class="btnrow" style="margin-top:16px"><button class="btn primary" type="submit">${t.products.createOff}</button></div>
      </form></div>`, 3)}`;
  return hqShell(ctx, sess, '/shop', t.shell.titles.shop, inner);
}

// —— Product copy translation matrix (T-117 design section 6.4): rows = products, columns = the four primary languages;
// a cell shows complete / missing / stale and links to the per-(product, lang) editor for the four copy fields. ——
function hqShopI18nPage(ctx, sess, notice149 = '') {
  const t = T(ctx);
  const ti = t.products.i18n;
  const products = listProducts(ctx.db);
  const rowsHtml = products.map(p => {
    const st = productI18nState(ctx.db, p);
    const cells = I18N_PRIMARY_LANGS.map(l => {
      const label = st[l] === 'ok' ? ti.complete : st[l] === 'stale' ? ti.stale : ti.missing;
      return `<td><a href="/shop/i18n/edit?product=${p.id}&lang=${l}"><span class="pill ${st[l] === 'ok' ? '' : 'warn'}">${esc(label)}</span></a></td>`;
    }).join('');
    return `<tr><td>${p.id}</td><td>${esc(p.name)}${p.upstream_name ? `<br><span class="tiny">${esc(p.upstream_name)}</span>` : ''}</td>${cells}</tr>`;
  }).join('');
  const inner = `${notice149 ? `<div class="alert err">${esc(notice149)}</div>` : ''}${rv(`<p class="mut small">${ti.intro}</p>`, 0)}
    ${rv(`<div class="card" style="margin-top:16px"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${t.products.thName}</th>${I18N_PRIMARY_LANGS.map(l => `<th>${l}</th>`).join('')}</tr></thead>
    <tbody>${rowsHtml || `<tr><td colspan="6">${t.products.noProducts}</td></tr>`}</tbody></table></div></div>`, 1)}
    <p style="margin-top:12px"><a href="/shop">${ti.back}</a></p>`;
  return hqShell(ctx, sess, '/shop', ti.title, inner);
}

function hqShopI18nEditPage(ctx, sess) {
  const t = T(ctx);
  const ti = t.products.i18n;
  const sc = pick('shop', ctx.lang);
  const p = getProduct(ctx.db, Number(ctx.query.product));
  if (!p) return null;
  const lang = LANGS.includes(ctx.query.lang) ? ctx.query.lang : 'en';
  const row = getProductI18n(ctx.db, p.id).find(r => r.lang === lang) || {};
  const inner = `<div class="card"><h3 class="card-t">${esc(p.name)} · ${lang}</h3>
    ${p.upstream_name ? `<p class="tiny">${esc(p.upstream_provider || '')} · ${esc(p.upstream_name)}</p>` : ''}
    <form method="post" action="/shop/i18n/edit" data-bw-enter="next">
      <input type="hidden" name="product" value="${p.id}"><input type="hidden" name="lang" value="${lang}">
      <div class="field"><label>${t.products.fName}</label><input name="name" maxlength="200" autocomplete="off" value="${esc(row.name || '')}"></div>
      <div class="field"><label>${t.products.fDesc}</label><textarea name="description" rows="3" style="width:100%" maxlength="2000">${esc(row.description || '')}</textarea></div>
      <div class="field"><label>${sc.howToUseT}</label><textarea name="how_to_use" rows="4" style="width:100%" maxlength="4000">${esc(row.how_to_use || '')}</textarea></div>
      <div class="field"><label>${sc.saleNoteT}</label><textarea name="after_sale_note" rows="3" style="width:100%" maxlength="2000">${esc(row.after_sale_note || '')}</textarea></div>
      <div class="btnrow" style="margin-top:14px"><button class="btn primary" type="submit">${ti.save}</button><a class="btn" href="/shop/i18n">${ti.back}</a></div>
    </form></div>`;
  return hqShell(ctx, sess, '/shop', `${ti.title} · ${lang}`, inner);
}

// Multi-upstream import page (multi-upstream batch, T-117 design section 6.1): one section per provider in the
// registry; a provider section exists exactly while its HQ key slot is filled. The bound lookup spans the source
// map and the products mirror, so a dual-source product reads as imported in both providers' sections.
async function hqUpstreamPage(ctx, sess, notice149 = '', noticeErr149 = false) {
  const t = T(ctx);
  const tu = t.upstream;
  const bound = new Map();
  for (const p of listProducts(ctx.db)) {
    for (const s of productSources(ctx.db, p)) bound.set(`${s.provider}:${s.upstreamId}`, { product: p, role: s.role });
  }
  const apiProducts149 = listProducts(ctx.db).filter(p => p.source === 'api');
  const sections = [];
  for (const pid of SHOP_PROVIDER_IDS) {
    const name = providerName(pid);
    if (!providerConfigured(ctx.db, ctx.cfg, pid)) {
      sections.push(`<div class="card" style="margin-top:16px"><h3 class="card-t">${esc(name)}</h3><p class="mut">${tu.notConf}</p><p><a href="/settings#g-shop">→ ${tu.goConf}</a></p></div>`);
      continue;
    }
    const bal = await fetchProviderBalanceRows(ctx.db, ctx.cfg, pid, ctx.fetch, { store: tu.balStore, balance: tu.balBalance, totalSpent: tu.balSpent, balanceVnd: tu.balBalanceVnd });
    const balHtml = bal.ok
      ? `<p class="small" style="margin:0 0 10px">${bal.rows.map(r => `${esc(r.label)}：${esc(r.value)}`).join(' · ')}</p>`
      : `<p class="tiny" style="margin:0 0 10px">${esc(bal.error || '')}</p>`;
    const r = await fetchProviderCatalog(ctx.db, ctx.cfg, pid, ctx.fetch);
    if (!r.ok) {
      sections.push(`<div class="card" style="margin-top:16px"><h3 class="card-t">${esc(name)}</h3>${balHtml}<div class="alert err">${tu.fetchFail}：${esc(r.error)}</div></div>`);
      continue;
    }
    const rowsHtml = r.products.map(p => {
      const has = bound.get(`${pid}:${p.id}`);
      if (has) return `<tr><td class="mono">${esc(p.id)}</td><td>${esc(p.name)}</td><td>${esc(fmtPrice(p.price, p.currency))}</td><td>${p.stock == null ? '—' : p.stock}</td>
        <td><a href="/shop">${tu.imported} #${has.product.id}</a>${has.role !== 'primary' ? ` <span class="pill">${tu.asSecondary}</span>` : ''}</td></tr>`;
      const rowCostUsdt = costToUsdt(p.price, p.currency, r.usdtVnd);
      // Suggested import price = the ONE pull rule (cost x 1.075, shop.js pullPriceFor) for every
      // provider (multi-upstream batch, 2026-11-23): the Bunny-only tiered formula that used to be
      // suggested here priced the same goods differently depending on the door they entered by.
      const suggested = rowCostUsdt != null ? pullPriceFor(rowCostUsdt) : null;
      const priceVal = suggested != null ? suggested : (p.price ?? '');
      const cat = suggestCategory(p.name); // both upstreams (store S1: TunVN imports no longer prefill empty category)
      return `<tr><td class="mono">${esc(p.id)}</td><td>${esc(p.name)}</td><td>${esc(fmtPrice(p.price, p.currency))}</td><td>${p.stock == null ? '—' : p.stock}</td>
      <td><form method="post" action="/shop/upstream/import">
        <input type="hidden" name="provider" value="${pid}">
        <input type="hidden" name="upstream_id" value="${esc(p.id)}">
        <input type="hidden" name="upstream_name" value="${esc(p.name)}">
        <input type="hidden" name="cost_price" value="${p.price ?? ''}"><input type="hidden" name="cost_currency" value="${esc(p.currency)}">
        ${rowCostUsdt != null ? `<input type="hidden" name="cost_usdt" value="${rowCostUsdt}">` : ''}
        <input type="hidden" name="description" value="${esc(p.description || '')}">
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
          <input name="name" autocomplete="off" value="${esc(p.name)}" style="min-width:170px" title="${tu.nameTitle}">
          <input autocomplete="off" name="price" type="number" inputmode="decimal" step="any" min="0" value="${priceVal}" style="width:100px" title="${tu.retailTitle}">
          <select name="attach_to" style="width:190px;max-width:100%" title="${esc(tu.attachTitle)}"><option value="">${esc(tu.attachPh)}</option>${apiProducts149.map(ap => `<option value="${ap.id}">#${ap.id} ${esc(ap.name)}</option>`).join('')}</select>
          <label class="tiny"><input type="checkbox" name="make_primary" value="1"> ${tu.makePrimary}</label>
          <button class="linkbtn" type="submit">${tu.import}</button>
        </div>
        <div style="margin-top:4px">${['', ...SHOP_CATEGORIES].map(k => `<label class="tiny" style="margin-right:8px"><input type="radio" name="category" value="${k}" ${k === cat ? 'checked' : ''}> ${k ? esc(catName(ctx, k)) : '—'}</label>`).join('')}</div>
      </form></td></tr>`;
    }).join('');
    sections.push(`<div class="card" style="margin-top:16px"><h3 class="card-t">${esc(name)} · ${tu.catalogT}（${r.products.length}）</h3>${balHtml}
      <p class="tiny" style="margin:0 0 8px">${esc(tu.legend || '')}</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>product_id</th><th>${tu.thName}</th><th>${tu.thCost}</th><th>${tu.thStock}</th><th>${tu.thImport}</th></tr></thead><tbody>${rowsHtml || `<tr><td colspan="5">${tu.empty}</td></tr>`}</tbody></table></div>
      <p class="tiny">${tu.footNote}</p></div>`);
  }
  return hqShell(ctx, sess, '/shop', t.shell.titles.upstream,
    `${notice149 ? `<div class="alert ${noticeErr149 ? 'err' : 'ok'}">${esc(notice149)}</div>` : ''}${sections.join('')}`);
}

// —— Orders (scope C's HQ surface): list + detail + state-machine actions ——
function orderRowHtml(ctx, o) {
  const st = (STATUS_LABEL[ctx.lang] || STATUS_LABEL.zh)[o.status] || o.status;
  return `<tr><td><a class="mono" href="/orders/${o.id}">${esc(o.order_no)}</a></td><td>${esc(o.product_name)}</td><td>×${o.quantity}</td><td>${esc(fmtPrice(o.amount, o.currency))}</td><td><span class="pill ${o.status === 'fulfill_error' ? 'warn' : ''}">${esc(st)}</span></td><td>${fmt(o.created_at)}</td></tr>`;
}
function ordersPage(ctx, sess) {
  const t = T(ctx);
  const status = ORDER_STATUSES.includes(ctx.query.status) ? ctx.query.status : '';
  const rows = status
    ? ctx.db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id DESC LIMIT 100').all(status)
    : ctx.db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 100').all();
  const chips = [['', t.orders.all], ...ORDER_STATUSES.map(s => [s, (STATUS_LABEL[ctx.lang] || STATUS_LABEL.zh)[s]])]
    .map(([s, label]) => `<a class="pill ${status === s ? 'warn' : ''}" style="text-decoration:none" href="/orders${s ? `?status=${s}` : ''}">${esc(label)}</a>`).join(' ');
  const inner = `${rv(`<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">${chips}</div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t.orders.thOrder}</th><th>${t.orders.thProduct}</th><th>${t.orders.thQty}</th><th>${t.orders.thAmount}</th><th>${t.orders.thStatus}</th><th>${t.orders.thCreated}</th></tr></thead>
    <tbody>${rows.map(o => orderRowHtml(ctx, o)).join('') || `<tr><td colspan="6">${t.orders.noOrders}</td></tr>`}</tbody></table></div></div>`, 0)}`;
  return hqShell(ctx, sess, '/orders', t.shell.titles.orders, inner);
}
// Plugin market directory (plugin market batch 1): the operator-side catalogue
// for plugin.botswork.me/market. Rows are (id, version); only published rows
// are public. The three listing gates live here as workflow: signature is
// verified for real at framework install time (this page records the signer),
// review_status is the visibility gate, and the permissions JSON must carry
// all three groups (network/secrets/tools) before a row can be created.
const PLUGIN_REVIEW_STATUSES = ['draft', 'pending', 'published', 'rejected'];
const PLUGIN_MARKET_CATEGORIES = ['tools', 'data', 'content']; /* loop119: MARKET_CATEGORY_ORDER in pages-plugin.js */
function hqPluginsPage(ctx, sess, notice = '', noticeErr149 = false) {
  const t = T(ctx);
  const tp = t.plugins;
  const rows = ctx.db.prepare('SELECT * FROM market_plugins ORDER BY id, created_at').all()
    /* loop119: same cmpSemver as the market latest-picker (semver.js
       is the single source); locale numeric put 11-digit versions on
       top that the market reads as 0.0.0. */
    .sort((a, b) => (a.id === b.id
      ? (cmpSemver(b.version, a.version) || (b.created_at - a.created_at)
        || String(b.version).localeCompare(String(a.version)))
      : 0));
  const stName = (s) => ({ draft: tp.stDraft, pending: tp.stPending, published: tp.stPublished, rejected: tp.stRejected }[s] || s);
  const rowsHtml = rows.map((r) => `<tr><td>${esc(r.id)}</td><td>${esc(r.version)}</td><td>${esc(r.name)}</td><td>${esc(r.publisher)}</td><td>${esc(r.runtime_tier)}</td>
    <td>${esc(stName(r.review_status))}</td>
    <td style="white-space:nowrap">${PLUGIN_REVIEW_STATUSES.filter((s) => s !== r.review_status).map((s) => `<form class="inline-form" method="post" action="/plugins/${encodeURIComponent(r.id)}/${encodeURIComponent(r.version)}/status"><input type="hidden" name="status" value="${s}"><button class="linkbtn" type="submit">${esc(stName(s))}</button></form>`).join(' ')}
    <form class="inline-form" method="post" action="/plugins/${encodeURIComponent(r.id)}/${encodeURIComponent(r.version)}/delete" data-bw-confirm data-confirm-danger="1" data-confirm-hold="1" data-confirm-title="${esc(tp.del)}：${esc(r.id)} ${esc(r.version)}" data-confirm-ok="${esc(tp.del)}"><button class="linkbtn danger" type="submit">${esc(tp.del)}</button></form></td></tr>`).join('');
  const inner = `
    ${notice ? `<div class="alert ${noticeErr149 ? 'err' : 'ok'}">${esc(notice)}</div>` : ''}
    <div class="card"><h3 class="card-t">${esc(tp.title)}</h3>
      <p class="mut small">${esc(tp.intro)}</p>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(tp.thId)}</th><th>${esc(tp.thVersion)}</th><th>${esc(tp.thName)}</th><th>${esc(tp.thPublisher)}</th><th>${esc(tp.thTier)}</th><th>${esc(tp.thStatus)}</th><th></th></tr></thead>
      <tbody>${rowsHtml || `<tr><td colspan="7">${esc(tp.empty)}</td></tr>`}</tbody></table></div></div>
    <div class="card" style="margin-top:16px"><h3 class="card-t">${esc(tp.newT)}</h3>
      <form method="post" action="/plugins" data-bw-enter="next">
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="flex:2;min-width:min(200px,100%)"><label>${esc(tp.fId)}</label><input name="id" required maxlength="128" pattern="[A-Za-z0-9][A-Za-z0-9._-]{0,127}" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="com.example.my-plugin"></div>
          <div class="field" style="flex:1;min-width:110px"><label>${esc(tp.fVersion)}</label><input name="version" required maxlength="32" pattern="[0-9]{1,10}\.[0-9]{1,10}\.[0-9]{1,10}" inputmode="decimal" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="1.0.0"></div>
          <div class="field" style="flex:1;min-width:90px"><label>${esc(tp.fManifestVersion)}</label><input autocomplete="off" name="manifest_version" type="number" inputmode="numeric" value="1" min="1" max="1000"></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="flex:2;min-width:min(180px,100%)"><label>${esc(tp.fName)}</label><input name="name" required maxlength="120" autocomplete="off"></div>
          <div class="field" style="flex:1;min-width:140px"><label>${esc(tp.fPublisher)}</label><input name="publisher" maxlength="120" autocomplete="off"></div>
          <div class="field" style="flex:1;min-width:140px"><label>${esc(tp.fHostRange)}</label><input name="host_range" value=">=1.0.0 <2.0.0" maxlength="100" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
        </div>
        <div class="field"><label>${esc(tp.fDesc)}</label><input autocomplete="off" name="description" maxlength="1000"></div>
        <div class="field"><label>${esc(tp.fModelDesc)}</label><input autocomplete="off" name="model_description" maxlength="2000"></div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="width:130px"><label>${esc(tp.fTier)}</label><div>${['L0', 'L1'].map(k => `<label class="tiny" style="margin-right:10px;display:inline-block"><input type="radio" style="width:auto;display:inline-block;vertical-align:middle" name="runtime_tier" value="${k}" ${k === 'L1' ? 'checked' : ''}> ${k}</label>`).join('')}</div></div>
          <div class="field" style="flex:1;min-width:120px"><label>${esc(tp.fLicense)}</label><input autocomplete="off" name="license" maxlength="64"></div>
          <div class="field" style="flex:1;min-width:140px"><label>${esc(tp.fSigner)}</label><input autocomplete="off" name="signer" maxlength="120"></div>
          <div class="field" style="flex:2;min-width:min(200px,100%)"><label>${esc(tp.fSource)}</label><input name="source_url" maxlength="500" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <div class="field" style="width:160px"><label>${esc(tp.fPrice)}</label><input autocomplete="off" name="price_cents" type="number" inputmode="numeric" value="0" min="0"></div>
          <div class="field" style="flex:1;min-width:200px"><label>${esc(tp.fCategory)}</label><div>${['', ...PLUGIN_MARKET_CATEGORIES].map(k => `<label class="tiny" style="margin-right:10px;display:inline-block"><input type="radio" style="width:auto;display:inline-block;vertical-align:middle" name="category" value="${k}" ${k === '' ? 'checked' : ''}> ${k ? esc((pick('plugin', ctx.lang).market?.categories || {})[k] || k) : '—'}</label>`).join('')}</div></div>
        </div>
        <p class="tiny" style="margin:4px 0 0">${esc(tp.priceNote)}</p>
        <div class="field"><label>${esc(tp.fPerms)}</label><textarea name="permissions" rows="3" style="width:100%">{"network":[],"secrets":[],"tools":[]}</textarea></div>
        <div class="field"><label>${esc(tp.fContrib)}</label><textarea name="contributions" rows="2" style="width:100%">{}</textarea></div>
        <div class="field"><label>${esc(tp.fStatus)}</label><div>${PLUGIN_REVIEW_STATUSES.map((s) => `<label class="tiny" style="margin-right:10px"><input type="radio" name="review_status" value="${s}" ${s === 'draft' ? 'checked' : ''}> ${esc(stName(s))}</label>`).join('')}</div></div>
        <p class="tiny" style="margin:10px 0 0">${esc(tp.permNote)}</p>
        <div class="btnrow" style="margin-top:16px"><button class="btn primary" type="submit">${esc(tp.create)}</button></div>
      </form></div>
    ${(() => {
      // Batch 2: developer submission review queue + entitlements admin.
      // pending_review first (the working queue), then everything else by recency.
      const subs = ctx.db.prepare('SELECT * FROM plugin_submissions ORDER BY (status = \'pending_review\') DESC, id DESC LIMIT 100').all();
      const usersById = {};
      for (const sub of subs) {
        if (!usersById[sub.user_id]) {
          const u = ctx.db.prepare('SELECT email FROM users WHERE id = ?').get(sub.user_id);
          usersById[sub.user_id] = { email: u?.email || '' };
        }
      }
      const ents = ctx.db.prepare('SELECT * FROM plugin_entitlements ORDER BY id DESC LIMIT 50').all();
      return `<div style="margin-top:16px">${queueSectionHtml(subs, usersById, esc, { ...tp, catLabels119: pick('plugin', ctx.lang).market?.categories || {} })}</div>
    <div style="margin-top:16px">${entitlementsSectionHtml(ents, esc, tp)}</div>`;
    })()}`;
  return hqShell(ctx, sess, '/plugins', t.shell.titles.plugins, inner);
}
// Subscription orders (2026-11-20): chain-payment claims land here for a human confirm —
// the operator matches (receiving address, exact unique amount, tx hash) against the chain
// record, then confirms; confirming runs the single entitlement path in sub-orders.js.
// Stars orders confirm themselves via mark-paid and appear here as history only.
function subOrdersPage(ctx, sess) {
  const t = T(ctx);
  const so = t.subOrders;
  const status = ['pending', 'claimed', 'confirmed', 'cancelled', 'expired', 'refund'].includes(ctx.query.status) ? ctx.query.status : '';
  const rows = status === 'refund'
    ? ctx.db.prepare("SELECT * FROM sub_orders WHERE refund_state IN ('rollback_pending','rolling_back') ORDER BY id DESC LIMIT 100").all()
    : status
      ? ctx.db.prepare('SELECT * FROM sub_orders WHERE status = ? ORDER BY id DESC LIMIT 100').all(status)
      : ctx.db.prepare('SELECT * FROM sub_orders ORDER BY id DESC LIMIT 100').all();
  const chips = [['', so.all], ['pending', 'pending'], ['claimed', 'claimed'], ['confirmed', 'confirmed'], ['cancelled', 'cancelled'], ['refund', 'refund · rollback pending']]
    .map(([s, label]) => `<a class="pill ${status === s ? 'warn' : ''}" style="text-decoration:none" href="/sub-orders${s ? `?status=${s}` : ''}">${esc(label)}</a>`).join(' ');
  const fmt = (ts) => bwTs(ts); /* loopnight88: was raw UTC, now local via app.js */
  const rowHtml = (o) => `<tr><td class="mono">${esc(o.order_no)}</td><td>${esc(o.subject)}</td><td>${esc(o.kind)}${o.tier ? ` · ${esc(o.tier)}` : ''}</td>
    <td>${fmtUsd103(o.amount_usd)}${o.unique_amount_usd ? `<br><span class="tiny">${esc(so.unique)} ${fmtUsd103(o.unique_amount_usd)}</span>` : ''}${o.refund_amount_usd ? `<br><span class="tiny">refund ${fmtUsd103(o.refund_amount_usd)}${o.refund_source ? ` · ${esc(o.refund_source)}` : ''}</span>` : ''}</td>
    <td>${esc(o.channel)}${o.chain ? ` · ${esc(o.chain)}` : ''}${o.tx_hash ? `<br><span class="tiny mono">${esc(String(o.tx_hash).slice(0, 18))}…</span>` : ''}</td>
    <td><span class="pill ${o.status === 'claimed' ? 'warn' : ''}">${esc(o.status)}</span>${o.refund_state === 'rollback_pending' || o.refund_state === 'rolling_back' ? `<br><span class="pill warn">refund · rollback pending</span>` : ''}${o.refund_state === 'rolled_back' ? `<br><span class="pill">${esc(so.rolledBack)}</span>` : ''}</td><td>${fmt(o.created_at)}</td>
    <td>${o.status === 'claimed' ? `<form class="inline-form" method="post" action="/sub-orders/${esc(o.order_no)}/confirm"><button class="btn primary sm" type="submit">${esc(so.confirm)}</button></form> <form class="inline-form" method="post" action="/sub-orders/${esc(o.order_no)}/reject" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(so.reject)}" data-confirm-ok="${esc(so.reject)}"><button class="btn sm" type="submit">${esc(so.reject)}</button></form>` : ''}${o.refund_state === 'rollback_pending' || o.refund_state === 'rolling_back' ? `<form class="inline-form" method="post" action="/sub-orders/${esc(o.order_no)}/rollback" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(so.rollbackBtn)}" data-confirm-ok="${esc(so.rollbackBtn)}"><button class="btn sm" type="submit">${esc(so.rollbackBtn)}</button></form>` : ''}</td></tr>`;
  const inner = `${hqErr149(ctx)}${rv(`<p class="mut small" style="margin:0 0 12px">${esc(so.note)}</p><div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">${chips}</div>
    <div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(so.thOrder)}</th><th>${esc(so.thSubject)}</th><th>${esc(so.thKind)}</th><th>${esc(so.thAmount)}</th><th>${esc(so.thChannel)}</th><th>${esc(so.thStatus)}</th><th>${esc(so.thCreated)}</th><th></th></tr></thead>
    <tbody>${rows.map(rowHtml).join('') || `<tr><td colspan="8">${esc(so.empty)}</td></tr>`}</tbody></table></div></div>`, 0)}`;
  return hqShell(ctx, sess, '/sub-orders', t.shell.titles.subOrders, inner);
}
// Balance wallet (T-175 W1): the money book's HQ face — balances, ledger, manual
// adjust (actor + reason mandatory, the only sub-zero-capable movement), freeze /
// unfreeze, anomaly list and the read-only reconciliation readout. All movements
// run through src/wallet.js; this page never writes the wallet tables directly.
function walletPage(ctx, sess) {
  const t = T(ctx);
  const w = t.wallet;
  const fmt = (ts) => bwTs(ts); /* loopnight88 */
  const money = fmtCents103; /* loop103 grouped, unknown dash */
  const msg = { ok: w.msgOk, err: w.msgErr }[ctx.query.msg] || '';
  const rec = walletReconcile(ctx.db);
  const accounts = walletAccountsList(ctx.db);
  const flagged = accounts.filter((a) => a.flagged);
  // Points book (T-202): the separate own-service points ledger gets its
  // own section on this page — own accounts table, own reconcile, own
  // per-subject operations — never blended into the cash numbers above.
  const ptsRec = pointsReconcile(ctx.db);
  const ptsAccounts = pointsAccountsList(ctx.db);
  const ptsFlagged = ptsAccounts.filter((a) => a.flagged);
  const fmtPts = (n) => { const v = Number(n); return Number.isFinite(v) ? v.toLocaleString(htmlLang(ctx.lang), { maximumFractionDigits: 2 }) : '—'; }; /* loopnight99 + loop74: console language */
  const ptsAcctRow = (a) => `<tr><td><a href="/wallet?subject=${encodeURIComponent(a.subject)}">${esc(a.subject)}</a></td>
    <td>${fmtPts(a.balance_points)}</td><td><span class="pill ${a.status !== 'active' ? 'warn' : ''}">${esc(statusLabel(a.status))}</span>${a.flagged ? ` <span class="pill warn">${esc(w.flagged)}</span>` : ''}</td>
    <td>${fmt(a.updated_at)}</td></tr>`;
  const ptsLedgerRow = (r) => `<tr><td class="mono">#${r.id}</td><td>${esc(r.subject)}</td><td>${esc(r.kind)}</td>
    <td>${Number(r.amount_points) < 0 ? '-' : '+'}${fmtPts(Math.abs(Number(r.amount_points)))}</td><td>${fmtPts(r.balance_after_points)}</td>
    <td class="tiny">${esc(r.ref_type || '')}${r.ref_id ? ` · ${esc(r.ref_id)}` : ''}</td><td class="tiny">${esc(r.actor || '')}</td><td>${fmt(r.created_at)}</td></tr>`;
  const ptsOrders = ctx.db.prepare("SELECT * FROM sub_orders WHERE kind = 'points_pack' ORDER BY id DESC LIMIT 50").all();
  const ptsRecent = pointsRecentLedger(ctx.db, { limit: 50 });
  const statusLabel = (s) => ({ active: w.statusActive, no_spend: w.statusNoSpend, frozen: w.statusFrozen }[s] || s);
  const acctRow = (a) => `<tr><td><a href="/wallet?subject=${encodeURIComponent(a.subject)}">${esc(a.subject)}</a></td>
    <td>${money(a.balance_cents)}</td><td><span class="pill ${a.status !== 'active' ? 'warn' : ''}">${esc(statusLabel(a.status))}</span>${a.flagged ? ` <span class="pill warn">${esc(w.flagged)}</span>` : ''}</td>
    <td>${a.payg_autosettle ? esc(w.paygOn) : esc(w.paygOff)}</td><td>${fmt(a.updated_at)}</td></tr>`;
  const ledgerRow = (r) => `<tr><td class="mono">#${r.id}</td><td>${esc(r.subject)}</td><td>${esc(r.kind)}</td>
    <td>${money(r.amount_cents)}</td><td>${money(r.balance_after_cents)}</td>
    <td class="tiny">${esc(r.ref_type || '')}${r.ref_id ? ` · ${esc(r.ref_id)}` : ''}</td><td class="tiny">${esc(r.actor || '')}</td><td>${fmt(r.created_at)}</td></tr>`;
  const ledgerHead = `<thead><tr><th>${esc(w.thId)}</th><th>${esc(w.thSubject)}</th><th>${esc(w.thKind)}</th><th>${esc(w.thAmount)}</th><th>${esc(w.thBalance)}</th><th>${esc(w.thRef)}</th><th>${esc(w.thActor)}</th><th>${esc(w.thTime)}</th></tr></thead>`;
  let detail = '';
  let pointsDetail = '';
  const subject = String(ctx.query.subject || '').trim();
  if (subject) {
    const pst0 = pointsState(ctx.db, subject);
    if (pst0) {
      const prows = pointsLedgerList(ctx.db, subject, { limit: 100 });
      pointsDetail = `<div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.ptsDetailTitle)} · ${esc(pst0.subject)}</h3>
      <p class="small" style="margin:4px 0">${esc(w.ptsBalance)}: <b>${fmtPts(pst0.balancePoints)}</b> · ${esc(w.thStatus)}: ${esc(statusLabel(pst0.status))}${pst0.flagged ? ` · <span class="pill warn">${esc(w.flagged)}</span> ${esc(pst0.flagNote)}` : ''}</p>
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin:12px 0">
        <form method="post" action="/wallet/points-adjust" style="display:flex;gap:6px;align-items:end;flex-wrap:wrap">
          <input type="hidden" name="subject" value="${esc(pst0.subject)}">
          <input type="hidden" name="idem" value="${randomBytes(16).toString('hex')}">
          <label class="small">${esc(w.ptsAdjustAmount)}<br><input autocomplete="off" inputmode="decimal" autocapitalize="off" spellcheck="false" name="amount_points" size="8" placeholder="1000 / -500"></label>
          <label class="small">${esc(w.adjustNote)}<br><input autocomplete="off" name="note" size="24" maxlength="500"></label>
          <button class="btn primary sm" type="submit">${esc(w.adjustSubmit)}</button>
        </form>
        <form method="post" action="/wallet/points-status" style="display:flex;gap:6px;align-items:end;flex-wrap:wrap">
          <input type="hidden" name="subject" value="${esc(pst0.subject)}">
          <label class="small">${esc(w.freezeTitle)}<br>
            <label class="small"><input type="radio" name="status" value="active" ${pst0.status === 'active' ? 'checked' : ''}> ${esc(w.statusActive)}</label>
            <label class="small"><input type="radio" name="status" value="no_spend" ${pst0.status === 'no_spend' ? 'checked' : ''}> ${esc(w.statusNoSpend)}</label>
            <label class="small"><input type="radio" name="status" value="frozen" ${pst0.status === 'frozen' ? 'checked' : ''}> ${esc(w.statusFrozen)}</label>
          </label>
          <button class="btn sm" type="submit">${esc(w.freezeSubmit)}</button>
        </form>
        ${pst0.flagged ? `<form method="post" action="/wallet/points-clear-flag"><input type="hidden" name="subject" value="${esc(pst0.subject)}"><button class="btn sm" type="submit">${esc(w.clearFlag)}</button></form>` : ''}
      </div>
      <div class="tbl-wrap"><table class="tbl">${ledgerHead}<tbody>${prows.map(ptsLedgerRow).join('') || `<tr><td colspan="8">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>`;
    }
  }
  if (subject) {
    const st = walletState(ctx.db, subject);
    if (st) {
      const rows = walletLedgerList(ctx.db, subject, { limit: 100 });
      detail = `<div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.detailTitle)} · ${esc(st.subject)}</h3>
      <p class="small" style="margin:4px 0">${esc(w.thBalance)}: <b>${money(st.balanceCents)}</b> · ${esc(w.thStatus)}: ${esc(statusLabel(st.status))}${st.flagged ? ` · <span class="pill warn">${esc(w.flagged)}</span> ${esc(st.flagNote)}` : ''}</p>
      <div style="display:flex;gap:16px;flex-wrap:wrap;margin:12px 0">
        <form method="post" action="/wallet/adjust" style="display:flex;gap:6px;align-items:end;flex-wrap:wrap">
          <input type="hidden" name="subject" value="${esc(st.subject)}">
          <input type="hidden" name="idem" value="${randomBytes(16).toString('hex')}">
          <label class="small">${esc(w.adjustAmount)}<br><input autocomplete="off" inputmode="decimal" autocapitalize="off" spellcheck="false" name="amount_usd" size="8" placeholder="10.00 / -5.00"></label>
          <label class="small">${esc(w.adjustNote)}<br><input autocomplete="off" name="note" size="24" maxlength="500"></label>
          <button class="btn primary sm" type="submit">${esc(w.adjustSubmit)}</button>
        </form>
        <form method="post" action="/wallet/status" style="display:flex;gap:6px;align-items:end;flex-wrap:wrap">
          <input type="hidden" name="subject" value="${esc(st.subject)}">
          <label class="small">${esc(w.freezeTitle)}<br>
            <label class="small"><input type="radio" name="status" value="active" ${st.status === 'active' ? 'checked' : ''}> ${esc(w.statusActive)}</label>
            <label class="small"><input type="radio" name="status" value="no_spend" ${st.status === 'no_spend' ? 'checked' : ''}> ${esc(w.statusNoSpend)}</label>
            <label class="small"><input type="radio" name="status" value="frozen" ${st.status === 'frozen' ? 'checked' : ''}> ${esc(w.statusFrozen)}</label>
          </label>
          <button class="btn sm" type="submit">${esc(w.freezeSubmit)}</button>
        </form>
        ${st.flagged ? `<form method="post" action="/wallet/clear-flag"><input type="hidden" name="subject" value="${esc(st.subject)}"><button class="btn sm" type="submit">${esc(w.clearFlag)}</button></form>` : ''}
      </div>
      <div class="tbl-wrap"><table class="tbl">${ledgerHead}<tbody>${rows.map(ledgerRow).join('') || `<tr><td colspan="8">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>`;
    }
  }
  const recent = walletRecentLedger(ctx.db, { limit: 50 });
  // Consumption faces (T-175 W2): the top-up orders that land money here
  // and the balance-paid orders that spend it — sub_orders rows on both
  // legs, plus the shop orders stamped pay_channel='balance'. Read-only
  // listings; every movement still runs through the engines.
  const topupOrders = ctx.db.prepare("SELECT * FROM sub_orders WHERE kind = 'wallet_topup' ORDER BY id DESC LIMIT 50").all();
  const balanceOrders = ctx.db.prepare("SELECT * FROM sub_orders WHERE channel = 'balance' ORDER BY id DESC LIMIT 50").all();
  const shopBalanceOrders = ctx.db.prepare("SELECT * FROM orders WHERE pay_channel = 'balance' ORDER BY id DESC LIMIT 50").all();
  const subOrderRow = (o) => `<tr><td class="mono">${esc(o.order_no)}</td><td>${esc(o.subject)}</td><td>${esc(o.kind)}</td><td>${esc(o.channel)}</td>
    <td>${fmtUsd103(o.amount_usd)}</td><td>${esc(o.status)}</td><td>${fmt(o.created_at)}</td></tr>`;
  const subOrderHead = `<thead><tr><th>${esc(w.thOrder)}</th><th>${esc(w.thSubject)}</th><th>${esc(w.thKind)}</th><th>${esc(w.thChannel)}</th><th>${esc(w.thAmount)}</th><th>${esc(w.thStatus)}</th><th>${esc(w.thTime)}</th></tr></thead>`;
  const subOrderCard = (title, rows) => `<div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(title)}</h3>
    <div class="tbl-wrap"><table class="tbl">${subOrderHead}<tbody>${rows.map(subOrderRow).join('') || `<tr><td colspan="7">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>`;
  const shopBalanceCard = `<div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.shopBalanceOrders)}</h3>
    <div class="tbl-wrap"><table class="tbl">${subOrderHead}<tbody>${shopBalanceOrders.map((o) => `<tr><td class="mono">${esc(o.order_no)}</td><td>u:${esc(String(o.user_id || ''))}</td><td>shop</td><td>balance</td>
    <td>${fmtUsd103(o.amount)}</td><td>${esc(o.status)}</td><td>${fmt(o.created_at)}</td></tr>`).join('') || `<tr><td colspan="7">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>`;
  const inner = `${rv(`<p class="mut small" style="margin:0 0 12px">${esc(w.note)}</p>
    ${msg ? `<p class="small" style="margin:0 0 12px">${esc(msg)}</p>` : ''}
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      <span class="pill">${esc(w.totalLiability)}: ${money(rec.totalBalanceCents)}</span>
      <span class="pill">${esc(w.totalTopup)}: ${money(rec.totalTopupCents)}</span>
      <span class="pill">${esc(w.totalSpend)}: ${money(rec.totalSpendCents)}</span>
      <span class="pill ${rec.ok ? '' : 'warn'}">${rec.ok ? esc(w.reconcileOk) : `${esc(w.reconcileBad)} (${rec.discrepancies.length})`}</span>
    </div>
    ${flagged.length ? `<div class="card" style="margin-bottom:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.flaggedTitle)}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(w.thSubject)}</th><th>${esc(w.thBalance)}</th><th>${esc(w.thStatus)}</th><th>${esc(w.thPayg)}</th><th>${esc(w.thUpdated)}</th></tr></thead>
      <tbody>${flagged.map(acctRow).join('')}</tbody></table></div>
      ${flagged.map((a) => `<p class="tiny" style="margin:4px 0">${esc(a.subject)}: ${esc(a.flag_note || '')}</p>`).join('')}</div>` : ''}
    <div class="card"><h3 class="card-t" style="margin:0 0 8px">${esc(w.accounts)}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(w.thSubject)}</th><th>${esc(w.thBalance)}</th><th>${esc(w.thStatus)}</th><th>${esc(w.thPayg)}</th><th>${esc(w.thUpdated)}</th></tr></thead>
      <tbody>${accounts.map(acctRow).join('') || `<tr><td colspan="5">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>
    ${subOrderCard(w.topupOrders, topupOrders)}
    ${subOrderCard(w.balanceOrders, balanceOrders)}
    ${shopBalanceCard}
    ${detail}
    ${pointsDetail}
    <div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.ptsTitle)}</h3>
      <p class="mut small" style="margin:0 0 10px">${esc(w.ptsNote)}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">
        <span class="pill">${esc(w.ptsTotalBalance)}: ${fmtPts(ptsRec.totalBalancePoints)}</span>
        <span class="pill">${esc(w.ptsTotalGrant)}: ${fmtPts(ptsRec.totalGrantPoints)}</span>
        <span class="pill">${esc(w.ptsTotalSpend)}: ${fmtPts(ptsRec.totalSpendPoints)}</span>
        <span class="pill ${ptsRec.ok ? '' : 'warn'}">${ptsRec.ok ? esc(w.reconcileOk) : `${esc(w.reconcileBad)} (${ptsRec.discrepancies.length})`}</span>
      </div>
      ${ptsFlagged.length ? `<p class="small" style="margin:0 0 8px">${ptsFlagged.map((a) => `${esc(a.subject)}: ${esc(a.flag_note || '')}`).join('<br>')}</p>` : ''}
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(w.thSubject)}</th><th>${esc(w.ptsBalance)}</th><th>${esc(w.thStatus)}</th><th>${esc(w.thUpdated)}</th></tr></thead>
      <tbody>${ptsAccounts.map(ptsAcctRow).join('') || `<tr><td colspan="4">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>
    ${subOrderCard(w.ptsOrders, ptsOrders)}
    <div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.ptsRecentLedger)}</h3>
      <div class="tbl-wrap"><table class="tbl">${ledgerHead}<tbody>${ptsRecent.map(ptsLedgerRow).join('') || `<tr><td colspan="8">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>
    <div class="card" style="margin-top:16px"><h3 class="card-t" style="margin:0 0 8px">${esc(w.recentLedger)}</h3>
      <div class="tbl-wrap"><table class="tbl">${ledgerHead}<tbody>${recent.map(ledgerRow).join('') || `<tr><td colspan="8">${esc(w.empty)}</td></tr>`}</tbody></table></div></div>`, 0)}`;
  return hqShell(ctx, sess, '/wallet', t.shell.titles.wallet, inner);
}
function orderDetailPage(ctx, sess, o) {
  const t = T(ctx);
  const product = o.product_id ? getProduct(ctx.db, o.product_id) : null;
  const fv = (() => { try { return JSON.parse(o.field_values || '{}'); } catch { return {}; } })();
  const isApi = product?.source === 'api';
  const isBuff = product?.fulfillment === 'buff';
  const buffRows = parseBuffDetail(o.fulfill_detail);
  const lineLabel = BUFF_LINE_LABEL[ctx.lang] || BUFF_LINE_LABEL.zh;
  const a = t.afterSales;
  const asList = listAfterSales(ctx.db, o.id);
  const openAs = asList.find(r => AS_OPEN.includes(r.status));
  const asHtml = `<div style="margin-top:16px;border-top:1px solid var(--line);padding-top:12px">
    <h3 class="card-t" style="margin:0 0 8px">${a.title}</h3>
    ${asList.length ? asList.map(r => `<p class="small" style="margin:4px 0"><a href="/after-sales/${r.id}">#${r.id}</a> · ${esc((a.kinds || {})[r.kind] || r.kind)} · <span class="pill ${r.status === 'rejected' ? 'warn' : ''}">${esc((a.status || {})[r.status] || r.status)}</span> · ${fmt(r.created_at)}</p>`).join('') : `<p class="mut small" style="margin:0">${a.none}</p>`}
    ${!openAs && afterSaleKinds(ctx.db, o, product).length ? `<form method="post" action="/orders/${o.id}/after-sale" style="margin-top:10px">
      <div class="field"><label>${a.hqOpenLabel}</label>${afterSaleKinds(ctx.db, o, product).map((k, i) => `<label class="small" style="display:block;margin:4px 0"><input type="radio" name="kind" value="${k.kind}" ${i === 0 ? 'checked' : ''}> ${esc((a.kinds || {})[k.kind] || k.kind)}</label>`).join('')}</div>
      <div class="field"><label>${a.addrLabel}</label><input name="refund_address" maxlength="300" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
      <div class="field"><label>${a.reasonLabel}</label><input autocomplete="off" name="reason" maxlength="300"></div>
      <button class="btn" type="submit">${a.hqOpen}</button></form>` : ''}
  </div>`;
  let actions = '';
  if (openAs) actions = `<p class="small">${a.onOrderNote} <a href="/after-sales/${openAs.id}">${a.goHandle} →</a></p>`;
  else if (o.status === 'pending_payment') actions = `<form class="inline-form" method="post" action="/orders/${o.id}/confirm-paid"><button class="btn primary" type="submit">${isBuff ? t.orders.confirmBuff : isApi ? t.orders.confirmApi : t.orders.confirmManual}</button></form> <form class="inline-form" method="post" action="/orders/${o.id}/cancel" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.orders.cancel)}" data-confirm-ok="${esc(t.orders.cancel)}"><button class="btn" type="submit">${t.orders.cancel}</button></form>`;
  else if (o.status === 'fulfill_error') actions = `<form class="inline-form" method="post" action="/orders/${o.id}/confirm-paid">${/_unknown$/.test(String(o.error || '')) && o.error !== 'cost_unknown' ? `<label class="small" style="display:block;margin:0 0 8px"><input type="checkbox" name="confirm_unknown" value="1" required> ${esc(t.orders.unknownRetryConfirm || '')}</label>` : ''}<button class="btn primary" type="submit">${isBuff && o.upstream_batch_id ? t.orders.refreshBuff : t.orders.retry}</button></form> <form class="inline-form" method="post" action="/orders/${o.id}/cancel" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.orders.cancel)}" data-confirm-ok="${esc(t.orders.cancel)}"><button class="btn" type="submit">${t.orders.cancel}</button></form>`;
  else if (o.status === 'processing' && isBuff) actions = `<p class="tiny">${t.orders.buffProgress}</p> <form class="inline-form" method="post" action="/orders/${o.id}/cancel" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.orders.cancelBuff)}" data-confirm-ok="${esc(t.orders.cancelBuff)}"><button class="btn" type="submit">${t.orders.cancelBuff}</button></form>`;
  else if (o.status === 'processing') actions = `<form method="post" action="/orders/${o.id}/deliver"><div class="field"><label>${t.orders.deliverLabel}</label><textarea name="items" rows="4" required maxlength="8000" style="width:100%"></textarea></div><button class="btn primary" type="submit">${t.orders.ship}</button></form> <form class="inline-form" method="post" action="/orders/${o.id}/cancel" style="margin-top:10px" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.orders.cancel)}" data-confirm-ok="${esc(t.orders.cancel)}"><button class="btn" type="submit">${t.orders.cancel}</button></form>`;
  else if (o.status === 'shipped') actions = `<form class="inline-form" method="post" action="/orders/${o.id}/complete"><button class="btn primary" type="submit">${t.orders.complete}</button></form>`;
  const inner = `${hqErr149(ctx)}${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><tbody>
    <tr><th>${t.orders.thOrder}</th><td class="mono">${esc(o.order_no)}</td></tr>
    <tr><th>${t.orders.thProduct}</th><td>${esc(o.product_name)}${product ? `（${product.source}${product.upstream_id ? ' #' + esc(product.upstream_id) : ''}）` : ''} × ${o.quantity}</td></tr>
    <tr><th>${t.orders.thAmount}</th><td>${esc(fmtPrice(o.amount, o.currency))}</td></tr>
    <tr><th>${t.orders.thStatus}</th><td>${esc((STATUS_LABEL[ctx.lang] || STATUS_LABEL.zh)[o.status] || o.status)}</td></tr>
    <tr><th>${t.orders.thBuyer}</th><td>${Object.entries(fv).map(([k, v]) => `${esc(k)}: ${esc(v)}`).join('<br>') || '—'}</td></tr>
    <tr><th>${t.orders.thUser}</th><td>${o.user_id ?? t.orders.guest}</td></tr>
    ${o.upstream_order_group ? `<tr><th>order_group</th><td class="mono">${esc(o.upstream_order_group)}</td></tr>` : ''}
    ${o.upstream_batch_id ? `<tr><th>batch_id</th><td class="mono">${esc(o.upstream_batch_id)}</td></tr>` : ''}
    ${o.upstream_provider ? `<tr><th>${t.orders.provider}</th><td>${esc(providerName(o.upstream_provider) || o.upstream_provider)}${o.upstream_cost != null ? ` · ${t.orders.costLine} ${esc(fmtPrice(o.upstream_cost, o.currency))} · ${t.orders.marginLine} ${esc(fmtPrice(Math.round((o.amount - o.upstream_cost) * 10000) / 10000, o.currency))}` : ''}</td></tr>` : ''}
    ${(() => { const calls = listUpstreamCalls(ctx.db, o.id); return calls.length ? `<tr><th>${t.orders.callsT}</th><td>${calls.map(cl => `<span class="mono">${esc(cl.provider)}</span> ${esc(cl.endpoint)} · ${cl.response_status ?? '—'}${cl.order_code ? ` · ${esc(cl.order_code)}` : ''}${cl.total_spent_before != null || cl.total_spent_after != null ? ` · spent ${cl.total_spent_before ?? '—'} → ${cl.total_spent_after ?? '—'}` : ''} · ${fmt(cl.created_at)}`).join('<br>')}</td></tr>` : ''; })()}
    ${buffRows.length ? `<tr><th>${t.orders.buffLines}</th><td>${buffRows.map(r => `${esc(r.invite_code)} · +${r.quantity_b}B · ${esc(lineLabel[r.status] || r.status)}${r.order_code ? ` · ${esc(r.order_code)}` : ''}`).join('<br>')}</td></tr>` : ''}
    ${o.delivery_items ? `<tr><th>${t.orders.thDelivery}</th><td><pre style="white-space:pre-wrap;margin:0">${esc(o.delivery_items)}</pre></td></tr>` : ''}
    ${o.error ? `<tr><th>${t.orders.thError}</th><td>${esc(o.error)}</td></tr>` : ''}
    <tr><th>${t.orders.thTimes}</th><td>${fmt(o.created_at)} → ${fmt(o.updated_at)}</td></tr>
    </tbody></table></div>
    ${actions ? `<div style="margin-top:18px">${actions}</div>` : ''}
    ${asHtml}
    <p class="tiny" style="margin-top:12px">${t.orders.footNote}</p>
    <p><a href="/orders">← ${t.orders.backAll}</a></p></div>`, 0)}`;
  return hqShell(ctx, sess, '/orders', `${t.shell.orderPrefix} ${o.order_no}`, inner);
}

// —— After-sales queue and handling (T-31 S1; policy source of truth = t31-decisions section 6) ——
// The queue has three groups: awaiting handling requested / in progress processing + approved (approved, awaiting payout) / completed.
// The handling page lays "upstream irreversibility" honestly above the actions: for API products, once buy has been called the upstream funds cannot come back,
// and refunds are borne by the platform; for Buff, once a batch has landed the upstream funds are committed and processing orders are not refunded. Every action lands in audit.
const AS_SLA_MS = 24 * 3600 * 1000;
function asRowHtml(ctx, r) {
  const t = T(ctx);
  const a = t.afterSales;
  const st = (a.status || {})[r.status] || r.status;
  const over = AS_OPEN.includes(r.status) && Date.now() - r.created_at > AS_SLA_MS;
  return `<tr><td><a href="/after-sales/${r.id}">#${r.id}</a></td><td><a class="mono" href="/orders/${r.order_id}">${esc(r.order_no)}</a></td><td>${esc((a.kinds || {})[r.kind] || r.kind)}</td><td>${esc((a.origins || {})[r.origin] || r.origin)}</td><td><span class="pill ${over || r.status === 'rejected' ? 'warn' : ''}">${esc(st)}</span>${over ? ` <span class="tiny">${a.overdue}</span>` : ''}</td><td>${fmt(r.created_at)}</td></tr>`;
}
function afterSalesPage(ctx, sess) {
  const t = T(ctx);
  const a = t.afterSales;
  const db = ctx.db;
  const group = (title, rows) => `<div class="card" style="margin-top:16px"><h3 class="card-t">${title}（${rows.length}）</h3>
    ${rows.length ? `<div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${a.thOrder}</th><th>${a.thKind}</th><th>${a.thOrigin}</th><th>${a.thStatus}</th><th>${a.thCreated}</th></tr></thead><tbody>${rows.map(r => asRowHtml(ctx, r)).join('')}</tbody></table></div>` : `<p class="mut small">${a.none}</p>`}</div>`;
  const open = db.prepare(`SELECT * FROM after_sales WHERE status = 'requested' ORDER BY created_at ASC LIMIT 100`).all();
  const doing = db.prepare(`SELECT * FROM after_sales WHERE status IN ('processing','approved') ORDER BY created_at ASC LIMIT 100`).all();
  const done = db.prepare(`SELECT * FROM after_sales WHERE status IN ('refunded','exchanged','rejected') ORDER BY id DESC LIMIT 100`).all();
  const inner = `${rv(`<p class="mut small">${a.intro}</p>`, 0)}
    ${rv(group(a.gOpen, open), 1)}
    ${rv(group(a.gDoing, doing), 2)}
    ${rv(group(a.gDone, done), 3)}`;
  return hqShell(ctx, sess, '/after-sales', t.shell.titles.afterSales, inner);
}
function afterSaleDetailPage(ctx, sess, r) {
  const t = T(ctx);
  const a = t.afterSales;
  const db = ctx.db;
  const o = db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id);
  if (!o) return null;
  const product = o.product_id ? getProduct(db, o.product_id) : null;
  const isApi = product?.source === 'api';
  const isBuff = product?.fulfillment === 'buff';
  const bought = Boolean(o.upstream_order_group);
  const feeApplies = changeFeeApplies(db, r, o);
  const over = AS_OPEN.includes(r.status) && Date.now() - r.created_at > AS_SLA_MS;
  // Upstream facts (the honest base for handling options): presented item by item by fulfillment type and upstream credentials
  const facts = [];
  if (isApi) facts.push(bought ? a.factApiBought : a.factApiNotBought);
  if (isBuff) facts.push(o.upstream_batch_id ? a.factBuffPlaced : a.factBuffNotPlaced);
  if (!isApi && !isBuff) facts.push(a.factLocal);
  if (o.upstream_order_group) facts.push(`order_group: ${o.upstream_order_group}`);
  if (o.upstream_batch_id) facts.push(`batch_id: ${o.upstream_batch_id}`);
  let actions = '';
  if (r.status === 'requested') {
    actions = `<form class="inline-form" method="post" action="/after-sales/${r.id}/start"><button class="btn primary" type="submit">${a.actStart}</button></form>`;
  }
  if (r.status === 'requested' || r.status === 'processing') {
    actions += `
    <form method="post" action="/after-sales/${r.id}/approve" style="margin-top:14px">
      <div class="field"><label>${a.noteLabel}</label><input autocomplete="off" name="hq_note" maxlength="300" value="${esc(r.hq_note || '')}"></div>
      <div class="field"><label>${a.upstreamCheckLabel}</label><input autocomplete="off" name="upstream_check" maxlength="300" value="${esc(r.upstream_check || '')}"><p class="tiny" style="margin:4px 0 0">${a.upstreamCheckHint}</p></div>
      <button class="btn primary" type="submit">${a.actApprove}</button>
    </form>
    ${r.kind === 'bad_card' ? `<form method="post" action="/after-sales/${r.id}/exchange" style="margin-top:14px">
      <div class="field"><label>${a.exchangeLabel}</label><textarea name="items" rows="3" required maxlength="4000" style="width:100%"></textarea><p class="tiny" style="margin:4px 0 0">${a.exchangeHint}</p></div>
      <div class="field"><label>${a.upstreamCheckLabel}</label><input autocomplete="off" name="upstream_check" maxlength="300"><p class="tiny" style="margin:4px 0 0">${a.upstreamCheckHint}</p></div>
      <button class="btn" type="submit">${a.actExchange}</button>
    </form>` : ''}
    <form method="post" action="/after-sales/${r.id}/reject" style="margin-top:14px">
      <div class="field"><label>${a.rejectLabel}</label><input autocomplete="off" name="reject_reason" maxlength="300" required><p class="tiny" style="margin:4px 0 0">${a.rejectHint}</p></div>
      <button class="btn" type="submit">${a.actReject}</button>
    </form>`;
  }
  if (r.status === 'approved') {
    actions = `<form method="post" action="/after-sales/${r.id}/payout">
      <div class="field"><label>${a.txLabel}</label><input name="refund_tx" maxlength="200" required autocapitalize="off" spellcheck="false" autocomplete="off"><p class="tiny" style="margin:4px 0 0">${a.txHint}</p></div>
      ${feeApplies ? `<div class="field"><label>${a.feeLabel}</label><input autocomplete="off" name="fee_deducted" type="number" inputmode="decimal" step="any" min="0" value="0"><p class="tiny" style="margin:4px 0 0">${a.feeHint}</p></div>` : ''}
      <button class="btn primary" type="submit">${a.actPayout}</button>
    </form>`;
  }
  const inner = `${hqErr149(ctx)}${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><tbody>
    <tr><th>${a.thOrder}</th><td><a class="mono" href="/orders/${o.id}">${esc(o.order_no)}</a> · ${esc(o.product_name)} × ${o.quantity} · ${esc(fmtPrice(o.amount, o.currency))}</td></tr>
    <tr><th>${a.thKind}</th><td>${esc((a.kinds || {})[r.kind] || r.kind)} · ${esc((a.origins || {})[r.origin] || r.origin)}</td></tr>
    <tr><th>${a.thStatus}</th><td><span class="pill ${over ? 'warn' : ''}">${esc((a.status || {})[r.status] || r.status)}</span>${over ? ` · ${a.overdue}` : ''}</td></tr>
    ${r.reason ? `<tr><th>${a.thReason}</th><td>${esc(r.reason)}</td></tr>` : ''}
    ${r.refund_address ? `<tr><th>${a.thAddress}</th><td class="mono" style="word-break:break-all">${esc(r.refund_address)}</td></tr>` : ''}
    <tr><th>${a.thFacts}</th><td>${facts.map(f => esc(f)).join('<br>')}</td></tr>
    ${r.upstream_check ? `<tr><th>${a.upstreamCheckLabel}</th><td>${esc(r.upstream_check)}</td></tr>` : ''}
    ${r.hq_note ? `<tr><th>${a.noteLabel}</th><td>${esc(r.hq_note)}</td></tr>` : ''}
    ${feeApplies && AS_OPEN.includes(r.status) ? `<tr><th>${a.feeLabel}</th><td>${a.feeWarn}</td></tr>` : ''}
    ${r.status === 'refunded' ? `<tr><th>${a.thRefund}</th><td>${esc(fmtPrice((r.refund_amount ?? o.amount) - (r.fee_deducted || 0), o.currency))}${r.fee_deducted ? `（${a.feeDeducted} ${esc(fmtPrice(r.fee_deducted, o.currency))}）` : ''} · tx <span class="mono" style="word-break:break-all">${esc(r.refund_tx)}</span></td></tr>` : ''}
    ${r.status === 'exchanged' ? `<tr><th>${a.exchangeLabel}</th><td><pre style="white-space:pre-wrap;margin:0">${esc(r.exchange_items)}</pre></td></tr>` : ''}
    ${r.status === 'rejected' ? `<tr><th>${a.rejectLabel}</th><td>${esc(r.reject_reason)}</td></tr>` : ''}
    <tr><th>${a.thTimes}</th><td>${fmt(r.created_at)} → ${fmt(r.updated_at)}${r.decided_by ? ` · ${esc(r.decided_by)}` : ''}</td></tr>
    </tbody></table></div>
    ${actions ? `<div style="margin-top:18px">${actions}</div>` : ''}
    <p><a href="/after-sales">← ${a.backQueue}</a></p></div>`, 0)}`;
  return hqShell(ctx, sess, '/after-sales', `${a.titlePrefix} #${r.id}`, inner);
}

// —— Usage ledger (T-68, small-whale style; data = this site's order ledger + the provider directory) ——
// Balance big type: upstream balance follows the established "query on demand, never auto-poll" policy, so this page sends no upstream request — when unqueried
// the big type shows "-" with a query entry (/providers/balance), and a queried value is never cached and passed off as current.
// Used today / accumulated this month: there is no balance-history table to observe a decrease from, so the site's only observable measure is used = completed order amounts
// (shipped/completed, USDT), with the order count stated in the sub-line; it never impersonates an upstream bill.
// Per-provider readings: an honest three-state split — balance types (upstream/Buff, with balance endpoints) are query-on-demand so this page shows "-";
// every other provider has no public balance/window endpoint = unknown, shows "-", and percentages are never reverse-derived and numbers never fabricated.
function usagePage(ctx, sess) {
  const t = T(ctx);
  const db = ctx.db;
  const byCur = db.prepare("SELECT currency, COUNT(*) AS n, SUM(amount) AS total FROM orders WHERE status IN ('shipped','completed') GROUP BY currency").all();
  const byStatus = db.prepare('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').all();
  const ledger = db.prepare('SELECT * FROM orders ORDER BY id DESC LIMIT 100').all();
  const buckets = last24hOrders(db);
  const day0 = new Date(); day0.setHours(0, 0, 0, 0);
  const month0 = new Date(day0.getFullYear(), day0.getMonth(), 1).getTime();
  const settledSince = (since) => db.prepare("SELECT COALESCE(SUM(amount),0) AS total, COUNT(*) AS n FROM orders WHERE status IN ('shipped','completed') AND currency = 'USDT' AND created_at >= ?").get(since);
  const today = settledSince(day0.getTime());
  const month = settledSince(month0);
  const upOn = upstreamConfigured(db, ctx.cfg);
  const provRows = catalogEntries(ctx).map(e => {
    const bal = e.id === 'upstream' || e.id === 'buff';
    const note = e.id === 'upstream'
      ? (upOn ? `<a href="/providers/balance">${t.prov.balanceFetch}</a>` : esc(t.dash.upstreamOff))
      : esc(e.cap);
    return `<tr><td>${esc(e.name)}</td><td><span class="pill">${esc(bal ? t.usage.kindBalance : t.usage.kindUnknown)}</span></td><td>—</td><td>${note}</td></tr>`;
  }).join('');
  const inner = `
    ${rv(`<div class="grid c3">
      <div class="card"><p class="tiny" style="margin:0">${esc(t.prov.balanceT)}</p><p class="hq-num" style="font-size:30px;font-weight:800;margin:4px 0 2px">—</p><p class="tiny" style="margin:0">${upOn ? `<a href="/providers/balance">${t.prov.balanceFetch} →</a>` : esc(t.dash.upstreamOff)}</p></div>
      <div class="card"><p class="tiny" style="margin:0">${esc(t.usage.todayUsed)}</p><p class="hq-num" style="font-size:30px;font-weight:800;margin:4px 0 2px">${esc(fmtPrice(today.total, 'USDT'))}</p><p class="tiny" style="margin:0">${esc(t.usage.settled)} ${today.n} ${esc(t.usage.ordersUnit)}</p></div>
      <div class="card"><p class="tiny" style="margin:0">${esc(t.usage.monthTotal)}</p><p class="hq-num" style="font-size:30px;font-weight:800;margin:4px 0 2px">${esc(fmtPrice(month.total, 'USDT'))}</p><p class="tiny" style="margin:0">${esc(t.usage.settled)} ${month.n} ${esc(t.usage.ordersUnit)}</p></div>
    </div>`, 0)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${esc(t.usage.h24)}</h3>${hourBarsHtml(buckets, b => Math.round(b.amt * 100) / 100, (b, v) => `${hhOf(b.t)}:00 · ${b.n} ${t.usage.ordersUnit} · ${fmtPrice(v, 'USDT')}`, { unit: 'USDT', countOf: b => b.n, countUnit: t.usage.ordersUnit })}</div>`, 1)}
    <div class="grid c2" style="margin-top:16px">
      ${rv(`<div class="card"><h3 class="card-t">${esc(t.usage.perProv)}</h3><div class="tbl-wrap"><table class="tbl"><thead><tr><th>${esc(t.shell.nav.providers)}</th><th>${esc(t.usage.thKind)}</th><th>${esc(t.usage.thReading)}</th><th>${esc(t.usage.thNote)}</th></tr></thead><tbody>${provRows}</tbody></table></div></div>`, 2)}
      ${rv(`<div class="card"><h3 class="card-t">${t.usage.byStatus}</h3><div class="tbl-wrap"><table class="tbl"><tbody>${byStatus.map(r => `<tr><th>${esc((STATUS_LABEL[ctx.lang] || STATUS_LABEL.zh)[r.status] || r.status)}</th><td>${fmtCnt104(r.n, ctx.lang)}</td></tr>`).join('') || `<tr><td>${t.usage.noOrders}</td></tr>`}</tbody></table></div>
      <p class="tiny" style="margin-top:10px">${t.usage.fbVol}：${db.prepare('SELECT COUNT(*) AS n FROM feedback').get().n}</p>
      ${byCur.length ? `<p class="tiny" style="margin-top:4px">${byCur.map(r => `${esc(t.usage.settled)} · ${esc(r.currency)} ${esc(fmtPrice(r.total, r.currency))}（${r.n} ${esc(t.usage.ordersUnit)}）`).join('<br>')}</p>` : ''}</div>`, 3)}
    </div>
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.usage.ledgerT}</h3>
    <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t.usage.thTime}</th><th>${t.usage.thOrder}</th><th>${t.usage.thProduct}</th><th>${t.usage.thAmount}</th><th>${t.usage.thStatus}</th></tr></thead>
    <tbody>${ledger.map(o => `<tr><td>${fmt(o.created_at)}</td><td><a class="mono" href="/orders/${o.id}">${esc(o.order_no)}</a></td><td>${esc(o.product_name)}</td><td>${esc(fmtPrice(o.amount, o.currency))}</td><td>${esc((STATUS_LABEL[ctx.lang] || STATUS_LABEL.zh)[o.status] || o.status)}</td></tr>`).join('') || `<tr><td colspan="5">${t.usage.noOrders}</td></tr>`}</tbody></table></div></div>`, 3)}`;
  return hqShell(ctx, sess, '/usage', t.shell.titles.usage, inner);
}

// —— Feedback (help group: the AI public-beta feedback inbox, with region/rating filters + pagination) ——
function feedbackPage(ctx, sess) {
  const t = T(ctx);
  const region = ['cn', 'intl'].includes(ctx.query.region) ? ctx.query.region : '';
  const rating = ['good', 'bad'].includes(ctx.query.rating) ? ctx.query.rating : '';
  const pageNo = Math.min(1000000, Math.max(1, Math.floor(Number(ctx.query.page)) || 1)); /* loopnight13: page=1.5/Infinity/1e20 bound into OFFSET threw */
  const per = 50;
  const conds = [], params = [];
  if (region) { conds.push('region = ?'); params.push(region); }
  if (rating) { conds.push('rating = ?'); params.push(rating); }
  const where = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const total = ctx.db.prepare(`SELECT COUNT(*) AS n FROM feedback ${where}`).get(...params).n;
  const pages = Math.max(1, Math.ceil(total / per));
  const pageNo92 = Math.min(pageNo, pages); /* loopnight92 */
  const rows = ctx.db.prepare(`SELECT * FROM feedback ${where} ORDER BY id DESC LIMIT ? OFFSET ?`).all(...params, per, (pageNo92 - 1) * per);
  const chip = (label, qs, on) => `<a class="pill ${on ? 'warn' : ''}" style="text-decoration:none" href="/feedback${qs}">${label}</a>`;
  const inner = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      ${chip(t.feedback.allRegions, '', !region)} ${chip('CN', '?region=cn', region === 'cn')} ${chip('Intl', '?region=intl', region === 'intl')}
      ${chip('👍 good', `?rating=good${region ? `&region=${region}` : ''}`, rating === 'good')} ${chip('👎 bad', `?rating=bad${region ? `&region=${region}` : ''}`, rating === 'bad')}
    </div>
    ${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${t.feedback.thRating}</th><th>${t.feedback.thText}</th><th>${t.feedback.thUser}</th><th>${t.feedback.thRegion}</th><th>${t.feedback.thTime}</th></tr></thead>
    <tbody>${rows.map(f => `<tr><td>${f.id}</td><td>${esc(f.rating || '—')}</td><td>${esc(String(f.text || '').slice(0, 200))}</td><td>${f.user_id ?? '—'}</td><td>${esc(f.region || '')}</td><td>${fmt(f.created_at)}</td></tr>`).join('') || `<tr><td colspan="6">${t.feedback.none}</td></tr>`}</tbody></table></div>
    ${pages > 1 ? `<p class="small" style="margin-top:12px">${pagerNums(pageNo92, pages).map((n) => chip(String(n), `?page=${n}${region ? `&region=${region}` : ''}${rating ? `&rating=${rating}` : ''}`, pageNo92 === n)).join(' ')}</p>` : ''}</div>`, 1)}`;
  return hqShell(ctx, sess, '/feedback', t.shell.titles.feedback, inner);
}

// —— To-dos and audit (porting the SA approvals pending-list shape; to-dos = the order queue + account-deletion cooling-off periods) ——
function tasksPage(ctx, sess) {
  const t = T(ctx);
  const db = ctx.db;
  const queue = (status, title) => {
    const rows = db.prepare('SELECT * FROM orders WHERE status = ? ORDER BY id ASC LIMIT 50').all(status);
    return `<div class="card" style="margin-top:16px"><h3 class="card-t">${title}（${rows.length}）</h3>
      ${rows.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${rows.map(o => orderRowHtml(ctx, o)).join('')}</tbody></table></div>` : `<p class="mut small">${t.tasks.none}</p>`}</div>`;
  };
  const deleting = db.prepare('SELECT * FROM users WHERE deletion_requested_at IS NOT NULL ORDER BY deletion_requested_at ASC LIMIT 200').all(); /* loopnight16 */
  const asOpen = db.prepare(`SELECT * FROM after_sales WHERE status IN ('requested','processing','approved') ORDER BY created_at ASC LIMIT 50`).all();
  const pageNo = Math.min(1000000, Math.max(1, Math.floor(Number(ctx.query.page)) || 1)); /* loopnight13: page=1.5/Infinity/1e20 bound into OFFSET threw */
  const per = 50;
  const auditTotal = db.prepare('SELECT COUNT(*) AS n FROM audit_log').get().n;
  const auditPages = Math.max(1, Math.ceil(auditTotal / per));
  const pageNo92 = Math.min(pageNo, auditPages); /* loopnight92 */
  const auditRows = db.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ? OFFSET ?').all(per, (pageNo92 - 1) * per);
  const inner = `
    ${rv(queue('pending_payment', t.tasks.qPending), 0)}
    ${rv(queue('processing', t.tasks.qProcessing), 1)}
    ${rv(queue('fulfill_error', t.tasks.qError), 2)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.tasks.qAfterSales}（${asOpen.length}）</h3>
      ${asOpen.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${asOpen.map(r => asRowHtml(ctx, r)).join('')}</tbody></table></div>` : `<p class="mut small">${t.tasks.none}</p>`}
      <p class="tiny" style="margin-top:8px"><a href="/after-sales">${t.afterSales.backQueue} →</a></p></div>`, 5)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.tasks.delT}（${deleting.length}）</h3>
      ${deleting.length ? `<div class="tbl-wrap"><table class="tbl"><tbody>${deleting.map(u => `<tr><td>${u.id}</td><td>${esc(u.email || '')}</td><td>${t.tasks.requested} ${fmt(u.deletion_requested_at)} · ${t.tasks.aboutPre} ${Math.max(0, 7 - Math.floor((Date.now() - u.deletion_requested_at) / 86400000))} ${t.tasks.daysSuf}</td></tr>`).join('')}</tbody></table></div>` : `<p class="mut small">${t.tasks.none}</p>`}</div>`, 3)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.tasks.auditT}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t.tasks.thTime}</th><th>actor</th><th>action</th><th>target</th></tr></thead>
      <tbody>${auditRows.map(a => `<tr><td>${fmt(a.created_at)}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}</td><td>${esc(a.detail || '')}</td></tr>`).join('') || `<tr><td colspan="4">${t.tasks.noRecords}</td></tr>`}</tbody></table></div>
      ${auditPages > 1 ? `<p class="small" style="margin-top:12px">${pagerNums(pageNo92, auditPages).map((n) => `<a class="pill ${pageNo92 === n ? 'warn' : ''}" style="text-decoration:none" href="/tasks?page=${n}"${pageNo92 === n ? ' aria-current="page"' : ''}>${n}</a>`).join(' ')}</p>` : ''}</div>`, 4)}`;
  return hqShell(ctx, sess, '/tasks', t.shell.titles.tasks, inner);
}

// —— Domain inspection (T-15 launch checklist finalized): request each site's homepage one by one, verifying DNS + certificate + HTTPS reachability together ——
// Coverage: the bare domain, the cn. springboard, the ten sites in international/cn dual shapes, and hq (T-28 added docs/api/community, T-32 added app). Results are stored in the settings table (key domain_probe) and shown in the console.
// fetch injection order follows the upstream policy: explicit parameter > globalThis.fetch.domainProbeStub (test stub) > real fetch.
export function probeHosts(rootDomain) {
  const root = String(rootDomain || 'botswork.me').toLowerCase();
  const hosts = [root, `cn.${root}`];
  for (const s of ['chat', 'auth', 'bute', 'docs', 'api', 'community', 'help', 'shop', 'app']) hosts.push(`${s}.${root}`, `cn.${s}.${root}`);
  hosts.push(`cn.home.${root}`, `hq.${root}`);
  return hosts;
}
export async function probeDomains(cfg, fetchImpl) {
  const f = fetchImpl || globalThis.fetch.domainProbeStub || globalThis.fetch;
  const results = await Promise.all(probeHosts(cfg.rootDomain).map(async (host) => {
    const t0 = Date.now();
    try {
      const res = await f(`https://${host}/`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) });
      return { host, ok: res.status < 500, status: res.status, ms: Date.now() - t0, location: res.headers?.get?.('location') || '' };
    } catch (e) {
      return { host, ok: false, status: 0, ms: Date.now() - t0, error: String(e?.cause?.code || e?.message || e).slice(0, 80) };
    }
  }));
  return { probedAt: Date.now(), results };
}
function getProbeStore(db) {
  const r = db.prepare('SELECT value FROM settings WHERE key = ?').get('domain_probe');
  if (!r) return null;
  try { return JSON.parse(r.value); } catch { return null; }
}
function setProbeStore(db, data) {
  db.prepare(`INSERT INTO settings (key, value, updated_at, updated_by) VALUES ('domain_probe', ?, ?, 'hq-probe')
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(JSON.stringify(data), Date.now());
}

// —— System and security: service status + collector + DB statistics + built-in periodic tasks + Bute releases + team (admins) ——
function flatten(obj, prefix = '', out = {}, depth = 0) {
  if (depth > 2 || out.__n > 40) return out;
  for (const [k, v] of Object.entries(obj || {})) {
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, `${prefix}${k}.`, out, depth + 1);
    else { out[`${prefix}${k}`] = Array.isArray(v) ? `[${v.length}]` : v; out.__n = (out.__n || 0) + 1; }
  }
  return out;
}
function systemPage(ctx, sess) {
  const t = T(ctx);
  const db = ctx.db;
  const st = loadStatus(ctx.cfg);
  let collector = null, collectorMtime = 0;
  try { collector = JSON.parse(readFileSync(ctx.cfg.collectorPath, 'utf8')); collectorMtime = statSync(ctx.cfg.collectorPath).mtimeMs; } catch { collector = null; }
  const flat = collector ? flatten(collector) : null;
  if (flat) delete flat.__n;
  const counts = {};
  for (const t of ['users', 'sessions', 'products', 'orders', 'feedback', 'hq_admins', 'audit_log']) counts[t] = db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
  let dbSize = '—';
  try { if (ctx.cfg.dbPath !== ':memory:') dbSize = fmtSize104(statSync(ctx.cfg.dbPath).size, ctx.lang); } catch { /* ignore */ } /* loop104: was KB-only */
  const manifest = buildManifest(ctx.cfg);
  const admins = db.prepare('SELECT * FROM hq_admins ORDER BY id').all();
  const probe = getProbeStore(db);
  const deletingN = counts.users ? db.prepare('SELECT COUNT(*) AS n FROM users WHERE deletion_requested_at IS NOT NULL').get().n : 0;
  const adminErr148 = { invalid: t.system.adminErrInvalid148, dup: t.system.adminErrDup148 }[ctx.query.adminerr] || ''; /* loop148-silly */
  const inner = `
    ${adminErr148 ? `<div class="alert err" style="margin-bottom:16px">${esc(adminErr148)}</div>` : ''}
    <div class="grid c2">
    ${rv(`<div class="card"><h3 class="card-t">${t.system.statusT}</h3>
      ${st ? `<div class="tbl-wrap"><table class="tbl"><tbody>${st.services.map(s => `<tr><td>${esc(s.name)}</td><td><span class="pill">${esc(s.status)}</span></td></tr>`).join('')}</tbody></table></div><p class="tiny">${t.system.updated} ${esc(st.updatedAt || '')}</p>` : `<p class="mut small">${t.system.noStatus}</p>`}</div>`, 0)}
    ${rv(`<div class="card"><h3 class="card-t">${t.system.collectorT}</h3>
      ${collector ? `<p class="tiny">${t.system.fileUpdated} ${fmt(collectorMtime)} · ${esc(ctx.cfg.collectorPath)}</p><div class="tbl-wrap"><table class="tbl"><tbody>${Object.entries(flat).slice(0, 24).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(String(v))}</td></tr>`).join('')}</tbody></table></div>` : `<p class="mut small">${t.system.collectorNone}</p>`}</div>`, 1)}
    </div>
    <div class="grid c2" style="margin-top:16px">
    ${rv(`<div class="card"><h3 class="card-t">${t.system.dbT}</h3><div class="tbl-wrap"><table class="tbl"><tbody>
      ${Object.entries(counts).map(([t, n2]) => `<tr><th>${t}</th><td>${fmtCnt104(n2, ctx.lang)}</td></tr>`).join('')}
      <tr><th>${t.system.fileSize}</th><td>${dbSize}</td></tr></tbody></table></div>
      <h3 class="card-t" style="margin-top:18px">${t.system.jobsT}</h3>
      <div class="tbl-wrap"><table class="tbl"><tbody>
      <tr><td>${t.system.jobSweep}</td><td>${t.system.jobSweepFreq}</td><td>${t.system.pendingW} ${fmtCnt104(deletingN, ctx.lang)}</td></tr>
      <tr><td>${t.system.jobTemp}</td><td>${t.system.hourly}</td><td>ok</td></tr>
      </tbody></table></div></div>`, 2)}
    ${rv(`<div class="card"><h3 class="card-t">${t.system.buteRelT}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${t.system.thVersion}</th><th>${t.system.thSize}</th><th>sha256</th></tr></thead><tbody>
      ${manifest.releases.map(r => `<tr><td class="mono">${esc(r.version)}</td><td>${fmtSize104(r.size, ctx.lang)}</td><td class="mono">${esc(String(r.sha256).slice(0, 12))}…</td></tr>`).join('') || `<tr><td colspan="3">${t.system.noReleases}</td></tr>`}
      </tbody></table></div><p class="tiny">latest: ${esc(manifest.latest || '—')} · <a href="${ctx.links.bute}">${t.system.openBute} →</a></p></div>`, 3)}
    </div>
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.system.probeT}</h3>
      ${probe ? `<p class="tiny">${t.system.lastRun} ${fmt(probe.probedAt)} · ${probe.results.filter(r => r.ok).length}/${probe.results.length} ${t.system.reachable}</p>
      <div class="tbl-wrap"><table class="tbl"><tbody>${probe.results.map(r => `<tr><td class="mono">${esc(r.host)}</td><td>${r.ok ? `<span class="pill warn">OK ${r.status}</span>` : '<span class="pill">FAIL</span>'}</td><td>${r.ms} ms</td><td class="tiny">${esc(r.location || r.error || '')}</td></tr>`).join('')}</tbody></table></div>`
      : `<p class="mut small">${t.system.probeNone}</p>`}
      <form method="post" action="/system/probe" style="margin-top:12px"><button class="btn" type="submit">${t.system.probeRun}</button></form>
      <p class="tiny" style="margin-top:8px">${t.system.probeNote}</p></div>`, 5)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${t.system.teamT}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>Email</th><th>${t.system.thRole}</th><th>2FA</th><th>${t.system.thSessions}</th><th>${t.system.thCreated}</th></tr></thead><tbody>
      ${admins.map(a => `<tr><td>${a.id}</td><td>${esc(a.email)}</td><td>${esc(a.role)}</td><td>${a.totp_bound ? '✓' : '—'}</td><td>${db.prepare('SELECT COUNT(*) AS n FROM hq_sessions WHERE admin_id = ?').get(a.id).n}</td><td>${fmt(a.created_at)}</td></tr>`).join('')}
      </tbody></table></div>
      ${sess.role === 'root' ? `<form method="post" action="/admins" style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap;align-items:end">
        <div class="field" style="flex:1;min-width:min(200px,100%);margin:0"><label>${t.system.newAdminEmail}</label><input autocapitalize="off" spellcheck="false" name="email" type="email" required autocomplete="off"></div>
        <div class="field" style="flex:1;min-width:min(200px,100%);margin:0"><label>${t.system.newAdminPw}</label><input name="password" type="password" required minlength="8" autocomplete="new-password" placeholder="${esc(t.system.pwPh || '')}"></div>
        <button class="btn primary" type="submit">${t.system.createAdmin}</button></form>
        <p class="tiny">${t.system.teamNoteRoot}</p>` : `<p class="tiny">${t.system.teamNoteAdmin}</p>`}</div>`, 4)}`;
  return hqShell(ctx, sess, '/system', t.shell.titles.system, inner);
}

// —— Community governance (T-35 phase 1): announcement publishing surface + report handling queue ——
// Announcements are one post with many rows (one language per row): post-level fields (region/pinned/sort/publish time/takedown time) share one transaction and one value (design section 11 F3 final).
// Regional visibility is decided at save time and computed live at display time; it is never cached on the user side (design section 11 E5).
function annStatusLabel(t, r) {
  if (!r.published_at) return t.community.stDraft;
  if (r.offline_at) return t.community.stOffline;
  return t.community.stLive;
}

function announcementsHqPage(ctx, sess) {
  const t = T(ctx);
  const rows = listAnnouncementsAdmin(ctx.db);
  const inner = `${hqErr149(ctx)}
    <div class="btnrow" style="margin-bottom:14px"><a class="btn primary" href="/community/announcements/new">${t.community.newAnn}</a></div>
    ${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${t.community.thTitle}</th><th>${t.community.thRegion}</th><th>${t.community.thStatus}</th><th>${t.community.thSort}</th><th>${t.community.thUpdated}</th><th></th></tr></thead>
    <tbody>${rows.map(r => {
      const first = annRows(ctx.db, r.id)[0] || {};
      return `<tr><td>${r.id}</td><td>${esc(first.title || '')}<span class="tiny"> · ${r.lang_n} ${t.community.langsUnit}</span></td>
      <td>${esc(r.region)}</td><td>${annStatusLabel(t, r)}</td><td>${r.pinned ? '📌 ' : ''}${r.sort}</td><td>${fmt(r.updated_at)}</td>
      <td style="white-space:nowrap"><a class="linkbtn" href="/community/announcements/${r.id}">${t.community.edit}</a></td></tr>`;
    }).join('') || `<tr><td colspan="7">${t.community.none}</td></tr>`}</tbody></table></div></div>`, 1)}`;
  return hqShell(ctx, sess, '/community/announcements', t.community.annTitle, inner);
}

function announcementFormPage(ctx, sess, id, opts148 = null) {
  const t = T(ctx);
  /* loop148-silly: opts148 carries a bounced submission back into
     the form (error line + everything typed). Before, a failed save
     redirected to the list exactly like a successful one — an empty
     announcement, or a language with a body but no title (that row
     is dropped by saveAnnouncement), silently vanished. */
  const rows = opts148?.rows || (id ? annRows(ctx.db, id) : []);
  const byLang = Object.fromEntries(rows.map(r => [r.lang, r]));
  const meta = opts148?.meta || rows[0] || { region: 'all', pinned: 0, sort: 0, published_at: null, offline_at: null };
  const draft148 = opts148 && typeof opts148.draft === 'boolean' ? opts148.draft : !meta.published_at;
  const langFields = LANGS.map(l => `<div class="field"><label>${esc(l)} · ${esc(t.community.thTitle)}</label>
    <input autocomplete="off" name="title_${l}" value="${esc(byLang[l]?.title || '')}" maxlength="200">
    <label style="margin-top:8px">${esc(l)} · ${esc(t.community.fBody || 'Body')}</label>
    <textarea name="body_${l}" rows="4" data-bw-rich-paste>${esc(byLang[l]?.body || '')}</textarea></div>`).join('');
  const regionRadio = ['all', 'cn', 'intl'].map(r =>
    `<label><input type="radio" name="region" value="${r}" ${meta.region === r ? 'checked' : ''}> ${esc(t.community['region_' + r])}</label>`).join('');
  const inner = `
    <form method="post" action="/community/announcements${id ? `/${id}` : ''}" class="card" data-bw-enter="next">
      ${opts148?.error ? `<div class="alert err">${esc(opts148.error)}</div>` : ''}
      <p class="tiny" style="margin:0 0 12px">${esc(t.community.annLangHint148 || '')}</p>
      <div class="field" style="margin-top:0"><label>${t.community.fRegion}</label><div class="bw-radio-row">${regionRadio}</div></div>
      <div class="field"><label><input type="checkbox" name="pinned" ${meta.pinned ? 'checked' : ''} style="width:auto"> ${t.community.fPinned}</label></div>
      <div class="field"><label>${t.community.fSort}</label><input autocomplete="off" name="sort" type="number" min="-100000" max="100000" step="1" inputmode="numeric" value="${meta.sort | 0}" style="max-width:140px"></div>
      <div class="field"><label><input type="checkbox" name="draft" ${draft148 ? 'checked' : ''} style="width:auto"> ${t.community.fDraft}</label></div>
      ${langFields}
      <button class="submit" type="submit">${t.community.save}</button>
    </form>
    ${id ? `<div class="card" style="margin-top:16px"><h3 class="card-t">${t.community.lifecycle}</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
      ${meta.offline_at
        ? `<form class="inline-form" method="post" action="/community/announcements/${id}/republish"><button class="btn" type="submit">${t.community.republish}</button></form>`
        : `<form class="inline-form" method="post" action="/community/announcements/${id}/offline"><button class="btn" type="submit">${t.community.offline}</button></form>`}
      ${!meta.published_at ? `<form class="inline-form" method="post" action="/community/announcements/${id}/publish"><button class="btn primary" type="submit">${t.community.publishNow}</button></form>` : ''}
      <form class="inline-form" method="post" action="/community/announcements/${id}/delete" data-bw-confirm data-confirm-danger="1" data-confirm-hold="1" data-confirm-title="${esc(t.community.confirmDelete)}" data-confirm-ok="${esc(t.community.deleteAnn)}" data-confirm-cancel="${esc(pick('chrome', ctx.lang).cancelB)}"><button class="linkbtn danger" type="submit">${t.community.deleteAnn}</button></form>
      </div>
      <p class="tiny" style="margin-top:10px">${t.community.statusNow}：${annStatusLabel(t, meta)}</p></div>` : ''}`;
  return hqShell(ctx, sess, '/community/announcements', id ? t.community.editAnn : t.community.newAnn, inner);
}

function announcementSave(ctx, sess, id) {
  const existing = id ? annRows(ctx.db, id)[0] : null;
  const rows = LANGS.map(l => ({ lang: l, title: ctx.form[`title_${l}`] || '', body: ctx.form[`body_${l}`] || '' }));
  /* loop154: pinned/draft render as bare checkboxes (value=on /
     absent=off); Boolean() read a stated 'false'/'0' as ON. Region
     garbage silently widened the audience to 'all'; sort garbage
     became 0 and out-of-range clamped. Stated values must be the
     rendered ones (validated below, bounce keeps the text). */
  const draft = ctx.form.draft === 'on';
  const metaFields = {
    region: ['all', 'cn', 'intl'].includes(ctx.form.region) ? ctx.form.region : 'all',
    pinned: ctx.form.pinned === 'on',
    sort: /^-?\d+$/.test(String(ctx.form.sort ?? '')) ? Number(ctx.form.sort) : 0,
    publishedAt: draft ? null : (existing ? existing.published_at : Date.now()),
    offlineAt: draft ? null : (existing ? existing.offline_at : null),
  };
  /* loop148-silly: a language with a body but no title used to be
     dropped silently, and an all-empty form (or any save error)
     redirected to the list indistinguishable from success. Bounce
     back into the form with everything typed still in place. */
  const bounce148 = (error) => ctx.html(200, announcementFormPage(ctx, sess, id, {
    error, rows, draft,
    meta: { region: metaFields.region, pinned: metaFields.pinned ? 1 : 0, sort: metaFields.sort,
      published_at: existing ? existing.published_at : null, offline_at: existing ? existing.offline_at : null },
  }));
  if ((ctx.form.draft !== undefined && ctx.form.draft !== 'on')
      || (ctx.form.pinned !== undefined && ctx.form.pinned !== 'on')
      || (ctx.form.region !== undefined && !['all', 'cn', 'intl'].includes(ctx.form.region))
      || (ctx.form.sort !== undefined
          && (!/^-?\d+$/.test(String(ctx.form.sort)) || Math.abs(Number(ctx.form.sort)) > 100000)))
    return bounce148(T(ctx).community.annErrSave148); /* loop154 */
  if (rows.some((r) => String(r.body || '').trim() && !String(r.title || '').trim()))
    return bounce148(T(ctx).community.annErrTitle148);
  if (!rows.some((r) => String(r.title || '').trim()))
    return bounce148(T(ctx).community.annErrEmpty148);
  let annId;
  try {
    annId = saveAnnouncement(ctx.db, id, metaFields, rows);
  } catch {
    return bounce148(T(ctx).community.annErrSave148);
  }
  audit(ctx.db, sess.email, id ? 'community_ann_update' : 'community_ann_create', `ann=${annId}; region=${metaFields.region}; draft=${draft ? 1 : 0}`);
  return ctx.redirect('/community/announcements');
}

function reportsHqPage(ctx, sess) {
  const t = T(ctx);
  const status = ['open', 'actioned', 'dismissed'].includes(ctx.query.status) ? ctx.query.status : '';
  const rows = listReports(ctx.db, status);
  const chip = (label, qs, on) => `<a class="pill ${on ? 'warn' : ''}" style="text-decoration:none" href="/community/reports${qs}">${label}</a>`;
  const inner = `
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px">
      ${chip(t.community.repAll, '', !status)} ${chip(t.community.stOpen, '?status=open', status === 'open')} ${chip(t.community.stActioned, '?status=actioned', status === 'actioned')} ${chip(t.community.stDismissed, '?status=dismissed', status === 'dismissed')}
    </div>
    ${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${t.community.thTarget}</th><th>${t.community.thReporter}</th><th>${t.community.thStatus}</th><th>${t.community.thTime}</th><th></th></tr></thead>
    <tbody>${rows.map(r => {
      const rp = r.reporter_id ? ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(r.reporter_id) : null;
      return `<tr><td>${r.id}</td><td>${esc(r.target_kind)} #${r.target_ref}</td><td>${rp ? '@' + esc(rp.handle) : '—'}</td>
      <td>${esc(t.community['st_' + r.status] || r.status)}</td><td>${fmt(r.created_at)}</td>
      <td><a class="linkbtn" href="/community/reports/${r.id}">${t.community.view}</a></td></tr>`;
    }).join('') || `<tr><td colspan="6">${t.community.none}</td></tr>`}</tbody></table></div></div>`, 1)}`;
  return hqShell(ctx, sess, '/community/reports', t.community.repTitle, inner);
}

function reportDetailPage(ctx, sess, id) {
  const t = T(ctx);
  const r = getReport(ctx.db, id);
  if (!r) return ctx.redirect('/community/reports');
  let snap = {};
  try { snap = JSON.parse(r.evidence || '{}'); } catch { snap = {}; }
  const reporter = r.reporter_id ? ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(r.reporter_id) : null;
  let current = '';
  let dmMessagesHtml = '';
  if (r.target_kind === 'post') {
    const p = getPost(ctx.db, r.target_ref);
    current = p ? (p.deleted_at ? t.community.targetDeleted : esc(p.title)) : t.community.targetGone;
  } else if (r.target_kind === 'gmsg') {
    const gm = ctx.db.prepare('SELECT * FROM group_messages WHERE id = ?').get(r.target_ref);
    current = gm ? (gm.deleted_at ? t.community.targetDeleted : esc(String(gm.body).slice(0, 160))) : t.community.targetGone;
  } else if (r.target_kind === 'dm') {
    // E2EE DM reports (phase 3): the platform has no original text, so there is no "current content" to look up — the ruling basis is only the evidence originals submitted by the reporter
    // (listed one by one below); the handling threshold follows section 9.10 (a single report = record + warning; repeated reports by multiple people are required for a ban).
    current = esc(t.community.dmCurrent);
    const authorHandle = snap.authorId ? (ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(snap.authorId)?.handle || '') : '';
    const msgs = Array.isArray(snap.messages) ? snap.messages : [];
    dmMessagesHtml = msgs.map(mm => `<div style="margin:4px 0"><span class="pill">${mm.from === 'me' ? esc(reporter ? '@' + reporter.handle : '—') : esc(authorHandle ? '@' + authorHandle : '—')}</span> ${esc(mm.body)}</div>`).join('');
  } else {
    const rep = ctx.db.prepare('SELECT * FROM forum_replies WHERE id = ?').get(r.target_ref);
    current = rep ? (rep.deleted_at ? t.community.targetDeleted : esc(String(rep.body).slice(0, 160))) : t.community.targetGone;
  }
  const authorId = snap.authorId || null;
  const authorProf = authorId ? ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(authorId) : null;
  /* loopnight93: delete-content / ban-author were one-tap forms
     with no confirm and no way back (soft-deleted content had no
     restore anywhere). Danger actions confirm; closed reports can
     restore content and reopen. */
  const btn = (action, label, cls = 'btn', danger = false) =>
    `<form class="inline-form" method="post" action="/community/reports/${r.id}/${action}"${danger ? ` data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(label)}" data-confirm-ok="${esc(label)}"` : ''}><button class="${cls}" type="submit">${label}</button></form>`;
  const inner = `
    ${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><tbody>
      <tr><th>${t.community.thTarget}</th><td>${esc(r.target_kind)} #${r.target_ref}</td></tr>
      <tr><th>${t.community.thReporter}</th><td>${reporter ? '@' + esc(reporter.handle) : '—'}</td></tr>
      <tr><th>${t.community.fReason}</th><td>${esc(r.reason || '—')}</td></tr>
      <tr><th>${t.community.fSnapshot}</th><td>${esc(snap.title || '')} ${esc(snap.excerpt || '')}</td></tr>
      ${r.target_kind === 'dm' ? `<tr><th>${t.community.fMessages}</th><td>${dmMessagesHtml || '—'}<p class="tiny mut" style="margin-top:8px">${esc(t.community.dmNote)}</p></td></tr>` : ''}
      <tr><th>${t.community.fCurrent}</th><td>${current}</td></tr>
      <tr><th>${t.community.fAuthor}</th><td>${authorProf ? '@' + esc(authorProf.handle) : (authorId ?? '—')}</td></tr>
      <tr><th>${t.community.thStatus}</th><td>${esc(t.community['st_' + r.status] || r.status)}${r.resolution ? ` · ${esc(r.resolution)}` : ''}</td></tr>
    </tbody></table></div></div>`, 0)}
    ${r.status === 'open' ? `<div class="card" style="margin-top:16px"><h3 class="card-t">${t.community.actions}</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
      ${r.target_kind === 'dm' ? '' : btn('delete-content', t.community.actDelete, 'btn', true)}
      ${authorId ? btn('ban-author', t.community.actBan, 'btn danger', true) : ''}
      ${btn('resolve', t.community.actResolve)}
      ${btn('dismiss', t.community.actDismiss, 'linkbtn')}
      </div></div>` : `<div class="card" style="margin-top:16px"><h3 class="card-t">${t.community.actions}</h3>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
      ${r.target_kind === 'dm' ? '' : btn('restore-content', t.community.actRestore)}
      ${btn('reopen', t.community.actReopen)}
      </div></div>`}`;
  return hqShell(ctx, sess, '/community/reports', `${t.community.repTitle} #${r.id}`, inner);
}

// Report handling: soft-delete keeping evidence (deleted_at + evidence snapshot kept), bans link to the user surface (users.status + session clearing,
// the same effect as a /users ban), and every step lands in audit_log (design section 5 / section 11 E2 companion).
function reportAction(ctx, sess, id, action) {
  const r = getReport(ctx.db, id);
  if (!r) return ctx.redirect('/community/reports');
  /* loopnight93: restore/reopen act on closed reports */
  if (action === 'restore-content' || action === 'reopen') {
    if (r.status === 'open') return ctx.redirect(`/community/reports/${r.id}`);
    if (action === 'restore-content' && r.target_kind !== 'dm') {
      if (r.target_kind === 'post') ctx.db.prepare('UPDATE forum_posts SET deleted_at = NULL WHERE id = ?').run(r.target_ref);
      else if (r.target_kind === 'gmsg') ctx.db.prepare('UPDATE group_messages SET deleted_at = NULL WHERE id = ?').run(r.target_ref);
      else ctx.db.prepare('UPDATE forum_replies SET deleted_at = NULL WHERE id = ?').run(r.target_ref);
      audit(ctx.db, sess.email, 'community_report_restore_content', `report=${r.id}; ${r.target_kind}=${r.target_ref}`);
    }
    if (action === 'reopen') {
      ctx.db.prepare(`UPDATE community_reports SET status = 'open', resolution = NULL, decided_by = NULL, decided_at = NULL WHERE id = ?`).run(r.id);
      audit(ctx.db, sess.email, 'community_report_reopen', `report=${r.id}`);
    }
    return ctx.redirect(`/community/reports/${r.id}`);
  }
  if (r.status !== 'open') return ctx.redirect('/community/reports');
  let snap = {};
  try { snap = JSON.parse(r.evidence || '{}'); } catch { snap = {}; }
  const now = Date.now();
  const close = (resolution) => ctx.db.prepare(`UPDATE community_reports SET status = ?, resolution = ?, decided_by = ?, decided_at = ? WHERE id = ?`)
    .run(resolution === 'dismissed' ? 'dismissed' : 'actioned', resolution, sess.email, now, r.id);
  if (action === 'delete-content') {
    if (r.target_kind === 'dm') {
      // E2EE DMs have no platform-side content to delete (ciphertext is not on the report surface): only record the evidence and close the case (section 9.10 threshold).
      close('evidence_noted');
      audit(ctx.db, sess.email, 'community_report_dm_noted', `report=${r.id}; peer=${r.target_ref}`);
      return ctx.redirect(`/community/reports/${r.id}`);
    }
    if (r.target_kind === 'post') ctx.db.prepare('UPDATE forum_posts SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?').run(now, r.target_ref);
    else if (r.target_kind === 'gmsg') ctx.db.prepare('UPDATE group_messages SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?').run(now, r.target_ref);
    else ctx.db.prepare('UPDATE forum_replies SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ?').run(now, r.target_ref);
    close('content_deleted');
    audit(ctx.db, sess.email, 'community_report_delete_content', `report=${r.id}; ${r.target_kind}=${r.target_ref}`);
  } else if (action === 'ban-author') {
    const authorId = snap.authorId;
    if (authorId) {
      ctx.db.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").run(authorId);
      ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(authorId);
      revokeAppTokens(ctx.db, { userId: authorId }); /* loopnight19: same full revocation as HQ block */
      revokeLoginTickets(ctx.db, authorId);
      revokeAllForSubject(ctx.db, ctx.cfg, `u:${authorId}`, 'community_report');
      ctx.hub?.closeUser(authorId); /* loopnight117: live socket kept room broadcasts + presence until the 60s sweep */
    }
    close('author_banned');
    audit(ctx.db, sess.email, 'community_report_ban_author', `report=${r.id}; user=${authorId ?? ''}`);
  } else if (action === 'resolve') {
    close('resolved');
    audit(ctx.db, sess.email, 'community_report_resolve', `report=${r.id}`);
  } else if (action === 'dismiss') {
    close('dismissed');
    audit(ctx.db, sess.email, 'community_report_dismiss', `report=${r.id}`);
  }
  return ctx.redirect(`/community/reports/${r.id}`);
}

// —— Community group-chat governance (phase 2): group list + group detail (member handling / message soft deletion / dissolution / ownership transfer), all landing in audit.
function groupsHqPage(ctx, sess) {
  const t = T(ctx);
  const gt = t.groupsHq;
  const rows = ctx.db.prepare(`SELECT g.*,
    (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id) AS member_n,
    (SELECT COUNT(*) FROM group_messages x WHERE x.group_id = g.id AND x.deleted_at IS NULL) AS msg_n
    FROM groups g ORDER BY g.dissolved_at IS NOT NULL, g.id`).all();
  const inner = `
    ${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${gt.thGroup}</th><th>${gt.thKind}</th><th>${gt.thOwner}</th><th>${gt.thMembers}</th><th>${gt.thMsgs}</th><th>${t.community.thStatus}</th><th></th></tr></thead>
    <tbody>${rows.map(g => {
      const owner = g.owner_user_id ? ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(g.owner_user_id) : null;
      const label = g.kind === 'official' ? g.slug : g.name;
      return `<tr><td>${g.id}</td><td>${esc(label)}</td><td>${esc(gt['kind_' + g.kind] || g.kind)}</td>
      <td>${owner ? '@' + esc(owner.handle) : '—'}</td><td>${g.member_n}</td><td>${g.msg_n}</td>
      <td>${g.dissolved_at ? esc(gt.stDissolved) : esc(gt.stActive)}</td>
      <td><a class="linkbtn" href="/community/groups/${g.id}">${t.community.view}</a></td></tr>`;
    }).join('') || `<tr><td colspan="8">${t.community.none}</td></tr>`}</tbody></table></div></div>`, 1)}`;
  return hqShell(ctx, sess, '/community/groups', gt.title, inner);
}

function groupDetailHqPage(ctx, sess, id) {
  const t = T(ctx);
  const gt = t.groupsHq;
  const g = getGroupRow(ctx.db, id);
  if (!g) return null;
  const owner = g.owner_user_id ? ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(g.owner_user_id) : null;
  const members = listGroupMembers(ctx.db, g.id);
  const msgs = ctx.db.prepare('SELECT * FROM group_messages WHERE group_id = ? ORDER BY id DESC LIMIT 50').all(g.id);
  const memberRows = members.map(mem => {
    const prof = ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(mem.user_id);
    const muted = mem.muted_until && mem.muted_until > Date.now();
    const btn = (action, label, cls = 'linkbtn') =>
      `<form class="inline-form" method="post" action="/community/groups/${g.id}/members/${mem.user_id}/${action}"><button class="${cls}" type="submit">${label}</button></form>`;
    return `<tr><td>${prof ? '@' + esc(prof.handle) : `#${mem.user_id}`}</td><td>${esc(mem.role)}</td>
      <td>${muted ? esc(gt.mutedTag) : '—'}</td><td>${fmt(mem.joined_at)}</td>
      <td style="white-space:nowrap">${mem.role !== 'owner' ? `${btn(muted ? 'unmute' : 'mute', muted ? gt.unmute : gt.mute)} ${btn('kick', gt.kick, 'linkbtn danger')} ${g.kind === 'private' ? btn('transfer', gt.transfer) : ''}` : ''}</td></tr>`; /* loopnight115: official groups have no owner; transfer button created one */
  }).join('');
  const msgRows = msgs.map(x => {
    const prof = x.user_id ? ctx.db.prepare('SELECT handle FROM community_profiles WHERE user_id = ?').get(x.user_id) : null;
    return `<tr><td>${x.id}</td><td>${prof ? '@' + esc(prof.handle) : '—'}</td>
      <td>${x.deleted_at ? esc(gt.msgDeletedTag) : esc(String(x.body).slice(0, 120))}</td><td>${fmt(x.created_at)}</td>
      <td>${!x.deleted_at ? `<form class="inline-form" method="post" action="/community/groups/${g.id}/messages/${x.id}/delete" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(gt.delMsg)}" data-confirm-ok="${esc(gt.delMsg)}"><button class="linkbtn danger" type="submit">${gt.delMsg}</button></form>` : `<form class="inline-form" method="post" action="/community/groups/${g.id}/messages/${x.id}/restore"><button class="linkbtn" type="submit">${t.community.actRestore}</button></form>`}</td></tr>`; /* loopnight93 restore */
  }).join('');
  const inner = `
    ${rv(`<div class="card"><div class="tbl-wrap"><table class="tbl"><tbody>
      <tr><th>${gt.thGroup}</th><td>${esc(g.kind === 'official' ? g.slug : g.name)} · ${esc(gt['kind_' + g.kind] || g.kind)}</td></tr>
      <tr><th>${gt.thOwner}</th><td>${owner ? '@' + esc(owner.handle) : '—'} · epoch ${g.member_epoch}</td></tr>
      <tr><th>${t.community.thStatus}</th><td>${g.dissolved_at ? esc(gt.stDissolved) : esc(gt.stActive)}</td></tr>
    </tbody></table></div>
    ${!g.dissolved_at ? `<form method="post" action="/community/groups/${g.id}/dissolve" style="margin-top:14px" data-bw-confirm data-confirm-danger="1" data-confirm-hold="1" data-confirm-title="${esc(gt.confirmDissolve)}" data-confirm-ok="${esc(gt.dissolve)}" data-confirm-cancel="${esc(pick('chrome', ctx.lang).cancelB)}"><button class="btn danger" type="submit">${gt.dissolve}</button></form>` : ''}
    </div>`, 0)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${gt.membersT}（${members.length}）</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>${gt.thMember}</th><th>${gt.thRole}</th><th>${gt.thMute}</th><th>${gt.thJoined}</th><th></th></tr></thead>
      <tbody>${memberRows || `<tr><td colspan="5">${t.community.none}</td></tr>`}</tbody></table></div></div>`, 1)}
    ${rv(`<div class="card" style="margin-top:16px"><h3 class="card-t">${gt.msgsT}</h3>
      <div class="tbl-wrap"><table class="tbl"><thead><tr><th>ID</th><th>${gt.thMember}</th><th>${gt.thBody}</th><th>${t.community.thTime}</th><th></th></tr></thead>
      <tbody>${msgRows || `<tr><td colspan="5">${t.community.none}</td></tr>`}</tbody></table></div></div>`, 2)}`;
  return hqShell(ctx, sess, '/community/groups', `${gt.title} #${g.id}`, inner);
}

function groupHqAction(ctx, sess, m, action) {
  const gid = Number(m[1]);
  const g = getGroupRow(ctx.db, gid);
  if (!g) return ctx.redirect('/community/groups');
  if (action === 'dissolve') {
    if (dissolveGroup(ctx.db, gid)) {
      audit(ctx.db, sess.email, 'community_group_dissolve', `group=${gid}`);
      /* loopnight115: members in the room were never told — live
         composer, presence and polling kept running against a
         dissolved group until every send bounced 'gone'. */
      for (const mem of listGroupMembers(ctx.db, gid)) {
        ctx.hub?.evict(gid, mem.user_id, 'gone');
        ctx.hub?.notifyUser(mem.user_id, { type: 'member', groupId: gid, event: 'gone', userId: mem.user_id });
      }
    }
    return ctx.redirect(`/community/groups/${gid}`);
  }
  return ctx.redirect(`/community/groups/${gid}`);
}
function groupHqMemberAction(ctx, sess, m) {
  const gid = Number(m[1]); const target = Number(m[2]); const action = m[3];
  try {
    if (action === 'kick') { kickGroupMember(ctx.db, gid, sess.admin_id || 0, target, { hq: true }); ctx.hub?.evict(gid, target, 'kicked'); ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'kicked', userId: target }); }
    /* loopnight115: HQ mute/unmute/transfer told nobody live (same
       gap as the member surface). */
    else if (action === 'mute') { muteGroupMember(ctx.db, gid, 0, target, Date.now() + 24 * 3600 * 1000, { hq: true }); ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'muted', userId: target }); }
    else if (action === 'unmute') { muteGroupMember(ctx.db, gid, 0, target, null, { hq: true }); ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'unmuted', userId: target }); }
    else if (action === 'transfer') {
      const prevOwner115 = getGroupRow(ctx.db, gid)?.owner_user_id;
      transferOwnership(ctx.db, gid, target);
      ctx.hub?.notifyUser(target, { type: 'member', groupId: gid, event: 'role', userId: target });
      if (prevOwner115 && prevOwner115 !== target) ctx.hub?.notifyUser(prevOwner115, { type: 'member', groupId: gid, event: 'role', userId: prevOwner115 });
    }
    audit(ctx.db, sess.email, `community_group_member_${action}`, `group=${gid}; user=${target}`);
  } catch { /* when the target state does not fit, silently return to the detail page and leak nothing */ }
  return ctx.redirect(`/community/groups/${gid}`);
}
function groupHqMessageDelete(ctx, sess, m, restore = false) {
  const gid = Number(m[1]); const mid = Number(m[2]);
  const info = restore
    ? ctx.db.prepare('UPDATE group_messages SET deleted_at = NULL WHERE id = ? AND group_id = ? AND deleted_at IS NOT NULL').run(mid, gid)
    : ctx.db.prepare('UPDATE group_messages SET deleted_at = COALESCE(deleted_at, ?) WHERE id = ? AND group_id = ?').run(Date.now(), mid, gid);
  if (Number(info.changes)) audit(ctx.db, sess.email, restore ? 'community_group_msg_restore' : 'community_group_msg_delete', `group=${gid}; msg=${mid}`);
  return ctx.redirect(`/community/groups/${gid}`);
}

// loopfix8: per-admin TOTP failure lock + used-counter anti-replay.
// The IP bucket in server.js is the outer layer; this is per admin, so
// rotating IPs does not reset it, and a captured code cannot be
// replayed inside its validity window. 5 failures lock 15 minutes;
// a correct code during the lock is refused the same as a bad one.
export function attemptHqTotp(db, admin, code, now = Date.now()) {
  if (!admin || !admin.totp_secret) return { ok: false, error: 'bad' };
  if (Number(admin.totp_locked_until) > now) return { ok: false, error: 'locked' };
  const counter = verifyTotpCounter(admin.totp_secret, code, now);
  if (counter !== null) {
    // Atomic claim of the counter: a concurrent replay loses here.
    const claimed = db.prepare(
      'UPDATE hq_admins SET totp_last_counter = ?, totp_fail_count = 0, totp_locked_until = 0 WHERE id = ? AND (totp_last_counter IS NULL OR totp_last_counter < ?)'
    ).run(counter, admin.id, counter);
    if (Number(claimed.changes) === 1) return { ok: true };
    // Replay of an already-used counter counts as a failure below.
  }
  /* loopnight30: increment from the stored value, not the caller's
     snapshot — parallel attempts each read fail_count=0 and wrote
     1, so the 5-failure lock could be outrun by concurrency. */
  db.prepare('UPDATE hq_admins SET totp_fail_count = COALESCE(totp_fail_count, 0) + 1 WHERE id = ?').run(admin.id);
  const fails = Number(db.prepare('SELECT totp_fail_count FROM hq_admins WHERE id = ?').get(admin.id)?.totp_fail_count) || 0;
  if (fails >= 5) {
    db.prepare('UPDATE hq_admins SET totp_fail_count = 0, totp_locked_until = ? WHERE id = ?')
      .run(now + 15 * 60 * 1000, admin.id);
    return { ok: false, error: 'locked' };
  }
  return { ok: false, error: 'bad' };
}

// IP allowlist (optional): effective only when hqIpAllowlist is non-empty (behind a reverse proxy, the deployment side must guarantee the trusted header; unconfigured means disabled, avoiding self-lockout)
function ipAllowed(ctx) {
  const list = ctx.cfg.hqIpAllowlist || [];
  if (!list.length) return true;
  return list.includes(ctx.ip);
}

export const hqRoutes = [
  ['GET', /^\/$/, (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden');
    const sess = getHqSession(ctx);
    if (!sess) return ctx.html(200, loginPage(ctx, ctx.query.error ? T(ctx).login.errBad : ''));
    if (sess.stage !== 'full') return ctx.redirect('/2fa');
    return ctx.html(200, dashboardPage(ctx, sess));
  }],
  ['GET', /^\/2fa$/, (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden'); /* loopnight30 */
    const sess = getHqSession(ctx);
    if (!sess) return ctx.redirect('/');
    if (sess.stage === 'full') return ctx.redirect('/');
    return ctx.html(200, twofaPage(ctx, sess, ctx.query.error ? T(ctx).twofa.errBad : ''));
  }],
  ['POST', /^\/login$/, async (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden');
    const email = normalizeEmailInput(ctx.form.email); /* loopnight30/43 */
    const admin = ctx.db.prepare('SELECT * FROM hq_admins WHERE email = ?').get(email);
    const pwOk = await verifyPasswordAsync(String(ctx.form.password || ''), admin?.password_hash || DUMMY_PASSWORD_HASH); /* loopnight16 */
    if (!admin || !pwOk) {
      audit(ctx.db, 'hq', 'login_fail', email);
      return ctx.redirect('/?error=bad');
    }
    if (!admin.totp_secret) {
      const secret = newTotpSecret();
      ctx.db.prepare('UPDATE hq_admins SET totp_secret = ? WHERE id = ?').run(secret, admin.id);
      admin.totp_secret = secret;
    }
    startHqSession(ctx, admin);
    audit(ctx.db, admin.email, 'login', 'hq');
    return ctx.redirect('/2fa');
  }],
  // One-time web initialization (T-30): a root exists -> 404, permanently closed; window not open -> GET shows the explainer page / POST 403.
  // Validation follows the same policy as the CLI (email regex, password >= 10 characters); on success it follows exactly the sign-in flow's first-login path
  // (generate a TOTP secret -> issue a bind-stage session -> jump to the existing binding page); abandoning midway is taken over by the /login first-login flow.
  ['GET', /^\/init$/, (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden');
    if (rootExists(ctx.db)) return ctx.notFound();
    if (!initWindowOpen(ctx.cfg)) return ctx.html(200, initClosedPage(ctx));
    const t = T(ctx);
    const err = { email: t.init.errEmail, password: t.init.errPassword, mismatch: t.init.errMismatch, taken: t.init.errTaken }[ctx.query.error] || '';
    return ctx.html(200, initPage(ctx, err));
  }],
  ['POST', /^\/init$/, (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden');
    const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
    const password = String(ctx.form.password || '');
    const confirm = String(ctx.form.confirm || '');
    const done = (result) => audit(ctx.db, email || 'hq', 'hq_root_init_web', `ip=${ctx.ip}; result=${result}`);
    if (rootExists(ctx.db)) { done('fail:root_exists'); return ctx.notFound(); }
    if (!initWindowOpen(ctx.cfg)) { done('fail:window_closed'); return ctx.text(403, 'Forbidden'); }
    if (!emailOk(email)) { done('fail:bad_email'); return ctx.redirect('/init?error=email'); } /* loopnight43 */
    if (password.length < 10) { done('fail:weak_password'); return ctx.redirect('/init?error=password'); }
    if (password !== confirm) { done('fail:mismatch'); return ctx.redirect('/init?error=mismatch'); }
    let admin;
    try { admin = createRootAdmin(ctx.db, email, password); }
    catch (e) {
      if (e.message === 'email_exists') { done('fail:email_exists'); return ctx.redirect('/init?error=taken'); }
      if (e.message === 'root_exists') { done('fail:root_exists'); return ctx.notFound(); }
      throw e;
    }
    const row = ctx.db.prepare('SELECT * FROM hq_admins WHERE id = ?').get(admin.id);
    if (!row.totp_secret) {
      const secret = newTotpSecret();
      ctx.db.prepare('UPDATE hq_admins SET totp_secret = ? WHERE id = ?').run(secret, row.id);
      row.totp_secret = secret;
    }
    startHqSession(ctx, row);
    done('ok');
    return ctx.redirect('/2fa');
  }],
  ['POST', /^\/2fa$/, (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden'); /* loopnight30 */
    const sess = getHqSession(ctx);
    if (!sess) return ctx.redirect('/');
    /* loopnight30: an already-full session re-posting /2fa burned
       TOTP counters and could lock the admin out from inside. */
    if (sess.stage === 'full') return ctx.redirect('/');
    const admin = ctx.db.prepare('SELECT * FROM hq_admins WHERE id = ?').get(sess.admin_id);
    const attempt = attemptHqTotp(ctx.db, admin, String(ctx.form.code || ''));
    if (!attempt.ok) {
      audit(ctx.db, admin.email, '2fa_fail', attempt.error);
      return ctx.redirect('/2fa?error=bad');
    }
    ctx.db.prepare("UPDATE hq_sessions SET stage = 'full' WHERE id = ?").run(sess.sid);
    if (!admin.totp_bound) ctx.db.prepare('UPDATE hq_admins SET totp_bound = 1 WHERE id = ?').run(admin.id);
    audit(ctx.db, admin.email, '2fa_ok', 'hq');
    return ctx.redirect('/');
  }],
  ['POST', /^\/logout$/, (ctx) => {
    const token = ctx.cookies[HQ_COOKIE];
    if (token) ctx.db.prepare('DELETE FROM hq_sessions WHERE token_hash = ?').run(sha256hex(token));
    ctx.setCookie(HQ_COOKIE, '', -1);
    return ctx.redirect('/');
  }],
  // —— Modules page ——
  ['GET', /^\/users$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, usersPage(ctx, s)); }],
  ['GET', /^\/providers$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, providersPage(ctx, s)); }],
  ['GET', /^\/providers\/balance$/, async (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const r = await fetchUpstreamBalance(ctx.db, ctx.cfg, ctx.fetch);
    const fields = {};
    if (r.ok) { const f = flatten(r.balance); delete f.__n; Object.assign(fields, f); }
    return ctx.html(200, providersPage(ctx, s, r.ok ? { ok: true, fields } : { ok: false, error: r.error }));
  }],
  // Save endpoint for provider card-wall drag ordering (T-68): accepts only an id list; the server sanitizes it against the current directory's
  // legal id set (unknown/duplicates removed, missing appended at the end) and writes the settings key hqProviderOrder.
  ['POST', /^\/providers\/order$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const valid = catalogEntries(ctx).map(e => e.id);
    /* loop157: stated garbage/partial/duplicate lists were
       silently rewritten into a full order behind ok:true. The
       client posts the exact permutation and rolls back on
       non-ok; anything else refuses and writes nothing. */
    const posted = String(ctx.form.order || '').split(',').map(x => x.trim());
    if (posted.length !== valid.length || new Set(posted).size !== posted.length
        || posted.some(x => !valid.includes(x)))
      return ctx.json(400, { ok: false, error: 'invalid_order' });
    const merged = posted;
    setSetting(ctx.db, 'hqProviderOrder', merged.join(','), s.email);
    ctx.cfg.hqProviderOrder = merged.join(',');
    audit(ctx.db, s.email, 'providers_reorder', merged.join(','));
    return ctx.json(200, { ok: true, order: merged });
  }],
  ['GET', /^\/settings$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, settingsPage(ctx, s, ctx.query.saved === '1', String(ctx.query.hkerr || ''), String(ctx.query.boterr || ''))); }],
  ['POST', /^\/settings$/, async (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    /* loop154: toggle switches and clear-secret checkboxes render
       value=1 / absent=off. A stated garbage toggle was stored raw
       (apply reads !=='1' as OFF) behind saved=1, and ANY truthy
       clear_<key> — '0' and 'false' included — cleared the secret.
       Refuse the whole save before anything writes. */
    for (const def154 of SETTING_DEFS) {
      /* loop155: numeric steppers/sliders render an integer in range
         (or '' = default); a stated garbage/fraction/below-min/
         out-of-range value was silently skipped or floored behind
         saved=1 while sibling fields wrote. Same whole-save refusal. */
      const raw155 = def154.numeric && ctx.form[def154.key] !== undefined
        ? String(ctx.form[def154.key]).trim() : '';
      const n155 = Number(raw155);
      if ((def154.toggle && ctx.form[def154.key] !== undefined && ctx.form[def154.key] !== '1')
          || (def154.secret && ctx.form[`clear_${def154.key}`] !== undefined
              && ctx.form[`clear_${def154.key}`] !== '1')
          || (raw155 !== '' && (!Number.isInteger(n155) || n155 < (def154.numMin ?? 1)
              || (def154.numRange && (n155 < def154.numRange[0] || n155 > def154.numRange[1])))))
        return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys');
    }
    // Telegram 机器人 token 先行核对（T1 批）：新提交的 token 向 Telegram
    // getMe 核对用户名，对不上/无效/连不上都不落库（从表单摘掉该字段，
    // 其余字段照常保存），核对结果写状态行并审计（只记结论不记令牌）。
    const botErrors = [];
    for (const bot of TG_BOT_DEFS) {
      const submitted = String(ctx.form[bot.tokenKey] || '').trim();
      if (!submitted || submitted === getSetting(ctx.db, bot.tokenKey)) continue;
      const r = await checkBotToken(ctx.fetch || fetch, submitted);
      const rec = { at: Date.now(), ok: false };
      if (r.ok && bot.usernames.includes(r.username.toLowerCase())) { rec.ok = true; rec.username = r.username; }
      else if (r.ok) { rec.error = 'mismatch'; rec.username = r.username; }
      else rec.error = r.error;
      writeBotCheck(ctx, bot.checkKey, rec, s.email);
      audit(ctx.db, s.email, 'tg_bot_token_check', `${bot.key}:${rec.ok ? 'ok' : rec.error}`);
      if (!rec.ok) { delete ctx.form[bot.tokenKey]; botErrors.push(bot.key); }
    }
    const changed = [];
    const valueChanges = [];
    // When a switch field is unchecked the form does not submit the key — missing means '0', or it could never be turned off (T-72 F6 wiring).
    for (const def of SETTING_DEFS) if (def.toggle && ctx.form[def.key] === undefined) ctx.form[def.key] = '0';
    for (const def of SETTING_DEFS) {
      if (def.secret) {
        if (ctx.form[`clear_${def.key}`]) { setSetting(ctx.db, def.key, '', s.email); changed.push(`${def.key}:clear`); }
        else if (String(ctx.form[def.key] || '').trim()) { setSetting(ctx.db, def.key, String(ctx.form[def.key]).trim(), s.email); changed.push(`${def.key}:set`); }
      } else if (ctx.form[def.key] !== undefined) {
        const raw = String(ctx.form[def.key]).trim();
        if (def.numeric && raw !== '') {
          const n = Number(raw);
          if (!Number.isFinite(n) || n < (def.numMin ?? 1)) continue; // invalid numeric parameters are not persisted; the original value is kept (T-144 B5: def.numMin allows the one zero-legal field)
          // Range-locked parameters (def.numRange): an out-of-range value is rejected
          // for this field only — the stored value stands and the rest of the form still saves.
          if (def.numRange && (n < def.numRange[0] || n > def.numRange[1])) { changed.push(`${def.key}:rejected`); continue; }
          if (def.auditValues) { const old = getSetting(ctx.db, def.key); if (old !== String(Math.floor(n))) valueChanges.push([def.key, old, String(Math.floor(n))]); }
          setSetting(ctx.db, def.key, String(Math.floor(n)), s.email);
          changed.push(`${def.key}:value`);
          continue;
        }
        setSetting(ctx.db, def.key, raw, s.email);
        changed.push(`${def.key}:value`);
      }
    }
    applyDbSettings(ctx.db, ctx.cfg);
    // T4 下发桥：机器人配置（token/启用位）随本次保存写出到网关配置文件，
    // 两网关进程的监管器据此热启停/热换（写失败只记日志不挡保存）。
    writeGatewayConfig(ctx.cfg, (k, m) => console.log(`[hq] ${k}: ${m}`));
    audit(ctx.db, s.email, 'settings_update', changed.join(',')); // record only keys and actions, never values
    // Non-secret operational parameters flagged auditValues carry their old->new values in a dedicated row
    // (so the before/after of every such change stays reconstructible).
    for (const [key, oldV, newV] of valueChanges) audit(ctx.db, s.email, `${key}_update`, `${oldV || '∅'}->${newV}`);
    return ctx.redirect(botErrors.length ? `/settings?saved=1&boterr=${botErrors.join(',')}` : '/settings?saved=1');
  }],
  // —— Hosted model-key pool mutations (2026-11-18): each writes the whole pool row,
  // re-applies settings into cfg, and audits ids/providers only — never key material.
  ['POST', /^\/settings\/hosted-keys$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const v = hostedKeyFormValues(ctx, null);
    if (v.error === 'invalid') return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    if (v.error) return ctx.redirect(`/settings?hkerr=${v.error}#g-hostedkeys`);
    const entries = loadHostedPool(ctx.db);
    entries.push({ id: randomBytes(6).toString('hex'), ...v.entry });
    settlePoolDefault(entries, v.entry.isDefault ? entries[entries.length - 1].id : null);
    saveHostedPool(ctx, s, entries, `add:${v.entry.provider}`);
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  ['POST', /^\/settings\/hosted-keys\/([A-Za-z0-9_-]+)\/update$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const entries = loadHostedPool(ctx.db);
    const cur = entries.find((e) => e.id === m[1]);
    if (!cur) return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    const v = hostedKeyFormValues(ctx, cur);
    if (v.error === 'invalid') return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    if (v.error) return ctx.redirect(`/settings?hkerr=${v.error}#g-hostedkeys`);
    Object.assign(cur, v.entry);
    settlePoolDefault(entries, v.entry.isDefault ? cur.id : null);
    saveHostedPool(ctx, s, entries, `update:${cur.id}:${cur.provider}`);
    // Editing an entry is the operator's repair act (design §5.4): its
    // health verdict is cleared so a fixed key re-enters rotation at once.
    clearPoolEntryHealth(ctx.db, cur.id);
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  ['POST', /^\/settings\/hosted-keys\/([A-Za-z0-9_-]+)\/delete$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const pool149 = loadHostedPool(ctx.db);
    if (!pool149.some((e) => e.id === m[1])) return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    const entries = pool149.filter((e) => e.id !== m[1]);
    saveHostedPool(ctx, s, entries, `delete:${m[1]}`);
    deletePoolEntryStats(ctx.db, m[1]); // health + usage rows die with the entry
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  // Pool order IS priority (T-169): move swaps neighbours in the stored
  // array; primary hoists an entry to the head of its own band.
  ['POST', /^\/settings\/hosted-keys\/([A-Za-z0-9_-]+)\/move$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const entries = loadHostedPool(ctx.db);
    const i = entries.findIndex((e) => e.id === m[1]);
    /* loop156: dir renders -1/1 only (failover-on shape); a stated
       garbage or absent dir silently moved the entry down. */
    if (ctx.form.dir !== '-1' && ctx.form.dir !== '1')
      return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys');
    const dir = ctx.form.dir === '-1' ? -1 : 1;
    const j = i + dir;
    if (!(i >= 0 && j >= 0 && j < entries.length)) return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    [entries[i], entries[j]] = [entries[j], entries[i]];
    saveHostedPool(ctx, s, entries, `move:${m[1]}:${dir}`);
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  ['POST', /^\/settings\/hosted-keys\/([A-Za-z0-9_-]+)\/primary$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const entries = loadHostedPool(ctx.db);
    const i = entries.findIndex((e) => e.id === m[1]);
    if (i < 0) return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    if (i > 0) {
      const band = entries[i].band;
      const head = entries.findIndex((e) => e.band === band);
      const [entry] = entries.splice(i, 1);
      entries.splice(head, 0, entry);
      saveHostedPool(ctx, s, entries, `primary:${m[1]}`);
    }
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  ['POST', /^\/settings\/hosted-keys\/([A-Za-z0-9_-]+)\/recover$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    if (!loadHostedPool(ctx.db).some((e) => e.id === m[1])) return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    clearPoolEntryHealth(ctx.db, m[1]);
    audit(ctx.db, s.email, 'hosted_keys_update', `recover:${m[1]}`);
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  ['POST', /^\/settings\/hosted-keys\/failover$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    /* loop152: the form always posts hidden on=0/1; a missing or
       garbage on silently switched failover OFF and redirected
       saved=1. Refuse with the existing invalid line, no write. */
    if (ctx.form.on !== '1' && ctx.form.on !== '0') return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys');
    setSetting(ctx.db, 'hostedPoolFailover', ctx.form.on === '1' ? '1' : '0', s.email);
    applyDbSettings(ctx.db, ctx.cfg);
    audit(ctx.db, s.email, 'hosted_keys_update', `failover:${ctx.form.on === '1' ? 'on' : 'off'}`);
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  // Model-list fetch for the pool form (design §6.1): JSON in/out; the key
  // (form-supplied, or the stored key of entryId when the field is blank)
  // is used for this one vendor call and never stored or logged.
  ['POST', /^\/settings\/hosted-keys\/models$/, async (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const body = ctx.form || {}; // readBody merges JSON bodies into ctx.form
    const provider = String(body.provider || '');
    if (!HOSTED_MODEL_PROVIDERS.includes(provider)) return ctx.json(200, { ok: false });
    let key = String(body.key || '').trim();
    if (!key && body.entryId) {
      const cur = loadHostedPool(ctx.db).find((e) => e.id === String(body.entryId));
      if (cur) key = cur.key;
    }
    if (!key && provider !== 'ollama') return ctx.json(200, { ok: false });
    const r = await fetchHostedModels({ provider, baseUrl: String(body.baseUrl || ''), key });
    return ctx.json(200, r.ok ? { ok: true, models: r.models, caps147: r.caps147, bad147: r.bad147 } : { ok: false }); /* loop147 */
  }],
  ['POST', /^\/settings\/hosted-keys\/([A-Za-z0-9_-]+)\/default$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const entries = loadHostedPool(ctx.db);
    if (!entries.some((e) => e.id === m[1])) return ctx.redirect('/settings?hkerr=errInvalid149#g-hostedkeys'); /* loop149 */
    settlePoolDefault(entries, m[1]);
    saveHostedPool(ctx, s, entries, `default:${m[1]}`);
    return ctx.redirect('/settings?saved=1#g-hostedkeys');
  }],
  // —— 秘书模式 per-用户急停/恢复（产品化批 §四）：经网关内部面落
  // bizcfg.stopped；急停先行、通知随后（用户下次用 /biz 时看到暂停话术）。
  // loop120: uid must be a real user row (the pick-list's own set) and
  // the audit/saved receipt only lands when the gateway actually
  // accepted — a hand-crafted or stale uid no longer fakes success.
  ['POST', /^\/settings\/biz-stop$/, async (ctx) => bizStopRoute120(ctx, true)],
  ['POST', /^\/settings\/biz-resume$/, async (ctx) => bizStopRoute120(ctx, false)],
  ['GET', /^\/shop$/, (ctx) => { const s = fullSess(ctx); if (!s) return;
    const tp149 = T(ctx).products; /* loop149: was raw ?msg echoed in a green ok box */
    const msg149 = { invalid: tp149.errInvalid149, price: tp149.errPrice149, category: tp149.errCategory149, gone: tp149.errGone149 }[ctx.query.msg] || '';
    return ctx.html(200, hqShopPage(ctx, s, msg149, Boolean(msg149))); }],
  ['POST', /^\/shop\/products$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    /* loop154: f_req_<i> renders value=1; a stated garbage value
       silently made the buyer field optional. */
    if ([0, 1, 2, 3].some(i => ctx.form[`f_req_${i}`] !== undefined && ctx.form[`f_req_${i}`] !== '1'))
      return ctx.redirect('/shop?msg=invalid');
    const rows = [0, 1, 2, 3].map(i => ({ name: ctx.form[`f_name_${i}`], label: ctx.form[`f_label_${i}`], type: ctx.form[`f_type_${i}`], required: ctx.form[`f_req_${i}`] === '1' }));
    const spec = buildFieldSpec(rows);
    const name = String(ctx.form.name || '').trim();
    const price = String(ctx.form.price ?? '').trim() === '' ? NaN : Number(ctx.form.price); /* loop149: Number('')===0 created a free product */
    const currency119 = String(ctx.form.currency || '').trim().toUpperCase() || 'USDT'; /* loop119: only USDT/USD can ever be paid */
    if (!spec.ok || !name || !Number.isFinite(price) || price < 0 || !['USDT', 'USD'].includes(currency119)) return ctx.redirect('/shop?msg=invalid');
    /* loop155: category radios render ''/known keys; a stated garbage
       value silently created the product uncategorised (the category
       endpoint already refuses it, loop149). */
    if (ctx.form.category && !isCategory(ctx.form.category)) return ctx.redirect('/shop?msg=invalid');
    const category = isCategory(ctx.form.category) ? String(ctx.form.category) : '';
    ctx.db.prepare(`INSERT INTO products (source, name, description, price, currency, fulfillment, required_fields, category, created_at, updated_at)
      VALUES ('local', ?, ?, ?, ?, 'manual', ?, ?, ?, ?)`)
      .run(name, String(ctx.form.description || '').trim(), price, currency119, JSON.stringify(spec.spec), category, Date.now(), Date.now());
    audit(ctx.db, s.email, 'product_create', name);
    return ctx.redirect('/shop');
  }],
  ['POST', /^\/shop\/products\/(\d+)\/category$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const cat = String(ctx.form.category || '');
    if (!(cat === '' || isCategory(cat))) return ctx.redirect('/shop?msg=category'); /* loop149 */
    const info149 = ctx.db.prepare('UPDATE products SET category = ?, updated_at = ? WHERE id = ?').run(cat, Date.now(), Number(m[1]));
    if (!info149.changes) return ctx.redirect('/shop?msg=gone'); /* loop149 */
    audit(ctx.db, s.email, 'product_category', `${m[1]}=${cat}`);
    return ctx.redirect('/shop');
  }],
  ['GET', /^\/shop\/i18n$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, hqShopI18nPage(ctx, s, ctx.query.msg === 'invalid' ? T(ctx).products.errI18n149 : '')); }], /* loop149 */
  ['GET', /^\/shop\/i18n\/edit$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const html = hqShopI18nEditPage(ctx, s);
    return html ? ctx.html(200, html) : ctx.redirect('/shop/i18n');
  }],
  ['POST', /^\/shop\/i18n\/edit$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const p = getProduct(ctx.db, Number(ctx.form.product));
    const lang = LANGS.includes(String(ctx.form.lang || '')) ? String(ctx.form.lang) : null;
    if (!(p && lang)) return ctx.redirect('/shop/i18n?msg=invalid'); /* loop149 */
    upsertProductI18n(ctx.db, p, lang, { name: ctx.form.name, description: ctx.form.description, howToUse: ctx.form.how_to_use, afterSaleNote: ctx.form.after_sale_note }, s.email);
    audit(ctx.db, s.email, 'product_i18n', `${p.id}/${lang}`);
    return ctx.redirect('/shop/i18n');
  }],
  ['POST', /^\/shop\/products\/buff$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const name = String(ctx.form.name || '').trim();
    const price = String(ctx.form.price ?? '').trim() === '' ? NaN : Number(ctx.form.price); /* loop149 */
    const currency119 = String(ctx.form.currency || '').trim().toUpperCase() || 'USDT'; /* loop119 */
    if (!name || !Number.isFinite(price) || price < 0 || !['USDT', 'USD'].includes(currency119)) return ctx.redirect('/shop?msg=invalid');
    ctx.db.prepare(`INSERT INTO products (source, name, description, price, currency, fulfillment, required_fields, created_at, updated_at)
      VALUES ('local', ?, ?, ?, ?, 'buff', ?, ?, ?)`)
      .run(name, String(ctx.form.description || '').trim(), price, currency119, JSON.stringify(BUFF_PRODUCT_FIELDS), Date.now(), Date.now());
    audit(ctx.db, s.email, 'product_create_buff', name);
    return ctx.redirect('/shop');
  }],
  ['POST', /^\/shop\/products\/(\d+)\/price$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const price = String(ctx.form.price ?? '').trim() === '' ? NaN : Number(ctx.form.price); /* loop149: clearing the box set price 0 */
    if (!(Number.isFinite(price) && price >= 0)) return ctx.redirect('/shop?msg=price');
    // A hand-set price is final (T-117 design section 2.2): the product leaves formula pricing for good.
    const info149 = ctx.db.prepare("UPDATE products SET price = ?, price_mode = 'manual', updated_at = ? WHERE id = ?").run(price, Date.now(), Number(m[1]));
    if (!info149.changes) return ctx.redirect('/shop?msg=gone'); /* loop149 */
    audit(ctx.db, s.email, 'product_price', m[1]);
    return ctx.redirect('/shop');
  }],
  // Recompute formula prices (T-117 design section 6.2; formula unified by owner ruling 2026-11-23):
  // only Bunny products still on price_mode='auto' move; hand-priced and TunVN products are never
  // touched. The recomputation uses the ONE pull rule (pullPriceFor: cost x 1.075, ceil-cent, never
  // below cost) — the same formula the catalog pull and the import door apply — so this button can
  // no longer reprice the shelf onto the retired Bunny tiered formula.
  ['POST', /^\/shop\/products\/reprice$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    let n = 0;
    for (const p of listProducts(ctx.db)) {
      if (p.source !== 'api' || p.upstream_provider !== 'bunny' || p.price_mode !== 'auto' || p.cost_price == null) continue;
      const costUsd = costToUsdt(p.cost_price, p.cost_currency || 'USD', null);
      const next = costUsd == null ? null : pullPriceFor(costUsd);
      if (next != null && next !== p.price) { ctx.db.prepare('UPDATE products SET price = ?, updated_at = ? WHERE id = ?').run(next, Date.now(), p.id); n++; }
    }
    audit(ctx.db, s.email, 'product_reprice', String(n));
    return ctx.redirect('/shop');
  }],
  // Source binding management (T-117 design section 2.4): promote a secondary source to the fulfillment
  // binding, or unbind a source. Unbinding the last source takes the product off sale — it could no longer
  // be fulfilled — and the mirror columns clear with the map.
  ['POST', /^\/shop\/products\/(\d+)\/sources\/([a-z]+)\/promote$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const p = getProduct(ctx.db, m[1]);
    const src = p && listProductSources(ctx.db, p.id).find(r => r.provider === m[2]);
    if (!src) return ctx.redirect('/shop?msg=gone'); /* loop149 */
    upsertProductSource(ctx.db, p.id, { provider: src.provider, upstreamId: src.upstream_id, upstreamName: src.upstream_name || '', role: 'primary', costUsdt: src.cost_snapshot, costNative: src.cost_native, costCurrency: src.cost_currency || '' });
    audit(ctx.db, s.email, 'product_source_promote', `${p.id}:${src.provider}`);
    return ctx.redirect('/shop');
  }],
  ['POST', /^\/shop\/products\/(\d+)\/sources\/([a-z]+)\/remove$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const p = getProduct(ctx.db, m[1]);
    if (!p || !productSources(ctx.db, p).some(x => x.provider === m[2])) return ctx.redirect('/shop?msg=gone'); /* loop149 */
    const left = removeProductSource(ctx.db, p.id, m[2]);
    if (!left.length && p.status === 'on') ctx.db.prepare("UPDATE products SET status = 'off', updated_at = ? WHERE id = ?").run(Date.now(), p.id);
    audit(ctx.db, s.email, 'product_source_remove', `${p.id}:${m[2]}`);
    return ctx.redirect('/shop');
  }],
  ['POST', /^\/shop\/products\/(\d+)\/toggle$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const p = getProduct(ctx.db, m[1]);
    if (!p) return ctx.redirect('/shop?msg=gone'); /* loop149 */
    /* loop156: desired-state like user block — the bare flip put a
       double-submitted / stale-tab product back on sale. Absent
       keeps the legacy flip; stated garbage refuses; a same-state
       repeat is a no-op. */
    if (ctx.form.next !== undefined && ctx.form.next !== 'on' && ctx.form.next !== 'off')
      return ctx.redirect('/shop?msg=invalid');
    const next156 = ctx.form.next || (p.status === 'on' ? 'off' : 'on');
    if (next156 !== p.status) {
      ctx.db.prepare('UPDATE products SET status = ?, updated_at = ? WHERE id = ?').run(next156, Date.now(), p.id); audit(ctx.db, s.email, 'product_toggle', m[1]);
    }
    return ctx.redirect('/shop');
  }],
  ['POST', /^\/shop\/products\/(\d+)\/delete$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const p = getProduct(ctx.db, m[1]);
    if (p && p.source === 'api') {
      // API products are unbound, never hard-deleted (T-117 design section 6.1): the row and its order
      // references stay; bindings, mirror and sale status go, and the row continues as a manual product.
      ctx.db.prepare('DELETE FROM product_source_map WHERE product_id = ?').run(p.id);
      ctx.db.prepare(`UPDATE products SET source = 'local', fulfillment = 'manual', status = 'off', upstream_id = NULL,
        upstream_provider = NULL, upstream_name = NULL, updated_at = ? WHERE id = ?`).run(Date.now(), p.id);
      audit(ctx.db, s.email, 'product_unbind', m[1]);
    } else if (p) {
      ctx.db.prepare('DELETE FROM product_source_map WHERE product_id = ?').run(p.id);
      ctx.db.prepare('DELETE FROM products WHERE id = ?').run(p.id);
      audit(ctx.db, s.email, 'product_delete', m[1]);
    } else return ctx.redirect('/shop?msg=gone'); /* loop149 */
    return ctx.redirect('/shop');
  }],
  ['GET', /^\/shop\/upstream$/, async (ctx) => { const s = fullSess(ctx); if (!s) return;
    const tu149 = T(ctx).upstream; /* loop149 */
    const msg149 = { invalid: tu149.errInvalid149, dup: tu149.errDup149, attach: tu149.errAttach149, attached: tu149.okAttach149 }[ctx.query.msg] || '';
    return ctx.html(200, await hqUpstreamPage(ctx, s, msg149, Boolean(msg149) && ctx.query.msg !== 'attached')); }],
  ['POST', /^\/shop\/upstream\/import$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    // Multi-upstream import (legacy posts without a provider field are TunVN imports). The provider must be
    // configured right now — the import page only renders sections for configured providers, and a stale form
    // submitted after a key was cleared must not bind a source the shop can no longer reach.
    const provider = String(ctx.form.provider || 'tunvn');
    if (!SHOP_PROVIDER_IDS.includes(provider) || !providerConfigured(ctx.db, ctx.cfg, provider)) return ctx.redirect('/shop/upstream?msg=invalid'); /* loop149 */
    /* loop154: make_primary renders value=1; any truthy stated
       value ('0'/'false' included) silently took the primary role
       on attach. */
    if (ctx.form.make_primary !== undefined && ctx.form.make_primary !== '1')
      return ctx.redirect('/shop/upstream?msg=invalid');
    const upstreamId = String(ctx.form.upstream_id || '').trim();
    const name = String(ctx.form.name || '').trim();
    const price = String(ctx.form.price ?? '').trim() === '' ? NaN : Number(ctx.form.price); /* loop149: empty imported at 0 */
    const cost = Number(ctx.form.cost_price);
    if (!upstreamId || !name || !Number.isFinite(price) || price < 0) return ctx.redirect('/shop/upstream?msg=invalid'); /* loopnight99: negative shelf price */
    const upstreamName = String(ctx.form.upstream_name || name).trim();
    const costCurrency = String(ctx.form.cost_currency || 'USDT');
    const costNative = Number.isFinite(cost) ? cost : null;
    // USDT-converted cost snapshot: the catalog fetch posts it when it could be derived (Bunny USD is 1:1;
    // a VND TunVN cost converts through the live usdt_vnd rate of that same fetch). Absent = unknown.
    const postedUsdt = Number(ctx.form.cost_usdt);
    const costUsdt = Number.isFinite(postedUsdt) ? postedUsdt : costToUsdt(costNative, costCurrency, null);
    const attachTo = Number(ctx.form.attach_to);
    /* loop155: stated values must be the rendered ones. attach_to is
       a select ('' = new product, else a product id): garbage fell
       through and created a new shelf row. cost_price '' = unknown
       stays legal; stated garbage/negative silently became unknown
       or a negative cost. cost_usdt renders only when known: stated
       garbage silently fell back to the derived snapshot. Category
       radios render ''/known keys (see product create). */
    const costStated155 = ctx.form.cost_price !== undefined && String(ctx.form.cost_price).trim() !== '';
    const usdtStated155 = ctx.form.cost_usdt !== undefined;
    if ((ctx.form.attach_to !== undefined && String(ctx.form.attach_to).trim() !== ''
          && !(Number.isInteger(attachTo) && attachTo > 0))
        || (costStated155 && !(Number.isFinite(cost) && cost >= 0))
        || (usdtStated155 && !(String(ctx.form.cost_usdt).trim() !== ''
            && Number.isFinite(postedUsdt) && postedUsdt >= 0))
        || (ctx.form.category && !isCategory(ctx.form.category)))
      return ctx.redirect('/shop/upstream?msg=invalid');
    if (Number.isInteger(attachTo) && attachTo > 0) {
      // Same-product attach (design section 2.4): bind this upstream item as another source of an existing
      // shelf row instead of creating a duplicate. A binding that already belongs elsewhere is never stolen.
      const target = getProduct(ctx.db, attachTo);
      if (!(target && target.source === 'api')) return ctx.redirect('/shop/upstream?msg=attach'); /* loop149 */
      const clash = ctx.db.prepare('SELECT product_id FROM product_source_map WHERE provider = ? AND upstream_id = ?').get(provider, upstreamId)
        || ctx.db.prepare('SELECT id AS product_id FROM products WHERE upstream_provider = ? AND upstream_id = ?').get(provider, upstreamId);
      if (clash && Number(clash.product_id) !== target.id) return ctx.redirect('/shop/upstream?msg=dup'); /* loop149 */
      upsertProductSource(ctx.db, target.id, { provider, upstreamId, upstreamName, role: ctx.form.make_primary ? 'primary' : 'secondary', costUsdt, costNative, costCurrency });
      audit(ctx.db, s.email, 'product_source_attach', `${provider}:${upstreamId}->#${target.id}`);
      return ctx.redirect('/shop/upstream?msg=attached'); /* loop149 */
    }
    const boundRow = ctx.db.prepare('SELECT product_id FROM product_source_map WHERE provider = ? AND upstream_id = ?').get(provider, upstreamId)
      || ctx.db.prepare('SELECT id AS product_id FROM products WHERE upstream_provider = ? AND upstream_id = ?').get(provider, upstreamId);
    if (boundRow) return ctx.redirect('/shop/upstream?msg=dup'); /* loop149: already on the shelf — say so, no duplicates */
    const category = isCategory(ctx.form.category) ? String(ctx.form.category) : '';
    // The formula an untouched import is judged against is the pull rule for every provider
    // (see the import page prefill): importing at cost x 1.075 lands price_mode 'auto' (pull-maintained),
    // any other hand-set price lands 'manual' (never overwritten) — one rule, both doors.
    const formula = costUsdt != null ? pullPriceFor(costUsdt) : null;
    const priceMode = formula != null && Math.abs(price - formula) < 0.005 ? 'auto' : 'manual';
    const now = Date.now();
    const info = ctx.db.prepare(`INSERT INTO products (source, upstream_id, upstream_provider, upstream_name, name, description, price, currency, cost_price, cost_currency, status, fulfillment, category, price_mode, created_at, updated_at)
      VALUES ('api', ?, ?, ?, ?, ?, ?, 'USDT', ?, ?, 'off', 'auto', ?, ?, ?, ?)`)
      .run(upstreamId, provider, upstreamName, name, String(ctx.form.description || ''), price, costNative, costCurrency, category, priceMode, now, now);
    const product = getProduct(ctx.db, info.lastInsertRowid);
    upsertProductSource(ctx.db, product.id, { provider, upstreamId, upstreamName, role: 'primary', costUsdt, costNative, costCurrency });
    // Import seeds the en copy row with the proofread name (design section 1.5): the fallback chain's floor,
    // so an imported product always has user-surface copy even before translation work starts.
    upsertProductI18n(ctx.db, product, 'en', { name, description: product.description }, s.email);
    // Display-layer translations for the other 14 languages follow in the background (shop i18n
    // batch): fire-and-forget, unconfigured channel no-ops — an import never waits on translation.
    triggerProductTranslation(ctx.db, ctx.cfg, product);
    // Search keyword layer (T-173 batch 1): same fire-and-forget discipline — the rule
    // corpus is rebuilt inline, AI terms follow in the background; an import never waits.
    triggerProductSearchKeys(ctx.db, ctx.cfg, product);
    audit(ctx.db, s.email, 'product_import', `${provider}:${upstreamId}`);
    return ctx.redirect('/shop');
  }],
  ['GET', /^\/orders$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, ordersPage(ctx, s)); }],
  ['GET', /^\/sub-orders$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, subOrdersPage(ctx, s)); }],
  ['GET', /^\/wallet$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, walletPage(ctx, s)); }],
  ['POST', /^\/wallet\/adjust$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    /* loop157: hidden subject / note were sliced (200/500); a
       stated over-long subject could move a truncated-prefix
       account and the note landed shortened. Refuse, move
       nothing (the note box now states maxlength=500). */
    const subject = String(ctx.form.subject || '').trim();
    const over157 = subject.length > 200 || String(ctx.form.note || '').trim().length > 500;
    /* loopnight30: usdToCents rounded '10.999' to $11.00 and read
       '1e6'/'0x10' as amounts — the ledger moved a different sum
       than the operator typed. Strict decimal, ≤2dp, sane cap.
       And the idempotency key was minted fresh per POST, so a
       double-submit adjusted twice; the form now carries the key. */
    const amtRaw = String(ctx.form.amount_usd || '').trim();
    const cents = /^-?\d{1,9}(\.\d{1,2})?$/.test(amtRaw) ? usdToCents(amtRaw) : null;
    const note = String(ctx.form.note || '').trim();
    /* loop156: idem renders hex32; garbage/absent minted a fresh
       key per POST and silently defeated the dedup (double-submit
       adjusted twice). Refuse msg=err, move nothing. */
    const idem = /^[a-f0-9]{32}$/.test(String(ctx.form.idem || '')) ? String(ctx.form.idem) : null;
    const r = subject && !over157 && cents !== null && cents !== 0 && note && idem
      ? walletAdjust(ctx.db, { subject, amountCents: cents, actor: s.email, note, idempotencyKey: `hq-adjust:${idem}` })
      : { ok: false };
    return ctx.redirect(`/wallet?subject=${encodeURIComponent(subject)}&msg=${r.ok ? 'ok' : 'err'}`);
  }],
  ['POST', /^\/wallet\/status$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const subject = String(ctx.form.subject || '').trim();
    const r = subject ? walletSetStatus(ctx.db, subject, String(ctx.form.status || ''), { actor: s.email }) : { ok: false };
    return ctx.redirect(`/wallet?subject=${encodeURIComponent(subject)}&msg=${r.ok ? 'ok' : 'err'}`);
  }],
  ['POST', /^\/wallet\/clear-flag$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const subject = String(ctx.form.subject || '').trim();
    const r149 = subject ? walletClearFlag(ctx.db, subject, { actor: s.email }) : { ok: false }; /* loop149: was always msg=ok */
    return ctx.redirect(`/wallet?subject=${encodeURIComponent(subject)}&msg=${r149.ok ? 'ok' : 'err'}`);
  }],
  ['POST', /^\/wallet\/points-adjust$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const subject = String(ctx.form.subject || '').trim(); /* loop157 twin */
    const over157 = subject.length > 200 || String(ctx.form.note || '').trim().length > 500;
    /* loopnight30: same double-submit/parse-truth fix as wallet. */
    const amtRaw = String(ctx.form.amount_points || '').trim();
    const amountPoints = /^-?\d{1,12}$/.test(amtRaw) ? Number(amtRaw) : NaN;
    const note = String(ctx.form.note || '').trim();
    /* loop156: idem twin of wallet adjust — garbage/absent minted
       a fresh key and defeated the dedup. Refuse, move nothing. */
    const idem = /^[a-f0-9]{32}$/.test(String(ctx.form.idem || '')) ? String(ctx.form.idem) : null;
    const r = subject && !over157 && Number.isFinite(amountPoints) && amountPoints !== 0 && note && idem
      ? pointsAdjust(ctx.db, { subject, amountPoints, actor: s.email, note, idempotencyKey: `hq-points-adjust:${idem}` })
      : { ok: false };
    return ctx.redirect(`/wallet?subject=${encodeURIComponent(subject)}&msg=${r.ok ? 'ok' : 'err'}`);
  }],
  ['POST', /^\/wallet\/points-status$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const subject = String(ctx.form.subject || '').trim();
    const r = subject ? pointsSetStatus(ctx.db, subject, String(ctx.form.status || ''), { actor: s.email }) : { ok: false };
    return ctx.redirect(`/wallet?subject=${encodeURIComponent(subject)}&msg=${r.ok ? 'ok' : 'err'}`);
  }],
  ['POST', /^\/wallet\/points-clear-flag$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const subject = String(ctx.form.subject || '').trim();
    const r149 = subject ? pointsClearFlag(ctx.db, subject, { actor: s.email }) : { ok: false }; /* loop149 */
    return ctx.redirect(`/wallet?subject=${encodeURIComponent(subject)}&msg=${r149.ok ? 'ok' : 'err'}`);
  }],
  ['GET', /^\/plugins$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const tp = T(ctx).plugins;
    const msg = { created: tp.msgCreated, status: tp.msgStatus, deleted: tp.msgDeleted, invalid: tp.msgInvalid }[ctx.query.msg] || '';
    return ctx.html(200, hqPluginsPage(ctx, s, msg, ctx.query.msg === 'invalid')); /* loop149: invalid was green */
  }],
  ['POST', /^\/plugins$/, (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const f = ctx.form;
    const id = String(f.id || '').trim().toLowerCase(); /* loop119: ids are lowercase-canonical */
    const version = String(f.version || '').trim();
    const name = String(f.name || '').trim();
    let perms = null; let contrib = null;
    try { perms = JSON.parse(String(f.permissions || '')); } catch { perms = null; }
    try { contrib = JSON.parse(String(f.contributions || '{}')); } catch { contrib = null; }
    /* loopnight30: every field was length-unbounded (id/name/
       description/permissions arrays/price) — one form post could
       park 64KB rows the catalog then projects to every client. */
    const permsOk = perms && Array.isArray(perms.network) && Array.isArray(perms.secrets) && Array.isArray(perms.tools)
      && perms.network.length <= 50 && perms.secrets.length <= 50 && perms.tools.length <= 100;
    const tier = String(f.runtime_tier || 'L1').trim();
    const status = PLUGIN_REVIEW_STATUSES.includes(String(f.review_status)) ? String(f.review_status) : 'draft';
    const mv = Number(f.manifest_version);
    /* loop155: status/category radios and the price_cents number box
       render known values; stated garbage silently landed as
       draft/uncategorised/free (fraction floored, over-cap clamped).
       Absent status stays draft, absent/'' category stays '', absent
       price stays 0; a stated empty price box is not 0 (loop149). */
    const priceCents = f.price_cents === undefined ? 0
      : (String(f.price_cents).trim() === '' ? NaN : Number(f.price_cents));
    if (!/^[a-z0-9][a-z0-9._-]{0,127}$/.test(id) || !parseSemverParts(version) || !name || name.length > 200
      || !permsOk || !contrib || typeof contrib !== 'object' || Array.isArray(contrib)
      || (tier !== 'L0' && tier !== 'L1') || !Number.isInteger(mv) || mv < 1 || mv > 1000
      || (f.review_status !== undefined && !PLUGIN_REVIEW_STATUSES.includes(String(f.review_status)))
      || (f.category && !PLUGIN_MARKET_CATEGORIES.includes(String(f.category)))
      || !Number.isInteger(priceCents) || priceCents < 0 || priceCents > 100000000) {
      return ctx.redirect('/plugins?msg=invalid');
    }
    const category = PLUGIN_MARKET_CATEGORIES.includes(String(f.category || '')) ? String(f.category) : ''; /* loop119 */
    try {
      ctx.db.prepare(`INSERT INTO market_plugins (id, version, kind, name, publisher, description, model_description, manifest_version, host_range, runtime_tier, license, permissions, contributions, signer, source_url, review_status, price_cents, category, created_at, updated_at)
        VALUES (?, ?, 'plugin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, version, name, String(f.publisher || '').trim().slice(0, 200), String(f.description || '').trim().slice(0, 4000), String(f.model_description || '').trim().slice(0, 4000),
          mv, String(f.host_range || '').trim().slice(0, 100), tier, String(f.license || '').trim().slice(0, 100), JSON.stringify(perms), JSON.stringify(contrib),
          String(f.signer || '').trim().slice(0, 200), String(f.source_url || '').trim().slice(0, 2048), status, priceCents, category, Date.now(), Date.now());
    } catch { return ctx.redirect('/plugins?msg=invalid'); }
    audit(ctx.db, s.email, 'plugin_create', `${id}@${version} status=${status}`);
    return ctx.redirect('/plugins?msg=created');
  }],
  ['POST', /^\/plugins\/([A-Za-z0-9._-]+)\/([0-9.]+)\/status$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const status = String(ctx.form.status || '');
    if (!PLUGIN_REVIEW_STATUSES.includes(status)) return ctx.redirect('/plugins?msg=invalid');
    const info = ctx.db.prepare('UPDATE market_plugins SET review_status=?, updated_at=? WHERE id=? AND version=?')
      .run(status, Date.now(), decodeURIComponent(m[1]), m[2]);
    if (!info.changes) return ctx.redirect('/plugins?msg=invalid'); /* loop149: fake status success */
    audit(ctx.db, s.email, 'plugin_status', `${decodeURIComponent(m[1])}@${m[2]} -> ${status}`);
    return ctx.redirect('/plugins?msg=status');
  }],
  ['POST', /^\/plugins\/([A-Za-z0-9._-]+)\/([0-9.]+)\/delete$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const info = ctx.db.prepare('DELETE FROM market_plugins WHERE id=? AND version=?').run(decodeURIComponent(m[1]), m[2]);
    if (!info.changes) return ctx.redirect('/plugins?msg=invalid'); /* loop149: fake deleted success */
    audit(ctx.db, s.email, 'plugin_delete', `${decodeURIComponent(m[1])}@${m[2]}`);
    return ctx.redirect('/plugins?msg=deleted');
  }],
  // Developer submission review (plugin market batch 2): the ONLY publish path for
  // submissions is this human action — the AI review module writes ai_* columns only.
  ['POST', /^\/plugins\/submissions\/(\d+)\/publish$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const sub = ctx.db.prepare('SELECT * FROM plugin_submissions WHERE id = ?').get(Number(m[1]));
    if (!sub || sub.status !== 'pending_review') return ctx.redirect('/plugins?msg=invalid');
    if (Number(ctx.form.revision) !== Number(sub.revision)) return ctx.redirect('/plugins?msg=invalid');
    let bundle = null;
    try { bundle = JSON.parse(sub.bundle_json || ''); } catch { bundle = null; }
    const man = bundle?.manifest;
    if (!man) return ctx.redirect('/plugins?msg=invalid');
    let sigValid = false;
    try {
      const screening = JSON.parse(sub.screening_json || '');
      sigValid = Boolean((screening.items || []).find((i) => i.key === 'signature')?.ok);
    } catch { sigValid = false; }
    /* loop155: stated category garbage silently published
       uncategorised; refuse and keep the submission pending. */
    if (ctx.form.category && !PLUGIN_MARKET_CATEGORIES.includes(String(ctx.form.category)))
      return ctx.redirect('/plugins?msg=invalid');
    /* loop157: a stated over-cap note was landed truncated. */
    if (String(ctx.form.note || '').length > 1000) return ctx.redirect('/plugins?msg=invalid');
    const category = PLUGIN_MARKET_CATEGORIES.includes(String(ctx.form.category || '')) ? String(ctx.form.category) : ''; /* loop119 */
    const now = Date.now();
    ctx.db.prepare(`INSERT INTO market_plugins (id, version, kind, name, publisher, description, model_description, manifest_version, host_range, runtime_tier, license, permissions, contributions, signer, source_url, review_status, price_cents, category, manifest_json, signature_json, signature_verified, signer_fingerprint, created_at, updated_at)
      VALUES (?, ?, 'plugin', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 'published', 0, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id, version) DO UPDATE SET name = excluded.name, publisher = excluded.publisher, description = excluded.description,
        model_description = excluded.model_description, manifest_version = excluded.manifest_version, host_range = excluded.host_range,
        runtime_tier = excluded.runtime_tier, license = excluded.license, permissions = excluded.permissions,
        contributions = excluded.contributions, signer = excluded.signer, review_status = 'published', price_cents = 0,
        category = excluded.category, manifest_json = excluded.manifest_json, signature_json = excluded.signature_json,
        signature_verified = excluded.signature_verified, signer_fingerprint = excluded.signer_fingerprint, updated_at = excluded.updated_at`)
      .run(String(man.id), String(man.version), String(man.name || ''), String(man.publisher || ''), String(man.description || ''),
        String(man.modelDescription || ''), Number(man.manifestVersion) || 1, String(man.engines?.host || ''),
        String(man.runtime?.tier || 'L1'), String(man.governance?.license || ''), JSON.stringify(man.permissions || {}),
        JSON.stringify(man.contributions || {}), String(bundle.signature?.signer || ''), category,
        JSON.stringify(man), JSON.stringify(bundle.signature || {}), sigValid ? 1 : 0, sub.signer_fingerprint, now, now);
    ctx.db.prepare("UPDATE plugin_submissions SET status = 'published', market_row_version = ?, human_note = ?, updated_at = ? WHERE id = ?")
      .run(String(man.version), String(ctx.form.note || ''), now, sub.id);
    audit(ctx.db, s.email, 'plugin_submission_published', `${sub.plugin_id}@${sub.version} rev=${sub.revision} sig=${sigValid ? 'valid' : 'INVALID'}`);
    return ctx.redirect('/plugins?msg=status');
  }],
  ['POST', /^\/plugins\/submissions\/(\d+)\/(reject|changes)$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const sub = ctx.db.prepare('SELECT * FROM plugin_submissions WHERE id = ?').get(Number(m[1]));
    const note = String(ctx.form.note || '').trim();
    if (!sub || sub.status !== 'pending_review' || !note || note.length > 1000) return ctx.redirect('/plugins?msg=invalid'); /* loop157: over-cap note truncated */
    const status = m[2] === 'reject' ? 'rejected' : 'changes_requested';
    ctx.db.prepare('UPDATE plugin_submissions SET status = ?, human_note = ?, updated_at = ? WHERE id = ?')
      .run(status, note, Date.now(), sub.id);
    audit(ctx.db, s.email, `plugin_submission_${status}`, `${sub.plugin_id}@${sub.version}: ${note.slice(0, 120)}`);
    return ctx.redirect('/plugins?msg=status');
  }],
  ['POST', /^\/plugins\/submissions\/(\d+)\/ai-rerun$/, async (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const sub = ctx.db.prepare('SELECT * FROM plugin_submissions WHERE id = ?').get(Number(m[1]));
    if (!sub) return ctx.redirect('/plugins?msg=invalid');
    await runAiReview(ctx.db, ctx.cfg, sub);
    audit(ctx.db, s.email, 'plugin_submission_ai_rerun', `${sub.plugin_id}@${sub.version}`);
    return ctx.redirect('/plugins?msg=status');
  }],
  ['POST', /^\/plugins\/entitlements\/(\d+)\/(suspend|unsuspend|revoke|reissue)$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const ent = ctx.db.prepare('SELECT * FROM plugin_entitlements WHERE id = ?').get(Number(m[1]));
    if (!ent) return ctx.redirect('/plugins?msg=invalid');
    const action = m[2];
    const now = Date.now();
    if (action === 'suspend' && ent.status === 'active') {
      ctx.db.prepare("UPDATE plugin_entitlements SET status = 'suspended' WHERE id = ?").run(ent.id);
      audit(ctx.db, s.email, 'plugin_entitlement_suspended', `#${ent.id} ${ent.plugin_id} ${ent.subject}`);
    } else if (action === 'unsuspend' && ent.status === 'suspended') {
      ctx.db.prepare("UPDATE plugin_entitlements SET status = 'active' WHERE id = ?").run(ent.id);
      audit(ctx.db, s.email, 'plugin_entitlement_unsuspended', `#${ent.id} ${ent.plugin_id} ${ent.subject}`);
    } else if (action === 'revoke' && ent.status !== 'revoked') {
      const reason = String(ctx.form.reason || '').trim();
      if (!reason || reason.length > 500) return ctx.redirect('/plugins?msg=invalid'); /* loop157 */
      ctx.db.prepare("UPDATE plugin_entitlements SET status = 'revoked', revoked_at = ?, revoke_reason = ? WHERE id = ?").run(now, reason, ent.id);
      audit(ctx.db, s.email, 'plugin_entitlement_revoked', `#${ent.id} ${ent.plugin_id} ${ent.subject}: ${reason.slice(0, 120)}`);
    } else if (action === 'reissue' && ent.status !== 'revoked') {
      const key = `bwp_${randomBytes(16).toString('hex')}`;
      ctx.db.prepare('UPDATE plugin_entitlements SET license_key = ? WHERE id = ?').run(key, ent.id);
      audit(ctx.db, s.email, 'plugin_entitlement_reissued', `#${ent.id} ${ent.plugin_id} ${ent.subject}`);
    } else {
      return ctx.redirect('/plugins?msg=invalid');
    }
    return ctx.redirect('/plugins?msg=status');
  }],
  ['POST', /^\/sub-orders\/([^/]+)\/confirm$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r149 = confirmSubOrder(ctx.db, ctx.cfg, safeDecode(m[1]), { actor: s.email }); /* loop149 */
    return ctx.redirect(r149 && r149.ok === false ? '/sub-orders?status=claimed&msg=invalid' : '/sub-orders?status=claimed');
  }],
  ['POST', /^\/sub-orders\/([^/]+)\/reject$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const no = safeDecode(m[1]);
    const o = getSubOrder(ctx.db, no);
    if (!(o && o.status === 'claimed')) return ctx.redirect('/sub-orders?status=claimed&msg=invalid'); /* loop149 */
    ctx.db.prepare("UPDATE sub_orders SET status = 'cancelled', updated_at = ? WHERE id = ?").run(Date.now(), o.id);
    audit(ctx.db, s.email, 'sub_order_rejected', no);
    return ctx.redirect('/sub-orders?status=claimed');
  }],
  // Manual execution of a flagged refund rollback (golive batch,
  // 2026-12-02): the same executor the webhooks run automatically — for
  // orders flagged before the executor existed and for deferred cases
  // the operator has reviewed and approves executing as-is.
  ['POST', /^\/sub-orders\/([^/]+)\/rollback$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const no = safeDecode(m[1]);
    const r149 = executeSubOrderRollback(ctx.db, ctx.cfg, no, { actor: `hq:${s.email}` }); /* loop149 */
    return ctx.redirect(!r149 || r149.ok === false || r149.notApplicable || r149.deferred ? '/sub-orders?status=refund&msg=invalid' : '/sub-orders?status=refund');
  }],
  ['GET', /^\/orders\/(\d+)$/, async (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    let o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(m[1]));
    if (!o) return ctx.text(404, 'Not Found');
    // A Buff order's detail page refreshes upstream status on demand and writes it back (polling point two of two; the other is the buyer's lookup page)
    const product = o.product_id ? getProduct(ctx.db, o.product_id) : null;
    if (product?.fulfillment === 'buff') o = await refreshBuffOrder(ctx.db, ctx.cfg, o, ctx.fetch);
    return ctx.html(200, orderDetailPage(ctx, s, o));
  }],
  ['POST', /^\/orders\/(\d+)\/confirm-paid$/, async (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(m[1]));
    if (!o) return ctx.redirect('/orders');
    if (!['pending_payment', 'fulfill_error'].includes(o.status)) return ctx.redirect(`/orders/${o.id}?msg=invalid`); /* loop149 */
    /* loop154: confirm_unknown renders value=1; a stated garbage
       value read as no-confirmation, the unknown-retry was refused
       and the redirect looked exactly like a landed confirm. */
    if (ctx.form.confirm_unknown !== undefined && ctx.form.confirm_unknown !== '1')
      return ctx.redirect(`/orders/${o.id}?msg=invalid`);
    // The paid advance itself lives in shop.js confirmOrderPaid — the single path shared with the
    // shop internal face's mark-paid (Stars), so HQ manual confirm and bot payments can never drift.
    // loopfix7: re-driving a *_unknown fulfill_error needs the explicit
    // confirm_unknown checkbox (operator checked upstream_calls first).
    await confirmOrderPaid(ctx.db, ctx.cfg, o, { fetchImpl: ctx.fetch, actor: s.email, allowUnknownRetry: ctx.form.confirm_unknown === '1' });
    return ctx.redirect(`/orders/${o.id}`);
  }],
  ['POST', /^\/orders\/(\d+)\/deliver$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(m[1]));
    const items = String(ctx.form.items || '').trim();
    // Guard (S1 linkage): only processing orders with no open after-sales case may ship, so the refund branch cannot fight shipping
    /* loop157: over-cap items were shipped truncated. */
    if (!(o && o.status === 'processing' && !getOpenAfterSale(ctx.db, o.id) && items && items.length <= 8000)) return ctx.redirect(`/orders/${m[1]}?msg=invalid`); /* loop149 */
    setOrderStatus(ctx.db, o.id, 'shipped', { delivery_items: items, error: '' }); audit(ctx.db, s.email, 'order_deliver', m[1]); /* loopnight30 */
    return ctx.redirect(`/orders/${m[1]}`);
  }],
  ['POST', /^\/orders\/(\d+)\/complete$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    // Guard (loopfix6): the detail page only offers complete for shipped
    // orders; the route itself accepted ANY status (pending_payment /
    // refunded / cancelled -> completed, bypassing payment + after-sales).
    const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(m[1]));
    if (!(o && o.status === 'shipped' && !getOpenAfterSale(ctx.db, o.id))) return ctx.redirect(`/orders/${m[1]}?msg=invalid`); /* loop149 */
    setOrderStatus(ctx.db, o.id, 'completed');
    audit(ctx.db, s.email, 'order_complete', m[1]);
    return ctx.redirect(`/orders/${m[1]}`);
  }],
  ['POST', /^\/orders\/(\d+)\/cancel$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(m[1]));
    // Guard (S1 linkage; the behavior change was stated in the report): orders with a refund branch in progress / refunded / completed may not bypass the after-sales flow by cancelling directly
    if (!(o && ['pending_payment', 'processing', 'fulfill_error'].includes(o.status) && !getOpenAfterSale(ctx.db, o.id))) return ctx.redirect(`/orders/${m[1]}?msg=invalid`); /* loop149 */
    setOrderStatus(ctx.db, o.id, 'cancelled');
    audit(ctx.db, s.email, 'order_cancel', m[1]);
    return ctx.redirect(`/orders/${m[1]}`);
  }],
  // —— After-sales handling (T-31 S1): queue/detail/five actions + HQ-initiated from the order detail ——
  ['GET', /^\/after-sales$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, afterSalesPage(ctx, s)); }],
  ['GET', /^\/after-sales\/(\d+)$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r = getAfterSale(ctx.db, m[1]);
    if (!r) return ctx.text(404, 'Not Found');
    const html = afterSaleDetailPage(ctx, s, r);
    return html ? ctx.html(200, html) : ctx.text(404, 'Not Found');
  }],
  ['POST', /^\/after-sales\/(\d+)\/start$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r = getAfterSale(ctx.db, m[1]);
    if (!(r && r.status === 'requested')) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loop149 */
    ctx.db.prepare("UPDATE after_sales SET status = 'processing', decided_by = ?, updated_at = ? WHERE id = ?").run(s.email, Date.now(), r.id);
    audit(ctx.db, s.email, 'after_sale_start', `${r.order_no} as#${r.id}`);
    return ctx.redirect(`/after-sales/${m[1]}`);
  }],
  ['POST', /^\/after-sales\/(\d+)\/approve$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r = getAfterSale(ctx.db, m[1]);
    if (!(r && ['requested', 'processing'].includes(r.status))) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loop149 */
    /* loop158: hq_note/upstream_check over the stated maxlength=300
       were sliced and approved as success. Refuse, stay open. */
    if (String(ctx.form.hq_note || '').length > 300 || String(ctx.form.upstream_check || '').length > 300)
      return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`);
    {
      const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id);
      if (!o) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loopnight30: orphan case 500'd on o.amount; loop149 */
      const now = Date.now();
      ctx.db.prepare("UPDATE after_sales SET status = 'approved', hq_note = ?, upstream_check = ?, refund_amount = ?, decided_by = ?, updated_at = ? WHERE id = ?")
        .run(String(ctx.form.hq_note || '').slice(0, 300), String(ctx.form.upstream_check || '').slice(0, 300), o.amount, s.email, now, r.id);
      ctx.db.prepare("UPDATE orders SET status = 'refund_approved', updated_at = ? WHERE id = ?").run(now, o.id);
      audit(ctx.db, s.email, 'after_sale_approve', `${r.order_no} amount=${o.amount} ${o.currency} as#${r.id}`);
    }
    return ctx.redirect(`/after-sales/${m[1]}`);
  }],
  ['POST', /^\/after-sales\/(\d+)\/payout$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r = getAfterSale(ctx.db, m[1]);
    const tx = String(ctx.form.refund_tx || '').trim();
    /* loop158: refund_tx over maxlength=200 was sliced into the
       row (audit kept the full tx) and marked refunded. Refuse. */
    if (!(r && r.status === 'approved' && tx && tx.length <= 200)) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loop149 */
    {
      const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id);
      if (!o) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loopnight30; loop149 */
      // Fee gate: only for the change-of-mind kind with history at the cap is the form's actual amount charged (all other cases force 0, preventing mistaken deductions)
      let fee = 0;
      if (changeFeeApplies(ctx.db, r, o) && ctx.form.fee_deducted !== undefined) {
        /* loop155: the fee box renders value=0 when the gate applies;
           stated garbage/negative silently deducted 0 and paid out,
           over-refund silently clamped. Refuse, pay nothing. Absent
           (old client) keeps 0; gate-off keeps forcing 0 by design. */
        const f = String(ctx.form.fee_deducted).trim() === '' ? NaN : Number(ctx.form.fee_deducted);
        if (!Number.isFinite(f) || f < 0 || f > Number(r.refund_amount ?? o.amount))
          return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`);
        fee = f;
      }
      const now = Date.now();
      ctx.db.prepare("UPDATE after_sales SET status = 'refunded', refund_tx = ?, fee_deducted = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?")
        .run(tx.slice(0, 200), fee, s.email, now, now, r.id);
      ctx.db.prepare("UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?").run(now, o.id);
      audit(ctx.db, s.email, 'after_sale_refunded', `${r.order_no} amount=${r.refund_amount ?? o.amount} fee=${fee} tx=${tx} as#${r.id}`);
    }
    return ctx.redirect(`/after-sales/${m[1]}`);
  }],
  ['POST', /^\/after-sales\/(\d+)\/exchange$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r = getAfterSale(ctx.db, m[1]);
    const items = String(ctx.form.items || '').trim();
    /* loop157: over-cap exchange items were landed truncated.
       loop158: accompanying upstream_check over 300 likewise. */
    if (!(r && ['requested', 'processing'].includes(r.status) && r.kind === 'bad_card' && items && items.length <= 4000 && String(ctx.form.upstream_check || '').length <= 300)) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loop149 */
    {
      const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(r.order_id);
      if (!o) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loopnight30; loop149 */
      const now = Date.now();
      const backStatus = ['shipped', 'completed'].includes(r.prev_status) ? r.prev_status : 'shipped';
      ctx.db.prepare("UPDATE after_sales SET status = 'exchanged', exchange_items = ?, upstream_check = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?")
        .run(items, String(ctx.form.upstream_check || '').slice(0, 300), s.email, now, now, r.id);
      ctx.db.prepare('UPDATE orders SET status = ?, delivery_items = ?, updated_at = ? WHERE id = ?').run(backStatus, items, now, o.id);
      audit(ctx.db, s.email, 'after_sale_exchanged', `${r.order_no} as#${r.id}`);
    }
    return ctx.redirect(`/after-sales/${m[1]}`);
  }],
  ['POST', /^\/after-sales\/(\d+)\/reject$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const r = getAfterSale(ctx.db, m[1]);
    const reason = String(ctx.form.reject_reason || '').trim();
    /* loop158: reject_reason over maxlength=300 was sliced and
       the case rejected as success. Refuse, stay open. */
    if (!(r && ['requested', 'processing'].includes(r.status) && reason && reason.length <= 300)) return ctx.redirect(`/after-sales/${m[1]}?msg=invalid`); /* loop149 */
    {
      const now = Date.now();
      ctx.db.prepare("UPDATE after_sales SET status = 'rejected', reject_reason = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ?")
        .run(reason.slice(0, 300), s.email, now, now, r.id);
      ctx.db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(r.prev_status || 'pending_payment', now, r.order_id);
      audit(ctx.db, s.email, 'after_sale_reject', `${r.order_no} as#${r.id} reason=${reason.slice(0, 80)}`);
    }
    return ctx.redirect(`/after-sales/${m[1]}`);
  }],
  ['POST', /^\/orders\/(\d+)\/after-sale$/, (ctx, m) => {
    const s = fullSess(ctx); if (!s) return;
    const o = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(m[1]));
    if (!o) return ctx.redirect('/orders');
    const product = o.product_id ? getProduct(ctx.db, o.product_id) : null;
    const kinds = afterSaleKinds(ctx.db, o, product);
    const chosen = kinds.find(k => k.kind === String(ctx.form.kind || ''));
    if (!chosen) return ctx.redirect(`/orders/${o.id}?msg=invalid`); /* loop149 */
    const hqAddr14 = String(ctx.form.refund_address || '').trim();
    /* loop158: HQ-open stated address/reason sliced like buyer. */
    if ((chosen.needsAddress || hqAddr14) && !validRefundAddress(hqAddr14)) return ctx.redirect(`/orders/${o.id}?msg=invalid`); /* loopcont14; loop149 */
    if (String(ctx.form.reason || '').length > 1000) return ctx.redirect(`/orders/${o.id}?msg=invalid`);
    const as = openAfterSale(ctx.db, o, { kind: chosen.kind, origin: 'hq', reason: String(ctx.form.reason || ''), refundAddress: hqAddr14 });
    audit(ctx.db, s.email, 'after_sale_open_hq', `${o.order_no} kind=${as.kind} as#${as.id}`);
    return ctx.redirect(`/after-sales/${as.id}`);
  }],
  ['GET', /^\/usage$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, usagePage(ctx, s)); }],
  ['GET', /^\/feedback$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, feedbackPage(ctx, s)); }],
  ['GET', /^\/tasks$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, tasksPage(ctx, s)); }],
  ['GET', /^\/system$/, (ctx) => { const s = fullSess(ctx); return s && ctx.html(200, systemPage(ctx, s)); }],
  ['POST', /^\/system\/probe$/, async (ctx) => {
    const s = fullSess(ctx); if (!s) return;
    const data = await probeDomains(ctx.cfg, ctx.fetch);
    setProbeStore(ctx.db, data);
    audit(ctx.db, s.email, 'domain_probe', `${data.results.filter(r => r.ok).length}/${data.results.length}`);
    return ctx.redirect('/system');
  }],
  ['POST', /^\/admins$/, async (ctx) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden'); /* loopnight30 */
    const sess = getHqSession(ctx);
    if (!sess) return ctx.redirect('/');
    if (sess.stage !== 'full' || sess.role !== 'root') return ctx.text(403, 'Forbidden');
    const email = normalizeEmailInput(ctx.form.email); /* loopnight43 */
    const pw = String(ctx.form.password || '');
    /* loopnight30: no email shape check, and a duplicate email hit
       the UNIQUE constraint as an uncaught 500. */
    /* loop148-silly: bad email / short password / duplicate email
       all redirected to /system exactly like a successful create —
       the admin simply never appeared, with no reason shown. */
    if (!emailOk(email) || pw.length < 8) return ctx.redirect('/system?adminerr=invalid'); /* loopnight43 */
    if (ctx.db.prepare('SELECT id FROM hq_admins WHERE email = ?').get(email)) return ctx.redirect('/system?adminerr=dup');
    try {
      ctx.db.prepare('INSERT INTO hq_admins (email, password_hash, role, created_at) VALUES (?,?,?,?)')
        .run(email, await hashPasswordAsync(pw), 'admin', Date.now());
    } catch { return ctx.redirect('/system?adminerr=invalid'); }
    audit(ctx.db, sess.email, 'hq_admin_create', email);
    return ctx.redirect('/system');
  }],
  ['POST', /^\/users\/(\d+)\/block$/, (ctx, m) => {
    if (!ipAllowed(ctx)) return ctx.text(403, 'Forbidden'); /* loopnight30 */
    const sess = getHqSession(ctx);
    if (!sess) return ctx.redirect('/');
    if (sess.stage !== 'full') return ctx.redirect('/2fa');
    const u = ctx.db.prepare('SELECT * FROM users WHERE id = ?').get(Number(m[1]));
    if (!u) return ctx.redirect('/users?msg=invalid'); /* loop149 */
    {
      /* loopnight30: toggle semantics — a double-submit (or a stale
         tab) unblocked the account the first submit had just
         banned. The form now states the desired end state; a
         repeat of the same intent is a no-op. Legacy forms without
         the field keep the old toggle. */
      /* loop156: a stated garbage next flipped the account like
         the bare legacy form. Missing keeps the flip; garbage is
         the existing invalid line, no write. */
      if (ctx.form.next !== undefined && !['blocked', 'active'].includes(String(ctx.form.next)))
        return ctx.redirect('/users?msg=invalid');
      const want = ['blocked', 'active'].includes(String(ctx.form.next || '')) ? String(ctx.form.next) : null;
      const next = want || (u.status === 'blocked' ? 'active' : 'blocked');
      if (next === u.status) return ctx.redirect('/users');
      ctx.db.prepare('UPDATE users SET status = ? WHERE id = ?').run(next, u.id);
      if (next === 'blocked') {
        ctx.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(u.id);
        /* loopnight19: block kills app tokens, sign-in tickets and
           external OAuth grants too — unblocking must not resurrect
           credentials issued before the ban. */
        revokeAppTokens(ctx.db, { userId: u.id });
        revokeLoginTickets(ctx.db, u.id);
        revokeAllForSubject(ctx.db, ctx.cfg, `u:${u.id}`, sess.email);
        ctx.hub?.closeUser(u.id); /* loopnight117: same as ban-author — presence/receive die with the block, not 60s later */
      }
      audit(ctx.db, sess.email, next === 'blocked' ? 'user_block' : 'user_unblock', String(u.id));
    }
    return ctx.redirect('/users');
  }],
  // —— Community governance (T-35): announcement publishing surface + report queue ——
  ['GET', /^\/community\/announcements$/, (ctx) => {
    const sess = fullSess(ctx); if (!sess) return;
    return ctx.html(200, announcementsHqPage(ctx, sess));
  }],
  ['GET', /^\/community\/announcements\/new$/, (ctx) => {
    const sess = fullSess(ctx); if (!sess) return;
    return ctx.html(200, announcementFormPage(ctx, sess, null));
  }],
  ['GET', /^\/community\/announcements\/(\d+)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return ctx.html(200, announcementFormPage(ctx, sess, Number(m[1])));
  }],
  ['POST', /^\/community\/announcements$/, (ctx) => {
    const sess = fullSess(ctx); if (!sess) return;
    return announcementSave(ctx, sess, null);
  }],
  ['POST', /^\/community\/announcements\/(\d+)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return announcementSave(ctx, sess, Number(m[1]));
  }],
  ['POST', /^\/community\/announcements\/(\d+)\/(offline|republish|publish|delete)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    const id = Number(m[1]);
    const action = m[2];
    const now = Date.now();
    let info149 = null; /* loop149: missing id audited a fake action */
    if (action === 'offline') info149 = ctx.db.prepare('UPDATE announcements SET offline_at = ?, updated_at = ? WHERE id = ?').run(now, now, id);
    if (action === 'republish') info149 = ctx.db.prepare('UPDATE announcements SET offline_at = NULL, updated_at = ? WHERE id = ?').run(now, id);
    if (action === 'publish') info149 = ctx.db.prepare('UPDATE announcements SET published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?').run(now, now, id);
    if (action === 'delete') info149 = ctx.db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
    if (!info149 || !info149.changes) return ctx.redirect('/community/announcements?msg=invalid');
    audit(ctx.db, sess.email, `community_ann_${action}`, `ann=${id}`);
    return ctx.redirect('/community/announcements');
  }],
  ['GET', /^\/community\/reports$/, (ctx) => {
    const sess = fullSess(ctx); if (!sess) return;
    return ctx.html(200, reportsHqPage(ctx, sess));
  }],
  ['GET', /^\/community\/reports\/(\d+)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return ctx.html(200, reportDetailPage(ctx, sess, Number(m[1])));
  }],
  ['POST', /^\/community\/reports\/(\d+)\/(delete-content|ban-author|resolve|dismiss|restore-content|reopen)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return reportAction(ctx, sess, Number(m[1]), m[2]);
  }],
  // —— Community group-chat governance (phase 2) ——
  ['GET', /^\/community\/groups$/, (ctx) => {
    const sess = fullSess(ctx); if (!sess) return;
    return ctx.html(200, groupsHqPage(ctx, sess));
  }],
  ['GET', /^\/community\/groups\/(\d+)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    const html = groupDetailHqPage(ctx, sess, Number(m[1]));
    return html ? ctx.html(200, html) : ctx.redirect('/community/groups');
  }],
  ['POST', /^\/community\/groups\/(\d+)\/(dissolve)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return groupHqAction(ctx, sess, m, m[2]);
  }],
  ['POST', /^\/community\/groups\/(\d+)\/members\/(\d+)\/(kick|mute|unmute|transfer)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return groupHqMemberAction(ctx, sess, m);
  }],
  ['POST', /^\/community\/groups\/(\d+)\/messages\/(\d+)\/(delete|restore)$/, (ctx, m) => {
    const sess = fullSess(ctx); if (!sess) return;
    return groupHqMessageDelete(ctx, sess, m, m[3] === 'restore');
  }],
];
