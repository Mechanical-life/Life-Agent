// Site-wide shared header/footer components (unified header spec: see README).
// T-88 navigation consolidation (user decision, 2026-11-12): the header is
// slimmed to brand + search + menu button on every site; the menu button
// opens the site drawer (82% wide, grouped: Frequent / Product / Support,
// an appearance block and the user row pinned at the foot). T-94 (user
// ruling 2026-11-13): the bottom tab bar is GONE — navigation lives in
// the drawer only; the drawer already carries every former tab target.
// Themes: one cross-subdomain
// bw_theme cookie preference (T-85) — page() renders the grade from the
// cookie on every site alike; with no cookie the uniform default is
// "follow system". All copy goes through the dictionary layer (the chrome
// namespace in src/i18n.js, merged in T-27); this module only assembles.
import { pick, LANGS, LANG_META, htmlLang, langDir } from './i18n.js';
import { pathFor, SEG_BY_LANG } from './pathmap.js';
import { billingState, siteSubject } from './billing.js';
import { upgradeLayerHtml } from './upgrade-layer.js';

/* loopnight57: charAt(0) on an emoji-first display name rendered a
   lone surrogate in the drawer avatar; take the first code point. */
export const initialOf = (s, fb = '?') => { /* loop82: whole grapheme, mirror of client bwInitial */
  const t = String(s ?? '').trim(); if (!t) return fb;
  try {
    const seg = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
    const g = seg.segment(t)[Symbol.iterator]().next().value.segment;
    return seg.segment(g.toUpperCase())[Symbol.iterator]().next().value.segment;
  } catch { const a = Array.from(t); return a[0].toUpperCase(); }
};
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Footer trust-badge row: Creem's official "Verified by Creem" badge. The Creem
// markup below is the official snippet exactly as provided (source:
// goals/bot-work-site-group/hidden_files/creem-badge-snippet-2026-11-22.html) -
// never restyle, reword or redraw it. (The complay verification badge that used
// to share this row was removed in T-165, 2026-11-30: verify.egame.dev is
// offline, and no egame mention remains on any Bot Work surface.)
export const CREEM_BADGE_HTML = `<a href="https://www.creem.io/" target="_blank" rel="noopener" style="display:inline-flex;align-items:center;gap:6px;padding:8px 13px;border-radius:10px;border:2px solid #151617;background:#F5F2F0;box-shadow:0 2px 0 0 #151617;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1;text-decoration:none"><span style="color:#5b5c5e;font-weight:600">Verified by</span><svg width="14" height="14" viewBox="0 0 121 121" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="display:block;flex:0 0 auto"><path d="M22.1102 11C24.1187 11 25.9669 12.0982 26.9281 13.8619L51.2059 58.4106C52.5699 60.9134 55.7048 61.8368 58.2077 60.473C60.7108 59.109 61.6342 55.9742 60.2701 53.4712L41.5466 19.113C39.554 15.4566 42.2004 11 46.3645 11H103.806C107.885 11 110.539 15.2933 108.715 18.9416L65.0579 106.254C63.0356 110.298 57.2654 110.298 55.2431 106.254L11.5863 18.9416C9.76212 15.2933 12.4156 11 16.4946 11H22.1102Z" fill="#B09CFB"/></svg><span style="color:#151617;font-weight:700">Creem</span></a>`;

// OG signature: one fixed set worldwide, English copy (user decision, 2026-11-11: shared by shares/invites/dynamic signatures, no regional split, no Chinese).
// Content policy, 2026-11-11 18:54: no slogan-style signatures; write concrete information — what this is and what it can do.
// Decoupled from the pages' own <title>/meta description — pages can switch among 15 languages, but the shared signature is always this English set.
export const OG = {
  title: 'Bot Work — AI agents with your own API key',
  desc: 'Bot Work: chat with AI agents powered by your own API key, use tools and memory, download the apps and framework package, and use one account across chat and downloads.',
  // F-3 (T-72): og:image must be an absolute URL — scrapers (Telegram etc.) do not resolve relative paths,
  // and a relative URL gets the whole share card discarded. The bare domain is the fixed global entry, consistent with the one-global-OG policy.
  image: 'https://botswork.me/logo.jpg',
  siteName: 'Bot Work',
};

// Review-hide variant of the OG signature (cfg.reviewHide): the fixed
// set above names the store and shop-order tracking; while the store
// face is hidden for a payment-provider review, the share signature
// must not present it either. Same fixed-English policy, store-free.
export const OG_REVIEW = {
  title: 'Bot Work — AI agents with your own API key',
  desc: 'Bot Work: chat with AI agents powered by your own API key, use tools and memory, download the apps and framework package, and use one account across chat and downloads.',
  image: OG.image,
  siteName: OG.siteName,
};

// Themes (D-6/D-14, converged by T-213, user ruling 2026-12-04): three
// grades only — porcelain white (light) / ink night (dark) / follow
// system. The retired grades (deep night 'dark', warm paper, mist cyan)
// were already neutralised to plain grays by T-191; the user then asked
// why superseded designs were still shipped, so they are gone entirely.
// A stored cookie naming a retired grade resolves to 'system' (see
// resolveThemePref) — never to a missing skin.
export const THEMES = [
  { key: 'light', bg: '#F3F3F3' },
  { key: 'ink', bg: '#0E0E0E' },
  { key: 'system', bg: '' },
];

