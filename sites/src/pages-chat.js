// chat.: Agent / AI split landing page (after SA's retirement, chat. is served by this site; /health lives here).
// Agent = the BotWork framework client (SA's capabilities have all migrated into the framework and run on user devices) — the card lands on the bute
//   download page, which is the framework's real entry; the site assumes no SA online service exists.
// The AI card enters the in-house model's public-beta page: model calls go through the configured modelApiUrl proxy hook; when unconfigured, state plainly
// "beta access in progress, capabilities limited, errors possible" and never pretend it can chat.
// The feedback entry really writes to the DB (feedback table, visible in HQ); training-data use requires explicit consent, is off by default, and can be withdrawn at any time.
import { page, rv, esc, ASSET_V, DRAWER_ICONS, TAB_ICONS, initialOf } from './chrome.js';
import { foldSearch, searchHit } from './search-fold.js'; /* loopnight63 */
import { pick, htmlLang } from './i18n.js'; /* loop104: initial usage percent per page language */
import { fmtPrice, stripDeadEmojiMark } from './shop.js';
import { DEFAULT_MODEL_NAME } from './config.js';
import { providerDirectory } from './provider-directory.js'; // decouple D4 leaf
export { providerDirectory }; // decouple D4: surface unchanged for hq et al.
import { BRAND_NAME } from './brand.js';
import { billingState, siteSubject } from './billing.js';
import { reviewFilterDocs } from './pages-docs.js';
import { marketCatalogFor, marketActionFor, confirmMarketDraft, cancelMarketDraft } from './market-chat.js';
import { frameworkMarathonCapable } from './marathon.js';
import { pluginPurchaseView, createPluginPurchase, pluginPurchaseOrderStatus, mySubmissionsFor, createMarketSubmission, resubmitMarketSubmission } from './market-purchase.js';
import { connectorsPage } from './pages-connectors.js';
import { sharePage } from './chat-share.js';
import { loginGateUrl } from './next-url.js'; /* loopnight101 */
import { handleFour } from './four-surfaces.js';
import { frameCheckRoute } from './frame-check.js';
import {
  walletChatState, walletTopupAction, walletPointsBuyAction, walletSubscribeAction, walletAutosettleAction,
  walletRuleRevoke, confirmWalletDraft, cancelWalletDraft,
} from './wallet-chat.js';
import {
  storeCatalogFor, storeProductFor, storeQuoteFor, createStoreOrder,
  storeOrdersFor, storeOrderFor, payStoreOrderWithBalance, payStoreOrderWithCard, payStoreOrderWithCrypto, cancelStoreOrder,
  confirmStoreDraft, cancelStoreDraft,
} from './store-chat.js';

// T-55 glass preset set: eight pastel pairs (single source of truth =
// ~/workspace/goals/agent/hidden_files/glass-tints-palettes-2026-11-12.md,
// rows 01-07 + 10). The T-83 glass module uses the same pairs for the
// composer tint and the chat background; defaults are none / none.
export const GLASS_TINTS = [
  ['#DDFFC2', '#EEE1FF'], ['#FFEAE1', '#B6FAFF'], ['#CFFFBD', '#B9DFFF'], ['#DBDDFF', '#FFD0D0'],
  ['#ACFFF1', '#FFDCDC'], ['#FFFFD0', '#D8EFFF'], ['#D89CA6', '#FFC5CE'], ['#FFFFD0', '#D2CDFF'],
];


