/* Jarvis P0 panels (2026-12-14, adapt not copy): settings overview
   with per-item status, tool status with back-link, permission status.
   U10 P1 (2026-12-16): this overview IS the one settings surface —
   top gear, drawer 设置, "+" panel 设置 and /settings all land here;
   the account center keeps its own separate entry (drawer account
   row + the account row inside). Every row delegates to the
   existing surface or reports a real queried state — no fake status. */
(function () {
  'use strict';
  var S = window.BW_CHAT || {};
  function t(k, fb) { return S[k] || fb || k; }
  function tpl(str, vars) { return String(str || '').replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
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
  /* loop105: this panel's model search was the only search in
     the product with no fold -- fullwidth/accented/multi-token
     queries matched nothing while the chat model picker folds
     (loopnight11/37). Twin of agent-chat foldSearch/searchHit. */
  function foldSearch105(s) {
    return String(s || '').toLowerCase()
      .normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g, '')
      .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
      .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th')
      .replace(/ı/g, 'i').replace(/ŋ/g, 'n').replace(/ħ/g, 'h').replace(/ŧ/g, 't')
      .replace(/ƒ/g, 'f').replace(/ə/g, 'e');
  }
  function searchHit105(hay, q) {
    if (!q) return true;
    var h = foldSearch105(hay), toks = q.split(/\s+/);
    for (var i = 0; i < toks.length; i++) if (toks[i] && h.indexOf(toks[i]) < 0) return false;
    return true;
  }
  /* loopnight54: explicit smooth scrolls ignored reduced-motion. */
  function scrollBehavior() {
    try { return (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'; }
    catch (e) { return 'smooth'; }
  }
  var fbToast149 = null, fbToastT149 = 0, fbDismiss106_149 = null, fbDeadline106_149 = 0, fbPageshow106_149 = 0; /* loop106 */
  function toast(m, opts) { /* loop106: ui.js-absent miniature of the ui.js toast contract — was bottom-anchored, auto-vanished err/action in 5.2-8s with no close, ignored timeout/sub/alt/onDismiss (76 family) and silently swallowed a replaced bar's onDismiss. Now: top like the real stack, plain 5s / receipt 1.1s, err/action stay until close/action unless opts.timeout, x always, wall deadline reconciled on bfcache restore. */
    if (!m) return;
    opts = opts || {};
    if (window.BwUi && BwUi.toast) { BwUi.toast(m, opts); return; }
    if (fbDismiss106_149) fbDismiss106_149();
    if (!fbToast149 || !document.contains(fbToast149)) {
      fbToast149 = document.createElement('div');
      (document.body || document.documentElement).appendChild(fbToast149);
    }
    var bar106 = fbToast149;
    bar106.setAttribute('role', opts.err ? 'alert' : 'status');
    bar106.setAttribute('aria-live', opts.err ? 'assertive' : 'polite');
    bar106.style.cssText = 'position:fixed;left:16px;right:16px;top:calc(var(--bw-top-reserve,118px) + 8px);z-index:300;padding:10px 14px;border-radius:14px;background:var(--card,#fff);color:var(--ink,#111);border:1px solid ' + (opts.err ? 'var(--bad,#b3261e)' : 'var(--line,#ddd)') + ';border-inline-start:' + (opts.err ? '4px' : '1px') + ' solid ' + (opts.err ? 'var(--bad,#b3261e)' : 'var(--line,#ddd)') + ';text-align:center;pointer-events:auto;max-width:560px;margin:0 auto;font-size:14px';
    bar106.textContent = '';
    var tx106 = document.createElement('span'); tx106.textContent = (opts.receipt ? '✓ ' : '') + m; bar106.appendChild(tx106);
    if (opts.sub) { var sub106 = document.createElement('small'); sub106.style.cssText = 'display:block;font-size:12.5px;opacity:.78;margin-top:2px'; sub106.textContent = opts.sub; bar106.appendChild(sub106); }
    var onDismiss106 = opts.onDismiss || null;
    function dismiss106() {
      if (fbDismiss106_149 !== dismiss106) return;
      fbDismiss106_149 = null; fbDeadline106_149 = 0;
      clearTimeout(fbToastT149); bar106.remove(); if (fbToast149 === bar106) fbToast149 = null;
      if (onDismiss106) { try { onDismiss106(); } catch (e) {} }
    }
    fbDismiss106_149 = dismiss106;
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
    function arm106(ms) { clearTimeout(fbToastT149); fbDeadline106_149 = ms ? Date.now() + ms : 0; if (ms) fbToastT149 = setTimeout(dismiss106, ms); }
    arm106(ms106);
    if (ms106 && !opts.timeout) {
      var left106 = 0;
      var pause106 = function () { if (fbDeadline106_149) { left106 = Math.max(0, fbDeadline106_149 - Date.now()); clearTimeout(fbToastT149); fbDeadline106_149 = 0; } };
      var resume106 = function () { if (left106) { arm106(left106); left106 = 0; } };
      bar106.addEventListener('mouseenter', pause106);
      bar106.addEventListener('mouseleave', resume106);
      bar106.addEventListener('focusin', pause106);
      bar106.addEventListener('focusout', function (ev) { if (!bar106.contains(ev.relatedTarget)) resume106(); });
    }
    if (!fbPageshow106_149) {
      fbPageshow106_149 = 1;
      window.addEventListener('pageshow', function (ev) {
        if (!ev.persisted || !fbDeadline106_149) return;
        var left106 = fbDeadline106_149 - Date.now();
        if (left106 <= 0) { if (fbDismiss106_149) fbDismiss106_149(); }
        else { clearTimeout(fbToastT149); fbToastT149 = setTimeout(function () { if (fbDismiss106_149) fbDismiss106_149(); }, left106); }
      });
    }
  }

  /* loop159: failure toast with the working retry — replays only
     the unfinished part with captured input; a failed retry
     re-offers itself instead of going bare. */
  function errRetry159(msg, retryFn) {
    toast(msg, { err: true, actionLabel: t('aoRetry', 'Retry'), onAction: function () {
      Promise.resolve().then(retryFn).catch(function () { errRetry159(msg, retryFn); });
    } });
  }
  var root = null, titleEl = null, bodyEl = null, lastFocus = null, releaseInert = null, lastPanel = null; /* loop-continue B */

  function build() {
    root = document.createElement('div');
    root.className = 'p0-ov'; root.hidden = true;
    root.innerHTML = '<div class="p0-scrim" data-p0-close></div>' +
      '<section class="p0-sheet" role="dialog" aria-modal="true" aria-labelledby="p0Title">' +
      '<header class="p0-hd"><h2 class="p0-title" id="p0Title"></h2>' +
      '<button type="button" class="p0-x" data-p0-close aria-label="' + esc(t('closeB', 'Close')) + '">' +
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></header>' +
      '<div class="p0-body"></div></section>';
    document.body.appendChild(root);
    titleEl = root.querySelector('.p0-title');
    bodyEl = root.querySelector('.p0-body');
    root.querySelectorAll('[data-p0-close]').forEach(function (n) {
      n.addEventListener('click', function () {
        if (n.classList.contains('p0-scrim')) {
          var ae = document.activeElement;
          if (ae && root.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) { ae.blur(); return; }
        }
        close();
      });
    });
    document.addEventListener('keydown', function (e) {
      if (root.hidden || e.isComposing) return;
      /* loopnight67: stacked confirm/palette/voice/browser owns
         Escape+Tab; this document trap yanked focus underneath. */
      if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing),.vc-ov:not([hidden]),.fs-sheet-ov,.ag-browser-ov:not([hidden]),.bw-imgview,.bw-filereader-ov,.bw-html-sheet,.bw-sess-ov,.bw-share-ov,#bwExp42Ov')) return; /* loop137s */
      if (e.key === 'Escape') { close(); return; }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(
        root.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'),
        function (n) { return !n.disabled && n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && (!n.closest || !n.closest('[inert],[aria-hidden="true"]')); } /* loop101: offsetParent dropped fixed stops, kept invisible/inert ones */);
      if (!f.length) { e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (e.shiftKey && (cur === first || !root.contains(cur))) { e.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!e.shiftKey && (cur === last || !root.contains(cur))) { e.preventDefault(); first.focus({ preventScroll: true }); }
    });
  }
  /* loop134s: the read-mostly panels froze while open -- settings
     overview switch/count rows, tool-status pending count and
     chat tool cards, permission-status ext-app/pending/device/
     tool words, connect availability, retention counts and share
     links all fetched once on open, so a change made elsewhere
     (another device, a task, an approval resolving, a link
     expiring/revoked) never landed and revoke/clean buttons
     stayed live on stale rows. Same contract as loop133: 30s
     visible-only while a named panel is open (closed/unnamed =
     zero requests), the panel's own legs re-read directly,
     repaint only on signature change with scroll kept, failed
     leg = unknown. The baseline signature is taken at open from
     the same SWR legs the paint uses (shared flight/cache, so it
     describes what was painted, not newer truth); the poll reads
     direct truth. Defers while focus is in the panel, a
     confirm/pick sheet is open, the language list is expanded, a
     leg is still loading (aria-busy), or any field differs from
     its painted baseline. Before repainting, the panel's SWR
     entries are dropped so the repaint cannot paint the older
     cached copy. Image/generation form panels stay unpolled
     (drafts; registered). */
  var panelName134s = '', panelSeq134s = 0, sig134s = {}, poll134sBusy = false;
  var shareShown134s = 0; /* loop134s: expanded share list survives a poll repaint */
  /* loop134s-sig-begin */
  function sigConns134s(j) {
    return ((j && j.connections) || []).map(function (c) { c = c || {};
      return [c.id || '', c.name || '', c.enabled !== false ? 1 : 0,
        c.hostedUsable === false ? 0 : 1, c.lastStatus || '', c.toolCount || 0]; });
  }
  function sigTools134s(j) {
    return ((j && j.tools) || []).map(function (x) { x = x || {};
      return [x.name || '', x.enabled ? 1 : 0, x.locked ? 1 : 0, x.availability || '']; });
  }
  function sigCards134s() {
    var out = [];
    document.querySelectorAll('#agLog .appr-card, #agLog .browser-card, #agLog .step.tool-chip, #agLog .step.tool-note')
      .forEach(function (c) {
        var text = (c.textContent || '').trim().replace(/\s+/g, ' ');
        if (!text) return;
        out.push([bwCut(text, 64),
          c.classList.contains('appr-card') && c.querySelector('button:not([disabled])') ? 1 : 0]);
      });
    return out.slice(-30);
  }
  /* loop135s: image/generation/app-settings froze while open.
     Image: platform availability (tool-catalog) + the device
     image config identity + reusable chat connection identity
     were read once; the provider model list itself is NOT polled
     (a billed/keyed pull every 30s would be its own silly logic;
     it refetches on repaint only under the existing >10min rule).
     Generation: every painted number is a local snapshot
     (provider/model/included/context estimate) -- zero network,
     signature from BwChatCtl.snapshot(). App settings (the
     feature group inside settings): device switches/send-scroll/
     image config join the settings signature, zero extra GETs.
     Key material never enters a signature (presence only). */
  /* loop135s-sig-begin */
  function sigLocal135s() {
    var ls = function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } };
    var c = {};
    try { c = imgCfg() || {}; } catch (e) { c = {}; }
    return [ls('bw-feat-suggest') !== '0' ? 1 : 0,
      ls('bw-feat-seasonfx') !== '0' ? 1 : 0,
      ls('bw-vendor-icons') !== '0' ? 1 : 0,
      ls('bw-send-scroll') === 'pin' ? 'pin' : 'follow',
      ls('bw-feat-image') !== '0' ? 1 : 0,
      c.model || '', c.accountRef ? 1 : 0, c.localRef || '',
      (c.endpoint && c.key) ? 1 : 0, c.endpoint || '',
      c.status || '', c.size || '', c.viaProxy ? 1 : 0];
  }
  function sigReuse135s() {
    try {
      var r = window.BwChatCtl && window.BwChatCtl.reuseChatForImage50
        ? window.BwChatCtl.reuseChatForImage50() : null;
      if (!r) return null;
      return [r.accountRef ? 1 : 0, r.localRef || '', r.model || '',
        (r.allModels || []).map(function (m) { return m && m.id || ''; })];
    } catch (e) { return null; }
  }
  function sigGen135s() {
    var s = {};
    try { s = window.BwChatCtl ? window.BwChatCtl.snapshot() : {}; } catch (e) { s = {}; }
    return JSON.stringify([s.provider || '', s.model || '',
      s.included || 0, s.msgCount || 0,
      s.temp == null ? '' : s.temp, s.topP == null ? '' : s.topP,
      s.maxTok == null ? '' : s.maxTok, s.ctxLen == null ? '' : s.ctxLen,
      s.cmpOn !== false ? 1 : 0, s.cmpPct || 0,
      s.cmpCtx || 0, s.cmpEst || 0, s.cmpCount || 0]);
  }
  /* loop135s-sig-end */
  function legs134s(name, direct) {
    var bot = window.BW_ACTIVE_BOT || '';
    var cards134s = name === 'toolstatus' ? sigCards134s() : null;
    var theme134s = document.documentElement.getAttribute('data-theme-pref') || '';
    var lang134s = document.documentElement.lang || '';
    var get = function (path) {
      return direct ? fetchJsonOrNull(path)
        : swrGet(path, null, false).then(function (j) { return j || null; });
    };
    if (name === 'settings') return {
      paths: ['/agent/hosted/mcp-connections', toolPrefsPath()],
      run: Promise.all([get('/agent/hosted/mcp-connections'), get(toolPrefsPath()),
        fetchJsonOrNull('/agent/hosted/memory/learning?bot=' + encodeURIComponent(bot))])
        .then(function (r) {
          if (!r[0] || !r[1] || !r[2]) return null;
          return JSON.stringify([bot, sigConns134s(r[0]), r[1].counts || null,
            r[2].learning !== false ? 1 : 0,
            theme134s, lang134s, sigLocal135s()]); /* loop135s app-settings */
        }) };
    if (name === 'toolstatus') return {
      paths: ['/agent/hosted/mcp-connections', '/agent/hosted/pending-approvals'],
      run: Promise.all([get('/agent/hosted/mcp-connections'),
        get('/agent/hosted/pending-approvals')]).then(function (r) {
          if (!r[0] || !r[1]) return null;
          return JSON.stringify([sigConns134s(r[0]), pendingCount(r[1]), cards134s]);
        }) };
    if (name === 'permstatus') return {
      paths: ['/agent/hosted/ext-apps', '/agent/hosted/pending-approvals',
        '/agent/hosted/devices', toolPrefsPath()],
      run: Promise.all([get('/agent/hosted/ext-apps'),
        get('/agent/hosted/pending-approvals'), get('/agent/hosted/devices'),
        get(toolPrefsPath())]).then(function (r) {
          if (!r[0] || !r[1] || !r[2] || !r[3]) return null;
          return JSON.stringify([bot,
            ((r[0].actions) || []).map(function (a) { a = a || {};
              return [a.id || '', a.status || '', a.kind || '', a.target || '']; }),
            ((r[0].audit) || []).filter(function (x) {
              return String(x && x.action).indexOf('state_') !== 0;
            }).map(function (x) { return [x.appId || '', x.action || '', x.createdAt || 0]; }),
            pendingCount(r[1]),
            ((r[2].devices) || []).map(function (d) { d = d || {};
              return [d.id || '', d.name || '', d.kind || '', d.lastSeen || 0]; }),
            sigTools134s(r[3])]);
        }) };
    if (name.indexOf('connect:') === 0) return {
      paths: [toolPrefsPath()],
      run: get(toolPrefsPath()).then(function (j) {
        return j ? JSON.stringify([bot, name, sigTools134s(j)]) : null;
      }) };
    if (name === 'retention') return {
      paths: [],
      run: fetchJsonOrNull('/agent/four/retention').then(function (j) {
        if (!j || !j.cats) return null;
        return JSON.stringify(Object.keys(j.cats).sort().map(function (k) {
          var i = j.cats[k] || {};
          return [k, i.count || 0, i.bytes || 0, i.days == null ? '' : i.days,
            i.dueCount || 0, i.dueBytes || 0, i.dueTruncated ? 1 : 0,
            i.cutoff || 0, (i.preview || []).map(function (x) { return (x && x.title) || ''; })];
        }));
      }) };
    if (name === 'shares') return {
      paths: ['/agent/share'],
      run: get('/agent/share').then(function (j) {
        if (!j) return null;
        var list = j.shares || j.items || j.list || [];
        return JSON.stringify([j.total == null ? list.length : j.total,
          list.map(function (sh) { sh = sh || {};
            return [sh.id || sh.shareId || '', sh.title || '',
              sh.revoked ? 1 : 0, sh.expired ? 1 : 0, sh.expiresAt || 0,
              (sh.path || sh.token) ? 1 : 0]; })]);
      }) };
    if (name === 'image') return { /* loop135s */
      paths: ['/agent/hosted/tool-catalog'],
      run: get('/agent/hosted/tool-catalog').then(function (j) {
        if (!j || !Array.isArray(j.tools)) return null;
        var tool = j.tools.filter(function (x) { return x && x.name === 'generate_image'; })[0];
        return JSON.stringify([tool ? (tool.availability || '') : null,
          sigLocal135s(), sigReuse135s()]);
      }) };
    if (name === 'gen') return { /* loop135s: local snapshot, zero network */
      paths: [],
      run: Promise.resolve(sigGen135s()) };
    return null;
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
  function blocked134s(name135) {
    if (!bodyEl) return true;
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return true; /* loop135s */
    if (bodyEl.querySelector('[aria-busy="true"]')) return true;
    var langs = bodyEl.querySelector('.p0-langs39');
    if (langs && !langs.hidden) return true;
    var ae = document.activeElement;
    if (ae && bodyEl.contains(ae)
      && /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae.tagName || '')) return true;
    if (name135 === 'image') { /* loop135s: never repaint over a result/remedy/draft state */
      if (bodyEl.querySelector('img,[data-img-loadfail]')) return true;
      var errBtn135 = bodyEl.querySelector('[data-img-err-act]');
      if (errBtn135 && !errBtn135.hidden) return true;
      var sep135 = bodyEl.querySelector('[data-img-separate77]');
      if (sep135 && sep135.getAttribute('aria-expanded') === 'false'
        && !(sep135.closest && sep135.closest('[hidden]'))) return true;
      var sizeOn135 = bodyEl.querySelector('[data-img-size] .is-on');
      var cfgSize135 = '';
      try { cfgSize135 = (imgCfg() || {}).size || ''; } catch (e) { cfgSize135 = ''; }
      if (sizeOn135 && (sizeOn135.getAttribute('data-size71') || '') !== cfgSize135) return true;
    }
    if (name135 === 'gen') return false; /* loop135s: every gen control saves immediately; focus guard above covers typing */
    return fields134s().some(function (x) {
      /* loop135s: settings switches save immediately -- divergence
         is truth, not draft (it blocked the poll forever after
         one toggle). Text fields still defer. */
      if (name135 === 'settings' && (x.type === 'checkbox' || x.type === 'radio')) return false;
      if (x._base134s === undefined) {
        /* Async-painted switches arrive after the repaint baseline;
           their painted state is the baseline. A late text field
           stays dirty until a repaint baselines it. */
        if (x.type === 'checkbox' || x.type === 'radio' || x.type === 'file') {
          x._base134s = fieldVal134s(x); return false;
        }
        return true;
      }
      return x._base134s !== fieldVal134s(x);
    });
  }
  function baseline134s(name, seq) {
    var legs = legs134s(name, false);
    if (!legs) return;
    legs.run.then(function (sig) {
      if (sig != null && seq === panelSeq134s && root && !root.hidden) sig134s[name] = sig;
    }).catch(function () {});
  }
  function poll134sTick() {
    if (document.hidden || poll134sBusy || !root || root.hidden || !bodyEl || !lastPanel) return;
    var name = lastPanel.name134s || '';
    if (!name || blocked134s(name)) return;
    var legs = legs134s(name, true);
    if (!legs) return;
    var seq = panelSeq134s;
    poll134sBusy = true;
    legs.run.then(function (sig) {
      if (sig == null || seq !== panelSeq134s || !root || root.hidden) return;
      if (document.hidden || blocked134s(name)) return; /* loop135s */
      if (sig === sig134s[name]) return;
      legs.paths.forEach(function (p) { swrDrop(p); });
      sig134s[name] = sig;
      var keepY = bodyEl.scrollTop;
      var sheet = root.querySelector('.p0-sheet');
      var keepSheetY = sheet ? sheet.scrollTop : 0;
      bodyEl.innerHTML = '';
      lastPanel.render(bodyEl);
      bodyEl.scrollTop = keepY;
      if (sheet) sheet.scrollTop = keepSheetY;
      paint134s();
      baseline134s(name, seq);
    }).catch(function () { /* keep rows; next tick retries */ })
      .then(function () { poll134sBusy = false; });
  }
  setInterval(poll134sTick, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) poll134sTick();
  });
  window.addEventListener('online', poll134sTick);
  function open(title, render) {
    if (!root) build();
    lastPanel = { title: title, render: render, name134s: panelName134s }; /* loop-continue B + loop134s */
    panelName134s = '';
    var seq134s = ++panelSeq134s;
    lastFocus = document.activeElement;
    titleEl.textContent = title;
    bodyEl.innerHTML = '';
    render(bodyEl);
    /* loop134s: baseline after the paint legs started, so it joins
       their SWR flights instead of creating persist=false ones. */
    if (lastPanel.name134s) baseline134s(lastPanel.name134s, seq134s);
    paint134s();
    /* U10 P1: always open at the top — title, close and the 功能
       group first, never a leftover scroll offset. */
    root.hidden = false;
    /* Reset AFTER unhide: assigning scrollTop while hidden is
       dropped by Chrome/WebView, so a reopened sheet kept the
       previous offset (Buddy device FAIL 2026-12-16). */
    bodyEl.scrollTop = 0;
    var sheet = root.querySelector('.p0-sheet'); if (sheet) sheet.scrollTop = 0;
    requestAnimationFrame(function () {
      bodyEl.scrollTop = 0;
      if (sheet) sheet.scrollTop = 0;
      root.classList.add('is-open');
    });
    var x = root.querySelector('.p0-x'); if (x) x.focus({ preventScroll: true });
    if (window.BwUi && window.BwUi.inertBackground && !releaseInert)
      releaseInert = window.BwUi.inertBackground(root);
  }
  function close() {
    if (!root) return;
    if (releaseInert) { releaseInert(); releaseInert = null; }
    if (bodyEl) bodyEl.scrollTop = 0;
    root.classList.remove('is-open'); root.hidden = true;
    if (lastFocus && lastFocus.focus) lastFocus.focus({ preventScroll: true });
  }
  function group(body, label) {
    var h = document.createElement('p'); h.className = 'p0-group'; h.textContent = label; body.appendChild(h);
    var card = document.createElement('div'); card.className = 'p0-card'; body.appendChild(card);
    return card;
  }
  function row(card, label, status, onClick) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'p0-row';
    b.innerHTML = '<span class="p0-row-lb">' + esc(label) + '</span>' +
      (status ? '<span class="p0-row-st">' + esc(status) + '</span>' : '') +
      (onClick ? '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>' : '');
    if (onClick) b.addEventListener('click', onClick); else b.disabled = true;
    card.appendChild(b);
    return b;
  }
  function note(body, text) {
    var p = document.createElement('p'); p.className = 'p0-note'; p.textContent = text; body.appendChild(p);
    return p;
  }
  /* loop110: retention/share cold loads painted one bare disabled
     Loading row (loop109 registered; aria-busy was set but no
     skeleton, no role, no slow exit — a hung read sat on that row
     until the 30s deadline, and retention never cleared busy).
     Same shape as the loop109 faces: status line + skeleton3 +
     15s slow line with one retry. Retry reopens the panel (the
     existing failure-row semantics); the old host/card is detached
     by the reopen, so a stale answer paints nothing. Zero new
     copy: stateLoading/stateTimeout/stateRetry. */
  function skel110(card, retryFn) {
    var wrap = document.createElement('div');
    wrap.setAttribute('data-skel110', '1');
    wrap.setAttribute('role', 'status'); wrap.setAttribute('aria-busy', 'true');
    var lb = document.createElement('p'); lb.className = 'p0-note';
    lb.textContent = t('stateLoading', 'Loading\u2026'); wrap.appendChild(lb);
    for (var i110 = 0; i110 < 3; i110++) {
      var skr110 = document.createElement('div');
      skr110.className = 'skl'; skr110.setAttribute('aria-hidden', 'true');
      skr110.style.cssText = 'height:48px;margin:8px 12px';
      wrap.appendChild(skr110);
    }
    var slow110 = document.createElement('div'); slow110.hidden = true;
    slow110.setAttribute('data-slow110', '1');
    var st110 = document.createElement('p'); st110.className = 'p0-note';
    st110.textContent = t('stateTimeout', 'This is taking a while \u2014 you can retry');
    slow110.appendChild(st110);
    var rb110 = document.createElement('button'); rb110.type = 'button'; rb110.className = 'btn sm';
    rb110.style.cssText = 'min-height:48px;margin:0 12px 12px';
    rb110.textContent = t('stateRetry', 'Retry');
    rb110.addEventListener('click', function () { if (!rb110.disabled) { rb110.disabled = true; retryFn(); } });
    slow110.appendChild(rb110); wrap.appendChild(slow110);
    card.appendChild(wrap);
    setTimeout(function () { if (wrap.isConnected) slow110.hidden = false; }, 15000);
    return wrap;
  }
  /* Entry-IA P1: rows navigate by registry id, never by copying a
     DOM id from another surface. delegate() remains only for the
     two local panel openers bound in this file. */
  /* loop-continue B: close-then-hope — nav() closed the sheet and
     ignored navigate()'s false (missing/disabled target), delegate()
     closed and clicked nothing. The user landed on the chat with no
     destination and no word. Unavailable now stays put with a
     reason; a failed navigate reopens the panel it came from. */
  function goClose(avail, fn) {
    if (!avail) { toast(t('v2Unavailable', 'Not available yet'), { err: true }); return; }
    close();
    try { fn(); } catch (e) { toast(t('p1LoadFail', 'Could not load. Please retry.'), { err: true }); }
  }
  function nav(id) {
    return function () {
      if (!window.BwNav || !BwNav.navigate) { toast(t('v2Unavailable', 'Not available yet'), { err: true }); return; }
      var from = lastPanel;
      close();
      var ok = false;
      try { ok = BwNav.navigate(id); } catch (e) { ok = false; }
      if (!ok) {
        toast(t('v2Unavailable', 'Not available yet'), { err: true });
        if (from) { panelName134s = from.name134s || ''; open(from.title, from.render); } /* loop134s */
      }
    };
  }
  function delegate(id) {
    return function () {
      var el = document.getElementById(id);
      if (!el || el.disabled) { toast(t('v2Unavailable', 'Not available yet'), { err: true }); return; }
      close();
      el.click();
    };
  }
  /* loopfix1: pending-approvals backend shape is
     {hanging, waiting, counts:{total}} (src/hosted.js projection).
     The old res.items||res.pending reads always yielded 0 — a fake
     zero, worse than a failure. counts.total wins; hanging+waiting
     is the same number recomputed; legacy items/pending last. */
  function pendingCount(res) {
    if (!res || typeof res !== 'object') return 0;
    if (res.counts && Number.isFinite(Number(res.counts.total))) return Number(res.counts.total);
    if (Array.isArray(res.hanging) || Array.isArray(res.waiting))
      return (res.hanging || []).length + (res.waiting || []).length;
    return ((res.items || res.pending) || []).length;
  }
  /* loadfix1: last-good overview values paint on first frame so
     the settings sheet opens at its final layout instead of
     backfilling three routes with visible jumps. Only display
     facts are stored (switch states, names, counts) — never
     endpoints or keys. Fresh reads overwrite in place. */
  function ovKey(k) { return 'bw-ov-v1:' + (window.BW_USER || 'anon') + ':' + k; }
  function ovGet(k) {
    try {
      var j = JSON.parse(localStorage.getItem(ovKey(k)) || 'null');
      if (j && j.data != null && typeof j.at === 'number' && j.at <= Date.now() + 60000 && Date.now() - j.at < 7 * 864e5) return j.data; /* loopnight49 future-at */
    } catch (e) {}
    return null;
  }
  function ovSet(k, data) {
    try { localStorage.setItem(ovKey(k), JSON.stringify({ at: Date.now(), data: data })); } catch (e) {}
  }
  function memLearnKey(bot) { return 'memlearn:' + (bot || ''); }
  /* track1: settings legs ride the shared SWR cache (agent-chat
     bridge) instead of private cold fetches per open; whitelisted
     routes persist, the rest are memory-only. onFresh repaints in
     place; failure keeps the seeded/last-good paint. */
  function swrGet(path, onFresh, persist, onFail) {
    var b = window.BwV2Bridge;
    if (b && b.swrJson) {
      return b.swrJson(path, { ttl: 60000, persist: persist, onFresh: onFresh, onFail: onFail })
        .catch(function () { return null; });
    }
    return fetchJsonOrNull(path);
  }
  function swrDrop(path) {
    var b = window.BwV2Bridge;
    if (b && b.swrDrop) b.swrDrop(path);
  }
  function fetchJsonOrNull(path) {
    /* loopnight8 weak-net timeout (see four-surfaces api). */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 30000) : null;
    return fetch(path, { credentials: 'same-origin', signal: ctl ? ctl.signal : undefined }).then(function (r) {
      /* loop174: deadline spans the body (was cleared at headers) */
      if (!r.ok) { clearTimeout(timer); return null; }
      return r.json().catch(function () { return null; }).then(function (j) { clearTimeout(timer); return j; });
    }).catch(function () { clearTimeout(timer); return null; });
  }
  function mcpWord(c) {
    if (!c || !c.enabled) return t('tcConnDisabled', 'Disabled');
    if (c.hostedUsable === false) return t('tcConnHttp', 'Not dispatched (https only)');
    if (c.lastStatus === 'failed') return t('tcConnFailed', 'Connection failed');
    if (c.lastStatus !== 'connected') return t('tcConnUntested', 'Not tested yet');
    if (!(Number(c.toolCount) > 0)) return t('tcConnNoTools', 'Connected · no tools');
    return t('tcConnOn', 'Connected · usable by this assistant');
  }
  function permState(name, onChange) {
    /* Life 2.0.23+ bridge answers from Android itself; older Life
       and plain web fall back to the Permissions API, which
       Android WebView often cannot answer (hence 这里查不到). */
    try {
      if (window.MLFProxy && typeof window.MLFProxy.getPermissionState === 'function') {
        var native = window.MLFProxy.getPermissionState(name);
        if (native === 'granted' || native === 'denied' || native === 'prompt') return Promise.resolve(native);
      }
    } catch (e) { /* fall through to web query */ }
    if (!navigator.permissions || !navigator.permissions.query) return Promise.resolve('unknown');
    return navigator.permissions.query({ name: name }).then(function (r) {
      /* loopnight81: a permission flipped in system settings while
         this panel sat open left the row stale until reopen. */
      if (onChange && r && 'onchange' in r) {
        try { r.onchange = function () { onChange(r.state); }; } catch (e) {}
      }
      return r.state;
    }).catch(function () { return 'unknown'; });
  }
  function permLabel(state) {
    return state === 'granted' ? t('p0PermGranted', 'Allowed')
      : state === 'denied' ? t('p0PermDenied', 'Blocked')
      : state === 'prompt' ? t('p0PermPrompt', 'Not asked yet')
      : t('p0PermUnknown', 'Unknown here');
  }
  /* Every permission row is an action, never a dead label
     (Liam 2026-12-16: 查不到，那能不能开？). Unknown/prompt asks
     through the real web API, which shows Life's explanation
     sheet + the Android dialog; denied/granted opens the system
     app-settings page where the toggle actually lives. */
  function openAppSettings() {
    try {
      if (window.MLFProxy && typeof window.MLFProxy.openAppSettings === 'function') {
        window.MLFProxy.openAppSettings();
        return true;
      }
    } catch (e) { /* fall through to intent link */ }
    if (/Android/i.test(navigator.userAgent || '')) {
      /* Current Life (no bridge method yet) routes intent://
         through LinkRouter.startActivity; package is hardcoded
         to Life itself, never user input. Android patch for the
         native bridge is Life 2.0.23, NOT in this web batch. */
      location.href = 'intent:#Intent;action=android.settings.APPLICATION_DETAILS_SETTINGS;data=package:me.botswork.app;end';
      return true;
    }
    toast(t('p0PermBrowserSettings', 'Open your browser site settings to change this permission.'));
    return false;
  }
  function permActionLabel(state) {
    var hasSettingsRoute = !!((window.MLFProxy && window.MLFProxy.openAppSettings)
      || /Android/i.test(navigator.userAgent || ''));
    return (state === 'granted' || state === 'denied')
      ? permLabel(state) + (hasSettingsRoute ? ' · ' + t('p0PermOpenSettings', 'Open settings') : '')
      : t('p0PermTapEnable', 'Tap to enable');
  }
  function requestPerm(name) {
    if (name === 'microphone' || name === 'camera') {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(new Error('unsupported'));
      var constraints = name === 'microphone' ? { audio: true } : { video: true };
      return navigator.mediaDevices.getUserMedia(constraints).then(function (stream) {
        stream.getTracks().forEach(function (track) { track.stop(); });
        return 'granted';
      }).catch(function (err) {
        /* loopnight81: no camera / busy device is not "Blocked" and
           system settings cannot fix it — only a real refusal is. */
        var n = err && err.name;
        if (n === 'NotAllowedError' || n === 'SecurityError') return 'denied';
        var e2 = new Error('perm_unknown'); e2.permUnknown = true; throw e2;
      });
    }
    if (name === 'notifications') {
      if (!window.Notification || typeof Notification.requestPermission !== 'function') return Promise.reject(new Error('unsupported'));
      if (Notification.permission === 'granted') return Promise.resolve('granted');
      if (Notification.permission === 'denied') return Promise.resolve('denied');
      /* loopnight81: callback-only requestPermission (old Safari)
         returned undefined and .then threw into the denied path. */
      return new Promise(function (resolve) {
        var done = false;
        var finish = function (r) {
          if (done) return; done = true;
          r = r || Notification.permission;
          resolve(r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : 'prompt');
        };
        try {
          var p = Notification.requestPermission(finish);
          if (p && p.then) p.then(finish, function () { finish('denied'); });
        } catch (e) { finish('denied'); }
      });
    }
    if (name === 'geolocation') {
      if (!navigator.geolocation || !navigator.geolocation.getCurrentPosition) return Promise.reject(new Error('unsupported'));
      return new Promise(function (resolve, reject) {
        navigator.geolocation.getCurrentPosition(
          function () { resolve('granted'); },
          function (err) {
            /* loopnight81: only code 1 is a refusal; unavailable /
               timeout painted "Blocked" and opened settings. */
            if (err && err.code === 1) { resolve('denied'); return; }
            var e2 = new Error('perm_unknown'); e2.permUnknown = true; reject(e2);
          },
          { timeout: 15000, maximumAge: 60000 });
      });
    }
    return Promise.reject(new Error('unsupported'));
  }
  function wirePermRow(permRow, name) {
    var statusEl = permRow.querySelector('.p0-row-st');
    /* track1: seed from last known state so the row opens at its
       final width/height instead of '…' then a long label. */
    var seedPerm = ovGet('perm:' + name);
    var state = (seedPerm === 'granted' || seedPerm === 'denied' || seedPerm === 'prompt') ? seedPerm : 'unknown';
    if (statusEl && seedPerm) statusEl.textContent = permActionLabel(state);
    function paint(next) {
      /* loopnight81: an 'unknown' read (query unsupported here)
         overwrote a known seeded state and poisoned the seed. */
      if (next === 'unknown' && state !== 'unknown') return;
      state = next;
      if (state !== 'unknown') ovSet('perm:' + name, state);
      if (statusEl) statusEl.textContent = permActionLabel(state);
    }
    permState(name, paint).then(paint);
    permRow.addEventListener('click', function () {
      if (state === 'granted' || state === 'denied') { openAppSettings(); return; }
      permRow.disabled = true;
      if (statusEl) statusEl.textContent = '…';
      requestPerm(name).then(function (next) {
        permRow.disabled = false;
        paint(next);
        if (next === 'denied') openAppSettings();
      }).catch(function (err) {
        permRow.disabled = false;
        if (err && err.permUnknown) {
          /* loopnight81: no device / unavailable / timeout — say so,
             never "Blocked" + a settings page that cannot help. */
          if (statusEl) statusEl.textContent = t('p0PermUnknown', 'Unknown here');
          toast(t('p0PermUnknown', 'Unknown here'));
          return;
        }
        /* Asking failed (blocked in system settings, unsupported
           WebView, or no location declaration in old Life): the
           next tap must land where the toggle is, not retry a
           dead prompt forever. */
        paint('denied');
        openAppSettings();
      });
    });
  }
  function wireMicRow(micRow) { wirePermRow(micRow, 'microphone'); }

  /* U10 feature optionality (2026-12-15): the 功能 group at the top
     of the settings overview. Every switch here is real — off truly
     takes effect, and the scope plus what off means is written under
     the row (feature_optionality_settings discipline: master switch
     beats per-item, absence means the documented default, no fake
     switches). Registry for this surface:
       suggest  device pref bw-feat-suggest, default on, display only
                (agent-chat paintSuggestions gates on it; the model
                may still generate, chips never render or send)
       image    device pref bw-feat-image, default on; off means the
                user's image endpoint/key does not ride the run
                (agent-chat imageCred assembly gates on it), so
                generate_image gets no user backend
       memory   per-assistant, existing /memory/learning endpoint
                (framework extractFacts); existing memories stay
       mcp      per-connection master switch, existing PATCH
                /mcp-connections/:id {enabled}; off beats every
                per-assistant enable (run assembly drops it)
     Built-in tools have NO per-assistant semantics yet (U9 audit:
     framework dispatch is registry-wide), so that row is an honest
     next-slice delegate to the tool centre, never a switch. Skills
     already have real per-assistant switches in their own panel. */
  var FEAT_SUGGEST_KEY = 'bw-feat-suggest';
  var FEAT_IMAGE_KEY = 'bw-feat-image';
  function featOn(key) { try { return localStorage.getItem(key) !== '0'; } catch (e) { return true; } }
  function featSet(key, on) {
    try { localStorage.setItem(key, on ? '1' : '0'); } catch (e) { /* session-only */ }
    try { window.dispatchEvent(new CustomEvent('bw-feat', { detail: { key: key, on: !!on } })); } catch (e) { /* older WebView */ }
  }
  /* Same single read model as the tool centre: device-local
     image enum + boolean only, never endpoint/key/model. */
  function toolPrefsPath() {
    var bot = window.BW_ACTIVE_BOT || '';
    var q = '/agent/hosted/tool-prefs?bot=' + encodeURIComponent(bot);
    try {
      var c = imgCfg();
      var on = featOn(FEAT_IMAGE_KEY);
      if (!c.model || !((c.endpoint && c.key) || c.accountRef || c.localRef)) q += '&img=none&imgOn=' + (on ? '1' : '0'); /* loop69 ref-shaped config is configured */
      else {
        q += '&img=' + (c.status === 'ready' ? 'verified' : 'configured') + '&imgOn=' + (on ? '1' : '0');
        if (c.status === 'ready' && Number(c.verifiedAt) > 0) q += '&imgAt=' + Number(c.verifiedAt);
      }
    } catch (e) { /* server degrades image rows honestly */ }
    return q;
  }
  function csrfTok() {
    var m = document.querySelector('meta[name="bw-csrf"]');
    return m ? (m.getAttribute('content') || '') : '';
  }
  function apiJson(path, opts) {
    opts = opts || {}; /* loopcont34: GET empty/5xx/network retry via opts._try34 */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, (opts.method && opts.method !== 'GET') ? 60000 : 30000) : null;
    return fetch(path, {
      method: opts.method || 'GET', credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-csrf-token': csrfTok() },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctl ? ctl.signal : undefined,
    }).then(function (r) {
      /* loop174: deadline spans the body (was cleared at headers;
         a stalled body resolved {} as fake success or hung) */
      return r.json().catch(function () { return null; }).then(function (j) {
        clearTimeout(timer);
        var isGet34 = !opts.method || opts.method === 'GET';
        if (isGet34 && (opts._try34 || 0) < 2 && (r.status === 502 || r.status === 503 || r.status === 504 || (r.ok && j == null)))
          return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return apiJson(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })); });
        if (!r.ok) throw new Error('http ' + r.status);
        if (j == null && ctl && ctl.signal.aborted) { var ae174 = new Error('timeout'); ae174.name = 'AbortError'; throw ae174; }
        if (j == null) throw new Error('empty_response'); /* loopcont35: write empty body is not success either */
        return j;
      });
    }, function (e) {
      clearTimeout(timer);
      if ((!opts.method || opts.method === 'GET') && (opts._try34 || 0) < 2 && !(e && e.name === 'AbortError'))
        return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return apiJson(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })); });
      throw e; });
  }
  function featTx(label, sub) {
    var tx = document.createElement('span'); tx.className = 'p0-feat-tx';
    var lb = document.createElement('span'); lb.className = 'p0-row-lb'; lb.textContent = label;
    tx.appendChild(lb);
    if (sub) { var sb = document.createElement('small'); sb.className = 'p0-feat-sub'; sb.textContent = sub; tx.appendChild(sb); }
    return tx;
  }
  function switchRow(card, label, sub, checked, onChange) {
    var wrap = document.createElement('div'); wrap.className = 'p0-row p0-feat-row';
    wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', label);
    wrap.appendChild(featTx(label, sub));
    var lab = document.createElement('label'); lab.className = 'bw-switch';
    var inp = document.createElement('input');
    inp.type = 'checkbox'; inp.checked = !!checked; inp.setAttribute('aria-label', label);
    inp.setAttribute('role', 'switch'); inp.setAttribute('aria-checked', checked ? 'true' : 'false');
    var tr = document.createElement('span'); tr.className = 'tr';
    tr.appendChild(document.createElement('span')).className = 'kn';
    lab.appendChild(inp); lab.appendChild(tr); wrap.appendChild(lab);
    inp.addEventListener('change', function () {
      inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false');
      onChange(inp);
    });
    card.appendChild(wrap);
    return inp;
  }
  function infoRow(card, label, sub, status, onClick) {
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'p0-row p0-feat-row';
    b.appendChild(featTx(label, sub));
    if (status) { var st = document.createElement('span'); st.className = 'p0-row-st'; st.textContent = status; b.appendChild(st); }
    if (onClick) {
      b.insertAdjacentHTML('beforeend', '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg>');
      b.addEventListener('click', onClick);
    } else b.disabled = true; // loopnight4: no dead chevron rows
    card.appendChild(b);
    return b;
  }
  var PERM_ICONS = {
    terminal: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4.5" width="18" height="15" rx="3"/><path d="m7 9 3 3-3 3M12.5 15.5H17"/></svg>',
    phone: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M10.8 18.2h2.4"/></svg>',
    remote: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="13" height="10" rx="2"/><rect x="15.5" y="10" width="5.5" height="10" rx="1.8"/><path d="M7 19.5h6"/></svg>',
  };
  function statusRow(card, icon, label, sub, status, onClick) {
    var b = infoRow(card, label, sub, status, onClick);
    var tx = b.querySelector('.p0-feat-tx');
    if (tx && PERM_ICONS[icon]) {
      var ic = document.createElement('span');
      ic.setAttribute('aria-hidden', 'true');
      ic.style.cssText = 'display:inline-flex;flex:none;align-self:center';
      ic.innerHTML = PERM_ICONS[icon];
      b.insertBefore(ic, tx);
    }
    return b;
  }
  function featGroup(body) {
    var card = group(body, t('foGrp', 'Features'));
    var fn = document.createElement('p');
    fn.className = 'p0-note p0-feat-note';
    fn.textContent = t('foNote', 'Every switch here really takes effect when off.');
    body.insertBefore(fn, card);
    var fail = document.createElement('p');
    fail.className = 'p0-note p0-feat-fail'; fail.setAttribute('role', 'status');
    body.appendChild(fail);
    function revert(inp) { inp.checked = !inp.checked; inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false'); fail.textContent = t('foFail', 'Change failed; restored as it was'); } /* loopnight77: revert flipped checked but aria-checked kept announcing the failed state */
    switchRow(card, t('foSuggest', 'Follow-up suggestions'), t('foSuggestSub', ''),
      featOn(FEAT_SUGGEST_KEY), function (inp) { featSet(FEAT_SUGGEST_KEY, inp.checked); });
    /* loopcont31: season/festival effects, device pref default on;
       off removes canvas+badge immediately (season-fx listens). */
    switchRow(card, t('foSeasonFx', 'Season & festival effects'), t('foSeasonFxSub', ''),
      featOn('bw-feat-seasonfx'), function (inp) { featSet('bw-feat-seasonfx', inp.checked); });
    /* loop68: vendor icons — reader (agent-chat vendorIconsOn) and
       15-lang copy existed since the avatar batch, but no row ever
       wrote bw-vendor-icons, so the option was unreachable. Device
       pref, default on; featSet's bw-feat event repaints at once. */
    switchRow(card, t('vendorIconsT', 'Show vendor icons'), t('vendorIconsNote', ''),
      featOn('bw-vendor-icons'), function (inp) { featSet('bw-vendor-icons', inp.checked); });
    /* batch1: send-scroll mode (device pref bw-send-scroll, default
       follow = previous behaviour) + clear-all-drafts. */
    (function () {
      var wrap = document.createElement('div'); wrap.className = 'p0-row p0-feat-row';
      wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', t('foSendScroll', 'After sending'));
      wrap.appendChild(featTx(t('foSendScroll', 'After sending'), t('foSendScrollSub', '')));
      var seg = document.createElement('div'); seg.className = 'p0-seg'; seg.setAttribute('role', 'radiogroup');
      var cur = 'follow';
      try { cur = localStorage.getItem('bw-send-scroll') === 'pin' ? 'pin' : 'follow'; } catch (e) {}
      [['follow', t('foScrollFollow', 'Follow reply')], ['pin', t('foScrollPin', 'Pin my message')]].forEach(function (o) {
        var b = document.createElement('button'); b.type = 'button';
        b.className = 'p0-seg-btn' + (cur === o[0] ? ' is-on' : '');
        b.textContent = o[1]; b.setAttribute('role', 'radio');
        b.setAttribute('aria-checked', cur === o[0] ? 'true' : 'false');
        b.tabIndex = cur === o[0] ? 0 : -1; /* loopnight62 roving radio */
        b.addEventListener('click', function () {
          try { localStorage.setItem('bw-send-scroll', o[0]); } catch (e) {}
          try { window.dispatchEvent(new CustomEvent('bw-feat', { detail: { key: 'bw-send-scroll', on: o[0] === 'pin' } })); } catch (e) {}
          seg.querySelectorAll('.p0-seg-btn').forEach(function (x) {
            var on = x === b; x.classList.toggle('is-on', on);
            x.setAttribute('aria-checked', on ? 'true' : 'false');
            x.tabIndex = on ? 0 : -1; /* loopnight62 */
          });
        });
        seg.appendChild(b);
      });
      seg.addEventListener('keydown', function (ev) { radioKeys(ev, seg); }); /* loopnight62 */
      wrap.appendChild(seg); card.appendChild(wrap);
      infoRow(card, t('foDraftClear', 'Clear all drafts'), t('foDraftClearSub', ''), '', function () {
        var done = function () { if (window.BwChatCtl && BwChatCtl.clearAllDrafts) BwChatCtl.clearAllDrafts(); };
        /* loopnight91: else done() cleared every draft unconfirmed */
        if (window.BwUi && BwUi.confirm) BwUi.confirm({ title: t('foDraftClear', 'Clear all drafts'), confirmLabel: t('foDraftClear', 'Clear all drafts'), danger: true }).then(function (ok) { if (ok) done(); });
        else if (window.confirm(t('foDraftClear', 'Clear all drafts'))) done();
      });
    })();
    var img = imgCfg();
    /* loop69: reuse-shaped config (accountRef/localRef + model, key
       stays in the account/local connection) is configured too —
       demanding endpoint+key here showed Not configured and hid the
       switch, so image generation could not be turned off. */
    if (img.model && ((img.endpoint && img.key) || img.accountRef || img.localRef)) {
      switchRow(card, t('panelImage', 'Image generation'), t('foImageSub', ''),
        featOn(FEAT_IMAGE_KEY), function (inp) { featSet(FEAT_IMAGE_KEY, inp.checked); });
    } else {
      infoRow(card, t('panelImage', 'Image generation'), t('foImageSub', ''),
        t('imgNotSet', 'Not configured'), openImage);
    }
    var bot = window.BW_ACTIVE_BOT || '';
    /* loadfix1: was hardcoded ON then corrected when the read
       landed (wrong-then-corrected flash). Seed from the last
       known value for this assistant; still disabled until the
       fresh read confirms it. */
    var memSeed = ovGet(memLearnKey(bot));
    var memInp = switchRow(card, t('foMemLearn', 'Memory learning'), t('foMemLearnSub', ''),
      memSeed == null ? true : !!memSeed, function (inp) {
      inp.disabled = true;
      apiJson('/agent/hosted/memory/learning', { method: 'POST', body: { bot: bot, enabled: !!inp.checked } })
        .then(function () { inp.disabled = false; ovSet(memLearnKey(bot), !!inp.checked); })
        .catch(function () { inp.disabled = false; revert(inp); });
    });
    memInp.disabled = true;
    var memRow = memInp.closest ? memInp.closest('.p0-feat-row') : null;
    var memSub = memRow ? memRow.querySelector('.p0-feat-sub') : null;
    var memSubText = memSub ? memSub.textContent : '';
    if (memSub) memSub.style.minHeight = '2.9em'; /* track1: two-line reserve, fail swap same height */
    function loadMem() {
      memInp.disabled = true;
      if (memSub) memSub.textContent = memSubText;
      apiJson('/agent/hosted/memory/learning?bot=' + encodeURIComponent(bot))
        .then(function (j) {
          memInp.checked = !j || j.learning !== false;
          memInp.setAttribute('aria-checked', memInp.checked ? 'true' : 'false');
          memInp.disabled = false;
          ovSet(memLearnKey(bot), memInp.checked);
        })
        .catch(function () {
          /* Failure is not ON and not a dead switch: stay disabled,
             say so on the row, tap the row to retry. */
          memInp.disabled = true;
          if (memSub) memSub.textContent = t('p1LoadFail', 'Could not load. Please retry.');
          fail.textContent = t('p1LoadFail', 'Could not load. Please retry.');
        });
    }
    if (memRow) memRow.addEventListener('click', function (e) {
      if (memInp.disabled && e.target !== memInp) loadMem();
    });
    loadMem();
    var mcpSlot = document.createElement('div');
    card.appendChild(mcpSlot);
    /* U10 P1: the MCP master-switch row exists in the accessibility
       tree from first paint (Buddy device FAIL: row missing while
       the fetch was pending/failed). The placeholder is replaced by
       the real per-connection switches, the no-connections row, or
       the honest read-failed row. */
    var mcpSig = '';
    var paintMcp = function (conns) {
      /* track1: identical fresh data must not rebuild switch rows
         (focus/scroll jump, in-flight toggle clobber). */
      var sig = conns.map(function (c) { return c.id + ':' + (c.enabled !== false ? 1 : 0) + ':' + (c.name || ''); }).join('|');
      if (sig === mcpSig && mcpSlot.firstChild) return;
      mcpSig = sig;
      mcpSlot.innerHTML = '';
      if (!conns.length) {
        infoRow(mcpSlot, t('panelLinker', 'Connectors (MCP)'), t('foMcpSub', ''), t('foMcpNone', 'No MCP connections yet'), nav('connectors'));
        return;
      }
      conns.forEach(function (c) {
        /* loopfix3: master-scope copy on EVERY connection row, not
           only the first — each switch reads as all-assistants. */
        switchRow(mcpSlot, String(c.name || t('panelLinker', 'Connectors')), t('foMcpSub', ''),
          c.enabled !== false, function (inp) {
            inp.disabled = true;
            apiJson('/agent/hosted/mcp-connections/' + encodeURIComponent(c.id),
              { method: 'PATCH', body: { enabled: !!inp.checked } })
              .then(function () {
                inp.disabled = false;
                c.enabled = !!inp.checked;
                mcpSig = ''; /* track1: next paint is truth, not signature-skipped */
                var cur = ovGet('mcp-conns');
                if (Array.isArray(cur)) ovSet('mcp-conns', cur.map(function (x) {
                  return x.id === c.id ? { id: x.id, name: x.name, enabled: !!inp.checked } : x;
                }));
                swrDrop('/agent/hosted/mcp-connections');
              })
              .catch(function () { inp.disabled = false; revert(inp); });
          });
      });
    };
    /* loadfix1: cached connection rows at first paint (final
       layout, no placeholder-to-N-rows jump); fresh read repaints. */
    var cachedConns = ovGet('mcp-conns');
    if (Array.isArray(cachedConns)) paintMcp(cachedConns);
    else infoRow(mcpSlot, t('panelLinker', 'Connectors (MCP)'), t('foMcpSub', ''), '…', nav('connectors'));
    var applyMcp = function (j) {
      if (!j) return;
      var conns = (j && j.connections) || [];
      ovSet('mcp-conns', conns.slice(0, 60).map(function (c) {
        return { id: c.id, name: c.name, enabled: c.enabled !== false };
      }));
      paintMcp(conns);
    };
    swrGet('/agent/hosted/mcp-connections', applyMcp).then(function (j) {
      if (j) { applyMcp(j); return; }
      if (Array.isArray(cachedConns)) return; // last good rows stay
      mcpSlot.innerHTML = '';
      infoRow(mcpSlot, t('panelLinker', 'Connectors (MCP)'), t('foMcpSub', ''), t('tcConnFail', 'Connections could not be read'), nav('connectors'));
    });
    var cachedCounts = ovGet('tool-counts:' + bot);
    /* simfix2: pre-bucket cached counts (no ready field) are stale
       vocabulary — never paint them with an onReady substitute. */
    if (cachedCounts && cachedCounts.ready == null) cachedCounts = null;
    var toolsRow = infoRow(card, t('tcT', 'Tool centre'),
      cachedCounts ? tpl(t('tcCounts', '{n} ready · {m} needs setup · {k} not connected · {u} unconfirmed'),
        { n: cachedCounts.ready || 0, m: cachedCounts.needsConfig || 0, k: cachedCounts.notConnected || 0, u: cachedCounts.unconfirmed || 0 })
        : t('foToolsSub', ''),
      cachedCounts ? '' : '…', nav('tool-centre')); // loadfix1: counts at first paint
    /* Live N/M/K from the same read model as the tool centre and
       assistant detail — never a hardcoded subtitle. A failed
       read says so; it never poses as 0. */
    var applyCounts = function (j) {
      var st = toolsRow.querySelector('.p0-row-st');
      var sub = toolsRow.querySelector('.p0-feat-sub');
      if (!j || !j.counts) return false;
      ovSet('tool-counts:' + bot, j.counts);
      if (st) st.textContent = '';
      if (sub) sub.textContent = tpl(t('tcCounts', '{n} ready · {m} needs setup · {k} not connected · {u} unconfirmed'),
        { n: j.counts.ready || 0, m: j.counts.needsConfig || 0, k: j.counts.notConnected || 0, u: j.counts.unconfirmed || 0 });
      return true;
    };
    swrGet(toolPrefsPath(), applyCounts).then(function (j) {
      if (applyCounts(j)) return;
      if (cachedCounts) return; // loadfix1: last good counts stay
      var st = toolsRow.querySelector('.p0-row-st');
      if (st) st.textContent = t('p1LoadFail', 'Could not load. Please retry.');
    });
    var tgNote = document.createElement('p');
    tgNote.className = 'p0-note p0-feat-note';
    tgNote.textContent = t('tcTgNote', 'Switches apply to Life/web chats; Telegram and scheduled tasks are not affected yet.');
    card.appendChild(tgNote);
    infoRow(card, t('panelSkills', 'Skills'), t('foSkillsSub', ''), '', nav('skills'));
    /* loopfix4: voice call lives here (settings secondary), honest
       not-connected state; the + row is dictation direct instead. */
    infoRow(card, t('panelVoiceCall', 'Voice call'), t('vcNotConnectedSub', 'The call service is not connected yet.'), t('vcNotConnected', 'Not connected'), function () {
      goClose(!!(window.BwVoiceCall && BwVoiceCall.open), function () { BwVoiceCall.open(); }); /* loop-continue B */
    });
  }

  /* Batch 2: settings groups + status. */
  function openSettings() {
    panelName134s = 'settings'; open(t('panelSettings', 'Settings'), function (body) {
      /* loopcont39: appearance + language on the FIRST screen (they
         were 4 screens deep / absent). Buttons are built here (the
         drawer component is not in the chat DOM until opened —
         evidence39 screenshot caught the fallback). Theme picks use
         app.js document delegation on [data-theme-opt]; language
         writes the same bw_lang cookie + reload app.js uses. */
      var c0 = group(body, t('p0GrpLook', 'Appearance'));
      var themeRow = document.createElement('div'); themeRow.className = 'p0-look39';
      var themeLab = document.createElement('span'); themeLab.textContent = t('p39Appearance', 'Appearance');
      var themeBox = document.createElement('div'); themeBox.className = 'bw-dthemes';
      [['light', t('p39ThemeLight', 'Light')], ['ink', t('p39ThemeDark', 'Dark')], ['system', t('p39ThemeSystem', 'System')]].forEach(function (o) {
        var b = document.createElement('button'); b.type = 'button';
        b.setAttribute('data-theme-opt', o[0]);
        b.setAttribute('aria-selected', document.documentElement.getAttribute('data-theme-pref') === o[0] ? 'true' : 'false');
        b.textContent = o[1];
        themeBox.appendChild(b);
      });
      themeRow.appendChild(themeLab); themeRow.appendChild(themeBox); c0.appendChild(themeRow);
      var LANGS39 = [['zh','中文'],['en','English'],['tw','繁體中文'],['ja','日本語'],['ko','한국어'],['es','Español'],['fr','Français'],['de','Deutsch'],['ru','Русский'],['pt','Português'],['it','Italiano'],['ar','العربية'],['hi','हिन्दी'],['id','Bahasa Indonesia'],['vi','Tiếng Việt']];
      /* loopcont50: display the language actually in effect (the
         URL locale segment governs this surface), not the cookie —
         cookie vi + segment zh showed Tiếng Việt over a Chinese UI.
         Picking also swaps the segment like app.js, else reload
         re-rendered the same segment and the pick did nothing. */
      var htmlLang50 = (document.documentElement.lang || '').toLowerCase();
      /* loop50-i18n: normalize BOTH sources like server normalizeLang —
         a cookie fallback of zh-CN / zh-Hant / in previously matched no
         LANGS39 row, so the language row rendered blank while the UI
         was Chinese/Indonesian (display != effective, blank variant). */
      var norm50 = function (v) {
        var tag = String(v || '').trim().toLowerCase().replace(/_/g, '-');
        if (!tag) return '';
        if (tag === 'zh-tw' || tag === 'zh-hk' || tag === 'zh-mo' || tag.indexOf('zh-hant') === 0) return 'tw';
        var prim = tag.split('-')[0];
        if (prim === 'in') return 'id';
        return LANGS39.some(function (l) { return l[0] === prim; }) ? prim : '';
      };
      var cookie50 = (document.cookie.match(/(?:^|; )bw_lang=([^;]*)/) || [])[1] || '';
      try { cookie50 = decodeURIComponent(cookie50); } catch (e50) { /* malformed % in cookie: use raw */ }
      var curCode = norm50(htmlLang50) || norm50(cookie50);
      var curLang = (LANGS39.filter(function (l) { return l[0] === curCode; })[0] || [])[1] || '';
      row(c0, t('p39Language', 'Language'), curLang, function () {
        var panel = c0.querySelector('.p0-langs39');
        if (panel) { panel.hidden = !panel.hidden; return; }
        panel = document.createElement('div'); panel.className = 'bw-dlangs p0-langs39';
        LANGS39.forEach(function (l) {
          var c = document.createElement('button'); c.type = 'button';
          c.setAttribute('data-lang', l[0]);
          c.setAttribute('aria-selected', l[0] === curCode ? 'true' : 'false');
          c.textContent = l[1];
          c.addEventListener('click', function () {
            var str = 'bw_lang=' + encodeURIComponent(l[0]) + '; path=/; max-age=31536000; SameSite=Lax';
            var dom = document.documentElement.getAttribute('data-cookie-domain') || '';
            if (dom) str += '; domain=' + dom;
            document.cookie = str;
            /* loop50-ui: same ?lang= revert + dropped hash as app.js. */
            var qs50 = new URLSearchParams(location.search); qs50.delete('lang');
            var q50 = qs50.toString() ? '?' + qs50.toString() : '';
            var bp50 = window.BW_PATH;
            if (!bp50 || !bp50.map) bp50 = { map: { zh: 'zh-CN', tw: 'zh-TW', en: 'en-US', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ru: 'ru-RU', pt: 'pt-PT', it: 'it-IT', ar: 'ar-EG', hi: 'hi-IN', id: 'id-ID', vi: 'vi-VN' } }; /* loop50-i18n: see app.js */
            if (bp50 && bp50.map && bp50.map[l[0]]) {
              var parts50 = location.pathname.split('/');
              var segs50 = Object.keys(bp50.map).map(function (k) { return bp50.map[k]; });
              /* loop120: same preview-prefix segment index as app.js */
              var segIdx120 = bp50.seg ? parts50.indexOf(bp50.seg) : -1;
              if (segIdx120 < 0 && parts50.length > 2 && segs50.indexOf(parts50[2]) >= 0) segIdx120 = 2;
              if (segIdx120 > 0 && parts50[segIdx120] !== bp50.map[l[0]]) {
                parts50[segIdx120] = bp50.map[l[0]];
                location.assign(parts50.join('/') + q50 + location.hash);
                return;
              }
            }
            if (q50 !== location.search) { location.assign(location.pathname + q50 + location.hash); return; }
            location.reload();
          });
          panel.appendChild(c);
        });
        c0.appendChild(panel);
        /* loop55-exp: open at the language in effect, not always zh top */
        var sel55 = panel.querySelector('[aria-selected="true"]');
        if (sel55) sel55.scrollIntoView({ block: 'center' });
      });
      featGroup(body);
      var modelBtn = document.getElementById('agModelBtn');
      var modelName = modelBtn ? bwCut(modelBtn.textContent.trim().replace(/\s+/g, ' '), 40) : '';
      var c1 = group(body, t('p0GrpModel', 'Model'));
      var myApiRow55 = row(c1, t('panelMyApi', 'My API'), modelName, nav('my-api'));
      /* loop55-exp: sheet opened before /agent/hosted/status landed
         showed 未配置 + 连接 API over a working account key and never
         repainted (exp55 b/d). Update in place on the status event. */
      document.addEventListener('bw-account-api55', function (ev55) {
        if (!document.body.contains(myApiRow55)) return;
        var m55 = ev55 && ev55.detail && ev55.detail.model;
        if (!m55) return;
        var st55 = myApiRow55.querySelector('.p0-row-st');
        var unset55 = t('msUnset', 'Not configured');
        if (st55 && (st55.textContent.includes(unset55) || !st55.textContent.trim())) st55.textContent = m55;
        var cta55 = c1.querySelector('[data-connect55]');
        if (cta55) cta55.hidden = true;
      });
      var guideCta = document.getElementById('agCfgCta');
      if (!guideCta || guideCta.style.display !== 'none') {
        var connectRow55 = row(c1, t('bfConnectApi', 'Connect API'), '', function () {
          goClose(!!(window.BwByokGuide && BwByokGuide.open), function () { BwByokGuide.open(); }); /* loop-continue B */
        });
        connectRow55.setAttribute('data-connect55', '1'); /* loop55-exp */
      }
      row(c1, t('msT', 'Model routing by feature'), '', function () {
        goClose(!!(window.BwSlots && BwSlots.open), function () { BwSlots.open(); }); /* loop-continue B */
      });
      var usageSnap = {}; try { usageSnap = window.BwChatCtl ? BwChatCtl.snapshot() : {}; } catch (e) { usageSnap = {}; }
      row(c1, t('panelUsage', 'Usage'), t('usgRouteOwn', 'Your API') /* hosted-stop1 */, function(){ if(window.BwPhase1 && BwPhase1.open) BwPhase1.open('quota'); else nav('usage')(); } /* loop-continue B */);
      var c2 = group(body, t('p0GrpDevice', 'Call & device'));
      var micRow = row(c2, t('p0StMic', 'Microphone permission'), '…', function () {});
      wireMicRow(micRow);
      var wakeState = document.getElementById('agPanelWakeState');
      var wakeRow = row(c2, t('wakeLock', 'Keep screen on'), wakeState ? wakeState.textContent.trim() : '', function () {
        /* simfix1: toggle in place and repaint the status here —
           nav('wake') closed the whole settings sheet and flipped
           a hidden + panel row with no visible feedback. */
        var panelRow = document.getElementById('agPanelWake');
        if (panelRow) panelRow.click();
        var st = wakeRow.querySelector('.p0-row-st');
        var ws = document.getElementById('agPanelWakeState');
        if (st && ws) st.textContent = ws.textContent.trim();
      });
      var c3 = group(body, t('p0GrpData', 'Data'));
      /* loopcont35: clear-chat had no visible entry in settings (only
         typing /clear or the bot menu) — same confirm+server cut. */
      row(c3, t('clearChat', 'Clear chat'), '', function () {
        close();
        if (window.BwChatCtl && BwChatCtl.clearChat) BwChatCtl.clearChat();
      });
      row(c3, t('retT', 'Data retention'), '', openRetention);
      row(c3, t('storageManage', 'Device storage'), '', function () { goClose(!!window.BwStorageSheet, function () { BwStorageSheet(); }); }); /* loop145 + loop-continue B */
      row(c3, t('panelWallet', 'Wallet'), '', nav('wallet'));
      row(c3, t('acctCenter', 'Account center'), '', function () {
        close();
        var acct = document.querySelector('.ag-acct');
        location.href = (acct && acct.getAttribute('href')) || '/';
      });
      var c4 = group(body, t('p0GrpLook', 'Appearance'));
      row(c4, t('glassT', 'Glass'), '', nav('appearance'));
      var snap = window.BwChatCtl ? BwChatCtl.snapshot() : {};
      var c5 = group(body, t('p0GrpTools', 'Tools & automation'));
      row(c5, t('panelGen', 'Generation & context'), snap.model || '', openGen);
      row(c5, t('panelToolStatus', 'Tool status'), '', openToolStatus);
      row(c5, t('panelPlugins', 'Plugins'), '', nav('plugins'));
      row(c5, t('panelLinker', 'Connectors (MCP)'), '', nav('connectors'));
      row(c5, t('panelSched', 'Scheduled tasks'), '', nav('schedule'));
      row(c5, t('panelCmds', 'Commands'), '', nav('commands'));
      var c6 = group(body, t('p0GrpMemory', 'Memory & skills'));
      row(c6, t('p1Memory', 'Memory'), '', function(){ goClose(!!(window.BwPhase1 && BwPhase1.open), function () { BwPhase1.open('memory'); }); }); /* loop-continue B */
      row(c6, t('awApprovalsRow', 'Approvals & saved grants'), '', function(){ goClose(!!(window.BwPhase1 && BwPhase1.open), function () { BwPhase1.open('approvals'); }); }); /* loop-continue B */
      row(c6, t('panelShares', 'My share links'), '', openShares);
      row(c6, t('panelPermStatus', 'Permission status'), '', openPermStatus);
      note(body, t('p0SetNote', 'Status is read live on this device; tapping a row opens the existing setting.'));
      /* combo1 visible version cue: read from window.BW_ASSET_V,
         which pages-chat.js stamps from the ASSET_V constant in
         src/chrome.js — never a hardcoded duplicate, so the row
         always tells the truth about the shell actually loaded
         (stale WebView shell shows its old version here). */
      var ver = String(window.BW_ASSET_V || '');
      if (ver) {
        /* track3: user face shows only the version number (build
           date); the internal codename stays in title and on
           long-press, so a stale shell is still self-provable
           without leaking batch names into settings. */
        var vm = ver.match(/^(\d{4})(\d{2})(\d{2})(?:-|$)/);
        var shown = vm ? vm[1] + '.' + vm[2] + '.' + vm[3] : ver.replace(/-[^-]*$/, '');
        /* loopnight89: full version was long-press/right-click/title
           only — no keyboard or plain-tap path. A real button:
           tap/Enter/Space toggles the full string, SR label carries
           it outright. */
        var vf = document.createElement('button'); vf.type = 'button'; vf.className = 'p0-ver'; vf.title = ver;
        vf.setAttribute('aria-label', t('verRow', 'Frontend version') + ': ' + ver);
        var vl = document.createElement('span'); vl.textContent = t('verRow', 'Frontend version');
        var vv = document.createElement('b'); vv.textContent = shown; vv.title = ver;
        vf.appendChild(vl); vf.appendChild(vv); body.appendChild(vf);
        var pressT = 0, revealT = 0, pressX = 0, pressY = 0;
        vf.addEventListener('pointerdown', function (ev) {
          if (pressT) return; /* loopnight84: second finger guard */
          pressX = ev.clientX; pressY = ev.clientY;
          pressT = setTimeout(function () {
            pressT = 0;
            vv.textContent = ver;
            clearTimeout(revealT);
            revealT = setTimeout(function () { vv.textContent = shown; }, 2500);
          }, 550);
        });
        vf.addEventListener('pointermove', function (ev) {
          if (pressT && (Math.abs(ev.clientX - pressX) > 10 || Math.abs(ev.clientY - pressY) > 10)) { clearTimeout(pressT); pressT = 0; }
        });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
          vf.addEventListener(ev, function () { clearTimeout(pressT); pressT = 0; });
        });
        vf.addEventListener('click', function () {
          vv.textContent = vv.textContent === ver ? shown : ver;
          clearTimeout(revealT);
          if (vv.textContent === ver) revealT = setTimeout(function () { vv.textContent = shown; }, 4000);
        });
        /* loopnight55: right-click reveals the full version like the
           long-press does (desktop mirror). */
        vf.addEventListener('contextmenu', function (e) {
          e.preventDefault();
          vv.textContent = ver;
          clearTimeout(revealT);
          revealT = setTimeout(function () { vv.textContent = shown; }, 2500);
        });
      }
    });
  }


  /* Batch 3: tool status + async back-link to the original card. */
  function openToolStatus() {
    panelName134s = 'toolstatus'; open(t('panelToolStatus', 'Tool status'), function (body) {
      var cards = [];
      document.querySelectorAll('#agLog .appr-card, #agLog .browser-card, #agLog .step.tool-chip, #agLog .step.tool-note').forEach(function (c) {
        var text = (c.textContent || '').trim().replace(/\s+/g, ' ');
        if (!text) return;
        var pending = c.classList.contains('appr-card') && !!c.querySelector('button:not([disabled])');
        cards.push({ el: c, label: bwCut(text, 64), status: pending ? t('p0ToolPending', 'Waiting for you') : t('p0ToolDone', 'Handled') });
      });
      if (!cards.length) {
        var e = document.createElement('p'); e.className = 'p0-empty';
        e.textContent = t('p0ToolEmpty', 'No tool records yet.'); body.appendChild(e);
      } else {
        var card = group(body, t('panelToolStatus', 'Tool status'));
        cards.slice(-30).reverse().forEach(function (it) {
          row(card, it.label, it.status, function () {
            close();
            it.el.scrollIntoView({ block: 'center', behavior: scrollBehavior() }); /* loopnight54 */
            it.el.classList.add('p0-flash');
            setTimeout(function () { it.el.classList.remove('p0-flash'); }, 1600);
          });
        });
      }
      var live = group(body, t('p0GrpTools', 'Tools & automation'));
      /* track1: seed the live line + connection rows from last
         open (final layout first paint), refresh behind them. */
      var seedLive = ovGet('toolstatus');
      var lr = row(live, seedLive && seedLive.line ? seedLive.line : '…', '', null);
      var connSlot = document.createElement('div'); live.appendChild(connSlot);
      var paintConnRows = function (rows) {
        connSlot.innerHTML = '';
        (rows || []).forEach(function (r) { row(connSlot, r[0], r[1], nav('connectors')); });
      };
      if (seedLive && Array.isArray(seedLive.rows)) paintConnRows(seedLive.rows);
      /* loadfix1: each leg backfills on its own; neither waits for
         the slower one, and a failed leg never poses as zero. */
      var lb = lr.querySelector('.p0-row-lb');
      var mcpN = null, pendN = null, mcpFailed = false, pendFailed = false;
      /* track3: failed leg gets a real retry row; retry force-
         refetches both legs in place, rows repaint via connSlot. */
      var retryRow = row(live, t('stateRetry', 'Retry'), '', function () { loadLive(true); });
      retryRow.hidden = true;
      var paintLive = function () {
        if (mcpFailed || pendFailed) {
          if (!seedLive) lb.textContent = t('p1LoadFail', 'Could not load. Please retry.');
          retryRow.hidden = false;
          return; /* track1: seeded line stays on refresh failure */
        }
        retryRow.hidden = true;
        if (mcpN == null || pendN == null) return;
        lb.textContent = t('panelLinker', 'Connectors') + ' ' + mcpN + ' · ' + t('p0ToolPending', 'Waiting for you') + ' ' + pendN;
        var cur = ovGet('toolstatus') || {};
        cur.line = lb.textContent; ovSet('toolstatus', cur);
      };
      var applyMcpLive = function (res) {
        if (!res) return;
        var mcp = (res.connections || res.items) || [];
        mcpN = mcp.length; paintLive();
        var rows = mcp.slice(0, 10).map(function (c) {
          return [bwCut(c.name || t('panelLinker', 'Connectors'), 40), mcpWord(c)];
        });
        paintConnRows(rows);
        var cur = ovGet('toolstatus') || {};
        cur.rows = rows; ovSet('toolstatus', cur);
      };
      var applyPend = function (res) { if (res) { pendN = pendingCount(res); paintLive(); } };
      var loadLive = function (force) {
        mcpN = null; pendN = null; mcpFailed = false; pendFailed = false;
        retryRow.hidden = true;
        if (force) { swrDrop('/agent/hosted/mcp-connections'); swrDrop('/agent/hosted/pending-approvals'); }
        swrGet('/agent/hosted/mcp-connections', applyMcpLive, undefined, function () { mcpFailed = true; paintLive(); }).then(function (res) {
          if (!res) { mcpFailed = true; paintLive(); return; }
          applyMcpLive(res);
        });
        swrGet('/agent/hosted/pending-approvals', applyPend, false, function () { pendFailed = true; paintLive(); }).then(function (res) {
          if (!res) { pendFailed = true; paintLive(); return; }
          applyPend(res);
        });
      };
      loadLive(false);
      note(body, t('p0ToolNote', 'Async results land back in this conversation.'));
    });
  }


  /* Batch 5 perm1 (rebased on hub1): permission rows are real
     actions; terminal/phone keep hub1's live tool-catalog status
     and approval-every-time wording, and open an honest entry
     page — not-connected state says so and routes to connectors
     (MCP) / tool centre; nothing auto-takes over. */
  function toolAvailWord(tools, name) {
    var tool = tools ? tools.find(function (x) { return x && x.name === name; }) : null;
    if (!tool) return null;
    if (!tool.enabled && !tool.locked) return t('foOff', 'Off');
    return tool.availability === 'ready' ? t('tcReady', 'Ready')
      : tool.availability === 'configured' ? t('tcConfigured', 'Configured')
      : tool.availability === 'needs_config' ? t('tcNeedsConfig', 'Needs setup')
      : tool.availability === 'not_connected' ? t('tcNotConnected', 'Not connected')
      : tool.availability === 'unknown' ? t('tcUnknown', 'Unknown')
      : t('tcNeedsProbe', 'Unconfirmed');
  }
  function openConnect(kind) {
    var isTerminal = kind === 'terminal';
    var toolName = isTerminal ? 'ssh_exec' : 'phone_act';
    panelName134s = 'connect:' + kind; open(t(isTerminal ? 'p0PermTerminal' : 'p0PermPhone', isTerminal ? 'Terminal / Shell' : 'Phone control'), function (body) {
      var card = group(body, t('panelPermStatus', 'Permission status'));
      var seedWord = ovGet('connect:' + kind);
      var statusRowEl = statusRow(card, kind,
        t(isTerminal ? 'p0PermTerminal' : 'p0PermPhone', isTerminal ? 'Terminal / Shell' : 'Phone control'),
        t(isTerminal ? 'p0TermSub' : 'p0PhoneSub', isTerminal ? 'Restricted server diagnostics' : 'Paired-phone actions'),
        seedWord && seedWord.st ? seedWord.st : '…', function () {}); /* track1: seeded final layout */
      note(body, seedWord && seedWord.note ? seedWord.note : '…');
      var noteEl = body.querySelector('.p0-note');
      var go = group(body, t('p0PermConnect', 'Tap to connect'));
      row(go, t('panelLinker', 'Connectors (MCP)'), t('p0PermConnect', 'Tap to connect'), nav('connectors'));
      row(go, t('tcT', 'Tool centre'), '', nav('tool-centre'));
      row(go, t('panelPermStatus', 'Permission status'), '', openPermStatus);
      var applyConnect = function (res) {
        if (!res) return;
        var tools = res && Array.isArray(res.tools) ? res.tools : null;
        var tool = tools ? tools.find(function (x) { return x && x.name === toolName; }) : null;
        var word = toolAvailWord(tools, toolName);
        var st = statusRowEl.querySelector('.p0-row-st');
        if (st) st.textContent = (word || t('p1LoadFail', 'Could not load. Please retry.'))
          + ' · ' + t('p0ApprovalEach', 'Approval every time');
        if (noteEl) {
          var usable = tool && tool.enabled && (tool.availability === 'ready' || tool.availability === 'configured');
          var notConnected = !tool || tool.availability === 'not_connected' || tool.availability === 'needs_config';
          noteEl.textContent = usable
            ? t(isTerminal ? 'p0TermSub' : 'p0PhoneSub', '') + ' · ' + t('p0ApprovalEach', 'Approval every time')
            : !notConnected
              ? t('p0PermNote', 'Local permissions are queried live.')
                : t(isTerminal ? 'p0PermTerminalSub' : 'p0PermPhoneSub',
                isTerminal
                  ? 'No terminal is connected yet. Connect an SSH/MCP connector, then check its tools in the tool centre. Nothing runs without your approval.'
                  : 'Phone control is not connected yet. Connect a device/MCP connector, then check its tools in the tool centre. Nothing takes over your phone without your approval.');
        }
        ovSet('connect:' + kind, {
          st: st ? st.textContent : '', note: noteEl ? noteEl.textContent : '',
        }); /* track1 */
      };
      swrGet(toolPrefsPath(), applyConnect).then(applyConnect);
    });
  }
  function openPermStatus() {
    panelName134s = 'permstatus'; open(t('panelPermStatus', 'Permission status'), function (body) {
      var c1 = group(body, t('p0GrpDevice', 'Call & device'));
      [['microphone', t('p0StMic', 'Microphone permission')],
       ['camera', t('p0PermCam', 'Camera permission')],
       ['notifications', t('p0PermNotif', 'Notification permission')],
       ['geolocation', t('p0PermGeo', 'Location permission')]].forEach(function (pair) {
        var r = row(c1, pair[1], '…', function () {});
        wirePermRow(r, pair[0]);
      });
      var c2 = group(body, t('p0GrpRemote', 'Terminal & remote'));
      /* Terminal/phone are registered tools with approval gates,
         not unconnected placeholders (Liam 2026-12-16): status is
         read from the tool catalog, rows open the tool centre,
         and a failed read says so instead of 未接入/0. */
      var seedPermSt = ovGet('permstatus') || {}; /* track1: final-layout first paint */
      var termRow = statusRow(c2, 'terminal', t('p0PermTerminal', 'Terminal / Shell'),
        t('p0TermSub', 'Restricted server diagnostics'), seedPermSt.term || '…', function () { openConnect('terminal'); });
      var phoneRow = statusRow(c2, 'phone', t('p0PermPhone', 'Phone control'),
        t('p0PhoneSub', 'Paired-phone actions'), seedPermSt.phone || '…', function () { openConnect('phone'); });
      /* loopfix1: was openPermStatus (this same page — a self-loop
         tap). Its status counts open actions + pending approvals,
         so the row lands on the approvals sheet where they are
         decided; no phase1a = non-clickable, never a loop. */
      var lifeRow = row(c2, t('p0PermLifeSpace', 'Life space actions'), seedPermSt.life || '…',
        window.BwPhase1 ? function () { goClose(!!BwPhase1.open, function () { BwPhase1.open('approvals'); }); } : null); /* loop-continue B */
      var devRow = statusRow(c2, 'remote', t('p0PermRemote', 'Remote device'), '', seedPermSt.dev || '…', function () {
        if (window.BwPhase69 && BwPhase69.open) goClose(true, function () { BwPhase69.open('device'); });
        else nav('connectors')(); /* loop-continue B: nav() itself falls back */
      });
      /* loadfix1: four legs backfill their own rows as they land;
         the slowest route no longer holds every status at '…'. */
      var extRes, pendRes, extDone = false, pendDone = false;
      var paintLife = function () {
        if (!extDone || !pendDone) return;
        var ls = lifeRow.querySelector('.p0-row-st');
        if (!extRes || !pendRes) {
          if (ls && !seedPermSt.life) ls.textContent = t('p1LoadFail', 'Could not load. Please retry.');
          return; /* track1: seeded word stays on failure */
        }
        var acts = extRes.actions || [];
        var open = acts.filter(function (a) { return ['pending','approved','claimed'].includes(a.status); }).length;
        if (ls) {
          ls.textContent = open + ' · ' + t('p0ToolPending', 'Waiting for you') + ' ' + pendingCount(pendRes);
          seedPermSt.life = ls.textContent; ovSet('permstatus', seedPermSt);
        }
      };
      var applyExt = function (res) {
        extRes = res; extDone = true; paintLife();
        if (!res) return;
        /* loop79: raw English action enum (approve/claim/…) in every
           language — spaces.js already localizes the same audit rows;
           and slice(0,5) silently hid the rest with no count. */
        var auditAll79 = ((res && res.audit) || []).filter(function (r) { return String(r.action).indexOf('state_') !== 0; });
        var audit = auditAll79.slice(0, 5);
        if (audit.length && !body.querySelector('.p0-audit')) {
          var c3 = group(body, t('xaAudit', 'Activity'));
          c3.classList.add('p0-audit');
          var actWord79 = { approve: t('xaApprove', 'Approve'), reject: t('xaReject', 'Reject'), claim: t('enActClaim', 'Claim'), done: t('xaDone', 'Done'), failed: t('xaFailed', 'Failed'), unknown: t('xaUnknown', 'Unknown'), revoke: t('xaRevoke', 'Revoke'), execute: t('enActExecute', 'Execute'), create: t('enActCreate', 'Create'), update: t('enActUpdate', 'Update'), delete: t('enActDelete', 'Delete') };
          audit.forEach(function (r) {
            row(c3, (r.appId || '') + ' · ' + (actWord79[r.action] || r.action), (function () { var d = bwTs102(r.createdAt); /* loop102 */ if (!r.createdAt || isNaN(d.getTime())) return ''; var lang = document.documentElement.lang || undefined; return d.toDateString() === new Date().toDateString() ? d.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString(lang, Object.assign({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }, d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {})); /* loop80: seconds today, no year cross-year */ })(), null); /* loopnight88: yesterday's action showed bare time */
          });
          if (auditAll79.length > audit.length)
            row(c3, tpl(t('moreNotShown79', '{n} more not shown'), { n: auditAll79.length - audit.length }), '', null); /* loop79 */
        }
      };
      swrGet('/agent/hosted/ext-apps', function (res) { extRes = res; extDone = true; paintLife(); applyExt(res); }, false)
        .then(function (res) { extRes = res; extDone = true; paintLife(); applyExt(res); });
      swrGet('/agent/hosted/pending-approvals', function (res) { pendRes = res; pendDone = true; paintLife(); }, false)
        .then(function (res) { pendRes = res; pendDone = true; paintLife(); });
      var applyDevs = function (res) {
        var ds = devRow.querySelector('.p0-row-st');
        var phoneSub = phoneRow.querySelector('.p0-feat-sub');
        if (!res) {
          if (ds && !seedPermSt.dev) ds.textContent = t('p1LoadFail', 'Could not load. Please retry.');
          return;
        }
        var devs = res.devices || [];
        var devWord = devs.length
          ? t('p0DevicesRegistered', '{n} device(s) registered').replace('{n}', String(devs.length))
          : t('p0DevicesNone', 'No device registered yet');
        if (ds) ds.textContent = devWord;
        if (phoneSub) phoneSub.textContent = t('p0PhoneSub', '') + ' · ' + devWord;
        seedPermSt.dev = devWord; ovSet('permstatus', seedPermSt);
      };
      swrGet('/agent/hosted/devices', applyDevs, false).then(applyDevs);
      var applyToolWords = function (res) {
        if (!res) return;
        var tools = res && Array.isArray(res.tools) ? res.tools : null;
        var availWord = function (name) {
          var tool = tools ? tools.find(function (x) { return x && x.name === name; }) : null;
          return toolAvailWord(tools, name) || t('p1LoadFail', 'Could not load. Please retry.');
        };
        var tst = termRow.querySelector('.p0-row-st');
        if (tst) tst.textContent = availWord('ssh_exec') + ' · ' + t('p0ApprovalEach', 'Approval every time');
        var pst = phoneRow.querySelector('.p0-row-st');
        if (pst) pst.textContent = availWord('phone_act') + ' · ' + t('p0ApprovalEach', 'Approval every time');
        seedPermSt.term = tst ? tst.textContent : '';
        seedPermSt.phone = pst ? pst.textContent : '';
        ovSet('permstatus', seedPermSt);
      };
      swrGet(toolPrefsPath(), applyToolWords).then(applyToolWords);
      note(body, t('p0PermNote', 'Local permissions are queried live.'));
    });
  }


  /* Image backend (2026-12-14): platform image tool has no backend
     key configured, so it is honestly not connected. Users may set
     their own OpenAI-compatible image endpoint here; the key is
     stored in this device's localStorage and rides each chat run
     (memory only, never stored server-side) so the framework's
     generate_image uses their endpoint, billed by their provider.
     Panel generation is a real direct call; success is claimed
     only with a usable image. */
  /* loopnight21: per-account shard (see agent-chat bwImgKey, which
     claims the legacy pile at boot when the marker allows). */
  var IMG_KEY = (window.BwAcct && BwAcct.imgKey) ? BwAcct.imgKey()
    : 'bw-image-v1@' + (window.BW_USER && window.BW_USER !== 'anon' ? 'u' + window.BW_USER : 'anon');
  function imgCfg() {
    try { return JSON.parse(localStorage.getItem(IMG_KEY) || '{}') || {}; } catch (e) { return {}; }
  }
  function imgSave(cfg) {
    /* loopnight50: silent quota failure left the panel claiming
       Ready for an endpoint/key that vanished on reload. Evict
       rebuildable caches (agent-chat helper) and retry once. */
    try { localStorage.setItem(IMG_KEY, JSON.stringify(cfg)); return true; } catch (e) {}
    if (window.BwMakeRoom ? BwMakeRoom() : (window.BwEvictCaches && BwEvictCaches())) { /* loop145 */
      try { localStorage.setItem(IMG_KEY, JSON.stringify(cfg)); return true; } catch (e) {}
    }
    return false;
  }
  function imgSaveOrWarn(cfg, statusEl) {
    if (imgSave(cfg)) return true;
    if (statusEl) statusEl.textContent = t('quotaSaveWarn', 'Device storage is full; this change could not be saved on this device. Export or delete old chats, then try again.');
    toast(t('quotaSaveWarn', 'Device storage is full; this change could not be saved on this device.'), { err: true, actionLabel: t('storageManage', 'Device storage'), onAction: function () { if (window.BwStorageSheet) BwStorageSheet(); } }); /* loop145 */
    return false;
  }
  function imgStatusLabel() {
    var c = imgCfg();
    /* loopcont51: account-reference image config (key stays server-side) */
    if (c.accountRef && c.model) return featOn(FEAT_IMAGE_KEY)
      ? t('imgAcctRef51', 'Account connection') + ' · ' + c.model : t('foOff', 'Off');
    /* loopcont52a: local connection reference (key stays in BYOK) */
    if (c.localRef && c.model) return featOn(FEAT_IMAGE_KEY)
      ? t('imgReuse50', 'Reuse current chat connection') + ' · ' + c.model : t('foOff', 'Off');
    if (!c.endpoint || !c.key || !c.model) return t('imgNotSet', 'Not configured');
    // U10: configured but switched off in the 功能 group — the key
    // does not ride chats, so the status must not read Ready.
    if (!featOn(FEAT_IMAGE_KEY)) return t('foOff', 'Off');
    return c.status === 'ready' ? t('imgReady', 'Ready')
      : c.status === 'failed' ? t('imgFailed', 'Test failed')
      : t('imgUntested', 'Untested');
  }
  function openImage() {
    panelName134s = 'image'; /* loop135s */
    open(t('panelImage', 'Image generation'), function (body) {
      var c = imgCfg();
      var card = group(body, t('panelImage', 'Image generation'));
      var imgFormHidden77 = false; /* loop77 device: model-only mode */
      var focusEndpoint = function () {
        /* loop98-imgpick: pick mode lands on the model list (no
           keyboard, no handwriting field). */
        if (imgFormHidden77) {
          var lw98 = body.querySelector('[data-img-list98]');
          if (lw98) lw98.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
          return;
        }
        var input = body.querySelector('[data-img-endpoint]');
        if (input) {
          input.scrollIntoView({ block: 'center', behavior: scrollBehavior() }); /* loopnight54 */
          setTimeout(function () { input.focus({ preventScroll: true }); }, 220);
        }
      };
      var platRow = row(card, t('imgPlatform', 'Platform image tool'),
        (ovGet('imgplat') || '…') + ' · ' + t('imgConnectOwn', 'Connect your endpoint'), focusEndpoint); /* track1 seed */
      /* Platform state comes from the tool catalog's declared
         availability, not a hardcoded string: if the backend is
         configured later this row must stop saying not connected,
         and a failed read must not pose as either. */
      var applyImgPlat = function (j) {
        var st = platRow.querySelector('.p0-row-st');
        if (!st || !j) return;
        var tool = j && Array.isArray(j.tools)
          ? j.tools.find(function (x) { return x && x.name === 'generate_image'; }) : null;
        if (!tool) { if (!ovGet('imgplat')) st.textContent = t('p1LoadFail', 'Could not load. Please retry.'); return; }
        var word = tool.availability === 'ready'
          ? t('imgReady', 'Key verified')
          : tool.availability === 'needs_config'
            ? t('vcNotConnected', 'Not connected')
            : t('tcNeedsProbe', 'Unconfirmed');
        ovSet('imgplat', word);
        st.textContent = word + ' · ' + t('imgConnectOwn', 'Connect your endpoint');
      };
      swrGet('/agent/hosted/tool-catalog', applyImgPlat, false).then(applyImgPlat);
      var ownRow77 = row(card, t('imgOwn', 'Your image endpoint'),
        imgStatusLabel() + ((c.accountRef || c.localRef || (c.endpoint && c.key)) ? '' : ' · ' + t('imgConnectOwn', 'Connect your endpoint')),
        focusEndpoint);
      note(body, t('imgMultiCap50', 'An image model can also chat: save here, then talk normally — generation runs as a tool when you ask. No need to generate now.'));
      var imgNoteEl77 = note(body, t('imgNote', 'Stored on this device; sent with each chat run (memory only, never stored on the server) so the assistant can generate with your endpoint. Billed by that provider.'));
      var form = group(body, t('imgOwn', 'Your image endpoint'));
      function fld(label, type, val, ph) {
        var wrap = document.createElement('label'); wrap.className = 'p0-field';
        wrap.innerHTML = '<span class="p0-field-lb">' + esc(label) + '</span>';
        var inp = document.createElement('input');
        inp.className = 'p0-input';
        inp.type = type; inp.value = val || ''; inp.placeholder = ph || '';
        inp.autocomplete = 'off';
        if (type === 'url' || type === 'password') { inp.setAttribute('autocapitalize', 'off'); inp.spellcheck = false; } /* loopnight61 */
        inp.setAttribute('aria-label', label);
        wrap.appendChild(inp); form.appendChild(wrap);
        return inp;
      }
      var ep = fld(t('fEndpoint', 'Endpoint'), 'url', c.endpoint, 'https://…/v1');
      ep.setAttribute('data-img-endpoint', '');
      ep.inputMode = 'url';
      /* loop176: viaProxy existed in the stored config and both
         panel calls honoured it, but no switch could set it — a
         direct-mode CORS failure had no reachable remedy. Same
         switch/copy as the BYOK entry forms, directly under the
         endpoint field; default keeps the stored value (direct for
         every existing config), so nobody's route changes silently.
         Chat-run generation already rides the server either way;
         this switch governs the panel's test/generate calls. */
      var proxyOn176 = !!c.viaProxy;
      var proxyInp176 = switchRow(form, t('proxyT', 'Relay via this site'), t('proxyD', ''), proxyOn176, function (inp) {
        proxyOn176 = inp.checked;
      });
      proxyInp176.setAttribute('data-img-proxy', '');
      var ky = fld(t('fKey', 'Key'), 'password', '', c.key ? '••••' + String(c.key).slice(-4) : '');
      var md = fld(t('fModel', 'Model'), 'text', c.model, ''); md.setAttribute('data-img-model77', ''); md.setAttribute('autocapitalize', 'off'); md.spellcheck = false; md.dir = 'ltr'; /* loopnight61 */
      /* loop177: cfg.size was honoured by imageGenerate (default
         1024x1024) and preserved by collect() since loop176, but no
         control could set it — portrait/landscape generation was
         unreachable. (loop71: self-drawn chips, was a native select);
         '' = provider default size. A stored custom size not in the
         list is kept as its own option so opening the panel and
         saving never silently rewrites it. Size is not part of the
         tested identity (endpoint/key/model/route), so changing it
         does not void the verified status. */
      /* loop71: was the site's one native <select> (system picker,
         banned everywhere else). Self-drawn segmented radio chips
         (p0-seg, retention/send-scroll pattern); sizeSel177 keeps
         the .value/.disabled shape every reader below already uses. */
      var sizeWrap177 = document.createElement('div'); sizeWrap177.className = 'p0-field';
      sizeWrap177.innerHTML = '<span class="p0-field-lb">' + esc(t('imgSize', 'Image size')) + '</span>';
      var sizeSeg71 = document.createElement('div'); sizeSeg71.className = 'p0-seg p0-seg-wrap71';
      sizeSeg71.setAttribute('role', 'radiogroup'); sizeSeg71.setAttribute('data-img-size', '');
      sizeSeg71.setAttribute('aria-label', t('imgSize', 'Image size')); sizeSeg71.dir = 'ltr';
      var sizeOpts177 = ['', '1024x1024', '1536x1024', '1024x1536', '1792x1024', '1024x1792'];
      if (c.size && sizeOpts177.indexOf(c.size) < 0) sizeOpts177.push(String(c.size));
      var sizeBtns71 = [];
      var sizeSel177 = { value: c.size || '' };
      Object.defineProperty(sizeSel177, 'disabled', {
        get: function () { return sizeBtns71.length > 0 && sizeBtns71[0].disabled; },
        set: function (v) { sizeBtns71.forEach(function (b) { b.disabled = !!v; }); },
      });
      var paintSize71 = function () {
        sizeBtns71.forEach(function (b) {
          var on71 = b.getAttribute('data-size71') === sizeSel177.value;
          b.classList.toggle('is-on', on71);
          b.setAttribute('aria-checked', on71 ? 'true' : 'false');
          b.tabIndex = on71 ? 0 : -1;
        });
        if (sizeBtns71.length && !sizeBtns71.some(function (b) { return b.tabIndex === 0; })) sizeBtns71[0].tabIndex = 0;
      };
      sizeOpts177.forEach(function (v) {
        var b = document.createElement('button'); b.type = 'button';
        b.className = 'p0-seg-btn'; b.setAttribute('role', 'radio');
        b.setAttribute('data-size71', v);
        b.textContent = v ? v.replace('x', '×') : (t('fmDefault', 'Default') + ' · 1024×1024');
        b.addEventListener('click', function () { sizeSel177.value = v; paintSize71(); });
        sizeBtns71.push(b); sizeSeg71.appendChild(b);
      });
      paintSize71();
      sizeSeg71.addEventListener('keydown', function (ev) { radioKeys(ev, sizeSeg71); });
      /* removal clears via .value='' (below): repaint chips too */
      var sizeClear71 = sizeSel177;
      Object.defineProperty(sizeSel177, 'value', {
        get: function () { return sizeClear71._v71 || ''; },
        set: function (v) { sizeClear71._v71 = v || ''; paintSize71(); },
      });
      sizeSel177.value = c.size || '';
      sizeWrap177.appendChild(sizeSeg71); form.appendChild(sizeWrap177);
      /* loop77 device (Liam 真机): the panel demanded endpoint+key
         even when a connection was already filled in. With any
         connection (saved reference, reusable chat/account
         connection, or a saved standalone endpoint) the panel is
         model-only: endpoint/key/proxy form hidden by default,
         image models from that connection are tappable chips,
         Save writes the reference. The form only appears when
         there is no connection, or via the separate-endpoint
         toggle below. */
      var reuse77 = null;
      try { reuse77 = window.BwChatCtl && BwChatCtl.reuseChatForImage50 ? BwChatCtl.reuseChatForImage50() : null; } catch (e77) { reuse77 = null; }
      var hasConn77 = !!(c.accountRef || c.localRef || (c.endpoint && c.key) || reuse77);
      var pickNote77 = document.createElement('p'); pickNote77.className = 'p0-note';
      pickNote77.setAttribute('data-img-pickonly77', '');
      pickNote77.textContent = t('imgPickOnly77', 'Reusing the connection you already filled in — just pick an image model, no endpoint or key needed');
      form.insertBefore(pickNote77, form.firstChild);
      /* loop98-imgpick (device: 模型名还要自己写？): direct pick =
         pull the connection's model list and tap. The loop77 chips
         only held cached models already classified image_gen, so a
         never-fetched/stale/opaque-name list left handwriting as the
         only path. Now: whole list cache-first + background fetch,
         image-cap first, cap labels (Auto classification), search,
         tap saves the reference at once; handwriting is a folded
         fallback only. */
      if (!md.value.trim() && reuse77 && reuse77.model) md.value = reuse77.model;
      var capLabels98 = { chat: t('modelCapChat', 'Chat'), vision: t('modelCapVision', 'Vision'),
        tools: t('modelCapTools', 'Tools'), image_gen: t('capImageGen50', 'Image gen'),
        audio_in: t('capAudioIn50', 'Speech in'), audio_out: t('capAudioOut50', 'Speech out'),
        embedding: t('capEmbed50', 'Embedding'), reasoning: t('modelCapReasoning', 'Reasoning'),
        rerank: t('capRerank66', 'Rerank'), video_gen: t('capVideoGen66', 'Video gen'),
        moderation: t('capModeration66', 'Moderation'), longctx: t('modelCapLongCtx', 'Long context') };
      var effCaps98 = function (m) {
        var d = (m && Array.isArray(m.denied)) ? m.denied : [];
        return ((m && Array.isArray(m.caps)) ? m.caps : []).filter(function (x) { return d.indexOf(x) < 0; });
      };
      var listWrap98 = document.createElement('div'); listWrap98.className = 'p0-field p0-imglist98';
      listWrap98.setAttribute('data-img-list98', '');
      var listHead98 = document.createElement('div'); listHead98.className = 'p0-imglist-head98';
      var listLb98 = document.createElement('span'); listLb98.className = 'p0-field-lb';
      listLb98.textContent = t('imgPickList98', 'Tap an image model (image-capable first)');
      var fetchBtn98 = document.createElement('button'); fetchBtn98.type = 'button';
      fetchBtn98.className = 'p0-action p0-imgfetch98'; fetchBtn98.setAttribute('data-img-fetch98', '');
      fetchBtn98.textContent = t('fetchModels', 'Fetch model list');
      listHead98.appendChild(listLb98); listHead98.appendChild(fetchBtn98);
      var search98 = document.createElement('input'); search98.type = 'search';
      search98.className = 'p0-input p0-imgsearch98'; search98.setAttribute('data-img-search98', '');
      search98.placeholder = t('modelSearchPh', 'Search your models');
      search98.setAttribute('aria-label', t('modelSearchPh', 'Search your models'));
      search98.autocomplete = 'off'; search98.setAttribute('autocapitalize', 'off'); search98.spellcheck = false;
      search98.setAttribute('enterkeyhint', 'search'); search98.dir = 'ltr'; /* loop105: keyboard mirror every sibling search carries */
      var listSt98 = document.createElement('p'); listSt98.className = 'p0-note p0-imglist-st98';
      listSt98.setAttribute('data-img-listst98', ''); listSt98.setAttribute('aria-live', 'polite');
      /* loop109: first fetch with no cache was a bare Loading line
         over an empty list, fetch button disabled, no slow exit
         (loop108 registered). Skeleton rows in paintList98 + a
         15s slow line whose retry supersedes the hung fetch
         (gen guard: the stale completion paints nothing). */
      var slowBtn109 = document.createElement('button'); slowBtn109.type = 'button';
      slowBtn109.className = 'p0-action'; slowBtn109.setAttribute('data-img-slow109', '');
      slowBtn109.textContent = t('stateRetry', 'Retry'); slowBtn109.hidden = true;
      slowBtn109.style.minHeight = '48px';
      var slowShown109 = false, slowTimer109 = 0, fetchGen109 = 0;
      var rows98 = document.createElement('div'); rows98.className = 'p0-imgrows98';
      rows98.setAttribute('role', 'radiogroup'); rows98.setAttribute('aria-label', t('fModel', 'Model')); rows98.dir = 'ltr';
      listWrap98.appendChild(listHead98); listWrap98.appendChild(search98);
      listWrap98.appendChild(listSt98); listWrap98.appendChild(slowBtn109); listWrap98.appendChild(rows98); /* loop109 */
      form.insertBefore(listWrap98, sizeWrap177);
      /* handwriting: folded fallback, default hidden in every mode */
      var mdWrap98 = md.closest('.p0-field');
      var manualBtn98 = document.createElement('button'); manualBtn98.type = 'button';
      manualBtn98.className = 'p0-action p0-imgmanual98'; manualBtn98.setAttribute('data-img-manual98', '');
      manualBtn98.textContent = t('imgManual98', 'Not in the list? Type the model name (fallback)');
      manualBtn98.setAttribute('aria-expanded', 'false');
      var manualHint98 = document.createElement('p'); manualHint98.className = 'p0-note';
      manualHint98.textContent = t('imgManualHint98', 'Only type a name when it is missing from the list; then tap Save.');
      manualHint98.hidden = true;
      form.insertBefore(manualBtn98, sizeWrap177);
      form.insertBefore(manualHint98, sizeWrap177);
      form.insertBefore(mdWrap98, sizeWrap177);
      mdWrap98.hidden = true;
      var expandManual98 = function (on98) {
        mdWrap98.hidden = !on98; manualHint98.hidden = !on98;
        manualBtn98.setAttribute('aria-expanded', on98 ? 'true' : 'false');
      };
      manualBtn98.addEventListener('click', function () {
        expandManual98(mdWrap98.hidden);
        if (!mdWrap98.hidden) {
          mdWrap98.scrollIntoView({ block: 'center', behavior: 'auto' }); /* instant: smooth was cancelled by the focus below */
          setTimeout(function () { md.focus({ preventScroll: true }); }, 220);
        }
      });
      var models98 = ((reuse77 && reuse77.allModels) || []).slice();
      var fetchedAt98 = (reuse77 && reuse77.fetchedAt) || 0;
      var listState98 = models98.length ? 'cached' : 'idle';
      var pickSave98 = function (id98) {
        md.value = id98; paintList98();
        if (!imgFormHidden77) return; /* separate/no-conn: fill, Save after endpoint/key */
        var ref98 = refCfg50b();
        var cfg98 = ref98 || collect();
        if (!ref98 && !requireComplete(cfg98)) return;
        if (!imgSaveOrWarn(cfg98, status)) return;
        c = cfg98;
        toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image.'));
        close(); /* picked = saved = back to chat; never forced generation */
      };
      var paintList98 = function () {
        var q98 = foldSearch105(search98.value.trim()); /* loop105 */
        var cur98 = md.value.trim();
        var all98 = models98.slice();
        if (cur98 && !all98.some(function (m) { return m.id === cur98; })) {
          var cm98 = (window.BwByok && BwByok.classifyModelCaps50)
            ? BwByok.classifyModelCaps50(cur98, {}) : { caps: [], denied: [], conf: {} };
          all98.unshift({ id: cur98, caps: cm98.caps || [], denied: cm98.denied || [], conf: cm98.conf || {}, src: cm98.src || {} });
        }
        var score98 = function (m) {
          var e = effCaps98(m);
          return e.indexOf('image_gen') >= 0 ? 0 : !e.length ? 1
            : (e.indexOf('vision') >= 0 || e.indexOf('chat') >= 0) ? 2 : 3;
        };
        all98 = all98.map(function (m, i) { return { m: m, i: i }; })
          .sort(function (x, y) { return score98(x.m) - score98(y.m) || x.i - y.i; })
          .map(function (x) { return x.m; });
        var shown98 = all98.filter(function (m) { return searchHit105(m.id, q98); }); /* loop105: token-AND, was adjacent substring */
        search98.hidden = all98.length <= 6 && !q98; /* loop105: never hide the box while its query still filters */
        rows98.innerHTML = '';
        /* loop116: current model never capped away by score sort. */
        var paint98 = shown98.slice(0, 80);
        var curRow116 = cur98 ? shown98.filter(function (m) { return m.id === cur98; })[0] : null;
        if (curRow116 && paint98.indexOf(curRow116) < 0) paint98.push(curRow116);
        paint98.forEach(function (m) {
          var b = document.createElement('button'); b.type = 'button';
          b.className = 'model-row bw-model-row' + (m.id === cur98 ? ' is-cur' : '');
          b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', m.id === cur98 ? 'true' : 'false');
          b.setAttribute('data-img-pick98', m.id); b.setAttribute('data-model77', m.id);
          var tx = document.createElement('span'); tx.className = 'mr-tx';
          var nm = document.createElement('span'); nm.className = 'mr-name'; nm.textContent = m.id;
          tx.appendChild(nm);
          var chips = document.createElement('span'); chips.className = 'bw-cap-chips';
          var eff = effCaps98(m);
          var shownCaps = eff.length ? eff.slice(0, 5) : ['unknown'];
          shownCaps.forEach(function (cap) {
            var cf = m.conf && typeof m.conf[cap] === 'number' ? m.conf[cap] : null;
            var unc = cf !== null && cf < 0.7;
            var chip = document.createElement('span');
            chip.className = 'bw-cap-chip is-' + cap + (unc ? ' is-uncertain' : '');
            chip.textContent = (cap === 'unknown' ? t('capUnknown50', 'Capability unknown — pick to verify')
              : (capLabels98[cap] || cap)) + (unc ? '?' : '');
            chips.appendChild(chip);
          });
          if (eff.length > 5) {
            var more = document.createElement('span'); more.className = 'bw-cap-chip is-more';
            more.textContent = '+' + (eff.length - 5); chips.appendChild(more);
          }
          tx.appendChild(chips); b.appendChild(tx);
          if (m.id === cur98) {
            var ck = document.createElement('span'); ck.className = 'mr-check'; ck.textContent = '✓';
            b.appendChild(ck);
          }
          b.addEventListener('click', function () { pickSave98(m.id); });
          rows98.appendChild(b);
        });
        if (listState98 === 'loading' && !shown98.length) { /* loop109: skeleton, cached rows stay pickable */
          for (var ski109 = 0; ski109 < 3; ski109++) {
            var skr109 = document.createElement('div');
            skr109.className = 'skl'; skr109.setAttribute('aria-hidden', 'true');
            skr109.style.cssText = 'height:48px;margin-top:8px';
            rows98.appendChild(skr109);
          }
        }
        if (listState98 === 'loading') listSt98.textContent = slowShown109 ? t('stateTimeout', 'This is taking a while — you can retry') : t('loading', 'Loading…'); /* loop109 */
        else if (listState98 === 'fail') listSt98.textContent = tpl(t('imgListFail98', 'Could not fetch the model list: {err}. Retry, or expand the type-it fallback.'), { err: listErr98 });
        else if (!all98.length) listSt98.textContent = t('imgListEmpty98', 'This connection returned an empty model list. Retry, or expand the type-it fallback.');
        else if (!shown98.length) listSt98.textContent = t('searchNone', 'No matches');
        else if (!all98.some(function (m) { return effCaps98(m).indexOf('image_gen') >= 0; }))
          listSt98.textContent = t('imgNoImgCap98', 'No image model was recognised in this list — every model is below with its labels; tap one, or use the type-it fallback.');
        else if (shown98.length > paint98.length)
          listSt98.textContent = tpl(t('modelOwnMore', 'Showing {n} of {total} — search to narrow down.'), { n: paint98.length, total: shown98.length }); /* loop116 */
        else listSt98.textContent = '';
        listSt98.hidden = !listSt98.textContent;
      };
      var listErr98 = '';
      /* loop105: pinyin partial filtered mid-composition and
         Safari's clear-x ('search', not 'input') left the list
         filtered under an empty box -- sibling searches hold
         for compositionend and listen to both (loopnight46/53). */
      var searchComposing105 = false;
      search98.addEventListener('compositionstart', function () { searchComposing105 = true; });
      search98.addEventListener('compositionend', function () { searchComposing105 = false; paintList98(); });
      search98.addEventListener('input', function (e) { if (searchComposing105 || e.isComposing) return; paintList98(); });
      search98.addEventListener('search', function () { if (!searchComposing105) paintList98(); });
      md.addEventListener('input', paintList98);
      var fetchBusy98 = false;
      var fetchList98 = function () {
        if (fetchBusy98) return;
        fetchBusy98 = true; fetchBtn98.disabled = true;
        fetchBtn98.setAttribute('aria-busy', 'true');
        var myGen109 = ++fetchGen109; /* loop109 */
        slowShown109 = false; slowBtn109.hidden = true;
        clearTimeout(slowTimer109);
        slowTimer109 = setTimeout(function () {
          if (myGen109 !== fetchGen109 || listState98 !== 'loading') return;
          slowShown109 = true; slowBtn109.hidden = false; paintList98();
        }, 15000);
        listState98 = 'loading'; paintList98();
        var done98 = function (all) {
          if (myGen109 !== fetchGen109) return; /* loop109: superseded */
          clearTimeout(slowTimer109); slowShown109 = false; slowBtn109.hidden = true;
          fetchBusy98 = false; fetchBtn98.disabled = false;
          fetchBtn98.removeAttribute('aria-busy');
          if (all) { models98 = all; fetchedAt98 = Date.now(); }
          listState98 = models98.length ? 'ok' : 'empty';
          paintList98();
        };
        var fail98 = function (e) {
          if (myGen109 !== fetchGen109) return; /* loop109: superseded */
          clearTimeout(slowTimer109); slowShown109 = false; slowBtn109.hidden = true;
          fetchBusy98 = false; fetchBtn98.disabled = false;
          fetchBtn98.removeAttribute('aria-busy');
          listErr98 = ((e && e.message) || t('p1LoadFail', 'Could not load. Please retry.')).replace(/[。.]+$/, '');
          listState98 = 'fail'; paintList98(); /* cached rows stay pickable */
        };
        if (reuse77 && !ep.value.trim() && !ky.value.trim() && window.BwChatCtl && BwChatCtl.fetchImageModels98) { /* separate mode, fields blank: still the filled connection */
          BwChatCtl.fetchImageModels98().then(function (r) {
            if (!r) { fail98(new Error(t('imgReuseNone50', 'Current chat connection cannot be reused here.'))); return; }
            done98(r.allModels || []);
          }, fail98);
          return;
        }
        /* separate / no-connection / saved standalone: pull from the
           endpoint+key in this form (saved key when field blank) */
        var ep98 = ep.value.trim() || c.endpoint || '';
        var ky98 = ky.value.trim() || c.key || '';
        if (!ep98 || !ky98 || !window.BwByok) {
          clearTimeout(slowTimer109); slowShown109 = false; slowBtn109.hidden = true; /* loop109 */
          fetchBusy98 = false; fetchBtn98.disabled = false;
          fetchBtn98.removeAttribute('aria-busy');
          listErr98 = t('imgMissing', 'Endpoint and key required');
          listState98 = 'fail'; paintList98();
          return;
        }
        BwByok.fetchModelsWithMeta(ep98, BwByok.buildAuthHeaders(ky98, ''), { viaProxy: proxyOn176 })
          .then(function (got) {
            done98(got.list.map(function (id) {
              var m = (got.meta && got.meta[id]) || BwByok.classifyModelCaps50(id, {});
              return { id: id, caps: m.caps || [], denied: m.denied || [], conf: m.conf || {}, src: m.src || {} };
            }));
          }, fail98);
      };
      fetchBtn98.addEventListener('click', fetchList98);
      slowBtn109.addEventListener('click', function () { /* loop109: supersede the hung fetch */
        fetchBusy98 = false; fetchList98();
      });
      paintList98();
      var connEls77 = [ep.closest('.p0-field'), proxyInp176.closest('.p0-row'), ky.closest('.p0-field')].filter(Boolean);
      connEls77.forEach(function (el77) { el77.setAttribute('data-img-conn77', ''); });
      var sepWrap77 = document.createElement('div'); sepWrap77.className = 'p0-actions';
      var sepBtn77 = document.createElement('button'); sepBtn77.type = 'button';
      sepBtn77.className = 'p0-action'; sepBtn77.setAttribute('data-img-separate77', '');
      sepBtn77.textContent = t('imgSeparate77', 'Use a separate endpoint and key');
      sepWrap77.appendChild(sepBtn77); form.appendChild(sepWrap77);
      var formHead77 = form.previousElementSibling;
      var applyConnHidden77 = function (hidden77) {
        imgFormHidden77 = !!hidden77;
        /* loop78: the toggle label must say where it goes next —
           it kept reading 单独填接口和钥匙 while the form was open. */
        sepBtn77.textContent = imgFormHidden77 ? t('imgSeparate77', 'Use a separate endpoint and key') : t('imgPickBack78', 'Back to pick-model only');
        sepBtn77.setAttribute('aria-expanded', imgFormHidden77 ? 'false' : 'true');
        connEls77.forEach(function (el77) { el77.hidden = imgFormHidden77; });
        pickNote77.hidden = !imgFormHidden77;
        sepWrap77.hidden = !hasConn77;
        if (imgNoteEl77) imgNoteEl77.hidden = imgFormHidden77;
        if (formHead77 && formHead77.classList.contains('p0-group'))
          formHead77.textContent = imgFormHidden77 ? t('fModel', 'Model') : t('imgOwn', 'Your image endpoint');
        if (typeof reuseBtn77 !== 'undefined' && reuseBtn77) reuseBtn77.hidden = imgFormHidden77;
      };
      sepBtn77.addEventListener('click', function () {
        applyConnHidden77(!imgFormHidden77);
        if (!imgFormHidden77) focusEndpoint();
      });
      applyConnHidden77(hasConn77);
      /* loop98-imgpick: cache-first paint above; pull the live list in
         the background (weak loading, panel never blocked). Fresh
         cache (<10 min) skips the pull; refetch button always works. */
      if (hasConn77 && (!models98.length || Date.now() - fetchedAt98 > 600000)) fetchList98();
      /* loop77 device: top row must not read 未配置·接入接口 when a
         filled connection is already reusable — model pick only. */
      if (hasConn77 && !(c.accountRef || c.localRef || (c.endpoint && c.key))) {
        var ownSt77 = ownRow77.querySelector('.p0-row-st');
        if (ownSt77) ownSt77.textContent = t('imgReuse50', 'Reuse current chat connection') + (md.value.trim() ? ' · ' + md.value.trim() : '');
      }
      var status = document.createElement('p'); status.className = 'p0-note';
      function collect() {
        /* loop76 paste fold mirror (quoted/NAME=/Authorization: key,
           quoted model, bare-host endpoint gets https like loop75
           server; endpoint otherwise verbatim so verified-status
           comparison above stays honest). */
        /* loop77: same next-shape fold as bwKey75/bwBase76 (export /
           JSON label / x-api-key: / <…> / markdown link / fullwidth
           punctuation / zero-width; bare localhost gets http). */
        var ep76 = ep.value.replace(/[​-‍⁠﻿]/g, '').trim().replace(/^[^\s]*?\((https?:\/\/[^)\s]+)\)$/, '$1').replace(/^<([^<>]+)>$/, '$1').replace(/^export\s+/i, '').replace(/^["']?(?:base[_-]?url|api[_-]?base|endpoint|url)["']?\s*[:=]\s*/i, '').replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '').replace(/[！-～]/g, function (ch) { return String.fromCharCode(ch.charCodeAt(0) - 0xfee0); }).replace(/\s+/g, '').replace(/^["'`]+|["'`,;]+$/g, '').replace(/[。．，；]+$/, '');
        if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?([/?#]|$)/i.test(ep76)) ep76 = 'http://' + ep76;
        else if (/^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?([/?#]|$)/i.test(ep76)) ep76 = 'https://' + ep76;
        var ky77 = (ky.value || '').replace(/[​-‍⁠﻿]/g, '').trim().replace(/^export\s+/i, '').replace(/^["']?(?:x-api-key|api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|key)["']?\s*[:=]\s*/i, '').replace(/^authorization\s*:\s*/i, '').replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '').replace(/^\s*Bearer\s+/i, '').replace(/\s+/g, '').replace(/^["'`]+|["'`,;]+$/g, '');
        if (/^<[^<>]+>$/.test(ky77) || /^\([^()]+\)$/.test(ky77)) ky77 = ky77.slice(1, -1).replace(/^["'`]+|["'`,;]+$/g, '');
        var n = { endpoint: ep76, key: ky77 || c.key || '',
          model: md.value.replace(/[​-‍⁠﻿]/g, '').trim().replace(/^export\s+/i, '').replace(/^["']?(?:model(?:[_-]?(?:id|name))?)["']?\s*[:=]\s*/i, '').replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '').trim().replace(/[,;，。]+$/, '').trim().replace(/^["'`]+|["'`]+$/g, '').replace(/[,;，。]+$/, '').trim(), viaProxy: proxyOn176, status: c.status || '' };
        /* loop176: collect() rebuilt the config from four fields,
           silently dropping size/testedAt/verifiedAt on every save
           (and the panel wrote testedAt while readers check
           verifiedAt, so the verified stamp never rode anywhere).
           Carry them; a verified status belongs to the exact
           endpoint/key/model/route that was tested. */
        if (sizeSel177.value) n.size = sizeSel177.value; /* loop177: the select is the source; '' clears to default */
        if (n.endpoint !== (c.endpoint || '') || n.key !== (c.key || '') || n.model !== (c.model || '') || n.viaProxy !== !!c.viaProxy) {
          n.status = '';
        } else {
          if (c.testedAt) n.testedAt = c.testedAt;
          if (c.verifiedAt) n.verifiedAt = c.verifiedAt;
        }
        return n;
      }
      function missingField(n) {
        return !n.endpoint ? ep : !n.key ? ky : !n.model ? md : null;
      }
      function requireComplete(n) {
        var missing = missingField(n);
        if (!missing) return true;
        if (missing === md) expandManual98(true); /* loop98-imgpick */
        status.textContent = t('imgMissing', 'Endpoint and key required');
        missing.scrollIntoView({ block: 'center', behavior: scrollBehavior() }); /* loopnight54 */
        setTimeout(function () { missing.focus({ preventScroll: true }); }, 220);
        return false;
      }
      var actions = document.createElement('div'); actions.className = 'p0-actions';
      form.appendChild(actions);
      function action(label, primary, onClick, container) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'p0-action' + (primary ? ' is-primary' : '');
        b.textContent = label;
        b.addEventListener('click', onClick);
        (container || actions).appendChild(b);
        return b;
      }
      /* loop175: test/generate had no busy state — double taps
         stacked calls (generation is billed per call) and raced
         each other's status/config writes; a late completion also
         resurrected a config the user had since removed or edited
         in another panel instance. One flight at a time, all four
         actions disabled meanwhile, and completion only writes the
         stored config if it still is the config that was tested. */
      var imgBusy175 = false, imgBtns175 = [];
      function imgSetBusy175(v) {
        imgBusy175 = v;
        imgBtns175.forEach(function (b) { b.disabled = v; });
        status.setAttribute('aria-busy', v ? 'true' : 'false');
      }
      function imgStill175(n) {
        var s = imgCfg();
        /* loop50-api: reference-shaped configs compare by reference. */
        if (n.localRef || n.accountRef)
          return (s.localRef || '') === (n.localRef || '') && !!s.accountRef === !!n.accountRef
            && (s.model || '') === (n.model || '');
        return s.endpoint === n.endpoint && s.key === n.key && (s.model || '') === (n.model || '') && !!s.viaProxy === !!n.viaProxy;
      }
      /* loop50-api: when the saved image config reuses the chat/account
         connection and the endpoint/key fields are blank, test and
         optional-generate run on that reference — the old collect()
         dropped the reference and demanded endpoint+key again, the
         exact refill-one-API-five-times flow. Typing an endpoint or
         key still means a separate connection (collect path). */
      function refCfg50b() {
        if (!md.value.trim()) return null;
        if (!imgFormHidden77 && (ep.value.trim() || ky.value.trim())) return null;
        /* loop77 device: model-only save/test/generate on the
           already-filled connection, reference only. */
        if (imgFormHidden77 && !c.localRef && !c.accountRef && !(c.endpoint && c.key) && reuse77) {
          var r77 = reuse77.accountRef
            ? { accountRef: true, model: md.value.trim(), auto: false }
            : { localRef: reuse77.localRef, model: md.value.trim(), auto: false };
          if (sizeSel177.value) r77.size = sizeSel177.value;
          return r77;
        }
        if (c.localRef) { var r = { localRef: c.localRef, model: md.value.trim(), auto: !!c.auto }; if (sizeSel177.value) r.size = sizeSel177.value; return r; }
        if (c.accountRef) { var a = { accountRef: true, model: md.value.trim(), auto: !!c.auto }; if (sizeSel177.value) a.size = sizeSel177.value; return a; }
        return null;
      }
      /* loop176: a direct-mode network failure carries its remedy
         inline (BYOK-form parity) — one tap turns the relay on,
         saves, and retries the free test; for billed generation it
         only enables+saves, so re-spending stays the user's tap. */
      var imgErrBtn176 = document.createElement('button');
      imgErrBtn176.type = 'button'; imgErrBtn176.className = 'p0-action';
      imgErrBtn176.hidden = true; imgErrBtn176.setAttribute('data-img-err-act', '');
      function imgShowErr176(prefix, e, retryFn, autoRetry) {
        status.textContent = prefix + ': ' + ((e && e.message) || '');
        if (e && e.kind === 'net' && !proxyOn176 && retryFn) {
          imgErrBtn176.textContent = autoRetry ? t('proxyRetry', 'Turn on relay via this site and retry') : t('proxyT', 'Relay via this site');
          imgErrBtn176.hidden = false;
          imgErrBtn176.onclick = function () {
            proxyOn176 = true; proxyInp176.checked = true;
            proxyInp176.setAttribute('aria-checked', 'true');
            imgErrBtn176.hidden = true;
            if (autoRetry) retryFn();
            else {
              var n = collect();
              if (imgSaveOrWarn(n, status)) { c = n; status.textContent = imgStatusLabel(); }
            }
          };
        } else imgErrBtn176.hidden = true;
      }
      /* loopcont50: Save is the primary, complete action — saving
         returns to chat; generation is optional, never forced.
         Saving an unchanged config no longer voids its verified
         status (collect() already scopes status to identity). */
      imgBtns175.push(action(t('imgSave', 'Save'), true, function () {
        if (imgBusy175) return;
        /* loopcont51: saving an account-reference config (model only) */
        if (c.localRef && !ep.value.trim() && !ky.value.trim() && md.value.trim()) { /* loop50-api: typed endpoint = separate connection, never silently dropped */
          var cfg52l = { localRef: c.localRef, model: md.value.trim(), auto: !!c.auto };
          if (sizeSel177.value) cfg52l.size = sizeSel177.value;
          if (!imgSaveOrWarn(cfg52l, status)) return;
          c = cfg52l;
          toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image.'));
          close();
          return;
        }
        if (c.accountRef && !ep.value.trim() && !ky.value.trim() && md.value.trim()) {
          var cfg51b = { accountRef: true, model: md.value.trim(), auto: !!c.auto };
          if (sizeSel177.value) cfg51b.size = sizeSel177.value;
          if (!imgSaveOrWarn(cfg51b, status)) return;
          c = cfg51b;
          toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image.'));
          close();
          return;
        }
        var refSave77 = imgFormHidden77 ? refCfg50b() : null;
        if (refSave77) {
          if (!imgSaveOrWarn(refSave77, status)) return;
          c = refSave77;
          toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image.'));
          close();
          return;
        }
        var n = collect();
        if (!requireComplete(n)) return;
        if (!imgSaveOrWarn(n, status)) return;
        c = n;
        toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image — or use this model for chat too.'));
        close();
      }));
      imgBtns175.push(action(t('imgUseChat50', 'Use this model for chat too'), false, function () {
        if (imgBusy175) return;
        /* loopcont52a: reference configs need no endpoint/key
           re-entry; failure says so instead of silent nothing. */
        if (((c.accountRef || c.localRef) || (imgFormHidden77 && reuse77 && !(c.endpoint && c.key))) && md.value.trim()) {
          var ref52 = (imgFormHidden77 && !c.accountRef && !c.localRef && !(c.endpoint && c.key) && reuse77)
            ? (reuse77.accountRef ? { accountRef: true, model: md.value.trim(), auto: false } : { localRef: reuse77.localRef, model: md.value.trim(), auto: false })
            : c.accountRef
            ? { accountRef: true, model: md.value.trim(), auto: !!c.auto }
            : { localRef: c.localRef, model: md.value.trim(), auto: !!c.auto };
          if (sizeSel177.value) ref52.size = sizeSel177.value;
          if (!imgSaveOrWarn(ref52, status)) return;
          c = ref52;
          var use52 = window.BwChatCtl && BwChatCtl.useImageAsChat50 ? BwChatCtl.useImageAsChat50(ref52) : false;
          if (use52 === 'pure') close(); /* loop50-api-auto: pure image model saved as image tool only; agent toast said so */
          else if (use52) {
            toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image — or use this model for chat too.'));
            close();
          } else status.textContent = t('imgReuseNone50', 'Current chat connection cannot be reused here (needs an https endpoint + key).');
          return;
        }
        var n = collect();
        if (!requireComplete(n)) return;
        if (!imgSaveOrWarn(n, status)) return;
        c = n;
        var use52b = window.BwChatCtl && BwChatCtl.useImageAsChat50 ? BwChatCtl.useImageAsChat50(n) : false;
        if (use52b === 'pure') close(); /* loop50-api-auto: see above */
        else if (use52b) {
          toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image — or use this model for chat too.'));
          close();
        } else status.textContent = t('imgReuseNone50', 'Current chat connection cannot be reused here (needs an https endpoint + key).');
      }));
      var reuseBtn77 = action(t('imgReuse50', 'Reuse current chat connection'), false, function () {
        var r = window.BwChatCtl && BwChatCtl.reuseChatForImage50 ? BwChatCtl.reuseChatForImage50() : null;
        if (!r) { status.textContent = t('imgReuseNone50', 'Current chat connection cannot be reused here (needs an https endpoint + key).'); return; }
        /* loopcont51 P1-2: account-saved connection reuses by reference;
           the key is resolved server-side per run, never copied here.
           No recognised image model yet: keep the model field editable
           and save the reference with whatever model is typed. */
        if (r.accountRef) {
          var m51 = r.model || md.value.trim();
          if (m51) md.value = m51;
          if (!m51) { status.textContent = t('imgPickFromList98', 'Pick an image model from the list above — tap one and it saves.'); fetchList98(); listWrap98.scrollIntoView({ block: 'center', behavior: scrollBehavior() }); return; }
          var cfg51 = { accountRef: true, model: m51, auto: false };
          if (sizeSel177.value) cfg51.size = sizeSel177.value;
          if (!imgSaveOrWarn(cfg51, status)) return;
          c = cfg51;
          /* loopcont52a: reuse is complete in one tap — back to chat */
          toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image.'));
          close();
          return;
        }
        /* loopcont52a: local reuse saves a reference in one tap;
           the key is never copied into this form. No recognised
           image model: keep the field editable, say so, then Save. */
        if (r.localRef) {
          var m52 = r.model || md.value.trim();
          if (!m52) {
            ep.value = r.endpoint || '';
            status.textContent = t('imgPickFromList98', 'Pick an image model from the list above — tap one and it saves.');
            fetchList98(); listWrap98.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
            c = { localRef: r.localRef, model: '', auto: false };
            return;
          }
          var cfg52r = { localRef: r.localRef, model: m52, auto: false };
          if (sizeSel177.value) cfg52r.size = sizeSel177.value;
          if (!imgSaveOrWarn(cfg52r, status)) return;
          c = cfg52r;
          toast(t('imgSavedChat50', 'Saved. Back in chat, just ask for an image.'));
          close();
          return;
        }
        ep.value = r.endpoint; ky.value = r.key;
        if (r.model) md.value = r.model;
        status.textContent = r.model ? t('imgReuseOk50', 'Filled from your chat connection — check the model, then Save.')
          : t('imgReusePick50', 'Endpoint + key filled. No image model was recognised — pick one from the list above (or expand the type-it fallback), then Save.');
      });
      imgBtns175.push(reuseBtn77);
      reuseBtn77.hidden = imgFormHidden77;
      var doImgTest176 = function () {
        if (imgBusy175) return;
        var n = refCfg50b() || collect();
        if (n.accountRef) { status.textContent = t('imgRefTryChat50b', 'This image model reuses your account connection — no key to re-enter here. Close this panel and ask in chat to generate.'); return; }
        if (!n.localRef && !requireComplete(n)) return;
        if (!imgSaveOrWarn(n, status)) return; /* loopnight50 */
        c = n;
        status.textContent = '…';
        imgSetBusy175(true);
        imgErrBtn176.hidden = true;
        (window.BwChatCtl ? window.BwChatCtl.imageTest(n) : Promise.reject(new Error(t('imgFailed', 'Test failed')))).then(function () {
          imgSetBusy175(false);
          if (!imgStill175(n)) return;
          if (!n.localRef) { n.status = 'ready'; n.testedAt = Date.now(); n.verifiedAt = n.testedAt; }
          if (!imgSaveOrWarn(n, status)) return;
          c = n;
          status.textContent = t('imgReady', 'Ready');
        }, function (e) {
          imgSetBusy175(false);
          if (!imgStill175(n)) return;
          if (!n.localRef) n.status = 'failed';
          imgSave(n); c = n;
          imgShowErr176(t('imgFailed', 'Test failed'), e, doImgTest176, true);
        });
      };
      imgBtns175.push(action(t('imgTest', 'Test connection'), false, doImgTest176));
      var prompt = fld(t('imgPrompt', 'Prompt'), 'text', '', '');
      var imgBox = document.createElement('div');
      var genActions = document.createElement('div'); genActions.className = 'p0-actions';
      form.appendChild(genActions);
      var doImgGen176 = function () {
        if (imgBusy175) return;
        var n = refCfg50b() || collect();
        if (n.accountRef) { status.textContent = t('imgRefTryChat50b', 'This image model reuses your account connection — no key to re-enter here. Close this panel and ask in chat to generate.'); return; }
        if (!n.localRef && !requireComplete(n)) return;
        if (!prompt.value.trim()) {
          status.textContent = t('imgPrompt', 'Prompt');
          prompt.scrollIntoView({ block: 'center', behavior: scrollBehavior() });
          setTimeout(function () { prompt.focus({ preventScroll: true }); }, 220);
          return;
        }
        if (!imgSaveOrWarn(n, status)) return; /* loopnight50 */
        c = n;
        status.textContent = '…'; imgBox.innerHTML = ''; imgErrBtn176.hidden = true;
        imgSetBusy175(true);
        (window.BwChatCtl ? window.BwChatCtl.imageGenerate(n, prompt.value.trim()) : Promise.reject(new Error(t('imgGenFailed', 'Generation failed')))).then(function (r) {
          imgSetBusy175(false);
          /* loop175: the paid image is always shown; the stored
             config is only re-claimed Ready if it is still this one. */
          if (imgStill175(n)) { if (!n.localRef) n.status = 'ready'; imgSave(n); c = n; }
          var im = document.createElement('img');
          im.alt = prompt.value.trim(); im.decoding = 'async'; /* loopnight83 */
          im.setAttribute('referrerpolicy', 'no-referrer'); /* loop177: cardImgEl parity; some hosts refuse hotlink referers */
          im.style.cssText = 'width:100%;border-radius:16px;display:block';
          /* loopnight51: Ready was claimed before the image loaded;
             a broken src read Ready over a broken icon. Ready only
             on load, honest failure on error. */
          im.addEventListener('load', function () { status.textContent = t('imgReady', 'Ready'); });
          /* loop177: generation already succeeded (and was billed) —
             only the returned URL failed to load, yet the panel said
             "Generation failed" and dropped the one path to the paid
             picture. Honest load-failure card: open the original URL
             (in-app browser first, per link rules) or retry loading
             the same URL — never a silent re-generation/re-charge. */
          im.addEventListener('error', function () {
            im.remove();
            status.textContent = t('imgLoadFailed', 'The image was generated but could not be loaded here.');
            var card177 = document.createElement('div'); card177.setAttribute('data-img-loadfail', '');
            var acts177 = document.createElement('div'); acts177.className = 'p0-actions';
            if (/^https:\/\//i.test(r.src)) {
              var open177 = document.createElement('a');
              open177.className = 'p0-action is-primary'; open177.href = r.src;
              open177.target = '_blank'; open177.rel = 'noopener noreferrer';
              open177.textContent = t('imgOpenOriginal', 'Open original');
              /* loop113: honour the in-app-browser-first promise above;
                 modifier/middle keep the native href. */
              open177.addEventListener('click', function (ev) {
                if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
                if (window.BwOpenInBrowser) { ev.preventDefault(); window.BwOpenInBrowser(r.src); }
              });
              acts177.appendChild(open177);
            }
            var retry177 = document.createElement('button');
            retry177.type = 'button'; retry177.className = 'p0-action';
            retry177.textContent = t('retryB', 'Retry');
            retry177.addEventListener('click', function () {
              card177.remove(); status.textContent = '…';
              im.src = r.src; imgBox.appendChild(im);
            });
            acts177.appendChild(retry177);
            card177.appendChild(acts177); imgBox.appendChild(card177);
          });
          im.src = r.src;
          /* loopnight104: the generated picture could not be
             enlarged/saved/shared — same shared viewer as chat. */
          im.style.cursor = 'zoom-in'; im.tabIndex = 0; im.setAttribute('role', 'button');
          im.setAttribute('aria-label', prompt.value.trim());
          var openGen104 = function () {
            if (window.BwUi && BwUi.openImage) BwUi.openImage([{ src: r.src, alt: prompt.value.trim(), name: prompt.value.trim() }], 0);
            else if (window.BwImgFallback150) BwImgFallback150(r.src, prompt.value.trim()); /* loop150 */
          };
          im.addEventListener('click', openGen104);
          im.addEventListener('keydown', function (e) {
            if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openGen104(); } /* loop121 */
          });
          imgBox.appendChild(im);
        }, function (e) {
          imgSetBusy175(false);
          imgShowErr176(t('imgGenFailed', 'Generation failed'), e, doImgGen176, false);
        });
      };
      imgBtns175.push(action(t('imgGenOptional50', 'Optional: try one now'), false, doImgGen176, genActions));
      imgBtns175.push(action(t('xaRemove', 'Remove'), false, function () {
        if (imgBusy175) return;
        /* loopnight50: a removal that never lands resurrects the
           key on reload — say so instead of clearing the form. */
        if (!imgSaveOrWarn({}, status)) return;
        c = {}; ep.value = ''; ky.value = ''; md.value = ''; expandManual98(false); paintList98(); /* loop98-imgpick */
        hasConn77 = !!reuse77; applyConnHidden77(hasConn77); /* loop77 device */
        proxyOn176 = false; proxyInp176.checked = false; sizeSel177.value = ''; /* loop177 */
        proxyInp176.setAttribute('aria-checked', 'false'); imgErrBtn176.hidden = true;
        status.textContent = imgStatusLabel();
      }, genActions));
      imgBtns175.push(proxyInp176); /* loop176: route locked mid-flight too */
      imgBtns175.push(sizeSel177); /* loop177: size locked mid-flight too */
      body.appendChild(status);
      body.appendChild(imgErrBtn176);
      body.appendChild(imgBox);
    });
  }

  /* loop-continue B: auto-compression save state, module-level.
     loopnight52: closing/backgrounding inside the 350ms debounce
     lost the account-side sync — flush on hide, bound once here
     instead of per openGen() render. */
  var cmpSaveT = 0, cmpPending = null, cmpGen159 = 0;
  function cmpFlushShared() {
    if (!cmpPending) return;
    var body = cmpPending; cmpPending = null;
    var gen159 = cmpGen159;
    clearTimeout(cmpSaveT); cmpSaveT = 0;
    var doCmp159 = function () {
      if (gen159 !== cmpGen159) return Promise.resolve();
      return apiJson('/agent/four/prefs', { method: 'POST', body: { compact: body } });
    };
    doCmp159().catch(function () {
      if (!document.hidden) errRetry159(t('extSaveFailed', "Couldn't save. Please try again."), doCmp159);
    });
  }
  function cmpSaveShared(patch) {
    cmpGen159++; /* loop159 */
    var next = window.BwChatCtl ? BwChatCtl.setCompactPrefs(patch) : patch;
    cmpPending = next;
    clearTimeout(cmpSaveT);
    cmpSaveT = setTimeout(cmpFlushShared, 350);
    return next;
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden) cmpFlushShared(); });
  window.addEventListener('pagehide', cmpFlushShared);
  function openGen() {
    panelName134s = 'gen'; /* loop135s */
    open(t('panelGen', 'Generation & context'), function (body) {
      var snap = window.BwChatCtl ? BwChatCtl.snapshot() : {};
      var c1 = group(body, t('p0GrpModel', 'Model'));
      row(c1, snap.provider || t('panelMyApi', 'My API'), snap.model || '', nav('my-api'));
      row(c1, t('ctxIncluded', 'Messages included'), String(snap.included || 0) + ' / ' + String(snap.msgCount || 0), null);
      var c2 = group(body, t('panelGen', 'Generation & context'));
      [['temp', t('genTemp', 'Temperature'), '0.7'], ['topP', t('genTopP', 'Top P'), '0.9'], ['maxTok', t('fMaxTok', 'Max reply tokens'), ''], ['ctxLen', t('fCtxLen', 'Context length'), '']].forEach(function (f) {
        var wrap = document.createElement('label'); wrap.className = 'p0-row';
        wrap.innerHTML = '<span class="p0-row-lb">' + esc(f[1]) + '</span>';
        var inp = document.createElement('input'); inp.type = 'number'; inp.step = 'any'; inp.placeholder = f[2]; inp.setAttribute('inputmode', 'decimal'); /* loopnight53: numeric keypad, not full keyboard */
        if (f[0] === 'ctxLen') { inp.min = '1024'; inp.max = '16777216'; inp.step = '1024'; }
        inp.value = snap[f[0]] == null ? '' : snap[f[0]]; inp.style.cssText = 'width:110px;min-height:44px;text-align:right;background:transparent;border:0;color:inherit;font:inherit';
        inp.addEventListener('change', function () { var patch = {}; patch[f[0]] = inp.value === '' ? '' : Number(inp.value); if (window.BwChatCtl) { BwChatCtl.setGen(patch); var snap99 = BwChatCtl.snapshot(); inp.value = snap99[f[0]] == null ? '' : snap99[f[0]]; } }); /* loopnight99: show the normalized value that will actually be sent */
        wrap.appendChild(inp); c2.appendChild(wrap);
        if (f[0] === 'ctxLen') {
          // loopnight3: context limit editable any time here (not
          // only in the key form) — log slider to 2M + number,
          // saved immediately on input, blank follows the model.
          var sWrap = document.createElement('div'); sWrap.className = 'p0-row';
          var range = document.createElement('input'); range.type = 'range';
          range.min = '10'; range.max = '21'; range.step = '0.01';
          range.setAttribute('aria-label', f[1]);
          range.style.cssText = 'flex:1;min-height:48px;accent-color:var(--ink)';
          var cur = Number(inp.value) || 131072;
          range.value = String(Math.log2(Math.min(2097152, Math.max(1024, cur))));
          range.addEventListener('input', function () {
            var v = Math.round(Math.pow(2, Number(range.value)) / 1024) * 1024;
            inp.value = String(v);
            if (window.BwChatCtl) BwChatCtl.setGen({ ctxLen: v });
          });
          inp.addEventListener('input', function () {
            /* loopnight99: per-keystroke saves armed ctxLen=1/13/131 while
               typing 131072 (compaction + 100% meter on a half-typed
               number). The slider still saves live; the number saves on
               change (the generic handler above). */
            var v = Number(inp.value) || 0;
            if (v >= 1024) range.value = String(Math.log2(Math.min(2097152, v)));
          });
          sWrap.appendChild(range); c2.appendChild(sWrap);
        }
      });
      /* loopnight4: auto-compression controls — switch + trigger
         percent + live estimate + manual compress. Saving is
         immediate on device (send path) and account (prefs API). */
      var c3 = group(body, t('cmpT', 'Context auto-compression'));
      /* loop-continue B: cmp state lives at module level and the
         hide listeners bind once (cmpSaveShared above) — this render
         used to add a fresh document visibilitychange + window
         pagehide pair on every open, leaking closures forever. */
      var cmpSave = cmpSaveShared;
      switchRow(c3, t('cmpT', 'Context auto-compression'), t('cmpSub', ''),
        snap.cmpOn !== false, function (inp) { cmpSave({ on: inp.checked }); });
      (function () {
        var wrap = document.createElement('div'); wrap.className = 'p0-row';
        wrap.appendChild(featTx(t('cmpPct', 'Trigger at'), ''));
        var range = document.createElement('input'); range.type = 'range';
        range.min = '50'; range.max = '95'; range.step = '1';
        range.value = String(snap.cmpPct || 80);
        range.setAttribute('aria-label', t('cmpPct', 'Trigger at'));
        range.style.cssText = 'flex:1;min-height:48px;accent-color:var(--ink)';
        var val = document.createElement('span'); val.className = 'p0-row-st';
        val.textContent = (Number(range.value) / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 }); /* loop81 percent shape */
        range.addEventListener('input', function () {
          val.textContent = (Number(range.value) / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 });
          cmpSave({ pct: Number(range.value) });
        });
        wrap.appendChild(range); wrap.appendChild(val); c3.appendChild(wrap);
      })();
      row(c3, snap.cmpCtx > 0
        ? tpl(t('cmpStatus', 'About {est} / {ctx} now · {n} compressed'), { est: snap.cmpEst || 0, ctx: snap.cmpCtx, n: snap.cmpCount || 0 })
        : tpl(t('cmpStatusNoCtx', 'About {est} now · set a context length to enable auto-compression'), { est: snap.cmpEst || 0 }), '', null);
      row(c3, t('cmpNow', 'Compress now'), '', function () {
        if (!window.BwChatCtl) return;
        BwChatCtl.compactNow().then(function (r) {
          if (r === 'short') toast(t('cmpShort', 'Not much to compress yet.'));
          else if (r === true) { close(); }
        });
      });
      row(c2, t('genReset', 'Reset defaults'), '', function () { if (window.BwChatCtl) BwChatCtl.setGen({ temp: '', topP: '', maxTok: '', ctxLen: '' }); openGen(); });
      row(c2, t('ctxClearHere', 'Clear context from here'), '', function () { if (window.BwChatCtl && BwChatCtl.clearContextHere()) close(); });
      note(body, t('genOwnNote', 'Applies to your own API only; blank sends nothing.'));
    });
  }

  /* loopnight4: data retention — per-category period (7/30/90/
     forever), occupancy shown, preview before any clean, important
     data defaults forever. Same user-choice rule as compression
     and the interest profile: sensible default, changeable, off =
     forever. */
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
  function fmtBytes(n) {
    if (n == null || n === '') return '—'; /* loop100 */
    n = Number(n);
    if (!isFinite(n) || n < 0) return '—'; /* loop100: unknown size claimed '0 B' in the retention sentence */
    if (n < 1024) return Math.floor(n) + ' B'; /* loopnight39: boundary promotion + GB */
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1023.95 && i < 3) { v /= 1024; i++; }
    return v.toLocaleString(document.documentElement.lang || undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ' + u[i]; /* loop81: decimal point */
  }
  var RET_CATS = [
    ['cache', 'retCache', 'Cache', 'retCacheSub'],
    ['feed', 'retFeed', 'Feed signals', 'retFeedSub'],
    ['temp', 'retTemp', 'Temporary', 'retTempSub'],
    ['artifacts', 'retArtifacts', 'Artifacts', 'retArtifactsSub'],
    ['logs', 'retLogs', 'Logs', 'retLogsSub'],
    ['backups', 'retBackups', 'Backups', 'retBackupsSub'],
  ];
  /* loopnight62: radiogroup arrows select like native radios
     (RTL mirrored, Home/End); used by both p0 segs. */
  function radioKeys(ev, seg) {
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return;
    var items = Array.prototype.slice.call(seg.querySelectorAll('[role="radio"]')).filter(function (x) { return !x.disabled; });
    var i = items.indexOf(document.activeElement);
    if (i < 0 || !items.length) return;
    ev.preventDefault();
    var rtl = document.documentElement.dir === 'rtl';
    var fwd = ev.key === 'ArrowDown' || ((ev.key === 'ArrowRight') !== rtl);
    var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
      : (i + (fwd ? 1 : -1) + items.length) % items.length;
    items[next].focus({ preventScroll: true });
    items[next].click();
  }
  function openRetention() {
    panelName134s = 'retention'; open(t('retT', 'Data retention'), function (body) {
      note(body, t('retSub', 'Pick how long each kind is kept. Important data defaults to forever; preview before cleaning.'));
      var host = document.createElement('div');
      body.appendChild(host);
      var loading = group(host, t('retT', 'Data retention'));
      host.setAttribute('aria-busy', 'true'); /* loopnight90: bare … row, no busy/status */
      skel110(loading, openRetention); /* loop110 */
      var retFocus = null; /* loopnight62: seg click re-renders; keep focus on the same seg */
      var retSeq = 0; /* loopnight80: rapid seg clicks raced POST->GET renders; older GET painted stale days + stole focus */
      var retChain126 = Promise.resolve(); /* loop126: seq only guarded paint — POSTs could land out of order and the earlier click won server-side. Serialize seg/clean writes. */
      function cnt126(v) { var n = Math.floor(Number(v)); return isFinite(n) && n > 0 ? n : 0; } /* loop126: negative/float counts printed raw */
      function render(j) {
        host.innerHTML = '';
        host.removeAttribute('aria-busy'); /* loop110: busy outlived the load */
        if (!j || !j.cats) {
          var c0 = group(host, t('retT', 'Data retention'));
          row(c0, t('p1LoadFail', 'Could not load. Please retry.'), '', openRetention);
          return;
        }
        RET_CATS.forEach(function (def) {
          var cat = def[0], info = j.cats[cat] || {};
          var card = group(host, t(def[1], def[2]));
          infoRow(card, tpl(t('retUsage', '{n} items · {size}'), { n: cnt126(info.count), size: fmtBytes(info.bytes) }),
            t(def[3], ''), '', null);
          var wrap = document.createElement('div'); wrap.className = 'p0-row p0-feat-row';
          var seg = document.createElement('div'); seg.className = 'p0-seg'; seg.setAttribute('role', 'radiogroup');
          seg.setAttribute('aria-label', t(def[1], def[2]));
          [7, 30, 90, 0].forEach(function (d) {
            var b = document.createElement('button'); b.type = 'button';
            b.className = 'p0-seg-btn' + (info.days === d ? ' is-on' : '');
            b.textContent = d === 0 ? t('retForever', 'Forever') : tpl(t('retDays', '{n} days'), { n: d });
            b.setAttribute('role', 'radio');
            b.setAttribute('aria-checked', info.days === d ? 'true' : 'false');
            b.tabIndex = info.days === d ? 0 : -1; /* loopnight62 roving radio */
            b.setAttribute('data-ret-cat', cat); b.setAttribute('data-ret-days', String(d));
            b.addEventListener('click', function () {
              var myFocus = cat + ':' + d; retFocus = myFocus; /* loopnight62 */
              var seq = ++retSeq;
              var patch = { retention: {} }; patch.retention[cat] = d;
              retChain126 = retChain126.then(function () { return apiJson('/agent/four/prefs', { method: 'POST', body: patch }); })
                .then(function () { return apiJson('/agent/four/retention'); })
                .then(function (j) { if (seq !== retSeq || !host.isConnected) return; render(j); var p2 = myFocus.split(':'); if (retFocus === myFocus) retFocus = null; var nb2 = host.querySelector('[data-ret-cat="' + p2[0] + '"][data-ret-days="' + p2[1] + '"]'); if (nb2) nb2.focus({ preventScroll: true }); }) /* loopnight62/80 */
                .catch(function () { if (seq === retSeq) toast(t('p1LoadFail', 'Could not load. Please retry.'), { err: true }); });
              retChain126.catch(function () {}); /* loop126: keep the chain alive after a refusal */
            });
            seg.appendChild(b);
          });
          /* loopnight62: a stored period outside the offered set must
             not strand the group outside the tab order. */
          var segBtns = Array.prototype.slice.call(seg.querySelectorAll('.p0-seg-btn'));
          if (segBtns.length && !segBtns.some(function (x) { return x.tabIndex === 0; })) segBtns[0].tabIndex = 0;
          seg.addEventListener('keydown', function (ev) { radioKeys(ev, seg); }); /* loopnight62 */
          wrap.appendChild(seg); card.appendChild(wrap);
          if (cnt126(info.dueCount) > 0) {
            infoRow(card, tpl(t('retDue', '{n} expired · {size}'), { n: cnt126(info.dueCount) + (info.dueTruncated ? '+' : ''), size: fmtBytes(info.dueBytes) }), /* loop126: capped due is not exact */
              (info.preview || []).slice(0, 5).map(function (x) { return x.title; }).filter(Boolean).join(' · '), '', function () {
                var titles126 = (info.preview || []).map(function (x) { return x.title; }).filter(Boolean);
                var list = titles126.join('\n');
                /* loop126: preview carries 30 titles; confirming
                   5000 while seeing 30 unnamed the rest. Name the
                   remainder in the same confirm. */
                var rest126 = cnt126(info.dueCount) - titles126.length;
                if (rest126 > 0) list += (list ? '\n' : '') + '… +' + rest126 + (info.dueTruncated ? '+' : '');
                var doClean = function () {
                  var cleanSeq = ++retSeq; /* loopnight80: clean render must not lose to an older seg GET */
                  retChain126 = retChain126.then(function () { return apiJson('/agent/four/retention/clean', { method: 'POST', body: { cat: cat, cutoff: info.cutoff || null } }); }) /* loop126: clean what was previewed */
                    .then(function (r) {
                      if (cleanSeq !== retSeq || !host.isConnected) return;
                      toast(tpl(t('retCleaned', 'Cleaned {n} items'),
                        { n: cnt126(r.cleaned && r.cleaned[cat]) }));
                      render(r);
                    })
                    .catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doClean); }); /* loop159: confirm + preview cutoff already settled */
                  retChain126.catch(function () {});
                };
                if (window.BwUi && BwUi.confirm) {
                  BwUi.confirm({ title: t('retPreviewTitle', 'These will be cleaned'),
                    body: list, danger: true, confirmLabel: t('retClean', 'Clean expired') })
                    .then(function (ok) { if (ok) doClean(); });
                } else if (window.confirm(t('retPreviewTitle', 'These will be cleaned') + (list ? '\n\n' + list : ''))) doClean(); /* loopnight91: was unconfirmed clean */
              });
          }
        });
        var c9 = group(host, t('retProfile', 'Interest profile'));
        infoRow(c9, t('retProfile', 'Interest profile'), t('retProfileSub', ''), '', function () {
          goClose(!!(window.BwFour && BwFour.open), function () { BwFour.open('feed'); }); /* loop-continue B */
        });
        note(host, t('retNote', 'Platform-side retention is managed by the platform. Account, orders, memory and your files are kept forever by default.'));
      }
      /* loopnight62 focus restore (render body above ends here) */
      var renderWithFocus = function (j) {
        render(j);
        if (retFocus) {
          var parts = retFocus.split(':'); retFocus = null;
          var nb = host.querySelector('[data-ret-cat="' + parts[0] + '"][data-ret-days="' + parts[1] + '"]');
          if (nb) nb.focus({ preventScroll: true });
        }
      };
      var loadSeq = ++retSeq;
      apiJson('/agent/four/retention').then(function (j) { if (loadSeq === retSeq && host.isConnected) renderWithFocus(j); })
        .catch(function () { if (loadSeq === retSeq && host.isConnected) renderWithFocus(null); });
    });
  }

  var shareRevokeBusy127 = {}; /* loop127 */
  function openShares() {
    panelName134s = 'shares'; open(t('panelShares', 'My share links'), function (body) {
      var card = group(body, t('panelShares', 'My share links'));
      skel110(card, function () { swrDrop('/agent/share'); openShares(); }); /* loop110: drop evicts the hung SWR flight, reopen really refetches */
      card.setAttribute('aria-busy', 'true');
      /* track1: share titles are account data — memory-only SWR,
         cached rows paint instantly, never localStorage. */
      var applyShares = function (j) {
        /* loopnight80: body is shared across panels — a stale shares
           answer appended its "showing n" note into whatever panel
           replaced it. Detached card = dead panel, paint nothing. */
        if (!card.isConnected) return;
        card.removeAttribute('aria-busy'); /* loop110 */
        if (!j) {
          card.innerHTML = '';
          row(card, t('p1LoadFail', 'Could not load. Please retry.'), '', openShares);
          return;
        }
        card.innerHTML = '';
        var list = (j && (j.shares || j.items || j.list)) || [];
        var total127 = (j && typeof j.total === 'number' && j.total > list.length) ? j.total : list.length; /* loop127 */
        if (!list.length) { row(card, t('p0ShareEmpty', 'No share links yet.'), '', null); return; }
        var shareShown92 = applyShares._shown92 || shareShown134s || 30; /* loopnight92 + loop134s */
        list.slice(0, shareShown92).forEach(function (sh) {
          var id = sh.id || sh.shareId || '';
          var name = bwCut(sh.title || id, 48);
          var dead = !!(sh.revoked || sh.expired);
          var status = sh.revoked ? t('shareRevoked', 'Link revoked')
            : sh.expired ? t('shareExpiredT', 'Link no longer valid')
            : (function () { var d = bwTs102(sh.expiresAt); return (sh.expiresAt && !isNaN(d.getTime())) /* loop102 */ ? d.toLocaleString(document.documentElement.lang || undefined, Object.assign({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }, d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {})) : ''; /* loop80 cross-year expiry */ })(); /* loopnight88: expiry today vs tomorrow was ambiguous */
          var shareRow127 = row(card, name, status, dead ? null : function () {
            if (shareRevokeBusy127[id]) return; /* loop127: double-tap stacked confirms + second revoke 404 read as failure */
            var askRevoke = (window.BwUi && BwUi.confirm) ? BwUi.confirm({
              title: t('shareRevoke', 'Revoke link') + '：' + name,
              body: tpl(t('dcShareBody', 'Anyone with “{name}” will lose access immediately. This cannot be undone.'), { name: name }),
              danger: true, confirmLabel: t('shareRevoke', 'Revoke link'),
            }) : Promise.resolve(window.confirm(t('shareRevoke', 'Revoke link') + '：' + name)); /* loopnight91 */
            askRevoke.then(function (ok) {
              if (!ok || shareRevokeBusy127[id]) return;
              /* loop159: confirm already given — retry revokes only,
                 no re-confirm; busy guard covers double-tap. */
              var doRevoke159 = function () {
                if (shareRevokeBusy127[id]) return Promise.resolve();
                shareRevokeBusy127[id] = 1;
                return apiJson('/agent/share/' + encodeURIComponent(id) + '/revoke', { method: 'POST', body: {} }) /* loopnight45: bare fetch had no deadline/csrf */
                  .then(function () { swrDrop('/agent/share'); openShares(); }) /* track1 */
                  .catch(function () { errRetry159(t('shareFail', 'Sharing failed, please try again'), doRevoke159); })
                  .then(function () { delete shareRevokeBusy127[id]; }); /* loop127 */
              };
              doRevoke159();
            });
          });
          /* loop127: a live link can be copied again from the list —
             losing the dialog used to force a duplicate create. */
          if (!dead && (sh.path || sh.token)) {
            var copy127 = document.createElement('button');
            copy127.type = 'button'; copy127.className = 'btn sm';
            copy127.textContent = t('shareCopy', 'Copy link');
            copy127.addEventListener('click', function () {
              var url127 = location.origin + (sh.path || ('/share/' + sh.token));
              var done127 = function () { toast(t('shareCopied', 'Copied')); };
              var man127 = window.BwManualCopy || (window.BwUi && BwUi.manualCopy); /* loop107 */
              var fail127 = function () { toast(t('copyFailed', 'Copy failed'), man127 ? { err: true, actionLabel: t('manualCopyB', 'Copy manually'), onAction: function () { man127(url127); } } : { err: true }); }; /* loop146 */
              /* loop107: without ui.js a rejected/absent clipboard went
                 straight to failure although the textarea path every
                 other face falls back to would have copied. */
              var legacy127 = function () {
                var ta = document.createElement('textarea');
                ta.value = url127; ta.readOnly = true;
                ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
                var prevFocus = document.activeElement;
                document.body.appendChild(ta); ta.focus({ preventScroll: true }); ta.select();
                try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
                var okCopy = false;
                try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
                ta.remove();
                try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {}
                if (okCopy) done127(); else fail127();
              };
              if (window.BwUi && BwUi.copyText) BwUi.copyText(url127).then(done127, fail127);
              else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url127).then(done127, legacy127);
              else legacy127();
            });
            card.appendChild(copy127);
          }
        });
        /* loopnight92: shares past 30 were counted but could
           never be seen or revoked from here. Page them in. */
        var oldMore92 = body.querySelector('.p0-share-more');
        if (oldMore92) oldMore92.remove();
        var oldNote116 = body.querySelector('.p0-share-shown116');
        if (oldNote116) oldNote116.remove(); /* loop116: SWR double-apply stacked the note */
        if (list.length > shareShown92) {
          var more = document.createElement('button'); more.type = 'button';
          more.className = 'btn sm p0-share-more';
          more.textContent = tpl(t('dcShowing', 'Showing {n} of {total}'), { n: shareShown92, total: total127 }) /* loop127 */
            + ' · ' + t('loadMore', 'Load more');
          more.addEventListener('click', function () {
            applyShares._shown92 = shareShown92 + 30; shareShown134s = applyShares._shown92; /* loop134s */
            applyShares(j);
            var nb = body.querySelector('.p0-share-more');
            if (nb) nb.focus({ preventScroll: true });
          });
          card.appendChild(more); /* loop116: in-card, above the static note */
        } else if (total127 > list.length) {
          var shownNote116 = note(card, tpl(t('dcShowing', 'Showing {n} of {total}'), { n: list.length, total: total127 })); /* loop127 */
          shownNote116.className += ' p0-share-shown116'; /* loop116 */
        }
      };
      swrGet('/agent/share', applyShares, false).then(applyShares);
      note(body, t('dcShareNote', 'Tap a link to review revoking it. Nothing is revoked until you confirm.'));
    });
  }
  function bind(id, fn) {
    var el = document.getElementById(id);
    if (!el || el.dataset.p0Bound) return;
    el.dataset.p0Bound = '1';
    el.addEventListener('click', function () {
      var panel = document.getElementById('agAttachPanel');
      if (panel) panel.hidden = true;
      var attach = document.getElementById('agAttach');
      if (attach) attach.setAttribute('aria-expanded', 'false');
      fn();
    });
  }
  function init() {
    /* U10 P1: one settings entry name, one destination. Top gear,
       drawer 设置 and the "+" panel 设置 all open this overview;
       the account center is reached from its own drawer account
       row / the account row inside, never via a 设置 label. */
    bind('agPanelSettings', openSettings);
    bind('agSetBtn', openSettings);
    bind('agDrawerSettings', openSettings);
    bind('agPanelToolStatus', openToolStatus); bind('agPanelPermStatus', openPermStatus); bind('agPanelGen', openGen); bind('agPanelShares', openShares);
    /* Account-center 功能设置 direct row lands here:
       /agent?settings=overview opens the overview at the top and
       strips the parameter so a refresh never re-opens it. */
    try {
      var q = new URLSearchParams(String(window.location.search || ''));
      if (q.get('settings') === 'overview') {
        q.delete('settings');
        var rest = q.toString();
        if (window.history && window.history.replaceState) {
          window.history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + (window.location.hash || ''));
        }
        openSettings();
      }
    } catch (e) { /* a deep link must never break page init */ }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
  window.BwP0 = { openConnect: openConnect, openAppSettings: openAppSettings, openImage: openImage, openSettings: openSettings, openToolStatus: openToolStatus, openPermStatus: openPermStatus, openGen: openGen, openShares: openShares, openRetention: openRetention, close: close, _open: open, _group: group, _row: row, _note: note, _pendingCount: pendingCount, _permState: permState, _permLabel: permLabel, _delegate: delegate, _t: t };
})();
