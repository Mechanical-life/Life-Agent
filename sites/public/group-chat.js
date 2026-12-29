// Community group-chat room frontend (T-35 phase 2): WS real-time + HTTP backfill on disconnect + polling degradation when WS is unavailable.
// Bodies are always built with textContent; message content is never concatenated into innerHTML. Only necessary DOM updates are made.
(function () {
  var G = window.__BW_GROUP;
  if (!G || !G.member) return;
  var box = document.querySelector('[data-msgs]');
  var form = document.querySelector('[data-send]');
  var errBox = document.querySelector('[data-senderr]');
  var onlineBox = document.querySelector('[data-online]');
  var olderBtn = document.querySelector('[data-older]');
  if (!box) return;
  var D = G.dict || {};
  var BASE = window.BW_BASE || ''; // /deta preview prefix (2026-11-23); '' in production
  var lastId = G.lastId || 0;
  var firstId = G.firstId || 0;
  var ws = null;
  var wsOpen = false;
  var closedByUs = false;
  var pollTimer = null;
  var pingTimer = null;
  var pullBusy = false, olderBusy = false, wsRetryMs = 3000;
  var lastFrameAt = 0; // loopnight22: half-open socket detection (any inbound frame proves life)
  var pendingSends = {}; // nonce -> { text, timer } unsettled WS sends
  /* loopnight9 weak-net: every fetch here had no deadline, a
     failed HTTP send still cleared the draft, double-submit
     double-posted, and WS reconnect hammered every fixed 3s. */
  function tSignal(ms) {
    if (typeof AbortController === 'undefined') return undefined;
    var c = new AbortController();
    setTimeout(function () { try { c.abort(); } catch (e) {} }, ms);
    return c.signal;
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
  function fmtTime(ts) {
    var d = bwTs102(ts);
    /* loopnight9: was UTC — a China user read every group
       message 8 hours off. Local wall time, like every chat app. */
    if (isNaN(d.getTime())) return ''; /* loopnight11: was "NaN:NaN" */
    /* loopnight67: manual HH:MM forced 24h on every locale.
       loopcont15: another day's message carried a bare clock time. */
    var lang15 = document.documentElement.lang || undefined;
    if (d.toDateString() === new Date().toDateString()) return d.toLocaleTimeString(lang15, { hour: '2-digit', minute: '2-digit' });
    var o15 = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
    if (d.getFullYear() !== new Date().getFullYear()) o15.year = 'numeric';
    return d.toLocaleString(lang15, o15);
  }
  function renderRxns(m) {
    var holder = document.createElement('div');
    holder.className = 'rxns'; holder.setAttribute('data-rxns', '');
    /* loopnight114: muted members get read-only pills like the SSR
       face (canReact), not buttons that 403; pills carry a label. */
    var canReact = G.canReact !== false;
    (m.reactions || []).forEach(function (r) {
      var b = document.createElement(canReact ? 'button' : 'span');
      if (canReact) b.type = 'button';
      b.className = 'rxn' + (r.mine ? ' mine' : '');
      if (canReact) {
        b.setAttribute('data-rxn', r.emoji);
        b.setAttribute('aria-pressed', r.mine ? 'true' : 'false');
        b.setAttribute('aria-label', (D.reactT || 'React') + ' ' + r.emoji + ' ' + r.count);
        /* loopnight114: a re-render for another emoji must not
           re-enable a pill still in flight */
        if (m.id != null && typeof reactBusy !== 'undefined' && reactBusy[m.id + '|' + r.emoji]) {
          b.disabled = true; b.setAttribute('aria-busy', 'true');
        }
      }
      b.appendChild(document.createTextNode(r.emoji + ' '));
      var n = document.createElement('span'); n.setAttribute('data-rxn-n', ''); n.textContent = r.count;
      b.appendChild(n);
      holder.appendChild(b);
    });
    if (canReact) {
      var add = document.createElement('button');
      add.type = 'button'; add.className = 'rxn add'; add.setAttribute('data-rxn-add', ''); add.textContent = '＋';
      add.setAttribute('aria-label', D.reactT || 'React');
      add.setAttribute('aria-expanded', 'false');
      holder.appendChild(add);
    }
    return holder;
  }
  /* loopnight114: apply an authoritative summary (own response or a
     room broadcast) without stealing focus or resurrecting a stale
     count: seq gates ordering, mine is preserved per viewer (the
     actor's other tabs take the broadcast want), and focus inside
     the old holder lands on the same emoji in the new one. */
  var rxnSeqSeen114 = {};
  function applyRxns114(mid, reactions, seq, actorId, emoji, on) {
    if (seq != null) {
      if (rxnSeqSeen114[mid] != null && seq < rxnSeqSeen114[mid]) return false;
      rxnSeqSeen114[mid] = seq;
    }
    var row = box.querySelector('[data-mid="' + mid + '"]');
    var holder = row && row.querySelector('[data-rxns]');
    if (!holder) return false;
    var mineBy = {};
    holder.querySelectorAll('[data-rxn]').forEach(function (p) {
      mineBy[p.getAttribute('data-rxn')] = p.getAttribute('aria-pressed') === 'true';
    });
    var merged = (reactions || []).map(function (r) {
      var mine = r.mine != null ? !!r.mine : !!mineBy[r.emoji];
      if (actorId != null && actorId === G.me && r.emoji === emoji) mine = !!on;
      return { emoji: r.emoji, count: r.count, mine: mine };
    });
    var hadFocus = holder.contains(document.activeElement);
    var focusEmoji = hadFocus && document.activeElement.getAttribute
      ? (document.activeElement.getAttribute('data-rxn') || document.activeElement.getAttribute('data-rxn-pick')) : null;
    var fresh = renderRxns({ id: mid, reactions: merged });
    holder.replaceWith(fresh);
    if (hadFocus) {
      var target = focusEmoji
        ? fresh.querySelector('[data-rxn="' + focusEmoji + '"]') || fresh.querySelector('[data-rxn-add]')
        : fresh.querySelector('[data-rxn-add]');
      if (target) target.focus({ preventScroll: true });
    }
    return true;
  }
  /* loop173: bare URLs in people-to-people bubbles were dead text
     (main chat / community posts / share pages linkify since
     loop171) - a link pasted into a group room or DM could not be
     tapped. Same boundary rules as inlineMd: CJK/fullwidth/Arabic
     punctuation ends the URL, trailing closers trim while
     unmatched, host must contain a dot, www./bare domains stay
     unlinked (loop171 ruling). Built with text nodes + a real <a>,
     never innerHTML, so message text cannot inject markup. */
  function bwLinkifyInto(parent, text) {
    text = String(text == null ? '' : text);
    var re = /https?:\/\/[^\s<>*`"，。、；：！？【】《》「」『』（）〈〉〔〕｛｝［］…·～—｜«»‘’“”‹›،؛؟]+/gi;
    var last = 0, m;
    while ((m = re.exec(text))) {
      var url = m[0];
      /* loop138: split() recount per trimmed closer was quadratic
         (20k closers in a legal 20k-char message froze the pane
         ~3.8-5s on every render); count once, walk an end pointer,
         same trim decisions (loop137 server trimBareUrl twin). */
      var counts = { '(': 0, ')': 0, '[': 0, ']': 0, '{': 0, '}': 0 };
      for (var ci = 0; ci < url.length; ci++) if (url[ci] in counts) counts[url[ci]]++;
      var openOf = { ')': '(', ']': '[', '}': '{' };
      var end = url.length;
      for (;;) {
        if (end <= 0) break;
        var ch = url[end - 1];
        if (/[.,;:!?，。；：！？、）】》」』'"’”»…]/.test(ch)) { end--; continue; }
        if (ch in openOf && counts[ch] > counts[openOf[ch]]) { counts[ch]--; end--; continue; }
        break;
      }
      url = url.slice(0, end);
      if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(url)) continue;
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var a = document.createElement('a');
      a.className = 'bw-plain-link'; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.textContent = url;
      parent.appendChild(a);
      last = m.index + url.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
    return parent;
  }

  /* loop113: plain message links used bare target=_blank, bypassing
     the built-in-browser-first rule (main chat routes inchat/.apk/
     t.me; help/terms go through BwSurface). In Life that left the
     app (or died in the WebView); on web a blocked popup was a dead
     tap. Same exceptions as bwLinkKind; modifier/middle/long-press
     stay native (real href kept). */
  document.addEventListener('click', function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
    var a = ev.target && ev.target.closest ? ev.target.closest('a.bw-plain-link') : null;
    if (!a) return;
    var url = a.getAttribute('href') || '';
    if (!/^https?:\/\//i.test(url)) return;
    if (/\.apk($|[?#])/i.test(url)) { ev.preventDefault(); try { window.location.assign(url); } catch (e) { window.open(url, '_blank', 'noopener'); } return; }
    if (/^https?:\/\/(t\.me|telegram\.me)\//i.test(url)) { ev.preventDefault(); try { window.open(url, '_blank', 'noopener'); } catch (e) { window.location.assign(url); } return; }
    if (window.BwSurface && BwSurface.openWeb) { ev.preventDefault(); BwSurface.openWeb(url); }
  });
  function renderMsg(m) {
    if (m.deleted) {
      var sys = document.createElement('div');
      sys.className = 'gm-sys'; sys.setAttribute('data-mid', m.id);
      sys.textContent = D.msgDeleted || 'Message deleted';
      return sys;
    }
    var mine = m.userId === G.me;
    var wrap = document.createElement('div');
    wrap.className = 'gm-row' + (mine ? ' mine' : '');
    wrap.setAttribute('data-mid', m.id);
    var bub = document.createElement('div');
    bub.className = 'gm-bub';
    if (!mine) {
      var who = document.createElement('div');
      who.className = 'gm-who';
      if (m.handle) {
        var a = document.createElement('a');
        a.href = BASE + '/u/' + m.handle; /* loopcont34 */ a.style.cssText = 'color:inherit;text-decoration:none';
        a.textContent = '@' + m.handle;
        who.appendChild(a);
      } else who.textContent = D.deletedUser || 'Deleted user';
      bub.appendChild(who);
    }
    var body = document.createElement('div');
    body.className = 'gm-body'; /* loopnight55: plaintext direction (app.css), who/time lines keep UI direction */
    body.style.whiteSpace = 'pre-wrap';
    bwLinkifyInto(body, m.body); /* loop173 */
    bub.appendChild(body);
    var tm = document.createElement('div');
    tm.className = 'gm-tm';
    tm.textContent = fmtTime(m.createdAt);
    if (!mine) {
      tm.appendChild(document.createTextNode(' · '));
      var r = document.createElement('a');
      r.href = G.reportBase + m.id + '&back=' + encodeURIComponent('/groups/' + G.id);
      r.style.color = 'inherit';
      r.textContent = D.report || 'Report';
      tm.appendChild(r);
    }
    bub.appendChild(tm);
    bub.appendChild(renderRxns(m));
    wrap.appendChild(bub);
    return wrap;
  }
  /* loopnight47: this room is page-scroll, and appends never
     followed — a new message (or your own, once the form was
     pushed down) landed below the fold unseen, while bw-group /
     agent-chat follow only when already near the bottom. Same
     rule here: follow when near the page bottom or the message
     is mine; reading history is never yanked. */
  function nearPageBottom() {
    var de = document.documentElement;
    return de.scrollHeight - window.scrollY - window.innerHeight < 240;
  }
  /* loopnight105: reading history, live messages appended below
     the fold in silence (main chat / BW group have the pill).
     Fixed jump-to-latest pill with below-fold count; hidden near
     the page bottom so it never covers the send form. */
  var jumpBtn105 = document.createElement('button');
  jumpBtn105.type = 'button';
  jumpBtn105.className = 'bw-jumpnew bw-jumpnew-fixed';
  jumpBtn105.hidden = true;
  jumpBtn105.setAttribute('aria-label', D.jumpLatest || 'Jump to latest');
  jumpBtn105.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
  var jumpN105 = document.createElement('span');
  jumpN105.className = 'bw-jumpnew-n'; jumpN105.hidden = true;
  jumpBtn105.appendChild(jumpN105);
  document.body.appendChild(jumpBtn105);
  var jumpRaf105 = 0;
  function syncJump105() {
    var de = document.documentElement;
    var dist = de.scrollHeight - window.scrollY - window.innerHeight;
    var show = dist > 240;
    jumpBtn105.hidden = !show;
    if (!show) return;
    var rows = box.querySelectorAll('[data-mid]'), n = 0;
    for (var i = rows.length - 1; i >= 0; i--) {
      if (rows[i].getBoundingClientRect().top >= window.innerHeight - 4) n++;
      else break;
    }
    jumpN105.hidden = !n;
    jumpN105.textContent = n > 99 ? '99+' : String(n);
    jumpBtn105.setAttribute('aria-label', (D.jumpLatest || 'Jump to latest') + (n ? ' · ' + String(D.newBelow || '{n} new messages').replace('{n}', n) : ''));
  }
  jumpBtn105.addEventListener('click', function () {
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    try { window.scrollTo({ top: document.documentElement.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); }
    catch (e) { window.scrollTo(0, document.documentElement.scrollHeight); }
  });
  window.addEventListener('scroll', function () {
    if (jumpRaf105) return;
    jumpRaf105 = requestAnimationFrame(function () { jumpRaf105 = 0; syncJump105(); });
  }, { passive: true });
  window.addEventListener('resize', syncJump105);
  function appendMsg(m) {
    if (m.id <= lastId && box.querySelector('[data-mid="' + m.id + '"]')) return;
    var follow = nearPageBottom() || m.userId === G.me;
    var empty = box.querySelector('p.mut.small');
    if (empty && box.children.length === 1) box.innerHTML = '';
    /* loopnight48: a WS frame (id 105) could land while a backfill
       pull (101-104) was in flight; the older rows then appended
       BELOW it, out of order forever. Insert by id. */
    var node = renderMsg(m), placed = false;
    if (m.id <= lastId) {
      var rows = box.querySelectorAll('[data-mid]');
      for (var i = 0; i < rows.length; i++) {
        if (Number(rows[i].getAttribute('data-mid')) > m.id) { box.insertBefore(node, rows[i]); placed = true; break; }
      }
    }
    if (!placed) box.appendChild(node);
    if (m.id > lastId) lastId = m.id;
    if (!firstId) firstId = m.id;
    if (follow) window.scrollTo(0, document.documentElement.scrollHeight);
    syncJump105(); /* loopnight105 */
  }
  function prependMsg(m) {
    /* loopnight92: a bfcache-cleared latch could let the frozen
       fetch and a fresh tap both prepend the same page. */
    if (box.querySelector('[data-mid="' + m.id + '"]')) return;
    var node = renderMsg(m);
    box.insertBefore(node, box.firstChild);
    if (m.id < firstId || !firstId) firstId = m.id;
  }
  function showError(code) {
    if (!errBox) return;
    errBox.textContent = D[code] || code || '';
    errBox.setAttribute('data-err-code161', code || ''); /* loop161 */
    errBox.hidden = !errBox.textContent;
  }
  /* loop161: a parked send's refusal line carries the retry itself,
     not just the queue chip above it. Stale guard: only a still-
     failed item re-queues; already retried/sent/deleted is a no-op. */
  function retryParked161(nonce) {
    var q = outboxItem107(nonce);
    if (!q || q.state !== 'failed') return;
    q.state = 'queued'; q.attempts = 0; q.code = ''; q.retryAt = 0;
    persistOutbox107(); renderOutbox107(); drainOutbox107();
  }
  /* loop154: full/save-failed prompts carry the working action. */
  function showErrAct154(code, onAction) {
    showError(code);
    if (!errBox || errBox.hidden) return;
    var b = document.createElement('button'); b.type = 'button'; b.className = 'btn sm';
    b.textContent = D.retryB || 'Retry';
    b.style.marginInlineStart = '10px'; b.style.minHeight = '48px';
    b.addEventListener('click', onAction);
    errBox.appendChild(b);
  }
  function focusQueue154() {
    queueBar107.scrollIntoView({ block: 'nearest' });
    var b = queueBar107.querySelector('.q-retry, .q-del');
    if (b) b.focus({ preventScroll: true });
  }
  function setOnline(online) {
    if (!onlineBox) return;
    onlineBox.textContent = online && online.length ? ' · ' + online.length + ' ' + (D.online || 'online') : '';
  }

  /* loopcont34: one auto-retry on empty/truncated/5xx GET body
     (channel jitter) before the poll/retry face takes over. */
  function fetchJson34(url, _try34) {
    return fetch(url, { headers: { Accept: 'application/json' }, signal: tSignal(30000) })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) {
        if ((_try34 || 0) < 1 && (r.status === 502 || r.status === 503 || r.status === 504 || (r.ok && j == null)))
          return new Promise(function (r34) { setTimeout(r34, 600); }).then(function () { return fetchJson34(url, 1).catch(function (e34) { e34._r34 = 1; throw e34; }); });
        if (j == null) throw new Error('empty_response');
        return j; }); })
      .catch(function (e) {
        if ((_try34 || 0) < 1 && !(e && e._r34) && !(e && e.name === 'AbortError') && !(e && e.message === 'empty_response'))
          return new Promise(function (r34) { setTimeout(r34, 600); }).then(function () { return fetchJson34(url, 1); });
        throw e; });
  }
  function pull(since, done) {
    if (pullBusy) { if (done) done(false); return; }
    pullBusy = true;
    fetchJson34(BASE + '/groups/' + G.id + '/messages.json?since=' + since + '&limit=100')
      .then(function (j) {
        setOnline(null); /* loopnight117: bfcache revived the pre-freeze count as if current */
    pullBusy = false;
    reactBusy = {}; closePickers114(null); /* loopnight114: a frozen reaction fetch latched its emoji forever after bfcache restore */
        if (j && j.ok) (j.messages || []).forEach(appendMsg);
        if (j && j.ok && j.online) setOnline(j.online); /* loopnight117: polling refreshes presence too */
        /* loopnight48: a full page (100) means more may be waiting;
           on WS reconnect polling stops, so a >100 gap was never
           backfilled and the next live frame jumped lastId past it. */
        /* loopnight92: only recurse while the cursor advances —
           a page that adds nothing new must not loop forever. */
        if (j && j.ok && (j.messages || []).length >= 100 && lastId > since) { pull(lastId, done); return; }
        if (done) done(j && j.ok);
      })
      .catch(function () { pullBusy = false; if (done) done(false); });
  }

  var reconnectTimer = null; /* loopnight52 */
  var memberGone115 = false; /* loopnight115: evict + notifyUser can both deliver kicked/gone */
  function connect() {
    /* loopnight117: backfill+presence waited for ws.onopen — a socket
       stuck CONNECTING (weak net, proxy swallow) left the room stale
       with no online count and no poll (polling starts on close).
       Pull once up front; appendMsg dedupes, pullBusy serialises. */
    pull(lastId);
    var proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    try { ws = new WebSocket(proto + location.host + BASE + '/ws'); } catch (e) { startPolling(); return; }
    ws.onopen = function () {
      wsOpen = true;
      wsRetryMs = 3000;
      lastFrameAt = Date.now();
      stopPolling();
      ws.send(JSON.stringify({ type: 'join', groupId: G.id }));
      pull(lastId); // backfill the gap on reconnect
      pingTimer = setInterval(function () {
        if (!wsOpen) return;
        /* loopnight22: pings went out but pongs were never read — a
           half-open socket (radio drop, NAT expiry) looked open for
           minutes and swallowed sends. No inbound frame for 70s
           (server pongs every app ping + protocol-pings at 30s)
           means dead: close, which starts polling + reconnect and
           flushes pending sends over HTTP with their nonces. */
        if (Date.now() - lastFrameAt > 70000) { try { ws.close(); } catch (e) { /* noop */ } return; }
        try { ws.send(JSON.stringify({ type: 'ping' })); } catch (e) { /* noop */ }
      }, 25000);
    };
    ws.onmessage = function (ev) {
      var f;
      try { f = JSON.parse(ev.data); } catch (e) { return; }
      if (!f || typeof f !== 'object') return; /* loopnight13: null frame */
      lastFrameAt = Date.now();
      /* loopnight115: frames carried groupId but the room never
         checked it — a member event for another group (notifyUser
         reaches every tab) muted/kicked this room's UI too. */
      if (f.groupId != null && f.groupId !== G.id && f.type !== 'error') return;
      if (f.type === 'msg' && f.message) { settlePending(f.nonce, true); appendMsg(f.message); }
      else if (f.type === 'reaction' && f.messageId) applyRxns114(f.messageId, f.reactions, f.seq, f.actorId, f.emoji, f.on); /* loopnight114: live reactions */
      else if (f.type === 'presence') setOnline(f.online);
      else if (f.type === 'joined') setOnline(f.online);
      else if (f.type === 'error') { if (settlePending(f.nonce, false, f.code) === 'parked') showErrAct154(f.code, function () { retryParked161(f.nonce); }); } /* loopnight107, loop161 retry in the line */
      else if (f.type === 'member' && f.userId === G.me) {
        /* loopnight115: mute/unmute/role/gone now actually arrive.
           Muted: composer + pills stop promising writes, draft
           text stays put. Unmuted: restore in place, or reload
           when SSR had replaced the composer with the muted
           alert. Role (transfer/succession): reload so owner
           pill + manage surface match. Gone/kicked: leave. */
        if (f.event === 'muted') {
          G.canReact = false;
          showError('muted');
          if (form) form.querySelectorAll('textarea,button').forEach(function (el) { el.disabled = true; });
          box.querySelectorAll('[data-rxn],[data-rxn-add]').forEach(function (el) { el.disabled = true; });
        } else if (f.event === 'unmuted') {
          if (!form) { location.reload(); return; }
          G.canReact = true;
          showError('');
          form.querySelectorAll('textarea,button').forEach(function (el) { el.disabled = false; });
          box.querySelectorAll('[data-rxn],[data-rxn-add]').forEach(function (el) { el.disabled = false; });
        } else if (f.event === 'role') {
          location.reload();
        } else if (f.event === 'kicked' || f.event === 'gone' || f.event === 'left') {
          /* loopnight117: 'left' = this account left from another tab;
             this tab exits the room the same way, with the honest
             not-a-member reason instead of a frozen live room. */
          if (memberGone115) return;
          memberGone115 = true;
          closedByUs = true;
          showError(f.event === 'gone' ? 'gone' : 'not_member');
          setTimeout(function () { location.href = BASE + '/groups'; }, 1200); /* loopcont34 */
        }
      }
    };
    ws.onclose = function () {
      wsOpen = false;
      setOnline(null); /* loopnight117: the count froze at the dead socket's last word; unknown until joined/poll says otherwise */
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
      flushPendingHttp(); // loopnight22: unsettled sends fall back at once, nonce dedupe makes it safe
      if (!closedByUs) {
        pull(lastId); /* loopnight117: refresh presence/messages over HTTP at once, not at the first 5s poll tick */
        startPolling();
        reconnectTimer = setTimeout(function () { reconnectTimer = null; connect(); }, wsRetryMs);
        wsRetryMs = Math.min(60000, wsRetryMs * 2); // backoff, reset on open
      }
    };
    ws.onerror = function () { try { ws.close(); } catch (e) { /* noop */ } };
  }
  function startPolling() {
    if (pollTimer) return;
    pollTimer = setInterval(function () { if (!document.hidden) pull(lastId); }, 5000);
  }
  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  /* loopnight22 pending-send machinery: one nonce per send, settled
     by the server's ack/error frame; timeout or socket close falls
     back to HTTP with the SAME nonce (server dedupes), and only a
     confirmed failure on both transports restores the draft. */
  function newNonce() {
    var a = new Uint8Array(12);
    if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(a);
    else for (var i = 0; i < a.length; i++) a[i] = Math.floor(Math.random() * 256);
    return Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join('');
  }
  /* loopnight102: room draft survives reload/navigation like the
     main composer (per room + account); cleared only when a send
     settles ok, restored text re-saves itself. */
  var draft102 = null;
  function bindDraft102() {
    if (draft102 || !form || !window.BwDraft) return;
    var ta102 = form.querySelector('textarea');
    if (ta102) draft102 = BwDraft.bind(ta102, 'group-room:' + G.id + '@u' + G.me);
  }
  /* page scripts run before app.js (document order, all defer) */
  if (window.BwDraft) bindDraft102();
  else document.addEventListener('DOMContentLoaded', bindDraft102);
  /* loopnight107: pending sends lived only in memory — reload/close
     during a weak-net flight lost every queued message except the
     single draft slot (a second send overwrote the first), and a
     confirmed transient failure (offline / 5xx / rate limit) just
     restored the draft for a manual resend. Mirror the main-chat
     queue: a persisted outbox per room+account, strict FIFO, the
     same nonce across WS/HTTP/retries (server dedupes, 24h),
     transient failures auto-retry with backoff, offline items wait
     for the online event, and only a server refusal or exhausted
     retries park as failed with one retry + delete. */
  var OUTBOX_KEY107 = 'bw-group-outbox:' + G.id + '@u' + G.me;
  var outbox107 = [];
  try {
    var raw107 = JSON.parse(localStorage.getItem(OUTBOX_KEY107) || '[]');
    if (Array.isArray(raw107)) outbox107 = raw107.filter(function (x) { return x && x.nonce && typeof x.text === 'string' && x.text; })
      .map(function (x) { return { nonce: String(x.nonce), text: x.text, at: x.at || Date.now(), attempts: x.attempts || 0, state: x.state === 'failed' ? 'failed' : 'queued', code: x.code || '', retryAt: 0 }; });
  } catch (e) { outbox107 = []; }
  function persistOutbox107() {
    try { localStorage.setItem(OUTBOX_KEY107, JSON.stringify(outbox107)); return true; } catch (e) { return false; }
  }
  var queueBar107 = document.createElement('div');
  queueBar107.className = 'queue-bar bw-outbox';
  queueBar107.hidden = true;
  queueBar107.setAttribute('aria-live', 'polite');
  if (form) form.insertBefore(queueBar107, errBox && errBox.parentNode === form ? errBox : null); /* loopnight107: errBox outside the form (markup variant) threw insertBefore and killed the room script */
  var inflight107 = '', outboxTimer107 = 0;
  function outboxLabel107(q, blocked154) {
    if (q.nonce === inflight107) return D.qStateSending || 'Sending'; /* loop154 */
    if (q.state === 'failed') return (D.qStateFailed || 'Not sent — retry available') + (q.code && D[q.code] ? ' · ' + D[q.code] : '');
    if (blocked154 && q.state === 'queued') return D.qStatePaused || 'Paused'; /* loop154 */
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return D.qOfflineQueued || 'Saved on this device — sends when back online';
    if (q.retryAt && q.retryAt > Date.now()) return String(D.sfBusyQueued || 'Queued — retrying automatically in {s}s').replace('{s}', Math.max(1, Math.ceil((q.retryAt - Date.now()) / 1000)));
    return D.queuedLbl || 'Queued';
  }
  function renderOutbox107() {
    queueBar107.innerHTML = '';
    queueBar107.hidden = !outbox107.length;
    if (!outbox107.length) return;
    var lbl = document.createElement('span'); lbl.className = 'q-lbl';
    lbl.textContent = (D.queuedLbl || 'Queued') + ' · ' + outbox107.length;
    queueBar107.appendChild(lbl);
    var blocked154 = !!(outbox107[0] && outbox107[0].state === 'failed');
    outbox107.forEach(function (q) {
      var chip = document.createElement('span'); chip.className = 'q-chip q-' + q.state;
      var st = document.createElement('span'); st.className = 'q-state'; st.textContent = outboxLabel107(q, blocked154 && q !== outbox107[0]);
      chip.appendChild(st);
      var label = q.text.length > 28 ? q.text.slice(0, 28) : q.text;
      var qt = document.createElement('span'); qt.className = 'q-t'; qt.textContent = label; qt.title = q.text;
      chip.appendChild(qt);
      if (q.state === 'failed') {
        var rb = document.createElement('button'); rb.type = 'button'; rb.className = 'q-retry';
        rb.textContent = D.retryB || 'Retry';
        rb.addEventListener('click', function () { q.state = 'queued'; q.attempts = 0; q.code = ''; q.retryAt = 0; persistOutbox107(); renderOutbox107(); drainOutbox107(); });
        chip.appendChild(rb);
      }
      if (q.nonce !== inflight107) {
        var x = document.createElement('button'); x.type = 'button'; x.className = 'q-del'; x.textContent = '✕';
        x.setAttribute('aria-label', (D.p1MemDelete || 'Delete') + '：' + label);
        x.addEventListener('click', function () {
          outbox107 = outbox107.filter(function (y) { return y.nonce !== q.nonce; });
          persistOutbox107(); renderOutbox107(); drainOutbox107();
        });
        chip.appendChild(x);
      }
      queueBar107.appendChild(chip);
    });
  }
  function scheduleOutbox107() {
    if (outboxTimer107) { clearTimeout(outboxTimer107); outboxTimer107 = 0; }
    var head = outbox107[0];
    if (!head || head.state === 'failed' || !head.retryAt) return;
    outboxTimer107 = setTimeout(function () { outboxTimer107 = 0; drainOutbox107(); }, Math.min(120000, Math.max(0, head.retryAt - Date.now())));
  }
  function outboxItem107(nonce) {
    for (var i = 0; i < outbox107.length; i++) if (outbox107[i].nonce === nonce) return outbox107[i];
    return null;
  }
  function settleOk107(nonce) {
    outbox107 = outbox107.filter(function (y) { return y.nonce !== nonce; });
    if (inflight107 === nonce) inflight107 = '';
    persistOutbox107(); renderOutbox107();
    drainOutbox107();
  }
  /* Returns 'retry' (transient, auto-retry armed), 'parked'
     (refused/exhausted, chip owns recovery) or '' (unknown nonce). */
  function settleFail107(nonce, code, transient) {
    var q = outboxItem107(nonce);
    if (inflight107 === nonce) inflight107 = '';
    if (!q) return '';
    q.attempts = (q.attempts || 0) + 1;
    if (transient && q.attempts < 5) {
      q.retryAt = Date.now() + (code === 'rate_limited' ? [15000, 30000, 60000, 60000] : [2000, 5000, 15000, 30000])[Math.min(3, q.attempts - 1)];
      persistOutbox107(); renderOutbox107(); scheduleOutbox107();
      return 'retry';
    }
    q.state = 'failed'; q.code = code || 'gone'; q.retryAt = 0;
    persistOutbox107(); renderOutbox107();
    return 'parked';
  }
  function settlePending(nonce, ok, code) {
    if (!nonce || !pendingSends[nonce]) {
      /* loopnight107: an ack for an item restored from storage
         (no live pending entry) still settles the outbox row. */
      if (ok && outboxItem107(nonce)) { settleOk107(nonce); return 'ok'; }
      return '';
    }
    var p = pendingSends[nonce];
    delete pendingSends[nonce];
    if (p.timer) clearTimeout(p.timer);
    if (ok) { settleOk107(nonce); return 'ok'; }
    var transient = code === 'rate_limited' || code === 'send_failed';
    return settleFail107(nonce, code, transient);
  }
  function httpSend(nonce, text, done) {
    var body = new URLSearchParams({ body: text, nonce: nonce });
    fetch(BASE + '/groups/' + G.id + '/send', { method: 'POST', body: body, signal: tSignal(60000), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'X-CSRF-Token': (document.querySelector('meta[name="bw-csrf"]') || {}).content || '' } })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { return { ok: r.ok && j && j.ok, code: (j && j.error) || (r.ok && j == null ? 'net' : undefined), message: j && j.message, status: r.status }; /* loopcont35: empty 200 retries under same nonce */ }); })
      .then(function (r) { done(r); })
      /* loopnight107: a network failure used to report code 'gone',
         indistinguishable from the server's group-gone refusal —
         one must auto-retry, the other must park. */
      .catch(function () { done({ ok: false, code: 'net', status: 0 }); });
  }
  function attemptHttp107(q) {
    inflight107 = q.nonce;
    pendingSends[q.nonce] = { text: q.text, timer: null, fallingBack: true };
    renderOutbox107();
    httpSend(q.nonce, q.text, function (r) {
      if (!pendingSends[q.nonce]) return; // WS ack landed meanwhile
      delete pendingSends[q.nonce];
      if (r.ok) {
        settleOk107(q.nonce);
        if (r.message) appendMsg(r.message);
        pull(lastId);
      } else {
        var transient = r.code === 'net' || r.code === 'rate_limited' || r.code === 'send_failed' || r.status === 408 || r.status === 429 || (r.status >= 500 && r.status <= 599);
        if (settleFail107(q.nonce, r.code || 'gone', transient) === 'parked') showErrAct154(r.code || 'gone', function () { retryParked161(q.nonce); }); /* loop161 */
      }
    });
  }
  function drainOutbox107() {
    var head = outbox107[0];
    if (!head || head.state === 'failed' || inflight107) { renderOutbox107(); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { renderOutbox107(); return; }
    if (head.retryAt && head.retryAt > Date.now()) { renderOutbox107(); scheduleOutbox107(); return; }
    if (wsOpen && ws) {
      inflight107 = head.nonce;
      pendingSends[head.nonce] = { text: head.text, timer: setTimeout(function () { fallbackPending(head.nonce); }, 8000) };
      renderOutbox107();
      try { ws.send(JSON.stringify({ type: 'send', groupId: G.id, body: head.text, nonce: head.nonce })); }
      catch (e) { fallbackPending(head.nonce); }
    } else {
      attemptHttp107(head);
    }
  }
  function fallbackPending(nonce) {
    var p = pendingSends[nonce];
    var q = outboxItem107(nonce);
    if (!q || (p && p.fallingBack)) return;
    if (p && p.timer) clearTimeout(p.timer);
    delete pendingSends[nonce];
    if (inflight107 === nonce) inflight107 = '';
    attemptHttp107(q);
  }
  function flushPendingHttp() {
    /* loopnight107: socket close / wake no longer force-fails the
       queue over HTTP one by one — the FIFO drain owns it, and an
       unsettled WS head falls back with the same nonce. */
    if (inflight107 && pendingSends[inflight107] && !pendingSends[inflight107].fallingBack) fallbackPending(inflight107);
    else drainOutbox107();
  }

  /* loopnight114 reaction consistency: the tap used to wait up to
     30s with no visual change, a second emoji on the same message
     was silently dropped (per-message latch), a transient failure
     never retried even though want is idempotent desired-state,
     success cleared unrelated send errors, and replaceWith dropped
     keyboard focus to <body>. Now: optimistic pill, per-emoji
     single-flight with busy state, transient auto-retry with
     backoff (800ms/2s, refusals answer at once with their real
     code), rollback on final failure, focus restored. */
  var reactBusy = {}; // mid|emoji -> true
  function closePickers114(except) {
    box.querySelectorAll('.rxn-picker').forEach(function (p) {
      if (p === except) return;
      var h = p.closest('[data-rxns]');
      var add = h && h.querySelector('[data-rxn-add]');
      if (add) add.setAttribute('aria-expanded', 'false');
      p.remove();
    });
  }
  function postReact(mid, emoji, holder) {
    var key = mid + '|' + emoji;
    if (reactBusy[key] || G.canReact === false) return;
    reactBusy[key] = true;
    var mine = false;
    holder.querySelectorAll('[data-rxn]').forEach(function (p) {
      if (p.getAttribute('data-rxn') === emoji && p.getAttribute('aria-pressed') === 'true') mine = true;
    });
    var want = !mine;
    /* optimistic summary from the current pills */
    var optimistic = [];
    holder.querySelectorAll('[data-rxn]').forEach(function (p) {
      var e = p.getAttribute('data-rxn');
      var n = Number((p.querySelector('[data-rxn-n]') || {}).textContent) || 0;
      var isMine = p.getAttribute('aria-pressed') === 'true';
      if (e === emoji) { n += want ? 1 : -1; isMine = want; }
      if (n > 0) optimistic.push({ emoji: e, count: n, mine: isMine });
    });
    if (want && !optimistic.some(function (r) { return r.emoji === emoji; }))
      optimistic.push({ emoji: emoji, count: 1, mine: true });
    var order114 = G.emojis || [];
    optimistic.sort(function (a, b) { return (order114.indexOf(a.emoji) + 1 || 99) - (order114.indexOf(b.emoji) + 1 || 99); /* loopcont12: mirror server loopnight114 — unknown emoji last, not first */ });
    applyRxns114(mid, optimistic, null, G.me, emoji, want);
    var row = box.querySelector('[data-mid="' + mid + '"]');
    var pill = row && row.querySelector('[data-rxn="' + emoji + '"]');
    if (pill) { pill.disabled = true; pill.setAttribute('aria-busy', 'true'); }
    var attempt = 0;
    function fail(code) {
      delete reactBusy[key];
      /* roll back only this emoji's optimistic flip */
      var cur = [];
      var holderNow = row && row.querySelector('[data-rxns]');
      if (holderNow) holderNow.querySelectorAll('[data-rxn]').forEach(function (p) {
        var e = p.getAttribute('data-rxn');
        var n = Number((p.querySelector('[data-rxn-n]') || {}).textContent) || 0;
        var isMine = p.getAttribute('aria-pressed') === 'true';
        if (e === emoji && isMine === want) { n += want ? -1 : 1; isMine = mine; }
        if (n > 0) cur.push({ emoji: e, count: n, mine: isMine });
      });
      if (!cur.some(function (r) { return r.emoji === emoji; }) && mine)
        cur.push({ emoji: emoji, count: 1, mine: true });
      cur.sort(function (a, b) { return (order114.indexOf(a.emoji) + 1 || 99) - (order114.indexOf(b.emoji) + 1 || 99); /* loopcont12: mirror server loopnight114 — unknown emoji last, not first */ });
      applyRxns114(mid, cur, null, G.me, emoji, mine);
      /* loop161: bare line -> retry replaying the captured want.
         postReact recomputes want from the pills, so a stale retry
         after a manual/broadcast success would flip it back — guard
         on current mine === want first. */
      if (D[code] && code !== 'reactFail') { showError(code); return; } /* loop161: server refusal (muted/gone) answers bare, retry would be dead */
      showErrAct154('reactFail', function () {
        var rowNow = box.querySelector('[data-mid="' + mid + '"]');
        var holderNow2 = rowNow && rowNow.querySelector('[data-rxns]');
        if (!holderNow2 || G.canReact === false) return;
        var pillNow = holderNow2.querySelector('[data-rxn="' + emoji + '"]');
        var mineNow = !!(pillNow && pillNow.getAttribute('aria-pressed') === 'true');
        if (mineNow === want) { showError(''); return; }
        postReact(mid, emoji, holderNow2);
      });
    }
    function send() {
      var body = new URLSearchParams({ emoji: emoji, want: want ? '1' : '0' });
      fetch(BASE + '/groups/' + G.id + '/messages/' + mid + '/react', {
        method: 'POST', body: body, signal: tSignal(15000),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-CSRF-Token': (document.querySelector('meta[name="bw-csrf"]') || {}).content || '' },
      }).then(function (r) {
        return r.json().catch(function () { return null; }).then(function (j) { return { status: r.status, j: j }; });
      }).then(function (r) {
        if (r.j && r.j.ok) {
          delete reactBusy[key];
          if (!applyRxns114(mid, r.j.reactions || [], r.j.seq, G.me, emoji, want)) {
            /* stale summary: a newer broadcast already landed —
               just release the busy pill */
            var p2 = row && row.querySelector('[data-rxn="' + emoji + '"]');
            if (p2) { p2.disabled = false; p2.removeAttribute('aria-busy'); }
          }
          /* only clear our own error, never a send/mute error */
          if (errBox && errBox.getAttribute('data-err-code161') === 'reactFail') showError(''); /* loop161: text now carries the retry label */
          return;
        }
        var transient = r.status === 408 || r.status === 429 || r.status >= 500 || (r.status >= 200 && r.status < 300 && !r.j); /* loopcont35: empty 200, desired-state retry is safe */
        if (transient && attempt < 2) { attempt++; setTimeout(send, attempt === 1 ? 800 : 2000); return; }
        fail(r.j && r.j.error ? r.j.error : 'reactFail');
      }).catch(function () {
        if (attempt < 2) { attempt++; setTimeout(send, attempt === 1 ? 800 : 2000); return; }
        fail('reactFail');
      });
    }
    send();
  }
  box.addEventListener('click', function (ev) {
    var add = ev.target.closest('[data-rxn-add]');
    var pill = ev.target.closest('[data-rxn]');
    var row = ev.target.closest('[data-mid]');
    if (!row) return;
    var holder = row.querySelector('[data-rxns]');
    if (add && holder) {
      var old = holder.querySelector('.rxn-picker');
      if (old) { closePickers114(null); add.focus({ preventScroll: true }); return; }
      closePickers114(null); /* loopnight114: pickers stacked across messages */
      var picker = document.createElement('span');
      picker.className = 'rxn-picker';
      picker.style.cssText = 'display:inline-flex;gap:4px';
      picker.setAttribute('role', 'group');
      picker.setAttribute('aria-label', D.reactT || 'React');
      var mineSet = {};
      holder.querySelectorAll('[data-rxn]').forEach(function (p) {
        if (p.getAttribute('aria-pressed') === 'true') mineSet[p.getAttribute('data-rxn')] = true;
      });
      (G.emojis || []).forEach(function (e) {
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'rxn' + (mineSet[e] ? ' mine' : ''); b.textContent = e;
        b.setAttribute('data-rxn-pick', e);
        b.setAttribute('aria-pressed', mineSet[e] ? 'true' : 'false'); /* loopnight114: picking mine removes it — say so */
        b.setAttribute('aria-label', (D.reactT || 'React') + ' ' + e);
        picker.appendChild(b);
      });
      holder.appendChild(picker);
      add.setAttribute('aria-expanded', 'true');
      var first = picker.querySelector('[data-rxn-pick]');
      if (first) first.focus({ preventScroll: true });
      return;
    }
    var pick = ev.target.closest('[data-rxn-pick]');
    if (pick && holder) { postReact(row.getAttribute('data-mid'), pick.getAttribute('data-rxn-pick'), holder); return; }
    if (pill && holder) postReact(row.getAttribute('data-mid'), pill.getAttribute('data-rxn'), holder);
  });
  /* loopnight114: picker closed only by re-tapping its own add —
     outside tap / Escape now close it like every other popover. */
  document.addEventListener('click', function (ev) {
    if (!ev.target.closest('.rxn-picker') && !ev.target.closest('[data-rxn-add]')) closePickers114(null);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.isComposing || ev.keyCode === 229 || ev.key !== 'Escape') return; /* loop169: composing Esc also stole focus to the add button */
    var open = box.querySelector('.rxn-picker');
    if (!open) return;
    var h = open.closest('[data-rxns]');
    closePickers114(null);
    var add = h && h.querySelector('[data-rxn-add]');
    if (add) add.focus({ preventScroll: true });
  });

  if (form) {
    /* loop117: the empty-send line stayed while typing the fix. */
    var ta117 = form.querySelector('textarea');
    if (ta117) ta117.addEventListener('input', function () {
      if (ta117.value.trim() && errBox && errBox.getAttribute('data-err-code161') === 'empty') showError('');
    });
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      var ta = form.querySelector('textarea');
      var text = (ta.value || '').trim();
      if (!text) { showError('empty'); ta.focus({ preventScroll: true }); return; } /* loop161 */
      showError('');
      /* loopnight107: enqueue into the persisted outbox first; the
         composer clears only once the message is safely stored on
         this device. Full/unwritable queue keeps the draft. */
      if (outbox107.length >= 10) { showErrAct154('qOutboxFull', focusQueue154); return; } /* loop154 */
      var nonce = newNonce();
      outbox107.push({ nonce: nonce, text: text, at: Date.now(), attempts: 0, state: 'queued', code: '', retryAt: 0 });
      if (!persistOutbox107()) { outbox107.pop(); showErrAct154('qSaveFailed', function () { if (form.requestSubmit) form.requestSubmit(); }); return; } /* loop154: draft kept, one-tap re-save */
      ta.value = '';
      if (draft102) draft102.clear(); /* the outbox owns the text now */
      renderOutbox107();
      drainOutbox107();
    });
  }
  if (olderBtn) {
    olderBtn.addEventListener('click', function () {
      if (!firstId || olderBusy) return;
      olderBusy = true;
      olderBtn.disabled = true;
      fetchJson34(BASE + '/groups/' + G.id + '/messages.json?before=' + firstId + '&limit=50')
        .then(function (j) {
          olderBusy = false;
          olderBtn.disabled = false;
          if (j && j.ok) {
            showError('');
            /* loopnight47: prepending 50 older rows shifted the
               whole page down and the reader lost their place.
               Compensate by the exact height delta. */
            var h0 = document.documentElement.scrollHeight;
            var firstBefore116 = firstId; /* loop116 */
            var rows = (j.messages || []).slice().reverse();
            rows.forEach(prependMsg);
            var dh = document.documentElement.scrollHeight - h0;
            if (dh > 0) window.scrollBy(0, dh);
            /* loopnight92: a short page is the start of history —
               the button used to stay live forever, refetching
               empty pages; failure was silent too. */
            if ((j.messages || []).length < 50 || firstId === firstBefore116) { /* loop116: full duplicate page made no progress */
              var wrap92 = olderBtn.parentNode;
              var hadFocus92 = document.activeElement === olderBtn;
              olderBtn.remove();
              if (hadFocus92) { box.tabIndex = -1; box.focus({ preventScroll: true }); } /* loopnight92 */
              if (wrap92 && !wrap92.children.length) wrap92.remove();
            }
          } else showErrAct154('olderFail', function () { if (olderBtn.isConnected && !olderBtn.disabled) olderBtn.click(); }); /* loop161 */
        })
        .catch(function () { olderBusy = false; olderBtn.disabled = false; showErrAct154('olderFail', function () { if (olderBtn.isConnected && !olderBtn.disabled) olderBtn.click(); }); }); /* loop161 */
    });
  }
  /* loopnight70: beforeunload also fires when the navigation is
     cancelled, and a bfcache restore revived this room with
     closedByUs latched and the socket closed — wakeRoom refused,
     no pull, no reconnect, a silently dead room until reload.
     pagehide is the real leave signal; pageshow revives. */
  window.addEventListener('pagehide', function () { closedByUs = true; if (ws) { try { ws.close(); } catch (e) { /* noop */ } } });
  /* loopnight52: e2ee-dm got a foreground/network wake in
     loopnight22, this room never did — backoff grew to 60s and the
     hidden-guarded poll meant returning to the room (or regaining
     network) showed a stale room for up to a minute. Wake mirrors
     e2ee: pull at once, flush pending sends over HTTP (nonce
     dedupe), and reconnect now instead of serving the backoff. */
  function wakeRoom() {
    if (document.hidden || closedByUs) return;
    pull(lastId);
    flushPendingHttp();
    if (!wsOpen && !(ws && ws.readyState === 0)) {
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
      wsRetryMs = 3000;
      connect();
    }
  }
  document.addEventListener('visibilitychange', wakeRoom);
  window.addEventListener('online', wakeRoom);
  window.addEventListener('offline', function () { setOnline(null); }); /* loopnight117: offline presence is unknown, not last-known */
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    closedByUs = false;
    /* Fetches frozen mid-flight may never settle after a restore;
       a latched pullBusy/olderBusy would wedge backfill and
       load-earlier forever. appendMsg dedupes by id, so clearing
       the latches cannot double-render. */
    pullBusy = false;
    inflight107 = ''; pendingSends = {}; /* loopnight107: frozen send fetch may never settle; nonce dedupe makes the re-drain safe */
    if (olderBtn) { olderBusy = false; olderBtn.disabled = false; }
    wakeRoom();
  });
  /* loopnight47: mirror of agent-chat loopnight11 — dropping a
     file anywhere on this page let the browser navigate away and
     open it, losing the room and any typed draft. This surface
     has no attachment path, so file drags are simply swallowed. */
  ['dragover', 'drop'].forEach(function (type) {
    document.addEventListener(type, function (ev) {
      var dt = ev.dataTransfer;
      if (!dt || !dt.types) return;
      /* loopnight53: link drags (text/uri-list) navigated away too;
         editable targets keep the native insert. */
      if (Array.prototype.indexOf.call(dt.types, 'Files') >= 0) ev.preventDefault();
      else if (Array.prototype.indexOf.call(dt.types, 'text/uri-list') >= 0 && ev.target && !(ev.target.closest && ev.target.closest('input,textarea,[contenteditable]'))) ev.preventDefault();
    });
  });
  /* loopnight47: a chat room opens at the latest message (every
     chat app; bw-group/e2ee already land at the bottom) — this
     page opened at the oldest of 50 with the send form a full
     scroll away. Land at the page bottom: latest messages plus
     the composer. Only when there is history to land on. */
  if (box.children.length > 1) window.scrollTo(0, document.documentElement.scrollHeight);
  /* loopnight88: app.js rewrites [data-bw-ts] site-wide; this stays
     as the fallback if app.js failed to load. */
  document.querySelectorAll('[data-bw-ts]:not([data-bw-ts-done])').forEach(function (n) {
    var ts = Number(n.getAttribute('data-bw-ts'));
    if (!ts) return;
    /* loopcont15: fallback respects the kind — date/datetime stamps
       lost their date when app.js failed to load. */
    var kind15 = n.getAttribute('data-bw-ts-fmt') || 'datetime';
    var d15 = new Date(ts), lang15 = document.documentElement.lang || undefined;
    if (isNaN(d15.getTime())) return;
    n.textContent = kind15 === 'time' ? fmtTime(ts)
      : kind15 === 'date' ? d15.toLocaleDateString(lang15)
      : d15.toLocaleString(lang15, Object.assign({ month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' },
          d15.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {})); /* loop80 cross-year */
  });
  renderOutbox107(); /* loopnight107: a queue left by reload/close is visible at once and resumes */
  connect();
  drainOutbox107();
})();