export function chatLandingPage(ctx) {
  const c = pick('chat', ctx.lang);
  const agentUrl = ctx.links.bute;
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">CHAT</p><h1 style="font-size:clamp(30px,5vw,44px);margin:0 0 12px;font-weight:600">${c.h}</h1><p class="lede">${c.sub}</p>`, 0)}
    <div class="grid c2" style="margin-top:30px">
      ${rv(`<div class="card"><p class="kicker" style="margin-bottom:8px">${c.agentK}</p><h2 class="card-t">${c.agentT}</h2><p class="mut small">${c.agentP}</p><div class="btnrow"><a class="btn primary" href="/agent">${c.agentWebBtn}</a><a class="btn" href="${agentUrl}">${c.agentBtn}</a></div></div>`, 1)}
      ${rv(`<div class="card"><p class="kicker" style="margin-bottom:8px">${c.aiK}</p><h2 class="card-t">${c.aiT}</h2><p class="mut small">${c.aiP}</p><div class="btnrow"><a class="btn primary" href="/ai">${c.aiBtn}</a></div></div>`, 2)}
    </div></div>`;
  return page({ ...ctx, site: 'chat', title: c.t, desc: c.sub, body });
}

export function aiBetaPage(ctx) {
  const c = pick('chat', ctx.lang);
  const consent = ctx.user ? Number(ctx.user.train_consent || 0) : 0;
  const ready = Boolean(ctx.cfg.modelApiUrl);
  const consentCard = ctx.user
    ? `<form method="post" action="/ai/consent"><input type="hidden" name="agree" value="${consent ? '0' : '1'}">
       <p class="mut small" style="margin:0 0 10px">${consent ? c.consentOn : c.consentOff}</p>
       <button class="btn ${consent ? '' : 'primary'}" type="submit">${consent ? c.disagree : c.agree}</button></form>`
    : `<p class="mut small" style="margin:0"><a href="${ctx.links.auth}/">${c.loginFirst}</a></p>`;
  // T-77 O-3: the built-in default name is Chinese; show the localized
  // beta title instead so the heading follows the page language. A custom
  // name set in HQ is rendered as-is.
  const modelName = ctx.cfg.modelName === DEFAULT_MODEL_NAME ? c.betaT : ctx.cfg.modelName;
  const body = `<div class="narrow" style="padding-top:44px">
    ${rv(`<span class="pill warn">${c.betaPill}</span><h1 style="font-size:30px;margin:14px 0 8px">${esc(modelName)}</h1><p class="lede">${c.betaP}</p>`, 0)}
    ${rv(`<div class="card" style="margin-top:22px">${ctx.query.error === 'notdone150' ? `<div class="alert err">${esc(c.errNotDone150)}</div>` : ''}${ctx.query.error === 'badconsent202' ? `<div class="alert err">${esc(c.errBadConsent202)}</div>` : ''}${ctx.query.error === 'badaiconsent229' ? `<div class="alert err">${esc(c.errBadAiConsent229)}</div>` : ''}<h2 class="card-t">${c.consentT}</h2><p class="mut small">${c.consentP}</p>${consentCard}<p class="mut small" style="margin:10px 0 0">${c.consentAgentNote}</p></div>`, 1)}
    ${rv(`<div class="card" style="margin-top:16px">
      ${ctx.user ? `<div id="aiLog" style="display:flex;flex-direction:column;gap:10px;min-height:120px"></div>
      ${ready ? '' : `<div class="alert err" style="margin-top:14px">${c.notReady}</div>`}
      <form id="aiForm" style="display:flex;gap:9px;margin-top:16px">
        <input id="aiInput" type="text" placeholder="${esc(ready ? c.placeholder : c.aiOffPh)}"${ready ? '' : ' disabled'} aria-label="${esc(c.ariaChat)}" style="flex:1;background:var(--field);border:1px solid var(--line);border-radius:999px;color:var(--ink);font:inherit;font-size:16px;padding:11px 16px;outline:none">
        <button class="submit" type="submit"${ready ? '' : ' disabled'} style="width:auto;margin:0;padding:11px 22px">${c.send}</button>
      </form>` : `<p class="mut small" style="margin:0">${esc(c.aiLoginFirst)} <a class="btn primary" href="${ctx.links.auth}/" style="margin-inline-start:8px">${esc(pick('chrome', ctx.lang).login)}</a></p>`}
    </div>`, 2)}
    ${rv(`<div class="card" style="margin-top:16px"><h2 class="card-t">${c.fbT}</h2>
      ${ctx.query.flash === 'fb' ? `<div class="alert ok">${c.fbDone}</div>` : ''}
      ${ctx.query.error === 'fbempty150' ? `<div class="alert err">${esc(c.fbEmpty150)}</div>` : ''}
      ${ctx.query.error === 'badfeedback180' ? `<div class="alert err">${esc(c.errBadFeedback180)}</div>` : ''}
      ${ctx.query.error === 'badfeedback232' ? `<div class="alert err">${esc(c.errBadFeedback232)}</div>` : ''}
      <form method="post" action="/ai/feedback" data-bw-draft="feedback@u${ctx.user ? ctx.user.id : 'anon'}">
        <div style="display:flex;gap:16px;margin-top:6px">
          <label style="display:flex;gap:6px;align-items:center"><input type="radio" name="rating" value="good" style="width:auto"> ${c.fbGood}</label>
          <label style="display:flex;gap:6px;align-items:center"><input type="radio" name="rating" value="bad" style="width:auto"> ${c.fbBad}</label>
        </div>
        <div class="field"><textarea name="text" rows="3" maxlength="2000" placeholder="${esc(c.fbPh)}" style="width:100%;background:var(--field);border:1px solid var(--line);border-radius:12px;padding:12px 14px;font:inherit;font-size:16px;color:var(--ink)"></textarea></div>
        <button class="submit" type="submit">${c.fbBtn}</button>
      </form></div>`, 3)}
  </div>
  <script>
  (function () {
    var form = document.getElementById('aiForm'), input = document.getElementById('aiInput'), log = document.getElementById('aiLog');
    if (!form) return; // signed-out view: a sign-in guide replaces the composer (T-98)
    function bubble(who, text, mine) {
      var d = document.createElement('div');
      d.style.cssText = mine ? 'align-self:flex-end;background:var(--accent);color:#fff;padding:10px 14px;border-radius:16px;max-width:86%;font-size:14.5px;white-space:pre-wrap' : 'align-self:flex-start;background:var(--bg-soft);border:1px solid var(--line-2);padding:10px 14px;border-radius:16px;max-width:86%;font-size:14.5px;white-space:pre-wrap';
      d.textContent = text; log.appendChild(d);
    }
    var sending = false;
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var msg = input.value.trim(); if (!msg || sending) return;
      sending = true; /* loopnight45: repeat submits raced replies out of order; hung fetch never settled */
      var btn = form.querySelector('button[type="submit"]'); if (btn) btn.disabled = true;
      bubble(${JSON.stringify(c.you)}, msg, true); input.value = '';
      var sig; if (typeof AbortController !== 'undefined') { var ctl = new AbortController(); setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 45000); sig = ctl.signal; }
      fetch('/ai/chat', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': (document.querySelector('meta[name="bw-csrf"]') || {}).content || '' }, body: JSON.stringify({ message: msg }), signal: sig })
        .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
        .then(function (res) {
          // D-10: when the model is not connected, the page already has a static red box (the same notReady copy), so failure responses do not bubble it again;
          // when connected there is no static box and the failure copy must still bubble — it is the only notice.
          if (!res.ok && !${ready}) return;
          bubble(${JSON.stringify(c.model)}, res.j.reply || res.j.message || '—', false);
        })
        .catch(function () { bubble(${JSON.stringify(c.model)}, 'network error', false); })
        .then(function () { sending = false; if (btn) btn.disabled = false; });
    });
  })();
  </script>`;
  return page({ ...ctx, site: 'chat', title: `${c.betaT} · Bot Work`, desc: c.betaP, body });
}

// Ag-side preference (T-148 batch 34): the chat workbench's session
// column remembers its wide-screen collapsed state in the bw_agside
// cookie (same pattern as the site rail's bw_rail in chrome.js) — the
// server stamps the initial body class + the toggle's aria-expanded so
// the first frame matches the remembered state. Anything but the
// exact 'closed' value resolves to the default: open.
export function resolveAgSidePref(cookieVal) {
  return cookieVal === 'closed' ? 'closed' : 'open';
}

// —— Agent chat page (T-72 port batch: functional baseline = the SA web chat framework; presentation is entirely this site's new UI) ——
// Conversation list / multi-turn / streaming / thinking presentation / attachments / provider configuration all happen in the browser (agent-chat.js);
// chat execution uses BYOK browser-direct provider connections; this page's server never touches messages or keys.
export function agentChatPage(ctx) {
  const agSideClosed = resolveAgSidePref(ctx.cookies && typeof ctx.cookies.bw_agside === 'string' ? ctx.cookies.bw_agside : '') === 'closed';
  const c = pick('chat', ctx.lang);
  // T-176 (2026-12-02): the client string scrub follows each surface's
  // own gate — reviewHide still erases the store welcome slide text
  // (welB2) and the store chip (welChip3*). The PLUGIN chip needs no
  // scrub: the conversation market is always on (its switch was
  // removed in the 2026-12-03 feature-switch cleanup).
  let chatClientStrings = c;
  if (ctx.cfg?.reviewHide) chatClientStrings = { ...chatClientStrings, welB2: '', welChip3T: '', welChip3H: '', welChip3Ex: '' };
  const providers = providerDirectory(ctx.lang);
  const ch = pick('chrome', ctx.lang);
  const nav = ch.nav || {};
  // Sidebar account block (user plan 2026-11-18, confirmed 13:02/13:03): the
  // round avatar at the foot of the sidebar is the ACCOUNT avatar (a letter
  // disc, deliberately unlike the bot faces on the chat top bar), with the
  // subscription + usage block directly under it.
  // Subscription badge (2026-11-22): the real plan from the billing
  // ledger, same口径 as chrome.js subBlock; any billing failure falls
  // back to the Free label rather than failing the page.
  let planName = c.bfStatusNokey || 'Own API'; // hosted-stop1
  let ownerExempt = false;
  try {
    const bs = billingState(ctx.db, ctx.cfg, siteSubject(ctx.user.id));
    if (bs && bs.hasAccountKey) planName = c.ownApiBadge || 'Own API';
  } catch { /* keep the Free fallback */ }
  const acctName = (ctx.user.display_name || ctx.user.email || '').trim();
  const acctInitial = esc(initialOf(acctName, 'A'));
  const body = `<div class="ag-shell">
  <aside class="ag-side bw2-drawer" id="agSide" data-bw2="C7" tabindex="-1" aria-label="${esc(c.sessT)}">
    <button class="ao-entry" type="button" id="agAsstEntry" aria-haspopup="dialog" aria-controls="asstList"><span class="ao-entry-ic" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><circle cx="17" cy="9" r="2.6"/><path d="M15.8 14.6c2.4.2 4.1 1.7 4.7 4.4"/></svg></span><span class="ao-entry-tx"><b>${esc(c.aoT || 'Assistants')}</b><small id="agAsstSub"></small></span><svg class="ao-entry-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>
    <div class="sess-hd"><h2>${esc(c.sessT)}</h2><span style="display:flex;gap:8px"><button class="btn primary" type="button" id="agNew" style="padding:7px 14px">${esc(c.newChat)}</button><button class="icon-b" type="button" id="agSideClose" aria-label="${esc(ch.closeB)}" style="width:34px;height:34px"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg></button></span></div>
    <input class="ag-search" id="agSessSearch" type="search" autocomplete="off" dir="auto" placeholder="${esc(c.searchSessPh)}" aria-label="${esc(c.searchSessPh)}" enterkeyhint="search" autocapitalize="off" spellcheck="false">
    <!-- BW group pinned slot (BW 群 P1): rendered by bw-group.js when
         the account has a group; stays hidden and empty otherwise,
         so accounts without a group see the stock sidebar. -->
    <div class="bwg-slot" id="bwGroupSlot" hidden></div>
    <div class="sess-list" id="agSessList"></div>
    <div class="bw-state" data-kind="empty" role="status" id="agSessEmpty" hidden><p class="bw-state-t">${esc(c.sessEmpty)}</p></div>
    <p class="tiny" id="agSessNone" hidden>${esc(c.searchNone)}</p>
    <div class="ag-side-foot">
      ${ctx.cfg?.reviewHide ? '' : `<!-- Plugin sidebar entries (P-肢20): rows are rendered client-side
           from the framework's per-bot projection; the slot stays
           hidden and empty when the current bot has no entries. -->
      <nav class="ag-goto plg-side" id="pluginSideSlot" hidden aria-label="${esc(c.pluginSideT || 'Plugin entries')}">
        <p class="ag-goto-t">${esc(c.pluginSideT || 'Plugin entries')}</p>
        <div id="pluginSideRows"></div>
      </nav>`}
      <nav class="ag-goto" aria-label="${esc(c.gotoT)}">
        <p class="ag-goto-t">${esc(c.gotoT)}</p>
        <a class="ag-goto-row" href="${ctx.links.docs}" data-bw-entry="web"><span class="ag-goto-ic" aria-hidden="true">${DRAWER_ICONS.docs}</span><span class="ag-goto-tx">${esc(nav.docs || 'Docs')}</span></a>
        ${ctx.cfg?.reviewHide ? '' : `<a class="ag-goto-row" href="${ctx.links.shop}" data-bw-entry="both"><span class="ag-goto-ic" aria-hidden="true">${DRAWER_ICONS.shop}</span><span class="ag-goto-tx">${esc(nav.shop || 'Store')}</span></a>
        <a class="ag-goto-row" href="${ctx.links.plugin}/market" data-bw-entry="both"><span class="ag-goto-ic" aria-hidden="true">${DRAWER_ICONS.plugin}</span><span class="ag-goto-tx">${esc(nav.plugin || 'Plugin Market')}</span></a>`}
        <button class="ag-goto-row ag-goto-btn" type="button" id="agFilesBtn2" hidden><span class="ag-goto-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg></span><span class="ag-goto-tx">${esc(c.hostedFiles)}</span></button>
        <a class="ag-goto-row" href="${ctx.links.apps}" data-bw-entry="web"><span class="ag-goto-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.8v10.6"/><path d="m7.4 10.2 4.6 4.6 4.6-4.6"/><path d="M4.4 19.6h15.2"/></svg></span><span class="ag-goto-tx">${esc(nav.apps || 'Download apps')}</span></a>
        <a class="ag-goto-row" href="/account" data-bw-entry="both"><span class="ag-goto-ic" aria-hidden="true">${TAB_ICONS.account}</span><span class="ag-goto-tx">${esc(c.acctCenter || c.settingsB)}</span></a>
        <a class="ag-goto-row" href="/account?slot=chat#myapi" data-bw-entry="both"><span class="ag-goto-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3M17 6l3 3M14 9l2.5 2.5"/></svg></span><span class="ag-goto-tx">${esc(c.panelMyApi || c.acctCenter || 'API')}</span></a>
        <button class="ag-goto-row ag-goto-btn" type="button" id="agDrawerSettings" data-bw-entry="app"><span class="ag-goto-ic" aria-hidden="true">${TAB_ICONS.account}</span><span class="ag-goto-tx">${esc(c.settingsB)}</span></button>
        <button class="ag-goto-row ag-goto-btn" type="button" id="agExportBot64"><span class="ag-goto-ic" aria-hidden="true"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v10.6"/><path d="m7.4 10.2 4.6 4.6 4.6-4.6"/><path d="M4.4 19.6h15.2"/></svg></span><span class="ag-goto-tx">${esc(c.exportBot || 'Export bot')}</span></button>
      </nav>
      <div class="ag-acct-card">
      <a class="ag-acct" href="/account" aria-label="${esc(c.acctCenter || c.settingsB)}" title="${esc(c.acctCenter || c.settingsB)}">
        <span class="ag-acct-av" aria-hidden="true">${acctInitial}</span>
        <span class="ag-acct-tx"><b>${esc(acctName)}</b><small>${esc(c.acctCenter || c.settingsB)} · ${esc(ctx.user.email || '')}</small></span><span class="ag-acct-chev" aria-hidden="true">›</span>
      </a>
      <div class="ag-sub">
        <div class="ag-sub-row"><span class="ag-plan" id="agPlanName">${esc(planName)}</span><p class="ag-sub-usage" id="agSubUsage"></p></div>
        <div class="ag-sub-bar" id="agSubBar" hidden><i id="agSubBarFill"></i></div>
        <div class="ag-sub-segs" id="agSubSegs" hidden></div>
      </div>
      </div>
    </div>
  </aside>
  <div class="ag-scrim" id="agScrim" hidden aria-hidden="true"></div>
  <section class="ag-main">
    <!-- Starfield (sites -76): sparse monochrome dots over the pure
         black/white conversation background — canvas layer under all
         content, driven by agent-chat.js (random sparse twinkle,
         reduced-motion safe, pointer-transparent). -->
    <canvas class="ag-starfield" id="agStarfield" aria-hidden="true"></canvas>
    <div class="ag-head">
      <button class="icon-b sess-toggle ag-naked" type="button" id="agSideBtn" aria-label="${esc(c.sessT)}" aria-expanded="${agSideClosed ? 'false' : 'true'}" aria-controls="agSide"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M9.5 4.5v15"/></svg></button>
      <span class="sp"></span>
      <button class="ag-botbtn" type="button" id="agBotChip" aria-label="${esc(c.botsT)}" aria-haspopup="true" aria-expanded="false" aria-controls="agBotStrip">
        <span class="ag-botav-wrap"><img id="agBotAv" alt="" width="34" height="34" decoding="async" draggable="false" fetchpriority="high"><span id="agBotChar" class="ag-char" hidden></span><span class="ag-bot-dot off" id="agBotDot"></span></span>
        <span class="ag-botmeta"><span id="agBotName"></span><small id="agBotSub"></small></span>
      </button>
      <span class="sp"></span>
      <button class="ag-meterbtn" type="button" id="agMeterBtn" hidden aria-haspopup="true" aria-expanded="false" aria-controls="agMeterPop" aria-label="${esc(c.meterT)}" title="${esc(c.meterT)}">
        <span class="ag-meter-mini" id="agMeterMini"></span>
        <span class="ag-meter-num" id="agMeterNum"></span>
      </button>
      <button class="ag-filesbtn" type="button" id="agFilesBtn" hidden aria-label="${esc(c.hostedFiles)}" title="${esc(c.hostedFiles)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><span>${esc(c.hostedFiles)}</span></button>
      <button class="icon-b ag-naked" type="button" id="agCmdkBtn" aria-label="${esc(ch.cmdkOpen)}" title="${esc(ch.cmdkOpen)}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.6"/><path d="m15.8 15.8 4.6 4.6"/></svg></button>
      <button type="button" class="icon-b ag-naked" id="agSetBtn" aria-label="${esc(c.settingsB)}" title="${esc(c.settingsB)}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg></button>
      <!-- Bot switcher strip (2026-11-22 fix): a floating overlay hung
           off the head (absolute, top:100% in app.css), NOT an in-flow
           panel — opening it must never push the conversation down.
           2026-11-18 design: tap the top-bar avatar and the other bots
           slide out as round avatars over the content. -->
      <div class="ag-meterpop" id="agMeterPop" hidden tabindex="-1" data-state="closed">
        <div class="ag-meterpop-h">${esc(c.meterT)}</div>
        <div id="agMeterBody"></div>
      </div>
      <div class="ag-strip" id="agBotStrip" hidden tabindex="-1">
        <div class="ag-strip-list" id="agStripList"></div>
        <div class="ag-strip-add">
          <button class="ag-strip-new" type="button" id="agStripNew" aria-label="${esc(c.newBot)}" title="${esc(c.newBot)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
          <button class="ag-strip-imp" type="button" id="agStripImport" aria-label="${esc(c.importBot)}" title="${esc(c.importBot)}"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v11m0 0 4.2-4.2M12 14 7.8 9.8"/><path d="M4 16.5V19a1.5 1.5 0 0 0 1.5 1.5h13A1.5 1.5 0 0 0 20 19v-2.5"/></svg></button>
          <input type="file" id="agBotImpFile" accept=".json,application/json" hidden>
        </div>
      </div>
    </div>
    <div class="ag-scroll">
      <div class="ag-wrap">
        <div class="ag-empty" id="agEmpty" hidden>
          <h2 id="agEmptyT">${esc(c.agT)}</h2>
          <p class="ag-empty-sub" id="agEmptySub">${esc(c.agSub)}</p>
          <!-- home-welcome1: Agora-like restraint — greeting first; the
               BYOK guide is a window the user opens, never a resident
               card. One weak hint + one small entry when unconnected. -->
          <div class="btnrow ag-empty-actions"><button class="btn ag-connect-entry" type="button" id="agCfgCta" aria-haspopup="dialog" aria-controls="agByokFail" aria-expanded="false">${esc(c.bfConnectApi || c.byokT)}</button><button class="btn" type="button" id="agHostedCta" hidden>${esc(c.hostedEnter)}</button></div>
          <div class="ag-starters" id="agStarters" hidden></div>
          <p class="tiny" id="agPureNote" style="margin-top:6px">${esc(c.pureChatLine)}</p>
        </div>
        <!-- Welcome hybrid (2026-11-25) part A: after the swipe intro
             closes, the bot greets the new account with this card as
             the first thing in the conversation. Chips fill the
             composer with the example (never send); Start/Skip retire
             the card. Visibility is driven by agent-chat.js; the card
             is account-level, not part of any session's messages. -->
        <div class="ag-welcard" id="agWelCard" hidden>
          <div class="ag-welcard-hd">
            <span class="ag-welcard-av"><img id="agWelAv" alt="" width="52" height="52" decoding="async" draggable="false"><span id="agWelChar" class="ag-char" hidden></span></span>
            <h2 class="ag-welcard-t" id="agWelCardT">${esc(c.welCardT)}</h2>
          </div>
          <p class="ag-welcard-b">${esc(c.welCardB)}</p>
          <div class="ag-welcard-chips">
            <button type="button" class="ag-welchip" data-wel-ex="${esc(c.welChip1Ex)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg><span class="ag-welchip-tx"><b>${esc(c.welChip1T)}</b><small>${esc(c.welChip1H)}</small></span></button>
            <button type="button" class="ag-welchip" data-wel-ex="${esc(c.welChip2Ex)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/></svg><span class="ag-welchip-tx"><b>${esc(c.welChip2T)}</b><small>${esc(c.welChip2H)}</small></span></button>
            ${ctx.cfg?.reviewHide ? '' : `<button type="button" class="ag-welchip" data-wel-ex="${esc(c.welChip3Ex)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 8h13l-1.1 11a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8L5.5 8z"/><path d="M9 10.5v-4a3 3 0 0 1 6 0v4"/></svg><span class="ag-welchip-tx"><b>${esc(c.welChip3T)}</b><small>${esc(c.welChip3H)}</small></span></button>`}
          </div>
          <div class="ag-welcard-row">
            <button class="btn primary" type="button" id="agWelGo">${esc(c.welGo)}</button>
            <button class="ag-welcard-skip" type="button" id="agWelCardSkip">${esc(c.welCardSkip)}</button>
          </div>
        </div>
        <div class="chatlog" id="agLog"></div>
      </div>
    </div>
    <div class="ag-dock"><div class="ag-wrap">
      <div class="glass-dock" id="agGlassDock" hidden><div class="glass-hd"><span class="gl-t">${esc(c.glassT)}</span><button type="button" class="glass-x" id="agGlassClose" aria-label="${esc(c.closeB)}"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div></div>
      <div class="ag-jumprow" id="agJumpRow" hidden><button type="button" class="ag-jump" id="agJumpLatest" aria-label="${esc(c.jumpLatest)}" title="${esc(c.jumpLatest)}"><span aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M6 13l6 6 6-6"/></svg></span><span class="ag-jump-n" id="agJumpN" hidden></span></button></div>
      <div class="queue-bar" id="agQueue" hidden></div>
      <div class="cmd-chip-row" id="agCmdChip" hidden></div>
      <div class="answer-bar" id="agAnswerBar" hidden></div>
      <div class="rec-bar" id="agRecBar" hidden></div>
      <div class="slash-panel" id="agSlash" hidden></div>
      <!-- T-176: the in-conversation plugin market drawer (the `+`
           panel). An empty shell — agent-chat.js renders search,
           section chips, rows and detail from /agent/market/catalog.
           Always rendered (the market is always on since the
           2026-12-03 switch cleanup); reviewHide does not gate it
           (conversation surface, not a page). -->
      <div class="market-panel" id="agMarketPanel" hidden></div>
      <!-- Sites -76 (T-184): the skills drawer — /skills lands HERE,
           not on the bot editor. Same drawer family as the plugin
           market panel (shell + internal list scroll); agent-chat.js
           fills it from /agent/hosted/skills, the same gateway the
           editor's skills section uses. -->
      <div class="market-panel skills-panel" id="agSkillsPanel" hidden></div>
      <!-- T-175 W3: the wallet drawer — /wallet and the "+" panel's
           wallet row land here. Same drawer family (shell + internal
           scroll + background lock); agent-chat.js fills it from
           /agent/wallet/state, the same books as /account/wallet. -->
      <div class="market-panel wallet-panel" id="agWalletPanel" hidden></div>
      <!-- T-173 batch 3: the store drawer — the $ trigger, /shop
           and the "+" panel's store row land here. Same drawer
           family; agent-chat.js fills it from /agent/store/catalog.
           A conversation surface: reviewHide does not gate it and
           there is no feature switch (functions are always on). -->
      <div class="market-panel store-panel" id="agStorePanel" hidden></div>
      <!-- T-216: the schedule drawer — /schedule and the "+" panel's
           schedule row land here: the "up next" strip, every
           automation of the current bot (scheduled messages and
           scheduled plan approvals included, by tag), and the
           new-scheduled-message form. Same drawer family;
           agent-chat.js fills it from /agent/hosted/automations. -->
      <div class="market-panel sched-panel" id="agSchedPanel" hidden></div>
      <p class="tiny" id="agAttNote" hidden style="margin:0 2px 8px"></p>
      <div class="ag-panel" id="agAttachPanel" hidden>
        <p class="ag-panel-group-t" data-panel-group-t="add">${esc(c.panelGroupAdd)}</p>
        <button type="button" class="ag-panel-row" data-panel-group="add" id="agPanelFile"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m21 12.5-8.5 8.5a5.5 5.5 0 0 1-7.8-7.8L13 5a3.7 3.7 0 0 1 5.2 5.2l-8.2 8.2a1.85 1.85 0 0 1-2.6-2.6L15 8.4"/></svg><span>${esc(c.panelFile)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="add" id="agPanelShare" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M12 17v3.5"/><path d="M8.5 20.5h7"/></svg><span>${esc(c.panelShare)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="add" id="agPanelCam" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2"/></svg><span>${esc(c.panelCam)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="add" id="agPanelDictation"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg><span>${esc(c.panelDictation || 'Dictation')}</span></button>
        <p class="ag-panel-group-t" data-panel-group-t="ability">${esc(c.panelGroupAbility)}</p>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelCap"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg><span>${esc(c.v2Cap || 'Capability')}</span><span class="ag-panel-state">${esc(c.v2CapSub || '')}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelStore" data-panel-cmd="shop"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5.5 8h13l-1.2 11a2 2 0 0 1-2 1.8H8.7a2 2 0 0 1-2-1.8L5.5 8z"/><path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10"/></svg><span>${esc(c.panelStore)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelPlugins" data-panel-cmd="plugins" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3.5v3M15 3.5v3M5.5 6.5h13V13a3.5 3.5 0 0 1-3.5 3.5h-.6V20a1.6 1.6 0 0 1-3.2 0v-3.5H9.8V20a1.6 1.6 0 0 1-3.2 0v-3.5H6A3.5 3.5 0 0 1 2.5 13V6.5h3z" transform="translate(1.5 0) scale(0.92)"/></svg><span>${esc(c.panelPlugins)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelSkills" data-panel-cmd="skills" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.7 4.6L18 9.2l-4.3 1.6L12 15.4l-1.7-4.6L6 9.2l4.3-1.6z"/><path d="M18.8 15.2l.8 2.1 2.1.8-2.1.8-.8 2.1-.8-2.1-2.1-.8 2.1-.8z"/></svg><span>${esc(c.panelSkills)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelSched" data-panel-cmd="schedule"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M12 12v3.5l2.5 1.5"/></svg><span>${esc(c.panelSched)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelGroup" data-panel-cmd="group" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 15.2c2.3.2 3.9 1.6 4.4 4.3"/></svg><span>${esc(c.panelGroup)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelToolStatus"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a4.5 4.5 0 0 0-6 6L3 18l3 3 5.7-5.7a4.5 4.5 0 0 0 6-6L14 13l-3-3 3.7-3.7z"/></svg><span>${esc(c.panelToolStatus)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelTools" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/></svg><span>${esc(c.tcT || 'Tool centre')}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelCmd"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 7 5 5-5 5"/><path d="M12.5 19H19"/></svg><span>${esc(c.panelCmds)}</span></button>
        <p class="ag-panel-group-t" data-panel-group-t="manage">${esc(c.panelGroupManage)}</p>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelLinker" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 14a5 5 0 0 0 7.1 0l2.4-2.4a5 5 0 0 0-7.1-7.1l-1.7 1.7"/><path d="M14 10a5 5 0 0 0-7.1 0L4.5 12.4a5 5 0 0 0 7.1 7.1l1.7-1.7"/></svg><span>${esc(c.panelLinker)}</span><span class="ag-panel-state" id="agPanelLinkerNote" hidden></span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelUsage" data-panel-cmd="usage"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" transform="translate(-1 0)"/></svg><span>${esc(c.panelUsage)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelWallet" data-panel-cmd="wallet" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7V6a2 2 0 0 1 2-2h13v3"/><rect x="3" y="7" width="18" height="12" rx="2"/><circle cx="16.8" cy="13" r="1.1" fill="currentColor" stroke="none"/></svg><span>${esc(c.panelWallet)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelMyApi" data-panel-cmd="myApi"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14.5" r="4.5"/><path d="M11.3 11.2L20 2.5M16.5 6l3 3M13.8 8.7l2.4 2.4"/></svg><span>${esc(c.panelMyApi)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelTint"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="10" r="1.15" fill="currentColor" stroke="none"/><circle cx="12.5" cy="7.5" r="1.15" fill="currentColor" stroke="none"/><circle cx="15.5" cy="11" r="1.15" fill="currentColor" stroke="none"/><path d="M12 21a2.6 2.6 0 0 1 0-5.2c1.2 0 2.6-.9 2.6-2.3"/></svg><span>${esc(c.glassT)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelWake" aria-pressed="false"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg><span>${esc(c.wakeLock)}</span><span class="ag-panel-state" id="agPanelWakeState"></span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelUpgrade" data-panel-act="upgrade" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 16.5v-9M8 10.5l4-4 4 4"/></svg><span>${esc(c.panelUpgrade)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelPermStatus"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6z"/><path d="m9 12 2 2 4-4"/></svg><span>${esc(c.panelPermStatus)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="ability" id="agPanelGen"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 12h4M12 12h8M4 17h13"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="12" r="2"/></svg><span>${esc(c.panelGen)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelShares"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="m8.2 10.8 7.6-3.6M8.2 13.2l7.6 3.6"/></svg><span>${esc(c.panelShares)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelSettings"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6A7 7 0 0 0 5 12c0 .4 0 .8.1 1.2l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.07-.4.1-.8.1-1.2z" transform="scale(0.96) translate(0.5 0.5)"/></svg><span>${esc(c.panelSettings)}</span></button>
        <button type="button" class="ag-panel-row" data-panel-group="manage" id="agPanelHelp" data-panel-act="help" hidden><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.3A2.6 2.6 0 1 1 12 12.4c-.8.3-1 .8-1 1.8"/><circle cx="12" cy="17.4" r="0.4" fill="currentColor"/></svg><span>${esc(c.panelHelp)}</span></button>
      </div>
      <!-- T-144 B2: the composer is one glass pill (F1). Attachment chips
           nest inside the pill (.att-row is the first child, hidden
           while empty); the controls ride a .composer-row. The attach
           key is the "+" single entry; the mic key rides the right rail
           next to the send key, never inside "+". -->
      <!-- E-09 presence indicator (2026-12-02): mounted whenever the
           framework reports this bot capturing, and lit by the local
           capture state machine the instant a share starts — capture
           without an indicator must never occur. Driven from
           /agent/hosted/senses/status + the local stream lifecycle in
           agent-chat.js. -->
      <div class="cap-bar" id="agCapBar" hidden role="status"><span class="cap-dot" aria-hidden="true"></span><span class="cap-tx" id="agCapText"></span><span class="sp"></span><button class="btn cap-stop" type="button" id="agCapStop" hidden>${esc(c.capStop)}</button></div>
      <!-- T-229: the read-aloud playback bar — a slim strip docked
           directly above the composer (same dock, same geometry as
           the cap bar above). Reading is an action ON a message,
           never a message of its own: the bar only reports what is
           being read (excerpt + progress) and carries play/pause +
           stop. Driven entirely by agent-chat.js; hidden unless a
           read-aloud is loaded. -->
      <!-- T-231 B1: follow-up suggestion chips — right-aligned row
           in the same dock slot above the composer as the speech
           bar (the two never stack; chips yield while a read-aloud
           is loaded). Empty and hidden until a settled answer
           carries suggestions; agent-chat.js fills and drives it. -->
      <!-- T-231 B5: resident ability strip — the current bot's
           per-bot plugin projection (same data that feeds the
           sidebar plugin slot) as chips above the composer; a chip
           lands exactly where its sidebar row lands. Empty/hidden
           when the projection is empty or unreachable, and never
           rendered under reviewHide (BW_PLUGIN is blank there, the
           same gate the sidebar slot uses). -->
      ${ctx.cfg?.reviewHide ? '' : `<div class="ability-strip" id="agAbilityStrip" hidden role="group" aria-label="${esc(c.abilityAria)}"></div>`}
      <div class="suggest-row" id="agSuggestRow" hidden role="group" aria-label="${esc(c.suggestAria)}"></div>
      <div class="speech-bar" id="agSpeechBar" hidden role="region" aria-label="${esc(c.speakBtn)}">
        <button class="speech-play" type="button" id="agSpeechPlay" aria-label="${esc(c.speakBtn)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg></button>
        <div class="speech-mid"><div class="speech-title" id="agSpeechTitle"></div><div class="speech-time" id="agSpeechTime"></div></div>
        <button class="speech-stop" type="button" id="agSpeechStop" aria-label="${esc(c.speechStop)}"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
      </div>
      <!-- Media-link preview (2026-12-13): pasted platform share
           link/text is detected in agent-chat.js; this card (above
           the composer, same dock) shows OG preview + honest
           platform status and asks explicit approval before any
           download runs. Hidden until a link is detected. -->
      <div class="ml-card" id="agMediaLink" hidden role="region" aria-label="${esc(c.ariaMediaLink)}"></div>
      <!-- BYOK failure screens (2026-12-15): one dock panel above the
           composer; agent-chat.js renders 01 no-key / 02 key-block /
           03 retryable into it. In the dock flow so the main action
           and the composer draft stay above the keyboard. -->
      <div class="ag-byokfail" id="agByokFail" hidden></div>
      <div class="composer bw2-well" data-bw2="C1">
        <div class="att-row" id="agAtts"></div>
        <!-- T-166 phase 1: mention candidate panel + pre-send
             confirmation row. The panel floats above the composer
             (390px: bottom sheet that never covers the send key);
             the bar lists the picker-bound segments with per-segment
             estimate tiers and the chain budget cap. Both start
             hidden; agent-chat.js drives them. -->
        <div class="mention-pop" id="agMentionPop" hidden role="listbox" aria-label="${esc(c.ariaMention)}"></div>
        <div class="mention-bar" id="agMentionBar" hidden></div>
        <div class="composer-row">
        <button class="icon-b" type="button" id="agAttach" aria-label="${esc(c.ariaAttach)}" title="${esc(c.ariaAttach)}" aria-haspopup="true" aria-expanded="false" aria-controls="agAttachPanel" style="border:0"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></button>
        <input type="file" id="agFile" hidden multiple>
        <textarea id="agInput" rows="1" dir="auto" enterkeyhint="send" placeholder="${esc(c.chatPh2)}" aria-label="${esc(c.ariaMessage)}"></textarea>
        <button class="ag-ctxring-btn" type="button" id="agCtxRingBtn" aria-haspopup="true" aria-expanded="false" aria-controls="agMeterPop" aria-label="${esc(c.ctxRingT || c.meterT)}" title="${esc(c.ctxRingT || c.meterT)}"><span class="ag-ctxring-mini" id="agCtxRingMini" aria-hidden="true"></span></button>
        <button class="icon-b" type="button" id="agMic" aria-label="${esc(c.voiceBtn)}" title="${esc(c.voiceBtn)}" hidden style="border:0"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg></button>
        <!-- Model-switch batch (2026-11-28): the band switch lives in
             the composer row, immediately left of the send key (the
             Claude/Grok shape the user pointed at). flex:none + the
             row's flex-end alignment keep it pinned next to send in
             both composer states (single-line and grown). The face
             shows ONLY the effective band's short display name (or,
             in BYOK mode, provider · model) — no brand prefix. -->
        <button class="ag-effort-btn" type="button" id="agEffortBtn" data-lvl="0" aria-haspopup="true" aria-expanded="false" aria-controls="agEffortPop" aria-label="${esc(c.effortT || 'Thinking effort')}" title="${esc(c.effortT || 'Thinking effort')}"><span class="ag-effort-bars" aria-hidden="true"><i></i><i></i><i></i></span><span id="agEffortBtnTx"></span></button>
        <button class="ag-usagepct-btn" type="button" id="agUsagePctBtn" aria-haspopup="true" aria-expanded="false" aria-controls="agMeterPop" aria-label="${esc(c.ctxRingT || c.meterT)}" title="${esc(c.ctxRingT || c.meterT)}"><span id="agUsagePctTx">${esc(c.meterT || '')} ${esc((0).toLocaleString(htmlLang(ctx.lang), { style: 'percent', maximumFractionDigits: 0 }))}</span></button>
        <button class="model-b" type="button" id="agModelBtn" aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(c.modelSwitchAria)}"><span class="mb-prov" id="agModelBtnProv"></span><span class="mb-name" id="agModelBtnName"></span><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="m6 9 6 6 6-6"/></svg></button>
        <button class="send-b bw-send-btn" type="button" id="agSend" aria-label="${esc(c.send)}" title="${esc(c.send)}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg></button>
        </div>
      </div>
      <div class="ag-effort-pop" id="agEffortPop" hidden><div id="agEffortSegQuick"></div></div>
      <p class="tiny composer-hint" style="margin:7px 2px 0">${esc(c.composerHint)}</p>
    </div></div>
  </section>
  <!-- BW group pane (BW 群 P1): a sibling main surface, swapped with
       .ag-main by bw-group.js. All dynamic text is filled from the
       chat dictionary by bw-group.js. -->
  <section class="bwg-pane" id="bwGroupPane" hidden aria-label="${esc(c.grpOpen)}">
    <div class="bwg-head">
      <button class="icon-b bwg-back" type="button" id="bwGroupBack" aria-label="${esc(c.sessT)}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m14 6-6 6 6 6"/></svg></button>
      <div class="bwg-title"><b id="bwGroupName"></b><small id="bwGroupSub"></small></div>
      <span class="sp"></span>
      <button class="btn bwg-members-btn" type="button" id="bwGroupMembersBtn">${esc(c.grpMembers)}</button>
    </div>
    <div class="bwg-flow" id="bwGroupFlow" aria-live="off"></div>
    <div class="bwg-jumprow"><button type="button" class="bw-jumpnew" id="bwGroupJump" hidden aria-label="${esc(c.jumpLatest)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg><span class="bw-jumpnew-n" id="bwGroupJumpN" hidden></span></button></div>
    <div class="bwg-composer">
      <div class="bwg-mentions" id="bwGroupMentions" hidden role="listbox" aria-label="${esc(c.ariaMention)}"></div>
      <textarea id="bwGroupInput" rows="1" dir="auto" enterkeyhint="send" placeholder="${esc(c.grpPlaceholder)}" aria-label="${esc(c.grpPlaceholder)}"></textarea>
      <button class="send-b" type="button" id="bwGroupSend" aria-label="${esc(c.send)}"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 2 11 13"/><path d="M22 2l-7 20-4-9-9-4 20-7z"/></svg></button>
    </div>
    <div class="bwg-drawer" id="bwGroupDrawer" hidden></div>
  </section>
  </div>
  <div class="modal-ov" id="byokModal" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" style="max-width:640px" data-sheet-grow>
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.byokT)}</h2>
      <div class="byok-local"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="10" width="16" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg><span id="agByokNoteTx">${esc(c.byokLocal)}</span></div>
      <div class="byok-steps" id="agByokSteps" hidden>
        <button type="button" class="bstep" data-step="1"><i>1</i>${esc(c.stepPick)}</button>
        <button type="button" class="bstep" data-step="2"><i>2</i>${esc(c.stepFill)}</button>
        <button type="button" class="bstep" data-step="3"><i>3</i>${esc(c.stepTest)}</button>
      </div>
      <div id="byokPane1"><div class="prov-grid" id="agProvGrid"></div><div class="model-detail" id="agModelDetail"><div class="md-hd"><span class="md-t">${esc(c.dtTitle)}</span><span class="md-name" id="mdName"></span><span class="md-price" id="mdPrice"></span></div><p class="md-line" id="mdLine"></p><div class="md-row"><b>${esc(c.fEndpoint)}</b><span id="mdEndpoint"></span></div><div class="md-row"><b>${esc(c.fModel)}</b><span id="mdModel"></span></div></div></div>
      <div id="byokPane2"><div id="agProvForm"></div></div>
      <div id="byokPane3" hidden>
        <div class="byok-review" id="agReview"></div>
        <div class="alert err" id="agProvErr3" hidden></div>
        <div class="btnrow"><button class="btn primary" type="button" id="agTestSave">${esc(c.stepTest)}</button></div>
      </div>
      <div class="byok-nav" id="agByokNav" hidden>
        <button class="btn" type="button" id="agStepBack">${esc(c.stepBack)}</button>
        <span class="sp"></span>
        <button class="btn primary" type="button" id="agStepNext">${esc(c.stepNext)}</button>
      </div>
      <div class="btnrow" style="margin-top:16px">
        <button class="btn" type="button" id="agClearAll">${esc(c.clearAll)}</button>
        <button class="btn primary" type="button" id="agByokClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
      </div>
    </div>
  </div>
  <div class="modal-ov" id="botModal" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.editBot)}" style="max-width:520px" data-sheet-grow>
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.editBot)}</h2>
      <div class="ag-botprev">
        <img id="botAvPreview" alt="" width="52" height="52" loading="lazy" decoding="async" draggable="false">
        <div class="ag-botprev-b">
          <button class="btn" type="button" id="botAvUp">${esc(c.avatarUp)}</button>
          <button class="btn" type="button" id="botAvRm">${esc(c.avatarRm)}</button>
          <input type="file" id="botAvFile" accept="image/*" hidden>
        </div>
      </div>
      <div class="ag-avcmp" id="botAvCmp" hidden></div>
      <div class="field"><label>${esc(c.avatarStyle)}</label><div id="botAvStyles"></div></div>
      <div class="field"><label for="botNameIn">${esc(c.botName)}</label><input id="botNameIn" type="text" maxlength="40" autocomplete="off"></div>
      <div class="field"><label for="botDescIn">${esc(c.botDesc)}</label><input id="botDescIn" type="text" maxlength="120" autocomplete="off" placeholder="${esc(c.botDescPh)}"></div>
      <div class="field"><label for="botPersonaIn">${esc(c.botPersona)}</label><textarea id="botPersonaIn" rows="3" maxlength="20000" dir="auto" data-bw-rich-paste placeholder="${esc(c.botPersonaPh)}"></textarea></div>
      <div class="field"><label for="botStartersIn">${esc(c.botStarters)}</label><textarea id="botStartersIn" rows="3" dir="auto" placeholder="${esc(c.botStartersPh)}"></textarea><p class="tiny" style="margin:6px 0 0">${esc(c.botStartersHint)}</p></div>
      <div class="field"><label>${esc(c.botLineT)}</label><div><button class="btn" type="button" id="botLineBtn">${esc(c.botCfgLine)}</button></div></div>
      <div class="field"><label>${esc(c.botPolicy)}</label><div class="ag-polseg" role="group"><button type="button" id="botPolInh">${esc(c.polInh)}</button><button type="button" id="botPolDef">${esc(c.polDef)}</button></div></div>
      <div class="field"><label>${esc(c.botDefRoute)}</label><div class="ag-defrow"><span class="small mut" id="botDefTx"></span><button class="btn" type="button" id="botSetDef">${esc(c.botSetDef)}</button></div></div>
      <div class="field" id="botSkillsField" hidden><label>${esc(c.skillsTitle)}</label><div id="botSkillsList"></div><p class="tiny" style="margin:6px 0 0">${esc(c.skillsHint)}</p></div>
      <div class="field" id="botSensesField" hidden><label>${esc(c.sensesTitle)}</label><p class="tiny" style="margin:0 0 6px">${esc(c.sensesHint)}</p><div class="ag-defrow"><span class="small mut" id="botSensesState"></span><button class="btn" type="button" id="botSensesClear">${esc(c.sensesClear)}</button></div><p class="tiny" style="margin:8px 0 4px">${esc(c.grantsHint)}</p><div class="ag-defrow"><span class="small mut" id="botGrantsState"></span><span class="ag-grantbtns"><button class="btn" type="button" id="botGrantScreen" aria-pressed="false">${esc(c.grantScreen)}</button><button class="btn" type="button" id="botGrantCamera" aria-pressed="false">${esc(c.grantCamera)}</button></span></div></div>
      <div class="field" id="botVoiceField" hidden><label>${esc(c.voiceTitle)}</label><p class="tiny" style="margin:0 0 6px">${esc(c.voiceHint)}</p><div id="botVoiceList"></div><p class="tiny" id="botVoiceState" style="margin:6px 0 0"></p></div>
      <div class="field" id="botA2aField" hidden><label>${esc(c.a2aTitle)}</label><div class="ag-polseg" role="group" id="botA2aModes"><button type="button" data-a2a-mode="owner-only">${esc(c.a2aModeOwner)}</button><button type="button" data-a2a-mode="any-account">${esc(c.a2aModeAny)}</button><button type="button" data-a2a-mode="allowlist">${esc(c.a2aModeList)}</button></div><textarea id="botA2aAllow" rows="2" placeholder="${esc(c.a2aAllowPh)}" aria-label="${esc(c.a2aAllowPh)}" hidden></textarea><p class="tiny" id="botA2aState" style="margin:6px 0 0"></p><p class="tiny" style="margin:6px 0 0">${esc(c.a2aHint)}</p></div>
      <div class="field" id="botExtAgentsField" hidden><label>${esc(c.extAgentsTitle)}</label><p class="tiny" style="margin:0 0 6px">${esc(c.extAgentsMoved)}</p><a class="btn" href="/connectors">${esc(c.panelLinker)}</a></div>
      <div class="btnrow" style="margin-top:10px">
        <button class="btn" type="button" id="botPinBtn" aria-pressed="false">${esc(c.pinBot)}</button>
        <button class="btn" type="button" id="botExportBtn">${esc(c.exportBot)}</button>
      </div>
      <div class="btnrow" style="margin-top:18px">
        <button class="btn danger" type="button" id="botDel">${esc(c.delBot)}</button>
        <span class="sp"></span>
        <button class="btn" type="button" id="botClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
        <button class="btn primary" type="button" id="botSave">${esc(c.botSave)}</button>
      </div>
    </div>
  </div>
  <div class="ag-menu" id="agBotMenu" hidden role="menu" tabindex="-1"></div>
  <div class="ag-menu" id="agSessMenu" hidden role="menu" tabindex="-1"></div>
  <div class="modal-ov" id="botProfile" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.profT)}" style="max-width:520px">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.aoDetailT || c.profT)}</h2>
      <div id="botProfBody"></div>
      <div class="btnrow" style="margin-top:18px">
        <button class="btn" type="button" id="botProfExport">${esc(c.exportBot)}</button>
        <span class="sp"></span>
        <button class="btn" type="button" id="botProfClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
        <button class="btn" type="button" id="botProfEdit">${esc(c.editBot)}</button>
        <button class="btn primary" type="button" id="botProfSwitch" hidden>${esc(c.aoSwitch || 'Switch to this assistant')}</button>
      </div>
    </div>
  </div>
  <div class="modal-ov" id="asstList" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.aoT || 'Assistants')}" style="max-width:520px">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.aoT || 'Assistants')}</h2>
      <input class="ag-search" id="asstSearch" type="search" autocomplete="off" dir="auto" placeholder="${esc(c.aoSearchPh || 'Search assistants')}" aria-label="${esc(c.aoSearchPh || 'Search assistants')}" enterkeyhint="search" autocapitalize="off" spellcheck="false">
      <div id="asstListBody"></div>
      <div class="btnrow" style="margin-top:18px">
        <button class="btn" type="button" id="asstListNew">${esc(c.aoNew || 'New assistant')}</button>
        <span class="sp"></span>
        <button class="btn" type="button" id="asstListClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
      </div>
    </div>
  </div>
  <div class="modal-ov" id="toolCenter" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.tcT || 'Tool centre')}" style="max-width:560px">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.tcT || 'Tool centre')}</h2>
      <p class="tc-sub" id="toolCenterSub"></p>
      <input class="ag-search" id="toolCenterSearch" type="search" autocomplete="off" dir="auto" placeholder="${esc(c.tcSearchPh || 'Search tool names or tags')}" aria-label="${esc(c.tcSearchPh || 'Search tool names or tags')}" enterkeyhint="search" autocapitalize="off" spellcheck="false">
      <div class="tc-chips" id="toolCenterChips" role="group"></div>
      <div id="toolCenterBody"></div>
      <div class="btnrow" style="margin-top:18px">
        <span class="sp"></span>
        <button class="btn" type="button" id="toolCenterClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
      </div>
    </div>
  </div>
  <!-- Manual delegation first slice: pick a target assistant, write
       the task, read the carry-over preview (what is / is not
       shared, billing line), confirm. Wired in agent-chat.js to the
       existing composer-segment primitive; no new server route. -->
  <div class="modal-ov" id="delegateSheet" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.dgT || 'Delegate a task')}" style="max-width:520px">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.dgT || 'Delegate a task')}</h2>
      <div id="delegateBody"></div>
      <div class="btnrow" style="margin-top:18px">
        <span class="sp"></span>
        <button class="btn" type="button" id="delegateClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
        <button class="btn primary" type="button" id="delegateConfirm" disabled>${esc(c.dgConfirm || 'Confirm delegation')}</button>
      </div>
    </div>
  </div>
  <div class="modal-ov" id="filesModal" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.hostedFiles)}" style="max-width:560px" data-sheet-grow>
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.hostedFiles)}</h2>
      <p class="tiny" id="agFilesStatus"></p>
      <p class="tiny" id="agFilesUsage"></p>
      <div id="agFilesList"></div>
      <div class="btnrow" style="margin-top:18px">
        <button class="btn" type="button" id="agFilesUpload">${esc(c.hostedUploadFile)}</button>
        <input type="file" id="agFilesFile" hidden multiple>
        <button class="btn" type="button" id="agFilesUseApi">${esc(c.hostedUseApi)}</button>
        <span class="sp"></span>
        <button class="btn primary" type="button" id="agFilesClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
      </div>
    </div>
  </div>
  <!-- Model-switch batch: the band / BYOK-config picker. One BwSheet
       card for both modes; rows are rendered by agent-chat.js
       (renderModelPicker) — hosted mode lists the three bands with
       tier badges and locks, BYOK mode lists the saved configs plus
       the manage row into the big BYOK Sheet. -->
  <div class="modal-ov" id="modelModal" hidden>
    <div class="modal-card" role="dialog" aria-modal="true" aria-label="${esc(c.modelSheetT)}" style="max-width:520px" data-sheet-grow>
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.modelSheetT)}</h2>
      <!-- Own-key route switch (2026-12-16): hosted sessions only,
           rendered by agent-chat.js. It used to sit as a resident row
           above the composer; Liam called that an occluder, so the
           control now lives at the top of the model sheet — the same
           place the route it switches is picked. -->
      <!-- simfix2 model-panel order: scope segment (it changes what
           a pick means) stays on top, then the user's own API models
           immediately — favourites and the current model first.
           Session actions / vendor-icon toggle render into
           agSessCtlMore BELOW the rows; they used to push the model
           list under the fold. The retired own-key switch mount and
           the hosted billing note are gone (hosted-stop1). -->
      <div id="agSessCtl"></div>
      <div id="agModelRows" role="radiogroup" aria-label="${esc(c.modelSheetT)}"></div>
      <!-- T-231 B2: thinking-effort segmented control, rendered by
           agent-chat.js (renderEffortSeg) under the band rows in
           hosted mode and under the config rows in BYOK mode. -->
      <div id="agEffortSeg"></div>
      <p class="tiny" id="agModelNote" style="margin-top:12px">${esc(c.modelOwnNote)}</p>
      <div id="agSessCtlMore"></div>
      <!-- Peer-delegation phase 1: the account's delegation chain
           budget lives with the model settings (account-level, like
           the billing note above); agent-chat.js renders the control
           into this mount in hosted mode only. -->
      <div id="agChainBudget"></div>
      <div class="btnrow" style="margin-top:14px">
        <span class="sp"></span>
        <button class="btn" type="button" id="agModelClose">${esc(pick('chrome', ctx.lang).closeB || 'Close')}</button>
      </div>
    </div>
  </div>
  <!-- T-141 mic permission priming (video lesson 04): the FIRST mic
       tap explains itself in our own card BEFORE any getUserMedia
       call can raise the browser's system prompt. Wired in
       agent-chat.js (showMicPrime); the card never appears again once
       the user has gone through it (or already holds the permission). -->
  <div class="modal-ov" id="agMicPrime" hidden>
    <div class="modal-card ag-prime-card" role="dialog" aria-modal="true" aria-label="${esc(c.micPrimeT)}">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <div class="ag-prime-ic" aria-hidden="true"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg></div>
      <h2 class="card-t" style="margin-top:2px">${esc(c.micPrimeT)}</h2>
      <p class="mut small">${esc(c.micPrimeB)}</p>
      <div class="ag-prime-prev" aria-hidden="true"><span class="ag-prime-prev-tx">${esc(c.micPrimePrev)}</span><span class="ag-prime-prev-mic"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><path d="M12 19v3"/></svg></span></div>
      <div class="btnrow" style="margin-top:18px">
        <button class="btn" type="button" id="agPrimeNo">${esc(c.micPrimeNo)}</button>
        <span class="sp"></span>
        <button class="btn primary" type="button" id="agPrimeOk">${esc(c.micPrimeOk)}</button>
      </div>
    </div>
  </div>
  <!-- T-141 spotlight tour (video lesson 01): a 70% mask with a
       shape-following rounded cutout, a breathing ring, and a
       triangle bubble. The path/ring/bubble are positioned entirely
       by agent-chat.js (startTour); the overlay swallows every click
       so the page underneath stays inert while it runs. -->
  <div class="ag-tour" id="agTour" hidden>
    <svg class="ag-tour-svg" id="agTourSvg" aria-hidden="true"><path id="agTourPath" fill-rule="evenodd" d=""/></svg>
    <div class="ag-tour-ring" id="agTourRing" aria-hidden="true"></div>
    <div class="ag-tour-bub" id="agTourBub" role="dialog" aria-labelledby="agTourT">
      <h3 id="agTourT"></h3>
      <p id="agTourB"></p>
      <div class="ag-tour-row"><button class="ag-tour-skip" type="button" id="agTourSkip">${esc(c.tourSkip)}</button><span class="ag-tour-steps" id="agTourSteps"></span><span class="sp"></span><button class="btn primary ag-tour-next" type="button" id="agTourNext"></button></div>
    </div>
  </div>
  <!-- Welcome hybrid (2026-11-25) part B: the three-page swipe intro
       in B's shape but NOT B's page — an overlay inside the chat face,
       so closing it lands the user in the conversation (with part A's
       card waiting), never on a separate route. Pages: chat / plugins /
       approvals (video lesson 02: small tag + one headline + one line;
       finger-follow drag, 1/3-or-flick paging, illustration-slow /
       text-fast parallax, capsule dots that stretch with the drag,
       Start only on the last page). Icons are inline SVG throughout —
       zero emoji (user ruling 2026-11-25). Shown only while the
       account's welcome_done_at is NULL (BW_WELCOME below). -->
  <div class="ag-wel" id="agWelcome" hidden>
    <div class="ag-wel-panel" role="dialog" aria-modal="true" aria-label="${esc(c.welCardT)}">
      <button class="ag-wel-skip" type="button" id="agWelSkip">${esc(c.welSkip)}</button>
      <div class="ag-wel-view" id="agWelView">
        <div class="ag-wel-track" id="agWelTrack">
          <section class="ag-wel-slide">
            <div class="ag-wel-illus"><div class="ag-wel-disc d1"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.6L3 21l1.9-5.6A8.5 8.5 0 1 1 21 11.5z"/><path d="M8.5 10h7M8.5 13.2h4"/></svg></div></div>
            <div class="ag-wel-tx"><p class="ag-wel-tag">${esc(c.welTag1)}</p><h2 class="ag-wel-h">${esc(c.welT1)}</h2><p class="ag-wel-p">${esc(c.welB1)}</p></div>
          </section>
          ${ctx.cfg?.reviewHide ? '' : `<section class="ag-wel-slide">
            <div class="ag-wel-illus"><div class="ag-wel-disc d2"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="13" y="3.5" width="7.5" height="7.5" rx="2"/><rect x="3.5" y="13" width="7.5" height="7.5" rx="2"/><path d="M16.8 13.8v6.4M13.6 17h6.4"/></svg></div></div>
            <div class="ag-wel-tx"><p class="ag-wel-tag">${esc(c.welTag2)}</p><h2 class="ag-wel-h">${esc(c.welT2)}</h2><p class="ag-wel-p">${esc(c.welB2)}</p></div>
          </section>`}
          <section class="ag-wel-slide">
            <div class="ag-wel-illus"><div class="ag-wel-disc d3"><svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 2.8V11c0 4.6-2.9 7.7-7 9.2C7.9 18.7 5 15.6 5 11V5.8L12 3z"/><path d="M9 11.6l2.1 2.1 3.9-4"/></svg></div></div>
            <div class="ag-wel-tx"><p class="ag-wel-tag">${esc(c.welTag3)}</p><h2 class="ag-wel-h">${esc(c.welT3)}</h2><p class="ag-wel-p">${esc(c.welB3)}</p></div>
          </section>
        </div>
      </div>
      <div class="ag-wel-dots" id="agWelDots">
        ${ctx.cfg?.reviewHide
          ? `<button type="button" class="ag-wel-dot" data-wel-dot="0" aria-label="1 / 2"></button>
        <button type="button" class="ag-wel-dot" data-wel-dot="1" aria-label="2 / 2"></button>`
          : `<button type="button" class="ag-wel-dot" data-wel-dot="0" aria-label="1 / 3"></button>
        <button type="button" class="ag-wel-dot" data-wel-dot="1" aria-label="2 / 3"></button>
        <button type="button" class="ag-wel-dot" data-wel-dot="2" aria-label="3 / 3"></button>`}
      </div>
      <button class="btn primary ag-wel-start" type="button" id="agWelStart" hidden>${esc(c.welStart)}</button>
    </div>
  </div>
  <script>window.BW_PROVIDERS=${JSON.stringify(providers).replace(/</g, '\\u003c')};window.BW_CHAT=${JSON.stringify(chatClientStrings).replace(/</g, '\\u003c')};window.BW_TINTS=${JSON.stringify(GLASS_TINTS)};window.BW_HOSTED=${ctx.cfg.hostedTicketKey ? 'true' : 'false'};window.BW_MARATHON=${frameworkMarathonCapable(ctx.cfg) ? 'true' : 'false'};window.BW_SHOP=${JSON.stringify(ctx.cfg?.reviewHide ? '' : ctx.links.shop)};window.BW_PLUGIN=${JSON.stringify(ctx.cfg?.reviewHide ? '' : ctx.links.plugin)};window.BW_HELP=${JSON.stringify(ctx.links.help)};window.BW_LINKER=${JSON.stringify(ctx.links.connectors)};window.BW_SUB=${JSON.stringify(ctx.links.sub)};window.BW_WALLET_PAGE=${JSON.stringify(ctx.links.auth + '/account/wallet')};window.BW_BRAND=${JSON.stringify(BRAND_NAME)};window.BW_WELCOME=${JSON.stringify(ctx.user && !ctx.user.welcome_done_at ? 'pending' : '')};window.BW_USER=${JSON.stringify(ctx.user ? String(ctx.user.id) : 'anon')};window.BW_ASSET_V=${JSON.stringify(ASSET_V)};</script>
  <script>/* loopcont30: queue a settings tap that lands before the defer scripts bind it */document.addEventListener('click',function(e){var t=e.target&&e.target.closest?e.target.closest('#agSetBtn,#agPanelSettings,#agDrawerSettings'):null;if(t&&!(window.BwP0&&BwP0.openSettings))window.__bwSettingsQueued30=true;},true);</script>
  <script src="/nav-registry.js?v=${ASSET_V}" defer></script>
  <script src="/composer-segments.js?v=${ASSET_V}" defer></script>
  <script src="/agent-chat.js?v=${ASSET_V}" defer></script>
  <script src="/bw-group.js?v=${ASSET_V}" defer></script>
  <script src="/phase1a.js?v=${ASSET_V}" defer></script>
  ${ctx.cfg.hostedTicketKey ? `<script src="/phase45.js?v=${ASSET_V}" defer></script>` : ''}
  ${ctx.cfg.hostedTicketKey ? `<script src="/phase69.js?v=${ASSET_V}" defer></script>` : ''}
  <script src="/spaces.js?v=${ASSET_V}" defer></script>
  <script src="/voice-call.js?v=${ASSET_V}" defer></script>
  <script src="/p0-panels.js?v=${ASSET_V}" defer></script>
  <script src="/v2.js?v=${ASSET_V}" defer></script>
  <script src="/four-surfaces.js?v=${ASSET_V}" defer></script>`;
  // Botswork upgrade (user plan 2026-11-18, item 1): the conversation window IS
  // the page — no site header, no site drawer, no footer on this surface. In-page
  // navigation lives in the chat sidebar's "go to" rows; the site drawer's
  // client code (app.js) is fully null-guarded, so its absence is safe.
  return page({ ...ctx, site: 'chat', title: `${c.agT} · Bot Work`, desc: c.agSub, body, noChrome: true, bodyClass: `bw-agent-full${agSideClosed ? ' ag-side-closed' : ''}` });
}

/* loop169: the drawer submit faces used to String()-coerce all
   five stated fields before the shared pipeline saw them, so the
   loop168 stated-garbage guard never judged drawer input: JSON
   publisher_name:123 / contact:true|["x@y"]|{} became stored text
   behind a created submission and bracket keys were dropped by
   the field rebuild. Stated values now pass through raw (bracket
   keys included) for the pipeline guard to refuse whole; the
   normal client always sends strings, so its path is unchanged. */
function marketSubmitFields169(form) {
  const out = {};
  for (const k of ['bundle_json', 'bundle_url', 'pubkey_pem', 'publisher_name', 'contact']) out[k] = form[k];
  for (const k of Object.keys(form))
    if (/^(bundle_json|bundle_url|pubkey_pem|publisher_name|contact)\[/.test(k)) out[k] = form[k];
  return out;
}

export const chatRoutes = [
  // four1: Feed/Ideas/Goals/Library API (session-gated in handler;
  // POST rides the generic CSRF gate in server.js).
  ['GET', /^\/agent\/four\/(summary|goals|library|feed|ideas|img|detail|prefs|retention|file)$/, (ctx) => handleFour(ctx)], /* loopcont21 file */
  ['POST', /^\/agent\/four\/(goals|feed|prefs|retention\/clean)$/, (ctx) => handleFour(ctx)],
  // Chat share snapshot (T-231 B7): public read-only page behind a
  // signed short token — signed-out visitors may view the snapshot,
  // and the page carries no functional actions at all. Expired or
  // revoked tokens render an explicit gone page (410). Not gated by
  // reviewHide: a share link the owner minted is their own content,
  // and the snapshot projection carries no hidden-face material.
  ['GET', /^\/share\/([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/, (ctx, m) => {
    const r = sharePage(ctx, m[1]);
    return ctx.html(r.status, r.html);
  }],
  // Linker hub (T-170): the account-level connectors page. A
  // functional surface (it manages live connections), so it takes
  // the same server-side sign-in gate as the workbench (T-98).
  ['GET', /^\/connectors$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
    return ctx.html(200, connectorsPage(ctx));
  }],
  // Botswork upgrade (user plan 2026-11-18, item 1: "cancel the extra pages —
  // opening Botswork is the conversation window"): the chat root no longer
  // renders the Agent/AI landing page; it goes straight to the workbench
  // (which itself sign-in-gates per T-98). chatLandingPage stays in this
  // file for reference; the /ai beta page keeps its own route below.
  ['GET', /^\/$/, (ctx) => ctx.redirect('/agent')],
  // T-98 signed-out isolation: the agent workbench is a functional
  // surface (sending, bots, sessions) — signed-out visitors are sent
  // to sign in server-side, not merely shown a locked page. Their
  // browser-local BYOK configuration is untouched by this: it stays in
  // their browser and is still there after they sign in.
  ['GET', /^\/agent$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
    // The workbench's own first-party features capture media from
    // SELF: dictation (microphone) and the senses capture rows
    // (camera + screen). The site-wide audit header in server.js
    // denies camera/microphone to every origin INCLUDING self, which
    // silently policy-blocked both in the browser (getUserMedia
    // rejects before any prompt; box evidence 2026-12-02). The header
    // machinery lets a handler-set header win, so the workbench
    // asserts its own policy: self-only for the capture features —
    // cross-origin frames stay denied — the rest still ().
    ctx.res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self), geolocation=(self), payment=(), usb=()');
    return ctx.html(200, agentChatPage(ctx));
  }],
  // In-chat cross-project search (chat point 3): shop products + public groups + doc titles, same-origin read-only.
  // T-121 (2026-11-17): forum posts no longer surface here — the community forum is out of the
  // redesigned site group and the chat page must not route users to it. Public groups stay:
  // they live under the messages segment, one of the eight current pages.
  // Its only consumer is the signed-in agent page, so it takes the same sign-in gate (T-98).
  ['GET', /^\/agent\/frame-check$/, (ctx) => frameCheckRoute(ctx)],
  ['GET', /^\/agent\/search$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const q = String(ctx.query.q || '').trim().slice(0, 80);
    if (q.length < 2) return ctx.json(200, { ok: true, hits: [] });
    /* loopnight63: folded token-AND LIKEs — fullwidth/accented query
       and multi-word any-order match like every other search; the
       raw substring LIKE missed all three. */
    const toks = foldSearch(q).split(/\s+/).filter(Boolean).slice(0, 6);
    if (!toks.length) return ctx.json(200, { ok: true, hits: [] }); /* loopnight63: marks/wildcards only */
    /* loop132: folded tokens were LIKE-matched against the RAW name
       column, so "cafe" never found "café" and "gpt" never found a
       fullwidth "ＧＰＴ" name — the fold only applied to the query.
       Judge candidates in JS with the same fold both sides (catalog
       and public-group sets are the bounded faces listProducts /
       group lists already load whole elsewhere). */
    const foldedQ132 = toks.join(' ');
    const hits = [];
    // Review-hide: no store product hits (their URLs land on the hidden
    // store face); group and doc hits are unaffected.
    if (!ctx.cfg?.reviewHide) {
      for (const p of ctx.db.prepare(`SELECT id, name, price, currency FROM products WHERE status = 'on' ORDER BY id DESC`).all()) {
        if (hits.length >= 4) break;
        if (!searchHit(p.name, foldedQ132)) continue;
        hits.push({ type: 'product', id: p.id, title: stripDeadEmojiMark(p.name), sub: fmtPrice(p.price, p.currency), url: `${ctx.links.shop}/p/${p.id}`, buyUrl: `${ctx.links.shop}/?buy=${p.id}` });
      }
    }
    let groupHits132 = 0;
    for (const g of ctx.db.prepare(`SELECT id, name FROM groups WHERE dissolved_at IS NULL AND kind IN ('public','official') ORDER BY id DESC`).all()) {
      if (groupHits132 >= 4) break;
      if (!searchHit(g.name, foldedQ132)) continue;
      groupHits132++;
      hits.push({ type: 'group', id: g.id, title: g.name, url: `${ctx.links.messages}/groups/${g.id}` });
    }
    const d = reviewFilterDocs(ctx, pick('docs', ctx.lang));
    const ql = foldSearch(q); /* loopnight63 */
    for (const [key, path] of [['guide', '/guide'], ['dev', '/dev']]) {
      for (const b of d[key]?.blocks || []) {
        if (b.h && searchHit(b.h, ql)) hits.push({ type: 'doc', title: b.h, url: `${ctx.links.docs}${path}` });
      }
    }
    return ctx.json(200, { ok: true, hits: hits.slice(0, 10) });
  }],
  // Welcome hybrid (2026-11-25): the account-level completion mark for
  // the first-run welcome (swipe intro + card). Idempotent — the UPDATE
  // only lands while the mark is still NULL, so double taps / retries /
  // a second device racing the first can never move the timestamp.
  ['POST', /^\/agent\/welcome-done$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop204: this face takes no fields (the client POSTs an
       empty body), but any stated field was swallowed and the
       welcome was really marked done behind 200 ok -- JSON
       done:false/"0"/0/null/["yes"], welcome_done_at:0,
       bracket keys done[]=false / done[x]=0 and form
       done=0 / done[]=0 all wrote welcome_done_at with the
       stated part dropped. Refuse whole (badwelcome204,
       welcome_done_at unchanged) after the login gate; the
       empty body, JSON {}, an empty form, a lone _csrf
       transport field, the idempotent repeat and signed-out
       are unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. */
    const form204 = ctx.form || {};
    if (Object.keys(form204).some((k204) => k204 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badwelcome204', code: 'badwelcome204',
        message: pick('chat', ctx.lang).errBadWelcome204 });
    ctx.db.prepare('UPDATE users SET welcome_done_at = ? WHERE id = ? AND welcome_done_at IS NULL').run(Date.now(), ctx.user.id);
    return ctx.json(200, { ok: true });
  }],
  // T-176 (2026-12-02): the `+` drawer's two JSON faces. Session-gated
  // like every functional chat face (T-98) and always on (the former
  // BW_MARKETCHAT switch was removed 2026-12-03). NOT gated by
  // reviewHide: the conversation market is the sanctioned path to the
  // catalog while the market's web pages stay hidden.
  ['GET', /^\/agent\/market\/catalog$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const { bots, bot, rows } = await marketCatalogFor(ctx, String(ctx.query.bot || ''));
    return ctx.json(200, {
      ok: true,
      bots: bots.map((b) => ({ localBotId: b.localBotId, name: b.name })),
      bot: bot ? bot.localBotId : '',
      rows,
    });
  }],
  ['POST', /^\/agent\/market\/bot-action$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop254: this face takes only pluginId/bot/action
       (both drawer clients POST exactly those three as
       JSON, CSRF in the header; no other client in the
       tree sends it more; loop191 guarded stated garbage
       on those three), but any other stated field was
       swallowed and the action really went through behind
       ok:true -- JSON confirm:false/"0"/0/null/["yes"]/
       {}/true, a stated keep=/silent=/notify=, a body
       userId naming another account or a stated state, or
       bracket confirm[]=false / confirm[x]="0" beside
       valid pluginId/bot/action really installed (framework
       call + ledger write), and beside action=uninstall/
       disable/enable really removed/flipped the seeded
       ledger row, with the stated part dropped; form
       confirm=0 / confirm[]=0 beside the same fields went
       through the same way. Refuse whole
       (baddraweract254, framework never called, ledger
       untouched, nobody notified) after the login gate
       and before the loop191 check, so a signed-out
       request leaks nothing; known-field bracket keys and
       stated garbage values stay baddraweract191, garbage
       strings / unknown bot / unknown plugin keep
       code:'failed', and a clean action with a lone
       _csrf transport field is unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody
       in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form254 = ctx.form || {};
    if (Object.keys(form254).some((k254) => k254 !== '_csrf'
        && k254 !== 'pluginId' && k254 !== 'bot' && k254 !== 'action'
        && !k254.startsWith('pluginId[') && !k254.startsWith('bot[')
        && !k254.startsWith('action[')))
      return ctx.json(400, { ok: false, error: 'baddraweract254', code: 'baddraweract254',
        message: pick('chat', ctx.lang).errBadDrawerAct254 });
    /* loop191: loop186/187 refused stated garbage on the market
       page and component faces, but the drawer JSON twin still
       coerced it -- pluginId/bot/action ["p"]/["b"]/["install"]
       were String()-folded and really installed/uninstalled
       (framework call + ledger write) behind ok:true, bracket
       keys (action[]=x etc.) beside valid values were ignored
       while the write went through, and stated null/true/{}/123
       fell into the generic code:'failed'. Refuse whole
       (baddraweract191, framework never called, ledger
       untouched) after the login gate; valid form/JSON strings,
       garbage strings / unknown bot / unknown plugin
       (code:'failed') and signed-out (401) are unchanged.
       The drawer always sends JSON strings pluginId/bot/action. */
    const form191 = ctx.form || {};
    if (['pluginId', 'bot', 'action'].some((fk191) =>
          Object.keys(form191).some((k191) => k191.startsWith(fk191 + '['))
          || (form191[fk191] !== undefined && typeof form191[fk191] !== 'string')))
      return ctx.json(400, { ok: false, error: 'baddraweract191', code: 'baddraweract191',
        message: pick('chat', ctx.lang).errBadDrawerAct191 });
    const { code } = await marketActionFor(ctx, {
      pluginId: String(ctx.form.pluginId || ''),
      botLocalId: String(ctx.form.bot || ''),
      action: String(ctx.form.action || ''),
    });
    return ctx.json(200, { ok: code === 'installed' || code === 'uninstalled' || code === 'disabled' || code === 'enabled', code });
  }],
  // T-176 batch 2: the plugin purchase card's faces + the developer
  // status face. Same gate family as the batch-1 drawer faces
  // (always on, session required, reviewHide irrelevant). Money
  // moves only inside src/market-purchase.js through the existing
  // order gates; the submissions face is read-only and serves the
  // caller's own rows only.
  ['GET', /^\/agent\/market\/purchase\/order\/([A-Za-z0-9_-]+)$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const st = pluginPurchaseOrderStatus(ctx.db, ctx.user, m[1]);
    if (!st) return ctx.json(404, { ok: false, error: 'not_found' });
    return ctx.json(200, { ok: true, ...st });
  }],
  ['GET', /^\/agent\/market\/purchase\/([^/]+)$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const view = pluginPurchaseView(ctx.db, ctx.cfg, ctx.user, decodeURIComponent(m[1]), ctx.lang);
    if (!view) return ctx.json(404, { ok: false, error: 'not_found' });
    return ctx.json(200, { ok: true, ...view });
  }],
  ['POST', /^\/agent\/market\/purchase\/order$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop253: this face takes only pluginId/channel (the
       purchase card POSTs exactly those as JSON, CSRF in
       the header; no other client in the tree sends it
       more; loop192 guarded stated garbage on those two),
       but any other stated field was swallowed and the
       purchase really went through behind ok:true -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, a stated
       keep=/silent=/notify=, a body userId naming another
       account or a stated amount, or bracket
       confirm[]=false / confirm[x]="0" beside valid
       pluginId/channel minted a payable sub_order on the
       stars leg and really spent the wallet + granted the
       entitlement on the balance leg, with the stated part
       dropped; form confirm=0 / confirm[]=0 beside the
       same fields went through the same way. Refuse whole
       (badmarketbuy253, no order minted, wallet and
       entitlement untouched, nobody notified) after the
       login gate and before the loop192 check, so a
       signed-out request leaks nothing; known-field
       bracket keys and stated garbage values stay
       baddrawerbuy192, unknown plugin / bad channel /
       crypto-unavailable / insufficient-balance /
       already-owned keep their answers, and a clean order
       with a lone _csrf transport field is unchanged.
       Non-object/malformed JSON bodies are folded to {}
       by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    const form253 = ctx.form || {};
    if (Object.keys(form253).some((k253) => k253 !== '_csrf'
        && k253 !== 'pluginId' && k253 !== 'channel'
        && !k253.startsWith('pluginId[')
        && !k253.startsWith('channel[')))
      return ctx.json(400, { ok: false, error: 'badmarketbuy253', code: 'badmarketbuy253',
        message: pick('chat', ctx.lang).errBadMarketBuy253 });
    /* loop192: loop191 refused stated garbage on the drawer
       bot-action face, but its purchase-card twin still coerced
       it -- pluginId/channel ["p"]/["stars"] were String()-folded
       and really minted a payable sub_order behind ok:true,
       ["balance"] really spent the wallet and granted the
       entitlement, bracket keys (channel[]=x etc.) beside valid
       values were ignored while the order went through, and
       stated null/true/{}/123 fell into the generic
       not_purchasable/bad_channel. Refuse whole
       (baddrawerbuy192, no order minted, wallet untouched)
       after the login gate; valid form/JSON strings, garbage
       strings / unknown plugin / bad channel and signed-out
       (401) are unchanged. The purchase card always sends JSON
       strings pluginId/channel. */
    const form192 = ctx.form || {};
    if (['pluginId', 'channel'].some((fk192) =>
          Object.keys(form192).some((k192) => k192.startsWith(fk192 + '['))
          || (form192[fk192] !== undefined && typeof form192[fk192] !== 'string')))
      return ctx.json(400, { ok: false, error: 'baddrawerbuy192', code: 'baddrawerbuy192',
        message: pick('chat', ctx.lang).errBadDrawerBuy192 });
    const r = await createPluginPurchase(ctx.db, ctx.cfg, ctx.user, {
      pluginId: String(ctx.form.pluginId || ''),
      channel: String(ctx.form.channel || ''),
    });
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['GET', /^\/agent\/market\/submissions$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    return ctx.json(200, { ok: true, submissions: mySubmissionsFor(ctx.db, ctx.user.id) });
  }],
  // T-176 batch 3: the developer submit flow's faces + the #插件市场
  // draft cards' faces. Same gate family as the batch-1/2 market
  // faces. Submissions run the ONE shared pipeline
  // (processSubmission — screening, limits, AI-review trigger,
  // queue) via market-purchase.js; nothing here can publish. Draft
  // confirm is the ONLY execution trigger for a conversational
  // install (the #wallet/#商店 discipline); the draft id is
  // unguessable and bound to the owner's user id inside
  // market-chat.js, so another account's id does not resolve.
  ['POST', /^\/agent\/market\/submit$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop258: this face takes only bundle_json/bundle_url/
       pubkey_pem/publisher_name/contact (the drawer form
       POSTs exactly those five as JSON, CSRF in the header;
       no other client in the tree sends it more; loop168/169
       guarded stated garbage on the five themselves), but
       any other stated field was swallowed by the
       marketSubmitFields169 rebuild and the submission was
       really created behind 200 ok -- JSON confirm=false/
       "0"/0/null/["yes"]/{}/true, a stated publish=/
       silent=/notify=, a body userId naming another
       account or a stated status, or bracket
       confirm[]=false / confirm[x]="0" beside a valid
       bundle really inserted the plugin_submissions row
       (screening run, plugin_submission_created audit row)
       with the stated part dropped; form confirm=0 /
       confirm[]=0 beside the same fields went through the
       same way, and a lone stated field or one beside a
       garbage bundle fell into the pipeline's generic
       verdict with no stated answer. Refuse whole
       (badmarketsubmit258, no row, no audit, nobody
       notified) after the login gate and before
       createMarketSubmission, so a signed-out request
       leaks nothing; known-field bracket keys and stated
       garbage values stay bad_fields168/169, the pipeline
       verdicts (not-json/pubkey/required/mismatch/limits)
       and a clean submit with a lone _csrf transport field
       are unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. The
       resubmit twin below and the /submit page face in
       pages-plugin.js are separate faces, untouched. */
    const form258 = ctx.form || {};
    if (Object.keys(form258).some((k258) => k258 !== '_csrf'
        && k258 !== 'bundle_json' && k258 !== 'bundle_url'
        && k258 !== 'pubkey_pem' && k258 !== 'publisher_name'
        && k258 !== 'contact'
        && !k258.startsWith('bundle_json[')
        && !k258.startsWith('bundle_url[')
        && !k258.startsWith('pubkey_pem[')
        && !k258.startsWith('publisher_name[')
        && !k258.startsWith('contact['))) {
      const msg258 = pick('chat', ctx.lang).errBadMarketSubmit258;
      return ctx.json(400, { ok: false, error: 'badmarketsubmit258',
        code: 'badmarketsubmit258', message: msg258, errorText: msg258 });
    }
    const r = await createMarketSubmission(ctx, marketSubmitFields169(ctx.form)); /* loop169 raw stated values */
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/market\/submissions\/(\d+)\/resubmit$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop259: the loop258 submit twin -- this face takes only
       bundle_json/bundle_url/pubkey_pem/publisher_name/contact
       (the same drawer form POSTs exactly those five as JSON,
       CSRF in the header; no other client in the tree sends it
       more; loop168/169 guarded stated garbage on the five
       themselves), but any other stated field was swallowed by
       the marketSubmitFields169 rebuild and the resubmission
       really ran behind 200 ok -- JSON confirm=false/"0"/0/
       null/["yes"]/{}/true, a stated publish=/silent=/notify=,
       a body userId naming another account or a stated status,
       or bracket confirm[]=false / confirm[x]="0" beside a
       valid bundle really updated the plugin_submissions row
       (revision+1, screening rerun, plugin_submission_
       resubmitted audit row) with the stated part dropped;
       form confirm=0 / confirm[]=0 beside the same fields
       went through the same way, and a lone stated field or
       one beside a garbage bundle fell into the pipeline's
       generic verdict (or not_found on an unknown/other/
       ineligible id) with no stated answer. Refuse whole
       (badmarketresubmit259, row untouched, no audit, nobody
       notified) after the login gate and before
       resubmitMarketSubmission, so a signed-out request leaks
       nothing and an unknown/other id is refused on shape
       alone; known-field bracket keys and stated garbage
       values stay bad_fields168/169, the pipeline verdicts
       (not-json/pubkey/required/mismatch/limits), the clean
       not_found 404 and a clean resubmit with a lone _csrf
       transport field are unchanged. Non-object/malformed
       JSON bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. The /submit page faces in pages-plugin.js are
       separate faces, untouched. */
    const form259 = ctx.form || {};
    if (Object.keys(form259).some((k259) => k259 !== '_csrf'
        && k259 !== 'bundle_json' && k259 !== 'bundle_url'
        && k259 !== 'pubkey_pem' && k259 !== 'publisher_name'
        && k259 !== 'contact'
        && !k259.startsWith('bundle_json[')
        && !k259.startsWith('bundle_url[')
        && !k259.startsWith('pubkey_pem[')
        && !k259.startsWith('publisher_name[')
        && !k259.startsWith('contact['))) {
      const msg259 = pick('chat', ctx.lang).errBadMarketResubmit259;
      return ctx.json(400, { ok: false, error: 'badmarketresubmit259',
        code: 'badmarketresubmit259', message: msg259, errorText: msg259 });
    }
    const r = await resubmitMarketSubmission(ctx, Number(m[1]), marketSubmitFields169(ctx.form)); /* loop169 raw stated values */
    if (!r.ok && r.error === 'not_found') return ctx.json(404, r);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/market\/drafts\/([0-9a-f]{8,32})\/confirm$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop219: this face takes no fields (the draft card POSTs
       {}), but any stated field was swallowed and the pending
       market draft was really confirmed -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, cancel:false,
       bracket keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 all ran the install gate
       (framework install call + ledger row) behind 200 ok with
       the stated negation/garbage dropped. Confirm is the ONLY
       execution trigger for a conversational install, so a
       stated "no" installing is the worst shape of this class.
       Refuse whole (badmarketdraftconfirm219, draft still
       pending, framework never called, nothing installed)
       after the login gate and before confirmMarketDraft, so
       an unknown/other draft id is refused on shape alone;
       the empty body, JSON {}, an empty form, a lone _csrf
       transport field, unknown/other not_found, the repeat
       confirm not_pending and signed-out are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. The market draft cancel
       twin below was loop218. */
    const form219 = ctx.form || {};
    if (Object.keys(form219).some((k219) => k219 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badmarketdraftconfirm219', code: 'badmarketdraftconfirm219',
        message: pick('chat', ctx.lang).errBadMarketDraftConfirm219 });
    const r = await confirmMarketDraft({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user, m[1]);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/market\/drafts\/([0-9a-f]{8,32})\/cancel$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop218: this face takes no fields (the draft card POSTs
       {}), but any stated field was swallowed and the pending
       market draft was really cancelled behind 200 ok -- JSON
       cancel:false/"0"/0/null/["yes"]/{}/true, confirm:false,
       bracket keys cancel[]=false / cancel[x]="0" and form
       cancel=0 / cancel[]=0 all flipped a pending draft to
       cancelled (killing its confirm/install path) with the
       stated part dropped. Refuse whole
       (badmarketdraftcancel218, draft still pending, nothing
       cancelled) after the login gate and before
       cancelMarketDraft, so an unknown/other draft id is
       refused on shape alone; the empty body, JSON {}, an
       empty form, a lone _csrf transport field, unknown/other
       not_found, the idempotent repeat cancel and signed-out
       are unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. The market
       draft confirm twin above is a separate face, not
       touched here. */
    const form218 = ctx.form || {};
    if (Object.keys(form218).some((k218) => k218 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badmarketdraftcancel218', code: 'badmarketdraftcancel218',
        message: pick('chat', ctx.lang).errBadMarketDraftCancel218 });
    const r = cancelMarketDraft(ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 404, r);
  }],
  // T-175 W3: the conversational wallet's JSON faces. Session-gated
  // like every functional chat face (T-98). NOT gated by reviewHide
  // and NOT behind a feature switch (the user's standing rule: wallet
  // is a function, functions are always on, the entry is the command
  // symbol). All money movement runs through src/wallet-chat.js into
  // the W1 engine / W2 order paths — these handlers only route.
  ['GET', /^\/agent\/wallet\/state$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const st = walletChatState({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id);
    if (!st) return ctx.json(404, { ok: false, error: 'not_found' });
    return ctx.json(200, st);
  }],
  ['POST', /^\/agent\/wallet\/topup$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop251: this face takes only channel/amountUsd (the
       wallet drawer POSTs exactly {channel, amountUsd} as
       JSON, CSRF in the header; no other client in the tree
       sends it more; loop193 guarded stated non-string/
       bracket channel/amountUsd), but any other stated field
       was swallowed and a payable wallet_topup sub_order was
       really minted behind ok:true -- JSON confirm:false/"0"/
       0/null/["yes"]/{}/true, a stated keep=/silent=/notify=,
       a body userId/subject naming another account, or
       bracket confirm[]=false / confirm[x]="0" beside a
       valid channel/amountUsd inserted the pending sub_orders
       row and reserved it against the $1,000 daily top-up
       cap (open orders count, loop111), with the stated part
       dropped; form confirm=0 / confirm[]=0 beside the same
       fields minted the same way. Refuse whole
       (badwallettopup251, no order row, nobody notified, no
       daily-cap reservation burned) after the login gate and
       before the loop193 check, so a signed-out request
       leaks nothing; channel[/amountUsd[ bracket keys and
       stated non-string values stay badwallettopup193,
       garbage channel/amount strings keep their bad_channel/
       bad_amount/below-min/over-cap answers, and a clean
       topup with a lone _csrf transport field is unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form251 = ctx.form || {};
    if (Object.keys(form251).some((k251) => k251 !== '_csrf'
        && k251 !== 'channel' && k251 !== 'amountUsd'
        && !k251.startsWith('channel[') && !k251.startsWith('amountUsd[')))
      return ctx.json(400, { ok: false, error: 'badwallettopup251', code: 'badwallettopup251',
        message: pick('chat', ctx.lang).errBadWalletTopup251 });
    /* loop193: loop192 refused stated garbage on the drawer
       purchase-card face, but the drawer wallet topup face still
       coerced it -- channel/amountUsd ["stars"]/[10] (and nested)
       were String()/Number()-folded and really minted a payable
       wallet_topup sub_order behind ok:true, stated
       channel null/false/0 silently defaulted to stars and minted,
       amountUsd true folded to the $1 stars floor and minted,
       bracket keys (channel[]=x etc.) beside valid values (or
       channel[] alone, defaulting to stars) were ignored while
       the order went through, and stated 123/{}/null amount fell
       into the generic bad_channel/bad_amount. Refuse whole
       (badwallettopup193, no order minted) after the login gate;
       valid JSON string channel + number amount, form strings,
       absent/'' channel (stars default), garbage strings /
       bad amounts / below-min / crypto-unavailable and
       signed-out are unchanged. The drawer always sends a JSON
       string channel and a JSON number amountUsd. */
    const form193 = ctx.form || {};
    if (['channel', 'amountUsd'].some((fk193) =>
          Object.keys(form193).some((k193) => k193.startsWith(fk193 + '[')))
        || (form193.channel !== undefined && typeof form193.channel !== 'string')
        || (form193.amountUsd !== undefined && typeof form193.amountUsd !== 'string'
            && typeof form193.amountUsd !== 'number'))
      return ctx.json(400, { ok: false, error: 'badwallettopup193', code: 'badwallettopup193',
        message: pick('chat', ctx.lang).errBadWalletTopup193 });
    const r = await walletTopupAction({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, {
      channel: String(ctx.form.channel || 'stars'),
      amountUsd: Number(ctx.form.amountUsd),
    });
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/wallet\/points-buy$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const r = await walletPointsBuyAction({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, {
      pack: String(ctx.form.pack || ''),
      channel: String(ctx.form.channel || 'stars'),
    });
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/wallet\/subscribe$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const r = walletSubscribeAction({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, {
      tier: String(ctx.form.tier || ''),
    });
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/wallet\/autosettle$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop203: loop151 refused a missing/garbage enabled value,
       but a stated bracket key was still swallowed --
       enabled=true/"1"/1 beside enabled[]=false (or
       enabled=false/"0"/0 beside enabled[]=true, enabled[x]=...)
       really rewrote payg_autosettle with the stated bracket
       part dropped behind 200 ok, and a lone bracket key fell
       into the generic invalid_enabled line without naming the
       shape. Refuse whole (badautosettle203, autosettle
       unchanged) after the login gate and before the loop151
       check; explicit enabled true/false/"1"/"0"/1/0,
       garbage/absent enabled (invalid_enabled, loop151) and
       signed-out are unchanged. The drawer sends one explicit
       enabled value, never a bracket key. The /account/wallet
       form twin lives in pages-wallet.js, outside this tree. */
    const form203 = ctx.form || {};
    if (Object.keys(form203).some((k203) => k203.startsWith('enabled[')))
      return ctx.json(400, { ok: false, error: 'badautosettle203', code: 'badautosettle203',
        message: pick('chat', ctx.lang).errBadAutosettle203 });
    /* loop257: this face takes only enabled (plus a lone
       _csrf transport field; no client in the tree calls
       it since the drawer switch went with hosted-stop),
       but any other stated field was swallowed and
       payg_autosettle was really rewritten behind 200 ok
       -- enabled=true/"1"/1 beside confirm=false,
       userId=<other>, amount=/silent=/garbage, or bracket
       confirm[]=false / userId[x]=... really flipped the
       switch (wallet_autosettle audit row filed) with the
       stated part dropped, and a lone stated field or one
       beside a garbage/absent enabled fell into the
       generic invalid_enabled line. Refuse whole
       (badautosettle257, switch untouched, no audit row,
       nobody notified) after the login gate and the
       loop203 enabled-bracket guard and before the
       loop151 value check, so enabled[...] keeps its
       badautosettle203 verdict and a signed-out request
       leaks nothing; explicit enabled true/false/"1"/"0"/
       1/0 (JSON or form, lone _csrf beside it allowed)
       and garbage/absent enabled alone (invalid_enabled,
       loop151) are unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable
       from empty. The /account/wallet form twin lives in
       pages-wallet.js, outside this tree. */
    const form257 = ctx.form || {};
    if (Object.keys(form257).some((k257) => k257 !== '_csrf' && k257 !== 'enabled'))
      return ctx.json(400, { ok: false, error: 'badautosettle257', code: 'badautosettle257',
        message: pick('chat', ctx.lang).errBadAutosettle257 });
    /* loop151: the JSON twin of the loop150 form fix — a missing or
       garbage enabled silently turned autosettle OFF behind a 200.
       Only an explicit on/off writes; anything else is refused. */
    const en151 = ctx.form.enabled;
    if (![true, false, '1', '0', 1, 0].includes(en151))
      return ctx.json(400, { ok: false, error: 'invalid_enabled' });
    const r = walletAutosettleAction({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, en151 === true || en151 === '1' || en151 === 1);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/wallet\/rules\/(\d+)\/revoke$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop205: this face takes no fields (the drawer POSTs {}),
       but any stated field was swallowed and the wallet rule
       was really revoked behind 200 ok -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, revoke:false,
       bracket keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 all wrote status='revoked' with
       the stated part dropped. Refuse whole
       (badwalletrule205, rule unchanged) after the login gate
       and before the revoke; the empty body, JSON {}, an empty
       form, a lone _csrf transport field, an unknown/other
       rule on a valid empty body (404), the idempotent repeat
       and signed-out are unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form205 = ctx.form || {};
    if (Object.keys(form205).some((k205) => k205 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badwalletrule205', code: 'badwalletrule205',
        message: pick('chat', ctx.lang).errBadWalletRule205 });
    const r = walletRuleRevoke({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, Number(m[1]));
    return ctx.json(r.ok ? 200 : 404, r);
  }],
  // #wallet confirmation cards: confirm is the ONLY execution
  // trigger for a conversational money movement (design 4.5). The
  // draft id is unguessable and bound to the owner's user id inside
  // wallet-chat.js; another account's id simply does not resolve.
  ['POST', /^\/agent\/wallet\/drafts\/([0-9a-f]{8,32})\/confirm$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop215: this face takes no fields (the #wallet card
       POSTs {}), but any stated field was swallowed and the
       draft was really confirmed behind 200 ok -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, cancel:false,
       bracket keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 all executed the draft (a
       low-balance rule draft really inserted its wallet_rules
       row) with the stated part dropped. Refuse whole
       (badwalletdraftconfirm215, draft still pending, nothing
       executed) after the login gate and before
       confirmWalletDraft, so an unknown/other draft id is
       refused on shape alone; the empty body, JSON {}, an
       empty form, a lone _csrf transport field, unknown/other
       not_found, the not_pending repeat, the cancel twin and
       signed-out are unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form215 = ctx.form || {};
    if (Object.keys(form215).some((k215) => k215 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badwalletdraftconfirm215', code: 'badwalletdraftconfirm215',
        message: pick('chat', ctx.lang).errBadWalletDraftConfirm215 });
    const r = await confirmWalletDraft({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/wallet\/drafts\/([0-9a-f]{8,32})\/cancel$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop216: this face takes no fields (the #wallet card
       POSTs {} for both verbs), but any stated field was
       swallowed and the draft was really cancelled behind
       200 ok -- JSON cancel:false/"0"/0/null/["yes"]/{}/true,
       confirm:false, bracket keys cancel[]=false /
       cancel[x]="0" and form cancel=0 / cancel[]=0 all flipped
       a pending draft to cancelled (killing its confirm path)
       with the stated part dropped. Refuse whole
       (badwalletdraftcancel216, draft still pending, nothing
       cancelled) after the login gate and before
       cancelWalletDraft, so an unknown/other draft id is
       refused on shape alone; the empty body, JSON {}, an
       empty form, a lone _csrf transport field, unknown/other
       not_found, the idempotent repeat cancel, the confirm
       twin (loop215 guard) and signed-out are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form216 = ctx.form || {};
    if (Object.keys(form216).some((k216) => k216 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badwalletdraftcancel216', code: 'badwalletdraftcancel216',
        message: pick('chat', ctx.lang).errBadWalletDraftCancel216 });
    const r = cancelWalletDraft(ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 404, r);
  }],
  /* track3: unknown wallet API paths answer JSON like the store
     face (simfix1 B5), never the HTML 404 page a fetch caller
     chokes on. Registered after every real wallet route. */
  ['GET', /^\/agent\/wallet\//, (ctx) => ctx.json(404, { ok: false, error: 'not_found' })],
  ['POST', /^\/agent\/wallet\//, (ctx) => ctx.json(404, { ok: false, error: 'not_found' })],
  // T-173 batch 3: the conversational store's JSON faces — the `$`
  // drawer's catalog / quote / orders and the /buy + /orders command
  // backing. Session-gated (T-98), NOT gated by reviewHide (the
  // public store pages stay hidden; the signed-in conversation is
  // the product surface, the internal face's own boundary) and NOT
  // behind a feature switch. All of it runs through src/store-chat.js
  // into shop.js's own validation/pricing/order paths — these
  // handlers only route. (The design draft named these
  // /agent/hosted/store/*; the W3 precedent put conversation faces
  // at /agent/<face>/*, and this batch follows the precedent.)
  ['GET', /^\/agent\/store\/catalog$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    return ctx.json(200, storeCatalogFor({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, {
      q: String(ctx.query.q || ''), category: String(ctx.query.category || ''),
      page: Number(ctx.query.page || 1), pageSize: Number(ctx.query.pageSize || 10),
    }));
  }],
  ['GET', /^\/agent\/store\/product\/(\d+)$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const product = storeProductFor({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, Number(m[1]));
    if (!product) return ctx.json(404, { ok: false, error: 'not_found' });
    return ctx.json(200, { ok: true, product });
  }],
  ['GET', /^\/agent\/store\/quote$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const r = await storeQuoteFor({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang },
      Number(ctx.query.productId), Number(ctx.query.quantity || 1));
    return ctx.json(r.ok ? 200 : 409, r);
  }],
  ['GET', /^\/agent\/store\/orders$/, (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    return ctx.json(200, storeOrdersFor({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, {
      limit: Number(ctx.query.limit || 10), offset: Number(ctx.query.offset || 0), /* loopnight92 */
    }));
  }],
  ['GET', /^\/agent\/store\/orders\/([A-Za-z0-9_-]{4,40})$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    const order = storeOrderFor({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1]);
    if (!order) return ctx.json(404, { ok: false, error: 'not_found' });
    return ctx.json(200, { ok: true, order });
  }],
  ['POST', /^\/agent\/store\/orders$/, async (ctx) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop252: this face takes only productId/quantity/
       fields/expectedUnitPrice (the store drawer POSTs
       exactly those as JSON, expectedUnitPrice only when
       quoted, CSRF in the header; no other client in the
       tree sends it more; loop194 guarded stated garbage
       on those four), but any other stated field was
       swallowed and a pending_payment shop order was
       really minted behind ok:true -- JSON confirm:false/
       "0"/0/null/["yes"]/{}/true, a stated keep=/silent=/
       notify=, a body userId naming another account or a
       stated channel, or bracket confirm[]=false /
       confirm[x]="0" beside valid fields inserted the
       orders row with the stated part dropped; form
       confirm=0 / confirm[]=0 beside the same fields
       minted the same way. Refuse whole
       (badstoreorder252, no order row, nobody notified)
       after the login gate and before the loop194 check,
       so a signed-out request leaks nothing; known-field
       bracket keys and stated garbage values stay
       badstoreorder194, unknown product / bad quantity /
       missing field / price_changed keep their answers,
       and a clean order with a lone _csrf transport field
       is unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. */
    const form252 = ctx.form || {};
    if (Object.keys(form252).some((k252) => k252 !== '_csrf'
        && k252 !== 'productId' && k252 !== 'quantity'
        && k252 !== 'fields' && k252 !== 'expectedUnitPrice'
        && !k252.startsWith('productId[')
        && !k252.startsWith('quantity[')
        && !k252.startsWith('fields[')
        && !k252.startsWith('expectedUnitPrice[')))
      return ctx.json(400, { ok: false, error: 'badstoreorder252', code: 'badstoreorder252',
        message: pick('chat', ctx.lang).errBadStoreOrder252 });
    /* loop194: loop193 refused stated garbage on the drawer
       wallet-topup face, but the drawer store order-create face
       still coerced it -- productId [1]/[[1]]/true, quantity
       [2]/[[2]]/true, quantity null/false/{}/[] and even stated
       garbage-string/zero quantity (Number() -> NaN/0, silently
       defaulting to 1 downstream), fields ["{...}"] (String()-
       folded then JSON-parsed) and expectedUnitPrice [5]/[[5]]/
       null (null silently ignored) all really minted a
       pending_payment shop order behind ok:true, bracket keys
       beside valid values (and quantity[]/expectedUnitPrice[]
       alone) were ignored while the order went through, and
       stated null/{}/false productId, object/number/true/null/
       false fields and true/{}/false expectedUnitPrice fell into
       the generic not_found/bad_fields/field_required/
       price_changed. Refuse whole (badstoreorder194, no order
       minted) after the login gate; valid JSON numbers + fields
       JSON string, form strings, absent quantity (default 1),
       absent/'' expectedUnitPrice, unknown product, fractional/
       negative quantity, missing required field, garbage fields
       string, price_changed and signed-out are unchanged. The
       drawer always sends numeric productId/quantity, a fields
       JSON string and a numeric expectedUnitPrice when quoted. */
    const form194 = ctx.form || {};
    const num194 = (v194) => v194 === undefined
      || typeof v194 === 'string' || typeof v194 === 'number';
    if (['productId', 'quantity', 'fields', 'expectedUnitPrice'].some((fk194) =>
          Object.keys(form194).some((k194) => k194.startsWith(fk194 + '[')))
        || !num194(form194.productId) || !num194(form194.quantity)
        || !num194(form194.expectedUnitPrice)
        || (form194.fields !== undefined && typeof form194.fields !== 'string')
        || (form194.quantity !== undefined && form194.quantity !== ''
            && (Number.isNaN(Number(form194.quantity))
                || Number(form194.quantity) === 0)))
      return ctx.json(400, { ok: false, error: 'badstoreorder194', code: 'badstoreorder194',
        message: pick('chat', ctx.lang).errBadStoreOrder194 });
    let fields = {};
    try { fields = ctx.form.fields ? JSON.parse(String(ctx.form.fields)) : {}; } catch { fields = null; }
    if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
      return ctx.json(400, { ok: false, error: 'bad_fields' });
    }
    const r = await createStoreOrder({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, {
      productId: Number(ctx.form.productId), quantity: Number(ctx.form.quantity || 1), fields,
      expectedUnitPrice: ctx.form.expectedUnitPrice != null && ctx.form.expectedUnitPrice !== '' ? Number(ctx.form.expectedUnitPrice) : null,
    });
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/store\/orders\/([A-Za-z0-9_-]{4,40})\/pay-balance$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop217: this face takes no fields (the order card POSTs
       {}), but any stated field was swallowed and the order was
       really paid from the wallet balance behind 200 ok -- JSON
       pay:false/"0"/0/null/["yes"]/{}/true, confirm:false,
       bracket keys pay[]=false / pay[x]="0" and form pay=0 /
       pay[]=0 all debited the wallet and advanced the order
       with the stated part dropped. Refuse whole
       (badstorepaybalance217, order and wallet untouched)
       after the login gate and before payStoreOrderWithBalance,
       so an unknown/other order is refused on shape alone; the
       empty body, JSON {}, an empty form, a lone _csrf
       transport field, unknown/other not_found, a
       not-payable/insufficient order on a valid empty body, the
       cancel twin (loop206 guard) and signed-out are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. The web twin
       POST /order/pay-balance (shop.js, outside this tree) is
       a separate form face, not touched here. */
    const form217 = ctx.form || {};
    if (Object.keys(form217).some((k217) => k217 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badstorepaybalance217', code: 'badstorepaybalance217',
        message: pick('chat', ctx.lang).errBadStorePayBalance217 });
    const r = await payStoreOrderWithBalance({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  // T-195: the card leg — point-and-go. This only mints the hosted
  // checkout session URL for the caller's own pending order; the
  // client opens it directly. Payment lands via the signed webhook.
  ['POST', /^\/agent\/store\/orders\/([A-Za-z0-9_-]{4,40})\/pay-card$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop255: this face takes only method (the order
       card's waffoBtn POSTs exactly {method} as JSON,
       CSRF in the header; no other client in the tree
       sends it more; the method value itself is
       whitelisted downstream in payStoreOrderWithCard),
       but any other stated field was swallowed and the
       checkout session was really minted behind 200 ok
       -- JSON confirm:false/"0"/0/null/["yes"]/{}/true,
       a stated pay=/amount=/userId=/orderNo=, or bracket
       confirm[]=false / method[]=alipay beside a valid
       method really created the hosted checkout (audit
       row filed) with the stated part dropped; form
       confirm=0 / confirm[]=0 beside method went
       through the same way, and a lone stated field
       defaulted method to card and minted too. Refuse
       whole (badstorepaycard255, no session minted,
       order untouched, nobody notified) after the login
       gate and before payStoreOrderWithCard, so an
       unknown/other order is refused on shape alone and
       a signed-out request leaks nothing; a clean
       {method}, {} / empty body (card default), a lone
       _csrf transport field, garbage method
       (bad_payment_method), unknown/other not_found and
       not-payable/below-minimum verdicts are unchanged.
       Non-object/malformed JSON bodies are folded to {}
       by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. The pay-crypto
       twin below is a separate face, not touched here. */
    const form255 = ctx.form || {};
    if (Object.keys(form255).some((k255) => k255 !== '_csrf' && k255 !== 'method'))
      return ctx.json(400, { ok: false, error: 'badstorepaycard255', code: 'badstorepaycard255',
        message: pick('chat', ctx.lang).errBadStorePayCard255 });
    const r = await payStoreOrderWithCard({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1],
      String(ctx.form?.method || 'card'));
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  // T-221: the crypto leg for an existing order — the pay-card twin.
  // Mints the NOWPayments invoice for the caller's own pending order;
  // payment lands via the signed IPN into the same single gate.
  ['POST', /^\/agent\/store\/orders\/([A-Za-z0-9_-]{4,40})\/pay-crypto$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop256: this face takes no fields (the order
       card's cryB POSTs exactly {} as JSON, CSRF in
       the header; no other client in the tree sends
       it more), but any stated field was swallowed
       and the NOWPayments invoice was really minted
       behind 200 ok -- JSON confirm:false/"0"/0/null/
       ["yes"]/{}/true, a stated pay=/amount=/userId=/
       orderNo=/currency=, or bracket confirm[]=false /
       method[]=btc really created the hosted invoice
       (audit row filed) with the stated part dropped;
       form confirm=0 / confirm[]=0 went through the
       same way. Refuse whole (badstorepaycrypto256,
       no invoice minted, order untouched, nobody
       notified) after the login gate and before
       payStoreOrderWithCrypto, so an unknown/other
       order is refused on shape alone and a signed-out
       request leaks nothing; a clean {} / empty body,
       a lone _csrf transport field, unknown/other
       not_found and crypto-unavailable/not-payable/
       currency verdicts are unchanged. Non-object/
       malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and
       stay indistinguishable from empty. The pay-card
       twin above was guarded in loop255. */
    const form256 = ctx.form || {};
    if (Object.keys(form256).some((k256) => k256 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badstorepaycrypto256', code: 'badstorepaycrypto256',
        message: pick('chat', ctx.lang).errBadStorePayCrypto256 });
    const r = await payStoreOrderWithCrypto({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/store\/orders\/([A-Za-z0-9_-]{4,40})\/cancel$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop206: this face takes no fields (the order card POSTs
       {} after its two-tap arm), but any stated field was
       swallowed and the store order was really cancelled
       behind 200 ok -- JSON confirm:false/"0"/0/null/
       ["yes"]/{}/true, cancel:false, bracket keys
       confirm[]=false / confirm[x]="0" and form confirm=0 /
       confirm[]=0 all wrote status='cancelled' (updated_at
       advanced, audit row filed) with the stated part
       dropped. Refuse whole (badstorecancel206, order
       unchanged) after the login gate and before the cancel;
       the empty body, JSON {}, an empty form, a lone _csrf
       transport field, an unknown/other order or a
       not-cancellable order on a valid empty body, and
       signed-out are unchanged. Non-object/malformed JSON
       bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty. */
    const form206 = ctx.form || {};
    if (Object.keys(form206).some((k206) => k206 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badstorecancel206', code: 'badstorecancel206',
        message: pick('chat', ctx.lang).errBadStoreCancel206 });
    const r = cancelStoreOrder({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  // T-173 batch 4: #商店 confirmation cards — confirm is the ONLY
  // execution trigger for a conversational store purchase (the
  // #wallet discipline). The draft id is unguessable and bound to
  // the owner's user id inside store-chat.js; another account's id
  // simply does not resolve.
  ['POST', /^\/agent\/store\/drafts\/([0-9a-f]{8,32})\/confirm$/, async (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop220: this face takes no fields (the draft card POSTs
       {}), but any stated field was swallowed and the pending
       store draft was really confirmed -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, cancel:false,
       bracket keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 all ran the purchase (order
       minted, balance leg really debited) behind 200 ok with
       the stated negation/garbage dropped. Confirm is the ONLY
       execution trigger for a conversational store purchase,
       so a stated "no" buying is the worst shape of this class.
       Refuse whole (badstoredraftconfirm220, draft still
       pending, no order minted, wallet untouched) after the
       login gate and before confirmStoreDraft, so an
       unknown/other draft id is refused on shape alone; the
       empty body, JSON {}, an empty form, a lone _csrf
       transport field, unknown/other not_found, the repeat
       confirm not_pending and signed-out are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. The store draft cancel
       twin below is a separate face, not touched here. */
    const form220 = ctx.form || {};
    if (Object.keys(form220).some((k220) => k220 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badstoredraftconfirm220', code: 'badstoredraftconfirm220',
        message: pick('chat', ctx.lang).errBadStoreDraftConfirm220 });
    const r = await confirmStoreDraft({ db: ctx.db, cfg: ctx.cfg, lang: ctx.lang }, ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 400, r);
  }],
  ['POST', /^\/agent\/store\/drafts\/([0-9a-f]{8,32})\/cancel$/, (ctx, m) => {
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop221: this face takes no fields (the draft card POSTs
       {} for both verbs), but any stated field was swallowed
       and the pending store draft was really cancelled -- JSON
       cancel:false/"0"/0/null/["yes"]/{}/true, confirm:false,
       bracket keys cancel[]=false / cancel[x]="0" and form
       cancel=0 / cancel[]=0 all flipped the draft to
       cancelled behind 200 ok with the stated negation/garbage
       dropped, so a stated "do not cancel" still killed the
       pending purchase card (the confirm twin above was
       guarded in loop220; wallet/market draft cancels in
       loop216/218 -- this completes the draft-cancel set).
       Refuse whole (badstoredraftcancel221, draft still
       pending, no order, wallet untouched) after the login
       gate and before cancelStoreDraft, so an unknown/other
       draft id is refused on shape alone; the empty body,
       JSON {}, an empty form, a lone _csrf transport field,
       unknown/other not_found, the repeat cancel on an
       already-cancelled draft and signed-out are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form221 = ctx.form || {};
    if (Object.keys(form221).some((k221) => k221 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badstoredraftcancel221', code: 'badstoredraftcancel221',
        message: pick('chat', ctx.lang).errBadStoreDraftCancel221 });
    const r = cancelStoreDraft(ctx.user.id, m[1]);
    return ctx.json(r.ok ? 200 : 404, r);
  }],
  /* simfix1 B5: unknown store API paths answer JSON like every
     sibling face, never the HTML 404 page a fetch caller chokes on. */
  ['GET', /^\/agent\/store\//, (ctx) => ctx.json(404, { ok: false, error: 'not_found' })],
  ['POST', /^\/agent\/store\//, (ctx) => ctx.json(404, { ok: false, error: 'not_found' })],
  ['GET', /^\/ai$/, (ctx) => ctx.html(200, aiBetaPage(ctx))],
  ['POST', /^\/ai\/consent$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
    /* loop229: this face takes only the hidden agree="1"/"0"
       field (the /ai consent form POSTs exactly that plus the
       injected _csrf; no other client in the tree sends it
       more; loop228 guarded the /account/consent twin), but
       any other stated field was swallowed and train_consent
       was really rewritten behind the plain /ai redirect --
       JSON confirm:false/"0"/0/null/["yes"]/{}/true or
       consent:false beside agree="1" granted consent with
       the stated negation/garbage dropped, confirm=true
       beside agree="0" withdrew it the same way, and bracket
       keys confirm[]=false / confirm[x]="0" and form
       confirm=0 / confirm[]=0 did the same. Refuse whole
       (badaiconsent229 red line on /ai, consent unchanged)
       after the login gate and before the loop202 check, so
       a signed-out request leaks nothing; agree[] bracket
       keys and stated non-string agree stay badconsent202,
       garbage/absent agree stays notdone150, and agree="1"/"0"
       with a lone _csrf are unchanged. Non-object/malformed
       JSON bodies are folded to {} by readBody in server.js
       (outside this tree) and stay indistinguishable from
       empty (absent agree, notdone150). */
    const form229 = ctx.form || {};
    if (Object.keys(form229).some((k229) => k229 !== 'agree' && k229 !== '_csrf'
        && !k229.startsWith('agree[')))
      return ctx.redirect('/ai?error=badaiconsent229');
    /* loop202: loop172 refused a stated agree[] bracket key on
       the /account/consent twin, but this /ai/consent face still
       swallowed it -- agree=1 beside agree[]=0 (or agree=0 beside
       agree[]=1, agree[x]=...) really rewrote train_consent with
       the stated bracket part dropped behind the success
       redirect, and a lone bracket key or a stated non-string
       agree (["1"], 1, true, null, {}) fell into the generic
       notdone150 line without naming the shape. Refuse whole
       (badconsent202 red line on /ai, consent unchanged) after
       the login gate and before the loop150 check; explicit
       agree=1/0 strings, garbage-string/absent agree
       (notdone150, loop150) and signed-out are unchanged. The
       form always sends a hidden string agree=1/0. */
    const form202 = ctx.form || {};
    if (Object.keys(form202).some((k202) => k202.startsWith('agree['))
        || (form202.agree !== undefined && typeof form202.agree !== 'string'))
      return ctx.redirect('/ai?error=badconsent202');
    /* loop150: the form sends explicit 1/0; anything else silently
       recorded disagreement. Refuse and say so. */
    if (ctx.form.agree !== '1' && ctx.form.agree !== '0') return ctx.redirect('/ai?error=notdone150');
    ctx.db.prepare('UPDATE users SET train_consent = ? WHERE id = ?').run(ctx.form.agree === '1' ? 1 : 0, ctx.user.id);
    return ctx.redirect('/ai');
  }],
  ['POST', /^\/ai\/feedback$/, (ctx) => {
    // T-98: feedback is a database write — signed-in only, like every
    // other write surface. Form posts follow the /ai/consent pattern
    // (redirect to sign-in); JSON callers get a plain 401.
    if (!ctx.user) {
      if (String(ctx.form.format || '') === 'json') return ctx.json(401, { ok: false, error: 'login_required' });
      return ctx.redirect(loginGateUrl(ctx)) /* loopnight101: gate keeps destination */;
    }
    /* loop232: this face takes only rating/text (the /ai
       feedback form POSTs exactly those plus the injected
       _csrf) and format (the agent-chat message-report fetch
       POSTs format=json, rating=bad, text; no other client in
       the tree sends it more; loop180 guarded stated
       non-string/bracket rating/text/format, loop155 garbage
       rating, loop157 overlong, blank fbempty150), but any
       other stated field was swallowed and the feedback row
       was really filed behind flash=fb / {ok:true} -- JSON
       confirm:false/"0"/0/null/["yes"]/{}/true, a stated
       user_id= or bracket confirm[]=false / confirm[x]="0"
       beside a valid rating+text (or rating-only / text-only)
       and form confirm=0 / confirm[]=0 filed with the stated
       negation/garbage dropped, and a lone stated field with
       no rating/text read as empty. Refuse whole
       (badfeedback232 red line on /ai, or 400 JSON when
       format=json, nothing filed) after the login gate and
       before the loop180 check, so a signed-out request leaks
       nothing; rating[/text[/format[ bracket keys and stated
       non-string values stay badfeedback180, garbage rating
       stays notdone150/invalid_rating, overlong stays
       notdone150/invalid_text, a clean blank stays
       fbempty150/empty, and valid rating/text, text-only,
       rating-only and exact-2000 with a lone _csrf are
       unchanged. Non-object/malformed JSON bodies are folded
       to {} by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    const form232 = ctx.form || {};
    if (Object.keys(form232).some((k232) => k232 !== 'rating' && k232 !== 'text'
        && k232 !== 'format' && k232 !== '_csrf'
        && !k232.startsWith('rating[') && !k232.startsWith('text[')
        && !k232.startsWith('format['))) {
      if (form232.format === 'json') return ctx.json(400, { ok: false, error: 'badfeedback232' });
      return ctx.redirect('/ai?error=badfeedback232');
    }
    /* loop180: loop155 refused a stated garbage rating and
       loop157 a stated overlong text, but stated non-string text
       was still String()-coerced and filed behind the success
       flash (["hello"] -> "hello", 12345 -> "12345", {} ->
       "[object Object]", true -> "true"), stated null/false/0
       rating/text were swallowed as unrated/empty, bracket keys
       (text[]=x etc.) beside valid values were ignored with the
       stated part dropped, and a stated array format ["json"]
       was folded into the JSON response shape. Refuse whole
       (badfeedback180, nothing filed) before the rating/length
       checks; missing/'' rating, missing text, good/bad,
       text-only, exactly-2000, overlong, garbage string rating,
       empty and signed-out behaviour are unchanged. The form
       always sends strings. */
    const form180 = ctx.form || {};
    if (['text', 'rating', 'format'].some((fk180) =>
        Object.keys(form180).some((k180) => k180.startsWith(fk180 + '['))
        || (form180[fk180] !== undefined && typeof form180[fk180] !== 'string'))) {
      if (form180.format === 'json') return ctx.json(400, { ok: false, error: 'badfeedback180' });
      return ctx.redirect('/ai?error=badfeedback180');
    }
    /* loop155: rating radios render good/bad; a stated garbage value
       silently filed as unrated behind the success flash. Absent/''
       with text stays a text-only filing. */
    if (ctx.form.rating && !['good', 'bad'].includes(ctx.form.rating)) {
      if (String(ctx.form.format || '') === 'json') return ctx.json(400, { ok: false, error: 'invalid_rating' });
      return ctx.redirect('/ai?error=notdone150');
    }
    const rating = ['good', 'bad'].includes(ctx.form.rating) ? ctx.form.rating : '';
    /* loop157: the box now states maxlength=2000; a stated longer
       text was silently filed truncated. Refuse, file nothing. */
    if (String(ctx.form.text || '').trim().length > 2000) {
      if (String(ctx.form.format || '') === 'json') return ctx.json(400, { ok: false, error: 'invalid_text' });
      return ctx.redirect('/ai?error=notdone150');
    }
    let text = String(ctx.form.text || '').trim();
    if (/[\uD800-\uDBFF]$/.test(text)) text = text.slice(0, -1); /* loopnight114: cap split an emoji */
    /* loopnight114: a blank submit inserted an empty row and still
       flashed success. Nothing to file = say so, file nothing. */
    if (!rating && !text) {
      if (String(ctx.form.format || '') === 'json') return ctx.json(400, { ok: false, error: 'empty' });
      return ctx.redirect('/ai?error=fbempty150'); /* loop150: comment said "say so", code bounced silently */
    }
    ctx.db.prepare('INSERT INTO feedback (user_id, rating, text, context, model_version, region, created_at) VALUES (?,?,?,?,?,?,?)')
      .run(ctx.user?.id ?? null, rating, text, 'chat-ai', ctx.cfg.modelName, ctx.region, Date.now());
    ctx.clearDraftCookie(`feedback@u${ctx.user.id}`); /* loopnight102 */
    if (String(ctx.form.format || '') === 'json') return ctx.json(200, { ok: true });
    return ctx.redirect('/ai?flash=fb');
  }],
  ['POST', /^\/ai\/chat$/, async (ctx) => {
    // T-98: this endpoint spends the platform's model-API quota, so it
    // is signed-in only — the check sits before everything else,
    // including the not-configured answer, so a signed-out probe learns
    // nothing beyond "sign in first".
    if (!ctx.user) return ctx.json(401, { ok: false, error: 'login_required' });
    /* loop195: loop194 refused stated garbage on the drawer store
       order-create face, but the /ai beta chat face still coerced
       it -- message ["hello"]/[["hello"]]/["he","llo"], 12345,
       true, {} and [0] were String()-folded and really
       dispatched to the configured model endpoint behind
       ok:true+reply, bracket message[]=x beside a valid message
       was ignored while the dispatch went through, and stated
       null/false/0/[] (and message[] alone) fell into the
       generic 'empty' (or model_not_configured when unconfigured).
       Refuse whole (badaichat195, model endpoint never called)
       after the login gate; valid JSON/form string, absent/''/
       blank (empty), overlong string (4000 slice),
       model-unconfigured (503) and signed-out are unchanged.
       The /ai page always sends a JSON string message. */
    const form195 = ctx.form || {};
    if (Object.keys(form195).some((k195) => k195.startsWith('message['))
        || (form195.message !== undefined && typeof form195.message !== 'string'))
      return ctx.json(400, { ok: false, error: 'badaichat195', code: 'badaichat195',
        message: pick('chat', ctx.lang).errBadAiChat195 });
    /* loop294: loop195 refused a stated non-string
       message and bracket message keys, but any other
       stated field was still swallowed and the message
       really dispatched to the configured model endpoint
       (spending platform model quota) behind ok:true+
       reply -- the /ai page sends only {message} plus
       the _csrf transport field (header or body), yet
       JSON keep=false/"0"/0/null/["yes"]/{}/true, a
       stated cancel=/dry_run=true/preview=true/
       confirm=false/send=false/silent=/notify=/mode=off,
       a body userId naming another account, a stated
       model=/system=/temperature= the handler never
       reads, or a garbage key beside a valid message
       all dispatched anyway; bracket keys keep[]=false /
       keep[x]="0" / userId[x]=... / _csrf[x]=... beside
       a valid message and form keep=0 / keep[]=0 did
       the same; and a lone stated field (keep=false,
       model=... with no message) fell into the generic
       'empty' verdict with no stated answer. A stated
       "do not send / preview only" really spending model
       quota is this face's worst shape. Refuse whole
       (400 badaichatpage294 + errBadAiChatPage294, model
       endpoint never called) after the login gate and
       the loop195 guard and before the empty check and
       the dispatch, so a signed-out request keeps its
       401 and leaks nothing and a stated non-string
       message keeps badaichat195; a clean request (JSON
       or form, message plus _csrf only), absent/''/
       blank (empty), overlong string (4000 slice) and
       model-unconfigured (503) are unchanged. Wallet
       points-buy/subscribe stay registered for later
       rounds (hosted-stop, not really executing).
       Non-object/malformed JSON bodies are folded to {}
       by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    if (Object.keys(form195).some((k294) => k294 !== 'message'
        && k294 !== '_csrf'))
      return ctx.json(400, { ok: false, error: 'badaichatpage294',
        code: 'badaichatpage294',
        message: pick('chat', ctx.lang).errBadAiChatPage294 });
    const c = pick('chat', ctx.lang);
    const message = String(ctx.form.message || '').trim().slice(0, 4000);
    if (!message) return ctx.json(400, { ok: false, error: 'empty' });
    if (!ctx.cfg.modelApiUrl) {
      // Model service unconfigured: state plainly that beta access is in progress, never pretend it can chat
      return ctx.json(503, { ok: false, error: 'model_not_configured', message: c.notReady });
    }
    try {
      const res = await fetch(ctx.cfg.modelApiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // F-1 (BYOK honesty): the site-service route carries the same
        // platform system line as the Agent page — identity + the
        // plain-chat capability boundary — ahead of the user message.
        body: JSON.stringify({ model: ctx.cfg.modelName, messages: [{ role: 'system', content: c.platSys }, { role: 'user', content: message }] }),
        signal: AbortSignal.timeout(30000),
      });
      const data = await res.json().catch(() => null);
      const reply = data?.reply || data?.text || data?.choices?.[0]?.message?.content || '';
      if (!res.ok || !reply) return ctx.json(502, { ok: false, error: 'bad_response', message: c.notReady });
      return ctx.json(200, { ok: true, reply: String(reply) });
    } catch {
      return ctx.json(502, { ok: false, error: 'model_unreachable', message: c.notReady });
    }
  }],
];