// Footer social list (T-46, user order 2026-11-11): defined in one place; adding a platform later only changes this spot.
// Telegram = BotWork's own channel. The X entry (which pointed at the main site's account, reused under the
// 2026-11-11 order) was REMOVED by T-121 under the user's 2026-11-17 red line: Bot Work carries no association
// with egame anywhere on its user surfaces, links included. Re-add X only with a Bot Work-owned account.
// Instagram is not listed: the main site has no public Instagram link and there is no address to reuse; when the user provides one, add a line here — never fabricate.
// Icons are hand-drawn SVG in the same style as the main site's social row: Telegram = feather stroke paper plane (stroke 2, round caps), X = glyph fill.
// Labels are brand proper names, common to all 15 languages, used directly as aria-label/title; they do not enter the dictionary.
export const SOCIALS = [
  {
    // Brand marks are the ONE exception to the site's monochrome line
    // icon language (user ruling 2026-11-13): Telegram renders as its
    // official blue disc with the white paper plane; the plane glyph
    // itself stays the site's hand-drawn path, recoloured onto the disc.
    key: 'telegram', label: 'Telegram', href: 'https://t.me/botwork_Official',
    icon: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="12" fill="#229ED9"/><g transform="translate(2.7 3) scale(0.77)" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2L11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></g></svg>',
  },
];

// Static asset versions (item 122 speed policy: versioned URLs -> long edge caching; bump when shipping new statics and the URLs change).
// ASSET_V versions the JS/HTML shell and bumps on every release. CSS_V versions ONLY app.css and bumps
// solely when app.css itself changes (decoupled 2026-11-22): a JS/HTML-only release must not invalidate
// the stylesheet's browser/SW caches — that forced cold CSS download on nearly every release was the main
// cause of the "CSS sometimes loads slowly" complaint (diagnosis: css-slow-diagnosis-2026-11-22.md).
// The sw.js CACHE name and its app.css PRECACHE entry follow CSS_V, never ASSET_V.
export const ASSET_V = '20261229-loop362';
export const CSS_V = '20261229-loop362';

// App/Web split Batch A (2026-12-15, Liam direction: Life app =
// dialogue + tools, web-only pages stay on the web — ChatGPT app vs
// OpenAI.com). ONE classification registry for every nav entry:
//   'app'  = app core (chat/tools/connectors/account/wallet/store/
//            plugin/settings/check-update) — shown everywhere.
//   'web'  = web-only (home/modules/pricing/docs/api/apps/bute/HQ/
//            marketing/download) — entry hidden inside Life, the
//            route itself is NEVER blocked (deep links keep working).
//   'both' = shown everywhere; with exit:'browser' the tap leaves
//            through the browser surface inside Life instead of a
//            top-level navigation that would flush the chat/account
//            page (help/status, terms, privacy — necessary links).
// Server rendering cannot see the Life bridge, so entries are tagged
// data-bw-entry / data-bw-exit and the head contract below resolves
// the surface before first paint. Untagged entries default to 'both'
// (fail-open: a missed tag shows an entry, never hides a core one).
export const SURFACE_ENTRIES = {
  home: 'web', chat: 'app', shop: 'both', plugin: 'both',
  bute: 'web', docs: 'web', api: 'web', help: 'both',
  apps: 'web', pricing: 'web', terms: 'both', privacy: 'both',
  account: 'app', settings: 'app', connectors: 'app',
};
export const SURFACE_EXITS = { help: 'browser', terms: 'browser', privacy: 'browser' };
export const surfaceAttrs = (key) => {
  const cls = SURFACE_ENTRIES[key] || 'both';
  const exit = SURFACE_EXITS[key];
  return ` data-bw-entry="${cls}"${exit ? ` data-bw-exit="${exit}"` : ''}`;
};

// Life app signal contract (Batch A): the native bridge is the only
// signal today — Life deliberately keeps the stock WebView UA (the
// Cloudflare login-challenge exemption rides on it), so no UA marker
// is added here; that stays a later native batch. Contract: inside
// Life, window.MLFProxy exists before page JS runs and exposes at
// least one of getAppVersion/checkForUpdate/openInternalBrowser.
// The inline head script stamps <html data-bw-surface="life|web">
// before first paint (no flash of web-only entries), exposes
// window.BwSurface for app.js/agent-chat.js (command palette, help),
// rewrites [data-bw-app-href] brand links to the chat surface, and
// routes [data-bw-exit="browser"] taps through the native internal
// browser (fallback: new tab, then plain navigation — the route is
// never dead). Plain web: everything is a no-op.
const SURFACE_HEAD = `<style>html[data-bw-surface="life"] [data-bw-entry="web"]{display:none!important}</style>
<script>(function(){try{
var p=window.MLFProxy;
var life=!!(p&&(typeof p.getAppVersion==='function'||typeof p.checkForUpdate==='function'||typeof p.openInternalBrowser==='function'));
document.documentElement.setAttribute('data-bw-surface',life?'life':'web');
function openWeb(url){if(!url)return false;
  if(life){try{if(typeof p.openInternalBrowser==='function'&&p.openInternalBrowser(url))return true;}catch(e){}}
  var w=null;try{w=window.open(url,'_blank','noopener');}catch(e){}
  if(w)return true;location.href=url;return true;}
window.BwSurface={isLifeApp:function(){return life;},
  entryVisible:function(cls){return !life||cls!=='web';},
  openWeb:openWeb};
if(!life)return;
document.addEventListener('DOMContentLoaded',function(){
  document.querySelectorAll('[data-bw-app-href]').forEach(function(a){a.href=a.getAttribute('data-bw-app-href');});
});
document.addEventListener('click',function(ev){
  if(ev.defaultPrevented||ev.metaKey||ev.ctrlKey||ev.shiftKey||ev.altKey||ev.button!==0)return;
  var a=ev.target&&ev.target.closest?ev.target.closest('a[data-bw-exit="browser"]'):null;
  if(!a||!a.href)return;ev.preventDefault();openWeb(a.href);
},true);
}catch(e){}})();</script>`;

