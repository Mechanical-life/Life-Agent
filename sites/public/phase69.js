/* BotWork Phase 6-9 surfaces (2026-12-13): enterprise team,
 * device+cloud dispatch with offline queue, artifacts panel.
 * Telegram management moved to the bot; entries live in My Space.
 * Self-drawn SVG icons, no emoji, links stay in-app. */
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
        if (!res.ok) { var e = new Error((j && j.error) || ('http_' + res.status)); e.code = j && j.error; e.status = res.status; throw e; } /* loopnight107 */
        if (j == null) throw new Error('empty_response'); /* loopcont35: write empty body is not success either */
        return j;
      });
    }).catch(function (e) {
      if (method === 'GET' && (opts._try34 || 0) < 2 && !(e && e._r34) && !(e && e.name === 'AbortError') && !(e && e.message === 'empty_response') && !/^http_\d+$/.test((e && e.message) || ''))
        return new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); }).then(function () { return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 })).catch(function (e34) { e34._r34 = 1; throw e34; }); });
      throw e;
    });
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
  // U6: role enum through the existing spRole dictionary keys
  // (same mapping as spaces.js); unknown roles stay raw.
  function roleLabel(role) {
    return t({ owner: 'spRoleOwner', admin: 'spRoleAdmin', editor: 'spRoleEditor', viewer: 'spRoleViewer', member: 'spRoleMember' }[role] || '', role);
  }
  // U7: enum values (kind/status/tier/...) through dictionary keys;
  // unknown values stay raw, never invented.
  function enumLabel(map, v) {
    if (v == null || v === '') return '';
    return t(map[v] || '', String(v));
  }


  /* ---------- offline queue + device identity (Phase 8) ---------- */
  /* loopnight21: the offline queue was device-global — queued writes
     (team/artifact payloads) replayed under the NEXT account to sign
     in on this browser. Shard per account; claim the legacy queue
     only when the boot marker does not name another account. */
  var QUEUE_KEY = (function () {
    var uid = String(window.BW_USER || '');
    if (!/^\d+$/.test(uid)) return 'bw-p69-offline-queue@anon';
    var k = 'bw-p69-offline-queue@u' + uid;
    try {
      var foreign = window.BwAcct ? !!BwAcct.markForeign
        : !!(localStorage.getItem('bw-acct-v1') && localStorage.getItem('bw-acct-v1') !== 'u' + uid);
      if (localStorage.getItem(k) == null && !foreign) {
        var legacy = localStorage.getItem('bw-p69-offline-queue');
        if (legacy != null) { localStorage.setItem(k, legacy); localStorage.removeItem('bw-p69-offline-queue'); }
      }
    } catch (e) {}
    return k;
  })();
  var DEVICE_KEY = 'bw-p69-device-id';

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
        else if (typeof drawer !== 'undefined' && drawer && bodyEl && !editingIn(bodyEl)) render(true);
      },
      onFail: function () {
        if (typeof renderGen !== 'undefined' && genAtCall !== renderGen) return; /* loopnight80: stale fail tail on current tab */
        if (typeof drawer === 'undefined' || !drawer || !bodyEl) return;
        if (bodyEl.querySelector('.bw-stale-fail')) return;
        var tail = el('div', 'bw-stale-fail');
        tail.appendChild(el('p', 'p69-meta', t('p1LoadFail', 'Could not load. Please retry.')));
        var rb = el('button', 'p69-btn', t('aoRetry', 'Retry')); rb.type = 'button';
        rb.addEventListener('click', function () { tail.remove(); render(true); });
        tail.appendChild(rb);
        bodyEl.appendChild(tail);
      } });
  }
  function deviceId() {
    try {
      var v = localStorage.getItem(DEVICE_KEY);
      if (!v) {
        /* loopnight37: device id keys server-side device rows — crypto suffix. */
        var rb = ''; try { var ra = new Uint8Array(8); crypto.getRandomValues(ra); for (var ri = 0; ri < ra.length; ri++) rb += ra[ri].toString(36).padStart(2, '0'); } catch (e2) { rb = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); }
        v = 'dev-' + rb + Date.now().toString(36);
        localStorage.setItem(DEVICE_KEY, v);
      }
      return v;
    } catch (e) { return 'dev-web-session'; }
  }
  var QUEUE_MAX = 50;
  function queueRead() {
    try {
      var raw = JSON.parse(localStorage.getItem(QUEUE_KEY) || '[]');
      if (!Array.isArray(raw)) return [];
      // Normalize legacy items ({path,body,at}) in place: they gain
      // an id + state instead of being dropped by the upgrade.
      return raw.filter(function (x) { return x && x.path; }).map(function (x) {
        return {
          id: x.id || (x.body && x.body.clientId) || ('q' + (x.at || Date.now()).toString(36) + Math.random().toString(36).slice(2, 8)),
          path: x.path, body: x.body || {}, at: x.at || Date.now(),
          state: x.state === 'failed' ? 'failed' : 'queued',
          attempts: x.attempts || 0, lastError: x.lastError || '', retryAt: 0, /* loopnight107: backoff is session-local; a reload retries at once */
        };
      });
    } catch (e) { return []; }
  }
  function queueWrite(q) {
    // No slice(): silently discarding the newest item while
    // toasting "saved offline" was the P0. Full/failed writes are
    // reported to the caller, which keeps the form intact.
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); return true; } catch (e) { return false; }
  }
  function queuePush(path, body, id) {
    var q = queueRead();
    var existing = q.find(function (x) { return x.id === id; });
    if (existing) return existing;
    if (q.length >= QUEUE_MAX) {
      toast(t('p69QueueFull', 'Offline queue is full. Sync or delete queued items first — nothing was saved.'), { err: true });
      return null;
    }
    var item = { id: id, path: path, body: body, at: Date.now(), state: 'queued', attempts: 0, lastError: '' };
    q.push(item);
    if (!queueWrite(q)) {
      toast(t('p69QueueFull', 'Offline queue is full. Sync or delete queued items first — nothing was saved.'), { err: true });
      return null;
    }
    toast(t('p69QueuedOffline', 'Saved offline; will sync when back online'));
    return item;
  }
  var syncing = false;
  var queueTimer107 = 0;
  /* loopnight107: any server error body (502 runtime_offline, 429,
     5xx) carried e.code, so queueSync marked the head FAILED and
     apiQueued refused to queue at all — a transient blip parked
     the whole offline queue behind a manual retry, and an online
     submit during the blip was lost instead of queued. Transient
     classes stay queued and auto-retry with backoff (cap 60s,
     park failed only after 8 attempts); real refusals (other 4xx)
     still park at once with retry/delete. */
  function queueTransient107(e) {
    if (!e || !e.status) return true;
    if (e.status === 408 || e.status === 429 || (e.status >= 500 && e.status <= 599)) return true;
    return e.code === 'runtime_offline' || e.code === 'rate_limited';
  }
  function queueSync() {
    if (syncing || !navigator.onLine) return;
    var q = queueRead();
    var item = q[0]; // strict order: only the head syncs
    if (!item || item.state === 'failed') return; // failed head waits for retry/delete
    syncing = true;
    api(item.path, { method: 'POST', body: item.body }).then(function () {
      queueWrite(queueRead().filter(function (x) { return x.id !== item.id; }));
      syncing = false;
      toast(t('p69Synced', 'Offline item synced'));
      if (drawer) render();
      queueSync();
    }).catch(function (e) {
      syncing = false;
      var cur = queueRead();
      var mine = null;
      cur.forEach(function (x) { if (x.id === item.id) mine = x; });
      if (!mine) return;
      mine.attempts = (mine.attempts || 0) + 1;
      mine.lastError = String((e && e.code) || '');
      if (queueTransient107(e) && mine.attempts < 8) {
        queueWrite(cur);
        var wait = Math.min(60000, 2000 * Math.pow(2, Math.min(5, mine.attempts - 1)));
        if (queueTimer107) clearTimeout(queueTimer107);
        queueTimer107 = setTimeout(function () { queueTimer107 = 0; queueSync(); }, wait);
        return;
      }
      // Server refused it (or transient retries exhausted): keep the
      // item visible as failed with the reason and a retry/delete
      // path — never delete it silently and never loop on it.
      mine.state = 'failed';
      queueWrite(cur);
      toast(t('p69QueueItemFailed', 'A queued item was rejected and kept below for retry or delete.'), { err: true });
      if (drawer) render();
    });
  }
  function apiQueued(path, body) {
    // One id per submission, minted before the first attempt and
    // carried in the body as clientId: if the response is lost
    // after the server created the row, the queued retry presents
    // the same clientId and the server returns the existing row
    // instead of creating a duplicate.
    /* loopnight37: clientId is the offline-retry dedupe key — crypto suffix. */
    var qs = ''; try { var qa = new Uint8Array(8); crypto.getRandomValues(qa); for (var qi = 0; qi < qa.length; qi++) qs += qa[qi].toString(36).padStart(2, '0'); } catch (e) { qs = Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6); }
    var id = 'q' + Date.now().toString(36) + qs;
    var payload = Object.assign({}, body, { clientId: id });
    if (!navigator.onLine) {
      var item = queuePush(path, payload, id);
      return Promise.resolve(item ? { queued: true, id: id } : { queued: false, error: 'queue_full' });
    }
    return api(path, { method: 'POST', body: payload }).catch(function (e) {
      if (queueTransient107(e)) { /* loopnight107: was !e.code — a 502 body threw instead of queueing */
        var item2 = queuePush(path, payload, id);
        return item2 ? { queued: true, id: id } : { queued: false, error: 'queue_full' };
      }
      throw e;
    });
  }
  window.addEventListener('online', queueSync);
  /* loopnight52: an online event fired while hidden (or swallowed
     by the WebView) left the offline queue unsynced until the next
     network change. Returning to the foreground retries too;
     queueSync is single-flight and order-preserving. */
  document.addEventListener('visibilitychange', function () { if (!document.hidden) queueSync(); });
  /* loopnight70: an offline queue frozen into bfcache restored
     without an online/visibility signal and never synced. */
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) queueSync(); });
  function registerDevice() {
    return api('/agent/hosted/devices', {
      method: 'POST',
      body: { deviceId: deviceId(), name: navigator.platform || 'web', kind: window.BW_USER ? 'app-web' : 'web' },
    }).catch(function () { /* offline: retried on next open */ });
  }
  function notifyLocal(title, text) {
    /* loopnight81: Android Chrome/WebView throws on the Notification
       constructor ("Illegal constructor") even with permission
       granted, so an enabled notification silently degraded to an
       in-page toast. The service-worker registration is the Android
       path; constructor stays the desktop fallback, toast last. */
    if ('Notification' in window && Notification.permission === 'granted') {
      var fallback = function () {
        try { new Notification(title, { body: text || '' }); return true; }
        catch (e) { toast(title + (text ? ' · ' + text : '')); return false; }
      };
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
        navigator.serviceWorker.getRegistration().then(function (reg) {
          if (reg && reg.showNotification) {
            return reg.showNotification(title, { body: text || '', tag: 'bw-device' });
          }
          return fallback();
        }).catch(fallback);
        return true;
      }
      return fallback();
    }
    toast(title + (text ? ' · ' + text : ''));
    return false;
  }

  var ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="3" y="4" width="18" height="14" rx="3"/><path d="M3 9h18M8 21h8"/></svg>';
  var css = [
    '.p69-scrim{position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.35)}',
    '.p69-drawer{position:fixed;top:0;right:0;bottom:0;width:min(480px,94vw);z-index:91;background:var(--bg-soft,var(--card,#fff));color:var(--ink,#111);box-shadow:-16px 0 48px rgba(0,0,0,.32);border-inline-start:1px solid var(--line,#ddd);display:flex;flex-direction:column}',
    '[dir=rtl] .p69-drawer{right:auto;left:0}',
    '.p69-hd{display:flex;align-items:center;gap:8px;padding:14px 16px 6px}',
    '.p69-hd h2{font-size:19px;font-weight:700;letter-spacing:-.01em;margin:0;flex:1}',
    '.p69-tabs{display:flex;gap:6px;padding:8px 16px 0;flex-wrap:wrap}',
    '.p69-tab{border:1px solid var(--line,#ddd);background:var(--chip,transparent);color:var(--ink-2,inherit);border-radius:999px;padding:7px 14px;cursor:pointer;font-size:13px;font-weight:600;min-height:48px;transition:background .18s,color .18s}',
    '.p69-tab.on{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p69-body{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:14px 16px calc(120px + env(safe-area-inset-bottom,0px));flex:1;scroll-padding-bottom:120px}',
    '.p69-card{border:1px solid var(--line,#e3e3e3);border-radius:18px;padding:14px 16px;margin:10px 0;background:var(--card,#fff);box-shadow:0 1px 2px rgba(0,0,0,.04)}',
    '.p69-card-t{font-weight:650;font-size:15px;line-height:1.45}',
    '.p69-meta{font-size:12px;opacity:.72;margin-top:3px;white-space:pre-wrap;word-break:break-word}',
    '.p69-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:center}',
    '.p69-btn{border:1px solid var(--line,#ddd);background:var(--chip,transparent);color:inherit;border-radius:999px;padding:7px 14px;cursor:pointer;font-size:13px;font-weight:600;min-height:48px}',
    '.p69-btn.primary{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p69-btn:disabled{opacity:.5}',
    '.p69-inp{width:100%;box-sizing:border-box;border:1px solid var(--line,#ddd);border-radius:14px;padding:11px 13px;background:var(--field,transparent);color:inherit;margin:5px 0;font-size:14px;outline:none}',
    '.p69-sec{font-size:12px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--ink-3,inherit);margin:20px 2px 6px}',
    '#agAttachPanel{padding-bottom:calc(20px + env(safe-area-inset-bottom,0px));scroll-padding-bottom:24px}',
  '.p69-drawer input,.p69-drawer select,.p69-drawer textarea{max-width:100%}','@media (max-width:720px){.p69-drawer{width:100%;border-inline-start:0}}',].join('');
  var style = el('style'); style.textContent = css; document.head.appendChild(style);

  var drawer = null, bodyEl = null, titleEl = null, curTab = 'team';
  var TABS = [['team', 'p69Team'], ['device', 'p69Device'], ['artifacts', 'p69Artifacts']];
  var a11yRelease = null, syncTabs = null;
  function closeDrawer() { renderGen++; if (drawer) { /* loopnight80: in-flight paints die with the drawer */ if (a11yRelease) { a11yRelease(); a11yRelease = null; } drawer.remove(); drawer = null; bodyEl = null; } }
  function openDrawer(tab) {
    if (tab === 'telegram') { if (window.BwSpaces) BwSpaces.open(); return; }
    curTab = ['team', 'device', 'artifacts'].indexOf(tab) >= 0 ? tab : 'team';
    registerDevice();
    queueSync();
    if (!drawer) {
      var scrim = el('div', 'p69-scrim'); scrim.addEventListener('click', closeDrawer);
      var panel = el('section', 'p69-drawer');
      var hd = el('div', 'p69-hd');
      titleEl = el('h2', '', ''); titleEl.id = 'p69Title'; titleEl.tabIndex = -1; // B07 retry focus target (B06 id kept)
      var close = el('button', 'p69-btn', t('p1Close', 'Close'));
      close.addEventListener('click', closeDrawer);
      hd.append(titleEl, close);
      var tabs = el('div', 'p69-tabs');
      TABS.forEach(function (pair) {
        var b = el('button', 'p69-tab', t(pair[1], pair[0]));
        b.dataset.tab = pair[0];
        b.addEventListener('click', function () { curTab = pair[0]; render(); });
        tabs.appendChild(b);
      });
      bodyEl = el('div', 'p69-body');
      panel.append(hd, tabs, bodyEl);
      drawer = el('div'); drawer.append(scrim, panel);
      document.body.appendChild(drawer);
      drawer._tabs = tabs;
      if (window.BwUi && BwUi.tablistA11y) syncTabs = BwUi.tablistA11y(tabs, bodyEl, 'p69');
      if (window.BwUi && BwUi.dialogA11y) a11yRelease = BwUi.dialogA11y(panel, { labelledBy: 'p69Title', close: closeDrawer });
    }
    render();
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
    var fb = el('div', 'p69-meta');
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
  /* loop134s: the drawer tabs froze while open -- org members/
     seats/usage, device last-seen/revocation, the offline queue
     settling and artifacts a task produced never landed until a
     tab switch or reopen, and remove/revoke/delete buttons stayed
     live on rows already changed elsewhere. Same contract as
     loop133: 30s visible-only while the drawer is open (closed =
     zero requests), one GET for the current tab, repaint only on
     signature change with scroll kept (render(true)), failed leg
     = unknown. Defers while focus is in the list, a confirm/pick
     sheet is open, or any field differs from its painted baseline
     (new-org name, artifact title/kind/content drafts). Poll
     truth drops the tab's SWR entry before repainting, so the
     repaint cannot paint the older cached copy (SWR inside its
     ttl returns cache with no background refresh). The device
     signature also carries the local queue + online state, which
     settle without any server row changing. */
  var sig134s = {}, poll134sBusy = false;
  /* loop134s-sig-begin */
  function sigTeam134s(j) {
    return JSON.stringify(((j && j.orgs) || []).map(function (o) { o = o || {};
      var u = o.usage || {};
      return [o.id || '', o.name || '', o.myRole || '', o.seatsUsed || 0, o.seats || 0,
        u.monthCredits || 0, u.monthRuns || 0, o.budgetCapCredits || 0,
        o.budgetEnforced ? 1 : 0, o.retentionDays == null ? '' : o.retentionDays,
        (o.members || []).map(function (m) { m = m || {};
          return [m.userId || 0, m.displayName || '', m.email || '', m.role || '']; })]; }));
  }
  function sigDevice134s(j, queue, online) {
    return JSON.stringify([
      ((j && j.devices) || []).map(function (d) { d = d || {};
        return [d.id || '', d.name || '', d.kind || '', d.lastSeen || 0]; }),
      (queue || []).map(function (x) { x = x || {};
        return [x.id || '', x.path || '', x.state || '', (x.body && x.body.title) || '', x.attempts || 0,
          x.lastError || '', x.at || 0]; }),
      online ? 1 : 0]);
  }
  function sigArtifacts134s(j) {
    return JSON.stringify(((j && j.artifacts) || []).map(function (a) { a = a || {};
      return [a.id || '', a.title || '', a.kind || '', a.updatedAt || 0, a.content || '']; }));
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
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return true; /* loop136s */
    var ae = document.activeElement;
    if (ae && bodyEl && bodyEl.contains(ae)
      && /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae.tagName || '')) return true;
    return fields134s().some(function (x) {
      return x._base134s === undefined || x._base134s !== fieldVal134s(x);
    });
  }
  function poll134sTick() {
    if (document.hidden || poll134sBusy || !drawer || !bodyEl) return;
    if (bodyEl.getAttribute('aria-busy') === 'true') return;
    if (blocked134s()) return;
    var tab134s = curTab, gen134s = renderGen;
    var path134s = { team: '/agent/hosted/orgs', device: '/agent/hosted/devices',
      artifacts: '/agent/hosted/artifacts' }[tab134s];
    if (!path134s) return;
    poll134sBusy = true;
    api(path134s).catch(function () { return null; }).then(function (j) {
      if (!drawer || !bodyEl || curTab !== tab134s || renderGen !== gen134s) return;
      if (!j || document.hidden || blocked134s()) return;
      var sig = tab134s === 'team' ? sigTeam134s(j)
        : tab134s === 'device' ? sigDevice134s(j, queueRead(), navigator.onLine)
        : sigArtifacts134s(j);
      if (sig === sig134s[tab134s]) return;
      apiDrop(path134s);
      render(true);
    }).catch(function () { /* keep rows; next tick retries */ })
      .then(function () { poll134sBusy = false; });
  }
  setInterval(poll134sTick, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) poll134sTick();
  });
  window.addEventListener('online', poll134sTick);
  function retryRender() {
    focusTitleOnLoad = true;
    render();
    var card = bodyEl && bodyEl.querySelector('.bw-state');
    if (card && card.focus) card.focus({ preventScroll: true });
  }
  function render(keep) {
    if (!drawer || !bodyEl) return;
    var keepScroll = keep ? bodyEl.scrollTop : 0; /* track1 */
    var titles = { team: 'p69Team', device: 'p69Device', artifacts: 'p69Artifacts' };
    titleEl.textContent = t(titles[curTab], curTab);
    drawer._tabs.querySelectorAll('.p69-tab').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === curTab);
    });
    if (syncTabs) syncTabs(curTab); // B06 tablist sync, preserved in rebase
    var gen = ++renderGen, tab = curTab;
    bodyEl.setAttribute('aria-busy', 'true');
    /* track1: background refresh keeps paint + scroll. */
    var hasPaint = keep && bodyEl.children.length && !bodyEl.querySelector('.bw-state');
    if (!hasPaint) bodyEl.replaceChildren(stateNode('loading', t('stateLoading', 'Loading…'), retryRender, 4));
    var fn = { team: renderTeam, device: renderDevice, artifacts: renderArtifacts }[curTab];
    Promise.resolve().then(function () { return fn(gen); }).then(function () { /* loopnight78 sync-throw settle, see phase45 render */
      if (!bodyEl || gen !== renderGen || tab !== curTab) return;
      bodyEl.setAttribute('aria-busy', 'false');
      paint134s(); /* loop134s */
      if (keep) bodyEl.scrollTop = keepScroll;
      if (focusTitleOnLoad) { focusTitleOnLoad = false; if (titleEl.focus) titleEl.focus({ preventScroll: true }); }
    }).catch(function () {
      if (!bodyEl || gen !== renderGen || tab !== curTab) return; // stale: never overwrite newer tab
      bodyEl.setAttribute('aria-busy', 'false');
      sig134s[tab] = null; /* loop134s: error/stale face, next good poll repaints */
      if (hasPaint) return; /* track1: old rows stay */
      bodyEl.replaceChildren(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), retryRender));
      if (focusTitleOnLoad) {
        var card = bodyEl.querySelector('.bw-state');
        if (card && card.focus) card.focus({ preventScroll: true });
      }
    });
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
    var b = el('button', 'p69-btn' + (cls ? ' ' + cls : ''), label);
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
  function card(title, meta) {
    var c = el('div', 'p69-card');
    c.appendChild(el('div', 'p69-card-t', title));
    if (meta) c.appendChild(el('div', 'p69-meta', meta));
    return c;
  }
  function input(ph, type) {
    var i = el('input', 'p69-inp'); i.placeholder = ph; if (ph) i.setAttribute('aria-label', ph); if (type) i.type = type; return i; // U5
  }
  /* Custom bottom-sheet picker (BwUi.pickField, shared with My Space);
   * never a native <select>. If ui.js failed to load, the self-drawn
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
  function select(options, value, title) {
    var opts = options.map(function (o) { return { value: o[0], label: o[1] }; });
    if (window.BwUi && BwUi.pickField) {
      return BwUi.pickField({ options: opts, value: value, title: title || '', className: 'p69-inp' });
    }
    return pickFallback(opts, value, title || '', 'p69-inp');
  }

  /* Telegram group/channel management moved to the Telegram bot
   * (2026-12-13): no web/app panel, no shortcut entries, no FAB.
   * Projects/team/artifacts/devices live in My Space (spaces.js),
   * which opens the team/device/artifacts drawers below. */
  var orgInviteDraft118 = {}; /* loop118: typed invite email survives re-render */
  function renderTeam(gen) {
    return apiGet('/agent/hosted/orgs').then(function (j) {
      if (!bodyEl || gen !== renderGen) return;
      sig134s.team = sigTeam134s(j); /* loop134s */
      bodyEl.textContent = '';
      // U6: tab note teaches only in the empty state.
      if (!(j.orgs || []).length) {
        bodyEl.appendChild(el('p', 'p69-meta', t('p69TeamNote', '')));
        bodyEl.appendChild(stateNode('empty', t('p69Empty', 'Nothing yet')));
      }
      (j.orgs || []).forEach(function (o) {
        var usage = o.usage || {};
        var meta = [
          t('p69MyRole', 'My role') + ': ' + roleLabel(o.myRole),
          tpl(t('p69Seats', '{used}/{seats} seats'), { used: o.seatsUsed, seats: o.seats }),
          tpl(t('p69MonthUsage', '{credits} credits this month · {runs} runs'),
            { credits: usage.monthCredits || 0, runs: usage.monthRuns || 0 }),
          o.budgetCapCredits ? t('p69BudgetCap', 'Budget cap') + ': ' + o.budgetCapCredits +
            (o.budgetEnforced ? ' · ' + t('p69Enforced', 'enforced') : '') : '',
          t('p69Retention', 'Retention days') + ': ' + o.retentionDays,
        ].filter(Boolean).join('\n');
        var c = card(o.name, meta);
        (o.members || []).forEach(function (mb) {
          var row = el('div', 'p69-row');
          row.appendChild(el('span', 'p69-meta', (mb.displayName || mb.email || ('#' + mb.userId)) + ' · ' + roleLabel(mb.role)));
          if ((o.myRole === 'owner' || o.myRole === 'admin' || mb.userId === Number(window.BW_USER)) && mb.role !== 'owner') {
            row.appendChild(btn(t('p69Remove', 'Remove'), '', async function () {
              if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
              return api('/agent/hosted/orgs/' + encodeURIComponent(o.id) + '/members',
                { method: 'POST', body: { remove: mb.userId } }).then(render);
            }));
          }
          c.appendChild(row);
        });
        if (true) {
          var row2 = el('div', 'p69-row');
          var isAdmin = o.myRole === 'owner' || o.myRole === 'admin';
          /* loop118: role was a hand-typed prompt ("admin/member/
             viewer") -- pick from the list like the household
             invite; options mirror the server escalation rule so
             no offered role is a guaranteed error. */
          var invEmail118 = input(t('p69MemberEmail', 'Member email'), 'email');
          invEmail118.setAttribute('data-org-invite118', o.id);
          invEmail118.autocomplete = 'off';
          invEmail118.setAttribute('autocapitalize', 'off');
          invEmail118.spellcheck = false;
          invEmail118.value = orgInviteDraft118[o.id] || '';
          invEmail118.addEventListener('input', function () {
            if (invEmail118.value) orgInviteDraft118[o.id] = invEmail118.value;
            else delete orgInviteDraft118[o.id];
          });
          var invRoles118 = o.myRole === 'admin' ? ['member', 'viewer'] : ['admin', 'member', 'viewer'];
          var invRole118 = select(invRoles118.map(function (r) { return [r, roleLabel(r)]; }),
            'member', t('spMembers', 'Members'));
          invRole118.setAttribute('data-org-role118', o.id);
          var invBtn118 = btn(isAdmin ? t('spInvite', 'Invite member') : t('spPropose', 'Propose invite'), 'primary', async function () {
            var email = invEmail118.value.trim();
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
              toast(t('spInvErrInvalid', ''), { err: true }); invEmail118.focus(); return;
            }
            var role = invRole118.value;
            var doInvite159 = function () { /* loop159: email/role survive a transient failure */
              return api('/agent/hosted/orgs/' + encodeURIComponent(o.id) + '/members',
                { method: 'POST', body: { email: email, role: role } })
                .then(function () { delete orgInviteDraft118[o.id]; return render(); });
            };
            return doInvite159().catch(function (e) {
              var known159 = invErrText116(e);
              if (known159 && known159 !== t('p1LoadFail', 'Could not load. Please retry.')) toast(known159, { err: true });
              else errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doInvite159);
            });
          });
          invEmail118.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); invBtn118.click(); }
          });
          c.appendChild(invEmail118);
          c.appendChild(invRole118);
          row2.appendChild(invBtn118);
          if (isAdmin) row2.appendChild(btn(t('p69BudgetCap', 'Budget cap'), '', async function () {
            var v = await askText(t('p69BudgetCap', 'Budget cap'), String(o.budgetCapCredits || 0));
            if (v == null) return;
            /* loop68 P2: Number(v)||0 turned a typo ("abc") into cap 0
               — the spend guard silently switched off. Validate first. */
            if (!/^\d+(\.\d+)?$/.test(String(v).trim())) {
              toast(t('p69InvalidNumber68', 'Enter a valid number — nothing was saved'), { err: true });
              return;
            }
            var enforced = await ask(t('p69EnforceConfirm', 'Block runs when the cap is reached?'));
            var doBudget159 = function () {
              return api('/agent/hosted/orgs/' + encodeURIComponent(o.id),
                { method: 'POST', body: { budgetCapCredits: Number(v) || 0, budgetEnforced: enforced } }).then(render);
            };
            return doBudget159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doBudget159); });
          }));
          if (isAdmin) row2.appendChild(btn(t('p69SeatsBtn', 'Seats'), '', async function () {
            var v = await askText(t('p69SeatsBtn', 'Seats'), String(o.seats));
            if (v == null) return;
            /* loop68 P3: Number(v)||o.seats silently kept the old seat
               count on a typo. Validate first. */
            if (!/^\d+$/.test(String(v).trim()) || Number(v) < 1 || Number(v) > 1000) {
              toast(t('p69InvalidNumber68', 'Enter a valid number — nothing was saved'), { err: true });
              return;
            }
            var doSeats159 = function () {
              return api('/agent/hosted/orgs/' + encodeURIComponent(o.id),
                { method: 'POST', body: { seats: Number(v) || o.seats } }).then(render);
            };
            return doSeats159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doSeats159); });
          }));
          if (isAdmin) row2.appendChild(btn(t('p69Receipts', 'Receipts'), '', async function () {
            return api('/agent/hosted/orgs/' + encodeURIComponent(o.id) + '/receipts').then(function (r) {
              var lines = (r.receipts || []).map(function (x) {
                return x.orderNo + ' · ' + x.product + ' · ' + x.amount + ' ' + x.currency + ' · ' + enumLabel({ pending: 'enStPending', approved: 'enStApproved', claimed: 'enStClaimed', done: 'xaDone', completed: 'xaDone', rejected: 'enStRejected', expired: 'enStExpired', active: 'enStActive', disabled: 'mkStateDisabled', paid: 'enStPaid', failed: 'xaFailed', running: 'enStRunning', queued: 'enStQueued', cancelled: 'enStCancelled', canceled: 'enStCancelled', ready: 'enStReady', indexing: 'enStIndexing', indexed: 'enStIndexed', error: 'enStError', none: 'xaStNone', removed: 'xaStRemoved', downloaded: 'xaStDownloaded', web: 'xaStWeb', in_space: 'xaStInSpace' }, x.status) + ' · ' + fmtTime(x.createdAt);
              });
              bodyEl.appendChild(card(t('p69Receipts', 'Receipts'), lines.join('\n') || t('p69Empty', 'Nothing yet')));
            });
          }));
          if (isAdmin) row2.appendChild(btn(t('p69AuditExport', 'Audit export'), '', async function () {
            return api('/agent/hosted/orgs/' + encodeURIComponent(o.id) + '/audit-export').then(function (r) {
              var blob = new Blob([r.csv || ''], { type: 'text/csv' });
              var a = el('a'); a.href = URL.createObjectURL(blob); a.download = 'audit-' + o.id + '.csv';
              document.body.appendChild(a); a.click(); a.remove();
              setTimeout(function () { try { URL.revokeObjectURL(a.href); } catch (e) {} }, 4000);
              if (r.truncated) toast(t('p69AuditTrunc', 'Audit export truncated to the latest {n} rows').replace('{n}', '1000'), { err: true }); /* loopnight94 */
            });
          }));
          if (isAdmin) row2.appendChild(btn(t('p69RetentionPurge', 'Purge expired'), '', async function () {
            if (!await ask(t('p69PurgeConfirm', 'Delete data older than the retention period?'), true)) return;
            var doPurge159 = function () {
              return api('/agent/hosted/orgs/' + encodeURIComponent(o.id) + '/retention-purge',
                { method: 'POST', body: {} }).then(function (r) {
                toast(JSON.stringify(r.purged || {})); render();
              });
            };
            return doPurge159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doPurge159); });
          }));
          c.appendChild(row2);
        }
        bodyEl.appendChild(c);
      });
      bodyEl.appendChild(el('p', 'p69-sec', t('p69NewOrg', 'New team')));
      var name = input(t('p69OrgName', 'Team name'));
      bodyEl.appendChild(name);
      bodyEl.appendChild(btn(t('p45Create', 'Create'), 'primary', async function () {
        if (!name.value.trim()) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); name.focus(); return; } /* loop117: empty team name server-failed generically */
        return api('/agent/hosted/orgs', { method: 'POST', body: { name: name.value.trim() } })
          .then(function () { toast(t('p45Created', 'Created')); render(); });
      }));
    });
  }

  /* ---------- Phase 8: device + cloud ---------- */
  function queueSection() {
    var frag = document.createDocumentFragment();
    var q = queueRead();
    frag.appendChild(el('p', 'p69-sec', tpl(t('p69QueueCount', '{n} queued offline'), { n: q.length })));
    q.forEach(function (item) {
      var title = (item.body && item.body.title) || item.path;
      var meta = [item.state === 'failed'
          ? t('p69QueueFailed', 'Sync failed — kept for retry')
          : t('p69QueuedOffline', 'Saved offline; will sync when back online'),
        fmtTime(item.at), item.lastError || ''].filter(Boolean).join(' · ');
      var c = card(title, meta);
      var row = el('div', 'p69-row');
      row.appendChild(btn(t('stateRetry', 'Retry'), '', async function () {
        var cur = queueRead();
        cur.forEach(function (x) { if (x.id === item.id) { x.state = 'queued'; x.lastError = ''; x.attempts = 0; } }); /* loopnight107 */
        queueWrite(cur);
        queueSync();
        render();
      }));
      row.appendChild(btn(t('p1MemDelete', 'Delete'), '', async function () {
        if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
        queueWrite(queueRead().filter(function (x) { return x.id !== item.id; }));
        render();
      }));
      c.appendChild(row);
      frag.appendChild(c);
    });
    return frag;
  }
  function renderDevice(gen) {
    return apiGet('/agent/hosted/devices').catch(function () {
      // loop108: the queue list must stay reachable (only place
      // queued items can be retried/deleted), but a failed read is
      // not an empty device list and not proof of being offline —
      // it painted note + Offline + Nothing yet with no retry.
      return { devices: [], items: [], loadFailed108: true };
    }).then(function (j) {
      if (!bodyEl || gen !== renderGen) return;
      sig134s.device = (j && j.loadFailed108) ? null
        : sigDevice134s(j, queueRead(), navigator.onLine); /* loop134s */
      bodyEl.textContent = '';
      var loadFailed108 = !!(j && j.loadFailed108);
      if (!loadFailed108 && !(j.devices || []).length) bodyEl.appendChild(el('p', 'p69-meta', t('p69DeviceNote', '')));
      bodyEl.appendChild(el('p', 'p69-meta',
        (navigator.onLine ? t('p69Online', 'Online') : t('p69Offline', 'Offline'))));
      bodyEl.appendChild(queueSection());
      if (loadFailed108) bodyEl.appendChild(stateNode('error', t('p1LoadFail', 'Could not load. Please retry.'), retryRender));
      else if (!(j.devices || []).length) bodyEl.appendChild(stateNode('empty', t('p69Empty', 'Nothing yet')));
      (j.devices || []).forEach(function (d) {
        var dc = card(d.name || d.id, enumLabel({ android: 'enKindPhone', ios: 'enKindPhone', phone: 'enKindPhone', tablet: 'enKindTablet', desktop: 'enKindDesktop', web: 'enKindWeb', browser: 'enKindBrowser' }, d.kind) + ' · ' + fmtTime(d.lastSeen) +
          (d.id === deviceId() ? ' · ' + t('p69ThisDevice', 'this device') : ''));
        var dr = el('div', 'p69-row');
        dr.appendChild(btn(t('xaRevoke', 'Revoke'), '', async function () {
          var name = d.name || d.id;
          var mine = d.id === deviceId();
          if (!await ask(t('xaRevoke', 'Revoke') + '：' + name, true,
            tpl(t(mine ? 'dcDeviceThisBody' : 'dcDeviceBody', mine
              ? 'This is the device you are using now. Revoking “{name}” may stop cloud tasks and notifications here.'
              : '“{name}” will lose access to cloud tasks and notifications for this account.'), { name: name }),
            t('xaRevoke', 'Revoke'))) return;
          var doRevoke159 = function () { /* loop159: confirm already given, device id captured */
            return api('/agent/hosted/devices/' + encodeURIComponent(d.id) + '/revoke',
              { method: 'POST', body: {} }).then(render);
          };
          return doRevoke159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doRevoke159); });
        }));
        dc.appendChild(dr);
        bodyEl.appendChild(dc);
      });
      var row = el('div', 'p69-row');
      row.appendChild(btn(t('p69NotifyPerm', 'Enable notifications'), '', async function () {
        if (!('Notification' in window) || typeof Notification.requestPermission !== 'function') { toast(t('p69NotifyUnsupported', 'Notifications not supported here'), { err: true }); return; }
        /* loopnight81: old Safari requestPermission is callback-only
           (returns undefined, .then threw); a denied answer also
           rendered silently, reading as a dead tap. */
        return new Promise(function (resolve) {
          var done = false;
          var finish = function (p) { if (!done) { done = true; resolve(p || Notification.permission); } };
          try {
            var r = Notification.requestPermission(finish);
            if (r && r.then) r.then(finish, function () { finish('denied'); });
          } catch (e) { finish('denied'); }
        }).then(function (p) {
          if (p === 'granted') notifyLocal(t('p69Device', 'Device'), t('p69NotifyOn', 'Notifications on'));
          else toast(t('p0PermDenied', 'Blocked'), { err: true });
          render();
        });
      }));
      var file = el('input'); file.type = 'file'; file.hidden = true;
      var fileBtn = btn(t('p69KindFile', 'Pick a local file'), '', async function () { file.click(); });
      file.addEventListener('change', function () {
        var f = file.files && file.files[0];
        /* loopnight51: the artifact is created on pick, so the
           input must reset — re-picking the same file never fired
           change and the button kept showing the old name. */
        file.value = '';
        if (!f) return;
        fileBtn.textContent = f.name;
        // Local file stays on device; only its name/size are recorded as
        // an artifact unless the user separately uploads it in chat.
        apiQueued('/agent/hosted/artifacts', {
          title: f.name, kind: 'note',
          content: tpl(t('p69LocalFile', 'Local file on this device: {name} ({size} bytes, {type})'),
            { name: f.name, size: f.size, type: f.type || '-' }),
        }).then(function (r) {
          if (r && r.queued) return; // queuePush already toasted; not created yet
          if (r && r.error) return; // queue full toast already shown
          toast(t('p45Created', 'Created'));
        });
      });
      row.append(fileBtn, file);
      bodyEl.appendChild(row);
      bodyEl.appendChild(el('p', 'p69-sec', t('p69Dispatch', 'Cloud tasks for this device')));
      (j.items || []).forEach(function (item) {
        var c = card(item.title, [enumLabel({ notify: 'p69KindNotify', approve: 'p69KindApprove', shortcut: 'p69KindShortcut', pick_file: 'p69KindFile', ext_app_action: 'enKindExtApp', note: 'enKindNote', file: 'enKindFile', image: 'enKindImage', doc: 'enKindDoc', document: 'enKindDoc', app: 'spKindApp', page: 'spKindPage', tool: 'spKindTool', game: 'spKindGame', open: 'enKindOpen', read: 'enKindRead', draft: 'enKindDraft', send: 'enKindSend', post: 'enKindPost', web: 'enKindWeb', desktop: 'enKindDesktop', phone: 'enKindPhone', tablet: 'enKindTablet', browser: 'enKindBrowser', agent: 'enKindAgent', human: 'enKindHuman', condition: 'enKindCondition', start: 'enKindStart', end: 'enKindEnd', chat: 'enKindChat', memory: 'enKindMemory', manual: 'enKindManual' }, item.kind), enumLabel({ pending: 'enStPending', approved: 'enStApproved', claimed: 'enStClaimed', done: 'xaDone', completed: 'xaDone', rejected: 'enStRejected', expired: 'enStExpired', active: 'enStActive', disabled: 'mkStateDisabled', paid: 'enStPaid', failed: 'xaFailed', running: 'enStRunning', queued: 'enStQueued', cancelled: 'enStCancelled', canceled: 'enStCancelled', ready: 'enStReady', indexing: 'enStIndexing', indexed: 'enStIndexed', error: 'enStError', none: 'xaStNone', removed: 'xaStRemoved', downloaded: 'xaStDownloaded', web: 'xaStWeb', in_space: 'xaStInSpace' }, item.status), fmtTime(item.createdAt),
          item.payload && item.payload.text ? item.payload.text : '', item.result || ''].filter(Boolean).join(' · '));
        if (item.status === 'pending') {
          var r = el('div', 'p69-row');
          r.appendChild(btn(t('p69Approve', 'Approve'), 'primary', async function () {
            if (item.kind === 'notify') notifyLocal(item.title, item.payload && item.payload.text);
            if (item.kind === 'shortcut' && item.payload && item.payload.url) {
              /* loopnight10: reject protocol-relative //host and
                 /\host — both slipped past the old /^\// test. */
              if (/^\/(?![/\\])/.test(item.payload.url)) window.location.href = item.payload.url;
            }
            if (item.kind === 'ext_app_action' && item.payload && item.payload.spaceUrl) {
              // Claim binds this device; result write-back resolves the
              // dispatch. Execute in Life internal space, never generic
              // browser, and sending stays manual.
              if (item.payload.actionId) {
                try {
                  await api('/agent/hosted/ext-apps/actions/' + encodeURIComponent(item.payload.actionId),
                    { method: 'POST', body: { decision: 'claim', deviceId: deviceId() } });
                } catch (e) { /* already claimed/expired: space page shows state */ }
              }
              /* loopnight10: spaceUrl is server-minted mlfspace://
                 (or a same-origin path); anything else — notably a
                 javascript: URL, which location assignment would
                 execute in-page — never navigates. */
              if (/^mlfspace:\/\//.test(item.payload.spaceUrl) || /^\/(?![/\\])/.test(item.payload.spaceUrl)) {
                window.location.href = item.payload.spaceUrl;
              }
              return;
            }
            var doDispatch159 = function () { /* loop159: notify/shortcut side effect already ran — retry the write only */
              return api('/agent/hosted/dispatch/' + encodeURIComponent(item.id),
                { method: 'POST', body: { status: item.kind === 'approve' ? 'approved' : 'done', result: 'device:' + deviceId(), deviceId: deviceId() } }).then(render);
            };
            return doDispatch159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doDispatch159); });
          }));
          r.appendChild(btn(t('p69Reject', 'Reject'), '', async function () {
            return api('/agent/hosted/dispatch/' + encodeURIComponent(item.id),
              { method: 'POST', body: { status: 'rejected', deviceId: deviceId() } }).then(render);
          }));
          c.appendChild(r);
        }
        bodyEl.appendChild(c);
      });
      bodyEl.appendChild(el('p', 'p69-sec', t('p69NewDispatch', 'New cloud task')));
      var kind = select([['notify', t('p69KindNotify', 'Notification')], ['approve', t('p69KindApprove', 'Approval request')],
        ['shortcut', t('p69KindShortcut', 'Shortcut')], ['pick_file', t('p69KindFile', 'Pick a local file')]], 'notify', t('p69NewDispatch', 'New cloud task'));
      var title = input(t('p69DispatchTitle', 'Title'));
      var text = input(t('p69DispatchText', 'Text (optional)'));
      bodyEl.append(kind, title, text);
      bodyEl.appendChild(btn(t('p45Create', 'Create'), 'primary', async function () {
        return apiQueued('/agent/hosted/dispatch', {
          deviceId: deviceId(), kind: kind.value, title: title.value.trim(),
          payload: { text: text.value.trim() },
        }).then(function (r) {
          if (r && r.error) return; // keep the form; toast already shown
          title.value = ''; text.value = '';
          if (r && r.queued) { render(); return; }
          toast(t('p45Created', 'Created')); render();
        });
      }));
    });
  }

  /* ---------- Phase 9: artifacts ---------- */
  function renderArtifacts(gen) {
    return apiGet('/agent/hosted/artifacts').then(function (j) {
      if (!bodyEl || gen !== renderGen) return;
      sig134s.artifacts = sigArtifacts134s(j); /* loop134s */
      bodyEl.textContent = '';
      var list = j.artifacts || [];
      if (!list.length) {
        bodyEl.appendChild(el('p', 'p69-meta', t('p69ArtifactsNote', '')));
        bodyEl.appendChild(stateNode('empty', t('p69Empty', 'Nothing yet')));
      }
      list.forEach(function (a) {
        var c = card(a.title, enumLabel({ notify: 'p69KindNotify', approve: 'p69KindApprove', shortcut: 'p69KindShortcut', pick_file: 'p69KindFile', ext_app_action: 'enKindExtApp', note: 'enKindNote', file: 'enKindFile', image: 'enKindImage', doc: 'enKindDoc', document: 'enKindDoc', app: 'spKindApp', page: 'spKindPage', tool: 'spKindTool', game: 'spKindGame', open: 'enKindOpen', read: 'enKindRead', draft: 'enKindDraft', send: 'enKindSend', post: 'enKindPost', web: 'enKindWeb', desktop: 'enKindDesktop', phone: 'enKindPhone', tablet: 'enKindTablet', browser: 'enKindBrowser', agent: 'enKindAgent', human: 'enKindHuman', condition: 'enKindCondition', start: 'enKindStart', end: 'enKindEnd', chat: 'enKindChat', memory: 'enKindMemory', manual: 'enKindManual' }, a.kind) + ' · ' + fmtTime(a.updatedAt) +
          (a.content ? '\n' + bwCut(a.content, 600) : ''));
        var row = el('div', 'p69-row');
        row.appendChild(btn(t('p69Download', 'Download'), '', async function () {
          var blob = new Blob([a.content || ''], { type: 'text/plain;charset=utf-8' });
          var link = el('a'); link.href = URL.createObjectURL(blob);
          /* loopnight10: \w is ASCII-only — a Chinese artifact
             title downloaded as "____.txt". Strip only path-hostile
             characters and keep the real title. */
          /* loopnight40: bidi/tag chars, a Windows-reserved stem
             ('CON' -> CON.txt) and a surrogate split at the cap
             rode through this copy of the filename hygiene. */
          var stem = Array.from(String(a.title || 'artifact').replace(/[\\/:*?"<>|\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff\u{e0000}-\u{e007f}]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').replace(/[. ]+$/, '')).slice(0, 80).join('').replace(/[. ]+$/, '') || 'artifact';
          if (/^(con|prn|aux|nul|com[0-9\u00b9\u00b2\u00b3]|lpt[0-9\u00b9\u00b2\u00b3])$/i.test(stem)) stem = '_' + stem;
          link.download = stem + '.txt';
          document.body.appendChild(link); link.click(); link.remove();
          setTimeout(function () { try { URL.revokeObjectURL(link.href); } catch (e) {} }, 4000);
        }));
        row.appendChild(btn(t('p1MemDelete', 'Delete'), '', async function () {
          if (!await ask(t('p45ConfirmDelete', 'Delete this?'), true)) return;
          return api('/agent/hosted/artifacts/' + encodeURIComponent(a.id), { method: 'DELETE' }).then(render);
        }));
        c.appendChild(row);
        bodyEl.appendChild(c);
      });
      bodyEl.appendChild(el('p', 'p69-sec', t('p69NewArtifact', 'New artifact')));
      var title = input(t('p69ArtifactTitle', 'Title'));
      var kind = select([['note', 'note'], ['report', 'report'], ['table', 'table'], ['code', 'code'], ['link', 'link']], 'note', t('p69NewArtifact', 'New artifact'));
      var content = el('textarea', 'p69-inp'); content.rows = 5; content.placeholder = t('p69ArtifactContent', 'Content'); content.setAttribute('aria-label', t('p69ArtifactContent', 'Content')); // U5
      bodyEl.append(title, kind, content);
      bodyEl.appendChild(btn(t('p45Create', 'Create'), 'primary', async function () {
        return apiQueued('/agent/hosted/artifacts', {
          title: title.value.trim(), kind: kind.value, content: content.value,
        }).then(function (r) {
          if (r && r.error) return; // keep the form; toast already shown
          title.value = ''; content.value = '';
          if (r && r.queued) return; // saved offline; a render() would fail offline and eat the form
          toast(t('p45Created', 'Created')); render();
        });
      }));
    });
  }

  function boot() {
    registerDevice();
    queueSync();
    var m = /#p69=([a-z]+)/.exec(window.location.hash || '');
    if (m && ['telegram', 'team', 'device', 'artifacts'].indexOf(m[1]) >= 0) {
      /* loopnight101: consume the hash like ?prefill=/?settings= —
         left in place, refresh/share re-opened the drawer forever. */
      try { window.history.replaceState(null, '', window.location.pathname + window.location.search); } catch (e) {}
      openDrawer(m[1]);
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.BwPhase69 = { open: openDrawer, close: closeDrawer, syncQueue: queueSync, deviceId: deviceId, queue: queueRead, queueApi: apiQueued };
})();
