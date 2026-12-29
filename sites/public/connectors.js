/* Linker hub client (T-170): drives the /connectors page against the
   hosted gateway — MCP connections via /agent/hosted/mcp-connections,
   A2A agents via the pre-existing /agent/hosted/external-agents
   routes (the registry's new home; the per-bot settings editor that
   used to host it is retired). All copy arrives server-rendered in
   window.BW_LINKER; this file carries no strings of its own. */
(function () {
  var S = window.BW_LINKER || {};
  function $(id) { return document.getElementById(id); }
  /* loopnight54: explicit smooth scrolls ignored reduced-motion;
     agent-chat/ui already checked, this page never did. Live read. */
  function scrollBehavior() {
    try { return (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'auto' : 'smooth'; }
    catch (e) { return 'smooth'; }
  }
  function csrfToken() {
    var m = document.querySelector('meta[name="bw-csrf"]');
    return m ? m.getAttribute('content') || '' : '';
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (tag === 'button') n.type = 'button'; /* loopnight86: implicit submit */
    if (cls) n.className = cls;
    if (text !== undefined && text !== null) n.textContent = text;
    return n;
  }

  /* loop84: panel re-renders rebuilt the focused control and focus
     fell to <body> — keyboard/AT users re-tabbed from the top after
     every chip/switch/stepper tap (fav loopnight97 + store load-more
     loopnight92 fixed single faces; the other panels had not).
     Controls carry data-f84 identity; a render captures the focused
     key before wiping and restores it after, pending across the
     disabled in-flight render, key|fallback when the control itself
     is gone/hidden after success. Restore only when focus was eaten
     (body) — never steal from a control the user moved to. */
  var f84Pending = '';
  function f84Capture(root) {
    var ae = document.activeElement;
    if (ae && root && root.contains(ae) && ae.getAttribute && ae.getAttribute('data-f84')) f84Pending = ae.getAttribute('data-f84');
  }
  function f84Restore(root) {
    if (!f84Pending || !root) return;
    var ae = document.activeElement;
    if (ae && ae !== document.body && ae.isConnected) { f84Pending = ''; return; }
    var parts = f84Pending.split('|'), t = null, fb = null;
    root.querySelectorAll('[data-f84]').forEach(function (x) {
      var k = x.getAttribute('data-f84').split('|')[0]; /* loop84: element key may carry its own fallback */
      if (k === parts[0]) t = x;
      if (parts[1] && k === parts[1]) fb = x;
    });
    if ((!t || t.disabled || t.hidden) && fb) t = fb;
    if (t && !t.disabled && !t.hidden) { f84Pending = ''; t.focus({ preventScroll: true }); }
    else if (!t) f84Pending = '';
    /* t disabled/hidden, no usable fallback: keep pending for settle */
  }
  async function api(path, opts) {
    opts = opts || {};
    var headers = { 'Content-Type': 'application/json' };
    if (opts.method && opts.method !== 'GET') headers['X-CSRF-Token'] = csrfToken();
    /* loopnight8 weak-net timeout (see four-surfaces api). */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, (opts.method && opts.method !== 'GET') ? 60000 : 30000) : null;
    var res;
    try {
      res = await fetch(path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        credentials: 'same-origin',
        signal: ctl ? ctl.signal : undefined,
      });
    } catch (e) {
      clearTimeout(timer);
      if ((!opts.method || opts.method === 'GET') && (opts._try34 || 0) < 2 && !(e && e.name === 'AbortError')) {
        await new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); });
        return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 }));
      }
      throw e;
    }
    /* loop174: timer stays armed across the body read (was cleared
       at headers; a stalled body left toggles spinning, no retry). */
    var j = null;
    try { j = await res.json(); } catch (e) { /* non-JSON error page */ }
    clearTimeout(timer);
    if (j == null && ctl && ctl.signal.aborted) { var ae174 = new Error('timeout'); ae174.name = 'AbortError'; throw ae174; }
    if ((!opts.method || opts.method === 'GET') && (opts._try34 || 0) < 2
        && (res.status === 502 || res.status === 503 || res.status === 504 || (res.ok && j == null))) {
      await new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); });
      return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 }));
    }
    if (!res.ok) {
      var err = new Error((j && j.error) || ('http ' + res.status));
      err.payload = j || {};
      err.status = res.status;
      throw err;
    }
    if (opts.method && opts.method !== 'GET') {
      /* loopcont35: drop caches even when the write body was lost —
         the mutation may have landed; stale rows must not repaint. */
      dropSharedCaches();
      /* loop129: a load started before this mutation could land
         after it and repaint the pre-mutation rows (switch flipped
         back, deleted row resurrected). Invalidate in-flight loads;
         the mutation's own follow-up load starts a fresh seq. */
      loadMcpSeq++; loadA2aSeq++;
    }
    if (j == null) throw new Error('empty_response'); /* loopcont35: write empty body is not success either (was null) */
    return j;
  }
  /* track1: this page is a separate document from the chat shell,
     so it seeds from the chat's whitelist SWR snapshot
     (bw-swr-v2:<user>:/agent/hosted/mcp-connections — no url/host
     in it; the url line fills in on the fresh read, reserved by
     min-height) and drops the shared caches on every mutation so
     chat surfaces never repaint pre-change rows. */
  function sharedUser() { return String(window.BW_USER || 'anon'); }
  function dropSharedCaches() {
    try {
      var uid = sharedUser();
      var prefixes = ['bw-swr-v2:' + uid + ':/agent/hosted/mcp-connections',
        'bw-swr-v2:' + uid + ':/agent/hosted/delegation-candidates',
        'bw-ov-v1:' + uid + ':mcp-conns'];
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k = localStorage.key(i);
        if (!k) continue;
        if (prefixes.some(function (pre) { return k.indexOf(pre) === 0; })) localStorage.removeItem(k);
        else if (k.indexOf('bw-cap-v1:' + uid + ':') === 0 && /:connectors$/.test(k)) localStorage.removeItem(k);
      }
    } catch (e) {}
  }
  function seedMcp() {
    if (sharedUser() === 'anon') return false;
    try {
      var j = JSON.parse(localStorage.getItem(
        'bw-swr-v2:' + sharedUser() + ':/agent/hosted/mcp-connections') || 'null');
      /* loopnight26: a future-dated seed (clock skew/corrupt write)
         never aged out; non-array rows crashed the paint. */
      if (!j || !j.data || typeof j.at !== 'number' || j.at > Date.now() + 60000 || Date.now() - j.at > 7 * 864e5) return false;
      state.connections = Array.isArray(j.data.connections) ? j.data.connections.filter(function (c) { return c && c.id; }) : [];
      state.bots = Array.isArray(j.data.bots) ? j.data.bots.filter(function (b) { return b && b.fwBotId; }) : []; /* loop129 */
      state.a2aCount = typeof j.data.a2aCount === 'number' ? j.data.a2aCount : null;
      state.limit = j.data.limit || 20;
      /* loop108: a cached-empty seed painted "no connections"
         before the fresh read landed (and before it could fail);
         only cached rows paint early, empty keeps Loading. */
      if (state.connections.length) renderMcp();
      return state.connections.length > 0;
    } catch (e) { return false; }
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
      x106.setAttribute('aria-label', ((window.BW_STRINGS || {}).closeB || 'Close'));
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
  function toast(msg, opts) { if (window.BwUi && BwUi.toast) BwUi.toast(msg, opts); else toastFallback76(msg, opts); } /* loop147: opts were swallowed — err/action lost (146 root, same class) */
  /* loop155: failure prompts carry the working retry, not bare text. */
  function errAct155(msg, label, fn) { toast(msg, { err: true, timeout: 8000, actionLabel: label, onAction: fn }); }
  function errRetry155(msg, fn) { errAct155(msg, S.retry || 'Retry', fn); }
  function retryToggle155(input, want) {
    return function () {
      if (input.disabled) return;
      input.checked = want;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    };
  }
  function tpl(str, vars) { return String(str || '').replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }); }
  function confirmDanger(title, body, label) {
    if (!window.BwUi || !BwUi.confirm) return Promise.resolve(window.confirm(title + (body ? '\n\n' + body : ''))); /* loopnight91 */
    return BwUi.confirm({ title: title, body: body, danger: true, confirmLabel: label });
  }
  function clsText(cls) { return (S.cls && S.cls[cls]) || cls || ''; }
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
  function fmtTime(ts) {
    if (!ts) return '';
    var d = bwTs102(ts); /* loopnight11: Invalid Date never throws */
    if (isNaN(d.getTime())) return '';
    /* loop80: default toLocaleString carries seconds; no-seconds +
       year when not current, like four-surfaces fmtTime. */
    var o80 = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) o80.year = 'numeric';
    return d.toLocaleString(document.documentElement.lang || undefined, o80);
  }

  var state = { connections: [], bots: [], a2a: [], a2aCount: null, limit: 20 };
  var loadMcpSeq = 0, loadA2aSeq = 0; /* loop129: declared before api() uses them */
  /* loop129: unsaved credential drafts survive re-renders (a toggle
     elsewhere rebuilt the list and wiped a typed token). Memory
     only, never storage; cleared on save/clear/delete/close. */
  var credDraft129 = {}, a2aCredDraft129 = {};
  var sigMcp134s = null, sigA2a134s = null, poll134sBusy = false; /* loop134s */

  /* ————— MCP ————— */
  function hasEnabledBot(conn) {
    /* Default-on semantics: a bot is off only when explicitly set
       false, so an empty botEnables map means every bot can use it. */
    if (!state.bots.length) return true;
    return state.bots.some(function (bot) {
      return !(conn.botEnables && conn.botEnables[bot.fwBotId] === false);
    });
  }
  function statusBadge(conn) {
    if (!conn.enabled) return ['lk-badge', S.stDisabled];
    if (conn.hostedUsable === false) return ['lk-badge lk-badge-bad', S.stHttp || S.stFailed];
    if (conn.lastStatus === 'failed') return ['lk-badge lk-badge-bad', S.stFailed + (conn.lastErrorClass ? ' · ' + clsText(conn.lastErrorClass) : '')];
    if (conn.lastStatus !== 'connected') return ['lk-badge', S.stNew];
    if (!(Number(conn.toolCount) > 0)) return ['lk-badge lk-badge-bad', S.stNoTools || S.stFailed];
    if (!hasEnabledBot(conn)) return ['lk-badge lk-badge-bad', S.stNoBot || S.stConnected];
    return ['lk-badge lk-badge-ok', S.stConnected];
  }
  /* loopnight47: renderMcp/renderA2a rebuilt the whole list on
     every switch/save — page scroll collapsed to wherever the
     shrunken page clamped it and the expanded detail closed, so
     flipping a master switch deep in the list threw the user
     back up with the card shut. Preserve window scroll and the
     set of expanded connection details across re-renders
     (phase45/69/spaces keepScroll is the house pattern). */
  var openDetails = {};
  function renderMcp() {
    f84Capture($('lkMcpList')); /* loop84: scroll/expanded kept loopnight47, focus was not */
    var keepY = window.scrollY || 0;
    var cap = $('lkCapLine');
    if (cap) {
      var a2a = state.a2aCount === null ? state.a2a.length : state.a2aCount;
      var total = state.connections.length + (a2a || 0);
      cap.textContent = (S.capLine || '').split('{n}').join(total).split('{limit}').join(state.limit); /* loop129 */
    }
    var list = $('lkMcpList');
    if (!list) return;
    list.innerHTML = '';
    if (!state.connections.length) {
      var mcpEm = el('p', 'small mut', S.mcpEmpty); mcpEm.setAttribute('role', 'status'); /* loopnight90 */
      list.appendChild(mcpEm);
      f84Restore(list); /* loop84: clears stale pending */
      return;
    }
    state.connections.forEach(function (conn) { list.appendChild(mcpItem(conn)); });
    if (keepY) window.scrollTo(0, keepY); /* loopnight47 */
    f84Restore(list); /* loop84 */
  }
  function mcpItem(conn) {
    var card = el('div', 'card lk-item');
    var head = el('div', 'lk-item-head');
    var title = el('div', '');
    var nameRow = el('div', '');
    nameRow.appendChild(el('strong', '', conn.name));
    nameRow.appendChild(document.createTextNode(' '));
    var vb = el('span', conn.verified ? 'lk-badge lk-badge-ok' : 'lk-badge', conn.verified ? S.verified : S.unverified);
    nameRow.appendChild(vb);
    var sb = statusBadge(conn);
    nameRow.appendChild(document.createTextNode(' '));
    nameRow.appendChild(el('span', sb[0], sb[1]));
    title.appendChild(nameRow);
    var urlLine = el('div', 'small mut mono', conn.url || '');
    if (!conn.url) urlLine.style.minHeight = '1.4em'; /* track1: seeded paint, url arrives on refresh */
    title.appendChild(urlLine);
    var meta = (S.toolsN || '').replace('{n}', conn.toolCount);
    if (conn.lastTestedAt) meta += ' · ' + (S.lastTested || '') + ' ' + fmtTime(conn.lastTestedAt);
    title.appendChild(el('div', 'small mut', meta));
    if (conn.enabled && !hasEnabledBot(conn) && S.noBotNote) {
      title.appendChild(el('div', 'small lk-err', S.noBotNote));
    }
    head.appendChild(title);
    var toggle = el('button', 'btn sm', '›');
    toggle.type = 'button';
    toggle.setAttribute('aria-label', conn.name);
    head.appendChild(toggle);
    card.appendChild(head);
    var detail = el('div', 'lk-detail');
    detail.hidden = !openDetails[conn.id]; /* loopnight47 */
    toggle.textContent = detail.hidden ? '›' : '⌄';
    toggle.setAttribute('aria-expanded', detail.hidden ? 'false' : 'true'); /* loopnight59 */
    toggle.setAttribute('data-f84', 'lk-toggle:' + conn.id); /* loop84: delete fallback lands here */
    toggle.addEventListener('click', function () {
      detail.hidden = !detail.hidden;
      if (detail.hidden) delete openDetails[conn.id]; else openDetails[conn.id] = 1;
      toggle.textContent = detail.hidden ? '›' : '⌄';
      toggle.setAttribute('aria-expanded', detail.hidden ? 'false' : 'true');
    });
    card.appendChild(detail);
    buildDetail(detail, conn);
    return card;
  }
  function buildDetail(box, conn) {
    box.innerHTML = '';
    if (conn.hostedUsable === false && S.httpNote) {
      box.appendChild(el('p', 'small lk-err', S.httpNote));
    }
    // Master switch
    var swRow = el('label', 'lk-row');
    var sw = document.createElement('input');
    sw.type = 'checkbox'; sw.checked = !!conn.enabled;
    sw.setAttribute('data-f84', 'lk-master:' + conn.id); /* loop84 */
    sw.addEventListener('change', function () {
      /* loopnight44: rapid on-off-on raced three PATCHes and the
         catch flipped whatever the switch showed by then. Capture
         want, disable in flight (agent-chat/v2 already do). */
      var want = !!sw.checked; sw.disabled = true;
      f84Pending = 'lk-master:' + conn.id; /* loop84 */
      api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id), { method: 'PATCH', body: { enabled: want } })
        .then(function () { conn.enabled = want; toast(S.saved); renderMcp(); })
        .catch(function (e) {
          sw.checked = !want; sw.disabled = false;
          /* loop155: "not tested yet" now carries the Test button itself;
             a plain failure replays the toggle the user asked for. */
          if (e && e.payload && e.payload.error === 'invalid_not_tested') {
            errAct155(S.errNotTested || S.errGeneric, S.btnTest || S.retry || 'Retry', function () { test.click(); });
          } else errRetry155(S.errGeneric, retryToggle155(sw, want));
        });
    });
    swRow.appendChild(sw);
    swRow.appendChild(el('span', '', S.masterOn));
    box.appendChild(swRow);
    // Credential
    var credRow = el('div', 'lk-row');
    credRow.appendChild(el('span', 'small', conn.hasCredential ? S.credSet : S.credUnset));
    var credIn = document.createElement('input');
    credIn.type = 'password'; credIn.autocomplete = 'off'; credIn.setAttribute('autocapitalize','off'); credIn.spellcheck = false; /* loopnight64: credential, not account password */
    credIn.placeholder = S.credReplacePh || ''; credIn.style.flex = '1'; credIn.setAttribute('aria-label', S.credReplacePh || ''); /* loopnight60 */
    credIn.value = credDraft129[conn.id] || ''; /* loop129 */
    credIn.addEventListener('input', function () {
      if (credIn.value) credDraft129[conn.id] = credIn.value; else delete credDraft129[conn.id];
    });
    credRow.appendChild(credIn);
    var credBtn = el('button', 'btn sm', S.btnSave); credBtn.type = 'button';
    /* loop78: a set token hides the replace input behind a
       Replace toggle (A2A precedent); an unset one, or a kept
       draft, shows the form. Clear stays visible either way. */
    var credReplace78 = el('button', 'btn sm', S.credReplace78 || 'Replace token'); credReplace78.type = 'button';
    credReplace78.setAttribute('data-cred-replace78', '');
    credReplace78.setAttribute('data-f84', 'lk-credrep:' + conn.id); /* loop84 */
    credBtn.setAttribute('data-f84', 'lk-credsave:' + conn.id + '|lk-credrep:' + conn.id); /* loop84: save hides itself, land on Replace */
    var credEditing78 = !conn.hasCredential || !!credDraft129[conn.id];
    var paintCred78 = function () {
      credIn.hidden = !credEditing78; credBtn.hidden = !credEditing78;
      credReplace78.hidden = credEditing78;
      credReplace78.setAttribute('aria-expanded', credEditing78 ? 'true' : 'false');
    };
    credReplace78.addEventListener('click', function () { credEditing78 = true; paintCred78(); credIn.focus(); });
    credRow.appendChild(credReplace78);
    credBtn.addEventListener('click', function () {
      var v = credIn.value;
      if (!v.trim()) { credIn.focus({ preventScroll: true }); return; } /* loop74: empty save was silent */
      if (credBtn.disabled) return; /* loop129: whitespace-only is not a token */
      credBtn.disabled = true; /* loopnight44 single flight */
      f84Pending = 'lk-credsave:' + conn.id + '|lk-credrep:' + conn.id; /* loop84 */
      api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id), { method: 'PATCH', body: { credential: v } })
        .then(function () { credIn.value = ''; delete credDraft129[conn.id]; conn.hasCredential = true; conn.lastStatus = 'pending'; toast(S.saved); renderMcp(); })
        .catch(function () { credBtn.disabled = false; errRetry155(S.errGeneric, function () { credBtn.click(); }); }); /* loop155 */
    });
    /* loop74: paste token + Enter did nothing (not a form). */
    credIn.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); credBtn.click(); }
    });
    credRow.appendChild(credBtn);
    if (conn.hasCredential) {
      var clr = el('button', 'btn sm', S.credClear); clr.type = 'button';
      clr.setAttribute('data-f84', 'lk-credclr:' + conn.id + '|lk-master:' + conn.id); /* loop84: clear removes itself */
      clr.addEventListener('click', function () {
        if (clr.disabled) return; clr.disabled = true; /* loopnight44: double-tap opened two confirms */
        confirmDanger(S.credClear + '：' + conn.name,
          tpl(S.dcClearCredBody || 'The saved token for “{name}” will be removed. This connection may stop working until you enter it again.', { name: conn.name }),
          S.credClear).then(function (ok) {
          if (!ok) { clr.disabled = false; return; }
          f84Pending = 'lk-credclr:' + conn.id + '|lk-master:' + conn.id; /* loop84 */
          api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id), { method: 'PATCH', body: { credential: null } })
            .then(function () { conn.hasCredential = false; conn.lastStatus = 'pending'; toast(S.saved); renderMcp(); }) /* loop129: badge must not keep 'connected' on a cleared token */
            .catch(function () { clr.disabled = false; errRetry155(S.errGeneric, function () { clr.click(); }); }); /* loop155 */
        });
      });
      credRow.appendChild(clr);
    }
    paintCred78(); /* loop78 */
    box.appendChild(credRow);
    // Per-bot enable
    box.appendChild(el('h4', 'lk-subh', S.botsH));
    if (!state.bots.length) {
      box.appendChild(el('p', 'small mut', S.botsNone));
    } else {
      state.bots.forEach(function (bot) {
        var row = el('label', 'lk-row');
        var cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !(conn.botEnables && conn.botEnables[bot.fwBotId] === false);
        cb.setAttribute('data-f84', 'lk-bot:' + conn.id + ':' + bot.fwBotId); /* loop84 */
        cb.addEventListener('change', function () {
          var want = !!cb.checked; cb.disabled = true; /* loopnight44 */
          f84Pending = 'lk-bot:' + conn.id + ':' + bot.fwBotId; /* loop84 */
          api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id) + '/bot-enable', { method: 'PUT', body: { fwBotId: bot.fwBotId, enabled: want } })
            .then(function () {
              conn.botEnables = conn.botEnables || {};
              conn.botEnables[bot.fwBotId] = want;
              toast(S.saved);
              renderMcp();
            })
            .catch(function () { cb.checked = !want; cb.disabled = false; errRetry155(S.errGeneric, retryToggle155(cb, want)); }); /* loop155 */
        });
        row.appendChild(cb);
        row.appendChild(el('span', '', bot.name || bot.localBotId || bot.fwBotId));
        box.appendChild(row);
      });
    }
    // Tools & permissions
    box.appendChild(el('h4', 'lk-subh', S.toolsH));
    if (!Array.isArray(conn.tools) || !conn.tools.length) { /* loop129: corrupt seed crashed the whole list */
      box.appendChild(el('p', 'small mut', S.toolsEmpty || S.a2aNoCard || '')); /* loopcont22: was the A2A card copy */
    } else {
      conn.tools.forEach(function (tool) { box.appendChild(toolRow(conn, tool)); });
    }
    // Actions
    var acts = el('div', 'btnrow');
    var test = el('button', 'btn sm', S.btnTest); test.type = 'button';
    test.setAttribute('data-f84', 'lk-test:' + conn.id); /* loop84 */
    test.addEventListener('click', function () {
      f84Pending = 'lk-test:' + conn.id; /* loop84 */
      test.disabled = true;
      api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id) + '/test', { method: 'POST', body: {} })
        .then(function (j) {
          if (j.connection) {
            /* loop129: merge health fields only — replacing the row
               with the test-time projection flipped enabled/
               hasCredential/botEnables back if the owner toggled
               while the test was in flight. */
            var cur129 = state.connections.find(function (x) { return x.id === conn.id; });
            if (cur129) {
              cur129.lastStatus = j.connection.lastStatus;
              cur129.lastErrorClass = j.connection.lastErrorClass;
              cur129.lastTestedAt = j.connection.lastTestedAt;
              cur129.tools = Array.isArray(j.connection.tools) ? j.connection.tools : cur129.tools;
              cur129.toolCount = typeof j.connection.toolCount === 'number' ? j.connection.toolCount : cur129.toolCount;
            }
          }
          if (j.ok) toast(S.testedOk);
          else errRetry155((S.errTest || '').replace('{cls}', clsText(j.errorClass)), function () { test.click(); }); /* loop155 */
          renderMcp();
        })
        .catch(function () { errRetry155(S.errGeneric, function () { test.click(); }); }) /* loop155 */
        .finally(function () { test.disabled = false; });
    });
    acts.appendChild(test);
    var del = el('button', 'linkbtn danger', S.btnDelete); del.type = 'button';
    del.setAttribute('data-f84', 'lk-del:' + conn.id + '|lk-toggle:' + conn.id); /* loop84 */
    del.addEventListener('click', function () {
      if (del.disabled) return; del.disabled = true; /* loopnight44 */
      confirmDanger(S.btnDelete + '：' + conn.name,
        tpl(S.dcDeleteConnBody || '“{name}” and its saved token will be deleted. Every assistant will lose its tools. This cannot be undone.', { name: conn.name }),
        S.btnDelete).then(function (ok) {
        if (!ok) { del.disabled = false; return; }
        f84Pending = 'lk-del:' + conn.id; /* loop84 */
        api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id), { method: 'DELETE' })
          .then(function () {
            state.connections = state.connections.filter(function (x) { return x.id !== conn.id; });
            delete openDetails[conn.id]; delete credDraft129[conn.id]; /* loop129 */
            toast(S.deleted);
            f84Pending = state.connections.length ? 'lk-toggle:' + state.connections[0].id : ''; /* loop84: deleted card cannot take focus, land on first remaining */
            renderMcp();
          })
          .catch(function () { del.disabled = false; errRetry155(S.errGeneric, function () { del.click(); }); }); /* loop155 */
      });
    });
    acts.appendChild(del);
    box.appendChild(acts);
  }
  // Chip groups, not <select>: native selects are banned site-wide;
  // a tool's ruling is two small either/or choices, which chips carry
  // better anyway (the current value is visible without opening
  // anything, and every state is one tap away).
  function chipGroup(pairs, current, onPick) {
    var g = el('div', 'lk-chips');
    var btns = [];
    var cur = current;
    pairs.forEach(function (pair) {
      var b = el('button', 'lk-chip', pair[1]);
      b.type = 'button';
      /* loopnight59: the ruling chips were colour-only — a screen
         reader could not tell ask/always/off apart as state. */
      b.setAttribute('aria-pressed', pair[0] === current ? 'true' : 'false');
      if (pair[0] === current) b.classList.add('is-cur');
      b.addEventListener('click', function () {
        if (pair[0] === cur) return;
        var prev = cur;
        cur = pair[0];
        btns.forEach(function (x) { x.classList.remove('is-cur'); x.setAttribute('aria-pressed', 'false'); });
        b.classList.add('is-cur'); b.setAttribute('aria-pressed', 'true'); /* loopnight59 */
        /* loopnight26: the chip moved optimistically and stayed
           even when the server refused the ruling (e.g. Always
           before the tool is classified read) — the page claimed a
           grant that was never stored. Revert on refusal. */
        /* loopnight48: rapid A->B->C raced two saves; B failing
           after C landed reverted the chips (and tool state) to
           before B, clobbering C. Only the latest pick may revert. */
        var mine = pair[0];
        /* loopnight78: a sync throw in onPick (or a rejection the
           save chain did not convert) escaped here — the chip kept
           claiming a ruling that was never stored, the exact
           loopnight26 defect through the side door. Defer + treat
           rejection as refusal. */
        Promise.resolve().then(function () { return onPick(pair[0], prev); }).then(function (ok) {
          if (ok === false && cur === mine) {
            cur = prev;
            btns.forEach(function (x, i) { x.classList.toggle('is-cur', pairs[i][0] === prev); x.setAttribute('aria-pressed', pairs[i][0] === prev ? 'true' : 'false'); }); /* loopnight59 */
          }
        }, function () {
          if (cur === mine) {
            cur = prev;
            btns.forEach(function (x, i) { x.classList.toggle('is-cur', pairs[i][0] === prev); x.setAttribute('aria-pressed', pairs[i][0] === prev ? 'true' : 'false'); });
          }
        });
      });
      btns.push(b);
      g.appendChild(b);
    });
    return g;
  }
  function toolRow(conn, tool) {
    var row = el('div', 'lk-tool');
    var tx = el('div', 'lk-tool-tx');
    tx.appendChild(el('b', 'mono', tool.name));
    if (tool.description) tx.appendChild(el('small', 'mut', tool.description));
    row.appendChild(tx);
    /* loopnight48: state+risk saves each send BOTH fields; two in
       flight could land out of order and the older body overwrote
       the newer ruling server-side. Serialize per tool, and read
       the fields when the queued save actually runs. */
    /* loop155: retry must re-click the chip — the pick was reverted on
       failure, so re-saving alone would store the reverted values and
       toast "Saved" for a ruling the user never chose. */
    function chipRetry155(idx) {
      return function () { var chips = row.querySelectorAll('.lk-chip'); if (chips[idx]) chips[idx].click(); };
    }
    function save(retry155) {
      var run = function () {
        return api('/agent/hosted/mcp-connections/' + encodeURIComponent(conn.id) + '/tool-pref', {
          method: 'PUT', body: { tool: tool.name, state: tool.state || 'ask', riskClass: tool.riskClass || '' },
        }).then(function () { toast(S.saved); return true; })
          .catch(function () { errRetry155(S.errGeneric, retry155 || function () {}); return false; });
      };
      tool._saveChain = (tool._saveChain || Promise.resolve()).then(run, run);
      return tool._saveChain;
    }
    row.appendChild(chipGroup(
      [['ask', S.toolStateAsk], ['always', S.toolStateAlways], ['off', S.toolStateOff]],
      tool.state || 'ask',
      function (v, prev) { tool.state = v; return save(chipRetry155(['ask', 'always', 'off'].indexOf(v))).then(function (ok) { if (!ok && tool.state === v) tool.state = prev; return ok; }); }, /* loop155 */
    ));
    row.appendChild(chipGroup(
      [['', S.riskUnset], ['read', S.riskRead], ['write', S.riskWrite], ['exec', S.riskExec]],
      tool.riskClass || '',
      function (v, prev) { tool.riskClass = v; return save(chipRetry155(3 + ['', 'read', 'write', 'exec'].indexOf(v))).then(function (ok) { if (!ok && tool.riskClass === v) tool.riskClass = prev; return ok; }); }, /* loop155 */
    ));
    return row;
  }
  /* loop134s: this page froze while it stayed open -- a
     connection tested/enabled/deleted elsewhere, its tool list
     or per-bot switches changing, an A2A agent's card/credential
     state moving, or the cap count drifting never landed until
     reload, and toggle/test/delete stayed live on stale rows.
     Same contract as loop133: 30s visible-only, both lists
     re-read, repaint only on signature change (scroll and
     expanded details already kept by renderMcp/renderA2a),
     failed leg = unknown. Defers while focus is in a field or
     a list button, a confirm is open, the add menu is open, a
     credential draft is kept, or an add form has text. */
  /* loop134s-sig-begin */
  function sigMcp134sFn(j) {
    j = j || {};
    return JSON.stringify([
      (j.connections || []).map(function (c) { c = c || {};
        return [c.id || '', c.name || '', c.url || '', c.origin || '', c.verified ? 1 : 0, /* loop135s */
          c.enabled ? 1 : 0, c.hostedUsable === false ? 0 : 1,
          c.lastStatus || '', c.lastErrorClass || '', c.toolCount || 0,
          c.lastTestedAt || 0, c.hasCredential ? 1 : 0,
          Object.keys(c.botEnables || {}).sort().map(function (k) {
            return [k, c.botEnables[k] ? 1 : 0]; }),
          (c.tools || []).map(function (x) { x = x || {};
            return [x.name || '', x.description || '', x.state || '', x.riskClass || '']; })]; }),
      (j.bots || []).map(function (b) { b = b || {};
        return [b.fwBotId || '', b.name || '', b.localBotId || '']; }),
      j.a2aCount == null ? '' : j.a2aCount, j.limit || 20]);
  }
  function sigA2a134sFn(j) {
    j = j || {};
    return JSON.stringify((j.agents || []).map(function (a) { a = a || {};
      var card = a.card || {};
      return [a.ref || '', a.name || '', a.cardUrl || '', a.cardError || '',
        card.name || '', card.rpcUrl || '',
        (card.skills || []).filter(Boolean).map(function (x) { return x.name || x.id || ''; }),
        a.hasCredential ? 1 : 0, a.credentialName || '', a.enabled ? 1 : 0]; }));
  }
  /* loop134s-sig-end */
  function blocked134s() {
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return true; /* loop136s */
    var menu = $('lkAddMenu');
    if (menu && !menu.hidden) return true;
    if (Object.keys(credDraft129).length || Object.keys(a2aCredDraft129).length) return true;
    var formIds = ['lkName', 'lkUrl', 'lkCred', 'lkA2aName', 'lkA2aCardUrl'];
    for (var i = 0; i < formIds.length; i++) {
      var f = $(formIds[i]);
      if (f && f.value) return true;
    }
    var ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return true;
    if (ae && /^(BUTTON|A)$/.test(ae.tagName || '')) {
      var mcpList = $('lkMcpList'), a2aList = $('lkA2aList');
      if ((mcpList && mcpList.contains(ae)) || (a2aList && a2aList.contains(ae))) return true;
    }
    return false;
  }
  function poll134sTick() {
    if (document.hidden || poll134sBusy || blocked134s()) return;
    poll134sBusy = true;
    Promise.all([loadMcp(true), loadA2a(true)])
      .catch(function () { /* keep rows; next tick retries */ })
      .then(function () { poll134sBusy = false; });
  }
  /* loop135s: the preset catalogue froze as server-rendered
     cards -- a preset connected elsewhere (or in this page's own
     list above) still read as a plain Add with no connected
     state, inviting a duplicate registration. The catalogue
     itself is deploy-static, so no new leg: the existing MCP
     poll paints a Connected badge on preset cards whose origin
     or URL matches a live connection. Add stays available (a
     second account/token on the same preset is legitimate). */
  /* loop135s-sig-begin */
  function normUrl135s(u) {
    return String(u || '').trim().replace(/\/+$/, '').toLowerCase();
  }
  function presetMatched135s(presetId, presetUrl, conns) {
    return (conns || []).some(function (x) {
      return x && ((presetId && x.origin === presetId)
        || (presetUrl && normUrl135s(x.url) === normUrl135s(presetUrl)));
    });
  }
  /* loop135s-sig-end */
  function paintPresets135s() {
    document.querySelectorAll('[data-preset]').forEach(function (btn) {
      var card = btn.closest ? btn.closest('.lk-preset') : null;
      if (!card) return;
      var on = presetMatched135s(btn.getAttribute('data-preset'),
        btn.getAttribute('data-url'), state.connections);
      var badge = card.querySelector('[data-preset-state135]');
      if (on && !badge) {
        badge = el('span', 'lk-badge lk-badge-ok', S.stConnected || '');
        badge.setAttribute('data-preset-state135', '');
        var anchor = card.querySelector('.lk-badge-ok');
        if (anchor && anchor.parentNode) anchor.parentNode.insertBefore(badge, anchor.nextSibling);
        else card.insertBefore(badge, card.firstChild);
        if (badge.previousSibling) badge.parentNode.insertBefore(document.createTextNode(' '), badge);
      } else if (!on && badge) {
        badge.remove();
      }
    });
  }
  function loadMcp(poll134s) {
    var seq = ++loadMcpSeq;
    return api('/agent/hosted/mcp-connections').then(function (j) {
      if (seq !== loadMcpSeq) return loadMcp(); /* loop129: mutation invalidated us; fetch post-mutation truth */
      if (poll134s && blocked134s()) return; /* loop136s: sheet/draft arrived mid-flight: defer, signature not adopted */
      state.connections = Array.isArray(j.connections) ? j.connections.filter(function (c) { return c && c.id; }) : []; /* loop129 */
      state.bots = Array.isArray(j.bots) ? j.bots.filter(function (b) { return b && b.fwBotId; }) : [];
      state.a2aCount = typeof j.a2aCount === 'number' ? j.a2aCount : null;
      state.limit = j.limit || 20;
      paintPresets135s(); /* loop135s: before the unchanged-signature return */
      var sig134s = sigMcp134sFn(j);
      var list134s = $('lkMcpList');
      if (poll134s && sig134s === sigMcp134s && list134s
          && !list134s.querySelector('.bw-stale-fail,[role="alert"]')) return; /* loop134s unchanged */
      sigMcp134s = sig134s;
      renderMcp();
    }).catch(function () {
      if (seq !== loadMcpSeq) return loadMcp(); /* loop129 */
      sigMcp134s = null; /* loop134s: next good poll repaints */
      var list = $('lkMcpList');
      if (!list) return;
      if (poll134s && list.querySelector('[role="alert"]')) return; /* loop134s: same error face */
      if (state.connections.length) {
        /* track1: seeded rows stay + retry tail. */
        if (!list.querySelector('.bw-stale-fail')) {
          var tail = el('div', 'bw-stale-fail');
          tail.appendChild(el('p', 'small mut', S.errLoad));
          var rb = el('button', 'btn sm', S.retry || 'Retry'); rb.type = 'button';
          rb.addEventListener('click', function () { tail.remove(); loadMcp(); });
          tail.appendChild(rb);
          list.appendChild(tail);
        }
        return;
      }
      /* loopnight90: cold-load failure was a bare line, no
         alert role and no retry (warm list already had both). */
      list.innerHTML = '';
      var mcpErr = el('p', 'small mut', S.errLoad); mcpErr.setAttribute('role', 'alert'); list.appendChild(mcpErr);
      var mcpRb = el('button', 'btn sm', S.retry || 'Retry'); mcpRb.type = 'button';
      mcpRb.addEventListener('click', function () { loadMcp(); }); list.appendChild(mcpRb);
    });
  }

  /* ————— A2A ————— */
  function renderA2a() {
    var list = $('lkA2aList');
    if (!list) return;
    var keepY = window.scrollY || 0; /* loopnight47 */
    list.innerHTML = '';
    if (!state.a2a.length) {
      var a2aEm = el('p', 'small mut', S.a2aEmpty); a2aEm.setAttribute('role', 'status'); /* loopnight90 */
      list.appendChild(a2aEm);
      return;
    }
    state.a2a.forEach(function (a) { list.appendChild(a2aItem(a)); });
    renderMcpCapOnly();
    if (keepY) window.scrollTo(0, keepY); /* loopnight47 */
  }
  function renderMcpCapOnly() {
    var cap = $('lkCapLine');
    if (cap) {
      /* loop129: keep the two cap sources in sync — renderMcp read
         the stale a2aCount from the last MCP load, so after an A2A
         add/delete the cap flip-flopped between renders. */
      state.a2aCount = state.a2a.length;
      var total = state.connections.length + state.a2a.length;
      cap.textContent = (S.capLine || '').split('{n}').join(total).split('{limit}').join(state.limit);
    }
  }
  function a2aItem(a) {
    var card = el('div', 'card lk-item');
    var tx = el('div', '');
    var nameRow = el('div', '');
    nameRow.appendChild(el('strong', '', a.name));
    if (a.card && a.card.name && a.card.name !== a.name) {
      nameRow.appendChild(document.createTextNode(' '));
      nameRow.appendChild(el('small', 'mut', a.card.name));
    }
    tx.appendChild(nameRow);
    tx.appendChild(el('div', 'small mut mono', a.cardUrl));
    var stateLine;
    if (a.cardError) stateLine = (S.a2aCardError || '') + ': ' + a.cardError;
    else if (a.card) stateLine = S.a2aReady + (a.card.rpcUrl ? ' · ' + a.card.rpcUrl : '');
    else stateLine = S.a2aNoCard;
    tx.appendChild(el('div', 'small' + (a.cardError ? ' lk-err' : ' mut'), stateLine));
    if (a.card && Array.isArray(a.card.skills) && a.card.skills.length) { /* loop129 */
      tx.appendChild(el('div', 'small mut', a.card.skills.filter(Boolean).map(function (s) { return s.name || s.id; }).filter(Boolean).join(' · ')));
    }
    tx.appendChild(el('div', 'small mut', a.hasCredential ? (S.a2aCredSet + (a.credentialName ? ' (' + a.credentialName + ')' : '')) : S.a2aCredUnset));
    card.appendChild(tx);
    var acts = el('div', 'btnrow');
    var lab = el('label', 'lk-row');
    var sw = document.createElement('input');
    sw.type = 'checkbox'; sw.checked = !!a.enabled;
    sw.addEventListener('change', function () {
      var want = !!sw.checked; sw.disabled = true; /* loopnight44 */
      api('/agent/hosted/external-agents/' + encodeURIComponent(a.ref), { method: 'PATCH', body: { enabled: want } })
        .then(function () { a.enabled = want; sw.disabled = false; toast(S.saved); })
        .catch(function () { sw.checked = !want; sw.disabled = false; errRetry155(S.errGeneric, retryToggle155(sw, want)); }); /* loop155 */
    });
    lab.appendChild(sw);
    lab.appendChild(el('span', '', S.a2aEnabled));
    acts.appendChild(lab);
    var rf = el('button', 'btn sm', S.a2aRefresh); rf.type = 'button';
    rf.addEventListener('click', function () {
      if (rf.disabled) return; rf.disabled = true; /* loopnight44 */
      api('/agent/hosted/external-agents/' + encodeURIComponent(a.ref) + '/refresh', { method: 'POST', body: {} })
        .then(function () { loadA2a(); })
        .catch(function () { rf.disabled = false; errRetry155(S.errGeneric, function () { rf.click(); }); }); /* loop155 */
    });
    acts.appendChild(rf);
    var cb = el('button', 'btn sm', a.hasCredential ? S.a2aCredChange : S.a2aCredAdd); cb.type = 'button';
    cb.addEventListener('click', function () { a2aCredForm(card, a); });
    acts.appendChild(cb);
    var del = el('button', 'linkbtn danger', S.a2aDelete); del.type = 'button';
    del.addEventListener('click', function () {
      if (del.disabled) return; del.disabled = true; /* loopnight44 */
      confirmDanger(S.a2aDelete + '：' + a.name,
        tpl(S.dcDeleteAgentBody || '“{name}” will be removed and can no longer receive delegated work. This cannot be undone.', { name: a.name }),
        S.a2aDelete).then(function (ok) {
        if (!ok) { del.disabled = false; return; }
        api('/agent/hosted/external-agents/' + encodeURIComponent(a.ref), { method: 'DELETE' })
          .then(function () { delete a2aCredDraft129[a.ref]; loadA2a(); toast(S.deleted); })
          .catch(function () { del.disabled = false; errRetry155(S.errGeneric, function () { del.click(); }); }); /* loop155 */
      });
    });
    acts.appendChild(del);
    card.appendChild(acts);
    if (a2aCredDraft129[a.ref]) a2aCredForm(card, a); /* loop129: draft form survives re-render */
    return card;
  }
  function a2aCredForm(card, a) {
    var old = card.querySelector('.lk-credform');
    if (old) { old.remove(); delete a2aCredDraft129[a.ref]; return; } /* loop129: explicit close discards draft */
    var box = el('div', 'lk-credform');
    var nameIn = document.createElement('input');
    nameIn.type = 'text'; nameIn.maxLength = 80; nameIn.dir = 'ltr'; /* loop82 exact identifier */ nameIn.setAttribute('autocapitalize', 'off'); nameIn.spellcheck = false; nameIn.autocomplete = 'off'; /* loopnight61: credential names are exact identifiers */ nameIn.placeholder = S.a2aCredNamePh || ''; nameIn.setAttribute('aria-label', S.a2aCredNamePh || ''); /* loopnight60 */
    if (a.credentialName) nameIn.value = a.credentialName;
    var valIn = document.createElement('input');
    valIn.type = 'password'; valIn.autocomplete = 'off'; valIn.setAttribute('autocapitalize','off'); valIn.spellcheck = false; /* loopnight64 */ valIn.placeholder = S.a2aCredValuePh || ''; valIn.setAttribute('aria-label', S.a2aCredValuePh || ''); /* loopnight60 */
    var draft129 = a2aCredDraft129[a.ref]; /* loop129 */
    if (draft129) { nameIn.value = draft129.name || ''; valIn.value = draft129.value || ''; }
    function keepDraft129() {
      if (nameIn.value || valIn.value) a2aCredDraft129[a.ref] = { name: nameIn.value, value: valIn.value };
      else delete a2aCredDraft129[a.ref];
    }
    nameIn.addEventListener('input', keepDraft129);
    valIn.addEventListener('input', keepDraft129);
    box.appendChild(nameIn);
    box.appendChild(valIn);
    var row = el('div', 'btnrow');
    var save = el('button', 'btn sm primary', S.btnSave); save.type = 'button';
    save.addEventListener('click', function () {
      var v = valIn.value;
      if (!v.trim()) { valIn.focus({ preventScroll: true }); return; } /* loop74: empty save was silent */
      if (save.disabled) return; /* loop129 */
      save.disabled = true; /* loopnight44 */
      api('/agent/hosted/external-agents/' + encodeURIComponent(a.ref) + '/credential', {
        method: 'PUT', body: { name: nameIn.value, secret: v },
      }).then(function () { delete a2aCredDraft129[a.ref]; loadA2a(); toast(S.saved); }).catch(function () { save.disabled = false; errRetry155(S.errGeneric, function () { save.click(); }); }); /* loop155 */
    });
    /* loop74: Enter in either credential field saves. */
    [nameIn, valIn].forEach(function (inp74) {
      inp74.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); save.click(); }
      });
    });
    row.appendChild(save);
    if (a.hasCredential) {
      var clr = el('button', 'btn sm', S.a2aCredClear); clr.type = 'button';
      clr.addEventListener('click', function () {
        if (clr.disabled) return; clr.disabled = true; /* loopnight44 */
        confirmDanger(S.a2aCredClear + '：' + a.name,
          tpl(S.dcClearAgentCredBody || 'The saved credential for “{name}” will be removed. Delegated work may fail until you enter it again.', { name: a.name }),
          S.a2aCredClear).then(function (ok) {
          if (!ok) { clr.disabled = false; return; }
          api('/agent/hosted/external-agents/' + encodeURIComponent(a.ref) + '/credential', { method: 'DELETE' })
            .then(function () { delete a2aCredDraft129[a.ref]; loadA2a(); toast(S.saved); })
            .catch(function () { clr.disabled = false; errRetry155(S.errGeneric, function () { clr.click(); }); }); /* loop155 */
        });
      });
      row.appendChild(clr);
    }
    box.appendChild(row);
    card.appendChild(box);
  }
  function loadA2a(poll134s) {
    var seq = ++loadA2aSeq;
    return api('/agent/hosted/external-agents').then(function (j) {
      if (seq !== loadA2aSeq) return loadA2a(); /* loop129 */
      if (poll134s && blocked134s()) return; /* loop136s: sheet/draft arrived mid-flight: defer, signature not adopted */
      state.a2a = Array.isArray(j.agents) ? j.agents.filter(function (a) { return a && a.ref; }) : []; /* loop129 */
      state.a2aCount = state.a2a.length; /* loop129: cap sync */
      var sig134s = sigA2a134sFn(j);
      var list134s = $('lkA2aList');
      if (poll134s && sig134s === sigA2a134s && list134s
          && !list134s.querySelector('.bw-stale-fail,[role="alert"]')) return; /* loop134s unchanged */
      sigA2a134s = sig134s;
      renderA2a();
    }).catch(function () {
      if (seq !== loadA2aSeq) return loadA2a(); /* loop129 */
      sigA2a134s = null; /* loop134s: next good poll repaints */
      var list = $('lkA2aList');
      if (poll134s && list && list.querySelector('[role="alert"]')) return; /* loop134s: same error face */
      /* loopnight48: a failed refresh wiped a good list (loadMcp
         already keeps seeded rows + retry tail); mirror it. */
      if (list && state.a2a.length) {
        if (!list.querySelector('.bw-stale-fail')) {
          var tail = el('div', 'bw-stale-fail');
          tail.appendChild(el('p', 'small mut', S.errLoad));
          var rb = el('button', 'btn sm', S.retry || 'Retry'); rb.type = 'button';
          rb.addEventListener('click', function () { tail.remove(); loadA2a(); });
          tail.appendChild(rb);
          list.appendChild(tail);
        }
        return;
      }
      if (list) { /* loopnight90: see loadMcp */
        list.innerHTML = '';
        var a2aErr = el('p', 'small mut', S.errLoad); a2aErr.setAttribute('role', 'alert'); list.appendChild(a2aErr);
        var a2aRb = el('button', 'btn sm', S.retry || 'Retry'); a2aRb.type = 'button';
        a2aRb.addEventListener('click', function () { loadA2a(); }); list.appendChild(a2aRb);
      }
    });
  }

  /* ————— forms ————— */
  function wireForms() {
    var form = $('lkAddForm');
    /* loop117: a shown error named a field, then stayed on screen
       (aria-invalid too) while the user fixed that very field. */
    var clearErr117 = function (errId, ids) {
      ids.forEach(function (id) {
        var f117 = $(id);
        if (f117) f117.addEventListener('input', function () {
          var e117 = $(errId); if (e117) e117.hidden = true;
          f117.removeAttribute('aria-invalid'); f117.removeAttribute('aria-describedby');
        });
      });
    };
    clearErr117('lkAddErr', ['lkName', 'lkUrl', 'lkCred']);
    clearErr117('lkA2aErr', ['lkA2aName', 'lkA2aCardUrl']);
    if (form) form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (form.dataset.busy) return; /* loopnight48: mirror a2aForm guard; Enter resubmitted */
      var err = $('lkAddErr');
      var btn = $('lkAddBtn');
      /* loop117: empty name/URL took a server round-trip to a
         generic line with no field named. Say it here, focus it.
         (URL shape stays the server's fold -- bare hosts pass.) */
      var bad117 = !$('lkName').value.trim() ? ['lkName', S.errInvalidName]
        : !$('lkUrl').value.trim() ? ['lkUrl', S.errInvalidUrl] : null;
      if (bad117) {
        if (err) { err.textContent = bad117[1] || S.errGeneric; err.hidden = false; }
        var bf117 = $(bad117[0]);
        bf117.setAttribute('aria-invalid', 'true'); bf117.setAttribute('aria-describedby', 'lkAddErr');
        bf117.focus(); return;
      }
      form.dataset.busy = '1';
      var payload = {
        name: $('lkName').value.trim(),
        url: $('lkUrl').value.trim(),
        credential: $('lkCred').value,
        origin: $('lkOrigin').value || 'custom',
      };
      if (btn) { btn.disabled = true; btn.textContent = S.adding; }
      if (err) err.hidden = true;
      ['lkName', 'lkUrl', 'lkCred'].forEach(function (id) { var f = $(id); if (f) { f.removeAttribute('aria-invalid'); f.removeAttribute('aria-describedby'); } }); /* loopnight60 */
      api('/agent/hosted/mcp-connections', { method: 'POST', body: payload }).then(function () {
        /* loopnight48: only clear what was submitted — fields typed
           for the next connection during the request were wiped. */
        if ($('lkName').value.trim() === payload.name) $('lkName').value = ''; /* loop117: payload trimmed */
        if ($('lkUrl').value.trim() === payload.url) $('lkUrl').value = '';
        if ($('lkCred').value === payload.credential) $('lkCred').value = '';
        if ($('lkOrigin').value === payload.origin) $('lkOrigin').value = 'custom';
        toast(S.addedNoBot || S.saved);
        loadMcp();
      }).catch(function (e) {
        var msg = S.errGeneric;
        var code = e.payload && e.payload.error;
        if (code === 'invalid_name') msg = S.errInvalidName;
        else if (code === 'invalid_url' || code === 'invalid_credential') msg = S.errInvalidUrl;
        else if (code === 'connection_limit') msg = S.errLimit;
        else if (code === 'rate_limited') msg = S.errRate || S.errGeneric; /* loopcont22 */
        else if (code === 'connection_test_failed') msg = (S.errTest || '').replace('{cls}', clsText(e.payload.errorClass));
        /* loopnight60: name the offending field, not just the form. */
        var badId = code === 'invalid_name' ? 'lkName' : code === 'invalid_url' ? 'lkUrl' : code === 'invalid_credential' ? 'lkCred' : '';
        if (badId && err) { var bf = $(badId); if (bf) { bf.setAttribute('aria-invalid', 'true'); bf.setAttribute('aria-describedby', 'lkAddErr'); bf.focus(); /* loop155: error named the field but left the user hunting it */ } }
        if (err) { err.textContent = msg; err.hidden = false; } else toast(msg, { err: true });
      }).finally(function () {
        delete form.dataset.busy;
        if (btn) { btn.disabled = false; btn.textContent = S.add; }
      });
    });
    /* loopnight26: editing the prefilled URL after picking a preset
       kept the preset origin, so a hand-typed endpoint could wear
       the platform-verified badge (the server now also checks the
       URL really is the preset's). Any manual edit = custom. */
    var urlIn = $('lkUrl');
    if (urlIn) urlIn.addEventListener('input', function () { $('lkOrigin').value = 'custom'; });
    document.querySelectorAll('[data-preset]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        $('lkName').value = btn.getAttribute('data-name') || '';
        $('lkUrl').value = btn.getAttribute('data-url') || '';
        /* loop129: a token typed for the previous preset/endpoint
           must not ride to this one — the registration test would
           send it as Bearer to the wrong service. */
        if ($('lkCred')) $('lkCred').value = '';
        $('lkOrigin').value = btn.getAttribute('data-preset') || 'custom';
        /* loop117: preset refilled the fields under a stale error. */
        var pe117 = $('lkAddErr'); if (pe117) pe117.hidden = true;
        ['lkName', 'lkUrl', 'lkCred'].forEach(function (id) { var pf117 = $(id); if (pf117) { pf117.removeAttribute('aria-invalid'); pf117.removeAttribute('aria-describedby'); } });
        var f = $('lkAddForm');
        if (f) f.scrollIntoView({ behavior: scrollBehavior(), block: 'center' }); /* loopnight54 */
        var cred = $('lkCred');
        if (cred) cred.focus();
      });
    });
    var a2aForm = $('lkA2aForm');
    if (a2aForm) {
      $('lkA2aCardUrl').addEventListener('input', function () { var pv = $('lkA2aPreview'); if (pv) pv.innerHTML = ''; var ae117 = $('lkA2aErr'); if (ae117) ae117.hidden = true; /* loop117: stale preview error */ });
      $('lkA2aPreviewBtn').addEventListener('click', function () {
        var pBtn = $('lkA2aPreviewBtn');
        if (pBtn.disabled) return;
        pBtn.disabled = true;
        var url = $('lkA2aCardUrl').value.trim(); /* loop117 */
        var box = $('lkA2aPreview');
        var err = $('lkA2aErr');
        if (!url) { /* loop117: empty preview hit the server */
          pBtn.disabled = false;
          if (err) { err.textContent = S.errInvalidUrl || S.errGeneric; err.hidden = false; }
          $('lkA2aCardUrl').focus(); return;
        }
        if (err) err.hidden = true;
        api('/agent/hosted/external-agents/preview', { method: 'POST', body: { cardUrl: url } }).then(function (j) {
          if ($('lkA2aCardUrl').value.trim() !== url) return; /* loopnight48: stale preview for an edited URL */
          box.innerHTML = '';
          var card = j.card || j.agent || {};
          box.appendChild(el('p', 'small', (card.name || '') + (card.description ? ' — ' + card.description : '')));
        }).catch(function () {
          if ($('lkA2aCardUrl').value.trim() !== url) return; /* loopnight80: stale preview failure blamed the edited URL */
          if (err) { err.textContent = S.errGeneric; err.hidden = false; }
        }).finally(function () { pBtn.disabled = false; });
      });
      a2aForm.addEventListener('submit', function (ev) {
        ev.preventDefault();
        /* loopnight9: no in-flight guard — double-submit
           registered the same A2A agent twice. */
        if (a2aForm.dataset.busy) return;
        var err = $('lkA2aErr');
        /* loop117: empty name/URL server-round-tripped to generic;
           the submit button also never showed its busy state. */
        var badA117 = !$('lkA2aName').value.trim() ? 'lkA2aName'
          : !$('lkA2aCardUrl').value.trim() ? 'lkA2aCardUrl' : '';
        if (badA117) {
          if (err) { err.textContent = (badA117 === 'lkA2aName' ? S.errInvalidName : S.errInvalidUrl) || S.errGeneric; err.hidden = false; }
          $(badA117).focus(); return;
        }
        a2aForm.dataset.busy = '1';
        a2aForm.setAttribute('aria-busy', 'true');
        var aBtn117 = $('lkA2aAddBtn'); if (aBtn117) aBtn117.disabled = true;
        if (err) err.hidden = true;
        var sentName = $('lkA2aName').value.trim(), sentUrl = $('lkA2aCardUrl').value.trim();
        api('/agent/hosted/external-agents', {
          method: 'POST',
          body: { name: sentName, cardUrl: sentUrl },
        }).then(function () {
          if ($('lkA2aName').value.trim() === sentName) $('lkA2aName').value = ''; /* loop117 */
          if ($('lkA2aCardUrl').value.trim() === sentUrl) { $('lkA2aCardUrl').value = ''; $('lkA2aPreview').innerHTML = ''; }
          toast(S.saved);
          loadA2a();
        }).catch(function (e) {
          var code22 = e && e.payload && e.payload.error; /* loopcont22: cap/rate named, not generic */
          if (err) { err.textContent = code22 === 'connection_limit' ? (S.errLimit || S.errGeneric) : code22 === 'rate_limited' ? (S.errRate || S.errGeneric) : S.errGeneric; err.hidden = false; }
        }).finally(function () { delete a2aForm.dataset.busy; a2aForm.removeAttribute('aria-busy'); var ab117 = $('lkA2aAddBtn'); if (ab117) ab117.disabled = false; /* loop117 */ });
      });
    }
  }

  /* B3 add menu (2026-12-09): the three add routes (directory
     presets / paste an address / register an A2A agent) collected
     behind one menu at the top of the page. Entry consolidation
     only — each item anchors to the existing form or directory and
     focuses its first field; the flows behind them are untouched. */
  function wireAddMenu() {
    var btn = $('lkAddMenuBtn');
    var menu = $('lkAddMenu');
    if (!btn || !menu) return;
    function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
    btn.addEventListener('click', function () {
      var open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    menu.querySelectorAll('[data-lk-add]').forEach(function (item) {
      item.addEventListener('click', function () {
        close();
        var kind = item.getAttribute('data-lk-add');
        var focusId = kind === 'url' ? 'lkName' : kind === 'a2a' ? 'lkA2aName' : '';
        if (focusId) {
          var f = $(focusId);
          if (f) setTimeout(function () { f.focus(); }, 350);
        }
      });
    });
    document.addEventListener('click', function (e) {
      if (!menu.hidden && !menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close();
    });
    document.addEventListener('keydown', function (e) {
      /* loopnight75: Escape in a form field below the open menu
         closed it and yanked focus to the add button (mk-dd
         mirror). Only menu/button focus answers Escape. */
      if (e.key === 'Escape' && !e.isComposing && !menu.hidden &&
          (menu.contains(document.activeElement) || btn.contains(document.activeElement)
            || e.target === menu)) { close(); btn.focus(); } /* loop83: Back-stack Escape targets the menu */
    });
  }

  /* loop109: cold load was a bare Loading line until the 30s api
     deadline (loop108 registered). The shell now paints skeleton
     rows; if they are still up at 15s (no seeded rows, read not
     landed), reveal the slow line + a retry that re-runs the
     loader (seq guards supersede the hung read). Seeded rows /
     landed lists have no .skl, so nothing arms over real rows. */
  function armSlow109(listId, loadFn) {
    var list = $(listId);
    if (!list || !list.querySelector('.skl')) return;
    setTimeout(function () {
      if (!list.isConnected || !list.querySelector('.skl')) return;
      if (list.querySelector('[data-slow109]')) return;
      var slow = el('p', 'small mut', S.stateTimeout || '');
      slow.setAttribute('data-slow109', ''); slow.setAttribute('role', 'status');
      var rb = el('button', 'btn sm', S.retry || 'Retry');
      rb.setAttribute('data-slow109', ''); rb.style.minHeight = '48px';
      rb.addEventListener('click', function () {
        slow.remove(); rb.remove(); loadFn(); armSlow109(listId, loadFn);
      });
      list.appendChild(slow); list.appendChild(rb);
    }, 15000);
  }

  setInterval(poll134sTick, 30000); /* loop134s */
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) poll134sTick();
  });
  window.addEventListener('online', poll134sTick);
  wireAddMenu();
  wireForms();
  seedMcp(); /* track1: cache-first paint, fresh read behind it */
  armSlow109('lkMcpList', loadMcp); /* loop109 */
  armSlow109('lkA2aList', loadA2a); /* loop109 */
  loadMcp();
  loadA2a();
})();