const ICON_SEARCH = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.6"/><path d="m15.8 15.8 4.6 4.6"/></svg>';
const ICON_MENU = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M9.5 4.5v15"/></svg>';
const ICON_CLOSE = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const ICON_GLOBE = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><path d="M3.4 12h17.2M12 3.4c2.5 2.3 3.8 5.2 3.8 8.6s-1.3 6.3-3.8 8.6c-2.5-2.3-3.8-5.2-3.8-8.6S9.5 5.7 12 3.4z"/></svg>';
const ICON_DOWNLOAD = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.8v10.6"/><path d="m7.4 10.2 4.6 4.6 4.6-4.6"/><path d="M4.4 19.6h15.2"/></svg>';

const ICON_THEME = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="8.4"/><path d="M12 3.6a8.4 8.4 0 0 1 0 16.8z" fill="currentColor" stroke="none"/></svg>';

// Theme / language option lists are ONE component with two homes: the
// site drawer's pinned appearance block and the header popovers below.
// Both render the same buttons — app.js binds them all by delegation
// ([data-theme-opt] clicks, [data-lang] clicks), so behaviour can never
// drift between the two homes.
export function themeOptsHtml(s) {
  return THEMES.map(t => t.key === 'system'
    ? `<button type="button" role="option" data-theme-opt="system" aria-selected="false"><span class="theme-dot theme-dot-system" aria-hidden="true"></span>${s.theme.system}</button>`
    : `<button type="button" role="option" data-theme-opt="${t.key}" aria-selected="false"><span class="theme-dot" style="background:${t.bg}" aria-hidden="true"></span>${s.theme[t.key]}</button>`).join('');
}
export function langOptsHtml(lang) {
  return LANGS.map(l => `<button type="button" role="option" data-lang="${l}" aria-selected="${lang === l}">${LANG_META[l].name}</button>`).join('');
}

// Header (T-88 sketch 4-H1, revised twice by user rulings 2026-11-13):
// menu + brand on the start side, then search + theme + language in
// the end-side group, in that relative order. Theme and language came
// BACK as direct header buttons (the T-88 move into the drawer alone
// made both too deep); they open the pre-T-88 popover form (app.js
// [data-pop] machinery, one panel at a time) stocked with the drawer's
// own option components. The drawer's appearance block stays as-is —
// same components, second home. Account / install remain drawer-only.
// At 390px the buttons are icons (the language name collapses away)
// so the row never overflows.
// T-92 (user ruling 2026-11-13, supersedes the earlier same-day order
// "logo, search, theme, language, menu"): the menu button moved to
// the START edge, before the brand — it opens the site drawer, which
// slides from the start edge too (inset-inline-start), so the entry
// and the panel it opens now live on the same side in LTR and RTL.
export function header({ site, lang = 'zh', links, seg = null, railClosed = false, hasRail = false }) {
  const s = pick('chrome', lang);
  const meta = LANG_META[lang] || LANG_META.zh;
  // T-98 chat header slimming (user ruling 2026-11-13): on the chat
  // site the header used to stack THREE rows over the conversation —
  // site header, the Agent/AI switch capsule on its own row, and the
  // chat tool row. Now the header carries at most the mode switch
  // itself, and the site-level buttons (search / theme / language)
  // leave the chat header entirely: all three live in the site drawer
  // already (search row, appearance block, language list), so nothing
  // becomes unreachable. Other sites keep the full header unchanged.
  if (site === 'chat') {
    const c = pick('chat', lang);
    const segHtml = seg
      ? `<nav class="bw-seg bw-seg-head" data-hl-host aria-label="${esc(c.segAgent || 'Agent')} / ${esc(c.segAi || 'AI')}"><a href="/agent"${seg === 'agent' ? ' class="is-cur" aria-current="page"' : ''}>${esc(c.segAgent || 'Agent')}</a><a href="/ai" data-bw-entry="web"${seg === 'ai' ? ' class="is-cur" aria-current="page"' : ''}>${esc(c.segAi || 'AI')}</a></nav>` /* loopnight62: page links are navigation, not tabs; current page was visual-only and the label was hardcoded English */
      : '';
    return `<header class="bw-header bw-header-chat">
  <div class="bw-header-in">
    <button class="bw-iconbtn bw-menubtn" type="button" data-drawer-open aria-haspopup="dialog" aria-expanded="${hasRail && !railClosed ? 'true' : 'false'}" aria-label="${s.menu}">${ICON_MENU}</button>
    <a class="bw-brand" href="${links.home}" data-bw-app-href="${links.chat}">
      <span class="bw-logo-badge"><img src="/logo.jpg" alt="Bot Work logo" width="34" height="34" decoding="async" draggable="false"></span>
      <span class="bw-brand-tx"><strong>${s.brand}</strong><small>${s.byline}</small></span>
    </a>
    ${segHtml}
  </div>
</header>`;
  }
  return `<header class="bw-header">
  <div class="bw-header-in">
    <button class="bw-iconbtn bw-menubtn" type="button" data-drawer-open aria-haspopup="dialog" aria-expanded="${hasRail && !railClosed ? 'true' : 'false'}" aria-label="${s.menu}">${ICON_MENU}</button>
    <a class="bw-brand" href="${links.home}" data-bw-app-href="${links.chat}">
      <span class="bw-logo-badge"><img src="/logo.jpg" alt="Bot Work logo" width="34" height="34" decoding="async" draggable="false"></span>
      <span class="bw-brand-tx"><strong>${s.brand}</strong><small>${s.byline}</small></span>
    </a>
    <div class="bw-header-right">
      <button class="bw-iconbtn" type="button" data-cmdk aria-label="${s.cmdkOpen}">${ICON_SEARCH}</button>
      <button class="bw-iconbtn" type="button" data-pop="theme" aria-haspopup="dialog" aria-expanded="false" aria-label="${s.themeLabel}">${ICON_THEME}</button>
      <button class="bw-iconbtn bw-langbtn" type="button" data-pop="lang" aria-haspopup="dialog" aria-expanded="false" aria-label="${s.lang}">${ICON_GLOBE}<span class="bw-langbtn-tx">${meta.name}</span></button>
    </div>
    <div class="bw-hpop" data-pop-panel="theme" hidden role="dialog" aria-label="${s.themeLabel}"><div class="bw-dthemes" role="listbox" aria-label="${s.themeLabel}">${themeOptsHtml(s)}</div></div>
    <div class="bw-hpop bw-hpop-lang" data-pop-panel="lang" hidden role="dialog" aria-label="${s.lang}"><div class="bw-dlangs" role="listbox" aria-label="${s.lang}">${langOptsHtml(lang)}</div></div>
  </div>
</header>`;
}

