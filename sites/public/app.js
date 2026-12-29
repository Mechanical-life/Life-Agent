// Site-group frontend: staggered entrance motion, header popovers (language/mobile menu), language switching, home live-card demo.
// Only transform/opacity are animated; with prefers-reduced-motion everything is shown directly.
(function () {
  /* loop150: ui.js-absent fallbacks shared by every surface
     (app.js loads before ui.js on all chrome pages). Image
     taps and text prompts were dead buttons without BwUi. */
  window.BwImgFallback150 = function (src, alt) {
    if (!src) return false;
    var old = document.getElementById('bwImgFb150'); if (old) old.remove();
    var prevFocus = document.activeElement;
    var ov = document.createElement('div'); ov.id = 'bwImgFb150';
    ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', alt || 'Preview');
    ov.style.cssText = 'position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box';
    var im = document.createElement('img'); im.alt = alt || ''; im.decoding = 'async';
    im.style.cssText = 'max-width:100%;max-height:100%;object-fit:contain;border-radius:12px';
    im.src = src;
    var x = document.createElement('button'); x.type = 'button'; x.textContent = '\u2715';
    x.setAttribute('aria-label', (window.BW_STRINGS || {}).closeB || 'Close');
    x.style.cssText = 'position:absolute;top:calc(12px + env(safe-area-inset-top,0px));inset-inline-end:12px;width:44px;height:44px;border-radius:50%;border:0;background:rgba(255,255,255,.16);color:#fff;font-size:18px;cursor:pointer';
    function close() { ov.remove(); document.removeEventListener('keydown', onKey, true); try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {} }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }
    x.addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey, true);
    ov.append(im, x);
    (document.body || document.documentElement).appendChild(ov);
    x.focus({ preventScroll: true });
    return true;
  };
  window.BwPromptFallback150 = function (opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var S = window.BW_STRINGS || {};
      var prevFocus = document.activeElement;
      var ov = document.createElement('div');
      ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
      ov.setAttribute('aria-label', opts.title || '');
      ov.style.cssText = 'position:fixed;inset:0;z-index:400;background:rgba(0,0,0,.45);display:flex;align-items:flex-end;justify-content:center;padding:16px;padding-bottom:calc(16px + env(safe-area-inset-bottom,0px));box-sizing:border-box';
      var card = document.createElement('div');
      card.style.cssText = 'width:100%;max-width:560px;background:var(--card,#fff);color:var(--ink,#111);border:1px solid var(--line,#ddd);border-radius:18px;padding:16px;box-sizing:border-box';
      var h = document.createElement('div'); h.textContent = opts.title || '';
      h.style.cssText = 'font-weight:700;margin-bottom:12px';
      var inp = document.createElement(opts.multiline ? 'textarea' : 'input');
      if (!opts.multiline) inp.type = 'text'; else inp.rows = 5;
      inp.value = opts.value || ''; inp.dir = 'auto';
      if (opts.readOnly) inp.readOnly = true; /* loop107: manual-copy prompt is not an editor */
      inp.setAttribute('aria-label', opts.title || '');
      inp.style.cssText = 'width:100%;box-sizing:border-box;min-height:44px;padding:10px 12px;border-radius:12px;border:1px solid var(--line,#ddd);background:var(--bg,#fff);color:inherit;font:inherit;resize:vertical';
      var row = document.createElement('div');
      row.style.cssText = 'display:flex;gap:10px;justify-content:flex-end;margin-top:14px';
      var no = document.createElement('button'); no.type = 'button';
      no.textContent = opts.cancelLabel || S.cancelB || 'Cancel';
      no.style.cssText = 'min-height:44px;padding:8px 16px;border-radius:12px;border:1px solid var(--line,#ddd);background:none;color:inherit;font:inherit;cursor:pointer';
      var ok = document.createElement('button'); ok.type = 'button';
      ok.textContent = opts.confirmLabel || S.saveB || S.confirmB || 'Save';
      ok.style.cssText = 'min-height:44px;padding:8px 16px;border-radius:12px;border:0;background:var(--accent,#2563eb);color:#fff;font:inherit;font-weight:700;cursor:pointer';
      if (opts.readOnly) ok.style.display = 'none'; /* loop107: nothing to save in a manual-copy prompt (after cssText, which would wipe it) */
      var done = false;
      function finish(v) { if (done) return; done = true; ov.remove(); document.removeEventListener('keydown', onKey, true); try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {} resolve(v); }
      function onKey(e) { if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); e.stopPropagation(); finish(null); } } /* loop169: prompt input composing */
      no.addEventListener('click', function () { finish(null); });
      ok.addEventListener('click', function () { finish(inp.value); });
      if (!opts.multiline) inp.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); finish(inp.value); } }); /* loop170: 229 mirror */
      ov.addEventListener('click', function (e) { if (e.target === ov) finish(null); });
      document.addEventListener('keydown', onKey, true);
      row.append(no, ok); card.append(h, inp, row); ov.appendChild(card);
      (document.body || document.documentElement).appendChild(ov);
      inp.focus({ preventScroll: true });
      /* loop107: manual-copy sheets elsewhere open pre-selected so the
         system copy menu works at once (long-press may be blocked);
         this prompt opened unselected and editable. */
      if (opts.selectAll) { try { inp.select(); inp.setSelectionRange(0, inp.value.length); } catch (e) {} }
    });
  };
  /* loop151: meter/compare/datetime/copy fallbacks. Normal
     path untouched: callers check BwUi first. */
  window.BwMeterFallback151 = function (host, segments, opts) {
    opts = opts || {}; if (!host) return null;
    segments = segments || [];
    var total = opts.total || segments.reduce(function (a, s) { return a + (Number(s.value) || 0); }, 0);
    host.innerHTML = ''; host.classList.add('bw-meter');
    var bar = document.createElement('div'); bar.className = 'bw-meter-bar';
    var legend = document.createElement('div'); legend.className = 'bw-meter-legend';
    var pcts = segments.map(function (s) { var v = Number(s.value) || 0; return v > 0 && total > 0 ? Math.max(2.5, v / total * 100) : 0; });
    var pctSum = pcts.reduce(function (a, x) { return a + x; }, 0);
    if (pctSum > 100) pcts = pcts.map(function (x) { return x * 100 / pctSum; });
    segments.forEach(function (s, si) {
      var v = Number(s.value) || 0; if (v <= 0) return;
      var seg = document.createElement('i'); seg.className = s.cls || 'seg-a';
      seg.style.width = pcts[si] + '%'; bar.appendChild(seg);
      var chip = document.createElement('span'); chip.className = 'bw-meter-chip';
      var dot = document.createElement('i'); dot.className = s.cls || 'seg-a'; chip.appendChild(dot);
      var lt = document.createElement('span'); lt.textContent = s.label || ''; chip.appendChild(lt);
      var lv = document.createElement('b'); lv.textContent = opts.fmt ? opts.fmt(v) : String(Math.round(v * 100) / 100); chip.appendChild(lv);
      legend.appendChild(chip);
    });
    host.appendChild(bar);
    if (!opts.noLegend) host.appendChild(legend);
    return host;
  };
  window.BwCompareFallback151 = function (host, o) {
    if (!host || !o) return null;
    var key = [o.before, o.after, o.beforeLabel || '', o.afterLabel || ''].join('\n');
    if (host._bwCmpFbKey151 === key && host.firstChild) return host;
    host._bwCmpFbKey151 = key;
    host.innerHTML = '';
    host.style.cssText = 'display:flex;gap:14px;align-items:flex-start;margin-top:8px';
    [[o.before, o.beforeLabel], [o.after, o.afterLabel]].forEach(function (side) {
      var fig = document.createElement('figure');
      fig.style.cssText = 'margin:0;text-align:center';
      var im = document.createElement('img'); im.alt = side[1] || ''; im.decoding = 'async'; im.draggable = false;
      im.style.cssText = 'width:72px;height:72px;object-fit:cover;border-radius:16px;display:block';
      im.addEventListener('error', function () { im.remove(); });
      im.src = side[0];
      var cap = document.createElement('figcaption'); cap.textContent = side[1] || '';
      cap.style.cssText = 'font-size:12px;color:var(--ink-2,#666);margin-top:4px';
      fig.append(im, cap); host.appendChild(fig);
    });
    return host;
  };
  window.BwDateTimeFallback151 = function (opts) {
    opts = opts || {};
    var inp = document.createElement('input');
    inp.type = opts.mode === 'time' ? 'time' : 'datetime-local';
    if (opts.className) inp.className = opts.className;
    if (opts.title) inp.setAttribute('aria-label', opts.title);
    if (opts.value) inp.value = opts.value;
    if (inp.type === 'datetime-local' && !opts.allowPast) { /* loop102: allowPast faces (overdue todo) got min=now */
      var d = new Date(), p2 = function (n) { return (n < 10 ? '0' : '') + n; };
      inp.min = d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + 'T' + p2(d.getHours()) + ':' + p2(d.getMinutes());
    }
    inp.style.minHeight = '44px';
    return inp;
  };
  window.BwCopyFallback151 = function (btn, text) {
    var S = window.BW_STRINGS || {};
    /* loop107 copy contract (same as ui/agent/mini faces): empty never
       toasts Copied over a stale/clobbered clipboard; a second tap
       inside the label window must not capture the Copied label as
       the one to restore (pages-apps fixed this in loopnight109, this
       fallback kept it); legacy copy is readOnly + explicit range +
       focus/selection restore; failure flashes copyFailed and opens
       the manual sheet/prompt pre-selected, never silent. */
    function flash107(txt) {
      if (!btn) return;
      if (!btn.dataset.orig107) btn.dataset.orig107 = btn.textContent;
      btn.textContent = txt;
      clearTimeout(btn._bwCopyT);
      btn._bwCopyT = setTimeout(function () {
        if (btn.isConnected && btn.dataset.orig107) { btn.textContent = btn.dataset.orig107; delete btn.dataset.orig107; }
      }, 1200);
    }
    function done() { flash107('\u2713 ' + (S.shareCopied || S.copied || 'Copied')); }
    function manual() {
      flash107(S.copyFailed || 'Copy failed');
      if (window.BwUi && BwUi.manualCopy) { BwUi.manualCopy(text); return; } /* loopcont16 */
      if (window.BwPromptFallback150) window.BwPromptFallback150({ title: S.manualCopyB || S.copy || 'Copy', value: text, multiline: true, readOnly: true, selectAll: true });
    }
    if (!String(text == null ? '' : text)) { flash107(S.copyFailed || 'Copy failed'); return; }
    function legacy() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.readOnly = true;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      var prevFocus = document.activeElement;
      var prevSel107 = null;
      try { var gs = window.getSelection(); if (gs && gs.rangeCount) prevSel107 = gs.getRangeAt(0).cloneRange(); } catch (e) {}
      document.body.appendChild(ta); ta.focus({ preventScroll: true }); ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {}
      try { if (prevSel107) { var gs2 = window.getSelection(); gs2.removeAllRanges(); gs2.addRange(prevSel107); } } catch (e) {}
      if (ok) done(); else manual();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, legacy);
    else legacy();
  };
  /* loopnight54: load-time snapshot; follow the OS setting live
     (theme already does via sysMq below). Entrance already played
     is unaffected; popovers/theme handover read the fresh value. */
  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduce = !!(reduceMq && reduceMq.matches);
  if (reduceMq) {
    var onReduceChange = function () { reduce = !!reduceMq.matches; };
    if (reduceMq.addEventListener) reduceMq.addEventListener('change', onReduceChange);
    else if (reduceMq.addListener) reduceMq.addListener(onReduceChange);
  }

  // —— T-94 page transitions: when a cross-document View Transition
  // carried this navigation, it already played the entrance motion —
  // flag it so the .bw-main keyframe stands down (never both). On
  // browsers without pagereveal/viewTransition nothing changes: the
  // keyframe alone provides the same 200ms fade+rise.
  /* loopnight55: desktop wheel over a FOCUSED type=number input
     (budget/price/qty/context fields) silently stepped its value
     while the user meant to scroll the page, and the wrong number
     then saved. Blur on wheel so the scroll continues and the
     value stands (settings-page behaviour in competitors). */
  document.addEventListener('wheel', function (e) {
    var t = e.target;
    if (t && t.tagName === 'INPUT' && t.type === 'number' && document.activeElement === t) t.blur();
  }, { passive: true });

  /* loopnight85: dropping a file/link anywhere on a chrome page
     (home/auth/account/shop/HQ/connectors/community/plugin) let
     the browser navigate away and open it, losing the form/order/
     draft on screen — only chat/DM/group had the loopnight11/53
     guard, and MiniApp guarded just its composer card. Swallow
     file drags page-wide here (chat's own handler still attaches
     on the composer: preventDefault does not stop propagation);
     link drags keep the native insert on editable targets, and a
     native file input keeps its drop-to-assign default. Internal
     drags (HQ provider reorder, text/plain) are untouched. */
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


  /* loopnight102: form-draft preservation mirror. The main composer
     (per-session draft) and the forum new-post editor kept drafts;
     every other form/composer lost typed text on reload, navigation,
     sheet close, or a server validation bounce — and the forum draft
     was deleted on submit, so an error return lost it anyway.
     One engine: forms opt in with data-bw-draft="<user-scoped key>";
     single fields via BwDraft.bind(el, key, {base}). Drafts live in
     localStorage (per origin, key carries the account id where the
     server knows it), expire after 30 days like composer drafts,
     and are cleared only on confirmed success — server forms get a
     bw_draft_clear cookie from the success handler, client composers
     call clear() after the send lands. A field is restored only
     while the server-rendered default still equals the base the
     draft started from, so a value changed on another device is
     never silently clobbered by a stale draft. Password/hidden/file
     and secret-looking fields are never drafted. */
  var BW_DRAFT_PREFIX = 'bw-draft2:';
  var BW_DRAFT_TTL = 30 * 24 * 3600 * 1000;
  var BW_DRAFT_CAP = 262144;
  function bwDraftRead(key) {
    try {
      var d = JSON.parse(localStorage.getItem(BW_DRAFT_PREFIX + key) || 'null');
      if (!d || typeof d !== 'object' || !d.at || Date.now() - d.at > BW_DRAFT_TTL) {
        if (d) localStorage.removeItem(BW_DRAFT_PREFIX + key);
        return null;
      }
      return d;
    } catch (e) { return null; }
  }
  function bwDraftWrite(key, data) {
    var raw;
    try { raw = JSON.stringify(data); } catch (e) { return false; }
    if (raw.length > BW_DRAFT_CAP) return false;
    try { localStorage.setItem(BW_DRAFT_PREFIX + key, raw); return true; } catch (e) {}
    /* quota: evict rebuildable display caches, retry once
       (loopnight50 forum-draft discipline, now shared) */
    try {
      for (var i = localStorage.length - 1; i >= 0; i--) {
        var k2 = localStorage.key(i);
        if (k2 && (k2.indexOf('bw-swr-v1:') === 0 || k2.indexOf('bw-swr-v2:') === 0 ||
                   k2.indexOf('bw-cap-v1:') === 0 || k2.indexOf('bw-ov-v1:') === 0)) localStorage.removeItem(k2);
      }
      localStorage.setItem(BW_DRAFT_PREFIX + key, raw); return true;
    } catch (e) { return false; }
  }
  function bwDraftClear(key) {
    try { localStorage.removeItem(BW_DRAFT_PREFIX + key); } catch (e) {}
  }
  /* Server success handlers set bw_draft_clear=<key> (readable cookie,
     10 min); consume it before any form on the landing page restores. */
  (function bwDraftConsumeClear() {
    try {
      var m = /(?:^|;\s*)bw_draft_clear=([^;]*)/.exec(document.cookie || '');
      if (!m) return;
      var key = decodeURIComponent(m[1]);
      if (key) bwDraftClear(key);
      document.cookie = 'bw_draft_clear=; Path=/; Max-Age=0; SameSite=Lax';
    } catch (e) {}
  })();
  function bwDraftFieldOk(el) {
    if (!el || !el.name || el.disabled || el.readOnly) return false;
    if (el.hasAttribute && el.hasAttribute('data-bw-draft-skip')) return false;
    var tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return !/pass|secret|token|api[_-]?key|otp|code/i.test(el.name);
    if (tag !== 'INPUT') return false;
    var type = String(el.type || 'text').toLowerCase();
    if (['text','search','email','url','tel','number','date','radio','checkbox'].indexOf(type) < 0) return false;
    if (/pass|secret|token|api[_-]?key|otp|code|card|cvc|cvv/i.test(el.name)) return false;
    var ac = String(el.getAttribute && el.getAttribute('autocomplete') || '');
    if (/one-time-code|cc-|current-password|new-password/i.test(ac)) return false;
    return true;
  }
  function bwDraftBindForm(form) {
    var key = form.getAttribute('data-bw-draft');
    if (!key || form._bwDraftBound) return;
    form._bwDraftBound = true;
    var fields = Array.prototype.filter.call(form.querySelectorAll('input,textarea,select'), bwDraftFieldOk);
    if (!fields.length) return;
    /* server-rendered defaults = the base this draft starts from */
    var base = {};
    fields.forEach(function (el) {
      if (el.type === 'radio') { if (el.checked) base[el.name] = el.value; }
      else if (el.type === 'checkbox') base[el.name] = el.checked ? '1' : '';
      else if (!(el.name in base)) base[el.name] = el.value;
    });
    var draft = bwDraftRead(key);
    if (!draft && form.hasAttribute('data-bw-draft-legacy')) {
      /* loopnight102: migrate the old forum-post draft shape {t,b} */
      try {
        var legacy = JSON.parse(localStorage.getItem(form.getAttribute('data-bw-draft-legacy')) || 'null');
        if (legacy && (legacy.t || legacy.b)) {
          draft = { at: Date.now(), base: base, fields: { title: legacy.t || '', body: legacy.b || '' } };
          bwDraftWrite(key, draft);
        }
        localStorage.removeItem(form.getAttribute('data-bw-draft-legacy'));
      } catch (e) {}
    }
    var restored = false;
    if (draft && draft.fields) {
      fields.forEach(function (el) {
        if (!(el.name in draft.fields)) return;
        /* only restore over the exact base the draft diverged from */
        if (String((draft.base || {})[el.name] == null ? '' : draft.base[el.name]) !== String(base[el.name] == null ? '' : base[el.name])) return;
        var v = draft.fields[el.name];
        if (el.type === 'radio') { if (el.value === v && !el.checked) { el.checked = true; restored = true; } }
        else if (el.type === 'checkbox') { var want = v === '1'; if (el.checked !== want) { el.checked = want; restored = true; } }
        else if (el.value !== v) { el.value = v; restored = true; }
      });
      /* draft identical to the rendered defaults = already saved */
      var same = Object.keys(draft.fields).every(function (n) {
        return String(draft.fields[n] == null ? '' : draft.fields[n]) === String(base[n] == null ? '' : base[n]);
      });
      if (same) bwDraftClear(key);
    }
    var note = form.querySelector('[data-draft-note]');
    var noteText = form.getAttribute('data-bw-draft-note') || '';
    var timer = null;
    function save() {
      if (!form.isConnected) return; /* loopnight102 */
      var out = {}, dirty = false;
      fields.forEach(function (el) {
        if (el.type === 'radio') { if (el.checked) out[el.name] = el.value; }
        else if (el.type === 'checkbox') out[el.name] = el.checked ? '1' : '';
        else if (!(el.name in out)) out[el.name] = el.value;
      });
      Object.keys(out).forEach(function (n) {
        if (String(out[n] == null ? '' : out[n]) !== String(base[n] == null ? '' : base[n])) dirty = true;
      });
      if (!dirty) { bwDraftClear(key); if (note) note.textContent = ''; return; }
      var ok = bwDraftWrite(key, { at: Date.now(), base: base, fields: out });
      if (note && noteText) note.textContent = ok ? noteText : (form.getAttribute('data-bw-draft-full') || '');
    }
    function queue() { clearTimeout(timer); timer = setTimeout(save, 400); }
    fields.forEach(function (el) {
      el.addEventListener('input', queue);
      el.addEventListener('change', queue);
    });
    /* flush on leave/submit: the draft must survive the bounce;
       success clears it via the bw_draft_clear cookie instead */
    form.addEventListener('submit', function () { clearTimeout(timer); save(); });
    window.addEventListener('pagehide', function () { clearTimeout(timer); save(); });
    if (restored) fields.forEach(function (el) {
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
      try { el.dispatchEvent(new Event('change', { bubbles: true })); } catch (e) {}
    });
  }
  function bwDraftBindField(el, key, opts) {
    if (!el || !key) return { clear: function () {}, save: function () {} };
    opts = opts || {};
    var base = opts.base != null ? String(opts.base) : String(el.value || '');
    var draft = bwDraftRead(key);
    if (draft && typeof draft.v === 'string' && draft.base === base && el.value !== draft.v) {
      el.value = draft.v;
      try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (e) {}
    }
    var timer = null;
    function save() {
      if (!el.isConnected) return; /* loopnight102: detached re-render twin */
      if (String(el.value || '') === base) { bwDraftClear(key); return; }
      bwDraftWrite(key, { at: Date.now(), base: base, v: String(el.value || '') });
    }
    function queue() { clearTimeout(timer); timer = setTimeout(save, 400); }
    el.addEventListener('input', queue);
    el.addEventListener('change', queue);
    window.addEventListener('pagehide', function () { clearTimeout(timer); save(); });
    return {
      save: function () { clearTimeout(timer); save(); },
      clear: function () { clearTimeout(timer); bwDraftClear(key); },
      setBase: function (v) { base = String(v == null ? '' : v); }
    };
  }
  window.BwDraft = {
    bind: bwDraftBindField,
    bindForm: bwDraftBindForm,
    clear: bwDraftClear,
    read: bwDraftRead
  };
  function bwDraftScan() {
    document.querySelectorAll('form[data-bw-draft]').forEach(bwDraftBindForm);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bwDraftScan);
  else bwDraftScan();

  /* loopnight88: server pages render timestamps as UTC text inside
     <time data-bw-ts> (src/bw-time.js); rewrite to the reader's local
     wall time here — app.js loads on every chrome page. Shape stays
     YYYY-MM-DD[ HH:MM] (same layout, local numbers); 'time' kind uses
     the locale clock like group chat (loopnight9/67). title carries
     the full local datetime. Idempotent; BwTs.rewrite(root) covers
     dynamically inserted nodes; pageshow covers bfcache restore. */
  function bwTsRewrite(root) {
    var scope = root && root.querySelectorAll ? root : document;
    scope.querySelectorAll('[data-bw-ts]:not([data-bw-ts-done])').forEach(function (n) {
      var ms = Number(n.getAttribute('data-bw-ts'));
      if (Math.abs(ms) >= 1e9 && Math.abs(ms) < 2e10) ms = ms * 1000; /* loop102: seconds-scale stamp read as 1970 */
      var d = new Date(ms);
      if (!ms || isNaN(d.getTime())) return;
      var p2 = function (x) { return (x < 10 ? '0' : '') + x; };
      var kind = n.getAttribute('data-bw-ts-fmt') || 'datetime';
      if (kind === 'time') {
        /* loopcont15: a bare clock time from another day read as today. */
        var lang15 = document.documentElement.lang || undefined;
        if (d.toDateString() === new Date().toDateString()) {
          n.textContent = d.toLocaleTimeString(lang15, { hour: '2-digit', minute: '2-digit' });
        } else {
          var o15 = { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' };
          if (d.getFullYear() !== new Date().getFullYear()) o15.year = 'numeric';
          n.textContent = d.toLocaleString(lang15, o15);
        }
      } else {
        /* loop80: date/datetime kinds painted the raw ISO shape
           (2026-12-24 09:30) in every language — the loop79 date
           trigger in server-page form; 'time' already localized.
           The datetime attribute keeps the ISO value. */
        var lang80 = document.documentElement.lang || undefined;
        n.textContent = kind === 'date'
          ? d.toLocaleDateString(lang80, { year: 'numeric', month: 'short', day: 'numeric' })
          : d.toLocaleString(lang80, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      }
      try { n.title = d.toLocaleString(document.documentElement.lang || undefined); } catch (e) {}
      n.setAttribute('data-bw-ts-done', '1');
    });
    /* HQ 24h bars: axis/bar hours were the server's timezone. */
    scope.querySelectorAll('[data-bw-hour]:not([data-bw-hour-done])').forEach(function (n) {
      var hms102 = Number(n.getAttribute('data-bw-hour'));
      if (Math.abs(hms102) >= 1e9 && Math.abs(hms102) < 2e10) hms102 = hms102 * 1000; /* loop102 */
      var d = new Date(hms102);
      if (isNaN(d.getTime())) return;
      var hh = (d.getHours() < 10 ? '0' : '') + d.getHours();
      if (n.hasAttribute('data-h')) n.setAttribute('data-h', hh);
      if (n.hasAttribute('data-bw-hour-text')) n.textContent = hh + ':00';
      ['title', 'data-tip'].forEach(function (a) {
        var v = n.getAttribute(a);
        if (v) n.setAttribute(a, v.replace(/^\d{2}:00/, hh + ':00'));
      });
      n.setAttribute('data-bw-hour-done', '1');
    });
  }
  window.BwTs = { rewrite: bwTsRewrite };
  bwTsRewrite(document);
  window.addEventListener('pageshow', function () { bwTsRewrite(document); });

  window.addEventListener('pagereveal', function (e) {
    if (e && e.viewTransition) document.documentElement.classList.add('bw-vt');
  });

  // —— Entrance motion: IntersectionObserver lights .rv elements one by one (stagger delays computed in CSS by --rv-i) ——
  var items = document.querySelectorAll('.rv');
  if (reduce || !('IntersectionObserver' in window)) {
    items.forEach(function (el) { el.classList.add('in'); });
  } else {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { threshold: 0.12, rootMargin: '0px 0px -6% 0px' });
    items.forEach(function (el) { io.observe(el); });
  }

  // —— Sticky collapse (UI wave 3, sample 03-4 adapted): a marked bar
  // (the plugin market's category row) gains .is-stuck once its natural
  // position scrolls out — a 1px sentinel sits directly above it and
  // the bar's own CSS compacts it (count badges fade/shrink, backdrop
  // fades in) with transform/opacity only. Without IO the bar simply
  // sticks in its roomy form; nothing depends on the class.
  var stickies = document.querySelectorAll('[data-sticky-collapse]');
  if (stickies.length && 'IntersectionObserver' in window) {
    stickies.forEach(function (el) {
      var sentinel = document.createElement('div');
      sentinel.setAttribute('aria-hidden', 'true');
      sentinel.style.cssText = 'height:1px;margin-bottom:-1px;';
      el.parentNode.insertBefore(sentinel, el);
      // rootMargin top -59px: flip at the actual sticky point, not
      // when the sentinel leaves the viewport — 76 sticky top, minus
      // the bar's 16px margin-top and the 1px sentinel (wave-3
      // cross-review, DeepSeek C3).
      var sio = new IntersectionObserver(function (es) {
        es.forEach(function (e) {
          el.classList.toggle('is-stuck', !e.isIntersecting && e.boundingClientRect.top < 0);
        });
      }, { threshold: 0, rootMargin: '-59px 0px 0px 0px' });
      sio.observe(sentinel);
    });
  }

  // —— Icon flight (UI wave 3, sample 03-5 as a feedback accent): a
  // [data-fly] control (the bute download button) sends a badge along a
  // convex path to the header brand mark while the click itself goes
  // through untouched — the download is never intercepted, delayed or
  // prevented. Reduced motion / no WAAPI → no badge, plain click.
  if (!reduce && typeof Element !== 'undefined' && Element.prototype && typeof Element.prototype.animate === 'function') {
    document.addEventListener('click', function (ev) {
      if (ev.defaultPrevented) return; // another handler claimed this click (no download follows)
      if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return; // live check, not just bind-time
      var a = ev.target && ev.target.closest ? ev.target.closest('[data-fly]') : null;
      if (!a || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
      var target = document.querySelector('.bw-header .bw-logo-badge') || document.querySelector('.bw-logo-badge');
      if (!target) return;
      var r1, r2;
      try { r1 = a.getBoundingClientRect(); r2 = target.getBoundingClientRect(); } catch (e) { return; }
      if (!r1.width || !r2.width) return;
      var dot = document.createElement('span');
      dot.className = 'bw-fly-dot';
      dot.setAttribute('aria-hidden', 'true');
      dot.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11"/><path d="m6 11 6 6 6-6"/><path d="M5 21h14"/></svg>';
      dot.style.left = (r1.left + r1.width / 2) + 'px';
      dot.style.top = (r1.top + r1.height / 2) + 'px';
      document.body.appendChild(dot);
      var dx = (r2.left + r2.width / 2) - (r1.left + r1.width / 2);
      var dy = (r2.top + r2.height / 2) - (r1.top + r1.height / 2);
      var peak = Math.min(-42, dy * 0.22 - 18); // the convex bulge above the straight line
      /* Motion v2 (2026-11-23): the flight used to run a flat 700ms —
         past the --dur-4 full-screen cap — on the slide curve. It now
         scales with distance (360–600ms) and lands on the settle curve
         (== --ease-settle; WAAPI cannot read CSS variables, tests pin
         the literal). */
      var flyMs = Math.round(Math.min(600, Math.max(360, Math.hypot(dx, dy) * 0.55)));
      try {
        var anim = dot.animate([
          { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
          { transform: 'translate(-50%,-50%) translate(' + (dx * 0.5) + 'px,' + (dy * 0.5 + peak) + 'px) scale(1.35)', opacity: 1, offset: 0.55 },
          { transform: 'translate(-50%,-50%) translate(' + dx + 'px,' + dy + 'px) scale(.45)', opacity: .3 }
        ], { duration: flyMs, easing: 'cubic-bezier(.22,1,.36,1)' });
        anim.onfinish = function () { try { dot.remove(); } catch (e) {} };
      } catch (e) { try { dot.remove(); } catch (e2) {} return; }
      setTimeout(function () { try { dot.remove(); } catch (e) {} }, flyMs + 250);
    });
  }

  // —— Header popovers: only one open at a time; clicking outside / ESC closes ——
  // T-83 interaction visibility: closing is animated too (a short fade/slide
  // out), never an instant vanish; reduced-motion keeps the instant cut.
  var openPanel = null;
  var openTrigger = null; // T-144 B3 (§4.3): the button that opened the popover — focus returns here on Esc-close when focus is inside the panel.
  function hidePanel(p) {
    if (p.hidden) return;
    if (reduce) { p.hidden = true; p.setAttribute('data-state', 'closed'); return; }
    p.classList.add('bw-pop-out');
    clearTimeout(p._bwOutT);
    p._bwOutT = setTimeout(function () { p.classList.remove('bw-pop-out'); p.hidden = true; p.setAttribute('data-state', 'closed'); }, 160); // == --dur-exit: the .bw-pop-out exit now actually plays (motion v2)
  }
  function showPanel(p) {
    clearTimeout(p._bwOutT);
    p.classList.remove('bw-pop-out');
    p.hidden = false;
    p.setAttribute('data-state', 'open');
  }
  function closePops() {
    // Focus returns to the trigger only when it would otherwise be
    // lost inside the closing panel (Esc with focus in the panel) —
    // a plain outside click already put focus where the user put it.
    var panel = openPanel, trigger = openTrigger;
    document.querySelectorAll('[data-pop-panel]').forEach(hidePanel);
    document.querySelectorAll('[data-pop]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    openPanel = null;
    openTrigger = null;
    if (panel && trigger && trigger.focus && panel.contains(document.activeElement)) trigger.focus({ preventScroll: true });
  }
  // When writing the cookie, include the server-injected cross-site domain (D-2): same domain as the server language cookie (.botswork.me), so switching sites loses nothing;
  // when the domain is empty (local / standalone deployment), fall back to host-only, matching the server's default policy.
  function writeCookie(name, value) {
    var s = name + '=' + encodeURIComponent(value) + '; path=/; max-age=31536000; SameSite=Lax';
    var d = document.documentElement.getAttribute('data-cookie-domain') || '';
    if (d) s += '; domain=' + d;
    document.cookie = s;
  }
  document.querySelectorAll('[data-pop]').forEach(function (btn) {
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      var name = btn.getAttribute('data-pop');
      var panel = document.querySelector('[data-pop-panel="' + name + '"]');
      if (!panel) return;
      /* loopnight56: during the 160ms exit the panel is not hidden
         yet, so a re-tap read as "close" and the popover could not
         be reopened until the animation finished. An exiting panel
         counts as closed for the toggle. */
      var willOpen = panel.hidden || panel.classList.contains('bw-pop-out');
      closePops();
      if (willOpen) {
        showPanel(panel);
        // Batch C (PM-01): the entry scale grows from THIS button —
        // origin computed from the two rects while the panel is first
        // laid out, written as CSS vars on the panel (ui.js).
        if (window.BwUi && BwUi.anchorOrigin) BwUi.anchorOrigin(panel, btn);
        btn.setAttribute('aria-expanded', 'true'); openPanel = panel; openTrigger = btn; onPopOpened(name, panel);
      }
    });
  });
  document.addEventListener('click', function (ev) { if (openPanel && !openPanel.contains(ev.target)) closePops(); });
  document.addEventListener('keydown', function (ev) {
    if (ev.isComposing || ev.keyCode === 229 || ev.key !== 'Escape' || !openPanel) return; /* loop169 */
    /* loopnight67: a modal stacked above the popover owns Escape. */
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing),.modal-ov:not([hidden]),.p0-ov:not([hidden]),.v2-ov:not([hidden])')) return;
    closePops();
  });

  // —— T-88 site drawer: opened only by the header menu button (no edge
  // gesture is installed for it, so on chat the left edge stays with the
  // session drawer — sketch 5-G1). Close paths, all four live: scrim
  // tap, Esc, the in-drawer close button, and picking a destination row
  // (the click closes the drawer; navigation proceeds). While open the
  // page scroll is locked and focus moves into the drawer; closing
  // returns focus to the menu button.
  var drawerEl = document.querySelector('[data-drawer]');
  var drawerScrim = document.querySelector('[data-drawer-scrim]');
  var drawerOpen = false;
  var drawerLastFocus = null;
  var drawerReleaseInert = null; /* loopnight67 */
  // Desktop rail (2026-11-22): at the wide breakpoint the drawer is a
  // permanent column (CSS body.bw-rail) — it must never sit inert or
  // aria-hidden there, and the open/close paths below stand down.
  // Crossing the breakpoint in either direction re-applies the mode,
  // so a rotate or resize can never leave a visible-but-dead rail, a
  // hidden rail, or a scroll-locked page behind. The media list is
  // the one in app.css (desktop >=901px OR the landscape-phone band
  // 700–900px wide / <=540px tall, added 2026-11-23, OR the
  // portrait-tablet band 720–900px, added 2026-11-28 batch 38) —
  // keep the two strings in lockstep.
  var drawerWide = window.matchMedia('(min-width: 901px), (min-width: 700px) and (max-width: 900px) and (orientation: landscape) and (max-height: 540px), (min-width: 720px) and (max-width: 900px) and (orientation: portrait)');
  // T-148 batch 34: the wide mode is now TWO states — rail expanded and
  // rail collapsed — remembered in the bw_rail cookie (chrome.js stamps
  // body.bw-rail-closed from it on every page, so this variable only
  // ever tracks the stamped state and the user's toggles). The narrow
  // overlay contract below is unchanged and never reads this state.
  var railClosed = !!(document.body && document.body.classList && document.body.classList.contains('bw-rail-closed'));
  function applyRailA11y() {
    if (!drawerEl) return;
    // T-149 batch 36: the collapsed wide state is a live icon rail —
    // visible and navigable, not an invisible column — so at wide
    // widths the drawer carries no inert/aria-hidden in either state;
    // only data-state and the toggle's aria-expanded track the fold.
    drawerEl.removeAttribute('aria-hidden');
    drawerEl.removeAttribute('inert');
    drawerEl.setAttribute('data-state', railClosed ? 'closed' : 'open');
    document.querySelectorAll('[data-drawer-open]').forEach(function (b) { b.setAttribute('aria-expanded', railClosed ? 'false' : 'true'); });
  }
  function setRailClosed(closed, write) {
    railClosed = !!closed;
    if (document.body && document.body.classList) document.body.classList.toggle('bw-rail-closed', railClosed);
    applyRailA11y();
    if (write) writeCookie('bw_rail', railClosed ? 'closed' : 'open');
  }
  function toggleRail() { setRailClosed(!railClosed, true); }
  function applyDrawerMode() {
    if (!drawerEl) return;
    if (drawerWide.matches) {
      drawerOpen = false;
      drawerEl.classList.remove('open');
      if (drawerScrim) { drawerScrim.classList.remove('open'); drawerScrim.hidden = true; }
      if (drawerReleaseInert) { drawerReleaseInert(); drawerReleaseInert = null; } /* loopnight67 */
      document.documentElement.style.overflow = '';
      document.body.style.overflow = '';
      applyRailA11y();
    } else if (!drawerOpen) {
      drawerEl.setAttribute('aria-hidden', 'true');
      drawerEl.setAttribute('inert', '');
      document.querySelectorAll('[data-drawer-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    }
  }
  function openDrawer() {
    if (!drawerEl || drawerOpen) return;
    if (drawerWide.matches) { toggleRail(); return; }
    drawerOpen = true;
    // T-144 B3 (§4.3 float state machine): data-state is the open/
    // closed contract on the drawer and its scrim.
    drawerEl.setAttribute('data-state', 'open');
    if (drawerScrim) drawerScrim.setAttribute('data-state', 'open');
    // Mutual exclusion (T-86): page-local drawers (e.g. the chat
    // session drawer) listen for this and close — at most one drawer
    // is ever open on a page. And a page-local drawer opening asks us
    // to close via 'bw:drawer-close-others' below.
    document.dispatchEvent(new CustomEvent('bw:drawer-opened'));
    drawerLastFocus = document.activeElement;
    closePops();
    if (drawerScrim) {
      drawerScrim.hidden = false;
      // One frame with the scrim visible-but-transparent, then fade in,
      // so the enter transition actually runs (no teleport).
      requestAnimationFrame(function () { requestAnimationFrame(function () { drawerScrim.classList.add('open'); }); });
    }
    drawerEl.classList.add('open');
    drawerEl.removeAttribute('aria-hidden');
    drawerEl.removeAttribute('inert');
    document.querySelectorAll('[data-drawer-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'true'); });
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    /* loopnight67: aria-modal drawer never inerted the background or
       trapped Tab (sheet/dialog families do) — Tab walked into the
       scroll-locked page behind the scrim. Stacked overlays that may
       open above it stay live (loopnight66 keepLive pattern). */
    if (window.BwUi && BwUi.inertBackground && !drawerReleaseInert)
      drawerReleaseInert = BwUi.inertBackground(drawerEl, '.bw-scrim,.bw-confirm-ov,.cmdk-ov,.modal-ov,.p0-ov,.v2-ov,.vc-ov,.fs-surface,.fs-sheet-ov,.ag-browser-ov'); /* scrim is a sibling: inerting it would kill scrim-tap close */
    // T-92: focus lands on the drawer container itself (tabindex="-1" in
    // the markup, outline suppressed in CSS). Focusing the close BUTTON
    // here made iOS Safari paint the global :focus-visible accent
    // outline around it on every touch-open (user report 2026-11-13;
    // Chromium's heuristics hid it in desktop checks). Keyboard users
    // still Tab into the drawer and get the visible outline on the
    // control they actually land on.
    drawerEl.focus({ preventScroll: true });
  }
  function closeDrawer() {
    if (!drawerEl || !drawerOpen || drawerWide.matches) return;
    drawerOpen = false;
    drawerEl.setAttribute('data-state', 'closed');
    if (drawerScrim) drawerScrim.setAttribute('data-state', 'closed');
    drawerEl.classList.remove('open');
    drawerEl.setAttribute('aria-hidden', 'true');
    drawerEl.setAttribute('inert', '');
    if (drawerScrim) {
      drawerScrim.classList.remove('open');
      var sc = drawerScrim;
      setTimeout(function () { if (!drawerOpen) sc.hidden = true; }, reduce ? 0 : 340);
    }
    document.querySelectorAll('[data-drawer-open]').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
    if (drawerReleaseInert) { drawerReleaseInert(); drawerReleaseInert = null; } /* loopnight67: un-inert before focus return */
    document.documentElement.style.overflow = '';
    document.body.style.overflow = '';
    if (drawerLastFocus && drawerLastFocus.focus) drawerLastFocus.focus({ preventScroll: true });
  }
  document.querySelectorAll('[data-drawer-open]').forEach(function (b) { b.addEventListener('click', openDrawer); });
  if (drawerEl) {
    var dClose = drawerEl.querySelector('[data-drawer-close]');
    if (dClose) dClose.addEventListener('click', closeDrawer);
    drawerEl.querySelectorAll('[data-dnav]').forEach(function (a) { a.addEventListener('click', closeDrawer); });
    var userRowA = drawerEl.querySelector('.bw-duser');
    if (userRowA) userRowA.addEventListener('click', closeDrawer);
  }
  if (drawerScrim) drawerScrim.addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (ev) {
    if (!drawerOpen || ev.isComposing) return;
    /* loopnight67: stacked modal/popover owns Escape (both used to
       close); Tab cycles inside the aria-modal drawer. */
    var above = document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing),.modal-ov:not([hidden]),.p0-ov:not([hidden]),.v2-ov:not([hidden]),.vc-ov:not([hidden]),.fs-sheet-ov,.ag-browser-ov:not([hidden]),.bw-imgview,.bw-filereader-ov,.bw-html-sheet,.bw-sess-ov,.bw-share-ov,#bwExp42Ov'); /* loop137s */
    if (above) return;
    if (ev.key === 'Escape') { if (!openPanel) closeDrawer(); return; }
    if (ev.key !== 'Tab' || !drawerEl) return;
    var f = Array.prototype.filter.call(
      drawerEl.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'),
      function (n) { return !n.disabled && n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && (!n.closest || !n.closest('[inert],[aria-hidden="true"]')); } /* loop101: offsetParent dropped fixed stops, kept invisible/inert ones */);
    if (!f.length) { ev.preventDefault(); drawerEl.focus({ preventScroll: true }); return; }
    var first = f[0], last = f[f.length - 1], cur = document.activeElement;
    if (ev.shiftKey && (cur === first || cur === drawerEl || !drawerEl.contains(cur))) { ev.preventDefault(); last.focus({ preventScroll: true }); }
    else if (!ev.shiftKey && (cur === last || !drawerEl.contains(cur))) { ev.preventDefault(); first.focus({ preventScroll: true }); }
  });
  document.addEventListener('bw:drawer-close-others', function () { closeDrawer(); });
  // —— T-172 upgrade purchase layer: every [data-upgrade-open] entry
  // (the drawer's subscription block, the chat sidebar's block) opens
  // the server-rendered #bwUpgrade layer in place instead of jumping
  // to the account page; the anchor's href stays as the no-JS /
  // no-layer fallback. agent-chat.js calls window.BwUpgrade.open()
  // from the model picker's locked tiers and the quota failure prompt.
  var upgEl = document.getElementById('bwUpgrade');
  if (upgEl) {
    var openUpg = function (tier) {
      closeDrawer();
      // T-231 B8: pricing-card entries preselect their tier tab.
      if (tier) upgActivate(tier);
      upgEl.hidden = false;
      if (window.BwSheet) BwSheet.present(upgEl);
    };
    var closeUpg = function () { if (window.BwSheet) BwSheet.dismiss(upgEl); else upgEl.hidden = true; };
    window.BwUpgrade = { open: openUpg, close: closeUpg };
    document.querySelectorAll('[data-upgrade-open]').forEach(function (a) {
      a.addEventListener('click', function (ev) {
        /* loopnight85: Ctrl/Cmd/Shift/Alt/middle click is the user
           asking the browser for a new tab/window/download of the
           anchor's href — morph/SURFACE_HEAD already stand down,
           this interceptor hijacked it into the in-page layer. */
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        ev.preventDefault(); openUpg(a.getAttribute('data-upg-tier') || '');
      });
    });
    upgEl.addEventListener('click', function (ev) { if (ev.target === upgEl) closeUpg(); });
    upgEl.querySelectorAll('[data-upgrade-close]').forEach(function (b) { b.addEventListener('click', closeUpg); });
    document.addEventListener('keydown', function (ev) { if (!ev.isComposing && ev.keyCode !== 229 && ev.key === 'Escape' && !upgEl.hidden) closeUpg(); }); /* loop169 */
    // T-191 stage 1: tier tabs + payment radio rows + the single CTA.
    // Presentation dispatch only — the CTA clicks the selected leg's
    // own hidden submit button (or follows the web leg's anchor), so
    // every payment still travels its original form/route untouched.
    var upgTabs = upgEl.querySelectorAll('[data-upg-tab]');
    var upgPanels = upgEl.querySelectorAll('[data-upg-panel]');
    function upgActivate(tier) {
      if (!upgTabs || !upgPanels) return;
      upgTabs.forEach(function (tb) { var on = tb.getAttribute('data-upg-tab') === tier; tb.classList.toggle('is-on', on); tb.setAttribute('aria-selected', on ? 'true' : 'false'); tb.tabIndex = on ? 0 : -1; }); /* loopnight62 roving */
      upgPanels.forEach(function (p) { p.hidden = p.getAttribute('data-upg-panel') !== tier; });
    }
    upgTabs.forEach(function (tb) { tb.addEventListener('click', function () { upgActivate(tb.getAttribute('data-upg-tab')); }); });
    /* loopnight62: tablist arrows (manual activation, RTL mirrored,
       Home/End) — ui/v2 tablists already had this, upgrade tabs did not. */
    var upgTabList = upgEl.querySelector('.bw-upg-tabs');
    if (upgTabList) upgTabList.addEventListener('keydown', function (ev) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(ev.key) < 0) return;
      var items = Array.prototype.slice.call(upgTabs);
      var i = items.indexOf(document.activeElement);
      if (i < 0) return;
      ev.preventDefault();
      var rtl = document.documentElement.dir === 'rtl';
      var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
        : (i + ((ev.key === 'ArrowRight') !== rtl ? 1 : -1) + items.length) % items.length;
      items.forEach(function (x, j) { x.tabIndex = j === next ? 0 : -1; });
      items[next].focus({ preventScroll: true });
    });
    upgEl.querySelectorAll('[data-upg-pay]').forEach(function (row) {
      row.addEventListener('click', function (ev) {
        if (row.disabled) return;
        var panel = row.closest('[data-upg-panel]');
        if (!panel) return;
        ev.preventDefault();
        panel.querySelectorAll('[data-upg-pay]').forEach(function (x) { var on = x === row; x.classList.toggle('is-on', on); if (x.getAttribute('role') === 'radio') { x.setAttribute('aria-checked', on ? 'true' : 'false'); x.tabIndex = on ? 0 : -1; } }); /* loopnight62 roving radio */
        panel.setAttribute('data-upg-sel', row.getAttribute('data-upg-pay'));
      });
    });
    /* loopnight62: payment radiogroup arrows select like native radios
       (disabled legs skipped, RTL mirrored, Home/End). */
    upgEl.querySelectorAll('.bw-upg-pays').forEach(function (grp) {
      grp.addEventListener('keydown', function (ev) {
        if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return;
        var items = Array.prototype.slice.call(grp.querySelectorAll('[data-upg-pay][role="radio"]')).filter(function (x) { return !x.disabled; });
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
    });
    upgEl.querySelectorAll('[data-upg-cta]').forEach(function (cta) {
      cta.addEventListener('click', function () {
        var panel = cta.closest('[data-upg-panel]');
        if (!panel) return;
        var form = null;
        if (panel.getAttribute('data-upg-mode') === 'buy') {
          var sel = panel.getAttribute('data-upg-sel') || 'stars';
          form = panel.querySelector('form[data-upg-form="' + sel + '"]');
          // T-197 chains-only fallback: no direct web form exists, the
          // web row is still the pay-page anchor — follow it.
          if (!form && sel === 'web') { var a = panel.querySelector('a[data-upg-pay="web"]'); if (a) window.location.href = a.getAttribute('href'); return; }
        } else {
          form = panel.querySelector('form[data-upg-form="main"]');
        }
        if (!form) return;
        // T-197: hand the leg route this page's URL so a failed
        // checkout returns here and reopens the layer with the error,
        // instead of stranding the user on the pay page.
        var back = form.querySelector('input[name="back"]');
        if (back) back.value = window.location.href;
        var btn = form.querySelector('button[type="submit"], input[type="submit"]');
        if (btn) btn.click(); else if (form.requestSubmit) form.requestSubmit();
      });
    });
    // T-197: a leg failure redirected back with ?upgerror= — reopen
    // the layer on the same tier and show the error in place, then
    // scrub the params so a refresh does not replay it.
    try {
      var uq = new URLSearchParams(window.location.search);
      if (uq.get('upgerror')) {
        var wantTier = uq.get('upgtier') || '';
        var shownPanel = null;
        upgPanels.forEach(function (p) {
          if (wantTier && p.getAttribute('data-upg-panel') === wantTier) shownPanel = p;
          else if (!wantTier && !p.hidden && !shownPanel) shownPanel = p;
        });
        if (wantTier) upgActivate(wantTier);
        /* loopnight101: an unmatched tier (stale link) left shownPanel
           null and the payment error silently vanished — fall back to
           the panel that will actually be visible. */
        if (!shownPanel) upgPanels.forEach(function (p) { if (!shownPanel && !p.hidden) shownPanel = p; });
        openUpg();
        var errBox = shownPanel ? shownPanel.querySelector('[data-upg-err]') : null;
        if (errBox) {
          errBox.textContent = (uq.get('upgerror') === 'balance'
            ? errBox.getAttribute('data-upg-err-balance')
            : errBox.getAttribute('data-upg-err-order')) || '';
          if (errBox.textContent) errBox.hidden = false;
        }
        uq.delete('upgerror'); uq.delete('upgtier');
        var qs = uq.toString();
        window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : '') + window.location.hash);
      }
    } catch (e) { /* a deep-link param must never break the page */ }
  }
  applyDrawerMode();
  if (drawerWide.addEventListener) drawerWide.addEventListener('change', applyDrawerMode);
  // Batch B: drag-to-close on the open drawer (sidebar family 定版 —
  // release line 0.5 with the drawer width as denominator, velocity
  // line 400px/s over the trailing 100ms, take threshold 10px
  // horizontal-dominant; helper = ui.js BwUi.dragClose, parameters live
  // there). No edge-open gesture is installed: the drag exists only on
  // the already-open drawer, so the chat page's left edge stays with
  // the session drawer (5-G1) and the four click/keyboard close paths
  // above are untouched. ui.js loads after this file, so the wiring
  // waits for DOMContentLoaded when BwUi is not there yet.
  function wireDrawerDrag() {
    if (drawerEl && window.BwUi && BwUi.dragClose) {
      BwUi.dragClose(drawerEl, {
        scrim: drawerScrim,
        isOpen: function () { return drawerOpen; },
        close: closeDrawer,
      });
    }
  }
  if (window.BwUi && BwUi.dragClose) wireDrawerDrag();
  else document.addEventListener('DOMContentLoaded', wireDrawerDrag);
  // Drawer appearance fold (T-213): the appearance block (theme chips +
  // language row) collapses under its title row; the server rendered the
  // remembered state from the bw_dapp cookie, this toggle flips it and
  // persists the choice the same way (default closed).
  var dappToggle = document.querySelector('[data-dapp-toggle]');
  var dappBody = document.getElementById('bwDappBody');
  if (dappToggle && dappBody) {
    dappToggle.addEventListener('click', function () {
      var willOpen = dappBody.hidden;
      dappBody.hidden = !willOpen;
      dappToggle.setAttribute('aria-expanded', String(willOpen));
      writeCookie('bw_dapp', willOpen ? 'open' : 'closed');
    });
  }
  // Drawer language list: the toggle row expands the 15-language list
  // in place (the picks themselves are the [data-lang] buttons below,
  // bound by the language-slot handler).
  var langToggle = document.querySelector('[data-lang-toggle]');
  var langPanel = document.querySelector('[data-lang-panel]');
  if (langToggle && langPanel) {
    langToggle.addEventListener('click', function () {
      var willOpen = langPanel.hidden;
      langPanel.hidden = !willOpen;
      langToggle.setAttribute('aria-expanded', String(willOpen));
      if (willOpen) {
        var cur = langPanel.querySelector('[aria-selected="true"]');
        if (cur) cur.scrollIntoView({ block: 'center' });
      }
    });
  }

  // —— Language slot: write the cookie, then reload (the server renders chrome and home body text from the cookie) ——
  // Path-style surfaces (T-116 batch 4): the locale lives in the URL segment, so after writing the
  // cookie the switch swaps the segment instead of reloading onto a segment/cookie mismatch.
  document.querySelectorAll('[data-lang]').forEach(function (b) {
    b.addEventListener('click', function () {
      var code = b.getAttribute('data-lang');
      writeCookie('bw_lang', code);
      /* loop50-ui: a stale ?lang= in the URL outranks the cookie on the
         server and re-plants the old language, so the pick reverted on
         reload (share links). Drop only that param; keep the rest + hash. */
      var qs50 = new URLSearchParams(location.search); qs50.delete('lang');
      var q50 = qs50.toString() ? '?' + qs50.toString() : '';
      var bp = window.BW_PATH;
      /* loop50-i18n: BW_PATH missing (localeSeg not threaded) must not
         strand the pick on the old segment; fall back to the canonical
         segment map (mirrors src/pathmap.js SEG_BY_LANG). */
      if (!bp || !bp.map) bp = { map: { zh: 'zh-CN', tw: 'zh-TW', en: 'en-US', ja: 'ja-JP', ko: 'ko-KR', es: 'es-ES', fr: 'fr-FR', de: 'de-DE', ru: 'ru-RU', pt: 'pt-PT', it: 'it-IT', ar: 'ar-EG', hi: 'hi-IN', id: 'id-ID', vi: 'vi-VN' } };
      if (bp && bp.map && bp.map[code]) {
        var parts = location.pathname.split('/');
        var segs = Object.keys(bp.map).map(function (k) { return bp.map[k]; });
        /* loop120: the locale segment is not always parts[2] — under
           the /deta preview prefix it is parts[3], the old check
           reloaded the same segment and the server synced the cookie
           back, silently reverting the pick. BW_PATH.seg names it. */
        var segIdx120 = bp.seg ? parts.indexOf(bp.seg) : -1;
        if (segIdx120 < 0 && parts.length > 2 && segs.indexOf(parts[2]) >= 0) segIdx120 = 2;
        if (segIdx120 > 0 && parts[segIdx120] !== bp.map[code]) {
          parts[segIdx120] = bp.map[code];
          location.assign(parts.join('/') + q50 + location.hash);
          return;
        }
      }
      if (q50 !== location.search) { location.assign(location.pathname + q50 + location.hash); return; }
      location.reload();
    });
  });

  // —— home live-card demo: an interactive scripted execution flow (honestly labeled a demo; not connected to a real backend) ——
  // The demo strings are injected by the home page's server per current language into window.__BW_DEMO (the dictionary is the single source of truth);
  // when injection is missing, fall back to English (the same text as the home dictionary's en).
  var demo = document.querySelector('[data-demo]');
  if (demo) {
    var body = demo.querySelector('.demo-body');
    var form = demo.querySelector('form');
    var input = demo.querySelector('input');
    var D = window.__BW_DEMO || {
      steps: [['Task received', 'Parse the goal and boundaries, build an execution plan'], ['Call tools', 'Read files and run checks inside the sandbox'], ['Await approval', 'High-risk actions raise an approval card first — nothing runs without your OK'], ['Deliver result', 'Output passes self-check; the result and its trace are kept']],
      fallback: 'Give the Bot a small task',
      def: 'Help me check why this project’s tests are failing',
    };
    var scripts = D.steps;
    var timers = [];
    function clearTimers() { timers.forEach(clearTimeout); timers = []; }
    function run(taskText) {
      clearTimers();
      body.innerHTML = '';
      var head = document.createElement('div');
      head.className = 'demo-step on';
      head.innerHTML = '<span class="st-ic">›</span><span><strong></strong></span>';
      head.querySelector('strong').textContent = taskText || D.fallback;
      body.appendChild(head);
      scripts.forEach(function (s, i) {
        var row = document.createElement('div');
        row.className = 'demo-step';
        row.innerHTML = '<span class="st-ic">' + (i + 1) + '</span><span><strong></strong> · <span class="mut"></span></span>';
        row.querySelector('strong').textContent = s[0];
        row.querySelector('.mut').textContent = s[1];
        body.appendChild(row);
        timers.push(setTimeout(function () { row.classList.add('on'); }, reduce ? 0 : 260 * (i + 1)));
        timers.push(setTimeout(function () { row.classList.add('done'); row.querySelector('.st-ic').textContent = '✓'; }, reduce ? 0 : 260 * (i + 1) + 420));
      });
    }
    form.addEventListener('submit', function (ev) { ev.preventDefault(); run(input.value.trim()); input.value = ''; });
    run(D.def);
  }

  // —— Theme (D-6/D-14, converged to three grades by T-213): the preference is written to the bw_theme cookie (same domain as language, persisted across sites) ——
  // The first-screen grade is decided before paint by an inline script in <head> (reading the same cookie, no flicker); this code handles switching, marking, and following the system.
  var THEME_BG = { light: '#F3F3F3', ink: '#0E0E0E' };
  function themePref() { return document.documentElement.getAttribute('data-theme-pref') || 'system'; }
  function resolveTheme(p) {
    if (p === 'system') return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'ink' : 'light';
    return THEME_BG[p] ? p : 'light';
  }
  // Keep the browser chrome (Safari toolbars) on the active skin's
  // real background — never the brand blue (2026-11-23 ruling).
  function syncThemeColor(resolved) {
    var tc = document.getElementById('bw-tc');
    if (tc && THEME_BG[resolved]) tc.setAttribute('content', THEME_BG[resolved]);
  }
  // Pane-swap fallback reapply (2026-12-19 device report, root
  // found 2026-12-21): the grey wash after dissolve was not stale
  // compositing — the starfield canvas rebuilt at 1x1 while
  // .ag-main was hidden behind the group pane (keyboard resize),
  // then stretched over the chat on return. agent-chat.js now
  // refuses degenerate rebuilds and rebuilds on unhide; this
  // reapply also triggers that rebuild explicitly and sweeps
  // stranded closing overlays/scrims from the same dialog family
  // (delete-session confirm, palette, sidebar scrim) so no
  // backdrop can outlive its dialog. Theme handling unchanged:
  // same saved preference, no cover layer, no flash.
  window.BwThemeReapply = function () {
    var de = document.documentElement;
    var resolved = resolveTheme(themePref());
    themeFxStop();
    de.classList.add('bw-noanim');
    if (de.getAttribute('data-theme') !== resolved) de.setAttribute('data-theme', resolved);
    syncThemeColor(resolved);
    var main = document.querySelector('.ag-main');
    if (main) { void main.offsetHeight; }
    if (window.BwStarfieldRebuild) { try { window.BwStarfieldRebuild(); } catch (e) { } }
    noanimOff(de);
    /* dissolve1 stranded-backdrop sweep: closing overlays remove
       themselves after their exit animation; if that timer was
       frozen (background WebView) the backdrop strands. Sweep
       after the animation window, never cutting a live exit. */
    setTimeout(function () {
      document.querySelectorAll('.bw-confirm-ov.bw-closing,.cmdk-ov.bw-closing,.modal-ov.bw-closing')
        .forEach(function (n) { n.remove(); });
      var scrim = document.getElementById('agScrim');
      var side = document.getElementById('agSide');
      if (scrim && !scrim.hidden && !(side && side.classList.contains('open'))) scrim.hidden = true;
    }, 450);
    return resolved;
  };
  function markThemeOpts() {
    var p = themePref();
    document.querySelectorAll('[data-theme-opt]').forEach(function (b) {
      b.setAttribute('aria-selected', String(b.getAttribute('data-theme-opt') === p));
    });
  }
  markThemeOpts();
  // —— T-103 theme transition engine ——
  // The F32 settlement (default = instant cut, spread = opt-in module)
  // was overturned by the user's real-device recordings (2026-11-13
  // 16:49 + 19:09): the default path WAS the defect — an unmediated
  // CSS-variable flip repaints tile by tile on iOS WebKit (white flash
  // + ghosting), and the old clip-path disc could not be the fix: going
  // light it parked a pure-white (#fff) full-screen disc over a
  // porcelain (#F3F3F3) target — a white flash by design — while the
  // full-screen clip-path animation repainted the whole screen per
  // frame. This engine only ever animates compositor properties of a
  // snapshot or a cover layer, never a live repaint:
  //   1. View Transitions (Safari 18+ / Chromium): the browser
  //      snapshots the page; the theme lands instantly in the live DOM
  //      underneath (bw-noanim pins every component transition for the
  //      duration, so no colour drifts apart), and the NEW-theme
  //      snapshot expands from the tapped control via the
  //      ::view-transition-new clip keyframes in app.css.
  //   2. Fallback (older WebKit / Firefox): a full-screen cover in the
  //      TARGET grade's own background colour fades in on opacity
  //      only, the theme flips hidden underneath it, and the cover
  //      fades back out. The seam is invisible because the cover is
  //      exactly the colour the page is about to have — no white or
  //      black disc is ever parked on screen. 180ms in + 320ms out
  //      lands on the 500ms motion grade.
  // Rapid re-taps: a generation counter invalidates any in-flight
  // handover (a running view transition is skipped, a cover layer is
  // removed synchronously), so a switch can never strand a
  // half-finished layer or land a stale theme.
  var themeFxGen = 0;
  var themeFxOv = null;
  var themeFxVt = null;
  function themeFxStop() {
    themeFxGen++;
    if (themeFxVt && themeFxVt.skipTransition) { try { themeFxVt.skipTransition(); } catch (e) { } }
    themeFxVt = null;
    if (themeFxOv) { themeFxOv.remove(); themeFxOv = null; }
  }
  function noanimOff(de) {
    requestAnimationFrame(function () { requestAnimationFrame(function () { de.classList.remove('bw-noanim'); }); });
  }
  function flipInstant(de, resolved) {
    themeFxStop();
    de.classList.add('bw-noanim');
    de.setAttribute('data-theme', resolved);
    syncThemeColor(resolved);
    noanimOff(de);
  }
  function flipSmooth(de, resolved, x, y) {
    themeFxStop();
    var gen = themeFxGen;
    if (typeof document.startViewTransition === 'function') {
      de.classList.add('bw-noanim');
      de.style.setProperty('--vt-x', x + 'px');
      de.style.setProperty('--vt-y', y + 'px');
      var vt = null;
      try { vt = document.startViewTransition(function () { de.setAttribute('data-theme', resolved); syncThemeColor(resolved); }); } catch (e) { vt = null; }
      if (vt && vt.finished) {
        themeFxVt = vt;
        var settle = function () {
          if (gen !== themeFxGen) return;
          themeFxVt = null;
          de.classList.remove('bw-noanim');
          de.style.removeProperty('--vt-x');
          de.style.removeProperty('--vt-y');
        };
        vt.finished.then(settle, settle);
        return;
      }
      // startViewTransition existed but refused to run: land it now.
      de.setAttribute('data-theme', resolved);
      syncThemeColor(resolved);
      noanimOff(de);
      return;
    }
    var ov = document.createElement('div');
    ov.className = 'theme-fade';
    // T-103 落版：淡入遮罩只用中性黑白（目标为暗色主题时黑、其余
    // 白）——不再按主题染背景色，切换瞬间无色偏（T-83 钉）。
    var toDark = resolved === 'ink';
    ov.style.background = toDark ? '#000' : '#fff';
    document.body.appendChild(ov);
    themeFxOv = ov;
    requestAnimationFrame(function () {
      requestAnimationFrame(function () {
        if (gen !== themeFxGen) return;
        ov.style.transition = 'opacity 180ms cubic-bezier(.25,.8,.35,1)'; // == --ease-effect (WAAPI/inline styles cannot read CSS vars)
        ov.style.opacity = '1';
      });
    });
    setTimeout(function () {
      if (gen !== themeFxGen) return;
      de.classList.add('bw-noanim');
      de.setAttribute('data-theme', resolved);
      syncThemeColor(resolved);
      ov.style.transition = 'opacity 320ms cubic-bezier(.25,.8,.35,1)'; // == --ease-effect
      ov.style.opacity = '0';
      setTimeout(function () {
        if (gen !== themeFxGen) return;
        themeFxStop();
        noanimOff(de);
      }, 380);
    }, 240);
  }
  document.addEventListener('click', function (ev) {
    var opt = ev.target.closest ? ev.target.closest('[data-theme-opt]') : null;
    if (!opt) return;
    // UI wave 2 (G-8): a morph transition in flight locks the theme —
    // a mid-flight re-skin would strand half-blended colours on the
    // flying layers. The tap is ignored, not queued.
    if (document.documentElement.classList.contains('bw-motion-lock')) return;
    var p = opt.getAttribute('data-theme-opt');
    var de = document.documentElement;
    writeCookie('bw_theme', p);
    de.setAttribute('data-theme-pref', p);
    var resolved = resolveTheme(p);
    markThemeOpts();
    // T-88: picking a theme no longer dismisses anything — the controls
    // live in the site drawer and the header popover, and both stay
    // open so the handover is seen starting from the chip just tapped.
    // T-103: the smooth handover is the default (bw_mods.fx 'spread');
    // 'instant' survives as the module opt-out on home /modules, and
    // reduced-motion always cuts instantly. A stored explicit choice
    // is never overridden — only the no-value default changed.
    // T-132 (2026-11-24): on coarse pointers the flip is always instant.
    // The smooth handovers composite a full-screen snapshot (view
    // transition) or cover layer; in mobile WebViews those layers were
    // caught mid-handover as ghosts over the shop face in a phone
    // recording. A phone theme switch is a settings tap, not a stage
    // effect — it lands immediately, with nothing full-screen to smear.
    var coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
    if (reduce || coarse || modGet('fx') !== 'spread') { flipInstant(de, resolved); return; }
    var r = opt.getBoundingClientRect();
    var x = Math.round(r.left + r.width / 2), y = Math.round(r.top + r.height / 2);
    flipSmooth(de, resolved, x, y);
  });
  // Follow-the-system grade: when the system light/dark changes, re-decide the grade instantly (no animation).
  if (window.matchMedia) {
    var sysMq = window.matchMedia('(prefers-color-scheme: dark)');
    var onSysChange = function () { if (themePref() === 'system') { var r = resolveTheme('system'); document.documentElement.setAttribute('data-theme', r); syncThemeColor(r); } };
    if (sysMq.addEventListener) sysMq.addEventListener('change', onSysChange);
    else if (sysMq.addListener) sysMq.addListener(onSysChange);
    /* loopnight70: a bfcache-frozen page misses the OS theme flip
       entirely (the mq listener is frozen with it) and restores in
       yesterday's grade. Re-resolve on restore. */
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) onSysChange(); });
  }
  /* loopnight82: the bw_theme cookie is cross-tab, but a tab only
     read it at load — switching theme in one tab left every other
     open tab in the old grade until reload (multi-tab mirror).
     Re-read on focus/visible/restore; a same-pref read is a no-op,
     and a morph flight still locks the flip like a tap does. */
  function syncThemeFromCookie82() {
    try {
      if (document.documentElement.classList.contains('bw-motion-lock')) return;
      var m = document.cookie.match(/(?:^|; )bw_theme=([^;]*)/);
      var v = m ? decodeURIComponent(m[1]) : '';
      var p = (v === 'light' || v === 'ink' || v === 'system') ? v : 'system';
      if (p === themePref()) return;
      document.documentElement.setAttribute('data-theme-pref', p);
      markThemeOpts();
      flipInstant(document.documentElement, resolveTheme(p));
    } catch (e) { }
  }
  window.addEventListener('focus', syncThemeFromCookie82);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) syncThemeFromCookie82(); });
  window.addEventListener('pageshow', syncThemeFromCookie82);

  // —— Return to the original spot after saving (D-7): record the scroll position when any POST form submits; after the redirect back, restore it once on the same path and clear the key ——
  // Same-shape POST redirects are everywhere (settings/products/orders/after-sales), so they are all collected here rather than added page by page.
  document.addEventListener('submit', function (ev) {
    try {
      var f = ev.target;
      if (f && f.tagName === 'FORM' && String(f.method || 'get').toLowerCase() === 'post') {
        /* loop117: the button lock below arms in setTimeout(0) --
           a second submit in the same tick duplicated the POST
           before it landed. Mark now, settle in the timeout. */
        if (f.dataset.bwSubmitting117) { ev.preventDefault(); return; }
        f.dataset.bwSubmitting117 = '1';
        sessionStorage.setItem('bw-scroll:' + location.pathname, String(window.scrollY || 0));
        /* loopnight9: a double-tap on a slow network submitted
           plain POST forms twice (duplicate orders/settings).
           After every synchronous handler ran, a submit nobody
           prevented is really navigating — lock its buttons.
           JS-handled forms preventDefault and stay untouched. */
        var submitter = ev.submitter || null;
        setTimeout(function () {
          if (ev.defaultPrevented) { delete f.dataset.bwSubmitting117; return; } /* loop117: JS-handled/validation-failed forms may resubmit */
          f.setAttribute('aria-busy', 'true');
          /* loopnight70: mark only the buttons WE lock — a button
             disabled for its own reason (out of stock, no
             permission) must stay disabled after a restore. */
          var lockBtn = function (b) { if (b && !b.disabled) { b.disabled = true; b.setAttribute('data-bw-submit-lock', '1'); } };
          f.querySelectorAll('button[type="submit"], input[type="submit"], button:not([type])').forEach(lockBtn);
          lockBtn(submitter);
        }, 0);
      }
    } catch (e) { }
  });
  /* loopnight70: Back into a bfcache-frozen POST form restored it
     exactly as submitted — submit buttons disabled forever,
     aria-busy stuck, the only way out a manual reload (HQ/shop/
     auth plain forms; Chrome's no-store blocks bfcache, Firefox/
     Safari/WebView restore). Unlock what we locked; the saved
     scroll key belongs to the redirect landing that never came,
     so drop it instead of jumping on the next fresh load. */
  window.addEventListener('pageshow', function (ev) {
    if (!ev.persisted) return;
    document.querySelectorAll('form[data-bw-submitting117]').forEach(function (f117) { delete f117.dataset.bwSubmitting117; }); /* loop117 */
    document.querySelectorAll('[data-bw-submit-lock]').forEach(function (b) {
      b.disabled = false; b.removeAttribute('data-bw-submit-lock');
      var f = b.closest ? b.closest('form') : null;
      if (f) f.removeAttribute('aria-busy');
    });
    try { sessionStorage.removeItem('bw-scroll:' + location.pathname); } catch (e) { }
  });
  try {
    var savedY = sessionStorage.getItem('bw-scroll:' + location.pathname);
    if (savedY !== null) {
      sessionStorage.removeItem('bw-scroll:' + location.pathname);
      var yPos = parseInt(savedY, 10) || 0;
      if (yPos > 0) {
        var applyY = function () { window.scrollTo(0, yPos); };
        applyY();
        window.addEventListener('load', applyY);
      }
    }
  } catch (e) { }

  // —— PWA (D-16): non-HQ sites register the service worker; the install prompt shows a header button only when the browser deems it installable ——
  var bwSite = document.documentElement.getAttribute('data-site') || '';
  if ('serviceWorker' in navigator && bwSite !== 'hq' && !window.BW_BASE) {
    // BW_BASE set = a path-prefixed preview deployment (/deta): never
    // register the production SW there — its scope would fight the
    // real surface's worker on the same origin.
    window.addEventListener('load', function () { navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then(function (r) { if (r && r.update) r.update().catch(function () { }); }).catch(function () { }); });
  }
  var installEvt = null;
  var installBtn = document.querySelector('[data-install]');
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault();
    installEvt = e;
    if (installBtn && bwSite !== 'hq') installBtn.hidden = false;
  });
  if (installBtn) installBtn.addEventListener('click', function () {
    if (!installEvt) return;
    var ev2 = installEvt; installEvt = null; installBtn.hidden = true;
    ev2.prompt();
    if (ev2.userChoice) ev2.userChoice.catch(function () { });
  });
  window.addEventListener('appinstalled', function () { installEvt = null; if (installBtn) installBtn.hidden = true; });

  // —— CSRF (T-73): same-origin write requests automatically carry the X-CSRF-Token header (the token is issued by the server per session
  // and written in the page meta). Inline fetches and module scripts on all pages share this fallback; form surfaces use the server-injected
  // hidden fields and do not pass through here. Headers only, bodies untouched; GET / cross-origin requests are not touched.
  var csrfMeta = document.querySelector('meta[name="bw-csrf"]');
  var csrfTok = csrfMeta ? csrfMeta.getAttribute('content') : '';
  if (csrfTok && window.fetch) {
    var rawFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        var method = ((init && init.method) || (input && typeof input !== 'string' && input.method) || 'GET').toUpperCase();
        var url = typeof input === 'string' ? input : (input && input.url) || '';
        var sameOrigin = !url || url.charAt(0) === '/' || url.indexOf(window.location.origin) === 0;
        if (sameOrigin && method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
          init = init || {};
          var h = new Headers(init.headers || (typeof input !== 'string' && input && input.headers) || {});
          if (!h.has('X-CSRF-Token')) { h.set('X-CSRF-Token', csrfTok); init = Object.assign({}, init, { headers: h }); }
        }
      } catch (e) { /* a header failure never blocks the request itself */ }
      return rawFetch(input, init);
    };
  }

  // —— T-72: appearance preferences / highlight linkage / command palette / footer status ——
  // This section runs after DOMContentLoaded: ui.js (BwUi) comes after app.js in script order,
  // and by DOMContentLoaded it is ready.
  // T-80: module preferences live in one cross-site cookie (bw_mods,
  // same Domain as bw_theme) instead of per-subdomain localStorage, so a
  // choice made on the home /modules page applies on every subdomain.
  // Legacy per-origin keys (bw_themefx) are migrated once into the
  // cookie and then deleted, so old choices are not lost. (T-94: the
  // 'tab' and 'timer' modules retired with their surfaces — the
  // bottom tab bar and the floating timer bar are both gone; stale
  // cookie keys are simply ignored.)
  // T-103 (user ruling 2026-11-13, production-verified 2026-12-01): the
  // no-value default for fx is 'spread' — the smooth theme handover is
  // ON by default. A stored explicit choice (incl. the legacy-key
  // migration below) is never overridden; 'instant' remains the
  // opt-out on home /modules.
  var MODS_DEF = { fx: 'spread', fab: true, step: false, glass: false };
  function readMods() {
    var out = {};
    try {
      var m = document.cookie.match(/(?:^|; )bw_mods=([^;]*)/);
      if (m) { var o = JSON.parse(decodeURIComponent(m[1])); if (o && typeof o === 'object') out = o; }
    } catch (e) { }
    if (out.fx === undefined) {
      try {
        var lf = localStorage.getItem('bw_themefx');
        if (lf) {
          out.fx = lf === 'spread' ? 'spread' : 'instant';
          localStorage.removeItem('bw_themefx'); localStorage.removeItem('bw_tabstyle');
          var s = 'bw_mods=' + encodeURIComponent(JSON.stringify(out)) + '; path=/; max-age=31536000; SameSite=Lax';
          var d = document.documentElement.getAttribute('data-cookie-domain') || '';
          if (d) s += '; domain=' + d;
          document.cookie = s;
        }
      } catch (e) { }
    }
    return out;
  }
  function modGet(k) { var o = readMods(); return o[k] !== undefined ? o[k] : MODS_DEF[k]; }
  function hlNav() {
    if (!window.BwUi) return;
    var nav = document.querySelector('.bw-nav');
    if (!nav || !nav.getClientRects().length) return;
    var cur = nav.querySelector('.bw-navlink.is-cur');
    if (cur) window.BwUi.hl.move(nav, cur, false);
  }
  // Popover-open hooks (F2/F12/F37): move the indicator block to the current item; the long language list scrolls the current item to the panel's center
  // (F37: expansion aligns centered on the currently selected item).
  function onPopOpened(name, panel) {
    if (!window.BwUi) return;
    requestAnimationFrame(function () {
      window.BwUi.hl.sync(panel, 'button');
      if (name === 'lang') {
        var cur = panel.querySelector('[aria-selected="true"]');
        if (cur) cur.scrollIntoView({ block: 'center' });
      }
    });
  }
  function initT72() {
    // F10-4 segmented capsule (.bw-seg): page-level same-grade view switching; the indicator block slides to the current item
    if (window.BwUi) document.querySelectorAll('.bw-seg[data-hl-host]').forEach(function (seg) {
      window.BwUi.hl.sync(seg, seg.querySelector('a') ? 'a' : 'button');
    });
    // Generic host fallback: page inline scripts run before ui.js and a sync would be skipped, so a unified re-scan happens here
    // (hosts declare their child-item selector via data-hl-items; the default is button).
    if (window.BwUi) document.querySelectorAll('[data-hl-host]').forEach(function (host) {
      if (host.classList.contains('bw-seg') || host.classList.contains('bw-nav')) return;
      window.BwUi.hl.sync(host, host.getAttribute('data-hl-items') || 'button');
    });
    var fab = document.querySelector('.fab-post');
    if (fab) {
      // T-80: the scroll action button is an optional module; off hides it.
      if (modGet('fab') === false) { fab.style.display = 'none'; }
      else {
        var onScr = function () { fab.classList.toggle('min', window.scrollY > 260); };
        window.addEventListener('scroll', onScr, { passive: true }); onScr();
      }
    }
    hlNav();
    // Footer status row (F36 set 8): the same-origin /status.json (reading the data/status.json convention) lights the status dot
    var stLink = document.querySelector('[data-status-link]');
    if (stLink && window.fetch) {
      /* loopcont35: one retry on channel loss (empty/5xx/network) —
         a single lost body left the status dot stale for the page life. */
      var stFetch35 = function (try35) {
        var stCtl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        if (stCtl) setTimeout(function () { try { stCtl.abort(); } catch (e) {} }, 15000);
        return fetch((window.BW_BASE || '') + '/status.json', { signal: stCtl ? stCtl.signal : undefined })
          .then(function (r) { return r.ok ? r.json().catch(function () { return null; }) : null; })
          .then(function (j) {
            if (j == null && !try35) return new Promise(function (r35) { setTimeout(r35, 800); }).then(function () { return stFetch35(1); });
            return j;
          })
          .catch(function () {
            if (!try35) return new Promise(function (r35) { setTimeout(r35, 800); }).then(function () { return stFetch35(1); });
            return null;
          });
      };
      stFetch35(0).then(function (j) {
        if (!j || j.ok === null || j.ok === undefined) return;
        var tx = stLink.querySelector('[data-status-tx]');
        var S = window.BW_STRINGS || {};
        // T-88: the same read lights every status dot on the page —
        // the footer row and the drawer's Help row agree by construction.
        document.querySelectorAll('[data-status-dot]').forEach(function (d) { d.classList.add(j.ok ? 'ok' : 'bad'); });
        if (tx) tx.textContent = j.ok ? (S.statusOk || tx.textContent) : (S.statusBad || tx.textContent);
      }).catch(function () { });
    }
    var top = document.querySelector('[data-toplink]');
    if (top) {
      top.addEventListener('click', function () {
        if (window.BwUi) window.BwUi.toTop(); else window.scrollTo(0, 0);
        /* loopnight67: the button aria-hides itself at the top while
           focused, dropping keyboard focus to <body>. Land on the
           page heading/main instead (back-to-top pattern). */
        var dest = document.querySelector('main h1, main, h1');
        if (dest) { if (!dest.hasAttribute('tabindex')) dest.setAttribute('tabindex', '-1'); dest.focus({ preventScroll: true }); }
      });
      // T-163: the back-to-top button floats viewport-bottom-centre and
      // is only offered after a deep scroll (>600px). It hides again
      // near the top, and while the footer is on screen — so it never
      // covers the footer badges or the last content line.
      var footEl = document.querySelector('.bw-footer');
      var footInView = false, topTick = false;
      var syncTop = function () {
        topTick = false;
        var on = window.scrollY > 600 && !footInView;
        top.classList.toggle('is-on', on);
        top.setAttribute('aria-hidden', on ? 'false' : 'true');
        top.tabIndex = on ? 0 : -1;
      };
      window.addEventListener('scroll', function () {
        if (!topTick) { topTick = true; window.requestAnimationFrame(syncTop); }
      }, { passive: true });
      if (footEl && window.IntersectionObserver) {
        new IntersectionObserver(function (es) { footInView = es[0].isIntersecting; syncTop(); }).observe(footEl);
      }
      syncTop();
    }
    // Command palette (F30): the header search button, the drawer's
    // search row, and Ctrl/Cmd K all open the same palette; its page
    // items are read from the site drawer's destination rows (T-88:
    // the header nav they used to come from no longer exists).
    function openCmdk(ev) {
      if (!window.BwUi || !BwUi.openCmdk) { openDrawer(); return; } /* loop150: palette button was dead without ui.js; drawer holds the same destinations */
      // Batch C (PM-01): snapshot the invoking button's rect BEFORE
      // closeDrawer() — the drawer search row's home slides off-canvas
      // with the drawer, and its rect must be the on-screen one at tap
      // time. Keyboard opens (Cmd/Ctrl+K) pass no event: anchor stays
      // null and the palette keeps its top-centre fallback origin.
      var anchor = null;
      var t = ev && ev.currentTarget;
      if (t && t.getBoundingClientRect) {
        var r0 = t.getBoundingClientRect();
        anchor = { left: r0.left, top: r0.top, width: r0.width, height: r0.height };
      }
      closeDrawer();
      var S = window.BW_STRINGS || {};
      var items = [];
      document.querySelectorAll('[data-dnav]').forEach(function (a) {
        // App/Web Batch A: the palette follows the same entry
        // classification as the drawer — web-only pages do not
        // surface inside Life; exit rows open through the browser.
        if (window.BwSurface && !BwSurface.entryVisible(a.getAttribute('data-bw-entry'))) return;
        var tx = a.querySelector('.bw-drow-tx');
        var item = { group: S.cmdkPages || 'Pages', label: (tx ? tx.textContent : a.textContent || '').trim(), hint: '' };
        if (a.getAttribute('data-bw-exit') === 'browser' && window.BwSurface && BwSurface.isLifeApp()) {
          item.run = function () { BwSurface.openWeb(a.href); };
        } else item.href = a.href;
        items.push(item);
      });
      /* loopnight111: theme row was offered even with no theme
         control on the page (chat palette already gated it) —
         picking it did nothing. */
      if (document.querySelector('[data-theme-opt]')) items.push({ group: S.cmdkActions || 'Actions', label: S.themeLabel || 'Theme', keys: 'theme dark light', run: function () {
        var cur = document.documentElement.getAttribute('data-theme');
        var target = document.querySelector('[data-theme-opt="' + (cur === 'ink' ? 'light' : 'ink') + '"]');
        if (target) target.click();
      } });
      if (stLink) {
        var stItem = { group: S.cmdkPages || 'Pages', label: S.statusPage || 'Status' };
        if (window.BwSurface && BwSurface.isLifeApp()) stItem.run = function () { BwSurface.openWeb(stLink.href); };
        else stItem.href = stLink.href;
        items.push(stItem);
      }
      window.BwUi.openCmdk(items, anchor);
    }
    document.querySelectorAll('[data-cmdk]').forEach(function (b) { b.addEventListener('click', openCmdk); });
    document.addEventListener('keydown', function (ev) {
      /* loopnight67: AltGr (Ctrl+Alt on de layouts) and Ctrl+Shift+K
         (browser console) are not the palette shortcut.
         loopnight111: composing guard + physical KeyK, matching
         the chat surface (IME candidate keys / non-Latin layouts). */
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.altKey || ev.shiftKey) return;
      if ((ev.ctrlKey || ev.metaKey) && (ev.key === 'k' || ev.key === 'K' || ev.code === 'KeyK')) { ev.preventDefault(); openCmdk(); }
    });
    // Tab bar auto-hide: REMOVED by user ruling 2026-11-13 (it was a
    // T-88 sketch addition). The bottom bar is permanently resident —
    // no scroll listener ever hides it. Do not re-add a hide behaviour.
  }
  // Note: when a defer script executes, readyState is already interactive; do not run early on that basis —
  // ui.js comes after app.js in script order, so we must wait for DOMContentLoaded (which fires only after all defer scripts have run).
  if (window.BwUi || document.readyState === 'complete') initT72();
  else document.addEventListener('DOMContentLoaded', initT72);
  var rzT = 0;
  window.addEventListener('resize', function () { clearTimeout(rzT); rzT = setTimeout(function () { hlNav(); }, 120); });

  /* Plugin trial page controls (UX fix 2026-11-21): the self-built
     dropdown (.mk-dd) and switch (.mk-sw) rendered by the market's
     /use page. Both write their value into the hidden input inside
     the same wrapper, so the form submits plain values with no JS
     dependency beyond open/close. Guarded by element presence — the
     code is inert on every other surface. */
  function initMkControls() {
    document.querySelectorAll('[data-mk-dd]').forEach(function (dd) {
      var btn = dd.querySelector('.mk-dd-btn');
      var list = dd.querySelector('.mk-dd-list');
      var input = dd.querySelector('input[type="hidden"]');
      var label = dd.querySelector('[data-mk-dd-label]');
      if (!btn || !list || !input) return;
      function close(refocus) { var was = !list.hidden; list.hidden = true; dd.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); if (was && refocus) btn.focus({ preventScroll: true }); }
      function open() {
        document.querySelectorAll('[data-mk-dd].open').forEach(function (o) { if (o !== dd) { o.classList.remove('open'); var l = o.querySelector('.mk-dd-list'); if (l) l.hidden = true; var b = o.querySelector('.mk-dd-btn'); if (b) b.setAttribute('aria-expanded', 'false'); } });
        list.hidden = false; dd.classList.add('open'); btn.setAttribute('aria-expanded', 'true');
        /* loopnight62: keyboard parity with BwUi.pickField — focus the
           selected option on open, arrows/Home/End move, Escape and
           picking return focus to the trigger (was: focus fell to
           <body> when the focused option hid). */
        var sel = list.querySelector('[aria-selected="true"]') || list.querySelector('[data-mk-dd-val]');
        if (sel) { try { sel.focus({ preventScroll: true }); } catch (e) { sel.focus(); } if (sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' }); }
      }
      btn.addEventListener('click', function () { if (list.hidden) open(); else close(true); });
      btn.addEventListener('keydown', function (ev) {
        if ((ev.key === 'ArrowDown' || ev.key === 'ArrowUp') && list.hidden) { ev.preventDefault(); open(); }
      });
      list.addEventListener('keydown', function (ev) {
        if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); close(true); return; }
        if (['ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return;
        var items = Array.prototype.slice.call(list.querySelectorAll('[data-mk-dd-val]'));
        var i = items.indexOf(document.activeElement);
        if (!items.length) return;
        ev.preventDefault();
        var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
          : ev.key === 'ArrowDown' ? Math.min(items.length - 1, i + 1) : Math.max(0, i - 1);
        items[next].focus({ preventScroll: true });
        if (items[next].scrollIntoView) items[next].scrollIntoView({ block: 'nearest' });
      });
      list.querySelectorAll('[data-mk-dd-val]').forEach(function (it) {
        it.addEventListener('click', function () {
          input.value = it.getAttribute('data-mk-dd-val') || '';
          if (label) label.textContent = it.textContent;
          list.querySelectorAll('[data-mk-dd-val]').forEach(function (o) { o.setAttribute('aria-selected', o === it ? 'true' : 'false'); });
          close(true); /* loopnight62 focus return */
        });
      });
      document.addEventListener('click', function (ev) { if (!dd.contains(ev.target)) close(list.contains(document.activeElement)); }); /* loopnight62: focus inside the hiding list returns to the trigger */
      document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape' && !list.hidden && dd.contains(document.activeElement)) close(true); }); /* loopnight62: only the open, focused dropdown answers Escape */
    });
    document.querySelectorAll('[data-mk-sw]').forEach(function (sw) {
      var input = sw.parentNode ? sw.parentNode.querySelector('input[type="hidden"]') : null;
      if (!input) return;
      sw.addEventListener('click', function () {
        var on = sw.getAttribute('aria-checked') !== 'true';
        sw.setAttribute('aria-checked', on ? 'true' : 'false');
        input.value = on ? 'true' : 'false';
      });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMkControls);
  else initMkControls();

  // —— T-144 B6: navigation timing probe (page-switch flash diagnosis).
  // Every load records its segment timings into a sessionStorage ring
  // (last 12): network wait (request -> first byte), SSR time (the
  // server's own Server-Timing), download, DOM parse, first contentful
  // paint, the moment the above-fold .rv blocks finished lighting, and
  // whether the inline reveal insurance had to fire. Read it on any
  // device with BwNavProbe.dump() — production numbers come from real
  // phones, not from a local millisecond baseline.
  try {
    window.addEventListener('load', function () {
      setTimeout(function () {
        try {
          var nav = performance.getEntriesByType('navigation')[0];
          if (!nav) return;
          var ssr = null;
          if (nav.serverTiming) nav.serverTiming.forEach(function (t) { if (t.name === 'ssr') ssr = Math.round(t.duration); });
          var fcp = null;
          performance.getEntriesByType('paint').forEach(function (p) { if (p.name === 'first-contentful-paint') fcp = Math.round(p.startTime); });
          var lcp = null;
          try { var lcpEs = performance.getEntriesByType('largest-contentful-paint'); if (lcpEs.length) lcp = Math.round(lcpEs[lcpEs.length - 1].startTime); } catch (e) { /* best effort */ }
          var cls = null;
          try { var shEs = performance.getEntriesByType('layout-shift'); if (shEs.length) { var sum = 0; shEs.forEach(function (en) { if (!en.hadRecentInput) sum += en.value; }); cls = Math.round(sum * 1000) / 1000; } } catch (e) { /* best effort */ }
          var rvMs = null;
          var above = Array.prototype.filter.call(document.querySelectorAll('.rv'), function (e) {
            var r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight;
          });
          if (!above.length) rvMs = 0;
          else if (above.every(function (e) { return e.classList.contains('in'); })) rvMs = Math.round(performance.now());
          var rec = {
            path: location.pathname, at: new Date().toISOString(),
            waitMs: Math.round(nav.responseStart - nav.requestStart),
            ssrMs: ssr,
            downloadMs: Math.round(nav.responseEnd - nav.responseStart),
            domMs: Math.round(nav.domInteractive - nav.responseEnd),
            fcpMs: fcp, lcpMs: lcp, cls: cls, loadMs: Math.round(nav.loadEventEnd || performance.now()),
            rvMs: rvMs, rvInsured: window.__bwRvInsured || 0,
            type: nav.type,
          };
          var key = 'bwNavProbe';
          var ring = [];
          try { ring = JSON.parse(sessionStorage.getItem(key) || '[]'); if (!Array.isArray(ring)) ring = []; } catch (e) { ring = []; } /* loopnight13 shape */
          ring.push(rec); while (ring.length > 12) ring.shift();
          try { sessionStorage.setItem(key, JSON.stringify(ring)); } catch (e) { /* private mode */ }
        } catch (e) { /* probe never breaks the page */ }
      }, 600);
    });
    window.BwNavProbe = {
      dump: function () { try { return JSON.parse(sessionStorage.getItem('bwNavProbe') || '[]'); } catch (e) { return []; } },
      clear: function () { try { sessionStorage.removeItem('bwNavProbe'); } catch (e) { /* noop */ } },
    };
  } catch (e) { /* probe never breaks the page */ }

  /* loopnight104: the shop product-detail main image opens the
     shared viewer (zoom/save/share) like chat images. Product
     cards keep tap-to-detail; only the detail picture itself is
     the viewer entry. Glyph-level product art is inline SVG with
     no <img>, so it simply does not match. */
  document.addEventListener('click', function (ev) {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
    var im = ev.target && ev.target.closest ? ev.target.closest('.pd-img img') : null;
    if (!im || !im.src) return;
    ev.preventDefault();
    var title = document.querySelector('h1');
    if (window.BwUi && BwUi.openImage) BwUi.openImage([{ src: im.currentSrc || im.src, alt: im.alt || '', name: title ? title.textContent.trim() : '' }], 0);
    else window.BwImgFallback150(im.currentSrc || im.src, im.alt || (title ? title.textContent.trim() : '')); /* loop150 */
  });

  /* loopnight106: print / PDF parity — collapsed <details> content
     and below-fold lazy images are silently missing from paper.
     Open details and force lazy images eager for the print pass,
     then restore exactly what was closed (never the user's own
     open state). app.js loads on every chrome page. */
  var bwPrintOpened106 = [];
  window.addEventListener('beforeprint', function () {
    bwPrintOpened106 = [];
    document.querySelectorAll('details:not([open])').forEach(function (d) {
      d.open = true; bwPrintOpened106.push(d);
    });
    document.querySelectorAll('img[loading="lazy"]').forEach(function (im) { im.loading = 'eager'; });
  });
  window.addEventListener('afterprint', function () {
    bwPrintOpened106.forEach(function (d) { d.open = false; });
    bwPrintOpened106 = [];
  });
})();
