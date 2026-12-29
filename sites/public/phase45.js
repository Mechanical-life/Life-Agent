/* BotWork Phase 4/5 surfaces (2026-12-13): resident tasks/watchers,
 * Projects, knowledge base, visual flow orchestration + multi-agent
 * templates, channel/connector catalogs. Standalone module beside
 * phase1a.js; talks only to the hosted gateway. Self-drawn SVG icons,
 * no emoji, no external links (everything stays in-app). */
(function () {
  'use strict';
  if (!window.BW_HOSTED) return;
  var S = window.BW_CHAT || {};
  function t(k, fb) { return S[k] || fb || k; }
  function tpl(str, vars) {
    return String(str || '').replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
  }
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
  function el(tag, cls, text) {
    var d = document.createElement(tag);
    if (tag === 'button') d.type = 'button'; /* loopnight86: implicit submit */
    if (cls) d.className = cls;
    if (text != null) d.textContent = text;
    return d;
  }
  function csrf() {
    var m = document.querySelector('meta[name="bw-csrf"]');
    return m ? m.getAttribute('content') || '' : '';
  }
  function api(path, opts) {
    opts = opts || {}; /* loopcont34: GET empty/5xx/network retry via opts._try34 */
    var method = opts.method || 'GET';
    /* loopnight9 weak-net: deadline so a hung request reaches
       the surface's failure/retry state instead of spinning. */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctl) setTimeout(function () { try { ctl.abort(); } catch (e) {} }, method === 'GET' ? 30000 : 60000);
    return fetch(path, {
      method: method,
      signal: ctl ? ctl.signal : undefined,
      headers: Object.assign({ 'Content-Type': 'application/json' },
        method !== 'GET' ? { 'X-CSRF-Token': csrf() } : {}),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin',
    }).then(function (res) {
      if (method !== 'GET' && res.ok) {
        var seg = String(path).split('?')[0].split('/').slice(0, 4).join('/');
        if (seg) apiDrop(seg); /* track1 */
      }
      return res.json().catch(function () { return null; }).then(function (j) {
        if (method === 'GET' && (opts._try34 || 0) < 2 && (res.status === 502 || res.status === 503 || res.status === 504 || (res.ok && j == null)))
          return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })).catch(function (e34) { e34._r34 = 1; throw e34; }); });
        if (!res.ok) { var e = new Error((j && j.error) || ('http_' + res.status)); throw e; }
        if (j == null) throw new Error('empty_response'); /* loopcont35: write empty body is not success either */
        return j;
      });
    }).catch(function (e) {
      if (method === 'GET' && (opts._try34 || 0) < 2 && !(e && e._r34) && !(e && e.name === 'AbortError') && !(e && e.message === 'empty_response') && !/^http_\d+$/.test((e && e.message) || ''))
        return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })).catch(function (e34) { e34._r34 = 1; throw e34; }); });
      throw e;
    });
  }

  /* track1: drawer GETs ride the shared SWR cache (agent-chat
     bridge), memory-only (persist:false) — these payloads carry
     user content (memory/projects/orgs) and must not land in
     localStorage. Reopen paints the last rows instantly and
     refreshes behind them (render(true) keeps the paint, no
     skeleton flash); a failed refresh keeps the rows and adds a
     retry tail. Mutations drop their resource prefix. */
  function apiDrop(prefix) {
    var b = window.BwV2Bridge;
    if (b && b.swrDrop) b.swrDrop(prefix);
  }
  function editingIn(root) {
    var ae = document.activeElement;
    return !!(root && ae && root.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || ''));
  }
  function apiGet(path, onFresh) {
    var b = window.BwV2Bridge;
    if (!b || !b.swrJson) return api(path);
    /* loopnight80: background fresh for a tab already left
       re-rendered the current tab; one landing mid-typing rebuilt
       the form under the user's fingers (phase1a mirror). Only the
       asking generation repaints, never over a focused field. */
    var genAtCall = (typeof renderGen !== 'undefined') ? renderGen : 0;
    return b.swrJson(path, { ttl: 30000, persist: false,
      onFresh: function (j) {
        if (typeof renderGen !== 'undefined' && genAtCall !== renderGen) return;
        if (onFresh) onFresh(j);
        else if (typeof drawer !== 'undefined' && drawer && bodyEl && !editingIn(bodyEl) && !form127Dirty()) render(true); /* loop127 */
      },
      onFail: function () {
        if (typeof renderGen !== 'undefined' && genAtCall !== renderGen) return; /* loopnight80: stale fail tail on current tab */
        if (typeof drawer === 'undefined' || !drawer || !bodyEl) return;
        if (bodyEl.querySelector('.bw-stale-fail')) return;
        var tail = el('div', 'bw-stale-fail');
        tail.appendChild(el('p', 'p45-meta', t('p1LoadFail', 'Could not load. Please retry.')));
        var rb = el('button', 'p45-btn', t('aoRetry', 'Retry')); rb.type = 'button';
        rb.addEventListener('click', function () { tail.remove(); render(true); });
        tail.appendChild(rb);
        bodyEl.appendChild(tail);
      } });
  }
  function botId() {
    if (window.BW_ACTIVE_BOT) return String(window.BW_ACTIVE_BOT);
    try {
      var uid = String(window.BW_USER || '');
      var raw = localStorage.getItem('bw-bots-v2' + (uid && uid !== 'anon' ? '@u' + uid : ''));
      var store = raw ? JSON.parse(raw) : null;
      if (store && store.activeBot) return String(store.activeBot);
    } catch (e) { /* fall through */ }
    return '';
  }
  function q() { return '?bot=' + encodeURIComponent(botId()); }
  // U7: enum values (kind/status/tier/...) through dictionary keys;
  // unknown values stay raw, never invented.
  function enumLabel(map, v) {
    if (v == null || v === '') return '';
    return t(map[v] || '', String(v));
  }
  /* loopnight76: BwUi missing (ui.js failed to load) made every
     toast a silent no-op — failures looked like nothing happened.
     MiniApp-toast miniature: one live bar, identical refresh. */
  var fbToast76 = null, fbToastT76 = 0, fbDismiss106_76 = null, fbDeadline106_76 = 0, fbPageshow106_76 = 0; /* loop106 */
  function toastFallback76(m, opts) { /* loop106: ui.js-absent miniature of the ui.js toast contract — was bottom-anchored, auto-vanished err/action in 5.2-8s with no close, ignored timeout/sub/alt/onDismiss (76 family) and silently swallowed a replaced bar's onDismiss. Now: top like the real stack, plain 5s / receipt 1.1s, err/action stay until close/action unless opts.timeout, x always, wall deadline reconciled on bfcache restore. */
    if (!m) return;
    opts = opts || {};
    if (fbDismiss106_76) fbDismiss106_76();
    if (!fbToast76 || !document.contains(fbToast76)) {
      fbToast76 = document.createElement('div');
      (document.body || document.documentElement).appendChild(fbToast76);
    }
    var bar106 = fbToast76;
    bar106.setAttribute('role', opts.err ? 'alert' : 'status');
    bar106.setAttribute('aria-live', opts.err ? 'assertive' : 'polite');
    bar106.style.cssText = 'position:fixed;left:16px;right:16px;top:calc(var(--bw-top-reserve,118px) + 8px);z-index:300;padding:10px 14px;border-radius:14px;background:var(--card,#fff);color:var(--ink,#111);border:1px solid ' + (opts.err ? 'var(--bad,#b3261e)' : 'var(--line,#ddd)') + ';border-inline-start:' + (opts.err ? '4px' : '1px') + ' solid ' + (opts.err ? 'var(--bad,#b3261e)' : 'var(--line,#ddd)') + ';text-align:center;pointer-events:auto;max-width:560px;margin:0 auto;font-size:14px';
    bar106.textContent = '';
    var tx106 = document.createElement('span'); tx106.textContent = (opts.receipt ? '✓ ' : '') + m; bar106.appendChild(tx106);
    if (opts.sub) { var sub106 = document.createElement('small'); sub106.style.cssText = 'display:block;font-size:12.5px;opacity:.78;margin-top:2px'; sub106.textContent = opts.sub; bar106.appendChild(sub106); }
    var onDismiss106 = opts.onDismiss || null;
    function dismiss106() {
      if (fbDismiss106_76 !== dismiss106) return;
      fbDismiss106_76 = null; fbDeadline106_76 = 0;
      clearTimeout(fbToastT76); bar106.remove(); if (fbToast76 === bar106) fbToast76 = null;
      if (onDismiss106) { try { onDismiss106(); } catch (e) {} }
    }
    fbDismiss106_76 = dismiss106;
    function btn106(label, fn) {
      var b106 = document.createElement('button'); b106.type = 'button'; b106.textContent = label;
      b106.style.cssText = 'display:inline-block;margin-inline-start:10px;min-height:44px;padding:6px 10px;background:none;border:0;color:var(--accent,#2563eb);font:inherit;font-weight:700;cursor:pointer';
      b106.addEventListener('click', function () { dismiss106(); if (fn) fn(); });
      bar106.appendChild(b106);
    }
    if (opts.actionLabel && opts.onAction) btn106(opts.actionLabel, opts.onAction);
    if (opts.altLabel && opts.onAlt) btn106(opts.altLabel, opts.onAlt);
    if (!opts.receipt) {
      var x106 = document.createElement('button'); x106.type = 'button'; x106.textContent = '✕';
      x106.setAttribute('aria-label', t('closeB', 'Close'));
      x106.style.cssText = 'display:inline-block;margin-inline-start:6px;min-width:44px;min-height:44px;padding:6px;background:none;border:0;color:inherit;opacity:.7;font:inherit;cursor:pointer';
      x106.addEventListener('click', dismiss106);
      bar106.appendChild(x106);
    }
    var ms106 = opts.timeout || (!opts.actionLabel && !opts.altLabel && !opts.err ? (opts.receipt ? 1100 : 5000) : 0);
    function arm106(ms) { clearTimeout(fbToastT76); fbDeadline106_76 = ms ? Date.now() + ms : 0; if (ms) fbToastT76 = setTimeout(dismiss106, ms); }
    arm106(ms106);
    if (ms106 && !opts.timeout) {
      var left106 = 0;
      var pause106 = function () { if (fbDeadline106_76) { left106 = Math.max(0, fbDeadline106_76 - Date.now()); clearTimeout(fbToastT76); fbDeadline106_76 = 0; } };
      var resume106 = function () { if (left106) { arm106(left106); left106 = 0; } };
      bar106.addEventListener('mouseenter', pause106);
      bar106.addEventListener('mouseleave', resume106);
      bar106.addEventListener('focusin', pause106);
      bar106.addEventListener('focusout', function (ev) { if (!bar106.contains(ev.relatedTarget)) resume106(); });
    }
    if (!fbPageshow106_76) {
      fbPageshow106_76 = 1;
      window.addEventListener('pageshow', function (ev) {
        if (!ev.persisted || !fbDeadline106_76) return;
        var left106 = fbDeadline106_76 - Date.now();
        if (left106 <= 0) { if (fbDismiss106_76) fbDismiss106_76(); }
        else { clearTimeout(fbToastT76); fbToastT76 = setTimeout(function () { if (fbDismiss106_76) fbDismiss106_76(); }, left106); }
      });
    }
  }
  function toast(m, opts) { if (window.BwUi && BwUi.toast) BwUi.toast(m, opts); else toastFallback76(m, opts); } /* loop147: opts were swallowed — err/action lost (146 root, same class) */
  /* loop159: failure toast with the working retry — replays only
     the unfinished part with captured input; a failed retry
     re-offers itself instead of going bare. */
  function errRetry159(msg, retryFn) {
    toast(msg, { err: true, actionLabel: t('aoRetry', 'Retry'), onAction: function () {
      Promise.resolve().then(retryFn).catch(function () { errRetry159(msg, retryFn); });
    } });
  }
  function ask(msg, danger) {
    return window.BwUi && BwUi.confirm
      ? BwUi.confirm({ title: msg, danger: !!danger })
      : Promise.resolve(window.confirm(msg)); /* loopnight91 */
  }
  function askText(title, value, multiline) {
    return window.BwUi && BwUi.prompt
      ? BwUi.prompt({ title: title, value: value || '', multiline: !!multiline })
      : window.BwPromptFallback150 ? BwPromptFallback150({ title: title, value: value || '', multiline: !!multiline })
      : Promise.resolve(window.prompt(title, value || '')); /* loop150: was null = dead button */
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
  function fmtTime(at) { /* loop80: was default toLocaleString (seconds) */
    var d = bwTs102(at);
    if (!at || isNaN(d.getTime())) return '';
    var o80 = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) o80.year = 'numeric';
    return d.toLocaleString(document.documentElement.lang || undefined, o80);
  }

  var ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="5" cy="6" r="2.4"/><circle cx="19" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M7.2 7.2 10.4 15.8M16.8 7.2 13.6 15.8M7.4 6h9.2"/></svg>';
  var css = [
    '.p45-scrim{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.35)}',
    '.p45-drawer{position:fixed;top:0;right:0;bottom:0;width:min(460px,94vw);z-index:91;background:var(--bg-soft,var(--card,#fff));color:var(--ink,#111);box-shadow:-16px 0 48px rgba(0,0,0,.32);border-inline-start:1px solid var(--line,#ddd);display:flex;flex-direction:column}',
    '[dir=rtl] .p45-drawer{right:auto;left:0;box-shadow:12px 0 40px rgba(0,0,0,.25)}',
    '.p45-hd{display:flex;align-items:center;gap:8px;padding:14px 16px 6px}',
    '.p45-hd h2{font-size:19px;font-weight:700;letter-spacing:-.01em;margin:0;flex:1}',
    '.p45-hd{flex-wrap:wrap}',
    '.p45-hd .p45-btn{flex:none;padding:7px 10px}',
    '.p45-hd h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '.p45-tabs{display:flex;gap:6px;padding:8px 16px 0;flex-wrap:wrap}',
    '.p45-tab{border:1px solid var(--line,#ddd);background:var(--chip,transparent);color:var(--ink-2,inherit);border-radius:999px;padding:7px 14px;cursor:pointer;font-size:13px;font-weight:600;transition:background .18s,color .18s}',
    '.p45-tab.on{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p45-body{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:14px 16px calc(120px + env(safe-area-inset-bottom,0px));flex:1;scroll-padding-bottom:120px}',
    '.p45-card{border:1px solid var(--line,#e3e3e3);border-radius:18px;padding:14px 16px;margin:10px 0;background:var(--card,#fff);box-shadow:0 1px 2px rgba(0,0,0,.04)}',
    '.p45-card-t{font-weight:650;font-size:15px;line-height:1.45}',
    '.p45-meta{font-size:12px;opacity:.72;margin-top:3px;white-space:pre-wrap;word-break:break-word}',
    '.p45-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center}',
    '.p45-btn{border:1px solid var(--line,#ddd);background:var(--chip,transparent);color:inherit;border-radius:999px;padding:7px 14px;cursor:pointer;font-size:13px;font-weight:600;min-height:36px}',
    '.p45-btn.primary{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p45-btn:disabled{opacity:.5;cursor:default}',
    '.p45-inp{width:100%;box-sizing:border-box;border:1px solid var(--line,#ddd);border-radius:14px;padding:11px 13px;background:var(--field,transparent);color:inherit;margin:5px 0;font-size:14px;outline:none}',
    '.p45-sec{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-3,inherit);margin:20px 2px 6px}',
    '.p45-btn.big{min-height:48px;padding:10px 16px}',
    '.p45-btn.grow{flex:1}',
    '.p45-card-head{display:flex;align-items:flex-start;gap:8px}',
    '.p45-card-head .p45-card-t{flex:1;min-width:0;overflow-wrap:anywhere}',
    '.p45-chip{flex:0 1 auto;min-width:0;overflow-wrap:anywhere;text-align:center;font-size:12px;font-weight:650;line-height:1.35;padding:4px 10px;border-radius:999px;border:1px solid var(--line,#ddd);color:var(--ink-2,inherit);background:var(--chip,transparent);white-space:normal}',
    '.p45-chip.is-running,.p45-chip.is-approval{color:var(--ink,#111);border-color:var(--ink-3,#999)}',
    '.p45-chip.is-failed{color:var(--danger,#b3261e);border-color:var(--danger,#b3261e)}',
    '.p45-sess-sec{margin:14px 0 4px}',
    '.p45-sess{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;min-height:48px;padding:8px 10px;margin:4px 0;border:1px solid var(--line,#e3e3e3);border-radius:14px;background:var(--chip,transparent);color:inherit;font-size:14px;text-align:start;cursor:pointer}',
    '.p45-sess.is-off{cursor:default;opacity:.85;flex-direction:column;align-items:flex-start;gap:2px}',
    '.p45-sess.is-off .p45-sess-t{white-space:normal}',
    '.p45-sess-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}',
    '.p45-sess-note{font-size:12px;opacity:.75}',
    '.p45-pickrow{margin:2px 0 6px}',
    '.p45-pick{min-height:48px;padding:10px 16px;border-radius:999px;border:1px solid var(--line,#ddd);background:var(--chip,transparent);color:inherit;font-size:14px;font-weight:600;cursor:pointer;max-width:100%;overflow-wrap:anywhere}',
    '.p45-pick.on{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p45-graph{position:relative;border:1px dashed var(--line,#ccc);border-radius:12px;min-height:120px;margin:8px 0;overflow:auto}',
    '.p45-node{position:absolute;transform:translate(-0%,-0%);border:1.5px solid var(--accent,#2563eb);border-radius:10px;padding:5px 9px;font-size:12px;background:var(--card,#fff);max-width:150px}',
    '.p45-node.human{border-style:dashed}.p45-node.condition{border-radius:999px}',
  '.p45-drawer input,.p45-drawer select,.p45-drawer textarea{max-width:100%}','@media (max-width:720px){.p45-drawer{width:100%;border-inline-start:0}}',].join('');
  var style = el('style'); style.textContent = css; document.head.appendChild(style);

  var drawer = null, bodyEl = null, titleEl = null, curTab = 'tasks';
  var TABS = [['tasks', 'p45Tasks'], ['projects', 'p45Projects'], ['kb', 'p45Kb'], ['flow', 'p45Flow'], ['channels', 'p45Channels']];
  var a11yRelease = null, syncTabs = null;
  /* loop127: this drawer had no poller -- every tab was a fetch-time
     snapshot (phase1a loop125/126 class, registered there). Per-leg
     signatures, null = unknown/error paint (poll success against
     null repaints = recovery; poll failure skips the leg).
     Bot-scoped signatures carry the bot id. */
  var sig127 = { tasks: null, projects: null, kb: null, flows: null,
    templates: null, channels: null, catalog: null };
  function sigAuto127(list, bot) {
    return (bot || '') + '#' + (list || []).map(function (a) {
      return [(a && a.id) || '', (a && a.name) || '', a && a.enabled ? 1 : 0,
        (a && a.nextRunAt) || '', a && a.requiresApproval ? 1 : 0,
        (a && a.trigger && a.trigger.type) || '', (a && a.prompt) || ''].join(':');
    }).join('|');
  }
  function sigProj127(list, bot) {
    return (bot || '') + '#' + (list || []).map(function (p) {
      p = p || {};
      return [p.id || '', p.name || '',
        p.materialsCount == null ? '' : p.materialsCount,
        p.materialCount == null ? '' : p.materialCount,
        p.sessionsCount == null ? '' : p.sessionsCount,
        p.sessionCount == null ? '' : p.sessionCount,
        (p.materials || []).length, (p.sessionIds || []).join(',')].join(':');
    }).join('|');
  }
  function sigKb127(list, bot) {
    return (bot || '') + '#' + (list || []).map(function (d) {
      d = d || {};
      return [d.id || '', d.name || '', d.format || '', d.status || '',
        d.pages || 0, d.chunkCount || 0, d.scope || '',
        d.expiresAt || ''].join(':');
    }).join('|');
  }
  function sigFlow127(list) {
    return (list || []).map(function (f) {
      f = f || {};
      return JSON.stringify([f.id || '', f.name || '', f.nameKey || '',
        f.enabled ? 1 : 0, f.estimate || null, f.budgetCap == null ? '' : f.budgetCap,
        f.nodes || [], f.edges || [], f.order || []]);
    }).join('|');
  }
  function sigChan127(list) {
    return (list || []).map(function (c) {
      return [(c && c.id) || '', (c && c.nameKey) || '',
        c && c.configured ? 1 : 0, (c && c.noteKey) || ''].join(':');
    }).join('|');
  }
  function sigCatalog127(j) {
    j = j || {};
    return sigChan127(j.builtin) + '#' + (j.mcpPresets || []).map(function (p) {
      return (p && p.name) || '';
    }).join('|');
  }
  /* loop342: projects list strict proof (loop341 residual).
     The count leg was proven in spaces.js, but this list surface
     still painted j.projects || [] as fact: {} / ok:false / error
     bodies became the proven empty state, null/{}/duplicate rows,
     object/empty/over-80/bidi names and string/negative/float/
     over-cap counts were coerced onto cards (cnt124, name||id,
     materials/sessionIds length fallbacks), >50 rows over the
     per-owner cap painted whole, the poll leg adopted a corrupt
     table's signature and dropped the SWR entry, a bot switch
     mid-flight painted the old bot's rows under the new bot's
     signature with row actions dispatching to the new bot, detail
     hydration trusted any sessionIds array (wrong-project detail
     included), edit prefill trusted detail name/instructions,
     and create/delete/note/edit receipts were any 2xx JSON (a
     corrupt create id rode into the goal-material path and the
     chat bridge; the idempotency key was cleared before the id
     was even checked, so a retry minted a duplicate). Server
     shape (framework faces + faces-views via gateway
     deepCleanRead): GET list {projects: summary[] sorted
     updatedAt desc then createdAt desc, counts:{total:length}},
     row {id,name,materialsCount,sessionsCount,createdAt,
     updatedAt}; detail {project:{...summary,instructions<=4000,
     materials[{id,kind,...}] length=materialsCount,
     sessionIds[] unique length=sessionsCount}}; create
     {project:detail, deduped?:true}; delete {deleted:true,
     sessionsDetached, materialsRemoved}; note {material:{id,
     kind:'note',title,text,createdAt,updatedAt}, project:detail
     containing it}; caps PROJECTS_PER_OWNER=50,
     PROJECT_MATERIALS_CAP=100, name cleaned <=80, id
     gateway-addressable [A-Za-z0-9_-]{1,80}. Unknown is not
     empty: a corrupt table throws into render()'s existing
     failure face (last good paint kept, error+retry cold), the
     poll leg skips it (no signature adoption, no SWR drop), and
     unproven receipts never toast/forget/render as success.
     Zero new copy keys. */
  function bwCnt342(v) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v
      && v >= 0 && v <= 9007199254740991;
  }
  function bwTs342(v) { return bwCnt342(v) && v > 0 && v <= Date.now() + 60000; }
  function bwProjRow342(p) {
    if (!p || typeof p !== 'object' || Array.isArray(p)) return null;
    if (typeof p.id !== 'string'
        || !/^[A-Za-z0-9_-]{1,80}$/.test(p.id)) return null;
    if (typeof p.name !== 'string' || !p.name.trim() || p.name.length > 80
        || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(p.name))
      return null;
    if (!bwCnt342(p.materialsCount) || p.materialsCount > 100) return null;
    if (!bwCnt342(p.sessionsCount)) return null;
    if (!bwTs342(p.createdAt) || !bwTs342(p.updatedAt)
        || p.updatedAt < p.createdAt) return null;
    return { id: p.id, name: p.name,
      materialsCount: p.materialsCount, sessionsCount: p.sessionsCount,
      createdAt: p.createdAt, updatedAt: p.updatedAt };
  }
  function bwProjects342(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.projects) || j.projects.length > 50) return null;
    var c342 = j.counts;
    if (!c342 || typeof c342 !== 'object' || Array.isArray(c342)
        || !bwCnt342(c342.total) || c342.total !== j.projects.length)
      return null;
    var ids342 = {}, rows342 = [];
    var prevUpd342 = Infinity, prevCre342 = Infinity;
    for (var i342 = 0; i342 < j.projects.length; i342++) {
      var row342 = bwProjRow342(j.projects[i342]);
      if (!row342 || ids342[row342.id]) return null;
      if (row342.updatedAt > prevUpd342
          || (row342.updatedAt === prevUpd342
            && row342.createdAt > prevCre342)) return null;
      ids342[row342.id] = 1;
      prevUpd342 = row342.updatedAt;
      prevCre342 = row342.createdAt;
      rows342.push(row342);
    }
    return rows342;
  }
  function bwProjDetail342(resp, expectId342) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp)
        || resp.error) return null;
    if (resp.ok !== undefined && resp.ok !== true) return null;
    var p342 = resp.project;
    var row342 = bwProjRow342(p342);
    if (!row342 || (expectId342 && row342.id !== expectId342)) return null;
    if (typeof p342.instructions !== 'string'
        || p342.instructions.length > 4000) return null;
    if (!Array.isArray(p342.materials)
        || p342.materials.length !== row342.materialsCount) return null;
    var matIds342 = {}, mats342 = [];
    for (var m342 = 0; m342 < p342.materials.length; m342++) {
      var mat342 = p342.materials[m342];
      if (!mat342 || typeof mat342 !== 'object' || Array.isArray(mat342)
          || typeof mat342.id !== 'string'
          || !/^[A-Za-z0-9_-]{1,80}$/.test(mat342.id)
          || matIds342[mat342.id]
          || (mat342.kind !== 'note' && mat342.kind !== 'file'))
        return null;
      matIds342[mat342.id] = 1;
      mats342.push({ id: mat342.id, kind: mat342.kind });
    }
    if (!Array.isArray(p342.sessionIds)
        || p342.sessionIds.length !== row342.sessionsCount) return null;
    var sessIds342 = {}, sess342 = [];
    for (var s342 = 0; s342 < p342.sessionIds.length; s342++) {
      var sid342 = p342.sessionIds[s342];
      if (typeof sid342 !== 'string' || !sid342 || sid342.length > 256
          || /[\s\u0000-\u001f\u007f]/.test(sid342) || sessIds342[sid342])
        return null;
      sessIds342[sid342] = 1;
      sess342.push(sid342);
    }
    row342.instructions = p342.instructions;
    row342.materials = mats342;
    row342.sessionIds = sess342;
    return row342;
  }
  function bwProjCreate342(resp) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp))
      return null;
    if (resp.deduped !== undefined && resp.deduped !== true) return null;
    return bwProjDetail342(resp, '');
  }
  function bwProjDelete342(resp) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp)
        || resp.error) return false;
    if (resp.ok !== undefined && resp.ok !== true) return false;
    return resp.deleted === true && bwCnt342(resp.sessionsDetached)
      && bwCnt342(resp.materialsRemoved) && resp.materialsRemoved <= 100;
  }
  function bwProjNote342(resp, expectId342) {
    var detail342 = bwProjDetail342(resp, expectId342);
    if (!detail342) return null;
    var mat342 = resp.material;
    if (!mat342 || typeof mat342 !== 'object' || Array.isArray(mat342)
        || mat342.kind !== 'note' || typeof mat342.id !== 'string'
        || !/^[A-Za-z0-9_-]{1,80}$/.test(mat342.id)) return null;
    if (typeof mat342.title !== 'string' || !mat342.title.trim()
        || mat342.title.length > 80
        || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(mat342.title))
      return null;
    if (typeof mat342.text !== 'string' || !mat342.text.trim()
        || mat342.text.length > 20000) return null;
    if (!bwTs342(mat342.createdAt) || !bwTs342(mat342.updatedAt)
        || mat342.updatedAt < mat342.createdAt) return null;
    var found342 = detail342.materials.some(function (x342) {
      return x342.id === mat342.id && x342.kind === 'note';
    });
    return found342 ? detail342 : null;
  }
  /* loop343: remaining tab list strict proof (loop342 residual:
     tasks/kb/flow/channels). Every leg painted j.x || [] as fact:
     {} / ok:false / error bodies became the proven empty state,
     null/{}/duplicate rows and coerced name/enabled/count/estimate
     fields rode onto cards (a corrupt flow estimate crashed AFTER
     the body was cleared, losing the last good paint), poll legs
     adopted corrupt signatures and dropped SWR entries, a bot
     switch mid-flight painted the old bot's tasks/docs under the
     new bot with row actions dispatching to the new bot, and
     create/pause/delete/ingest/flow receipts were any 2xx JSON (a
     corrupt add-step create receipt still deleted the old flow).
     Server shapes in patch343.py header. Unknown is not empty:
     corrupt throws into render()'s failure face (last good paint
     kept, error+retry cold), poll skips it, unproven receipts
     never render/toast as success. Zero new copy keys. */
  function bwName343(v, max) {
    return typeof v === 'string' && !!v.trim() && v.length <= max
      && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v);
  }
  function bwText343(v, max) {
    return typeof v === 'string' && !!v.trim() && v.length <= max
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v);
  }
  function bwKey343(v) {
    return typeof v === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(v);
  }
  function bwTrig343(t) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
    if (t.type === 'schedule') {
      var sc = t.schedule;
      if (!sc || typeof sc !== 'object' || Array.isArray(sc)) return null;
      if (sc.kind === 'daily'
          && /^([01]\d|2[0-3]):[0-5]\d$/.test(sc.time || ''))
        return { type: 'schedule', schedule: { kind: 'daily', time: sc.time } };
      if (sc.kind === 'once' && bwCnt342(sc.at) && sc.at > 0
          && sc.at <= 253402300799999)
        return { type: 'schedule', schedule: { kind: 'once', at: sc.at } };
      if (sc.kind === 'interval' && bwCnt342(sc.minutes)
          && sc.minutes >= 1 && sc.minutes <= 43200)
        return { type: 'schedule',
          schedule: { kind: 'interval', minutes: sc.minutes } };
      if (sc.kind === 'cron' && typeof sc.expr === 'string'
          && !!sc.expr.trim() && sc.expr.length <= 512
          && !/[\u0000-\u001f\u007f]/.test(sc.expr))
        return { type: 'schedule', schedule: { kind: 'cron', expr: sc.expr } };
      return null;
    }
    if (t.type === 'watch') {
      var tg = t.target;
      if (!tg || typeof tg !== 'object' || Array.isArray(tg)) return null;
      var tgt = null;
      if (tg.kind === 'file' && bwName343(tg.path, 1024))
        tgt = { kind: 'file', path: tg.path };
      else if (tg.kind === 'command' && bwText343(tg.command, 4096))
        tgt = { kind: 'command', command: tg.command };
      else if (tg.kind === 'url' && typeof tg.url === 'string'
          && tg.url.length <= 2048 && /^https?:\/\/[^\s@/]+(?::\d+)?(?:[/?#]\S*)?$/.test(tg.url))
        tgt = { kind: 'url', url: tg.url };
      if (!tgt || !bwCnt342(t.intervalMinutes)
          || t.intervalMinutes < 1 || t.intervalMinutes > 43200)
        return null;
      if (t.reportUnchanged !== undefined
          && typeof t.reportUnchanged !== 'boolean') return null;
      var out343 = { type: 'watch', target: tgt,
        intervalMinutes: t.intervalMinutes };
      if (t.reportUnchanged === true) out343.reportUnchanged = true;
      return out343;
    }
    if (t.type === 'event'
        && (t.event === 'task_completed' || t.event === 'approval_resolved'))
      return { type: 'event', event: t.event };
    if (t.type === 'webhook') return { type: 'webhook' };
    return null;
  }
  function bwAutoRow343(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
    if (typeof x.id !== 'string'
        || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(x.id)) return null;
    if (!bwName343(x.name, 500) || !bwText343(x.prompt, 200000))
      return null;
    if (typeof x.enabled !== 'boolean'
        || typeof x.requiresApproval !== 'boolean') return null;
    var trig = bwTrig343(x.trigger);
    if (!trig) return null;
    if (!bwTs342(x.createdAt)) return null;
    if (x.lastFiredAt !== undefined
        && (!bwTs342(x.lastFiredAt) || x.lastFiredAt < x.createdAt))
      return null;
    if (!('nextRunAt' in x)) return null;
    if (x.nextRunAt !== null
        && (!bwCnt342(x.nextRunAt) || x.nextRunAt <= 0)) return null;
    /* automationView: nextRunAt only for an enabled schedule; an
       unfired once runs at its at, a fired once never again. */
    if ((!x.enabled || trig.type !== 'schedule') && x.nextRunAt !== null)
      return null;
    if (x.enabled && trig.type === 'schedule'
        && trig.schedule.kind === 'once') {
      if (x.lastFiredAt === undefined
          && x.nextRunAt !== trig.schedule.at) return null;
      if (x.lastFiredAt !== undefined && x.nextRunAt !== null) return null;
    }
    if (typeof x.hookConfigured !== 'boolean') return null;
    if (x.credConfigured !== undefined
        && typeof x.credConfigured !== 'boolean') return null;
    if (x.tag !== undefined
        && (typeof x.tag !== 'string'
          || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(x.tag))) return null;
    var row = { id: x.id, name: x.name, prompt: x.prompt, trigger: trig,
      enabled: x.enabled, requiresApproval: x.requiresApproval,
      createdAt: x.createdAt, nextRunAt: x.nextRunAt,
      hookConfigured: x.hookConfigured };
    if (x.lastFiredAt !== undefined) row.lastFiredAt = x.lastFiredAt;
    if (x.credConfigured !== undefined) row.credConfigured = x.credConfigured;
    if (x.tag !== undefined) row.tag = x.tag;
    return row;
  }
  function bwAutos343(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== true) return null; /* gateway stamps ok:true */
    if (!Array.isArray(j.automations) || j.automations.length > 1000)
      return null;
    if (j.records !== undefined
        && (!Array.isArray(j.records) || j.records.length > 1000))
      return null;
    var ids = {}, rows = [];
    for (var i = 0; i < j.automations.length; i++) {
      var row = bwAutoRow343(j.automations[i]);
      if (!row || ids[row.id]) return null;
      ids[row.id] = 1;
      rows.push(row);
    }
    return rows;
  }
  function bwAutoReceipt343(resp, expectId, expectEnabled) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp)
        || resp.error) return null;
    if (resp.ok !== undefined && resp.ok !== true) return null;
    var row = bwAutoRow343(resp.automation);
    if (!row) return null;
    if (expectId && row.id !== expectId) return null;
    if (expectEnabled !== undefined && row.enabled !== expectEnabled)
      return null;
    return row;
  }
  function bwAutoDelete343(resp) {
    return !!resp && typeof resp === 'object' && !Array.isArray(resp)
      && !resp.error && resp.removed === true
      && (resp.ok === undefined || resp.ok === true);
  }
  function bwDocRow343(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    if (typeof d.id !== 'string'
        || !/^[A-Za-z0-9_-]{1,128}$/.test(d.id)) return null;
    if (!bwName343(d.name, 512)) return null;
    if (typeof d.format !== 'string' || !/^[a-z0-9]{0,32}$/.test(d.format))
      return null;
    if (typeof d.engine !== 'string' || !/^[a-z]{0,32}$/.test(d.engine))
      return null;
    if (typeof d.scope !== 'string'
        || !(d.scope === 'general'
          || /^project:[A-Za-z0-9_-]+$/.test(d.scope))) return null;
    if (!bwCnt342(d.pages) || !bwCnt342(d.chunkCount)
        || d.chunkCount > 500 || !bwCnt342(d.totalChars)
        || !bwCnt342(d.sizeBytes)) return null;
    if (d.status !== 'ready' && d.status !== 'failed') return null;
    if (d.status === 'ready' && d.error !== null) return null;
    if (d.status === 'failed'
        && (!bwName343(d.error, 200) || d.chunkCount !== 0)) return null;
    if (!Array.isArray(d.warnings) || d.warnings.length > 50
        || d.warnings.some(function (w) {
          return typeof w !== 'string' || w.length > 1000
            || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(w);
        })) return null;
    if (!bwTs342(d.createdAt)) return null;
    if (d.expiresAt !== null
        && (!bwCnt342(d.expiresAt) || d.expiresAt <= d.createdAt))
      return null;
    if (d.sourceUploadId !== null
        && (typeof d.sourceUploadId !== 'string'
          || !d.sourceUploadId || d.sourceUploadId.length > 160
          || /[\s\u0000-\u001f\u007f]/.test(d.sourceUploadId)))
      return null;
    return { id: d.id, name: d.name, format: d.format, engine: d.engine,
      scope: d.scope, pages: d.pages, chunkCount: d.chunkCount,
      totalChars: d.totalChars, sizeBytes: d.sizeBytes,
      sourceUploadId: d.sourceUploadId, status: d.status, error: d.error,
      warnings: d.warnings.slice(), createdAt: d.createdAt,
      expiresAt: d.expiresAt };
  }
  function bwDocs343(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (j.botId !== undefined
        && (typeof j.botId !== 'string' || !j.botId
          || j.botId.length > 256
          || /[\s\u0000-\u001f\u007f]/.test(j.botId))) return null;
    if (!Array.isArray(j.documents) || j.documents.length > 1000)
      return null;
    var ids = {}, rows = [], prevCre = -1, prevId = '';
    for (var i = 0; i < j.documents.length; i++) {
      var row = bwDocRow343(j.documents[i]);
      if (!row || ids[row.id]) return null;
      /* store order: created_at, id ascending */
      if (row.createdAt < prevCre
          || (row.createdAt === prevCre && row.id < prevId)) return null;
      ids[row.id] = 1;
      prevCre = row.createdAt;
      prevId = row.id;
      rows.push(row);
    }
    return rows;
  }
  function bwDocReceipt343(resp) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp)
        || resp.error) return null;
    if (resp.ok !== undefined && resp.ok !== true) return null;
    var row = bwDocRow343(resp.document);
    return row && row.status === 'ready' ? row : null;
  }
  function bwOkDelete343(resp) {
    return !!resp && typeof resp === 'object' && !Array.isArray(resp)
      && !resp.error && resp.ok === true && resp.deleted === true;
  }
  var BW_NODE_EST343 = { prompt: [8, 40], role: [10, 50],
    human: [0, 0], condition: [0, 0] };
  function bwFlowGraph343(f) {
    if (!Array.isArray(f.nodes) || !f.nodes.length
        || f.nodes.length > 24) return null;
    if (!Array.isArray(f.edges) || f.edges.length > 48) return null;
    if (!bwCnt342(f.budgetCap) || f.budgetCap < 1
        || f.budgetCap > 100000) return null;
    var ids = {}, nodes = [], low = 0, high = 0;
    for (var i = 0; i < f.nodes.length; i++) {
      var n = f.nodes[i];
      if (!n || typeof n !== 'object' || Array.isArray(n)) return null;
      if (typeof n.id !== 'string'
          || !/^[A-Za-z0-9_-]{1,40}$/.test(n.id) || ids[n.id]) return null;
      if (!Object.prototype.hasOwnProperty.call(BW_NODE_EST343, n.type))
        return null;
      if (!bwName343(n.title, 80)) return null;
      if (!bwCnt342(n.x) || n.x > 2000
          || !bwCnt342(n.y) || n.y > 2000) return null;
      var node = { id: n.id, type: n.type, title: n.title,
        x: n.x, y: n.y };
      if (n.type === 'prompt' || n.type === 'role') {
        if (!bwText343(n.prompt, 4000)) return null;
        node.prompt = n.prompt;
      }
      if (n.type === 'role') {
        if (!bwName343(n.role, 40)) return null;
        node.role = n.role;
      }
      if (n.type === 'condition') {
        if (typeof n.contains !== 'string' || n.contains.length > 200
            || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(n.contains))
          return null;
        node.contains = n.contains;
      }
      ids[n.id] = 1;
      low += BW_NODE_EST343[n.type][0];
      high += BW_NODE_EST343[n.type][1];
      nodes.push(node);
    }
    var edges = [], seenEdge = {}, indeg = {}, outEdges = {};
    nodes.forEach(function (n) { indeg[n.id] = 0; outEdges[n.id] = []; });
    for (var e = 0; e < f.edges.length; e++) {
      var ed = f.edges[e];
      if (!ed || typeof ed !== 'object' || Array.isArray(ed)
          || !ids[ed.from] || !ids[ed.to] || ed.from === ed.to)
        return null;
      var ekey = ed.from + '->' + ed.to;
      if (seenEdge[ekey]) return null;
      seenEdge[ekey] = 1;
      indeg[ed.to]++;
      outEdges[ed.from].push(ed.to);
      edges.push({ from: ed.from, to: ed.to });
    }
    var queue = nodes.filter(function (n) { return indeg[n.id] === 0; })
      .map(function (n) { return n.id; });
    var topo = [];
    while (queue.length) {
      var cur = queue.shift();
      topo.push(cur);
      outEdges[cur].forEach(function (nx) {
        if (--indeg[nx] === 0) queue.push(nx);
      });
    }
    if (topo.length !== nodes.length) return null; /* cycle */
    var est = f.estimate;
    if (!est || typeof est !== 'object' || Array.isArray(est)
        || est.low !== low || est.high !== high
        || est.nodes !== nodes.length) return null;
    return { nodes: nodes, edges: edges, budgetCap: f.budgetCap,
      estimate: { low: low, high: high, nodes: nodes.length },
      topo: topo };
  }
  function bwFlowOrder343(order, graph) {
    if (!Array.isArray(order) || order.length !== graph.nodes.length)
      return false;
    var pos = {};
    for (var i = 0; i < order.length; i++) {
      if (typeof order[i] !== 'string' || pos[order[i]] !== undefined
          || !graph.nodes.some(function (n) { return n.id === order[i]; }))
        return false;
      pos[order[i]] = i;
    }
    return graph.edges.every(function (e) {
      return pos[e.from] < pos[e.to];
    });
  }
  function bwFlowRow343(f) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
    if (typeof f.id !== 'string'
        || !/^[A-Za-z0-9_-]{1,64}$/.test(f.id)) return null;
    if (!bwName343(f.name, 80) || typeof f.enabled !== 'boolean')
      return null;
    var graph = bwFlowGraph343(f);
    if (!graph || !bwFlowOrder343(f.order, graph)) return null;
    if (!bwTs342(f.createdAt) || !bwTs342(f.updatedAt)
        || f.updatedAt < f.createdAt) return null;
    return { id: f.id, name: f.name, nodes: graph.nodes,
      edges: graph.edges, order: f.order.slice(),
      estimate: graph.estimate, budgetCap: graph.budgetCap,
      enabled: f.enabled, createdAt: f.createdAt,
      updatedAt: f.updatedAt };
  }
  function bwFlows343(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.flows) || j.flows.length > 100) return null;
    var ids = {}, rows = [], prevUpd = Infinity;
    for (var i = 0; i < j.flows.length; i++) {
      var row = bwFlowRow343(j.flows[i]);
      if (!row || ids[row.id] || row.updatedAt > prevUpd) return null;
      ids[row.id] = 1;
      prevUpd = row.updatedAt;
      rows.push(row);
    }
    return rows;
  }
  function bwTplRow343(t) {
    if (!t || typeof t !== 'object' || Array.isArray(t)) return null;
    if (typeof t.id !== 'string'
        || !/^[A-Za-z0-9_-]{1,64}$/.test(t.id)) return null;
    if (!bwKey343(t.nameKey)) return null;
    var graph = bwFlowGraph343(t);
    if (!graph) return null;
    if (t.order !== undefined && !bwFlowOrder343(t.order, graph))
      return null;
    var row = { id: t.id, nameKey: t.nameKey, nodes: graph.nodes,
      edges: graph.edges, estimate: graph.estimate,
      budgetCap: graph.budgetCap };
    if (t.order !== undefined) row.order = t.order.slice();
    return row;
  }
  function bwTpls343(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.templates) || j.templates.length > 100)
      return null;
    var ids = {}, rows = [];
    for (var i = 0; i < j.templates.length; i++) {
      var row = bwTplRow343(j.templates[i]);
      if (!row || ids[row.id]) return null;
      ids[row.id] = 1;
      rows.push(row);
    }
    return rows;
  }
  function bwFlowReceipt343(resp, expectId, expectEnabled, expectNodes) {
    if (!resp || typeof resp !== 'object' || Array.isArray(resp)
        || resp.error) return null;
    if (resp.ok !== undefined && resp.ok !== true) return null;
    var row = bwFlowRow343(resp.flow);
    if (!row) return null;
    if (expectId && row.id !== expectId) return null;
    if (expectEnabled !== undefined && row.enabled !== expectEnabled)
      return null;
    if (expectNodes !== undefined && row.nodes.length !== expectNodes)
      return null;
    return row;
  }
  function bwChanRow343(c, withDirs) {
    if (!c || typeof c !== 'object' || Array.isArray(c)) return null;
    if (typeof c.id !== 'string'
        || !/^[a-z][a-z0-9_-]{0,63}$/.test(c.id)) return null;
    if (!bwKey343(c.nameKey) || typeof c.configured !== 'boolean')
      return null;
    var row = { id: c.id, nameKey: c.nameKey, configured: c.configured };
    if (withDirs) {
      if (typeof c.inbound !== 'boolean'
          || typeof c.outbound !== 'boolean') return null;
      row.inbound = c.inbound;
      row.outbound = c.outbound;
      if (c.noteKey !== undefined) {
        if (!bwKey343(c.noteKey)) return null;
        row.noteKey = c.noteKey;
      }
    }
    return row;
  }
  function bwChans343(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.channels) || j.channels.length > 64)
      return null;
    var ids = {}, rows = [];
    for (var i = 0; i < j.channels.length; i++) {
      var row = bwChanRow343(j.channels[i], true);
      if (!row || ids[row.id]) return null;
      ids[row.id] = 1;
      rows.push(row);
    }
    return rows;
  }
  function bwCatalog343(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.builtin) || j.builtin.length > 64
        || !Array.isArray(j.mcpPresets) || j.mcpPresets.length > 200)
      return null;
    var ids = {}, builtin = [], presets = [];
    for (var i = 0; i < j.builtin.length; i++) {
      var brow = bwChanRow343(j.builtin[i], false);
      if (!brow || ids[brow.id]) return null;
      ids[brow.id] = 1;
      builtin.push(brow);
    }
    var pids = {};
    for (var p = 0; p < j.mcpPresets.length; p++) {
      var pr = j.mcpPresets[p];
      if (!pr || typeof pr !== 'object' || Array.isArray(pr)) return null;
      if (typeof pr.id !== 'string' || pr.id.length > 128
          || (pr.id && !/^[A-Za-z0-9_-]+$/.test(pr.id))) return null;
      if (pr.id && pids[pr.id]) return null;
      if (!bwName343(pr.name, 120)) return null;
      if (typeof pr.needsCredential !== 'boolean') return null;
      if (typeof pr.authKind !== 'string'
          || !/^[a-z][a-z-]{0,31}$/.test(pr.authKind)) return null;
      if (pr.url !== undefined
          && (typeof pr.url !== 'string' || pr.url.length > 2048
            || /[\s\u0000-\u001f\u007f]/.test(pr.url))) return null;
      if (pr.guideUrl !== undefined
          && (typeof pr.guideUrl !== 'string' || pr.guideUrl.length > 2048
            || /[\s\u0000-\u001f\u007f]/.test(pr.guideUrl))) return null;
      if (pr.restrictedNetwork !== undefined
          && pr.restrictedNetwork !== true) return null;
      if (pr.guideOnly !== undefined && pr.guideOnly !== true) return null;
      if (pr.id) pids[pr.id] = 1;
      var prow343 = { id: pr.id, name: pr.name,
        needsCredential: pr.needsCredential, authKind: pr.authKind };
      if (pr.restrictedNetwork) prow343.restrictedNetwork = true;
      if (pr.guideOnly) prow343.guideOnly = true;
      presets.push(prow343);
    }
    return { builtin: builtin, mcpPresets: presets };
  }
  /* loop130: project detail hydration was outside the poll
     signature (loop127 registration): the list leg only sees
     counts, so a run finishing / an approval arriving / a session
     title changing -- all LOCAL bridge signals (openApprovals,
     isSessionRunning, local messages) -- left the status chip and
     session rows frozen until a count happened to change, and the
     repaint that did come collapsed an expanded "show more" back
     to 20 rows and flashed the chip to "has chats". Cards painted
     by renderProjects register here; each poll tick recomputes
     their local state (zero network) and repaints only a card
     whose signature moved. Expansion and last-known chip state
     are remembered per bot+project so a list repaint neither
     collapses the rows nor flashes the chip. */
  var proj130 = null; /* {bot, cards:[{id,bot,chip,sessBox,fwIds,sig}]} */
  var proj130Open = {}, proj130Last = {};
  function proj130Key(bot, id) { return (bot || '') + '\u0000' + (id || ''); }
  function sigProj130(state, infos) {
    return JSON.stringify([state || '', (infos || []).map(function (i) {
      i = i || {};
      return [i.fwId || '', i.local ? 1 : 0, i.state || '', i.title || ''];
    })]);
  }
  function paintProj130(card) {
    var bridge = window.BwProjectChat;
    var fwIds = card.fwIds || [];
    var state = bridge ? bridge.projectState(card.bot, fwIds) : 'unknown';
    var infos = bridge ? bridge.sessionInfo(card.bot, fwIds)
      : fwIds.map(function (fwId) { return { fwId: fwId, local: false, state: 'unknown', title: '' }; });
    var sig = sigProj130(state, infos);
    if (sig === card.sig) return false; /* unchanged: touch nothing */
    card.sig = sig;
    proj130Last[proj130Key(card.bot, card.id)] = state;
    card.chip.textContent = projStateLabel(state);
    card.chip.className = 'p45-chip is-' + state;
    card.sessBox.textContent = '';
    if (!infos.length) return true;
    card.sessBox.appendChild(el('p', 'p45-sec p45-sess-sec', t('p45ProjChatsTitle', 'Project chats')));
    var open130 = !!proj130Open[proj130Key(card.bot, card.id)];
    (open130 ? infos : infos.slice(0, 20)).forEach(function (info) {
      if (info.local) {
        var sb = el('button', 'p45-sess');
        sb.type = 'button';
        sb.appendChild(el('span', 'p45-sess-t', info.title || t('p45ProjChatsTitle', 'Project chats')));
        sb.appendChild(el('span', 'p45-chip is-' + info.state, projStateLabel(info.state)));
        sb.addEventListener('click', function () {
          if (window.BwProjectChat && window.BwProjectChat.openSession(card.bot, info.fwId, card.id)) closeDrawer();
          else toast(t('p45ProjOtherDevice', 'This chat is not on this device'), { err: true });
        });
        card.sessBox.appendChild(sb);
      } else {
        var sd = el('div', 'p45-sess is-off');
        sd.appendChild(el('span', 'p45-sess-t', t('p45ProjChatsTitle', 'Project chats')));
        sd.appendChild(el('span', 'p45-sess-note',
          t('p45ProjOtherDevice', 'This chat is not on this device, so it cannot open here')));
        card.sessBox.appendChild(sd);
      }
    });
    /* loop124 cap kept: first 20, honest expand (count = rest);
       loop130: expanding is remembered, repaints keep it open. */
    if (!open130 && infos.length > 20) {
      var more130 = btn(t('sessMore', 'Show more') + ' (' + (infos.length - 20) + ')', '', function () {
        proj130Open[proj130Key(card.bot, card.id)] = true;
        card.sig = null;
        paintProj130(card);
      });
      card.sessBox.appendChild(more130);
    }
    return true;
  }
  function refreshProj130() {
    if (!proj130 || proj130.bot !== botId()) return; /* bot moved: list leg repaints */
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s */
    proj130.cards.forEach(function (card) {
      if (!card.fwIds || !card.chip.isConnected) return; /* not hydrated yet */
      var ae = document.activeElement;
      if (ae && card.sessBox.contains(ae)) return; /* focus in rows: next tick */
      paintProj130(card); /* sig-equal paints nothing, adopts nothing */
    });
  }
  /* loop127: create-form baseline captured at paint; a background
     repaint defers while fields/pick differ (typed draft, chosen
     file, changed assistant pick), however focus sits. */
  var form127Base = null;
  function form127State() {
    if (!bodyEl) return '';
    var vals = [];
    bodyEl.querySelectorAll('input,textarea,select').forEach(function (f) {
      vals.push(f.type === 'file'
        ? 'file:' + ((f.files && f.files.length) || 0)
        : String(f.value == null ? '' : f.value));
    });
    var picks = bodyEl.querySelectorAll('.p45-pick'), on = -1;
    picks.forEach(function (b, i) { if (b.classList.contains('on')) on = i; });
    return vals.join('\u0001') + '\u0002' + on;
  }
  function form127Dirty() {
    return form127Base != null && !!bodyEl && form127State() !== form127Base;
  }
  var poll127Timer = 0, poll127Busy = false;
  function poll127Tick() {
    if (!drawer || !bodyEl) { clearInterval(poll127Timer); poll127Timer = 0; return; }
    if (document.hidden || poll127Busy) return;
    /* loop136s: a confirm/pick sheet owns the screen -- defer the
       whole tick (no fetch, no repaint behind it, signatures not
       adopted); the next tick after it closes settles. */
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s */
    if (curTab === 'projects') refreshProj130(); /* loop130 */
    var tab = curTab;
    poll127Busy = true;
    var bot = botId(), qq = '?bot=' + encodeURIComponent(bot);
    var nil127 = function () { return null; };
    var legs = tab === 'tasks'
      ? [bot ? api('/agent/hosted/automations' + qq).catch(nil127) : Promise.resolve(null)]
      : tab === 'projects'
      ? [bot ? api('/agent/hosted/projects' + qq).catch(nil127) : Promise.resolve(null)]
      : tab === 'kb'
      ? [bot ? api('/agent/hosted/memory/documents' + qq).catch(nil127) : Promise.resolve(null)]
      : tab === 'flow'
      ? [api('/agent/hosted/flows').catch(nil127),
         api('/agent/hosted/flows/templates').catch(nil127)]
      : [api('/agent/hosted/channels').catch(nil127),
         api('/agent/hosted/connectors-catalog').catch(nil127)];
    Promise.all(legs).then(function (pair) {
      if (!drawer || !bodyEl || curTab !== tab) return;
      /* loop127: compare only legs that succeeded; a failed leg is
         unknown, never a reason to repaint good rows into an error. */
      var changed = false, drops = [];
      function cmp127(key, sig, drop) {
        if (sig !== sig127[key]) { changed = true; if (drop) drops.push(drop); }
      }
      if (tab === 'tasks') {
        var autos343 = pair[0] && botId() === bot ? bwAutos343(pair[0]) : null; /* loop343: corrupt/old-bot leg is unknown */
        if (autos343) cmp127('tasks', sigAuto127(autos343, bot), '/agent/hosted/automations');
      } else if (tab === 'projects') {
        var rows342 = pair[0] && botId() === bot ? bwProjects342(pair[0]) : null; /* loop342: corrupt/old-bot leg is unknown -- no signature adoption, no SWR drop */
        if (rows342) cmp127('projects', sigProj127(rows342, bot), '/agent/hosted/projects');
      } else if (tab === 'kb') {
        var docs343 = pair[0] && botId() === bot ? bwDocs343(pair[0]) : null; /* loop343 */
        if (docs343) cmp127('kb', sigKb127(docs343, bot), '/agent/hosted/memory/documents');
      } else if (tab === 'flow') {
        var flows343 = pair[0] ? bwFlows343(pair[0]) : null; /* loop343: per-leg proof, corrupt leg skipped */
        if (flows343) cmp127('flows', sigFlow127(flows343), '/agent/hosted/flows');
        var tpls343 = pair[1] ? bwTpls343(pair[1]) : null; /* loop343 */
        if (tpls343) cmp127('templates', sigFlow127(tpls343), '/agent/hosted/flows/templates');
      } else {
        var chans343 = pair[0] ? bwChans343(pair[0]) : null; /* loop343 */
        if (chans343) cmp127('channels', sigChan127(chans343), '/agent/hosted/channels');
        var cat343 = pair[1] ? bwCatalog343(pair[1]) : null; /* loop343 */
        if (cat343) cmp127('catalog', sigCatalog127(cat343), '/agent/hosted/connectors-catalog');
      }
      if (!changed) return;
      if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s mid-flight sheet */
      var ae = document.activeElement;
      if (ae && bodyEl.contains(ae) &&
          /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae.tagName || '')) return;
      if (form127Dirty()) return; /* loop127: draft/pick wins, next tick retries */
      drops.forEach(function (d) { apiDrop(d); });
      render(true);
    }).catch(function () { /* keep rows; next tick retries */ })
      .then(function () { poll127Busy = false; });
  }
  function poll127Start() {
    if (!poll127Timer) poll127Timer = setInterval(poll127Tick, 5000);
  }
  function closeDrawer() { if (poll127Timer) { clearInterval(poll127Timer); poll127Timer = 0; } /* loop127 */ proj130 = null; /* loop130 */ renderGen++; if (drawer) { /* loopnight80: in-flight paints die with the drawer */ if (a11yRelease) { a11yRelease(); a11yRelease = null; } drawer.remove(); drawer = null; bodyEl = null; } }
  function openDrawer(tab) {
    curTab = TABS.some(function (x) { return x[0] === tab; }) ? tab : 'tasks'; /* liveturn1 audit: illegal tab retry loop */
    if (!drawer) {
      var scrim = el('div', 'p45-scrim'); scrim.addEventListener('click', closeDrawer);
      var panel = el('section', 'p45-drawer');
      var hd = el('div', 'p45-hd');
      titleEl = el('h2', '', ''); titleEl.id = 'p45Title'; titleEl.tabIndex = -1; // B07 retry focus target (B06 id kept)
      var back = el('button', 'p45-btn', '\u2039 ' + t('hubTitle', 'Workbench'));
      back.type = 'button';
      back.addEventListener('click', function () {
        closeDrawer();
        if (window.BwPhase1) BwPhase1.open('hub');
      });
      var close = el('button', 'p45-btn', t('p1Close', 'Close'));
      close.addEventListener('click', closeDrawer);
      hd.append(back, titleEl, close);
      var tabs = el('div', 'p45-tabs');
      TABS.forEach(function (pair) {
        var b = el('button', 'p45-tab', t(pair[1], pair[0]));
        b.dataset.tab = pair[0];
        b.addEventListener('click', function () { curTab = pair[0]; render(); });
        tabs.appendChild(b);
      });
      bodyEl = el('div', 'p45-body');
      panel.append(hd, tabs, bodyEl);
      drawer = el('div'); drawer.append(scrim, panel);
      document.body.appendChild(drawer);
      drawer._tabs = tabs;
      if (window.BwUi && BwUi.tablistA11y) syncTabs = BwUi.tablistA11y(tabs, bodyEl, 'p45');
      if (window.BwUi && BwUi.dialogA11y) a11yRelease = BwUi.dialogA11y(panel, { labelledBy: 'p45Title', close: closeDrawer });
    }
    render();
    poll127Start(); /* loop127 */
  }

  /* B07 state system: shared BwUi.state card (skeleton loading /
     empty / error+retry), plain-text fallback if ui.js is absent.
     renderGen drops stale responses after a tab switch (phase1a
     precedent); retry keeps the current tab and moves focus to the
     loading card, then back to the drawer title on success. */
  var renderGen = 0, focusTitleOnLoad = false;
  function stateNode(kind, title, retryFn, skeleton) {
    if (window.BwUi && BwUi.state) {
      var node = BwUi.state({
        kind: kind, title: title, skeleton: skeleton || 0,
        timeoutText: t('stateTimeout', 'This is taking a while — you can retry'),
        action: retryFn ? { label: t('stateRetry', 'Retry'), onClick: retryFn } : null,
      });
      if (node) return node;
    }
    /* loopnight90: ui.js absent dropped the retry action. */
    var fb = el('div', 'p45-meta');
    fb.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (kind === 'loading') fb.setAttribute('aria-busy', 'true');
    fb.appendChild(el('p', '', title));
    if (retryFn) {
      var fbBtn = el('button', '', t('stateRetry', 'Retry')); fbBtn.type = 'button';
      fbBtn.addEventListener('click', function () {
        if (fbBtn.disabled) return; fbBtn.disabled = true;
        Promise.resolve().then(retryFn).catch(function () {}).then(function () { fbBtn.disabled = false; });
      });
      fb.appendChild(fbBtn);
    }
    return fb;
  }
  function retryRender() {
    focusTitleOnLoad = true;
    render();
    var card = bodyEl && bodyEl.querySelector('.bw-state');
    if (card && card.focus) card.focus({ preventScroll: true });
  }
  function render(keep) {
    if (!drawer || !bodyEl) return;
    var keepScroll = keep ? bodyEl.scrollTop : 0; /* track1 */
    if (!keep) form127Base = null; /* loop127 */
    var titles = { tasks: 'p45Tasks', projects: 'p45Projects', kb: 'p45Kb', flow: 'p45Flow', channels: 'p45Channels' };
    titleEl.textContent = t(titles[curTab], curTab);
    drawer._tabs.querySelectorAll('.p45-tab').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === curTab);
    });
    if (syncTabs) syncTabs(curTab); // B06 tablist sync, preserved in rebase
    var gen = ++renderGen, tab = curTab;
    bodyEl.setAttribute('aria-busy', 'true');
    /* track1: background refresh keeps paint + scroll. */
    var hasPaint = keep && bodyEl.children.length && !bodyEl.querySelector('.bw-state');
    if (!hasPaint) bodyEl.replaceChildren(stateNode('loading', t('stateLoading', 'Loading…'), retryRender, 4));
    var fn = { tasks: renderTasks, projects: renderProjects, kb: renderKb, flow: renderFlow, channels: renderChannels }[curTab];
    Promise.resolve().then(function () { return fn(gen); }).then(function () { /* loopnight78: sync throw in a tab renderer escaped the catch below — aria-busy stuck, loading card forever, no error state */
      if (!bodyEl || gen !== renderGen || tab !== curTab) return;
      bodyEl.setAttribute('aria-busy', 'false');
      if (keep) bodyEl.scrollTop = keepScroll;
      form127Base = form127State(); /* loop127: painted form baseline */
      if (focusTitleOnLoad) { focusTitleOnLoad = false; if (titleEl.focus) titleEl.focus({ preventScroll: true }); }
    }).catch(function () {
      if (!bodyEl || gen !== renderGen || tab !== curTab) return; // stale: never overwrite newer tab
      bodyEl.setAttribute('aria-busy', 'false');
      if (hasPaint) return; /* track1: old rows stay */
      bodyEl.replaceChildren(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), retryRender));
      if (focusTitleOnLoad) {
        var card = bodyEl.querySelector('.bw-state');
        if (card && card.focus) card.focus({ preventScroll: true });
      }
    });
  }
  function btn(label, cls, fn) {
    var b = el('button', 'p45-btn' + (cls ? ' ' + cls : ''), label);
    b.addEventListener('click', function () {
      b.disabled = true;
      /* loopnight78: Promise.resolve(fn()) runs fn first — a sync
         throw (non-async handlers: project create, decide(),
         renderTrace, file.click) escaped the catch, left the
         button disabled forever and said nothing. four-surfaces
         once()/ui stateEl already defer via .then(fn); mirror it
         so sync and async failures settle alike: toast + enable. */
      Promise.resolve().then(fn).catch(function () { toast(t('p1LoadFail', 'Could not load. Please retry.'), { err: true }); })
        .then(function () { b.disabled = false; });
    });
    return b;
  }
  function card(title, meta) {
    var c = el('div', 'p45-card');
    c.appendChild(el('div', 'p45-card-t', title));
    if (meta) c.appendChild(el('div', 'p45-meta', meta));
    return c;
  }

  /* ---------- resident tasks / watchers ---------- */
  function renderTasks(gen) {
    var bot343 = botId(); /* loop343: rows/actions bound to fetch bot */
    return apiGet('/agent/hosted/automations?bot=' + encodeURIComponent(bot343),
      function (fresh343) { /* loop343: corrupt fresh never repaints/loops */
        if (botId() !== bot343 || !bwAutos343(fresh343)) return;
        if (drawer && bodyEl && !editingIn(bodyEl) && !form127Dirty())
          render(true);
      }).then(function (j) {
      if (!bodyEl || gen !== renderGen) return;
      var list = botId() === bot343 ? bwAutos343(j) : null; /* loop343 */
      if (!list) throw new Error('bad-tasks343'); /* unknown, not empty */
      bodyEl.textContent = '';
      sig127.tasks = sigAuto127(list, bot343); /* loop127 */
      // Loop round 9: scheduled runs carry no connected MCP / tool
      // switches — stated at the entry (same copy as schedule panel).
      bodyEl.appendChild(el('p', 'p45-meta', t('schedNoMcpNote', '')));
      // U6: tab note teaches only in the empty state.
      if (!list.length) {
        bodyEl.appendChild(el('p', 'p45-meta', t('p45TasksNote', '')));
        bodyEl.appendChild(stateNode('empty', t('p45TasksEmpty', 'No scheduled tasks yet.')));
      }
      list.forEach(function (a) {
        var trig = a.trigger && a.trigger.type === 'watch' ? t('p45Watcher', 'Watcher') : t('p45Scheduled', 'Scheduled');
        var meta = trig + ' · ' + (a.enabled ? t('p45On', 'On') : t('p45Off', 'Off')) +
          (a.nextRunAt ? ' · ' + t('p45NextRun', 'Next') + ' ' + fmtTime(a.nextRunAt) : '') +
          (a.requiresApproval ? ' · ' + t('p45NeedsApproval', 'Approval before acting') : '');
        var c = card(a.name, meta + '\n' + bwCut(a.prompt, 160)); /* loop343: proven row */
        var row = el('div', 'p45-row');
        row.appendChild(btn(a.enabled ? t('p45Pause', 'Pause') : t('p45Resume', 'Resume'), '', async function () {
          return api('/agent/hosted/automations/' + encodeURIComponent(a.id), {
            method: 'PATCH', body: { bot: bot343, enabled: !a.enabled },
          }).then(function (r343) {
            if (!bwAutoReceipt343(r343, a.id, !a.enabled))
              throw new Error('bad-tasks343'); /* loop343: unproven toggle never renders as done */
            render();
          });
        }));
        row.appendChild(btn(t('p1MemDelete', 'Delete'), '', async function () {
          if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
          return api('/agent/hosted/automations/' + encodeURIComponent(a.id) + '?bot=' + encodeURIComponent(bot343), { method: 'DELETE' })
            .then(function (r343) {
              if (!bwAutoDelete343(r343)) throw new Error('bad-tasks343'); /* loop343 */
              render();
            });
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
      // create daily task
      bodyEl.appendChild(el('p', 'p45-sec', t('p45NewTask', 'New daily task')));
      var name = el('input', 'p45-inp'); name.placeholder = t('p45TaskName', 'Name'); name.setAttribute('aria-label', t('p45TaskName', 'Name')); // U5
      var prompt = el('textarea', 'p45-inp'); if (window.BwPaste) BwPaste.attach(prompt); prompt.placeholder = t('p45TaskPrompt', 'What should it do?'); prompt.setAttribute('aria-label', t('p45TaskPrompt', 'What should it do?')); prompt.rows = 3; // U5
      var time = window.BwUi && BwUi.dateTimeField ? BwUi.dateTimeField({
        mode: 'time', className: 'p45-inp', value: '08:00', title: t('p45NewTask', 'New daily task'),
        labels: { confirm: t('p45Create', 'Create'), cancel: t('cancelB', 'Cancel') },
      }) : (window.BwDateTimeFallback151 ? BwDateTimeFallback151({ mode: 'time', className: 'p45-inp', value: '08:00', title: t('p45NewTask', 'New daily task') }) : el('input', 'p45-inp')); /* loop151 */
      time.value = '08:00';
      bodyEl.append(name, prompt, time);
      bodyEl.appendChild(btn(t('p45Create', 'Create'), 'primary', async function () {
        /* loop119: empty name/prompt created a nameless daily
           automation that burned the account key on nothing. */
        if (!name.value.trim()) { toast(t('p45TaskName', 'Name'), { err: true }); name.focus(); return; }
        if (!prompt.value.trim()) { toast(t('p45TaskPrompt', 'What should it do?'), { err: true }); prompt.focus(); return; }
        var wantTime343 = time.value || '08:00'; /* loop343 */
        return api('/agent/hosted/automations', {
          method: 'POST',
          body: {
            bot: bot343, name: name.value.trim(), prompt: prompt.value.trim(),
            trigger: { type: 'schedule', schedule: { kind: 'daily', time: wantTime343 } },
            requiresApproval: true,
          },
        }).then(function (r343) {
          var made343 = bwAutoReceipt343(r343, '', true); /* loop343 */
          if (!made343 || !made343.requiresApproval
              || made343.trigger.type !== 'schedule'
              || made343.trigger.schedule.kind !== 'daily'
              || made343.trigger.schedule.time !== wantTime343)
            throw new Error('bad-tasks343');
          toast(t('p45Created', 'Created')); render();
        });
      }));
    });
  }

  /* ---------- projects ---------- */
  // proj1 closure: a project is a context container owned by one
  // assistant and never runs by itself. The card's primary action
  // opens a real project chat (agent-chat bridge: fresh hosted
  // session -> framework session -> assign to project -> jump in),
  // existing assigned sessions are listed from the project detail
  // and open in place, and the status chip derives only from real
  // signals (no sessions / approval pending / run live / latest
  // settled turn). Counts read the API's materialsCount /
  // sessionsCount keys (the old materialCount/sessionCount reads
  // always fell back to 0).
  function projStateLabel(state) {
    return {
      wait: t('p45ProjStWait', 'Not started'),
      running: t('p45ProjStRunning', 'In progress'),
      approval: t('p45ProjStApproval', 'Waiting for approval'),
      done: t('p45ProjStDone', 'Last turn finished'),
      failed: t('p45ProjStFailed', 'Last turn failed'),
      unknown: t('p45ProjHasChats', 'Has chats'),
    }[state] || t('p45ProjHasChats', 'Has chats');
  }
  function renderProjects(gen) {
    // A never-hosted assistant has no framework mapping yet, so the
    // list would 404 before the user can create anything. Ensure
    // the mapping first (idempotent server-side); a failure here
    // still surfaces as the list's honest error state.
    var bot342 = botId(); /* loop342: rows and their actions stay bound to the bot they were fetched for */
    var ready = window.BwProjectChat
      ? window.BwProjectChat.ensureAssistant(bot342).catch(function () {})
      : Promise.resolve();
    return ready.then(function () {
      /* loop342: a corrupt fresh answer must not repaint -- and
         must not loop either: swrPut keeps the last good seed
         with its old timestamp, so the default onFresh
         render(true) would refetch, re-fail and re-render
         forever. Only a proven fresh table repaints (same
         editing/dirty guards as the default). */
      return apiGet('/agent/hosted/projects?bot=' + encodeURIComponent(bot342),
        function (fresh342) {
          if (botId() !== bot342 || !bwProjects342(fresh342)) return;
          if (drawer && bodyEl && !editingIn(bodyEl) && !form127Dirty())
            render(true);
        });
    }).then(function (j) {
      if (!bodyEl || gen !== renderGen) return;
      var list = botId() === bot342 ? bwProjects342(j) : null; /* loop342 */
      if (!list) throw new Error('bad-projects342'); /* unknown, not empty: render() keeps the last good paint / error+retry cold */
      bodyEl.textContent = '';
      sig127.projects = sigProj127(list, bot342); /* loop127 */
      proj130 = { bot: bot342, cards: [] }; /* loop130 */
      bodyEl.appendChild(el('p', 'p45-meta', t('p45ProjectsNote', '')));
      if (!list.length) {
        bodyEl.appendChild(stateNode('empty', t('p45ProjectsEmpty', 'No projects yet.')));
      }
      list.forEach(function (p, idx) {
        var mCount = p.materialsCount, sCount = p.sessionsCount; /* loop342: proven row, no coercion/fallback counts */
        var c = el('div', 'p45-card');
        var head = el('div', 'p45-card-head');
        head.appendChild(el('div', 'p45-card-t', p.name)); /* loop342 */
        var last130 = sCount ? proj130Last[proj130Key(bot342, p.id)] : null; /* loop130 */
        var chip = el('span', 'p45-chip' + (sCount ? (last130 ? ' is-' + last130 : '') : ' is-wait'),
          projStateLabel(sCount ? (last130 || 'unknown') : 'wait'));
        head.appendChild(chip);
        c.appendChild(head);
        c.appendChild(el('div', 'p45-meta',
          tpl(t('p45ProjectMeta', '{m} materials · {s} chats'), { m: mCount, s: sCount })));
        var sessBox = el('div', 'p45-sessbox');
        c.appendChild(sessBox);
        var card130 = { id: p.id, bot: bot342, chip: chip, sessBox: sessBox, fwIds: null, sig: null }; /* loop342 */
        proj130.cards.push(card130); /* loop130 */
        var chatRow = el('div', 'p45-row');
        var chatBtn = btn(t('p45ProjChat', 'Chat in this project'), 'primary big grow', async function () {
          if (!window.BwProjectChat) throw new Error('bridge_missing');
          /* loop124: drawer closed BEFORE start — a failed start
             dumped the user in chat with a generic toast and the
             project list gone. Close only on success. */
          await window.BwProjectChat.start({
            botLocalId: bot342, projectId: p.id, projectName: p.name, goal: '',
          }); /* loop342 */
          closeDrawer();
          toast(t('p45ProjChatReady', 'Project chat is ready'));
        });
        chatRow.appendChild(chatBtn);
        c.appendChild(chatRow);
        var row = el('div', 'p45-row');
        row.appendChild(btn(t('p45AddNote', 'Add note'), 'big', async function () {
          /* loop124: single-line prompt for a note, whitespace-only
             text became a blank material, and >20000 chars was
             silently cut server-side. Multiline, trimmed, capped
             here where the user can see the same text stored. */
          var text = await askText(t('p45NoteText', 'Note text'), '', true);
          if (text == null) return;
          text = bwCut(text.trim(), 20000);
          if (!text) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); return; }
          var noteBot159 = bot342; /* loop159: retry keeps the typed note + original bot, no re-prompt */
          var saveNote159 = function () {
            return api('/agent/hosted/projects/' + encodeURIComponent(p.id) + '/materials', {
              method: 'POST', body: { bot: noteBot159, kind: 'note', title: bwCut(text.split('\n')[0], 40), text: text },
            }).then(function (r342) {
              if (!bwProjNote342(r342, p.id)) throw new Error('bad-projects342'); /* loop342: unproven note receipt never renders as saved */
              render();
            });
          };
          return saveNote159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), saveNote159); });
        }));
        /* loop124: the gateway always supported rename/instructions
           update; the card offered no way to fix a typo or change
           instructions after creation (Claude/ChatGPT projects are
           editable in place). Instructions prefill only when the
           detail actually carries them — never wipe unseen text;
           cancelling the second prompt saves the name only. */
        row.appendChild(btn(t('editB', 'Edit'), 'big', async function () {
          var detail = null;
          try { detail = bwProjDetail342(await api('/agent/hosted/projects/' + encodeURIComponent(p.id) + '?bot=' + encodeURIComponent(bot342)), p.id); } catch (e) { /* rename still offered */ } /* loop342: unproven detail prefills nothing and never wipes unseen instructions */
          var nm = await askText(t('p45ProjectName', 'Project name'), detail ? detail.name : p.name);
          if (nm == null) return;
          nm = bwCut(nm.trim(), 80);
          if (!nm) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); return; }
          var body = { bot: bot342, name: nm }; /* loop342 */
          if (detail && typeof detail.instructions === 'string') {
            var ins = await askText(t('p45ProjectInstr', 'Project instructions (optional)'), detail.instructions, true);
            if (ins != null) body.instructions = bwCut(ins.trim(), 4000);
          }
          var saveEdit159 = function () { /* loop159: both prompts already answered — retry the save only */
            return api('/agent/hosted/projects/' + encodeURIComponent(p.id), {
              method: 'POST', body: body,
            }).then(function (r342) {
              if (!bwProjDetail342(r342, p.id)) throw new Error('bad-projects342'); /* loop342 */
              render();
            });
          };
          return saveEdit159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), saveEdit159); });
        }));
        row.appendChild(btn(t('p1MemDelete', 'Delete'), 'big', async function () {
          if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
          return api('/agent/hosted/projects/' + encodeURIComponent(p.id) + '?bot=' + encodeURIComponent(bot342), { method: 'DELETE' })
            .then(function (r342) {
              if (!bwProjDelete342(r342)) throw new Error('bad-projects342'); /* loop342: unproven delete keeps the card and the local tag */
              /* loop124: local sessions kept pointing at the deleted
                 project — every fresh framework mint retried the
                 assignment and context silently never arrived. */
              if (window.BwProjectChat && BwProjectChat.forgetProject) BwProjectChat.forgetProject(bot342, p.id); /* loop342 */
              render();
            });
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
        // Hydrate status + assigned sessions from the detail view.
        // Capped so a long project list does not fan out unbounded;
        // cards past the cap keep the honest "has chats" chip.
        // loop130: painting lives in paintProj130 so the poll tick
        // can refresh the same card from local bridge state.
        if (sCount > 0 && idx < 20) {
          api('/agent/hosted/projects/' + encodeURIComponent(p.id) + '?bot=' + encodeURIComponent(bot342)).then(function (d) {
            if (!bodyEl || gen !== renderGen || !c.isConnected) return;
            var detail342 = bwProjDetail342(d, p.id); /* loop342: wrong-project/corrupt detail adopts no sessions */
            if (!detail342) return; /* chip stays seeded/"has chats"; no invented state */
            card130.fwIds = detail342.sessionIds; /* loop342: a proven empty list paints the honest not-started state */
            card130.sig = null;
            paintProj130(card130);
          }).catch(function () { /* chip stays seeded/"has chats"; no invented state */ });
        }
      });
      // Create: name + instructions + optional goal + chosen
      // assistant. "Create only" stores the goal as a project note
      // (so it is not lost); "Create and start chatting" also sends
      // it as the first message of the assigned project session,
      // where the chosen assistant itself does the work with the
      // project context injected.
      bodyEl.appendChild(el('p', 'p45-sec', t('p45NewProject', 'New project')));
      var name = el('input', 'p45-inp'); name.maxLength = 80;
      name.placeholder = t('p45ProjectName', 'Project name');
      name.setAttribute('aria-label', t('p45ProjectName', 'Project name'));
      var instr = el('textarea', 'p45-inp'); instr.rows = 3; instr.maxLength = 4000; if (window.BwPaste) BwPaste.attach(instr);
      instr.placeholder = t('p45ProjectInstr', 'Project instructions (optional)');
      instr.setAttribute('aria-label', t('p45ProjectInstr', 'Project instructions (optional)'));
      var goal = el('textarea', 'p45-inp'); goal.rows = 3; goal.maxLength = 4000; if (window.BwPaste) BwPaste.attach(goal);
      goal.placeholder = t('p45ProjGoalPh', 'Say what done looks like');
      goal.setAttribute('aria-label', t('p45ProjGoal', 'Goal (optional)'));
      bodyEl.append(name, instr);
      if (window.BwUi && BwUi.charCount88) BwUi.charCount88(instr); /* loop88: 4000 cap was silent */
      bodyEl.appendChild(el('p', 'p45-sec', t('p45ProjGoal', 'Goal (optional)')));
      bodyEl.appendChild(goal);
      if (window.BwUi && BwUi.charCount88) BwUi.charCount88(goal); /* loop88 */
      var bridge = window.BwProjectChat;
      var assistants = bridge ? bridge.assistants() : [{ id: bot342, name: bot342, active: true }]; /* loop342 */
      var chosen = bot342;
      if (!assistants.some(function (a) { return a.id === chosen; }) && assistants.length) chosen = assistants[0].id;
      if (assistants.length > 1) {
        bodyEl.appendChild(el('p', 'p45-sec', t('p45ProjPick', 'Choose assistant')));
        var pickRow = el('div', 'p45-row p45-pickrow');
        pickRow.setAttribute('role', 'radiogroup');
        pickRow.setAttribute('aria-label', t('p45ProjPick', 'Choose assistant'));
        assistants.forEach(function (a) {
          var pb = el('button', 'p45-pick' + (a.id === chosen ? ' on' : ''), a.name);
          pb.type = 'button';
          pb.setAttribute('role', 'radio');
          pb.setAttribute('aria-checked', a.id === chosen ? 'true' : 'false');
          pb.tabIndex = a.id === chosen ? 0 : -1; /* loopnight62 roving radio */
          pb.addEventListener('click', function () {
            chosen = a.id;
            pickRow.querySelectorAll('.p45-pick').forEach(function (x, xi) {
              var on = assistants[xi].id === chosen;
              x.classList.toggle('on', on);
              x.setAttribute('aria-checked', on ? 'true' : 'false');
              x.tabIndex = on ? 0 : -1; /* loopnight62 */
            });
          });
          pickRow.appendChild(pb);
        });
        /* loopnight62: radiogroup arrows select like native radios. */
        pickRow.addEventListener('keydown', function (ev) {
          if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return;
          var items = Array.prototype.slice.call(pickRow.querySelectorAll('.p45-pick'));
          var i = items.indexOf(document.activeElement);
          if (i < 0 || !items.length) return;
          ev.preventDefault();
          var rtl = document.documentElement.dir === 'rtl';
          var fwd = ev.key === 'ArrowDown' || ((ev.key === 'ArrowRight') !== rtl);
          var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
            : (i + (fwd ? 1 : -1) + items.length) % items.length;
          items[next].focus({ preventScroll: true });
          items[next].click();
        });
        bodyEl.appendChild(pickRow);
      }
      var creating = false;
      /* loopcont30: one idempotency key per create payload — a
         retry after a dropped connection replays the SAME key and
         lands on the project already made, never a duplicate.
         Editing name/instructions mints a fresh key (new intent). */
      var createKey30 = null, createKeyFor30 = '';
      async function createProject(start) {
        if (creating) return;
        var nm = name.value.trim();
        if (!nm) { toast(t('p45ProjNameNeed', 'Add a project name first'), { err: true }); name.focus(); return; }
        creating = true;
        try {
          if (bridge) await bridge.ensureAssistant(chosen);
          var payload30 = chosen + '\n' + nm + '\n' + instr.value.trim();
          if (!createKey30 || createKeyFor30 !== payload30) {
            createKey30 = 'proj-' + Date.now().toString(36) + '-' +
              Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 10);
            createKeyFor30 = payload30;
          }
          var created = await api('/agent/hosted/projects', {
            method: 'POST',
            body: { bot: chosen, name: nm, instructions: instr.value.trim(), idempotencyKey: createKey30 },
          });
          var proj = bwProjCreate342(created); /* loop342 */
          if (!proj) throw new Error('bad-projects342'); /* key kept: a retry dedupes onto the project already made, never a duplicate */
          createKey30 = null; createKeyFor30 = ''; /* landed: next create is a new intent */
          var goalText = goal.value.trim();
          var goalSaved = true;
          /* loop159: project already exists past this point — every
             retry below replays only the unfinished leg, never the
             create (re-tap used to duplicate the project, and the
             goal text was wiped by the render that followed). */
          var saveGoal159 = function () {
            return api('/agent/hosted/projects/' + encodeURIComponent(proj.id) + '/materials', {
              method: 'POST',
              body: { bot: chosen, kind: 'note', title: t('p45ProjGoalNote', 'Goal'), text: goalText },
            }).then(function (r342) {
              if (!bwProjNote342(r342, proj.id)) throw new Error('bad-projects342'); /* loop342 */
              return r342;
            });
          };
          if (goalText) {
            try { await saveGoal159(); } catch (e) { goalSaved = false; }
          }
          if (start) {
            if (!bridge) throw new Error('bridge_missing');
            /* loop124: drawer closed before start — when start
               failed the project existed but the form was gone, so
               retrying created a duplicate project. Close on
               success only; on failure the list refresh shows the
               created project and the form stays for correction. */
            var start159 = async function () {
              var r = await bridge.start({
                botLocalId: chosen, projectId: proj.id, projectName: proj.name, goal: goalText,
              }); /* loop342: proven id + stored name */
              closeDrawer();
              toast(r.sent ? t('p45ProjStarted', 'Started in the project chat')
                : r.blocked ? t('p45ProjGoalKept', 'Goal kept in the composer')
                : t('p45ProjChatReady', 'Project chat is ready'));
            };
            try { await start159(); }
            catch (e) { render(); errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), start159); }
          } else {
            if (bridge) bridge.switchAssistant(chosen);
            if (goalText && !goalSaved) {
              errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), function () {
                return saveGoal159().then(function () { toast(t('p45Created', 'Created')); render(); });
              });
            } else toast(t('p45Created', 'Created'));
            render();
          }
        } finally { creating = false; }
      }
      var createRow = el('div', 'p45-row');
      createRow.appendChild(btn(t('p45ProjCreateOnly', 'Create only'), 'big', function () {
        return createProject(false);
      }));
      createRow.appendChild(btn(t('p45ProjCreateStart', 'Create and start chatting'), 'primary big grow', function () {
        return createProject(true);
      }));
      bodyEl.appendChild(createRow);
    });
  }

  /* ---------- knowledge base ---------- */
  function renderKb(gen) {
    var bot343 = botId(); /* loop343 */
    return apiGet('/agent/hosted/memory/documents?bot=' + encodeURIComponent(bot343),
      function (fresh343) { /* loop343 */
        if (botId() !== bot343 || !bwDocs343(fresh343)) return;
        if (drawer && bodyEl && !editingIn(bodyEl) && !form127Dirty())
          render(true);
      }).then(function (j) {
      if (!bodyEl || gen !== renderGen) return;
      var docs = botId() === bot343 ? bwDocs343(j) : null; /* loop343 */
      if (!docs) throw new Error('bad-kb343'); /* unknown, not empty */
      bodyEl.textContent = '';
      sig127.kb = sigKb127(docs, bot343); /* loop127 */
      if (!docs.length) {
        bodyEl.appendChild(el('p', 'p45-meta', t('p45KbNote', '')));
        bodyEl.appendChild(stateNode('empty', t('p45KbEmpty', 'No documents yet.')));
      }
      docs.forEach(function (d) {
        var meta = [d.format, enumLabel({ pending: 'enStPending', approved: 'enStApproved', claimed: 'enStClaimed', done: 'xaDone', completed: 'xaDone', rejected: 'enStRejected', expired: 'enStExpired', active: 'enStActive', disabled: 'mkStateDisabled', paid: 'enStPaid', failed: 'xaFailed', running: 'enStRunning', queued: 'enStQueued', cancelled: 'enStCancelled', canceled: 'enStCancelled', ready: 'enStReady', indexing: 'enStIndexing', indexed: 'enStIndexed', error: 'enStError', none: 'xaStNone', removed: 'xaStRemoved', downloaded: 'xaStDownloaded', web: 'xaStWeb', in_space: 'xaStInSpace' }, d.status),
          tpl(t('p45KbMeta', '{p} pages · {c} chunks'), { p: d.pages, c: d.chunkCount }), /* loop343: proven counts */
          d.scope && d.scope !== 'general' ? enumLabel({ bot: 'enScopeBot', team: 'enScopeTeam', org: 'enScopeOrg', household: 'enScopeHousehold', project: 'enScopeProject', user: 'enScopeUser', general: 'enScopeGeneral' }, d.scope) : '',
          d.expiresAt ? t('p45KbExpires', 'Expires') + ' ' + fmtTime(d.expiresAt) : '',
        ].filter(Boolean).join(' · ');
        var c = card(d.name, meta); /* loop343 */
        var row = el('div', 'p45-row');
        row.appendChild(btn(t('p1MemDelete', 'Delete'), '', async function () {
          if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
          return api('/agent/hosted/memory/documents/' + encodeURIComponent(d.id) + '?bot=' + encodeURIComponent(bot343), { method: 'DELETE' })
            .then(function (r343) {
              if (!bwOkDelete343(r343)) throw new Error('bad-kb343'); /* loop343 */
              render();
            });
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
      bodyEl.appendChild(el('p', 'p45-sec', t('p45KbAdd', 'Add document')));
      var file = el('input'); file.type = 'file'; file.hidden = true;
      var fileBtn = btn(t('p69KindFile', 'Pick a local file'), '', function () {
        if (typeof kbUpAbort !== 'undefined' && kbUpAbort) { var a = kbUpAbort; kbUpAbort = null; a(); return; } /* loopnight103 */
        file.click();
      });
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        if (f) fileBtn.textContent = f.name;
      });
      var days = el('input', 'p45-inp'); days.type = 'number'; days.min = '1'; days.max = '1825'; days.step = '1'; days.inputMode = 'numeric'; /* loop123: server range */ /* loopnight61 */ days.placeholder = t('p45KbExpireDays', 'Expire after days (blank = keep)'); days.setAttribute('aria-label', t('p45KbExpireDays', 'Expire after days (blank = keep)')); // U5
      bodyEl.append(fileBtn, file, days);
      var kbUpAbort = null; /* loopnight103 */
      var ingestBtn = btn(t('p45KbIngest', 'Upload and index'), 'primary', async function () {
        var f = file.files && file.files[0];
        if (!f) { toast(t('p45KbPickFile', 'Pick a file first'), { err: true }); return; }
        /* loop123: 0/-5/1.5/99999 used to upload the whole file first
           and only then hit the gateway's invalid_request, with the
           retry button re-sending the same bad days forever. The
           stated days are checked here, before any upload. */
        var days123 = String(days.value || '').trim() === '' ? undefined : Number(days.value);
        if (days123 !== undefined && (!Number.isInteger(days123) || days123 < 1 || days123 > 1825)) {
          toast(t('p45KbExpireDays', 'Expire after days (blank = keep)'), { err: true });
          days.focus();
          return;
        }
        /* loopnight103: percent on the ingest button, the pick
           button becomes Cancel mid-upload (btn() disables the
           ingest button itself); a user cancel settles silently
           instead of the generic load-fail toast. */
        var pickLabel = fileBtn.textContent;
        fileBtn.textContent = t('cancelB', 'Cancel');
        var upP;
        if (window.BwUpload && BwUpload.send) {
          upP = BwUpload.send({ url: '/agent/hosted/uploads?bot=' + encodeURIComponent(bot343) /* loop343 */, body: f, timeoutMs: 300000,
            headers: { 'X-CSRF-Token': csrf(), 'x-file-name': encodeURIComponent(f.name), 'Content-Type': f.type || 'application/octet-stream' },
            onProgress: function (pct) { if (ingestBtn.isConnected) ingestBtn.textContent = t('attUploading', 'Uploading\u2026') + ' ' + (pct / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 }); }, /* loop81 percent shape */
            registerAbort: function (fn) { kbUpAbort = fn; } })
            .then(function (r) { return r.json || {}; });
        } else {
          var upCtl = typeof AbortController !== 'undefined' ? new AbortController() : null;
          if (upCtl) setTimeout(function () { try { upCtl.abort(); } catch (e) {} }, 300000);
          upP = fetch('/agent/hosted/uploads?bot=' + encodeURIComponent(bot343) /* loop343 */, {
            method: 'POST', signal: upCtl ? upCtl.signal : undefined,
            headers: { 'X-CSRF-Token': csrf(), 'x-file-name': encodeURIComponent(f.name), 'Content-Type': f.type || 'application/octet-stream' },
            body: f, credentials: 'same-origin',
          }).then(function (r) { return r.json(); });
        }
        ingestBtn.textContent = t('attUploading', 'Uploading\u2026');
        var ingestId159 = null, ingestBot159 = bot343, ingestDays159 = days123; /* loop123: validated above */ /* loop343: bound bot */
        var doIngest159 = function () { /* loop159: file already uploaded — retry must not re-upload it */
          return api('/agent/hosted/kb/ingest', {
            method: 'POST',
            body: { bot: ingestBot159, uploadId: ingestId159, expiresDays: ingestDays159 },
          }).then(function (r343) {
            if (!bwDocReceipt343(r343)) throw new Error('bad-kb343'); /* loop343: unproven ingest never toasts Created */
            toast(t('p45Created', 'Created')); render();
          });
        };
        return upP.then(function (up) {
          /* loop343: upload receipt id must be a proven string --
             an object id rode into the ingest body as fact. */
          var upId343 = up && typeof up === 'object' && !up.error
            ? (up.uploadId !== undefined ? up.uploadId : up.id) : null;
          if (typeof upId343 !== 'string' || !upId343
              || upId343.length > 160
              || /[\s\u0000-\u001f\u007f]/.test(upId343))
            throw new Error('upload_failed');
          ingestId159 = upId343;
          return doIngest159();
        }).catch(function (e) {
          if (e && e.cancelled) return;
          if (ingestId159) { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doIngest159); return; }
          throw e; /* upload itself failed: file + button stay for re-tap */
        })
          .then(function () {
            kbUpAbort = null;
            if (ingestBtn.isConnected) ingestBtn.textContent = t('p45KbIngest', 'Upload and index');
            if (fileBtn.isConnected) fileBtn.textContent = pickLabel;
          });
      });
      bodyEl.appendChild(ingestBtn);
    });
  }

  /* ---------- flows + templates ---------- */
  function graphView(flow) {
    var g = el('div', 'p45-graph');
    var maxY = 0;
    (flow.nodes || []).forEach(function (n) { maxY = Math.max(maxY, (n.y || 0) + 60); });
    g.style.height = Math.max(120, Math.min(520, maxY)) + 'px';
    var pos = {};
    (flow.nodes || []).forEach(function (n) {
      pos[n.id] = n;
      var d = el('div', 'p45-node ' + n.type, (n.role ? n.role + ' · ' : '') + (n.title || n.id) + (n.type ? ' · ' + enumLabel({ notify: 'p69KindNotify', approve: 'p69KindApprove', shortcut: 'p69KindShortcut', pick_file: 'p69KindFile', ext_app_action: 'enKindExtApp', note: 'enKindNote', file: 'enKindFile', image: 'enKindImage', doc: 'enKindDoc', document: 'enKindDoc', app: 'spKindApp', page: 'spKindPage', tool: 'spKindTool', game: 'spKindGame', open: 'enKindOpen', read: 'enKindRead', draft: 'enKindDraft', send: 'enKindSend', post: 'enKindPost', web: 'enKindWeb', desktop: 'enKindDesktop', phone: 'enKindPhone', tablet: 'enKindTablet', browser: 'enKindBrowser', agent: 'enKindAgent', human: 'enKindHuman', condition: 'enKindCondition', start: 'enKindStart', end: 'enKindEnd', chat: 'enKindChat', memory: 'enKindMemory', manual: 'enKindManual' }, n.type) : ''));
      d.style.left = Math.min(300, n.x || 20) + 'px';
      d.style.top = (n.y || 0) + 'px';
      g.appendChild(d);
    });
    var edges = (flow.edges || []).map(function (e) {
      return ((pos[e.from] || {}).title || e.from) + ' -> ' + ((pos[e.to] || {}).title || e.to);
    });
    var wrap = el('div');
    wrap.appendChild(g);
    if (edges.length) wrap.appendChild(el('div', 'p45-meta', edges.join(' · ')));
    return wrap;
  }
  function flowPrompt(flow) {
    var byId = {};
    flow.nodes.forEach(function (n) { byId[n.id] = n; });
    var lines = ['Execute this workflow step by step, in order. Reply in the user language. ' +
      'At a HUMAN step, stop and ask the user for approval before continuing. ' +
      'At a CONDITION step, check the condition against the previous output and say whether it passed.'];
    (flow.order && flow.order.length ? flow.order : flow.nodes.map(function (n) { return n.id; }))
      .forEach(function (id, i) {
        var n = byId[id]; if (!n) return;
        lines.push((i + 1) + '. [' + n.type + (n.role ? ':' + n.role : '') + '] ' + (n.title || id) +
          (n.prompt ? '\n' + n.prompt : '') + (n.contains ? '\nCondition: previous output contains "' + n.contains + '"' : ''));
      });
    return lines.join('\n');
  }
  async function runFlow(flow) {
    if (!flow.enabled) { toast(t('p45FlowEnableFirst', 'Enable the flow first'), { err: true }); return; }
    if (flow.estimate && flow.estimate.high > flow.budgetCap) {
      toast(tpl(t('p45FlowOverBudget', 'Estimate {high} exceeds budget cap {cap}'),
        { high: flow.estimate.high, cap: flow.budgetCap }), { err: true });
      return;
    }
    if (!await ask(tpl(t('p45FlowRunConfirm', 'Run now? Estimated {low}-{high} credits, cap {cap}.'),
      { low: flow.estimate.low, high: flow.estimate.high, cap: flow.budgetCap }))) return;
    var runBot159 = botId(); /* loop159: estimate already confirmed — retry queues without re-asking */
    var doRun159 = function () {
      return api('/agent/hosted/automations', {
        method: 'POST',
        body: {
          bot: runBot159, name: flow.name, prompt: flowPrompt(flow),
          trigger: { type: 'schedule', schedule: { kind: 'once', at: Date.now() + 60000 } },
          tag: 'flow', requiresApproval: true,
        },
      }).then(function (r343) {
        var queued343 = bwAutoReceipt343(r343, '', true); /* loop343 */
        if (!queued343 || queued343.name !== flow.name
            || queued343.trigger.type !== 'schedule'
            || queued343.trigger.schedule.kind !== 'once')
          throw new Error('bad-flow343');
        toast(t('p45FlowQueued', 'Queued as a task; approval will be requested'));
      });
    };
    return doRun159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doRun159); });
  }
  function renderFlow(gen) {
    var fresh343 = function (prove343) { /* loop343 */
      return function (fresh) {
        if (!prove343(fresh)) return;
        if (drawer && bodyEl && !editingIn(bodyEl) && !form127Dirty())
          render(true);
      };
    };
    return Promise.all([
      apiGet('/agent/hosted/flows', fresh343(bwFlows343)),
      apiGet('/agent/hosted/flows/templates', fresh343(bwTpls343)),
    ]).then(function (pair) {
      if (!bodyEl || gen !== renderGen) return;
      var flows = bwFlows343(pair[0]); /* loop343 */
      var templates = bwTpls343(pair[1]); /* loop343 */
      if (!flows || !templates) throw new Error('bad-flow343');
      bodyEl.textContent = '';
      sig127.flows = sigFlow127(flows); sig127.templates = sigFlow127(templates); /* loop127 */
      if (!flows.length && !templates.length) bodyEl.appendChild(el('p', 'p45-meta', t('p45FlowNote', '')));
      bodyEl.appendChild(el('p', 'p45-sec', t('p45Templates', 'Multi-agent templates')));
      templates.forEach(function (tplDef) {
        var c = card(t(tplDef.nameKey, tplDef.id),
          tpl(t('p45FlowEstimate', 'Estimate {low}-{high} credits · cap {cap}'),
            { low: tplDef.estimate.low, high: tplDef.estimate.high, cap: tplDef.budgetCap }));
        c.appendChild(graphView(tplDef));
        var row = el('div', 'p45-row');
        row.appendChild(btn(t('p45UseTemplate', 'Use template'), 'primary', async function () {
          return api('/agent/hosted/flows', {
            method: 'POST',
            body: { flow: { name: t(tplDef.nameKey, tplDef.id), nodes: tplDef.nodes, edges: tplDef.edges, budgetCap: tplDef.budgetCap }, enabled: false },
          }).then(function (r343) {
            if (!bwFlowReceipt343(r343, '', false, tplDef.nodes.length))
              throw new Error('bad-flow343'); /* loop343 */
            render();
          });
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
      bodyEl.appendChild(el('p', 'p45-sec', t('p45MyFlows', 'My flows')));
      if (!flows.length) bodyEl.appendChild(stateNode('empty', t('p45FlowsEmpty', 'No flows yet.')));
      flows.forEach(function (f) {
        var c = card(f.name,
          tpl(t('p45FlowEstimate', 'Estimate {low}-{high} credits · cap {cap}'),
            { low: f.estimate.low, high: f.estimate.high, cap: f.budgetCap }) +
          ' · ' + (f.enabled ? t('p45On', 'On') : t('p45Off', 'Off')));
        c.appendChild(graphView(f));
        var row = el('div', 'p45-row');
        row.appendChild(btn(f.enabled ? t('p45Disable', 'Disable') : t('p45Enable', 'Enable'), '', async function () {
          return api('/agent/hosted/flows/' + encodeURIComponent(f.id), {
            method: 'POST', body: { enabled: !f.enabled },
          }).then(function (r343) {
            if (!bwFlowReceipt343(r343, f.id, !f.enabled))
              throw new Error('bad-flow343'); /* loop343 */
            render();
          });
        }));
        row.appendChild(btn(t('p45Run', 'Run'), 'primary', async function () { return runFlow(f); }));
        row.appendChild(btn(t('p45AddStep', 'Add step'), '', async function () {
          var prompt = await askText(t('p45StepPrompt', 'Step instruction'));
          if (prompt == null) return;
          prompt = prompt.trim(); /* loop117: whitespace made a blank step */
          if (!prompt) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); return; }
          var nodes = f.nodes.concat([{
            id: 'n' + Date.now().toString(36), type: 'prompt',
            title: bwCut(prompt, 40), prompt: prompt, x: 20, y: (f.nodes.length * 120),
          }]);
          var edges = f.edges.slice();
          if (f.order && f.order.length) edges.push({ from: f.order[f.order.length - 1], to: nodes[nodes.length - 1].id });
          /* loop159: stage flag — if the new flow landed but deleting
             the old one failed, retry deletes only; replaying the
             whole chain (or re-tapping, re-prompting) made a third. */
          var stage159 = 'create';
          var doAddStep159 = async function () {
            if (stage159 === 'create') {
              var made343 = await api('/agent/hosted/flows', {
                method: 'POST', body: { flow: { name: f.name, nodes: nodes, edges: edges, budgetCap: f.budgetCap }, enabled: f.enabled },
              });
              /* loop343: only a proven replacement may retire the
                 old flow -- a corrupt create receipt used to delete
                 the original behind a 2xx. */
              if (!bwFlowReceipt343(made343, '', f.enabled, nodes.length))
                throw new Error('bad-flow343');
              stage159 = 'delete';
            }
            var del343 = await api('/agent/hosted/flows/' + encodeURIComponent(f.id), { method: 'DELETE' });
            if (!bwOkDelete343(del343)) throw new Error('bad-flow343'); /* loop343 */
            render();
          };
          return doAddStep159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doAddStep159); });
        }));
        row.appendChild(btn(t('p1MemDelete', 'Delete'), '', async function () {
          if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
          return api('/agent/hosted/flows/' + encodeURIComponent(f.id), { method: 'DELETE' })
            .then(function (r343) {
              if (!bwOkDelete343(r343)) throw new Error('bad-flow343'); /* loop343 */
              render();
            });
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
    });
  }

  /* ---------- channels + connectors ---------- */
  function renderChannels(gen) {
    var fresh343 = function (prove343) { /* loop343 */
      return function (fresh) {
        if (!prove343(fresh)) return;
        if (drawer && bodyEl && !editingIn(bodyEl) && !form127Dirty())
          render(true);
      };
    };
    return Promise.all([
      apiGet('/agent/hosted/channels', fresh343(bwChans343)),
      apiGet('/agent/hosted/connectors-catalog', fresh343(bwCatalog343)),
    ]).then(function (pair) {
      if (!bodyEl || gen !== renderGen) return;
      var chans343 = bwChans343(pair[0]); /* loop343 */
      var cat343 = bwCatalog343(pair[1]); /* loop343 */
      if (!chans343 || !cat343) throw new Error('bad-channels343');
      sig127.channels = sigChan127(chans343); /* loop127 */
      sig127.catalog = sigCatalog127(cat343); /* loop127 */
      bodyEl.textContent = '';
      if (!chans343.length && !cat343.builtin.length && !cat343.mcpPresets.length) {
        bodyEl.appendChild(el('p', 'p45-meta', t('p45ChannelsNote', '')));
        bodyEl.appendChild(stateNode('empty', t('p69Empty', 'Nothing yet')));
        return;
      }
      chans343.forEach(function (ch) { /* loop343 */
        bodyEl.appendChild(card(t(ch.nameKey, ch.id),
          (ch.configured ? t('p45Configured', 'Configured') : t('p45NotConfigured', 'Not configured')) +
          (ch.noteKey ? ' · ' + t(ch.noteKey, '') : '')));
      });
      bodyEl.appendChild(el('p', 'p45-sec', t('p45Connectors', 'Connectors')));
      cat343.builtin.forEach(function (cn) { /* loop343 */
        // Loop round 9: honor the configured flag instead of always
        // claiming Configured.
        bodyEl.appendChild(card(t(cn.nameKey, cn.id),
          cn.configured ? t('p45Configured', 'Configured') : t('p45NotConfigured', 'Not configured')));
      });
      cat343.mcpPresets.forEach(function (p) { /* loop343 */
        bodyEl.appendChild(card(p.name, t('p45McpPreset', 'MCP preset - connect with your own credential, per-tool approval')));
      });
    });
  }

  /* Sidebar rows retired 2026-12-16 (drawer hub): the five phase45
   * destinations live in the phase1a hub home (automation group) and
   * keep their tabs here plus BwPhase45.open(tab) deep links. Both
   * scripts load together on the chat page (pages-chat.js), so the
   * hub row is always present when this module is. */
  function boot() {}
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.BwPhase45 = { open: openDrawer, close: closeDrawer };
})();