// Footer (slimmed by user ruling 2026-11-13): the old footer ate
// nearly half a phone screen — big logo block, a prose paragraph
// restating the nav, two rows of large links, and a full-width
// back-to-top capsule. Now: brand + nav links + socials on one
// flowing row, support / status / rights on one small
// meta row. The prose paragraph is gone (the links themselves are
// the explanation). No link was removed — only the presentation
// shrank. Social icons carry their own brand marks (see SOCIALS).
// T-163 (user ruling 2026-11-30): slimmer still — the legal/status
// links and the trust badges share one sub row, and back-to-top left
// the footer flow entirely: it is a floating viewport-bottom-centre
// button (.bw-totop) that only appears after deep scrolling.
// T-164 (user ruling 2026-11-30): the copyright line is the fixed
// legal line carried by the chrome dict's footRights value.
export function footer({ lang = 'zh', links, site = '' }) {
  const s = pick('chrome', lang);
  const a = pick('auth', lang);
  // Store surface only (external-audit fix, 2026-11-20): a direct link to the
  // after-sales & refund policy section on the order-lookup page. The label
  // reuses the policy's own shop-namespace title (already in all 15 languages).
  const refundLink = site === 'shop' ? `<a href="${links.shop}/order#refund-policy">${pick('shop', lang).as.policyT}</a>` : '';
  // Trust-badge row: Creem's official badge, integrated verbatim.
  // T-165 (user ruling 2026-11-30): the complay verification badge that
  // used to lead this row is REMOVED — egame.dev and verify.egame.dev
  // were taken offline, so its live-rendered image source is dead and
  // the footer showed a broken image. The 2026-11-22 exception that
  // allowed the badge is retired with it; the verification record
  // itself stays untouched in the egame database. Creem stays.
  const trustBadges = `<div class="bw-foot-badges">${CREEM_BADGE_HTML}</div>`;
  const socials = SOCIALS.map(x => `<a class="bw-social-btn bw-social-${x.key}" href="${x.href}" target="_blank" rel="noopener noreferrer" aria-label="${x.label}" title="${x.label}">${x.icon}</a>`).join('');
  // T-98 footer slimming, second pass (user ruling 2026-11-13 16:50):
  // the nine site-nav links duplicated the drawer one-for-one and the
  // support-email row duplicated the help page's own contact card, so
  // both are gone. What remains: brand + rights on the main row with
  // socials, and ONE small row of links the drawer
  // does not carry (terms, privacy) plus the live status link. The
  // support email lives on the help page contact card only.
  // (Back-to-top rode this row until T-163 floated it, see above.)
  return `<footer class="bw-footer">
  <div class="bw-footer-in">
    <div class="bw-foot-main">
      <span class="bw-foot-brand"><span class="bw-logo-badge bw-logo-sm"><img src="/logo.jpg" alt="" width="24" height="24" loading="lazy" decoding="async" draggable="false"></span><strong>${s.brand}</strong></span>
      <span class="bw-foot-copy">© ${s.footRights}</span>
      <div class="bw-foot-social" data-bw-entry="web">${socials}</div>
    </div>
    <div class="bw-foot-sub">
      <nav class="bw-foot-links" aria-label="${s.drawerNav}"><!-- loopnight67: was hardcoded English -->
        <a href="${links.apps}"${surfaceAttrs('apps')}>${s.nav.apps}</a>
        <a href="${links.home}/pricing"${surfaceAttrs('pricing')}>${pick('legal', lang).pricing.t}</a>
        <a href="${links.auth}/terms"${surfaceAttrs('terms')}>${a.termsT}</a>
        <a href="${links.auth}/privacy"${surfaceAttrs('privacy')}>${a.privacyT}</a>
        ${refundLink}
        <a class="bw-foot-status" data-status-link href="${links.help}"${surfaceAttrs('help')}><span class="dot" data-status-dot aria-hidden="true"></span><span data-status-tx>${s.statusPage}</span></a>
      </nav>
      <div data-bw-entry="web">${trustBadges}</div>
    </div>
  </div>
  <div class="bw-brand-strip" aria-hidden="true"></div>
  <button type="button" class="bw-totop" data-toplink aria-label="${s.backTop}" title="${s.backTop}" aria-hidden="true" tabindex="-1">↑</button>
</footer>`;
}

// Navigation icons, shared by the site drawer's rows. (The bottom tab
// bar that also consumed this map was removed by the T-94 ruling of
// 2026-11-13 — the drawer is the only navigation now.)
export const TAB_ICONS = {
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11.2 12 3l9 8.2"/><path d="M5.5 9.8V21h13V9.8"/><path d="M9.8 21v-6.2h4.4V21"/></svg>',
  chat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5c-1.5 0-3-.4-4.2-1.1L3 20l1.2-5.3A8.5 8.5 0 1 1 21 11.5z"/></svg>',
  shop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l-1.1 12.2a1 1 0 0 1-1 .8H7.1a1 1 0 0 1-1-.8L5 8z"/><path d="M9 10V6.5a3 3 0 0 1 6 0V10"/></svg>',
  account: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="3.8"/><path d="M4.5 20.5c.9-3.9 4-5.8 7.5-5.8s6.6 1.9 7.5 5.8"/></svg>',
};


