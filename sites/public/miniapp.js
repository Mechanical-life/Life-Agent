// Bot Work Mini App frontend (T-32): a five-page single-page app.
// Data discipline: all data takes real values through the bridge layer's /api and /tg/*; no local fake data; rendering always uses textContent
// (server strings never enter innerHTML, preventing injection); approval cards show only the plain-language summaries the bridge layer gives (items 51/53).
// All copy uses the server-injected miniapp dictionary (window.__BW.dict); this file hard-codes zero interface copy.
(function () {
  'use strict';
  var BW = window.__BW || {};
  var L = BW.dict || {};
  var tg = (window.Telegram && window.Telegram.WebApp) || null;
  if (tg) { try { tg.ready(); tg.expand(); } catch (e) { /* ignore outside the TG environment */ } }
  /* i18n50c: first open inside Telegram followed the cookie /
     Accept-Language, not the Telegram client language — a vi TG user
     got an English Mini App whose language row said English. When no
     language was ever chosen (no bw_lang cookie, no ?lang=), follow
     Telegram's language_code once via the same ?lang= switch the
     language row uses (the server plants the cookie). */
  try {
    var tgLang50 = tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.language_code;
    /* loop120: only a KNOWN chosen language blocks the follow — an
       empty/garbage bw_lang cookie or ?lang=xx used to block it
       forever while the server treated both as no choice. Resolver
       mirrors server normalizeLang (cmn/yue, zh subtag script/region). */
    var norm120 = function (v) {
      var parts120 = String(v || '').trim().toLowerCase().replace(/_/g, '-').split('-').filter(Boolean);
      if (!parts120.length) return '';
      var p120 = parts120[0];
      if (p120 === 'zh' || p120 === 'cmn' || p120 === 'yue') {
        if (parts120.indexOf('hans') >= 0) return 'zh';
        return (parts120.indexOf('hant') >= 0 || parts120.indexOf('tw') >= 0
          || parts120.indexOf('hk') >= 0 || parts120.indexOf('mo') >= 0) ? 'tw' : 'zh';
      }
      if (p120 === 'in') return 'id';
      return (BW.langs || []).some(function (x) { return x.code === p120; }) ? p120 : '';
    };
    var cookieVal120 = (document.cookie.match(/(?:^|; )bw_lang=([^;]*)/) || [])[1] || '';
    try { cookieVal120 = decodeURIComponent(cookieVal120); } catch (e120) { /* raw */ }
    var chosen120 = norm120(cookieVal120) || norm120(new URLSearchParams(location.search).get('lang'));
    if (tgLang50 && !chosen120 && !sessionStorage.getItem('bw-lang-tg50')) {
      var code50 = norm120(tgLang50);
      var known50 = (BW.langs || []).some(function (x) { return x.code === code50; });
      if (known50 && code50 !== BW.lang) {
        sessionStorage.setItem('bw-lang-tg50', '1');
        /* loop73: keep path + other query (files deep link ?p=) */
        var qs73 = new URLSearchParams(location.search); qs73.set('lang', code50);
        location.replace(location.pathname + '?' + qs73.toString() + location.hash);
        return;
      }
    }
  } catch (e) { /* language follow is best-effort */ }

  /* loopnight71: bare localStorage access throws SecurityError in
     storage-blocked embeddings (sandboxed iframe, cookies/storage
     off) — at state-init that killed the whole MiniApp before first
     paint, while every later read/write here was already guarded. */
  function lsGet0(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  /* loopnight85: only the composer card swallowed file drags — a
     file/link dropped anywhere else in the MiniApp navigated the
     WebView away from the task/draft (chat/DM/group mirror,
     loopnight11/53). The card's own handler still attaches:
     preventDefault here does not stop propagation. Editable
     targets keep the native link insert; file inputs keep
     drop-to-assign. */
  ['dragover', 'drop'].forEach(function (type) {
    document.addEventListener(type, function (ev) {
      var dt = ev.dataTransfer;
      if (!dt || !dt.types) return;
      var t = ev.target;
      if (t && t.closest && t.closest('input[type="file"]')) return;
      if (Array.prototype.indexOf.call(dt.types, 'Files') >= 0) { ev.preventDefault(); return; }
      if (Array.prototype.indexOf.call(dt.types, 'text/uri-list') >= 0
        && !(t && t.closest && t.closest('input,textarea,[contenteditable]'))) ev.preventDefault();
    });
  });
  /* loopnight82: the MiniApp defaulted to light forever — Telegram
     dark / system dark users got a light app until they found the
     manual toggle, and a garbage stored value left neither seg
     button on. Only a valid stored light/dark is an explicit
     choice; otherwise follow Telegram's colorScheme, then the
     system, live via themeChanged / mq change. An explicit tap
     always wins and is never overridden by a later TG flip. */
  var storedTheme82 = lsGet0('bw-theme');
  var themeExplicit82 = storedTheme82 === 'light' || storedTheme82 === 'dark';
  function followTheme82() {
    if (tg && (tg.colorScheme === 'dark' || tg.colorScheme === 'light')) return tg.colorScheme;
    try { return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; }
    catch (e) { return 'light'; }
  }
  var state = {
    tab: 'bot', user: null, prefs: null, botInfo: null,
    sessions: [], curSession: null, curState: null,
    stream: null, pollTimer: null, refreshTimer: null, countdownTimer: null, badgeTimer: null,
    highlightInterrupt: '', lastSeq: 0, streamFailures: 0, streamMode: '',
    runReceipts: {}, saveStream: lsGet0('bw-save-stream') !== '0',
    theme: themeExplicit82 ? storedTheme82 : followTheme82(),
    compact: lsGet0('bw-compact') === '1',
    wantComposer: false,
    wsBots: null, wsBot: '', wsFw: '', wsPath: '', wsHi: '',
    storeQ96: '', storeCat96: '', /* loopnight96: store browse state survives tab switches */
  };
  function applyTheme82(t, explicit) {
    state.theme = t;
    if (explicit) themeExplicit82 = true;
    document.documentElement.dataset.theme = t;
    var tc = document.getElementById('bw-tc');
    if (tc) tc.setAttribute('content', t === 'dark' ? '#141414' : '#F3F3F3');
    if (tg) {
      try { if (tg.setHeaderColor) tg.setHeaderColor(t === 'dark' ? '#141414' : '#F3F3F3'); } catch (e) {}
      try { if (tg.setBackgroundColor) tg.setBackgroundColor(t === 'dark' ? '#141414' : '#F3F3F3'); } catch (e) {}
    }
    document.querySelectorAll('[data-mini-theme]').forEach(function (b) {
      var on = b.getAttribute('data-mini-theme') === t;
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }
  applyTheme82(state.theme, false);
  if (tg && tg.onEvent) {
    try { tg.onEvent('themeChanged', function () { if (!themeExplicit82) applyTheme82(followTheme82(), false); }); } catch (e) {}
  }
  try {
    var sysMq82 = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    if (sysMq82) {
      var onSys82 = function () { if (!themeExplicit82) applyTheme82(followTheme82(), false); };
      if (sysMq82.addEventListener) sysMq82.addEventListener('change', onSys82);
      else if (sysMq82.addListener) sysMq82.addListener(onSys82);
    }
  } catch (e) {}
  try { state.runReceipts = JSON.parse(sessionStorage.getItem('bw-run-receipts') || '{}'); if (!state.runReceipts || typeof state.runReceipts !== 'object' || Array.isArray(state.runReceipts)) state.runReceipts = {}; } catch (e) { state.runReceipts = {}; } /* loopnight13 shape */

  /* loopnight57: slice() cuts UTF-16 units — an emoji straddling the
     cap left a lone high surrogate (rendered as a replacement glyph,
     persisted in titles, and encodeURIComponent throws on it).
     bwCut keeps the same cap, drops the split half; bwInitial takes
     the first code point whole. Filename stems already used
     Array.from; visible/persisted truncations had not caught up. */
  /* loop82: loopnight57 stopped at code points — a flag/ZWJ family/
     skin-tone/keycap straddling the cap still split (lone regional
     indicator, dangling ZWJ), a combining accent or Indic conjunct
     lost its second half, and bwInitial showed half a flag / a bare
     virama stem. Cut and initial now take whole grapheme clusters
     (Intl.Segmenter; manual RI/ZWJ/virama guard where unavailable).
     Cap semantics unchanged, except a first cluster wider than the
     cap is kept whole rather than returning empty. */
  var bwSeg82 = null;
  function bwSeg82Of() { if (!bwSeg82 && typeof Intl !== 'undefined' && Intl.Segmenter) { try { bwSeg82 = new Intl.Segmenter(undefined, { granularity: 'grapheme' }); } catch (e) { bwSeg82 = null; } } return bwSeg82; }
  function bwCut(s, n) {
    s = String(s == null ? '' : s); if (!(n > 0)) return ''; if (s.length <= n) return s;
    var seg = bwSeg82Of();
    if (seg) {
      var out = '', it = seg.segment(s.slice(0, n + 64))[Symbol.iterator](), step;
      while (!(step = it.next()).done) { var g = step.value.segment; if (out.length + g.length > n) break; out += g; }
      if (out) return out;
      var first = seg.segment(s)[Symbol.iterator]().next();
      return first.done ? '' : first.value.segment;
    }
    s = s.slice(0, n).replace(/[\uD800-\uDBFF]$/, '').replace(/\u200D$/, '');
    var ri = s.match(/(?:\uD83C[\uDDE6-\uDDFF])+$/);
    if (ri && (ri[0].length / 2) % 2 === 1) s = s.slice(0, -2);
    return s.replace(/[\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA]$/, '');
  }
  function bwInitial(s, fb) {
    s = String(s == null ? '' : s).trim(); if (!s) return fb || '?';
    var seg = bwSeg82Of();
    if (seg) {
      var g = seg.segment(s)[Symbol.iterator]().next().value.segment;
      var up = g.toUpperCase(); /* ß->SS / ﬁ->FI: disc keeps one cluster */
      return seg.segment(up)[Symbol.iterator]().next().value.segment;
    }
    var a = Array.from(s), out = a[0];
    if (/\uD83C[\uDDE6-\uDDFF]/.test(out) && a[1] && /\uD83C[\uDDE6-\uDDFF]/.test(a[1])) out += a[1];
    for (var i = Array.from(out).length; i < a.length && /[\u0300-\u036F\uFE0E\uFE0F\u{1F3FB}-\u{1F3FF}]/u.test(a[i]); i++) out += a[i];
    return out.toUpperCase();
  }
  // ---------- DOM helpers ----------
  function h(tag, cls, text) {
    var el = document.createElement(tag);
    if (tag === 'button') el.type = 'button'; /* loopnight86: implicit submit */
    if (cls) el.className = cls;
    if (text !== undefined && text !== null) el.textContent = String(text);
    return el;
  }
  /* loop75: one price shape for every store row (loop74 total
     mirror): VND grouped integers, other currencies grouped with
     2-4 decimals, per UI language — never a bare 100000. */
  /* loop77: counts/tokens/Stars group like the prices beside them
     (loop74/75/76 grouped money, left 1234567-token rows bare);
     NaN/negative counts read 0. */
  function cnt77(n) { var v = Number(n); return isFinite(v) && v > 0 ? Math.round(v).toLocaleString(document.documentElement.lang || undefined) : '0'; }
  function priceText75(price, currency) {
    if (price == null || typeof price === 'boolean' || (typeof price === 'string' && !price.trim())) return '—'; /* loop103: unknown price read 0.00 USDT */
    var cur = String(currency || 'USDT').toUpperCase();
    var v = Number(price);
    if (!isFinite(v) || v < 0) return '—'; /* loop76: NaN/negative read as free/negative price */
    var num = cur === 'VND'
      ? Math.round(v).toLocaleString(document.documentElement.lang || undefined)
      : v.toLocaleString(document.documentElement.lang || undefined,
          { minimumFractionDigits: 2, maximumFractionDigits: 4 });
    return num + ' ' + cur;
  }
  function main() { return document.getElementById('mainView'); }
  /* loopnight90: every MiniApp loading/empty/error was a bare
     muted line — no role/busy, and several error states (tasks,
     approvals, cards, catalog, usage) had no retry exit at all,
     unlike the files faces. One helper, same posture as
     BwUi.state: status/alert, aria-busy while loading, retry
     button double-tap guarded. */
  function stateLine(kind, text, retryFn) {
    var n = h('div', 'mut');
    n.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (kind === 'loading') n.setAttribute('aria-busy', 'true');
    n.appendChild(h('p', 'mut', text));
    if (retryFn) {
      var rb = actionBtn(L.retry || 'Retry', function () {
        if (rb.disabled) return; rb.disabled = true;
        Promise.resolve().then(retryFn).catch(function () {}).then(function () { rb.disabled = false; });
      });
      /* loop108: loading retry stays hidden until the 15s slow
         line (BwUi.state parity) — bare Loading paints below had
         no role/busy and no exit on a hung request at all. */
      if (kind === 'loading') {
        rb.hidden = true;
        setTimeout(function () { rb.hidden = false; }, 15000);
      }
      n.appendChild(rb);
    }
    return n;
  }
  function clearMain() { var m = main(); while (m.firstChild) m.removeChild(m.firstChild); return m; }
  /* loopnight76: every toast was its own fixed card at the same
     bottom:72px — a multi-file upload stacked them exactly on top
     of each other (only the last readable, the rest expiring
     unseen), identical repeats piled up, nothing announced to AT,
     and the card ate taps over the composer. One live toast +
     a short queue (ui.js toast posture in miniature): identical
     text refreshes instead of duplicating, distinct messages
     show in turn, pointer-events none, safe-area aware. */
  var toastQ76 = [], toastLive76 = null, toastTimer76 = 0, toastDeadline106 = 0;
  /* loop106: miniapp durations had drifted shortest of all (plain
     2.6s, err 4.2s auto-vanish, no close) vs the ui.js contract
     (plain 5s, err/action stay until close/action unless the
     caller set a timeout). Queue + bottom placement stay (own
     shell); lifecycle aligns, x dismisses and advances the queue. */
  function toastMs106(item) { return item.timeout || (!item.onAction && !item.err ? 5000 : 0); }
  function toastArm106(item, el76) {
    clearTimeout(toastTimer76);
    var ms106 = toastMs106(item);
    toastDeadline106 = ms106 ? Date.now() + ms106 : 0;
    if (ms106) toastTimer76 = setTimeout(function () { el76.remove(); toastNext76(); }, ms106);
  }
  /* loop157: failure toasts carry the working retry. The card stays
     pointer-events:none (never eats composer taps); only the action
     button takes taps, 48px tall. Dismiss first, then run the action
     so a fresh failure toast is not deduped into the removed card. */
  function toastAction157(t, item) {
    if (!item.actionLabel || !item.onAction || item._btn157) return;
    t.style.display = 'flex'; t.style.alignItems = 'center'; t.style.gap = '10px'; t.style.textAlign = 'start';
    var b = h('button', '', item.actionLabel);
    b.style.cssText = 'flex:none;margin-inline-start:auto;min-height:48px;padding:0 16px;border-radius:12px;border:1px solid var(--accent);background:transparent;color:inherit;font:inherit;font-weight:650;cursor:pointer;pointer-events:auto';
    b.addEventListener('click', function () {
      var fn = item.onAction;
      clearTimeout(toastTimer76); t.remove();
      if (toastLive76 && toastLive76.el === t) toastLive76 = null;
      if (fn) fn();
      if (!toastLive76) toastNext76();
    });
    item._btn157 = b;
    t.appendChild(b);
  }
  function toastNext76() { /* loop137s: toast z90 above pick60/manual80; loop147: err entries announce assertively + error border; was polite-neutral for failures too */
    var item = toastQ76.shift();
    if (item == null) { toastLive76 = null; return; }
    var t = h('div', 'card', item.text);
    t.setAttribute('role', item.err ? 'alert' : 'status'); t.setAttribute('aria-live', item.err ? 'assertive' : 'polite');
    t.style.cssText = 'position:fixed;left:16px;right:16px;bottom:calc(72px + env(safe-area-inset-bottom,0px));padding:10px 14px;z-index:90;text-align:center;border-color:' + (item.err ? 'var(--bad,#b3261e)' : 'var(--accent)') + ';border-inline-start:' + (item.err ? '4px' : '1px') + ' solid ' + (item.err ? 'var(--bad,#b3261e)' : 'var(--accent)') + ';pointer-events:none;max-width:560px;margin:0 auto';
    document.body.appendChild(t);
    toastAction157(t, item);
    var x106 = h('button', '', '✕');
    x106.setAttribute('aria-label', L.cancelB || 'Cancel');
    x106.style.cssText = 'flex:none;margin-inline-start:6px;min-width:48px;min-height:48px;padding:0 8px;border:0;background:transparent;color:inherit;opacity:.7;font:inherit;cursor:pointer;pointer-events:auto';
    x106.addEventListener('click', function () {
      clearTimeout(toastTimer76); toastDeadline106 = 0; t.remove();
      if (toastLive76 && toastLive76.el === t) toastLive76 = null;
      if (!toastLive76) toastNext76();
    });
    t.appendChild(x106);
    toastLive76 = { el: t, text: item.text, err: item.err, item: item };
    toastArm106(item, t);
  }
  function toast(text, opts) {
    if (!text) return;
    var err = !!(opts && opts.err);
    if (toastLive76 && toastLive76.text === text && !!toastLive76.err === err) {
      /* loop157: a repeat failure refreshes the action too — the old
         dedupe kept the first (possibly action-less) toast and
         swallowed the retry. */
      var liveItem = toastLive76.item;
      if (opts && opts.onAction) {
        liveItem.actionLabel = opts.actionLabel; liveItem.onAction = opts.onAction; liveItem.timeout = opts.timeout;
        if (liveItem._btn157) liveItem._btn157.textContent = opts.actionLabel || '';
        else toastAction157(toastLive76.el, liveItem);
      }
      toastArm106(liveItem, toastLive76.el); /* loop106 */
      return;
    }
    var queued = null;
    toastQ76.forEach(function (q) { if (q.text === text && q.err === err) queued = q; });
    if (queued) {
      if (opts && opts.onAction) { queued.actionLabel = opts.actionLabel; queued.onAction = opts.onAction; queued.timeout = opts.timeout; }
      return;
    }
    if (toastQ76.length >= 3) toastQ76.shift(); // burst cap: oldest queued notice retires
    toastQ76.push({ text: text, err: err, actionLabel: opts && opts.actionLabel, onAction: opts && opts.onAction, timeout: opts && opts.timeout });
    if (!toastLive76) toastNext76();
  }
  window.addEventListener('pageshow', function (ev) { /* loop106 */
    if (!ev.persisted || !toastDeadline106 || !toastLive76) return;
    var left106 = toastDeadline106 - Date.now();
    var el106 = toastLive76.el;
    if (left106 <= 0) { clearTimeout(toastTimer76); toastDeadline106 = 0; el106.remove(); toastLive76 = null; toastNext76(); }
    else { clearTimeout(toastTimer76); toastTimer76 = setTimeout(function () { el106.remove(); toastNext76(); }, left106); }
  });
  /* loop157: one retry shape for every mutation failure below. */
  function errRetry157(msg, fn) { toast(msg, { err: true, timeout: 8000, actionLabel: L.retry || 'Retry', onAction: fn }); }
  /* loop83: this shell loads no sheet.js, so the nav drawer, picker
     and manual-copy sheet had no Back handling — hardware/browser
     Back left the page with them open, unlike the web shell's
     back-stack. One sentinel entry while any is open; popstate
     closes the top one through its own Escape path (capture order:
     manual-copy, then picker, then nav); UI closes consume it. */
  var backArmed83 = false, backSuppress83 = false, backVia83 = false;
  function backAny83() {
    var d = document.getElementById('navDrawer');
    return !!((d && d.classList.contains('open'))
      || (typeof pickOv !== 'undefined' && pickOv && !pickOv.hidden)
      || document.querySelector('.mw-manualcopy-ov'));
  }
  function backSync83() {
    if (backVia83) return;
    if (backAny83()) {
      if (!backArmed83 && !backSuppress83) {
        try { window.history.pushState({ bwBack83: 1 }, '', window.location.href); backArmed83 = true; }
        catch (e) { /* sandboxed frame: Back stays native */ }
      }
    } else if (backArmed83) {
      backArmed83 = false; backSuppress83 = true;
      try { window.history.back(); } catch (e) { backSuppress83 = false; }
      setTimeout(function () { backSuppress83 = false; }, 600);
    }
  }
  window.addEventListener('popstate', function () {
    if (backSuppress83) { backSuppress83 = false; backArmed83 = false; backSync83(); return; }
    if (!backArmed83) return;
    backArmed83 = false; backVia83 = true;
    try { document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); } catch (e) {}
    backVia83 = false;
    setTimeout(backSync83, 350); /* picker hide timer is 240ms */
  });
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    backSuppress83 = false; backSync83();
  });
  try {
    if (window.history.state && window.history.state.bwBack83 && !backAny83())
      window.history.replaceState(null, '', window.location.href);
  } catch (e) { /* state unreadable: leave history alone */ }
  /* loop147: copy failure ended at "long-press to copy manually" —
     a dead end where long-press copy is blocked (146 fixed the web
     shell; miniapp loads neither ui.js nor agent-chat). Manual-copy
     sheet in miniature: readonly field pre-selected, Select all,
     real retry, cancel. */
  function openManualCopy147(text) {
    var old = document.querySelector('.mw-manualcopy-ov');
    if (old) { if (old._bwClose166) old._bwClose166(); else old.remove(); } /* loop166: release inert/trap of the sheet being replaced */
    var ov = h('div', 'mw-manualcopy-ov');
    ov.style.cssText = 'position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center';
    var card = h('div', 'card');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', L.manualCopyB || 'Copy manually'); /* loop166: dialog was unlabelled */
    /* loop166: aria-modal with no Escape/Tab trap/inert/focus return
       (picker below already mirrors all four). One close funnel. */
    var opener166 = document.activeElement, inerted166 = [], closed166 = false;
    function close166() {
      if (closed166) return; closed166 = true;
      document.removeEventListener('keydown', onKey166, true);
      inerted166.forEach(function (n) { n.removeAttribute('inert'); });
      inerted166 = [];
      ov.remove();
      if (opener166 && opener166 !== document.body && opener166.isConnected && opener166.focus)
        opener166.focus({ preventScroll: true });
      backSync83(); /* loop83 */
    }
    ov._bwClose166 = close166;
    function onKey166(ev) {
      if (ev.isComposing) return;
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close166(); return; }
      if (ev.key !== 'Tab') return;
      var its = card.querySelectorAll('textarea,button:not([disabled])');
      if (!its.length) { ev.preventDefault(); return; }
      var cur2 = document.activeElement;
      if (ev.shiftKey && (cur2 === its[0] || !card.contains(cur2))) { ev.preventDefault(); its[its.length - 1].focus(); }
      else if (!ev.shiftKey && (cur2 === its[its.length - 1] || !card.contains(cur2))) { ev.preventDefault(); its[0].focus(); }
    }
    card.style.cssText = 'width:100%;max-width:560px;margin:0 12px calc(12px + env(safe-area-inset-bottom,0px));padding:16px;box-sizing:border-box';
    card.appendChild(h('div', '', L.manualCopyB || 'Copy manually'));
    card.appendChild(h('div', 'mut tiny', L.manualCopyHint || 'Tap Select all, then copy from the system menu — or retry.'));
    var ta = document.createElement('textarea');
    ta.readOnly = true; ta.value = String(text == null ? '' : text);
    ta.setAttribute('aria-label', L.manualCopyB || 'Copy manually');
    ta.style.cssText = 'display:block;width:100%;box-sizing:border-box;min-height:96px;max-height:36vh;margin:10px 0;padding:10px;border-radius:12px;font:inherit;resize:vertical';
    card.appendChild(ta);
    function act147(label, fn) {
      var b = h('button', 'btn', label); b.type = 'button';
      b.style.cssText = 'display:block;width:100%;margin:8px 0;min-height:48px';
      b.addEventListener('click', fn); card.appendChild(b); return b;
    }
    act147(L.selectAllB || 'Select all', function () {
      ta.focus({ preventScroll: true }); ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    });
    act147(L.retry || 'Retry', function () {
      copyText(ta.value, function (ok) {
        if (ok) { close166(); toast(L.filesShareCopied || 'Copied'); }
        else toast(L.copyFailed || 'Copy failed', { err: true });
      });
    });
    act147(L.cancelB || 'Cancel', function () { close166(); });
    ov.appendChild(card);
    ov.addEventListener('pointerdown', function (e) { if (e.target === ov) close166(); });
    document.body.appendChild(ov);
    document.addEventListener('keydown', onKey166, true); /* loop166 */
    Array.prototype.forEach.call(document.body.children, function (n) { /* loop166: inert background, picker mirror */
      if (n === ov || n.contains(ov) || n.hasAttribute('inert')) return;
      n.setAttribute('inert', ''); inerted166.push(n);
    });
    try { ta.focus({ preventScroll: true }); ta.select(); ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    backSync83(); /* loop83 */
  }
  /* Custom bottom-sheet picker (2026-12-13): the Mini App shell loads
     neither ui.js nor sheet.js, so this is the same component pattern
     as BwUi.pickField (mk-dd trigger + modal sheet) in miniature, on
     this shell's own tokens. Never a native <select>. The returned
     button keeps the select API: .value read/write, input+change
     dispatched on pick. */
  var pickCssDone = false, pickOv = null, pickCur = null;
  function pickField(options, value, title) {
    if (!pickCssDone) {
      pickCssDone = true;
      var st = h('style');
      st.textContent = [
        '.mw-pick{display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;box-sizing:border-box;min-height:48px;background:var(--card);border:1px solid var(--line);border-radius:12px;color:var(--ink);font:inherit;font-size:16px;padding:11px 13px;cursor:pointer;text-align:start;margin:6px 0}',
        '.mw-pick:active{transform:scale(.99)}',
        '.mw-pick .mw-pick-lb{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
        '.mw-pick-ov{position:fixed;inset:0;z-index:60;background:rgba(12,9,6,.44);display:flex;align-items:flex-end;justify-content:center;opacity:0;transition:opacity .24s ease-out}',
        '.mw-pick-ov[hidden]{display:none}',
        '.mw-pick-ov.show{opacity:1}',
        '.mw-pick-card{width:100%;max-width:560px;max-height:82vh;max-height:82dvh;overflow-y:auto;overscroll-behavior:contain;background:var(--card);color:var(--ink);border:1px solid var(--line);border-bottom:0;border-radius:26px 26px 0 0;padding:8px 14px calc(14px + env(safe-area-inset-bottom,0px));transform:translateY(48px);transition:transform .3s cubic-bezier(.32,.72,.24,1)}',
        '.mw-pick-ov.show .mw-pick-card{transform:none}',
        '.mw-pick-grab{display:flex;justify-content:center;padding:8px 0 10px}',
        '.mw-pick-grab span{width:42px;height:5px;border-radius:99px;background:var(--mut);opacity:.55}',
        '.mw-pick-t{font-size:16px;font-weight:650;padding:2px 10px 8px}',
        '.mw-pick-it{display:flex;align-items:center;gap:10px;width:100%;box-sizing:border-box;min-height:52px;font:inherit;font-size:15.5px;color:var(--ink);background:transparent;border:0;border-radius:14px;padding:10px 12px;cursor:pointer;text-align:start}',
        '.mw-pick-it:active{background:var(--soft);transform:scale(.99)}',
        '.mw-pick-it .mw-pick-tx{flex:1;min-width:0;overflow-wrap:anywhere}',
        '.mw-pick-it .mw-pick-ck{flex:none;visibility:hidden}',
        '.mw-pick-it[aria-selected="true"]{font-weight:650}',
        '.mw-pick-it[aria-selected="true"] .mw-pick-ck{visibility:visible}',
        '@media (prefers-reduced-motion:reduce){.mw-pick-ov,.mw-pick-card{transition:none}}',
      ].join('');
      document.head.appendChild(st);
    }
    var opts = options.map(function (o) { return { value: String(o.value), label: String(o.label) }; });
    var cur = value != null ? String(value) : (opts[0] ? opts[0].value : '');
    var btn = h('button', 'mw-pick'); btn.type = 'button';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    if (title) btn.setAttribute('aria-label', title);
    var lb = h('span', 'mw-pick-lb');
    btn.appendChild(lb);
    btn.insertAdjacentHTML('beforeend', '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;opacity:.55"><path d="M6 9l6 6 6-6"/></svg>');
    function paint() {
      var hit = opts.filter(function (o) { return o.value === cur; })[0];
      lb.textContent = hit ? hit.label : cur;
    }
    paint();
    Object.defineProperty(btn, 'value', {
      get: function () { return cur; },
      set: function (v) { cur = String(v); paint(); },
    });
    function close() {
      if (!pickOv || pickOv.hidden) return;
      pickOv.classList.remove('show');
      var ov = pickOv;
      /* loopnight56: (a) the shared overlay's click/keydown handlers
         close through the FIRST picker's closure, so focus jumped
         back to the first field instead of the one that opened it —
         return focus to pickCur (the ui.js pickClose pattern).
         (b) the 240ms hide timer was unguarded: reopening another
         picker inside the window got hidden by the stale timer
         while aria-expanded stayed true. Generation-guard it. */
      var gen = (ov._pickGen = (ov._pickGen || 0) + 1);
      setTimeout(function () { if (ov._pickGen === gen && !pickCur) ov.hidden = true; }, 240);
      var back = pickCur || btn;
      if (pickCur) pickCur.setAttribute('aria-expanded', 'false');
      pickCur = null;
      if (pickOv._inerted) { /* loopnight67: un-inert before focus return */
        pickOv._inerted.forEach(function (n) { n.removeAttribute('inert'); });
        pickOv._inerted = null;
      }
      if (back && back.focus) back.focus({ preventScroll: true });
      backSync83(); /* loop83 */
    }
    function open() {
      if (!pickOv) {
        pickOv = h('div', 'mw-pick-ov'); pickOv.hidden = true;
        pickOv.innerHTML = '<div class="mw-pick-card" role="dialog" aria-modal="true">'
          + '<div class="mw-pick-grab" aria-hidden="true"><span></span></div>'
          + '<div class="mw-pick-t" hidden></div><div role="listbox"></div></div>';
        pickOv.addEventListener('click', function (ev) { if (ev.target === pickOv) close(); });
        document.addEventListener('keydown', function (ev) {
          if (!pickOv || pickOv.hidden) return;
          if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) { ev.preventDefault(); ev.stopPropagation(); close(); return; } /* loop170 */
          /* loopnight67: aria-modal picker never trapped Tab — Tab
             walked into the page under the scrim (ui.js pickField
             gets this from sheet.js; MiniApp has no sheet family). */
          if (ev.key === 'Tab') {
            var its = pickOv.querySelectorAll('.mw-pick-it');
            if (!its.length) { ev.preventDefault(); return; }
            var cur2 = document.activeElement;
            if (ev.shiftKey && (cur2 === its[0] || !pickOv.contains(cur2))) { ev.preventDefault(); its[its.length - 1].focus(); }
            else if (!ev.shiftKey && (cur2 === its[its.length - 1] || !pickOv.contains(cur2))) { ev.preventDefault(); its[0].focus(); }
            return;
          }
          if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp' && ev.key !== 'Home' && ev.key !== 'End') return;
          var items = pickOv.querySelectorAll('.mw-pick-it');
          if (!items.length) return;
          ev.preventDefault();
          var idx = Array.prototype.indexOf.call(items, document.activeElement);
          var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
            : ev.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1) : Math.max(0, idx - 1);
          items[next].focus();
        }, true);
        document.body.appendChild(pickOv);
      }
      var tEl = pickOv.querySelector('.mw-pick-t');
      tEl.hidden = !title; tEl.textContent = title || '';
      pickOv.querySelector('.mw-pick-card').setAttribute('aria-label', title || lb.textContent || '');
      var list = pickOv.querySelector('[role="listbox"]');
      list.setAttribute('aria-label', title || lb.textContent || '');
      list.textContent = '';
      opts.forEach(function (o) {
        var it = h('button', 'mw-pick-it'); it.type = 'button';
        it.setAttribute('role', 'option');
        it.setAttribute('aria-selected', o.value === cur ? 'true' : 'false');
        it.appendChild(h('span', 'mw-pick-tx', o.label));
        it.insertAdjacentHTML('beforeend', '<svg class="mw-pick-ck" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg>');
        it.addEventListener('click', function () {
          var changed = o.value !== cur;
          cur = o.value; paint(); close();
          if (changed) {
            btn.dispatchEvent(new Event('input', { bubbles: true }));
            btn.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        list.appendChild(it);
      });
      pickCur = btn;
      btn.setAttribute('aria-expanded', 'true');
      pickOv.hidden = false;
      /* loopnight67: background inert while the modal picker is up
         (pre-existing inert nodes, e.g. the closed nav drawer, are
         not ours to release). */
      if (!pickOv._inerted) {
        pickOv._inerted = [];
        Array.prototype.forEach.call(document.body.children, function (n) {
          if (n === pickOv || n.contains(pickOv) || n.hasAttribute('inert')) return;
          n.setAttribute('inert', ''); pickOv._inerted.push(n);
        });
      }
      requestAnimationFrame(function () { pickOv.classList.add('show'); });
      var sel = list.querySelector('[aria-selected="true"]') || list.firstChild;
      if (sel) { try { sel.focus({ preventScroll: true }); } catch (e) { sel.focus(); } }
      backSync83(); /* loop83 */
    }
    btn.addEventListener('click', open);
    btn.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); open(); }
    });
    return btn;
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    /* loopnight36: clientMsgId is the send dedup key — a predictable
       Math.random id can collide with/replay another send. Prefer
       getRandomValues (present where randomUUID is not, e.g. older
       WebViews) and only then fall back. */
    var bytes = null;
    if (window.crypto && crypto.getRandomValues) { bytes = new Uint8Array(32); crypto.getRandomValues(bytes); }
    var i = 0;
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = bytes ? bytes[i++] & 15 : (Math.random() * 16) | 0;
      return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
  }
  function bwTs102(v) { /* loop102: date-only = local day, numeric-string/seconds epoch = epoch, space shape = local (bw-time rules; fmt copies had drifted) */
    if (typeof v === 'string') {
      var s102 = v.trim();
      var dm102 = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s102);
      if (dm102) {
        var dd102 = new Date(+dm102[1], +dm102[2] - 1, +dm102[3]);
        return (dd102.getFullYear() === +dm102[1] && dd102.getMonth() === +dm102[2] - 1 && dd102.getDate() === +dm102[3]) ? dd102 : new Date(NaN);
      }
      if (/^-?\d+(\.\d+)?$/.test(s102)) v = Number(s102);
      else return new Date(s102.replace(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})/, '$1T$2'));
    }
    if (typeof v === 'number' && Math.abs(v) >= 1e9 && Math.abs(v) < 2e10) v = v * 1000;
    return new Date(v);
  }
  function fmtTime(ts) { /* loop80: was default toLocaleString (seconds) */
    var d = bwTs102(ts);
    if (!ts || isNaN(d.getTime())) return '';
    var o80 = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) o80.year = 'numeric';
    return d.toLocaleString(document.documentElement.lang || undefined, o80);
  }
  /* loopnight12: store search folds accents like chat search. */
  function foldSearch(s) {
    /* loopnight37: NFKD (fullwidth/ligature queries match), Hebrew/
       Arabic vowel marks fold like Latin accents, ı/ŋ/ħ/ŧ/ƒ/ə split. */
    return String(s || '').toLowerCase()
      .normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g, '')
      .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
      .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th')
      .replace(/ı/g, 'i').replace(/ŋ/g, 'n').replace(/ħ/g, 'h').replace(/ŧ/g, 't')
      .replace(/ƒ/g, 'f').replace(/ə/g, 'e');
  }
  /* loopnight37: multi-word search is token-AND (competitor norm) —
     "gpt 4o mini" / "botname keyword" matched nothing unless the
     words sat adjacent in that order in one field. q is pre-folded. */
  function searchHit(hay, q) {
    if (!q) return true;
    var h = foldSearch(hay), toks = q.split(/\s+/);
    for (var i = 0; i < toks.length; i++) if (toks[i] && h.indexOf(toks[i]) < 0) return false;
    return true;
  }
  function fmtDur(ms) {
    ms = isFinite(Number(ms)) && Number(ms) > 0 ? Math.floor(Number(ms)) : 0; /* loopnight12/39: |0 overflow; Infinity was 'Infinityd' */
    var s = Math.floor(ms / 1000);
    /* loop99: one-unit truncation understated every wait (90s read
       1m, 36h read 1d) while phase1a/agent kept two units. Same
       s / m s / h m / d h shape everywhere now. */
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    if (s < 86400) return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
    return Math.floor(s / 86400) + 'd ' + Math.floor((s % 86400) / 3600) + 'h';
  }
  function statusText(st) {
    return { idle: L.stIdle, running: L.stRunning, waiting: L.stWaiting, finished: L.stFinished }[st] || st || '';
  }
  // Title defense (2026-11-22): the bridge sanitizes session summaries
  // server-side, but a stored/foreign summary must still never render
  // raw — the framework's English "Task completed" sentinel localizes
  // here, and anything carrying a raw-error fingerprint (a real
  // upstream domain, "failover", an HTTP status dump, a "Run failed:"
  // prefix) is replaced by the localized failure-class copy. The
  // classifier mirrors src/run-failure.js.
  function failClassOf(s) {
    // loop139: re-mirrored to src/run-failure.js text rules in server
    // order — this copy had drifted again after loopnight39 (no
    // login_required, so a site-session 401 title blamed the key;
    // 429/rate-limit read quota, parking a transient failure; no
    // badreq/config classes, so invalid_parameter/model_not_found
    // read unknown). Text-only face: status-digit rules use the same
    // \bNNN\b forms the server applies to text.
    var t = String(s || '').slice(0, 8192).toLowerCase();
    if (t.indexOf('model_locked') >= 0) return 'failLocked';
    if (t.indexOf('byok_required') >= 0 || t.indexOf('no usable api') >= 0) return 'failNoKey';
    if (/context[_ -]?(length|window)|maximum context|too many tokens|prompt is too long|input is too long|context_length_exceeded/.test(t)) return 'failContext';
    if (/tool[^a-z]{0,24}(unavailable|not available|disabled|not found)|unknown tool|tool_not_found/.test(t)) return 'failTool';
    if (t.indexOf('csrf') >= 0) return 'failStale';
    if (t.indexOf('login_required') >= 0 || t.indexOf('sign_in_required') >= 0) return 'failStale';
    if (/unconfigured|no model engine|no engine\b|engine (?:is )?not configured|engine[-\s]unavailable|missing credentials?|credentials? (?:are )?missing|no credentials?\b|credential vault|no readable key|key missing|missing api[-\s]?key|未配置/.test(t)) return 'failConfig';
    if (/insufficient_quota|insufficient balance|insufficient_balance|no_credits|exceeded your current quota|insufficient funds|billing/.test(t)) return 'failQuota';
    if (/\b401\b/.test(t) || t.indexOf('invalid api key') >= 0 || t.indexOf('invalid_api_key') >= 0
      || t.indexOf('authentication_error') >= 0 || t.indexOf('api key not valid') >= 0) return 'failAuth';
    if (/model_not_found|model not found|no such model/.test(t)) return 'failConfig';
    if (/invalid[_ -]?(parameter|request)|unsupported[_ -]?(parameter|value)|reasoning_content|tool_choice|invalid_request_error|unprocessable/.test(t)) return 'failBadReq';
    if (/\b503\b|\b529\b/.test(t) || t.indexOf('no capacity') >= 0 || t.indexOf('overloaded') >= 0
      || t.indexOf('failover') >= 0 || t.indexOf('service unavailable') >= 0 || t.indexOf('temporarily unavailable') >= 0) return 'failBusy';
    if (t.indexOf('unauthorized') >= 0 || t.indexOf('authentication') >= 0) return 'failAuth';
    if (t.indexOf('hosted_busy') >= 0) return 'failBusy';
    if ((/rate[_ -]?limit/.test(t) || t.indexOf('too many requests') >= 0)
        && t.indexOf('quota') < 0 && t.indexOf('insufficient') < 0 && t.indexOf('no_credits') < 0) return 'failBusy';
    if (t.indexOf('quota') >= 0 || t.indexOf('insufficient') >= 0 || t.indexOf('no_credits') >= 0) return 'failQuota';
    if (/\b429\b/.test(t)) return 'failBusy';
    if (/\b403\b/.test(t)) return 'failAuth';
    if (t.indexOf('timeout') >= 0 || t.indexOf('timed out') >= 0 || t.indexOf('aborterror') >= 0 || t.indexOf('etimedout') >= 0 || /\b408\b/.test(t) || /\b504\b/.test(t)) return 'failTimeout';
    if (/\b502\b/.test(t) || t.indexOf('econnrefused') >= 0 || t.indexOf('fetch failed') >= 0 || t.indexOf('network') >= 0 || t.indexOf('enotfound') >= 0 || t.indexOf('socket') >= 0 || t.indexOf('unreachable') >= 0 || t.indexOf('offline') >= 0) return 'failDown';
    return 'failUnknown';
  }
  function looksRawError(s) {
    // Mirrors src/run-failure.js (dual-review round, 2026-11-22):
    // strong technical tokens sanitize strictly; a bare domain needs a
    // failure context (HTTP code / failover / gateway / upstream).
    var t = String(s || '').slice(0, 8192); /* loop139: server cap mirror */
    if (/(^|\s)run failed\s*(\([^)]*\))?\s*:/i.test(t) /* loop139: loop61 parenthetical form, was leaking raw titles */ || /failover/i.test(t) || /gateway\s*:/i.test(t) || /\bhttp\s+\d{3}\b/i.test(t)) return true; /* loopnight39 mirror anchor */
    if (/\b(?:ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|AbortError|TCPConnectWrap|getaddrinfo)\b/i.test(t) || /\bsocket hang up\b/i.test(t) || /\bfetch failed\b/i.test(t)) return true;
    if (/\b\d{1,3}(?:\.\d{1,3}){3}:\d{1,5}\b/.test(t)) return true;
    if (/\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|ai|dev|app|cn|xyz|co):\d{1,5}\b/i.test(t)) return true;
    if (/\berror\s+\d{3}\b/i.test(t) || /\breturned\s+error\b/i.test(t)) return true;
    return /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|ai|dev|app|cn|xyz|co)\b/i.test(t)
      && (/\bhttp\s*\d{3}\b/i.test(t) || /\bstatus(?:\s+code)?\s*\d{3}\b/i.test(t) || /\b[45]\d{2}\b/.test(t) || /failover|gateway|upstream|上游/i.test(t)); /* loopnight39 mirror */
  }
  function safeSummary(s) {
    var t = String(s || '').trim();
    if (!t) return '';
    if (t === 'Task completed') return L.taskCompleted || t;
    if (looksRawError(t)) return L[failClassOf(t)] || L.failUnknown || '';
    return t;
  }

  // ---------- API ----------
  // CSRF (T-73): the token is injected by the shell page at boot (bound to the session/visitor binding of that moment); after the session changes hands
  // (tg/auth, binding complete) the server includes a fresh token in its response; on receipt, swap it in.
  var CSRF = BW.csrf || '';
  /* loopnight45: this api() was the one mirror without the weak-net
     deadline every other surface got in loopnight8/9 — a hung
     connection left boot spinning forever and the send button
     disabled with no failure state to retry from. */
  function tSignal(ms) {
    if (typeof AbortController === 'undefined') return undefined;
    var c = new AbortController();
    setTimeout(function () { try { c.abort(); } catch (e) {} }, ms);
    return c.signal;
  }
  /* loopnight103: upload progress/cancel (ui.js BwUpload mirror;
     the MiniApp shell loads no ui.js). 100% = bytes reached the
     site; the label stays until the server answers. User cancel
     rejects {cancelled:true} for a silent settle. */
  function upSend(url, body, headers, opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var settled = false, cancelled = false;
      var timer = setTimeout(function () {
        if (settled) return; cancelled = 'timeout';
        try { xhr.abort(); } catch (e) {}
      }, 300000);
      /* loopcont8 stall watchdog (ui.js BwUpload mirror): 90s with no
         byte advance mid-upload aborts as timeout instead of spinning
         to the 300s total deadline on a frozen uplink. */
      var stallTimer8 = null, lastLoaded8 = -1;
      function armStall8() {
        if (stallTimer8) clearTimeout(stallTimer8);
        stallTimer8 = setTimeout(function () {
          if (settled) return; cancelled = 'timeout';
          try { xhr.abort(); } catch (e) {}
        }, 90000);
      }
      function done(fn, v) { if (settled) return; settled = true; clearTimeout(timer); if (stallTimer8) clearTimeout(stallTimer8); fn(v); }
      if (opts.registerAbort) opts.registerAbort(function () {
        if (settled) return; cancelled = true;
        try { xhr.abort(); } catch (e) {}
      });
      xhr.open('POST', url, true);
      xhr.withCredentials = true;
      Object.keys(headers || {}).forEach(function (k) { try { xhr.setRequestHeader(k, headers[k]); } catch (e) {} });
      if (xhr.upload) xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && e.total > 0) {
          if (e.loaded > lastLoaded8) { lastLoaded8 = e.loaded; if (e.loaded < e.total) armStall8(); else if (stallTimer8) { clearTimeout(stallTimer8); stallTimer8 = null; } }
          if (opts.onProgress) { try { opts.onProgress(Math.min(100, Math.round(e.loaded / e.total * 100))); } catch (err) {} }
        }
      };
      xhr.onload = function () {
        var j = null;
        try { j = JSON.parse(xhr.responseText); } catch (e) {}
        done(resolve, { status: xhr.status, json: j });
      };
      xhr.onerror = function () { done(reject, new Error('network')); };
      xhr.onabort = function () {
        var e = new Error(cancelled === 'timeout' ? 'timeout' : 'aborted');
        e.name = 'AbortError'; e.cancelled = cancelled === true; e.timedOut = cancelled === 'timeout';
        done(reject, e);
      };
      xhr.send(body);
    });
  }
  function api(path, opts) {
    opts = opts || {};
    /* loopcont35: GET joins the loopcont34 retry discipline (network /
       502-504 / ok-but-empty, 2 retries). Writes never auto-retry:
       checkout/pay/resume are not idempotent here, and callers branch
       on {status,json} — an empty write body stays json:null, which
       every write caller already treats as failure (unbind 204 is
       the one explicit whitelist). */
    var isGet35 = (opts.method || 'GET') === 'GET';
    var headers = opts.body ? { 'Content-Type': 'application/json' } : {};
    if (!isGet35 && CSRF) headers['X-CSRF-Token'] = CSRF;
    return fetch(path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
      signal: tSignal(isGet35 ? 30000 : 60000),
    }).then(function (res) {
      return res.text().then(function (txt) {
        var json = null;
        try { json = JSON.parse(txt); } catch (e) { /* non-JSON responses are handled by status */ }
        if (json && json.csrf) CSRF = json.csrf;
        if (isGet35 && (opts._try35 || 0) < 2
            && (res.status === 502 || res.status === 503 || res.status === 504 || (res.ok && json == null)))
          return new Promise(function (r35) { setTimeout(r35, 400 * ((opts._try35 || 0) + 1) * ((opts._try35 || 0) + 1)); })
            .then(function () { return api(path, Object.assign({}, opts, { _try35: (opts._try35 || 0) + 1 })); });
        return { status: res.status, json: json };
      });
    }).catch(function (e) {
      if (isGet35 && (opts._try35 || 0) < 2 && !(e && e.name === 'AbortError'))
        return new Promise(function (r35) { setTimeout(r35, 400 * ((opts._try35 || 0) + 1) * ((opts._try35 || 0) + 1)); })
          .then(function () { return api(path, Object.assign({}, opts, { _try35: (opts._try35 || 0) + 1 })); });
      throw e;
    });
  }
  function saveReceipts() { try { sessionStorage.setItem('bw-run-receipts', JSON.stringify(state.runReceipts)); } catch (e) { /* ignore */ } }

  // ---------- Startup ----------
  function boot() {
    var initData = tg && tg.initData ? tg.initData : '';
    if (initData) {
      api('/tg/auth', { method: 'POST', body: { initData: initData } }).then(function (r) {
        if (r.status === 200 && r.json && r.json.bound) return enter(r.json.startParam || '');
        if (r.status === 503) return showFatal(L.botOff);
        return showBind();
      }).catch(function () { showBind(); });
    } else {
      api('/tg/status').catch(function () { return { json: null }; /* liveturn1 audit: no catch = blank dead shell */ }).then(function (r) {
        if (r.json && r.json.user) return enter('');
        showLoginGuide(r.json && r.json.botConfigured === false);
      }).catch(function () { showLoginGuide(false); });
    }
  }

  function showFatal(text) {
    var b = document.getElementById('boot');
    b.hidden = false;
    b.textContent = text;
  }
  function showLoginGuide(botOff) {
    var b = document.getElementById('boot');
    b.hidden = false;
    b.textContent = '';
    b.appendChild(h('p', '', L.signInFirst));
    b.appendChild(h('p', 'small', botOff ? L.botOff : L.signInNote));
    var a = h('a', 'btn primary', L.goSignIn);
    /* loopnight85: no auth link meant href='#' — the sign-in tap
       only stamped '#' and stayed on the guide. No link, no lie. */
    if (BW.links && BW.links.auth) a.href = BW.links.auth;
    else a.setAttribute('aria-disabled', 'true');
    b.appendChild(a);
  }
  function showBind() {
    document.getElementById('boot').hidden = true;
    document.getElementById('app').hidden = true;
    document.getElementById('bindView').hidden = false;
    var av = document.getElementById('bindAvatar');
    av.textContent = 'B'; av.style.background = '#6C5CE7';
    var hv = document.getElementById('bindHaveNote');
    if (hv) hv.textContent = L.bindHaveAcct;
    var nv = document.getElementById('bindNoNote');
    if (nv) nv.textContent = L.bindNoAcct;
    wireBindForms();
  }
  function formObj(form) {
    var o = {};
    new FormData(form).forEach(function (v, k) { o[k] = v; });
    return o;
  }
  function showErr(id, text) { var e = document.getElementById(id); if (e) { e.hidden = !text; e.textContent = text || ''; } }
  // Human-challenge refresh (T-45): tokens are one-time and any submission (pass or fail) consumes the old challenge; after a failure, fetch a fresh challenge and refill this form.
  function refreshHuman(form) {
    if (!form || !form.querySelector('input[name="human_token"]')) return Promise.resolve(); /* loop117: callers now await the fresh challenge */
    return fetch('/api/human/challenge', { credentials: 'same-origin', signal: tSignal(15000) }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.token) return;
      var t = form.querySelector('input[name="human_token"]'); if (t) t.value = j.token;
      var q = form.querySelector('.human-q');
      if (q) { q.textContent = j.a + ' ' + j.op + ' ' + j.b + ' = ?'; q.dataset.a = j.a; q.dataset.op = j.op; q.dataset.b = j.b; }
      var a = form.querySelector('input[name="human_answer"]'); if (a) a.value = '';
    }).catch(function () { /* if the refresh fails, keep things as-is; the next submission will honestly return a human-check error */ });
  }
  function wireBindForms() {
    /* loop167: bind forms had no double-submit guard (connectors
       forms took dataset.busy in loopnight48). One funnel: busy
       flag + submit buttons locked + aria-busy, released on settle
       so a failed attempt can retry and resend stays possible. */
    function guard167(form) {
      if (form.dataset.busy) return null;
      form.dataset.busy = '1';
      form.setAttribute('aria-busy', 'true');
      var locked = [];
      form.querySelectorAll('button[type="submit"], input[type="submit"], button:not([type])').forEach(function (b) {
        if (!b.disabled) { b.disabled = true; locked.push(b); }
      });
      return function () {
        delete form.dataset.busy;
        form.removeAttribute('aria-busy');
        locked.forEach(function (b) { b.disabled = false; });
      };
    }
    var loginForm = document.getElementById('bindLoginForm');
    if (!loginForm || loginForm.dataset.wired) return;
    loginForm.dataset.wired = '1';
    /* loop117: error lines stayed up while the field was fixed. */
    [['bindLoginForm', 'bindLoginErr'], ['bindRegForm', 'bindRegErr'], ['bindVerifyForm', 'bindVerifyErr']].forEach(function (pair117) {
      var f117 = document.getElementById(pair117[0]);
      if (f117) f117.addEventListener('input', function () { showErr(pair117[1], ''); });
    });
    loginForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var release167 = guard167(loginForm); if (!release167) return;
      showErr('bindLoginErr', '');
      api('/tg/bind/login', { method: 'POST', body: formObj(loginForm) }).then(function (r) {
        if (r.status === 200 && r.json && r.json.bound) { toast(L.bindLinkedToast); return enter(''); }
        showErr('bindLoginErr', (r.json && r.json.message) || L.bindErrGeneric);
        return refreshHuman(loginForm); /* loop117: unlock only with a fresh challenge */
      }).catch(function () { showErr('bindLoginErr', L.bindErrGeneric); return refreshHuman(loginForm); })
        .finally(release167);
    });
    var regForm = document.getElementById('bindRegForm');
    regForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      /* loop117: a short password burned the one-time human
         challenge before the server said so. Check first. */
      var pw117 = regForm.querySelector('input[name="password"]');
      if (pw117 && pw117.value.length < 10) { showErr('bindRegErr', L.bindErrPw); pw117.focus(); return; }
      var release167 = guard167(regForm); if (!release167) return;
      showErr('bindRegErr', '');
      api('/tg/bind/code', { method: 'POST', body: formObj(regForm) }).then(function (r) {
        if (r.status === 200 && r.json && r.json.ok) {
          var vf = document.getElementById('bindVerifyForm');
          vf.hidden = false;
          if (r.json.devCode) {
            var input = vf.querySelector('input[name="code"]');
            if (input) input.value = r.json.devCode;
            var d = document.getElementById('bindRegDev');
            d.hidden = false; d.textContent = L.bindCodePh + ': ' + r.json.devCode;
          }
          return;
        }
        showErr('bindRegErr', (r.json && r.json.message) || L.bindErrGeneric);
        return refreshHuman(regForm); /* loop117 */
      }).catch(function () { showErr('bindRegErr', L.bindErrGeneric); return refreshHuman(regForm); })
        .finally(release167);
    });
    var verifyForm = document.getElementById('bindVerifyForm');
    var codeWrap = null;
    (function enhanceBindCode() {
      var input = verifyForm.querySelector('input[name="code"]');
      if (!input || input.dataset.mwCode) return;
      input.dataset.mwCode = '1';
      codeWrap = document.createElement('div'); codeWrap.className = 'mw-codewrap';
      var cells = document.createElement('div'); cells.className = 'mw-cells';
      var cellEls = [];
      for (var i = 0; i < 6; i++) { var c = document.createElement('span'); c.className = 'mw-cell'; cells.appendChild(c); cellEls.push(c); }
      input.parentNode.insertBefore(codeWrap, input);
      codeWrap.appendChild(cells); codeWrap.appendChild(input);
      input.classList.add('mw-code-real');
      var prev = '';
      function paint() {
        var v = String(input.value || '').replace(/\D/g, '').slice(0, 6);
        if (v !== input.value) input.value = v;
        cellEls.forEach(function (c, i2) {
          var ch = v[i2] || '';
          if (ch && prev[i2] !== ch) { c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop'); }
          c.textContent = ch;
          c.classList.toggle('cur', i2 === Math.min(v.length, 5));
        });
        prev = v;
      }
      input.addEventListener('input', paint);
      /* loopnight22: this 400ms paint ran for the whole page life,
         long after binding finished and the form hid. It only
         exists to catch programmatic devCode assignment while the
         bind view is on screen; stop when it leaves. */
      var paintTimer = setInterval(function () {
        var bv = document.getElementById('bindView');
        if (!bv || bv.hidden || document.hidden) {
          if (bv && bv.hidden) { clearInterval(paintTimer); paintTimer = null; }
          return;
        }
        paint();
      }, 400);
      paint();
    })();
    verifyForm.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var code117 = verifyForm.querySelector('input[name="code"]');
      if (code117 && code117.value.replace(/\D/g, '').length !== 6) { /* loop117: short code server-failed */
        if (codeWrap) { codeWrap.classList.remove('err'); void codeWrap.offsetWidth; codeWrap.classList.add('err'); }
        showErr('bindVerifyErr', L.bindErrCode); code117.focus(); return;
      }
      var release167 = guard167(verifyForm); if (!release167) return;
      showErr('bindVerifyErr', '');
      api('/tg/bind/verify', { method: 'POST', body: formObj(verifyForm) }).then(function (r) {
        if (r.status === 200 && r.json && r.json.bound) { toast(L.bindLinkedToast); return enter(''); }
        if (codeWrap) { codeWrap.classList.remove('err'); void codeWrap.offsetWidth; codeWrap.classList.add('err'); }
        showErr('bindVerifyErr', (r.json && r.json.message) || L.bindErrCode);
      }).catch(function () { showErr('bindVerifyErr', L.bindErrCode); })
        .finally(release167);
    });
  }

  function enter(startParam) {
    document.getElementById('boot').hidden = true;
    document.getElementById('bindView').hidden = true;
    document.getElementById('app').hidden = false;
    api('/tg/status').then(function (r) {
      if (r.json) {
        state.user = r.json.user; state.prefs = r.json.prefs; state.botInfo = r.json.bot;
        var av = document.getElementById('headAvatar');
        if (r.json.bot && r.json.bot.avatar) {
          var AVATAR_HEX = { violet: '#6C5CE7', teal: '#00B8A9', amber: '#E8A33D', blue: '#3D7BE8', pink: '#E85D9E', red: '#D93B2B', gray: '#8A8378', lime: '#7FB069' };
          av.textContent = bwInitial(r.json.bot.name, 'B');
          av.style.background = AVATAR_HEX[r.json.bot.avatar.value] || '#6C5CE7';
          var dav = document.getElementById('drawerAvatar');
          if (dav) { dav.textContent = av.textContent; dav.style.background = av.style.background; }
        }
        var sub = r.json.user ? (r.json.user.name || r.json.user.email || '') : '';
        document.getElementById('headSub').textContent = sub;
        var dsub = document.getElementById('drawerSub');
        if (dsub) dsub.textContent = sub;
      }
      wireNav();
      refreshHealth();
      refreshBadge();
      if (state.badgeTimer) clearInterval(state.badgeTimer);
      state.badgeTimer = setInterval(function () { if (!document.hidden) refreshBadge(); }, 60000); /* loopnight45: hidden-tab polls stacked hung requests */
      // startParam deep links (design section 2): pending_<id> -> highlight on the approvals page; session_<id> -> task detail
      if (startParam.indexOf('pending_') === 0) {
        state.highlightInterrupt = startParam.slice('pending_'.length);
        switchTab('approvals');
      } else if (startParam.indexOf('session_') === 0) {
        switchTab('tasks');
        openSession(startParam.slice('session_'.length));
      } else if (startParam === 'files') {
        // Undelivered-files deep link (no resolvable bot on the run):
        // land on the files page; the button URL's ?p=<path> highlights
        // the record in the pending section.
        try { state.wsHi = new URLSearchParams(window.location.search).get('p') || ''; } catch (e) { /* best-effort */ }
        switchTab('files');
      } else if (startParam.indexOf('wsf_') === 0) {
        // Workspace deep link (bot delivery notes): wsf_<fwBotId> selects
        // the bot whose workspace the files landed in; the button URL's
        // plain ?p=<path> query (startapp itself only allows [A-Za-z0-9_-])
        // positions the view on that file's folder and highlights it.
        state.wsFw = startParam.slice('wsf_'.length);
        try {
          var deepPath = new URLSearchParams(window.location.search).get('p') || '';
          if (deepPath) {
            state.wsHi = deepPath;
            var slash = deepPath.lastIndexOf('/');
            state.wsPath = slash > 0 ? deepPath.slice(0, slash) : '';
          }
        } catch (e) { /* deep-link extras are best-effort */ }
        switchTab('files');
      } else {
        /* loop73: language switch reloads with #<tab> so the user
           lands back on the page they picked the language from
           (mine), not the default bot tab. */
        var hashTab73 = String(location.hash || '').replace(/^#/, '');
        switchTab(['bot', 'tasks', 'approvals', 'cards', 'files', 'store', 'mine'].indexOf(hashTab73) >= 0 ? hashTab73 : 'bot');
      }
    }).catch(function () {
      /* loopcont3: a network failure on /tg/status left the app
         shell visible with unwired nav and no tab rendered — a
         dead blank page. Wire nav and offer a working retry. */
      wireNav();
      refreshHealth();
      var m = clearMain();
      m.appendChild(stateLine('error', L.healthOff, function () { enter(startParam); }));
    });
  }

  /* loopnight73: wakeMini fires on visibility+online+pageshow
     together and the 15s session poll runs against a 30s GET
     deadline — seq guards stopped stale paints, but requests
     still stacked on weak links (bw-group mirror). One flight
     per face; mid-flight callers coalesce into one trailing
     rerun so a just-decided approval still clears its badge. */
  var healthBusy = false, badgeBusy = false, badgeAgain = false;
  function refreshHealth() {
    if (healthBusy) return;
    healthBusy = true;
    api('/api/health').then(function (r) {
      var el = document.getElementById('healthLine');
      var on = r.status === 200;
      el.textContent = '';
      el.appendChild(h('span', 'dot ' + (on ? 'on' : 'off')));
      el.appendChild(document.createTextNode(on ? L.healthOk : L.healthOff));
      el.title = on ? '' : L.healthOff;
    }).catch(function () { /* keep the last display */ })
      .then(function () { healthBusy = false; });
  }
  function refreshBadge() {
    if (badgeBusy) { badgeAgain = true; return; }
    badgeBusy = true;
    api('/api/interrupts?status=pending').then(function (r) {
      /* loopnight79: a 5xx read as 0 pending hid the badge — a
         failure is not a zero; keep the last display like the
         network catch below (approvals page already checks). */
      if (r.status !== 200) return;
      var n = r.json && Array.isArray(r.json.interrupts) ? r.json.interrupts.length : 0;
      // The pending count lives on the always-visible menu button (the
      // discoverability guard of the drawer settlement) and mirrors
      // onto the drawer's approvals row.
      /* loopnight95: uncapped bare number, same as the web badge
         before this round — cap at 99+, label the buttons. */
      ['apprBadge', 'apprBadgeDrawer'].forEach(function (id) {
        var b = document.getElementById(id);
        if (!b) return;
        b.hidden = n === 0;
        b.textContent = n > 99 ? '99+' : String(n);
        b.setAttribute('aria-hidden', 'true');
        var row95 = b.parentNode;
        if (row95 && row95.tagName === 'BUTTON') {
          var base95 = id === 'apprBadge' ? (L.navMenu || 'Menu') : (L.tabApprovals || 'Approvals');
          row95.setAttribute('aria-label', base95 + (n > 0 && L.statusPending
            ? ' · ' + String(L.statusPending).replace('{n}', String(n)) : ''));
        }
      });
    }).catch(function () { /* ignore */ })
      .then(function () {
        badgeBusy = false;
        if (badgeAgain) { badgeAgain = false; refreshBadge(); }
      });
  }

  // ---------- Nav drawer (2026-11-15 定版: single-track drawer, no
  // bottom tab bar — the header menu button opens it, picking a
  // destination closes it; scrim / Esc / close button also close) ----
  function openNav() {
    var d = document.getElementById('navDrawer');
    var s = document.getElementById('navScrim');
    if (!d || !s) return;
    s.hidden = false;
    requestAnimationFrame(function () { s.classList.add('show'); d.classList.add('open'); backSync83(); }); /* loop83: arm after open lands */
    d.setAttribute('aria-hidden', 'false');
    /* loopnight59: the drawer is only translated offscreen, so its
       buttons stayed in the tab order while invisible (and inside
       aria-hidden). inert removes them until it opens. */
    d.removeAttribute('inert');
    var nb = document.getElementById('navBtn'); if (nb) nb.setAttribute('aria-expanded', 'true');
    /* loopnight67: opening never moved focus into the drawer, so
       keyboard/AT users stayed on the page behind the scrim. */
    var nc = document.getElementById('navClose');
    if (nc) nc.focus({ preventScroll: true });
    backSync83(); /* loop83 */
  }
  function closeNav() {
    var d = document.getElementById('navDrawer');
    var s = document.getElementById('navScrim');
    if (!d || !s) return;
    s.classList.remove('show');
    d.classList.remove('open');
    /* loopnight67: inert+aria-hidden landed while focus was still
       inside the drawer (focus lost, AT-hidden focused node).
       Return focus to the menu button first. */
    if (d.contains(document.activeElement)) {
      var nb0 = document.getElementById('navBtn');
      if (nb0) nb0.focus({ preventScroll: true });
    }
    d.setAttribute('aria-hidden', 'true');
    d.setAttribute('inert', ''); /* loopnight59 */
    var nb2 = document.getElementById('navBtn'); if (nb2) nb2.setAttribute('aria-expanded', 'false');
    /* loopnight56: reopening inside the 300ms window lost its scrim
       to the stale hide timer (drawer open, no dim, tap-through). */
    setTimeout(function () { if (!d.classList.contains('open')) s.hidden = true; }, 300);
    backSync83(); /* loop83 */
  }
  function wireNav() {
    var btn = document.getElementById('navBtn');
    if (!btn || btn.dataset.wired) return;
    btn.dataset.wired = '1';
    btn.addEventListener('click', openNav);
    document.getElementById('navClose').addEventListener('click', closeNav);
    document.getElementById('navScrim').addEventListener('click', closeNav);
    document.addEventListener('keydown', function (ev) {
      var d = document.getElementById('navDrawer');
      if (!d || !d.classList.contains('open')) return;
      /* loopnight67: Escape closed the drawer even under the modal
         picker (its capture handler stops propagation, but focus
         outside the picker missed it); Tab cycles in the drawer. */
      var pick = document.querySelector('.mw-pick-ov:not([hidden])');
      if (pick) return;
      if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) { closeNav(); return; } /* loop170 */
      if (ev.key !== 'Tab') return;
      var f = Array.prototype.filter.call(
        d.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'), /* loop101: form stops were not cycle ends */
        function (n) { return !n.disabled && n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && (!n.closest || !n.closest('[inert],[aria-hidden="true"]')); } /* loop101: offsetParent dropped fixed stops, kept invisible/inert ones */);
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (ev.shiftKey && (cur === first || !d.contains(cur))) { ev.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!ev.shiftKey && (cur === last || !d.contains(cur))) { ev.preventDefault(); first.focus({ preventScroll: true }); }
    });
    document.getElementById('navDrawer').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-tab]');
      if (b) { switchTab(b.dataset.tab); closeNav(); }
    });
  }
  var tabGen = 0; /* loopnight80: same-tab re-entry let the older load land last */
  function switchTab(tab) {
    tabGen++;
    stopStream(); stopPolling(); stopCountdown();
    state.tab = tab; state.curSession = null; state.curState = null;
    document.querySelectorAll('#navDrawer button[data-tab]').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === tab);
      if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); /* loopnight59 */
    });
    if (tab === 'bot') renderBot();
    else if (tab === 'tasks') renderTasks();
    else if (tab === 'approvals') renderApprovals();
    else if (tab === 'cards') renderCards();
    else if (tab === 'files') renderFiles();
    else if (tab === 'store') renderStore();
    else if (tab === 'mine') renderMine();
    syncJump105(); /* loopnight105: pill never rides to another tab */
  }

  // ---------- Shared small components ----------
  function statCard(value, label) {
    var c = h('div', 'card');
    c.appendChild(h('b', '', value));
    c.appendChild(h('span', 'mut small', label));
    return c;
  }
  function openWebBtn(url) {
    var a = h('a', 'btn', L.openWeb);
    var u = url || (BW.links && BW.links.chat) || '';
    /* loopnight85: no URL meant href='#' target=_blank — a tap
       opened a fresh copy of this page in a new tab and called it
       "open on web". No destination, no link. */
    if (u) { a.href = u; a.target = '_blank'; a.rel = 'noopener'; }
    else a.setAttribute('aria-disabled', 'true');
    return a;
  }
  function actionBtn(text, fn, cls) {
    var b = h('button', 'btn ' + (cls || ''), text);
    b.type = 'button';
    b.addEventListener('click', fn);
    return b;
  }
  // Usage summary (the local framework's measure): sum state.run.usage across the most recent sessions
  function aggregateUsage(sessions, limit) {
    var sample = (sessions || []).slice(0, limit || 8);
    var agg = { calls: 0, inT: 0, outT: 0, cost: 0 };
    if (!sample.length) return Promise.resolve(agg);
    var done = 0;
    return new Promise(function (resolve) {
      sample.forEach(function (s) {
        api('/api/sessions/' + encodeURIComponent(s.id) + '/state').then(function (sr) {
          if (sr.status !== 200) throw new Error('state ' + sr.status); /* loopnight79: HTTP failure undercounted usage as zero */
          var u = sr.json && sr.json.state && sr.json.state.run && sr.json.state.run.usage;
          if (u) {
            agg.calls += Number(u.modelCalls) || 0; /* loop77: string fields concatenated, then cost.toFixed crashed the summary */
            agg.inT += Number(u.inputTokens) || 0;
            agg.outT += Number(u.outputTokens) || 0;
            agg.cost += Number(u.costUsd) || 0;
          }
        }).catch(function () { agg.failed = (agg.failed || 0) + 1; /* one session failing must not drag down the summary */ }).then(function () {
          done++;
          /* loopnight79: every leg failing resolved an all-zero
             summary — callers painted 0 usage for an outage. */
          if (done === sample.length) { if (agg.failed === sample.length) resolve(null); else resolve(agg); }
        });
      });
    });
  }

  // ---------- Files page (workspace linkage surface) ----------
  // Read-only browser over the tenant workspace of the user's own bots
  // (bridge: /api/workspace/*, ticketed server-side). This is where files
  // land that a bot run produced but Telegram could not take (oversize
  // videos, extra documents) — the bot's delivery note deep-links here.
  function fmtSize(n) {
    if (n == null || n === '') return ''; /* loop100 */
    n = Number(n);
    if (!isFinite(n) || n < 0) return ''; /* loop100: unknown size claimed '0 B' */
    if (n < 1024) return Math.floor(n) + ' B'; /* loopnight39: boundary promotion */
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1023.95 && i < 3) { v /= 1024; i++; }
    /* loop100: one decimal at every tier (GB/TB kept 2: '1.00 GB'
       here vs '1.0 GB' in chat). */
    return v.toLocaleString(document.documentElement.lang || undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ' + u[i];
  }
  // Timed direct-download link (72h, no sign-in needed): minted per
  // file by the bridge after an ownership check. This is the fallback
  // when the in-app download itself fails: copy the link, open it in
  // an external browser, or revoke it before expiry (2026-12-13).
  // Reissue mints a new link; old ones coexist until expiry/revoke.
  function copyText(text, done) {
    if (!String(text == null ? '' : text)) { done(false); return; } /* loopnight109 */
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.readOnly = true; ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      var prevFocus = document.activeElement;
      document.body.appendChild(ta); ta.focus({ preventScroll: true }); ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
      var okCopy = false;
      try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
      ta.remove();
      try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {}
      done(okCopy);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, fallback);
    } else fallback();
  }
  function shareControl(kind, bot, path) {
    var box = h('div', '');
    var note = h('div', 'mut tiny', '');
    var btn = actionBtn(L.filesShareLink, function () {
      btn.disabled = true;
      note.textContent = '';
      api('/api/workspace/share-link', { method: 'POST', body: { kind: kind, bot: bot || '', path: path } }).then(function (r) {
        if (r.status === 200 && r.json && r.json.url) {
          box.textContent = '';
          box.appendChild(h('div', 'mut tiny', L.filesShareReady));
          var a = h('a', 'tiny', r.json.url);
          a.href = r.json.url; a.target = '_blank'; a.rel = 'noopener';
          a.style.wordBreak = 'break-all';
          box.appendChild(a);
          if (r.json.expiresAt) {
            box.appendChild(h('div', 'mut tiny',
              String(L.filesShareExpires || '').replace('{time}', fmtTime(r.json.expiresAt))));
          }
          var row = h('div', 'btnrow');
          row.appendChild(actionBtn(L.filesShareCopy, function () {
            copyText(r.json.url, function (ok) { if (ok) toast(L.filesShareCopied); else { toast(L.copyFailed || 'Copy failed', { err: true }); openManualCopy147(r.json.url); } }); /* loop147 */
          }));
          var open = h('a', 'btn', L.filesShareOpen);
          open.href = r.json.url; open.target = '_blank'; open.rel = 'noopener';
          row.appendChild(open);
          if (r.json.jti) {
            var revokeBtn157 = actionBtn(L.filesShareRevoke, function () {
              if (revokeBtn157.disabled) return; revokeBtn157.disabled = true; /* loop157 */
              api('/api/workspace/share-link/revoke', { method: 'POST', body: { jti: r.json.jti } }).then(function (rr) {
                if (rr.status === 200) { box.textContent = ''; box.appendChild(h('div', 'mut tiny', L.filesShareRevoked)); }
                else { revokeBtn157.disabled = false; errRetry157(L.filesShareFail, function () { revokeBtn157.click(); }); }
              }).catch(function () { revokeBtn157.disabled = false; errRetry157(L.filesShareFail, function () { revokeBtn157.click(); }); });
            });
            row.appendChild(revokeBtn157);
          }
          box.appendChild(row);
        } else {
          note.textContent = L.filesShareFail;
          btn.disabled = false;
        }
      }).catch(function () {
        note.textContent = L.filesShareFail;
        btn.disabled = false;
      });
    });
    box.appendChild(btn);
    box.appendChild(note);
    return box;
  }
  function renderDeliveries(card) {
    card.appendChild(h('h2', '', L.filesPendingTitle));
    var body = h('div'); body.appendChild(stateLine('loading', L.loading, function () { renderFiles(); })); /* loop108 */
    card.appendChild(body);
    api('/api/workspace/deliveries').then(function (r) {
      if (state.tab !== 'files') return;
      body.textContent = '';
      if (r.status !== 200 || !r.json) {
        body.appendChild(h('p', 'mut', L.filesLoadFail));
        body.appendChild(actionBtn(L.retry, function () { renderFiles(); }));
        return;
      }
      var files = r.json.files || [];
      if (!files.length) { body.appendChild(stateLine('empty', L.filesPendingEmpty)); return; }
      files.forEach(function (f) {
        var row = h('div', 'row');
        if (state.wsHi && f.path === state.wsHi) row.style.background = 'var(--soft)';
        var grow = h('div', 'grow');
        grow.appendChild(h('div', 'ellipsis', f.name || f.path));
        grow.appendChild(h('div', 'mut tiny', [fmtSize(f.size), f.at ? fmtTime(f.at) : ''].filter(Boolean).join(' · '))); /* loop100: unknown size left a dangling separator */
        grow.appendChild(shareControl('dl', '', f.path));
        row.appendChild(grow);
        var a = h('a', 'btn', L.filesDownload);
        a.href = '/api/workspace/deliveries/download?path=' + encodeURIComponent(f.path);
        a.setAttribute('download', f.name || '');
        row.appendChild(a);
        body.appendChild(row);
      });
    }).catch(function () {
      if (state.tab !== 'files') return;
      body.textContent = '';
      body.appendChild(stateLine('error', L.filesLoadFail, function () { renderFiles(); })); /* loopnight90 */
    });
  }
  function renderFiles() {
    var m = clearMain();
    var pending = h('div', 'card');
    renderDeliveries(pending);
    m.appendChild(pending);
    var card = h('div', 'card');
    card.appendChild(h('h2', '', L.filesTitle));
    var body = h('div'); body.appendChild(stateLine('loading', L.loading, function () { renderFiles(); })); /* loop108 */
    card.appendChild(body);
    m.appendChild(card);
    var loadBots = state.wsBots
      ? Promise.resolve(state.wsBots)
      : api('/api/workspace/bots').then(function (r) {
        /* loopnight79: a failed bots load cached [] forever
           (truthy, never refetched) and painted "no workspace"
           for an outage. Failure stays uncached + retryable. */
        if (r.status !== 200 || !r.json || !Array.isArray(r.json.bots)) return null;
        state.wsBots = r.json.bots;
        return state.wsBots;
      }).catch(function () { return null; });
    loadBots.then(function (bots) {
      if (state.tab !== 'files') return;
      body.textContent = '';
      if (!bots) {
        body.appendChild(h('p', 'mut', L.filesLoadFail));
        body.appendChild(actionBtn(L.retry, function () { renderFiles(); }));
        return;
      }
      if (!bots.length) { body.appendChild(h('p', 'mut', L.filesNoBots)); return; }
      if (!state.wsBot) {
        var byFw = state.wsFw ? bots.filter(function (b) { return b.fwBotId === state.wsFw; })[0] : null;
        state.wsBot = (byFw || bots[0]).localBotId;
      }
      if (bots.length > 1) {
        var chips = h('div', 'btnrow');
        bots.forEach(function (b) {
          chips.appendChild(actionBtn(b.name, function () {
            state.wsBot = b.localBotId; state.wsPath = ''; state.wsHi = ''; renderFiles();
          }, b.localBotId === state.wsBot ? 'primary' : ''));
        });
        body.appendChild(chips);
      }
      var storeBar = h('div', '');
      body.appendChild(storeBar);
      renderStoreBar(storeBar);
      var listBox = h('div', '');
      body.appendChild(listBox);
      loadWsDir(listBox);
    });
  }
  // Persistent store (2026-11-23): the files page's durable channel — its
  // own 50 MB per-file cap (never the composer's 10 MB staged cap), bytes
  // land in the bot workspace's inbox/ and stay until deleted.
  var WS_PERSIST_MAX = 50 * 1024 * 1024;
  function renderStoreBar(box) {
    box.textContent = '';
    var bot = state.wsBot;
    var usageLine = h('p', 'mut tiny', '');
    box.appendChild(usageLine);
    var row = h('div', 'btnrow');
    var input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.hidden = true;
    var upBtn = actionBtn(L.filesUpload, function () {
      if (storeUpBusy) { if (storeUpAbort) { var a = storeUpAbort; storeUpAbort = null; a(); } return; } /* loopnight103 */
      input.click();
    }, 'primary');
    input.addEventListener('change', function () {
      var files = Array.prototype.slice.call(input.files || []);
      input.value = '';
      if (files.length) uploadStoreFiles(files, upBtn);
    });
    row.appendChild(upBtn);
    row.appendChild(input);
    box.appendChild(row);
    api('/api/workspace/usage?bot=' + encodeURIComponent(bot)).then(function (r) {
      if (state.tab !== 'files' || state.wsBot !== bot || !r.json) return;
      if (r.json.userStoredBytes != null && r.json.userQuotaBytes) {
        usageLine.textContent = String(L.filesStoredUsage || '')
          .replace('{used}', fmtSize(r.json.userStoredBytes) || '—') /* loop100: unknown is not 0 */
          .replace('{limit}', fmtSize(r.json.userQuotaBytes) || '—');
      }
    }).catch(function () { /* the usage line is informational; the list below is the surface */ });
  }
  var storeUpAbort = null, storeUpBusy = false; /* loopnight103 */
  function uploadStoreFiles(files, btn, bot157) {
    if (storeUpBusy) return;
    storeUpBusy = true;
    var bot = bot157 || state.wsBot; /* loop157: a retry after switching bots must not upload into the new bot */
    var queue = files.slice();
    var next = function () {
      var f = queue.shift();
      /* loop157: upload failure retry re-queues just this file; if
         another upload is running, re-offer instead of dropping. */
      var retryUp157 = function () {
        var msg157 = String(L.attFailed || '').replace('{name}', function () { return f.name; });
        if (storeUpBusy) { errRetry157(msg157, retryUp157); return; }
        uploadStoreFiles([f], btn, bot);
      };
      /* loopnight48: finishing an upload yanked the user back to
         Files even after they had moved to another tab/bot. */
      if (!f) { storeUpBusy = false; storeUpAbort = null; btn.disabled = false; btn.textContent = L.filesUpload; if (state.tab === 'files' && state.wsBot === bot) renderFiles(); return; }
      /* loopcont11: a 0-byte pick uploaded and stored as a real
         empty file (web composer refuses it at pick time). */
      if (!f.size) {
        toast(String(L.attFailed || 'Upload failed: {name}').replace('{name}', function () { return f.name; }), { err: true });
        return next();
      }
      if (f.size > WS_PERSIST_MAX) {
        toast(String(L.filesTooBig50 || '').replace('{name}', function () { return f.name; }));
        return next();
      }
      /* loopnight103: percent on the button; the button stays
         tappable as cancel (renderStoreBar wires it), a cancel
         stops the whole queue silently. */
      btn.disabled = false;
      btn.textContent = L.attUploading + ' ' + f.name;
      upSend('/api/workspace/upload?bot=' + encodeURIComponent(bot), f,
        { 'X-CSRF-Token': CSRF, 'x-file-name': encodeURIComponent(f.name), 'Content-Type': f.type || 'application/octet-stream' },
        { onProgress: function (pct) { if (btn.isConnected) btn.textContent = L.attUploading + ' ' + f.name + ' \u00b7 ' + (pct / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 }); }, /* loop81 percent shape */
          registerAbort: function (fn) { storeUpAbort = fn; } }
      ).then(function (res) {
        return Promise.resolve(res.json).then(function (j) {
          storeUpAbort = null;
          if (res.status === 201 && j) {
            if (state.wsBot === bot) { state.wsHi = j.path || ''; state.wsPath = 'inbox'; }
            if (j.name && j.name !== f.name) toast(String(L.filesRenamed || '').replace('{name}', function () { return j.name; }));
          } else if (res.status === 429 && j && j.error === 'workspace-file-count') {
            toast(L.filesCountFull);
          } else if (res.status === 429) {
            toast(L.filesQuotaFull);
          } else if (res.status === 413) {
            toast(String(L.filesTooBig50 || '').replace('{name}', function () { return f.name; }));
          } else {
            errRetry157(String(L.attFailed || '').replace('{name}', function () { return f.name; }), retryUp157); /* loop157 */
          }
          next();
        });
      }).catch(function (e) {
        storeUpAbort = null;
        if (e && e.cancelled) { queue = []; next(); return; } /* loopnight103: silent */
        errRetry157(String(L.attFailed || '').replace('{name}', function () { return f.name; }), retryUp157); /* loop157 */
        next();
      });
    };
    next();
  }
  function storeDeleteBtn(bot, e, box) {
    var btn = actionBtn(L.filesDelete, function () {
      // Inline confirm (no system confirm()): the button swaps for a
      // confirm/cancel pair plus the share-link consequence note.
      box.textContent = '';
      var wrap = h('div', '');
      wrap.appendChild(h('div', 'tiny', L.filesDeleteConfirm));
      wrap.appendChild(h('div', 'mut tiny', L.filesDeleteLinkNote));
      var rowBtns = h('div', 'btnrow');
      /* loop157: retry replays the confirmed delete directly (the
         list rebuilds under the toast; the closure keeps bot/path).
         404 means already gone — no fake retry. */
      var doDelete157 = function () {
        api('/api/workspace/file?bot=' + encodeURIComponent(bot) + '&path=' + encodeURIComponent(e.path), { method: 'DELETE' }).then(function (r) {
          if (r.status === 404) toast(L.filesDeleteFail, { err: true });
          else if (r.status !== 200) errRetry157(L.filesDeleteFail, doDelete157);
          renderFiles();
        }).catch(function () { errRetry157(L.filesDeleteFail, doDelete157); renderFiles(); });
      };
      var delBtn = actionBtn(L.filesDelete, function () {
        if (delBtn.disabled) return; delBtn.disabled = true; /* loopnight48: double-tap double-DELETE + false fail toast */
        doDelete157();
      }, 'primary');
      rowBtns.appendChild(delBtn);
      rowBtns.appendChild(actionBtn(L.filesDeleteCancel, function () { renderFiles(); }));
      wrap.appendChild(rowBtns);
      box.appendChild(wrap);
    });
    return btn;
  }
  function loadWsDir(box) {
    box.textContent = ''; box.appendChild(stateLine('loading', L.loading, function () { loadWsDir(box); })); /* loop108 */
    var bot = state.wsBot;
    var path = state.wsPath || '';
    api('/api/workspace/list?bot=' + encodeURIComponent(bot) + '&path=' + encodeURIComponent(path)).then(function (r) {
      if (state.tab !== 'files' || state.wsBot !== bot || state.wsPath !== path || !box.isConnected) return; /* loopnight48 */
      box.textContent = '';
      if (r.status !== 200 || !r.json) {
        box.appendChild(h('p', 'mut', L.filesLoadFail));
        box.appendChild(actionBtn(L.retry, function () { loadWsDir(box); }));
        return;
      }
      var crumb = h('div', 'btnrow');
      crumb.appendChild(actionBtn(L.filesRoot, function () { state.wsPath = ''; state.wsHi = ''; renderFiles(); }, path ? '' : 'primary'));
      if (path) {
        var parent = path.indexOf('/') > 0 ? path.slice(0, path.lastIndexOf('/')) : '';
        crumb.appendChild(actionBtn('..', function () { state.wsPath = parent; state.wsHi = ''; renderFiles(); }));
        crumb.appendChild(h('span', 'mut small ellipsis', path));
      }
      box.appendChild(crumb);
      var entries = (r.json.entries || []).slice().sort(function (a, b) {
        if ((a.kind === 'dir') !== (b.kind === 'dir')) return a.kind === 'dir' ? -1 : 1;
        /* loopnight58: no numeric collation put file10 before
           file2; no locale ordered by device language, not UI. */
        return String(a.name).localeCompare(String(b.name), document.documentElement.lang || undefined, { numeric: true });
      });
      if (!entries.length) { box.appendChild(stateLine('empty', L.filesEmpty)); return; }
      entries.forEach(function (e) {
        var row = h('div', 'row');
        if (state.wsHi && e.path === state.wsHi) row.style.background = 'var(--soft)';
        var grow = h('div', 'grow');
        grow.appendChild(h('div', 'ellipsis', e.name));
        grow.appendChild(h('div', 'mut tiny', e.kind === 'dir' ? '' : [fmtSize(e.size), e.mtimeMs ? fmtTime(e.mtimeMs) : ''].filter(Boolean).join(' · '))); /* loop100 */
        if (e.kind !== 'dir') grow.appendChild(shareControl('ws', bot, e.path));
        row.appendChild(grow);
        if (e.kind === 'dir') {
          row.appendChild(actionBtn('›', function () { state.wsPath = e.path; state.wsHi = ''; renderFiles(); }));
        } else {
          var a = h('a', 'btn', L.filesDownload);
          a.href = '/api/workspace/download?bot=' + encodeURIComponent(bot) + '&path=' + encodeURIComponent(e.path);
          a.setAttribute('download', e.name || '');
          row.appendChild(a);
          var delBox = h('span', '');
          delBox.appendChild(storeDeleteBtn(bot, e, delBox));
          row.appendChild(delBox);
        }
        box.appendChild(row);
      });
    }).catch(function () {
      if (state.tab !== 'files' || state.wsBot !== bot || state.wsPath !== path || !box.isConnected) return;
      box.textContent = '';
      box.appendChild(h('p', 'mut', L.filesLoadFail));
      box.appendChild(actionBtn(L.retry, function () { loadWsDir(box); }));
    });
  }

  // ---------- P1 Bot page ----------
  function renderBot() {
    var gen = ++tabGen;
    var m = clearMain();
    m.appendChild(h('p', 'mut', L.botTagline));
    var stats = h('div', 'stats');
    stats.appendChild(statCard('…', L.statRunning));
    stats.appendChild(statCard('…', L.statPending));
    stats.appendChild(statCard('…', L.statUsage));
    m.appendChild(stats);
    m.appendChild(h('p', 'mut tiny', L.usageNote));
    var capCard = h('div', 'card');
    capCard.appendChild(h('h2', '', L.catalogT));
    var capBody = h('div'); capBody.appendChild(stateLine('loading', L.loading, function () { renderBot(); })); /* loop108 */
    capCard.appendChild(capBody);
    m.appendChild(capCard);
    var qa = h('div', 'card');
    var row = h('div', 'btnrow');
    row.appendChild(actionBtn(L.newTask, function () { state.wantComposer = true; switchTab('tasks'); }, 'primary'));
    row.appendChild(actionBtn(L.tabApprovals, function () { switchTab('approvals'); }));
    row.appendChild(actionBtn(L.tabCards, function () { switchTab('cards'); }));
    row.appendChild(actionBtn(L.tabFiles, function () { switchTab('files'); }));
    row.appendChild(openWebBtn());
    qa.appendChild(row);
    m.appendChild(qa);

    api('/api/sessions').then(function (r) {
      if (gen !== tabGen) return; /* loopnight80: stale list must not overwrite state.sessions */
      /* loopnight79: HTTP failure painted 0 running / 0 usage and
         wiped the known session list; keep the placeholder. */
      /* loopcont3: failure left the '…' loading placeholder forever
         (no terminal state). '—' is the honest unknown; the catalog
         card below carries the working retry (renderBot). */
      if (r.status !== 200 || !r.json || !Array.isArray(r.json.sessions)) {
        stats.children[0].querySelector('b').textContent = '—';
        stats.children[2].querySelector('b').textContent = '—';
        return;
      }
      var list = r.json.sessions;
      state.sessions = list;
      var running = list.filter(function (s) { return s.status === 'running' || s.status === 'waiting'; }).length;
      stats.children[0].querySelector('b').textContent = String(running);
      aggregateUsage(list, 8).then(function (agg) {
        if (gen !== tabGen) return;
        stats.children[2].querySelector('b').textContent = agg ? String(agg.inT + agg.outT) : '—';
      });
    }).catch(function () {
      if (gen !== tabGen) return;
      stats.children[0].querySelector('b').textContent = '—';
      stats.children[2].querySelector('b').textContent = '—';
    });
    api('/api/interrupts?status=pending').then(function (r) {
      if (gen !== tabGen) return;
      if (r.status !== 200 || !r.json || !Array.isArray(r.json.interrupts)) { stats.children[1].querySelector('b').textContent = '—'; return; } /* loopnight79: not a zero; loopcont3: not eternal '…' either */
      stats.children[1].querySelector('b').textContent = String(r.json.interrupts.length);
    }).catch(function () { if (gen === tabGen) stats.children[1].querySelector('b').textContent = '—'; });
    api('/api/catalog').then(function (r) {
      if (gen !== tabGen) return;
      capBody.textContent = '';
      /* loopnight79: failure (HTTP or network) claimed the runtime
         reported no components. */
      if (r.status !== 200 || !r.json || !Array.isArray(r.json.components)) { capBody.appendChild(stateLine('error', L.healthOff, function () { renderBot(); })); return; } /* loopnight90 */
      var comps = r.json.components;
      if (!comps.length) { capBody.appendChild(stateLine('empty', L.catalogEmpty)); return; }
      comps.forEach(function (c) {
        var chip = h('span', 'chip', c.id);
        chip.title = c.description || '';
        capBody.appendChild(chip);
      });
    }).catch(function () { if (gen === tabGen) { capBody.textContent = ''; capBody.appendChild(stateLine('error', L.healthOff, function () { renderBot(); })); } }); /* loopnight79/90 */
  }

  // ---------- P2 Tasks page ----------
  function renderTasks() {
    var gen = ++tabGen;
    var m = clearMain();
    m.appendChild(h('h2', '', L.tasksT));
    var head = h('div', 'btnrow');
    var composer = buildComposer(null);
    composer.hidden = !state.wantComposer;
    state.wantComposer = false;
    head.appendChild(actionBtn(L.newTask, function () { composer.hidden = !composer.hidden; if (!composer.hidden) composer._ta.focus(); }, 'primary'));
    head.appendChild(openWebBtn());
    m.appendChild(head);
    m.appendChild(composer);
    var listBox = h('div');
    listBox.appendChild(stateLine('loading', L.loading, function () { renderTasks(); })); /* loop108 */
    m.appendChild(listBox);
    api('/api/sessions').then(function (r) {
      if (gen !== tabGen) return; /* loopnight80 */
      /* loopnight79: a 5xx painted "no sessions yet" (network
         failure already showed the offline line). */
      if (r.status !== 200 || !r.json || !Array.isArray(r.json.sessions)) throw new Error('sessions ' + r.status);
      var list = r.json.sessions.slice().sort(function (a, b) { return (b.updatedAt || 0) - (a.updatedAt || 0); });
      state.sessions = list;
      listBox.textContent = '';
      if (!list.length) { listBox.appendChild(stateLine('empty', L.emptyTasks)); return; }
      list.forEach(function (s) { listBox.appendChild(sessionRow(s)); });
    }).catch(function () { if (gen !== tabGen) return; listBox.textContent = ''; listBox.appendChild(stateLine('error', L.healthOff, function () { renderTasks(); })); }); /* loopnight90 */
  }
  function sessionRow(s) {
    var card = h('div', 'card');
    var title = h('div', '', safeSummary(s.summary) || L.taskUntitled);
    title.style.fontWeight = '600';
    card.appendChild(title);
    card.appendChild(h('p', 'mut small',
      statusText(s.status) +
      ' · ' + cnt77(s.messageCount) + ' ' + L.msgsWord +
      ' · ' + cnt77(s.toolCallCount) + ' ' + L.toolsWord +
      ' · ' + fmtTime(s.updatedAt || 0)));
    card.style.cursor = 'pointer';
    /* loopnight59: a clickable div with no role/tabindex/key handler
       is mouse/touch-only — keyboard and screen-reader users could
       not open a task at all (feed/library cards already mirror). */
    card.setAttribute('role', 'button'); card.setAttribute('tabindex', '0');
    card.addEventListener('click', function () { openSession(s.id); });
    card.addEventListener('keydown', function (e) {
      if (!e.repeat && (e.key === 'Enter' || e.key === ' ') && e.target === card) { e.preventDefault(); openSession(s.id); } /* loop121 */
    });
    return card;
  }
  function buildComposer(sessionId) {
    var card = h('div', 'card');
    var ta = h('textarea');
    ta.rows = 3; ta.placeholder = sessionId ? L.continuePh : L.taskPh; ta.maxLength = 20000; ta.setAttribute('aria-label', sessionId ? L.continuePh : L.taskPh); /* loopnight60 */
    var f1 = h('div', 'field'); f1.appendChild(ta); card.appendChild(f1);
    var kind = 'general';
    var seg = h('div', 'seg');
    var bGen = h('button', 'on', L.kindGeneral); bGen.type = 'button';
    var bCode = h('button', '', L.kindCoding); bCode.type = 'button';
    /* loopnight59: segmented choice was colour-only. */
    bGen.setAttribute('aria-pressed', 'true'); bCode.setAttribute('aria-pressed', 'false');
    bGen.addEventListener('click', function () { kind = 'general'; bGen.classList.add('on'); bCode.classList.remove('on'); bGen.setAttribute('aria-pressed', 'true'); bCode.setAttribute('aria-pressed', 'false'); });
    bCode.addEventListener('click', function () { kind = 'coding'; bCode.classList.add('on'); bGen.classList.remove('on'); bCode.setAttribute('aria-pressed', 'true'); bGen.setAttribute('aria-pressed', 'false'); });
    seg.appendChild(bGen); seg.appendChild(bCode);
    card.appendChild(seg);
    // Attachments (2026-11-22 fix — the composer had no attach entry at
    // all): each picked file is staged at the bridge upload face first,
    // then rides the run as `upload:<id> (name)` refs appended to the
    // task text — the exact convention the web chat uses, resolved by
    // the framework at run start. Bytes go up raw (the File object
    // itself as the fetch body), never as a data URL.
    var ATT_MAX = 10 * 1024 * 1024;
    var atts = [];
    var pending = []; /* loopnight103: per-file {name,pct,abort} — was one anonymous 'Uploading…' chip, no percent, no cancel, send blocked to the 300s deadline */
    var attBtn = h('button', 'btn', L.attachBtn || 'Attach file'); attBtn.type = 'button';
    var fileInp = document.createElement('input');
    fileInp.type = 'file'; fileInp.multiple = true; fileInp.hidden = true;
    var chips = h('div', '');
    function attMsg(tpl, name) { return String(tpl || '').split('{name}').join(name); }
    function renderAtts() {
      chips.textContent = '';
      atts.forEach(function (a, i) {
        var c = h('span', 'chip', a.name + (fmtSize(a.size) ? ' · ' + fmtSize(a.size) : '') + ' '); /* loop100: 0-byte attachment showed no size */
        var x = h('button', '', '✕'); x.type = 'button';
        x.addEventListener('click', function () { atts.splice(i, 1); renderAtts(); });
        c.appendChild(x);
        chips.appendChild(c);
      });
      pending.forEach(function (p) {
        var c = h('span', 'chip', (L.attUploading || 'Uploading…') + ' ' + p.name + (p.pct != null ? ' \u00b7 ' + (p.pct / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 }) : '') + ' '); /* loop81 percent shape */
        var x = h('button', '', '\u2715'); x.type = 'button';
        x.setAttribute('aria-label', (L.cancelB || 'Cancel') + ' ' + p.name);
        x.addEventListener('click', function () { if (p.abort) p.abort(); });
        c.appendChild(x);
        chips.appendChild(c);
      });
    }
    attBtn.addEventListener('click', function () { fileInp.click(); });
    /* loopnight53: pasting a screenshot into the task box did
       nothing and dropping a file navigated away from the MiniApp,
       though this composer has a full upload path (web chat routes
       paste/drop through its attachment path). One handler for
       picker, paste and drop. */
    function handleFiles(files) {
      files.forEach(function (f) {
        /* loopcont11: 0-byte picks staged an empty upload; and
           there was no count cap — a 100-file pick fired 100
           parallel 10MB uploads (web composer caps at 10). */
        if (!f.size) { toast(attMsg(L.attFailed || 'Upload failed: {name}', f.name), { err: true }); return; }
        if (atts.length + pending.length >= 10) {
          toast(String(L.attTooMany || 'At most {n} attachments per message').replace('{n}', '10'), { err: true });
          return;
        }
        if (f.size > ATT_MAX) { toast(attMsg(L.attTooBig || 'File too large (max 10 MB): {name}', f.name)); return; }
        var p = { name: f.name, pct: null, abort: null };
        pending.push(p);
        renderAtts();
        upSend('/api/uploads', f,
          { 'X-CSRF-Token': CSRF, 'x-file-name': encodeURIComponent(f.name), 'Content-Type': f.type || 'application/octet-stream' },
          { onProgress: function (pct) { if (p.pct !== pct) { p.pct = pct; renderAtts(); } },
            registerAbort: function (fn) { p.abort = fn; } }
        ).then(function (res) {
          var j = res.json;
          if (res.status === 201 && j && j.uploadId) atts.push({ uploadId: j.uploadId, name: j.name || f.name, size: j.size || f.size });
          else if (res.status === 413) toast(attMsg(L.attTooBig || 'File too large (max 10 MB): {name}', f.name));
          else errRetry157(attMsg(L.attFailed || 'Upload failed: {name}', f.name), function () { handleFiles([f]); }); /* loop157 */
        }).catch(function (e) {
          if (!(e && e.cancelled)) errRetry157(attMsg(L.attFailed || 'Upload failed: {name}', f.name), function () { handleFiles([f]); }); /* loop157; loopnight103: cancel silent */
        }).then(function () {
          var i = pending.indexOf(p); if (i >= 0) pending.splice(i, 1);
          renderAtts();
        });
      });
    }
    fileInp.addEventListener('change', function () {
      var files = Array.prototype.slice.call(fileInp.files || []);
      fileInp.value = '';
      handleFiles(files);
    });
    /* loopnight87: rich paste converts like the web composer
       (links/headings/lists/tables survive; files+caption keeps
       both; URL over selection links it). Fallback keeps the old
       files-only path if paste-md.js failed to load. */
    if (window.BwPaste && BwPaste.attach) BwPaste.attach(ta, { onFiles: handleFiles });
    else ta.addEventListener('paste', function (ev) {
      var cd = ev.clipboardData;
      if (!cd) return;
      var files = [];
      if (cd.files && cd.files.length) files = Array.prototype.slice.call(cd.files);
      else if (cd.items) {
        for (var i = 0; i < cd.items.length; i++) {
          var it = cd.items[i];
          if (it && it.kind === 'file') { var f = it.getAsFile && it.getAsFile(); if (f) files.push(f); }
        }
      }
      if (files.length) { ev.preventDefault(); handleFiles(files); }
    });
    ['dragover', 'drop'].forEach(function (type) {
      card.addEventListener(type, function (ev) {
        var dt = ev.dataTransfer;
        if (!dt || !dt.types || Array.prototype.indexOf.call(dt.types, 'Files') < 0) return;
        ev.preventDefault();
        if (type === 'drop' && dt.files && dt.files.length) handleFiles(Array.prototype.slice.call(dt.files));
      });
    });
    card.appendChild(attBtn);
    card.appendChild(fileInp);
    card.appendChild(chips);
    var send = h('button', 'submit', sessionId ? L.continueBtn : L.startBtn);
    card.appendChild(send);
    send.addEventListener('click', function () {
      var task = ta.value.trim();
      if (pending.length) return; /* loopnight103 */
      if (!task && !atts.length) return;
      if (atts.length) {
        var refs = atts.map(function (a) { return 'upload:' + a.uploadId + ' (' + a.name + ')'; });
        task = (task ? task + '\n\n' : '') + refs.join('\n');
      }
      send.disabled = true;
      var sentText = ta.value;
      /* loop157: a toast-retry that later succeeds must clear exactly
         what was sent too, or the retained draft invites a duplicate
         resend with a fresh clientMsgId. */
      var sentAttIds157 = atts.map(function (a) { return a.uploadId; });
      var clearSent157 = function () {
        if (ta.value === sentText) ta.value = '';
        atts = atts.filter(function (a) { return sentAttIds157.indexOf(a.uploadId) < 0; });
        renderAtts();
      };
      sendRun(sessionId, task, kind, clearSent157).then(function (ok) {
        send.disabled = false;
        /* loopnight48: sendRun resolved on failure too (409/503/
           network toast) and the draft+attachments were cleared
           anyway — the task text was simply gone. Only a confirmed
           run clears, and only what was sent. */
        if (ok) clearSent157();
      });
    });
    card._ta = ta;
    return card;
  }
  function sendRun(sessionId, task, kind, onOk157) {
    var body = { task: task, taskKind: kind, clientMsgId: uuid() };
    /* loop157: retry replays this exact body (same clientMsgId, so a
       run that actually landed dedupes server-side) and reuses the
       session created on the first attempt — never a second session.
       409 already-running stays bare; 503 gets the retry. */
    var createdSid157 = null, inFlight157 = false;
    function post(sid) {
      return api('/api/sessions/' + encodeURIComponent(sid) + '/runs', { method: 'POST', body: body }).then(function (r) {
        if (r.status === 202 && r.json) {
          if (r.json.runId) { state.runReceipts[sid] = r.json.runId; saveReceipts(); }
          if (r.json.deduplicated) toast(L.runDup);
          if (state.curSession === sid) { loadSessionState(sid); startStream(sid); }
          if (onOk157) onOk157();
          return true;
        }
        if (r.status === 409) { toast(L.runActive); return false; }
        if (r.status === 503) { errRetry157(L.healthOff, attempt157); return false; }
        errRetry157(L.sendFailed, attempt157); return false;
      }).catch(function () { errRetry157(L.sendFailed, attempt157); return false; });
    }
    function attempt157() {
      if (inFlight157) return Promise.resolve(false);
      inFlight157 = true;
      var sid = sessionId || createdSid157;
      var p;
      if (sid) {
        p = post(sid).then(function (ok) {
          if (ok && createdSid157 && !sessionId && state.tab === 'tasks') openSession(sid);
          return ok;
        });
      } else {
        p = api('/api/sessions', { method: 'POST', body: {} }).then(function (r) {
          var sid2 = r.json && (r.json.id || (r.json.session && r.json.session.id) || r.json.sessionId);
          if (!sid2) { errRetry157(L.sendFailed, attempt157); return false; }
          createdSid157 = sid2;
          return post(sid2).then(function (ok) { if (ok && state.tab === 'tasks') openSession(sid2); return ok; });
        }).catch(function () { errRetry157(L.sendFailed, attempt157); return false; });
      }
      return p.then(function (ok) { inFlight157 = false; return ok; }, function () { inFlight157 = false; return false; });
    }
    return attempt157();
  }
  function openSession(id) {
    state.curSession = id;
    state.lastSeq = 0;
    var m = clearMain();
    m.appendChild(actionBtn(L.backToList, function () { stopStream(); stopPolling(); state.curSession = null; renderTasks(); }));
    var box = h('div'); box.id = 'sessionBox';
    box.appendChild(stateLine('loading', L.loading, function () { loadSessionState(id); })); /* loop108 */
    m.appendChild(box);
    m.appendChild(buildComposer(id));
    loadSessionState(id).then(function () { maybeStream(id); });
  }
  var sessionStateSeq = 0;
  var sessionStateBusy = false, sessionStateAgain = null;
  function loadSessionState(id) {
    /* loopnight22 seq guard + loopnight73 single-flight: the SSE
       400ms scheduleRefresh, the 15s poll and wake could stack
       three 30s-deadline state fetches for one session. One in
       flight; mid-flight callers (new SSE news) coalesce into
       one trailing rerun for the latest id. */
    if (sessionStateBusy) {
      if (!sessionStateAgain) {
        var res; var p = new Promise(function (r) { res = r; });
        sessionStateAgain = { id: id, promise: p, resolve: res };
      } else sessionStateAgain.id = id;
      return sessionStateAgain.promise;
    }
    sessionStateBusy = true;
    var seq = ++sessionStateSeq;
    return api('/api/sessions/' + encodeURIComponent(id) + '/state').then(function (r) {
      if (state.curSession !== id || seq !== sessionStateSeq) return;
      if (r.status !== 200 || !r.json || !r.json.state) { errRetry157(L.detailFail, function () { loadSessionState(id); }); return; } /* loop157 */
      state.curState = r.json.state;
      renderSessionDetail(r.json.state);
    }).catch(function () { /* loop108: network failure left Loading forever, HTTP failure toasted */
      var sb108 = document.getElementById('sessionBox');
      if (state.curSession === id && seq === sessionStateSeq && sb108 && sb108.querySelector('[aria-busy="true"]'))
        errRetry157(L.detailFail, function () { loadSessionState(id); });
    })
      .then(function () {
        sessionStateBusy = false;
        if (sessionStateAgain) {
          var a = sessionStateAgain; sessionStateAgain = null;
          loadSessionState(a.id).then(a.resolve, a.resolve);
        }
      });
  }
  function toolStatusWord(tc) {
    var st = String(tc.status || '').toLowerCase();
    if (st === 'completed' || st === 'done' || st === 'ok' || st === 'success') return L.toolDone;
    if (st === 'failed' || st === 'error') return L.toolFailed;
    if (st === 'running' || st === 'in_progress') return L.toolRunning;
    if (st === 'waiting' || st === 'pending') return L.toolWaiting;
    if (st === 'denied' || st === 'rejected') return L.toolDenied;
    return L.toolCalled;
  }
  /* loopnight105: session detail re-renders on SSE/poll; reading
     history, new messages landed below the fold in silence (main
     chat / groups / DM have the pill). Fixed pill + count, only
     on the tasks detail face. */
  var jumpBtn105 = null, jumpN105 = null, jumpRaf105 = 0;
  function syncJump105() {
    if (!jumpBtn105) {
      jumpBtn105 = document.createElement('button');
      jumpBtn105.type = 'button';
      jumpBtn105.className = 'bw-jumpnew bw-jumpnew-fixed';
      jumpBtn105.hidden = true;
      jumpBtn105.setAttribute('aria-label', L.jumpLatest || 'Jump to latest');
      jumpBtn105.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
      jumpN105 = document.createElement('span');
      jumpN105.className = 'bw-jumpnew-n'; jumpN105.hidden = true;
      jumpBtn105.appendChild(jumpN105);
      jumpBtn105.addEventListener('click', function () {
        var reduced = false;
        try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
        try { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); }
        catch (e) { window.scrollTo(0, document.documentElement.scrollHeight); }
      });
      document.body.appendChild(jumpBtn105);
      window.addEventListener('scroll', function () {
        if (jumpRaf105) return;
        jumpRaf105 = requestAnimationFrame(function () { jumpRaf105 = 0; syncJump105(); });
      }, { passive: true });
    }
    var box = document.getElementById('sessionBox');
    var de = document.documentElement;
    var dist = de.scrollHeight - window.scrollY - window.innerHeight;
    var show = state.tab === 'tasks' && !!state.curSession && !!box && dist > 240;
    jumpBtn105.hidden = !show;
    if (!show) return;
    var rows = box.querySelectorAll('.msg'), n = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].getBoundingClientRect().top >= window.innerHeight - 4) n++;
      else break;
    }
    jumpN105.hidden = !n;
    jumpN105.textContent = n > 99 ? '99+' : String(n);
    jumpBtn105.setAttribute('aria-label', (L.jumpLatest || 'Jump to latest') + (n ? ' · ' + String(L.newBelow || '{n} new messages').replace('{n}', n) : ''));
  }
  function renderSessionDetail(st) {
    var box = document.getElementById('sessionBox');
    if (!box) return;
    box.textContent = '';
    var sess = st.session || {};
    var headCard = h('div', 'card');
    headCard.appendChild(h('h2', '', safeSummary(sess.summary) || L.taskUntitled));
    var run = st.run || {};
    var steps = (run.steps || []).length;
    var metaText = statusText(sess.status) + ' · ' + cnt77(steps) + ' ' + L.stepsWord;
    if (state.streamMode) metaText += ' · ' + state.streamMode;
    if (run.usage) metaText += ' · ' + L.usageIn + ' ' + cnt77(run.usage.inputTokens) + ' · ' + L.usageOut + ' ' + cnt77(run.usage.outputTokens);
    headCard.appendChild(h('p', 'mut small', metaText));
    var pendingHere = (st.interrupts || []).filter(function (iv) { return iv.status === 'pending'; }).length;
    if (pendingHere) {
      var row = h('div', 'btnrow');
      row.appendChild(actionBtn(L.tabApprovals + ' · ' + pendingHere, function () { switchTab('approvals'); }, 'primary'));
      headCard.appendChild(row);
    }
    var receipt = state.runReceipts[state.curSession];
    if (receipt && (sess.status === 'running' || sess.status === 'waiting')) {
      var row2 = h('div', 'btnrow');
      var stopSid157 = state.curSession; /* loop157: a retry tapped after switching sessions must cancel this run, not the new session's */
      var stopBtn157 = actionBtn(L.stopBtn, function () {
        if (stopBtn157.disabled) return; stopBtn157.disabled = true;
        /* loopnight79: any answer (even 5xx) deleted the receipt,
           so the stop button vanished while the run kept going;
           a network failure was an unhandled rejection. Only a
           confirmed cancel retires the receipt. */
        api('/api/sessions/' + encodeURIComponent(stopSid157) + '/runs/' + encodeURIComponent(receipt) + '/cancel', { method: 'POST', body: {} }).then(function (r) {
          if (r.status !== 200 && r.status !== 204) { stopBtn157.disabled = false; errRetry157(L.sendFailed, function () { stopBtn157.click(); }); return; }
          delete state.runReceipts[stopSid157]; saveReceipts();
          if (state.curSession === stopSid157) loadSessionState(stopSid157);
        }).catch(function () { stopBtn157.disabled = false; errRetry157(L.sendFailed, function () { stopBtn157.click(); }); });
      }, 'danger');
      row2.appendChild(stopBtn157);
      headCard.appendChild(row2);
    }
    box.appendChild(headCard);
    (st.messages || []).forEach(function (msg) {
      var text = msg.text || msg.content || '';
      if (!text) return;
      if (msg.role === 'user') box.appendChild(h('div', 'msg me', text));
      else if (msg.role === 'assistant') box.appendChild(h('div', 'msg bot', text));
    });
    (st.toolCards || []).forEach(function (tc) {
      box.appendChild(h('div', 'tool', (tc.tool || tc.name || '') + ' · ' + toolStatusWord(tc)));
    });
    syncJump105(); /* loopnight105 */
  }
  // —— SSE stream reading: events serve only as "something changed" signals; state is fully re-fetched as authoritative; on disconnect, resume with Last-Event-ID ——
  function maybeStream(id) {
    var s = (state.sessions || []).find(function (x) { return x.id === id; });
    var live = s ? (s.status === 'running' || s.status === 'waiting') : true;
    if (live && state.curSession === id) startStream(id);
  }
  function startStream(id) {
    stopStream(); stopPolling();
    state.streamFailures = 0;
    state.streamMode = L.liveNow;
    var ctrl = new AbortController();
    state.stream = ctrl;
    var connect = function () {
      if (ctrl.signal.aborted || state.curSession !== id) return;
      var headers = {};
      if (state.lastSeq) headers['Last-Event-ID'] = String(state.lastSeq);
      fetch('/api/sessions/' + encodeURIComponent(id) + '/events', { headers: headers, signal: ctrl.signal, credentials: 'same-origin' })
        .then(function (res) {
          if (!res.ok || !res.body) throw new Error('sse ' + res.status);
          state.streamFailures = 0;
          var reader = res.body.getReader();
          var dec = new TextDecoder();
          var buf = '';
          var pump = function () {
            return reader.read().then(function (chunk) {
              if (chunk.done) throw new Error('sse closed');
              buf += dec.decode(chunk.value, { stream: true });
              /* loopnight72: unterminated mega-block grew buf
                 without bound in the MiniApp webview; keep the
                 tail, the id scan/reconnect recovers. */
              if (buf.length > 1048576) buf = buf.slice(-65536);
              var idx;
              while ((idx = buf.indexOf('\n\n')) >= 0) {
                var raw = buf.slice(0, idx); buf = buf.slice(idx + 2);
                var mId = raw.match(/^id:\s*(\d+)/m);
                if (mId) state.lastSeq = parseInt(mId[1], 10);
                scheduleRefresh(id);
              }
              return pump();
            });
          };
          return pump();
        })
        .catch(function () {
          if (ctrl.signal.aborted || state.curSession !== id) return;
          state.streamFailures++;
          if (state.streamFailures >= 3) { state.streamMode = L.pollMode; startPolling(id); loadSessionState(id); return; }
          setTimeout(connect, 1500);
        });
    };
    connect();
  }
  function scheduleRefresh(id) {
    if (state.refreshTimer) return;
    state.refreshTimer = setTimeout(function () {
      state.refreshTimer = null;
      if (state.curSession === id) loadSessionState(id);
    }, 400);
  }
  function startPolling(id) {
    stopPolling();
    state.pollTimer = setInterval(function () {
      if (state.curSession === id && !document.hidden) loadSessionState(id);
    }, 15000);
  }
  function stopStream() {
    if (state.stream) { try { state.stream.abort(); } catch (e) { /* ignore */ } state.stream = null; }
    if (state.refreshTimer) { clearTimeout(state.refreshTimer); state.refreshTimer = null; }
    state.streamMode = '';
  }
  function stopPolling() { if (state.pollTimer) { clearInterval(state.pollTimer); state.pollTimer = null; } }

  // ---------- P3 Approvals page ----------
  function renderApprovals() {
    var m = clearMain();
    m.appendChild(h('h2', '', L.apprT));
    var box = h('div');
    box.appendChild(stateLine('loading', L.loading, function () { loadApprovals(box, true); })); /* loop108 */
    m.appendChild(box);
    loadApprovals(box);
  }
  var approvalsSeq = 0;
  function loadApprovals(box, keep) { /* loopnight47: reload after acting deep in the queue (or countdown expiry while reading) collapsed the page and lost the place */
    /* loopnight22: a slow approvals load resolving after a tab
       round-trip repainted a detached box and restarted the
       countdown on it, stealing it from the live page (expiry then
       toasted + reloaded the detached box in a loop). */
    var seq = ++approvalsSeq;
    var keepY = keep === true ? (window.scrollY || 0) : 0;
    api('/api/interrupts?status=pending').then(function (r) {
      if (seq !== approvalsSeq || !box.isConnected) return;
      var list = (r.json && r.json.interrupts) || [];
      box.textContent = '';
      if (r.status !== 200) { box.appendChild(stateLine('error', L.healthOff, function () { loadApprovals(box, true); })); return; } /* loopnight90 */
      if (!list.length) { box.appendChild(stateLine('empty', L.apprEmpty)); return; }
      // loopnight6: one queue head (count + batch for ordinary tool
      // approvals only) instead of a stack of equal full cards; the
      // first item stands open, the rest fold to their summary line.
      var head = h('div', 'card');
      head.appendChild(h('div', '', String(L.apprQueueT || '{n}').replace('{n}', String(list.length))));
      var batchable = list.filter(function (iv) { return iv.kind === 'approval'; });
      if (batchable.length >= 2) {
        var brow = h('div', 'btnrow');
        var batchBusy = false;
        var batch = function (decision, list157) {
          if (batchBusy) return; // loopnight22: double-tap resumed everything twice
          batchBusy = true;
          var items157 = list157 || batchable;
          var failed157 = []; /* loopnight79: batch answers were ignored — a failed batch just reloaded silently */
          var remaining157 = items157.length; /* loop157: last-index settling first reported early with a partial count */
          items157.forEach(function (iv, i) {
            setTimeout(function () {
              api('/api/interrupts/' + encodeURIComponent(iv.interruptId) + '/resume', {
                method: 'POST',
                body: { decision: decision, approver: 'miniapp:' + (state.user ? state.user.id : '') },
              }).then(function (r) { if (r.status !== 200 && r.status !== 204) failed157.push(iv); })
                .catch(function () { failed157.push(iv); })
                .then(function () {
                  if (--remaining157 === 0) {
                    batchBusy = false;
                    /* loop157: retry replays only the failed interrupts */
                    if (failed157.length) errRetry157(L.sendFailed, function () { batch(decision, failed157); });
                    loadApprovals(box, true); refreshBadge();
                  }
                });
            }, i * 140);
          });
        };
        /* loopnight91: batch allow/reject-all was one tap for every
           pending approval; two-step arm with the count (goal-delete /
           market-uninstall pattern), disarms after 3.5s. */
        var armBtn = function (label, decision, cls) {
          var b = actionBtn(label, function () {
            if (b.dataset.armed) { delete b.dataset.armed; b.textContent = label; batch(decision); return; }
            brow.querySelectorAll('[data-armed]').forEach(function (x) { delete x.dataset.armed; x.textContent = x.dataset.label; });
            b.dataset.armed = '1'; b.dataset.label = label;
            b.textContent = label + ' · ' + batchable.length;
            setTimeout(function () { if (b.dataset.armed) { delete b.dataset.armed; b.textContent = label; } }, 3500);
          }, cls);
          return b;
        };
        brow.appendChild(armBtn(L.apprAllowAll, 'approve', 'primary'));
        brow.appendChild(armBtn(L.apprRejectAll || L.apprDenyAll, 'reject', 'danger'));
        head.appendChild(brow);
      }
      box.appendChild(head);
      list.forEach(function (iv, i) { box.appendChild(approvalCard(iv, box, i > 0)); });
      startCountdown(box);
      if (keepY) window.scrollTo(0, keepY); /* loopnight47 */
    }).catch(function () { if (seq === approvalsSeq && box.isConnected) { box.textContent = ''; box.appendChild(stateLine('error', L.healthOff, function () { loadApprovals(box, true); })); } }); /* loopnight90 */
  }
  function approvalCard(iv, box, folded) {
    var card = h('div', 'card');
    if (state.highlightInterrupt && iv.interruptId === state.highlightInterrupt) {
      card.style.borderColor = 'var(--accent)';
      setTimeout(function () { card.scrollIntoView({ block: 'center' }); }, 60);
    }
    card.appendChild(h('div', '', iv.summary || ''));
    // Delegation attribution (peer-delegation phase 1, design M2):
    // a chain sub-run's card names the delegating bot, the executing
    // bot and the task — composed from the framework's attribution
    // fields (names and the task text carry their own language).
    if (iv.attribution && typeof iv.attribution === 'object') {
      var at = iv.attribution;
      var attrLine = (at.fromName || at.fromBotId || '') + ' → ' + (at.targetName || at.targetBotId || '')
        + (at.task ? ' · ' + bwCut(at.task, 80) : '')
        + (at.hop ? ' · #' + at.hop : '');
      if (at.chainLabel) attrLine = String(at.chainLabel) + ' · ' + attrLine;
      card.appendChild(h('p', 'mut small', attrLine));
    }
    // loopnight6: human kind label (the dict already had these keys
    // unused) — never the raw kind token or internal session id.
    var kindLabel = iv.kind === 'approval' ? L.apprKindApproval
      : iv.kind === 'sensitive-confirm' ? L.apprKindSensitive
      : iv.kind === 'login' ? L.apprKindLogin : '';
    /* loop124: the deadline below ticked while "waited" beside it
       stayed at its paint-time value. Same tick now drives both. */
    var waited124 = h('p', 'mut small',
      (kindLabel ? kindLabel + ' · ' : '') + L.apprWaited + ' ' + fmtDur(Date.now() - (iv.openedAt || Date.now())));
    waited124.dataset.waited124 = String(iv.openedAt || Date.now());
    waited124.dataset.prefix124 = (kindLabel ? kindLabel + ' · ' : '') + L.apprWaited + ' ';
    card.appendChild(waited124);
    if (iv.deadline) {
      var cd = h('p', 'small');
      cd.dataset.deadline = String(iv.deadline);
      card.appendChild(cd);
    }
    var row = h('div', 'btnrow');
    var decideBusy = false;
    var decide = function (decision, extra) {
      if (decideBusy) return; // loopnight22: approve+reject double-tap raced two decisions
      decideBusy = true;
      row.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
      var body = { decision: decision, approver: 'miniapp:' + (state.user ? state.user.id : '') };
      if (extra) Object.assign(body, extra);
      api('/api/interrupts/' + encodeURIComponent(iv.interruptId) + '/resume', { method: 'POST', body: body }).then(function (r) {
        if (r.status === 200 || r.status === 204) { toast(L.apprSent); loadApprovals(box, true); refreshBadge(); return; }
        if (r.status === 409) { toast(L.apprExpired); loadApprovals(box, true); refreshBadge(); return; }
        decideBusy = false;
        row.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
        errRetry157(L.sendFailed, function () { decide(decision, extra); }); /* loop157 */
      }).catch(function () {
        decideBusy = false;
        row.querySelectorAll('button').forEach(function (b) { b.disabled = false; });
        errRetry157(L.sendFailed, function () { decide(decision, extra); }); /* loop157 */
      });
    };
    if (iv.kind === 'approval') {
      row.appendChild(actionBtn(L.apprApprove, function () { decide('approve'); }, 'primary'));
      row.appendChild(actionBtn(L.apprReject, function () { decide('reject'); }, 'danger'));
    } else if (iv.kind === 'sensitive-confirm') {
      row.appendChild(actionBtn(L.apprConfirm, function () { decide('confirm'); }, 'primary'));
      row.appendChild(actionBtn(L.apprCancel, function () { decide('cancel'); }, 'danger'));
    } else if (iv.kind === 'login') {
      card.appendChild(h('p', 'mut small', L.apprHandle));
    } else if (iv.kind === 'takeover') {
      card.appendChild(h('p', 'mut small', L.apprTakeoverNote));
      row.appendChild(actionBtn(L.apprGotoCards, function () { switchTab('cards'); }));
    }
    if (row.children.length) card.appendChild(row);
    if (folded && card.children.length > 1) {
      var kids = Array.prototype.slice.call(card.children);
      kids.slice(1).forEach(function (k) { k.style.display = 'none'; });
      var sumEl = kids[0];
      sumEl.style.cursor = 'pointer';
      sumEl.setAttribute('role', 'button'); sumEl.setAttribute('tabindex', '0');
      sumEl.setAttribute('aria-expanded', 'false');
      var unfold = function () {
        kids.slice(1).forEach(function (k) { k.style.display = ''; });
        sumEl.setAttribute('aria-expanded', 'true');
      };
      sumEl.addEventListener('click', unfold);
      sumEl.addEventListener('keydown', function (e) { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); unfold(); } }); /* loop121 */
    }
    return card;
  }
  function startCountdown(box) {
    stopCountdown();
    var tick = function () {
      if (document.hidden) return; /* loopnight52: expiry toast+reload fired into a hidden tab; the visible tick catches up */
      var nodes = box.querySelectorAll('[data-deadline]');
      box.querySelectorAll('[data-waited124]').forEach(function (n) { /* loop124 */
        n.textContent = n.dataset.prefix124 + fmtDur(Date.now() - Number(n.dataset.waited124));
      });
      var expired = false;
      nodes.forEach(function (n) {
        var left = Number(n.dataset.deadline) - Date.now();
        if (left <= 0) { expired = true; return; }
        n.textContent = fmtDur(left);
      });
      if (expired && state.tab === 'approvals') { stopCountdown(); toast(L.apprExpired); loadApprovals(box, true); refreshBadge(); }
    };
    tick();
    state.countdownTimer = setInterval(tick, 1000);
  }
  function stopCountdown() { if (state.countdownTimer) { clearInterval(state.countdownTimer); state.countdownTimer = null; } }

  // ---------- P4 Live-card page ----------
  function renderCards(keep) {
    var keepY = keep === true ? (window.scrollY || 0) : 0; /* loopnight47: stop/return deep in the cards list rebuilt the page at the top */
    var m = clearMain();
    m.appendChild(h('h2', '', L.cardsT));
    var swCard = h('div', 'card');
    var swRow = h('div', 'switch');
    swRow.appendChild(h('span', '', L.cardSaveData));
    var sw = h('button', 'sw' + (state.saveStream ? ' on' : ''));
    sw.type = 'button';
    /* loopnight59: switch buttons announced as plain buttons with
       no on/off state (agent-chat/v2 switches already expose it). */
    sw.setAttribute('role', 'switch');
    sw.setAttribute('aria-checked', state.saveStream ? 'true' : 'false');
    sw.setAttribute('aria-label', L.cardSaveData);
    sw.addEventListener('click', function () {
      state.saveStream = !state.saveStream;
      try { localStorage.setItem('bw-save-stream', state.saveStream ? '1' : '0'); } catch (e) {} /* loopnight12: quota/private mode killed the toggle */
      renderCards();
    });
    swRow.appendChild(sw);
    swCard.appendChild(swRow);
    swCard.appendChild(h('p', 'mut small', L.cardFlowNote));
    m.appendChild(swCard);
    var box = h('div');
    box.appendChild(stateLine('loading', L.loading, function () { renderCards(true); })); /* loop108 */
    m.appendChild(box);
    Promise.all([
      api('/api/sessions'),
      api('/api/interrupts?status=pending'),
    ]).then(function (rs) {
      /* loopnight79: HTTP failure on either leg painted "no live
         browser cards"; a failed per-session state hid its card
         the same way. Failures say so, found cards still show. */
      if (rs[0].status !== 200 || rs[1].status !== 200) throw new Error('cards load');
      var sessions = (rs[0].json && rs[0].json.sessions) || [];
      var takeovers = ((rs[1].json && rs[1].json.interrupts) || []).filter(function (iv) { return iv.kind === 'takeover'; });
      var stateFailed = false;
      var jobs = sessions.map(function (s) {
        return api('/api/sessions/' + encodeURIComponent(s.id) + '/state').then(function (sr) {
          if (sr.status !== 200) { stateFailed = true; return { session: s, browsers: [] }; }
          return { session: s, browsers: (sr.json && sr.json.state && sr.json.state.browsers) || [] };
        }).catch(function () { stateFailed = true; return { session: s, browsers: [] }; });
      });
      return Promise.all(jobs).then(function (rows) {
        box.textContent = '';
        var any = false;
        rows.forEach(function (row) {
          row.browsers.forEach(function (b) {
            any = true;
            box.appendChild(browserCard(row.session, b, takeovers));
          });
        });
        if (!any && !stateFailed) box.appendChild(stateLine('empty', L.cardsEmpty));
        if (stateFailed) box.appendChild(stateLine('error', L.healthOff, function () { renderCards(true); })); /* loopnight79/90 */
        if (keepY && box.isConnected) window.scrollTo(0, keepY); /* loopnight47 */
      });
    }).catch(function () { box.textContent = ''; box.appendChild(stateLine('error', L.healthOff, function () { renderCards(true); })); }); /* loopnight90 */
  }
  function browserCard(session, b, takeovers) {
    var card = h('div', 'card');
    var title = h('div', '', (b.site && b.site.domain) || b.tabTitle || b.activityId || '');
    title.style.fontWeight = '600';
    card.appendChild(title);
    card.appendChild(h('p', 'mut small',
      (b.status || '') + ' · ' + (b.controlOwner === 'user' ? L.cardByYou : L.cardByBot) +
      (b.stepTitle ? ' · ' + b.stepTitle : '')));
    if (state.saveStream && b.screenshot && b.screenshot.url) {
      var img = h('img', 'shot');
      img.alt = ''; img.loading = 'lazy'; img.decoding = 'async'; img.draggable = false; /* loopnight83: screenshot list lazy+async like agent-chat */
      var shotAt = h('p', 'mut tiny', fmtTime(b.screenshot.at || b.updatedAt || 0));
      /* loopnight51: a dead screenshot left a broken icon under a
         timestamp claiming a capture — drop both, like agent-chat. */
      img.addEventListener('error', function () { img.remove(); shotAt.remove(); });
      img.src = b.screenshot.url;
      card.appendChild(img);
      card.appendChild(shotAt);
    }
    var row = h('div', 'btnrow');
    var openBtn157 = actionBtn(L.cardOpen, function () {
      if (openBtn157.disabled) return; openBtn157.disabled = true; /* loop167: double-tap minted two viewer links */
      api('/api/sessions/' + encodeURIComponent(session.id) + '/browsers/' + encodeURIComponent(b.activityId) + '/viewer-link', { method: 'POST', body: {} }).then(function (r) {
        if (r.status === 200 && r.json && r.json.url) { location.assign(r.json.url); return; }
        openBtn157.disabled = false; errRetry157(L.sendFailed, function () { openBtn157.click(); }); /* loop157 */
      }).catch(function () { openBtn157.disabled = false; errRetry157(L.sendFailed, function () { openBtn157.click(); }); });
    }, 'primary');
    row.appendChild(openBtn157);
    if (b.controlOwner !== 'user') {
      var takeBtn157 = actionBtn(L.cardTake, function () {
        if (takeBtn157.disabled) return; takeBtn157.disabled = true; /* loop167 */
        api('/api/sessions/' + encodeURIComponent(session.id) + '/browsers/' + encodeURIComponent(b.activityId) + '/control', { method: 'POST', body: { action: 'take' } }).then(function (r) {
          if (r.status !== 200) { takeBtn157.disabled = false; errRetry157(L.sendFailed, function () { takeBtn157.click(); }); } /* loop157 */
          renderCards(true);
        }).catch(function () { takeBtn157.disabled = false; errRetry157(L.sendFailed, function () { takeBtn157.click(); }); });
      });
      row.appendChild(takeBtn157);
    }
    var cardStopBtn157 = actionBtn(L.cardStop, function () {
      if (cardStopBtn157.disabled) return; cardStopBtn157.disabled = true; /* loop167 */
      /* loopnight79: browser stop ignored its answer — failure
         repainted as if stopped, network failure was silent. */
      api('/api/sessions/' + encodeURIComponent(session.id) + '/browsers/' + encodeURIComponent(b.activityId) + '/stop', { method: 'POST', body: {} }).then(function (r) {
        if (r.status !== 200 && r.status !== 204) { cardStopBtn157.disabled = false; errRetry157(L.sendFailed, function () { cardStopBtn157.click(); }); } /* loop157 */
        renderCards(true);
      }).catch(function () { cardStopBtn157.disabled = false; errRetry157(L.sendFailed, function () { cardStopBtn157.click(); }); });
    }, 'danger');
    row.appendChild(cardStopBtn157);
    card.appendChild(row);
    // Hand-back: when this activity's takeover interrupt is in pending approvals, provide a reason input + hand-back button (reason required, framework policy)
    var tk = takeovers.find(function (iv) { return iv.detail && iv.detail.activityId === b.activityId; });
    if (tk) {
      var f = h('div', 'field');
      var input = h('input');
      input.type = 'text'; input.placeholder = L.cardReturnPh; input.maxLength = 200; input.setAttribute('aria-label', L.cardReturnPh); /* loopnight60 */
      f.appendChild(input);
      card.appendChild(f);
      var row2 = h('div', 'btnrow');
      var returnBtn157 = actionBtn(L.cardReturn, function () {
        if (returnBtn157.disabled) return; /* loop167: double resume error-toasted over success */
        var summary = input.value.trim();
        if (!summary) { toast(L.apprReasonPh, { err: true }); input.focus(); return; } /* loop157: name the field, land on it */
        returnBtn157.disabled = true;
        api('/api/interrupts/' + encodeURIComponent(tk.interruptId) + '/resume', {
          method: 'POST',
          body: { decision: 'confirm', userSummary: summary, approver: 'miniapp:' + (state.user ? state.user.id : '') },
        }).then(function (r) {
          if (r.status === 200 || r.status === 204) toast(L.apprSent);
          else { returnBtn157.disabled = false; errRetry157(L.sendFailed, function () { returnBtn157.click(); }); } /* loop157: was a neutral toast, no err flag, no next step */
          renderCards(true);
        }).catch(function () { returnBtn157.disabled = false; errRetry157(L.sendFailed, function () { returnBtn157.click(); }); });
      }, 'primary');
      row2.appendChild(returnBtn157);
      card.appendChild(row2);
    }
    return card;
  }

  // ---------- P5 Me page ----------
  // Phase 4 Mini App store (signed-in only; server enforces). Stars
  // checkout happens in the store bot, card payment on the web store.
  function renderStore() {
    var m = clearMain();
    m.appendChild(h('h2', '', L.storeTitle));
    m.appendChild(h('p', 'mut small', L.storeNote));
    var box = h('div', '');
    m.appendChild(box);
    function lsGet(k) { try { var v = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; } } /* loopnight13: stored null/{} crashed cart.forEach */
    function lsSet(k, v) {
      /* loopnight50: cart/wishlist adds that never landed vanished
         on reload while the UI showed them added. Evict rebuildable
         caches, retry once, warn on residual failure. */
      try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) {}
      var evicted = 0;
      try {
        for (var i = localStorage.length - 1; i >= 0; i--) {
          var key = localStorage.key(i);
          if (key && (key.indexOf('bw-swr-v1:') === 0 || key.indexOf('bw-swr-v2:') === 0 ||
                      key.indexOf('bw-cap-v1:') === 0 || key.indexOf('bw-ov-v1:') === 0)) {
            localStorage.removeItem(key); evicted++;
          }
        }
      } catch (e) {}
      /* loop145: also strip stored attachment bytes (text kept) —
         the session pile, not display caches, is what fills quota. */
      try {
        for (var j = 0; j < localStorage.length; j++) {
          var sk = localStorage.key(j);
          if (!sk || !(sk === 'bw-agent-v2' || sk.indexOf('bw-agent-v2@') === 0)) continue;
          var rawS = localStorage.getItem(sk); if (!rawS || rawS.length < 200000) continue;
          var pile = JSON.parse(rawS), freedS = 0;
          Object.keys(pile || {}).forEach(function (bot) { (((pile[bot] || {}).sessions) || []).forEach(function (sess) { (sess.messages || []).forEach(function (m) { (m.atts || []).forEach(function (a) { if (a && a.dataUrl) { freedS += String(a.dataUrl).length; delete a.dataUrl; } }); }); }); });
          if (freedS) { localStorage.setItem(sk, JSON.stringify(pile)); evicted++; }
        }
      } catch (e) {}
      if (evicted) {
        try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) {}
      }
      toast(L.storageFull || 'Device storage is full; this could not be saved on this device.');
      return false;
    }
    api('/api/store').then(function (r) {
      if (r.status === 401) { box.appendChild(h('p', 'mut', L.storeLogin)); return; }
      /* loopnight79: a 5xx painted an empty store. */
      if (r.status !== 200 || !r.json || !Array.isArray(r.json.products)) { box.appendChild(stateLine('error', L.filesLoadFail, function () { renderStore(); })); return; } /* loop157 */
      var products = r.json.products;
      /* loopnight21: cart/wish were device-global — a different TG
         account on this device inherited them and could check out
         the previous account's picks. Shard by TG user id. */
      var tgUid = (tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.id) || 'anon';
      var CART_KEY = 'bw-mini-cart@' + tgUid, WISH_KEY = 'bw-mini-wish@' + tgUid;
      var cart = lsGet(CART_KEY);
      var wish = lsGet(WISH_KEY);
      var search = h('input'); search.type = 'search'; search.placeholder = L.storeSearch || 'Search'; search.setAttribute('aria-label', L.storeSearch || 'Search'); search.setAttribute('enterkeyhint', 'search'); search.setAttribute('autocapitalize', 'off'); search.setAttribute('spellcheck', 'false'); /* loopnight46 keyboard mirror */
      search.value = state.storeQ96; /* loopnight96: tab switch away/back kept the query */
      var cats = [];
      products.forEach(function (p) { if (p.category && cats.indexOf(p.category) < 0) cats.push(p.category); });
      var catSel = pickField(
        [{ value: '', label: L.storeAllCats || 'All' }].concat(
          cats.map(function (c) { return { value: c, label: c }; })),
        /* loopnight96: restore the category if it still exists */
        cats.indexOf(state.storeCat96) >= 0 ? state.storeCat96 : '', L.storeAllCats || 'All');
      var list = h('div', '');
      var cartBox = h('div', '');
      var ordersBox = h('div', '');
      function renderCart() {
        cartBox.textContent = '';
        var items = cart.map(function (id) {
          return products.filter(function (p) { return p.id === id; })[0];
        }).filter(Boolean);
        /* loop74: the total summed every currency into one bare
           number (VND + USDT) and counted sold-out items checkout
           excludes; the server then rejected mixed carts with a
           generic failure. Total = buyable items, grouped by
           currency, grouped per UI language. */
        var buyable74 = items.filter(function (p) { return !p.soldOut; });
        var curs74 = [];
        buyable74.forEach(function (p) {
          var cur74 = String(p.currency || 'USDT').toUpperCase();
          if (curs74.indexOf(cur74) < 0) curs74.push(cur74);
        });
        var totalText74 = curs74.map(function (cur74) {
          var sum74 = buyable74.reduce(function (s, p) {
            return String(p.currency || 'USDT').toUpperCase() === cur74 ? s + (Number(p.price) || 0) : s;
          }, 0);
          var num74 = cur74 === 'VND'
            ? Math.round(sum74).toLocaleString(document.documentElement.lang || undefined)
            : sum74.toLocaleString(document.documentElement.lang || undefined,
                { minimumFractionDigits: 2, maximumFractionDigits: 4 });
          return num74 + ' ' + cur74;
        }).join(' + ');
        var stars = buyable74.reduce(function (s, p) { return s + (Number(p.stars) || 0); }, 0);
        var c = h('div', 'card');
        c.appendChild(h('b', '', (L.storeCart || 'Cart') + ' (' + items.length + ')'));
        items.forEach(function (p) {
          var row = h('div', 'small', p.name + ' · ' + priceText75(p.price, p.currency) + ' · ' + cnt77(p.stars) + ' Stars ');
          if (p.soldOut) row.appendChild(h('span', 'mut small', L.storeSoldOut || ''));
          var rm = h('button', 'btn', L.storeRemove || 'Remove');
          rm.addEventListener('click', function () {
            cart = cart.filter(function (id) { return id !== p.id; });
            lsSet(CART_KEY, cart); renderCart(); renderList(true);
          });
          row.appendChild(rm);
          c.appendChild(row);
        });
        if (items.length) {
          c.appendChild(h('div', 'mut small', (L.storeCartTotal || '') + ': ' + (totalText74 || '0') + ' · ' + cnt77(stars) + ' Stars'));
          if (curs74.length > 1) c.appendChild(h('div', 'mut small', L.storeCartMixed74 || 'Items in different currencies cannot be checked out together. Remove one currency first.')); /* loop74 */
          /* loopcont2 merged checkout: one group order + one payment
             (balance / card / Stars), replacing per-item checkout.
             Idempotency key is stable for this exact cart+total, so
             double-taps/retries reuse the same group server-side. */
          var payBox = h('div', '');
          var coBtn = h('button', 'btn primary', L.storeCheckoutAll || 'Check out all together');
          var buyable = items.filter(function (p) { return !p.soldOut; });
          if (!buyable.length || curs74.length > 1) coBtn.disabled = true; /* loop74: mixed cart explains itself above, never a generic checkout failure */
          coBtn.addEventListener('click', function () {
            if (coBtn.disabled) return; coBtn.disabled = true;
            var ids = buyable.map(function (p) { return p.id; });
            var buyTotal = buyable.reduce(function (sum, p) { return sum + (Number(p.price) || 0); }, 0);
            var sig = ids.join(',') + ':' + buyTotal.toFixed(2);
            var idem = 'mini-' + sig.split('').reduce(function (a, ch) { return ((a * 31 + ch.charCodeAt(0)) >>> 0); }, 7).toString(36) + '-' + ids.length;
            api('/api/store/cart/checkout', { method: 'POST', body: { productIds: ids, idempotencyKey: idem, expectedTotal: buyTotal } }).then(function (cr) {
              if (cr.status !== 200 || !cr.json || !cr.json.ok || !cr.json.cart) {
                coBtn.disabled = false;
                toast(cr.json && cr.json.error === 'needs_fields' ? (L.storeNeedsFields || L.storeCheckoutFail)
                  : cr.json && cr.json.error === 'mixed_currency' ? (L.storeCartMixed74 || L.storeCheckoutFail) /* loop74: legacy mixed cart */
                  : (L.storeCheckoutFail || 'Checkout failed'), { err: true });
                return;
              }
              var group = cr.json.cart.group;
              toast(L.storeCheckoutDone || '');
              payBox.textContent = '';
              /* loopcont3: lookup passwords are returned once at group
                 creation — show them (order no + password) so the buyer
                 can look orders up in the store bot without signing in.
                 A duplicate/idempotent replay carries none. */
              var pwMap = cr.json.lookupPasswords || {};
              var pwNos = Object.keys(pwMap);
              if (pwNos.length) {
                var pwBox = h('div', 'card');
                pwBox.appendChild(h('b', '', L.storeLookupPwT || 'Order lookup passwords'));
                pwNos.forEach(function (no) {
                  pwBox.appendChild(h('div', 'small', no + ' · ' + pwMap[no]));
                });
                pwBox.appendChild(h('div', 'mut small', L.storeLookupPwNote || ''));
                payBox.appendChild(pwBox);
              }
              var balBtn = h('button', 'btn', L.storePayBalance || 'Pay with balance');
              balBtn.addEventListener('click', function () {
                if (balBtn.disabled) return; balBtn.disabled = true;
                api('/api/store/cart/pay', { method: 'POST', body: { group: group, method: 'balance' } }).then(function (pr) {
                  if (pr.status === 200 && pr.json && pr.json.ok) {
                    cart = cart.filter(function (id) { return ids.indexOf(id) < 0; });
                    lsSet(CART_KEY, cart); renderStore();
                  } else { balBtn.disabled = false; toast(L.storeCheckoutFail || 'Checkout failed', { err: true }); }
                }).catch(function () { balBtn.disabled = false; toast(L.storeCheckoutFail || 'Checkout failed', { err: true }); });
              });
              var cardBtn2 = h('button', 'btn', L.storeCardWeb || 'Card');
              cardBtn2.addEventListener('click', function () {
                if (cardBtn2.disabled) return; cardBtn2.disabled = true;
                api('/api/store/cart/pay', { method: 'POST', body: { group: group, method: 'card' } }).then(function (pr) {
                  cardBtn2.disabled = false;
                  if (pr.status === 200 && pr.json && pr.json.checkoutUrl) location.assign(pr.json.checkoutUrl);
                  else toast(L.storeCheckoutFail || 'Checkout failed', { err: true });
                }).catch(function () { cardBtn2.disabled = false; toast(L.storeCheckoutFail || 'Checkout failed', { err: true }); });
              });
              var starsBtn2 = h('a', 'btn', L.storeStars || 'Stars');
              if (r.json.storeBotUrl) { starsBtn2.href = r.json.storeBotUrl + '?start=cart_' + encodeURIComponent(group); starsBtn2.target = '_blank'; starsBtn2.rel = 'noopener'; }
              else { starsBtn2.setAttribute('aria-disabled', 'true'); starsBtn2.tabIndex = -1; } /* loop75: no-URL anchor was a focusable silent tap */
              payBox.append(balBtn, cardBtn2, starsBtn2);
              /* loopcont3: whole-cart crypto (one NOWPayments invoice
                 for the group total), shown only when configured. */
              if (r.json.cryptoEnabled) {
                var cryptoBtn = h('button', 'btn', L.storePayCrypto || 'Pay with crypto');
                cryptoBtn.addEventListener('click', function () {
                  if (cryptoBtn.disabled) return; cryptoBtn.disabled = true;
                  api('/api/store/cart/pay', { method: 'POST', body: { group: group, method: 'crypto' } }).then(function (pr) {
                    cryptoBtn.disabled = false;
                    if (pr.status === 200 && pr.json && pr.json.invoiceUrl) location.assign(pr.json.invoiceUrl);
                    else toast(L.storeCheckoutFail || 'Checkout failed', { err: true });
                  }).catch(function () { cryptoBtn.disabled = false; toast(L.storeCheckoutFail || 'Checkout failed', { err: true }); });
                });
                payBox.appendChild(cryptoBtn);
              }
            }).catch(function () { coBtn.disabled = false; toast(L.storeCheckoutFail || 'Checkout failed', { err: true }); });
          });
          c.appendChild(coBtn);
          c.appendChild(payBox);
        }
        cartBox.appendChild(c);
      }
      function renderList(keep) {
        var keepY = keep === true ? (window.scrollY || 0) : 0; /* loopnight47: wish/remove deep in the store list collapsed the page scroll */
        list.textContent = '';
        var q = foldSearch((search.value || '').trim());
        var cat = catSel.value || '';
        var shown = products.filter(function (p) {
          if (cat && p.category !== cat) return false;
          if (q && !searchHit(p.name + ' ' + (p.description || '') + ' ' + (p.category || ''), q)) return false;
          return true;
        });
        if (!shown.length) {
          list.appendChild(h('p', 'mut', L.storeEmpty));
          /* loopnight96: filtered-empty offered no way out but
             deleting by hand (and the category picker is easy to
             forget) — one clear action resets both. */
          if ((search.value || '').trim() || catSel.value) {
            var clr96 = h('button', 'btn', L.storeClearSearch || 'Clear search');
            clr96.addEventListener('click', function () {
              search.value = ''; state.storeQ96 = ''; catSel.value = ''; state.storeCat96 = '';
              renderList(); search.focus({ preventScroll: true });
            });
            list.appendChild(clr96);
          }
          return;
        }
        shown.forEach(function (p) {
          var c = h('div', 'card');
          c.appendChild(h('b', '', p.name));
          if (p.description) c.appendChild(h('div', 'mut small', p.description));
          c.appendChild(h('div', 'small', priceText75(p.price, p.currency) + ' · ' + cnt77(p.stars) + ' Stars' +
            (p.category ? ' · ' + p.category : '') + (p.soldOut ? ' · ' + L.storeSoldOut : '')));
          var row = h('div', '');
          var starsBtn = h('a', 'btn', L.storeStars);
          /* loopnight85: a missing store base made '#?start=…' /
             '#p/…' — a tap opened this page again in a new tab
             instead of the store. No base, no link. */
          if (r.json.storeBotUrl) { starsBtn.href = r.json.storeBotUrl + '?start=prod_' + encodeURIComponent(p.id); starsBtn.target = '_blank'; starsBtn.rel = 'noopener'; }
          else { starsBtn.setAttribute('aria-disabled', 'true'); starsBtn.tabIndex = -1; } /* loop75 */
          var cardBtn = h('a', 'btn', L.storeCardWeb);
          if (r.json.webStoreUrl) { cardBtn.href = r.json.webStoreUrl + 'p/' + encodeURIComponent(p.id); cardBtn.target = '_blank'; cardBtn.rel = 'noopener'; }
          else { cardBtn.setAttribute('aria-disabled', 'true'); cardBtn.tabIndex = -1; } /* loop75 */
          var addBtn = h('button', 'btn', L.storeAddCart || 'Add to cart');
          addBtn.addEventListener('click', function () {
            /* loop74: stop a mixed-currency cart at add time, where
               the remedy is obvious, not at checkout. */
            var cur74 = String(p.currency || 'USDT').toUpperCase();
            var mixed74 = cart.some(function (id74) {
              var inCart74 = products.filter(function (x74) { return x74.id === id74; })[0];
              return inCart74 && String(inCart74.currency || 'USDT').toUpperCase() !== cur74;
            });
            if (mixed74) {
              toast(L.storeCartMixed74 || 'Items in different currencies cannot be checked out together. Remove one currency first.', { err: true });
              return;
            }
            if (cart.indexOf(p.id) < 0) cart.push(p.id);
            lsSet(CART_KEY, cart); renderCart();
          });
          var wishBtn = h('button', 'btn', (L.storeWish || 'Wishlist') + (wish.indexOf(p.id) >= 0 ? ' *' : ''));
          wishBtn.addEventListener('click', function () {
            wish = wish.indexOf(p.id) >= 0 ? wish.filter(function (id) { return id !== p.id; }) : wish.concat([p.id]);
            lsSet(WISH_KEY, wish); renderList(true);
          });
          if (!p.soldOut) row.append(starsBtn, cardBtn, addBtn);
          row.appendChild(wishBtn);
          c.appendChild(row);
          list.appendChild(c);
        });
        if (keepY) window.scrollTo(0, keepY); /* loopnight47 */
      }
      /* loopnight53: store search filtered on pinyin mid-composition;
         Safari clear-x fires 'search'. */
      var stoComposing = false;
      search.addEventListener('compositionstart', function () { stoComposing = true; });
      search.addEventListener('compositionend', function () { stoComposing = false; state.storeQ96 = search.value; renderList(); });
      search.addEventListener('input', function (e) { state.storeQ96 = search.value; if (stoComposing || e.isComposing) return; renderList(); });
      search.addEventListener('search', function () { if (!stoComposing) { state.storeQ96 = search.value; renderList(); } });
      catSel.addEventListener('change', function () { state.storeCat96 = catSel.value || ''; renderList(); });
      box.append(search, catSel, cartBox, list, ordersBox);
      renderCart();
      renderList();
      api('/api/store/orders').then(function (or) {
        /* loopnight79: a failed orders load claimed "no orders"
           (HTTP) or vanished (network). */
        if (or.status !== 200 || !or.json || !Array.isArray(or.json.orders)) throw new Error('orders ' + or.status);
        var orders = or.json.orders;
        var c = h('div', 'card');
        c.appendChild(h('b', '', L.storeMyOrders || 'My orders'));
        if (!orders.length) c.appendChild(h('div', 'mut small', L.storeNoOrders || ''));
        orders.forEach(function (o) {
          /* loop79: raw status enum (pending_payment/fulfill_error/…)
             in every language; the chat order card already shows the
             server's localized statusLabel for the same orders. */
          var stWord79 = o.statusLabel || L['ordSt79_' + o.status]
            || L['ordSt79_' + ({ canceled: 'cancelled' }[o.status] || '')] || o.status;
          c.appendChild(h('div', 'small', o.orderNo + ' · ' + o.product + ' · ' + priceText75(o.amount, o.currency) +
            ' · ' + stWord79 + ' · ' + fmtTime(o.createdAt)));
        });
        ordersBox.appendChild(c);
      }).catch(function () {
        var c = h('div', 'card');
        c.appendChild(h('b', '', L.storeMyOrders || 'My orders'));
        c.appendChild(stateLine('error', L.filesLoadFail, function () { renderStore(); })); /* loop157 */
        ordersBox.appendChild(c);
      });
    }).catch(function () { box.appendChild(stateLine('error', L.filesLoadFail, function () { renderStore(); })); }); /* loop157 */
  }
  function renderMine() {
    var gen = ++tabGen;
    var m = clearMain();
    m.appendChild(h('h2', '', L.mineT));
    api('/tg/status').then(function (r) {
      if (gen !== tabGen) return; /* loopnight80: stale status must not overwrite user/prefs */
      /* loopnight79: a failed status load painted a blank account
         as "not bound"; network failure left the page empty. */
      if (r.status !== 200 || !r.json) throw new Error('status ' + r.status);
      var info = r.json;
      state.user = info.user || state.user;
      state.prefs = info.prefs || state.prefs;
      var u = info.user || {};
      var acc = h('div', 'card');
      acc.appendChild(h('h2', '', L.acctT));
      acc.appendChild(h('p', '', u.name || u.email || ''));
      acc.appendChild(h('p', 'mut small', L.emailWord + ': ' + (u.email || '') + (u.id ? ' · #' + u.id : '')));
      m.appendChild(acc);

      var tgCard = h('div', 'card');
      tgCard.appendChild(h('h2', '', info.bound ? L.tgBound : L.tgUnbound));
      if (info.tgUsername) tgCard.appendChild(h('p', 'mut small', '@' + info.tgUsername));
      if (info.bound) {
        var armed = false;
        var ub = actionBtn(L.unbindBtn, function () {
          if (!armed) { armed = true; ub.textContent = L.unbindConfirm; return; }
          /* loopnight79: unbind reloaded on any answer — a failed
             unbind looked done until the reload showed bound. */
          ub.disabled = true;
          api('/tg/unbind', { method: 'POST', body: {} }).then(function (r) {
            if (r.status === 200 || r.status === 204) { location.reload(); return; }
            ub.disabled = false; armed = false; ub.textContent = L.unbindBtn; errRetry157(L.sendFailed, function () { if (!ub.disabled) { armed = true; ub.textContent = L.unbindConfirm; ub.click(); } }); /* loop157 */
          }).catch(function () { ub.disabled = false; armed = false; ub.textContent = L.unbindBtn; errRetry157(L.sendFailed, function () { if (!ub.disabled) { armed = true; ub.textContent = L.unbindConfirm; ub.click(); } }); });
        }, 'danger');
        var row = h('div', 'btnrow'); row.appendChild(ub);
        tgCard.appendChild(row);
      }
      if (info.botConfigured === false) tgCard.appendChild(h('p', 'mut small', L.botOff));
      m.appendChild(tgCard);

      var np = h('div', 'card');
      np.appendChild(h('h2', '', L.prefsT));
      var prefs = state.prefs || { approval: true, done: true, failed: true };
      [['approval', L.prefApproval], ['done', L.prefDone], ['failed', L.prefFailed]].forEach(function (pair) {
        var rowS = h('div', 'switch');
        rowS.appendChild(h('span', '', pair[1]));
        var swb = h('button', 'sw' + (prefs[pair[0]] ? ' on' : ''));
        swb.type = 'button';
        swb.setAttribute('role', 'switch'); /* loopnight59 */
        swb.setAttribute('aria-checked', prefs[pair[0]] ? 'true' : 'false');
        swb.setAttribute('aria-label', pair[1]);
        swb.addEventListener('click', function () {
          /* loopnight77: prefs only updates on success, so a rapid
             double-tap computed the same next twice (toggle twice
             in intent, once in effect), and a failed save was
             silent — the switch just never moved. Disable in
             flight and say when it did not save. */
          if (swb.disabled) return; swb.disabled = true;
          var next = {};
          next[pair[0]] = !prefs[pair[0]];
          api('/tg/prefs', { method: 'POST', body: next }).then(function (rr) {
            swb.disabled = false;
            if (rr.json && rr.json.prefs) {
              state.prefs = rr.json.prefs; prefs = rr.json.prefs;
              swb.classList.toggle('on', !!prefs[pair[0]]);
              swb.setAttribute('aria-checked', prefs[pair[0]] ? 'true' : 'false'); /* loopnight59 */
              toast(L.prefSaved);
            } else errRetry157(L.prefSaveFailed || 'Could not save. Please retry.', function () { swb.click(); }); /* loop157 */
          }).catch(function () { swb.disabled = false; errRetry157(L.prefSaveFailed || 'Could not save. Please retry.', function () { swb.click(); }); });
        });
        rowS.appendChild(swb);
        np.appendChild(rowS);
      });
      m.appendChild(np);

      var usage = h('div', 'card');
      usage.appendChild(h('h2', '', L.usageT));
      var usageBody = h('div', 'mut small'); usageBody.appendChild(stateLine('loading', L.loading, function () { switchTab('mine'); })); /* loop108 */
      usage.appendChild(usageBody);
      usage.appendChild(h('p', 'mut tiny', L.usageNote));
      m.appendChild(usage);
      api('/api/sessions').then(function (sr) {
        if (sr.status !== 200 || !sr.json || !Array.isArray(sr.json.sessions)) throw new Error('sessions ' + sr.status); /* loopnight79: not zero usage */
        return aggregateUsage(sr.json.sessions, 8);
      }).then(function (agg) {
        if (!agg) throw new Error('usage legs failed'); /* loopnight79 */
        usageBody.textContent =
          L.usageCalls + ' ' + cnt77(agg.calls) + ' · ' + L.usageIn + ' ' + cnt77(agg.inT) +
          ' · ' + L.usageOut + ' ' + cnt77(agg.outT) + ' · ' + L.usageCost + ' $' + (isFinite(agg.cost) ? agg.cost.toLocaleString(document.documentElement.lang || undefined, { minimumFractionDigits: 4, maximumFractionDigits: 4 }) : '—');
      }).catch(function () { usageBody.textContent = ''; usageBody.appendChild(stateLine('error', L.healthOff, function () { switchTab('mine') /* liveturn1 audit: retry dead entry */; })); }); /* loopnight90 */

      var ap = h('div', 'card');
      ap.appendChild(h('h2', '', L.appearT));
      var themeRow = h('div', 'switch');
      themeRow.appendChild(h('span', '', L.themeWord));
      var tseg = h('div', 'seg'); tseg.style.minWidth = 'min(150px,100%)'; /* loopnight100 */
      var tLight = h('button', state.theme === 'light' ? 'on' : '', L.themeLight); tLight.type = 'button'; tLight.setAttribute('data-mini-theme', 'light');
      var tDark = h('button', state.theme === 'dark' ? 'on' : '', L.themeDark); tDark.type = 'button'; tDark.setAttribute('data-mini-theme', 'dark');
      tLight.setAttribute('aria-pressed', state.theme === 'light' ? 'true' : 'false'); /* loopnight59 */
      tDark.setAttribute('aria-pressed', state.theme === 'dark' ? 'true' : 'false');
      var setTheme = function (t) {
        try { localStorage.setItem('bw-theme', t); } catch (e) {} /* loopnight12 */
        applyTheme82(t, true); /* loopnight82: explicit wins over TG/system follow */
        mirrorSettings();
      };
      tLight.addEventListener('click', function () { setTheme('light'); });
      tDark.addEventListener('click', function () { setTheme('dark'); });
      tseg.appendChild(tLight); tseg.appendChild(tDark);
      themeRow.appendChild(tseg);
      ap.appendChild(themeRow);
      var compRow = h('div', 'switch');
      compRow.appendChild(h('span', '', L.compactWord));
      var csw = h('button', 'sw' + (state.compact ? ' on' : ''));
      csw.type = 'button';
      /* loopnight59: this switch had no accessible name at all. */
      csw.setAttribute('role', 'switch');
      csw.setAttribute('aria-checked', state.compact ? 'true' : 'false');
      csw.setAttribute('aria-label', L.compactWord);
      csw.addEventListener('click', function () {
        state.compact = !state.compact;
        try { localStorage.setItem('bw-compact', state.compact ? '1' : '0'); } catch (e) {} /* loopnight12 */
        csw.classList.toggle('on', state.compact);
        csw.setAttribute('aria-checked', state.compact ? 'true' : 'false'); /* loopnight59 */
        mirrorSettings();
      });
      compRow.appendChild(csw);
      ap.appendChild(compRow);
      m.appendChild(ap);

      var lg = h('div', 'card');
      lg.appendChild(h('h2', '', L.langWord));
      (BW.langs || []).forEach(function (item) {
        var rowL = h('div', 'row');
        rowL.appendChild(h('span', 'grow', item.name));
        if (item.code === BW.lang) rowL.appendChild(h('span', 'count', '✓'));
        rowL.style.cursor = 'pointer';
        /* loopnight59: same mouse-only div; current language was a
           bare check glyph with no state exposed either. */
        rowL.setAttribute('role', 'button'); rowL.setAttribute('tabindex', '0');
        if (item.code === BW.lang) rowL.setAttribute('aria-current', 'true');
        var goLang73 = function () { /* loop73: keep path/query, return to this tab */
          var qs = new URLSearchParams(location.search); qs.set('lang', item.code);
          location.href = location.pathname + '?' + qs.toString() + '#' + (state.tab || 'mine');
        };
        rowL.addEventListener('click', goLang73);
        rowL.addEventListener('keydown', function (e) {
          if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); goLang73(); } /* loop121 */
        });
        lg.appendChild(rowL);
      });
      m.appendChild(lg);

      var web = h('div', 'card');
      var wrow = h('div', 'btnrow');
      wrow.appendChild(openWebBtn(BW.links && BW.links.chat));
      wrow.appendChild(openWebBtn(BW.links && BW.links.auth));
      web.appendChild(wrow);
      web.appendChild(h('p', 'mut tiny', 'Bot Work · Mini App v1'));
      m.appendChild(web);
    }).catch(function () {
      if (state.tab !== 'mine' || gen !== tabGen) return;
      m.appendChild(h('p', 'mut', L.healthOff));
      m.appendChild(actionBtn(L.retry, function () { renderMine(); }));
    });
  }
  // Appearance mirroring writes the framework /settings partition (the most recent session; with no session it is stored locally only; design section P5 policy)
  function mirrorSettings() {
    api('/api/sessions').then(function (r) {
      var list = (r.json && r.json.sessions) || [];
      if (!list.length) return;
      api('/api/sessions/' + encodeURIComponent(list[0].id) + '/state', {
        method: 'POST',
        body: { patch: [
          { op: 'add', path: '/settings/theme', value: state.theme },
          { op: 'add', path: '/settings/compact', value: state.compact },
        ] },
      }).catch(function () { /* a mirroring failure does not disturb: the local preference is already in effect */ });
    }).catch(function () { /* same as above */ });
  }

  /* loopnight52: only visibility woke this surface — regaining
     network while staring at it left tasks/badge stale until the
     15s/60s polls. Online wakes the same way (agent-chat/e2ee/
     phase69 already do). */
  function wakeMini() {
    if (document.hidden) return;
    if (state.tab === 'tasks' && state.curSession) loadSessionState(state.curSession);
    refreshBadge();
  }
  document.addEventListener('visibilitychange', wakeMini);
  window.addEventListener('online', wakeMini);
  /* loopnight70: bfcache restore fires neither — wake there too. */
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) wakeMini(); });

  boot();
})();
