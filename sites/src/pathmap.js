// Path-style URL layer (T-116 batch 4; user ruling 2026-11-17 00:55):
// every surface except HQ and the store moves from subdomains to
// botswork.me/<target>/<locale-seg>/... on the bare domain. This module
// is the single source of truth for the mapping tables — the inbound
// dispatcher (server.js), the outbound link rewriter (server.js), the
// canonical builder (chrome.js) and the client language switcher
// (app.js, via the injected window.BW_PATH) all consume these tables,
// so the four sides can never drift apart.
//
// Locale segment: one segment per language, BCP-47 shaped
// (<lang>-<REGION>). The segment encodes the LANGUAGE only; region
// (cn/intl) stays a server-side IP decision exactly as before and is
// not carried in the URL. The region part of each segment is the
// conventional region for that language (zh->CN, en->US, ...).
import { LANGS, normalizeLang } from './i18n.js'; /* loop120 */

export const SEG_BY_LANG = {
  zh: 'zh-CN', tw: 'zh-TW', en: 'en-US', ja: 'ja-JP', ko: 'ko-KR',
  es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ru: 'ru-RU', pt: 'pt-PT',
  it: 'it-IT', ar: 'ar-EG', hi: 'hi-IN', id: 'id-ID', vi: 'vi-VN',
};
export const segForLang = (lang) => (Object.hasOwn(SEG_BY_LANG, lang) ? SEG_BY_LANG[lang] : SEG_BY_LANG.en); /* loopnight31: 'constructor' returned a function */
const LANG_BY_SEG = Object.fromEntries(Object.entries(SEG_BY_LANG).map(([l, s]) => [s, l]));

// Resolve a segment to a language: exact canonical segment first, then
// the primary subtag with the same rules as Accept-Language negotiation
// (zh-Hant/zh-TW/zh-HK -> tw, in -> id). Returns null when the segment
// names no known language (an invalid segment).
export function langForSeg(seg) {
  /* loop61 exp P1: /chat/zh_CN/agent 404d — the underscore locale
     form (zh_CN, de_DE, pt_BR) is how many systems spell it; the
     segment layer must normalize it like cookie/?lang=/body do. */
  const s = String(seg || '').toLowerCase().replace(/_/g, '-');
  if (Object.hasOwn(LANG_BY_SEG, s)) return LANG_BY_SEG[s];
  return normalizeLang(s); /* loop120: cmn-Hans segment = zh, same as cookie/?lang=/AL */
}
// A segment candidate must be locale-shaped; this keeps inner paths
// like /chat/agent (second element 'agent') out of segment parsing.
export const isSegShape = (s) => /^[a-z]{2,3}([-_][a-z0-9]{2,8}){0,2}$/i.test(String(s || '')); /* loop61 underscore; loop62 three-segment zh_Hant_TW */

// Target segments on the bare domain. `site` is the existing internal
// site key the dispatcher hands the rewritten request to; `rootInner`
// is the inner path the segment root stands for when it differs from
// '/' (messages opens on the DM list, modules is the home site's
// /modules page wearing its own segment).
export const TARGETS = {
  home: { site: 'home' },
  chat: { site: 'chat' },
  account: { site: 'auth' },
  community: { site: 'community' },
  messages: { site: 'community', rootInner: '/dm' },
  docs: { site: 'docs' },
  help: { site: 'help' },
  modules: { site: 'home', rootInner: '/modules' },
  apps: { site: 'home', rootInner: '/apps' },
  bute: { site: 'bute' },
  api: { site: 'api' },
};
export const TARGET_NAMES = Object.keys(TARGETS);

// Which target segment an inner (site-relative) path belongs to. Used
// by the outbound rewriter (a /dm link inside a community page must
// land in the messages segment, not the community one) and by the
// no-segment inbound fallback. Unlisted heads fall back to the
// caller's current target. 'api' is deliberately unlisted: /api is a
// docs sub-page inside docs pages and the api site's root elsewhere —
// ambiguous heads resolve to the current surface instead.
const OWNER_BY_HEAD = {
  dm: 'messages', groups: 'messages',
  forum: 'community', announcements: 'community', u: 'community', handle: 'community', report: 'community',
  agent: 'chat', ai: 'chat', connectors: 'chat', share: 'chat',
  login: 'account', 'qr-login': 'account', 'app-magic': 'account', register: 'account', forgot: 'account', account: 'account', logout: 'account', terms: 'account', privacy: 'account',
  modules: 'modules', apps: 'apps', guide: 'docs', dev: 'docs',
};
export function ownerOf(innerPath, fallback) {
  const head = String(innerPath || '').split('/')[1] || '';
  return (Object.hasOwn(OWNER_BY_HEAD, head) ? OWNER_BY_HEAD[head] : null) || fallback || null; /* loopnight31 */
}