// T-88 site drawer (sketch 2-W82 + 3-GRP): 82% wide (capped on wide
// viewports), dimmed exposed edge, grouped destinations (Frequent /
// Product / Support in bottom-tab order), then a pinned foot with the
// appearance block (theme chips + language list — the T-83 theme-spread
// origin moved here with the theme controls) and the user row. Closing
// paths (app.js): scrim tap, Esc, the in-drawer close button, and
// picking any destination (the row click closes before navigating).
export const DRAWER_ICONS = {
  home: TAB_ICONS.home, chat: TAB_ICONS.chat, shop: TAB_ICONS.shop,
  plugin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="7" height="7" rx="1.8"/><rect x="13" y="4" width="7" height="7" rx="1.8"/><rect x="4" y="13" width="7" height="7" rx="1.8"/><path d="M16.5 13.5v6M13.5 16.5h6"/></svg>',
  bute: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.4 20 7.8v8.4l-8 4.4-8-4.4V7.8z"/><path d="M4 7.8 12 12.2 20 7.8"/><path d="M12 12.2v8.4"/></svg>',
  docs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.8 3.4h7L19 8.6v11.9H6.8z"/><path d="M13.6 3.4v5.4H19"/><path d="M9.4 13.2h5.2M9.4 16.6h5.2"/></svg>',
  api: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.6 7.8 4.4 12l4.2 4.2"/><path d="M15.4 7.8l4.2 4.2-4.2 4.2"/></svg>',
  help: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.6"/><path d="M9.7 9.5A2.55 2.55 0 0 1 12 7.9c1.4 0 2.5 1 2.5 2.2 0 1.7-2.3 2-2.3 3.5"/><circle cx="12.2" cy="16.9" r=".6" fill="currentColor" stroke="none"/></svg>',
};
const DRAWER_GROUPS = [
  // T-121 (user ruling 2026-11-17): community is out of the site group —
  // no drawer entry anywhere. The community surface itself still serves
  // by direct address (legacy backend, untouched); it is simply no
  // longer linked from the eight redesigned pages.
  // Plugin market (user ruling 2026-11-21): sits right next to the shop
  // in Frequent — it is a public catalogue, so the row renders in both
  // sign-in states like every other destination here.
  { labelKey: 'grpCommon', keys: ['home', 'chat', 'shop', 'plugin'] },
  { labelKey: 'grpProduct', keys: ['bute', 'docs', 'api'] },
  { labelKey: 'grpSupport', keys: ['help'] },
];
// T-213 dead-code note: the drawer's announcement dot (the community
// row's unread marker) was retired with the community slot in T-121,
// but its render branch survived in row() for two more weeks — the
// branch is deleted now (t88's T-94 test had been asserting its absence
// all along). The annDot parameter stays in the signature because
// page()/server.js still thread it; that plumbing is on the follow-up
// list in the T-213 report, not silently half-removed here.
export function drawer({ site, lang = 'zh', links, user = null, annDot = false, db = null, cfg = null, dappOpen = false }) {
  const s = pick('chrome', lang);
  const meta = LANG_META[lang] || LANG_META.zh;
  const row = (k) => {
    const cur = k === site;
    // Help carries the live status dot; app.js lights every
    // [data-status-dot] on the page from the same /status.json read.
    const st = k === 'help' ? '<span class="bw-dstatus" data-status-dot aria-hidden="true"></span>' : '';
    // The market lives on the plugin subdomain root; the drawer's
    // destination is its catalogue path, per the cross-subdomain
    // link discipline (links.plugin is the bare subdomain origin).
    const href = k === 'plugin' ? `${links.plugin}/market` : links[k];
    return `<a class="bw-drow${cur ? ' is-cur' : ''}" href="${href}" data-dnav="${k}"${surfaceAttrs(k)} ${cur ? 'aria-current="page"' : ''}>${DRAWER_ICONS[k]}<span class="bw-drow-tx">${s.nav[k]}</span>${st}</a>`;
  };
  // Review-hide: the shop and plugin-market rows leave the drawer on
  // every site (the faces themselves 404 in server.js; the drawer must
  // not keep pointing at them). Client surfaces that read the drawer
  // (the command palette builds its page list from these anchors)
  // follow automatically.
  const groups = DRAWER_GROUPS.map(g => {
    const keys = cfg?.reviewHide ? g.keys.filter(k => k !== 'shop' && k !== 'plugin') : g.keys;
    // Batch A: a group whose rows are all web-only (Product) takes its
    // label with it inside Life — no orphan heading over hidden rows.
    const grpCls = keys.length && keys.every(k => (SURFACE_ENTRIES[k] || 'both') === 'web') ? 'web' : 'both';
    return `<p class="bw-dgroup" data-bw-entry="${grpCls}">${s[g.labelKey]}</p>${keys.map(row).join('')}`;
  }).join('');
  const themeOpts = themeOptsHtml(s);
  const langOpts = langOptsHtml(lang);
  const userRow = user
    ? `<a class="bw-duser" href="${links.auth}"><span class="bw-davatar" aria-hidden="true">${esc(initialOf(user.display_name || user.email, 'A'))}</span><span class="bw-duser-tx"><b>${esc(user.display_name || user.email || '')}</b><small>${s.drawerUserSub}</small></span><span class="bw-dchev" aria-hidden="true">›</span></a>`
    : `<div class="bw-dguest"><a class="bw-dguest-in" href="${links.auth}/">${s.login}</a><a class="bw-dguest-up" href="${links.auth}/register">${s.register}</a></div>`;
  // Subscription + usage block (plan book 2026-11-18: the account row, with
  // the subscription block directly under it). The site drawer catches up
  // with the chat sidebar's .ag-sub — same markup, same chat dictionary,
  // same billingState view. Server-rendered only when the caller threaded
  // db+cfg through page(); the owner sees no numbers (unmetered by ruling)
  // and a failed read renders nothing rather than a guessed figure.
  let subBlock = '';
  if (user && db && cfg) {
    let st = null;
    try { st = billingState(db, cfg, siteSubject(user.id)); } catch { st = null; }
    if (st) {
      const c = pick('chat', lang);
      const planName = c.bfStatusNokey || 'Own API';
      const usage = st.hasAccountKey ? (c.bfNoFallback || '') : (c.bfBodyNokey || '');
      subBlock = `<div class="ag-sub">
        <div class="ag-sub-row"><span class="ag-plan">${esc(planName)}</span><p class="ag-sub-usage">${esc(usage)}</p></div>
      </div>`;
    }
  }
  return `<div class="bw-scrim" data-drawer-scrim hidden></div>
<aside class="bw-drawer" data-drawer tabindex="-1" role="dialog" aria-modal="true" aria-label="${s.drawerNav}" aria-hidden="true" inert>
  <div class="bw-dtop">
    <span class="bw-logo-badge"><img src="/logo.jpg" alt="" width="32" height="32" loading="lazy" decoding="async" draggable="false"></span>
    <strong>${s.brand}</strong>
    <button class="bw-iconbtn bw-dclose" type="button" data-drawer-close aria-label="${s.closeB}">${ICON_CLOSE}</button>
  </div>
  <button class="bw-dsearch" type="button" data-cmdk>${ICON_SEARCH}<span>${s.cmdkOpen}</span></button>
  <nav class="bw-dscroll" aria-label="${s.drawerNav}">${groups}</nav>
  <div class="bw-dfoot">
    <div class="bw-dapp">
      <button class="bw-dapp-hd" type="button" data-dapp-toggle aria-expanded="${dappOpen ? 'true' : 'false'}" aria-controls="bwDappBody"><span class="bw-dapp-t">${s.appearanceT}</span><span class="bw-dchev" aria-hidden="true">›</span></button>
      <div class="bw-dapp-body" id="bwDappBody"${dappOpen ? '' : ' hidden'}>
        <div class="bw-dthemes" role="listbox" aria-label="${s.themeLabel}">${themeOpts}</div>
        <button class="bw-dlangbtn" type="button" data-lang-toggle aria-expanded="false">${ICON_GLOBE}<span>${meta.name}</span><span class="bw-dchev" aria-hidden="true">›</span></button>
        <div class="bw-dlangs" data-lang-panel hidden role="listbox" aria-label="${s.lang}">${langOpts}</div>
      </div>
    </div>
    <button class="bw-dinstall" type="button" data-install data-bw-entry="web" hidden>${ICON_DOWNLOAD}<span data-install-text>${s.install}</span></button>
    ${userRow}
    ${subBlock}
  </div>
</aside>`;
}

