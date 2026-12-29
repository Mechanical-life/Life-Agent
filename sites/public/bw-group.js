/* Bot Work — BW group pane (BW 群 P1).
 * The account's orchestration room: a pinned slot in the chat sidebar
 * opens a sibling main surface (message flow + task cards + member
 * panel). All state lives server-side (src/bw-group.js); this file
 * only renders and calls the /agent/hosted/group routes. Approvals
 * are NEVER handled here — a waiting card only shows its state; the
 * approval itself lives on the bot's own approval surface.
 * Style mirrors agent-chat.js (IIFE, var, textContent-only rendering:
 * no user or model text ever reaches innerHTML). */
(function () {
  'use strict';
  var S = window.BW_CHAT || {};
  var BASE = window.BW_BASE || '';
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var d = document.createElement(tag); if (tag === 'button') d.type = 'button'; /* loopnight86 */ if (cls) d.className = cls; if (text != null) d.textContent = text; return d; }
  /* loopnight57: slice() cuts UTF-16 units — an emoji straddling the
     cap left a lone high surrogate (rendered as a replacement glyph,
     persisted in titles, and encodeURIComponent throws on it).
     bwCut keeps the same cap, drops the split half; bwInitial takes
     the first code point whole. Filename stems already used
     Array.from; visible/persisted truncations had not caught up. */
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
  function tpl(str, vars) { return String(str || '').replace(/\{(\w+)\}/g, function (m, k) { return vars[k] != null ? vars[k] : m; }); }
  function csrfToken() { var m = document.querySelector('meta[name="bw-csrf"]'); return m ? (m.getAttribute('content') || '') : ''; }
  var fbToast148 = null, fbToastT148 = 0, fbDismiss106_148 = null, fbDeadline106_148 = 0, fbPageshow106_148 = 0; /* loop106 */
  function toast(m, opts) { /* loop106: ui.js-absent miniature of the ui.js toast contract — was bottom-anchored, auto-vanished err/action in 5.2-8s with no close, ignored timeout/sub/alt/onDismiss (76 family) and silently swallowed a replaced bar's onDismiss. Now: top like the real stack, plain 5s / receipt 1.1s, err/action stay until close/action unless opts.timeout, x always, wall deadline reconciled on bfcache restore. */
    if (!m) return;
    opts = opts || {};
    if (window.BwUi && BwUi.toast) { BwUi.toast(m, opts); return; }
    if (fbDismiss106_148) fbDismiss106_148();
    if (!fbToast148 || !document.contains(fbToast148)) {
      fbToast148 = document.createElement('div');
      (document.body || document.documentElement).appendChild(fbToast148);
    }
    var bar106 = fbToast148;
    bar106.setAttribute('role', opts.err ? 'alert' : 'status');
    bar106.setAttribute('aria-live', opts.err ? 'assertive' : 'polite');
    bar106.style.cssText = 'position:fixed;left:16px;right:16px;top:calc(var(--bw-top-reserve,118px) + 8px);z-index:300;padding:10px 14px;border-radius:14px;background:var(--card,#fff);color:var(--ink,#111);border:1px solid ' + (opts.err ? 'var(--bad,#b3261e)' : 'var(--line,#ddd)') + ';border-inline-start:' + (opts.err ? '4px' : '1px') + ' solid ' + (opts.err ? 'var(--bad,#b3261e)' : 'var(--line,#ddd)') + ';text-align:center;pointer-events:auto;max-width:560px;margin:0 auto;font-size:14px';
    bar106.textContent = '';
    var tx106 = document.createElement('span'); tx106.textContent = (opts.receipt ? '✓ ' : '') + m; bar106.appendChild(tx106);
    if (opts.sub) { var sub106 = document.createElement('small'); sub106.style.cssText = 'display:block;font-size:12.5px;opacity:.78;margin-top:2px'; sub106.textContent = opts.sub; bar106.appendChild(sub106); }
    var onDismiss106 = opts.onDismiss || null;
    function dismiss106() {
      if (fbDismiss106_148 !== dismiss106) return;
      fbDismiss106_148 = null; fbDeadline106_148 = 0;
      clearTimeout(fbToastT148); bar106.remove(); if (fbToast148 === bar106) fbToast148 = null;
      if (onDismiss106) { try { onDismiss106(); } catch (e) {} }
    }
    fbDismiss106_148 = dismiss106;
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
      x106.setAttribute('aria-label', (S.closeB || 'Close'));
      x106.style.cssText = 'display:inline-block;margin-inline-start:6px;min-width:44px;min-height:44px;padding:6px;background:none;border:0;color:inherit;opacity:.7;font:inherit;cursor:pointer';
      x106.addEventListener('click', dismiss106);
      bar106.appendChild(x106);
    }
    var ms106 = opts.timeout || (!opts.actionLabel && !opts.altLabel && !opts.err ? (opts.receipt ? 1100 : 5000) : 0);
    function arm106(ms) { clearTimeout(fbToastT148); fbDeadline106_148 = ms ? Date.now() + ms : 0; if (ms) fbToastT148 = setTimeout(dismiss106, ms); }
    arm106(ms106);
    if (ms106 && !opts.timeout) {
      var left106 = 0;
      var pause106 = function () { if (fbDeadline106_148) { left106 = Math.max(0, fbDeadline106_148 - Date.now()); clearTimeout(fbToastT148); fbDeadline106_148 = 0; } };
      var resume106 = function () { if (left106) { arm106(left106); left106 = 0; } };
      bar106.addEventListener('mouseenter', pause106);
      bar106.addEventListener('mouseleave', resume106);
      bar106.addEventListener('focusin', pause106);
      bar106.addEventListener('focusout', function (ev) { if (!bar106.contains(ev.relatedTarget)) resume106(); });
    }
    if (!fbPageshow106_148) {
      fbPageshow106_148 = 1;
      window.addEventListener('pageshow', function (ev) {
        if (!ev.persisted || !fbDeadline106_148) return;
        var left106 = fbDeadline106_148 - Date.now();
        if (left106 <= 0) { if (fbDismiss106_148) fbDismiss106_148(); }
        else { clearTimeout(fbToastT148); fbToastT148 = setTimeout(function () { if (fbDismiss106_148) fbDismiss106_148(); }, left106); }
      });
    }
  }

  /* loop159: failure toast with the working retry (see spaces). */
  function errRetry159(msg, retryFn) {
    toast(msg, { err: true, actionLabel: S.retryB || 'Retry', onAction: function () {
      Promise.resolve().then(retryFn).catch(function () { errRetry159(msg, retryFn); });
    } });
  }
  var saveGen159 = 0;
  var slot = $('bwGroupSlot');
  var pane = $('bwGroupPane');
  if (!slot || !pane) return; // not the chat surface
  var flow = $('bwGroupFlow');
  var input = $('bwGroupInput');
  var sendBtn = $('bwGroupSend');
  var mentionsBox = $('bwGroupMentions');
  var drawer = $('bwGroupDrawer');

  /* loopnight102: BW group composer + create-dialog drafts survive
     reload/close like the main composer (per account). */
  var draft102 = null;
  function bindDraft102() {
    if (draft102 || !window.BwDraft) return;
    draft102 = BwDraft.bind(input, 'bw-group@u' + (window.BW_USER || 'anon'));
    if (input.value) { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; }
  }
  /* page scripts run before app.js (document order, all defer) —
     BwDraft lands by DOMContentLoaded */
  if (window.BwDraft) bindDraft102();
  else document.addEventListener('DOMContentLoaded', bindDraft102);
  var view = null;          // last GET /group payload { group, members, connectedAi }
  var messages = [];        // last rendered message list
  var renderedSig = '';     // cheap change detector for poll re-renders
  var pollTimer = null;
  var openState = false;
  var expandedResults = {}; // taskId -> full text (once fetched)
  var refreshSeq = 0; // loopnight22: only the newest refresh may paint
  /* loopnight73: seq stopped stale paints but not the stacking —
     the 4s poll against 30s GET deadlines piled up ~8 overlapping
     refresh pairs (16 requests, messages?limit=300 each) on a weak
     link, all but the newest discarded. group-chat pullBusy /
     e2ee syncing / cap pumping already single-flight; this face
     had not caught up. One refresh in flight; a request landing
     mid-flight (send/open/wake) coalesces into ONE trailing rerun
     so its news is never dropped, only deferred to settle. */
  var refreshBusy = false, refreshAgain = null;
  var olderState = null; // loopnight92: null unknown, true more older, false exhausted
  var olderBusy = false, olderFailed = false, messagesGroupId = null;
  var loadGroupFlight = null, loadGroupAgain = null;

  async function api(path, opts) {
    opts = opts || {};
    /* loopnight9 weak-net: a hung group request spun forever
       (poll/send/settings had no deadline). GET 30s, writes 60s. */
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { try { ctl.abort(); } catch (e) {} }, (opts.method && opts.method !== 'GET') ? 60000 : 30000) : null;
    var res;
    try {
      res = await fetch(BASE + path, {
      method: opts.method || 'GET',
      signal: ctl ? ctl.signal : undefined,
      headers: Object.assign(
        opts.body !== undefined ? { 'Content-Type': 'application/json' } : {},
        (opts.method === 'POST' || opts.method === 'PATCH') ? { 'X-CSRF-Token': csrfToken() } : {},
      ),
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      });
    } catch (e) {
      if (timer) clearTimeout(timer);
      if ((!opts.method || opts.method === 'GET') && (opts._try34 || 0) < 2 && !(e && e.name === 'AbortError')) {
        await new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); });
        return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 }));
      }
      throw e;
    }
    /* loop174: timer stays armed across the body read (was cleared
       at headers; a stalled body hung poll/send forever). */
    var j = await res.json().catch(function () { return null; });
    if (timer) clearTimeout(timer);
    if (j == null && ctl && ctl.signal.aborted) { var ae174 = new Error('timeout'); ae174.name = 'AbortError'; throw ae174; }
    if ((!opts.method || opts.method === 'GET') && (opts._try34 || 0) < 2
        && (res.status === 502 || res.status === 503 || res.status === 504 || (res.ok && j == null))) {
      await new Promise(function (r34) { setTimeout(r34, 400 * ((opts._try34 || 0) + 1) * ((opts._try34 || 0) + 1)); });
      return api(path, Object.assign({}, opts, { _try34: (opts._try34 || 0) + 1 }));
    }
    if (!res.ok) { var e = new Error((j && j.error) || 'http_' + res.status); e.status = res.status; e.payload = j; throw e; }
    if (j == null) { var e34 = new Error('empty_response'); e34.status = 0; throw e34; } /* loopcont34 */
    return j;
  }

  function memberByRef(ref) {
    if (!view) return null;
    for (var i = 0; i < view.members.length; i++) if (view.members[i].ref === ref) return view.members[i];
    return null;
  }
  function nameOf(ref, fallback) {
    var m = memberByRef(ref);
    return (m && m.name) || (view && view.formerNames && view.formerNames[ref]) || fallback || ref || ''; /* loop98 */
  }
  /* loop98: counted members = you + active, non-excluded members.
     Slot, group head and drawer all read this one rule. */
  function countedMembers98() {
    return ((view && view.members) || []).filter(function (m) {
      return m.kind === 'owner' || (m.status === 'active' && m.role !== 'excluded');
    });
  }
  /* loop102-gate: candidates deduped by kind:ref on the client too
     (defence in depth), and same-name candidates carry a source
     sub-line so two rows never read identically. */
  function dedupeCandidates102(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (c) {
      if (!c || !c.ref) return;
      var key = c.kind + ':' + c.ref;
      if (seen[key]) return;
      seen[key] = 1; out.push(c);
    });
    return out;
  }
  function candidateSub102(c, nameCounts) {
    var dup = nameCounts && nameCounts[c.name] > 1;
    if (c.kind === 'external') return c.description || (dup ? ('…' + String(c.ref).slice(-4)) : (S.grpExternalHint || ''));
    if (dup) return c.localBotId || ('…' + String(c.ref).slice(-4));
    return '';
  }
  function nameCounts102(list) {
    var counts = {};
    list.forEach(function (c) { counts[c.name] = (counts[c.name] || 0) + 1; });
    return counts;
  }
  function candidateRow98(c, checked, onToggle, nameCounts) {
    var lab = el('label', 'bwg-member');
    lab.style.cssText = 'min-height:48px;cursor:pointer';
    var box = el('input'); box.type = 'checkbox'; box.checked = !!checked;
    box.style.cssText = 'flex:none;width:22px;height:22px';
    var sub102 = candidateSub102(c, nameCounts);
    box.setAttribute('aria-label', sub102 ? (c.name + ' · ' + sub102) : c.name);
    box.addEventListener('change', function () { onToggle(c, box.checked); });
    var tx = el('span', 'bwg-member-tx');
    tx.appendChild(el('b', null, c.name));
    if (sub102) tx.appendChild(el('small', null, sub102));
    lab.appendChild(box); lab.appendChild(tx);
    if (c.kind === 'external') lab.appendChild(el('span', 'bwg-tag', S.grpExternalTag || 'External'));
    return lab;
  }

  /* loop109: candidate lists (create pick + drawer add) painted a
     bare Loading line — no skeleton, no role/busy, no 15s slow
     retry (loop108 registered). Same BwUi.state card as every
     other surface; ui.js-absent fallback keeps role/busy + a slow
     retry that re-runs the loader. Seq guards in the loaders keep
     a stale first fetch from repainting over picks / a newer list
     when the slow retry supersedes it. */
  function candLoad109(box, retryFn) {
    box.innerHTML = '';
    if (window.BwUi && BwUi.state) {
      var node = BwUi.state({
        kind: 'loading', title: S.stateLoading || 'Loading…', skeleton: 3,
        timeoutText: S.stateTimeout || '',
        action: { label: S.stateRetry || S.retryB || 'Retry', onClick: retryFn },
      });
      if (node) { box.appendChild(node); return; }
    }
    var fb = el('div'); fb.setAttribute('role', 'status'); fb.setAttribute('aria-busy', 'true');
    fb.appendChild(el('p', 'bwg-hint', S.stateLoading || 'Loading…'));
    var slow = el('p', 'bwg-hint', S.stateTimeout || ''); slow.hidden = true; fb.appendChild(slow);
    var rb = el('button', 'btn bwg-mini', S.stateRetry || S.retryB || 'Retry');
    rb.style.minHeight = '48px'; rb.hidden = true;
    rb.addEventListener('click', function () { if (!rb.disabled) { rb.disabled = true; retryFn(); } });
    fb.appendChild(rb); box.appendChild(fb);
    setTimeout(function () { if (slow.textContent) slow.hidden = false; rb.hidden = false; }, 15000);
  }

  /* ---------------- pinned slot ---------------- */
  function openCreate() {
    var old = $('bwgCreateOv'); if (old) { if (old._bwClose) old._bwClose(); else old.remove(); } /* loopnight66 */
    var ov = el('div', 'bwg-create-ov'); ov.id = 'bwgCreateOv';
    var card = el('div', 'bwg-create-card');
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    card.appendChild(el('b', 'bwg-create-t', S.grpCreate || 'Create group'));
    card.appendChild(el('p', 'bwg-hint', S.grpCreateHint || ''));
    /* loop98: pick members FIRST. Default none picked, nobody is
       auto-added; create stays disabled until at least one pick,
       with the reason on screen. Cancel/scrim/Escape posts nothing. */
    card.appendChild(el('label', 'bwg-lab', S.grpPickMembers98 || 'Pick members first'));
    card.appendChild(el('p', 'bwg-hint', S.grpPickHint98 || ''));
    var pickBox98 = el('div'); pickBox98.setAttribute('role', 'group');
    pickBox98.setAttribute('aria-label', S.grpPickMembers98 || 'Pick members first');
    card.appendChild(pickBox98); /* loop109: loadCandidates98 paints the skeleton */
    var pickCount98 = el('p', 'bwg-hint', '');
    pickCount98.setAttribute('aria-live', 'polite');
    card.appendChild(pickCount98);
    var picked98 = {};
    function pickedList98() { return Object.keys(picked98).map(function (k) { return picked98[k]; }); }
    function syncPick98() {
      var n = pickedList98().length;
      pickCount98.textContent = n
        ? tpl(S.grpSelectedCount98 || 'Selected {n} · {total}', { n: n, total: n + 1 })
        : (S.grpPickFirst98 || 'Pick at least one member');
      if (typeof go !== 'undefined' && go) go.disabled = !n;
    }
    var candSeq109 = 0; /* loop109: slow-retry supersede guard */
    function loadCandidates98() {
      var mySeq109 = ++candSeq109;
      candLoad109(pickBox98, loadCandidates98);
      api('/agent/hosted/group/candidates').then(function (j) {
        if (closed66 || mySeq109 !== candSeq109) return;
        pickBox98.innerHTML = '';
        var cands = dedupeCandidates102((j && j.candidates) || []);
        if (!cands.length) {
          pickBox98.appendChild(el('p', 'bwg-hint', S.grpNoCandidates98 || ''));
        }
        var counts102 = nameCounts102(cands);
        cands.forEach(function (c) {
          pickBox98.appendChild(candidateRow98(c, false, function (cand, on) {
            var key = cand.kind + ':' + cand.ref;
            if (on) picked98[key] = { kind: cand.kind, ref: cand.ref }; else delete picked98[key];
            syncPick98();
          }, counts102));
        });
        syncPick98();
      }).catch(function () {
        if (closed66 || mySeq109 !== candSeq109) return;
        pickBox98.innerHTML = '';
        pickBox98.appendChild(el('p', 'bwg-hint', S.grpLoadFailed || S.p1LoadFail || 'Could not load.'));
        var retry98 = el('button', 'btn bwg-mini', S.retryB || 'Retry'); retry98.type = 'button';
        retry98.style.minHeight = '48px';
        retry98.addEventListener('click', loadCandidates98);
        pickBox98.appendChild(retry98);
        syncPick98();
      });
    }
    card.appendChild(el('label', 'bwg-lab', S.grpName || 'Group name'));
    var nameIn = el('input', 'bwg-in'); nameIn.type = 'text'; nameIn.maxLength = 40;
    nameIn.setAttribute('aria-label', S.grpName || 'Group name'); /* loopnight60: create dialog missed the drawer mirror */
    nameIn.value = 'BW';
    card.appendChild(nameIn);
    card.appendChild(el('label', 'bwg-lab', S.grpRulesOptional || 'Group rules (optional)'));
    var rulesIn = el('textarea', 'bwg-in bwg-rules'); rulesIn.rows = 4; rulesIn.maxLength = 1000;
    rulesIn.setAttribute('aria-label', S.grpRulesOptional || 'Group rules (optional)'); /* loopnight60 */
    card.appendChild(rulesIn);
    if (window.BwUi && BwUi.charCount88) BwUi.charCount88(rulesIn); /* loop88: 1000 cap was silent */
    /* loopnight102: cancel/scrim/Escape kept nothing — reopening
       the create dialog lost the typed name+rules. Draft per account,
       cleared only when the group is actually created. */
    var nameDraft102 = window.BwDraft ? BwDraft.bind(nameIn, 'bw-group-create-name@u' + (window.BW_USER || 'anon'), { base: 'BW' }) : null;
    var rulesDraft102 = window.BwDraft ? BwDraft.bind(rulesIn, 'bw-group-create-rules@u' + (window.BW_USER || 'anon')) : null;
    /* loopnight66: loopnight65 Escape listener leaked on cancel /
       scrim / success (detached ov could never self-remove); no Tab
       trap or focus return either. One funnel + dialogA11y. */
    var releaseA11y = null, closed66 = false;
    function closeCreate() {
      if (closed66) return; closed66 = true;
      if (releaseA11y) { releaseA11y(); releaseA11y = null; }
      ov.remove();
    }
    ov._bwClose = closeCreate;
    var row = el('div', 'bwg-create-acts');
    var cancel = el('button', 'btn', S.closeB || 'Cancel'); cancel.type = 'button';
    cancel.addEventListener('click', closeCreate);
    var go = el('button', 'btn primary', S.grpCreateBtn || 'Create'); go.type = 'button';
    go.disabled = true; /* loop98: until a member is picked */
    go.addEventListener('click', async function () {
      /* loopnight98: clearing the prefilled name silently created
         a group called BW. Empty is refused in place. */
      if (!nameIn.value.trim()) { toast(S.editEmptyText || 'This cannot be empty — nothing was saved.', { err: true, timeout: 8000 } /* loop148 */); nameIn.focus(); return; }
      var members98 = pickedList98();
      if (!members98.length) { toast(S.grpPickFirst98 || 'Pick at least one member', { err: true }); return; }
      go.disabled = true;
      try {
        view = await api('/agent/hosted/group/create', { method: 'POST', body: { name: nameIn.value, rulesText: rulesIn.value, members: members98 } });
        if (nameDraft102) nameDraft102.clear(); if (rulesDraft102) rulesDraft102.clear(); /* loopnight102 */
        closeCreate(); renderSlot(); openPane();
      } catch (e) { go.disabled = false; toast((e && e.payload && e.payload.message) || S.grpSendFailed || 'Failed', { err: true } /* loop148 */); }
    });
    syncPick98(); loadCandidates98();
    row.appendChild(cancel); row.appendChild(go);
    card.appendChild(row);
    ov.appendChild(card);
    ov.addEventListener('click', function (ev) { if (ev.target === ov) closeCreate(); });
    document.body.appendChild(ov);
    if (window.BwUi && BwUi.dialogA11y)
      releaseA11y = BwUi.dialogA11y(card, { label: S.grpCreate || 'Create group', initial: pickBox98, close: closeCreate, keepLive: '.bw-confirm-ov,.cmdk-ov,.ag-browser-ov' });
  }
  /* loop-continue B: a non-404 load failure (network/5xx) left the
     slot hidden forever — the group entry silently disappeared and
     /group then claimed there was no group. The slot now always
     paints: loading, create, the group, or a labelled retry row. */
  function renderSlotState(kind) {
    slot.innerHTML = '';
    slot.hidden = false;
    var b = el('button', 'bwg-slot-row'); b.type = 'button';
    b.appendChild(el('span', 'bwg-slot-av', kind === 'error' ? '!' : '…'));
    var tx = el('span', 'bwg-slot-tx');
    tx.appendChild(el('b', null, S.grpPanel || S.panelGroup || 'Group'));
    tx.appendChild(el('small', null, kind === 'error'
      ? ((S.grpLoadFailed || S.p1LoadFail || 'Could not load.') + ' · ' + (S.retryB || 'Retry'))
      : (S.stateLoading || 'Loading…')));
    b.appendChild(tx);
    if (kind === 'error') {
      b.setAttribute('aria-label', (S.grpPanel || 'Group') + ' · ' + (S.grpLoadFailed || '') + ' · ' + (S.retryB || 'Retry'));
      b.addEventListener('click', function () {
        renderSlotState('loading');
        loadGroup().catch(function () { /* error row repainted by loadGroup */ });
      });
    } else {
      b.disabled = true;
      b.setAttribute('aria-busy', 'true');
    }
    slot.appendChild(b);
  }
  function renderSlot() {
    slot.innerHTML = '';
    if (!view) {
      /* Discoverable create entry: the slot never just vanishes. */
      slot.hidden = false;
      var cb = el('button', 'bwg-slot-row');
      cb.type = 'button';
      cb.appendChild(el('span', 'bwg-slot-av', '+'));
      var ctx2 = el('span', 'bwg-slot-tx');
      ctx2.appendChild(el('b', null, S.grpCreate || 'Create group'));
      ctx2.appendChild(el('small', null, S.grpCreateHint || ''));
      cb.appendChild(ctx2);
      cb.addEventListener('click', openCreate);
      slot.appendChild(cb);
      return;
    }
    slot.hidden = false;
    var b = el('button', 'bwg-slot-row');
    b.type = 'button';
    var av = el('span', 'bwg-slot-av', bwInitial(view.group.name, 'B'));
    var tx = el('span', 'bwg-slot-tx');
    tx.appendChild(el('b', null, view.group.name));
    var sub = countedMembers98().length + ' · ' + (S.grpMembers || 'Members'); /* loop98 */
    tx.appendChild(el('small', null, sub));
    b.appendChild(av); b.appendChild(tx);
    if (view.group.waitingCount > 0) {
      /* loopnight95: cap + label like every other badge. */
      var wb95 = el('span', 'bwg-badge',
        view.group.waitingCount > 99 ? '99+' : String(view.group.waitingCount));
      wb95.setAttribute('aria-hidden', 'true');
      b.appendChild(wb95);
      b.setAttribute('aria-label', view.group.name + ' · '
        + view.group.waitingCount + ' · ' + (S.grpWaitingApproval || 'Waiting for approval'));
    }
    b.addEventListener('click', openPane);
    slot.appendChild(b);
  }

  function loadGroup() {
    /* loopnight73: boot + 45s recheck + sidebar tap + wake
       (visibility/online/pageshow fire together) each launched
       their own GET; a create landing mid-flight also read the
       pre-create answer. Share one flight, coalesce mid-flight
       callers into one trailing rerun. */
    if (loadGroupFlight) {
      if (!loadGroupAgain) {
        var res; var p = new Promise(function (r) { res = r; });
        loadGroupAgain = { promise: p, resolve: res };
      }
      return loadGroupAgain.promise;
    }
    loadGroupFlight = (async function () {
      try {
        view = await api('/agent/hosted/group');
      } catch (e) {
        if (e.status === 404) { view = null; renderSlot(); return false; }
        if (!view) renderSlotState('error'); /* loop-continue B: entry stays, with its retry */
        throw e;
      }
      renderSlot();
      return true;
    })();
    var settleLoad = function () {
      loadGroupFlight = null;
      if (loadGroupAgain) {
        var a = loadGroupAgain; loadGroupAgain = null;
        loadGroup().then(a.resolve, function () { a.resolve(false); });
      }
    };
    loadGroupFlight.then(settleLoad, settleLoad);
    return loadGroupFlight;
  }

  /* ---------------- pane open/close ---------------- */
  function mainSection() { return document.querySelector('.ag-main'); }
  function openPane() {
    if (!view) return;
    openState = true;
    /* track3: the slot lives in the sidebar drawer; opening the
       pane must close that drawer or it covers the group page
       (the near-black empty page in the self-sim shots). */
    var side = $('agSide');
    if (side && side.classList.contains('open') && window.innerWidth < 901) {
      var sc = $('agSideClose'); if (sc) sc.click(); else side.classList.remove('open');
    }
    var main = mainSection();
    if (main) main.hidden = true;
    pane.hidden = false;
    $('bwGroupName').textContent = view.group.name;
    renderAll();
    refresh(true);
    startPoll();
    if (input) input.focus();
  }
  function closePane() {
    openState = false;
    pane.hidden = true;
    var main = mainSection();
    if (main) main.hidden = false;
    stopPoll();
    drawer.hidden = true;
    // Dissolve/back both land here: reapply theme tokens on the
    // unhidden chat shell (2026-12-19 half-theme device report).
    if (window.BwThemeReapply) window.BwThemeReapply();
  }
  $('bwGroupBack').addEventListener('click', closePane);
  /* loopnight65: group pane/drawer answered neither Escape nor Back
     (the four-surfaces surface does). Drawer first, then pane; never
     while a dialog/palette/mention list sits above. */
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape' || ev.isComposing || ev.keyCode === 229) return;
    if (pane.hidden) return;
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing),'
      + '.modal-ov:not([hidden]),.p0-ov:not([hidden]),.v2-ov:not([hidden]),.bwg-create-ov,.bw-share-ov,.bw-sess-ov')) return;
    var mentions = $('bwGroupMentions');
    if (mentions && !mentions.hidden) return;
    if (!drawer.hidden) closeDrawer66();
    else closePane();
  });
  /* loopnight66: closing the members drawer (x / toggle / Escape)
     dropped focus to <body>; return it to the members button when
     focus was inside. */
  function closeDrawer66() {
    var had = drawer.contains(document.activeElement);
    drawer.hidden = true;
    if (had) { var mb = $('bwGroupMembersBtn'); if (mb && mb.focus) mb.focus({ preventScroll: true }); }
  }
  $('bwGroupMembersBtn').addEventListener('click', function () {
    if (drawer.hidden) {
      renderDrawer(); drawer.hidden = false;
      // loopnight5: member/external status was boot-time stale;
      // opening the drawer re-reads it and repaints if still open.
      /* loopnight79: opening the drawer on a failed refresh showed
         boot-time members as current, silently. Background
         rechecks stay quiet; this explicit open says so. */
      var loadDrawer159 = function () { /* loop159: stale members shown — retry reloads in place */
        return loadGroup().then(function (ok) {
          if (drawer.hidden) return;
          renderDrawer();
          if (ok === false && view) errRetry159(S.grpLoadFailed || S.p1LoadFail || 'Could not load.', loadDrawer159);
        }).catch(function () {
          if (!drawer.hidden) errRetry159(S.grpLoadFailed || S.p1LoadFail || 'Could not load.', loadDrawer159);
        });
      };
      loadDrawer159();
    } else closeDrawer66();
  });

  /* ---------------- message rendering ---------------- */
  function stateText(st) {
    var map = {
      queued: S.grpQueued, running: S.grpRunning,
      waiting_approval: S.grpWaitingApproval, waiting_input: S.grpWaitingInput,
      completed: S.grpCompleted, failed: S.grpFailed, canceled: S.grpCanceled,
    };
    return map[st] || st || '';
  }
  function sysText(m) {
    var meta = m.meta || {};
    switch (meta.sys) {
      case 'created': return S.grpSysCreated || '';
      case 'member_joined': return tpl(S.grpSysJoined, { name: nameOf(meta.ref) });
      case 'member_left': return tpl(S.grpSysLeft, { name: nameOf(meta.ref) });
      case 'rules_updated': return tpl(S.grpSysRulesUpdated, { v: meta.version });
      case 'rules_too_long': return tpl(S.grpSysRulesTooLong, { n: meta.max || 1000 });
      case 'routed_all': return tpl(S.grpSysRoutedAll, { name: meta.name || nameOf(meta.ref) });
      case 'routed_dispatch': return tpl(S.grpSysRoutedDispatch, { name: meta.name || nameOf(meta.ref) });
      case 'dispatch_no_commander': return tpl(S.grpSysDispatchNoCommander, { name: meta.name || nameOf(meta.ref) });
      case 'commander_set': return tpl(S.grpSysCommanderSet, { name: nameOf(meta.ref) });
      case 'commander_revoked': return tpl(S.grpSysCommanderRevoked, { name: nameOf(meta.ref) });
      case 'commander_vacant': return S.grpSysCommanderVacant || '';
      case 'member_unavailable': return tpl(S.grpSysMemberUnavailable, { name: meta.name || nameOf(meta.ref) });
      case 'member_ambiguous': return tpl(S.grpSysMemberAmbiguous || S.grpSysMemberUnavailable, { name: meta.name || nameOf(meta.ref) }); /* loop103 */
      case 'no_route': return S.grpSysNoRoute || '';
      case 'dispatch_cap': return tpl(S.grpSysDispatchCap, { n: meta.cap || 8 });
      case 'chain_budget': return S.grpSysChainBudget || '';
      case 'frames_withheld': return tpl(S.grpSysFramesWithheld, { n: meta.count || 0 });
      default: return '';
    }
  }

  function renderMessage(m) {
    if (m.kind === 'system') {
      var t = sysText(m);
      if (!t) return null;
      return el('div', 'bwg-sys', t);
    }
    if (m.kind === 'receipt') {
      var line = el('div', 'bwg-receipt');
      line.appendChild(el('span', 'bwg-receipt-name', nameOf(m.senderRef)));
      line.appendChild(el('span', null, tpl(S.grpReceipt, { v: (m.meta || {}).rulesVersion })));
      return line;
    }
    if (m.kind === 'chat') {
      var row = el('div', 'bwg-row own');
      var bub = bwLinkifyInto(el('div', 'bwg-bubble own'), m.body || ''); /* loop173 */
      row.appendChild(bub);
      return row;
    }
    if (m.kind === 'task') {
      var card = el('div', 'bwg-task st-' + (m.state || 'queued'));
      var hd = el('div', 'bwg-task-hd');
      hd.appendChild(el('b', null, (m.meta && m.meta.targetName) || nameOf(m.senderRef)));
      if (m.meta && m.meta.via === 'all') hd.appendChild(el('span', 'bwg-via', S.grpViaAll || ''));
      if (m.meta && m.meta.via === 'commander') hd.appendChild(el('span', 'bwg-via', S.grpCommander || ''));
      hd.appendChild(el('span', 'bwg-state', stateText(m.state)));
      card.appendChild(hd);
      card.appendChild(bwLinkifyInto(el('div', 'bwg-task-body'), (m.meta && m.meta.triggerText) || m.body || '')); /* loop173 */
      if (m.state === 'waiting_approval' || m.state === 'waiting_input') {
        card.appendChild(el('p', 'bwg-wait-hint', S.grpWaitingHint || ''));
      }
      if (m.meta && m.meta.failClass) {
        card.appendChild(el('p', 'bwg-fail', String(m.meta.failClass)));
      }
      if (m.state === 'queued' || m.state === 'running' || m.state === 'waiting_approval' || m.state === 'waiting_input') {
        /* loopcont35: open tasks are cancellable in place — a waiting
           card used to have no self-rescue at all. */
        var cb35 = el('button', 'btn bwg-cancel35', S.grpCancelTask35 || 'Cancel task');
        cb35.type = 'button';
        cb35.addEventListener('click', function () { cancelTask35(m.id, cb35); });
        card.appendChild(cb35);
      }
      if (m.state === 'failed' || m.state === 'canceled') {
        var rb = el('button', 'btn bwg-redispatch', S.grpRedispatch || 'Re-dispatch');
        rb.type = 'button';
        rb.addEventListener('click', function () { redispatch(m.id, rb); });
        card.appendChild(rb);
      }
      if (m.chainTail) card.appendChild(el('div', 'bwg-chain', '···' + m.chainTail));
      return card;
    }
    if (m.kind === 'result') {
      var box = el('div', 'bwg-result');
      var who = (m.meta && m.meta.taskId && taskTargetName(m.meta.taskId)) || nameOf(m.senderRef);
      box.appendChild(el('div', 'bwg-result-hd', who));
      var bodyEl = bwLinkifyInto(el('div', 'bwg-result-body'), m.body || ''); /* loop173 */
      box.appendChild(bodyEl);
      var taskId = m.meta && m.meta.taskId;
      if (taskId) {
        if (expandedResults[taskId]) {
          bodyEl.textContent = ''; bwLinkifyInto(bodyEl, expandedResults[taskId]); /* loop173 */
          var col = el('button', 'bwg-expand', S.grpCollapse || 'Collapse');
          col.type = 'button';
          col.addEventListener('click', function () { delete expandedResults[taskId]; renderAll(); });
          box.appendChild(col);
        } else if ((m.body || '').length >= 280) {
          var exp = el('button', 'bwg-expand', S.grpExpand || 'Show full result');
          exp.type = 'button';
          exp.addEventListener('click', function () { expandResult(taskId); });
          box.appendChild(exp);
        }
      }
      return box;
    }
    return null;
  }
  function taskTargetName(taskId) {
    for (var i = 0; i < messages.length; i++) {
      if (messages[i].id === taskId && messages[i].meta) return messages[i].meta.targetName || '';
    }
    return '';
  }

  function renderHead() {
    if (!view) return;
    $('bwGroupName').textContent = view.group.name;
    /* track3: the head sub-line was never filled, so an empty
       group read as a near-black blank page. Members count +
       waiting state now always show under the group name. */
    var sub = $('bwGroupSub');
    if (sub) {
      var parts = [countedMembers98().length + ' · ' + (S.grpMembers || 'Members')]; /* loop98 */
      if (view.group.waitingCount > 0) parts.push(view.group.waitingCount + ' · ' + (S.grpWaitingApproval || ''));
      sub.textContent = parts.join(' · ');
    }
  }
  /* loopnight105: reading history, poll-appended messages landed
     below the fold in silence — main chat had a jump arrow, this
     pane had nothing. Same pill + below-fold count as agent-chat. */
  var jumpBtn105 = $('bwGroupJump'), jumpN105 = $('bwGroupJumpN'), jumpRaf105 = 0;
  function syncGroupJump105() {
    if (!jumpBtn105 || !flow) return;
    var dist = flow.scrollHeight - flow.scrollTop - flow.clientHeight;
    var show = openState && dist > 240;
    jumpBtn105.hidden = !show;
    if (!show || !jumpN105) return;
    var fold = flow.getBoundingClientRect().bottom - 4, n = 0;
    for (var i = flow.children.length - 1; i >= 0; i--) {
      var ch = flow.children[i];
      if (ch.classList.contains('bwg-older') || ch.classList.contains('bwg-empty')) continue;
      if (ch.getBoundingClientRect().top >= fold) n++;
      else break;
    }
    jumpN105.hidden = !n;
    jumpN105.textContent = n > 99 ? '99+' : String(n);
    jumpBtn105.setAttribute('aria-label', (S.jumpLatest || 'Jump to latest') + (n ? ' · ' + tpl(S.newBelow || '{n} new messages', { n: n }) : ''));
  }
  if (jumpBtn105) jumpBtn105.addEventListener('click', function () {
    var reduced = false;
    try { reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
    try { flow.scrollTo({ top: flow.scrollHeight, behavior: reduced ? 'auto' : 'smooth' }); }
    catch (e) { flow.scrollTop = flow.scrollHeight; }
  });
  if (flow) flow.addEventListener('scroll', function () {
    if (jumpRaf105) return;
    jumpRaf105 = requestAnimationFrame(function () { jumpRaf105 = 0; syncGroupJump105(); });
  }, { passive: true });
  function renderAll() {
    if (!view) return;
    renderHead();
    var nearBottom = flow.scrollHeight - flow.scrollTop - flow.clientHeight < 120;
    // loopnight3: innerHTML='' resets scrollTop to 0 — a poll
    // re-render while reading history yanked the reader to the
    // top. Preserve the position unless already near the bottom.
    var keepScroll = flow.scrollTop;
    flow.innerHTML = '';
    /* loopnight92: earlier history is reachable, not silently
       cut at the latest window; failure keeps the same cursor. */
    if (olderState) {
      var eb = el('button', 'btn bwg-older', olderFailed ? (S.grpLoadFailed || 'Failed to load — tap to retry') : (S.loadEarlier || 'Load earlier messages'));
      eb.type = 'button'; eb.disabled = olderBusy;
      eb.addEventListener('click', loadEarlier92);
      flow.appendChild(eb);
    }
    var real = 0;
    var seenReceipt = {};
    for (var i = 0; i < messages.length; i++) {
      if (messages[i].kind !== 'system' && messages[i].kind !== 'receipt') real++;
      if (messages[i].kind === 'receipt') {
        var rk = messages[i].senderRef + '|' + ((messages[i].meta || {}).rulesVersion || '');
        if (seenReceipt[rk]) continue;
        seenReceipt[rk] = 1;
      }
      var node = renderMessage(messages[i]);
      if (node) flow.appendChild(node);
    }
    if (!real) {
      /* track3 empty state: who this group is, what to do first,
         and two one-tap actions — never a blank dark pane. */
      var empty = el('div', 'bwg-empty');
      empty.appendChild(el('span', 'bwg-empty-av', bwInitial(view.group.name, 'B')));
      empty.appendChild(el('b', null, S.grpEmptyT || 'No messages yet'));
      empty.appendChild(el('p', null, S.grpEmptyB || ''));
      empty.appendChild(el('p', 'bwg-guide', S.grpGuideLine || ''));
      var acts = el('div', 'bwg-empty-acts');
      var mention = el('button', 'btn primary', S.grpEmptyMention || '@all');
      mention.type = 'button';
      mention.addEventListener('click', function () {
        input.value = allToken() + ' ' + (input.value || '');
        input.focus();
      });
      var members = el('button', 'btn', S.grpMembers || 'Members');
      members.type = 'button';
      members.addEventListener('click', function () { renderDrawer(); drawer.hidden = false; });
      acts.appendChild(mention); acts.appendChild(members);
      empty.appendChild(acts);
      flow.appendChild(empty);
    }
    if (nearBottom) flow.scrollTop = flow.scrollHeight;
    else flow.scrollTop = keepScroll;
    syncGroupJump105(); /* loopnight105 */
  }

  function sigOf(list) {
    return list.map(function (m) {
      var meta = m.meta || {};
      return m.id + ':' + (m.state || '') + ':' + (m.body || '').length
        + ':' + (meta.failClass || '') + ':' + (meta.targetName || '') + ':' + (m.chainTail || '');
    }).join('|');
  }

  async function loadEarlier92() {
    if (olderBusy || !messages.length) return;
    olderBusy = true; olderFailed = false; renderAll();
    var h0 = flow.scrollHeight, keepY = flow.scrollTop;
    var gid116 = messagesGroupId; /* loop116: page belongs to one group */
    try {
      var data = await api('/agent/hosted/group/messages?before=' + messages[0].id + '&limit=100') /* loopcont35: page, do not haul 300 bodies+rich per poll */;
      if (messagesGroupId !== gid116) { olderBusy = false; return; } /* loop116: switched mid-flight; never prepend another room's history */
      var seen = {};
      messages.forEach(function (m) { seen[m.id] = 1; });
      var fresh = (data.messages || []).filter(function (m) { return !seen[m.id]; });
      messages = fresh.concat(messages);
      /* loop116: an all-duplicate page makes no cursor progress;
         settling beats refetching it forever. */
      olderState = fresh.length ? !!data.hasMoreOlder : false;
      renderedSig = sigOf(messages);
      olderBusy = false;
      renderAll();
      flow.scrollTop = keepY + (flow.scrollHeight - h0); // reader keeps their place
      var nb = flow.querySelector('.bwg-older');
      if (nb) nb.focus({ preventScroll: true });
    } catch (e) {
      olderBusy = false;
      if (messagesGroupId !== gid116) return; /* loop116: failure belongs to the old room too */
      olderFailed = true; renderAll();
      var rb = flow.querySelector('.bwg-older');
      if (rb) rb.focus({ preventScroll: true });
    }
  }
  async function refresh(full) {
    if (!view) return;
    /* loopnight73: single-flight (see refreshBusy above); the
       loopnight22 seq guard stays as the paint-order belt. */
    if (refreshBusy) {
      if (!refreshAgain) {
        var res; var p = new Promise(function (r) { res = r; });
        refreshAgain = { full: !!full, promise: p, resolve: res };
      } else refreshAgain.full = refreshAgain.full || !!full;
      return refreshAgain.promise;
    }
    refreshBusy = true;
    var seq = ++refreshSeq;
    try {
      var data = await api('/agent/hosted/group/messages?limit=100') /* loopcont35 */;
      if (seq !== refreshSeq) return;
      var list = data.messages || [];
      /* loopnight92: the poll paints the latest window only —
         merge it over any earlier pages already loaded instead
         of wiping them every 4s; same-id rows take the fresh
         state, older rows stay. */
      if (messagesGroupId !== view.group.id) {
        messagesGroupId = view.group.id;
        messages = []; olderState = null; olderFailed = false; renderedSig = '';
      }
      var byId = {};
      /* loop119: deletion sync -- keep only rows older than the
         poll window (earlier pages); a loaded row at/after the
         window floor that is absent from the fresh list was
         deleted server-side and must leave the pane. An empty
         list with no older history is an empty room. */
      var floor119 = list.length ? list[0].id : null;
      var freshIds119 = {};
      list.forEach(function (m) { freshIds119[m.id] = 1; });
      messages.forEach(function (m) {
        if (freshIds119[m.id]) return;
        /* hasMoreOlder=false: the list IS the whole room, every
           absent row is deleted. Otherwise only rows older than
           the window floor are beyond the poll's knowledge. */
        if (data.hasMoreOlder && floor119 != null && m.id < floor119) byId[m.id] = m;
      });
      list.forEach(function (m) { byId[m.id] = m; });
      var merged = Object.keys(byId).map(function (k) { return byId[k]; })
        .sort(function (a, b) { return a.id - b.id; });
      if (olderState === null) olderState = !!data.hasMoreOlder;
      else if (!data.hasMoreOlder) olderState = false; /* loop119: window reached the first row */
      var sig = sigOf(merged) + '|' + olderState + '|' + olderFailed;
      if (full || sig !== renderedSig) {
        messages = merged;
        renderedSig = sig;
        renderAll();
      }
      // Waiting counts live on the group view; refresh it quietly too.
      var v = await api('/agent/hosted/group');
      if (seq !== refreshSeq) return;
      var changed = JSON.stringify(v.group) !== JSON.stringify(view.group) || v.members.length !== view.members.length;
      view = v;
      renderSlot();
      /* loop130: a poll re-render rebuilt the drawer under the
         user's fingers (waiting counts change v.group while tasks
         run) — draft survived, focus/keyboard did not. Defer the
         repaint while an input/textarea inside holds focus. */
      var ae130 = document.activeElement;
      var editing130 = ae130 && drawer.contains(ae130) && /INPUT|TEXTAREA/.test(ae130.tagName || '');
      if (changed && !drawer.hidden && !editing130) renderDrawer();
      renderHead();
    } catch (e) {
      /* loop130: dissolved on another device/tab — the poll 404 was
         swallowed as "keep last render" forever: a ghost room whose
         sends park failed. Close it like a local dissolve. */
      if (e && e.status === 404 && view) {
        view = null; messages = []; renderedSig = ''; expandedResults = {};
        if (openState) closePane();
        renderSlot();
      }
      /* other failed polls keep the last good render */
    }
    finally {
      refreshBusy = false;
      if (refreshAgain) {
        var a = refreshAgain; refreshAgain = null;
        refresh(a.full).then(a.resolve, a.resolve);
      }
    }
  }

  function startPoll() {
    stopPoll();
    pollTimer = setInterval(function () {
      if (!openState || document.hidden) return;
      refresh(false);
    }, 4000);
  }
  function stopPoll() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  async function expandResult(taskId) {
    try {
      var r = await api('/agent/hosted/group/tasks/' + taskId + '/result');
      expandedResults[taskId] = r.text || r.summary || '';
      renderAll();
    } catch (e) { /* keep the summary */ }
  }
  var cancelling35 = {};
  async function cancelTask35(taskId, btn) {
    if (cancelling35[taskId]) return;
    cancelling35[taskId] = 1;
    btn.disabled = true;
    try {
      await api('/agent/hosted/group/tasks/' + taskId + '/cancel', { method: 'POST', body: {} });
      await refresh(true);
    } catch (e) {
      btn.disabled = false;
    } finally { delete cancelling35[taskId]; }
  }
  var redispatching130 = {};
  async function redispatch(taskId, btn) {
    /* loop130: btn.disabled dies with the node — a poll re-render
       rebuilt it enabled mid-flight and a second tap double-chained
       (server dedupes too). Guard by task id, not by DOM node. */
    if (redispatching130[taskId]) return;
    redispatching130[taskId] = 1;
    btn.disabled = true;
    try {
      await api('/agent/hosted/group/tasks/' + taskId + '/redispatch', { method: 'POST', body: {} });
      await refresh(true);
    } catch (e) {
      btn.disabled = false;
    } finally { delete redispatching130[taskId]; }
  }

  /* ---------------- composer + mentions ---------------- */
  function allToken() {
    var lang = (document.documentElement.lang || '').toLowerCase();
    return lang.indexOf('zh') === 0 ? '@所有人' : '@all';
  }
  /* loopnight110: this picker listed EVERY active bot unfiltered
     (typing '@xyz' still showed the whole roster), Enter sent the
     half-typed '@xyz' instead of picking, arrows did nothing,
     inactive/excluded members vanished (main chat greys them; an
     excluded member was even offered here while the router drops
     excluded members silently to the commander), a name with a
     space closed the picker at the space, '请@小明' (no space, the
     normal Chinese form) never opened it, and the fullwidth '＠'
     never opened it either. Mirror the main composer: filter by
     the typed query, keyboard walk skips greyed rows, Enter/Tab
     pick, no selectable row lets Enter send the plain text. */
  var mentionState110 = null; // { rows:[{label,token,off,badge,desc}], active }
  /* loop132: group mention search was lowercase-only while main
     chat folds — "cafe" missed "@café", fullwidth missed all.
     Same fold copy as every other search surface. */
  function foldSearch132(s) {
    return String(s || '').toLowerCase()
      .normalize('NFKD').replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g, '')
      .replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe')
      .replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l').replace(/þ/g, 'th')
      .replace(/ı/g, 'i').replace(/ŋ/g, 'n').replace(/ħ/g, 'h').replace(/ŧ/g, 't')
      .replace(/ƒ/g, 'f').replace(/ə/g, 'e');
  }
  function mentionRows110(query) {
    var q = foldSearch132(String(query || ''));
    var rows = [];
    var all = allToken();
    if (!q || foldSearch132(all).indexOf(q) !== -1 || 'all'.indexOf(q) !== -1 || '所有人'.indexOf(q) !== -1) {
      rows.push({ label: all, token: all, off: false, badge: '', desc: '' });
    }
    var members = view ? view.members.filter(function (m) { return m.kind === 'bot' || m.kind === 'external'; }) : [];
    members.forEach(function (m) {
      if (q && foldSearch132(m.name || '').indexOf(q) === -1
        && foldSearch132(m.mentionName || '').indexOf(q) === -1) return;
      /* loop103: same-name/reserved members carry a mentionName
         alias (name·refTail) — the token picks exactly one, and
         the badge shows the ref tail so rows are distinguishable. */
      var alias103 = m.mentionName && m.mentionName !== m.name;
      rows.push({
        label: '@' + (m.mentionName || m.name), token: '@' + (m.mentionName || m.name),
        off: m.status !== 'active' || m.role === 'excluded',
        badge: alias103 ? ('…' + String(m.ref || '').slice(-6)) : (m.kind === 'external' ? 'A2A' : ''),
        desc: m.description || m.routingDescription || '',
      });
    });
    rows.sort(function (a, b) { return (a.off ? 1 : 0) - (b.off ? 1 : 0); });
    return rows;
  }
  function closeMentions() { mentionState110 = null; mentionsBox.hidden = true; mentionsBox.innerHTML = ''; if (input) input.removeAttribute('aria-activedescendant'); } /* loop90 */
  function renderMentions110() {
    if (!mentionState110) return;
    mentionsBox.innerHTML = '';
    var rows = mentionState110.rows;
    if (!rows.length) mentionsBox.appendChild(el('div', 'mention-none', S.mentionNoCandidates || 'No such person'));
    rows.forEach(function (r, i) {
      var b = el('button', 'bwg-mention' + (i === mentionState110.active ? ' is-active' : '') + (r.off ? ' is-off' : ''));
      b.setAttribute('role', 'option');
      b.id = 'bwGroupMentionOpt' + i; /* loop90 */
      b.setAttribute('aria-selected', i === mentionState110.active ? 'true' : 'false'); /* loop90 */
      if (r.off) b.setAttribute('aria-disabled', 'true');
      b.appendChild(el('span', 'mention-name', r.label));
      if (r.badge) b.appendChild(el('span', 'mention-badge', r.badge));
      if (r.off) b.appendChild(el('span', 'mention-badge is-off', '○'));
      if (r.desc) b.appendChild(el('span', 'mention-desc', r.desc));
      b.addEventListener('mousedown', function (ev) { ev.preventDefault(); if (!r.off) insertMention(r.token); });
      mentionsBox.appendChild(b);
    });
    mentionsBox.hidden = false;
    if (mentionState110.active >= 0 && rows[mentionState110.active]) input.setAttribute('aria-activedescendant', 'bwGroupMentionOpt' + mentionState110.active); /* loop90 */
    else input.removeAttribute('aria-activedescendant');
    var act = mentionsBox.querySelector('.bwg-mention.is-active');
    if (act && act.scrollIntoView) { try { act.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
  }
  function openMentions(query) {
    var rows = mentionRows110(query);
    var active = -1;
    for (var i = 0; i < rows.length; i++) if (!rows[i].off) { active = i; break; }
    mentionState110 = { rows: rows, active: active };
    renderMentions110();
  }
  function insertMention(token) {
    var v = input.value;
    var caret = input.selectionStart == null ? v.length : input.selectionStart;
    var upto = v.slice(0, caret);
    var at = Math.max(upto.lastIndexOf('@'), upto.lastIndexOf('＠')); /* loopnight110 */
    // loopnight3: keep the tail after the caret — picking a
    // mention mid-sentence used to swallow everything after '@'.
    var head = at >= 0 ? upto.slice(0, at) : upto;
    var tail = v.slice(caret).replace(/^\s+/, '');
    input.value = head + token + ' ' + tail;
    if (draft102) draft102.save(); /* loopnight102: programmatic insert */
    closeMentions();
    input.focus();
    var pos = (head + token + ' ').length;
    try { input.setSelectionRange(pos, pos); } catch (e) {}
  }
  /* loopnight53: '@' + pinyin opened/flickered the mention picker
     mid-composition (main composer held its panels in loopnight46);
     compositionend re-evaluates on the committed text. */
  var imeComposing112 = false, imeEndedAt112 = 0; /* loop112 */
  input.addEventListener('compositionstart', function () { imeComposing112 = true; });
  input.addEventListener('compositionend', function () { imeComposing112 = false; imeEndedAt112 = Date.now(); input.dispatchEvent(new Event('input', { bubbles: true })); });
  input.addEventListener('input', function (ev) {
    if (ev && ev.isComposing) { input.style.height = 'auto'; input.style.height = Math.min(140, input.scrollHeight) + 'px'; return; }
    var v = input.value;
    var caret = input.selectionStart == null ? v.length : input.selectionStart;
    var upto = v.slice(0, caret);
    /* loopnight110: last '@'/'＠' at a non-ASCII-glued boundary;
       a query with spaces stays open only while some roster name
       (or @all/@所有人) still starts with it — typing the task
       after a hand-typed name closes the picker instead of
       filtering to an empty box that eats Enter. */
    var at = Math.max(upto.lastIndexOf('@'), upto.lastIndexOf('＠'));
    var query = at >= 0 ? upto.slice(at + 1) : '';
    var open = at >= 0 && query.length <= 40 && !/\n/.test(query)
      && (at === 0 || !/[\w@＠.\/]/.test(upto[at - 1]));
    if (open && /\s/.test(query)) {
      var ql = foldSearch132(query);
      open = mentionRows110('').some(function (r) {
        return foldSearch132(r.label.slice(1)).indexOf(ql) === 0;
      });
    }
    if (open) openMentions(query); else closeMentions();
    input.style.height = 'auto';
    input.style.height = Math.min(140, input.scrollHeight) + 'px';
  });
  document.addEventListener('mousedown', function (ev) {
    if (!mentionState110) return;
    if (!mentionsBox.contains(ev.target) && ev.target !== input) closeMentions();
  });
  input.addEventListener('keydown', function (ev) {
    if (ev.isComposing || imeComposing112 || ev.keyCode === 229) return; /* loopnight46: Esc/Enter cancel composition first */
    /* loop112: held-Enter repeat + Safari plain-Enter re-fire,
       main-composer grammar (see agent-chat.js). */
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.altKey && ev.repeat) { ev.preventDefault(); return; }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey
        && Date.now() - imeEndedAt112 < 500) { ev.preventDefault(); return; }
    if (ev.key === 'Enter' && ev.altKey && !ev.ctrlKey && !ev.metaKey) { /* loop112: Alt+Enter newline, main mirror */
      ev.preventDefault();
      var aS112 = input.selectionStart == null ? input.value.length : input.selectionStart;
      var aE112 = input.selectionEnd == null ? aS112 : input.selectionEnd;
      if (!document.execCommand('insertText', false, '\n')) input.setRangeText('\n', aS112, aE112, 'end'); /* undo stack kept */
      input.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (mentionState110) {
      var st = mentionState110;
      var selectable = st.active >= 0 && st.rows[st.active] && !st.rows[st.active].off;
      if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && selectable) {
        ev.preventDefault();
        var step = ev.key === 'ArrowDown' ? 1 : -1, next = st.active;
        for (var k = 0; k < st.rows.length; k++) {
          next = (next + step + st.rows.length) % st.rows.length;
          if (!st.rows[next].off) break;
        }
        st.active = next; renderMentions110(); return;
      }
      if ((ev.key === 'Enter' && !ev.shiftKey && !ev.altKey) /* loop112 */
          || (ev.key === 'Tab' && !ev.shiftKey && !ev.ctrlKey && !ev.metaKey && !ev.altKey)) {
        if (selectable) { ev.preventDefault(); insertMention(st.rows[st.active].token); return; }
        closeMentions(); /* nothing pickable: Enter sends the plain text, Tab moves focus */
        if (ev.key === 'Tab') return;
      }
      if (ev.key === 'Escape') { ev.preventDefault(); closeMentions(); return; }
    }
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.altKey) { ev.preventDefault(); send(); } /* loop112 */
  });
  sendBtn.addEventListener('click', send);
  /* loopnight107: this composer had NO queue — a sending latch
     silently swallowed every follow-up typed during a weak-net
     flight (up to the 60s deadline), an offline send just toasted
     "failed" and waited for a manual resend, and that resend could
     duplicate the message + its @dispatch (no idempotency key).
     Main chat has had a persisted queue since queue1; mirror it:
     one persisted outbox per account, strict FIFO, a nonce naming
     each send across retries (server dedupes), transient failures
     auto-retry with backoff, offline items wait for the online
     event without burning attempts, and only an exhausted or
     server-refused head parks as failed with one retry + delete. */
  var OUTBOX_KEY107 = 'bw-bwg-outbox@u' + (window.BW_USER || 'anon');
  var outbox107 = [];
  try {
    var raw107 = JSON.parse(localStorage.getItem(OUTBOX_KEY107) || '[]');
    if (Array.isArray(raw107)) outbox107 = raw107.filter(function (x) { return x && x.id && typeof x.text === 'string' && x.text; })
      .map(function (x) { return { id: String(x.id), text: x.text, at: x.at || Date.now(), attempts: x.attempts || 0, state: x.state === 'failed' ? 'failed' : 'queued', retryAt: 0, gid: x.gid || null }; });
  } catch (e) { outbox107 = []; }
  function persistOutbox107() {
    try { localStorage.setItem(OUTBOX_KEY107, JSON.stringify(outbox107)); return true; } catch (e) { return false; }
  }
  var queueBar107 = el('div', 'queue-bar bwg-queue');
  queueBar107.hidden = true;
  queueBar107.setAttribute('aria-live', 'polite');
  var composer107 = pane.querySelector('.bwg-composer');
  if (composer107) pane.insertBefore(queueBar107, composer107); else pane.appendChild(queueBar107);
  var outboxDraining107 = false, outboxTimer107 = 0, outboxSendingId107 = '';
  function outboxLabel107(q, blocked154) {
    if (q.id === outboxSendingId107) return S.qStateSending || 'Sending'; /* loop154: was plain Queued in flight */
    if (q.state === 'failed') return S.qStateFailed || 'Not sent — retry available';
    if (blocked154 && q.state === 'queued') return S.qStatePaused || 'Paused'; /* loop154: strict FIFO behind a failed head */
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return S.qOfflineQueued || 'Saved on this device — sends when back online';
    if (q.retryAt && q.retryAt > Date.now()) return tpl(S.sfBusyQueued || 'Queued — retrying automatically in {s}s', { s: Math.max(1, Math.ceil((q.retryAt - Date.now()) / 1000)) });
    return S.queuedLbl || 'Queued';
  }
  function renderOutbox107() {
    queueBar107.innerHTML = '';
    queueBar107.hidden = !outbox107.length;
    if (!outbox107.length) return;
    queueBar107.appendChild(el('span', 'q-lbl', (S.queuedLbl || 'Queued') + ' · ' + outbox107.length));
    var blocked154 = !!(outbox107[0] && outbox107[0].state === 'failed');
    outbox107.forEach(function (q) {
      var chip = el('span', 'q-chip q-' + q.state);
      chip.appendChild(el('span', 'q-state', outboxLabel107(q, blocked154 && q !== outbox107[0])));
      var label = bwCut(q.text, 28);
      var qt = el('span', 'q-t', label); qt.title = q.text;
      chip.appendChild(qt);
      /* loop154: tagged for a dissolved/recreated room — Retry can
         never land it (drain re-parks it); delete is the honest exit. */
      var roomGone154 = !!(q.gid && view && view.group && view.group.id !== q.gid);
      if (q.state === 'failed' && !roomGone154) {
        var rb = el('button', 'q-retry', S.retryB || 'Retry'); rb.type = 'button';
        rb.addEventListener('click', function () { q.state = 'queued'; q.attempts = 0; q.retryAt = 0; persistOutbox107(); renderOutbox107(); drainOutbox107(); });
        chip.appendChild(rb);
      }
      if (q.id === outboxSendingId107) { queueBar107.appendChild(chip); return; } /* in flight: no delete under a landing send */
      var x = el('button', 'q-del', '✕'); x.type = 'button';
      x.setAttribute('aria-label', (S.p1MemDelete || 'Delete') + '：' + label);
      x.addEventListener('click', function () {
        outbox107 = outbox107.filter(function (y) { return y.id !== q.id; });
        persistOutbox107(); renderOutbox107(); drainOutbox107();
      });
      chip.appendChild(x);
      queueBar107.appendChild(chip);
    });
  }
  function scheduleOutbox107() {
    if (outboxTimer107) { clearTimeout(outboxTimer107); outboxTimer107 = 0; }
    var head = outbox107[0];
    if (!head || head.state === 'failed' || !head.retryAt) return;
    var wait = Math.min(120000, Math.max(0, head.retryAt - Date.now()));
    outboxTimer107 = setTimeout(function () { outboxTimer107 = 0; drainOutbox107(); }, wait);
  }
  /* loop154: queue prompts carry the working action (loop153 mirror). */
  function focusQueue154() {
    queueBar107.scrollIntoView({ block: 'nearest' });
    var b = queueBar107.querySelector('.q-retry, .q-del');
    if (b) b.focus({ preventScroll: true });
  }
  function retryHead154() {
    var head = outbox107[0];
    if (!head || head.state !== 'failed') { focusQueue154(); return; }
    head.state = 'queued'; head.attempts = 0; head.retryAt = 0;
    persistOutbox107(); renderOutbox107(); drainOutbox107();
  }
  function qSaveErr154() {
    toast(S.qSaveFailed || 'Could not save this message on this device. Your draft is kept.',
      { err: true, timeout: 8000, actionLabel: S.storageManage || 'Device storage',
        onAction: function () { if (window.BwStorageSheet) BwStorageSheet(); else focusQueue154(); } });
  }
  async function drainOutbox107(afterLoad130) {
    if (outboxDraining107) return;
    var head = outbox107[0];
    if (!head || head.state === 'failed') { renderOutbox107(); return; }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { renderOutbox107(); return; }
    if (head.retryAt && head.retryAt > Date.now()) { renderOutbox107(); scheduleOutbox107(); return; }
    if (head.gid && !view && !afterLoad130) {
      /* loop130: boot drain raced loadGroup — learn which room
         exists before sending a tagged message anywhere. One
         load attempt per drain chain; still no room = dissolved. */
      loadGroup().then(function () { drainOutbox107(true); }, function () { /* offline: wake/online re-drains */ });
      return;
    }
    if (head.gid && (!view || !view.group || view.group.id !== head.gid)) {
      head.state = 'failed'; head.retryAt = 0;
      persistOutbox107(); renderOutbox107();
      /* loop154: room is gone — say so, land on the chip to delete it */
      toast(S.branchOriginGone || 'The original conversation no longer exists', { err: true, timeout: 8000, actionLabel: S.retryB || 'Retry', onAction: focusQueue154 });
      return;
    }
    outboxDraining107 = true; outboxSendingId107 = head.id; renderOutbox107();
    try {
      await api('/agent/hosted/group/messages', { method: 'POST', body: { text: head.text, clientNonce: head.id } });
      outbox107 = outbox107.filter(function (y) { return y.id !== head.id; });
      persistOutbox107(); renderOutbox107();
      if (openState) { await refresh(true); flow.scrollTop = flow.scrollHeight; }
    } catch (e) {
      var st = e && e.status;
      var transient = !st || st === 408 || st === 429 || (st >= 500 && st <= 599);
      head.attempts = (head.attempts || 0) + 1;
      if (transient && head.attempts < 5) {
        head.retryAt = Date.now() + [2000, 5000, 15000, 30000][Math.min(3, head.attempts - 1)];
      } else {
        head.state = 'failed'; head.retryAt = 0;
        toast(S.grpSendFailed || 'Failed to send', { err: true, timeout: 8000, actionLabel: S.retryB || 'Retry', onAction: retryHead154 }); /* loop154 */
      }
      persistOutbox107(); renderOutbox107(); scheduleOutbox107();
    } finally {
      outboxDraining107 = false; outboxSendingId107 = ''; renderOutbox107();
    }
    if (outbox107.length && outbox107[0].state !== 'failed' && !(outbox107[0].retryAt > Date.now())) drainOutbox107();
  }
  function send() {
    var text = (input.value || '').trim();
    if (!text) return;
    if (outbox107.length >= 10) {
      toast(S.qOutboxFull || 'Queue is full — wait for these to send, then try again. This one was not saved.', { err: true, timeout: 8000, actionLabel: S.retryB || 'Retry', onAction: focusQueue154 }); /* loop154 */
      return; /* draft stays in the composer, nothing silently dropped */
    }
    var nonce = '';
    try { var a = new Uint8Array(12); crypto.getRandomValues(a); nonce = Array.prototype.map.call(a, function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); }
    catch (e) { nonce = 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
    /* loop130: tag the room the message was written for — after a
       dissolve+recreate the old queue must not send into the new
       room (stale task under new rules, loopnight28 mirror). */
    outbox107.push({ id: nonce, text: text, at: Date.now(), attempts: 0, state: 'queued', retryAt: 0, gid: view && view.group ? view.group.id : null });
    if (!persistOutbox107()) {
      outbox107.pop();
      qSaveErr154(); /* loop154 */
      return;
    }
    if (input.value.trim() === text) { input.value = ''; input.style.height = 'auto'; if (draft102) draft102.clear(); }
    closeMentions();
    renderOutbox107();
    drainOutbox107();
  }
  renderOutbox107();
  drainOutbox107(); /* a queue left by a reload/close resumes itself */

  /* ---------------- member panel / settings drawer ---------------- */
  function renderDrawer() {
    if (!view) return;
    // loopnight3: a settings save / poll re-render rebuilt the
    // drawer and wiped unsaved name/rules/budget drafts. Capture
    // and restore them when they differ from the server values.
    var draftName = null, draftRules = null, draftBudget = null;
    var oldIns = drawer.querySelectorAll('input, textarea');
    if (oldIns.length >= 3) {
      if (oldIns[0].value !== view.group.name) draftName = oldIns[0].value;
      if (oldIns[1].value !== (view.group.rulesText || '')) draftRules = oldIns[1].value;
      if (String(oldIns[2].value) !== String(view.group.chainBudgetCredits)) draftBudget = oldIns[2].value;
    }
    drawer.innerHTML = '';
    var g = view.group;
    var head = el('div', 'bwg-drawer-hd');
    head.appendChild(el('b', null, S.grpPanel || 'Group settings'));
    var close = el('button', 'icon-b', '×');
    close.type = 'button';
    close.setAttribute('aria-label', S.closeB || 'Close'); /* loopnight59: lone × with no name; every other drawer labels it */
    close.addEventListener('click', closeDrawer66); /* loopnight66 */
    head.appendChild(close);
    drawer.appendChild(head);
    drawer.appendChild(el('p', 'bwg-guide', S.grpGuideLine || ''));

    // Name
    drawer.appendChild(el('label', 'bwg-lab', S.grpName || 'Group name'));
    var nameIn = el('input', 'bwg-in');
    nameIn.type = 'text'; nameIn.value = draftName != null ? draftName : g.name; nameIn.maxLength = 40;
    nameIn.setAttribute('aria-label', S.grpName || 'Group name'); /* loopnight59: label element was not associated */
    drawer.appendChild(nameIn);
    var nameBtn = el('button', 'btn', S.grpSave || 'Save');
    nameBtn.type = 'button';
    nameBtn.addEventListener('click', async function () {
      if (!nameIn.value.trim()) { toast(S.editEmptyText || 'This cannot be empty — nothing was saved.', { err: true, timeout: 8000 } /* loop148 */); nameIn.focus(); return; } /* loopnight98: was generic Failed */
      if (nameBtn.disabled) return; nameBtn.disabled = true; /* loopnight77 */
      try { await saveSettings({ name: nameIn.value }); } finally { nameBtn.disabled = false; }
    });
    drawer.appendChild(nameBtn);

    // Rules
    drawer.appendChild(el('label', 'bwg-lab', (S.grpRules || 'Group rules') + ' · ' + tpl(S.grpRulesVersion, { v: g.rulesVersion })));
    var rulesIn = el('textarea', 'bwg-in bwg-rules');
    rulesIn.value = draftRules != null ? draftRules : (g.rulesText || ''); rulesIn.rows = 5; rulesIn.maxLength = 1000;
    rulesIn.setAttribute('aria-label', S.grpRules || 'Group rules'); /* loopnight59 */
    drawer.appendChild(rulesIn);
    if (window.BwUi && BwUi.charCount88) BwUi.charCount88(rulesIn); /* loop88 */
    var rulesBtn = el('button', 'btn', S.grpRulesSave || 'Save rules');
    rulesBtn.type = 'button';
    rulesBtn.addEventListener('click', async function () {
      if (rulesBtn.disabled) return; rulesBtn.disabled = true; /* loopnight77 */
      try { await saveSettings({ rulesText: rulesIn.value }); } finally { rulesBtn.disabled = false; }
    });
    drawer.appendChild(rulesBtn);

    // Duty toggle
    var dutyRow = el('div', 'bwg-duty');
    var dutyTx = el('span', null);
    dutyTx.appendChild(el('b', null, S.grpDuty || 'Duty replies'));
    dutyTx.appendChild(el('small', null, S.grpDutyHint || ''));
    dutyRow.appendChild(dutyTx);
    var dutyBtn = el('button', 'bwg-switch' + (g.dutyDefaultEnabled ? ' on' : ''), g.dutyDefaultEnabled ? (S.wakeOn || 'On') : (S.wakeOff || 'Off'));
    dutyBtn.type = 'button';
    /* loopnight59: On/Off text alone did not say what it toggles. */
    dutyBtn.setAttribute('aria-pressed', g.dutyDefaultEnabled ? 'true' : 'false');
    dutyBtn.setAttribute('aria-label', S.grpDuty || 'Duty replies');
    dutyBtn.addEventListener('click', async function () {
      /* loopnight77: g only updates when the PATCH lands, so a
         rapid double-tap sent the same !g twice — toggling twice
         in intent, once in effect. Disable in flight. */
      if (dutyBtn.disabled) return; dutyBtn.disabled = true;
      try { await saveSettings({ dutyDefaultEnabled: !g.dutyDefaultEnabled }); } finally { dutyBtn.disabled = false; }
    });
    dutyRow.appendChild(dutyBtn);
    drawer.appendChild(dutyRow);

    // Chain budget (owner-editable group setting, user ruling
    // 2026-11-28: default 25 credits/chain, range 1–200, the reset
    // button restores the default by clearing the override).
    drawer.appendChild(el('label', 'bwg-lab', S.grpChainBudget || 'Group collaboration allowance'));
    var budgetIn = el('input', 'bwg-in');
    budgetIn.type = 'number'; budgetIn.min = '1'; budgetIn.max = '200'; budgetIn.step = '1'; budgetIn.inputMode = 'numeric'; /* loopnight61 */
    budgetIn.value = draftBudget != null ? draftBudget : g.chainBudgetCredits;
    budgetIn.setAttribute('aria-label', S.grpChainBudget || 'Group collaboration allowance'); /* loopnight59 */
    drawer.appendChild(budgetIn);
    drawer.appendChild(el('p', 'bwg-hint', tpl(S.grpChainBudgetHint, { min: 1, max: 200, def: g.chainBudgetDefault })));
    var budgetBtn = el('button', 'btn', S.grpSave || 'Save');
    budgetBtn.type = 'button';
    budgetBtn.addEventListener('click', async function () {
      var n = Number(budgetIn.value);
      if (!Number.isInteger(n) || n < 1 || n > 200) { budgetIn.focus(); return; }
      if (budgetBtn.disabled) return; budgetBtn.disabled = true; /* loopnight77 */
      try { await saveSettings({ chainBudgetCredits: n }); } finally { budgetBtn.disabled = false; }
    });
    drawer.appendChild(budgetBtn);
    if (g.chainBudgetCustomized) {
      var budgetReset = el('button', 'btn bwg-mini', S.grpChainBudgetReset || 'Reset to default');
      budgetReset.type = 'button';
      budgetReset.addEventListener('click', async function () {
        if (budgetReset.disabled) return; budgetReset.disabled = true; /* loopnight77 */
        try { await saveSettings({ chainBudgetCredits: null }); } finally { budgetReset.disabled = false; }
      });
      drawer.appendChild(budgetReset);
    }

    if (g.commander && g.commander.vacant) {
      drawer.appendChild(el('p', 'bwg-warn', S.grpCommanderVacant || ''));
    }

    // Members (loop98: counted members only — left/disabled/
    // unreachable/excluded rows are not members and not listed here;
    // candidates below are how someone joins, explicitly).
    drawer.appendChild(el('h3', 'bwg-h', (S.grpMembers || 'Members') + ' · ' + countedMembers98().length));
    countedMembers98().forEach(function (m) {
      var row = el('div', 'bwg-member');
      row.style.flexWrap = 'wrap'; /* loop98 */
      var tx = el('span', 'bwg-member-tx');
      tx.style.flex = '1 1 110px'; /* loop98: name keeps a readable column, buttons wrap */
      tx.appendChild(el('b', null, m.name));
      var sub = '';
      if (m.kind === 'owner') sub = S.grpOwner || 'Owner';
      else if (m.kind === 'external') sub = m.description || (S.grpExternalHint || 'External A2A partner');
      else if (m.routingDescription) sub = m.routingDescription;
      if (m.mentionName && m.mentionName !== m.name) sub = '…' + String(m.ref || '').slice(-6) + (sub ? ' · ' + sub : ''); /* loop103 */
      if (m.status === 'left') sub += (sub ? ' · ' : '') + (S.grpLeftTag || 'Left');
      if (m.status === 'disabled') sub += (sub ? ' · ' : '') + (S.grpDisabledTag || 'Disabled');
      // loopnight5: unreachable (enabled but its card/endpoint is
      // failing) is not "disabled" — say so, and offer no add-back
      // button that cannot fix reachability.
      if (m.status === 'unreachable') sub += (sub ? ' · ' : '') + (S.grpUnreachableTag || 'Unreachable');
      tx.appendChild(el('small', null, sub));
      row.appendChild(tx);
      var isCommander = g.commanderMemberId && Number(g.commanderMemberId) === Number(m.id);
      if (isCommander) row.appendChild(el('span', 'bwg-tag', S.grpCommander || 'Commander'));
      if (m.kind === 'external') row.appendChild(el('span', 'bwg-tag', S.grpExternalTag || 'External'));
      if (m.kind === 'bot' || m.kind === 'external') {
        var rm = el('button', 'btn bwg-mini', S.grpRemove || 'Remove');
        rm.type = 'button';
        rm.addEventListener('click', async function () {
          if (rm.disabled) return; rm.disabled = true; /* loopnight44 */
          try {
            refreshSeq++; /* loop130: invalidate in-flight poll paint */
            await api('/agent/hosted/group/members/' + m.id, { method: 'PATCH', body: m.kind === 'external'
              ? (m.status === 'active' ? { status: 'disabled', role: 'excluded' } : { status: 'active', role: 'member' })
              : { status: m.status === 'active' ? 'disabled' : 'active' } });
            await loadGroup(); renderDrawer(); await refresh(true);
          } catch (e) { rm.disabled = false; toast(S.grpSendFailed || 'Failed', { err: true } /* loop148 */); }
        });
        row.appendChild(rm);
      }
      if (m.kind === 'bot' && m.status === 'active') {
        var act = el('button', 'btn bwg-mini', isCommander ? (S.grpRevoke || 'Remove commander') : (S.grpAppoint || 'Make commander'));
        act.type = 'button';
        act.addEventListener('click', async function () {
          if (act.disabled) return; act.disabled = true; /* loopnight44 */
          try {
            var v = await api('/agent/hosted/group/commander', { method: 'POST', body: { memberId: isCommander ? null : m.id } });
            refreshSeq++; /* loop130 */
            view = v; renderSlot(); renderDrawer(); await refresh(true);
          } catch (e) { act.disabled = false; toast(S.grpSendFailed || 'Failed', { err: true } /* loop148 */); }
        });
        row.appendChild(act);
      }
      drawer.appendChild(row);
    });

    // Add members (loop98): candidates not in the group, one
    // explicit tap each — new bots never drift in on their own.
    drawer.appendChild(el('h3', 'bwg-h', S.grpAddMembers98 || 'Add members'));
    var addBox98 = el('div');
    drawer.appendChild(addBox98);
    var addSeq109 = 0; /* loop109: slow-retry supersede guard */
    var loadAdd102 = function () {
    var myAddSeq109 = ++addSeq109;
    candLoad109(addBox98, loadAdd102); /* loop109: skeleton + slow retry */
    api('/agent/hosted/group/candidates').then(function (j) {
      if (!document.contains(addBox98) || myAddSeq109 !== addSeq109) return;
      addBox98.innerHTML = '';
      var all98 = dedupeCandidates102((j && j.candidates) || []);
      var rest98 = all98.filter(function (c) { return !c.inGroup; });
      var counts102 = nameCounts102(all98);
      if (!rest98.length) addBox98.appendChild(el('p', 'bwg-hint',
        all98.length ? (S.grpAllInGroup98 || '') : (S.grpNoCandidates98 || '')));
      rest98.forEach(function (c) {
        var row98 = el('div', 'bwg-member'); row98.style.minHeight = '48px';
        var tx98 = el('span', 'bwg-member-tx');
        tx98.appendChild(el('b', null, c.name));
        var sub102 = candidateSub102(c, counts102);
        if (sub102) tx98.appendChild(el('small', null, sub102));
        row98.appendChild(tx98);
        if (c.kind === 'external') row98.appendChild(el('span', 'bwg-tag', S.grpExternalTag || 'External'));
        var add98 = el('button', 'btn bwg-mini', S.grpAddToGroup98 || 'Add to group'); add98.type = 'button';
        add98.style.minHeight = '48px';
        add98.addEventListener('click', async function () {
          if (add98.disabled) return; add98.disabled = true;
          try {
            view = await api('/agent/hosted/group/members', { method: 'POST', body: { kind: c.kind, ref: c.ref } });
            refreshSeq++; renderSlot(); renderDrawer(); renderHead(); await refresh(true);
          } catch (e) { add98.disabled = false; toast(S.grpSendFailed || 'Failed', { err: true }); }
        });
        row98.appendChild(add98);
        addBox98.appendChild(row98);
      });
    }).catch(function () {
      if (!document.contains(addBox98) || myAddSeq109 !== addSeq109) return;
      addBox98.innerHTML = '';
      addBox98.appendChild(el('p', 'bwg-hint', S.grpLoadFailed || S.p1LoadFail || 'Could not load.'));
      var retry102 = el('button', 'btn bwg-mini', S.retryB || 'Retry'); retry102.type = 'button';
      retry102.style.minHeight = '48px';
      retry102.addEventListener('click', function () { loadAdd102(); }); /* loop109: loader repaints skeleton */
      addBox98.appendChild(retry102);
    });
    };
    loadAdd102();

    // Dissolve (owner): two-step confirm with consequence text.
    drawer.appendChild(el('h3', 'bwg-h', S.grpDissolve || 'Dissolve group'));
    drawer.appendChild(el('p', 'bwg-hint', (S.grpLeaveNote || '') + ' ' + (S.grpDissolveWarn || '')));
    var disBtn = el('button', 'btn bwg-danger', S.grpDissolve || 'Dissolve group');
    disBtn.type = 'button';
    var disArmed = false, disArmT = 0;
    disBtn.addEventListener('click', async function () {
      if (!disArmed) {
        disArmed = true;
        disBtn.textContent = S.grpDissolveConfirm || 'Confirm dissolve';
        /* loopnight91: armed forever — market uninstall / goal delete
           two-steps disarm after 3.5s; a dissolve left armed in an
           open drawer fired on a later stray tap. */
        clearTimeout(disArmT);
        disArmT = setTimeout(function () { disArmed = false; if (disBtn.isConnected) disBtn.textContent = S.grpDissolve || 'Dissolve group'; }, 3500);
        return;
      }
      clearTimeout(disArmT);
      /* loop159: failure used to leave the button armed forever
         (timer cleared, text stayed "Confirm dissolve") — a later
         stray tap dissolved with no fresh confirm. Disarm on
         failure; the toast retry is the explicit second step. */
      var disGid159 = view && view.group && view.group.id;
      var doDissolve159 = async function () {
        if (!view || !view.group || view.group.id !== disGid159) return; /* loop159: never dissolve a different, newer group */
        disBtn.disabled = true;
        try {
          await api('/agent/hosted/group/dissolve', { method: 'POST', body: {} });
          refreshSeq++; /* loop130: in-flight poll must not resurrect the room */
          view = null; messages = []; renderedSig = ''; expandedResults = {};
          closePane(); renderSlot();
        } catch (e) {
          disBtn.disabled = false; disArmed = false;
          if (disBtn.isConnected) disBtn.textContent = S.grpDissolve || 'Dissolve group';
          errRetry159(S.grpSendFailed || 'Failed', doDissolve159);
        }
      };
      doDissolve159();
    });
    drawer.appendChild(disBtn);

    // External AI/Agent invite: registered A2A partners auto-join
    // as external members (@ them; the commander delegates with
    // approval). Registration + credentials live in /connectors.
    drawer.appendChild(el('h3', 'bwg-h', S.grpExternalTag || 'External'));
    drawer.appendChild(el('p', 'bwg-hint', S.grpExternalHint || ''));
    var extLink = el('a', 'btn', S.grpConnectedAi || 'Connected AI');
    extLink.href = BASE + '/connectors';
    drawer.appendChild(extLink);

    // Connected AI (display only in P1)
    if (view.connectedAi && view.connectedAi.length) {
      drawer.appendChild(el('h3', 'bwg-h', S.grpConnectedAi || 'Connected AI'));
      drawer.appendChild(el('p', 'bwg-hint', S.grpConnectedAiHint || ''));
      view.connectedAi.forEach(function (a) {
        drawer.appendChild(el('div', 'bwg-member', a.name));
      });
    }
  }
  async function saveSettings(patch) {
    var gen159 = ++saveGen159; /* loop159: stale retry must not overwrite a newer save */
    try {
      var v = await api('/agent/hosted/group/settings', { method: 'PATCH', body: patch });
      refreshSeq++; /* loop130: a poll GET started before this save must not repaint the old value over it */
      view = v; renderSlot(); renderDrawer();
      renderHead();
      await refresh(true);
    } catch (e) {
      /* keep the drawer open with the draft intact, and say so;
         loop159: retry replays the captured patch (name/rules/
         duty/budget all funnel here). */
      errRetry159(S.grpSendFailed || 'Failed', function () {
        if (gen159 !== saveGen159) return Promise.resolve();
        return saveSettings(patch);
      });
    }
  }

  /* ---------------- boot ---------------- */
  renderSlotState('loading'); /* loop-continue B: entry visible from first paint, never silently absent */
  loadGroup().catch(function () { /* error row already painted by loadGroup */ });
  /* loopnext1: group may be created after boot (first bot ensure
     races boot); opening the sidebar re-checks at once instead of
     waiting for the 45s interval with the entry invisible. */
  var sideBtn = $('agSideBtn');
  if (sideBtn) sideBtn.addEventListener('click', function () {
    if (!view && !openState) loadGroup().catch(function () {});
  });
  // A group can be born while the page sits open (first bot created
  // in another tab, first external connection): re-check slowly
  // while there is no group yet.
  setInterval(function () {
    if (document.hidden || openState) return;
    /* loop131: with a group present and the pane closed, the
       waiting-approval badge froze while the page stayed open --
       the 45s recheck only ran while no group existed. Recheck
       either way; skip while focus sits in the slot because
       renderSlot rebuilds the row under the user's finger/key. */
    if (slot && slot.contains(document.activeElement)) return;
    loadGroup().catch(function () {});
  }, 45000);
  /* loopnight52: polls are hidden-guarded but nothing refreshed on
     return/reconnect, so a foregrounded group sat stale until the
     next (background-throttled) tick. Wake at once. */
  function wakeGroup() {
    if (document.hidden) return;
    drainOutbox107(); /* loopnight107: reconnect/foreground resumes the outbox */
    if (openState) refresh(false);
    else loadGroup().catch(function () {}); /* loop131: wake also settles the waiting badge */
  }
  document.addEventListener('visibilitychange', wakeGroup);
  window.addEventListener('online', wakeGroup);
  /* loopnight70: bfcache restore fires neither — wake there too. */
  window.addEventListener('pageshow', function (ev) { if (ev.persisted) wakeGroup(); });
})();