// API-style no-segment paths on the bare domain that must be dispatched
// to their owning site as-is (never redirected to a segmented address:
// fetch/XHR callers and the WS handshake cannot follow a page
// redirect). Returns the owning internal site key or null.
export function apiOwnerOf(path) {
  if (path === '/api/byok-proxy') return 'chat';
  // quicklogin1: the magic-link landing keeps its exact mailed address
  // (botswork.me/app-magic?t=) — dispatched to auth as-is, never
  // redirected to a segmented form (mail scanners + app deep link).
  if (path === '/app-magic') return 'auth';
  // The download machine surface (bundled releases + the framework
  // update feed) belongs to bute; the framework's default feed base is
  // the bare domain's /download/updates, so apex hits must dispatch to
  // bute as-is instead of dying in the home site's 404 (B1-L5).
  if (path.startsWith('/download/')) return 'bute';
  if (path === '/agent/hosted' || path.startsWith('/agent/hosted/')) return 'chat';
  if (path === '/agent/search') return 'chat';
  if (path === '/agent/frame-check') return 'chat'; /* loop124 */
  if (path === '/agent/four' || path.startsWith('/agent/four/')) return 'chat';
  if (path === '/agent/share' || path.startsWith('/agent/share/')) return 'chat';
  if (/^\/s\/[a-z0-9][a-z0-9-]{2,47}(\/data)?$/.test(path)) return 'chat';
  if (path.startsWith('/api/e2ee/')) return 'community';
  if (/^\/groups\/\d+\/messages\.json$/.test(path)) return 'community';
  return null;
}

// The canonical inner path for a target: the segment root absorbs the
// inner paths that name the same surface (the account segment root IS
// the auth site's /account page; the messages segment root IS /dm).
// T-193: the account target's segment REPLACES the auth site's native
// '/account' prefix — the auth route space lives under /account/*
// (/account/subscription/pay, /account/wallet, /account/tg/code, …),
// so the canonical path-style form drops that prefix wherever it
// appears (/account/<seg>/subscription/pay, never the doubled
// /account/<seg>/account/subscription/pay the rewriter used to emit).
// parsePathStyle + the auth dispatcher accept BOTH inner shapes, so
// already-scattered doubled links keep working.
export function canonInner(target, inner) {
  const p = !inner || inner === '/' ? '/' : String(inner).replace(/\/+$/, '') || '/';
  if (p === '/') return '';
  if (target === 'account' && p === '/account') return '';
  if (target === 'account' && p.startsWith('/account/')) return p.slice('/account'.length);
  if (target === 'messages' && p === '/dm') return '';
  if (target === 'modules' && p === '/modules') return '';
  if (target === 'apps' && p === '/apps') return '';
  return p;
}
// Build the path-style URL path for a target + language + inner path.
// Segment roots carry the trailing slash (/chat/zh-CN/); inner paths
// keep their natural shape (/chat/zh-CN/agent).
export function pathFor(target, lang, inner) {
  const ci = canonInner(target, inner || '/');
  return `/${target}/${segForLang(lang)}${ci ? ci : '/'}`;
}
// The target segment a request on a legacy subdomain site belongs to
// (drives the subdomain 301 fallback and canonicals on subdomain
// surfaces). Mirrors ownerOf's cross-segment cases for community.
export function targetForSite(site, innerPath) {
  if (site === 'auth') return 'account';
  if (site === 'home') return innerPath === '/modules' ? 'modules' : innerPath === '/apps' ? 'apps' : 'home';
  if (site === 'community') {
    const head = String(innerPath || '').split('/')[1] || '';
    return head === 'dm' || head === 'groups' ? 'messages' : 'community';
  }
  return Object.hasOwn(TARGETS, site) ? site : null; /* loopnight31 */
}

