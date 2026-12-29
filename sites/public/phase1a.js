/* BotWork Phase 1A surfaces (2026-12-13): Activity task center,
 * approval grants, memory panel, quota detail, run trace summary.
 * Standalone module beside agent-chat.js: reads window.BW_CHAT for
 * copy (15 languages, server-picked), window.BW_ACTIVE_BOT for the
 * current local bot id, and talks only to the hosted gateway
 * (/agent/hosted/*) — the gateway is the security boundary and
 * every payload it returns is already sanitized/projected.
 * Icons are self-drawn inline SVG; no emoji. Links stay in-app:
 * this module opens no external URLs at all. */
(function () {
  'use strict';
  if (!window.BW_HOSTED) return;
  var S = window.BW_CHAT || {};
  function t(k, fb) { return S[k] || fb || k; }
  function tpl(str, vars) {
    return String(str || '').replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; });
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
      headers: Object.assign(
        { 'Content-Type': 'application/json' },
        method !== 'GET' ? { 'X-CSRF-Token': csrf() } : {}
      ),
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
        if (!res.ok) { var e = new Error((j && j.error) || ('http_' + res.status)); e.status = res.status; e.body = j; throw e; }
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
  function apiGet(path, onFresh) {
    var b = window.BwV2Bridge;
    if (!b || !b.swrJson) return api(path);
    /* loopnight80: a background fresh repaint for a tab the user
       already left re-rendered the CURRENT tab (wiping its inputs),
       and one landing while the user types in this tab rebuilt the
       panel under their fingers. Only the generation that asked
       may repaint, and never over a focused field — the fresh data
       is in the SWR cache for the next explicit render. */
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
        tail.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
        var rb = el('button', 'p1-btn', t('aoRetry', 'Retry')); rb.type = 'button';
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
  function fmtDur(ms) {
    /* loopnight39: negative remaining rendered '-5s', Infinity
       rendered 'Infinityh NaNm'. */
    var raw = Number(ms);
    var s = Math.round((isFinite(raw) && raw > 0 ? raw : 0) / 1000);
    if (s < 60) return s + 's';
    if (s < 3600) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
    return s < 86400 ? Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm' : Math.floor(s / 86400) + 'd ' + Math.floor((s % 86400) / 3600) + 'h'; /* loopnight49 */
  }
  /* loop124: relative times were fetch-time snapshots. The approvals
     "Expires in {t}" never moved and its grant buttons stayed live
     past the deadline; a running run's elapsed froze likewise. The
     chat approval card and the MiniApp already tick from the
     deadline -- these spans now do the same. Expiry repaints the
     approvals tab once (buttons die with the deadline, scroll kept);
     a span is only armed while its deadline is still ahead, so a
     stale server row cannot re-arm an expiry repaint loop. */
  var tick124Timer = 0;
  function tick124Scan() {
    if (document.hidden) return;
    var nodes = document.querySelectorAll('[data-tick124]');
    if (!nodes.length) { clearInterval(tick124Timer); tick124Timer = 0; return; }
    var expired124 = false;
    nodes.forEach(function (n) {
      var at124 = Number(n.getAttribute('data-at124')) || 0;
      if (n.getAttribute('data-tick124') === 'expire') {
        var left124 = at124 - Date.now();
        if (left124 <= 0) { expired124 = true; return; }
        n.textContent = tpl(t('p1ExpiresIn', 'Expires in {t} (expiry counts as deny)'), { t: fmtDur(left124) });
      } else {
        n.textContent = fmtDur(Date.now() - at124);
      }
    });
    if (expired124 && bodyEl && curTab === 'approvals') render(true);
  }
  function tick124Span(kind124, at124, text124) {
    var s124 = el('span', '', text124);
    s124.setAttribute('data-tick124', kind124);
    s124.setAttribute('data-at124', String(at124));
    if (!tick124Timer) tick124Timer = setInterval(tick124Scan, 1000);
    return s124;
  }
  function meta124(parts124) {
    var m124 = el('div', 'p1-meta');
    parts124.filter(function (x) { return x !== '' && x != null; }).forEach(function (x, i) {
      if (i) m124.appendChild(document.createTextNode(' \u00b7 '));
      m124.appendChild(typeof x === 'string' ? document.createTextNode(x) : x);
    });
    return m124;
  }
  function elapsed124(run124) {
    var active124 = ['running', 'waiting', 'paused', 'pausing'].indexOf(run124.status) >= 0;
    return active124 && run124.startedAt
      ? tick124Span('elapsed', Number(run124.startedAt), fmtDur(Date.now() - Number(run124.startedAt)))
      : fmtDur(run124.elapsedMs);
  }
  /* loop125: activity status/step/usage and the approvals list were
     fetch-time snapshots (loop124 registration): a run finished
     elsewhere kept reading Running with live Pause/Cancel, an
     approval decided elsewhere kept its grant buttons, a new one
     never appeared. While the drawer is open on activity/approvals
     (visible, one flight) poll fresh every 5s and repaint kept-scroll
     only when the signature changed; a focused control defers the
     repaint to a later tick instead of being yanked. The SWR cache
     (30s) is dropped before repainting or the stale rows would paint
     again. Hub only refreshes its badge. Failure keeps the rows. */
  var poll125Timer = 0, poll125Busy = false;
  var sig125 = { activity: null, activityPending: null, approvals: null,
    grants: null, tasks: null, delegations: null, quota: null, data: null, protocols: null }; /* loop126 */
  function sigRuns125(runs) { /* loop126: pending is its own leg */
    /* loop349: normalized proven rows only, JSON (joined
       separators could collide on summary text); elapsedMs
       excluded while active (elapsed124 span ticks it from
       startedAt, server elapsed would repaint every poll). */
    return JSON.stringify((runs || []).map(function (r) {
      var o = {}, active349 = ['running', 'waiting', 'paused',
        'pausing'].indexOf(r.status) >= 0;
      Object.keys(r).forEach(function (k) {
        if (k !== 'elapsedMs' || !active349) o[k] = r[k];
      });
      return o;
    }));
  }
  /* loop126: saved grants / tasks / delegations / quota counts / data
     counts were the same fetch-time snapshot class loop125 fixed for
     activity+pending (grants explicitly registered there): a grant
     revoked elsewhere kept its Revoke button, a delegation finished
     elsewhere kept reading running, runs-today froze. Bot-scoped
     signatures carry the bot id. */
  function sigGrants126(rules, bot) {
    /* loop348: normalized proven rules only, JSON (joined
       separators could collide on tool/scope text). */
    return (bot || '') + '#' + JSON.stringify(rules || []);
  }
  function sigTasks126(tasks, bot) {
    /* loop350: normalized proven rows only, JSON (joined
       separators could collide on task text). */
    return (bot || '') + '#' + JSON.stringify(tasks || []);
  }
  function sigDeleg126(list, bot) {
    /* loop350: normalized proven rows only, JSON. */
    return (bot || '') + '#' + JSON.stringify(list || []);
  }
  function sigQuota126(j) {
    /* loop352: normalized proven table only, JSON (the joined
       subset hid accountApi/byokOnly/the hosted-stop nulls
       and collided on source/kind text). */
    return JSON.stringify(j || null);
  }
  function sigData126(d, bot) {
    /* loop351: normalized proven table only, JSON (the joined
       subset hid bots/browsers and collided on count text). */
    return (bot || '') + '#' + JSON.stringify(d || null);
  }
  function sigProto126(list) {
    /* loop351: normalized proven rows only, JSON (id included). */
    return JSON.stringify(list || []);
  }
  function sigAppr125(items) {
    /* loop348: normalized proven items only, JSON of painted
       fields; ageMs/remainingMs excluded (they tick every fetch),
       deadline/overdue are the stable identity of the wait. */
    return JSON.stringify((items || []).map(function (i) {
      var o = {};
      Object.keys(i).forEach(function (k) {
        if (k !== 'ageMs' && k !== 'remainingMs') o[k] = i[k];
      });
      return o;
    }));
  }
  /* loop128: the trace/checkpoints subpages were fetch-time
     snapshots (loop126/127 registration) -- a run finishing
     elsewhere kept reading Running on its trace, a new checkpoint
     never appeared, and header Refresh on either subpage spun
     forever (render() had no trace/checkpoints renderer). Poll
     the open subpage under the tab contract: 5s, visible, one
     flight, failed leg = unknown, signature change only, focused
     control defers, scroll kept, SWR dropped before repaint;
     an error face keeps sig null so the next good poll repaints
     (self-heal). */
  var sub128 = null; /* {kind, run, sig} */
  function subPath128(kind, run) {
    var base = '/agent/hosted/sessions/' + encodeURIComponent(run.sessionId);
    return kind === 'trace'
      ? base + '/runs/' + encodeURIComponent(run.turnRunId || run.runId || '') + '/timeline'
      : base + '/checkpoints';
  }
  function sigTrace128(j, run) {
    /* loop353: normalized proven leg only, JSON (the joined
       subset hid sessionSeq and most snapshot fields and
       collided on summary/tool text). elapsedMs excluded
       while active+ticking (elapsed124 span moves it; server
       elapsedMs=now-start would repaint every poll --
       sigAppr125 remainingMs precedent). */
    var leg353 = j || null;
    if (leg353 && leg353.run && ['running', 'waiting', 'paused',
        'pausing'].indexOf(leg353.run.status) >= 0) {
      var run353 = {};
      Object.keys(leg353.run).forEach(function (k) {
        if (k !== 'elapsedMs') run353[k] = leg353.run[k];
      });
      leg353 = { sessionId: leg353.sessionId,
        turnRunId: leg353.turnRunId, entries: leg353.entries,
        run: run353 };
    }
    return JSON.stringify({
      sessionId: (run && run.sessionId) || '',
      turnRunId: (run && (run.turnRunId || run.runId)) || '',
      leg: leg353 });
  }
  function sigCkpt128(j, run) {
    /* loop354: normalized proven rows only, JSON (the joined
       subset collided when an id carried ':'/'|' across row
       boundaries). Session pinned like sigTrace128. */
    return JSON.stringify({
      sessionId: (run && run.sessionId) || '',
      checkpoints: j || [] });
  }
  function sigSub128(kind, j, run) {
    return kind === 'trace' ? sigTrace128(j, run)
      : sigCkpt128(j, run);
  }
  function poll125Tick() {
    if (!drawer || !bodyEl) { clearInterval(poll125Timer); poll125Timer = 0; return; }
    if (document.hidden || poll125Busy) return;
    /* loop136s: a confirm/pick sheet owns the screen -- defer the
       whole tick (no fetch, no repaint behind it, signatures not
       adopted); the next tick after it closes settles. */
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s */
    var tab = curTab;
    if (tab === 'hub') { refreshBadge95(); return; }
    if (tab === 'trace' || tab === 'checkpoints') { /* loop128 */
      if (!sub128 || sub128.kind !== tab) return;
      poll125Busy = true;
      var sub = sub128, path128 = subPath128(tab, sub.run);
      api(path128).catch(function () { return null; }).then(function (j) {
        if (!j || !drawer || !bodyEl || curTab !== tab || sub128 !== sub) return;
        /* loop353/354: corrupt trace/checkpoints leg = unknown;
           sig/last-good paint untouched, never adopted from an
           unproven leg. */
        var proven353 = tab === 'trace' ? bwTrace353(j, sub.run)
          : bwCkpts354(j, sub.run); /* loop354 */
        if (!proven353) return;
        if (sigSub128(tab, proven353, sub.run) === sub.sig) return;
        if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s mid-flight sheet */
        var ae128 = document.activeElement;
        if (ae128 && bodyEl.contains(ae128) &&
            /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae128.tagName || '')) return;
        apiDrop(path128);
        if (tab === 'trace') renderTrace(sub.run, true);
        else renderCheckpoints(sub.run, true);
      }).catch(function () { /* keep rows; next tick retries */ })
        .then(function () { poll125Busy = false; });
      return;
    }
    if (tab === 'memory') { /* loop129: was the last unpolled tab */
      if (!mem129) return;
      var m129 = mem129;
      if (botId() && botId() !== m129.bot) { render(true); return; }
      poll125Busy = true;
      Promise.all(m129.paths.map(function (p129) {
        return api(p129).catch(function () { return null; });
      })).then(function (res129) {
        if (!drawer || !bodyEl || curTab !== 'memory' || mem129 !== m129) return;
        /* A confirm dialog (delete/reject) owns the screen: repaint
           nothing behind it; sigs stay, next tick retries. */
        if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s */
        res129.forEach(function (res, i) {
          if (!res || mem129 !== m129) return; /* failed leg = unknown */
          if (m129.sigs[i] === undefined) return; /* leg not painted yet */
          var proven347 = bwMemLeg347(i, res, m129); /* loop347: corrupt poll leg keeps last good, sig + SWR untouched */
          if (!proven347) return;
          if (sigMem129(i, proven347, m129.bot) === m129.sigs[i]) return;
          if (memSlotDirty129(m129.slots[i], i)) return; /* draft/focus wins */
          apiDrop(m129.paths[i]);
          m129.repaint(i, proven347); /* only the changed slot repaints */
        });
      }).catch(function () { /* keep rows; next tick retries */ })
        .then(function () { poll125Busy = false; });
      return;
    }
    if (['activity', 'approvals', 'tasks', 'quota', 'data'].indexOf(tab) < 0) return;
    poll125Busy = true;
    var bot = botId(), q = '?bot=' + encodeURIComponent(bot);
    var nil126 = function () { return null; };
    var legs = tab === 'activity'
      ? [api('/agent/hosted/runs').catch(nil126),
         api('/agent/hosted/pending-approvals').catch(nil126)]
      : tab === 'approvals'
      ? [api('/agent/hosted/pending-approvals').catch(nil126),
         bot ? api('/agent/hosted/approval-lists' + q).catch(nil126)
             : Promise.resolve({ rules: [] })]
      : tab === 'tasks'
      ? [bot ? api('/agent/hosted/tasks' + q).catch(nil126) : Promise.resolve(null),
         bot ? api('/agent/hosted/delegations' + q).catch(nil126) : Promise.resolve(null)]
      : tab === 'data'
      ? [bot ? api('/agent/hosted/data-overview' + q).catch(nil126) : Promise.resolve(null),
         api('/agent/hosted/protocols').catch(nil126)]
      : [api('/agent/hosted/quota').catch(nil126)];
    Promise.all(legs).then(function (pair) {
      if (!drawer || !bodyEl || curTab !== tab) return;
      /* loop126: compare only legs that succeeded; a failed leg is
         unknown, never a reason to repaint good rows into an error. */
      var changed = false, drops = [];
      function cmp126(key, sig, drop) {
        if (sig !== sig125[key]) { changed = true; if (drop) drops.push(drop); }
      }
      if (tab === 'activity') {
        /* loop349: corrupt runs leg = unknown; paint/sigs kept,
           only the proven pending badge moves. The pending
           signature settles only with proven runs, or the tick
           would repaint into the last-good keep every 5s. */
        var runs349 = pair[0] ? bwRuns349(pair[0]) : null;
        var pend348 = pair[1] ? bwPending348(pair[1]) : null; /* loop348 */
        if (pend348) updateBadge(pend348.total);
        if (runs349) {
          cmp126('activity', sigRuns125(runs349), '/agent/hosted/runs');
          if (pend348)
            cmp126('activityPending', pend348.total, '/agent/hosted/pending-approvals');
        }
      } else if (tab === 'approvals') {
        /* loop348: corrupt leg = unknown; badge/sig/last-good
           paint untouched, never adopted from an unproven table. */
        var pendA348 = pair[0] ? bwPending348(pair[0]) : null;
        var rules348 = pair[1] ? bwRules348(pair[1]) : null;
        /* Both legs proven or the tick settles nothing: repainting
           on one proven leg while the other is unknown would
           re-fetch into the last-good keep every tick. */
        if (pendA348 && rules348) {
          updateBadge(pendA348.total);
          cmp126('approvals', sigAppr125(pendA348.items), '/agent/hosted/pending-approvals');
          cmp126('grants', sigGrants126(rules348, bot), '/agent/hosted/approval-lists');
        }
      } else if (tab === 'tasks') {
        /* loop350: corrupt leg = unknown; sig/last-good paint
           untouched. Both legs proven or the tick settles
           nothing: repainting on one proven leg while the
           other is unknown would re-fetch into the last-good
           keep every tick. */
        var tasks350 = pair[0] ? bwTasks350(pair[0]) : null;
        var deleg350 = pair[1] ? bwDeleg350(pair[1]) : null;
        if (tasks350 && deleg350) {
          cmp126('tasks', sigTasks126(tasks350, bot), '/agent/hosted/tasks');
          cmp126('delegations', sigDeleg126(deleg350, bot), '/agent/hosted/delegations');
        }
      } else if (tab === 'data') {
        /* loop351: corrupt leg = unknown; sig/last-good paint
           untouched. Both legs proven or the tick settles
           nothing: repainting on one proven leg while the
           other is unknown would re-fetch into the last-good
           keep every tick. */
        var data351 = pair[0] ? bwData351(pair[0]) : null;
        var proto351 = pair[1] ? bwProto351(pair[1]) : null;
        if (data351 && proto351) {
          cmp126('data', sigData126(data351, bot), '/agent/hosted/data-overview');
          cmp126('protocols', sigProto126(proto351), '/agent/hosted/protocols');
        }
      } else if (pair[0]) {
        /* loop352: corrupt leg = unknown; sig/last-good paint
           untouched, never adopted from an unproven table. */
        var quota352 = bwQuota352(pair[0]);
        if (quota352)
          cmp126('quota', sigQuota126(quota352),
            '/agent/hosted/quota');
      }
      if (!changed) return;
      if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return; /* loop136s mid-flight sheet */
      var ae = document.activeElement;
      if (ae && bodyEl.contains(ae) &&
          /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae.tagName || '')) return;
      drops.forEach(function (d) { apiDrop(d); });
      render(true);
    }).catch(function () { /* keep rows; next tick retries */ })
      .then(function () { poll125Busy = false; });
  }
  function poll125Start() {
    if (!poll125Timer) poll125Timer = setInterval(poll125Tick, 5000);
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
  function fmtTime(at) {
    if (!at) return '';
    /* loopnight39: Invalid Date does not throw — try/catch never
       caught it and 'Invalid Date' rendered. */
    var d = bwTs102(at);
    if (isNaN(d.getTime())) return '';
    var o80 = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }; /* loop80: no seconds */
    if (d.getFullYear() !== new Date().getFullYear()) o80.year = 'numeric';
    return d.toLocaleString(document.documentElement.lang || undefined, o80);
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
  function toast(msg, opts) { if (window.BwUi && BwUi.toast) BwUi.toast(msg, opts); else toastFallback76(msg, opts); } /* loop147: opts were swallowed — err/action lost (146 root, same class) */
  /* loop159: failure toast with the working retry — replays only
     the unfinished part with captured input; a failed retry
     re-offers itself instead of going bare. */
  function errRetry159(msg, retryFn) {
    toast(msg, { err: true, actionLabel: t('aoRetry', 'Retry'), onAction: function () {
      Promise.resolve().then(retryFn).catch(function () { errRetry159(msg, retryFn); });
    } });
  }
  /* loop159: bare error lines get the working retry (memory legs
     already had memRetry; these legs had text only). */
  function retryRow159() {
    var r = el('div', 'p1-row');
    r.appendChild(actionBtn(t('aoRetry', 'Retry'), '', async function () { render(); }));
    return r;
  }
  function ask(msg, danger, body, label) {
    return window.BwUi && BwUi.confirm
      ? BwUi.confirm({ title: msg, body: body || '', danger: !!danger, confirmLabel: label || undefined })
      : Promise.resolve(window.confirm(msg + (body ? '\n\n' + body : ''))); /* loopnight91: was silent false = dead button */
  }
  function askText(title, value) {
    return window.BwUi && BwUi.prompt
      ? BwUi.prompt({ title: title, value: value || '' })
      : window.BwPromptFallback150 ? BwPromptFallback150({ title: title, value: value || '' })
      : Promise.resolve(window.prompt(title, value || '')); /* loop150: was null = dead button */
  }


  var ICONS = {
    activity: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12h4l2.5-6 4 12L16 12h5"/></svg>',
    approvals: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l7 2.8V11c0 4.6-2.9 7.7-7 9.2C7.9 18.7 5 15.6 5 11V5.8L12 3z"/><path d="M9 11.6l2.1 2.1 3.9-4"/></svg>',
    memory: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4a4 4 0 0 1 4 4c2.2.5 4 2.3 4 4.6 0 1-.3 1.9-.8 2.7.5.8.8 1.7.8 2.7 0 2.8-2.2 5-5 5H12z"/><path d="M12 4a4 4 0 0 0-4 4c-2.2.5-4 2.3-4 4.6 0 1 .3 1.9.8 2.7-.5.8-.8 1.7-.8 2.7 0 2.8 2.2 5 5 5h3z"/></svg>',
    data: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><ellipse cx="12" cy="5.5" rx="7.5" ry="3"/><path d="M4.5 5.5v13c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3v-13"/><path d="M4.5 12c0 1.7 3.4 3 7.5 3s7.5-1.3 7.5-3"/></svg>',
    tasks: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><path d="M3.5 6l1.2 1.2L7 4.8M3.5 12l1.2 1.2L7 10.8M3.5 18l1.2 1.2L7 16.8"/></svg>',
    quota: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" transform="translate(-1 0)"/></svg>',
    hosted: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 18h10a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.2 8.6 4.5 4.5 0 0 0 7 18z"/></svg>',
    own: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="8" cy="15" r="4.5"/><path d="m11.2 11.8 8.3-8.3M17 6l2.5 2.5M14.5 8.5 17 11"/></svg>',
    sched: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></svg>',
    proj: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 7a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z"/></svg>',
    kb: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4.5A1.5 1.5 0 0 1 6.5 3H19v15H6.7A1.7 1.7 0 0 0 5 19.7z"/><path d="M5 18V4.5M19 18H6.7A1.7 1.7 0 0 0 5 19.7V21h14z"/></svg>',
    flow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="5" cy="6" r="2.4"/><circle cx="19" cy="6" r="2.4"/><circle cx="12" cy="18" r="2.4"/><path d="M7.2 7.2 10.4 15.8M16.8 7.2 13.6 15.8M7.4 6h9.2"/></svg>',
    chan: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9 7V3.5M15 7V3.5M7 7h10v3a5 5 0 0 1-10 0z"/><path d="M12 15v5.5"/></svg>',
    hub: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="3.5" width="7" height="7" rx="2"/><rect x="13.5" y="3.5" width="7" height="7" rx="2"/><rect x="3.5" y="13.5" width="7" height="7" rx="2"/><rect x="13.5" y="13.5" width="7" height="7" rx="2"/></svg>',
  };

  var style = el('style');
  style.textContent = [
    '.p1-scrim{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:90}' /* loop136s */,
    '.p1-drawer{position:fixed;top:0;right:0;bottom:0;width:min(440px,94vw);z-index:91; /* loop136s */background:var(--bg-soft,var(--card,#fff));color:var(--ink,#111);box-shadow:-16px 0 48px rgba(0,0,0,.32);border-inline-start:1px solid var(--line,#ddd);display:flex;flex-direction:column}',
    '[dir=rtl] .p1-drawer{right:auto;left:0;box-shadow:12px 0 40px rgba(0,0,0,.25)}',
    '.p1-hd{display:flex;align-items:center;gap:8px;padding:14px 16px;border-bottom:1px solid var(--line,rgba(128,128,128,.25))}',
    '.p1-hd h2{font-size:19px;font-weight:700;letter-spacing:-.01em;margin:0;flex:1}',
    '.p1-tabs{display:flex;gap:6px;padding:10px 16px 0;flex-wrap:wrap}',
    '.p1-tab{border:1px solid var(--line,rgba(128,128,128,.35));background:var(--chip,transparent);color:var(--ink-2,inherit);border-radius:999px;padding:7px 14px;cursor:pointer;font-size:13px;font-weight:600;transition:background .18s,color .18s}',
    '.p1-tab.on{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p1-body{overflow-y:auto;-webkit-overflow-scrolling:touch;overscroll-behavior:contain;padding:14px 16px calc(120px + env(safe-area-inset-bottom,0px));flex:1;scroll-padding-bottom:120px}',
    '.p1-sec{font-size:12px;letter-spacing:.04em;text-transform:uppercase;opacity:.65;margin:18px 0 8px}',
    '.p1-sec:first-child{margin-top:0}',
    '.p1-card{border:1px solid var(--line,rgba(128,128,128,.25));border-radius:18px;padding:14px 16px;margin-bottom:10px;background:var(--card,#fff);box-shadow:0 1px 2px rgba(0,0,0,.04)}',
    '.p1-card-t{font-weight:600;font-size:14px;word-break:break-word}',
    '.p1-src{display:flex;align-items:center;gap:8px}',
    '.p1-src svg{flex:none}',
    '.p1-src .p1-meta{margin-top:0}',
    '.p1-meta{font-size:12.5px;opacity:.75;margin-top:4px;line-height:1.55;word-break:break-word}',
    '.p1-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center}',
    '.p1-btn{border:1px solid var(--line,rgba(128,128,128,.4));background:var(--chip,transparent);color:inherit;border-radius:999px;padding:7px 14px;cursor:pointer;font-size:13px;font-weight:600;min-height:36px}',
    '.p1-btn.primary{background:var(--accent,#2563eb);color:var(--accent-ink,#fff);border-color:transparent}',
    '.p1-btn.danger{color:var(--bad,#c0392b)}',
    '.p1-btn:disabled{opacity:.5;cursor:default}',
    '.p1-badge{display:inline-block;min-width:18px;text-align:center;border-radius:999px;background:var(--bad,#c0392b);color:#fff;font-size:12px;padding:1px 6px;margin-inline-start:6px;vertical-align:2px}',
    '.p1-empty{opacity:.65;font-size:13.5px;padding:14px 2px}',
    '.p1-tl{border-inline-start:2px solid var(--line,rgba(128,128,128,.35));margin:6px 0 6px 6px;padding-inline-start:14px}',
    '.p1-tl-it{position:relative;padding:6px 0;font-size:13px}',
    '.p1-tl-it:before{content:"";position:absolute;inset-inline-start:-19px;top:12px;width:8px;height:8px;border-radius:50%;background:var(--accent,#2563eb)}',
    '.p1-ta{width:100%;box-sizing:border-box;border:1px solid var(--line,rgba(128,128,128,.4));border-radius:10px;background:transparent;color:inherit;padding:8px;font:inherit;font-size:13.5px;min-height:64px}',
    '.p1-est{font-size:12px;opacity:.7;margin:0 4px 6px}',
    '.p1-switch{display:flex;align-items:center;gap:10px;font-size:13.5px}',
    '.p1-search{width:100%;box-sizing:border-box;border:1px solid var(--line,rgba(128,128,128,.4));border-radius:14px;background:var(--card,#fff);color:inherit;padding:10px 14px;font:inherit;font-size:14px;min-height:44px}',
    '.p1-check{display:flex;gap:10px;align-items:flex-start;padding:6px 0;font-size:14px;line-height:1.45}',
    '.p1-check .box{flex:none;width:20px;height:20px;border:1.5px solid var(--line,rgba(128,128,128,.55));border-radius:6px;margin-top:1px;position:relative}',
    '.p1-check.done .box{background:var(--ink,#111);border-color:transparent}',
    '.p1-check.done .box:after{content:"";position:absolute;left:6px;top:2.5px;width:5px;height:10px;border:solid var(--bg,#fff);border-width:0 2px 2px 0;transform:rotate(42deg)}',
    '.p1-check.done .tx{opacity:.55;text-decoration:line-through}',
    '.p1-kv{display:flex;justify-content:space-between;gap:12px;padding:5px 0;font-size:13.5px}',
    '.p1-kv b{font-weight:600;text-align:end;word-break:break-word}',
    '.p1-hub-group{border:1px solid var(--line,rgba(128,128,128,.25));border-radius:20px;background:var(--card,#fff);overflow:hidden;margin-bottom:12px}',
    '.p1-hub-row{display:flex;align-items:center;gap:12px;width:100%;min-height:56px;padding:8px 14px;background:none;border:0;border-top:1px solid var(--line,rgba(128,128,128,.18));color:inherit;font:inherit;font-size:15px;text-align:start;cursor:pointer}',
    '.p1-hub-row:first-child{border-top:0}',
    '.p1-hub-row:active{transform:scale(.99)}',
    '.p1-hub-ic{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;flex:none;border-radius:11px;background:var(--chip,rgba(128,128,128,.14))}',
    '.p1-hub-tx{flex:1;min-width:0}',
    '.p1-hub-chev{opacity:.5;font-size:18px;line-height:1}',
    '[dir=rtl] .p1-hub-chev{transform:scaleX(-1)}',
    /* Long locales (de: back+title+refresh+close) wrap instead of
     * pushing close off-screen; buttons never shrink-wrap text. */
    '.p1-hd{flex-wrap:wrap}',
    '.p1-hd .p1-btn{flex:none;padding:7px 10px}',
    '.p1-hd h2{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
  '.p1-drawer input,.p1-drawer select,.p1-drawer textarea{max-width:100%}','@media (max-width:720px){.p1-drawer{width:100%;border-inline-start:0}}',].join('\n');
  document.head.appendChild(style);

  var drawer = null, bodyEl = null, titleEl = null, backBtn = null, curTab = 'hub', renderGen = 0;
  var a11yRelease = null, syncTabs = null;
  function editingIn(root) {
    var ae = document.activeElement;
    return !!(root && ae && root.contains(ae) && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || ''));
  }
  function closeDrawer() { if (poll125Timer) { clearInterval(poll125Timer); poll125Timer = 0; } renderGen++; sub128 = null; mem129 = null; /* loop125/128/129 */ if (drawer) { if (a11yRelease) { a11yRelease(); a11yRelease = null; } drawer.remove(); drawer = null; bodyEl = null; } }
  function openDrawer(tab) {
    curTab = ['hub','activity','approvals','memory','tasks','data','quota'].indexOf(tab) >= 0 ? tab : 'activity'; /* liveturn1 audit: illegal tab spun loading forever */
    if (!drawer) {
      var scrim = el('div', 'p1-scrim');
      scrim.addEventListener('click', closeDrawer);
      var panel = el('section', 'p1-drawer');
      panel.setAttribute('role', 'dialog');
      panel.setAttribute('aria-modal', 'true');
      var hd = el('div', 'p1-hd');
      backBtn = el('button', 'p1-btn', '\u2039 ' + t('hubTitle', 'Workbench'));
      backBtn.type = 'button';
      backBtn.addEventListener('click', function () { curTab = 'hub'; render(); });
      titleEl = el('h2', '', ''); titleEl.id = 'p1Title';
      var refresh = el('button', 'p1-btn', t('p1Refresh', 'Refresh'));
      refresh.type = 'button';
      refresh.addEventListener('click', function () { render(); });
      var close = el('button', 'p1-btn', t('p1Close', 'Close'));
      close.type = 'button';
      close.addEventListener('click', closeDrawer);
      hd.append(backBtn, titleEl, refresh, close);
      var tabs = el('div', 'p1-tabs');
      [['activity', 'p1Activity'], ['approvals', 'p1Approvals'], ['memory', 'p1Memory'], ['tasks', 'fmTasks'], ['data', 'fmData'], ['quota', 'p1Quota']]
        .forEach(function (pair) {
          var b = el('button', 'p1-tab', t(pair[1], pair[0]));
          b.type = 'button';
          b.dataset.tab = pair[0];
          b.addEventListener('click', function () { curTab = pair[0]; render(); });
          tabs.appendChild(b);
        });
      bodyEl = el('div', 'p1-body');
      panel.append(hd, tabs, bodyEl);
      drawer = el('div');
      drawer.append(scrim, panel);
      document.body.appendChild(drawer);
      drawer._tabs = tabs;
      if (window.BwUi && BwUi.tablistA11y) syncTabs = BwUi.tablistA11y(tabs, bodyEl, 'p1');
      if (window.BwUi && BwUi.dialogA11y) a11yRelease = BwUi.dialogA11y(panel, { labelledBy: 'p1Title', close: closeDrawer });
    }
    poll125Start(); /* loop125 */
    render();
  }
  function render(keep) {
    if (!drawer || !bodyEl) return;
    var keepScroll = keep ? bodyEl.scrollTop : 0; /* track1 */
    var titles = { hub: 'hubTitle', activity: 'p1Activity', approvals: 'p1Approvals', memory: 'p1Memory', tasks: 'fmTasks', data: 'fmData', quota: 'p1Quota', trace: 'p1Trace', checkpoints: 'p2Checkpoints' };
    titleEl.textContent = t(titles[curTab] || 'hubTitle', 'Workbench');
    if (backBtn) backBtn.hidden = curTab === 'hub';
    if (drawer._tabs) drawer._tabs.style.display = curTab === 'hub' ? 'none' : '';
    drawer._tabs.querySelectorAll('.p1-tab').forEach(function (b) {
      b.classList.toggle('on', b.dataset.tab === curTab);
    });
    if (syncTabs) syncTabs(curTab);
    if ((curTab === 'trace' || curTab === 'checkpoints') &&
        sub128 && sub128.kind === curTab) { /* loop128: was skeleton-forever */
      if (!keep) apiDrop(subPath128(curTab, sub128.run));
      if (curTab === 'trace') renderTrace(sub128.run, keep);
      else renderCheckpoints(sub128.run, keep);
      return;
    }
    var gen = ++renderGen, tab = curTab;
    /* track1: background refresh keeps the current paint (no
       skeleton flash, scroll restored after repaint). */
    var hasPaint = keep && bodyEl.children.length && !bodyEl.querySelector('.bw-state');
    var loading = hasPaint ? null : window.BwUi && BwUi.state ? BwUi.state({
      kind: 'loading', title: t('stateLoading', 'Loading…'), skeleton: 4, gen: gen, /* loop108: phase45/69/spaces skeleton parity */
      currentGen: function () { return renderGen; },
      timeoutText: t('stateTimeout', 'This is taking a while — you can retry'),
      action: { label: t('stateRetry', 'Retry'), onClick: function () { render(); } },
    }) : (function () { var n = el('p', 'p1-empty', t('stateLoading', 'Loading…')); n.setAttribute('role', 'status'); n.setAttribute('aria-busy', 'true'); return n; })(); /* loopnight90: bare … said nothing */
    if (loading) bodyEl.replaceChildren(loading);
    var fn = { hub: renderHub, activity: renderActivity, approvals: renderApprovals, memory: renderMemory, tasks: renderTasks, data: renderData, quota: renderQuota }[curTab];
    /* loopnight80: renderers only checked curTab — a same-tab
       re-render (refresh twice, search, page flip) let the older
       response land last and paint stale rows/badge. phase45/69
       already pass gen; mirror it. */
    if (fn) Promise.resolve().then(function () { return fn(gen); }).then(function () { /* loopnight78 sync-throw settle, see phase45 render */
      if (keep && bodyEl && gen === renderGen) bodyEl.scrollTop = keepScroll;
    }).catch(function () {
      if (!bodyEl || gen !== renderGen || tab !== curTab) return; // stale request: never overwrite newer panel
      if (hasPaint) return; /* track1: old rows stay on refresh failure */
      var err = window.BwUi && BwUi.state ? BwUi.state({
        kind: 'error', title: t('p1LoadFail', 'Could not load. Please retry.'),
        action: { label: t('stateRetry', 'Retry'), onClick: function () { render(); } },
      }) : (function () { /* loopnight90: fallback kept no retry */
        var n = el('div', 'p1-empty'); n.setAttribute('role', 'alert');
        n.appendChild(el('p', '', t('p1LoadFail', 'Could not load. Please retry.')));
        var rb = el('button', 'p1-btn', t('stateRetry', 'Retry')); rb.type = 'button';
        rb.addEventListener('click', function () { render(); }); n.appendChild(rb); return n;
      })();
      if (err) bodyEl.replaceChildren(err);
    });
  }
  function secTitle(text) { return el('p', 'p1-sec', text); }
  /* loopnight90: p1-empty served loading/error/empty alike with
     no role; error lines now announce as alerts. */
  function p1State(kind, text) {
    var n = el('p', 'p1-empty', text);
    n.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (kind === 'loading') n.setAttribute('aria-busy', 'true');
    return n;
  }
  /* loop108: checkpoints/trace painted a bare Loading line with no
     skeleton, no 15s slow retry and NO catch — a failed fetch left
     Loading forever (only a toast, back row gone), and retryRow159's
     render() has no checkpoints/trace renderer, so it would spin
     again. Same BwUi.state card as the drawer; retry re-runs the
     sub-renderer itself; failure keeps a way back (spaces editor). */
  function subLoad108(retryFn) {
    if (window.BwUi && BwUi.state) {
      var node = BwUi.state({
        kind: 'loading', title: t('stateLoading', 'Loading…'), skeleton: 3,
        timeoutText: t('stateTimeout', 'This is taking a while — you can retry'),
        action: { label: t('stateRetry', 'Retry'), onClick: retryFn },
      });
      if (node) return node;
    }
    var fb = el('div', 'p1-empty'); fb.setAttribute('role', 'status'); fb.setAttribute('aria-busy', 'true');
    fb.appendChild(el('p', '', t('stateLoading', 'Loading…')));
    return fb;
  }
  function subFail108(retryFn) {
    bodyEl.replaceChildren();
    var back = el('div', 'p1-row');
    back.appendChild(actionBtn(t('p1Activity', 'Activity'), '', async function () { curTab = 'activity'; render(); }));
    bodyEl.appendChild(back);
    var err = window.BwUi && BwUi.state ? BwUi.state({
      kind: 'error', title: t('p1LoadFail', 'Could not load. Please retry.'),
      action: { label: t('stateRetry', 'Retry'), onClick: retryFn },
    }) : null;
    if (err) bodyEl.appendChild(err);
    else {
      bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
      var row = el('div', 'p1-row');
      row.appendChild(actionBtn(t('aoRetry', 'Retry'), '', async function () { return retryFn(); }));
      bodyEl.appendChild(row);
    }
  }
  function actionBtn(label, cls, fn) {
    var b = el('button', 'p1-btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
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

  /* ---------- 1A-2 Activity + 1A-4 trace ---------- */
  /* loop349: activity runs leg + pause/resume/cancel receipts
     strict proof (loop348 residual). The runs leg painted
     (pair[0] && pair[0].runs) || [] as fact: {} was the proven
     "No runs yet", duplicate/object/string rows rode onto cards
     with live Pause/Resume/Cancel/Fork buttons, status
     finished+runStatus was ignored so failed/capped/refused
     runs read Done/"finished", a corrupt poll overwrote the
     last good paint and signature, and pause/resume/cancel
     receipts were any 2xx JSON (render unproven). Server
     shapes: gateway {runs,active} (this client asks no limit)
     over projectRunSnapshot rows; fw status running|pausing|
     paused|waiting|finished (idle excluded from /api/runs),
     finished carries runStatus completed|failed|cancelled|
     capped|refused|interrupted, active rows first startedAt
     asc then finished lastEvent.at desc, turnRunId/runId both
     run-<digits> (runId active only, summary/checklist/
     checkpointIds finished only). Pause/resume gateway 202
     {ok:true,action}; cancel fw {sessionId,runId,
     cancelling:true,releasedWaits} or gateway queued/
     alreadyFinished shapes. Unknown is not empty or success:
     corrupt runs are the error face cold and keep the last
     good paint/sig on fresh/poll; an unproven receipt keeps
     the card and throws into the existing failure toast.
     Only normalized rows paint or enter signatures (status =
     effective terminal word). bw*347/348 primitives are
     hoisted function declarations in this IIFE. Zero new keys. */
  function bwRunId349(v) {
    return typeof v === 'string' && /^run-\d{1,19}$/.test(v);
  }
  function bwRun349(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
    var keys349 = ['sessionId', 'runId', 'turnRunId', 'status',
      'runStatus', 'summary', 'taskKind', 'step', 'startedAt',
      'elapsedMs', 'pausedMs', 'pendingInterrupts', 'usage',
      'lastEvent', 'checklist', 'checkpointIds'];
    if (Object.keys(r).some(function (k) {
      return keys349.indexOf(k) < 0; })) return null;
    var active349 = ['running', 'pausing', 'paused', 'waiting']
      .indexOf(r.status) >= 0;
    if (!active349 && r.status !== 'finished') return null;
    if (!bwKey348(r.sessionId, 256) || !bwRunId349(r.turnRunId))
      return null;
    if (r.taskKind !== undefined && r.taskKind !== 'coding'
        && r.taskKind !== 'general') return null;
    if (!bwCnt347(r.step) || !bwTs347(r.startedAt)
        || !bwCnt347(r.elapsedMs) || !bwCnt347(r.pausedMs)
        || r.pausedMs > r.elapsedMs
        || !bwCnt347(r.pendingInterrupts)) return null;
    if (r.status === 'waiting' && r.pendingInterrupts < 1) return null;
    var u = r.usage;
    if (!u || typeof u !== 'object' || Array.isArray(u)
        || Object.keys(u).length !== 5
        || !bwCnt347(u.modelCalls) || !bwCnt347(u.inputTokens)
        || !bwCnt347(u.outputTokens) || !bwCnt347(u.cachedInputTokens)
        || typeof u.costUsd !== 'number' || !isFinite(u.costUsd)
        || u.costUsd < 0 || u.costUsd > 1e12) return null;
    var le = r.lastEvent;
    if (!le || typeof le !== 'object' || Array.isArray(le)
        || Object.keys(le).length !== 2
        || !bwName347(le.type, 81) || !bwTs347(le.at)
        || le.at < r.startedAt) return null;
    var eff349;
    if (active349) {
      if (!bwRunId349(r.runId) || r.runStatus !== undefined
          || r.summary !== undefined || r.checklist !== undefined
          || r.checkpointIds !== undefined) return null;
      /* No generatedAt on this leg: elapsed is server-now minus
         startedAt, pinned within a 5m clock/fetch tolerance. */
      if (Math.abs(r.elapsedMs
          - Math.max(0, Date.now() - r.startedAt)) > 300000)
        return null;
      eff349 = r.status;
    } else {
      if (r.runId !== undefined
          || ['completed', 'failed', 'cancelled', 'capped',
              'refused', 'interrupted'].indexOf(r.runStatus) < 0
          || !bwOptText348(r.summary, 501)) return null;
      if (r.elapsedMs > le.at - r.startedAt) return null;
      if (r.runStatus === 'interrupted'
          && r.elapsedMs !== le.at - r.startedAt) return null;
      if (r.checklist !== undefined) {
        var cl = r.checklist;
        if (!cl || typeof cl !== 'object' || Array.isArray(cl)
            || Object.keys(cl).length !== 4
            || !bwCnt347(cl.done) || !bwCnt347(cl.answered)
            || !bwCnt347(cl.toSend) || !bwCnt347(cl.hanging))
          return null;
      }
      if (r.checkpointIds !== undefined) {
        if (!Array.isArray(r.checkpointIds)
            || r.checkpointIds.length > 20) return null;
        var seenCk349 = {};
        for (var ci349 = 0; ci349 < r.checkpointIds.length; ci349++) {
          var ck349 = r.checkpointIds[ci349];
          if (typeof ck349 !== 'string' || !ck349
              || !bwText347(ck349, 81) || seenCk349[ck349]) return null;
          seenCk349[ck349] = 1;
        }
      }
      eff349 = r.runStatus;
    }
    var out = { sessionId: r.sessionId, turnRunId: r.turnRunId,
      status: eff349, step: r.step, startedAt: r.startedAt,
      elapsedMs: r.elapsedMs,
      usage: { modelCalls: u.modelCalls, inputTokens: u.inputTokens,
        outputTokens: u.outputTokens, costUsd: u.costUsd },
      _last349: le.at, _active349: active349 };
    if (active349) out.runId = r.runId;
    if (r.summary !== undefined) out.summary = r.summary;
    return out;
  }
  function bwRuns349(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || !Array.isArray(j.runs)
        || !bwCnt347(j.active)
        || Object.keys(j).length !== 2) return null;
    var rows = [], seenSess349 = {}, seenTurn349 = {}, seenRun349 = {};
    var activeN349 = 0, seenFinished349 = false;
    var prevActiveStart349 = -1, prevFinishedLast349 = Infinity;
    for (var i = 0; i < j.runs.length; i++) {
      var row = bwRun349(j.runs[i]);
      if (!row || seenSess349[row.sessionId]
          || seenTurn349[row.turnRunId]
          || (row.runId && seenRun349[row.runId])) return null;
      seenSess349[row.sessionId] = 1;
      seenTurn349[row.turnRunId] = 1;
      if (row.runId) seenRun349[row.runId] = 1;
      if (row._active349) {
        if (seenFinished349
            || row.startedAt < prevActiveStart349) return null;
        prevActiveStart349 = row.startedAt;
        activeN349++;
      } else {
        seenFinished349 = true;
        if (row._last349 > prevFinishedLast349) return null;
        prevFinishedLast349 = row._last349;
      }
      delete row._last349;
      delete row._active349;
      rows.push(row);
    }
    return activeN349 === j.active ? rows : null;
  }
  function bwRunControlReceipt349(j, action) {
    return bwHead347(j, false) && j.ok === true && j.action === action;
  }
  function bwCancelReceipt349(j, sessionId, runId) {
    if (!bwHead347(j, false) || j.sessionId !== sessionId) return false;
    if (j.alreadyFinished === true)
      return j.ok === true && j.state === 'finished'
        && j.runId === runId && j.cancelling === undefined
        && j.queued === undefined
        && (j.activeRunId === undefined || bwRunId349(j.activeRunId));
    if (j.queued === true)
      return j.ok === true && j.cancelling === true
        && j.state === 'queued' && j.queueId === runId;
    return j.ok === undefined && j.cancelling === true
      && j.runId === runId && bwCnt347(j.releasedWaits)
      && j.queued === undefined && j.alreadyFinished === undefined
      && j.state === undefined;
  }
  var STATUS_GROUP = {
    running: 'p1Running', pausing: 'p1Running', waiting: 'p1Waiting',
    paused: 'p1Paused', failed: 'p1Failed', error: 'p1Failed', interrupted: 'p2Interrupted',
    completed: 'p1Done', done: 'p1Done', cancelled: 'p1Done', canceled: 'p1Done',
    capped: 'p1Failed', refused: 'p1Failed', finished: 'p1Done', /* loop349 */
  };
  /* loop355: fork receipt strict proof (loop354 residual
     "phase1a fork receipt"). The Branch button accepted any
     2xx JSON with a truthy sessionId and handed it to
     BwBranch108.fromFwId: ok:false, a receipt naming the
     origin session itself (branch stamped with the origin
     fwId), extra/error fields, a missing fwBotId and corrupt
     seedCount/cutSeq all rode through, and whatever the
     materialiser then refused was toasted as "The original
     conversation no longer exists" -- a false state, the
     origin may exist and the receipt is simply unproven --
     with no retry under the same idempotency key, unlike
     agent-chat branchFromMessage (loop323). Server shapes:
     gateway fork 201 exactly {ok:true,sessionId,fwBotId,
     seedCount,cutSeq} (seedCount/cutSeq pass through the fw
     values ?? null, so null is a corrupt fw hop); fw fork
     mints a fresh id (409 if it exists, never the origin),
     seedCount is the copied seed length and cutSeq the last
     seed seq, 0 exactly when the seed is empty. Unknown is
     not success and not origin-gone: an unproven receipt
     retries under the same idempotency key (the gateway
     merges/replays it), then throws into the existing
     failure toast; only a proven, normalized receipt reaches
     fromFwId, and only its refusal reads origin-gone.
     bw*347/348 helpers are hoisted declarations in this IIFE.
     Zero new keys. */
  function bwForkReceipt355(j, run) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || Object.keys(j).length !== 5 || j.ok !== true || !run
        || !bwKey348(j.sessionId, 256)
        || j.sessionId === run.sessionId
        || !bwKey348(j.fwBotId, 256)
        || !bwCnt347(j.seedCount) || !bwCnt347(j.cutSeq)
        || (j.seedCount === 0) !== (j.cutSeq === 0)) return null;
    return { ok: true, sessionId: j.sessionId,
      fwBotId: j.fwBotId, seedCount: j.seedCount,
      cutSeq: j.cutSeq };
  }
  function runCard(run) {
    var card = el('div', 'p1-card');
    card.appendChild(el('div', 'p1-card-t', run.summary || t(STATUS_GROUP[run.status] || 'p1Status', run.status || '')));
    var u = run.usage || {};
    var meta = [
      t(STATUS_GROUP[run.status] || 'p1Status', run.status || ''),
      tpl(t('p1Step', 'Step {n}'), { n: run.step || 0 }),
      elapsed124(run), /* loop124 */
      tpl(t('p1UsageLine', '{calls} model calls · in {tin} · out {tout} · ~${cost}'), {
        calls: fmtGrp99(u.modelCalls), tin: fmtGrp99(u.inputTokens), tout: fmtGrp99(u.outputTokens), /* loopnight99: grouped like the settled usage line */
        cost: fmtCost99(u.costUsd),
      }),
    ];
    if (run.startedAt) meta.push(fmtTime(run.startedAt));
    card.appendChild(meta124(meta)); /* loop124 */
    var row = el('div', 'p1-row');
    var runId = run.turnRunId || run.runId || '';
    var base = '/agent/hosted/sessions/' + encodeURIComponent(run.sessionId) + '/runs/' + encodeURIComponent(runId);
    if (runId && (run.status === 'running' || run.status === 'waiting')) {
      row.appendChild(actionBtn(t('p1Pause', 'Pause'), '', async function () {
        return api(base + '/pause', { method: 'POST', body: {} })
          .then(function (j) { /* loop349 */
            if (!bwRunControlReceipt349(j, 'pause'))
              throw new Error('run_control_receipt_unknown349');
            render();
          });
      }));
    }
    if (runId && (run.status === 'paused' || run.status === 'pausing')) {
      row.appendChild(actionBtn(t('p1ResumeRun', 'Resume'), 'primary', async function () {
        return api(base + '/resume', { method: 'POST', body: {} })
          .then(function (j) { /* loop349 */
            if (!bwRunControlReceipt349(j, 'resume'))
              throw new Error('run_control_receipt_unknown349');
            render();
          });
      }));
    }
    if (runId && ['running', 'waiting', 'paused', 'pausing'].indexOf(run.status) >= 0) {
      row.appendChild(actionBtn(t('p1CancelRun', 'Cancel run'), 'danger', async function () {
        return api(base + '/cancel', { method: 'POST', body: {} })
          .then(function (j) { /* loop349 */
            if (!bwCancelReceipt349(j, run.sessionId, runId))
              throw new Error('cancel_receipt_unknown349');
            render();
          });
      }));
    }
    if (runId) {
      row.appendChild(actionBtn(t('p1ViewTrace', 'View trace'), '', async function () { return renderTrace(run); }));
    }
    // Phase 2 durable: branch (fork) from completed turns and
    // checkpoint rollback live on the session, not the run — a
    // restart-interrupted run is never silently re-run; the user
    // branches and continues explicitly.
    if (run.sessionId) {
      var sessBase = '/agent/hosted/sessions/' + encodeURIComponent(run.sessionId);
      row.appendChild(actionBtn(t('p2Fork', 'Branch from here'), '', async function () {
        /* loopnight108: this fork used to mint a framework session no
           local conversation pointed at ("refresh the list" opened
           nothing), with no idempotency — a lost response retried into
           a second orphan. Same key across transient retries, then
           agent-chat materialises the local branch. */
        var idem = 'br' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
        var j = null, lastErr = null;
        for (var attempt = 0; attempt < 3 && !j; attempt++) {
          try {
            /* loop355: only a proven receipt forks; an
               unproven 2xx retries under the same key. */
            j = bwForkReceipt355(await api(sessBase + '/fork',
              { method: 'POST', body: { idempotencyKey: idem } }), run);
            if (!j && attempt < 2)
              await new Promise(function (r) { setTimeout(r, 1000 * (attempt + 1)); });
          } catch (e) {
            lastErr = e;
            var st = e && e.status;
            if (!(!st || st === 408 || st === 429 || st >= 500) || attempt === 2) throw e;
            await new Promise(function (r) { setTimeout(r, 1000 * (attempt + 1)); });
          }
        }
        if (!j) throw lastErr || new Error('fork_receipt_unknown355');
        var made = window.BwBranch108 && window.BwBranch108.fromFwId(run.sessionId, j);
        toast(made ? t('p2Forked', 'Branch created')
          : t('branchOriginGone', 'The original conversation no longer exists'));
        if (made) closeDrawer();
      }));
      row.appendChild(actionBtn(t('p2Checkpoints', 'Checkpoints'), '', async function () {
        return renderCheckpoints(run);
      }));
    }
    if (run.status === 'interrupted') {
      card.appendChild(el('div', 'p1-meta', t('p2InterruptedNote',
        'Interrupted by a restart. Nothing was re-run automatically; branch from here to continue safely.')));
    }
    if (row.children.length) card.appendChild(row);
    return card;
  }
  function renderActivity(gen) {
    return Promise.all([
      apiGet('/agent/hosted/runs'),
      apiGet('/agent/hosted/pending-approvals').catch(function () { return null; }),
    ]).then(function (pair) {
      if (!bodyEl || curTab !== 'activity' || gen !== renderGen) return;
      var runs349 = bwRuns349(pair[0]); /* loop349 */
      var pendAct348 = pair[1] ? bwPending348(pair[1]) : null; /* loop348 */
      var pendingTotal = pendAct348 ? pendAct348.total : null;
      if (!runs349) { /* loop349: unknown is not "No runs yet" */
        if (pendingTotal != null) updateBadge(pendingTotal);
        if (sig125.activity !== null && bodyEl.children.length
            && !bodyEl.querySelector('.bw-state')) return;
        throw new Error('runs_unknown349');
      }
      var runs = runs349;
      sig125.activity = sigRuns125(runs); sig125.activityPending = pendingTotal; /* loop126 */
      if (pendingTotal != null) updateBadge(pendingTotal);
      bodyEl.replaceChildren();
      if (pendingTotal == null) {
        var failCard = el('div', 'p1-card');
        failCard.appendChild(el('div', 'p1-card-t', t('p1LoadFail', 'Could not load. Please retry.')));
        failCard.appendChild(retryRow159()); /* loop159 */
        bodyEl.appendChild(failCard);
      }
      if (pendingTotal > 0) {
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t', tpl(t('p1WaitingApprovals', '{n} waiting for approval'), { n: pendingTotal })));
        var row = el('div', 'p1-row');
        row.appendChild(actionBtn(t('p1Approvals', 'Approvals'), 'primary', async function () {
          curTab = 'approvals'; render();
        }));
        card.appendChild(row);
        bodyEl.appendChild(card);
      }
      if (!runs.length) { bodyEl.appendChild(el('p', 'p1-empty', t('p1NoRuns', 'No runs yet'))); return; }
      var order = ['p1Running', 'p1Waiting', 'p1Paused', 'p2Interrupted', 'p1Failed', 'p1Done'];
      var groups = {};
      runs.forEach(function (run) {
        var g = STATUS_GROUP[run.status] || 'p1Done';
        (groups[g] = groups[g] || []).push(run);
      });
      order.forEach(function (g) {
        if (!groups[g]) return;
        bodyEl.appendChild(secTitle(t(g, g)));
        groups[g].forEach(function (run) { bodyEl.appendChild(runCard(run)); });
      });
    });
  }
  /* loop354: checkpoints leg + rollback receipt strict proof
     (loop353 residual "checkpoints leg and fork/rollback
     receipts, checkpoints first"; fork loop355). renderCheckpoints
     painted (j.checkpoints) || [] as fact: {} was the proven
     "No checkpoints yet", forged id/time/fileCount rows rode
     onto cards, available:"false" is truthy so an unavailable
     checkpoint got a live Roll back button, a corrupt
     poll/fresh leg overwrote the last good paint and
     signature, the signature was a separator join an id could
     collide across rows, and the rollback receipt was any 2xx
     JSON (Rolled back toast + repaint unproven). Server
     shapes: gateway GET checkpoints exactly {checkpoints:
     [{id,time,fileCount,available}]} -- slice(0,50) before
     the empty-id filter, id readStr cap 80 (81 with the
     ellipsis edge), time/fileCount readNum, available===true;
     fw listCheckpoints ids unique (Map), sorted time asc then
     id asc, time epoch ms, fileCount a walk count, record
     gone rows still listed available:false. Rollback gateway
     receipt exactly {ok:true,sessionId,branched,mode}; this
     client sends mode files, so branched is false and
     sessionId is the requested session (fw files rollback
     never branches). Unknown is not empty or success: a
     corrupt leg is the error face cold and keeps the last
     good paint/sig on fresh/poll; an unproven receipt keeps
     the card and throws into the existing failure toast.
     Only normalized rows paint or enter the signature.
     bw*347/348 helpers are hoisted declarations in this IIFE.
     Zero new keys. */
  function bwCkpts354(j, run) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || !run
        || Object.keys(j).length !== 1
        || !Array.isArray(j.checkpoints)
        || j.checkpoints.length > 50) return null;
    var rows = [], seen354 = {}, prev354 = null;
    for (var i = 0; i < j.checkpoints.length; i++) {
      var c = j.checkpoints[i];
      if (!c || typeof c !== 'object' || Array.isArray(c)
          || Object.keys(c).length !== 4
          || typeof c.id !== 'string' || !c.id
          || !bwKey348(c.id, 81) || seen354[c.id]
          || !bwTs347(c.time) || !bwCnt347(c.fileCount)
          || typeof c.available !== 'boolean') return null;
      if (prev354 && (c.time < prev354.time
          || (c.time === prev354.time && c.id < prev354.id)))
        return null;
      seen354[c.id] = 1;
      prev354 = c;
      rows.push({ id: c.id, time: c.time,
        fileCount: c.fileCount, available: c.available });
    }
    return rows;
  }
  function bwRollbackReceipt354(j, run) {
    return !!j && typeof j === 'object' && !Array.isArray(j)
      && !j.error && Object.keys(j).length === 4
      && j.ok === true && j.mode === 'files'
      && j.branched === false
      && !!run && j.sessionId === run.sessionId;
  }
  function renderCheckpoints(run, keep128) { /* loop128 */
    var gen = ++renderGen; /* loopnight80: trace/checkpoints A->B, old A overwrote B (same curTab) */
    curTab = 'checkpoints';
    sub128 = { kind: 'checkpoints', run: run,
      sig: sub128 && sub128.kind === 'checkpoints' && sub128.run === run ? sub128.sig : null };
    titleEl.textContent = t('p2Checkpoints', 'Checkpoints');
    var keepScroll128 = keep128 && bodyEl ? bodyEl.scrollTop : 0;
    if (!keep128) bodyEl.replaceChildren(subLoad108(function () { return renderCheckpoints(run); })); /* loop108 */
    var sessBase = '/agent/hosted/sessions/' + encodeURIComponent(run.sessionId);
    return apiGet(sessBase + '/checkpoints').then(function (raw354) {
      if (!bodyEl || curTab !== 'checkpoints' || gen !== renderGen) return;
      var list = bwCkpts354(raw354, run); /* loop354 */
      /* loop354: an unproven leg is unknown, never the proven
         empty state: with a last-good paint it keeps paint
         and signature untouched until the leg proves again;
         cold it is the error face with retry. */
      if (!list) {
        if (sub128 && sub128.kind === 'checkpoints'
            && sub128.run === run && sub128.sig !== null
            && bodyEl.children.length
            && bodyEl.querySelector('.p1-card')
            && !bodyEl.querySelector('.bw-state')) return;
        if (sub128 && sub128.kind === 'checkpoints'
            && sub128.run === run) sub128.sig = null;
        subFail108(function () { return renderCheckpoints(run); });
        return;
      }
      if (sub128 && sub128.kind === 'checkpoints' && sub128.run === run) sub128.sig = sigCkpt128(list, run);
      bodyEl.replaceChildren();
      var back = el('div', 'p1-row');
      back.appendChild(actionBtn(t('p1Activity', 'Activity'), '', async function () { curTab = 'activity'; render(); }));
      bodyEl.appendChild(back);
      if (!list.length) { bodyEl.appendChild(el('p', 'p1-empty', t('p2CheckpointEmpty', 'No checkpoints for this conversation yet'))); if (keep128) bodyEl.scrollTop = keepScroll128; return; }
      list.slice().reverse().forEach(function (c) {
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t', fmtTime(c.time) || c.id));
        card.appendChild(el('div', 'p1-meta', tpl(t('p2CheckpointMeta', '{n} files'), { n: c.fileCount || 0 })));
        if (c.available) {
          var row = el('div', 'p1-row');
          row.appendChild(actionBtn(t('p2Rollback', 'Roll back files'), 'danger', async function () {
            if (!await ask(t('p2RollbackConfirm',
              'Roll workspace files back to this checkpoint? Files changed since then will be restored or removed.'))) return Promise.resolve();
            return api(sessBase + '/rollback', { method: 'POST', body: { checkpointId: c.id, mode: 'files' } })
              .then(function (j354) { /* loop354 */
                if (!bwRollbackReceipt354(j354, run))
                  throw new Error('rollback_receipt_unknown354');
                toast(t('p2RolledBack', 'Rolled back'));
                renderCheckpoints(run);
              });
          }));
          card.appendChild(row);
        }
        bodyEl.appendChild(card);
      });
      if (keep128) bodyEl.scrollTop = keepScroll128; /* loop128 */
    }).catch(function () { /* loop108: was Loading forever */
      if (!bodyEl || curTab !== 'checkpoints' || gen !== renderGen) return;
      if (sub128 && sub128.kind === 'checkpoints' && sub128.run === run) sub128.sig = null;
      if (keep128 && bodyEl.children.length && !bodyEl.querySelector('.bw-state')) return; /* loop128: keep rows */
      subFail108(function () { return renderCheckpoints(run); });
    });
  }
  /* loop353: trace leg strict proof (loop352 residual
     "trace first"). renderTrace painted the raw timeline
     JSON as fact: {} was the proven "No trace entries yet"
     over a stale activity-row head, forged session/run ids,
     entry kinds/statuses/steps/times rode onto the timeline,
     the snapshot head read raw status so a failed/capped/
     refused/interrupted run read Done (finished fallback),
     a corrupt poll/fresh leg overwrote the last good paint
     and signature, and the signature was a separator join
     over a field subset (sessionSeq invisible). Server
     shape: gateway GET timeline exactly {sessionId,
     turnRunId, entries} plus run only when the snapshot is
     this same latest turn (an older turn has no snapshot;
     the tapped proven row heads it); sessionId is the
     requested fw session and turnRunId the canonical
     run-<seq>; entries are the fw foldRunTimeline rows
     through projectTimelineEntry -- at epoch ms, sessionSeq
     positive strictly increasing (sorted unique session
     log), kind in the 16 fold kinds with only that kind's
     optional step/tool/status/summary, first entry start,
     never empty (the turn exists or the leg 404s); status
     words are the producers' closed sets (tool-result
     ok/error/denied, approval-open interrupt kinds with
     legacy input readable, approval-resolved decisions,
     finished runStatus words minus derived interrupted,
     plan-step a step id); relay summaries carry the fold's
     relay prefix. run is the projectRunSnapshot shape
     loop349 proved (bwRun349, effective terminal word),
     pinned to this session/turn, its startedAt is the
     start entry's at, a terminal snapshot's last finished
     entry carries its status (absent = completed, the
     fold default) at startedAt+elapsedMs, and an
     interrupted snapshot has no finished entry. Unknown
     is not empty: a corrupt leg is the error face cold
     and keeps the last good paint/sig on fresh/poll. Only
     the normalized leg paints or enters the signature.
     bw*347/348/349 helpers are hoisted declarations or
     earlier in this IIFE. Zero new keys. */
  function bwTraceEntry353(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
    var opt353;
    if (e.kind === 'step') opt353 = ['step'];
    else if (e.kind === 'tool' || e.kind === 'plan-offscript')
      opt353 = ['tool'];
    else if (['tool-result', 'approval-open',
        'approval-resolved', 'plan-step'].indexOf(e.kind) >= 0)
      opt353 = ['status'];
    else if (e.kind === 'budget-break' || e.kind === 'relay')
      opt353 = ['summary'];
    else if (e.kind === 'plan-deviation')
      opt353 = ['tool', 'summary'];
    else if (e.kind === 'finished') opt353 = ['status', 'summary'];
    else if (['start', 'checkpoint', 'condensed', 'paused',
        'resumed', 'cancel-requested'].indexOf(e.kind) >= 0)
      opt353 = [];
    else return null;
    var keys353 = ['at', 'sessionSeq', 'kind'].concat(opt353);
    if (Object.keys(e).some(function (k) {
      return keys353.indexOf(k) < 0; })) return null;
    if (!bwTs347(e.at) || !bwCnt347(e.sessionSeq)
        || e.sessionSeq < 1) return null;
    var out = { at: e.at, sessionSeq: e.sessionSeq, kind: e.kind };
    if (e.step !== undefined) {
      if (!bwCnt347(e.step)) return null;
      out.step = e.step;
    }
    if (e.tool !== undefined) {
      if (!bwName347(e.tool, 121)) return null;
      out.tool = e.tool;
    }
    if (e.status !== undefined) {
      var words353 = e.kind === 'tool-result'
        ? ['ok', 'error', 'denied']
        : e.kind === 'approval-open'
        ? ['approval', 'login', 'sensitive-confirm', 'takeover',
           'choice', 'input']
        : e.kind === 'approval-resolved'
        ? ['approve', 'reject', 'edit', 'confirm', 'cancel',
           'select', 'timeout']
        : e.kind === 'finished'
        ? ['completed', 'failed', 'cancelled', 'capped', 'refused']
        : null; /* plan-step: a step id, shape only */
      if (words353 ? words353.indexOf(e.status) < 0
          : !(typeof e.status === 'string' && e.status.length >= 1
              && bwText347(e.status, 41))) return null;
      out.status = e.status;
    }
    if (e.summary !== undefined) {
      if (typeof e.summary !== 'string' || e.summary.length < 1
          || !bwText347(e.summary, 501)) return null;
      if (e.kind === 'relay'
          && e.summary.indexOf('relay \u2192 ') !== 0
          && e.summary.indexOf('relay refused: ') !== 0)
        return null;
      out.summary = e.summary;
    }
    return out;
  }
  function bwTrace353(j, run) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || !run
        || j.sessionId !== run.sessionId
        || !bwRunId349(j.turnRunId)
        || (run.turnRunId && j.turnRunId !== run.turnRunId)
        || !Array.isArray(j.entries) || !j.entries.length)
      return null;
    var n353 = Object.keys(j).length;
    if (n353 !== 3 && n353 !== 4) return null;
    var entries = [], prevSeq353 = 0, fin353 = null;
    for (var i = 0; i < j.entries.length; i++) {
      var e = bwTraceEntry353(j.entries[i]);
      if (!e || e.sessionSeq <= prevSeq353) return null;
      if (i === 0 && e.kind !== 'start') return null;
      prevSeq353 = e.sessionSeq;
      if (e.kind === 'finished') fin353 = e;
      entries.push(e);
    }
    var out = { sessionId: j.sessionId, turnRunId: j.turnRunId,
      entries: entries };
    if (n353 === 4) {
      var snap353 = bwRun349(j.run);
      if (!snap353 || snap353.sessionId !== j.sessionId
          || snap353.turnRunId !== j.turnRunId
          || entries[0].at !== snap353.startedAt) return null;
      if (snap353.status === 'interrupted') {
        if (fin353) return null;
      } else if (['completed', 'failed', 'cancelled', 'capped',
          'refused'].indexOf(snap353.status) >= 0) {
        if (!fin353
            || (fin353.status || 'completed') !== snap353.status
            || snap353.elapsedMs
               !== Math.max(0, fin353.at - snap353.startedAt))
          return null;
      }
      out.run = snap353;
    }
    return out;
  }
  function renderTrace(run, keep128) { /* loop128 */
    var runId = run.turnRunId || run.runId || '';
    var gen = ++renderGen; /* loopnight80: see renderCheckpoints */
    curTab = 'trace';
    sub128 = { kind: 'trace', run: run,
      sig: sub128 && sub128.kind === 'trace' && sub128.run === run ? sub128.sig : null };
    titleEl.textContent = t('p1Trace', 'Run trace');
    var keepScroll128 = keep128 && bodyEl ? bodyEl.scrollTop : 0;
    if (!keep128) bodyEl.replaceChildren(subLoad108(function () { return renderTrace(run); })); /* loop108 */
    return apiGet('/agent/hosted/sessions/' + encodeURIComponent(run.sessionId) +
      '/runs/' + encodeURIComponent(runId) + '/timeline').then(function (raw353) {
      if (!bodyEl || curTab !== 'trace' || gen !== renderGen) return;
      var j = bwTrace353(raw353, run); /* loop353 */
      /* loop353: an unproven leg is unknown, never the proven
         empty state: with a last-good paint it keeps paint
         and signature untouched until the leg proves again;
         cold it is the error face with retry. */
      if (!j) {
        if (sub128 && sub128.kind === 'trace' && sub128.run === run
            && sub128.sig !== null && bodyEl.children.length
            && bodyEl.querySelector('.p1-card')
            && !bodyEl.querySelector('.bw-state')) return;
        if (sub128 && sub128.kind === 'trace' && sub128.run === run)
          sub128.sig = null;
        subFail108(function () { return renderTrace(run); });
        return;
      }
      if (sub128 && sub128.kind === 'trace' && sub128.run === run) sub128.sig = sigTrace128(j, run);
      bodyEl.replaceChildren();
      var back = el('div', 'p1-row');
      back.appendChild(actionBtn(t('p1Activity', 'Activity'), '', async function () { curTab = 'activity'; render(); }));
      bodyEl.appendChild(back);
      /* loop353: normalized snapshot (effective status); an
         older turn carries none and the tapped proven row
         heads it. */
      var snap = j.run || run;
      var u = snap.usage || {};
      var head = el('div', 'p1-card');
      head.appendChild(el('div', 'p1-card-t', snap.summary || t('p1Trace', 'Run trace')));
      head.appendChild(meta124([ /* loop124 */
        t(STATUS_GROUP[snap.status] || 'p1Status', snap.status || ''),
        tpl(t('p1Step', 'Step {n}'), { n: snap.step || 0 }),
        elapsed124(snap),
        tpl(t('p1Cost', 'Cost ~${cost}'), { cost: fmtCost99(u.costUsd) }),
      ]));
      bodyEl.appendChild(head);
      var entries = j.entries; /* loop353: proven, never empty */
      if (!entries.length) { bodyEl.appendChild(el('p', 'p1-empty', t('p1TraceEmpty', 'No trace entries yet'))); if (keep128) bodyEl.scrollTop = keepScroll128; return; }
      var tl = el('div', 'p1-tl');
      entries.forEach(function (e) {
        var it = el('div', 'p1-tl-it');
        var label = e.summary || e.tool || e.kind || '';
        it.appendChild(el('div', 'p1-card-t', label));
        /* loop80: bare English kind/status in every language, and
           kind/tool duplicated the label above. Status via the same
           STATUS_GROUP map the run head uses; tool only when the
           label is not already the tool. */
        var meta = [e.tool && e.tool !== label ? e.tool : '',
          e.status ? t(STATUS_GROUP[e.status] || 'p1Status', e.status) : '',
          e.step != null ? tpl(t('p1Step', 'Step {n}'), { n: e.step }) : '', fmtTime(e.at)]
          .filter(Boolean).join(' · ');
        if (meta) it.appendChild(el('div', 'p1-meta', meta));
        tl.appendChild(it);
      });
      bodyEl.appendChild(tl);
      if (keep128) bodyEl.scrollTop = keepScroll128; /* loop128 */
    }).catch(function () { /* loop108: was Loading forever */
      if (!bodyEl || curTab !== 'trace' || gen !== renderGen) return;
      if (sub128 && sub128.kind === 'trace' && sub128.run === run) sub128.sig = null;
      if (keep128 && bodyEl.children.length && !bodyEl.querySelector('.bw-state')) return; /* loop128: keep rows */
      subFail108(function () { return renderTrace(run); });
    });
  }

  /* loop348: approvals face strict proof (loop347 residual
     "approvals grants face first"). The pending leg painted
     [].concat(hanging||[], waiting||[]) and the rules leg
     rules||[] as fact: {} was the proven empty state with badge
     0, duplicate/object/string rows rode onto cards with live
     grant buttons, choice/confirm/scope/tool-less items got
     approve/grant buttons the server structurally refuses, a
     corrupt poll/badge/activity count overwrote the last good
     paint and badge, and grant/resume/revoke receipts were any
     2xx JSON (Grant saved / Revoked toast + render unproven).
     Unknown is not empty or success: a corrupt pending leg is
     the error face cold and keeps the last good paint/badge/sig
     on fresh/poll; corrupt rules keep the existing error
     section with sig null; an unproven receipt keeps the card
     and throws into the existing failure toast/errRetry. Only
     normalized rows paint or enter signatures. bw*347
     primitives are hoisted function declarations in this IIFE.
     Zero new keys. */
  function bwId348(v, max) {
    return typeof v === 'string'
      && new RegExp('^[A-Za-z0-9_-]{1,' + max + '}$').test(v);
  }
  function bwKey348(v, max) {
    return typeof v === 'string' && v.length >= 1 && v.length <= max
      && !/[\s\u0000-\u001f\u007f]/.test(v);
  }
  function bwOptText348(v, max) {
    return v === undefined
      || (typeof v === 'string' && v.length >= 1 && bwText347(v, max));
  }
  function bwAdvice348(a) {
    if (a === undefined) return undefined;
    if (!a || typeof a !== 'object' || Array.isArray(a)) return null;
    var keys = Object.keys(a);
    if (keys.length > 20) return null;
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i], v = a[k];
      if (!bwKey348(k, 64)
          || /(args|secret|token|password|passwd|credential|api[_-]?key|authorization|cookie)/i.test(k))
        return null;
      if (!(typeof v === 'boolean'
          || (typeof v === 'number' && isFinite(v))
          || (typeof v === 'string' && bwText347(v, 301)))) return null;
    }
    var out = {};
    ['advice', 'recommendation', 'verdict', 'reason'].forEach(function (k) {
      if (a[k] !== undefined) {
        if (typeof a[k] !== 'string' || !a[k] || !bwText347(a[k], 301))
          out = null;
        else if (out) out[k] = a[k];
      }
    });
    if (!out) return null;
    return Object.keys(out).length ? out : undefined;
  }
  function bwEstimate348(e) {
    if (!e || typeof e !== 'object' || Array.isArray(e)) return null;
    var out = {};
    var ks = ['expectedUsd', 'lowUsd', 'highUsd'];
    for (var i = 0; i < ks.length; i++) {
      var v = e[ks[i]];
      if (typeof v !== 'number' || !isFinite(v) || v < 0 || v > 1e12)
        return null;
      out[ks[i]] = v;
    }
    return out;
  }
  function bwPendItem348(it, gen) {
    if (!it || typeof it !== 'object' || Array.isArray(it)) return null;
    var cats = ['tool-approval', 'scope-approval', 'plan-card',
      'budget-quote', 'confirm', 'choice'];
    if (cats.indexOf(it.category) < 0) return null;
    if (!bwKey348(it.sessionId, 256)) return null;
    if (!bwCnt347(it.openedAt) || it.openedAt < 1
        || it.openedAt > gen + 60000 || !bwCnt347(it.ageMs)) return null;
    if (Math.abs(it.ageMs - Math.max(0, gen - it.openedAt)) > 5000)
      return null;
    if (['low', 'medium', 'high', 'none'].indexOf(it.blastRadiusTier) < 0)
      return null;
    if (typeof it.batchable !== 'boolean') return null;
    if (!bwOptText348(it.summary, 501)) return null;
    if (it.tool !== undefined && !bwName347(it.tool, 121)) return null;
    var decide = it.decide;
    if (!decide || typeof decide !== 'object' || Array.isArray(decide))
      return null;
    var interruptCat = it.category !== 'plan-card'
      && it.category !== 'budget-quote';
    var approvalCat = it.category === 'tool-approval'
      || it.category === 'scope-approval';
    var out = { id: it.id, category: it.category,
      sessionId: it.sessionId, openedAt: it.openedAt, ageMs: it.ageMs };
    if (interruptCat) {
      if (!bwCnt347(it.deadline) || it.deadline <= it.openedAt
          || it.deadline > it.openedAt + 366 * 86400000
          || !bwCnt347(it.remainingMs)
          || Math.abs(it.remainingMs
            - Math.max(0, it.deadline - gen)) > 5000
          || typeof it.overdue !== 'boolean'
          || (it.deadline <= gen - 5000 && it.overdue !== true)
          || (it.deadline > gen && it.overdue !== false)) return null;
      if (!bwId348(it.interruptId, 116)
          || it.id !== 'int:' + it.interruptId
          || it.planId !== undefined
          || decide.kind !== 'interrupt'
          || decide.interruptId !== it.interruptId
          || decide.planId !== undefined) return null;
      out.deadline = it.deadline;
      out.remainingMs = it.remainingMs;
      out.overdue = it.overdue;
      out.kind = it.kind;
      out.interruptId = it.interruptId;
    } else if (it.deadline !== undefined || it.remainingMs !== undefined
        || it.overdue !== undefined || it.kind !== undefined
        || it.interruptId !== undefined) return null;
    if (approvalCat) {
      if (it.kind !== 'approval' || it.blastRadiusTier === 'none'
          || it.batchable !== true || it.estimate !== undefined)
        return null;
      var wantDec = it.blastRadiusTier === 'high'
        ? ['reject'] : ['approve', 'reject'];
      if (!Array.isArray(it.batchDecisions)
          || it.batchDecisions.length !== wantDec.length
          || wantDec.some(function (d, i) {
            return it.batchDecisions[i] !== d; })) return null;
      if (it.grantExcludedReason !== undefined
          && (it.category !== 'tool-approval'
            || it.grantExcludedReason !== 'N-8')) return null;
    } else if (it.category === 'confirm' || it.category === 'choice') {
      var kinds = it.category === 'choice' ? ['choice']
        : ['login', 'sensitive-confirm', 'takeover'];
      if (kinds.indexOf(it.kind) < 0 || it.blastRadiusTier !== 'none'
          || it.batchable !== false || it.batchDecisions !== undefined
          || it.grantExcludedReason !== undefined
          || it.estimate !== undefined) return null;
    } else if (it.category === 'plan-card') {
      if (!bwId348(it.planId, 115) || it.id !== 'plan:' + it.planId
          || decide.kind !== 'plan' || decide.planId !== it.planId
          || decide.interruptId !== undefined
          || it.blastRadiusTier !== 'none' || it.batchable !== true
          || !Array.isArray(it.batchDecisions)
          || it.batchDecisions.length !== 1
          || it.batchDecisions[0] !== 'reject'
          || it.tool !== undefined
          || it.grantExcludedReason !== undefined
          || it.preReviewAdvice !== undefined) return null;
      out.planId = it.planId;
    } else { /* budget-quote: hosted-filtered, shape still proven */
      if (typeof it.id !== 'string' || it.id.indexOf('quote:') !== 0
          || !bwText347(it.id, 121) || it.planId !== undefined
          || decide.kind !== 'budget-quote'
          || decide.interruptId !== undefined
          || decide.planId !== undefined
          || it.blastRadiusTier !== 'none' || it.batchable !== false
          || it.batchDecisions !== undefined || it.tool !== undefined
          || it.grantExcludedReason !== undefined
          || it.preReviewAdvice !== undefined) return null;
    }
    if (it.tool !== undefined) out.tool = it.tool;
    if (it.summary !== undefined) out.summary = it.summary;
    out.blastRadiusTier = it.blastRadiusTier;
    if (it.category === 'plan-card' || it.estimate !== undefined) {
      var est = bwEstimate348(it.estimate);
      if (!est) return null;
      out.estimate = est;
    }
    if (interruptCat) {
      var adv = bwAdvice348(it.preReviewAdvice);
      if (adv === null) return null;
      if (adv !== undefined) out.preReviewAdvice = adv;
    }
    if (it.grantExcludedReason !== undefined)
      out.grantExcludedReason = it.grantExcludedReason;
    out.decide = decide.kind === 'interrupt'
      ? { kind: 'interrupt', interruptId: decide.interruptId }
      : decide.kind === 'plan'
        ? { kind: 'plan', planId: decide.planId }
        : { kind: 'budget-quote' };
    out.batchable = it.batchable;
    if (it.batchDecisions !== undefined)
      out.batchDecisions = it.batchDecisions.slice();
    return out;
  }
  function bwPending348(j) {
    if (!bwHead347(j, false) || !bwCnt347(j.generatedAt)
        || j.generatedAt < 1
        || j.generatedAt > Date.now() + 86400000) return null;
    if (!Array.isArray(j.hanging) || !Array.isArray(j.waiting)
        || j.hanging.length + j.waiting.length > 5000) return null;
    if (!j.counts || typeof j.counts !== 'object'
        || Array.isArray(j.counts) || !bwCnt347(j.counts.total)
        || j.counts.total !== j.hanging.length + j.waiting.length
        || !j.counts.byCategory
        || typeof j.counts.byCategory !== 'object'
        || Array.isArray(j.counts.byCategory)) return null;
    var ids = {}, iids = {}, byCat = {}, groups = [];
    var lists = [j.hanging, j.waiting];
    for (var g = 0; g < 2; g++) {
      var rows = [], prevOpened = -1;
      for (var i = 0; i < lists[g].length; i++) {
        var row = bwPendItem348(lists[g][i], j.generatedAt);
        if (!row || ids[row.id]
            || (row.interruptId && iids[row.interruptId])) return null;
        var hanging = row.overdue === true || row.ageMs >= 300000;
        if (hanging !== (g === 0)) return null;
        if (row.openedAt < prevOpened) return null;
        prevOpened = row.openedAt;
        ids[row.id] = 1;
        if (row.interruptId) iids[row.interruptId] = 1;
        byCat[row.category] = (byCat[row.category] || 0) + 1;
        rows.push(row);
      }
      groups.push(rows);
    }
    var bcKeys = Object.keys(j.counts.byCategory);
    if (bcKeys.length !== Object.keys(byCat).length) return null;
    for (var k = 0; k < bcKeys.length; k++)
      if (j.counts.byCategory[bcKeys[k]] !== byCat[bcKeys[k]])
        return null;
    return { generatedAt: j.generatedAt, hanging: groups[0],
      waiting: groups[1], items: groups[0].concat(groups[1]),
      total: j.counts.total };
  }
  function bwRule348(r) {
    if (!r || typeof r !== 'object' || Array.isArray(r)) return null;
    var m = typeof r.id === 'string'
      && /^rule-([1-9]\d{0,15})$/.exec(r.id);
    if (!m || (r.kind !== 'allow' && r.kind !== 'block')) return null;
    var hasTool = r.tool !== undefined, hasSite = r.site !== undefined;
    if (hasTool === hasSite) return null;
    if (hasTool && !bwName347(r.tool, 121)) return null;
    if (hasSite && !bwName347(r.site, 201)) return null;
    if (!bwKey348(r.scope, 201)) return null;
    if (!bwOptText348(r.reason, 301) || !bwTs347(r.createdAt))
      return null;
    var out = { id: r.id, kind: r.kind };
    if (hasTool) out.tool = r.tool; else out.site = r.site;
    out.scope = r.scope;
    if (r.reason !== undefined) out.reason = r.reason;
    out.createdAt = r.createdAt;
    out._n348 = Number(m[1]);
    return out;
  }
  function bwRules348(j) {
    if (!bwHead347(j, false) || !Array.isArray(j.rules)
        || j.rules.length > 5000) return null;
    var ids = {}, prevN = 0, rules = [];
    for (var i = 0; i < j.rules.length; i++) {
      var rule = bwRule348(j.rules[i]);
      if (!rule || ids[rule.id] || rule._n348 <= prevN) return null;
      ids[rule.id] = 1;
      prevN = rule._n348;
      delete rule._n348;
      rules.push(rule);
    }
    return rules;
  }
  function bwGrantReceipt348(j, item, scopeKind) {
    if (!bwHead347(j, false) || j.ok !== true
        || j.grantSaved !== true || typeof j.resumed !== 'boolean'
        || (j.downgraded !== undefined && j.downgraded !== true)
        || !item.tool) return false;
    if (scopeKind === 'session') {
      if (j.recordedScope !== 'task' || j.downgraded !== undefined)
        return false;
    } else if (j.recordedScope === 'task') {
      /* N-8 downgrade: task-class grant, no persistent rule */
      return j.downgraded === true && j.rule === undefined;
    } else if (j.recordedScope !== 'bot' || j.downgraded !== undefined)
      return false;
    var rule = bwRule348(j.rule);
    if (!rule) return false;
    delete rule._n348;
    return rule.kind === 'allow' && rule.tool === item.tool
      && rule.reason === 'card-grant:' + scopeKind
      && rule.scope.indexOf(scopeKind === 'session'
        ? 'session:' : 'bot:') === 0;
  }
  function bwResumeReceipt348(j, decision) {
    if (!bwHead347(j, false)) return false;
    var r = j.resolution;
    return !!r && typeof r === 'object' && !Array.isArray(r)
      && r.decision === decision && bwTs347(r.resolvedAt)
      && bwOptText348(r.approver, 256);
  }
  function bwRevokeReceipt348(j) {
    return bwHead347(j, false) && j.ok === true && j.revoked === true;
  }
  /* ---------- 1A-3 Approvals: pending + saved grants ---------- */
  function grantButtons(item) {
    var row = el('div', 'p1-row');
    /* loop348: confirm/choice/plan/budget items are decided on
       their own faces; approve/reject/grant here is structurally
       refused server-side (kind compatibility + grant face), so
       no dead buttons ride those cards. */
    if (item.category !== 'tool-approval'
        && item.category !== 'scope-approval') return row;
    var iid = (item.decide && item.decide.interruptId) || item.interruptId || '';
    if (!iid) return row;
    // Expired = denied (30m rule): buttons inert, never decidable.
    var expired = item.overdue === true
      || (item.deadline != null && Number(item.deadline) - Date.now() <= 0)
      || (item.remainingMs != null && Number(item.remainingMs) <= 0);
    if (expired) {
      row.appendChild(el('span', 'p1-meta', t('hostedExpired', 'Timed out · Denied')));
      return row;
    }
    function grantDecide(scopeKind) {
      return api('/agent/hosted/approval-lists/grant',
        { method: 'POST', body: { bot: botId(), interruptId: iid, scopeKind: scopeKind, resume: true } })
        .then(function (j) {
          /* loop348: unproven receipt keeps the card, throws into
             the grant errRetry below; never Grant saved. */
          if (!bwGrantReceipt348(j, item, scopeKind))
            throw new Error('grant_receipt_unknown348');
          if (j.grantSaved && j.resumed === false) {
            // Grant IS live; only this action did not resume.
            /* loop159: retry resumes only — never re-grants; the
               rebuilt list may no longer carry Allow once. */
            errRetry159(t('awGrantResumeFail', 'Grant saved, but this action did not resume. Tap Allow once to run it.'), function () {
              return api('/agent/hosted/interrupts/' + encodeURIComponent(iid) + '/resume',
                { method: 'POST', body: { decision: 'approve' } })
                .then(function (j) { /* loop348 */
                  if (!bwResumeReceipt348(j, 'approve'))
                    throw new Error('resume_receipt_unknown348');
                  render();
                });
            });
          } else toast(t('p1GrantSaved', 'Grant saved'));
          render();
        })
        .catch(function () {
          /* loop159: scope + always-confirm already settled — retry
             the grant itself, no re-confirm, no re-pick. */
          errRetry159(t('p1GrantFailed', 'Grant not saved. Please retry.'), function () { return grantDecide(scopeKind); });
        });
    }
    row.appendChild(actionBtn(t('p1AllowOnce', 'Allow once'), 'primary', async function () {
      return api('/agent/hosted/interrupts/' + encodeURIComponent(iid) + '/resume',
        { method: 'POST', body: { decision: 'approve' } })
        .then(function (j) { /* loop348 */
          if (!bwResumeReceipt348(j, 'approve'))
            throw new Error('resume_receipt_unknown348');
          render();
        });
    }));
    /* loop348: scope-approval and tool-less approvals are
       grant-excluded server-side (422); no dead grant buttons. */
    var excluded = !!item.grantExcludedReason
      || item.category !== 'tool-approval' || !item.tool;
    var high = item.blastRadiusTier === 'high';
    if (!excluded) {
      row.appendChild(actionBtn(t('p1AllowTask', 'Allow for this task'), '', async function () {
        return grantDecide('session');
      }));
      if (!high) {
        row.appendChild(actionBtn(t('p1AllowAlways', 'Always allow'), '', async function () {
          // Standing permission needs its own confirmation; ask()
          // is fail-closed when BwUi is missing.
          var name = item.summary || item.tool || item.category || '';
          if (!await ask(t('p1AllowAlways', 'Always allow') + (name ? '：' + name : ''), false,
            tpl(t('awAlwaysBody', 'Similar actions will be allowed automatically in future chats too. You can revoke this any time in Settings → Approvals & saved grants.')),
            t('p1AllowAlways', 'Always allow'))) return;
          return grantDecide('always');
        }));
      }
    }
    row.appendChild(actionBtn(S.hostedReject || 'Deny', 'danger', async function () {
      return api('/agent/hosted/interrupts/' + encodeURIComponent(iid) + '/resume',
        { method: 'POST', body: { decision: 'reject' } })
        .then(function (j) { /* loop348 */
          if (!bwResumeReceipt348(j, 'reject'))
            throw new Error('resume_receipt_unknown348');
          render();
        });
    }));
    return row;
  }
  function renderApprovals(gen) {
    var bot = botId();
    return Promise.all([
      apiGet('/agent/hosted/pending-approvals'),
      bot ? apiGet('/agent/hosted/approval-lists?bot=' + encodeURIComponent(bot))
        .catch(function () { return null; }) : Promise.resolve({ rules: [] }),
    ]).then(function (pair) {
      if (!bodyEl || curTab !== 'approvals' || gen !== renderGen) return;
      /* loop348: corrupt pending leg is unknown, never the
         proven empty state: cold it throws into the render
         error face; with a last-good paint it keeps paint,
         badge and signatures untouched. */
      var pend348 = bwPending348(pair[0]);
      if (!pend348) {
        if (sig125.approvals !== null && bodyEl.children.length
            && !bodyEl.querySelector('.bw-state')) return;
        throw new Error('pending_unknown348');
      }
      var items = pend348.items;
      var rules348 = pair[1] ? bwRules348(pair[1]) : null;
      sig125.approvals = sigAppr125(items);
      sig125.grants = rules348 ? sigGrants126(rules348, bot) : null; /* loop126+348 */
      updateBadge(pend348.total);
      bodyEl.replaceChildren();
      bodyEl.appendChild(secTitle(t('p1PendingT', 'Waiting for approval')));
      if (!items.length) bodyEl.appendChild(el('p', 'p1-empty', t('p1PendingEmpty', 'Nothing is waiting for approval')));
      items.forEach(function (item) {
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t', item.summary || item.tool || item.category || ''));
        var meta = [];
        if (item.tool) meta.push(item.tool);
        if (item.blastRadiusTier && item.blastRadiusTier !== 'none') meta.push(item.blastRadiusTier);
        if (item.estimate) meta.push(tpl(t('p1Cost', 'Cost ~${cost}'), { cost: fmtCost99(item.estimate.expectedUsd) }));
        /* loop124: was fmtDur(item.remainingMs) frozen at fetch. */
        var dl124 = item.deadline != null ? Number(item.deadline)
          : (item.remainingMs != null ? Date.now() + Number(item.remainingMs) : 0);
        if (dl124 > Date.now()) meta.push(tick124Span('expire', dl124,
          tpl(t('p1ExpiresIn', 'Expires in {t} (expiry counts as deny)'), { t: fmtDur(dl124 - Date.now()) })));
        if (item.grantExcludedReason || item.blastRadiusTier === 'high') meta.push(t('p1GrantHighRisk', 'High-risk actions cannot be always allowed'));
        var advice = item.preReviewAdvice;
        if (advice && typeof advice === 'object') {
          var adv = advice.advice || advice.recommendation || advice.verdict || '';
          if (adv) meta.push(t('p1Recommend', 'Recommendation') + ': ' + adv);
          if (advice.reason) meta.push(t('p1Reason', 'Reason') + ': ' + advice.reason);
        }
        if (meta.length) card.appendChild(meta124(meta)); /* loop124 */
        card.appendChild(grantButtons(item));
        bodyEl.appendChild(card);
      });
      bodyEl.appendChild(secTitle(t('p1GrantsT', 'Saved grants')));
      if (!rules348) { /* loop348: fetch failure or corrupt table */
        bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
        bodyEl.appendChild(retryRow159()); /* loop159 */
        return;
      }
      var rules = rules348;
      if (!rules.length) bodyEl.appendChild(el('p', 'p1-empty', t('p1GrantsEmpty', 'No saved grants')));
      rules.forEach(function (rule) {
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t', rule.tool || rule.site || rule.kind || ''));
        var meta = [rule.kind, rule.scope, rule.reason, fmtTime(rule.createdAt)].filter(Boolean).join(' · ');
        if (meta) card.appendChild(el('div', 'p1-meta', t('p1Scope', 'Scope') + ': ' + meta));
        if (rule.id) {
          var row = el('div', 'p1-row');
          row.appendChild(actionBtn(t('p1Revoke', 'Revoke'), 'danger', async function () {
            var name = rule.tool || rule.site || rule.kind || rule.id;
            if (!await ask(t('p1Revoke', 'Revoke') + '：' + name, true,
              tpl(t('dcGrantBody', 'The saved permission for “{name}” will be removed. Similar actions will ask for approval again.'), { name: name }),
              t('p1Revoke', 'Revoke'))) return;
            var revokeBot159 = botId(); /* loop159: confirm given, rule+bot captured */
            var doRevoke159 = function () {
              return api('/agent/hosted/approval-lists/' + encodeURIComponent(rule.id) +
                '?bot=' + encodeURIComponent(revokeBot159), { method: 'DELETE' })
                .then(function (j) { /* loop348 */
                  if (!bwRevokeReceipt348(j))
                    throw new Error('revoke_receipt_unknown348');
                  toast(t('p1Revoked', 'Revoked')); render();
                });
            };
            return doRevoke159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doRevoke159); });
          }));
          card.appendChild(row);
        }
        bodyEl.appendChild(card);
      });
    });
  }

  /* ---------- 1A-5 Memory panel ---------- */
  var memPage = 1, memQuery = '', memBot96 = ''; /* loopnight96: query/page belong to one bot */
  var memTentPage118 = 1; /* loop118: proposals page (was pinned to page 1 of 50) */
  var memTimer115 = null; /* loop115: cancellable by clear/bot-change */
  var memFocus120 = null; /* loop120: {caret} — search/clear render must hand focus back */
  var MEM_PAGE_SIZE = 20;
  /* loop129: the memory tab was the last fetch-time snapshot in the
     drawer (loop126-128 registration): learning toggled elsewhere,
     a proposal confirmed on another device, a document finishing
     indexing, a fact deleted elsewhere all kept reading the old
     state with live buttons on it until manual refresh. Poll the
     same five legs the tab painted (same bot/query/pages, captured
     in mem129.paths) under the tab contract -- 5s, visible, one
     flight, failed leg = unknown, error face sig null self-heals --
     but repaint ONLY the changed slot, and only when that slot is
     clean: focused control, dirty block draft (vs painted
     baseline), pending search debounce, unapplied search text, an
     open fact editor, a disabled in-flight action, or an open
     confirm dialog all defer that slot to a later tick. Sigs are
     JSON of painted fields only (memory text is arbitrary; joined
     separators could collide). */
  var mem129 = null; /* {bot, paths, sigs, slots, repaint} */
  function sigMem129(i, j, bot) {
    j = j || {};
    function cnt129(v) { var n = Math.floor(Number(v)); return isFinite(n) && n > 0 ? n : 0; }
    function fact129(f) {
      var s = f && f.source && typeof f.source === 'object'
        ? (f.source.kind || f.source.type || '') : ((f && f.source) || '');
      return [(f && f.id) || '', (f && f.subject) || '', (f && f.predicate) || '',
        (f && f.object) || '', s, (f && f.createdAt) || ''];
    }
    if (i === 0) return JSON.stringify([bot || '', j.learning === false ? 0 : 1]);
    if (i === 1) return JSON.stringify([bot || '', (j.blocks || []).map(function (b) {
      return [(b && b.label) || '', (b && b.description) || '', (b && b.value) || ''];
    })]);
    if (i === 2 || i === 3) return JSON.stringify([bot || '', cnt129(j.total),
      (j.facts || []).map(fact129)]);
    if (i === 4) return JSON.stringify([bot || '', (j.documents || []).map(function (d) {
      return [(d && d.id) || '', (d && d.name) || '', (d && d.format) || '',
        (d && d.status) || '', d && d.chunkCount != null ? cnt129(d.chunkCount) : '',
        (d && d.createdAt) || ''];
    })]);
    return '';
  }
  function memSlotDirty129(slot, i) {
    if (!slot || !slot.isConnected) return true;
    var ae = document.activeElement;
    if (ae && slot.contains(ae) &&
        /^(BUTTON|INPUT|TEXTAREA|SELECT|A)$/.test(ae.tagName || '')) return true;
    var btns = slot.querySelectorAll('button:disabled');
    for (var k = 0; k < btns.length; k++) {
      /* Pager bounds are disabled by design; any other disabled
         button is an in-flight action (or Edit under its editor). */
      if (btns[k].textContent !== t('fmPrev', 'Previous') &&
          btns[k].textContent !== t('fmNext', 'Next')) return true;
    }
    if (i === 0) {
      var chk = slot.querySelector('.bw-switch input');
      if (chk && chk.disabled) return true; /* toggle in flight */
    }
    if (i === 1) {
      var tas = slot.querySelectorAll('textarea');
      for (var a = 0; a < tas.length; a++)
        if (tas[a].value !== (tas[a].dataset.memBase129 || '')) return true;
    }
    if (i === 3) {
      if (memTimer115) return true; /* search debounce pending */
      if (slot.querySelector('.p1-mem-edit98')) return true; /* editor open */
      var s = slot.querySelector('.p1-search');
      if (s && s.value.trim() !== memQuery) return true; /* unapplied query */
    }
    return false;
  }
  /* loop125: memory counts/totals printed raw (string/negative/
     float chunkCount and totals), duplicate ids rendered duplicate
     cards, and facts/proposals without an id still got Edit/Delete/
     Confirm buttons that called /facts/undefined/... */
  function cnt125(v) { var n = Math.floor(Number(v)); return isFinite(n) && n > 0 ? n : 0; }
  function dedupe125(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (x) {
      var id = x && x.id != null ? String(x.id) : '';
      if (id) { if (seen[id]) return; seen[id] = 1; }
      out.push(x);
    });
    return out;
  }
  /* loadfix1: shared last-known memory-learning value (same key
     p0-panels writes) so the switch never flashes a wrong default. */
  function memLearnGet(bot) {
    try {
      var j = JSON.parse(localStorage.getItem('bw-ov-v1:' + (window.BW_USER || 'anon') + ':memlearn:' + bot) || 'null');
      if (j && j.data != null && typeof j.at === 'number' && j.at <= Date.now() + 60000 && Date.now() - j.at < 7 * 864e5) return !!j.data; /* loopnight49 future-at */
    } catch (e) {}
    return null;
  }
  function memLearnSet(bot, on) {
    try {
      localStorage.setItem('bw-ov-v1:' + (window.BW_USER || 'anon') + ':memlearn:' + bot,
        JSON.stringify({ at: Date.now(), data: !!on }));
    } catch (e) {}
  }

  /* loop347: memory panel strict proof (loop337-346 residual
     "phase1a memory documents face"). Every leg painted
     j.x || [] / learning !== false as fact: {} was the proven
     empty state, learning:"false" an enabled ON switch,
     duplicate/object/string rows rode onto cards with live
     buttons, a corrupt poll repaint overwrote the last good
     slot and rewrote the learning seed, and every receipt was
     any 2xx JSON (seed written / baseline advanced / success
     toast + render on an unproven answer). Unknown is not
     empty or success: a corrupt leg is the error face cold and
     keeps the last good slot on poll/fresh; an unproven receipt
     keeps card/draft/baseline/seed and throws into the existing
     failure toast. Only normalized rows paint. Zero new keys. */
  function bwCnt347(v) {
    return typeof v === 'number' && isFinite(v) && Math.floor(v) === v
      && v >= 0 && v <= 9007199254740991;
  }
  function bwTs347(v) { return bwCnt347(v) && v > 0 && v <= Date.now() + 60000; }
  function bwId347(v) {
    return typeof v === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(v);
  }
  function bwBot347(v) {
    return typeof v === 'string' && !!v && v.length <= 256
      && !/[\s\u0000-\u001f\u007f]/.test(v);
  }
  function bwName347(v, max) {
    return typeof v === 'string' && !!v.trim() && v.length <= max
      && !/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v);
  }
  function bwText347(v, max) {
    return typeof v === 'string' && v.length <= max
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(v);
  }
  function bwHead347(j, needBot) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error)
      return false;
    if (j.ok !== undefined && j.ok !== true) return false;
    if (needBot && !bwBot347(j.botId)) return false;
    return true;
  }
  function bwBlockRow347(b) {
    if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
    if (!bwName347(b.label, 128) || b.label === '.' || b.label === '..')
      return null;
    if (!bwText347(b.description, 2000)) return null;
    if (!bwCnt347(b.limit) || b.limit < 1 || b.limit > 100000) return null;
    if (typeof b.value !== 'string' || b.value.length > b.limit
        || b.chars !== b.value.length) return null;
    if (typeof b.resident !== 'boolean' || !bwTs347(b.updatedAt))
      return null;
    return { label: b.label, description: b.description, value: b.value,
      chars: b.chars, limit: b.limit, resident: b.resident,
      updatedAt: b.updatedAt };
  }
  function bwSource347(s) {
    if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
    if (['extraction', 'tool', 'consolidation', 'manual', 'seed']
        .indexOf(s.kind) < 0) return null;
    var out = { kind: s.kind };
    var opt = [['sessionId', 256], ['modelKey', 256], ['note', 1000]];
    for (var i = 0; i < opt.length; i++) {
      var k = opt[i][0];
      if (s[k] !== undefined) {
        if (!bwText347(s[k], opt[i][1])) return null;
        out[k] = s[k];
      }
    }
    if (s.evidence !== undefined) {
      if (!Array.isArray(s.evidence) || s.evidence.length > 500)
        return null;
      out.evidence = [];
      for (var e = 0; e < s.evidence.length; e++) {
        var ref = s.evidence[e];
        if (!ref || typeof ref !== 'object' || Array.isArray(ref)
            || ['turn', 'image', 'file', 'external'].indexOf(ref.kind) < 0
            || !bwName347(ref.ref, 1024)) return null;
        var r = { kind: ref.kind, ref: ref.ref };
        if (ref.digest !== undefined) {
          if (!bwName347(ref.digest, 128)) return null;
          r.digest = ref.digest;
        }
        out.evidence.push(r);
      }
    }
    if (s.alsoAttestedBy !== undefined) {
      if (!Array.isArray(s.alsoAttestedBy)
          || s.alsoAttestedBy.length > 500
          || s.alsoAttestedBy.some(function (x) {
            return !bwName347(x, 256); })) return null;
      out.alsoAttestedBy = s.alsoAttestedBy.slice();
    }
    return out;
  }
  function bwFactRow347(f) {
    if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
    if (!bwId347(f.id)) return null;
    if (!bwName347(f.subject, 600) || !bwName347(f.predicate, 600)
        || !bwName347(f.object, 2000)) return null;
    /* both facts legs are currentOnly */
    if (!bwCnt347(f.validFrom) || f.validFrom < 1
        || f.validFrom > 253402300799999 || f.validTo !== null
        || f.supersededBy !== null || f.invalidatedReason !== null
        || f.expiredAt !== null) return null;
    if (!Array.isArray(f.mergedFrom) || f.mergedFrom.length > 500
        || f.mergedFrom.some(function (x) { return !bwId347(x); }))
      return null;
    var source = bwSource347(f.source);
    if (!source || !bwTs347(f.createdAt)) return null;
    if (['tentative', 'confirmed', 'deprecated']
        .indexOf(f.lifecycle) < 0) return null;
    if (!bwCnt347(f.evidenceCount) || !bwCnt347(f.assertionCount)
        || f.assertionCount < 1 || typeof f.contested !== 'boolean')
      return null;
    if (typeof f.scope !== 'string'
        || !/^[A-Za-z0-9][A-Za-z0-9:_-]{0,127}$/.test(f.scope))
      return null;
    if (f.lifecycle === 'deprecated'
        ? !bwName347(f.deprecationReason, 1000)
        : (f.deprecationReason !== null
          && !bwName347(f.deprecationReason, 1000))) return null;
    var last = [f.lastAccessedAt, f.lastAssertedAt];
    for (var i = 0; i < last.length; i++)
      if (last[i] !== null && !bwTs347(last[i])) return null;
    return { id: f.id, subject: f.subject, predicate: f.predicate,
      object: f.object, validFrom: f.validFrom, validTo: null,
      supersededBy: null, invalidatedReason: null,
      mergedFrom: f.mergedFrom.slice(), source: source,
      createdAt: f.createdAt, lifecycle: f.lifecycle,
      evidenceCount: f.evidenceCount, assertionCount: f.assertionCount,
      contested: f.contested, scope: f.scope,
      deprecationReason: f.deprecationReason, expiredAt: null,
      lastAccessedAt: f.lastAccessedAt, lastAssertedAt: f.lastAssertedAt };
  }
  function bwDocRow347(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
    if (!bwId347(d.id) || !bwName347(d.name, 512)) return null;
    if (typeof d.format !== 'string' || !/^[a-z0-9]{0,32}$/.test(d.format))
      return null;
    if (typeof d.engine !== 'string' || !/^[a-z]{0,32}$/.test(d.engine))
      return null;
    if (typeof d.scope !== 'string'
        || !(d.scope === 'general'
          || /^project:[A-Za-z0-9_-]+$/.test(d.scope))) return null;
    if (!bwCnt347(d.pages) || !bwCnt347(d.chunkCount)
        || d.chunkCount > 500 || !bwCnt347(d.totalChars)
        || !bwCnt347(d.sizeBytes)) return null;
    if (d.status !== 'ready' && d.status !== 'failed') return null;
    if (d.status === 'ready' && d.error !== null) return null;
    if (d.status === 'failed'
        && (!bwName347(d.error, 200) || d.chunkCount !== 0)) return null;
    if (!Array.isArray(d.warnings) || d.warnings.length > 50
        || d.warnings.some(function (w) { return !bwText347(w, 1000); }))
      return null;
    if (!bwTs347(d.createdAt)) return null;
    if (d.expiresAt !== null
        && (!bwCnt347(d.expiresAt) || d.expiresAt <= d.createdAt))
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
  /* Prove one memory leg in the context it was requested with
     (m129 captures bot/pages/query); returns the normalized leg
     the painters may paint, or null = unknown. */
  function bwMemLeg347(i, j, m) {
    if (i === 0) {
      if (!bwHead347(j, false) || typeof j.learning !== 'boolean')
        return null;
      return { learning: j.learning };
    }
    if (!bwHead347(j, true)) return null;
    if (i === 1) {
      if (!Array.isArray(j.blocks) || j.blocks.length > 500) return null;
      var labels = {}, blocks = [];
      for (var b = 0; b < j.blocks.length; b++) {
        var block = bwBlockRow347(j.blocks[b]);
        if (!block || labels[block.label]) return null;
        labels[block.label] = 1;
        blocks.push(block);
      }
      return { botId: j.botId, blocks: blocks };
    }
    if (i === 4) {
      if (!Array.isArray(j.documents) || j.documents.length > 500)
        return null;
      var dids = {}, docs = [], dCre = -1, dId = '';
      for (var d = 0; d < j.documents.length; d++) {
        var doc = bwDocRow347(j.documents[d]);
        if (!doc || dids[doc.id]) return null;
        if (doc.createdAt < dCre
            || (doc.createdAt === dCre && doc.id < dId)) return null;
        dids[doc.id] = 1; dCre = doc.createdAt; dId = doc.id;
        docs.push(doc);
      }
      return { botId: j.botId, documents: docs };
    }
    /* facts legs: exact managed page slice, created_at,id asc */
    var page = i === 2 ? m.tentPage : m.page;
    var pageSize = i === 2 ? 50 : MEM_PAGE_SIZE;
    if (!Array.isArray(j.facts) || j.facts.length > pageSize) return null;
    if (!bwCnt347(j.total) || j.page !== page || j.pageSize !== pageSize
        || !bwCnt347(j.historyCount) || j.historyCount < j.total)
      return null;
    var pages = Math.ceil(j.total / pageSize);
    var expectRows = page > pages ? 0
      : Math.min(pageSize, j.total - (page - 1) * pageSize);
    if (j.facts.length !== expectRows) return null;
    var q = i === 3 && m.query ? m.query.trim().toLowerCase() : '';
    var fids = {}, facts = [], fCre = -1, fId = '';
    for (var k = 0; k < j.facts.length; k++) {
      var fact = bwFactRow347(j.facts[k]);
      if (!fact || fids[fact.id]) return null;
      if (i === 2 && fact.lifecycle !== 'tentative') return null;
      if (q && fact.subject.toLowerCase().indexOf(q) < 0
          && fact.predicate.toLowerCase().indexOf(q) < 0
          && fact.object.toLowerCase().indexOf(q) < 0) return null;
      if (fact.createdAt < fCre
          || (fact.createdAt === fCre && fact.id < fId)) return null;
      fids[fact.id] = 1; fCre = fact.createdAt; fId = fact.id;
      facts.push(fact);
    }
    return { botId: j.botId, facts: facts, total: j.total, page: j.page,
      pageSize: j.pageSize, historyCount: j.historyCount };
  }
  function bwLearnReceipt347(j, want) {
    return bwHead347(j, false) && j.ok === true && j.learning === want;
  }
  function bwBlockReceipt347(j, painted, sent) {
    if (!bwHead347(j, true) || j.ok !== true) return null;
    var block = bwBlockRow347(j.block);
    if (!block || block.label !== painted.label
        || block.description !== painted.description
        || block.limit !== painted.limit
        || block.resident !== painted.resident
        || block.updatedAt < painted.updatedAt) return null;
    /* within the limit the write is exact; over it the server
       truncates/consolidates to the limit (setBlockValue) */
    if (sent.length <= block.limit && block.value !== sent) return null;
    return block;
  }
  function bwFactReceipt347(j, fact, action, sentObject) {
    if (!bwHead347(j, true) || j.ok !== true) return null;
    var row = bwFactRow347(j.fact);
    if (!row || row.subject !== fact.subject
        || row.predicate !== fact.predicate || row.scope !== fact.scope)
      return null;
    if (action === 'confirm' || action === 'reject') {
      var want = action === 'confirm' ? 'confirmed' : 'deprecated';
      var code = action === 'confirm' ? 'human-confirmed' : 'human-rejected';
      if (j.reasonCode !== code || row.id !== fact.id
          || row.object !== fact.object
          || row.createdAt !== fact.createdAt
          || row.lifecycle !== want) return null;
      if (action === 'reject' && row.deprecationReason !== code)
        return null;
      return row;
    }
    /* edit: edited = new manual confirmed row carrying the sent
       object; unchanged = the same row (duplicate restatement) */
    if (row.object !== sentObject) return null;
    if (j.reasonCode === 'edited') {
      if (row.lifecycle !== 'confirmed' || row.source.kind !== 'manual')
        return null;
      return row;
    }
    if (j.reasonCode === 'unchanged' && row.id === fact.id) return row;
    return null;
  }
  function bwFactDelete347(j, fact) {
    if (!bwHead347(j, true) || j.ok !== true) return false;
    return bwId347(j.tombstoneId) && bwTs347(j.deletedAt)
      && j.category === fact.predicate.trim().toLowerCase()
        .replace(/\s+/g, ' ');
  }
  function bwDocDelete347(j) {
    return bwHead347(j, false) && j.ok === true && j.deleted === true;
  }
  function renderMemory(gen) {
    mem129 = null; /* loop129: repaint below re-registers its legs */
    var bot = botId();
    /* loopnight96: the memory search + page were module-global —
       searching bot A's memory then opening bot B's showed B
       filtered by A's query (and A's page), reading as "B has no
       memory". Reset on bot change; same-bot reopen retains. */
    if (bot && memBot96 && bot !== memBot96) { memQuery = ''; memPage = 1; memTentPage118 = 1; memFocus120 = null; if (memTimer115) { clearTimeout(memTimer115); memTimer115 = null; } } /* loop115 + loop118 + loop120 */
    if (bot) memBot96 = bot;
    if (!bot) {
      var setup = window.BwUi && BwUi.state ? BwUi.state({ kind: 'setup', title: t('stateSetup', 'Not set up yet'), desc: t('p1LoadFail', 'Could not load. Please retry.') }) : p1State('error', t('p1LoadFail', 'Could not load. Please retry.'));
      if (setup) bodyEl.replaceChildren(setup);
      return Promise.resolve();
    }
    var q = '?bot=' + encodeURIComponent(bot);
    /* loadfix1: five routes used to gate one Promise.all paint, so
       the whole panel waited for the slowest leg. Each section now
       owns a slot in final order and backfills as its route lands;
       the learning switch paints its last known value immediately
       (disabled until the fresh read confirms). */
    bodyEl.replaceChildren();
    var slots = [0, 1, 2, 3, 4].map(function () {
      var d = el('div', 'p1-mem-slot');
      d.appendChild(p1State('loading', t('skillsLoading', 'Loading…'))); /* loop108: role/busy like every loading */
      bodyEl.appendChild(d);
      return d;
    });
    var seed = memLearnGet(bot);
    if (seed != null) {
      slots[0].replaceChildren();
      var seedPair = [{ learning: seed }]; seedPair._seed = true;
      paintMem0(slots[0], seedPair);
    }
    function paintMem0(slot, pair) {
      var learnCard = el('div', 'p1-card');
      // U7: bw-switch + state name (checked = learning), not the
      // inverted action label the bare checkbox carried.
      var sw = el('label', 'bw-switch');
      var chk = document.createElement('input');
      chk.type = 'checkbox';
      /* A failed read is unknown, never ON: disabled switch + retry. */
      var learnKnown = !!pair[0] && !pair._seed; // loadfix1: seeded paint stays disabled until fresh confirms
      chk.checked = !!pair[0] && pair[0].learning !== false; // loadfix1: seeded value shows, disabled until confirmed
      chk.disabled = !learnKnown;
      chk.setAttribute('aria-label', !pair[0] ? t('p1LoadFail', 'Could not load. Please retry.')
        : chk.checked ? t('memLearnOn', 'Learning new memory') : t('memLearnOff', 'Not learning new memory'));
      var tr = el('span', 'tr'); tr.appendChild(el('span', 'kn'));
      sw.append(chk, tr, el('span', '', !pair[0] ? t('p1LoadFail', 'Could not load. Please retry.')
        : chk.checked ? t('memLearnOn', 'Learning new memory') : t('memLearnOff', 'Not learning new memory')));
      chk.addEventListener('change', function () {
        /* loopnight44: capture want + disable in flight (p0-panels
           mirror of this switch already does; rapid toggles raced
           and the last response to land won, not the last tap). */
        var want = chk.checked; chk.disabled = true;
        var doLearn159 = function () { /* loop159: render() below rebuilds the switch at the old value */
          return api('/agent/hosted/memory/learning', { method: 'POST', body: { bot: bot, enabled: want } })
            .then(function (j) { /* loop347: unproven receipt never writes the seed */
              if (!bwLearnReceipt347(j, want)) throw new Error('unproven');
              memLearnSet(bot, want); render(); });
        };
        doLearn159().catch(function () { errRetry159(t('p1LoadFail', 'Could not load. Please retry.'), doLearn159); render(); });
      });
      learnCard.appendChild(sw);
      if (!pair[0]) {
        var retryRow = el('div', 'p1-row');
        retryRow.appendChild(actionBtn(t('aoRetry', 'Retry'), '', async function () { render(); }));
        learnCard.appendChild(retryRow);
      } else if (learnKnown && !chk.checked) learnCard.appendChild(el('div', 'p1-meta', t('p1MemDisabledNote', '')));
      slot.appendChild(learnCard);
    }
    function memRetry(slot) {
      var r = el('div', 'p1-row');
      r.appendChild(actionBtn(t('aoRetry', 'Retry'), '', async function () { render(); }));
      slot.appendChild(r);
    }
    function paintMem1(slot, pair) {
      slot.appendChild(secTitle(t('p1MemBlocks', 'Standing memory')));
      var blocks = pair[1] ? (pair[1].blocks || []) : null;
      if (!blocks) { slot.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); memRetry(slot); }
      else if (!blocks.length) slot.appendChild(el('p', 'p1-empty', t('p1MemEmpty', 'Nothing here yet')));
      dedupe125((blocks || []).map(function (b) { return b && b.label ? Object.assign({ id: 'label:' + b.label }, b) : b; })).forEach(function (block) { /* loop125 dup labels */
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t', block.label || ''));
        if (block.description) card.appendChild(el('div', 'p1-meta', block.description));
        var ta = el('textarea', 'p1-ta');
        ta.maxLength = 20000; /* loop125: server cap was a generic failure past it */
        ta.value = block.value || '';
        ta.dataset.memBase129 = ta.value; /* loop129: dirty-draft baseline */
        ta.setAttribute('aria-label', block.label || '');
        card.appendChild(ta);
        if (window.BwUi && BwUi.charCount88) BwUi.charCount88(ta); /* loop88: 20000 cap was silent */
        var row = el('div', 'p1-row');
        row.appendChild(actionBtn(t('p1MemSave', 'Save'), 'primary', async function () {
          var sent129 = ta.value; /* loop129: baseline = what was sent, not later typing */
          return api('/agent/hosted/memory/blocks/' + encodeURIComponent(block.label),
            { method: 'POST', body: { bot: bot, value: sent129 } })
            .then(function (j) { /* loop347: baseline advances only to the proven stored value */
              var saved347 = bwBlockReceipt347(j, block, sent129);
              if (!saved347) throw new Error('unproven');
              ta.dataset.memBase129 = saved347.value; toast(t('p1MemSaved', 'Saved')); });
        }));
        card.appendChild(row);
        slot.appendChild(card);
      });
    }
    function paintMem2(slot, pair) {
      if (!pair[2]) {
        slot.appendChild(secTitle(t('fmProposals', 'Memory to confirm')));
        slot.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
        memRetry(slot);
      }
      var proposals = dedupe125(pair[2] ? (pair[2].facts || []) : []); /* loop125 */
      var proposalsTotal = Math.max(proposals.length, cnt125(pair[2] && pair[2].total)); /* loop125 */
      if (proposals.length) {
        slot.appendChild(secTitle(t('fmProposals', 'Memory to confirm')));
        slot.appendChild(el('p', 'p1-meta', t('fmProposalNote', '')));
        proposals.forEach(function (fact) {
          var card = el('div', 'p1-card');
          card.appendChild(el('div', 'p1-card-t',
            [fact.subject, fact.predicate, fact.object].filter(Boolean).join(' · ')));
          var psrc = fact.source && typeof fact.source === 'object'
            ? (fact.source.kind || fact.source.type || '') : (fact.source || '');
          var pmeta = [];
          if (psrc) pmeta.push(tpl(t('p1MemSource', 'Source: {s}'), { s: psrc }));
          if (fact.createdAt) pmeta.push(fmtTime(fact.createdAt));
          if (pmeta.length) card.appendChild(el('div', 'p1-meta', pmeta.join(' · ')));
          var prow = el('div', 'p1-row');
          if (!fact.id) { slot.appendChild(card); return; } /* loop125: no /facts/undefined */
          prow.appendChild(actionBtn(t('fmConfirm', 'Confirm'), 'primary', async function () {
            return api('/agent/hosted/memory/facts/' + encodeURIComponent(fact.id) + '/confirm',
              { method: 'POST', body: { bot: bot } })
              .then(function (j) { /* loop347 */
                if (!bwFactReceipt347(j, fact, 'confirm')) throw new Error('unproven');
                toast(t('fmConfirmed', 'Confirmed')); render(); });
          }));
          prow.appendChild(actionBtn(t('fmReject', 'Reject'), 'danger', async function () {
            /* loop125: reject had no confirmation — one misclick
               beside Confirm discarded the proposal for good. */
            if (!await ask(t('fmReject', 'Reject'), true)) return Promise.resolve();
            return api('/agent/hosted/memory/facts/' + encodeURIComponent(fact.id) + '/reject',
              { method: 'POST', body: { bot: bot } })
              .then(function (j) { /* loop347 */
                if (!bwFactReceipt347(j, fact, 'reject')) throw new Error('unproven');
                toast(t('fmRejected', 'Rejected')); render(); });
          }));
          card.appendChild(prow);
          slot.appendChild(card);
        });
        if (proposalsTotal > proposals.length)
          slot.appendChild(el('p', 'p1-meta', tpl(t('dcShowing', 'Showing {n} of {total}'), { n: proposals.length, total: proposalsTotal })));
      }
      /* loop118: proposals past the first 50 were unreachable (page
         pinned to 1, only a "showing n of total" note). Same pager
         as remembered facts below; confirm/reject stay on the page,
         confirming the last row of the last page clamps back. */
      var tentPages118 = Math.max(1, Math.ceil(proposalsTotal / 50));
      if (pair[2] && memTentPage118 > tentPages118) { memTentPage118 = tentPages118; render(); return; }
      if (tentPages118 > 1) {
        var tpager118 = el('div', 'p1-row');
        var tprev118 = actionBtn(t('fmPrev', 'Previous'), '', async function () {
          if (memTentPage118 > 1) { tprev118.disabled = true; tnext118.disabled = true; memTentPage118--; render(); }
        });
        tprev118.disabled = memTentPage118 <= 1;
        var tnext118 = actionBtn(t('fmNext', 'Next'), '', async function () {
          if (memTentPage118 < tentPages118) { tprev118.disabled = true; tnext118.disabled = true; memTentPage118++; render(); }
        });
        tnext118.disabled = memTentPage118 >= tentPages118;
        tpager118.append(tprev118, el('span', 'p1-meta',
          tpl(t('fmPageOf', 'Page {p} of {n}'), { p: memTentPage118, n: tentPages118 })), tnext118);
        slot.appendChild(tpager118);
      }
    }
    function paintMem3(slot, pair) {
      slot.appendChild(secTitle(t('p1MemFacts', 'Remembered facts')));
      var search = el('input', 'p1-search');
      search.type = 'search';
      search.placeholder = t('fmSearchFacts', 'Search memory');
      search.value = memQuery;
      search.maxLength = 200; /* loop125: gateway caps q at 200 */
      search.setAttribute('aria-label', t('fmSearchFacts', 'Search memory'));
      search.setAttribute('enterkeyhint', 'search'); search.setAttribute('autocapitalize', 'off'); search.setAttribute('spellcheck', 'false'); /* loopnight46 */
      var memComposing = false; /* loopnight46: debounced render() replaced the input mid-composition */
      function memSearchApply() {
        clearTimeout(memTimer115);
        memTimer115 = setTimeout(function () {
          memTimer115 = null;
          if (memComposing) return;
          /* loop120: render() rebuilt the panel and dropped focus to
             <body> (keyboard closed mid-typing / after clear). Hand
             focus + caret back to the fresh search box on paint. */
          memFocus120 = { caret: search.selectionStart };
          memQuery = search.value.trim(); memPage = 1; render();
        }, 350); /* loop115 */
      }
      search.addEventListener('compositionstart', function () { memComposing = true; });
      search.addEventListener('compositionend', function () { memComposing = false; memSearchApply(); });
      search.addEventListener('input', function (e) { if (memComposing || e.isComposing) return; memSearchApply(); });
      search.addEventListener('search', function () { if (!memComposing) memSearchApply(); }); /* loopnight53: Safari clear-x */
      search.addEventListener('blur', function () { memFocus120 = null; }); /* loop120: user left the box, stop restoring */
      slot.appendChild(search);
      if (memFocus120) { /* loop120 */
        var caret120 = memFocus120.caret;
        search.focus({ preventScroll: true });
        try { var pos120 = caret120 == null ? search.value.length : Math.min(caret120, search.value.length); search.setSelectionRange(pos120, pos120); } catch (e) {}
      }
      var facts = pair[3] ? dedupe125(pair[3].facts || []) : null; /* loop125 */
      var factsTotal = Math.max((facts || []).length, cnt125(pair[3] && pair[3].total)); /* loop125 */
      if (!facts) { slot.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); memRetry(slot); }
      else if (!facts.length && memQuery) {
        /* loopnight96: a search with no hits claimed the memory was
           empty and offered no exit but deleting by hand (library
           mirror, loopnight90). */
        slot.appendChild(el('p', 'p1-empty', t('searchNone', 'No matches')));
        var memClr = el('button', 'p1-btn', t('v2ClearFilter', 'Clear filter')); memClr.type = 'button';
        memClr.addEventListener('click', function () { if (memTimer115) { clearTimeout(memTimer115); memTimer115 = null; } memFocus120 = { caret: 0 }; memQuery = ''; memPage = 1; render(); }); /* loop115 + loop120: clear lands focus back in the search box */
        slot.appendChild(memClr);
      }
      else if (!facts.length) slot.appendChild(el('p', 'p1-empty', t('p1MemEmpty', 'Nothing here yet')));
      (facts || []).forEach(function (fact) {
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t',
          [fact.subject, fact.predicate, fact.object].filter(Boolean).join(' · ')));
        var src = fact.source && typeof fact.source === 'object'
          ? (fact.source.kind || fact.source.type || '') : (fact.source || '');
        var meta = [];
        if (src) meta.push(tpl(t('p1MemSource', 'Source: {s}'), { s: src }));
        if (fact.createdAt) meta.push(fmtTime(fact.createdAt));
        if (meta.length) card.appendChild(el('div', 'p1-meta', meta.join(' · ')));
        var row = el('div', 'p1-row');
        if (!fact.id) { card.appendChild(row); slot.appendChild(card); return; } /* loop125 */
        var memEditBtn98 = actionBtn(t('p1MemEdit', 'Edit'), '', async function () {
          /* loopnight98: every Edit tap stacked another textarea +
             Save row, there was no cancel, empty saved into a
             generic failure, and Delete stayed live under the
             editor. One editor, cancel, empty refused in place. */
          var open98 = card.querySelector('.p1-mem-edit98');
          if (open98) { var t0 = open98.querySelector('textarea'); if (t0) t0.focus(); return; }
          var wrap98 = el('div', 'p1-mem-edit98');
          var ta = el('textarea', 'p1-ta');
          ta.value = fact.object || '';
          ta.maxLength = 2000; ta.setAttribute('aria-label', t('p1MemEdit', 'Edit'));
          wrap98.appendChild(ta);
          if (window.BwUi && BwUi.charCount88) BwUi.charCount88(ta); /* loop88 */
          var saveRow = el('div', 'p1-row');
          var rowBtns98 = row.querySelectorAll('button');
          rowBtns98.forEach(function (b98) { b98.disabled = true; });
          function close98() { wrap98.remove(); rowBtns98.forEach(function (b98) { b98.disabled = false; }); }
          saveRow.appendChild(actionBtn(t('p1MemSave', 'Save'), 'primary', async function () {
            if (!ta.value.trim()) { toast(t('editEmptyText', 'This cannot be empty — nothing was saved.'), { err: true }); ta.focus(); return; }
            if (ta.value.trim() === String(fact.object || '').trim()) { close98(); return; } /* loop125 */
            var sentObj347 = ta.value.trim();
            return api('/agent/hosted/memory/facts/' + encodeURIComponent(fact.id) + '/edit',
              { method: 'POST', body: { bot: bot, object: sentObj347 } }) /* loop125 */
              .then(function (j) { /* loop347: editor + draft stay on an unproven receipt */
                if (!bwFactReceipt347(j, fact, 'edit', sentObj347)) throw new Error('unproven');
                toast(t('p1MemSaved', 'Saved')); render(); });
          }));
          saveRow.appendChild(actionBtn(t('cancelB', 'Cancel'), '', async function () { close98(); }));
          wrap98.appendChild(saveRow);
          card.insertBefore(wrap98, row);
          ta.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); close98(); } /* loop169: Esc cancels pinyin first, not the memory edit */
          });
          ta.focus();
        });
        row.appendChild(memEditBtn98);
        row.appendChild(actionBtn(t('p1MemDelete', 'Delete'), 'danger', async function () {
          if (!await ask(t('p1MemConfirmDelete', 'Delete this memory?'), true)) return Promise.resolve();
          return api('/agent/hosted/memory/facts/' + encodeURIComponent(fact.id) + '/delete',
            { method: 'POST', body: { bot: bot, confirm: true } })
            .then(function (j) { /* loop347 */
              if (!bwFactDelete347(j, fact)) throw new Error('unproven');
              toast(t('p1MemDeleted', 'Deleted')); render(); });
        }));
        card.appendChild(row);
        slot.appendChild(card);
      });

      var pageCount = Math.max(1, Math.ceil(factsTotal / MEM_PAGE_SIZE));
      /* loopnight92: deleting the last fact of the last page left
         an empty page labelled e.g. Page 3 of 2 saying nothing
         here. Clamp to the real last page and repaint once. */
      if (facts && memPage > pageCount) { memPage = pageCount; render(); return; }
      if (pageCount > 1) {
        var pager = el('div', 'p1-row');
        var prev = actionBtn(t('fmPrev', 'Previous'), '', async function () {
          if (memPage > 1) { prev.disabled = true; next.disabled = true; memPage--; render(); } /* loop116: double-tap skipped pages */
        });
        prev.disabled = memPage <= 1;
        var next = actionBtn(t('fmNext', 'Next'), '', async function () {
          if (memPage < pageCount) { prev.disabled = true; next.disabled = true; memPage++; render(); } /* loop116 */
        });
        next.disabled = memPage >= pageCount;
        pager.append(prev, el('span', 'p1-meta',
          tpl(t('fmPageOf', 'Page {p} of {n}'), { p: memPage, n: pageCount })), next);
        slot.appendChild(pager);
      }
    }
    function paintMem4(slot, pair) {
      slot.appendChild(secTitle(t('p1MemDocs', 'Documents')));
      var docs = pair[4] ? dedupe125(pair[4].documents || []) : null; /* loop125 */
      if (!docs) { slot.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); memRetry(slot); }
      else if (!docs.length) slot.appendChild(el('p', 'p1-empty', t('p1MemEmpty', 'Nothing here yet')));
      (docs || []).forEach(function (doc) {
        var card = el('div', 'p1-card');
        card.appendChild(el('div', 'p1-card-t', doc.name || doc.id || ''));
        var meta = [doc.format, doc.status, doc.chunkCount != null ? String(cnt125(doc.chunkCount)) : '', fmtTime(doc.createdAt)] /* loop125 */
          .filter(Boolean).join(' · ');
        if (meta) card.appendChild(el('div', 'p1-meta', meta));
        if (doc.id) {
          var row = el('div', 'p1-row');
          row.appendChild(actionBtn(t('p1MemDelete', 'Delete'), 'danger', async function () {
            if (!await ask(t('p1MemConfirmDelete', 'Delete this memory?'), true)) return Promise.resolve();
            return api('/agent/hosted/memory/documents/' + encodeURIComponent(doc.id) +
              '?bot=' + encodeURIComponent(bot), { method: 'DELETE' })
              .then(function (j) { /* loop347 */
                if (!bwDocDelete347(j)) throw new Error('unproven');
                toast(t('p1MemDeleted', 'Deleted')); render(); });
          }));
          card.appendChild(row);
        }
        slot.appendChild(card);
      });
    }
    var legs = [
      '/agent/hosted/memory/learning' + q,
      '/agent/hosted/memory/blocks' + q,
      '/agent/hosted/memory/facts' + q + '&lifecycle=tentative&page=' + memTentPage118 + '&pageSize=50', /* loop118 */
      '/agent/hosted/memory/facts' + q + '&page=' + memPage + '&pageSize=' + MEM_PAGE_SIZE +
        (memQuery ? '&q=' + encodeURIComponent(memQuery) : ''),
      '/agent/hosted/memory/documents' + q,
    ];
    var painters = [paintMem0, paintMem1, paintMem2, paintMem3, paintMem4];
    var m129 = { bot: bot, paths: legs, slots: slots, repaint: null,
      tentPage: memTentPage118, page: memPage, query: memQuery, /* loop347: proof context = requested page/query */
      sigs: [undefined, undefined, undefined, undefined, undefined] }; /* loop129 */
    mem129 = m129;
    function paintMemLeg129(i, res) {
        if (!bodyEl || curTab !== 'memory' || gen !== renderGen || !slots[i].isConnected) return;
        /* loopnight80: fresh repaint wiped a block/search edit in
           progress in this slot; keep the draft, next render is fresh.
           loop120 exception: the memory search box we just refocused
           ourselves (value still equals the applied query) must not
           block the fresh leg — repaint and refocus instead. */
        if (editingIn(slots[i]) && !(i === 3 && memFocus120
          && document.activeElement && document.activeElement.classList.contains('p1-search')
          && document.activeElement.value.trim() === memQuery)) return;
        var proven347 = res ? bwMemLeg347(i, res, m129) : null; /* loop347 */
        if (res && !proven347 && m129.sigs[i] !== undefined) return; /* corrupt fresh/poll keeps last good slot + seed */
        if (i === 0 && proven347) memLearnSet(bot, proven347.learning);
        m129.sigs[i] = proven347 ? sigMem129(i, proven347, bot) : null; /* loop129 */
        var pair = []; pair[i] = proven347;
        slots[i].replaceChildren();
        painters[i](slots[i], pair);
    }
    m129.repaint = paintMemLeg129; /* loop129 */
    legs.forEach(function (path, i) {
      var paintLeg = function (res) { paintMemLeg129(i, res); };
      /* track1: cached section paints instantly, fresh repaints
         only its own slot. */
      apiGet(path, paintLeg).catch(function () { return null; }).then(paintLeg);
    });
    return Promise.resolve();
  }


  /* ---------- ForgeMind: tasks & delegation ---------- */
  /* loop350: tasks + delegations legs strict proof (loop349
     residual). Both legs painted (pair[n] && pair[n].<list>)
     || [] as fact: {} was the proven "No task list yet" /
     "No delegations yet", object/string rows and forged
     done/state/status/depth/timestamps rode onto cards,
     totals were never read, a corrupt poll/fresh leg
     overwrote the last good paint and signature, and the
     signatures were separator joins task text can collide.
     Server shapes: gateway GET /tasks {tasks,done,total}
     rows {text,done,state} <=30 (text scrub cap 200,
     nonempty, state done|open derived from done, counts
     exact) over fw SessionTaskLists (max 30 items, text
     <=200); gateway GET /delegations {delegations,totals}
     flat <=100 rows {runId,botName,task,status,depth,
     startedAt,endedAt} (scrub caps 80/80/200/20, DFS
     preorder roots then orphans, siblings startedAt asc
     then runId) over fw delegation-view treeFor (status
     running|completed|failed|rejected|canceled|stalled|
     capped, byStatus the same seven words, totals.runs =
     tree nodes so an uncapped flat list accounts for every
     run); producers always set startedAt, endedAt iff
     terminal. Unknown is not empty: a corrupt leg is its
     section error face cold (the proven leg still paints),
     fresh/poll keep the last good paint/sigs until both
     legs prove. Only normalized rows paint or enter
     signatures (state/totals/endedAt proven, not painted).
     bw*347 primitives are hoisted declarations. Zero keys. */
  function bwTasks350(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || Object.keys(j).length !== 3
        || !Array.isArray(j.tasks) || j.tasks.length > 30
        || !bwCnt347(j.done) || !bwCnt347(j.total)
        || j.total !== j.tasks.length) return null;
    var rows = [], doneN350 = 0;
    for (var i = 0; i < j.tasks.length; i++) {
      var r = j.tasks[i];
      if (!r || typeof r !== 'object' || Array.isArray(r)
          || Object.keys(r).length !== 3
          || !bwName347(r.text, 201) || /[\r\n\t]/.test(r.text)
          || typeof r.done !== 'boolean'
          || r.state !== (r.done ? 'done' : 'open')) return null;
      if (r.done) doneN350++;
      rows.push({ text: r.text, done: r.done });
    }
    return doneN350 === j.done ? rows : null;
  }
  function bwDeleg350(j) {
    var words350 = ['running', 'completed', 'failed', 'rejected',
      'canceled', 'stalled', 'capped'];
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || Object.keys(j).length !== 2
        || !Array.isArray(j.delegations)
        || j.delegations.length > 100) return null;
    var tot350 = j.totals;
    if (!tot350 || typeof tot350 !== 'object'
        || Array.isArray(tot350)
        || Object.keys(tot350).length !== 2
        || !bwCnt347(tot350.runs)
        || tot350.runs < j.delegations.length
        || (j.delegations.length < 100
            && tot350.runs !== j.delegations.length)) return null;
    var by350 = tot350.byStatus;
    if (!by350 || typeof by350 !== 'object' || Array.isArray(by350)
        || Object.keys(by350).length !== words350.length)
      return null;
    var sum350 = 0;
    for (var w = 0; w < words350.length; w++) {
      if (!bwCnt347(by350[words350[w]])) return null;
      sum350 += by350[words350[w]];
    }
    if (sum350 !== tot350.runs) return null;
    var rows = [], seen350 = {}, flat350 = {}, rootKeys350 = [];
    var stack350 = [], prevDepth350 = -1;
    for (var i = 0; i < j.delegations.length; i++) {
      var d = j.delegations[i];
      if (!d || typeof d !== 'object' || Array.isArray(d)
          || Object.keys(d).length !== 7
          || !bwName347(d.runId, 81) || /\s/.test(d.runId)
          || seen350[d.runId]
          || !bwText347(d.botName, 81) || /[\r\n]/.test(d.botName)
          || !bwText347(d.task, 201) || /[\r\n]/.test(d.task)
          || words350.indexOf(d.status) < 0
          || !bwCnt347(d.depth)
          || d.depth > prevDepth350 + 1
          || !bwTs347(d.startedAt)) return null;
      if (d.status === 'running') {
        if (d.endedAt !== null) return null;
      } else if (!bwTs347(d.endedAt)
          || d.endedAt < d.startedAt) return null;
      seen350[d.runId] = 1;
      flat350[d.status] = (flat350[d.status] || 0) + 1;
      if (flat350[d.status] > by350[d.status]) return null;
      /* DFS preorder: truncate to the parent frame, children
         start no earlier than their parent and siblings are
         startedAt-asc then runId-asc (fw sortDeep). */
      stack350.length = d.depth;
      var parent350 = d.depth ? stack350[d.depth - 1] : null;
      if (parent350) {
        if (d.startedAt < parent350.startedAt
            || d.startedAt < parent350.childStart
            || (d.startedAt === parent350.childStart
                && d.runId < parent350.childRunId)) return null;
        parent350.childStart = d.startedAt;
        parent350.childRunId = d.runId;
      } else {
        rootKeys350.push([d.startedAt, d.runId]);
      }
      stack350.push({ startedAt: d.startedAt,
        childStart: -1, childRunId: '' });
      prevDepth350 = d.depth;
      rows.push({ runId: d.runId, botName: d.botName,
        task: d.task, status: d.status, depth: d.depth,
        startedAt: d.startedAt });
    }
    /* Depth-0 rows are roots then orphans, each segment
       sorted: some split point makes both halves sorted. */
    var sorted350 = function (a, b) {
      return a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]);
    };
    var splitOk350 = rootKeys350.length < 2;
    for (var s = 1; s < rootKeys350.length && !splitOk350; s++) {
      splitOk350 = true;
      for (var k = 1; k < rootKeys350.length; k++) {
        if (k !== s && !sorted350(rootKeys350[k - 1],
            rootKeys350[k])) { splitOk350 = false; break; }
      }
    }
    if (!splitOk350) {
      /* No split worked; the all-roots / all-orphans split
         (one segment) is the s loop's blind spot only when
         the whole list is already sorted. */
      splitOk350 = true;
      for (var k2 = 1; k2 < rootKeys350.length; k2++) {
        if (!sorted350(rootKeys350[k2 - 1], rootKeys350[k2])) {
          splitOk350 = false; break;
        }
      }
    }
    return splitOk350 ? rows : null;
  }
  function renderTasks(gen) {
    var bot = botId();
    if (!bot) { bodyEl.replaceChildren(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); return Promise.resolve(); }
    var q = '?bot=' + encodeURIComponent(bot);
    return Promise.all([
      apiGet('/agent/hosted/tasks' + q).catch(function () { return null; }),
      apiGet('/agent/hosted/delegations' + q).catch(function () { return null; }),
    ]).then(function (pair) {
      if (!bodyEl || curTab !== 'tasks' || gen !== renderGen) return;
      var tasks = pair[0] ? bwTasks350(pair[0]) : null; /* loop350 */
      var delegations = pair[1] ? bwDeleg350(pair[1]) : null; /* loop350 */
      /* loop350: an unproven leg is unknown, never the proven
         empty state: with a last-good paint for this bot it
         keeps paint and signatures untouched until both
         legs prove again. */
      if ((!tasks || !delegations)
          && sig125.tasks !== null && sig125.delegations !== null
          && sig125.tasks.indexOf(bot + '#') === 0
          && sig125.delegations.indexOf(bot + '#') === 0
          && bodyEl.children.length
          && !bodyEl.querySelector('.bw-state')) return;
      sig125.tasks = tasks ? sigTasks126(tasks, bot) : null; /* loop126+350 */
      sig125.delegations = delegations ? sigDeleg126(delegations, bot) : null; /* loop126+350 */
      bodyEl.replaceChildren();
      bodyEl.appendChild(secTitle(t('fmTaskList', 'Current task list')));
      if (!tasks) { bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); bodyEl.appendChild(retryRow159()); } /* loop159 */
      else if (!tasks.length) bodyEl.appendChild(el('p', 'p1-empty', t('fmNoTasks', 'No task list yet')));
      else {
        var card = el('div', 'p1-card');
        tasks.forEach(function (task) {
          var row = el('div', 'p1-check' + (task.done ? ' done' : ''));
          row.append(el('span', 'box'), el('span', 'tx', task.text));
          card.appendChild(row);
        });
        bodyEl.appendChild(card);
      }
      bodyEl.appendChild(secTitle(t('fmDelegations', 'Subagent delegation')));
      if (!delegations) { bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); bodyEl.appendChild(retryRow159()); } /* loop159 */
      else if (!delegations.length) bodyEl.appendChild(el('p', 'p1-empty', t('fmNoDelegations', 'No delegations yet')));
      (delegations || []).forEach(function (d) {
        var card = el('div', 'p1-card');
        card.style.marginInlineStart = Math.min(4, d.depth) * 14 + 'px';
        card.appendChild(el('div', 'p1-card-t', d.task || d.botName || d.runId));
        var meta = [d.botName, d.status, fmtTime(d.startedAt)].filter(Boolean).join(' · ');
        if (meta) card.appendChild(el('div', 'p1-meta', meta));
        bodyEl.appendChild(card);
      });
    });
  }

  /* ---------- ForgeMind: data overview + protocols + browsers ---------- */
  function fmtCost99(n) { /* loopnight99: a real $0.00004 cost rendered $0.0000 (looked free); negative/NaN rode through */
    /* loop81: toFixed '.' beside miniapp's localized 4-digit cost. */
    var lang81 = document.documentElement.lang || undefined;
    var f81 = function (x) { return x.toLocaleString(lang81, { minimumFractionDigits: 4, maximumFractionDigits: 4 }); };
    n = Number(n); if (!isFinite(n) || n <= 0) return f81(0);
    return n < 0.00005 ? '<' + f81(0.0001) : f81(n);
  }
  function fmtGrp99(n) { n = Number(n); return isFinite(n) ? Math.round(n).toLocaleString(document.documentElement.lang || undefined) : '0'; } /* loopnight99 */
  function fmtBytes(n) {
    if (n == null || n === '') return '—'; /* loop100 */
    n = Number(n);
    if (!isFinite(n) || n < 0) return '—'; /* loopnight12: negative bytes */
    if (n < 1024) return Math.floor(n) + ' B'; /* loopnight39: boundary promotion */
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1023.95 && i < 3) { v /= 1024; i++; }
    /* loop100: one decimal at every tier (GB/TB kept 2). */
    return v.toLocaleString(document.documentElement.lang || undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ' + u[i];
  }
  function kvCard(rows) {
    var card = el('div', 'p1-card');
    rows.forEach(function (pair) {
      var row = el('div', 'p1-kv');
      row.append(el('span', '', pair[0]), el('b', '', String(pair[1])));
      card.appendChild(row);
    });
    return card;
  }
  /* loop351: data-overview + protocols legs strict proof
     (loop350 residual). Both legs painted pair[0] || {} /
     pair[1].protocols || [] as fact: {} was the proven empty
     memory counts, 0/0 connections and empty exports/protocols
     cards, forged count keys/values, workspace bytes,
     connection counts and protocol rows rode onto cards,
     bots/browsers were never read, a corrupt poll/fresh leg
     overwrote the last good paint and signature, and the
     signatures were separator joins over a field subset.
     Server shapes: gateway GET /data-overview {memoryCounts,
     workspace,connections,bots,exports,browsers} --
     memoryCounts is fw store.counts {blocks,facts,
     currentFacts,chunks} (currentFacts<=facts) through
     projectMemoryStatus, or {} when the fw memory leg failed
     (unknown, not proven empty, so {} never proves);
     workspace null (usage unreadable and total incomplete)
     or {storedBytes,totalStoredBytes,quotaBytes} with at
     most one of stored/total null, byte sums nonneg int,
     quota finite >0 (stored vs total are parallel fw reads,
     no cross inequality is race-safe); connections {total,
     enabled,toolPrefs,botEnables} total<=20 (the MCP cap at
     both insert paths), enabled<=total, toolPrefs>0 needs
     total>0 (join), botEnables<=enabled*bots (effective
     enables over the same hosted_bots book, one sync
     snapshot); bots>=1 (the mapped bot is in the book);
     exports exactly [agent-package,memory-pack]; browsers
     exactly {agent:server,user:device}. Gateway GET
     /protocols is a hardcoded 7-row registry mirror: exact
     rows in order, vendorDefault absent or true (a server
     registry change must land with this table). Unknown is
     not empty: a corrupt leg is its section error face cold
     (the proven leg still paints), fresh/poll keep the last
     good paint/sigs until both legs prove. Only the
     normalized table paints or enters signatures.
     bw*347 primitives are hoisted declarations. Zero keys. */
  function bwData351(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || Object.keys(j).length !== 6)
      return null;
    var mc351 = j.memoryCounts;
    var mcKeys351 = ['blocks', 'facts', 'currentFacts', 'chunks'];
    if (!mc351 || typeof mc351 !== 'object' || Array.isArray(mc351)
        || Object.keys(mc351).length !== 4) return null;
    for (var i = 0; i < mcKeys351.length; i++) {
      if (!bwCnt347(mc351[mcKeys351[i]])) return null;
    }
    if (mc351.currentFacts > mc351.facts) return null;
    var ws351 = j.workspace;
    if (ws351 !== null) {
      if (!ws351 || typeof ws351 !== 'object'
          || Array.isArray(ws351)
          || Object.keys(ws351).length !== 3
          || (ws351.storedBytes !== null
              && !bwCnt347(ws351.storedBytes))
          || (ws351.totalStoredBytes !== null
              && !bwCnt347(ws351.totalStoredBytes))
          || (ws351.storedBytes === null
              && ws351.totalStoredBytes === null)
          || typeof ws351.quotaBytes !== 'number'
          || !isFinite(ws351.quotaBytes)
          || ws351.quotaBytes <= 0) return null;
    }
    var cn351 = j.connections;
    if (!cn351 || typeof cn351 !== 'object' || Array.isArray(cn351)
        || Object.keys(cn351).length !== 4
        || !bwCnt347(cn351.total) || cn351.total > 20
        || !bwCnt347(cn351.enabled)
        || cn351.enabled > cn351.total
        || !bwCnt347(cn351.toolPrefs)
        || (cn351.toolPrefs > 0 && cn351.total === 0)
        || !bwCnt347(cn351.botEnables)
        || !bwCnt347(j.bots) || j.bots < 1
        || cn351.botEnables > cn351.enabled * j.bots) return null;
    if (!Array.isArray(j.exports) || j.exports.length !== 2
        || j.exports[0] !== 'agent-package'
        || j.exports[1] !== 'memory-pack') return null;
    var br351 = j.browsers;
    if (!br351 || typeof br351 !== 'object' || Array.isArray(br351)
        || Object.keys(br351).length !== 2
        || br351.agent !== 'server' || br351.user !== 'device')
      return null;
    return { memoryCounts: { blocks: mc351.blocks,
        facts: mc351.facts, currentFacts: mc351.currentFacts,
        chunks: mc351.chunks },
      workspace: ws351 ? { storedBytes: ws351.storedBytes,
        totalStoredBytes: ws351.totalStoredBytes,
        quotaBytes: ws351.quotaBytes } : null,
      connections: { total: cn351.total, enabled: cn351.enabled,
        toolPrefs: cn351.toolPrefs,
        botEnables: cn351.botEnables },
      bots: j.bots,
      exports: ['agent-package', 'memory-pack'],
      browsers: { agent: 'server', user: 'device' } };
  }
  function bwProto351(j) {
    var want351 = [
      ['anthropic-messages', 'anthropic', 'native',
        'Anthropic Messages API', true, false],
      ['gemini-native', 'google', 'native',
        'Gemini generateContent', false, false],
      ['gemini-openai-compat', 'google', 'compat',
        'Gemini via OpenAI-compatible endpoint', false, true],
      ['ollama-native', 'ollama', 'native', 'Ollama /api/chat',
        false, true],
      ['qwen-responses', 'qwen', 'native', 'Qwen Responses API',
        false, false],
      ['openai-chat', 'openai', 'compat',
        'OpenAI Chat Completions', false, true],
      ['openai-compatible-auto', 'openai-compatible',
        'auto-switch',
        'OpenAI-compatible (auto-switch to /v1/responses when needed)',
        false, true]];
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || Object.keys(j).length !== 1
        || !Array.isArray(j.protocols)
        || j.protocols.length !== want351.length) return null;
    var rows = [];
    for (var i = 0; i < want351.length; i++) {
      var p = j.protocols[i], w = want351[i];
      if (!p || typeof p !== 'object' || Array.isArray(p)
          || Object.keys(p).length !== (w[5] ? 6 : 5)
          || p.id !== w[0] || p.vendor !== w[1]
          || p.kind !== w[2] || p.wire !== w[3]
          || p.isDefault !== w[4]
          || (w[5] ? p.vendorDefault !== true
                   : p.vendorDefault !== undefined)) return null;
      rows.push({ id: p.id, vendor: p.vendor, kind: p.kind,
        wire: p.wire, isDefault: p.isDefault,
        vendorDefault: w[5] });
    }
    return rows;
  }
  function renderData(gen) {
    var bot = botId();
    if (!bot) { bodyEl.replaceChildren(p1State('error', t('p1LoadFail', 'Could not load. Please retry.'))); return Promise.resolve(); }
    var q = '?bot=' + encodeURIComponent(bot);
    return Promise.all([
      apiGet('/agent/hosted/data-overview' + q).catch(function () { return null; }),
      apiGet('/agent/hosted/protocols').catch(function () { return null; }),
    ]).then(function (pair) {
      if (!bodyEl || curTab !== 'data' || gen !== renderGen) return;
      var data351 = pair[0] ? bwData351(pair[0]) : null; /* loop351 */
      var proto351 = pair[1] ? bwProto351(pair[1]) : null; /* loop351 */
      /* loop351: an unproven leg is unknown, never the proven
         empty state: with a last-good paint for this bot it
         keeps paint and signatures untouched until both
         legs prove again. */
      if ((!data351 || !proto351)
          && sig125.data !== null && sig125.protocols !== null
          && sig125.data.indexOf(bot + '#') === 0
          && bodyEl.children.length
          && !bodyEl.querySelector('.bw-state')) return;
      sig125.data = data351 ? sigData126(data351, bot) : null; /* loop126+351 */
      sig125.protocols = proto351 ? sigProto126(proto351) : null; /* loop126+351 */
      bodyEl.replaceChildren();
      if (!data351 && !proto351) {
        bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
        bodyEl.appendChild(retryRow159()); /* loop159 */
        return;
      }
      if (!data351 || !proto351) bodyEl.appendChild(retryRow159()); /* loop159: partial legs below are bare text */
      var d = data351;
      bodyEl.appendChild(secTitle(t('fmMemoryCounts', 'Memory counts')));
      if (!d) bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
      else bodyEl.appendChild(kvCard(Object.keys(d.memoryCounts).sort().map(function (k) { return [k, d.memoryCounts[k]]; })));
      bodyEl.appendChild(secTitle(t('fmWorkspaceUse', 'Workspace usage')));
      if (!d) bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
      else {
        bodyEl.appendChild(kvCard([
          [t('stCurrentAssistant', 'Current assistant stored'),
            d.workspace ? fmtBytes(d.workspace.storedBytes) : '—'],
          [t('stAllAssistants', 'All assistants total'),
            d.workspace && d.workspace.totalStoredBytes != null
              ? fmtBytes(d.workspace.totalStoredBytes) + ' / ' + fmtBytes(d.workspace.quotaBytes) : '—'],
        ]));
        bodyEl.appendChild(el('p', 'p1-meta', t('stScopeNote', '')));
      }
      bodyEl.appendChild(secTitle(t('fmConnections', 'Connections (MCP)')));
      if (!d) {
        bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
      } else {
        bodyEl.appendChild(kvCard([
          [t('fmConnections', 'Connections (MCP)'), d.connections.enabled + ' / ' + d.connections.total],
          ['MCP · bot', d.connections.botEnables],
          ['MCP · tool', d.connections.toolPrefs],
        ]));
      }
      bodyEl.appendChild(secTitle(t('fmExports', 'Exports available')));
      if (!d) bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
      else bodyEl.appendChild(kvCard((d.exports.map(function (name) { return [name, t('fmExports', 'Exports available')]; }))));
      bodyEl.appendChild(secTitle(t('fmProtocols', 'Model protocols')));
      var kindLabel = { native: t('fmNative', 'Native'), compat: t('fmCompat', 'Compatible endpoint'), 'auto-switch': t('fmAutoSwitch', 'Auto-switch') };
      if (!proto351) bodyEl.appendChild(p1State('error', t('p1LoadFail', 'Could not load. Please retry.')));
      else bodyEl.appendChild(kvCard(proto351.map(function (p) {
        return [p.wire, kindLabel[p.kind] + (p.isDefault ? ' · ' + t('fmDefault', 'Default') : (p.vendorDefault ? ' · ' + p.vendor + ' ' + t('fmDefault', 'Default') : ''))];
      })));
      bodyEl.appendChild(secTitle(t('fmAgentBrowser', 'Agent browser (server)')));
      var bcard = el('div', 'p1-card');
      bcard.appendChild(el('div', 'p1-card-t', t('fmAgentBrowser', 'Agent browser (server)')));
      bcard.appendChild(el('div', 'p1-meta', t('fmUserBrowser', 'Your browser (this device)')));
      bcard.appendChild(el('div', 'p1-meta', t('fmBrowserNote', '')));
      bodyEl.appendChild(bcard);
    });
  }

  /* ---------- 1A-6 Quota detail ---------- */
  function kindLabel(kind) {
    var map = { run_charge: 'usgKindRun', payg_charge: 'usgKindPayg', grant: 'usgKindGrant',
      topup: 'usgKindTopup', expire: 'usgKindExpire', adjust: 'usgKindAdjust', clawback: 'usgKindClawback',
      grant_pack: 'usgKindPointsGrant', spend_subscribe: 'usgKindPointsSpend', spend_plugin: 'usgKindPointsSpend',
      spend_payg: 'usgKindPointsSpend', refund_return: 'usgKindRefund', grant_reversal: 'usgKindClawback' };
    return t(map[kind] || 'usgKindRecord', 'Ledger entry');
  }
  function srcTitle(icon, text) {
    var d = el('div', 'p1-card-t p1-src');
    d.innerHTML = ICONS[icon] || '';
    d.appendChild(el('span', '', text));
    return d;
  }
  function fmtTok(n) {
    n = Math.round(Number(n) || 0);
    /* loopnight40: 999950 rendered '1000k' instead of '1M' (rounded
       boundary must promote, like fmtBytes), Infinity rendered
       'InfinityM', negatives passed through. */
    if (!isFinite(n) || n <= 0) return '0';
    /* loop81: compact value carried a '.' decimal and the plain
       count no grouping, beside grouped fmtTokens/cnt77 faces. */
    var lang81 = document.documentElement.lang || undefined;
    var c81 = function (x) { return x.toLocaleString(lang81, { maximumFractionDigits: 1 }); };
    if (n >= 999950000) return c81(Math.round(n / 100000000) / 10) + 'B';
    if (n >= 999950) return c81(Math.round(n / 100000) / 10) + 'M';
    if (n >= 10000) return c81(Math.round(n / 100) / 10) + 'k';
    return n.toLocaleString(lang81);
  }
  function ledgerCards(rows, amountKey, owner) {
    if (!rows || !rows.length) return [el('p', 'p1-empty', t('p1QuotaEmpty', 'No ledger entries yet'))];
    return rows.map(function (row) {
      var card = el('div', 'p1-card');
      var amt = Number(row[amountKey]) || 0;
      /* Every ledger row is hosted-route history: cloud icon +
         hosted words on the row itself, no raw kind enum. */
      card.appendChild(srcTitle('hosted', (amt > 0 ? '+' : '') + amt + ' · ' + kindLabel(row.kind)));
      var bandLabel = row.band === 'free' ? t('planFree', 'Free plan')
        : row.band ? String(row.band).charAt(0).toUpperCase() + String(row.band).slice(1) : '';
      var meta = [bandLabel, row.costUsd != null ? tpl(t('p1Cost', 'Cost ~${cost}'), { cost: fmtCost99(row.costUsd) }) : '',
        owner ? t('usgOwnerNoCharge', 'Operator exempt') : t('p1QuotaBalance', 'Current balance') + ': ' + row.balanceAfter, fmtTime(row.at)].filter(Boolean).join(' · ');
      card.appendChild(el('div', 'p1-meta', meta));
      return card;
    });
  }
  /* loop352: quota leg strict proof (loop351 residual).
     renderQuota painted the raw /quota JSON as fact: {} read
     "Runs today: undefined", forged runsToday/runsDay/slot
     rows/points rows rode onto cards, band/costUsd the
     gateway never sends painted through ledgerCards,
     accountApi and the hosted-stop nulls were never read, a
     corrupt poll/fresh leg overwrote the last good paint and
     signature, and the signature was a separator join over a
     field subset. Server shape: gateway GET /quota exactly
     {owner,byokOnly,tier,balance,roundCredits,roundEndsAt,
     runsToday,runsDay,freeDailyRuns,accountApi,
     slotUsageToday,credits,points,estimate} -- owner bool,
     byokOnly true, tier/balance/roundCredits/roundEndsAt/
     freeDailyRuns/estimate null, credits [] (hosted-stop1);
     runsToday nonneg int (billing_runs_day SUM); runsDay
     {day UTC YYYY-MM-DD, timezone UTC, scope all_surfaces,
     resetsAt = day midnight + 86400000}; accountApi null or
     {provider in USER_API_PROVIDERS (ollama excluded), model
     trimmed 1..200, no controls}; slotUsageToday rows in
     (slot,source) order, unique, slot writer-gated to
     chat/fast/memory/translate/ocr/compress/image, source
     slotSourceClean shape, dispatches int 1..1e12, tokens
     int 0..1e12 (the read clamp); points at most 50 rows
     {kind,points,balanceAfter,at}, kind in the points book
     (retired spend_subscribe/spend_payg stay readable),
     points nonzero int |.|<=1e8 with sign by kind,
     balanceAfter int, at epoch ms, and the balanceAfter
     chain over consecutive id-DESC rows (the append snapshot
     is SUM + amount, so each row's balanceAfter minus its
     points is the next row's balanceAfter). Unknown is not
     empty: a corrupt leg is the error face cold and keeps
     the last good paint/sig on fresh/poll. Only the
     normalized table paints or enters the signature.
     bw*347 primitives are hoisted declarations. Zero keys. */
  function bwQuota352(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.error
        || j.ok !== undefined || Object.keys(j).length !== 14
        || typeof j.owner !== 'boolean' || j.byokOnly !== true
        || j.tier !== null || j.balance !== null
        || j.roundCredits !== null || j.roundEndsAt !== null
        || j.freeDailyRuns !== null || j.estimate !== null
        || !Array.isArray(j.credits) || j.credits.length !== 0
        || !bwCnt347(j.runsToday)) return null;
    var rd352 = j.runsDay;
    if (!rd352 || typeof rd352 !== 'object'
        || Array.isArray(rd352)
        || Object.keys(rd352).length !== 4
        || typeof rd352.day !== 'string'
        || !/^\d{4}-\d{2}-\d{2}$/.test(rd352.day)
        || rd352.timezone !== 'UTC'
        || rd352.scope !== 'all_surfaces'
        || rd352.resetsAt !== Date.parse(rd352.day
             + 'T00:00:00.000Z') + 86400000) return null;
    var day352 = new Date(rd352.day + 'T00:00:00.000Z');
    if (isNaN(day352.getTime())
        || day352.toISOString().slice(0, 10) !== rd352.day)
      return null;
    var aa352 = j.accountApi;
    if (aa352 !== null) {
      if (!aa352 || typeof aa352 !== 'object'
          || Array.isArray(aa352)
          || Object.keys(aa352).length !== 2
          || ['openai', 'anthropic', 'google', 'xai', 'mistral',
              'cohere', 'deepseek', 'qwen', 'kimi', 'glm',
              'openrouter', 'openai-compatible']
             .indexOf(aa352.provider) < 0
          || !bwName347(aa352.model, 200)
          || aa352.model !== aa352.model.trim()) return null;
      aa352 = { provider: aa352.provider, model: aa352.model };
    }
    if (!Array.isArray(j.slotUsageToday)) return null;
    var slots352 = [], prev352 = null;
    for (var i = 0; i < j.slotUsageToday.length; i++) {
      var u = j.slotUsageToday[i];
      if (!u || typeof u !== 'object' || Array.isArray(u)
          || Object.keys(u).length !== 5
          || ['chat', 'fast', 'memory', 'translate', 'ocr',
              'compress', 'image'].indexOf(u.slot) < 0
          || typeof u.source !== 'string'
          || !/^[a-z0-9_-]{0,32}$/.test(u.source)
          || !bwCnt347(u.dispatches) || u.dispatches < 1
          || u.dispatches > 1000000000000
          || !bwCnt347(u.inputTokens)
          || u.inputTokens > 1000000000000
          || !bwCnt347(u.outputTokens)
          || u.outputTokens > 1000000000000) return null;
      var key352 = u.slot + '\u0000' + u.source;
      if (prev352 !== null && key352 <= prev352) return null;
      prev352 = key352;
      slots352.push({ slot: u.slot, source: u.source,
        dispatches: u.dispatches, inputTokens: u.inputTokens,
        outputTokens: u.outputTokens });
    }
    if (!Array.isArray(j.points) || j.points.length > 50)
      return null;
    var pts352 = [];
    for (var k = 0; k < j.points.length; k++) {
      var r = j.points[k];
      if (!r || typeof r !== 'object' || Array.isArray(r)
          || Object.keys(r).length !== 4
          || typeof r.points !== 'number'
          || !isFinite(r.points)
          || Math.floor(r.points) !== r.points
          || r.points === 0
          || Math.abs(r.points) > 100000000
          || typeof r.balanceAfter !== 'number'
          || !isFinite(r.balanceAfter)
          || Math.floor(r.balanceAfter) !== r.balanceAfter
          || Math.abs(r.balanceAfter) > 9007199254740991
          || !bwTs347(r.at)) return null;
      var pos352 = ['grant_pack', 'refund_return']
        .indexOf(r.kind) >= 0;
      var neg352 = ['spend_plugin', 'spend_subscribe',
        'spend_payg', 'grant_reversal'].indexOf(r.kind) >= 0;
      if (!pos352 && !neg352 && r.kind !== 'adjust') return null;
      if ((pos352 && r.points < 0) || (neg352 && r.points > 0))
        return null;
      if (k > 0 && pts352[k - 1].balanceAfter
          - pts352[k - 1].points !== r.balanceAfter)
        return null;
      pts352.push({ kind: r.kind, points: r.points,
        balanceAfter: r.balanceAfter, at: r.at });
    }
    return { owner: j.owner, byokOnly: true, tier: null,
      balance: null, roundCredits: null, roundEndsAt: null,
      runsToday: j.runsToday,
      runsDay: { day: rd352.day, timezone: 'UTC',
        scope: 'all_surfaces', resetsAt: rd352.resetsAt },
      freeDailyRuns: null, accountApi: aa352,
      slotUsageToday: slots352, credits: [], points: pts352,
      estimate: null };
  }
  function renderQuota(gen) {
    return apiGet('/agent/hosted/quota').then(function (raw352) {
      if (!bodyEl || curTab !== 'quota' || gen !== renderGen) return;
      var j = bwQuota352(raw352); /* loop352 */
      /* loop352: an unproven leg is unknown, never the proven
         empty state: with a last-good paint it keeps paint
         and signature untouched until the leg proves again;
         cold it is the error face with retry. */
      if (!j && sig125.quota !== null
          && bodyEl.children.length
          && bodyEl.querySelector('.p1-card')
          && !bodyEl.querySelector('.bw-state')) return;
      sig125.quota = j ? sigQuota126(j) : null; /* loop126+352 */
      bodyEl.replaceChildren();
      if (!j) {
        bodyEl.appendChild(p1State('error',
          t('p1LoadFail', 'Could not load. Please retry.')));
        bodyEl.appendChild(retryRow159()); /* loop159 */
        return;
      }
      /* Current route first, with icon + words (Liam 2026-12-16):
         the quota endpoint is hosted-ledger only, so without this
         card a your-API user reads old hosted charges as current
         usage. Route comes from the chat snapshot (same source as
         top/composer); old-shell fallback is the own-key toggle. */
      var snap = {};
      try { snap = window.BwChatCtl ? BwChatCtl.snapshot() : {}; } catch (e) { snap = {}; }
      var own = true; // hosted-stop1: own API is the only route
      bodyEl.appendChild(secTitle(t('usgCurrentRoute', 'Current route')));
      var route = el('div', 'p1-card');
      if (own) {
        route.appendChild(srcTitle('own', t('usgRouteOwn', 'Your API') +
          ((snap.routeModel || snap.model) ? ' · ' + (snap.routeModel || snap.model) : '')));
        var ownMeta = [t('usgOwnBilling', 'Billed by your provider')];
        if (snap.routeLabel || snap.provider) ownMeta.push(snap.routeLabel || snap.provider);
        if (snap.sessionUsage > 0) ownMeta.push(t('meterSession', 'This conversation') + ' ' + fmtTok(snap.sessionUsage));
        route.appendChild(el('div', 'p1-meta', ownMeta.join(' · ')));
      }
      bodyEl.appendChild(route);
      /* V1b full usage: same last-turn stat cards + ratio bar as the
         quick panel (input blue / output purple / cache teal), one
         section only — no duplicate last-turn block. */
      if (snap.lastUsage > 0) {
        bodyEl.appendChild(secTitle(t('meterLast', 'Last turn')));
        var ucards = el('div', 'ag-usg-cards');
        var hasSplitQ = (snap.lastInput > 0 || snap.lastOutput > 0);
        [['is-total', t('meterTotal', 'Total'), snap.lastUsage],
         ['is-input', t('meterInput', 'Input'), snap.lastInput],
         ['is-output', t('meterOutput', 'Output'), snap.lastOutput]].forEach(function (c) {
          var card = el('div', 'ag-usg-card ' + c[0]);
          card.appendChild(el('span', 'ag-usg-lb', c[1]));
          card.appendChild(el('b', 'ag-usg-val', (c[0] === 'is-total' || hasSplitQ) ? fmtTok(c[2]) : '\u2014'));
          ucards.appendChild(card);
        });
        bodyEl.appendChild(ucards);
        if (!hasSplitQ) bodyEl.appendChild(el('p', 'p1-empty', t('meterNoSplit', 'The provider did not return an input/output split.')));
        { /* loop151: quota bar+legend (cached split only here) vanished without ui.js */
          var uhost = el('div', 'ag-usg-bar');
          bodyEl.appendChild(uhost);
          var cached = Math.min(snap.lastCached || 0, snap.lastInput || 0);
          var segs = [];
          if (cached > 0) segs.push({ label: t('meterCached', 'Cached input'), value: cached, cls: 'seg-b' });
          if ((snap.lastInput || 0) - cached > 0) segs.push({ label: t('meterInput', 'Input'), value: snap.lastInput - cached, cls: 'seg-a' });
          if (snap.lastOutput > 0) segs.push({ label: t('meterOutput', 'Output'), value: snap.lastOutput, cls: 'seg-ink' });
          if (!segs.length) segs.push({ label: t('meterTotal', 'Total'), value: snap.lastUsage, cls: 'seg-rest' });
          if (window.BwUi) BwUi.meterInto(uhost, segs, { fmt: fmtTok }); else if (window.BwMeterFallback151) BwMeterFallback151(uhost, segs, { fmt: fmtTok });
        }
      } else {
        /* loopfix1: empty last-turn snapshot used to vanish silently,
           reading as "usage broken". Say it plainly. */
        bodyEl.appendChild(secTitle(t('meterLast', 'Last turn')));
        bodyEl.appendChild(el('p', 'p1-empty', t('meterLastEmpty', 'No usage recorded for the last turn yet. Send a message and it will show here.')));
      }
      // hosted-stop1: no hosted credit ledger / balance / estimate.
      var head = el('div', 'p1-card');
      head.appendChild(srcTitle('own', t('p1QuotaToday', 'Runs today') + ': ' + j.runsToday));
      /* loopcont51: state the basis — UTC calendar day, every
         surface (web/Telegram/ask/ext), not the reader's local
         day. Slot counts below share the same UTC day. */
      if (j.runsDay && j.runsDay.day) head.appendChild(el('div', 'p1-meta',
        tpl(t('runsDayNote51', 'Counted by UTC day ({day}), all surfaces included; resets at UTC midnight.'), { day: j.runsDay.day })));
      bodyEl.appendChild(head);
      /* Model-slots batch1: per-slot dispatch counts today (call
         counts only; tokens bill on the user's key at the provider).
         Quick usage above counts this conversation's chat only, so
         the two never double-count. */
      if (j.slotUsageToday && j.slotUsageToday.length) {
        bodyEl.appendChild(secTitle(t('msUsageToday', 'Slot calls today')));
        j.slotUsageToday.forEach(function (u) {
          var card = el('div', 'p1-card');
          var nameKey = { chat: 'msChat', fast: 'msFast', memory: 'msMemory', translate: 'msTranslate', ocr: 'msOcr' }[u.slot]; /* loopcont29 */
          var tok29 = (Number(u.inputTokens) || 0) + (Number(u.outputTokens) || 0); /* loopcont29 */
          card.appendChild(srcTitle('own', (nameKey ? t(nameKey, u.slot) : u.slot) + ': ' + u.dispatches + (tok29 ? ' · ' + tok29 + ' tok' : '')));
          if (u.source) card.appendChild(el('div', 'p1-meta', u.source));
          bodyEl.appendChild(card);
        });
        bodyEl.appendChild(el('p', 'p1-empty', t('msUsageNote', '')));
      }
      /* refbatch2: BYOK-only — the hosted points ledger section only
         appears when there is real history to show. */
      if (j.points && j.points.length) {
        bodyEl.appendChild(secTitle(t('p1QuotaPoints', 'Points ledger')));
        ledgerCards(j.points, 'points', j.owner).forEach(function (c) { bodyEl.appendChild(c); });
      }
    });
  }

  /* ---------- hub home: one entry, two groups, no duplicate rows ----------
   * Liam 2026-12-16: the six phase1a rows and five phase45 rows each
   * duplicated the tabs already inside their drawers. The sidebar now
   * carries ONE hub row; every destination keeps its deep link
   * (BwPhase1.open(tab) / BwPhase45.open(tab)) and its in-drawer tabs. */
  var hubBadgeEl = null, lastBadgeN = 0;
  function hubRow(icon, labelKey, fallback, onClick, withBadge) {
    var b = el('button', 'p1-hub-row');
    b.type = 'button';
    var ic = el('span', 'p1-hub-ic'); ic.setAttribute('aria-hidden', 'true'); ic.innerHTML = icon;
    b.append(ic, el('span', 'p1-hub-tx', t(labelKey, fallback)));
    if (withBadge) {
      hubBadgeEl = el('span', 'p1-badge', '');
      hubBadgeEl.hidden = !(lastBadgeN > 0);
      hubBadgeEl.setAttribute('aria-hidden', 'true'); /* loopnight95: row label carries it */
      if (lastBadgeN > 0) hubBadgeEl.textContent = badgeText95(lastBadgeN);
      /* loopcont13: a re-rendered hub row showed the count but its
         aria-label was only set by the NEXT badge refresh. */
      b.setAttribute('aria-label', t(labelKey, fallback) + (lastBadgeN > 0
        ? ' · ' + tpl(t('p1WaitingApprovals', '{n} waiting for approval'), { n: lastBadgeN }) : ''));
      b.appendChild(hubBadgeEl);
    }
    var chev = el('span', 'p1-hub-chev', '\u203a'); chev.setAttribute('aria-hidden', 'true');
    b.appendChild(chev);
    b.addEventListener('click', onClick);
    return b;
  }
  function renderHub() {
    bodyEl.replaceChildren();
    var run = el('div', 'p1-hub-group');
    [['activity', 'p1Activity'], ['approvals', 'p1Approvals'], ['memory', 'p1Memory'],
     ['tasks', 'fmTasks'], ['data', 'fmData'], ['quota', 'p1Quota']].forEach(function (pair) {
      run.appendChild(hubRow(ICONS[pair[0]], pair[1], pair[0], function () {
        curTab = pair[0]; render();
      }, pair[0] === 'approvals'));
    });
    var auto = el('div', 'p1-hub-group');
    [['tasks', 'p45Tasks', 'sched'], ['projects', 'p45Projects', 'proj'], ['kb', 'p45Kb', 'kb'],
     ['flow', 'p45Flow', 'flow'], ['channels', 'p45Channels', 'chan']].forEach(function (pair) {
      auto.appendChild(hubRow(ICONS[pair[2]], pair[1], pair[0], function () {
        if (window.BwPhase45) { closeDrawer(); BwPhase45.open(pair[0]); }
        else toast(t('p1LoadFail', 'Could not load. Please retry.'), { err: true });
      }, false));
    });
    bodyEl.append(secTitle(t('hubRun', 'Running')), run,
      secTitle(t('hubAuto', 'Automation & library')), auto);
    return Promise.resolve();
  }

  /* ---------- entry rows + badge + composer estimate ---------- */
  var badgeEl = null;
  /* loopnight95: approval badge had no cap (a three-digit count
     stretched the pill across the row), no accessible meaning,
     and refreshed only when the panel rendered — an approval
     arriving mid-chat never showed. Cap + label like the other
     badges, refresh on wake (coalesced; failure keeps last). */
  function badgeText95(n) { return n > 99 ? '99+' : String(n); }
  function updateBadge(n) {
    lastBadgeN = n;
    [badgeEl, hubBadgeEl].forEach(function (b) {
      if (!b) return;
      b.textContent = n > 0 ? badgeText95(n) : '';
      b.hidden = !(n > 0);
      b.setAttribute('aria-hidden', 'true');
      var row95 = b.parentNode;
      if (row95 && row95.tagName === 'BUTTON') {
        var base95 = row95.dataset.hubEntry ? t('hubTitle', 'Workbench') : t('p1Approvals', 'Approvals');
        row95.setAttribute('aria-label', base95 + (n > 0
          ? ' · ' + tpl(t('p1WaitingApprovals', '{n} waiting for approval'), { n: n }) : ''));
      }
    });
  }
  var badgeBusy95 = false, badgeAgain95 = false;
  function refreshBadge95() {
    if (badgeBusy95) { badgeAgain95 = true; return; }
    badgeBusy95 = true;
    api('/agent/hosted/pending-approvals')
      .then(function (j) { /* loop348: corrupt counts keep last badge */
        var pend348 = bwPending348(j);
        if (pend348) updateBadge(pend348.total);
      })
      .catch(function () { /* keep last count; failure is not zero */ })
      .then(function () {
        badgeBusy95 = false;
        if (badgeAgain95) { badgeAgain95 = false; refreshBadge95(); }
      });
  }
  /* loop131: an approval arriving while the page stayed open
     (scheduled task, another device) never lit the badge until a
     wake event; tick 60s visible-only like the MiniApp badge. */
  setInterval(function () { if (!document.hidden) refreshBadge95(); }, 60000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshBadge95(); });
  window.addEventListener('online', refreshBadge95);
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) refreshBadge95(); });
  function mountEntries() {
    /* Main goto nav only: '.ag-goto' first match is the hidden
     * plugin slot (#pluginSideSlot), which hid the old 11 rows
     * whenever the bot had no plugin entries; spaces.js adds its
     * own .sp-side-row nav too. One hub row, always reachable. */
    var nav = document.querySelector('.ag-side-foot .ag-goto:not(#pluginSideSlot):not(.sp-side-row)');
    if (!nav || nav.querySelector('[data-hub-entry]')) return;
    var a = el('button', 'ag-goto-row ag-goto-btn');
    a.type = 'button';
    a.dataset.hubEntry = 'hub';
    var ic = el('span', 'ag-goto-ic');
    ic.setAttribute('aria-hidden', 'true');
    ic.innerHTML = ICONS.hub;
    a.append(ic, el('span', 'ag-goto-tx', t('hubTitle', 'Workbench')));
    badgeEl = el('span', 'p1-badge', '');
    badgeEl.hidden = true;
    badgeEl.setAttribute('aria-hidden', 'true'); /* loopnight95 */
    a.appendChild(badgeEl);
    a.addEventListener('click', function () { openDrawer('hub'); });
    nav.appendChild(a);
    refreshBadge95(); /* loopnight95 */
  }
  function mountEstimate() {
    var composer = document.querySelector('.composer');
    if (!composer || document.querySelector('.p1-est')) return;
    api('/agent/hosted/quota').then(function (j) {
      var snap0 = {};
      try { snap0 = window.BwChatCtl ? BwChatCtl.snapshot() : {}; } catch (e) { snap0 = {}; }
      var own0 = snap0.routeKind ? snap0.routeKind !== 'platform' : !!snap0.ownKey;
      return; // hosted-stop1: no credit estimate exists
      if (!j.estimate || j.owner || own0 || document.querySelector('.p1-est')) return;
      var p = el('p', 'p1-est',
        tpl(t('p1Estimate', 'Pre-send estimate: ~{low}–{high} credits'),
          { low: j.estimate.lowCredits, high: j.estimate.highCredits }));
      p.title = t('p1EstimateNote', '');
      composer.parentNode.insertBefore(p, composer);
    }).catch(function () { /* no estimate offline */ });
  }
  function boot() { mountEntries(); mountEstimate(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.BwPhase1 = { open: openDrawer, close: closeDrawer };
})();
