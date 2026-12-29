/* BotWork line A (2026-12-13): Muse-style floating top (left round
 * button / centre vertical stack: avatar, name, status pill / right
 * separated round buttons), monochrome palette, motion + card relayout,
 * and My Space — per-household workspace with hosted mini products and
 * consent-based team invites. Incremental: existing surfaces, APIs and
 * drawers are reused; shortcut entries and the Telegram panel are gone
 * (Telegram management lives in the bot). No emoji icons. */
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
    /* loopnight8 weak-net timeout (see four-surfaces api). */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, method === 'GET' ? 30000 : 60000) : null;
    var done = function () { clearTimeout(timer); };
    return fetch(path, {
      method: method,
      headers: Object.assign({ 'Content-Type': 'application/json' },
        method !== 'GET' ? { 'X-CSRF-Token': csrf() } : {}),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: 'same-origin', signal: ctl ? ctl.signal : undefined,
      keepalive: !!opts.keepalive162, /* loop162: leaving writes survive navigation */
    }).then(function (res) {
      if (method !== 'GET' && res.ok) {
        var seg = String(path).split('?')[0].split('/').slice(0, 4).join('/');
        if (seg) apiDrop(seg); /* track1 */
      }
      return res.json().catch(function () { return null; }).then(function (j) {
        if (method === 'GET' && (opts._try34 || 0) < 2 && (res.status === 502 || res.status === 503 || res.status === 504 || (res.ok && j == null)))
          return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })).catch(function (e34) { e34._r34 = 1; throw e34; }); });
        if (!res.ok) { var e = new Error((j && j.error) || ('http_' + res.status)); e.code = j && j.error; throw e; }
        if (j == null) throw new Error('empty_response'); /* loopcont35: write empty body is not success either */
        return j;
      });
    }).then(function (j) { done(); return j; }, function (e) {
      done();
      if (method === 'GET' && (opts._try34 || 0) < 2 && !(e && e._r34) && !(e && e.name === 'AbortError') && !(e && e.message === 'empty_response'))
        return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })).catch(function (e34) { e34._r34 = 1; throw e34; }); });
      throw e; });
  }
  /* track1: shared memory-only SWR (household/ext-apps carry
     member + download data; never localStorage). */
  function apiDrop(prefix) {
    var b = window.BwV2Bridge;
    if (b && b.swrDrop) b.swrDrop(prefix);
  }
  function apiGet(path, onFresh) {
    var b = window.BwV2Bridge;
    if (!b || !b.swrJson) return api(path);
    return b.swrJson(path, { ttl: 30000, persist: false, onFresh: onFresh });
  }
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
      b106.style.cssText = 'display:inline-block;margin-inline-start:10px;min-height:44px;padding:6px 10px;background:none;border:0;color:var(--accent,#1c1c1c);font:inherit;font-weight:700;cursor:pointer';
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
  function ask(msg, danger, body, label) {
    return window.BwUi && BwUi.confirm
      ? BwUi.confirm({ title: msg, body: body || '', danger: !!danger, confirmLabel: label || undefined })
      : Promise.resolve(window.confirm(msg + (body ? '\n\n' + body : ''))); /* loopnight91 */
  }
  function askText(title, value) {
    return window.BwUi && BwUi.prompt
      ? BwUi.prompt({ title: title, value: value || '' })
      : window.BwPromptFallback150 ? BwPromptFallback150({ title: title, value: value || '' })
      : Promise.resolve(window.prompt(title, value || '')); /* loop150: was null = dead button */
  }

  /* Custom bottom-sheet picker (BwUi.pickField — the shared component
   * built on the model picker's sheet); never a native <select>, whose
   * menu is system-layer. If ui.js failed to load, the self-drawn
   * fallback below keeps the form working. Same .value/change API. */
  /* Self-drawn picker fallback (ui.js failed to load): same trigger +
   * bottom-sheet classes as BwUi.pickField (app.css .bw-pick*), same
   * .value/change API. Native <select> is banned with no exceptions. */
  function pickFallback(options, value, title, cls) {
    var opts = options.map(function (o) { return { value: String(o.value), label: String(o.label == null ? o.value : o.label) }; });
    var cur = value != null ? String(value) : (opts[0] ? opts[0].value : '');
    if (!opts.some(function (o) { return o.value === cur; }) && opts[0]) cur = opts[0].value;
    var b = el('button', 'bw-pick' + (cls ? ' ' + cls : ''));
    b.type = 'button';
    b.setAttribute('aria-haspopup', 'listbox');
    b.setAttribute('aria-expanded', 'false');
    if (title) b.setAttribute('aria-label', title);
    var lb = el('span', 'bw-pick-lb');
    b.appendChild(lb);
    b.insertAdjacentHTML('beforeend', '<svg class="bw-pick-car" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>');
    function paint() {
      var hit = opts.filter(function (o) { return o.value === cur; })[0];
      lb.textContent = hit ? hit.label : cur;
    }
    paint();
    Object.defineProperty(b, 'value', {
      get: function () { return cur; },
      set: function (v) { cur = String(v); paint(); },
    });
    b.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); b.click(); } /* loopnight62 */
    });
    b.addEventListener('click', function () {
      var ov = el('div', 'modal-ov bw-pick-ov');
      var card = el('div', 'modal-card bw-pick-card');
      card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
      if (title) card.appendChild(el('h2', 'card-t', title));
      var list = el('div', 'bw-pick-list'); list.setAttribute('role', 'listbox');
      /* loop166: fallback picker dialog+listbox were unlabelled;
         ui.js/miniapp mirrors label both from title/trigger text. */
      var lab166 = title || lb.textContent || '';
      if (lab166) { card.setAttribute('aria-label', lab166); list.setAttribute('aria-label', lab166); }
      /* loopnight75: fallback picker (BwUi failed to load) had no
         inert and its Escape/arrows lived on the overlay — Tab
         walked the page under the scrim and Escape only worked
         while focus stayed inside. MiniApp picker mirror:
         inert the background, trap Tab/Escape at document. */
      var inerted75 = [];
      function close() {
        document.removeEventListener('keydown', onKey75, true);
        inerted75.forEach(function (n) { n.removeAttribute('inert'); });
        inerted75 = [];
        ov.remove(); b.setAttribute('aria-expanded', 'false'); if (b.focus) b.focus({ preventScroll: true });
      }
      function onKey75(ev) {
        if (ev.isComposing) return;
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(); return; }
        if (ev.key === 'Tab') {
          var its = list.querySelectorAll('.bw-pick-it');
          if (!its.length) { ev.preventDefault(); return; }
          var cur2 = document.activeElement;
          if (ev.shiftKey && (cur2 === its[0] || !ov.contains(cur2))) { ev.preventDefault(); its[its.length - 1].focus(); }
          else if (!ev.shiftKey && (cur2 === its[its.length - 1] || !ov.contains(cur2))) { ev.preventDefault(); its[0].focus(); }
        }
      }
      opts.forEach(function (o) {
        var it = el('button', 'bw-pick-it'); it.type = 'button';
        it.setAttribute('role', 'option');
        it.setAttribute('aria-selected', o.value === cur ? 'true' : 'false');
        it.appendChild(el('span', 'bw-pick-tx', o.label));
        it.insertAdjacentHTML('beforeend', '<svg class="bw-pick-ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg>');
        it.addEventListener('click', function () {
          var changed = o.value !== cur;
          cur = o.value; paint(); close();
          if (changed) {
            b.dispatchEvent(new Event('input', { bubbles: true }));
            b.dispatchEvent(new Event('change', { bubbles: true }));
          }
        });
        list.appendChild(it);
      });
      card.appendChild(list);
      ov.appendChild(card);
      ov.addEventListener('click', function (ev) { if (ev.target === ov) close(); });
      ov.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') { ev.stopPropagation(); close(); return; }
        /* loopnight62: listbox arrows/Home/End, mirroring ui/miniapp pickers */
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return;
        var items = Array.prototype.slice.call(list.querySelectorAll('.bw-pick-it'));
        var i = items.indexOf(document.activeElement);
        if (!items.length) return;
        ev.preventDefault();
        var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
          : ev.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
        items[next].focus({ preventScroll: true });
        if (items[next].scrollIntoView) items[next].scrollIntoView({ block: 'nearest' });
      });
      document.body.appendChild(ov);
      Array.prototype.forEach.call(document.body.children, function (n) {
        if (n === ov || n.contains(ov) || n.hasAttribute('inert')) return;
        n.setAttribute('inert', ''); inerted75.push(n);
      });
      document.addEventListener('keydown', onKey75, true);
      b.setAttribute('aria-expanded', 'true');
      var sel = list.querySelector('[aria-selected="true"]') || list.firstChild;
      if (sel) sel.focus({ preventScroll: true });
    });
    return b;
  }
  function pick(options, value, title) {
    if (window.BwUi && BwUi.pickField) {
      return BwUi.pickField({ options: options, value: value, title: title, className: 'sp-inp' });
    }
    return pickFallback(options, value, title, 'sp-inp');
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
  function fmtDate(at) { var d = bwTs102(at); return (at && !isNaN(d.getTime())) ? d.toLocaleDateString(document.documentElement.lang || undefined) : ''; }
  /* loopnight39: unguarded toLocaleString printed 'Invalid Date'. */
  function fmtDateTime(at, opts) {
    var d = bwTs102(at);
    if (!at || isNaN(d.getTime())) return '';
    /* loop80: no-opts callers got seconds; month opts read as this
       year for a next-year expiry. Same rule as bwDateStr. */
    var o80 = opts ? Object.assign({}, opts)
      : { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    if (o80.month && !o80.year && d.getFullYear() !== new Date().getFullYear()) o80.year = 'numeric';
    return d.toLocaleString(document.documentElement.lang || undefined, o80);
  }
  var IC = {
    grid: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/></svg>',
    space: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M20.2 9.5c.8 3.4-2.6 7.3-7.6 8.7S3.4 17.6 3.1 14.2c-.3-3 2.4-6.2 6.4-7.9"/><path d="M18.6 4.6l1.9-.4-.5 1.9"/></svg>',
    panel: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M9.5 4.5v15"/></svg>',
    sliders: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 8h9M17.5 8H20M4 16h3M11.5 16H20"/><circle cx="15" cy="8" r="2.3"/><circle cx="9" cy="16" r="2.3"/></svg>',
    proj: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3.5" y="4.5" width="17" height="15" rx="3.5"/><path d="M3.5 9.5h17M9 9.5v10"/></svg>',
    team: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 19.5c.6-3 2.8-4.5 5.5-4.5s4.9 1.5 5.5 4.5"/><circle cx="17" cy="9.5" r="2.6"/><path d="M16.5 15.2c2.3.2 3.9 1.6 4.4 4.3"/></svg>',
    art: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 20 8v8l-8 4.5L4 16V8z"/><path d="M4 8l8 4.5L20 8M12 12.5v8"/></svg>',
    dev: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/></svg>',
    app: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M4 9.5h16"/></svg>',
    page: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="5" y="3.5" width="14" height="17" rx="2.5"/><path d="M9 8.5h6M9 12.5h6M9 16.5h4"/></svg>',
    tool: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M5 20V11M12 20V5M19 20v-6"/></svg>',
    game: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="8" width="18" height="9" rx="4.5"/><path d="M8 11v3M6.5 12.5h3"/><circle cx="15.5" cy="11.5" r=".8" fill="currentColor"/><circle cx="18" cy="14" r=".8" fill="currentColor"/></svg>',
    plus: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
    send: '<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 9.8z"/></svg>',
  };
  function icon(name) { var s = el('span', 'sp-ic'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = IC[name] || IC.app; return s; }

  var css = [
    /* --- Muse top: separated floating segments, centre vertical stack --- */
    '.ag-head{position:absolute;top:calc(var(--bw-safe-top,env(safe-area-inset-top,0px)) + 8px);left:12px;right:12px;min-height:48px;padding:0;background:transparent;border-bottom:0;backdrop-filter:none;-webkit-backdrop-filter:none;align-items:flex-start;pointer-events:none;z-index:6}',
    '.ag-head>*{pointer-events:auto}',
    '.ag-head .sp{display:none}',
    '#agSideBtn{width:48px;height:48px;flex:none;border-radius:50%;background:transparent;border:0;box-shadow:none;display:flex;align-items:center;justify-content:center;color:var(--ink)}', /* topbar-naked 2026-12-28: no outer circle, 48px hit area */
    '.bw-top-right{display:flex;gap:6px;flex:none;margin-inline-start:auto}',
    '.bw-top-right .icon-b{width:48px;height:48px;min-width:48px;border-radius:50%;background:transparent;border:0;box-shadow:none;display:flex;align-items:center;justify-content:center;color:var(--ink);padding:0}', /* topbar-naked: search/sliders naked, hit area 48 */
    '.bw-top-right .ag-filesbtn{width:44px;height:44px;min-width:44px;border-radius:50%;background:var(--glass-bg);border:1px solid var(--line);backdrop-filter:blur(24px) saturate(1.4);-webkit-backdrop-filter:blur(24px) saturate(1.4);box-shadow:var(--shadow-3);display:flex;align-items:center;justify-content:center;color:var(--ink);padding:0}',
    '.bw-top-right .ag-filesbtn span{display:none}',
    '.bw-top-right .ag-meterbtn{height:44px;border-radius:999px;background:var(--glass-bg);border:1px solid var(--line);backdrop-filter:blur(24px) saturate(1.4);box-shadow:var(--shadow-3);padding:0 12px;color:var(--ink)}',
    '.ag-head .ag-botbtn{position:absolute;left:50%;top:0;transform:translateX(-50%);width:48px;min-width:48px;max-width:48px;height:48px;flex-direction:row;align-items:center;justify-content:center;gap:0;padding:0; /* loopcont50 avatar only */background:var(--glass-bg);border:1px solid var(--line);border-radius:999px;box-shadow:var(--shadow-3);backdrop-filter:blur(24px) saturate(1.4);-webkit-backdrop-filter:blur(24px) saturate(1.4)}',
    '.ag-head .ag-botbtn:hover{background:var(--glass-bg)}',
    '.ag-botav-wrap{width:34px;height:34px;border-radius:50%;background:var(--glass-bg);border:1px solid var(--line);box-shadow:var(--shadow-3);display:flex;align-items:center;justify-content:center;overflow:hidden;flex:none}',
    '#agBotAv{width:34px;height:34px;object-fit:cover;border-radius:50%}',
    '.ag-botmeta{display:none; /* loopcont50 avatar only, tap opens detail */ x-display:flex;flex-direction:column;align-items:flex-start;gap:0;min-width:0;max-width:100%}',
    '#agBotName{font-size:14.5px;font-weight:650;line-height:1.2;color:var(--ink);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:170px}',
    '#agBotSub{display:block;font-size:11.5px;font-weight:550;color:var(--ink-2);line-height:1.25;white-space:nowrap;max-width:170px;overflow:hidden;text-overflow:ellipsis}',
    '#agBotSub:empty{display:none}',
    /* batch10: scroll/empty top reserve lives only in app.css
       (--bw-top-reserve); the old 140/64 injection was dead code
       beaten by body-prefixed app.css rules. */
    '.ag-head.bw-scrolled .bw-top-right .ag-filesbtn,.ag-head.bw-scrolled .ag-botbtn{box-shadow:var(--shadow-4)}', /* topbar-naked: naked three cast no shadow */
    '#agSideBtn:active,.bw-top-right .icon-b:active,.bw-top-right .ag-filesbtn:active{transform:scale(.96)}'
    +'.ag-head .ag-botbtn:active{transform:translateX(-50%) scale(.96)}',
    '#agSideBtn,.bw-top-right .icon-b,.bw-top-right .ag-filesbtn,.ag-head .ag-botbtn{transition:transform .09s ease-out,box-shadow .16s ease-out}',
    /* --- messages + cards: neutral monochrome, plain assistant text --- */
    '.msg-a{background:transparent;box-shadow:none;max-width:100%;padding:2px 2px;font-size:15.5px;line-height:1.65}',
    '.msg-u{background:var(--chip);color:var(--ink);border-radius:20px 20px 6px 20px;font-size:15.5px}',
    '.ag-welchip{border-radius:16px;min-height:56px;background:var(--card);transition:transform .09s ease-out}',
    '.ag-welchip:active{transform:scale(.98)}',
    '.ag-panel-row{min-height:48px;border-radius:14px}',
    '.ag-panel-row:active{transform:scale(.985)}',
    /* --- composer --- */
    '.composer{border-radius:28px;transition:border-radius .2s ease-out,box-shadow .2s ease-out}',
    '.composer:focus-within{border-radius:24px}',
    '.send-b{background:var(--ink);color:var(--card);border-radius:50%;width:44px;height:44px;flex:none}',
    '.send-b:active{transform:scale(.94)}',
    '.model-b{background:var(--chip);color:var(--ink);border-radius:999px}',
    '#agSpaceBtn{width:40px;height:40px;border-radius:12px;background:var(--chip);border:0;color:var(--ink);display:flex;align-items:center;justify-content:center;flex:none;cursor:pointer}',
    '#agSpaceBtn:active{transform:scale(.94)}',
    /* --- model bottom sheet --- */
    '#modelModal{align-items:flex-end;justify-content:center}',
    '#modelModal .modal-card{width:100%;max-width:560px;border-radius:28px 28px 0 0;margin:0;animation:bw-sheet-up .32s cubic-bezier(.32,.72,.24,1)}',
    '@keyframes bw-sheet-up{from{transform:translateY(48px);opacity:.4}to{transform:none;opacity:1}}',
    '@keyframes bw-drawer-in{from{transform:translateX(40px);opacity:.5}to{transform:none;opacity:1}}',
    '[dir=rtl] .sp-drawer{animation-name:bw-drawer-in-rtl}',
    '@keyframes bw-drawer-in-rtl{from{transform:translateX(-40px);opacity:.5}to{transform:none;opacity:1}}',
    '@keyframes bw-fade-in{from{opacity:0}to{opacity:1}}',
    '.p69-drawer,.p45-drawer,.p1-drawer{animation:bw-drawer-in .28s cubic-bezier(.32,.72,.24,1)}',
    '.p69-scrim,.p45-scrim,.p1-scrim{animation:bw-fade-in .28s ease-out}',
    '.chatlog .msg-a,.chatlog .msg-u{animation:bw-msg-in .22s ease-out}',
    '@keyframes bw-msg-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
    '@media (prefers-reduced-motion:reduce){.p69-drawer,.p45-drawer,.p1-drawer,.sp-drawer,#modelModal .modal-card,.chatlog .msg-a,.chatlog .msg-u{animation:none}}',
    /* --- My Space drawer --- */
    '.sp-scrim{position:fixed;inset:0;z-index:92;background:rgba(0,0,0,.45);animation:bw-fade-in .28s ease-out}',
    '.sp-drawer{position:fixed;top:0;right:0;bottom:0;width:min(480px,100%);z-index:93;background:var(--bg);color:var(--ink);box-shadow:-16px 0 48px rgba(0,0,0,.32);display:flex;flex-direction:column;animation:bw-drawer-in .28s cubic-bezier(.32,.72,.24,1)}',
    '[dir=rtl] .sp-drawer{right:auto;left:0}',
    '.sp-hd{display:flex;align-items:center;gap:10px;padding:calc(var(--bw-safe-top,env(safe-area-inset-top,0px)) + 14px) 18px 4px}',
    '.sp-hd h2{font-size:24px;font-weight:700;letter-spacing:-.02em;margin:0;flex:1}',
    '.sp-body{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:6px 18px calc(40px + env(safe-area-inset-bottom,0px));flex:1}',
    '.sp-sub{color:var(--ink-2);font-size:13.5px;line-height:1.55;margin:2px 0 6px}',
    '.sp-sec{display:flex;align-items:baseline;margin:22px 0 10px}',
    '.sp-sec b{font-size:16px;font-weight:650}.sp-sec span{margin-inline-start:auto;font-size:13px;color:var(--ink-2)}',
    '.sp-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:11px}',
    '.sp-prod{min-width:0;text-align:start;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px;min-height:112px;color:var(--ink);font:inherit;cursor:pointer;transition:transform .09s ease-out}',
    '.sp-prod:active{transform:scale(.98)}',
    '.sp-tile{width:36px;height:36px;border-radius:11px;background:var(--chip);color:var(--ink);display:flex;align-items:center;justify-content:center;margin-bottom:10px;flex:none}',
    '.sp-prod b{font-size:15px;display:block;overflow-wrap:anywhere}.sp-prod small{color:var(--ink-2);font-size:12.5px;line-height:1.45;display:block;margin-top:3px;overflow-wrap:anywhere}',
    '.sp-run{margin-top:9px;font-size:12px;color:var(--ink-2);display:flex;align-items:center;gap:6px}',
    '.sp-dot{width:6px;height:6px;border-radius:50%;background:#34c759;flex:none}',
    '.sp-group{background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden}',
    '.sp-row{width:100%;box-sizing:border-box;display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:11px 15px;min-height:60px;background:transparent;border:0;color:var(--ink);font:inherit;text-align:start;cursor:pointer}',
    '.sp-row+.sp-row{border-top:1px solid var(--line)}',
    '.sp-row .sp-tile{margin:0}.sp-row>span:not(.sp-tile):not(.sp-n){min-width:0;flex:1 1 180px}.sp-row b{font-size:15px;display:block;font-weight:600;overflow-wrap:anywhere}',
    '.sp-row small{color:var(--ink-2);font-size:12.5px;display:block;margin-top:1px;overflow-wrap:anywhere}',
    '.sp-row .sp-n{margin-inline-start:auto;color:var(--ink-2);font-size:13px;white-space:nowrap;flex:none}',
    '.sp-card{background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px 15px;margin:10px 0}',
    '.sp-card-t{font-weight:650;font-size:15px;line-height:1.45}',
    '.sp-meta{font-size:12.5px;color:var(--ink-2);margin-top:3px;line-height:1.55;white-space:pre-wrap;word-break:break-word}',
    '.sp-btnrow{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}',
    '.sp-btn{flex:none;max-width:100%;margin-inline-start:auto;overflow-wrap:anywhere;border:1px solid var(--line);background:var(--chip);color:var(--ink);border-radius:999px;padding:8px 15px;cursor:pointer;font-size:13.5px;font-weight:600;min-height:40px;font-family:inherit}',
    '.sp-btn.primary{background:var(--ink);color:var(--card);border-color:transparent}',
    '.sp-btn:active{transform:scale(.96)}.sp-btn:disabled{opacity:.5}',
    '.sp-inp{width:100%;box-sizing:border-box;border:1px solid var(--line);border-radius:14px;padding:11px 13px;background:var(--field,transparent);color:var(--ink);margin:5px 0;font-size:14.5px;outline:none;font-family:inherit}',
    '.sp-code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.5;min-height:220px}',
    '.sp-members{display:flex;align-items:center;gap:8px;margin:10px 0 2px;flex-wrap:wrap}',
    '.sp-av{width:34px;height:34px;border-radius:50%;background:var(--chip);color:var(--ink);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;border:2px solid var(--bg);margin-inline-end:-10px}',
    '.sp-check{display:flex;align-items:center;gap:10px;min-height:48px;font-size:14.5px;cursor:pointer}',
    '.sp-check input{width:20px;height:20px;accent-color:var(--ink)}',
    '.sp-preview{width:100%;height:340px;border:1px solid var(--line);border-radius:16px;background:var(--card)}',
    '.sp-ic{display:inline-flex;flex:none}',
    '.sp-notif-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--bad,#c0392b);margin-inline-end:7px;vertical-align:2px}',
    /* loopcont13: sidebar unread pill, same shape/cap as the approval badge */
    '.sp-notif-badge{display:inline-block;min-width:18px;text-align:center;border-radius:999px;background:var(--bad,#c0392b);color:#fff;font-size:12px;padding:1px 6px;margin-inline-start:6px;vertical-align:2px}',
    '#agSpaceBtn{position:relative}',
    '.sp-notif-pip{position:absolute;top:2px;inset-inline-end:2px;width:8px;height:8px;border-radius:50%;background:var(--bad,#c0392b);pointer-events:none}',
    '.xa-badge{display:inline-flex;align-items:center;gap:4px;border:1px solid var(--line);border-radius:999px;padding:1px 8px;font-size:12px;font-weight:650;color:var(--ink)}',
    '.xa-step{display:flex;gap:10px;align-items:flex-start;padding:9px 0}',
    '.xa-step+.xa-step{border-top:1px solid var(--line)}',
    '.xa-num{width:24px;height:24px;border-radius:50%;background:var(--chip);color:var(--ink);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700;flex:none;margin-top:1px}',
    '.xa-mono{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;word-break:break-all}',
    '.xa-grid{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px 8px;margin:14px 0 4px}',
    '.xa-app{min-width:0;display:flex;flex-direction:column;align-items:center;gap:6px;background:transparent;border:0;padding:4px 0 2px;color:var(--ink);font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;touch-action:manipulation}',
    '.xa-app:active .xa-ic{transform:scale(.92)}',
    '.xa-ic{position:relative;width:56px;height:56px;border-radius:16px;display:flex;align-items:center;justify-content:center;color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.18),inset 0 0 0 1px rgba(255,255,255,.14);transition:transform .12s ease-out}',
    '.xa-ic svg{width:30px;height:30px;display:block}',
    '.xa-dot{position:absolute;top:-3px;right:-3px;width:13px;height:13px;border-radius:50%;background:#34c759;border:2.5px solid var(--bg)}',
    '.xa-dot.dl{background:var(--ink)}',
    '.xa-dot.up{background:#ff9f0a}',
    '.xa-name{font-size:12.5px;font-weight:600;line-height:1.25;text-align:center;max-width:100%;overflow-wrap:anywhere;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
    '.xa-st{font-size:12px;color:var(--ink-2);line-height:1.2;text-align:center;max-width:76px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.xa-hint{font-size:12px;color:var(--ink-2);text-align:center;margin:10px 0 2px}',
    '.xa-sheet-scrim{position:fixed;inset:0;z-index:96;background:rgba(0,0,0,.45);animation:bw-fade-in .24s ease-out}',
    '.xa-sheet{position:fixed;left:0;right:0;bottom:0;z-index:97;background:var(--bg);color:var(--ink);border-radius:28px 28px 0 0;padding:10px 18px calc(18px + env(safe-area-inset-bottom,0px));max-width:560px;margin:0 auto;box-shadow:0 -16px 48px rgba(0,0,0,.32);animation:bw-sheet-up .3s cubic-bezier(.32,.72,.24,1);max-height:86vh;overflow-y:auto}',
    '.xa-grab{width:40px;height:5px;border-radius:999px;background:var(--chip);margin:2px auto 14px}',
    '.xa-sheet-hd{display:flex;align-items:center;gap:13px;margin-bottom:4px}',
    '.xa-sheet-hd .xa-ic{width:52px;height:52px;border-radius:15px;flex:none}',
    '.xa-sheet-hd b{font-size:17px;display:block}',
    '.xa-sheet-hd small{color:var(--ink-2);font-size:12.5px;display:block;margin-top:2px;line-height:1.45}',
    '.xa-acts{background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden;margin-top:14px}',
    '.xa-act{width:100%;box-sizing:border-box;display:flex;align-items:center;gap:12px;min-height:54px;padding:10px 15px;background:transparent;border:0;color:var(--ink);font:inherit;font-size:15px;font-weight:600;text-align:start;cursor:pointer;text-decoration:none}',
    '.xa-act+.xa-act{border-top:1px solid var(--line)}',
    '.xa-act:active{background:var(--chip)}',
    '.xa-act .xa-chev{margin-inline-start:auto;color:var(--ink-2);font-weight:400}',
    '.xa-act.danger{color:#e5484d}',
    '@media (max-width:380px){.bw-top-right .ag-meterbtn{display:none}#agBotName{max-width:30vw}}',
  ].join('');
  var style = el('style'); style.textContent = css; document.head.appendChild(style);

  /* ---------- top restructure (nodes move, listeners survive) ---------- */
  function restructureTop() {
    var head = document.querySelector('.ag-head');
    if (!head || head.querySelector('.bw-top-right')) return;
    var side = document.getElementById('agSideBtn');
    if (side) side.innerHTML = IC.panel;
    var set = document.getElementById('agSetBtn');
    if (set) set.innerHTML = IC.sliders;
    var right = el('div', 'bw-top-right');
    ['agMeterBtn', 'agFilesBtn', 'agCmdkBtn', 'agSetBtn'].forEach(function (idName) {
      var n = document.getElementById(idName);
      if (n) right.appendChild(n);
    });
    head.appendChild(right);
    var scroll = document.querySelector('.ag-scroll');
    if (scroll) {
      var scrolled = null;
      scroll.addEventListener('scroll', function () {
        var on = scroll.scrollTop > 8;
        if (on !== scrolled) { scrolled = on; head.classList.toggle('bw-scrolled', on); }
      }, { passive: true });
    }
  }

  /* loop338: notifications strict proof. The badge, the workspace
     notifications section and the mark-read receipt all coerced any
     200 into fact: unread "0"/-1/{}/ok:false cleared the badge to a
     proven zero (failure was supposed to keep the last count),
     object title/body painted [object Object], string read/total/
     unread coerced, unread 0 beside an unread row hid Mark-all-read,
     missing/mismatched totals invented an "earlier" remainder (raw
     total minus collapsed rows also overstates it when count>1),
     and a future/object createdAt or object id poisoned the
     mark-read bound the server then always rejects. Server shape:
     unread -> {unread} (no ok), read -> {ok:true,unread}, household
     -> notifications = latest 30 collapsed groups {id,kind,title,
     body,refId,read,createdAt,count?>=2}, notificationsTotal = raw
     row count, notificationsUnread = collapsed unread groups.
     Unknown is not empty and not zero: a corrupt trio keeps the
     last proven section (or the existing load-failure face cold),
     a corrupt count keeps the last badge. Zero new copy keys. */
  function bwCnt338(v) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v
      && v >= 0 && v <= 9007199254740991;
  }
  function bwUnread338(j, needOk338) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error) return null;
    if (needOk338 ? j.ok !== true : (j.ok !== undefined && j.ok !== true)) return null;
    return bwCnt338(j.unread) ? j.unread : null;
  }
  function bwNotif338(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src) || src.error) return null;
    if (src.ok !== undefined && src.ok !== true) return null;
    var list = src.notifications, total = src.notificationsTotal,
      unread = src.notificationsUnread;
    if (!Array.isArray(list) || list.length > 30) return null;
    if (!bwCnt338(total) || !bwCnt338(unread)) return null;
    var ids338 = {}, groups338 = {}, rows338 = [], prevAt338 = Infinity;
    var sum338 = 0, shownUnread338 = 0, shownReadRaw338 = 0;
    for (var i338 = 0; i338 < list.length; i338++) {
      var n338 = list[i338];
      if (!n338 || typeof n338 !== 'object' || Array.isArray(n338)) return null;
      if (typeof n338.id !== 'string' || !n338.id || n338.id.length > 80
          || /[\s\u0000-\u001f\u007f]/.test(n338.id) || ids338[n338.id]) return null;
      if (typeof n338.kind !== 'string' || n338.kind.length > 64
          || (n338.kind && !/^[a-z][a-z0-9_]*$/.test(n338.kind))) return null;
      if (typeof n338.title !== 'string' || !n338.title.trim()
          || n338.title.length > 1000
          || /[\u0000-\u001f\u007f]/.test(n338.title)) return null;
      if (typeof n338.body !== 'string' || n338.body.length > 2000
          || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(n338.body)) return null;
      if (typeof n338.refId !== 'string' || n338.refId.length > 256) return null;
      if (typeof n338.read !== 'boolean') return null;
      if (!bwCnt338(n338.createdAt) || !n338.createdAt
          || n338.createdAt > Date.now() + 60000
          || n338.createdAt > prevAt338) return null;
      if (n338.count !== undefined
          && (!bwCnt338(n338.count) || n338.count < 2)) return null;
      var grp338 = n338.kind + '\u0001'
        + ((n338.kind === 'task_done' || n338.kind === 'task_failed')
          ? '' : n338.refId)
        + '\u0001' + n338.title + '\u0001' + (n338.read ? '1' : '0');
      if (groups338[grp338]) return null;
      ids338[n338.id] = 1; groups338[grp338] = 1;
      prevAt338 = n338.createdAt;
      var raw338 = n338.count === undefined ? 1 : n338.count;
      sum338 += raw338;
      if (n338.read) shownReadRaw338 += raw338; else shownUnread338++;
      var row338 = { id: n338.id, kind: n338.kind, title: n338.title,
        body: n338.body, refId: n338.refId, read: n338.read,
        createdAt: n338.createdAt };
      if (n338.count !== undefined) row338.count = n338.count;
      rows338.push(row338);
    }
    /* A page short of 30 groups is the whole ledger: raw sum and
       unread groups must match exactly. A full page may hide more:
       shown unread groups are a subset, and every unread group plus
       the shown read rows fits inside the raw total. */
    if (sum338 > total || shownUnread338 > unread
        || unread + shownReadRaw338 > total) return null;
    if (list.length < 30 && (sum338 !== total || shownUnread338 !== unread)) return null;
    if (!list.length && (total || unread)) return null;
    return { rows: rows338, total: total, unread: unread,
      remainder: total - sum338 };
  }
  function bwNotifCarry338(j, prev) {
    var p338 = bwNotif338(j);
    if (p338) {
      j.notifications = p338.rows;
      j.notificationsTotal = p338.total;
      j.notificationsUnread = p338.unread;
      return j;
    }
    var q338 = prev ? bwNotif338(prev) : null;
    if (q338) {
      j.notifications = q338.rows;
      j.notificationsTotal = q338.total;
      j.notificationsUnread = q338.unread;
    } else {
      j.notifications = null;
      j.notificationsTotal = null;
      j.notificationsUnread = null;
    }
    return j;
  }
  function bwHousehold338(j) {
    return !!(j && typeof j === 'object' && !Array.isArray(j) && !j.error
      && (j.ok === undefined || j.ok === true)
      && Array.isArray(j.households) && j.households.length);
  }
  /* loop339: household whole-table strict proof (loop338 residual).
     Notifications were proven, the rest of workspaceSummary coerced
     any 200 into fact: object name/title/displayName painted
     [object Object], kind {} threw on charAt, missing members/
     spaces/invites threw or painted fake-empty (a consent invite
     silently hidden), teamOpen "false" painted Team only (a
     privacy lie), canManage "false" painted dead Approve/Reject,
     string/object counts/quotas/views painted as fact, duplicate
     ids double-painted, garbage myRole showed New-product + a raw
     role, and member/invite object ids poisoned the remove/decide
     POSTs. Server shape (src/spaces.js workspaceSummary):
     households[] {id,name,ownerUserId,myRole,members[{userId,role,
     email,displayName,joinedAt}],spaces[spaceRow{id,householdId,
     slug,title,kind app|page|tool|game,description,published:false,
     publicData:false,teamOpen,visibility,views,createdBy,
     createdAt,updatedAt,htmlBytes}] <=100 updatedAt desc,
     counts{spaces=spaces.length,artifacts,devices,orgs},quotas},
     invites{incoming pending<=100,managed pending|proposed<=100}
     inviteRow{id,scope household|org,scopeId,scopeName,
     inviteeUserId,inviteeName,role,status,proposedBy,invitedBy,
     fromName,note,canManage,expiresAt,createdAt,updatedAt}
     createdAt desc, expired swept. Unknown is not empty: a corrupt
     table keeps the last proven workspace (existing failure face
     cold); notifications keep their loop338 carry. Zero new keys. */
  function bwStr339(v, max, allowEmpty339) {
    return typeof v === 'string' && v.length <= max
      && !/[\u0000-\u001f\u007f]/.test(v)
      && (allowEmpty339 || !!v.trim());
  }
  function bwId339(v) {
    return typeof v === 'string' && !!v && v.length <= 80
      && !/[\s\u0000-\u001f\u007f]/.test(v);
  }
  function bwPos339(v) { return bwCnt338(v) && v > 0; }
  function bwTs339(v) { return bwPos339(v) && v <= Date.now() + 60000; }
  function bwInvite339(inv, incoming339, ids339) {
    if (!inv || typeof inv !== 'object' || Array.isArray(inv)) return null;
    if (!bwId339(inv.id) || ids339[inv.id]) return null;
    if (inv.scope !== 'household' && inv.scope !== 'org') return null;
    if (!bwId339(inv.scopeId)) return null;
    if (!bwStr339(inv.scopeName, 200, true)) return null;
    var roles339 = inv.scope === 'household'
      ? ['admin', 'editor', 'viewer'] : ['admin', 'member', 'viewer'];
    if (roles339.indexOf(inv.role) < 0) return null;
    if (incoming339 ? inv.status !== 'pending'
        : (inv.status !== 'pending' && inv.status !== 'proposed')) return null;
    if (typeof inv.canManage !== 'boolean') return null;
    if (!bwPos339(inv.expiresAt) || inv.expiresAt <= Date.now() - 60000
        || inv.expiresAt > Date.now() + 30 * 86400000) return null;
    if (inv.inviteeUserId !== undefined && !bwPos339(inv.inviteeUserId)) return null;
    if (inv.inviteeName !== undefined && !bwStr339(inv.inviteeName, 200, true)) return null;
    if (inv.fromName !== undefined && !bwStr339(inv.fromName, 200, true)) return null;
    if (inv.note !== undefined && !bwStr339(inv.note, 500, true)) return null;
    if (inv.proposedBy !== undefined && !bwCnt338(inv.proposedBy)) return null;
    if (inv.invitedBy !== undefined && !bwCnt338(inv.invitedBy)) return null;
    if (inv.proposedBy !== undefined && inv.invitedBy !== undefined
        && !inv.proposedBy && !inv.invitedBy) return null;
    if (inv.createdAt !== undefined && !bwTs339(inv.createdAt)) return null;
    if (inv.updatedAt !== undefined
        && (!bwTs339(inv.updatedAt)
          || (inv.createdAt !== undefined && inv.updatedAt < inv.createdAt))) return null;
    if (inv.createdAt !== undefined && inv.expiresAt <= inv.createdAt) return null;
    ids339[inv.id] = 1;
    var out339 = { id: inv.id, scope: inv.scope, scopeId: inv.scopeId,
      scopeName: inv.scopeName, inviteeName: inv.inviteeName || '',
      role: inv.role, status: inv.status,
      proposedBy: inv.proposedBy || 0, invitedBy: inv.invitedBy || 0,
      fromName: inv.fromName || '', note: inv.note || '',
      canManage: inv.canManage, expiresAt: inv.expiresAt };
    if (inv.inviteeUserId !== undefined) out339.inviteeUserId = inv.inviteeUserId;
    if (inv.createdAt !== undefined) out339.createdAt = inv.createdAt;
    if (inv.updatedAt !== undefined) out339.updatedAt = inv.updatedAt;
    return out339;
  }
  function bwWorkspace339(j) {
    if (!bwHousehold338(j)) return null;
    if (!j.invites || typeof j.invites !== 'object' || Array.isArray(j.invites)
        || !Array.isArray(j.invites.incoming) || j.invites.incoming.length > 100
        || !Array.isArray(j.invites.managed) || j.invites.managed.length > 100)
      return null;
    if (j.households.length > 100) return null;
    var me339 = Number(window.BW_USER);
    var hhIds339 = {}, spIds339 = {}, households339 = [], roleByHh339 = {};
    for (var hi339 = 0; hi339 < j.households.length; hi339++) {
      var h339 = j.households[hi339];
      if (!h339 || typeof h339 !== 'object' || Array.isArray(h339)) return null;
      if (!bwId339(h339.id) || hhIds339[h339.id]) return null;
      if (!bwStr339(h339.name, 200, true)) return null;
      if (['owner', 'admin', 'editor', 'viewer'].indexOf(h339.myRole) < 0) return null;
      if (h339.ownerUserId !== undefined && !bwPos339(h339.ownerUserId)) return null;
      if (!Array.isArray(h339.members) || !h339.members.length
          || h339.members.length > 100) return null;
      if (!Array.isArray(h339.spaces) || h339.spaces.length > 100) return null;
      var c339 = h339.counts, q339 = h339.quotas;
      if (!c339 || typeof c339 !== 'object' || Array.isArray(c339)
          || !bwCnt338(c339.spaces) || !bwCnt338(c339.artifacts)
          || !bwCnt338(c339.devices) || !bwCnt338(c339.orgs)
          || c339.spaces !== h339.spaces.length) return null;
      if (!q339 || typeof q339 !== 'object' || Array.isArray(q339)
          || !bwPos339(q339.spacesPerHousehold) || q339.spacesPerHousehold > 10000
          || !bwPos339(q339.htmlBytes)) return null;
      var quotas339 = { spacesPerHousehold: q339.spacesPerHousehold,
        htmlBytes: q339.htmlBytes };
      var qKeys339 = ['versionsKept', 'dataKeysPerSpace', 'dataValueBytes',
        'dataBytesPerHousehold', 'membersPerHousehold', 'inviteDays'];
      for (var qi339 = 0; qi339 < qKeys339.length; qi339++) {
        if (q339[qKeys339[qi339]] !== undefined) {
          if (!bwPos339(q339[qKeys339[qi339]])) return null;
          quotas339[qKeys339[qi339]] = q339[qKeys339[qi339]];
        }
      }
      var memberIds339 = {}, members339 = [], owners339 = 0, ownerId339 = 0;
      var selfRole339 = null, prevJoin339 = 0;
      for (var mi339 = 0; mi339 < h339.members.length; mi339++) {
        var m339 = h339.members[mi339];
        if (!m339 || typeof m339 !== 'object' || Array.isArray(m339)) return null;
        if (!bwPos339(m339.userId) || memberIds339[m339.userId]) return null;
        if (['owner', 'admin', 'editor', 'viewer'].indexOf(m339.role) < 0) return null;
        if (!bwStr339(m339.email, 320, true) || /[\s]/.test(m339.email)) return null;
        if (!bwStr339(m339.displayName, 200, true)) return null;
        if (m339.joinedAt !== undefined
            && (!bwTs339(m339.joinedAt) || m339.joinedAt < prevJoin339)) return null;
        if (m339.joinedAt !== undefined) prevJoin339 = m339.joinedAt;
        memberIds339[m339.userId] = 1;
        if (m339.role === 'owner') { owners339++; ownerId339 = m339.userId; }
        if (bwPos339(me339) && m339.userId === me339) selfRole339 = m339.role;
        var member339 = { userId: m339.userId, role: m339.role,
          email: m339.email, displayName: m339.displayName };
        if (m339.joinedAt !== undefined) member339.joinedAt = m339.joinedAt;
        members339.push(member339);
      }
      if (owners339 !== 1) return null;
      if (h339.ownerUserId !== undefined && h339.ownerUserId !== ownerId339) return null;
      if (bwPos339(me339) && selfRole339 !== h339.myRole) return null;
      var spaces339 = [], prevUpd339 = Infinity;
      for (var si339 = 0; si339 < h339.spaces.length; si339++) {
        var sp339 = h339.spaces[si339];
        if (!sp339 || typeof sp339 !== 'object' || Array.isArray(sp339)) return null;
        if (!bwId339(sp339.id) || spIds339[sp339.id]) return null;
        if (!bwStr339(sp339.title, 200, false)) return null;
        if (['app', 'page', 'tool', 'game'].indexOf(sp339.kind) < 0) return null;
        if (!bwStr339(sp339.description, 500, true)) return null;
        if (typeof sp339.teamOpen !== 'boolean') return null;
        if (!bwCnt338(sp339.views)) return null;
        if (sp339.householdId !== undefined && sp339.householdId !== h339.id) return null;
        if (sp339.slug !== undefined
            && (typeof sp339.slug !== 'string'
              || !/^[a-z0-9][a-z0-9-]{2,47}$/.test(sp339.slug))) return null;
        if (sp339.published !== undefined && sp339.published !== false) return null;
        if (sp339.publicData !== undefined && sp339.publicData !== false) return null;
        if (sp339.visibility !== undefined
            && sp339.visibility !== (sp339.teamOpen ? 'team' : 'private')) return null;
        if (sp339.createdBy !== undefined && !bwPos339(sp339.createdBy)) return null;
        if (sp339.createdAt !== undefined && !bwTs339(sp339.createdAt)) return null;
        if (sp339.updatedAt !== undefined
            && (!bwTs339(sp339.updatedAt) || sp339.updatedAt > prevUpd339
              || (sp339.createdAt !== undefined
                && sp339.updatedAt < sp339.createdAt))) return null;
        if (sp339.updatedAt !== undefined) prevUpd339 = sp339.updatedAt;
        if (sp339.htmlBytes !== undefined && !bwCnt338(sp339.htmlBytes)) return null;
        spIds339[sp339.id] = 1;
        var space339 = { id: sp339.id, title: sp339.title, kind: sp339.kind,
          description: sp339.description, teamOpen: sp339.teamOpen,
          views: sp339.views };
        ['householdId', 'slug', 'published', 'publicData', 'visibility',
          'createdBy', 'createdAt', 'updatedAt', 'htmlBytes'].forEach(function (k339) {
          if (sp339[k339] !== undefined) space339[k339] = sp339[k339];
        });
        spaces339.push(space339);
      }
      hhIds339[h339.id] = 1;
      roleByHh339[h339.id] = h339.myRole;
      var household339 = { id: h339.id, name: h339.name, myRole: h339.myRole,
        members: members339, spaces: spaces339,
        counts: { spaces: c339.spaces, artifacts: c339.artifacts,
          devices: c339.devices, orgs: c339.orgs },
        quotas: quotas339 };
      if (h339.ownerUserId !== undefined) household339.ownerUserId = h339.ownerUserId;
      households339.push(household339);
    }
    var invIds339 = {}, invites339 = { incoming: [], managed: [] };
    var lists339 = [['incoming', true], ['managed', false]];
    for (var li339 = 0; li339 < lists339.length; li339++) {
      var list339 = j.invites[lists339[li339][0]];
      var prevInv339 = Infinity;
      for (var ii339 = 0; ii339 < list339.length; ii339++) {
        var inv339 = bwInvite339(list339[ii339], lists339[li339][1], invIds339);
        if (!inv339) return null;
        if (inv339.createdAt !== undefined && inv339.createdAt > prevInv339) return null;
        if (inv339.createdAt !== undefined) prevInv339 = inv339.createdAt;
        /* A managed household invite's canManage is computed from my
           role in that household; a mismatch paints dead buttons. */
        if (!lists339[li339][1] && inv339.scope === 'household'
            && roleByHh339[inv339.scopeId] !== undefined
            && inv339.canManage !== (roleByHh339[inv339.scopeId] === 'owner'
              || roleByHh339[inv339.scopeId] === 'admin')) return null;
        invites339[lists339[li339][0]].push(inv339);
      }
    }
    return { households: households339, invites: invites339 };
  }
  function bwWorkspaceApply339(j) {
    var p339 = bwWorkspace339(j);
    if (!p339) return false;
    j.households = p339.households;
    j.invites = p339.invites;
    return true;
  }
  /* loop345: editor/create strict proof (loop344 residual). The
     workspace table was proven (loop339), the product editor was
     not: any 2xx detail painted (object title [object Object],
     unvalidated slug into the preview iframe/link, teamOpen
     "false" as Team only -- a privacy lie, isOwner "false" with
     a live Delete, bogus myRole with Save, arbitrary/duplicate/
     over-kept version rows whose rollback POSTs poisoned ids),
     the editor poll only checked space.id, and create/save/
     team/delete/rollback receipts were any 2xx JSON = success
     (drafts cleared, Saved toast, switch flipped, workspace
     reload). Server shape (src/spaces.js getSpace/spaceRow):
     detail {space{id,householdId,slug,title<=80,kind,
     description<=200,published:false,publicData:false,teamOpen,
     visibility,views,createdBy,createdAt,updatedAt,htmlBytes,
     html<=512KiB},versions[{id,title,createdBy,createdAt,bytes}]
     <=10 desc,myRole,isOwner}; create/update/rollback {space};
     delete {ok:true,deleted:true}. A non-owner only ever sees a
     team-open product; myRole owner implies isOwner. Unknown is
     not empty: corrupt detail takes the existing error face
     (poll keeps the last good editor), a corrupt receipt keeps
     form/editor/drafts and throws into the existing failure
     toast. Zero new keys. */
  function bwName345(v, max, allowEmpty345) {
    if (typeof v !== 'string' || v !== v.trim()
        || /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u115f\u1160\u17b4\u17b5\u180b-\u180e\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufff9-\ufffb]/.test(v)
        || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(v)
        || /\s\s/.test(v)) return false;
    var n345 = Array.from(v).length;
    return n345 <= max && (allowEmpty345 || n345 > 0);
  }
  function bwHtmlBytes345(html) {
    if (typeof TextEncoder !== 'undefined') {
      try { return new TextEncoder().encode(html).length; } catch (e) { return -1; }
    }
    var n345 = 0;
    for (var i345 = 0; i345 < html.length; i345++) {
      var c345 = html.charCodeAt(i345);
      if (c345 < 128) n345 += 1;
      else if (c345 < 2048) n345 += 2;
      else if (c345 >= 55296 && c345 <= 56319) { n345 += 4; i345++; }
      else n345 += 3;
    }
    return n345;
  }
  function bwSpaceRow345(sp) {
    if (!sp || typeof sp !== 'object' || Array.isArray(sp)) return null;
    if (!bwId339(sp.id) || !bwId339(sp.householdId)) return null;
    if (typeof sp.slug !== 'string'
        || !/^[a-z0-9][a-z0-9-]{2,47}$/.test(sp.slug)) return null;
    if (!bwName345(sp.title, 80, false)) return null;
    if (['app', 'page', 'tool', 'game'].indexOf(sp.kind) < 0) return null;
    if (!bwName345(sp.description, 200, true)) return null;
    if (sp.published !== false || sp.publicData !== false) return null;
    if (typeof sp.teamOpen !== 'boolean'
        || sp.visibility !== (sp.teamOpen ? 'team' : 'private')) return null;
    if (!bwCnt338(sp.views) || !bwPos339(sp.createdBy)) return null;
    if (!bwTs339(sp.createdAt) || !bwTs339(sp.updatedAt)
        || sp.updatedAt < sp.createdAt) return null;
    if (typeof sp.html !== 'string' || sp.html.length > 512 * 1024
        || /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(sp.html)
        || sp.htmlBytes !== bwHtmlBytes345(sp.html)
        || sp.htmlBytes > 512 * 1024) return null;
    return { id: sp.id, householdId: sp.householdId, slug: sp.slug,
      title: sp.title, kind: sp.kind, description: sp.description,
      published: false, publicData: false, teamOpen: sp.teamOpen,
      visibility: sp.visibility, views: sp.views,
      createdBy: sp.createdBy, createdAt: sp.createdAt,
      updatedAt: sp.updatedAt, htmlBytes: sp.htmlBytes, html: sp.html };
  }
  function bwSpaceReceipt345(j, expectId345) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || (j.ok !== undefined && j.ok !== true)) return null;
    var sp345 = bwSpaceRow345(j.space);
    if (!sp345 || (expectId345 && sp345.id !== expectId345)) return null;
    return sp345;
  }
  function bwSpaceDetail345(j, expectId345) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || (j.ok !== undefined && j.ok !== true)) return null;
    var sp345 = bwSpaceRow345(j.space);
    if (!sp345 || (expectId345 && sp345.id !== expectId345)) return null;
    if (['owner', 'admin', 'editor', 'viewer'].indexOf(j.myRole) < 0) return null;
    if (typeof j.isOwner !== 'boolean') return null;
    if (j.myRole === 'owner' && !j.isOwner) return null;
    if (!j.isOwner && !sp345.teamOpen) return null;
    if (!Array.isArray(j.versions) || j.versions.length > 10) return null;
    var ids345 = {}, versions345 = [], prev345 = Infinity;
    for (var i345 = 0; i345 < j.versions.length; i345++) {
      var v345 = j.versions[i345];
      if (!v345 || typeof v345 !== 'object' || Array.isArray(v345)) return null;
      if (!bwId339(v345.id) || ids345[v345.id]) return null;
      if (!bwName345(v345.title, 80, false)) return null;
      if (!bwPos339(v345.createdBy)) return null;
      if (!bwTs339(v345.createdAt) || v345.createdAt > prev345
          || v345.createdAt < sp345.createdAt) return null;
      if (!bwCnt338(v345.bytes) || v345.bytes > 512 * 1024) return null;
      ids345[v345.id] = 1; prev345 = v345.createdAt;
      versions345.push({ id: v345.id, title: v345.title,
        createdBy: v345.createdBy, createdAt: v345.createdAt,
        bytes: v345.bytes });
    }
    return { space: sp345, versions: versions345,
      myRole: j.myRole, isOwner: j.isOwner };
  }
  /* loop346: invite/member receipts + boot toast strict proof
     (loop345 residual). The workspace table was proven (loop339)
     and the editor (loop345), but every team receipt was any 2xx
     JSON = success: invite create cleared the email draft and
     reloaded, accept/decline/approve/reject/revoke/resend
     reloaded as if the decision landed, member remove reloaded
     as if the member was evicted, and the boot toast counted
     j.incoming.length unproven (a string "abc" toasted 3
     invitations; duplicate/expired/foreign rows counted).
     Server shape (src/spaces.js createInvite/decideInvite/
     removeHouseholdMember/listInvitesForUser): create -> 201
     {invite:inviteRow, proposal:boolean} (admin = pending +
     invitedBy=me + canManage, member = proposed + proposedBy=me);
     decide -> {invite:inviteRow} landing accepted|declined|
     pending|rejected|revoked per action (approve/resend may land
     accepted when the invitee already joined, accept may land
     revoked for a dead scope); remove -> {ok:true}; GET invites
     -> {incoming[pending]<=100, managed[pending|proposed]<=100}
     createdAt desc. inviteRow is always full {id,scope,scopeId,
     scopeName<=80 (household 60/org 80 cleanDisplayName),
     inviteeUserId,inviteeName<=40,role (never owner),status,
     proposedBy,invitedBy,fromName<=40,note<=200,canManage,
     expiresAt,createdAt,updatedAt}; inviteDays=7, so a fresh
     invite expires exactly createdAt+7d and approve/resend
     exactly updatedAt+7d. Unknown is not success: a corrupt
     receipt keeps the card/form/draft/member and throws into the
     existing btn failure toast (a landed action then answers
     its mapped not-pending/not-found code on retry, and the
     workspace poll/reopen shows the truth); a corrupt boot
     table stays quiet instead of inventing a count. Zero new
     copy keys. */
  function bwInviteRow346(inv) {
    if (!inv || typeof inv !== 'object' || Array.isArray(inv)) return null;
    if (!bwId339(inv.id) || !bwId339(inv.scopeId)) return null;
    if (inv.scope !== 'household' && inv.scope !== 'org') return null;
    var roles346 = inv.scope === 'household'
      ? ['admin', 'editor', 'viewer'] : ['admin', 'member', 'viewer'];
    if (roles346.indexOf(inv.role) < 0) return null;
    if (['pending', 'proposed', 'accepted', 'declined', 'rejected',
        'revoked'].indexOf(inv.status) < 0) return null;
    if (!bwName345(inv.scopeName, 80, true)
        || !bwName345(inv.inviteeName, 40, true)
        || !bwName345(inv.fromName, 40, true)
        || !bwName345(inv.note, 200, true)) return null;
    if (!bwPos339(inv.inviteeUserId)) return null;
    if (!bwCnt338(inv.proposedBy) || !bwCnt338(inv.invitedBy)) return null;
    if (!inv.proposedBy && !inv.invitedBy) return null;
    if (inv.inviteeUserId === inv.proposedBy
        || inv.inviteeUserId === inv.invitedBy) return null;
    if (typeof inv.canManage !== 'boolean') return null;
    if (!bwTs339(inv.createdAt) || !bwTs339(inv.updatedAt)
        || inv.updatedAt < inv.createdAt) return null;
    if (!bwPos339(inv.expiresAt) || inv.expiresAt <= inv.createdAt
        || inv.expiresAt > inv.updatedAt + 7 * 86400000 + 60000) return null;
    if ((inv.status === 'pending' || inv.status === 'proposed')
        && (inv.expiresAt <= Date.now() - 60000
          || inv.expiresAt > Date.now() + 7 * 86400000 + 60000)) return null;
    return { id: inv.id, scope: inv.scope, scopeId: inv.scopeId,
      scopeName: inv.scopeName, inviteeUserId: inv.inviteeUserId,
      inviteeName: inv.inviteeName, role: inv.role, status: inv.status,
      proposedBy: inv.proposedBy, invitedBy: inv.invitedBy,
      fromName: inv.fromName, note: inv.note, canManage: inv.canManage,
      expiresAt: inv.expiresAt, createdAt: inv.createdAt,
      updatedAt: inv.updatedAt };
  }
  function bwInviteReceipt346(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || (j.ok !== undefined && j.ok !== true)) return null;
    return bwInviteRow346(j.invite);
  }
  function bwDecide346(j, inv, action) {
    var row346 = bwInviteReceipt346(j);
    if (!row346 || !inv) return null;
    var land346 = { accept: ['accepted', 'revoked'],
      decline: ['declined'], approve: ['pending', 'accepted'],
      reject: ['rejected'], revoke: ['revoked'],
      resend: ['pending', 'accepted'] }[action];
    if (!land346 || land346.indexOf(row346.status) < 0) return null;
    if (row346.id !== inv.id || row346.scope !== inv.scope
        || row346.scopeId !== inv.scopeId || row346.role !== inv.role
        || row346.proposedBy !== (inv.proposedBy || 0)) return null;
    if (inv.inviteeUserId !== undefined
        && row346.inviteeUserId !== inv.inviteeUserId) return null;
    if (inv.createdAt !== undefined && row346.createdAt !== inv.createdAt)
      return null;
    if (inv.note !== undefined && row346.note !== inv.note) return null;
    if (inv.updatedAt !== undefined && row346.updatedAt < inv.updatedAt)
      return null;
    var me346 = Number(window.BW_USER);
    if ((action === 'accept' || action === 'decline')
        && bwPos339(me346) && row346.inviteeUserId !== me346) return null;
    if (action === 'approve' && row346.status === 'pending') {
      if (bwPos339(me346) && row346.invitedBy !== me346) return null;
      if (row346.expiresAt - row346.updatedAt !== 7 * 86400000) return null;
    } else if (action === 'resend' && row346.status === 'pending') {
      if (row346.invitedBy !== (inv.invitedBy || 0)) return null;
      if (row346.expiresAt - row346.updatedAt !== 7 * 86400000) return null;
    } else {
      if (row346.invitedBy !== (inv.invitedBy || 0)) return null;
      if (inv.expiresAt !== undefined && row346.expiresAt !== inv.expiresAt)
        return null;
    }
    return row346;
  }
  function bwBootInvites346(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || (j.ok !== undefined && j.ok !== true)) return null;
    if (!Array.isArray(j.incoming) || j.incoming.length > 100
        || !Array.isArray(j.managed) || j.managed.length > 100) return null;
    var ids346 = {}, me346 = Number(window.BW_USER);
    var lists346 = [[j.incoming, ['pending']],
      [j.managed, ['pending', 'proposed']]];
    for (var li346 = 0; li346 < lists346.length; li346++) {
      var prev346 = Infinity;
      for (var ii346 = 0; ii346 < lists346[li346][0].length; ii346++) {
        var row346 = bwInviteRow346(lists346[li346][0][ii346]);
        if (!row346 || ids346[row346.id]
            || lists346[li346][1].indexOf(row346.status) < 0
            || row346.createdAt > prev346) return null;
        if (!li346 && bwPos339(me346) && row346.inviteeUserId !== me346)
          return null;
        ids346[row346.id] = 1; prev346 = row346.createdAt;
      }
    }
    return j.incoming.length;
  }
  /* loop340: ext-apps whole-table strict proof (loop339 residual).
     Notifications and the household table were proven, the ext-apps
     leg still coerced any 200 into fact: poll only checked
     Array.isArray(apps), loadExtApps accepted any truthy body, and
     the xaSetState/decide receipts overwrote extState whole with no
     proof at all -- missing actions painted fake-empty (a pending
     consent action silently hidden), null rows threw mid-render,
     object name/target/text/detail painted [object Object],
     builtin/updateAvailable "false" painted Built-in / Update
     available lies, hosted+sha256 "x" painted Signature verified,
     javascript:/evil-https download, official, web, deep-link and
     space urls rode xaGo/window.open, unknown or duplicate app ids
     painted dead tiles, an expired pending action painted Approve
     the server must refuse, and a tier mismatch painted a tier lie
     on the consent card. Server shape (src/ext-apps.js
     extAppsSummary): apps = catalogView of the fixed 8-app catalog
     in order, gms:null, variants, maxInstallAttempts, actions =
     open(pending|approved|claimed) + recent deduped, audit latest
     30 desc. The catalog identity (id order, name, pkg, builtin,
     route, official/web/download urls+source, webKind, deepLink,
     spaceUrl) is pinned below -- a catalog change ships with the
     asset, like the role/kind sets in loop339; version, size and
     hash pins may move and are format-proven. Unknown is not
     empty: a corrupt table keeps the last proven section (the
     existing in-section error card cold); a corrupt refresh
     receipt after a landed POST keeps the last proven section and
     resolves instead of replaying the save. Zero new copy keys. */
  var XA_CAT340 = [
    { id: 'telegram', builtin: true, route: 'builtin', name: 'Telegram',
      pkg: 'org.telegram.messenger.web', playPkg: 'org.telegram.messenger',
      officialUrl: 'https://telegram.org/android', dlKind: 'hosted',
      dlSource: 'telegram.org', webUrl: 'https://web.telegram.org/',
      webKind: 'full', ai: 'web', limit: 'limitTelegram' },
    { id: 'whatsapp', builtin: true, route: 'builtin', name: 'WhatsApp',
      pkg: 'com.whatsapp', officialUrl: 'https://www.whatsapp.com/android/',
      dlKind: 'official-apk',
      dlUrl: 'https://www.whatsapp.com/android/current/WhatsApp.apk',
      dlSource: 'whatsapp.com', webUrl: 'https://web.whatsapp.com/',
      webKind: 'full', ai: 'web', limit: 'limitWhatsapp' },
    { id: 'wechat', builtin: true, route: 'builtin', name: '微信 WeChat',
      pkg: 'com.tencent.mm', officialUrl: 'https://weixin.qq.com/',
      dlKind: 'official-page', dlUrl: 'https://weixin.qq.com/',
      dlSource: 'weixin.qq.com', webUrl: null, webKind: 'none',
      ai: 'device', limit: 'limitWechat' },
    { id: 'qq', builtin: true, route: 'builtin', name: 'QQ',
      pkg: 'com.tencent.mobileqq', officialUrl: 'https://im.qq.com/download/',
      dlKind: 'official-page', dlUrl: 'https://im.qq.com/download/',
      dlSource: 'im.qq.com', webUrl: null, webKind: 'none',
      ai: 'device', limit: 'limitQq' },
    { id: 'douyin', name: '抖音 Douyin', pkg: 'com.ss.android.ugc.aweme',
      officialUrl: 'https://www.douyin.com/download',
      dlKind: 'official-page', dlUrl: 'https://www.douyin.com/download',
      dlSource: 'douyin.com', webUrl: 'https://www.douyin.com/',
      webKind: 'view', ai: 'web', limit: 'limitDouyin' },
    { id: 'tiktok', name: 'TikTok', pkg: 'com.zhiliaoapp.musically',
      officialUrl: 'https://www.tiktok.com/download',
      dlKind: 'official-page', dlUrl: 'https://www.tiktok.com/download',
      dlSource: 'tiktok.com', webUrl: 'https://www.tiktok.com/',
      webKind: 'view', route: 'web', frameDenied: true,
      deepLink: 'snssdk1233://', ai: 'web', limit: 'limitTiktok' },
    { id: 'instagram', name: 'Instagram', pkg: 'com.instagram.android',
      officialUrl: 'https://www.instagram.com/',
      dlKind: 'official-page', dlUrl: 'https://www.instagram.com/',
      dlSource: 'instagram.com', webUrl: 'https://www.instagram.com/',
      webKind: 'full', route: 'web', frameDenied: true,
      deepLink: 'instagram://app', ai: 'web', limit: 'limitInstagram' },
    { id: 'facebook', name: 'Facebook', pkg: 'com.facebook.katana',
      officialUrl: 'https://www.facebook.com/',
      dlKind: 'official-page', dlUrl: 'https://www.facebook.com/',
      dlSource: 'facebook.com', webUrl: 'https://www.facebook.com/',
      webKind: 'full', route: 'web', frameDenied: true,
      deepLink: 'fb://feed', ai: 'web', limit: 'limitFacebook' },
  ];
  function bwCmpVer340(a, b) { /* server cmpSemver: x.y.z, else 0.0.0 */
    var pa = /^(\d{1,10})\.(\d{1,10})\.(\d{1,10})$/.exec(a || '');
    var pb = /^(\d{1,10})\.(\d{1,10})\.(\d{1,10})$/.exec(b || '');
    for (var i = 1; i <= 3; i++) {
      var d = (pa ? +pa[i] : 0) - (pb ? +pb[i] : 0);
      if (d) return d;
    }
    return 0;
  }
  function bwExtApp340(a, spec) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    if (a.id !== spec.id || a.name !== spec.name || a.pkg !== spec.pkg
        || a.officialUrl !== spec.officialUrl || a.webUrl !== spec.webUrl
        || a.webKind !== spec.webKind) return null;
    if (spec.builtin ? a.builtin !== true
        : (a.builtin !== undefined && a.builtin !== false)) return null;
    if (spec.route ? a.route !== spec.route : a.route !== undefined) return null;
    if (spec.deepLink ? a.deepLink !== spec.deepLink
        : a.deepLink !== undefined) return null;
    if (a.playPkg !== undefined && a.playPkg !== spec.playPkg) return null;
    if (a.frameDenied !== undefined
        && a.frameDenied !== (spec.frameDenied || undefined)) return null;
    if (a.limit !== undefined && a.limit !== spec.limit) return null;
    if (a.ai !== undefined && (!a.ai || typeof a.ai !== 'object'
        || Array.isArray(a.ai) || a.ai.open !== spec.ai
        || a.ai.read !== spec.ai || a.ai.draft !== 'queue'
        || a.ai.send !== 'queue')) return null;
    if (a.spaceUrl !== 'mlfspace://app/' + spec.pkg) return null;
    if (a.needsGms !== undefined && a.needsGms !== false) return null;
    if (a.gmsRequired !== undefined && a.gmsRequired !== false) return null;
    var readiness340 = spec.builtin ? 'builtin'
      : spec.route === 'web' ? 'web_version'
      : spec.dlKind === 'hosted' ? 'hosted_verified'
      : spec.dlKind === 'official-apk' ? 'official_apk_unpinned'
      : 'official_page_only';
    if (a.readiness !== undefined && a.readiness !== readiness340) return null;
    var d = a.download;
    if (!d || typeof d !== 'object' || Array.isArray(d)
        || d.kind !== spec.dlKind || d.source !== spec.dlSource) return null;
    if (spec.dlKind === 'hosted'
        ? !/^\/ext-apps\/[A-Za-z0-9][A-Za-z0-9._-]*\.apk$/.test(d.url || '')
        : d.url !== spec.dlUrl) return null;
    if (spec.dlKind === 'hosted' && !/^[0-9a-f]{64}$/.test(d.sha256 || ''))
      return null;
    if (d.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(d.sha256)) return null;
    if (d.certSha256 !== undefined && !/^[0-9a-f]{64}$/.test(d.certSha256))
      return null;
    if (d.versionName !== undefined && !bwStr339(d.versionName, 40, false))
      return null;
    if (d.versionCode !== undefined && !bwPos339(d.versionCode)) return null;
    if (d.sizeBytes !== undefined && !bwPos339(d.sizeBytes)) return null;
    var st = a.state;
    if (!st || typeof st !== 'object' || Array.isArray(st)) return null;
    if (['none', 'downloaded', 'in_space', 'web', 'removed']
        .indexOf(st.status) < 0) return null;
    if (!bwStr339(st.installedVersion, 40, true)) return null;
    if (!bwCnt338(st.storageBytes)
        || st.storageBytes > 64 * 1024 * 1024 * 1024) return null;
    if (st.status === 'removed'
        && (st.installedVersion !== '' || st.storageBytes !== 0)) return null;
    if (typeof st.updateAvailable !== 'boolean'
        || st.updateAvailable !== Boolean(d.versionName
          && st.installedVersion
          && bwCmpVer340(st.installedVersion, d.versionName) < 0
          && st.status === 'in_space')) return null;
    if (st.updatedAt !== undefined && st.updatedAt !== null
        && !bwTs339(st.updatedAt)) return null;
    if (st.source !== undefined && st.updatedAt !== undefined
        && st.source !== (st.updatedAt ? 'user_confirmed' : 'none'))
      return null;
    if (st.source !== undefined && st.source !== 'user_confirmed'
        && st.source !== 'none') return null;
    if (st.verified !== undefined && st.verified !== false) return null;
    var tap340 = spec.builtin ? 'open_builtin'
      : spec.route === 'web' ? 'open_web'
      : st.status === 'in_space' ? 'open_space'
      : st.status === 'downloaded' ? 'install_to_space'
      : (spec.dlKind === 'hosted' || spec.dlKind === 'official-apk')
        ? 'download'
      : spec.webUrl ? 'open_web' : 'open_official';
    var badge340 = spec.builtin ? 'builtin'
      : st.updateAvailable ? 'update'
      : st.status === 'in_space' ? 'installed'
      : st.status === 'downloaded' ? 'downloaded'
      : st.status === 'web' ? 'web' : null;
    if (a.launcher !== undefined) {
      var lp340 = spec.builtin ? ['open_builtin', 'official_page']
        : spec.route === 'web'
          ? ['open_web', 'open_external', 'open_installed', 'official_page']
        : (st.status === 'in_space' ? ['open_space'] : [])
          .concat(spec.webUrl ? ['open_web'] : [])
          .concat(st.status !== 'in_space'
            ? ['download', 'install_to_space'] : [])
          .concat(st.updateAvailable ? ['update'] : [])
          .concat(['mark_downloaded', 'mark_in_space'])
          .concat(st.status !== 'none' && st.status !== 'removed'
            ? ['remove'] : [])
          .concat(['official_page']);
      var lc = a.launcher;
      if (!lc || typeof lc !== 'object' || Array.isArray(lc)
          || lc.tap !== tap340 || lc.promptGms !== false
          || lc.badge !== badge340 || !Array.isArray(lc.longPress)
          || lc.longPress.length !== lp340.length
          || lc.longPress.some(function (v, i) { return v !== lp340[i]; }))
        return null;
    }
    var dl340 = { kind: d.kind, url: d.url, source: d.source };
    ['versionName', 'versionCode', 'sizeBytes', 'sha256', 'certSha256']
      .forEach(function (k) { if (d[k] !== undefined) dl340[k] = d[k]; });
    var state340 = { status: st.status,
      installedVersion: st.installedVersion,
      storageBytes: st.storageBytes, updateAvailable: st.updateAvailable };
    ['updatedAt', 'source', 'verified'].forEach(function (k) {
      if (st[k] !== undefined) state340[k] = st[k];
    });
    var out340 = { id: spec.id, name: spec.name, pkg: spec.pkg,
      officialUrl: spec.officialUrl, download: dl340, webUrl: spec.webUrl,
      webKind: spec.webKind, spaceUrl: a.spaceUrl, state: state340 };
    if (spec.builtin) out340.builtin = true;
    if (spec.route) out340.route = spec.route;
    if (spec.deepLink) out340.deepLink = spec.deepLink;
    ['playPkg', 'frameDenied', 'limit', 'needsGms', 'gmsRequired',
      'readiness', 'launcher'].forEach(function (k) {
      if (a[k] !== undefined) out340[k] = a[k];
    });
    if (a.ai !== undefined) out340.ai = { open: a.ai.open, read: a.ai.read,
      draft: a.ai.draft, send: a.ai.send };
    return out340;
  }
  function bwExtAction340(a, ids340) {
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    if (!bwId339(a.id) || ids340[a.id]) return null;
    if (!XA_CAT340.some(function (s) { return s.id === a.appId; })) return null;
    var tiers340 = { open: 'auto', read: 'auto', draft: 'approve',
      send: 'explicit', post: 'explicit', delete: 'explicit',
      install: 'explicit' };
    if (!tiers340[a.kind] || a.tier !== tiers340[a.kind]) return null;
    if (!bwStr339(a.target, 200, true)
        || /[\u202a-\u202e\u2066-\u2069]/.test(a.target)) return null;
    if (typeof a.text !== 'string' || a.text.length > 4000
        || /[\u0000-\u0008\u000b-\u001f\u007f]/.test(a.text)) return null;
    if ((a.kind === 'send' || a.kind === 'post' || a.kind === 'draft')
        && !a.text.trim()) return null;
    if ((a.kind === 'delete' || a.kind === 'install') && !a.target.trim())
      return null;
    if (['pending', 'approved', 'claimed', 'done', 'rejected', 'revoked',
        'expired', 'failed', 'unknown'].indexOf(a.status) < 0) return null;
    if (a.source !== 'workspace' && a.source !== 'framework') return null;
    if (!bwTs339(a.createdAt)) return null;
    var tsOrNull340 = function (v) {
      return v === null || (bwTs339(v) && v >= a.createdAt);
    };
    if (!tsOrNull340(a.decidedAt) || !tsOrNull340(a.doneAt)
        || !tsOrNull340(a.claimedAt)) return null;
    if (a.expiresAt !== null && (!bwPos339(a.expiresAt)
        || a.expiresAt <= a.createdAt)) return null;
    if (!bwStr339(a.deviceId, 80, true)
        || !bwStr339(a.result, 200, true)) return null;
    if (a.digest !== '' && !/^[0-9a-f]{12}$/.test(a.digest || '')) return null;
    var now340 = Date.now();
    if (a.status === 'pending') {
      if (a.decidedAt !== null || a.doneAt !== null || a.claimedAt !== null
          || a.deviceId !== '' || a.result !== '' || a.expiresAt === null
          || a.expiresAt <= now340 - 60000
          || a.expiresAt - a.createdAt > 660000) return null;
    } else if (a.status === 'approved') {
      if (a.decidedAt === null || a.doneAt !== null || a.claimedAt !== null
          || a.deviceId !== '' || a.result !== '' || a.expiresAt === null
          || a.expiresAt <= now340 - 60000
          || a.expiresAt - a.decidedAt > 360000) return null;
    } else if (a.status === 'claimed') {
      if (a.decidedAt === null || a.claimedAt === null || a.doneAt !== null
          || a.claimedAt < a.decidedAt || a.result !== ''
          || a.expiresAt === null || a.expiresAt <= now340 - 60000
          || a.expiresAt - a.claimedAt > 360000) return null;
    } else if (a.status === 'done' || a.status === 'failed') {
      if (a.decidedAt === null || a.doneAt === null
          || a.doneAt < a.decidedAt) return null;
      if (a.claimedAt !== null && a.doneAt < a.claimedAt) return null;
    } else if (a.status === 'unknown') {
      if (a.decidedAt === null) return null;
      if (a.doneAt !== null && a.doneAt < a.decidedAt) return null;
    } else if (a.status === 'rejected' || a.status === 'revoked') {
      if (a.decidedAt === null || a.doneAt !== null || a.claimedAt !== null
          || a.deviceId !== '' || a.result !== '') return null;
    } else if (a.status === 'expired') {
      if (a.decidedAt === null || a.doneAt !== null || a.claimedAt !== null
          || a.deviceId !== '' || a.result !== '' || a.expiresAt === null
          || a.expiresAt > now340 + 60000) return null;
    }
    ids340[a.id] = 1;
    return { id: a.id, appId: a.appId, kind: a.kind, tier: a.tier,
      target: a.target, text: a.text, status: a.status, source: a.source,
      createdAt: a.createdAt, decidedAt: a.decidedAt, doneAt: a.doneAt,
      expiresAt: a.expiresAt, claimedAt: a.claimedAt,
      deviceId: a.deviceId, result: a.result, digest: a.digest };
  }
  function bwExtApps340(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.apps) || j.apps.length !== XA_CAT340.length)
      return null;
    if (!Array.isArray(j.actions) || j.actions.length > 80) return null;
    if (!Array.isArray(j.audit) || j.audit.length > 30) return null;
    if (j.gms !== undefined && j.gms !== null) return null;
    if (j.maxInstallAttempts !== undefined
        && (!bwPos339(j.maxInstallAttempts)
          || j.maxInstallAttempts > 100)) return null;
    if (j.variants !== undefined) {
      var v340 = j.variants;
      if (!v340 || typeof v340 !== 'object' || Array.isArray(v340))
        return null;
      var vKeys340 = Object.keys(v340);
      for (var vi340 = 0; vi340 < vKeys340.length; vi340++) {
        var vList340 = v340[vKeys340[vi340]];
        if (!XA_CAT340.some(function (s) { return s.id === vKeys340[vi340]; })
            || !Array.isArray(vList340) || vList340.length > 10) return null;
        for (var vj340 = 0; vj340 < vList340.length; vj340++) {
          var vr340 = vList340[vj340];
          if (!vr340 || typeof vr340 !== 'object' || Array.isArray(vr340)
              || !bwStr339(vr340.variant, 40, false)
              || !bwStr339(vr340.arch, 40, false)
              || !bwStr339(vr340.dpi, 40, false)
              || !bwStr339(vr340.source, 40, false)
              || !bwStr339(vr340.floor, 40, false)
              || !bwPos339(vr340.minAndroid) || vr340.minAndroid > 100)
            return null;
        }
      }
    }
    var apps340 = [];
    for (var ai340 = 0; ai340 < XA_CAT340.length; ai340++) {
      var app340 = bwExtApp340(j.apps[ai340], XA_CAT340[ai340]);
      if (!app340) return null;
      apps340.push(app340);
    }
    var actIds340 = {}, actions340 = [];
    for (var ci340 = 0; ci340 < j.actions.length; ci340++) {
      var act340 = bwExtAction340(j.actions[ci340], actIds340);
      if (!act340) return null;
      actions340.push(act340);
    }
    var audit340 = [], prevAudit340 = Infinity;
    var auditRe340 = /^(state_(none|downloaded|in_space|web|removed)|action_(open|read|draft|send|post|delete|install)_(pending|approved|claimed|done|rejected|revoked|expired|failed|unknown)|attempt_(installed|launch_ok|launch_failed|rolled_back|failed))$/;
    for (var ui340 = 0; ui340 < j.audit.length; ui340++) {
      var r340 = j.audit[ui340];
      if (!r340 || typeof r340 !== 'object' || Array.isArray(r340))
        return null;
      if (r340.appId !== ''
          && !XA_CAT340.some(function (s) { return s.id === r340.appId; }))
        return null;
      if (!auditRe340.test(r340.action || '')) return null;
      if (!bwStr339(r340.detail, 200, true)) return null;
      if (!bwTs339(r340.createdAt) || r340.createdAt > prevAudit340)
        return null;
      prevAudit340 = r340.createdAt;
      audit340.push({ appId: r340.appId, action: r340.action,
        detail: r340.detail, createdAt: r340.createdAt });
    }
    return { apps: apps340, actions: actions340, audit: audit340 };
  }
  function bwExtApply340(j) {
    var p340 = bwExtApps340(j);
    if (!p340) return false;
    j.apps = p340.apps;
    j.actions = p340.actions;
    j.audit = p340.audit;
    return true;
  }
  /* loop341: projects count strict proof (loop340 residual).
     Notifications, the household table and ext-apps were proven;
     the projects count leg (poll + loadWorkspace) still painted
     projects.length of any array as fact: null/{}/duplicate rows
     double-counted, counts.total missing or mismatched, ok:false
     and error bodies, >50 rows over the per-owner cap, object
     names, string/negative/float/over-cap row counts and string/
     future/reversed timestamps all became a proven-looking count,
     overwrote the last proven count and poll signature, and
     dropped the SWR entry; a bot switch mid-flight painted the
     old bot's count on the new bot's face, and a corrupt/failed
     refresh after a repaint left the bare arrow with the old
     signature adopted, so the next proven poll never repainted
     it. Server shape (framework GET /api/projects via the gateway
     deepCleanRead): {projects: projectSummaryView[] sorted
     updatedAt desc then createdAt desc, counts:{total:
     projects.length}}; row {id,name,materialsCount,sessionsCount,
     createdAt,updatedAt}; PROJECTS_PER_OWNER=50,
     PROJECT_MATERIALS_CAP=100, name cleaned to <=80, id
     gateway-addressable [A-Za-z0-9_-]{1,80} (proj-<uuid> minted;
     the charset, not the uuid form, is pinned for stored rows).
     Unknown is not zero and not a count: a corrupt table keeps
     the last proven count (the bare arrow cold), never drops the
     SWR entry, and the signature is invalidated only when the
     painted count was reset or superseded, so the next proven
     poll repaints it. Zero new copy keys. */
  function bwProjects341(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return null;
    if (j.ok !== undefined && j.ok !== true) return null;
    if (!Array.isArray(j.projects) || j.projects.length > 50) return null;
    var c341 = j.counts;
    if (!c341 || typeof c341 !== 'object' || Array.isArray(c341)
        || !bwCnt338(c341.total) || c341.total !== j.projects.length)
      return null;
    var ids341 = {}, rows341 = [];
    var prevUpd341 = Infinity, prevCre341 = Infinity;
    for (var i341 = 0; i341 < j.projects.length; i341++) {
      var p341 = j.projects[i341];
      if (!p341 || typeof p341 !== 'object' || Array.isArray(p341))
        return null;
      if (typeof p341.id !== 'string'
          || !/^[A-Za-z0-9_-]{1,80}$/.test(p341.id) || ids341[p341.id])
        return null;
      if (!bwStr339(p341.name, 80, false)
          || /[\u202a-\u202e\u2066-\u2069]/.test(p341.name)) return null;
      if (!bwCnt338(p341.materialsCount) || p341.materialsCount > 100)
        return null;
      if (!bwCnt338(p341.sessionsCount)) return null;
      if (!bwTs339(p341.createdAt) || !bwTs339(p341.updatedAt)
          || p341.updatedAt < p341.createdAt) return null;
      if (p341.updatedAt > prevUpd341
          || (p341.updatedAt === prevUpd341
            && p341.createdAt > prevCre341)) return null;
      ids341[p341.id] = 1;
      prevUpd341 = p341.updatedAt;
      prevCre341 = p341.createdAt;
      rows341.push({ id: p341.id, name: p341.name,
        materialsCount: p341.materialsCount,
        sessionsCount: p341.sessionsCount,
        createdAt: p341.createdAt, updatedAt: p341.updatedAt });
    }
    return { rows: rows341, total: c341.total };
  }
  function bwProjApply341(j) {
    var p341 = bwProjects341(j);
    if (!p341) return false;
    j.projects = p341.rows;
    j.counts = { total: p341.total };
    return true;
  }
  /* loopcont13: unread notifications had no entry badge at all — the
     feed badge counted some of the same rows, the workspace title
     counted all of them, but the My Space entries themselves said
     nothing until opened. One count-only face, cap + row label like
     every other badge, coalesced refresh on wake, failure keeps the
     last count (failure is not zero). */
  var spBadgeEl = null, spPipEl = null, spBadgeBusy13 = false, spBadgeAgain13 = false, spUnread13 = 0;
  function paintSpBadge13(n) {
    if (!bwCnt338(n)) return; /* loop338: corrupt count keeps last, never fake zero */
    spUnread13 = n;
    if (spBadgeEl) {
      spBadgeEl.hidden = !(spUnread13 > 0);
      spBadgeEl.textContent = spUnread13 > 99 ? '99+' : String(spUnread13);
      var row13 = spBadgeEl.parentNode;
      if (row13 && row13.tagName === 'BUTTON') row13.setAttribute('aria-label',
        t('spSpace', 'My Space') + (spUnread13 > 0 ? ' · ' + tpl(t('spUnreadN', '{n} unread'), { n: spUnread13 }) : ''));
    }
    if (spPipEl) {
      spPipEl.hidden = !(spUnread13 > 0);
      var btn13 = spPipEl.parentNode;
      if (btn13 && btn13.tagName === 'BUTTON') {
        var lab13 = t('spSpace', 'My Space') + (spUnread13 > 0 ? ' · ' + tpl(t('spUnreadN', '{n} unread'), { n: spUnread13 }) : '');
        btn13.setAttribute('aria-label', lab13); btn13.title = lab13;
      }
    }
  }
  function refreshSpBadge13() {
    if (spBadgeBusy13) { spBadgeAgain13 = true; return; }
    spBadgeBusy13 = true;
    api('/agent/hosted/notifications/unread').then(function (j) {
      var u338 = bwUnread338(j, false); /* loop338 */
      if (u338 != null) paintSpBadge13(u338);
    }).catch(function () { /* keep last count */ })
      .then(function () {
        spBadgeBusy13 = false;
        if (spBadgeAgain13) { spBadgeAgain13 = false; refreshSpBadge13(); }
      });
  }
  /* loop131: the composer pip is always visible, yet wake-only
     refresh froze it while the page stayed open; tick 60s
     visible-only like the MiniApp badge. */
  setInterval(function () { if (!document.hidden) refreshSpBadge13(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshSpBadge13(); });
  window.addEventListener('online', refreshSpBadge13);
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) refreshSpBadge13(); });

  /* ---------- entries: composer grid + sidebar row + "+" row ---------- */
  function mountEntries() {
    var row = document.querySelector('.composer-row');
    var attach = document.getElementById('agAttach');
    if (row && attach && !document.getElementById('agSpaceBtn')) {
      var b = el('button'); b.type = 'button'; b.id = 'agSpaceBtn';
      b.setAttribute('aria-label', t('spSpace', 'My Space')); b.title = t('spSpace', 'My Space');
      b.innerHTML = IC.space;
      spPipEl = el('span', 'sp-notif-pip'); spPipEl.hidden = !(spUnread13 > 0);
      spPipEl.setAttribute('aria-hidden', 'true'); /* loopcont13: button label carries it */
      b.appendChild(spPipEl);
      b.addEventListener('click', function () { openSpace(); });
      attach.after(b);
    }
    var foot = document.querySelector('.ag-side-foot');
    if (foot && !foot.querySelector('.sp-side-row')) {
      var nav = el('nav', 'ag-goto sp-side-row');
      nav.setAttribute('aria-label', t('spSpace', 'My Space'));
      var rb = el('button', 'ag-goto-row'); rb.type = 'button';
      rb.style.cssText = 'width:100%;background:transparent;border:0;color:inherit;font:inherit;cursor:pointer;text-align:start';
      var ic = el('span', 'ag-goto-ic'); ic.innerHTML = IC.space;
      rb.append(ic, el('span', 'ag-goto-tx', t('spSpace', 'My Space')));
      spBadgeEl = el('span', 'sp-notif-badge', '');
      spBadgeEl.hidden = !(spUnread13 > 0);
      spBadgeEl.setAttribute('aria-hidden', 'true'); /* loopcont13: row label carries it */
      if (spUnread13 > 0) spBadgeEl.textContent = spUnread13 > 99 ? '99+' : String(spUnread13);
      rb.appendChild(spBadgeEl);
      rb.addEventListener('click', function () { openSpace(); });
      nav.appendChild(rb);
      var goto = foot.querySelector('.ag-goto');
      if (goto) foot.insertBefore(nav, goto); else foot.appendChild(nav);
    }
    var panel = document.getElementById('agAttachPanel');
    if (panel && !panel.querySelector('.sp-plus-row')) {
      var pb = el('button', 'ag-panel-row sp-plus-row'); pb.type = 'button';
      pb.dataset.panelGroup = 'ability';
      var pic = el('span', 'sp-ic'); pic.innerHTML = IC.space;
      pb.append(pic, el('span', '', t('spSpace', 'My Space')));
      pb.addEventListener('click', function () {
        panel.hidden = true;
        var at = document.getElementById('agAttach');
        if (at) at.setAttribute('aria-expanded', 'false');
        openSpace();
      });
      var manage = panel.querySelector('[data-panel-group-t="manage"]');
      if (manage) panel.insertBefore(pb, manage); else panel.appendChild(pb);
    }
  }

  /* ---------- workspace drawer ---------- */
  var drawer = null, bodyEl = null, state = null, curHousehold = null, extState = null;
  /* B07 state system: wsGen/editorGen mutually invalidate late
     renders (workspace vs editor vs create); extFailed drives the
     in-section ext-apps error card instead of silent hiding. */
  var wsGen = 0, editorGen = 0, viewMode = null, extFailed = false, spaceTitleEl = null, focusTitleOnLoad = false;
  var inviteDraft131 = {}; /* loop131: household/ext-apps fresh paints rebuild the workspace and wiped a half-typed invite email + scroll + focus */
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
    var fb = el('div', 'sp-meta');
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
  function focusStateCard() {
    var card = bodyEl && bodyEl.querySelector('.bw-state');
    if (card && card.focus) card.focus({ preventScroll: true });
  }
  var spaceA11yRelease = null;
  function closeSpace() {
    wsGen++; editorGen++; viewMode = null;
    xaCloseSheet(); /* loop-continue B: the ext-app sheet outlived the drawer as an orphan overlay */
    if (drawer) { if (spaceA11yRelease) { spaceA11yRelease(); spaceA11yRelease = null; } drawer.remove(); drawer = null; bodyEl = null; }
    refreshSpBadge13(); /* loopcont13: mark-read inside settles the entry badge on close */
  }
  function openSpace() {
    if (!drawer) {
      var scrim = el('div', 'sp-scrim'); scrim.addEventListener('click', closeSpace);
      var panel = el('section', 'sp-drawer');
      panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-label', t('spSpace', 'My Space'));
      var hd = el('div', 'sp-hd');
      spaceTitleEl = el('h2', '', t('spSpace', 'My Space')); spaceTitleEl.tabIndex = -1;
      hd.appendChild(spaceTitleEl);
      var close = el('button', 'sp-btn', t('p1Close', 'Close')); close.type = 'button';
      close.addEventListener('click', closeSpace);
      hd.appendChild(close);
      bodyEl = el('div', 'sp-body');
      panel.append(hd, bodyEl);
      drawer = el('div'); drawer.append(scrim, panel);
      document.body.appendChild(drawer);
      if (window.BwUi && BwUi.dialogA11y) spaceA11yRelease = BwUi.dialogA11y(panel, { label: t('spSpace', 'My Space'), close: closeSpace });
    }
    loadWorkspace();
  }
  /* loopnight116: invite failures toasted the raw server code
     ("invite_exists", "user_not_found") in every language. Map the
     known codes to dictionary copy; unknown stays generic. */
  function invErrText116(e) {
    var m = { user_not_found: 'spInvErrGone', scope_not_found: 'spInvErrGone', invite_not_found: 'spInvErrGone',
      invite_not_pending: 'spInvErrGone', invite_not_proposed: 'spInvErrGone', invite_not_active: 'spInvErrGone',
      already_member: 'spInvErrAlready', invite_exists: 'spInvErrAlready',
      member_limit: 'spInvErrFull', seats_full: 'spInvErrFull', invite_limit: 'spInvErrFull',
      cannot_invite_self: 'spInvErrSelf', resend_too_soon: 'spInvErrSoon',
      forbidden_role: 'spInvErrForbidden', role_escalation: 'spInvErrForbidden', blocked: 'spInvErrForbidden',
      owner_cannot_leave: 'spInvErrForbidden',
      invalid_role: 'spInvErrInvalid', invalid_invite: 'spInvErrInvalid',
      invalid_invitee: 'spInvErrInvalid', invalid_member: 'spInvErrInvalid',
      invalid_scope: 'spInvErrInvalid', invalid_action: 'spInvErrInvalid' }; /* loop69 */
    var k = e && m[e.code];
    return k ? t(k, '') : t('p1LoadFail', 'Could not load. Please retry.');
  }
  function btn(label, cls, fn) {
    var b = el('button', 'sp-btn' + (cls ? ' ' + cls : ''), label); b.type = 'button';
    b.addEventListener('click', function () {
      b.disabled = true;
      /* loopnight78: Promise.resolve(fn()) runs fn first — a sync
         throw (non-async handlers: project create, decide(),
         renderTrace, file.click) escaped the catch, left the
         button disabled forever and said nothing. four-surfaces
         once()/ui stateEl already defer via .then(fn); mirror it
         so sync and async failures settle alike: toast + enable. */
      Promise.resolve().then(fn).catch(function (e) { toast(invErrText116(e), { err: true }); }) /* loopnight116: was raw code */
        .then(function () { b.disabled = false; });
    });
    return b;
  }
  function secTitle(text, right) {
    var s = el('div', 'sp-sec'); s.appendChild(el('b', '', text));
    if (right) s.appendChild(el('span', '', right));
    return s;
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
  function retryWorkspace() { focusTitleOnLoad = true; loadWorkspace(); focusStateCard(); }
  /* loop134s: My Space froze while open -- an invite arriving, a
     member joining/leaving, a product edited or viewed elsewhere,
     an ext-app action proposed/expired, a notification landing or
     a project created never showed until close+reopen, and the
     accept/remove/approve buttons stayed live on rows already
     changed elsewhere (the entry badge ticked, the open face did
     not). Same contract as loop133 four-surfaces: 30s visible-only
     while the workspace view is open (closed/editor/create = zero
     requests), three GET legs (household + ext-apps + projects
     count when a bot is active), repaint only on signature change
     with scroll kept, failed leg = unknown. The repaint defers --
     signature not adopted, next tick retries -- while focus is in
     the list, a confirm/pick/ext-app sheet is open, or any field
     differs from its painted baseline (invite email/role draft).
     Poll truth also drops the SWR entries it just superseded, so a
     later loadWorkspace cannot repaint the older cached copy over
     it (SWR inside its ttl returns cache with no background
     refresh). */
  var sigWs134s = null, sigExt134s = null, sigProj134s = null, poll134sBusy = false;
  /* loop135s: the product editor froze while open -- a teammate
     saving a new title/HTML version, flipping team-open, or my
     role changing elsewhere never landed, and Save/Roll back/
     Delete stayed live on the stale copy (saving overwrote the
     newer version with the old editor contents). Same contract:
     30s visible-only, one detail GET leg, repaint from the poll
     payload (no skeleton, scroll kept) only on signature change;
     defers while focus/sheet is in the editor or any field/kind
     differs from the painted server baseline (draft-bound fields
     baseline to the SERVER value, so a restored draft defers);
     the team-open switch saves immediately, so its divergence is
     truth, not draft -- only its in-flight window defers. The
     create form paints no server state (draft only), so it stays
     zero-request deliberately. Failed leg = unknown. */
  var edId135s = '', sigEd135s = null, edKind135s = '', edJ135s = null;
  /* loop135s-sig-begin */
  function hash135s(str) {
    var h = 5381; str = String(str || '');
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return str.length + ':' + (h >>> 0).toString(36);
  }
  function sigEditor135s(j) {
    j = j || {}; var sp = j.space || {};
    return JSON.stringify([sp.id || '', sp.slug || '', sp.title || '',
      sp.description || '', sp.kind || '', sp.teamOpen ? 1 : 0,
      hash135s(sp.html || ''), j.isOwner ? 1 : 0, j.myRole || '',
      (j.versions || []).map(function (v) { v = v || {};
        return [v.id || '', v.title || '', v.createdAt || 0, v.bytes || 0]; })]);
  }
  /* loop135s-sig-end */
  /* loop134s-sig-begin */
  function sigInvite134s(inv) { inv = inv || {}; return [inv.id || '', inv.scope || '',
    inv.scopeId || '', inv.scopeName || '', inv.role || '', inv.status || '',
    inv.fromName || '', inv.inviteeName || '', inv.inviteeEmail || '',
    inv.expiresAt || 0, inv.canManage ? 1 : 0, inv.proposedBy || 0]; }
  function sigHousehold134s(j) {
    j = j || {}; var inv = j.invites || {};
    return JSON.stringify([
      (j.households || []).map(function (h) { h = h || {}; var c = h.counts || {};
        return [h.id || '', h.name || '', h.myRole || '',
          c.spaces || 0, c.artifacts || 0, c.devices || 0, c.orgs || 0,
          h.quotas ? [h.quotas.spacesPerHousehold || 0, h.quotas.htmlBytes || 0] : null,
          (h.members || []).map(function (m) { m = m || {};
            return [m.userId || 0, m.displayName || '', m.email || '', m.role || '']; }),
          (h.spaces || []).map(function (sp) { sp = sp || {};
            return [sp.id || '', sp.title || '', sp.kind || '', sp.description || '',
              sp.teamOpen ? 1 : 0, sp.views || 0, sp.htmlBytes || 0, sp.updatedAt || 0]; })]; }),
      (inv.incoming || []).map(sigInvite134s),
      (inv.managed || []).map(sigInvite134s),
      (j.notifications || []).map(function (n) { n = n || {};
        return [n.id || '', n.title || '', n.body || '', n.read ? 1 : 0, n.createdAt || 0]; }),
      j.notificationsTotal == null ? '' : j.notificationsTotal,
      j.notificationsUnread == null ? '' : j.notificationsUnread]);
  }
  function sigExtApps134s(j) {
    j = j || {};
    return JSON.stringify([
      (j.apps || []).map(function (a) { a = a || {}; var st = a.state || {}, d = a.download || {};
        return [a.id || '', a.name || '', a.builtin ? 1 : 0, a.route || '',
          st.status || '', st.updateAvailable ? 1 : 0, d.kind || '', d.sha256 ? 1 : 0,
          a.webUrl || '']; }),
      (j.actions || []).filter(function (a) {
        return a && ['pending', 'approved', 'claimed'].indexOf(a.status) >= 0;
      }).map(function (a) { return [a.id || '', a.kind || '', a.tier || '',
        a.target || '', a.text || '', a.status || '', a.expiresAt || 0]; })]);
  }
  /* loop134s-sig-end */
  function fields134s() {
    if (!bodyEl) return [];
    return Array.prototype.slice.call(bodyEl.querySelectorAll('input,textarea,select'));
  }
  function fieldVal134s(x) {
    if (x.type === 'file') return 'f:' + ((x.files && x.files.length) || 0);
    if (x.type === 'checkbox' || x.type === 'radio') return 'c:' + (x.checked ? 1 : 0);
    return 'v:' + (x.value == null ? '' : x.value);
  }
  function paint134s() {
    fields134s().forEach(function (x) {
      if (x._base134s === undefined) x._base134s = fieldVal134s(x);
    });
  }
  function blocked134s() {
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden]),.xa-sheet')) return true; /* loop135s */
    var ae = document.activeElement;
    if (ae && bodyEl && bodyEl.contains(ae)
      && /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae.tagName || '')) return true;
    if (viewMode === 'editor') { /* loop135s */
      if (bodyEl.querySelector('[data-sp-team-busy135]')) return true;
      var kindEl135 = bodyEl.querySelector('[data-sp-kind135]');
      if (kindEl135 && String(kindEl135.value) !== String(edKind135s)) return true;
    }
    return fields134s().some(function (x) {
      if (x.hasAttribute && x.hasAttribute('data-sp-team135')) return false; /* loop135s immediate-save switch */
      return x._base134s === undefined || x._base134s !== fieldVal134s(x);
    });
  }
  function poll134sTick() {
    if (document.hidden || poll134sBusy || !drawer || !bodyEl) return;
    if (viewMode === 'editor') { pollEditor135s(); return; } /* loop135s; create = draft only, zero legs */
    if (viewMode !== 'ws') return;
    if (bodyEl.getAttribute('aria-busy') === 'true') return;
    if (blocked134s()) return;
    var gen134s = wsGen, bid134s = botId();
    var legs134s = [api('/agent/hosted/household'), api('/agent/hosted/ext-apps'),
      bid134s ? api('/agent/hosted/projects?bot=' + encodeURIComponent(bid134s)) : Promise.resolve(null)];
    poll134sBusy = true;
    Promise.all(legs134s.map(function (p) {
      return p.catch(function () { return null; }); /* failed leg = unknown */
    })).then(function (res) {
      if (!drawer || !bodyEl || viewMode !== 'ws' || wsGen !== gen134s) return;
      if (document.hidden || blocked134s()) return;
      var hh134s = bwWorkspaceApply339(res[0]) /* loop339 */
        ? bwNotifCarry338(res[0], state) : null;
      var ext134s = bwExtApply340(res[1]) ? res[1] : null; /* loop340 */
      var proj134s = botId() === bid134s && bwProjApply341(res[2]) ? res[2] : null; /* loop341 */
      if (hh134s) apiDrop('/agent/hosted/household');
      if (ext134s) apiDrop('/agent/hosted/ext-apps');
      if (proj134s) apiDrop('/agent/hosted/projects');
      var changed134s = false;
      if (hh134s && sigHousehold134s(hh134s) !== sigWs134s) changed134s = true;
      if (ext134s && sigExtApps134s(ext134s) !== sigExt134s) changed134s = true;
      if (proj134s && (bid134s + ':' + proj134s.projects.length) !== sigProj134s) changed134s = true;
      if (hh134s && bodyEl.querySelector('.bw-stale-fail')) changed134s = true;
      if (!changed134s) return;
      if (hh134s) {
        state = hh134s; sigWs134s = sigHousehold134s(hh134s);
        if (!curHousehold || !hh134s.households.some(function (h) { return h.id === curHousehold; })) {
          curHousehold = hh134s.households[0] && hh134s.households[0].id;
        }
      }
      if (ext134s) { extState = ext134s; extFailed = false; sigExt134s = sigExtApps134s(ext134s); }
      renderWorkspace();
      var paintCount134s = function (pj) {
        if (!drawer || viewMode !== 'ws' || wsGen !== gen134s) return;
        if (botId() !== bid134s) return; /* loop341: old bot's count */
        if (!bwProjApply341(pj)) { sigProj134s = null; return; } /* loop341: corrupt = unknown, arrow stays, next proven poll repaints */
        var n134s = document.getElementById('spProjCount');
        if (n134s) {
          n134s.textContent = String(pj.projects.length) + ' ›';
          sigProj134s = bid134s + ':' + pj.projects.length;
        }
      };
      if (proj134s) paintCount134s(proj134s);
      else if (bid134s && botId() === bid134s) api('/agent/hosted/projects?bot=' + encodeURIComponent(bid134s))
        .then(paintCount134s).catch(function () { /* loop341: failed refetch = unknown */
          if (wsGen === gen134s && botId() === bid134s) sigProj134s = null;
        });
    }).catch(function () { /* keep rows; next tick retries */ })
      .then(function () { poll134sBusy = false; });
  }
  function pollEditor135s() { /* loop135s */
    if (!edId135s || bodyEl.getAttribute('aria-busy') === 'true') return;
    if (blocked134s()) return;
    var gen135 = editorGen, id135 = edId135s;
    poll134sBusy = true;
    api('/agent/hosted/spaces/' + encodeURIComponent(id135)).then(function (j) {
      if (!drawer || !bodyEl || viewMode !== 'editor' || editorGen !== gen135 || edId135s !== id135) return;
      j = bwSpaceDetail345(j, id135); /* loop345 */
      if (!j) return; /* unknown shape: keep last good editor */
      if (document.hidden || blocked134s()) return; /* draft/focus arrived mid-flight: defer, signature not adopted */
      if (sigEditor135s(j) === sigEd135s) return;
      apiDrop('/agent/hosted/spaces/' + encodeURIComponent(id135));
      renderEditor(id135, j, bodyEl.scrollTop || 0);
    }).catch(function () { /* failed leg = unknown; keep editor, next tick retries */ })
      .then(function () { poll134sBusy = false; });
  }
  setInterval(poll134sTick, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) poll134sTick();
  });
  window.addEventListener('online', poll134sTick);
  function loadExtApps(gen) {
    var failExt340 = function () { /* loop340: corrupt 200 = unknown */
      if (gen !== wsGen) return;
      extFailed = true; sigExt134s = null; /* loop134s: next good poll repaints */
      // B07: section error card + retry, rows stay if cached (track1)
      if (state && viewMode === 'ws') renderWorkspace();
    };
    var apply = function (j) {
      if (gen !== wsGen || !j) return;
      if (!bwExtApply340(j)) { failExt340(); return; } /* loop340 */
      extState = j; extFailed = false; sigExt134s = sigExtApps134s(j); /* loop134s */
      if (state && viewMode === 'ws') renderWorkspace();
    };
    return apiGet('/agent/hosted/ext-apps', apply).then(apply)
      .catch(failExt340); /* loop340 */
  }
  function loadWorkspace() {
    if (!bodyEl) return;
    var gen = ++wsGen; editorGen++; viewMode = 'ws';
    bodyEl.setAttribute('aria-busy', 'true');
    /* track1: reopen paints the last workspace instantly (state +
       extState retained), refresh behind it; skeleton only cold. */
    var keepScroll = bodyEl.scrollTop;
    /* loopnight78: a sync throw painting cached state left
       aria-busy=true forever and escaped to the btn toast as a
       load failure that never happened. Settle to the error
       state (retry re-enters here) instead. */
    try {
      if (state) { renderWorkspace(); bodyEl.scrollTop = keepScroll; }
      else bodyEl.replaceChildren(stateNode('loading', t('stateLoading', 'Loading…'), retryWorkspace, 4));
    } catch (e) {
      bodyEl.setAttribute('aria-busy', 'false');
      if (!state) bodyEl.replaceChildren(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), retryWorkspace));
      return;
    }
    loadExtApps(gen);
    var failHousehold338 = function () { /* loop338: shared with corrupt-200 */
      if (!bodyEl || gen !== wsGen) return;
      sigWs134s = null; /* loop134s: error/stale face, next good poll repaints */
      bodyEl.setAttribute('aria-busy', 'false');
      if (state) {
        /* track1: cached workspace stays + retry tail. */
        if (!bodyEl.querySelector('.bw-stale-fail')) {
          var tail = el('div', 'bw-stale-fail');
          tail.appendChild(el('p', 'sp-meta', t('p1LoadFail', 'Could not load. Please retry.')));
          var rb = el('button', 'sp-btn', t('aoRetry', 'Retry')); rb.type = 'button';
          rb.addEventListener('click', retryWorkspace);
          tail.appendChild(rb);
          bodyEl.appendChild(tail);
        }
        return;
      }
      bodyEl.replaceChildren(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), retryWorkspace));
      if (focusTitleOnLoad) focusStateCard();
    };
    var applyHousehold = function (j) {
      if (!bodyEl || gen !== wsGen) return;
      if (!bwWorkspaceApply339(j)) { failHousehold338(); return; } /* loop339 */
      bwNotifCarry338(j, state); /* loop338 */
      state = j; sigWs134s = sigHousehold134s(j); /* loop134s */
      if (!curHousehold || !j.households.some(function (h) { return h.id === curHousehold; })) {
        curHousehold = j.households[0] && j.households[0].id;
      }
      bodyEl.setAttribute('aria-busy', 'false');
      renderWorkspace();
      if (focusTitleOnLoad) { focusTitleOnLoad = false; if (spaceTitleEl && spaceTitleEl.focus) spaceTitleEl.focus({ preventScroll: true }); }
      // Projects count rides the existing projects API (framework-owned).
      var bid = botId();
      if (bid) {
        var applyCount = function (pj) {
          if (gen !== wsGen || viewMode !== 'ws') return;
          if (botId() !== bid) return; /* loop341: old bot's count */
          if (!bwProjApply341(pj)) { sigProj134s = null; return; } /* loop341: corrupt = unknown; a cached proven paint stays, next proven poll repaints */
          var n = document.getElementById('spProjCount');
          if (n) { n.textContent = String(pj.projects.length) + ' ›'; sigProj134s = bid + ':' + pj.projects.length; } /* loop134s */
        };
        apiGet('/agent/hosted/projects?bot=' + encodeURIComponent(bid), applyCount)
          .then(applyCount).catch(function () { /* loop341: failed leg = unknown */
            if (gen === wsGen && botId() === bid) sigProj134s = null;
          });
      }
    };
    return apiGet('/agent/hosted/household', applyHousehold).then(applyHousehold)
      .catch(failHousehold338); /* loop338 */
  }
  function roleLabel(role) {
    return t({ owner: 'spRoleOwner', admin: 'spRoleAdmin', editor: 'spRoleEditor', viewer: 'spRoleViewer', member: 'spRoleMember' }[role] || '', role); /* loopnight39: unknown role was labelled Member; raw like phase69/enumLabel */
  }
  function inviteCard(inv, actions) {
    var c = el('div', 'sp-card');
    c.appendChild(el('div', 'sp-card-t', (inv.inviteeName || inv.inviteeEmail || '') + ' · ' + roleLabel(inv.role)));
    var meta = [inv.scopeName, inv.status === 'proposed' ? t('spProposed', '') : t('spPending', ''),
      tpl(t('spExpires', 'Valid until {date}'), { date: fmtDateTime(inv.expiresAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) /* loopcont15: expiry date-only read as end-of-day */ })].filter(Boolean).join(' · ');
    c.appendChild(el('div', 'sp-meta', meta));
    var row = el('div', 'sp-btnrow');
    actions.forEach(function (a) {
      row.appendChild(btn(a[0], a[2] || '', async function () {
        return api('/agent/hosted/invites/' + encodeURIComponent(inv.id), { method: 'POST', body: { action: a[1] } })
          .then(function (j) { /* loop346: unproven receipt keeps the card */
            if (!bwDecide346(j, inv, a[1])) throw new Error('bad_invite_receipt346');
            return loadWorkspace();
          });
      }));
    });
    c.appendChild(row);
    return c;
  }
  function renderWorkspace(resetScroll131) {
    if (!bodyEl || !state) return;
    var keepY131 = resetScroll131 ? 0 : (bodyEl.scrollTop || 0);
    var emailFocus131 = !!(document.activeElement && document.activeElement.id === 'spInviteEmail131');
    viewMode = 'ws';
    if (!bwWorkspace339(state)) { /* loop339 */
      bodyEl.textContent = '';
      bodyEl.appendChild(secTitle(t('spSpace', 'My Space')));
      bodyEl.appendChild(el('div', 'sp-meta', t('p1LoadFail', 'Could not load. Please retry.')));
      bodyEl.appendChild(btn(t('aoRetry', 'Retry'), '', async function () {
        return loadWorkspace();
      }));
      return;
    }
    var hh = state.households.filter(function (h) { return h.id === curHousehold; })[0] || state.households[0];
    if (!hh) return;
    curHousehold = hh.id;
    bodyEl.textContent = '';
    if (state.households.length > 1) {
      var sel = pick(state.households.map(function (h) {
        return { value: h.id, label: (h.name || t('spSpace', 'My Space')) + ' · ' + roleLabel(h.myRole) };
      }), hh.id, t('spSpace', 'My Space'));
      sel.addEventListener('change', function () { curHousehold = sel.value; renderWorkspace(true); }); /* loop131: switch resets scroll, refresh keeps it */
      bodyEl.appendChild(sel);
    }
    // members strip
    var mrow = el('div', 'sp-members');
    hh.members.slice(0, 8).forEach(function (mb) {
      var av = el('span', 'sp-av', bwInitial(mb.displayName || mb.email));
      av.title = (mb.displayName || mb.email || '') + ' · ' + roleLabel(mb.role);
      mrow.appendChild(av);
    });
    mrow.appendChild(el('span', 'sp-meta', '  ' + hh.members.length + ' ' + t('spMembers', 'Members') + ' · ' + roleLabel(hh.myRole)));
    bodyEl.appendChild(mrow);

    // incoming invites first: consent is the user's decision
    var incoming = (state.invites && state.invites.incoming) || [];
    if (incoming.length) {
      bodyEl.appendChild(secTitle(t('spIncoming', 'Invitations for you')));
      incoming.forEach(function (inv) {
        var c = el('div', 'sp-card');
        c.appendChild(el('div', 'sp-card-t', (inv.scopeName || t('spSpace', 'My Space')) + ' · ' + roleLabel(inv.role)));
        c.appendChild(el('div', 'sp-meta', [tpl(t('spFrom', 'From {name}'), { name: inv.fromName || '' }),
          tpl(t('spExpires', 'Valid until {date}'), { date: fmtDateTime(inv.expiresAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) /* loopcont15: expiry date-only read as end-of-day */ })].join(' · ')));
        var row = el('div', 'sp-btnrow');
        row.appendChild(btn(t('spAccept', 'Accept'), 'primary', async function () {
          return api('/agent/hosted/invites/' + encodeURIComponent(inv.id), { method: 'POST', body: { action: 'accept' } })
            .then(function (j) { /* loop346 */
              if (!bwDecide346(j, inv, 'accept')) throw new Error('bad_invite_receipt346');
              return loadWorkspace();
            });
        }));
        row.appendChild(btn(t('spDecline', 'Decline'), '', async function () {
          return api('/agent/hosted/invites/' + encodeURIComponent(inv.id), { method: 'POST', body: { action: 'decline' } })
            .then(function (j) { /* loop346 */
              if (!bwDecide346(j, inv, 'decline')) throw new Error('bad_invite_receipt346');
              return loadWorkspace();
            });
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
    }

    // track3: contents first — projects / team / artifacts /
    // devices are the space's own entries and must not sit
    // buried under hosted products + external apps.
    bodyEl.appendChild(secTitle(t('spContents', 'In this space')));
    var group = el('div', 'sp-group');
    function contentRow(iconName, titleKey, note, count, fn, countId, avail) {
      var r = el('button', 'sp-row'); r.type = 'button';
      var tile = el('span', 'sp-tile'); tile.innerHTML = IC[iconName];
      var tx = el('span'); tx.append(el('b', '', t(titleKey, titleKey)), el('small', '', note || ''));
      var n = el('span', 'sp-n', count); if (countId) n.id = countId;
      r.append(tile, tx, n);
      /* loop-continue B: close-then-hope — a missing phase module
         closed My Space and opened nothing, silently. Check the
         destination first; unavailable stays here with a reason,
         and a throwing opener reopens the space instead of
         stranding the user on the chat. */
      r.addEventListener('click', function(){
        if (!avail) { toast(t('v2Unavailable', 'Not available yet'), { err: true }); return; }
        closeSpace();
        try { fn(); } catch (e) { toast(t('p1LoadFail', 'Could not load. Please retry.'), { err: true }); openSpace(); }
      });
      return r;
    }
    group.appendChild(contentRow('proj', 'p45Projects', t('p45ProjectsNote', ''), '›', function () {
      BwPhase45.open('projects');
    }, 'spProjCount', !!(window.BwPhase45 && BwPhase45.open)));
    group.appendChild(contentRow('team', 'p69Team', t('p69TeamNote', ''), hh.members.length + ' ›', function () {
      BwPhase69.open('team');
    }, null, !!(window.BwPhase69 && BwPhase69.open)));
    group.appendChild(contentRow('art', 'p69Artifacts', t('p69ArtifactsNote', ''), (hh.counts.artifacts || 0) + ' ›', function () {
      BwPhase69.open('artifacts');
    }, null, !!(window.BwPhase69 && BwPhase69.open)));
    group.appendChild(contentRow('dev', 'p69Device', t('p69DeviceNote', ''), (hh.counts.devices || 0) + ' ›', function () {
      BwPhase69.open('device');
    }, null, !!(window.BwPhase69 && BwPhase69.open)));
    bodyEl.appendChild(group);

    // hosted products
    bodyEl.appendChild(secTitle(t('spProducts', 'Hosted products'), t('spAll', 'All')));
    var grid = el('div', 'sp-grid');
    hh.spaces.forEach(function (sp) {
      var card = el('button', 'sp-prod'); card.type = 'button';
      var tile = el('span', 'sp-tile'); tile.innerHTML = IC[sp.kind] || IC.app;
      card.appendChild(tile);
      card.appendChild(el('b', '', sp.title));
      card.appendChild(el('small', '', sp.description || t('spKind' + sp.kind.charAt(0).toUpperCase() + sp.kind.slice(1), sp.kind)));
      var run = el('span', 'sp-run');
      run.appendChild(el('span', 'sp-dot'));
      run.appendChild(el('span', '', t('spRunning', 'Running') + ' · ' +
        (sp.teamOpen ? t('spTeamOnly', 'Team only') : t('spPrivate', 'Private')) +
        (sp.views ? ' · ' + tpl(t('spViews', '{n} opens'), { n: sp.views }) : '')));
      card.appendChild(run);
      card.addEventListener('click', function () { renderEditor(sp.id); });
      grid.appendChild(card);
    });
    /* loop131: viewers got a New-product card whose create the
       server always refuses (forbidden_role). Only editor+ sees it. */
    var newCard = el('button', 'sp-prod'); newCard.type = 'button';
    if (hh.myRole === 'viewer') newCard.hidden = true;
    var nt = el('span', 'sp-tile'); nt.innerHTML = IC.plus;
    newCard.appendChild(nt);
    newCard.appendChild(el('b', '', t('spNewProduct', 'New product')));
    newCard.appendChild(el('small', '', t('spNewNote', '')));
    newCard.addEventListener('click', function () { renderCreate(hh); });
    grid.appendChild(newCard);
    bodyEl.appendChild(grid);
    // U6: an empty space keeps one sentence (the new-product
    // card's note above); the quota line is a limit, shown once
    // a product exists and it can actually bind.
    if (hh.spaces.length) bodyEl.appendChild(el('p', 'sp-meta', tpl(t('spQuotaNote', ''), { n: hh.quotas.spacesPerHousehold, kb: Math.round(hh.quotas.htmlBytes / 1024) })));
    renderExtApps();

    // team: members + invite/propose + managed invites
    bodyEl.appendChild(secTitle(t('spMembers', 'Members')));
    var mg = el('div', 'sp-group');
    hh.members.forEach(function (mb) {
      var r = el('div', 'sp-row'); r.style.cursor = 'default';
      var av = el('span', 'sp-tile', bwInitial(mb.displayName || mb.email));
      var tx = el('span');
      tx.append(el('b', '', mb.displayName || mb.email || roleLabel(mb.role)),
        el('small', '', (mb.email || '') + ' · ' + roleLabel(mb.role)));
      r.append(av, tx);
      var mine = mb.userId === Number(window.BW_USER);
      /* loop131: an admin saw Remove on a peer admin; the server
         reserves that to the household owner, so the tap always
         failed. Mirror the server rule. */
      var canRemove131 = mine || hh.myRole === 'owner' || (hh.myRole === 'admin' && mb.role !== 'admin');
      if (mb.role !== 'owner' && canRemove131) {
        r.appendChild(btn(mine ? t('spLeave', 'Leave space') : t('spRemove', 'Remove'), '', async function () {
          var memberName = mb.displayName || mb.email || roleLabel(mb.role);
          if (!await ask((mine ? t('spLeave', 'Leave space') : t('spRemove', 'Remove')) + '：' + memberName, true,
            tpl(t(mine ? 'dcLeaveBody' : 'dcRemoveMemberBody', mine
              ? 'You will leave “{name}” and lose access to its shared content.'
              : '“{name}” will lose access to this space and its shared content.'), { name: mine ? (hh.name || memberName) : memberName }),
            mine ? t('spLeave', 'Leave space') : t('spRemove', 'Remove'))) return;
          return api('/agent/hosted/household/' + encodeURIComponent(hh.id) + '/members',
            { method: 'POST', body: { remove: mb.userId } })
            .then(function (j) { /* loop346: only {ok:true} proves eviction */
              if (!j || typeof j !== 'object' || Array.isArray(j)
                  || j.ok !== true || j.error)
                throw new Error('bad_remove_receipt346');
              return loadWorkspace();
            });
        }));
      }
      mg.appendChild(r);
    });
    bodyEl.appendChild(mg);
    var isAdmin = hh.myRole === 'owner' || hh.myRole === 'admin';
    bodyEl.appendChild(el('p', 'sp-meta', isAdmin ? t('spInviteNote', '') : t('spProposeNote', '')));
    var email = el('input', 'sp-inp'); email.type = 'email'; email.id = 'spInviteEmail131'; email.placeholder = t('spEmailPh', 'Their email'); email.setAttribute('aria-label', t('spEmailPh', 'Their email')); // U5
    email.autocomplete = 'off'; email.setAttribute('autocapitalize', 'off'); email.spellcheck = false; /* loop145: invitee address, not own autofill */
    email.value = inviteDraft131[hh.id] || ''; /* loop131 */
    email.addEventListener('input', function () {
      if (email.value) inviteDraft131[hh.id] = email.value; else delete inviteDraft131[hh.id];
    });
    var roleOpts = hh.myRole === 'owner' ? ['admin', 'editor', 'viewer']
      : hh.myRole === 'admin' ? ['editor', 'viewer']
      : hh.myRole === 'editor' ? ['viewer'] : ['viewer'];
    var roleSel = pick(roleOpts.map(function (r) { return { value: r, label: roleLabel(r) }; }),
      roleOpts[0], t('spMembers', 'Members'));
    bodyEl.append(email, roleSel);
    bodyEl.appendChild(btn(isAdmin ? t('spInvite', 'Invite member') : t('spPropose', 'Propose invite'), 'primary', async function () {
      if (!email.value.trim()) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); email.focus(); return; } /* loop131: empty invite hit the server as user_not_found */
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.value.trim())) { toast(t('spInvErrInvalid', ''), { err: true }); email.focus(); return; } /* loop117: malformed invite read as user_not_found */
      var role346 = roleSel.value; /* loop346: pin the asked role */
      return api('/agent/hosted/invites', { method: 'POST',
        body: { scope: 'household', scopeId: hh.id, email: email.value.trim(), role: role346 } })
        .then(function (j) {
          /* loop346: unproven receipt keeps the draft + form; a
             retry then answers invite_exists if it did land. */
          var inv346 = bwInviteReceipt346(j);
          var me346 = Number(window.BW_USER);
          if (!inv346 || typeof j.proposal !== 'boolean'
              || inv346.scope !== 'household' || inv346.scopeId !== hh.id
              || inv346.role !== role346 || inv346.note !== ''
              || inv346.createdAt !== inv346.updatedAt
              || inv346.expiresAt - inv346.createdAt !== 7 * 86400000
              || (bwPos339(me346) && inv346.inviteeUserId === me346)
              || (j.proposal
                ? (inv346.status !== 'proposed' || inv346.invitedBy !== 0
                  || inv346.canManage
                  || (bwPos339(me346) && inv346.proposedBy !== me346))
                : (inv346.status !== 'pending' || inv346.proposedBy !== 0
                  || !inv346.canManage
                  || (bwPos339(me346) && inv346.invitedBy !== me346))))
            throw new Error('bad_invite_receipt346');
          delete inviteDraft131[hh.id]; return loadWorkspace();
        });
    }));
    var managed = ((state.invites && state.invites.managed) || [])
      /* loopnight116: org invites intentionally surface here (no
         other manage face) — but say so with parens, not precedence. */
      .filter(function (inv) { return (inv.scope === 'household' && inv.scopeId === hh.id) || inv.scope === 'org'; });
    if (managed.length) {
      bodyEl.appendChild(secTitle(t('spManaged', 'Sent invites & proposals')));
      managed.forEach(function (inv) {
        var acts = [];
        /* loopnight116: buttons follow the server-computed
           canManage for THIS invite's scope — household admin
           rights used to render dead buttons on org invites, and
           a proposer's withdraw always 403'd server-side. */
        if (inv.status === 'proposed' && inv.canManage) acts.push([t('spApprove', 'Approve'), 'approve', 'primary'], [t('spReject', 'Reject'), 'reject']);
        if (inv.status === 'pending' && inv.canManage) acts.push([t('spResend', 'Resend'), 'resend'], [t('spRevoke', 'Revoke'), 'revoke']);
        if (inv.status === 'proposed' && inv.proposedBy === Number(window.BW_USER)) acts.push([t('spRevoke', 'Revoke'), 'revoke']);
        bodyEl.appendChild(inviteCard(inv, acts));
      });
    }

    // notifications
    /* loop338: paint only the proven trio (bwNotif338). Unknown
       cold is the existing load-failure face with retry, never a
       fake empty section; proven empty stays absent as before. */
    var notif338 = bwNotif338(state);
    if (!notif338) {
      bodyEl.appendChild(secTitle(t('spNotifications', 'Notifications')));
      bodyEl.appendChild(el('div', 'sp-meta', t('p1LoadFail', 'Could not load. Please retry.')));
      bodyEl.appendChild(btn(t('aoRetry', 'Retry'), '', async function () {
        return loadWorkspace();
      }));
    } else if (notif338.rows.length) {
      /* loopnight95: this face showed the latest 8 of 30 with no
         unread marker or count, hid the rest silently, and offered
         Mark all read even when everything was already read — while
         the feed badge counted the same rows from another ledger.
         True totals in the title, unread dots, expand to the loaded
         page, earlier remainder stated, mark-read only when unread.
         loop338: the remainder is raw rows beyond the shown groups
         (total minus shown count sum), not total minus group count. */
      var notifs = notif338.rows;
      var unread95 = notif338.unread;
      bodyEl.appendChild(secTitle(t('spNotifications', 'Notifications'),
        unread95 > 0 ? tpl(t('spUnreadN', '{n} unread'), { n: unread95 }) : ''));
      var notifCard95 = function (n) {
        var c = el('div', 'sp-card');
        var tt = el('div', 'sp-card-t');
        if (!n.read) {
          var dot95 = el('span', 'sp-notif-dot');
          dot95.setAttribute('aria-label', tpl(t('spUnreadN', '{n} unread'), { n: 1 }));
          dot95.setAttribute('role', 'img');
          tt.appendChild(dot95);
        }
        tt.appendChild(document.createTextNode(n.title));
        c.appendChild(tt);
        if (n.body) c.appendChild(el('div', 'sp-meta', n.body));
        return c;
      };
      notifs.slice(0, 8).forEach(function (n) { bodyEl.appendChild(notifCard95(n)); });
      if (notifs.length > 8) {
        var more95 = btn(t('loadMore', 'Load more') + ' · ' + (notifs.length - 8), '', async function () {
          var first116 = null;
          notifs.slice(8).forEach(function (n) {
            var c116 = notifCard95(n);
            if (!first116) first116 = c116;
            bodyEl.insertBefore(c116, more95);
          });
          /* loop116: note in place (was appended below the whole
             page), focus lands on the first expanded card. */
          if (notif338.remainder > 0) bodyEl.insertBefore(el('div', 'sp-meta',
            tpl(t('spNotifEarlier', 'And {n} earlier notifications'), { n: notif338.remainder })), more95);
          more95.remove();
          if (first116) { first116.tabIndex = -1; first116.focus({ preventScroll: true }); }
        });
        bodyEl.appendChild(more95);
      } else if (notif338.remainder > 0) {
        bodyEl.appendChild(el('div', 'sp-meta',
          tpl(t('spNotifEarlier', 'And {n} earlier notifications'), { n: notif338.remainder })));
      }
      if (unread95 > 0) bodyEl.appendChild(btn(t('spMarkRead', 'Mark all read'), '', async function () {
        /* loop131: bound to the newest shown row; arrivals after
           this paint stay unread. loop338: rows are proven, so the
           bound/ids always pass the server shape gate. */
        var before131 = notifs.reduce(function (mx, n) { return Math.max(mx, n.createdAt); }, 0);
        /* loopcont13: shown ids bound the same-millisecond edge; the
           answer's unread settles the entry badge immediately.
           loop338: only a proven receipt settles it. */
        return api('/agent/hosted/notifications/read', { method: 'POST',
          body: { before: before131, ids: notifs.map(function (n) { return n.id; }) } })
          .then(function (j) {
            var u338 = bwUnread338(j, true);
            if (u338 != null) paintSpBadge13(u338);
            return loadWorkspace();
          });
      }));
    }

    // Telegram hint (management lives in the bot)
    var tg = el('div', 'sp-card');
    var tgT = el('div', 'sp-card-t'); tgT.append(icon('send'), document.createTextNode(' Telegram'));
    tg.appendChild(tgT);
    tg.appendChild(el('div', 'sp-meta', t('spTgHint', '')));
    var tgRow = el('div', 'sp-btnrow');
    var tgLink = el('a', 'sp-btn', t('spTgOpen', 'Open the Telegram bot'));
    tgLink.href = 'https://t.me/botworkai';
    tgRow.appendChild(tgLink);
    tg.appendChild(tgRow);
    bodyEl.appendChild(tg);
    if (keepY131) bodyEl.scrollTop = keepY131; /* loop131 */
    paint134s(); /* loop134s: painted field baseline for the poll guard */
    if (emailFocus131) { var em131 = document.getElementById('spInviteEmail131'); if (em131) em131.focus({ preventScroll: true }); }
  }


  /* ---------- external apps catalog (2026-12-13) ---------- */
  function fmtBytes(n) {
    if (n == null || n === '') return ''; /* loop100 */
    n = Number(n);
    if (!isFinite(n) || n < 0) return ''; /* loop100: a real 0-byte size vanished */
    /* loopnight39: sub-KB was '0.5 KB', 1GB was '1024 MB', and
       1048575 rounded to '1024 KB' — same ladder as other faces.
       loop100: one decimal at every tier (was '1 GB'). */
    if (n < 1024) return Math.floor(n) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1023.95 && i < 3) { v /= 1024; i++; }
    return v.toLocaleString(document.documentElement.lang || undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ' + u[i]; /* loop81: decimal point */
  }
  function xaLink(label, href, cls) {
    var a = el('a', 'sp-btn' + (cls ? ' ' + cls : ''), label);
    a.href = href;
    if (/^https?:/.test(href)) { a.target = '_blank'; a.rel = 'noopener'; }
    a.style.textDecoration = 'none'; a.style.display = 'inline-flex'; a.style.alignItems = 'center';
    return a;
  }
  /* Self-drawn brand-like glyphs (no copied icon assets). One muted
   * brand hue per tile, white glyph, neutral grid around them. */
  var XA_ICON = {
    telegram: ['linear-gradient(180deg,#37aee2,#1e96c8)', '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.9 4.4 18.8 19c-.23 1.03-.85 1.28-1.72.8l-4.76-3.51-2.3 2.21c-.25.26-.47.47-.96.47l.35-4.96 9.03-8.16c.39-.35-.09-.54-.61-.2L7.68 12.7 2.87 11.2c-1.05-.33-1.07-1.05.22-1.55l18.8-7.25c.87-.32 1.63.2 1.35 1.55z" transform="translate(-.9 .6) scale(.96)"/></svg>'],
    whatsapp: ['linear-gradient(180deg,#5be584,#1ebe5b)', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 11.9a8.4 8.4 0 0 1-12.4 7.4L3.6 20.5l1.25-4.35A8.4 8.4 0 1 1 20.5 11.9z"/><path d="M9.2 8.6c.2-.5.45-.5.7-.5h.55c.18 0 .42-.07.53.4l.75 1.8c.07.18.03.42-.1.6l-.62.72c.62 1.1 1.45 1.93 2.55 2.55l.72-.62c.18-.13.42-.17.6-.1l1.8.75c.47.11.4.35.4.53v.55c0 .25 0 .5-.5.7-3.9 1.15-9.15-4.1-8-8z" fill="currentColor" stroke="none"/></svg>'],
    wechat: ['linear-gradient(180deg,#2bd46b,#07c160)', '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M9.7 4C5.6 4 2.3 6.9 2.3 10.5c0 2 1.1 3.8 2.8 4.9L4.4 18l2.9-1.5c.75.22 1.55.35 2.4.35.35 0 .7-.03 1.03-.08A5.9 5.9 0 0 1 10.6 14c0-3.2 3-5.8 6.7-5.9C16.2 5.7 13.2 4 9.7 4zm-2.6 4.1a.95.95 0 1 1 0 1.9.95.95 0 0 1 0-1.9zm5.2 0a.95.95 0 1 1 0 1.9.95.95 0 0 1 0-1.9zM17.3 9.9c-3.1 0-5.6 2.2-5.6 4.9s2.5 4.9 5.6 4.9c.65 0 1.28-.1 1.86-.28l2.3 1.2-.55-2.05c1.32-.88 2.19-2.25 2.19-3.77 0-2.7-2.5-4.9-5.6-4.9zm-2 3.2a.78.78 0 1 1 0 1.56.78.78 0 0 1 0-1.56zm4 0a.78.78 0 1 1 0 1.56.78.78 0 0 1 0-1.56z"/></svg>'],
    qq: ['#ffffff', '<svg viewBox="0 0 24 24"><g transform="translate(-3.6 -3.4) scale(1.3)"><ellipse cx="12" cy="11.2" rx="6.2" ry="8.2" fill="#111"/><ellipse cx="12" cy="14.6" rx="3.9" ry="5.2" fill="#fff"/><circle cx="9.7" cy="7.6" r="1.05" fill="#fff"/><circle cx="14.3" cy="7.6" r="1.05" fill="#fff"/><circle cx="9.7" cy="7.7" r=".48" fill="#111"/><circle cx="14.3" cy="7.7" r=".48" fill="#111"/><path d="M10.5 9.7h3L12 11.5z" fill="#f6a609"/><path d="M6.7 12.2c1.7 1 3.45 1.45 5.3 1.45s3.6-.45 5.3-1.45l.9 2c-1.9 1.15-4 1.7-6.2 1.7s-4.3-.55-6.2-1.7z" fill="#e60012"/><ellipse cx="9.2" cy="20.3" rx="2" ry=".85" fill="#f6a609"/><ellipse cx="14.8" cy="20.3" rx="2" ry=".85" fill="#f6a609"/></g></svg>'],
    douyin: ['#161823', '<svg viewBox="0 0 24 24"><defs><linearGradient id="dy" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#25f4ee"/><stop offset=".55" stop-color="#fff"/><stop offset="1" stop-color="#fe2c55"/></linearGradient></defs><path fill="url(#dy)" d="M16.6 3c.35 2.15 1.75 3.6 4.1 3.85v3.05c-1.6.05-3-.45-4.1-1.35v6.55c0 3.45-2.35 5.9-5.65 5.9A5.7 5.7 0 0 1 5.3 15.3c0-3.2 2.55-5.7 5.85-5.7.32 0 .65.03.95.08v3.2a2.65 2.65 0 0 0-.95-.18 2.62 2.62 0 1 0 2.62 2.62V3h2.83z"/></svg>'],
    tiktok: ['#000000', '<svg viewBox="0 0 24 24"><path fill="#25f4ee" transform="translate(-.65 .45)" d="M16.6 3c.35 2.15 1.75 3.6 4.1 3.85v3.05c-1.6.05-3-.45-4.1-1.35v6.55c0 3.45-2.35 5.9-5.65 5.9A5.7 5.7 0 0 1 5.3 15.3c0-3.2 2.55-5.7 5.85-5.7.32 0 .65.03.95.08v3.2a2.65 2.65 0 0 0-.95-.18 2.62 2.62 0 1 0 2.62 2.62V3h2.83z"/><path fill="#fe2c55" transform="translate(.65 -.45)" d="M16.6 3c.35 2.15 1.75 3.6 4.1 3.85v3.05c-1.6.05-3-.45-4.1-1.35v6.55c0 3.45-2.35 5.9-5.65 5.9A5.7 5.7 0 0 1 5.3 15.3c0-3.2 2.55-5.7 5.85-5.7.32 0 .65.03.95.08v3.2a2.65 2.65 0 0 0-.95-.18 2.62 2.62 0 1 0 2.62 2.62V3h2.83z"/><path fill="#ffffff" d="M16.6 3c.35 2.15 1.75 3.6 4.1 3.85v3.05c-1.6.05-3-.45-4.1-1.35v6.55c0 3.45-2.35 5.9-5.65 5.9A5.7 5.7 0 0 1 5.3 15.3c0-3.2 2.55-5.7 5.85-5.7.32 0 .65.03.95.08v3.2a2.65 2.65 0 0 0-.95-.18 2.62 2.62 0 1 0 2.62 2.62V3h2.83z"/></svg>'],
    instagram: ['linear-gradient(45deg,#feda75,#fa7e1e 28%,#d62976 55%,#962fbf 78%,#4f5bd5)', '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="3.5" y="3.5" width="17" height="17" rx="4.8"/><circle cx="12" cy="12" r="3.9"/><circle cx="17.1" cy="6.9" r="1.15" fill="currentColor" stroke="none"/></svg>'],
    facebook: ['linear-gradient(180deg,#19a7ff,#0064e0)', '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M14.2 21v-7.2h2.42l.36-2.8H14.2V9.2c0-.81.23-1.36 1.4-1.36h1.5V5.35c-.26-.03-1.15-.11-2.18-.11-2.16 0-3.64 1.32-3.64 3.74V11H8.85v2.8h2.43V21h2.92z"/></svg>'],
  };
  function xaIcon(app) {
    var spec = XA_ICON[app.id] || ['#555', IC.app];
    var ic = el('span', 'xa-ic');
    ic.style.background = spec[0];
    ic.innerHTML = spec[1];
    var st = app.state.status;
    if (app.state.updateAvailable && !xaWebOnly(app) && !xaBuiltin(app)) ic.appendChild(el('span', 'xa-dot up'));
    else if (st === 'in_space') ic.appendChild(el('span', 'xa-dot'));
    else if (st === 'downloaded' && !xaBuiltin(app)) ic.appendChild(el('span', 'xa-dot dl'));
    return ic;
  }
  function xaReady(app) {
    // Ready = pre-placed, signature-verified package we may host.
    var d = app.download || {};
    return d.kind === 'hosted' && !!d.sha256;
  }
  function xaDl(app) {
    // Google Play is not a default route: Play-only entries fall back
    // to the vendor's official page (split bundles cannot be hosted).
    var d = app.download || {};
    if (d.kind === 'play') return { kind: 'official-page', url: app.officialUrl || d.url, source: d.source };
    return d;
  }
  function xaSetState(app, status, keep162) {
    var d = app.download || {};
    var post162 = api('/agent/hosted/ext-apps/' + app.id + '/state',
      { method: 'POST', keepalive162: !!keep162, body: { status: status, installedVersion: status === 'in_space' ? (d.versionName || '') : '' } });
    if (keep162) return post162; /* loop162: page is leaving — the GET+render leg could never run */
    return post162.then(function () {
      /* loop340: the POST already saved; a corrupt/failed refresh
         receipt is unknown, not a save failure -- keep the last
         proven section + error card and resolve, so the retry
         toast never replays a save that already landed. A POST
         failure still rejects above. */
      return api('/agent/hosted/ext-apps').then(function (j) {
        if (bwExtApply340(j)) {
          extState = j; extFailed = false; sigExt134s = sigExtApps134s(j);
        } else { extFailed = true; sigExt134s = null; }
        renderWorkspace();
      }, function () {
        extFailed = true; sigExt134s = null; renderWorkspace();
      });
    });
  }
  function xaGo(url) {
    // Default: Life internal space/browser. Same-window navigation
    // lets Life route external hosts into its built-in panel;
    // external browser is a long-press option only.
    window.location.href = url;
  }
  function xaBuiltin(app) { return !!app.builtin || ['telegram','whatsapp','wechat','qq'].indexOf(app.id) >= 0; }
  function xaWebOnly(app) { return app.route === 'web' || ['tiktok','instagram','facebook'].indexOf(app.id) >= 0; }
  function xaOpenWeb(app) {
    // These three send X-Frame-Options DENY/SAMEORIGIN (verified
    // 2026-12-13): the in-chat iframe browser would be blank, so
    // never route them there. window.open is a top-level page:
    // Life keeps it in-app (native popup WebView, device cookies),
    // plain web opens a new tab with the device browser session.
    xaSetState(app, 'web', true).catch(function () {}); /* loop162: was after location.href — navigation aborted the POST, state never recorded */
    window.location.href = app.webUrl;
  }
  function xaTap(app) {
    // Every icon opens inside Life independent space/internal
    // browser by default. Download/official/external are
    // long-press management choices only.
    xaGo(app.spaceUrl || ('mlfspace://app/' + app.id));
  }
  var xaSheetEl = null, xaA11yRelease = null, xaKeyFallback = null;
  function xaCloseSheet() {
    if (xaKeyFallback) { document.removeEventListener('keydown', xaKeyFallback, true); xaKeyFallback = null; }
    if (xaA11yRelease) { xaA11yRelease(); xaA11yRelease = null; }
    if (xaSheetEl) { xaSheetEl.remove(); xaSheetEl = null; }
  }
  function xaManage(app) {
    xaCloseSheet();
    var d = xaDl(app);
    var stLabel = { none: 'xaStNone', downloaded: 'xaStDownloaded', in_space: 'xaStInSpace', web: 'xaStWeb', removed: 'xaStRemoved' };
    var scrim = el('div', 'xa-sheet-scrim'); scrim.addEventListener('click', xaCloseSheet);
    var sheet = el('section', 'xa-sheet');
    sheet.setAttribute('role', 'dialog'); sheet.setAttribute('aria-label', app.name);
    sheet.appendChild(el('div', 'xa-grab'));
    var hd = el('div', 'xa-sheet-hd');
    hd.appendChild(xaIcon(app));
    var tx = el('span');
    tx.appendChild(el('b', '', app.name));
    var meta = xaBuiltin(app) ? [t('xaBuiltin', 'Built-in')] : xaWebOnly(app) ? [t('xaStWeb', 'Web version')] : [t(stLabel[app.state.status] || '', app.state.status), /* loopnight39: unknown status was labelled none */
      d.versionName ? 'v' + d.versionName : '', fmtBytes(d.sizeBytes),
      t('xaSource', 'Source') + ': ' + (d.source || ''),
      fmtBytes(app.state.storageBytes) ? t('xaStorage', 'Storage') + ' ' + fmtBytes(app.state.storageBytes) : '', /* loop100 */
      app.state.updateAvailable ? t('xaUpdate', 'Update available') : '',
    ].filter(Boolean).join(' · ');
    tx.appendChild(el('small', '', meta));
    hd.appendChild(tx);
    /* loop-continue B: the sheet had no labelled exit at all —
       scrim tap or an action were the only ways out, Escape did
       nothing (or closed the drawer behind it, leaving the sheet
       orphaned), and Tab walked the page under the scrim. */
    var xaX = el('button', 'sp-btn', t('p1Close', 'Close')); xaX.type = 'button';
    xaX.style.cssText = 'margin-inline-start:auto;flex:none;min-height:44px';
    xaX.addEventListener('click', xaCloseSheet);
    hd.appendChild(xaX);
    sheet.appendChild(hd);
    if (xaReady(app)) {
      var v = el('p', 'sp-meta');
      v.appendChild(el('span', 'xa-badge', t('xaVerified', 'Signature verified')));
      v.appendChild(document.createTextNode(' SHA256 ' + (app.download.sha256 || '').slice(0, 16) + '…'));
      sheet.appendChild(v);
    }
    var lim = t('xaLimit' + app.id.charAt(0).toUpperCase() + app.id.slice(1), '');
    if (lim) sheet.appendChild(el('p', 'sp-meta', lim));
    var acts = el('div', 'xa-acts');
    var webOnly = xaWebOnly(app);
    function act(label, fn, danger) {
      var b = el('button', 'xa-act' + (danger ? ' danger' : ''), label); b.type = 'button';
      b.appendChild(el('span', 'xa-chev', '›'));
      b.addEventListener('click', function () { xaCloseSheet(); fn(); });
      acts.appendChild(b);
    }
    if (xaBuiltin(app)) {
      act(t('xaOpenBuiltin', 'Open built-in'), function () { xaTap(app); });
      act(t('xaOfficialSite', 'Official site'), function () { xaGo(app.officialUrl); });
    } else if (webOnly) {
      // Web-version route (Liam 2026-12-13): no install / Google
      // Play prompts for TikTok/Instagram/Facebook. Long-press
      // offers external browser and the installed-app deep link.
      act(t('xaOpenWeb', 'Open web version'), function () { xaOpenWeb(app); });
      act(t('xaOpenExternal', 'Open in external browser'), function () { window.open(app.webUrl, '_blank', 'noopener'); });
      if (app.deepLink) act(t('xaOpenInstalled', 'Open installed app'), function () { xaGo(app.deepLink); });
      act(t('xaOfficialSite', 'Official site'), function () { xaGo(app.officialUrl || app.webUrl); });
    } else {
      var dlLabel = d.kind === 'official-page' ? t('xaOfficialPage', 'Official site') : t('xaDownload', 'Download');
      act(dlLabel, function () { xaSetState(app, 'downloaded', true).catch(function () {}); xaGo(d.url); }); /* loop162: record before leaving, keepalive */
      act(t('xaInstallSpace', 'Open in Life space'), function () { xaGo(app.spaceUrl); });
      if (app.state.status === 'in_space') {
        act(t('xaOpenSpace', 'Open in Life space'), function () { xaGo(app.spaceUrl); });
      }
      if (app.webUrl) act(t('xaOpenWeb', 'Open web version'), function () { xaGo(app.webUrl); });
      if (app.state.status !== 'in_space') {
        act(t('xaMarkInSpace', 'Mark as in space'), function () { var doXa159 = function () { return xaSetState(app, 'in_space'); }; doXa159().catch(function () { errRetry159(t('extSaveFailed', "Couldn't save. Please try again."), doXa159); }); }); /* loop159: sheet already closed — retry in the toast */
      } else {
        act(t('xaRemove', 'Remove'), function () { var doXa159 = function () { return xaSetState(app, 'removed'); }; doXa159().catch(function () { errRetry159(t('extSaveFailed', "Couldn't save. Please try again."), doXa159); }); }, true); /* loop159 */
      }
    }
    sheet.appendChild(acts);
    xaSheetEl = el('div'); xaSheetEl.append(scrim, sheet);
    document.body.appendChild(xaSheetEl);
    if (window.BwUi && BwUi.dialogA11y) {
      /* Esc closes only this sheet (its keydown lives on the sheet,
         not the drawer), Tab is trapped, background goes inert,
         focus returns to the tile on release. */
      xaA11yRelease = BwUi.dialogA11y(sheet, { label: app.name, close: xaCloseSheet });
    } else {
      sheet.setAttribute('aria-modal', 'true');
      xaKeyFallback = function (ev) {
        if (ev.isComposing || ev.keyCode === 229) return;
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); xaCloseSheet(); return; }
        if (ev.key !== 'Tab') return;
        var items = Array.prototype.filter.call(
          sheet.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'), /* loop101 */
          function (n) { return !n.disabled && n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && (!n.closest || !n.closest('[inert],[aria-hidden="true"]')); } /* loop101: offsetParent dropped fixed stops, kept invisible/inert ones */);
        if (!items.length) { ev.preventDefault(); return; }
        var first = items[0], last = items[items.length - 1], cur = document.activeElement;
        if (ev.shiftKey && (cur === first || !sheet.contains(cur))) { ev.preventDefault(); last.focus({ preventScroll: true }); }
        else if (!ev.shiftKey && (cur === last || !sheet.contains(cur))) { ev.preventDefault(); first.focus({ preventScroll: true }); }
      };
      document.addEventListener('keydown', xaKeyFallback, true);
      xaX.focus({ preventScroll: true });
    }
  }
  function renderExtApps() {
    if (!bodyEl || (!extState && !extFailed)) return;
    var extOk340 = extState ? bwExtApps340(extState) : null; /* loop340 */
    bodyEl.appendChild(secTitle(t('xaTitle', 'External apps')));
    if (extFailed || (extState && !extOk340)) { /* loop340 */
      bodyEl.appendChild(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), function () {
        loadExtApps(wsGen).then(function () {
          if (viewMode !== 'ws') return;
          if (extFailed) focusStateCard();
          else if (spaceTitleEl && spaceTitleEl.focus) spaceTitleEl.focus({ preventScroll: true });
        });
      }));
      if (!extOk340) return; /* loop340: corrupt retained state, no rows */
    }
    bodyEl.appendChild(el('p', 'sp-sub', t('xaNote', '')));
    // Default catalog: 8 launcher apps. YouTube / Google Play / GMS are
    // not default entries (Liam 2026-12-13): GMS stays hidden on-demand
    // only (#gms), nothing Google is pre-placed or required.
    var apps = extOk340.apps.filter(function (a) { return a.id !== 'youtube'; }); /* loop340 */
    var grid = el('div', 'xa-grid');
    apps.forEach(function (app) {
      var tile = el('button', 'xa-app'); tile.type = 'button';
      tile.setAttribute('aria-label', app.name);
      tile.appendChild(xaIcon(app));
      tile.appendChild(el('span', 'xa-name', /[\u4e00-\u9fff]/.test(app.name) ? app.name.split(' ')[0] : app.name));
      var st = app.state.status;
      var stLabel = { downloaded: 'xaStDownloaded', in_space: 'xaStInSpace', web: 'xaStWeb' };
      var sub = xaBuiltin(app) ? t('xaBuiltin', 'Built-in') : xaWebOnly(app) ? t('xaStWeb', 'Web version')
        : app.state.updateAvailable ? t('xaUpdate', 'Update available')
        : stLabel[st] ? t(stLabel[st], st)
        : xaReady(app) ? t('xaVerified', 'Signature verified')
        : (app.download && app.download.kind === 'official-apk') ? t('xaDownload', 'Download')
        : t('xaOfficialPage', 'Official site');
      tile.appendChild(el('span', 'xa-st', sub));
      var pressTimer = null, longPressed = false, pressX = 0, pressY = 0;
      tile.addEventListener('pointerdown', function (ev) {
        if (pressTimer) return; /* loopnight84: second finger guard */
        longPressed = false; pressX = ev.clientX; pressY = ev.clientY;
        pressTimer = setTimeout(function () { pressTimer = null; longPressed = true; xaManage(app); }, 500);
      });
      tile.addEventListener('pointermove', function (ev) {
        if (pressTimer && (Math.abs(ev.clientX - pressX) > 10 || Math.abs(ev.clientY - pressY) > 10)) { clearTimeout(pressTimer); pressTimer = null; }
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
        tile.addEventListener(ev, function () { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } });
      });
      tile.addEventListener('contextmenu', function (e) { e.preventDefault(); xaManage(app); });
      /* loopnight89: manage was long-press/right-click only; the
         ContextMenu/Shift+F10 key does not synthesize contextmenu
         in every WebView. */
      tile.addEventListener('keydown', function (e) {
        if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) { e.preventDefault(); xaManage(app); }
      });
      tile.addEventListener('click', function () { if (!longPressed) xaTap(app); });
      grid.appendChild(tile);
    });
    bodyEl.appendChild(grid);
    bodyEl.appendChild(el('p', 'xa-hint', t('xaHint', 'Tap to open · long-press to manage')));
    // Pending AI actions: explicit approval, every time.
    var pending = extOk340.actions.filter(function (a) { return ['pending','approved','claimed'].includes(a.status); }); /* loop340 */
    if (pending.length) {
      bodyEl.appendChild(secTitle(t('xaActions', 'AI actions awaiting approval')));
      pending.forEach(function (a) {
        var c = el('div', 'sp-card');
        c.appendChild(el('div', 'sp-card-t', enumLabel({ notify: 'p69KindNotify', approve: 'p69KindApprove', shortcut: 'p69KindShortcut', pick_file: 'p69KindFile', ext_app_action: 'enKindExtApp', note: 'enKindNote', file: 'enKindFile', image: 'enKindImage', doc: 'enKindDoc', document: 'enKindDoc', app: 'spKindApp', page: 'spKindPage', tool: 'spKindTool', game: 'spKindGame', open: 'enKindOpen', read: 'enKindRead', draft: 'enKindDraft', send: 'enKindSend', post: 'enKindPost', web: 'enKindWeb', desktop: 'enKindDesktop', phone: 'enKindPhone', tablet: 'enKindTablet', browser: 'enKindBrowser', agent: 'enKindAgent', human: 'enKindHuman', condition: 'enKindCondition', start: 'enKindStart', end: 'enKindEnd', chat: 'enKindChat', memory: 'enKindMemory', manual: 'enKindManual' }, a.kind) + (a.tier ? ' · ' + enumLabel({ auto: 'enTierAuto', approve: 'enTierApprove', explicit: 'enTierExplicit' }, a.tier) : '') + (a.target ? ' · ' + a.target : '')));
        if (a.text) c.appendChild(el('div', 'sp-meta', a.text));
        c.appendChild(el('div', 'sp-meta',
          enumLabel({ pending: 'enStPending', approved: 'enStApproved', claimed: 'enStClaimed', done: 'xaDone', completed: 'xaDone', rejected: 'enStRejected', expired: 'enStExpired', active: 'enStActive', disabled: 'mkStateDisabled', paid: 'enStPaid', failed: 'xaFailed', running: 'enStRunning', queued: 'enStQueued', cancelled: 'enStCancelled', canceled: 'enStCancelled', ready: 'enStReady', indexing: 'enStIndexing', indexed: 'enStIndexed', error: 'enStError', none: 'xaStNone', removed: 'xaStRemoved', downloaded: 'xaStDownloaded', web: 'xaStWeb', in_space: 'xaStInSpace' }, a.status) + (a.expiresAt && fmtDateTime(a.expiresAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) ? ' · ' + t('xaExpires', 'Expires') + ' ' + fmtDateTime(a.expiresAt, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '')
         ));
        var row = el('div', 'sp-btnrow');
        function decide(decision) {
          /* loop71: mint+persist the shared device id (phase69
             deviceId() shape) when this panel is reached first —
             claiming with '' bound no device, so another device
             could claim the same approved action afterwards. */
          var dev = '';
          try {
            dev = localStorage.getItem('bw-p69-device-id') || '';
            if (!dev) {
              var rb71 = '';
              try { var ra71 = new Uint8Array(8); crypto.getRandomValues(ra71); for (var ri71 = 0; ri71 < ra71.length; ri71++) rb71 += ra71[ri71].toString(36).padStart(2, '0'); }
              catch (e71) { rb71 = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); }
              dev = 'dev-' + rb71 + Date.now().toString(36);
              localStorage.setItem('bw-p69-device-id', dev);
            }
          } catch (e) { dev = dev || 'dev-web-session'; }
          return api('/agent/hosted/ext-apps/actions/' + encodeURIComponent(a.id),
            { method: 'POST', body: { decision: decision, deviceId: dev } })
            .then(function () {
              /* loop340: the decision already landed; a corrupt/
                 failed refresh receipt keeps the last proven
                 section + error card and resolves (claim still
                 opens the space) instead of reporting the
                 decision itself as failed. */
              return api('/agent/hosted/ext-apps').then(function (j) {
                if (bwExtApply340(j)) {
                  extState = j; extFailed = false;
                  sigExt134s = sigExtApps134s(j);
                } else { extFailed = true; sigExt134s = null; }
                renderWorkspace();
              }, function () {
                extFailed = true; sigExt134s = null; renderWorkspace();
              });
            });
        }
        if (a.status === 'pending') {
          row.appendChild(btn(t('xaApprove', 'Approve'), 'primary', function () { return decide('approve'); }));
          row.appendChild(btn(t('xaReject', 'Reject'), '', function () { return decide('reject'); }));
        } else {
          row.appendChild(btn(t('xaExecuteSpace', 'Run in Life space'), 'primary', function () {
            // Claim first (binds this device + fresh expiry), then open
            // Life internal space. Sending stays manual inside the app.
            /* loopnight27: claim failure (expired/revoked) used to
               open the space anyway, implying an approved action. */
            return decide('claim').then(function () {
              xaGo('mlfspace://app/' + a.appId + '?action=' + encodeURIComponent(a.id));
            }).catch(function () { toast(t('xaClaimFail', 'This action is no longer available.'), { err: true }); });
          }));
          row.appendChild(btn(t('xaDone', 'Done'), '', function () { return decide('done'); }));
          row.appendChild(btn(t('xaFailed', 'Failed'), '', function () { return decide('failed'); }));
          row.appendChild(btn(t('xaUnknown', 'Unknown'), '', function () { return decide('unknown'); }));
          if (a.status === 'approved') {
            row.appendChild(btn(t('xaRevoke', 'Revoke'), '', function () { return decide('revoke'); }));
          }
        }
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
    }
    if (extOk340.audit.some(function (r) { return String(r.action).indexOf('state_') !== 0; })) { /* loop340 */
      bodyEl.appendChild(secTitle(t('xaAudit', 'Activity')));
      /* loop79: slice(0,8) silently hid older activity, no count —
         notifications above already state their remainder. */
      var auditAll79 = extOk340.audit.filter(function (r) { return String(r.action).indexOf('state_') !== 0; }); /* loop340 */
      auditAll79.slice(0, 8).forEach(function (r) {
        bodyEl.appendChild(el('p', 'sp-meta',
          [fmtDateTime(r.createdAt), r.appId].filter(Boolean).join(' · ') + ' · ' + enumLabel({ approve: 'xaApprove', reject: 'xaReject', claim: 'enActClaim', done: 'xaDone', failed: 'xaFailed', unknown: 'xaUnknown', revoke: 'xaRevoke', execute: 'enActExecute', create: 'enActCreate', update: 'enActUpdate', delete: 'enActDelete' }, r.action) + (r.detail ? ' · ' + r.detail : '')));
      });
      if (auditAll79.length > 8)
        bodyEl.appendChild(el('p', 'sp-meta', tpl(t('moreNotShown79', '{n} more not shown'), { n: auditAll79.length - 8 }))); /* loop79 */
    }
  }


  function renderCreate(hh) {
    wsGen++; editorGen++; viewMode = 'create'; // late loads must not overwrite the form
    bodyEl.textContent = '';
    bodyEl.appendChild(secTitle(t('spNewProduct', 'New product')));
    bodyEl.appendChild(el('p', 'sp-sub', t('spNewNote', '')));
    var title = el('input', 'sp-inp'); title.placeholder = t('spTitle', 'Title'); title.setAttribute('aria-label', t('spTitle', 'Title')); title.maxLength = 80; // U5 loopnight98 caps
    var desc = el('input', 'sp-inp'); desc.placeholder = t('spDesc', 'Description (optional)'); desc.setAttribute('aria-label', t('spDesc', 'Description (optional)')); desc.maxLength = 200; // U5
    var kind = pick(['app', 'page', 'tool', 'game'].map(function (k) {
      return { value: k, label: t('spKind' + k.charAt(0).toUpperCase() + k.slice(1), k) };
    }), 'app', t('spNewProduct', 'New product'));
    bodyEl.append(title, desc, kind);
    /* loopnight102: closing the space panel lost the create form. */
    /* loop131: create drafts were account-wide — a title typed for
       household A restored (and could be created) in household B. */
    var spCreateT102 = window.BwDraft ? BwDraft.bind(title, 'space-create-title:' + hh.id + '@u' + (window.BW_USER || 'anon')) : null;
    var spCreateD102 = window.BwDraft ? BwDraft.bind(desc, 'space-create-desc:' + hh.id + '@u' + (window.BW_USER || 'anon')) : null;
    var row = el('div', 'sp-btnrow');
    row.appendChild(btn(t('p45Create', 'Create'), 'primary', async function () {
      if (!title.value.trim()) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); title.focus(); return; } /* loopnight98: was raw invalid_title code */
      var kind345 = kind.value; /* loop345 */
      return api('/agent/hosted/spaces', { method: 'POST',
        body: { householdId: hh.id, title: title.value.trim(), description: desc.value.trim(), kind: kind345 } })
        .then(function (j) {
          /* loop345: unproven receipt keeps form+drafts (a retry
             may duplicate a landed create; the workspace list
             shows it). Create is always private, views 0. */
          var sp345 = bwSpaceReceipt345(j);
          if (!sp345 || sp345.householdId !== hh.id || sp345.kind !== kind345
              || sp345.teamOpen || sp345.views !== 0
              || (bwPos339(Number(window.BW_USER))
                && sp345.createdBy !== Number(window.BW_USER)))
            throw new Error('bad_space_receipt345');
          if (spCreateT102) spCreateT102.clear(); if (spCreateD102) spCreateD102.clear(); renderEditor(sp345.id);
        }); /* loopnight102 */
    }));
    row.appendChild(btn(t('p1Close', 'Close'), '', async function () { renderWorkspace(); }));
    bodyEl.appendChild(row);
  }

  function renderEditor(spaceId, pre135, keepY135) {
    var gen = ++editorGen; wsGen++; viewMode = 'editor';
    edId135s = String(spaceId); if (!pre135) sigEd135s = null; /* loop135s */
    bodyEl.setAttribute('aria-busy', 'true');
    if (!pre135) bodyEl.replaceChildren(stateNode('loading', t('stateLoading', 'Loading…'), function () {
      focusTitleOnLoad = true; renderEditor(spaceId); focusStateCard();
    }, 4));
    return (pre135 ? Promise.resolve(pre135)
      : apiGet('/agent/hosted/spaces/' + encodeURIComponent(spaceId))).then(function (j) {
      if (!bodyEl || gen !== editorGen) return;
      j = bwSpaceDetail345(j, String(spaceId)); /* loop345 */
      if (!j) throw new Error('bad_space_detail345');
      bodyEl.setAttribute('aria-busy', 'false');
      if (focusTitleOnLoad) { focusTitleOnLoad = false; if (spaceTitleEl && spaceTitleEl.focus) spaceTitleEl.focus({ preventScroll: true }); }
      var sp = j.space;
      /* loop131: a viewer on a team-open product got the full
         editor (Save/Delete/Roll back) and every tap failed
         server-side; a non-owner editor got Delete likewise.
         Mirror the server: edit = owner or editor+, delete = owner. */
      var canEdit131 = !!j.isOwner || j.myRole === 'editor' || j.myRole === 'admin' || j.myRole === 'owner';
      var link = location.origin + '/s/' + sp.slug;
      bodyEl.textContent = '';
      bodyEl.appendChild(secTitle(sp.title, sp.teamOpen ? t('spTeamOnly', 'Team only') : t('spPrivate', 'Private')));
      var prev = el('iframe', 'sp-preview');
      prev.setAttribute('sandbox', 'allow-scripts allow-forms allow-modals'); prev.title = sp.title || ''; prev.referrerPolicy = 'no-referrer'; /* loopnight61: iframe had no accessible name */
      prev.src = '/s/' + sp.slug + '?preview=1'; /* loop131: editor preview inflated the opens counter on every open/save */
      bodyEl.appendChild(prev);
      var linkRow = el('div', 'sp-btnrow');
      var open = el('a', 'sp-btn', t('spOpen', 'Open')); open.href = link;
      linkRow.appendChild(open);
      bodyEl.appendChild(linkRow);
      var teamRow = el('label', 'sp-check');
      var teamText = el('span', '', t('spTeamOpen', 'Open to team'));
      var teamSwitch = el('span', 'bw-switch');
      var teamChk = el('input'); teamChk.type = 'checkbox'; teamChk.checked = !!sp.teamOpen;
      teamChk.disabled = !j.isOwner;
      teamChk.setAttribute('aria-label', t('spTeamOpen', 'Open to team'));
      teamChk.setAttribute('data-sp-team135', ''); /* loop135s */
      var teamTrack = el('span', 'tr'); teamTrack.appendChild(el('span', 'kn'));
      teamSwitch.append(teamChk, teamTrack);
      teamRow.append(teamText, teamSwitch);
      teamRow.style.justifyContent = 'space-between';
      teamChk.addEventListener('change', function () {
        /* loopnight77: failure silently flipped the switch back
           with no word (every other switch surface says so). */
        var want = teamChk.checked;
        var doTeam159 = function () { /* loop159: switch flips back on failure — retry re-applies the wanted value */
          if (sp.teamOpen === want) { teamChk.checked = want; return Promise.resolve(); }
          teamChk.disabled = true;
          teamChk.setAttribute('data-sp-team-busy135', ''); /* loop135s: poll defers mid-flight */
          return api('/agent/hosted/spaces/' + encodeURIComponent(sp.id),
            { method: 'POST', body: { teamOpen: want } })
            /* loopnight98: success re-rendered the whole editor and
               wiped unsaved title/description/HTML edits below the
               switch. Settle in place; only the header tag changes. */
            .then(function (jr345) {
              /* loop345: unproven receipt flips back via catch;
                 retry/poll converge if it had landed. */
              var sp345 = bwSpaceReceipt345(jr345, sp.id);
              if (!sp345 || sp345.teamOpen !== want
                  || sp345.householdId !== sp.householdId
                  || sp345.slug !== sp.slug || sp345.kind !== sp.kind
                  || sp345.title !== sp.title
                  || sp345.description !== sp.description
                  || sp345.html !== sp.html)
                throw new Error('bad_space_receipt345');
              sp.teamOpen = want; teamChk.checked = want; teamChk.disabled = !j.isOwner;
              teamChk.removeAttribute('data-sp-team-busy135'); /* loop135s */
              if (edJ135s && edJ135s.space && String(edJ135s.space.id) === String(sp.id)) {
                edJ135s.space.teamOpen = want; sigEd135s = sigEditor135s(edJ135s);
              }
              var tag98 = bodyEl.querySelector('.sp-sec span');
              if (tag98) tag98.textContent = want ? t('spTeamOnly', 'Team only') : t('spPrivate', 'Private');
              toast(t('spSaved', 'Saved'));
            })
            .catch(function (e) { teamChk.checked = !want; teamChk.disabled = !j.isOwner; teamChk.removeAttribute('data-sp-team-busy135'); throw e; }); /* loop135s */
        };
        doTeam159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doTeam159); });
      });
      bodyEl.appendChild(teamRow);
      var teamNote98 = el('p', 'sp-meta', j.isOwner
        ? t('spTeamOpenNote', 'Only you can use it. Turn this on to let team members use it; nobody outside the team can.')
        : t('spOwnerOnly', 'Only the owner can change team access.'));
      bodyEl.appendChild(teamNote98);
      var title = el('input', 'sp-inp'); title.value = sp.title; title.placeholder = t('spTitle', 'Title'); title.setAttribute('aria-label', t('spTitle', 'Title')); title.maxLength = 80; // U5 loopnight98
      var desc = el('input', 'sp-inp'); desc.value = sp.description || ''; desc.placeholder = t('spDesc', 'Description (optional)'); desc.setAttribute('aria-label', t('spDesc', 'Description (optional)')); desc.maxLength = 200; // U5
      var kind = pick(['app', 'page', 'tool', 'game'].map(function (k) {
        return { value: k, label: t('spKind' + k.charAt(0).toUpperCase() + k.slice(1), k) };
      }), sp.kind, t('spEdit', 'Edit'));
      kind.setAttribute('data-sp-kind135', ''); /* loop135s */
      var html = el('textarea', 'sp-inp sp-code'); html.dir = 'ltr'; html.value = sp.html || ''; /* loop82 code */
      html.setAttribute('aria-label', t('spHtml', 'Page code (HTML)')); html.setAttribute('autocapitalize', 'off'); html.spellcheck = false; html.autocomplete = 'off'; /* loopnight61: autocorrect rewrites HTML */
      if (!canEdit131) { title.readOnly = true; desc.readOnly = true; html.readOnly = true; kind.disabled = true; } /* loop131 */
      bodyEl.append(title, desc, kind, el('p', 'sp-meta', t('spHtmlNote', '')), html);
      /* loopnight102: unsaved title/description/HTML edits died with
         the panel (close/reload/rollback prompt aside). Draft per
         space+account, restored only over the same server base;
         cleared on save/delete/rollback. */
      var spEdit102 = window.BwDraft ? [
        BwDraft.bind(title, 'space-edit:' + sp.id + ':title@u' + (window.BW_USER || 'anon'), { base: sp.title }),
        BwDraft.bind(desc, 'space-edit:' + sp.id + ':desc@u' + (window.BW_USER || 'anon'), { base: sp.description || '' }),
        BwDraft.bind(html, 'space-edit:' + sp.id + ':html@u' + (window.BW_USER || 'anon'), { base: sp.html || '' })
      ] : [];
      var spEditClear102 = function () { spEdit102.forEach(function (d) { d.clear(); }); };
      var row = el('div', 'sp-btnrow');
      var saveBtn131 = btn(t('spSave', 'Save'), 'primary', async function () {
        if (!title.value.trim()) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); title.focus(); return; } /* loopnight98 */
        var sent345 = { kind: kind.value, html: html.value }; /* loop345 */
        return api('/agent/hosted/spaces/' + encodeURIComponent(sp.id), { method: 'POST',
          body: { title: title.value.trim(), description: desc.value.trim(), kind: sent345.kind,
            html: sent345.html } })
          .then(function (jr345) {
            /* loop345: html/kind are stored verbatim; title/
               description may be name-cleaned, so identity is
               id+household+slug+kind+html+teamOpen. Unproven
               keeps drafts+edits; re-save is a server no-op
               when it had landed. */
            var sp345 = bwSpaceReceipt345(jr345, sp.id);
            if (!sp345 || sp345.householdId !== sp.householdId
                || sp345.slug !== sp.slug || sp345.kind !== sent345.kind
                || sp345.html !== sent345.html
                || sp345.teamOpen !== sp.teamOpen)
              throw new Error('bad_space_receipt345');
            spEditClear102(); toast(t('spSaved', 'Saved')); renderEditor(sp.id);
          }); /* loopnight102 */
      });
      if (canEdit131) row.appendChild(saveBtn131); /* loop131 */
      row.appendChild(btn(t('p1Close', 'Close'), '', async function () { loadWorkspace(); }));
      var delBtn131 = btn(t('p1MemDelete', 'Delete'), '', async function () {
        if (!await ask(t('p1MemDelete', 'Delete') + '：' + sp.title, true,
          tpl(t('dcSpaceDeleteBody', '“{name}” and its versions will be deleted. This cannot be undone.'), { name: sp.title }),
          t('p1MemDelete', 'Delete'))) return;
        return api('/agent/hosted/spaces/' + encodeURIComponent(sp.id), { method: 'DELETE' })
          .then(function (jr345) { /* loop345: {ok:true,deleted:true} or it did not happen */
            if (!jr345 || typeof jr345 !== 'object' || Array.isArray(jr345)
                || jr345.error || jr345.ok !== true || jr345.deleted !== true)
              throw new Error('bad_space_receipt345');
            spEditClear102(); return loadWorkspace();
          }); /* loopnight102 */
      });
      if (j.isOwner) row.appendChild(delBtn131); /* loop131: delete is owner-only server-side */
      bodyEl.appendChild(row);
      if (canEdit131 && (j.versions || []).length) { /* loop131: rollback needs editor+ */
        bodyEl.appendChild(secTitle(t('spVersions', 'Versions')));
        j.versions.forEach(function (v) {
          var c = el('div', 'sp-card');
          c.appendChild(el('div', 'sp-card-t', v.title));
          c.appendChild(el('div', 'sp-meta', [fmtDateTime(v.createdAt), fmtBytes(v.bytes)].filter(Boolean).join(' · '))); /* loopnight39: Invalid Date + KB-only size */
          var vr = el('div', 'sp-btnrow');
          vr.appendChild(btn(t('spRollback', 'Roll back'), '', async function () {
            if (!await ask(t('spRollback', 'Roll back') + '：' + (v.title || sp.title), true,
              tpl(t('dcRollbackBody', '“{name}” will replace the current version. Unsaved edits in this editor will be lost.'), { name: v.title || sp.title }),
              t('spRollback', 'Roll back'))) return;
            return api('/agent/hosted/spaces/' + encodeURIComponent(sp.id) + '/rollback',
              { method: 'POST', body: { versionId: v.id } })
              .then(function (jr345) { /* loop345: version title+bytes pin the landed rollback */
                var sp345 = bwSpaceReceipt345(jr345, sp.id);
                if (!sp345 || sp345.title !== v.title
                    || sp345.htmlBytes !== v.bytes
                    || sp345.householdId !== sp.householdId
                    || sp345.slug !== sp.slug || sp345.kind !== sp.kind
                    || sp345.description !== sp.description
                    || sp345.teamOpen !== sp.teamOpen)
                  throw new Error('bad_space_receipt345');
                spEditClear102(); renderEditor(sp.id);
              }) /* loopnight102 */
              .catch(function () { toast(t('p1LoadFail', 'Could not load. Please retry.'), { err: true }); });
          }));
          c.appendChild(vr);
          bodyEl.appendChild(c);
        });
      }
      /* loop135s: painted baseline = server values (a restored
         draft differs and defers the poll); signature adopted. */
      edJ135s = j; sigEd135s = sigEditor135s(j); edKind135s = sp.kind;
      title._base134s = 'v:' + sp.title;
      desc._base134s = 'v:' + (sp.description || '');
      html._base134s = 'v:' + (sp.html || '');
      paint134s();
      if (keepY135) bodyEl.scrollTop = keepY135;
    }).catch(function () {
      if (!bodyEl || gen !== editorGen) return;
      sigEd135s = null; /* loop135s: error face self-heals on next good poll */
      bodyEl.setAttribute('aria-busy', 'false');
      bodyEl.replaceChildren(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), function () {
        focusTitleOnLoad = true; renderEditor(spaceId); focusStateCard();
      }));
      // B07: editor failure keeps a way back, not just the drawer close.
      var backRow = el('div', 'sp-btnrow');
      backRow.appendChild(btn(t('spBack', 'Back'), '', async function () { loadWorkspace(); }));
      bodyEl.appendChild(backRow);
      if (focusTitleOnLoad) focusStateCard();
    });
  }

  function boot() {
    restructureTop();
    mountEntries();
    refreshSpBadge13(); /* loopcont13 */
    if (/#space\b/.test(window.location.hash || '')) {
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {} /* loopnight101: consume hash */
      openSpace();
    }
    // Invite badge: a pending invitation opens My Space on tap of the
    // composer grid button; check once quietly for a toast hint.
    /* loopcont4 perf: invite badge is not first-screen critical —
       defer off the boot path (idle, visible only) so chat boot
       does not compete with status/bots/session requests. */
    var checkInvites = function () {
      if (document.hidden) return;
      api('/agent/hosted/invites').then(function (j) {
        var n346 = bwBootInvites346(j); /* loop346: proven count only */
        if (n346) toast(t('spIncoming', 'Invitations for you') + ' · ' + n346);
      }).catch(function () { /* quiet */ });
    };
    if (window.requestIdleCallback) requestIdleCallback(checkInvites, { timeout: 4000 });
    else setTimeout(checkInvites, 2500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.BwSpaces = { open: openSpace, close: closeSpace };
})();