// Parse a bare-domain path as path-style. Outcomes:
//  - null: first element is no target segment (not a path-style URL)
//  - { status:'ok', target, lang, seg, inner }: canonical segment hit
//  - { status:'alias', target, lang, inner }: known language, segment
//    not the canonical one (en-GB) — caller 302s to the canonical form
//  - { status:'bad', target, inner }: segment-shaped but names no
//    language — caller drops the segment, treats the rest as inner
//  - { status:'missing', target, inner }: no segment at all
//    (/chat/agent) — caller 302s to the segmented form
export function parsePathStyle(path) {
  const parts = String(path || '').split('/');
  const target = parts[1] || '';
  if (!Object.hasOwn(TARGETS, target)) return null; /* loopnight31: /constructor/zh-CN/ parsed as a target */
  const seg = parts[2] || '';
  const restInner = '/' + parts.slice(2).filter(Boolean).join('/');
  if (!isSegShape(seg)) return { status: 'missing', target, inner: restInner === '/' ? '/' : restInner };
  const lang = langForSeg(seg);
  const innerParts = parts.slice(3).filter(Boolean);
  const inner = '/' + innerParts.join('/');
  if (!lang) return { status: 'bad', target, inner };
  // loopfix10 double-segment compat: links minted while SEG_PREFIX
  // lacked a target (apps) were rewritten a second time into
  // /apps/<seg>/<seg>/... — that inner locale segment is not a real
  // route head on any target, so strip exactly one and let the
  // caller 302 to the canonical single-segment form. A hyphenated
  // known-locale head is required, so ordinary slugs never match.
  if (innerParts[0] && /[-_]/.test(innerParts[0]) && isSegShape(innerParts[0]) && langForSeg(innerParts[0])) { /* loop61 */
    return { status: 'double', target, lang, seg, inner: '/' + innerParts.slice(1).join('/') };
  }
  const normInner = inner === '/' ? '/' : inner;
  if (SEG_BY_LANG[lang] !== seg) return { status: 'alias', target, lang, inner: normInner };
  return { status: 'ok', target, lang, seg, inner: normInner };
}

// Outbound rewriting of root-relative URLs rendered into HTML or sent
// as Location headers on path-style surfaces. Skips: static assets and
// machine surfaces (versioned files, icons, manifest, status feed,
// the E2EE API the client fetches), protocol-relative and
// non-root-relative values. The three OAuth start paths are rewritten
// to the pinned auth-subdomain origin (the callback addresses
// registered with the providers live there and must not move).
const REWRITE_SKIP = /^\/(?:app\.css|app\.js|ui\.js|agent-chat\.js|sheet\.js|group-chat\.js|miniapp\.js|e2ee-core\.js|e2ee-dm\.js|connectors\.js|logo\.jpg|sw\.js|pwa\.webmanifest|favicon\.ico|apple-touch-icon[^/]*|icon-[^/]*|pimg\/.*|status\.json|api\/e2ee\/.*)$/;
// Already-segmented URLs are final addresses (the layer's own redirects
// pass through the same exit) — rewriting them again would double the
// segment, so they are idempotence-exempt.
// loopfix10: derived from TARGET_NAMES so a new target can never
// drift out of the idempotence guard again (apps was missing and
// its canonical links got rewritten into double-segment 404s).
const SEG_PREFIX = new RegExp(`^/(?:${TARGET_NAMES.join('|')})/[a-z]{2,3}(?:[-_][a-z0-9]{2,8}){1,2}(?:/|$)`, 'i'); /* loop61; loop62 three-segment */
export function rewriteRootUrl(raw, { target, lang, authOrigin }) {
  if (typeof raw !== 'string' || !raw.startsWith('/') || raw.startsWith('//')) return raw;
  if (SEG_PREFIX.test(raw)) return raw;
  const q = raw.indexOf('?');
  const p = q >= 0 ? raw.slice(0, q) : raw;
  const qs = q >= 0 ? raw.slice(q) : '';
  if (REWRITE_SKIP.test(p)) return raw;
  const oauth = /^\/auth\/(github|google|telegram)$/.test(p);
  if (oauth && authOrigin) return `${authOrigin}${p}${qs}`;
  if (p.startsWith('/auth/')) return raw; // callback-shaped or unknown auth paths: never rewritten
  const owner = ownerOf(p, target);
  if (!owner) return raw;
  return `${pathFor(owner, lang, p)}${qs}`;
}
export function rewriteHtmlLinks(html, opts) {
  if (typeof html !== 'string' || !html.includes('/')) return html;
  return html.replace(/\b(href|action)="(\/[^"]*)"/g, (m, attr, url) => `${attr}="${rewriteRootUrl(url, opts)}"`);
}