// BwUi client-copy injection (a flat subset of the chrome dictionary; page-level copy is injected by each page's own script).
export function bwStrings(lang) {
  const s = pick('chrome', lang);
  const out = {};
  // soon* are server-rendered teaser-page keys (15 languages since loop58); they stay out of the client bundle only to avoid false hits on body keywords — this skip is NOT an i18n exemption.
  const skip = new Set(['soonTitle', 'soonBody', 'soonBack']);
  for (const [k, v] of Object.entries(s)) if (typeof v === 'string' && !skip.has(k)) out[k] = v;
  for (const [k, v] of Object.entries(s.nav || {})) out[`nav_${k}`] = v;
  return out;
}

// Review-hide string filter: the injected client bundle carries the
// nav labels for the shop / plugin market and the (currently unrendered)
// footTag site list; while reviewHide is on, those keys leave the bundle
// so the hidden faces are not named in any page's source either.
export function reviewStrings(lang, cfg) {
  const out = bwStrings(lang);
  if (cfg?.reviewHide) { delete out.nav_shop; delete out.nav_plugin; delete out.footTag; }
  return out;
}

// Theme resolution (T-85): ONE preference source for the whole site
// group — the cross-subdomain bw_theme cookie. The server renders the
// grade from the cookie it actually received, so every subdomain paints
// the same theme. No cookie (the visitor never chose) resolves to the
// 'system' preference on every page alike; the head inline script then
// resolves 'system' against prefers-color-scheme before first paint.
// Per-page hardcoded defaults are gone: pages never pass a theme again.
// Rail preference (T-148 batch 34): the wide-screen site rail remembers
// its collapsed state in the cross-subdomain bw_rail cookie, following
// the bw_theme pattern — page() stamps the state class on <body> so the
// first frame already paints in the remembered geometry (no open-then-
// jump on every navigation). Anything but the exact 'closed' value
// resolves to the default: open.
export function resolveRailPref(cookieVal) {
  return cookieVal === 'closed' ? 'closed' : 'open';
}

// Drawer appearance fold (T-213, user ruling 2026-12-04): the drawer's
// appearance block (theme chips + language row) collapses under its
// title row — it was a permanent slab of the drawer foot. The state
// follows the bw_rail pattern: a cross-subdomain bw_dapp cookie, the
// server renders the remembered state so the first open is already
// right, and the DEFAULT is closed (the opposite of the rail, whose
// default is open). Anything but the exact 'open' value is closed.
export function resolveDappPref(cookieVal) {
  return cookieVal === 'open' ? 'open' : 'closed';
}

export const THEME_GRADES = ['light', 'ink'];
export function resolveThemePref(cookieVal) {
  if (THEME_GRADES.includes(cookieVal)) return { pref: cookieVal, ssr: cookieVal };
  // 'system', unset, garbage — and the retired grades ('dark', 'paper',
  // 'mist', T-213): all resolve to the one uniform default, 'system',
  // so a stored preference for a deleted skin lands on follow-system
  // rather than on a skin that no longer exists.
  return { pref: 'system', ssr: 'light' };
}

// theme-color follows the ACTIVE SKIN's real --bg (user ruling
// 2026-11-23: the browser chrome must not be dyed brand blue).
// This map mirrors app.css --bg per skin and app.js THEME_BG; the
// page-transition-smoothness test pins all three copies equal.
export const THEME_COLOR_BG = { light: '#F3F3F3', ink: '#0E0E0E' };

export function noindexErrorHtml(html) { /* loop143 */
  if (typeof html !== 'string') return html;
  let out = html
    .replace(/<link[^>]*rel="canonical"[^>]*>\n?/g, '')
    .replace(/<link[^>]*hreflang="[^"]*"[^>]*>\n?/g, '')
    .replace(/<meta[^>]*property="og:url"[^>]*>\n?/g, '');
  if (!/name="robots"[^>]*noindex/.test(out))
    out = out.replace(/<head[^>]*>/, m => m + '<meta name="robots" content="noindex,nofollow">');
  return out;
}
export function page({ title, desc = '', lang = 'zh', site, links, user = null, sessionStale = false, supportEmail, body, extraHead = '', selfOrigin = '', path = '', annDot = false, cfg = null, db = null, csrfToken = '', bodyClass = '', cookies = null, canonOrigin = '', canonTarget = null, canonInner = '', localeSeg = null, noChrome = false, noindex = false }) {
  const themeR = resolveThemePref(cookies && typeof cookies.bw_theme === 'string' ? cookies.bw_theme : '');
  // Indexing policy (T-15 recommendation adopted + T-27 expanded to 15 languages): canonicals each point at themselves (the current language version),
  // all 15 languages cross-link hreflang + x-default -> en. Since T-116 batch 4 the language-version URL
  // shape is the path-style address (/<target>/<locale-seg> + inner path) on the bare domain — the
  // canonical target the server computed — and surfaces outside that move (HQ, store, Mini App:
  // canonTarget null) keep the legacy same-path ?lang=<code> shape (the server still honors the
  // parameter and plants a cookie there).
  // loop142: error/private pages must not canonicalise to themselves
  // (a 404 canonical points crawlers at a dead URL in 15 languages).
  const seo = noindex ? '<meta name="robots" content="noindex,nofollow">\n' : canonTarget
    ? `<link rel="canonical" href="${esc(`${canonOrigin}${pathFor(canonTarget, lang, canonInner)}`)}">
${LANGS.map(l => `<link rel="alternate" hreflang="${LANG_META[l].html}" href="${esc(`${canonOrigin}${pathFor(canonTarget, l, canonInner)}`)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${esc(`${canonOrigin}${pathFor(canonTarget, 'en', canonInner)}`)}">
`
    : (selfOrigin && path
      ? `<link rel="canonical" href="${esc(`${selfOrigin}${path}?lang=${lang}`)}">
${LANGS.map(l => `<link rel="alternate" hreflang="${LANG_META[l].html}" href="${esc(`${selfOrigin}${path}?lang=${l}`)}">`).join('\n')}
<link rel="alternate" hreflang="x-default" href="${esc(`${selfOrigin}${path}?lang=en`)}">
`
      : '');
  // Review-hide: the OG signature swaps to the store-free variant.
  const og = cfg?.reviewHide ? OG_REVIEW : OG;
  const dir = langDir(lang);
  // T-92 (user ruling 2026-11-13): the chat site is a workbench surface —
  // the conversation and its composer own the whole height, so chat
  // renders NO site footer (per-site opt-out at the chrome layer).
  // Every other site keeps the shared footer exactly as before.
  const footHtml = site === 'chat' ? '' : footer({ lang, links, supportEmail, site });
  // Desktop rail (2026-11-22): pages that render the site drawer carry
  // body.bw-rail, which turns the drawer into a permanent column at the
  // wide breakpoint (app.css rail media list — desktop >=901px plus the
  // landscape-phone band plus the portrait-tablet band 720–900px
  // (batch 38) — + the app.js mode gate on the same list).
  // HQ and noChrome pages render no drawer, so no rail.
  const railCls = site !== 'hq' && !noChrome ? ' bw-rail' : '';
  // T-148 batch 34: the remembered rail state rides the same stamp —
  // body.bw-rail-closed only has meaning inside the rail media block
  // (app.css), so the narrow overlay drawer never sees the preference.
  const railPref = resolveRailPref(cookies && typeof cookies.bw_rail === 'string' ? cookies.bw_rail : '');
  const railClosedCls = railCls && railPref === 'closed' ? ' bw-rail-closed' : '';
  // T-213: the drawer's remembered appearance-fold state (default closed).
  const dappOpen = resolveDappPref(cookies && typeof cookies.bw_dapp === 'string' ? cookies.bw_dapp : '') === 'open';
  // T-172 upgrade purchase layer: rendered on every signed-in page
  // (chat included — its noChrome only drops the header/drawer, the
  // layer is the sidebar upgrade entry's in-place target). Guests get
  // nothing: there is no account to sell a plan to.
  const upgLayer = site !== 'hq' && user && db && cfg ? upgradeLayerHtml({ lang, user, db, cfg, links }) : '';
  return `<!DOCTYPE html>
<html lang="${htmlLang(lang)}"${dir === 'rtl' ? ' dir="rtl"' : ''} data-theme="${themeR.ssr}" data-theme-pref="${themeR.pref}" data-theme-default="${themeR.ssr}" data-site="${site}" data-cookie-domain="${esc(cfg?.cookieDomain || '')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
<meta name="theme-color" id="bw-tc" content="${THEME_COLOR_BG[themeR.ssr] || THEME_COLOR_BG.light}">
<style>html{background:#F3F3F3}html[data-theme="ink"]{background:#0E0E0E}</style>
${csrfToken ? `<meta name="bw-csrf" content="${esc(csrfToken)}">\n` : ''}${site === 'hq' ? '' : `<link rel="manifest" href="/pwa.webmanifest">\n`}<link rel="apple-touch-icon" href="/icon-180-v2.png">
<script>(function(){try{var d=document.documentElement;var m=document.cookie.match(/(?:^|; )bw_theme=([^;]*)/);var v=m?decodeURIComponent(m[1]):'';var ok=['light','ink'];var pref=ok.indexOf(v)>=0?v:'system';var r=pref;if(pref==='system'){r=(window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)?'ink':'light';}d.setAttribute('data-theme-pref',pref);d.setAttribute('data-theme',r);var tc=document.getElementById('bw-tc');if(tc){tc.setAttribute('content',({light:'#F3F3F3',ink:'#0E0E0E'})[r]||'#F3F3F3');}}catch(e){}})();</script>
${SURFACE_HEAD}
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
${seo}
${!noindex && canonTarget ? `<meta property="og:url" content="${esc(`${canonOrigin}${pathFor(canonTarget, lang, canonInner)}`)}">\n` : (!noindex && selfOrigin && path ? `<meta property="og:url" content="${esc(`${selfOrigin}${path}`)}">\n` : '')}<meta property="og:type" content="website">
<meta property="og:site_name" content="${OG.siteName}">
<meta property="og:title" content="${esc(og.title)}">
<meta property="og:description" content="${esc(og.desc)}">
<meta property="og:image" content="${og.image}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(og.title)}">
<meta name="twitter:description" content="${esc(og.desc)}">
<meta name="twitter:image" content="${og.image}">
<link rel="icon" type="image/jpeg" href="/logo.jpg">
<link rel="icon" type="image/png" sizes="192x192" href="/icon-192-v2.png">
<link rel="stylesheet" href="/app.css?v=${CSS_V}">
${extraHead}
</head>
<body class="${bodyClass}${railCls}${railClosedCls}">
<a class="bw-skip" href="#bw-main">${esc(pick('chrome', lang).skipToContent || 'Skip to main content')}</a>
${noChrome ? '' : header({ site, lang, links, seg: site === 'chat' ? (path === '/agent' ? 'agent' : path === '/ai' ? 'ai' : null) : null, railClosed: railPref === 'closed', hasRail: Boolean(railCls) })}
<main class="bw-main" id="bw-main" tabindex="-1">${site === 'auth' && !user && sessionStale ? `<p class="bw-sess-stale" role="alert">${esc(pick('auth', lang).sessStale || 'Your previous sign-in has ended (you may have signed in on another device, or it expired). Please sign in again.')}</p>` : ''}${body}</main>
${footHtml}
${site !== 'hq' && !noChrome ? drawer({ site, lang, links, user, annDot, db, cfg, dappOpen }) : ''}${upgLayer}
${localeSeg ? `<script>window.BW_PATH=${JSON.stringify({ seg: localeSeg, map: SEG_BY_LANG })};</script>\n` : ''}<script>window.BW_STRINGS=${JSON.stringify(reviewStrings(lang, cfg))};</script>
<script src="/season-fx.js?v=${ASSET_V}" defer></script>
<script src="/app.js?v=${ASSET_V}" defer></script>
<script src="/bw-motion.js?v=${ASSET_V}" defer></script>
<script src="/paste-md.js?v=${ASSET_V}" defer></script>
<script src="/ui.js?v=${ASSET_V}" defer></script>
<script src="/sheet.js?v=${ASSET_V}" defer></script>
<script src="/morph.js?v=${ASSET_V}" defer></script>
<script src="/navfollow.js?v=${ASSET_V}" defer></script>
<script>(function(){function ins(){try{var n=0;document.querySelectorAll('.rv:not(.in)').forEach(function(e){var r=e.getBoundingClientRect();if(r.bottom>0&&r.top<window.innerHeight){e.classList.add('in');n++;}});if(n)window.__bwRvInsured=(window.__bwRvInsured||0)+n;}catch(e){}}/* loopcont30: insurance only ran at load; jump-scroll/#anchor left whole account sections opacity:0 */var raf30=0;function soon30(){if(raf30)return;raf30=requestAnimationFrame(function(){raf30=0;ins();});}window.addEventListener('scroll',soon30,{passive:true});window.addEventListener('resize',soon30);window.addEventListener('hashchange',function(){setTimeout(ins,50);});window.addEventListener('pageshow',function(){setTimeout(ins,50);});document.addEventListener('visibilitychange',function(){if(!document.hidden)setTimeout(ins,50);});setTimeout(ins,600);setTimeout(ins,2000);ins();})();</script>
</body>
</html>`;
}

// Entrance-motion wrapper: reveal elements stagger by their data-delay index (JS side capped at 3 steps x 40ms since the 2026-11-23 retune — a few grouped waves, not a queue)
export const rv = (inner, i = 0, tag = 'div', cls = '') =>
  `<${tag} class="rv ${cls}" style="--rv-i:${Math.min(i, 3)}">${inner}</${tag}>`;
