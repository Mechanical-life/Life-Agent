// public/ui.js — BwUi, the site group's shared interaction library (the T-72 final table implemented, zero dependencies).
// Components: highlight mover hl (F2/F10/F11/F29 share one indicator block with true displacement) / Toast (F9-2 floating bar with undo,
// F9-9 temporary receipts) / copy feedback (on-demand library: flip to a check + a small "copied" bubble + restore after about 1 second) /
// confirmation dialogs (F8-1 centered confirmation, F8-6 dangerous press-and-hold confirmation) / verification-code cell input (F3 = 1+5+6) /
// form validation (F5: blur validation + error orchestration) / password strength (F5-2) / snap slider (F6-5) /
// command palette (F30) / back-to-top (on-demand library). Copy is injected via window.BW_STRINGS (the chrome dictionary);
// component-level copy prefers the element's data-* attributes (pages render with their own dictionaries).
(function () {
  'use strict';
  var S = window.BW_STRINGS || {};
  function str(k, fb) { return S[k] || fb || k; }
  /* loopnight12: palette search folds accents like chat search. */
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
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  /* loopnight54: was a load-time snapshot — toggling the OS setting
     mid-session (competitors follow live, as sheet/bw-motion do by
     re-reading) left toasts/dialogs animating until reload. */
  var reducedMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var reduced = !!(reducedMq && reducedMq.matches);
  if (reducedMq) {
    var onReducedChange = function () { reduced = !!reducedMq.matches; };
    if (reducedMq.addEventListener) reducedMq.addEventListener('change', onReducedChange);
    else if (reducedMq.addListener) reducedMq.addListener(onReducedChange);
  }

  /* ============ Highlight mover (shared element, single indicator block, FLIP true displacement) ============ */
  // Principle: a resident indicator element lives inside the host; the target element's real offset is measured, then it moves over via transform+width/height
  // transitions; on rapid switching the browser retargets from the current frame (transitions are interruptible); keyboard driving adds
  // .bw-hl-kbd to the host for an instant cut (cmdk policy: no transitions for keyboard navigation).
  function hlEnsure(host) {
    var ind = host.querySelector(':scope > .bw-hl-ind');
    if (!ind) {
      ind = document.createElement('i');
      ind.className = 'bw-hl-ind';
      ind.setAttribute('aria-hidden', 'true');
      host.insertBefore(ind, host.firstChild);
    }
    if (!host.classList.contains('bw-hl-host')) host.classList.add('bw-hl-host');
    return ind;
  }
  function hlMove(host, el, animate) {
    var ind = hlEnsure(host);
    if (!el) { ind.classList.remove('on'); return; }
    var x = el.offsetLeft, y = el.offsetTop, w = el.offsetWidth, h = el.offsetHeight;
    if (!animate || reduced) {
      host.classList.add('bw-hl-init');
      ind.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      ind.style.width = w + 'px'; ind.style.height = h + 'px';
      ind.classList.add('on');
      // After a forced reflow, remove init; only later moves use transitions
      void ind.offsetWidth;
      host.classList.remove('bw-hl-init');
    } else {
      ind.style.transform = 'translate(' + x + 'px,' + y + 'px)';
      ind.style.width = w + 'px'; ind.style.height = h + 'px';
      ind.classList.add('on');
    }
  }
  // attach: among the elements matched by the items selector, the one with .is-cur (or aria-selected=true) is the current item;
  // after a click/change the caller updates .is-cur and calls BwUi.hl.sync(host, itemSel) again.
  function hlSync(host, itemSel) {
    var cur = host.querySelector(itemSel + '.is-cur') || host.querySelector(itemSel + '[aria-selected="true"]') || host.querySelector(itemSel + '.on');
    hlMove(host, cur, true);
  }

  /* ============ Anchor origin (Batch C: PM-01, UM-01/02 method) ============ */
  // Radix-style computed transform origin, reimplemented dependency-free:
  // the point on the popover closest to the trigger's centre, clamped
  // into the popover's box, written as the --bw-origin-x / --bw-origin-y
  // CSS vars the entry keyframes scale from (see app.css batch-C spec
  // comment at bw-pop-in). `anchor` may be an element or a plain rect
  // ({left, top, width, height}) snapshotted earlier — the cmdk caller
  // in app.js snapshots before closing the drawer its button lives in.
  // A null anchor clears the vars, leaving the CSS fallback (top
  // centre — the top-bar expansion point for keyboard-opened cmdk).
  function anchorOrigin(el, anchor) {
    if (!el) return;
    if (!anchor) {
      el.style.removeProperty('--bw-origin-x');
      el.style.removeProperty('--bw-origin-y');
      return;
    }
    var a = anchor.getBoundingClientRect ? anchor.getBoundingClientRect() : anchor;
    // Measure the LAYOUT box, not the mid-animation visual box: at open
    // time the entry keyframes already apply scale(.95) around the old
    // (centre) origin, which would shift the measured left edge by
    // ~(1-s)*centre ≈ 7px and bake that error into the origin. The
    // inline animation is suppressed for one synchronous measure, the
    // vars are set, then it is restored — all inside the caller's task,
    // before any paint, so the entry animation starts once, with the
    // origin already in place.
    var prevAnim = el.style.animation;
    el.style.animation = 'none';
    var p = el.getBoundingClientRect();
    if (p.width && p.height) {
      var x = Math.min(Math.max(a.left + a.width / 2 - p.left, 0), p.width);
      var y = Math.min(Math.max(a.top + a.height / 2 - p.top, 0), p.height);
      el.style.setProperty('--bw-origin-x', x.toFixed(1) + 'px');
      el.style.setProperty('--bw-origin-y', y.toFixed(1) + 'px');
    }
    el.style.animation = prevAnim;
  }

  /* ============ Toast（F9） ============ */
  function toastBox() {
    var box = document.getElementById('bw-toasts');
    if (!box) { box = document.createElement('div'); box.id = 'bw-toasts'; box.setAttribute('aria-live', 'polite'); document.body.appendChild(box); }
    return box;
  }
  var ERR_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.2"/><path d="M12 7.4v5.4"/><path d="M12 16.4v.2"/></svg>';
  // T-144 B6 (design §5.3): error bars stack — when several errors are
  // live, only the newest shows its full body; the older ones collapse
  // to a one-line peek behind it (class .stacked) instead of paving
  // the screen, and a fourth live error retires the oldest.
  function stackErrors(box) {
    var errs = box.querySelectorAll('.bw-toast.err');
    errs.forEach(function (el, i) {
      /* loopnight76: .stacked hides the toast's buttons (display:
         none) — stacking the error the keyboard user is standing
         on dropped focus to <body> and hid its close button.
         The focused error stays expanded; the rest still peek. */
      var focused76 = el.contains(document.activeElement);
      el.classList.toggle('stacked', i < errs.length - 1 && !focused76);
      if (i < errs.length - 3 && el._bwDismiss && !focused76) el._bwDismiss();
    });
  }
  function toast(msg, opts) {
    opts = opts || {};
    var box = toastBox();
    // T-233: identical live toasts collapse into one. A repeated
    // failure (read-aloud retries, a flapping connection) used to
    // pave the screen with copies of the same pill — three stacked
    // "read-aloud failed" bars on the user's phone is what reported
    // this. A second call with the same message and the same
    // error-ness now refreshes the live toast's stack position
    // instead of adding another copy.
    /* loopnight76: dedup keyed only on msg+err-ness, so a second
       action toast with the same text (delete chat A, then chat B
       inside the 8s undo window — both "Chat deleted" + Undo)
       refreshed the FIRST toast and returned its dismiss: the
       Undo button still restored A, B had no undo at all, and
       the refreshed timer outlived A's server-delete deadline
       (undo after it resurrected a server-deleted chat locally).
       Only plain notices dedup; anything carrying an action,
       sub-line, key, receipt form or dismiss hook is its own
       toast. */
    var plain76 = !opts.actionLabel && !opts.altLabel && !opts.onAction &&
      !opts.onAlt && !opts.onDismiss && !opts.key && !opts.sub && !opts.timeout;
    var dup = null;
    if (plain76) box.querySelectorAll('.bw-toast').forEach(function (cand) {
      if (!dup && !cand._bwGone && cand._bwPlain && cand._bwMsg === msg &&
          !!cand._bwErr === !!opts.err && !!cand._bwReceipt === !!opts.receipt) dup = cand;
    });
    if (dup) {
      box.appendChild(dup);
      if (dup._bwArm) dup._bwArm(); // loopnight5: a repeat refreshes its lifetime, not just its position
      if (opts.err) stackErrors(box);
      return dup._bwDismiss;
    }
    // loopnight5: opts.key replaces the live toast with the same key
    // in place (compressing -> compressed is ONE bar updating, not
    // two stacked bars), and plain notices cap at 3 live so a burst
    // of failures can never pave the screen.
    if (opts.key) {
      box.querySelectorAll('.bw-toast').forEach(function (cand) {
        if (!cand._bwGone && cand._bwKey === opts.key && cand._bwDismiss) cand._bwDismiss(true);
      });
    }
    if (!opts.err) {
      /* loopnight76: the plain cap silently retired the oldest
         non-error toast — including a live Undo bar, whose window
         then vanished with no onDismiss and no way back. Action
         toasts are exempt from the cap (they retire on their own
         timeout / close). */
      var plains = Array.prototype.filter.call(box.querySelectorAll('.bw-toast'), function (cand) {
        return !cand._bwGone && !cand._bwErr && !cand._bwAction;
      });
      while (plains.length >= 3) { var oldest = plains.shift(); if (oldest._bwDismiss) oldest._bwDismiss(true); }
    }
    var el = document.createElement('div');
    el.className = 'bw-toast';
    // Errors announce assertively (role=alert) even though the stack
    // container is a polite live region — the persistent offline bar
    // and a transient receipt must not share one announcement semantic.
    if (opts.err) { el.classList.add('err'); el.setAttribute('role', 'alert'); }
    if (opts.receipt) {
      el.innerHTML = '<span class="tk" aria-hidden="true">✓</span><span></span>';
      el.lastChild.textContent = msg;
    } else {
      if (opts.err) {
        var ic = document.createElement('span'); ic.className = 'bw-toast-ic'; ic.innerHTML = ERR_ICON; el.appendChild(ic);
      }
      var tx = document.createElement('span'); tx.className = 'bw-toast-tx';
      var span = document.createElement('span'); span.textContent = msg; tx.appendChild(span);
      if (opts.sub) { var sub = document.createElement('small'); sub.className = 'bw-toast-sub'; sub.textContent = opts.sub; tx.appendChild(sub); }
      el.appendChild(tx);
      if (opts.actionLabel) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = opts.actionLabel;
        b.addEventListener('click', function () { if (el._bwGone) return; dismiss(); if (opts.onAction) opts.onAction(); }); /* loopnight93: fading bar stayed clickable 220ms — undo fired twice */
        el.appendChild(b);
        if (opts.altLabel) {
          var b2 = document.createElement('button'); b2.type = 'button'; b2.className = 'bw-toast-alt'; b2.textContent = opts.altLabel;
          b2.addEventListener('click', function () { if (el._bwGone) return; dismiss(); if (opts.onAlt) opts.onAlt(); }); /* loopnight93 */
          el.appendChild(b2);
        }
        // T-144 B3 (design §3.7 retention rule): an action-bearing
        // toast stays until the user acts on it or closes it — no
        // auto-dismiss timer. The × is the manual close.
        var x = document.createElement('button'); x.type = 'button'; x.className = 'bw-toast-x'; x.setAttribute('aria-label', str('closeB', 'Close')); x.textContent = '✕';
        x.addEventListener('click', function () { dismiss(); });
        el.appendChild(x);
      } else if (opts.err && !opts.receipt) {
        // §5.3: an error bar never vanishes on its own — with no action
        // buttons it still stays until the user closes it.
        var x2 = document.createElement('button'); x2.type = 'button'; x2.className = 'bw-toast-x'; x2.setAttribute('aria-label', str('closeB', 'Close')); x2.textContent = '✕';
        x2.addEventListener('click', function () { dismiss(); });
        el.appendChild(x2);
      } else if (!opts.receipt) {
        // -68: the top capsule is manually closable in every form
        // (iOS-banner posture) — a plain notice gets its × too; the
        // 1.1s receipt checkmark stays bare, it is gone before a
        // hand could reach it.
        var x3 = document.createElement('button'); x3.type = 'button'; x3.className = 'bw-toast-x'; x3.setAttribute('aria-label', str('closeB', 'Close')); x3.textContent = '✕';
        x3.addEventListener('click', function () { dismiss(); });
        el.appendChild(x3);
      }
    }
    box.appendChild(el);
    el._bwMsg = msg; el._bwErr = !!opts.err; el._bwKey = opts.key || '';
    el._bwPlain = plain76; el._bwReceipt = !!opts.receipt;
    el._bwAction = !!(opts.actionLabel || opts.altLabel);
    /* loopnight76: remember where focus was so dismissing a toast
       the user tabbed into hands focus back instead of <body>. */
    var returnFocus76 = document.activeElement;
    if (!returnFocus76 || returnFocus76 === document.body || el.contains(returnFocus76)) returnFocus76 = null;
    var gone = false;
    var timer = null;
    function arm(remain106) {
      clearTimeout(timer);
      /* loopnight8: an explicit timeout now also bounds action
         toasts (delete-undo window) instead of pinning them until
         manual close; action toasts without a timeout keep the
         stay-until-acted rule. loop106: remember the wall deadline
         so a bfcache restore can reconcile (below) instead of the
         frozen timer resurrecting an expired undo window. */
      var ms106 = remain106 != null ? remain106
        : opts.timeout ? opts.timeout
        : (!opts.actionLabel && !opts.err) ? (opts.receipt ? 1100 : 5000) : 0;
      el._bwDeadline106 = ms106 ? Date.now() + ms106 : 0;
      if (ms106) timer = setTimeout(function () { dismiss(); }, ms106);
    }
    arm();
    /* loopnight76: a plain notice vanished on its 5s timer even
       while hovered/focused (reading it, or tabbing to its x).
       Pause while the pointer or focus is inside; action toasts
       keep their hard timeout — the caller's undo deadline
       (server delete at 8s) must stay in step with the bar. */
    if (!opts.timeout && !opts.err) {
      el.addEventListener('mouseenter', function () { clearTimeout(timer); });
      el.addEventListener('mouseleave', arm);
      el.addEventListener('focusin', function () { clearTimeout(timer); });
      el.addEventListener('focusout', function (ev) { if (!el.contains(ev.relatedTarget)) arm(); });
    }
    function dismiss(silent) {
      if (gone) return; gone = true; el._bwGone = true; clearTimeout(timer);
      if (el.contains(document.activeElement) && returnFocus76 &&
          document.contains(returnFocus76) && returnFocus76.focus) {
        try { returnFocus76.focus({ preventScroll: true }); } catch (e) {}
      }
      if (!silent && opts.onDismiss) { try { opts.onDismiss(); } catch (e) {} }
      // loopnight5: replaced/capped toasts leave at once — a fading
      // ghost still reads as a second stacked bar.
      if (silent) { el.remove(); if (opts.err) stackErrors(box); return; }
      el.classList.add('out'); setTimeout(function () { el.remove(); if (opts.err) stackErrors(box); }, 220);
    }
    el._bwDismiss = dismiss; el._bwArm = arm;
    if (opts.err) stackErrors(box);
    return dismiss;
  }
  function receipt(msg) { return toast(msg, { receipt: true }); }

  /* ============ Segmented meter (T-144 B6, design §5.1) ============
     One stacked bar + legend chips, fed ONLY with real settled numbers
     (the caller assembles segments from ledger / run usage; a missing
     breakdown degrades to a single total segment — never an estimated
     split). Segment widths chase their targets over 400ms --ease-slide
     (the CSS transition); numbers are tabular so they never jitter.
     meterInto(host, segments, opts): segments = [{label, value, cls}]
     with cls one of seg-a / seg-b / seg-ink / seg-alt / seg-rest
     (colours: the --bw-seg-* tokens in app.css — bar, ring and legend
     share them); opts.total pins
     the denominator (e.g. round grant) — the remainder is appended as
     a .seg-rest segment by the caller when it wants one. */
  function meterInto(host, segments, opts) {
    opts = opts || {};
    if (!host) return null;
    var total = opts.total || segments.reduce(function (a, s) { return a + (Number(s.value) || 0); }, 0);
    host.innerHTML = '';
    host.classList.add('bw-meter');
    var bar = document.createElement('div'); bar.className = 'bw-meter-bar';
    var legend = document.createElement('div'); legend.className = 'bw-meter-legend';
    /* Min-visible widths, renormalised to 100%: a real but tiny
       segment (output 12 vs input thousands) still paints 2.5% and
       the others shrink to fit — never overflow-clipped away. The
       legend carries the true numbers. */
    var pcts = segments.map(function (s) {
      var v = Number(s.value) || 0;
      return v > 0 && total > 0 ? Math.max(2.5, v / total * 100) : 0;
    });
    var pctSum = pcts.reduce(function (a, x) { return a + x; }, 0);
    if (pctSum > 100) pcts = pcts.map(function (x) { return x * 100 / pctSum; });
    segments.forEach(function (s, si) {
      var v = Number(s.value) || 0;
      if (v <= 0) return;
      var seg = document.createElement('i');
      seg.className = s.cls || 'seg-a';
      seg.style.width = '0%';
      seg.dataset.w = pcts[si];
      bar.appendChild(seg);
      var chip = document.createElement('span'); chip.className = 'bw-meter-chip';
      var dot = document.createElement('i'); dot.className = s.cls || 'seg-a'; chip.appendChild(dot);
      var lt = document.createElement('span'); lt.textContent = s.label || ''; chip.appendChild(lt);
      var lv = document.createElement('b'); lv.textContent = opts.fmt ? opts.fmt(v) : String(Math.round(v * 100) / 100); chip.appendChild(lv);
      legend.appendChild(chip);
    });
    host.appendChild(bar);
    if (!opts.noLegend) host.appendChild(legend);
    // Chase: widths land a frame later so the transition runs.
    var chase = function () {
      bar.querySelectorAll('i').forEach(function (seg) { seg.style.width = seg.dataset.w + '%'; });
    };
    requestAnimationFrame(function () { requestAnimationFrame(chase); });
    /* rAF is throttled in hidden/background WebViews; without this
       fallback the bar can sit at 0% (invisible segments). */
    setTimeout(chase, 400);
    return host;
  }

  /* ============ Before/After compare slider (T-144 B6, design §5.5) ====
     Both images share one frame (same box, object-fit cover — a size
     mismatch can never fake a difference). The handle's hit area is
     wider than its visual disc (>=44px), drag is 1:1 with the pointer,
     the frame tilts at most 1.5deg while dragging and settles upright
     on release (fine pointers only; coarse pointers and reduced motion
     get neither tilt nor transition). Keyboard: the handle is a real
     slider (arrows / Home / End). */
  function compareInto(host, o) {
    if (!host) return null;
    /* loopnight74: renderAvState re-runs compareInto on every name
       keystroke while an avatar draft differs. The RO was deduped
       in loopnight56 but the four host pointer listeners were not:
       each keystroke stacked another set retaining its detached
       after-image/handle, a drag fired all of them, and the slider
       reset to 50 mid-typing. Same pair+labels = keep the live
       slider untouched; a changed pair removes the old handlers. */
    var cmpSrc = [o.before, o.after, o.beforeLabel || '', o.afterLabel || ''].join('\n');
    var cmpHash = 5381; /* loopnight74: hash, not the (data-URL) src itself */
    for (var ci = 0; ci < cmpSrc.length; ci++) cmpHash = ((cmpHash * 33) ^ cmpSrc.charCodeAt(ci)) >>> 0;
    var cmpKey = cmpSrc.length + ':' + cmpHash;
    if (host._bwCmpKey === cmpKey && host.querySelector('.bw-cmp-h')) {
      return host._bwCmpApi || null;
    }
    host._bwCmpKey = cmpKey;
    if (host._bwCmpHandlers) {
      var oh = host._bwCmpHandlers;
      host.removeEventListener('pointerdown', oh.down);
      host.removeEventListener('pointermove', oh.move);
      host.removeEventListener('pointerup', oh.end);
      host.removeEventListener('pointercancel', oh.end);
      host._bwCmpHandlers = null;
    }
    host.innerHTML = '';
    host.classList.add('bw-cmp');
    var pos = 50;
    var before = document.createElement('img'); before.className = 'bw-cmp-b'; before.alt = ''; before.decoding = 'async'; before.draggable = false; /* loopnight83: native image drag fought the compare handle */
    var afterW = document.createElement('div'); afterW.className = 'bw-cmp-aw';
    var after = document.createElement('img'); after.className = 'bw-cmp-a'; after.alt = ''; after.decoding = 'async'; after.draggable = false;
    /* loopnight51: a dead side rendered a broken icon in the frame;
       drop the img so the labelled empty side is the honest state. */
    before.addEventListener('error', function () { before.remove(); });
    after.addEventListener('error', function () { after.remove(); });
    before.src = o.before; after.src = o.after;
    afterW.appendChild(after);
    var lb = document.createElement('span'); lb.className = 'bw-cmp-tag t-b'; lb.textContent = o.beforeLabel || '';
    var la = document.createElement('span'); la.className = 'bw-cmp-tag t-a'; la.textContent = o.afterLabel || '';
    var handle = document.createElement('div'); handle.className = 'bw-cmp-h';
    handle.setAttribute('role', 'slider'); handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-label', o.afterLabel || 'After');
    handle.setAttribute('aria-valuemin', '0'); handle.setAttribute('aria-valuemax', '100');
    handle.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.5 6 4 12l4.5 6M15.5 6 20 12l-4.5 6"/></svg>';
    host.appendChild(before); host.appendChild(afterW); host.appendChild(lb); host.appendChild(la); host.appendChild(handle);
    var fine = window.matchMedia && window.matchMedia('(pointer:fine)').matches;
    function pinAfterWidth() { var w = host.clientWidth; if (w) after.style.width = w + 'px'; }
    pinAfterWidth();
    /* loopnight56: compareInto re-renders into the same host (avatar
       editor on every state paint) and stacked a ResizeObserver per
       render, each retaining its detached after-image. Disconnect
       the previous one first. */
    if (host._bwCmpRo) { try { host._bwCmpRo.disconnect(); } catch (e) {} host._bwCmpRo = null; }
    if (window.ResizeObserver) { host._bwCmpRo = new ResizeObserver(pinAfterWidth); host._bwCmpRo.observe(host); }
    function setPos(p, fromDrag) {
      pos = Math.max(0, Math.min(100, p));
      afterW.style.width = pos + '%';
      handle.style.left = pos + '%';
      handle.setAttribute('aria-valuenow', String(Math.round(pos)));
      if (fromDrag && fine && !reduced) {
        var tilt = Math.max(-1.5, Math.min(1.5, (pos - 50) / 50 * 1.5));
        host.style.transform = 'rotate(' + tilt.toFixed(2) + 'deg)';
      }
    }
    setPos(50, false);
    var dragging = false, dragPid = null;
    function fromEvent(e) {
      var r = host.getBoundingClientRect();
      if (!r.width) return;
      setPos((e.clientX - r.left) / r.width * 100, true);
    }
    function onDown(e) {
      if (dragging) return; /* loopnight84: second finger guard */
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      dragging = true; dragPid = e.pointerId;
      try { if (host.setPointerCapture && e.pointerId !== undefined) host.setPointerCapture(e.pointerId); } catch (err) {}
      fromEvent(e); e.preventDefault();
    }
    function onMove(e) { if (dragging && e.pointerId === dragPid) fromEvent(e); }
    function endDrag(e) { if (e && e.pointerId !== undefined && e.pointerId !== dragPid) return; dragging = false; dragPid = null; host.style.transform = ''; }
    host._bwCmpHandlers = { down: onDown, move: onMove, end: endDrag }; /* loopnight74 */
    host.addEventListener('pointerdown', onDown);
    host.addEventListener('pointermove', onMove);
    host.addEventListener('pointerup', endDrag);
    host.addEventListener('pointercancel', endDrag);
    handle.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { setPos(pos - 4, false); e.preventDefault(); }
      else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { setPos(pos + 4, false); e.preventDefault(); }
      else if (e.key === 'Home') { setPos(0, false); e.preventDefault(); }
      else if (e.key === 'End') { setPos(100, false); e.preventDefault(); }
    });
    host._bwCmpApi = { setPos: setPos, el: host }; /* loopnight74 */
    return host._bwCmpApi;
  }

  /* loop98: release the fluid-media placeholder floor (app.css)
     when the media actually lands. Load/loadedmetadata do not
     bubble; capture on document catches them (same shape as
     agent-chat's capture error handler for md-img). ui.js is
     defer-loaded site-wide before agent-chat/four-surfaces,
     which create every fluid face, so no load can race ahead of
     the listener. Only the five floored faces are marked; error
     paths already replace/remove them. */
  document.addEventListener('load', function (ev) {
    var t = ev.target;
    if (t && t.tagName === 'IMG' && t.classList &&
        (t.classList.contains('md-img') || t.classList.contains('bw-card-shot') ||
         t.classList.contains('fs-prev-img') || t.classList.contains('bw-filereader-img'))) {
      t.classList.add('is-loaded');
    }
  }, true);
  document.addEventListener('loadedmetadata', function (ev) {
    var t = ev.target;
    if (t && t.tagName === 'VIDEO' && t.classList &&
        (t.classList.contains('fs-prev-img') || t.classList.contains('bw-filereader-media'))) {
      t.classList.add('is-loaded');
    }
  }, true);

  /* ============ Offline / online error bar (T-144 B6, design §5.3) ====
     Network loss is one of the float bar's named triggers: it raises
     the persistent error form (no auto-dismiss) and retires it with a
     receipt when the connection returns. Copy comes from the chrome
     dictionary (BW_STRINGS), with English fallbacks. */
  var netDismiss = null;
  if (typeof window.addEventListener === 'function') {
    var showOffline = function () {
      if (netDismiss) return;
      // loopnight5: closing the bar by hand clears the state, so a
      // later drop re-shows it and recovery does not receipt a bar
      // the user already dismissed.
      netDismiss = toast(str('netOffT', 'Connection lost'), { err: true,
        sub: str('netOffSub', 'You are offline. Messages you send are saved on this device and go out when the connection returns.'), /* loopnight107: was 'will not go through' — false since the main-chat queue, and now group/DM queues too */
        onDismiss: function () { netDismiss = null; } });
    };
    window.addEventListener('offline', showOffline);
    /* loopnight70: the offline bar is frozen with the page — go
       offline, navigate away, come back online via bfcache and the
       bar still claims the connection is lost (or the reverse).
       Reconcile against navigator.onLine on restore. */
    window.addEventListener('pageshow', function (ev) {
      if (!ev.persisted || typeof navigator === 'undefined') return;
      if (navigator.onLine === false) showOffline();
      else if (netDismiss) { var d = netDismiss; netDismiss = null; d(true); }
    });
    /* loop106: timed toasts freeze with the page in bfcache — go
       away past a delete-undo deadline, come back, and the bar
       still offered Undo although the server delete already
       landed (undo then resurrected it locally); a plain notice
       likewise reappeared stale. On restore, expired timed
       toasts dismiss (onDismiss fires, as on timeout) and live
       ones re-arm to their wall deadline. Err bars have no
       deadline and stay (offline bar reconciles above). */
    window.addEventListener('pageshow', function (ev) {
      if (!ev.persisted) return;
      var box106 = document.getElementById('bw-toasts');
      if (!box106) return;
      box106.querySelectorAll('.bw-toast').forEach(function (el106) {
        if (!el106._bwDeadline106 || el106._bwGone) return;
        var left106 = el106._bwDeadline106 - Date.now();
        if (left106 <= 0) { if (el106._bwDismiss) el106._bwDismiss(); }
        else if (el106._bwArm) el106._bwArm(left106);
      });
    });
    window.addEventListener('online', function () {
      if (!netDismiss) return;
      var d = netDismiss; netDismiss = null; d(true);
      receipt(str('netBackT', 'Back online'));
    });
    if (typeof navigator !== 'undefined' && navigator.onLine === false) setTimeout(showOffline, 600);
  }

  /* ============ Copy feedback (new on-demand library entry) ============ */
  function copyText(text) {
    /* loopnight109: copying '' resolved and toasted Copied while
       the clipboard kept whatever stale text it had (empty code
       block, missing copy target, empty compare reply). */
    if (!String(text == null ? '' : text)) return Promise.reject(new Error('copy-empty'));
    /* loopnight38: a REJECTED clipboard promise (permission,
       non-secure context, iframe policy) never fell back — the
       copy just failed although execCommand would have worked.
       agent-chat/miniapp already fell back; ui/four-surfaces did not. */
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () { return copyTextFallback(text); });
    }
    return copyTextFallback(text);
  }
  function copyTextFallback(text) {
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.readOnly = true;
      ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0';
      /* loopnight109: the fallback stole focus/selection and never
         gave it back (composer cursor lost after a copy); iOS also
         needs an explicit selection range, select() alone is a no-op. */
      var prevFocus = document.activeElement;
      var prevSel = null;
      try { var gs = window.getSelection(); if (gs && gs.rangeCount) prevSel = gs.getRangeAt(0).cloneRange(); } catch (e) {}
      document.body.appendChild(ta); ta.focus({ preventScroll: true }); ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
      /* loopnight10: execCommand returns false when the copy is
         refused (no user gesture / old WebView) — resolving anyway
         painted a false "Copied". Only a true result resolves. */
      var okCopy = false;
      try { okCopy = document.execCommand('copy'); } catch (e) { okCopy = false; }
      if (okCopy) resolve(); else reject(new Error('copy-refused'));
      ta.remove();
      try { if (prevFocus && prevFocus.isConnected && prevFocus.focus) prevFocus.focus({ preventScroll: true }); } catch (e) {}
      try { if (prevSel) { var gs2 = window.getSelection(); gs2.removeAllRanges(); gs2.addRange(prevSel); } } catch (e) {}
    });
  }
  function copyFeedback(btn, text) {
    copyText(text).then(function () {
      if (btn && btn.classList && btn.classList.contains('bw-copy-btn')) {
        btn.dataset.state = 'copied';
        clearTimeout(btn._bwCopyT);
        btn._bwCopyT = setTimeout(function () { btn.removeAttribute('data-state'); }, 1200);
      } else if (btn) {
        if (!btn.dataset.origHtml) btn.dataset.origHtml = btn.innerHTML;
        btn.classList.add('done');
        btn.innerHTML = '<span aria-hidden="true">✓</span> ' + esc(str('copied', 'Copied'));
        /* loopnight56: a second copy inside the window was cut short
           by the first restore timer, and origHtml was never cleared
           so a later label change got overwritten by the stale
           snapshot. One timer, snapshot dropped on restore. */
        clearTimeout(btn._bwCopyT);
        btn._bwCopyT = setTimeout(function () {
          btn.classList.remove('done');
          if (btn.dataset.origHtml) { btn.innerHTML = btn.dataset.origHtml; delete btn.dataset.origHtml; }
        }, 1200); /* loop107: one label/morph window site-wide */
      }
      receipt(str('copied', 'Copied'));
    }).catch(function () {
      /* loopcont16: failure used to end at a long-press instruction
         (dead end where long-press copy is blocked — shop pay
         address / licence key ride this path). Manual sheet with
         the exact text, like the chat face. loop107: the failure
         notice was a receipt — check-mark glyph + 1.1s — reading
         as success; with the sheet open it is a plain closable
         notice, and with nothing to copy (no sheet) an error bar
         that stays until closed, like every other copy face. */
      if (String(text == null ? '' : text)) { toast(str('copyFailed', 'Copy failed')); manualCopy(text); }
      else toast(str('copyFailed', 'Copy failed'), { err: true });
    });
  }
  function manualCopy(text) {
    var old = document.querySelector('.bw-manualcopy-ov');
    if (old) { if (old._bwClose166) old._bwClose166(); else old.remove(); }
    var ov = document.createElement('div'); ov.className = 'bw-confirm-ov bw-manualcopy-ov';
    var card = document.createElement('div'); card.className = 'bw-confirm';
    card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-label', str('manualCopyB', 'Copy manually'));
    var release = null, closed = false;
    function close() { if (closed) return; closed = true; if (release) release(); ov.remove(); }
    ov._bwClose166 = close;
    var h = document.createElement('h2'); h.textContent = str('manualCopyB', 'Copy manually');
    var p = document.createElement('p');
    p.textContent = str('manualCopyHint', 'Tap Select all, then copy from the system menu — or retry.');
    var ta = document.createElement('textarea');
    ta.readOnly = true; ta.value = String(text == null ? '' : text);
    ta.setAttribute('aria-label', str('manualCopyB', 'Copy manually'));
    ta.style.cssText = 'display:block;width:100%;box-sizing:border-box;min-height:120px;max-height:40vh;margin:8px 0;padding:10px;border-radius:12px;font:inherit;resize:vertical';
    card.appendChild(h); card.appendChild(p); card.appendChild(ta);
    function act(label, fn, primary) {
      var b = document.createElement('button'); b.type = 'button';
      b.className = 'btn ' + (primary ? 'primary' : 'ghost'); b.textContent = label;
      b.style.cssText = 'display:block;width:100%;margin:8px 0;min-height:48px';
      b.addEventListener('click', fn); card.appendChild(b); return b;
    }
    act(str('selectAllB', 'Select all'), function () {
      ta.focus({ preventScroll: true }); ta.select();
      try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    }, true);
    act(str('retryB', 'Retry'), function () {
      copyText(ta.value).then(function () { close(); receipt(str('copied', 'Copied')); },
        function () { toast(str('copyFailed', 'Copy failed')); }); /* loop107: not a check receipt; sheet stays for select-all */
    });
    act(str('closeB', 'Close'), close);
    ov.appendChild(card);
    ov.addEventListener('pointerdown', function (e) { if (e.target === ov) close(); });
    document.body.appendChild(ov);
    release = dialogA11y(card, { label: str('manualCopyB', 'Copy manually'), initial: ta, close: close });
    try { ta.focus({ preventScroll: true }); ta.select(); ta.setSelectionRange(0, ta.value.length); } catch (e) {}
  }

  /* ============ Confirmation dialog (F8) ============ */
  var confirmSeq = 0; /* loopnight67: unique labelledby/describedby ids */
  function confirmDlg(opts) {
    return new Promise(function (resolve) {
      var ov = document.createElement('div'); ov.className = 'bw-confirm-ov';
      var holdMs = opts.holdMs || 1200;
      ov.innerHTML = '<div class="bw-confirm" role="alertdialog" aria-modal="true" tabindex="-1">' +
        '<h2></h2><p></p><div class="row">' +
        '<button type="button" class="btn ghost" data-x="cancel"></button>' +
        '<button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + (opts.hold ? ' bw-hold' : '') + '" data-x="ok">' +
        (opts.hold ? '<span class="fill"></span>' : '') + '<span class="tx"></span></button>' +
        '</div></div>';
      var seq67 = ++confirmSeq;
      var h2El = ov.querySelector('h2'); h2El.id = 'bwConfirmT' + seq67; h2El.textContent = opts.title || '';
      var pEl = ov.querySelector('p'); pEl.id = 'bwConfirmB' + seq67; pEl.textContent = opts.body || '';
      // Optional opt-in checkbox (default unchecked): when present the
      // promise resolves {ok, checked} instead of a bare boolean, and
      // bodyChecked swaps the body copy while it is ticked so the
      // warning on screen always matches what confirming will do.
      var checkInp = null;
      if (opts.checkLabel) {
        var lab = document.createElement('label'); lab.className = 'bw-confirm-check';
        checkInp = document.createElement('input'); checkInp.type = 'checkbox'; checkInp.checked = !!opts.checkChecked;
        var labTx = document.createElement('span'); labTx.textContent = opts.checkLabel;
        lab.appendChild(checkInp); lab.appendChild(labTx);
        var rowEl = ov.querySelector('.row'); rowEl.parentNode.insertBefore(lab, rowEl);
        if (opts.bodyChecked) checkInp.addEventListener('change', function () {
          ov.querySelector('p').textContent = checkInp.checked ? opts.bodyChecked : (opts.body || '');
        });
      }
      ov.querySelector('[data-x="cancel"]').textContent = opts.cancelLabel || ((window.BW_STRINGS || {}).cancelB || 'Cancel');
      ov.querySelector('.tx').textContent = opts.confirmLabel || ((window.BW_STRINGS || {}).confirmB || 'OK');
      document.body.appendChild(ov);
      // T-144 B3 (§4.3): state contract + focus returns to the opener.
      ov.setAttribute('data-state', 'open');
      var lastFocus = document.activeElement;
      var card = ov.querySelector('.bw-confirm');
      /* loopnight67: the aria-modal confirm itself never trapped Tab
         or inerted the background (loopnight66 exempted it as a
         stacked overlay, but nothing modalised IT) — Tab walked into
         the page under the scrim and the alertdialog had no name. */
      var releaseA11y = dialogA11y(card, { role: 'alertdialog', labelledBy: h2El.id,
        describedBy: opts.body ? pEl.id : null, initial: card,
        close: function () { close(false); } });
      var okBtn = ov.querySelector('[data-x="ok"]');
      var cancelBtn = ov.querySelector('[data-x="cancel"]');
      var done = false, raf = 0, holdStart = 0, holdCancel = null; /* loopnight84 */
      function close(v) {
        if (done) return; done = true; cancelAnimationFrame(raf);
        if (holdCancel) { window.removeEventListener('blur', holdCancel); holdCancel = null; } /* loopnight84 */
        document.removeEventListener('keydown', onKey, true);
        if (releaseA11y) { releaseA11y(); releaseA11y = null; } /* loopnight67: un-inert before focus return */
        ov.setAttribute('data-state', 'closed');
        if (lastFocus && lastFocus.focus && ov.contains(document.activeElement)) lastFocus.focus({ preventScroll: true });
        var out = checkInp ? { ok: !!v, checked: !!checkInp.checked } : v;
        // T-83 interaction visibility: fade out instead of vanishing.
        if (reduced) { ov.remove(); resolve(out); return; }
        ov.classList.add('bw-closing');
        setTimeout(function () { ov.remove(); }, 140);
        resolve(out);
      }
      function onKey(e) { if (e.isComposing || e.keyCode === 229 || e.key !== 'Escape') return; /* loop170: capture fires before dialogA11y's guard — Esc cancelling pinyin must not close the dialog */
        /* loopnight67: capture listeners fire in registration order, so
           a confirm stacked above an earlier confirm/palette/picker
           lost Escape to the layer underneath. Only the last confirm
           in the DOM owns Escape. */
        var all = document.querySelectorAll('.bw-confirm-ov:not(.bw-closing)');
        if (all.length && all[all.length - 1] !== ov) return;
        e.preventDefault(); e.stopPropagation(); close(false); }
      document.addEventListener('keydown', onKey, true);
      ov.addEventListener('pointerdown', function (e) { if (e.target === ov) close(false); });
      cancelBtn.addEventListener('click', function () { close(false); });
      if (opts.hold) {
        var fill = okBtn.querySelector('.fill');
        function tick(ts) {
          var p = Math.min(1, (ts - holdStart) / holdMs);
          fill.style.transform = 'scaleX(' + p + ')';
          if (p >= 1) { close(true); return; }
          raf = requestAnimationFrame(tick);
        }
        /* loopnight84: holdStart was never reset on release, so a
           pointer hold released early left it truthy and the next
           keyboard hold (guarded by !holdStart) silently did nothing;
           blur/hidden mid-hold also kept the rAF armed. One cancel
           path resets everything; contextmenu must not interrupt. */
        holdCancel = function () { cancelAnimationFrame(raf); holdStart = 0; fill.style.transform = 'scaleX(0)'; };
        okBtn.addEventListener('pointerdown', function (e) { e.preventDefault(); if (holdStart) return; holdStart = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); });
        ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
          okBtn.addEventListener(ev, holdCancel);
        });
        okBtn.addEventListener('contextmenu', function (e) { e.preventDefault(); });
        okBtn.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && !holdStart) { holdStart = performance.now(); raf = requestAnimationFrame(tick); } });
        okBtn.addEventListener('keyup', holdCancel);
        window.addEventListener('blur', holdCancel);
        // T-92: initial focus sits on the card, not a button — the same
        // :focus-visible outline family as the site drawer. Enter/Space
        // on the card itself runs the same hold as on the OK button.
        card.addEventListener('keydown', function (e) { if (e.target === card && (e.key === 'Enter' || e.key === ' ') && !holdStart) { e.preventDefault(); holdStart = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(tick); } });
        card.addEventListener('keyup', function (e) { if (e.target === card) holdCancel(); });
        card.focus();
      } else {
        okBtn.addEventListener('click', function () { close(true); });
        // T-92: focus the card, not the OK button (same outline family);
        // Enter on the card still confirms, Tab reaches the buttons.
        /* loopnight91: a danger confirm also confirmed on card Enter —
           the keystroke that opened it (form submit / send) made the
           next Enter destructive with no deliberate aim at the button.
           Competitor/native grading: danger default is cancel, so
           Enter only confirms non-danger dialogs. */
        card.addEventListener('keydown', function (e) { if (e.target === card && e.key === 'Enter' && !opts.danger) { e.preventDefault(); close(true); } });
        card.focus();
      }
    });
  }
  // Prompt dialog: same card as confirmDlg plus one text input.
  // Resolves the entered string, or null on cancel/Esc/scrim.
  function promptDlg(opts) {
    opts = opts || {};
    return new Promise(function (resolve) {
      var ov = document.createElement('div'); ov.className = 'bw-confirm-ov';
      ov.innerHTML = '<div class="bw-confirm" role="alertdialog" aria-modal="true" tabindex="-1">' +
        '<h2></h2><p></p>' + (opts.multiline ? '<textarea rows="5" autocomplete="off"></textarea>' : '<input type="text" autocomplete="off">') + /* loopnight98 */
        '<div class="row"><button type="button" class="btn ghost" data-x="cancel"></button>' +
        '<button type="button" class="btn primary" data-x="ok"><span class="tx"></span></button></div></div>';
      var seq67 = ++confirmSeq;
      var h2El = ov.querySelector('h2'); h2El.id = 'bwConfirmT' + seq67; h2El.textContent = opts.title || '';
      var p = ov.querySelector('p'); p.id = 'bwConfirmB' + seq67; p.textContent = opts.body || ''; if (!opts.body) p.remove();
      var inp = ov.querySelector('input, textarea'); /* loopnight98 */
      /* loopnight67: placeholder was the input's only name. */
      if (opts.title || opts.placeholder) inp.setAttribute('aria-label', opts.title || opts.placeholder);
      inp.value = opts.value || '';
      if (opts.inputType) inp.type = opts.inputType;
      if (opts.placeholder) inp.placeholder = opts.placeholder;
      ov.querySelector('[data-x="cancel"]').textContent = opts.cancelLabel || ((window.BW_STRINGS || {}).cancelB || 'Cancel');
      ov.querySelector('.tx').textContent = opts.confirmLabel || ((window.BW_STRINGS || {}).confirmB || 'OK');
      document.body.appendChild(ov);
      ov.setAttribute('data-state', 'open');
      var lastFocus = document.activeElement;
      /* loopnight67: same un-modalised aria-modal family as confirm. */
      var releaseA11y = dialogA11y(ov.querySelector('.bw-confirm'), { role: 'alertdialog',
        labelledBy: h2El.id, describedBy: opts.body ? p.id : null, initial: inp,
        close: function () { close(null); } });
      var done = false;
      function close(v) {
        if (done) return; done = true;
        document.removeEventListener('keydown', onKey, true);
        if (releaseA11y) { releaseA11y(); releaseA11y = null; }
        ov.setAttribute('data-state', 'closed');
        if (lastFocus && lastFocus.focus && ov.contains(document.activeElement)) lastFocus.focus({ preventScroll: true });
        if (reduced) { ov.remove(); resolve(v); return; }
        ov.classList.add('bw-closing');
        setTimeout(function () { ov.remove(); }, 140);
        resolve(v);
      }
      function onKey(e) {
        if (e.key === 'Escape' && !e.isComposing && e.keyCode !== 229) { /* loop170: prompt input composing — Esc is the IME's, typed text stands */
          var all = document.querySelectorAll('.bw-confirm-ov:not(.bw-closing)'); /* loopnight67 stacked order */
          if (all.length && all[all.length - 1] !== ov) return;
          e.preventDefault(); e.stopPropagation(); close(null); }
        /* loopnight98: multiline keeps Enter for new lines; Ctrl/Cmd+Enter saves. */
        if (e.key === 'Enter' && e.target === inp && !e.isComposing && e.keyCode !== 229 && (!opts.multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); close(inp.value); }
      }
      document.addEventListener('keydown', onKey, true);
      ov.addEventListener('pointerdown', function (e) { if (e.target === ov) close(null); });
      ov.querySelector('[data-x="cancel"]').addEventListener('click', function () { close(null); });
      ov.querySelector('[data-x="ok"]').addEventListener('click', function () { close(inp.value); });
      inp.focus();
      /* loopnight98: selecting a whole multiline message invites one
         stray keystroke wiping it — caret to the end instead. */
      if (opts.multiline) { try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {} }
      else inp.select();
    });
  }
  /* loopnight86: implicit submission — Enter in a field submits
     the whole form even when the field is not a submit intent:
     the HQ settings filter search (unnamed, live-filtering) sat
     inside the save-all form, so Enter saved every half-edited
     setting and reloaded; Enter in a long-form title (forum post,
     announcement, plugin submission — marked data-bw-enter=next)
     published/saved before the body was written, the accident
     GitHub/Discourse title fields never allow. Filter search:
     Enter does nothing (filtering is already live). Long form:
     Enter moves to the next field; Ctrl/Cmd+Enter is the explicit
     submit. IME composition Enter (confirming a candidate) is
     never touched; short forms (login, search-with-name) keep
     native Enter-to-submit. */
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return;
    var t = e.target;
    if (!t || (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA')) return;
    var form = t.form || (t.closest && t.closest('form'));
    if (!form) return;
    if (t.tagName === 'INPUT' && t.type === 'search' && !t.name) { e.preventDefault(); return; }
    if (form.getAttribute('data-bw-enter') !== 'next') return;
    if (t.tagName === 'TEXTAREA') {
      if (e.ctrlKey || e.metaKey) { e.preventDefault(); if (form.requestSubmit) form.requestSubmit(); }
      return;
    }
    if (/^(file|submit|button|reset|image|hidden)$/.test(t.type || '')) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) {
      if (form.requestSubmit) form.requestSubmit();
      return;
    }
    var fields = Array.prototype.filter.call(
      form.querySelectorAll('input,textarea,select'),
      function (n) { return !n.disabled && n.type !== 'hidden' && n.getClientRects().length && getComputedStyle(n).visibility === 'visible' && (!n.closest || !n.closest('[inert],[aria-hidden="true"]')); } /* loop101: Enter-next skipped fixed fields, focused invisible ones */);
    var i = fields.indexOf(t);
    if (i >= 0 && fields[i + 1]) fields[i + 1].focus();
  }, true);
  // Declarative form hookup: <form data-bw-confirm data-confirm-title=".." data-confirm-body=".."
  // data-confirm-ok=".." data-confirm-cancel=".." [data-confirm-danger="1"] [data-confirm-hold="1"]>
  document.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.hasAttribute || !form.hasAttribute('data-bw-confirm')) return;
    if (form.dataset.bwConfirmed === '1') { delete form.dataset.bwConfirmed; return; }
    e.preventDefault();
    if (form.dataset.bwConfirming117) return; /* loop117: double-tap stacked two confirms, both could submit */
    form.dataset.bwConfirming117 = '1';
    var submitter = e.submitter || null; /* loopnight86 */
    confirmDlg({
      title: form.getAttribute('data-confirm-title') || '',
      body: form.getAttribute('data-confirm-body') || '',
      confirmLabel: form.getAttribute('data-confirm-ok') || ((window.BW_STRINGS || {}).confirmB || 'OK'),
      cancelLabel: form.getAttribute('data-confirm-cancel') || ((window.BW_STRINGS || {}).cancelB || 'Cancel'),
      danger: form.getAttribute('data-confirm-danger') === '1',
      hold: form.getAttribute('data-confirm-hold') === '1',
    }).then(function (yes) {
      delete form.dataset.bwConfirming117; /* loop117 */
      if (!yes) return;
      form.dataset.bwConfirmed = '1';
      /* loopnight86: requestSubmit() with no submitter dropped the
         clicked button's name/value (decision=approve/deny shape);
         form.submit() bypassed validation and the submit event.
         Re-submit through the original submitter. */
      if (form.requestSubmit) form.requestSubmit(submitter || undefined);
      else if (submitter && submitter.click) submitter.click();
      else form.submit();
    });
  }, true);
  // Declarative link hookup: <a data-bw-confirm ...> (blocks the default navigation; proceeds after confirmation)
  function confirmLink(e) {
    var a = e.target.closest && e.target.closest('a[data-bw-confirm]');
    if (!a || a.dataset.bwConfirmed === '1' || a.dataset.bwConfirming117) return; /* loop117: one pending confirm per link */
    /* loopnight85: Ctrl/Cmd/Shift/middle click asked for a new
       tab/window; the confirm ran, then a.click() navigated THIS
       tab — intent lost. Middle-click (auxclick, never click)
       skipped the confirm entirely and opened the action
       unconfirmed. Confirm first either way, then honour the
       new-tab intent; a blocked popup falls back to plain
       navigation so the confirmed action is never dropped. */
    var newTab = !!(e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1);
    e.preventDefault();
    a.dataset.bwConfirming117 = '1'; /* loop117 */
    confirmDlg({
      title: a.getAttribute('data-confirm-title') || '',
      body: a.getAttribute('data-confirm-body') || '',
      confirmLabel: a.getAttribute('data-confirm-ok') || ((window.BW_STRINGS || {}).confirmB || 'OK'),
      cancelLabel: a.getAttribute('data-confirm-cancel') || ((window.BW_STRINGS || {}).cancelB || 'Cancel'),
      danger: a.getAttribute('data-confirm-danger') === '1',
      hold: a.getAttribute('data-confirm-hold') === '1',
    }).then(function (yes) {
      delete a.dataset.bwConfirming117; /* loop117 */
      if (!yes) return;
      if (newTab && a.href) {
        var w = null;
        try { w = window.open(a.href, '_blank', 'noopener'); } catch (err) {}
        if (w) return;
      }
      a.dataset.bwConfirmed = '1'; a.click();
    });
  }
  document.addEventListener('click', confirmLink, true);
  document.addEventListener('auxclick', function (e) { if (e.button === 1) confirmLink(e); }, true);

  /* ============ Verification-code cell input (F3 = 1+5+6) ============ */
  function codeError(input) {
    var wrap = input.closest('.bw-code'); if (!wrap) return;
    input.setAttribute('aria-invalid', 'true'); /* loopnight60: shake was the only signal */
    wrap.classList.remove('err'); void wrap.offsetWidth; wrap.classList.add('err');
    setTimeout(function () { wrap.classList.remove('err'); }, 1600);
  }
  /* loopnight43: digit shapes the server folds (loopnight37/42) were
     stripped here by /\D/ — typing a code on an ar/hi/fullwidth
     keyboard emptied the cells, and maxlength=6 truncated a spaced
     paste ("123 456") to five digits before the server could fold. */
  function foldDigits(v) {
    return String(v || '')
      .replace(/[\uFF10-\uFF19]/g, function (c) { return String(c.charCodeAt(0) - 0xFF10); })
      .replace(/[\u0660-\u0669]/g, function (c) { return String(c.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (c) { return String(c.charCodeAt(0) - 0x06F0); })
      .replace(/[\u0966-\u096F]/g, function (c) { return String(c.charCodeAt(0) - 0x0966); });
  }
  function foldTyped(v) {
    return foldDigits(v)
      .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
      .replace(/[\uFF01-\uFF5E]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); })
      .replace(/[\u3002\uFF61]/g, '.')
      .replace(/\u3000/g, ' ');
  }
  function enhanceCode(input) {
    if (input.dataset.bwCode === '1') return;
    input.dataset.bwCode = '1';
    var len = parseInt(input.getAttribute('data-code-len') || input.getAttribute('maxlength') || '6', 10) || 6;
    input.removeAttribute('maxlength'); /* loopnight43: spaced paste must arrive whole; handler slices to len */
    var wrap = document.createElement('div'); wrap.className = 'bw-code';
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    var cells = [];
    for (var i = 0; i < len; i++) {
      var c = document.createElement('span'); c.className = 'bw-cell'; c.setAttribute('aria-hidden', 'true');
      wrap.appendChild(c); cells.push(c);
    }
    function render(prevLen) {
      var v = input.value || '';
      cells.forEach(function (c, idx) {
        c.textContent = v[idx] || '';
        c.classList.toggle('filled', idx < v.length);
        c.classList.toggle('cur', idx === Math.min(v.length, len - 1) && document.activeElement === input);
        if (idx === v.length - 1 && v.length > (prevLen || 0)) {
          c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
        }
      });
    }
    var lastLen = (input.value || '').length;
    input.addEventListener('input', function () {
      input.removeAttribute('aria-invalid'); /* loopnight60 */
      input.value = foldDigits(input.value || '').replace(/\D/g, '').slice(0, len); /* loopnight43 */
      render(lastLen); lastLen = input.value.length;
    });
    input.addEventListener('focus', function () { render(lastLen); });
    input.addEventListener('blur', function () { cells.forEach(function (c) { c.classList.remove('cur'); }); });
    if (input.closest('[data-code-error]') || input.hasAttribute('data-code-error')) codeError(input);
    render(lastLen);
  }

  /* ============ Form validation (F5) + password strength (F5-2) ============ */
  var VAL = window.BW_VAL || {};
  function fieldWrap(input) { return input.closest('.field') || input.parentElement; }
  var ferrSeq = 0;
  function describedBy(input, id, on) {
    var toks = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean).filter(function (x) { return x !== id; });
    if (on) toks.push(id);
    if (toks.length) input.setAttribute('aria-describedby', toks.join(' ')); else input.removeAttribute('aria-describedby');
  }
  function setErr(input, msg) {
    var w = fieldWrap(input); if (!w) return;
    var err = w.querySelector('.ferr');
    /* loopnight60: the error was visual-only — no aria-invalid, no
       describedby link, and clearing left stale text in the DOM. */
    if (msg) {
      if (!err) { err = document.createElement('p'); err.className = 'ferr'; w.appendChild(err); }
      if (!err.id) err.id = 'bwFerr' + (++ferrSeq);
      err.textContent = msg;
      w.classList.add('has-err');
      input.setAttribute('aria-invalid', 'true');
      describedBy(input, err.id, true);
    } else {
      w.classList.remove('has-err');
      if (err) { err.textContent = ''; if (err.id) describedBy(input, err.id, false); }
      input.removeAttribute('aria-invalid');
    }
  }
  function validateField(input) {
    var v = (input.value || '');
    var kind = input.getAttribute('data-val') || '';
    /* loop117: required checkbox (register tos) + whitespace-only
       optional email/code (was "malformed", not empty). */
    if (input.type === 'checkbox') {
      if (input.required && !input.checked) { setErr(input, input.getAttribute('data-err-required') || VAL.required || ''); return false; }
      setErr(input, ''); return true;
    }
    if (input.required && v.trim() === '') { setErr(input, input.getAttribute('data-err-required') || VAL.required || ''); return false; }
    if (v.trim() !== '' && kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(foldTyped(v).trim())) { setErr(input, input.getAttribute('data-err-email') || VAL.email || ''); return false; } /* loopnight43: fullwidth @ must not block a submit the server accepts */
    if (v.trim() !== '' && kind === 'code' && !/^\d{6}$/.test(foldDigits(v).replace(/[\s\-]/g, ''))) { setErr(input, input.getAttribute('data-err-code') || VAL.code || ''); return false; } /* loopnight43 */
    var min = parseInt(input.getAttribute('data-val-min') || '0', 10);
    if (min && v.length > 0 && v.length < min) { setErr(input, input.getAttribute('data-err-short') || VAL.short || ''); return false; }
    setErr(input, '');
    return true;
  }
  function pwScore(v) {
    var s = 0;
    if (v.length >= 10) s++;
    if (v.length >= 14) s++;
    if (/[a-z]/.test(v) && /[A-Z]/.test(v)) s++;
    if (/\d/.test(v)) s++;
    if (/[^A-Za-z0-9]/.test(v)) s++;
    return Math.max(0, Math.min(4, s - (v.length === 0 ? 0 : 0)));
  }
  function enhancePw(input) {
    var meter = document.createElement('div'); meter.className = 'pw-meter'; meter.dataset.lv = '0';
    meter.innerHTML = '<i></i><i></i><i></i><i></i>';
    var tip = document.createElement('p'); tip.className = 'pw-tip';
    /* loopnight60: strength bars were colour-only and the tip text
       was not associated with the field it describes. */
    meter.setAttribute('aria-hidden', 'true');
    tip.id = 'bwPwTip' + (++ferrSeq);
    /* loopnight69: insert after the floating label, not between
       input and label — input:focus + label is the raise
       selector, and the meter wedged in between left the
       register/reset labels unraised over the typed dots. */
    var anchor = input.nextSibling;
    if (anchor && anchor.tagName === 'LABEL') anchor = anchor.nextSibling;
    input.parentNode.insertBefore(tip, anchor);
    input.parentNode.insertBefore(meter, tip);
    describedBy(input, tip.id, true);
    var labels = [VAL.pwWeak || 'Weak', VAL.pwFair || 'Fair', VAL.pwGood || 'Good', VAL.pwStrong || 'Strong'];
    input.addEventListener('input', function () {
      var v = input.value || '';
      var lv = v === '' ? 0 : Math.max(1, pwScore(v));
      meter.dataset.lv = String(lv);
      tip.textContent = v === '' ? '' : labels[lv - 1] + ' · ' + (v.length < 10 ? (VAL.pwTipLen || '') : (VAL.pwTipKinds || ''));
    });
  }

  /* loopnight69: password visibility + Caps Lock mirror. The saved
     BYOK key already had an eye (agent-chat addKeyReveal), but every
     other password surface — sign-in/register/reset, account API
     key, connector/A2A credentials, E2EE passphrase, image-slot key,
     HQ init/login/secrets, app bind — had none: one typo in a long
     password on a phone meant retyping it blind (Google/ChatGPT/
     Claude all offer the eye), and Caps Lock silently failed
     sign-in as "wrong password" with no hint anywhere. One shared
     enhancer in ui.js (loaded on every page via chrome) covers
     server-rendered fields at auto() and panel-created fields via a
     filtered MutationObserver (sheet.js precedent). Fields that
     already carry the BYOK saved-key eye are left to that flow
     (reveal fills the saved value; this eye only toggles the typed
     value's masking and never reads a stored secret). Shown state
     re-masks on blur and when the page hides — a revealed password
     must not sit readable after the user walks away. */
  var PW_EYE_ON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>';
  var PW_EYE_OFF = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 3l18 18"/><path d="M10.6 5.1A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a17.6 17.6 0 0 1-2.9 3.7M6.6 6.9A16.9 16.9 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>';
  var pwShown = [];
  /* loopnight74: every enhanced password field registered its own
     window resize listener + ResizeObserver and nothing ever
     released them. Panels re-create password fields on every open
     (BYOK/connector/account), so a long-lived tab accumulated one
     global listener + observer per field ever shown, each retaining
     its detached input — and a field removed while shown stayed in
     pwShown forever, retaining the plaintext value with it. One
     shared resize listener + one shared observer serve all fields;
     disconnected entries are pruned (and re-masked) on scan/resize. */
  var pwEyeEntries = [];
  var pwEyeRo = null, pwEyeResizeBound = false;
  function pwEyePrune() {
    for (var i = pwEyeEntries.length - 1; i >= 0; i--) {
      var e = pwEyeEntries[i];
      if (e.input.isConnected) continue;
      pwEyeEntries.splice(i, 1);
      if (pwEyeRo) { try { pwEyeRo.unobserve(e.input); } catch (err) {} }
      try { e.mask(); } catch (err) {}
    }
  }
  function pwEyePlace(input, btn) {
    if (!input.offsetWidth || !input.offsetHeight) return;
    var rtl = false;
    try { rtl = window.getComputedStyle(input).direction === 'rtl'; } catch (e) {}
    btn.style.top = Math.round(input.offsetTop + (input.offsetHeight - 40) / 2) + 'px';
    btn.style.left = Math.round(rtl ? input.offsetLeft + 4
      : input.offsetLeft + input.offsetWidth - 44) + 'px';
  }
  function enhancePwEye(input) {
    if (!input || input.dataset.bwPwEye === '1') return;
    if (input.getAttribute('aria-hidden') === 'true' || input.tabIndex === -1) return;
    var host = input.parentElement;
    if (!host) return;
    /* BYOK saved-key reveal already owns this field. */
    if (host.querySelector(':scope > .key-eye')) { input.dataset.bwPwEye = '1'; return; }
    input.dataset.bwPwEye = '1';
    try { if (window.getComputedStyle(host).position === 'static') host.style.position = 'relative'; } catch (e) {}
    input.style.paddingInlineEnd = '48px';
    var btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'bw-pw-eye';
    btn.setAttribute('aria-pressed', 'false');
    btn.setAttribute('aria-label', str('pwShow', 'Show password'));
    btn.innerHTML = PW_EYE_ON;
    host.appendChild(btn);
    var hint = document.createElement('p');
    hint.className = 'bw-caps-hint'; hint.hidden = true;
    hint.id = 'bwCaps' + (++ferrSeq);
    hint.setAttribute('aria-live', 'polite');
    hint.textContent = str('pwCaps', 'Caps Lock is on');
    host.appendChild(hint);
    var shown = false;
    function mask() {
      if (!shown) return;
      shown = false;
      input.type = 'password';
      btn.setAttribute('aria-pressed', 'false');
      btn.setAttribute('aria-label', str('pwShow', 'Show password'));
      btn.innerHTML = PW_EYE_ON;
      var i = pwShown.indexOf(mask); if (i >= 0) pwShown.splice(i, 1);
    }
    btn.addEventListener('click', function (ev) {
      ev.preventDefault();
      if (shown) { mask(); }
      else {
        shown = true;
        input.type = 'text';
        btn.setAttribute('aria-pressed', 'true');
        btn.setAttribute('aria-label', str('pwHide', 'Hide password'));
        btn.innerHTML = PW_EYE_OFF;
        pwShown.push(mask);
      }
      /* Keep the caret where the user left it (toggling type drops
         selection in some engines) and hand focus back to the field
         so typing continues without a second tap. */
      var s0 = null, s1 = null;
      try { s0 = input.selectionStart; s1 = input.selectionEnd; } catch (e) {}
      input.focus();
      try { if (s0 != null) input.setSelectionRange(s0, s1); } catch (e) {}
      pwEyePlace(input, btn);
    });
    /* mousedown on the eye must not blur the field first (blur
       re-masks, so the click would toggle straight back). */
    btn.addEventListener('mousedown', function (ev) { ev.preventDefault(); });
    input.addEventListener('blur', function () { mask(); setCaps(false); });
    function setCaps(on) {
      if (hint.hidden === !on) return;
      hint.hidden = !on;
      describedBy(input, hint.id, on);
      pwEyePlace(input, btn);
    }
    function capsCheck(ev) {
      if (ev && typeof ev.getModifierState === 'function') {
        try { setCaps(!!ev.getModifierState('CapsLock')); } catch (e) {}
      }
    }
    input.addEventListener('keydown', capsCheck);
    input.addEventListener('keyup', capsCheck);
    pwEyePlace(input, btn);
    pwEyeEntries.push({ input: input, btn: btn, mask: mask }); /* loopnight74 */
    if (typeof ResizeObserver === 'function') {
      try {
        if (!pwEyeRo) pwEyeRo = new ResizeObserver(function (ents) {
          pwEyePrune();
          ents.forEach(function (en) {
            for (var i = 0; i < pwEyeEntries.length; i++) {
              if (pwEyeEntries[i].input === en.target) { pwEyePlace(en.target, pwEyeEntries[i].btn); break; }
            }
          });
        });
        pwEyeRo.observe(input);
      } catch (e) {}
    }
    if (!pwEyeResizeBound) {
      pwEyeResizeBound = true;
      window.addEventListener('resize', function () {
        pwEyePrune();
        pwEyeEntries.forEach(function (e) { pwEyePlace(e.input, e.btn); });
      });
    }
  }
  function scanPwEyes() {
    pwEyePrune(); /* loopnight74: panel teardown leaves detached fields */
    document.querySelectorAll('input[type="password"]:not([data-bw-pw-eye])')
      .forEach(enhancePwEye);
  }
  var pwScanQueued = false;
  function queuePwScan() {
    if (pwScanQueued) return;
    pwScanQueued = true;
    setTimeout(function () { pwScanQueued = false; scanPwEyes(); }, 0);
  }
  if (typeof MutationObserver === 'function') {
    new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var added = muts[i].addedNodes;
        for (var j = 0; j < added.length; j++) {
          var n = added[j];
          if (!n || n.nodeType !== 1) continue;
          try {
            if ((n.matches && n.matches('input[type="password"]'))
              || (n.querySelector && n.querySelector('input[type="password"]'))) {
              queuePwScan(); return;
            }
          } catch (e) {}
        }
      }
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) pwShown.slice().forEach(function (m) { m(); });
  });
  /* loopnight70: visibilitychange is not guaranteed on the
     navigate-away path in every WebView — a revealed password
     froze into bfcache and restored in plaintext. pagehide is
     the freeze signal; re-mask there too. */
  window.addEventListener('pagehide', function () {
    pwShown.slice().forEach(function (m) { m(); });
  });
  function enhanceValidateForm(form) {
    if (form.dataset.bwVal === '1') return; form.dataset.bwVal = '1';
    /* loop117: only the shop lookup carried novalidate; register/
       forgot/change-email let the native bubble (browser language)
       pre-empt these localized errors at submit. Own the whole
       validation, required fields without data-val included. */
    form.noValidate = true;
    var fields117 = function () {
      return Array.prototype.filter.call(
        form.querySelectorAll('input[data-val], textarea[data-val], input[required], textarea[required], select[required]'),
        function (n) { return !n.disabled && n.type !== 'hidden'; });
    };
    fields117().forEach(function (input) {
      input.addEventListener('blur', function () {
        /* loop117: tabbing through an untouched field scolded it
           before any submit attempt. */
        var w = fieldWrap(input);
        if (input.dataset.bwTouched117 || (w && w.classList.contains('has-err'))) validateField(input);
      });
      var mark117 = function () {
        input.dataset.bwTouched117 = '1';
        var w = fieldWrap(input);
        if (w && w.classList.contains('has-err')) validateField(input);
      };
      input.addEventListener('input', mark117);
      input.addEventListener('change', mark117);
    });
    form.addEventListener('submit', function (e) {
      var firstBad = null;
      fields117().forEach(function (input) {
        if (!validateField(input) && !firstBad) firstBad = input;
      });
      if (firstBad) {
        e.preventDefault();
        var w = fieldWrap(firstBad);
        if (w) { w.classList.remove('bw-shake'); void w.offsetWidth; w.classList.add('bw-shake'); }
        firstBad.focus();
      }
    });
  }

  /* ============ Snap slider (F6-5) ============ */
  // The math shares sheet.js's policy: a velocity sampling window of about 100ms; projection pos + v x 0.175s selects the stop.
  var snapMath = {
    project: function (pos, velPerMs) { return pos + velPerMs * 175; },
    choose: function (stops, projected) {
      var best = stops[0], bd = Infinity;
      stops.forEach(function (s) { var d = Math.abs(s - projected); if (d < bd) { bd = d; best = s; } });
      return best;
    },
  };
  function snapRange(input, onSettle) {
    var min = parseFloat(input.min || '0'), max = parseFloat(input.max || '100'), step = parseFloat(input.step || '1');
    var stops = [];
    for (var v = min; v <= max + 1e-9; v += step) stops.push(Math.round(v * 1000) / 1000);
    var samples = [], dragging = false, anim = 0;
    function record() {
      var now = performance.now();
      samples.push({ t: now, v: parseFloat(input.value) });
      while (samples.length > 2 && now - samples[0].t > 100) samples.shift();
    }
    function ticks() {
      var wrap = input.closest('[data-snap-wrap]');
      if (!wrap) return;
      var cur = parseFloat(input.value);
      wrap.querySelectorAll('.bw-ticks span').forEach(function (sp, i) {
        sp.classList.toggle('on', stops[i] != null && Math.abs(stops[i] - cur) < 1e-9);
      });
    }
    input.addEventListener('pointerdown', function () { dragging = true; samples = []; record(); cancelAnimationFrame(anim); });
    input.addEventListener('input', function () { if (dragging) record(); ticks(); });
    function settle() {
      if (!dragging) return; dragging = false;
      var vel = 0;
      if (samples.length >= 2) {
        var a = samples[0], b = samples[samples.length - 1];
        if (b.t > a.t) vel = (b.v - a.v) / (b.t - a.t); // per-millisecond value velocity
      }
      var target = snapMath.choose(stops, snapMath.project(parseFloat(input.value), vel));
      // JS spring integration (zeta about 0.8, response about 0.28s) takes the release velocity as its initial velocity, overshoots, then settles on the target stop
      var x = parseFloat(input.value), vv = vel * 1000; // value per second
      var k = Math.pow(2 * Math.PI / 0.28, 2), c = 2 * 0.8 * Math.sqrt(k);
      var last = performance.now();
      cancelAnimationFrame(anim);
      (function frame(now) {
        var dt = Math.min(0.032, (now - last) / 1000); last = now;
        var f = -k * (x - target) - c * vv; vv += f * dt; x += vv * dt;
        if (x < min) x = min; if (x > max) x = max;
        input.value = String(Math.round(x * 1000) / 1000);
        ticks();
        if (Math.abs(x - target) > 0.001 || Math.abs(vv) > 0.5) { anim = requestAnimationFrame(frame); }
        else { input.value = String(target); ticks(); if (onSettle) onSettle(target); input.dispatchEvent(new Event('change', { bubbles: true })); }
      })(performance.now());
    }
    input.addEventListener('pointerup', settle);
    /* loopnight84: scroll takeover fires pointercancel, not
       pointerup — without this the value stayed between stops,
       onSettle never ran and dragging stayed armed. */
    input.addEventListener('pointercancel', settle);
    input.addEventListener('change', settle);
    ticks();
  }

  /* ============ Wake slider + stepper (T-144 B5, design §5.2) ============ */
  // Wake slider: no thumb — the tick row IS the track and the whole
  // strip is the hot zone. Dragging wakes the ticks near the finger
  // (scaleY, transform only, distance falloff); ticks at or below the
  // value fill solid (--send); the value reads out at the tail and snaps
  // to step; 1:1 tracking, release stops dead (no inertia). Keyboard:
  // arrows step, PgUp/PgDn x10, Home/End. Reduced motion: ticks do not
  // scale, the value just lands. The value rides a hidden input (the
  // name the form always used); a control whose stored value is blank
  // shows the code default (data-def) but keeps the input blank until
  // the first interaction — saving an untouched form changes nothing.
  var WAKE_TICKS = 41, WAKE_RADIUS = 6, WAKE_RADIUS_COARSE = 7;
  var wakeMath = {
    clamp: function (v, min, max) { return v < min ? min : (v > max ? max : v); },
    snap: function (v, min, step) { return min + Math.round((v - min) / step) * step; },
    fromRatio: function (r, min, max, step, scale) {
      var c = wakeMath.clamp(r, 0, 1);
      var v = scale === 'log' && min > 0
        ? Math.exp(Math.log(min) + c * (Math.log(max) - Math.log(min)))
        : min + c * (max - min);
      return wakeMath.clamp(wakeMath.snap(v, min, step), min, max);
    },
    ratio: function (v, min, max, scale) {
      if (scale === 'log' && min > 0 && max > min) {
        return wakeMath.clamp((Math.log(Math.max(min, v)) - Math.log(min)) / (Math.log(max) - Math.log(min)), 0, 1);
      }
      return max > min ? (v - min) / (max - min) : 0;
    },
    tickScale: function (d, radius) { var t = 1 - Math.abs(d) / radius; return t <= 0 ? 1 : 1 + t * 0.95; },
  };
  function wakeInit(root) {
    if (!root || root.__bwWake) return null;
    root.__bwWake = true;
    var min = parseFloat(root.getAttribute('data-min') || '0');
    var max = parseFloat(root.getAttribute('data-max') || '100');
    var step = parseFloat(root.getAttribute('data-step') || '1');
    var def = parseFloat(root.getAttribute('data-def') || String(min));
    var scale = root.getAttribute('data-scale') || '';
    var editMax = parseFloat(root.getAttribute('data-edit-max') || String(max));
    var raw = root.getAttribute('data-value');
    var blank99 = !(raw !== null && raw !== '' && isFinite(parseFloat(raw))); /* loopnight99: blank = follow-the-model, but the number box showed the default as if chosen */
    var value = blank99 ? def : wakeMath.clamp(parseFloat(raw), min, editMax);
    var input = root.querySelector('input[type="hidden"]');
    var out = root.parentElement ? root.parentElement.querySelector('.bw-wake-out') : null;
    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var radius = coarse ? WAKE_RADIUS_COARSE : WAKE_RADIUS;
    var ticks = [];
    for (var i = 0; i < WAKE_TICKS; i++) { var tk = document.createElement('i'); root.appendChild(tk); ticks.push(tk); }
    var finger = null;
    function render() {
      var pos = wakeMath.ratio(value, min, max, scale) * (WAKE_TICKS - 1);
      for (var j = 0; j < WAKE_TICKS; j++) {
        ticks[j].classList.toggle('pass', j <= pos + 1e-9);
        var s = 1;
        if (finger !== null && !reduced) s = wakeMath.tickScale(j - finger, radius);
        ticks[j].style.transform = s === 1 ? '' : 'scaleY(' + s.toFixed(3) + ')';
      }
      if (out) {
        if (out.tagName === 'INPUT') { if (document.activeElement !== out) { out.value = blank99 ? '' : String(value); out.placeholder = String(def); } }
        /* loop81: readout was raw String(value) — "0.7" decimal point
           and 131072 ungrouped in every language. The editable box
           above keeps the raw value it parses back. */
        else out.textContent = blank99 ? '' : value.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 4 });
      }
      /* loop80: builder-made sliders had no aria range (HQ markup
         carries valuemin/max; wakeField did not). */
      root.setAttribute('aria-valuemin', String(min));
      root.setAttribute('aria-valuemax', String(editMax));
      root.setAttribute('aria-valuenow', String(value));
      root.setAttribute('aria-valuetext', value.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 4 })); /* loop81: spoken value localized; valuenow stays raw */
    }
    function commit(v, exact) {
      blank99 = false; /* loopnight99 */
      value = exact
        ? wakeMath.clamp(Math.round(v), min, editMax)
        : wakeMath.clamp(wakeMath.snap(v, min, step), min, max);
      if (input) {
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      render();
    }
    function ratioAt(e) {
      var r = root.getBoundingClientRect();
      if (!r.width) return 0;
      var ratio = (e.clientX - r.left) / r.width;
      /* loopnight11: in RTL the tick row fills from the right, but
         the pointer math still read left-to-right — tapping the
         visual start (right end) jumped to max. Mirror it. */
      var rtl = false;
      try { rtl = getComputedStyle(root).direction === 'rtl'; } catch (err) {}
      return rtl ? 1 - ratio : ratio;
    }
    var pid = null;
    root.addEventListener('pointerdown', function (e) {
      pid = e.pointerId;
      if (root.setPointerCapture) { try { root.setPointerCapture(pid); } catch (err) {} }
      root.classList.add('drag');
      finger = wakeMath.clamp(ratioAt(e), 0, 1) * (WAKE_TICKS - 1);
      commit(wakeMath.fromRatio(ratioAt(e), min, max, step, scale));
      e.preventDefault();
    });
    root.addEventListener('pointermove', function (e) {
      if (pid === null || e.pointerId !== pid) return;
      finger = wakeMath.clamp(ratioAt(e), 0, 1) * (WAKE_TICKS - 1);
      commit(wakeMath.fromRatio(ratioAt(e), min, max, step, scale));
    });
    function release(e) {
      if (pid === null || (e.pointerId != null && e.pointerId !== pid)) return;
      pid = null; finger = null; root.classList.remove('drag'); render();
    }
    root.addEventListener('pointerup', release);
    root.addEventListener('pointercancel', release);
    root.addEventListener('keydown', function (e) {
      /* loopnight12: pointer RTL was mirrored in loopnight11, the
         keyboard was not — ArrowRight still raised the value while
         the fill grows leftwards. Mirror horizontal arrows in RTL
         (vertical arrows keep their meaning). */
      var rtlKey = false;
      try { rtlKey = getComputedStyle(root).direction === 'rtl'; } catch (err) {}
      var key = e.key;
      if (rtlKey && key === 'ArrowRight') key = 'ArrowLeft';
      else if (rtlKey && key === 'ArrowLeft') key = 'ArrowRight';
      if (scale === 'log') {
        var f = 0;
        if (key === 'ArrowRight' || key === 'ArrowUp') f = 1.25;
        else if (key === 'ArrowLeft' || key === 'ArrowDown') f = 1 / 1.25;
        else if (key === 'PageUp') f = 2;
        else if (key === 'PageDown') f = 0.5;
        else if (key === 'Home') { commit(min); e.preventDefault(); return; }
        else if (key === 'End') { commit(max); e.preventDefault(); return; }
        else return;
        commit(value * f); e.preventDefault(); return;
      }
      var d = 0;
      if (key === 'ArrowRight' || key === 'ArrowUp') d = step;
      else if (key === 'ArrowLeft' || key === 'ArrowDown') d = -step;
      else if (key === 'PageUp') d = step * 10;
      else if (key === 'PageDown') d = -step * 10;
      else if (key === 'Home') { commit(min); e.preventDefault(); return; }
      else if (key === 'End') { commit(max); e.preventDefault(); return; }
      else return;
      commit(value + d); e.preventDefault();
    });
    if (out && out.tagName === 'INPUT') {
      out.addEventListener('change', function () {
        var v = parseFloat(String(out.value).replace(/[,\s]/g, ''));
        if (isFinite(v) && v > 0) commit(v, true);
        else render();
      });
      out.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); out.blur(); } /* loopnight46 */
      });
    }
    render();
    return { root: root, input: input };
  }
  // Builder for dynamic surfaces (the BYOK key dialog): returns
  // { wrap, input } — wrap is a .field with a static label, the wake
  // strip and the tail readout; input is the hidden value carrier.
  function wakeField(o) {
    var wrap = document.createElement('div');
    wrap.className = 'field bw-wake-field';
    var lb = document.createElement('label');
    lb.textContent = o.label || '';
    wrap.appendChild(lb);
    var row = document.createElement('div');
    row.className = 'bw-wake-row';
    var root = document.createElement('div');
    root.className = 'bw-wake';
    root.setAttribute('data-bw-wake', '');
    root.setAttribute('role', 'slider');
    root.setAttribute('tabindex', '0');
    if (o.label) root.setAttribute('aria-label', o.label);
    root.setAttribute('data-min', String(o.min));
    root.setAttribute('data-max', String(o.max));
    root.setAttribute('data-step', String(o.step || 1));
    root.setAttribute('data-def', String(o.def != null ? o.def : o.min));
    if (o.scale) root.setAttribute('data-scale', String(o.scale));
    if (o.editMax) root.setAttribute('data-edit-max', String(o.editMax));
    var has = o.value !== null && o.value !== undefined && o.value !== '' && isFinite(parseFloat(o.value));
    root.setAttribute('data-value', has ? String(o.value) : '');
    var input = document.createElement('input');
    input.type = 'hidden';
    input.value = has ? String(o.value) : '';
    root.appendChild(input);
    var out;
    if (o.editable) {
      out = document.createElement('input');
      out.type = 'number'; out.inputMode = 'numeric';
      out.className = 'bw-wake-out bw-wake-num';
      out.min = String(o.min); out.max = String(o.editMax || o.max); out.step = String(o.step || 1);
      out.value = String(has ? o.value : (o.def != null ? o.def : o.min));
      if (o.label) out.setAttribute('aria-label', o.label);
    } else {
      out = document.createElement('output');
      out.className = 'bw-wake-out';
      out.textContent = Number(has ? o.value : (o.def != null ? o.def : o.min))
        .toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: 4 }); /* loop81 */
    }
    row.appendChild(root); row.appendChild(out);
    wrap.appendChild(row);
    wakeInit(root);
    return { wrap: wrap, input: input };
  }
  // Stepper: capsule − / value / +; a click steps by 1, a long press
  // repeats with acceleration (400ms lead-in, then the gap shrinks
  // 140 -> 70 -> 35ms); the value rolls on change (the roll is CSS,
  // suppressed under reduced motion); at the min the minus button
  // disables and the repeat stops. Same hidden-input + blank-default
  // contract as the wake slider. No max: settings steppers clamp at
  // their floor only.
  var stepperMath = {
    clampMin: function (v, min) { return v < min ? min : v; },
    gap: function (n) { return n < 4 ? 140 : (n < 10 ? 70 : 35); },
    LEAD: 400,
  };
  function stepperInit(root) {
    if (!root || root.__bwStepper) return null;
    root.__bwStepper = true;
    var min = parseFloat(root.getAttribute('data-min') || '0');
    var def = parseFloat(root.getAttribute('data-def') || String(min));
    var raw = root.getAttribute('data-value');
    var value = (raw !== null && raw !== '' && isFinite(parseFloat(raw)))
      ? stepperMath.clampMin(Math.floor(parseFloat(raw)), min) : def;
    var input = root.querySelector('input[type="hidden"]');
    var minus = root.querySelector('.bw-step-m'), plus = root.querySelector('.bw-step-p');
    var view = root.querySelector('.bw-step-v');
    function render(dir) {
      if (view) {
        if (dir && !reduced) {
          view.innerHTML = '';
          var sp = document.createElement('span');
          sp.className = 'bw-roll' + (dir < 0 ? ' dn' : '');
          sp.textContent = value.toLocaleString(document.documentElement.lang || undefined); /* loop81 grouping */
          view.appendChild(sp);
        } else view.textContent = value.toLocaleString(document.documentElement.lang || undefined);
      }
      if (minus) minus.disabled = value <= min;
    }
    function commit(v, dir) {
      var nv = stepperMath.clampMin(Math.floor(v), min);
      if (nv === value && input && input.value !== '') { render(0); return; }
      value = nv;
      if (input) {
        input.value = String(value);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      render(dir || 0);
    }
    function hold(btn, dir) {
      var t1 = null, t2 = null, n = 0, dead = true, held = false;
      function stop() { dead = true; if (t1) clearTimeout(t1); if (t2) clearTimeout(t2); t1 = t2 = null; }
      function tick() {
        if (dead) return;
        if (dir < 0 && value <= min) { stop(); return; }
        n++; held = true; commit(value + dir, dir);
        t2 = setTimeout(tick, stepperMath.gap(n));
      }
      btn.addEventListener('pointerdown', function () {
        dead = false; n = 0; held = false;
        t1 = setTimeout(function () { if (!dead) t2 = setTimeout(tick, stepperMath.gap(0)); }, stepperMath.LEAD);
      });
      /* loopnight11: a hold already ticked repeatedly; the click
         fired on release added one extra step the user never asked
         for. Suppress only that release click (keyboard clicks,
         which never held, still step). */
      btn.addEventListener('click', function () { if (held) { held = false; return; } commit(value + dir, dir); });
      btn.addEventListener('pointerup', stop);
      btn.addEventListener('pointerleave', stop);
      btn.addEventListener('pointercancel', stop);
    }
    if (minus) hold(minus, -1);
    if (plus) hold(plus, 1);
    render(0);
    return { root: root, input: input };
  }

  /* ============ Command palette (F30) ============ */
  var cmdkClose = null;
  function openCmdk(items, anchor) {
    // Toggle discipline (T-231 B4 dual review): opening while the
    // palette is already up closes it — never stack a second
    // overlay with competing focus and close paths.
    if (cmdkClose) { cmdkClose(); return; }
    /* loopnight75: Ctrl/Cmd+K over an open confirm stacked the
       palette above the alertdialog; one Escape then closed BOTH
       (confirm's capture handler ran first and marked itself
       bw-closing, so the palette's confirm guard saw none). An
       alertdialog owns the screen until decided. */
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing)')) return;
    var ov = document.createElement('div'); ov.className = 'cmdk-ov';
    ov.innerHTML = '<div class="cmdk" role="dialog" aria-modal="true" aria-label="' + esc(str('cmdkPh', 'Search…')) + '">' +
      '<input type="text" autocomplete="off" enterkeyhint="search" autocapitalize="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="bwCmdkList" aria-label="' + esc(str('cmdkPh', 'Search…')) + '" placeholder="' + esc(str('cmdkPh', 'Search…')) + '">' +
      '<div class="cmdk-list bw-hl-host" id="bwCmdkList" role="listbox"></div>' +
      '<div class="cmdk-ft">' + esc(str('cmdkKeys', '')) + '</div></div>';
    document.body.appendChild(ov);
    // T-144 B3 (§4.3): state contract + focus returns to the opener
    // (the invoking button when there is one, else the prior focus).
    ov.setAttribute('data-state', 'open');
    var lastFocus = document.activeElement;
    var input = ov.querySelector('input');
    var list = ov.querySelector('.cmdk-list');
    var flat = [], sel = 0;
    function render(q) {
      var query = foldSearch((q || '').trim());
      // T-231 B4: match label, hint, and the optional search-keys
      // payload (session items carry title + bot name + message text
      // so palette results agree with the sidebar session search).
      // Render is capped — the filter still scans every item, only
      // the DOM rows are bounded.
      /* loopnight111: filter-then-slice(80) in source order meant
         80+ sessions buried every action/bot/page on an empty
         query, and a query like 'settings' ranked sessions whose
         message text merely contained the word above the Settings
         action — Enter opened a chat. Rank exact/prefix label or
         hint above keys-only hits (stable inside a rank); on an
         empty query reserve room for non-first-group rows. */
      var matched111 = items.map(function (it, i) { return { it: it, i: i }; }).filter(function (x) {
        if (!query) return true;
        return searchHit((x.it.label || '') + ' ' + (x.it.hint || '') + ' ' + (x.it.keys || ''), query);
      });
      if (query) {
        /* loop132: rank judged the whole multi-token query as one
           substring, so "bot keyword" ranked a label containing
           both words with keys-only hits. Rank per token set. */
        var toks132 = query.split(/\s+/).filter(Boolean);
        matched111.forEach(function (x) {
          var label = foldSearch(x.it.label || ''), hint = foldSearch(x.it.hint || '');
          var allIn = function (h) { return toks132.every(function (t) { return h.indexOf(t) >= 0; }); };
          x.rank = (label === query || hint === query || hint === '/' + query) ? 0
            : (label.indexOf(query) === 0 || hint.indexOf(query) === 0 || hint.indexOf('/' + query) === 0) ? 1
            : (allIn(label) || allIn(hint)) ? 2 : 3;
        });
        matched111.sort(function (a, b) { return a.rank - b.rank || a.i - b.i; });
        flat = matched111.slice(0, 80).map(function (x) { return x.it; });
      } else if (matched111.length > 80) {
        var firstGroup111 = matched111[0].it.group, head111 = [], rest111 = [];
        matched111.forEach(function (x) { (x.it.group === firstGroup111 ? head111 : rest111).push(x); });
        var keep111 = {};
        head111.slice(0, Math.max(0, 80 - Math.min(rest111.length, 40))).forEach(function (x) { keep111[x.i] = 1; });
        rest111.slice(0, 40).forEach(function (x) { keep111[x.i] = 1; });
        flat = matched111.filter(function (x) { return keep111[x.i]; }).slice(0, 80).map(function (x) { return x.it; });
      } else flat = matched111.map(function (x) { return x.it; });
      sel = 0;
      list.innerHTML = '';
      var lastGroup = null;
      flat.forEach(function (it, i) {
        if (it.group !== lastGroup) {
          lastGroup = it.group;
          var g = document.createElement('div'); g.className = 'cmdk-gp'; g.textContent = it.group; list.appendChild(g);
        }
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'cmdk-item' + (i === sel ? ' is-cur' : '');
        b.id = 'bwCmdkOpt' + i; b.setAttribute('role', 'option'); b.setAttribute('aria-selected', i === sel ? 'true' : 'false');
        b.innerHTML = '<span></span>' + (it.hint ? '<span class="cm-k"></span>' : '');
        b.firstChild.textContent = it.label;
        if (it.hint) b.lastChild.textContent = it.hint;
        b.addEventListener('click', function () { activate(it); });
        b.addEventListener('mousemove', function () { if (sel !== i) { sel = i; mark(); } });
        list.appendChild(b);
      });
      if (!flat.length) {
        var e = document.createElement('div'); e.className = 'cmdk-empty'; e.textContent = str('cmdkEmpty', 'No results');
        list.appendChild(e);
      } else if (matched111.length > flat.length) {
        /* loop132: the 80-row cap was silent — results past it
           looked nonexistent. Numeric note, no new copy. */
        var tn132 = document.createElement('div'); tn132.className = 'cmdk-gp';
        tn132.textContent = flat.length + ' / ' + matched111.length;
        list.appendChild(tn132);
      }
      mark(true);
    }
    function mark(instant) {
      list.querySelectorAll('.cmdk-item').forEach(function (b, i) { b.classList.toggle('is-cur', i === sel); b.setAttribute('aria-selected', i === sel ? 'true' : 'false'); });
      if (flat.length) input.setAttribute('aria-activedescendant', 'bwCmdkOpt' + sel); else input.removeAttribute('aria-activedescendant');
      var cur = list.querySelectorAll('.cmdk-item')[sel];
      list.classList.add('bw-hl-kbd');
      hlMove(list, cur, false);
      if (cur) cur.scrollIntoView({ block: 'nearest' });
    }
    function activate(it) {
      close();
      if (it.href) location.href = it.href;
      else if (it.run) it.run();
    }
    function close() {
      cmdkClose = null;
      document.removeEventListener('keydown', onKey, true);
      if (releaseA11y) { releaseA11y(); releaseA11y = null; } /* loopnight67 */
      ov.setAttribute('data-state', 'closed');
      var back = (anchor && anchor.focus) ? anchor : lastFocus;
      if (back && back.focus && ov.contains(document.activeElement)) back.focus({ preventScroll: true });
      // T-83 interaction visibility: fade out instead of vanishing.
      if (reduced || ov.classList.contains('bw-closing')) { if (!ov.classList.contains('bw-closing')) ov.remove(); return; }
      ov.classList.add('bw-closing');
      setTimeout(function () { ov.remove(); }, 140);
    }
    function onKey(e) {
      if (e.isComposing || e.keyCode === 229) return; // loopfix12: IME candidate keys are not palette keys
      if (e.key === 'Escape') {
        /* loopnight67: a confirm stacked above the palette owns
           Escape; capture order would otherwise close the palette. */
        if (document.querySelector('.bw-confirm-ov:not(.bw-closing)')) return;
        e.preventDefault(); e.stopPropagation(); close(); }
      /* loopnight111: arrows clamped here but wrapped in the
         slash/@ panels — one keyboard grammar, wrap everywhere. */
      else if (e.key === 'ArrowDown') { e.preventDefault(); if (flat.length) { sel = (sel + 1) % flat.length; mark(true); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (flat.length) { sel = (sel - 1 + flat.length) % flat.length; mark(true); } }
      /* loopnight12: long palettes had no jump keys (competitor
         palettes all take Home/End/Page). */
      else if (e.key === 'Home') { e.preventDefault(); if (flat.length) { sel = 0; mark(true); } }
      else if (e.key === 'End') { e.preventDefault(); if (flat.length) { sel = flat.length - 1; mark(true); } }
      else if (e.key === 'PageDown') { e.preventDefault(); if (flat.length) { sel = Math.min(flat.length - 1, sel + 10); mark(true); } }
      else if (e.key === 'PageUp') { e.preventDefault(); if (flat.length) { sel = Math.max(0, sel - 10); mark(true); } }
      else if (e.key === 'Enter') { e.preventDefault(); if (flat[sel]) activate(flat[sel]); }
    }
    document.addEventListener('keydown', onKey, true);
    cmdkClose = close;
    ov.addEventListener('pointerdown', function (e) { if (e.target === ov) close(); });
    var cmdkComposing = false;
    input.addEventListener('compositionstart', function () { cmdkComposing = true; });
    input.addEventListener('compositionend', function () { cmdkComposing = false; render(input.value); });
    input.addEventListener('input', function (e) { if (cmdkComposing || e.isComposing) return; render(input.value); });
    render('');
    // Batch C (PM-01): the palette is an anchored surface (top-bar
    // expansion) — it grows from the invoking button whose rect the
    // caller snapshotted; keyboard opens pass no anchor and keep the
    // CSS fallback origin (top centre).
    anchorOrigin(ov.querySelector('.cmdk'), anchor);
    /* loopnight67: aria-modal palette never trapped Tab/inerted the
       background — Tab walked from the results into the page. */
    var releaseA11y = dialogA11y(ov.querySelector('.cmdk'), {
      label: str('cmdkPh', 'Search…'), initial: input, close: close });
    input.focus();
  }

  /* ============ Drawer drag-to-close (Batch B: sidebar family) ============ */
  // 定版 parameters (UI candidate review 2026-11-13; UD-03 threshold
  // semantics — every threshold is cited by semantic name + denominator,
  // never as a bare number):
  //   起拖门槛 (take threshold): |dx| >= 10px AND |dx| > |dy| — before
  //     the take, the gesture is untouched and the drawer's inner
  //     vertical scrolling proceeds natively.
  //   释放线 (release line) 0.5 — denominator = the drawer width:
  //     released at dist >= 0.5 x width, the drawer closes.
  //   速度线 (velocity line) 400px/s — trailing 100ms window: a flick
  //     toward the close direction at >= 400px/s closes even below
  //     the release line.
  //   settle (回落/关闭落位): the surface's own transform transition
  //     (dur-3 = 320ms cap, per-surface curve token) — nothing new is
  //     minted here; the drag itself only writes transform/opacity.
  //   Edge-open is NOT installed (the 20px edge start is registered
  //     only): the gesture exists solely on an already-open drawer.
  // The Sheet family (sheet.js) is a different family with its own
  // in-production values (projection closeRatio 0.30 + closeVelocity
  // 0.4 px/ms); this helper never touches it.
  var DRAG_PARAMS = {
    startPx: 10,
    releaseRatio: 0.5,
    velocityPxS: 400,
    velWindowMs: 100,
    settleCapMs: 320,
    closedRatio: 1.04, // coincides with the .bw-drawer CSS closed offset (translateX(-104%))
  };
  function dragTakes(dx, dy) {
    return Math.abs(dx) >= DRAG_PARAMS.startPx && Math.abs(dx) > Math.abs(dy);
  }
  // Velocity toward the close direction, px/s, computed from the
  // samples inside the trailing window only. Samples: {d, t} with d =
  // close-direction distance in px and t = event timeStamp in ms.
  function dragVelocity(samples, nowMs) {
    if (!samples || samples.length < 2) return 0;
    var last = samples[samples.length - 1];
    var from = null;
    for (var i = samples.length - 1; i >= 0; i--) {
      if (nowMs - samples[i].t <= DRAG_PARAMS.velWindowMs) from = samples[i];
      else break;
    }
    if (!from || from === last) return 0;
    var dt = last.t - from.t;
    if (dt <= 0) return 0;
    return (last.d - from.d) / dt * 1000;
  }
  function dragRelease(dist, velPxS, width) {
    if (!(width > 0)) return false;
    return dist >= width * DRAG_PARAMS.releaseRatio || velPxS >= DRAG_PARAMS.velocityPxS;
  }

  // attachDragClose(panel, opts): opts = { scrim, isOpen(), close(),
  // closedRatio? }. Follow-the-finger is 1:1 via inline transform; the
  // scrim's opacity follows the drag progress linearly (its CSS
  // background alpha — .44 site scrim — is the peak and is untouched;
  // opacity merely scales it). While a drag is taken the panel/scrim
  // carry .bw-dragging (transitions off, CSS); on release the class
  // comes off and the settle runs on the surface's own transition. A
  // closing settle hands over to opts.close() when it lands — the
  // inline target is computed to coincide with the class-driven closed
  // transform, so the hand-off has no visual step. A taken drag
  // suppresses the click it would otherwise produce on a drawer row.
  // Reduced motion: the follow is kept (finger-driven, not an
  // animation) and the settle hand-off is instant.
  function attachDragClose(panel, opts) {
    if (!panel || !opts || typeof opts.isOpen !== 'function' || typeof opts.close !== 'function') return;
    if (!window.PointerEvent) return;
    var scrim = opts.scrim || null;
    var closedRatio = opts.closedRatio || DRAG_PARAMS.closedRatio;
    var drag = null;
    var suppressClick = false;
    panel.addEventListener('click', function (ev) {
      if (!suppressClick) return;
      suppressClick = false;
      ev.preventDefault();
      ev.stopPropagation();
    }, true);
    // Native HTML5 drag (a link row, the logo image) would fire
    // dragstart a few px into a mouse drag and cancel the pointer —
    // the gesture would die mid-flight on desktop. Inside a
    // drag-close panel, native drag has no meaning; veto it.
    panel.addEventListener('dragstart', function (ev) { ev.preventDefault(); });
    panel.addEventListener('pointerdown', function (ev) {
      if (drag || !opts.isOpen()) return;
      if (ev.button !== undefined && ev.button !== 0) return;
      drag = {
        id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, taken: false,
        dist: 0, samples: [], width: panel.offsetWidth || 0,
        rtl: window.getComputedStyle(panel).direction === 'rtl',
      };
    });
    panel.addEventListener('pointermove', function (ev) {
      if (!drag || ev.pointerId !== drag.id) return;
      var dx = ev.clientX - drag.x0;
      var dy = ev.clientY - drag.y0;
      if (!drag.taken) {
        if (!dragTakes(dx, dy)) {
          // A vertical-dominant gesture belongs to the inner scroller:
          // abandon quietly, never intercept it.
          if (Math.abs(dy) >= DRAG_PARAMS.startPx && Math.abs(dy) >= Math.abs(dx)) drag = null;
          return;
        }
        drag.taken = true;
        try { panel.setPointerCapture(ev.pointerId); } catch (e) { /* capture is a nicety, not a requirement */ }
        panel.classList.add('bw-dragging');
        if (scrim) scrim.classList.add('bw-dragging');
      }
      var dist = drag.rtl ? dx : -dx;
      dist = Math.max(0, Math.min(dist, drag.width));
      drag.dist = dist;
      drag.samples.push({ d: dist, t: ev.timeStamp || 0 });
      if (drag.samples.length > 48) drag.samples.shift();
      panel.style.transform = 'translateX(' + (drag.rtl ? dist : -dist) + 'px)';
      if (scrim && drag.width > 0) scrim.style.opacity = String(1 - dist / drag.width);
    });
    function endDrag(ev, cancelled) {
      if (!drag || !ev || ev.pointerId !== drag.id) return;
      var d = drag; drag = null;
      if (!d.taken) return;
      suppressClick = true;
      setTimeout(function () { suppressClick = false; }, 350);
      if (typeof ev.clientX === 'number') {
        var dx = ev.clientX - d.x0;
        var dist = d.rtl ? dx : -dx;
        d.dist = Math.max(0, Math.min(dist, d.width));
        d.samples.push({ d: d.dist, t: ev.timeStamp || 0 });
      }
      panel.classList.remove('bw-dragging');
      if (scrim) scrim.classList.remove('bw-dragging');
      var settle = function () {
        panel.style.transform = '';
        if (scrim) scrim.style.opacity = '';
      };
      if (!opts.isOpen()) { settle(); return; }
      var vel = dragVelocity(d.samples, ev.timeStamp || 0);
      if (!cancelled && dragRelease(d.dist, vel, d.width)) {
        panel.style.transform = 'translateX(' + (d.rtl ? 1 : -1) * Math.round(d.width * closedRatio) + 'px)';
        if (scrim) scrim.style.opacity = '0'; // fades in parallel on its own transition
        setTimeout(function () { opts.close(); settle(); }, reduced ? 0 : DRAG_PARAMS.settleCapMs);
      } else {
        settle();
      }
    }
    panel.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    panel.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });
  }

  /* ============ Back to top (on-demand library) ============ */
  function toTop() {
    window.scrollTo({ top: 0, behavior: reduced || document.documentElement.classList.contains('bw-noanim') ? 'auto' : 'smooth' });
  }

  /* ============ Auto-enhancement (sweep once after DOM ready) ============ */
  function auto() {
    document.querySelectorAll('input[data-code-input]').forEach(enhanceCode);
    document.querySelectorAll('form[data-bw-validate]').forEach(enhanceValidateForm);
    document.querySelectorAll('input[data-pw-strength]').forEach(enhancePw);
    scanPwEyes(); /* loopnight69 */
    document.querySelectorAll('input.bw-snap').forEach(function (el) { snapRange(el); });
    document.querySelectorAll('[data-bw-wake]').forEach(function (el) { wakeInit(el); });
    document.querySelectorAll('[data-bw-stepper]').forEach(function (el) { stepperInit(el); });
    /* loopnight109: copy buttons were bound once at auto() and the
       handler read only data-copy-btn / data-copy-target — the shop
       pay-address button (data-copy-btn + data-copy=<address>) hit
       querySelector('') and threw, the plugin licence-key button
       (data-copy-target alone) was never bound at all, and any
       morph-swapped page lost its copy buttons. One delegated
       listener covers all three attribute shapes, present and
       future, and a bad selector / empty text fails honestly. */
    if (!window.__bwCopyDelegate109) {
      window.__bwCopyDelegate109 = true;
      document.addEventListener('click', function (ev) {
        var btn = ev.target && ev.target.closest ? ev.target.closest('[data-copy-btn],[data-copy-target]') : null;
        if (!btn) return;
        var t = btn.getAttribute('data-copy-btn') || btn.getAttribute('data-copy') || '';
        if (!t) {
          var sel = btn.getAttribute('data-copy-target') || '';
          var tg = null;
          try { tg = sel ? document.querySelector(sel) : null; } catch (e) { tg = null; }
          t = tg ? (tg.textContent || '').trim() : '';
        }
        copyFeedback(btn, t);
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto);
  else auto();

  /* ============ Custom select -> bottom-sheet picker (2026-12-13) ============
     Native <select> is banned site-wide (its menu is system-layer and
     unthemed). This is the one shared replacement, built from the
     existing components instead of a new invention: the trigger is the
     .mk-dd-btn shape (label + chevron, aria-haspopup=listbox), the
     sheet is the model picker's surface (.modal-ov + .modal-card +
     .sheet-grab driven by BwSheet.present/dismiss — drag, spring,
     backdrop paint, focus restore, scroll lock all come from there).
     pickField({options:[{value,label,sub?}], value, title, className})
     returns a button element that behaves like the select it replaces:
     .value reads/writes (always a string, like a native select),
     picking dispatches bubbling input+change on the trigger, so
     existing value reads and change listeners keep working unchanged.
     Keyboard: Enter/Space/ArrowDown opens, arrows/Home/End move,
     Enter picks, Esc closes (capture, so drawer Esc handlers and the
     model picker's Esc never double-fire). */
  var PICK_CAR = '<svg class="bw-pick-car" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  var PICK_CK = '<svg class="bw-pick-ck" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 12.5 9.5 17.5 19.5 6.5"/></svg>';
  var pickOv = null, pickCur = null;
  function pickSheetEl() {
    if (pickOv) return pickOv;
    var ov = document.createElement('div');
    ov.className = 'modal-ov bw-pick-ov';
    ov.hidden = true;
    ov.innerHTML = '<div class="modal-card bw-pick-card" role="dialog" aria-modal="true">'
      + '<div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>'
      + '<h2 class="card-t" hidden></h2>'
      + '<div class="bw-pick-list" role="listbox"></div></div>';
    ov.addEventListener('click', function (ev) { if (ev.target === ov) pickClose(); });
    document.addEventListener('keydown', function (ev) {
      if (!pickCur || ov.hidden) return;
      if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) { /* loop170 */
        if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing)')) return; /* loopnight67/75: palette above owns Escape */
        ev.preventDefault(); ev.stopPropagation(); pickClose(); return; }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp' && ev.key !== 'Home' && ev.key !== 'End') return;
      var items = ov.querySelectorAll('.bw-pick-it');
      if (!items.length) return;
      ev.preventDefault();
      var idx = Array.prototype.indexOf.call(items, document.activeElement);
      var next = ev.key === 'Home' ? 0
        : ev.key === 'End' ? items.length - 1
        : ev.key === 'ArrowDown' ? Math.min(items.length - 1, idx + 1)
        : Math.max(0, idx - 1);
      items[next].focus();
    }, true);
    document.body.appendChild(ov);
    pickOv = ov;
    return ov;
  }
  function pickClose() {
    if (!pickOv || pickOv.hidden) { pickCur = null; return; }
    var trig = pickCur;
    pickCur = null;
    if (trig) trig.setAttribute('aria-expanded', 'false');
    if (window.BwSheet) BwSheet.dismiss(pickOv);
    else { pickOv.hidden = true; if (trig && trig.focus) trig.focus({ preventScroll: true }); }
  }
  function pickField(opts) {
    opts = opts || {};
    var options = (opts.options || []).map(function (o) {
      return { value: String(o.value), label: String(o.label == null ? o.value : o.label), sub: o.sub || '', disabled: !!o.disabled }; /* loop73 */
    });
    var cur = opts.value != null ? String(opts.value) : (options[0] ? options[0].value : '');
    if (!options.some(function (o) { return o.value === cur; }) && options[0]) cur = options[0].value;
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bw-pick' + (opts.className ? ' ' + opts.className : '');
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    if (opts.title) btn.setAttribute('aria-label', opts.title);
    var lb = document.createElement('span');
    lb.className = 'bw-pick-lb';
    btn.appendChild(lb);
    btn.insertAdjacentHTML('beforeend', PICK_CAR);
    function paint() {
      var hit = options.filter(function (o) { return o.value === cur; })[0];
      lb.textContent = hit ? hit.label : cur;
    }
    paint();
    Object.defineProperty(btn, 'value', {
      get: function () { return cur; },
      set: function (v) { cur = String(v); paint(); },
    });
    btn._bwPickSetDisabled = function (v, dis) { /* loop73: dead option stays visible but unpickable */
      options.forEach(function (o) { if (o.value === String(v)) o.disabled = !!dis; });
    };
    btn._bwPickSet = function (v) {
      var changed = String(v) !== cur;
      cur = String(v); paint();
      if (changed) {
        btn.dispatchEvent(new Event('input', { bubbles: true }));
        btn.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    function open() {
      var ov = pickSheetEl();
      var card = ov.querySelector('.bw-pick-card');
      var title = ov.querySelector('.card-t');
      var list = ov.querySelector('.bw-pick-list');
      title.hidden = !opts.title;
      title.textContent = opts.title || '';
      card.setAttribute('aria-label', opts.title || lb.textContent || '');
      list.setAttribute('aria-label', opts.title || lb.textContent || '');
      list.textContent = '';
      options.forEach(function (o) {
        var it = document.createElement('button');
        it.type = 'button';
        it.className = 'bw-pick-it';
        it.setAttribute('role', 'option');
        it.setAttribute('aria-selected', o.value === cur ? 'true' : 'false');
        if (o.disabled) { it.disabled = true; it.setAttribute('aria-disabled', 'true'); } /* loop73 */
        var tx = document.createElement('span');
        tx.className = 'bw-pick-tx';
        tx.textContent = o.label;
        if (o.sub) {
          var sub = document.createElement('span');
          sub.className = 'bw-pick-sub';
          sub.textContent = o.sub;
          tx.appendChild(sub);
        }
        it.appendChild(tx);
        it.insertAdjacentHTML('beforeend', PICK_CK);
        it.addEventListener('click', function () { pickClose(); btn._bwPickSet(o.value); });
        list.appendChild(it);
      });
      pickCur = btn;
      btn.setAttribute('aria-expanded', 'true');
      ov.hidden = false;
      if (window.BwSheet) BwSheet.present(ov);
      var sel = list.querySelector('[aria-selected="true"]') || list.firstChild;
      if (sel) {
        try { sel.focus({ preventScroll: true }); } catch (e) { sel.focus(); }
        if (sel.scrollIntoView) sel.scrollIntoView({ block: 'nearest' });
      }
    }
    btn.addEventListener('click', open);
    btn.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') { ev.preventDefault(); open(); }
    });
    return btn;
  }


  /* BwUi.state (2026-12-14 small-step batch 4, P0-2): one shared
     loading/error/empty/setup surface. Real <button>, double-tap
     guarded while its action runs, loading shows a timeout line +
     retry after 15s, and a stale generation renders nothing
     (opts.gen vs opts.currentGen()) so a slow old request can
     never overwrite a newer panel. No icons, no illustration. */
  function stateEl(opts) {
    opts = opts || {};
    if (opts.gen != null && typeof opts.currentGen === 'function' && opts.currentGen() !== opts.gen) return null;
    var kind = opts.kind || 'empty';
    var box = document.createElement('div');
    box.className = 'bw-state';
    box.dataset.kind = kind;
    box.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    box.tabIndex = -1; // B07: retry paths focus the card, never <body>
    if (kind === 'loading') box.setAttribute('aria-busy', 'true');
    if (opts.title) { var h = document.createElement('p'); h.className = 'bw-state-t'; h.textContent = opts.title; box.appendChild(h); }
    if (opts.desc) { var d = document.createElement('p'); d.className = 'bw-state-d'; d.textContent = opts.desc; box.appendChild(d); }
    var slow = document.createElement('p');
    slow.className = 'bw-state-d'; slow.hidden = true;
    slow.textContent = opts.timeoutText || '';
    box.appendChild(slow);
    var btn = null;
    if (opts.action && opts.action.label) {
      btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'bw-state-btn'; btn.textContent = opts.action.label;
      if (kind === 'loading') btn.hidden = true;
      btn.addEventListener('click', function () {
        if (btn.disabled) return;
        btn.disabled = true;
        Promise.resolve().then(function () { return opts.action.onClick && opts.action.onClick(); })
          .catch(function () {})
          .then(function () { btn.disabled = false; });
      });
      box.appendChild(btn);
    }
    if (kind === 'loading') {
      // B07 skeleton rows (opts.skeleton): decorative .skl rows inside
      // the card; the localized title + role=status carry the meaning.
      var skn = Math.min(8, Math.floor(Number(opts.skeleton) || 0));
      for (var ski = 0; ski < skn; ski++) {
        var skr = document.createElement('div');
        skr.className = 'skl bw-state-skl'; skr.setAttribute('aria-hidden', 'true');
        box.appendChild(skr);
      }
      var bar = document.createElement('div'); bar.className = 'bw-state-bar'; bar.setAttribute('aria-hidden', 'true');
      bar.innerHTML = '<i></i>'; box.appendChild(bar);
      setTimeout(function () {
        /* loopnight90: still loading at the timeout — aria-busy
           must stay true (it flipped to false, telling AT the
           panel had finished while the spinner ran on), and a
           card detached at the deadline (tab switch / cached
           node reinserted later) lost its slow line + retry
           forever. Reveal on the node itself either way. */
        if (slow.textContent) slow.hidden = false;
        if (btn) btn.hidden = false;
      }, opts.timeoutMs || 15000);
    }
    return box;
  }


  /* BwUi.dateTimeField (2026-12-14 batch 7, P0-4): replaces the last
     native datetime-local/time controls. Value format is unchanged
     (YYYY-MM-DDTHH:MM or HH:MM); only the picker surface changes.
     Past dates disabled, past time = inline error, Esc returns
     focus to the trigger, day cells are real buttons (48px). */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function dateTimeField(opts) {
    opts = opts || {};
    var mode = opts.mode === 'time' ? 'time' : 'datetime';
    var labels = opts.labels || {};
    var cur = opts.value || '';
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bw-dt' + (opts.className ? ' ' + opts.className : '');
    btn.setAttribute('aria-haspopup', 'dialog');
    btn.setAttribute('aria-expanded', 'false');
    if (opts.title) btn.setAttribute('aria-label', opts.title);
    /* loop79: the trigger painted the raw ISO value (2026-12-25 09:30)
       in every language while every other date in the product is
       locale-formatted; the value shape is unchanged, only the face. */
    function lang79() { return document.documentElement.lang || undefined; }
    function firstDay79() {
      try {
        var loc = new Intl.Locale(lang79() || 'en');
        var wi = loc.weekInfo || (loc.getWeekInfo && loc.getWeekInfo());
        if (wi && wi.firstDay) return wi.firstDay % 7; /* 1=Mon..7=Sun -> 0=Sun */
      } catch (e) {}
      return 1; /* Monday, the previous fixed behaviour */
    }
    function wdLabel79(dow) {
      try { return new Date(2024, 0, 7 + dow).toLocaleDateString(lang79(), { weekday: 'short' }); }
      catch (e) { return ''; }
    }
    function valid102(y, mo, dd, h, mi) { /* loop102: 2026-02-31T25:99 rolled into March instead of reading empty; a DST-gap 02:30 stays valid (confirm snaps it) */
      if (h > 23 || mi > 59) return false;
      var d = new Date(y, mo - 1, dd, 12);
      return d.getFullYear() === y && d.getMonth() === mo - 1 && d.getDate() === dd;
    }
    function num102(n, pad) { /* loop102: digits follow page language */
      try { return n.toLocaleString(lang79(), { useGrouping: false, minimumIntegerDigits: pad ? 2 : 1 }); }
      catch (e) { return pad ? pad2(n) : String(n); }
    }
    function hour12_102() { /* loop102: chips/stepper were raw 24h under a localised trigger */
      try {
        var hc = new Intl.DateTimeFormat(lang79(), { hour: 'numeric' }).resolvedOptions().hourCycle;
        return hc === 'h11' || hc === 'h12';
      } catch (e) { return false; }
    }
    function timeFace102(h, mi) {
      var d = new Date(); d.setHours(h, mi, 0, 0);
      try { return d.toLocaleTimeString(lang79(), { hour: 'numeric', minute: '2-digit' }); }
      catch (e) { return pad2(h) + ':' + pad2(mi); }
    }
    function paint() {
      var vm102 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(cur || '');
      var vt102 = /^(\d{2}):(\d{2})/.exec(cur || '');
      if (cur && ((mode === 'datetime' && (!vm102 || !valid102(+vm102[1], +vm102[2], +vm102[3], +vm102[4], +vm102[5]))) ||
                  (mode === 'time' && (!vt102 || +vt102[1] > 23 || +vt102[2] > 59)))) cur = ''; /* loop102 */
      if (!cur) {
        btn.textContent = opts.placeholder || opts.title || '';
        if (opts.title) btn.setAttribute('aria-label', opts.title);
        return;
      }
      var txt = cur.replace('T', ' ');
      try {
        if (mode === 'time') {
          var mt79 = /^(\d{2}):(\d{2})/.exec(cur);
          if (mt79) { var d79 = new Date(); d79.setHours(+mt79[1], +mt79[2], 0, 0); txt = d79.toLocaleTimeString(lang79(), { hour: 'numeric', minute: '2-digit' }); }
        } else {
          var md79 = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(cur);
          if (md79) txt = new Date(+md79[1], +md79[2] - 1, +md79[3], +md79[4], +md79[5])
            .toLocaleString(lang79(), { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' });
        }
      } catch (e) {}
      btn.textContent = txt;
      if (opts.title) btn.setAttribute('aria-label', opts.title + ' \u00b7 ' + txt);
    }
    paint();
    Object.defineProperty(btn, 'value', {
      get: function () { return cur; },
      set: function (v) { cur = v || ''; paint(); },
    });
    function open() {
      /* loopnight75: a second dateTime sheet stacked over the
         first (Tab reached another trigger — no inert on old
         WebView) and one Escape closed both. One at a time. */
      if (document.querySelector('.bw-dt-ov')) return;
      var now = new Date();
      var sel = null, hh = 9, mm = 30;
      var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(cur || '');
      var mt = /^(\d{2}):(\d{2})/.exec(cur || '');
      if (m && valid102(+m[1], +m[2], +m[3], +m[4], +m[5])) { sel = new Date(+m[1], +m[2] - 1, +m[3]); hh = +m[4]; mm = +m[5]; } /* loop102 */
      else if (mt && +mt[1] <= 23 && +mt[2] <= 59) { hh = +mt[1]; mm = +mt[2]; } /* loop102 */
      if (!sel) { sel = new Date(now.getFullYear(), now.getMonth(), now.getDate() + (mode === 'datetime' ? 1 : 0)); }
      var view = new Date(sel.getFullYear(), sel.getMonth(), 1);
      var ov = document.createElement('div');
      ov.className = 'modal-ov bw-dt-ov';
      var card = document.createElement('div');
      card.className = 'modal-card bw-dt-card';
      card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
      if (opts.title) card.setAttribute('aria-label', opts.title);
      ov.appendChild(card);
      function close() {
        document.removeEventListener('keydown', onKey, true);
        if (window.BwSheet) BwSheet.dismiss(ov); else ov.remove();
        btn.setAttribute('aria-expanded', 'false');
        btn.focus({ preventScroll: true });
      }
      function onKey(ev) { if (ev.key === 'Escape' && !ev.isComposing && ev.keyCode !== 229) { /* loop170 */
        if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing)')) return; /* loopnight67/75 */
        ev.preventDefault(); ev.stopPropagation(); close(); } }
      document.addEventListener('keydown', onKey, true);
      ov.addEventListener('click', function (ev) { if (ev.target === ov) close(); });
      function render() {
        /* loopnight75: render() rebuilt the whole card on every
           day/chip/stepper/nav tap, destroying the focused
           control — keyboard focus fell to <body> after each
           adjustment, so stepping the hour meant re-Tabbing from
           the top every press. Remember the focused control's
           key and refocus its replacement. */
        var ae75 = document.activeElement;
        var fk75 = (ae75 && card.contains(ae75) && ae75.getAttribute)
          ? ae75.getAttribute('data-dt-f') : null;
        card.innerHTML = '';
        var grab = document.createElement('div'); grab.className = 'sheet-grab'; grab.setAttribute('data-sheet-grab', ''); grab.setAttribute('aria-hidden', 'true'); grab.innerHTML = '<span></span>'; card.appendChild(grab);
        if (opts.title) { var h = document.createElement('h2'); h.className = 'card-t'; h.textContent = opts.title; card.appendChild(h); }
        if (mode === 'datetime') {
          var hd = document.createElement('div'); hd.className = 'bw-dt-hd';
          var prev = document.createElement('button'); prev.type = 'button'; prev.className = 'bw-dt-nav'; prev.textContent = '‹'; prev.setAttribute('aria-label', labels.prev || 'Previous month'); prev.setAttribute('data-dt-f', 'prev');
          var next = document.createElement('button'); next.type = 'button'; next.className = 'bw-dt-nav'; next.textContent = '›'; next.setAttribute('aria-label', labels.next || 'Next month'); next.setAttribute('data-dt-f', 'next');
          var mt2 = document.createElement('span'); mt2.className = 'bw-dt-month';
          try { mt2.textContent = view.toLocaleDateString(document.documentElement.lang || undefined, { year: 'numeric', month: 'long' }); } /* loopnight23 */
          catch (e) { mt2.textContent = view.getFullYear() + '-' + pad2(view.getMonth() + 1); }
          if (!opts.allowPast && view.getFullYear() === now.getFullYear() && view.getMonth() <= now.getMonth()) prev.disabled = true; /* loop102: prev walked into all-disabled months */
          prev.addEventListener('click', function () { view = new Date(view.getFullYear(), view.getMonth() - 1, 1); render(); });
          next.addEventListener('click', function () { view = new Date(view.getFullYear(), view.getMonth() + 1, 1); render(); });
          hd.append(prev, mt2, next); card.appendChild(hd);
          var grid = document.createElement('div'); grid.className = 'bw-dt-grid'; grid.setAttribute('role', 'grid');
          var first = new Date(view.getFullYear(), view.getMonth(), 1);
          /* loop79: no weekday header at all, and Monday-first was
             fixed for every language (en/ar weeks start elsewhere);
             the month view in four-surfaces was Sunday-first, so the
             same date sat in a different column in the two calendars. */
          var fd79 = firstDay79();
          var startDay = (first.getDay() - fd79 + 7) % 7;
          for (var w79 = 0; w79 < 7; w79++) {
            var wh79 = document.createElement('span');
            wh79.className = 'bw-dt-wd'; wh79.setAttribute('aria-hidden', 'true');
            wh79.textContent = wdLabel79((fd79 + w79) % 7);
            grid.appendChild(wh79);
          }
          var days = new Date(view.getFullYear(), view.getMonth() + 1, 0).getDate();
          var today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          for (var i = 0; i < startDay; i++) { var sp = document.createElement('span'); sp.className = 'bw-dt-day is-blank'; grid.appendChild(sp); }
          for (var d = 1; d <= days; d++) {
            (function (day) {
              var cellDate = new Date(view.getFullYear(), view.getMonth(), day);
              var c = document.createElement('button');
              c.type = 'button'; c.className = 'bw-dt-day'; c.textContent = num102(day, false); c.setAttribute('data-dt-f', 'day-' + day); /* loop102 */
              /* loopnight67: toDateString is always English. */
              try { c.setAttribute('aria-label', cellDate.toLocaleDateString(document.documentElement.lang || undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })); }
              catch (e) { c.setAttribute('aria-label', cellDate.toDateString()); }
              if (cellDate < today && !opts.allowPast) c.disabled = true; /* loop73: overdue todo due dates stay pickable */
              if (cellDate.getTime() === sel.getTime()) { c.classList.add('on'); c.setAttribute('aria-selected', 'true'); }
              c.addEventListener('click', function () { sel = cellDate; render(); });
              grid.appendChild(c);
            })(d);
          }
          card.appendChild(grid);
        }
        var chips = document.createElement('div'); chips.className = 'bw-dt-chips';
        [['08:00', 8, 0], ['09:30', 9, 30], ['20:00', 20, 0]].forEach(function (ch) {
          var c = document.createElement('button'); c.type = 'button';
          c.className = 'bw-dt-chip' + (hh === ch[1] && mm === ch[2] ? ' on' : '');
          c.setAttribute('aria-pressed', hh === ch[1] && mm === ch[2] ? 'true' : 'false'); /* loop90 */
          c.setAttribute('data-dt-f', 'chip-' + ch[0]);
          c.textContent = timeFace102(ch[1], ch[2]); /* loop102: was raw 24h '20:00' */
          c.addEventListener('click', function () { hh = ch[1]; mm = ch[2]; render(); });
          chips.appendChild(c);
        });
        card.appendChild(chips);
        var step = document.createElement('div'); step.className = 'bw-dt-step';
        /* loop79: steppers wrapped without carry — 23:59 +1min read
           23:00 (an hour backwards), 23:xx +1h read 00:xx on the
           SAME date (a day backwards, then the past-time error).
           Carry into the hour, and into the date in datetime mode. */
        function stepHour79(delta) {
          var v = hh + delta;
          if (v > 23 || v < 0) {
            var dd = v > 23 ? 1 : -1;
            v = v > 23 ? 0 : 23;
            if (mode === 'datetime') {
              sel = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate() + dd);
              view = new Date(sel.getFullYear(), sel.getMonth(), 1);
            }
          }
          hh = v;
        }
        function stepMin79(delta) {
          var v = mm + delta;
          if (v > 59) { v = 0; stepHour79(1); }
          else if (v < 0) { v = 59; stepHour79(-1); }
          mm = v;
        }
        function stepper(label, get, onStep) {
          var wrap = document.createElement('span'); wrap.className = 'bw-dt-stepper';
          var minus = document.createElement('button'); minus.type = 'button'; minus.textContent = '−'; minus.setAttribute('aria-label', label + ' -'); minus.setAttribute('data-dt-f', label + '-');
          var val = document.createElement('span'); val.className = 'bw-dt-val';
          val.textContent = label === (labels.hour || 'Hour') && hour12_102()
            ? num102(((get() + 11) % 12) + 1, false) : num102(get(), true); /* loop102 */
          var plus = document.createElement('button'); plus.type = 'button'; plus.textContent = '+'; plus.setAttribute('aria-label', label + ' +'); plus.setAttribute('data-dt-f', label + '+');
          minus.addEventListener('click', function () { onStep(-1); render(); });
          plus.addEventListener('click', function () { onStep(1); render(); });
          wrap.append(minus, val, plus);
          return wrap;
        }
        step.append(
          stepper(labels.hour || 'Hour', function () { return hh; }, stepHour79),
          document.createTextNode(':'),
          stepper(labels.minute || 'Minute', function () { return mm; }, stepMin79)
        );
        if (hour12_102()) { /* loop102: 12h stepper needs its day-period, else 8 reads as morning */
          var per102 = document.createElement('span'); per102.className = 'bw-dt-val'; per102.setAttribute('data-dt-period102', '1');
          try {
            var pd102 = new Date(); pd102.setHours(hh, mm, 0, 0);
            var part102 = new Intl.DateTimeFormat(lang79(), { hour: 'numeric' }).formatToParts(pd102)
              .filter(function (p) { return p.type === 'dayPeriod'; })[0];
            per102.textContent = part102 ? part102.value : '';
          } catch (e) { per102.textContent = hh < 12 ? 'AM' : 'PM'; }
          step.appendChild(per102);
        }
        card.appendChild(step);
        var err = document.createElement('p');
        err.className = 'bw-dt-err'; err.id = 'bwDtErr'; err.hidden = true;
        err.textContent = labels.past || 'That time has already passed.';
        card.appendChild(err);
        var row = document.createElement('div'); row.className = 'bw-dt-row';
        var cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'bw-dt-cancel';
        cancel.textContent = labels.cancel || 'Cancel';
        cancel.addEventListener('click', close);
        var ok = document.createElement('button'); ok.type = 'button'; ok.className = 'bw-dt-ok';
        ok.textContent = labels.confirm || 'Confirm';
        ok.setAttribute('aria-describedby', 'bwDtErr');
        ok.setAttribute('data-dt-f', 'ok');
        ok.addEventListener('click', function () {
          /* loop102: a DST-gap wall time (02:30 spring-forward) stored
             verbatim while paint/downstream shifted it to 03:30 — snap
             to the real wall time so value, trigger and downstream agree. */
          if (mode === 'datetime') {
            var real102 = new Date(sel.getFullYear(), sel.getMonth(), sel.getDate(), hh, mm);
            sel = new Date(real102.getFullYear(), real102.getMonth(), real102.getDate());
            hh = real102.getHours(); mm = real102.getMinutes();
          }
          var value = mode === 'time'
            ? pad2(hh) + ':' + pad2(mm)
            : sel.getFullYear() + '-' + pad2(sel.getMonth() + 1) + '-' + pad2(sel.getDate()) + 'T' + pad2(hh) + ':' + pad2(mm);
          if (mode === 'datetime' && !opts.allowPast && new Date(value).getTime() <= Date.now()) { err.hidden = false; return; } /* loop73 */
          cur = value; paint();
          btn.dispatchEvent(new Event('input', { bubbles: true }));
          btn.dispatchEvent(new Event('change', { bubbles: true }));
          if (opts.onPick) opts.onPick(value);
          close();
        });
        row.append(cancel, ok); card.appendChild(row);
        if (fk75) {
          var re75 = null;
          card.querySelectorAll('[data-dt-f]').forEach(function (n) { if (n.getAttribute('data-dt-f') === fk75) re75 = n; });
          if (re75 && !re75.disabled) re75.focus({ preventScroll: true });
        }
      }
      render();
      document.body.appendChild(ov);
      btn.setAttribute('aria-expanded', 'true');
      if (window.BwSheet) BwSheet.present(ov);
      var on = card.querySelector('.bw-dt-day.on') || card.querySelector('.bw-dt-ok');
      if (on) on.focus({ preventScroll: true });
    }
    btn.addEventListener('click', open);
    return btn;
  }


  /* ============ Drawer a11y (B-06): modal dialog + tablist helpers ============
     One implementation for the four scrim drawers (space/p1/p45/p69):
     role=dialog + aria-modal + label, focus moves to the panel on open
     (sheet.js precedent: pane focus, no focus-visible ring on touch),
     Esc closes, Tab is trapped inside, close returns focus to the opener
     when focus was inside (model-sheet/sheet.js precedent). Nested
     pick/dateTime/confirm overlays are appended to <body>, outside the
     panel, so their own Esc handlers keep priority. In-flow composer
     panels (skills/store/sched) are NOT modal and must not use this. */
  function dialogA11y(panel, opts) {
    opts = opts || {};
    if (!panel) return function () {};
    if (panel._bwA11yRelease) return panel._bwA11yRelease;
    panel.setAttribute('role', opts.role || 'dialog'); /* loopnight67: alertdialog stays alertdialog */
    panel.setAttribute('aria-modal', 'true');
    if (opts.labelledBy) { panel.setAttribute('aria-labelledby', opts.labelledBy); panel.removeAttribute('aria-label'); }
    else if (opts.label) panel.setAttribute('aria-label', opts.label);
    if (opts.describedBy) panel.setAttribute('aria-describedby', opts.describedBy);
    if (!panel.hasAttribute('tabindex')) panel.setAttribute('tabindex', '-1');
    var opener = document.activeElement;
    if (opener === document.body || panel.contains(opener)) opener = null;
    var FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
    function onKey(ev) {
      if (ev.isComposing || ev.keyCode === 229) return; // IME candidate window owns Esc/Tab (loop170: 229 mirror)
      if (ev.key === 'Escape') {
        ev.preventDefault(); ev.stopPropagation();
        if (opts.close) opts.close();
        return;
      }
      if (ev.key !== 'Tab') return;
      var items = Array.prototype.filter.call(panel.querySelectorAll(FOCUSABLE), function (e) {
        return !e.disabled && e.getClientRects().length && getComputedStyle(e).visibility === 'visible' && (!e.closest || !e.closest('[inert],[aria-hidden="true"]')); /* loop101 */
      });
      if (!items.length) { ev.preventDefault(); panel.focus({ preventScroll: true }); return; }
      var first = items[0], last = items[items.length - 1], cur = document.activeElement;
      if (ev.shiftKey && (cur === first || cur === panel || !panel.contains(cur))) { ev.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!ev.shiftKey && (cur === last || !panel.contains(cur))) { ev.preventDefault(); first.focus({ preventScroll: true }); }
    }
    panel.addEventListener('keydown', onKey);
    var releaseInert = inertBackground(panel, opts.keepLive); /* loopnight66 */
    var initial = opts.initial || panel;
    try { initial.focus({ preventScroll: true }); } catch (e) { initial.focus(); }
    var released = false;
    function release() {
      if (released) return; released = true;
      releaseInert();
      panel.removeEventListener('keydown', onKey);
      panel._bwA11yRelease = null;
      var cur = document.activeElement;
      var wasInside = !cur || cur === document.body || panel.contains(cur);
      // Opener may sit in a menu/panel that closed as the drawer opened:
      // focusing a hidden node drops focus to <body>, so require a
      // rendered box (offsetParent is null for position:fixed, hence
      // the getClientRects fallback) before returning focus there.
      function usable(e) {
        return !!(e && e.isConnected && (e.offsetParent !== null ||
          (e.getClientRects && e.getClientRects().length)));
      }
      var target = usable(opener) ? opener : (usable(opts.fallback) ? opts.fallback : null);
      if (wasInside && target && target.focus) {
        try { target.focus({ preventScroll: true }); } catch (e) { target.focus(); }
      }
    }
    panel._bwA11yRelease = release;
    return release;
  }

  /* Tablist semantics for drawer tabs whose body is one shared panel.
     Manual activation (arrows move focus, Enter/Space activates via the
     native button) so arrowing never fires a fetch per tab. sync(value)
     is called from the caller's render(). */
  function tablistA11y(tabsEl, panelEl, prefix) {
    if (!tabsEl || !panelEl) return function () {};
    tabsEl.setAttribute('role', 'tablist');
    if (!panelEl.id) panelEl.id = prefix + '-panel';
    panelEl.setAttribute('role', 'tabpanel');
    if (!panelEl.hasAttribute('tabindex')) panelEl.setAttribute('tabindex', '0');
    var tabs = Array.prototype.slice.call(tabsEl.querySelectorAll('button'));
    tabs.forEach(function (b) {
      b.setAttribute('role', 'tab');
      if (!b.id) b.id = prefix + '-tab-' + (b.dataset.tab || '');
      b.setAttribute('aria-controls', panelEl.id);
      b.setAttribute('aria-selected', 'false');
      b.tabIndex = -1;
    });
    tabsEl.addEventListener('keydown', function (ev) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(ev.key) < 0) return;
      var i = tabs.indexOf(document.activeElement);
      if (i < 0) return;
      ev.preventDefault();
      var rtl = document.documentElement.dir === 'rtl';
      var next = ev.key === 'Home' ? 0
        : ev.key === 'End' ? tabs.length - 1
        : (i + ((ev.key === 'ArrowRight') !== rtl ? 1 : -1) + tabs.length) % tabs.length;
      tabs[next].focus({ preventScroll: true });
    });
    return function sync(value) {
      tabs.forEach(function (b) {
        var on = b.dataset.tab === value;
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
        if (on) panelEl.setAttribute('aria-labelledby', b.id);
      });
    };
  }

  /* loopfix4: one inert-background for every modal family (v2/p0/
     modal/drawer). Body children not containing the overlay go inert
     (focus + AT), counted per element so nested modals stack and
     release in any order; elements already inert before us (closed
     drawer) are never un-inerted. Old WebView without inert keeps
     the Tab traps. Release BEFORE restoring focus to the opener. */
  function inertBackground(overlay, keepSel) { /* loopnight66: keepSel names
     stacked overlays that may open above this one (confirm/cmdk/in-app
     browser) — inerting their pre-existing nodes would break them */
    var touched = [];
    try {
      Array.prototype.forEach.call(document.body.children, function (n) {
        if (n === overlay || n.contains(overlay) || overlay.contains(n)) return;
        if (n.id === 'bw-live' || n.id === 'bw-toasts') return;
        if (keepSel && n.matches && n.matches(keepSel)) return; /* loopnight66 */
        var c = Number(n.dataset.bwInertN || 0);
        if (c === 0 && n.hasAttribute('inert')) return; // pre-existing: not ours
        n.dataset.bwInertN = String(c + 1);
        n.setAttribute('inert', '');
        touched.push(n);
      });
    } catch (e) {}
    var done = false;
    return function releaseInert() {
      if (done) return; done = true;
      touched.forEach(function (n) {
        var c = Number(n.dataset.bwInertN || 1) - 1;
        if (c <= 0) { delete n.dataset.bwInertN; n.removeAttribute('inert'); }
        else n.dataset.bwInertN = String(c);
      });
      touched = [];
    };
  }
  /* loopfix4: polite completion announcements (dictation landed,
     async work finished) — one sr-only live region, cleared first
     so repeat messages re-announce. */
  var liveEl = null;
  function announce(msg) {
    if (!msg) return;
    if (!liveEl) {
      liveEl = document.createElement('div');
      liveEl.id = 'bw-live'; liveEl.setAttribute('aria-live', 'polite');
      liveEl.setAttribute('role', 'status');
      liveEl.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap';
      document.body.appendChild(liveEl);
    }
    liveEl.textContent = '';
    setTimeout(function () { liveEl.textContent = msg; }, 30);
  }
  /* loopfix4: ambient animation pauses while the page is hidden
     (background WebView / floating bubble second view). */
  document.addEventListener('visibilitychange', function () {
    document.documentElement.classList.toggle('bw-doc-hidden', document.hidden);
  });
  /* loopnight70: restored from bfcache with the hidden class still
     on (no visibilitychange on that path) left ambient animation
     paused on a visible page. Sync on restore. */
  window.addEventListener('pageshow', function (ev) {
    if (ev.persisted) document.documentElement.classList.toggle('bw-doc-hidden', document.hidden);
  });

  /* loopnight103: upload progress/cancel mirror. The download file
     card has shown a progress bar for rounds, but every upload face
     (chat attachments, workspace store, KB ingest, agent package)
     was a bare fetch: no percent, no cancel, a hung uplink spun to
     the 300s deadline. fetch cannot report upload progress, so the
     shared engine is XHR. 100% means the bytes reached this site;
     the server still forwards to the framework, so callers keep the
     uploading label until the promise settles — never claim done at
     100%. User cancel rejects {cancelled:true} so callers stay
     silent; the deadline rejects {timedOut:true} as a real failure. */
  function bwUploadSend(opts) {
    opts = opts || {};
    return new Promise(function (resolve, reject) {
      var xhr = new XMLHttpRequest();
      var settled = false, cancelled = false;
      var timer = setTimeout(function () {
        if (settled) return; cancelled = 'timeout';
        try { xhr.abort(); } catch (e) {}
      }, opts.timeoutMs || 300000);
      /* loopcont8 stall watchdog: the 300s total deadline left a
         weak-network upload frozen at e.g. 3% spinning for five
         minutes with no settle. Once progress is flowing, 90s with
         no byte advance aborts as a timeout (callers already render
         that honestly + offer retry). Armed only mid-upload
         (loaded<total): after 100% the server may legitimately take
         its time forwarding, and small files may never fire progress. */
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
      xhr.open(opts.method || 'POST', opts.url, true);
      xhr.withCredentials = true;
      var hdrs = opts.headers || {};
      Object.keys(hdrs).forEach(function (k) { try { xhr.setRequestHeader(k, hdrs[k]); } catch (e) {} });
      if (xhr.upload) xhr.upload.onprogress = function (e) {
        if (e.lengthComputable && e.total > 0) {
          if (e.loaded > lastLoaded8) { lastLoaded8 = e.loaded; if (e.loaded < e.total) armStall8(); else if (stallTimer8) { clearTimeout(stallTimer8); stallTimer8 = null; } }
          if (opts.onProgress) { try { opts.onProgress(Math.min(100, Math.round(e.loaded / e.total * 100)), e.loaded, e.total); } catch (err) {} }
        }
      };
      xhr.onload = function () {
        var j = null;
        try { j = JSON.parse(xhr.responseText); } catch (e) {}
        done(resolve, { status: xhr.status, ok: xhr.status >= 200 && xhr.status < 300, json: j, text: xhr.responseText });
      };
      xhr.onerror = function () { done(reject, new Error('network')); };
      xhr.onabort = function () {
        var e = new Error(cancelled === 'timeout' ? 'timeout' : 'aborted');
        e.name = 'AbortError'; e.cancelled = cancelled === true; e.timedOut = cancelled === 'timeout';
        done(reject, e);
      };
      xhr.send(opts.body);
    });
  }
  window.BwUpload = { send: bwUploadSend };

  /* loopnight104: image viewing mirror. Every image face behaved
     differently: a markdown image opened the in-chat browser as a
     web page, the user's own attachment thumb (74px crop) and the
     rich/generated card image were not tappable at all, the file
     reader and library preview showed the picture with no zoom,
     and nothing offered prev/next, save or share. Competitors
     (Telegram/ChatGPT/Agora) all open one viewer: fit, double-tap /
     pinch / wheel zoom, drag pan, swipe between the message's
     images, swipe-down or backdrop tap to close, save + share,
     honest load failure with retry. One shared viewer here; every
     face passes its gallery + index. Labels come from the chrome
     dictionary (BW_STRINGS) so all 15 languages ride along. */
  var bwImgViewClose = null;
  function bwImgName(item) {
    var n = String((item && (item.name || item.alt)) || '').trim();
    if (n) return n;
    try {
      var u = new URL(String(item && item.src || ''), location.href);
      var base = decodeURIComponent(u.pathname.split('/').pop() || '');
      if (base && base.indexOf('.') > 0) return base;
    } catch (e) { /* data:/blob: have no name */ }
    return '';
  }
  function bwImgFileName(item) {
    var n = bwImgName(item).split(/[\\/]/).pop()
      .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '')
      .replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().replace(/^[. ]+/, '').replace(/[. ]+$/, '');
    if (!n) n = 'image';
    if (n.indexOf('.') < 0) {
      var m = /^data:image\/([a-z0-9.+-]+)/i.exec(String(item && item.src || ''));
      var ext = m ? m[1].toLowerCase().replace('jpeg', 'jpg').replace('svg+xml', 'svg') : 'jpg';
      n += '.' + ext;
    }
    /* loop114: the 120-char cap sliced the extension off long names
       -- the saved file arrived extensionless. Keep it inside. */
    var chars114 = Array.from(n);
    if (chars114.length > 120) {
      var dot114 = n.lastIndexOf('.');
      var ext114 = dot114 > 0 ? n.slice(dot114) : '';
      var extChars114 = Array.from(ext114);
      n = extChars114.length > 0 && extChars114.length < 20
        ? chars114.slice(0, 120 - extChars114.length).join('').replace(/[. ]+$/, '') + ext114
        : chars114.slice(0, 120).join('');
    }
    return n;
  }
  function openImageViewer(items, index, opts) {
    opts = opts || {};
    var list = (Array.isArray(items) ? items : [items]).filter(function (it) {
      return it && typeof it.src === 'string' && it.src &&
        /^(https?:|data:image\/|blob:|\/)/i.test(it.src);
    });
    if (!list.length) return null;
    if (bwImgViewClose) bwImgViewClose();
    var idx = Math.min(Math.max(0, index | 0), list.length - 1);
    var L = {
      close: str('closeB', 'Close'), prev: str('imgPrev', 'Previous image'),
      next: str('imgNext', 'Next image'), download: str('imgDownload', 'Download'),
      share: str('imgShare', 'Share'), retry: str('imgRetry', 'Retry'),
      loadFail: str('imgLoadFail', "Couldn't load this image"),
      preview: str('imgPreview', 'Image preview'), /* loop81 */
      copied: str('copied', 'Copied'), copyFailed: str('copyFailed', 'Copy failed'),
      loading: str('loading', 'Loading\u2026'), /* loop114 */
    };
    var ov = document.createElement('div'); ov.className = 'bw-imgview';
    var stage = document.createElement('div'); stage.className = 'bw-imgview-stage';
    var img = document.createElement('img'); img.className = 'bw-imgview-img';
    img.decoding = 'async'; img.draggable = false; img.referrerPolicy = 'no-referrer';
    var spin = document.createElement('div'); spin.className = 'bw-imgview-spin';
    spin.setAttribute('role', 'status'); spin.setAttribute('aria-label', str('loading', 'Loading…')); /* loop80: spinner announced "couldn't load" while loading */
    var errBox = document.createElement('div'); errBox.className = 'bw-imgview-err'; errBox.hidden = true;
    var errTxt = document.createElement('p'); errTxt.textContent = L.loadFail;
    var retryB = document.createElement('button'); retryB.type = 'button';
    retryB.className = 'bw-imgview-retry'; retryB.textContent = L.retry;
    errBox.appendChild(errTxt); errBox.appendChild(retryB);
    stage.appendChild(img); stage.appendChild(spin); stage.appendChild(errBox);
    var bar = document.createElement('div'); bar.className = 'bw-imgview-bar';
    var cap = document.createElement('span'); cap.className = 'bw-imgview-cap';
    var count = document.createElement('span'); count.className = 'bw-imgview-count';
    count.setAttribute('aria-live', 'polite');
    function iconBtn(cls, label, svg) {
      var b = document.createElement('button'); b.type = 'button';
      b.className = 'bw-imgview-btn ' + cls;
      b.setAttribute('aria-label', label); b.title = label; b.innerHTML = svg;
      return b;
    }
    var shareB = iconBtn('bw-imgview-share', L.share,
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3v13m0-13L8 7m4-4 4 4"/><path d="M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/></svg>');
    var dlB = iconBtn('bw-imgview-dl', L.download,
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m0 0 4-4m-4 4-4-4"/><path d="M5 19h14"/></svg>');
    var closeB = iconBtn('bw-imgview-close', L.close,
      '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>');
    bar.appendChild(cap); bar.appendChild(count);
    bar.appendChild(shareB); bar.appendChild(dlB); bar.appendChild(closeB);
    var prevB = iconBtn('bw-imgview-prev', L.prev,
      '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m14.5 5.5-6 6.5 6 6.5"/></svg>');
    var nextB = iconBtn('bw-imgview-next', L.next,
      '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9.5 5.5 6 6.5-6 6.5"/></svg>');
    if (list.length < 2) { prevB.hidden = true; nextB.hidden = true; }
    var status = document.createElement('div'); status.className = 'bw-imgview-status';
    status.setAttribute('role', 'status'); status.hidden = true;
    ov.appendChild(stage); ov.appendChild(bar);
    ov.appendChild(prevB); ov.appendChild(nextB); ov.appendChild(status);
    document.body.appendChild(ov);

    var scale = 1, tx = 0, ty = 0, closed = false, statusT = 0;
    var clickT = 0, tapT114 = 0; /* loop114 */
    function apply() {
      img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')';
      ov.classList.toggle('is-zoomed', scale > 1.01);
    }
    function clampPan() {
      var mx = Math.max(0, (img.clientWidth * scale - stage.clientWidth) / 2);
      var my = Math.max(0, (img.clientHeight * scale - stage.clientHeight) / 2);
      tx = Math.min(mx, Math.max(-mx, tx));
      ty = Math.min(my, Math.max(-my, ty));
    }
    function maxScale114() {
      var r = img.naturalWidth && img.clientWidth ? img.naturalWidth / img.clientWidth : 0;
      return Math.min(12, Math.max(5, r));
    }
    function setZoom(next, cx, cy) {
      var prev = scale;
      scale = Math.min(maxScale114(), Math.max(1, next)); /* loop114 */
      if (scale === 1) { tx = 0; ty = 0; }
      else if (cx != null && prev > 0) {
        /* keep the point under the finger/cursor roughly fixed */
        var r = stage.getBoundingClientRect();
        var px = cx - (r.left + r.width / 2), py = cy - (r.top + r.height / 2);
        tx = px - (px - tx) * (scale / prev);
        ty = py - (py - ty) * (scale / prev);
        clampPan();
      }
      apply();
    }
    function say(msg) {
      status.textContent = msg; status.hidden = !msg;
      clearTimeout(statusT);
      if (msg) statusT = setTimeout(function () { status.hidden = true; }, 2600);
    }
    /* loop114: a same-src / cached-broken item fires no load/error
       event -- reflect the settled state instead of spinning
       forever; stale events from the previous item are ignored
       while the current one is still loading (complete === false)
       or already good (naturalWidth > 0 on an error). */
    function reflect114() {
      if (!img.complete) return;
      if (img.naturalWidth > 0) { spin.hidden = true; errBox.hidden = true; img.hidden = false; }
      else { spin.hidden = true; img.hidden = true; errBox.hidden = false; }
    }
    function show(i) {
      idx = (i + list.length) % list.length;
      var item = list[idx];
      scale = 1; tx = 0; ty = 0; apply();
      clickT = 0; clearTimeout(tapT114); /* loop114: no bare-toggle on the next picture */
      /* loop114: hide the previous picture -- caption/count (and
         download/share) already name the new item, so showing the
         old one saved/shared a picture the user was not looking at. */
      errBox.hidden = true; spin.hidden = false; img.hidden = true;
      img.alt = item.alt || item.name || '';
      cap.textContent = bwImgName(item);
      count.textContent = list.length > 1 ? (idx + 1) + ' / ' + list.length : '';
      /* loop122: data:/blob: (generated/attachment) images had no
         share at all -- the button was hidden because only an
         http(s) link was shareable. With canShare({files}) the
         picture itself is shareable, so show it then too. */
      shareB.hidden = !/^https?:\/\//i.test(item.src) && !canFileShare122();
      ov.setAttribute('aria-label', bwImgName(item) || L.preview); /* loop81: was L.next — the dialog named itself "Next image" */
      img.src = item.src;
      reflect114();
    }
    img.addEventListener('load', function () {
      if (!img.complete) return; /* loop114: stale load, current still loading */
      spin.hidden = true; errBox.hidden = true; img.hidden = false;
    });
    img.addEventListener('error', function () {
      if (!img.complete || img.naturalWidth > 0) return; /* loop114: stale error */
      spin.hidden = true; img.hidden = true; errBox.hidden = false;
    });
    retryB.addEventListener('click', function () {
      var item = list[idx];
      errBox.hidden = true; spin.hidden = false; img.hidden = true; /* loop114 */
      var src = item.src;
      if (/^https?:\/\//i.test(src)) src += (src.indexOf('?') >= 0 ? '&' : '?') + '_bwretry=' + Date.now();
      img.src = src;
      reflect114(); /* loop114: identical data:/blob: src fires no event */
    });
    var releaseA11y = dialogA11y(ov, {
      label: bwImgName(list[idx]) || L.preview, initial: closeB, /* loop81 */
      close: function () { close(); },
      keepLive: '.bw-confirm-ov,.cmdk-ov,.ag-browser-ov',
    });
    function close() {
      if (closed) return; closed = true;
      if (bwImgViewClose === close) bwImgViewClose = null;
      clearTimeout(statusT); clearTimeout(tapT114); /* loop114 */
      window.removeEventListener('resize', onResize114); /* loop114 */
      if (releaseA11y) { releaseA11y(); releaseA11y = null; }
      ov.remove();
      if (opts.onClose) { try { opts.onClose(); } catch (e) {} }
    }
    bwImgViewClose = close;
    closeB.addEventListener('click', close);
    prevB.addEventListener('click', function () { show(idx - 1); });
    nextB.addEventListener('click', function () { show(idx + 1); });
    /* loopnight109: the share fallback copied item.src verbatim —
       a data:/blob: attachment src toasted Copied while pasting a
       megabyte of base64 or a dead blob URL. Only http(s) is a
       shareable link; anything else fails honestly (download stays). */
    function copyImgSrc109(item) {
      if (!/^https?:\/\//i.test(String(item && item.src || ''))) { say(L.copyFailed); return; }
      copyText(item.src).then(function () { say(L.copied); }, function () { say(L.copyFailed); manualCopy(item.src); }); /* loopcont16 */
    }
    function canFileShare122() {
      try {
        return !!(navigator.share && navigator.canShare &&
          navigator.canShare({ files: [new File(['x'], 'x.png', { type: 'image/png' })] }));
      } catch (e) { return false; }
    }
    /* loop122: share the picture itself for data:/blob: items.
       http(s) keeps the established link share (lighter, and a
       cross-origin fetch could fail or outlive the tap's user
       activation); only the faces that had NO share gain one. */
    function shareFile122(item) {
      var name = bwImgFileName(item);
      var p;
      if (/^data:/i.test(item.src)) {
        p = Promise.resolve().then(function () {
          var comma = item.src.indexOf(',');
          var head = item.src.slice(0, comma), data = item.src.slice(comma + 1);
          var mime = (head.match(/^data:([^;,]+)/) || [])[1] || 'image/png';
          var bytes;
          if (/;base64/i.test(head)) {
            var bin = atob(data); bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          } else {
            bytes = new TextEncoder().encode(decodeURIComponent(data));
          }
          return new Blob([bytes], { type: mime });
        });
      } else {
        p = fetch(item.src).then(function (r) { return r.blob(); });
      }
      p.then(function (blob) {
        var ext122 = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp',
          'image/gif': 'gif', 'image/svg+xml': 'svg' }[blob.type];
        if (ext122 && !new RegExp('\\.' + ext122 + '$', 'i').test(name))
          name = name.replace(/\.[a-z0-9]+$/i, '') + '.' + ext122;
        var f = new File([blob], name, { type: blob.type || 'image/png' });
        if (navigator.canShare && !navigator.canShare({ files: [f] })) throw new Error('cannot-share-file');
        return navigator.share({ title: bwImgName(item), files: [f] });
      }).catch(function (e) {
        if (e && e.name === 'AbortError') return;
        say(L.copyFailed);
      });
    }
    shareB.addEventListener('click', function () {
      var item = list[idx];
      if (!/^https?:\/\//i.test(item.src) && canFileShare122()) { shareFile122(item); return; }
      if (navigator.share) {
        navigator.share({ title: bwImgName(item), url: item.src }).catch(function (e) {
          if (e && e.name === 'AbortError') return;
          copyImgSrc109(item);
        });
      } else {
        copyImgSrc109(item);
      }
    });
    var dlBusy = false;
    dlB.addEventListener('click', function () {
      if (dlBusy) return;
      var item = list[idx];
      var name = bwImgFileName(item);
      function save(href) {
        var a = document.createElement('a');
        a.href = href; a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
      }
      var sameOrigin = false;
      try { sameOrigin = new URL(item.src, location.href).origin === location.origin; } catch (e) {}
      if (/^(data:|blob:)/i.test(item.src) || sameOrigin) { save(item.src); return; }
      /* cross-origin: the download attribute is ignored there, so
         fetch the bytes; a CORS refusal opens the original instead
         of silently doing nothing. */
      dlBusy = true; dlB.disabled = true; say(L.loading); /* loop114 */
      /* loop174: no deadline meant a hung fetch disabled this
         button for the viewer's life; abort lands in the existing
         loadFail + open-original fallback below. */
      var dlCtl174 = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var dlTimer174 = dlCtl174 ? setTimeout(function () { try { dlCtl174.abort(); } catch (e) {} }, 120000) : 0;
      fetch(item.src, { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: dlCtl174 ? dlCtl174.signal : undefined })
        .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.blob(); })
        .then(function (blob) {
          var u = URL.createObjectURL(blob);
          save(u);
          setTimeout(function () { try { URL.revokeObjectURL(u); } catch (e) {} }, 4000);
        })
        .catch(function () {
          say(L.loadFail);
          try { window.open(item.src, '_blank', 'noopener'); } catch (e) {}
        })
        .then(function () { if (dlTimer174) clearTimeout(dlTimer174); dlBusy = false; dlB.disabled = false; if (status.textContent === L.loading) say(''); }); /* loop174/114 */
    });

    /* gestures: drag pan (zoomed) / swipe prev-next / swipe down
       close (fit), pinch zoom, double-click/tap zoom, wheel zoom. */
    var pointers = {}, pCount = 0, drag = null, pinch = null, moved = false; /* loop114: clickT moved up */
    stage.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      pCount = Object.keys(pointers).length;
      moved = false;
      img.style.transition = 'none'; /* loop114: gesture follows the finger, snap animates on release */
      if (pCount === 2) {
        var pts = Object.keys(pointers).map(function (k) { return pointers[k]; });
        pinch = { d: Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y), scale: scale,
          cx: (pts[0].x + pts[1].x) / 2, cy: (pts[0].y + pts[1].y) / 2 }; /* loop114 */
        drag = null;
      } else if (pCount === 1) {
        drag = { x: e.clientX, y: e.clientY, tx: tx, ty: ty, t: Date.now() };
      }
      try { stage.setPointerCapture(e.pointerId); } catch (err) {}
    });
    stage.addEventListener('pointermove', function (e) {
      if (!pointers[e.pointerId]) return;
      pointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (pinch && pCount === 2) {
        var pts = Object.keys(pointers).map(function (k) { return pointers[k]; });
        var d = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (pinch.d > 0) {
          var midX114 = (pts[0].x + pts[1].x) / 2, midY114 = (pts[0].y + pts[1].y) / 2;
          setZoom(pinch.scale * d / pinch.d, midX114, midY114);
          /* loop114: two-finger translation pans as well as zooms --
             the focal formula alone kept tx/ty fixed, so the picture
             slipped out from under the fingers. */
          if (scale > 1.01) {
            tx += midX114 - pinch.cx; ty += midY114 - pinch.cy;
            clampPan(); apply();
          }
          pinch.cx = midX114; pinch.cy = midY114;
          moved = true;
        }
        return;
      }
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) moved = true;
      if (scale > 1.01) {
        /* loop122: pulling past the pan edge used to stick dead --
           the only way to the next picture while zoomed was the
           arrow buttons. Track the overscroll, show it with
           resistance, and let release flip (endPointer). */
        var rawX122 = drag.tx + dx;
        tx = rawX122; ty = drag.ty + dy; clampPan();
        drag.excess122 = rawX122 - tx; drag.clampTx122 = tx;
        if (drag.excess122 && list.length > 1) tx += drag.excess122 * 0.35;
        apply();
      }
      else if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
        img.style.transform = 'translateY(' + dy + 'px)';
        ov.style.background = 'rgba(10,8,6,' + Math.max(0.35, 0.94 - dy / 600) + ')';
      } else if (list.length > 1 && Math.abs(dx) > Math.abs(dy)) {
        /* loop114: horizontal swipe follows the finger like the
           vertical dismiss already did (it used to sit still, then
           jump-cut to the next picture on release). */
        img.style.transform = 'translateX(' + dx + 'px)';
        ov.style.background = '';
      } else apply(); /* loop114: drag wandered back -- no stale offset */
    });
    function endPointer(e, cancelled) {
      if (!pointers[e.pointerId]) return;
      delete pointers[e.pointerId];
      pCount = Object.keys(pointers).length;
      if (pCount < 2) pinch = null;
      if (pCount > 0) {
        /* loop114: lifting one pinch finger handed the remaining
           finger a dead drag (drag = null) -- it now keeps panning
           from where the pinch left the picture. */
        var rem114 = pointers[Object.keys(pointers)[0]];
        drag = { x: rem114.x, y: rem114.y, tx: tx, ty: ty, t: Date.now() };
        moved = true;
        return;
      }
      ov.style.background = '';
      img.style.transition = ''; /* loop114: release snap/zoom animates */
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      var wasDrag = drag; drag = null;
      if (cancelled) {
        if (wasDrag.clampTx122 != null) tx = wasDrag.clampTx122; /* loop122: drop resistance offset */
        clampPan(); apply(); return;
      }
      if (!moved) {
        /* loop114: tap at ANY scale -- backdrop closes (fit only),
           image toggles the chrome, a second tap inside the window
           is the double-tap zoom toggle. Before, the branch
           required fit scale, so touch double-tap could zoom in
           but never back out. */
        if (e.target === img) {
          if (clickT && Date.now() - clickT < 320) {
            clickT = 0; clearTimeout(tapT114);
            if (scale > 1.01) setZoom(1); else setZoom(2.5, e.clientX, e.clientY);
          } else {
            clickT = Date.now();
            clearTimeout(tapT114);
            tapT114 = setTimeout(function () {
              clickT = 0;
              if (closed) return;
              ov.classList.toggle('is-bare');
              /* loop121: hiding the chrome left focus on an invisible
                 button (Tab kept landing on opacity-0 controls; see
                 app.css visibility). Drop focus out of the hidden
                 chrome instead of stranding it there. */
              if (ov.classList.contains('is-bare') && ov.contains(document.activeElement)
                  && document.activeElement !== ov && document.activeElement.blur)
                document.activeElement.blur();
            }, 340);
          }
        } else if (scale <= 1.01) close();
        return;
      }
      if (moved) {
        var rtl = document.documentElement.dir === 'rtl';
        /* loop122: distance-only swipe ignored velocity -- a quick
           40px flick (the natural phone gesture) did nothing while
           a slow 60px drag flipped. A fast flick flips/closes too;
           the slow short drag still snaps back. */
        var dt122 = Math.max(1, Date.now() - wasDrag.t);
        var vx122 = dx / dt122, vy122 = dy / dt122;
        if (scale > 1.01) {
          var ex122 = wasDrag.excess122 || 0;
          if (list.length > 1 && Math.abs(ex122) > 72 && Math.abs(dx) > Math.abs(dy) * 1.4) {
            show(idx + ((ex122 < 0) !== rtl ? 1 : -1));
          } else {
            if (wasDrag.clampTx122 != null) tx = wasDrag.clampTx122;
            clampPan(); apply();
          }
        } else if ((Math.abs(dx) > 56 ||
            (Math.abs(dx) > 24 && Math.abs(vx122) > 0.35 && dt122 >= 30)) &&
            Math.abs(dx) > Math.abs(dy) * 1.4 && list.length > 1) {
          show(idx + ((dx < 0) !== rtl ? 1 : -1));
        } else if ((dy > 84 || (dy > 36 && vy122 > 0.5 && dt122 >= 30)) &&
            Math.abs(dy) > Math.abs(dx)) close();
        else apply();
      }
      void wasDrag;
    }
    stage.addEventListener('pointerup', function (e) { endPointer(e, false); });
    stage.addEventListener('pointercancel', function (e) { endPointer(e, true); });
    /* loop114: no dblclick handler -- pointerup tap logic above owns
       double-tap/double-click for touch and mouse alike. The old
       handler fired right after the second pointerup had zoomed in
       and immediately zoomed back out, so mouse double-click zoom
       never stuck. */
    stage.addEventListener('wheel', function (e) {
      e.preventDefault();
      /* loop121: fixed 1.18/0.85 per event ignored deltaMode and
         magnitude -- a trackpad's stream of small deltas zoomed
         wildly, Firefox line-mode notches read as full mouse
         notches, and a horizontal-only wheel (deltaY 0) zoomed
         OUT. Normalize to pixels (line x16, page x viewport),
         clamp, zoom proportionally: a 100px mouse notch lands at
         the old ~0.85/1.17. */
      if (!e.deltaY) return;
      var d121 = e.deltaMode === 1 ? e.deltaY * 16
        : e.deltaMode === 2 ? e.deltaY * (window.innerHeight || 600) : e.deltaY;
      d121 = Math.max(-240, Math.min(240, d121));
      setZoom(scale * Math.exp(-d121 * 0.0016), e.clientX, e.clientY);
    }, { passive: false });
    ov.addEventListener('keydown', function (e) {
      var rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' ||
          e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        /* loop122: zoomed, ArrowRight flipped to the next picture
           and threw the zoom away -- there was no keyboard pan at
           all. Zoomed arrows pan; fit arrows still flip. */
        if (scale > 1.01) {
          var step122 = 60;
          if (e.key === 'ArrowRight') tx -= step122;
          else if (e.key === 'ArrowLeft') tx += step122;
          else if (e.key === 'ArrowDown') ty -= step122;
          else ty += step122;
          clampPan(); apply(); return;
        }
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || list.length < 2) return;
        show(idx + (((e.key === 'ArrowRight') !== rtl) ? 1 : -1));
      } else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(scale * 1.3); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); setZoom(scale / 1.3); }
      else if (e.key === '0') { e.preventDefault(); setZoom(1); }
      else if (e.key === 'Home' && list.length > 1) { e.preventDefault(); show(0); }
      else if (e.key === 'End' && list.length > 1) { e.preventDefault(); show(list.length - 1); }
    });
    function onResize114() { if (!closed) { clampPan(); apply(); } } /* loop114 */
    window.addEventListener('resize', onResize114);
    show(idx);
    return { close: close, show: show };
  }

  /* loopnight104: one audible medium at a time. The library
     preview, the file reader and the read-aloud bar could all play
     over each other (two podcasts, or a video under the TTS). Any
     unmuted media element starting pauses the other unmuted ones;
     muted elements (camera preview) are never touched. The
     read-aloud player is a detached Audio, so it listens for the
     same event in agent-chat and pauses itself. */
  document.addEventListener('play', function (e) {
    var m = e.target;
    if (!m || (m.tagName !== 'AUDIO' && m.tagName !== 'VIDEO') || m.muted) return;
    document.querySelectorAll('audio,video').forEach(function (o) {
      if (o !== m && !o.muted && !o.paused) { try { o.pause(); } catch (err) {} }
    });
    try { document.dispatchEvent(new CustomEvent('bw-media-play', { detail: { el: m } })); } catch (err) {}
  }, true);


  /* loop88: long-text fields carried a maxlength cap with no counter
     — typing and paste silently stopped at the cap (the tail of a
     pasted persona/rules/memory text just vanished) and nothing said
     the field was full. One shared counter: grouped n / cap, near-cap
     warn colour, at-cap the words say so. Count is value.length, the
     exact unit maxlength enforces (the delegate counter counted the
     trimmed length and lied near its cap). Idempotent: re-calling on
     the same field just re-syncs after a programmatic value set. */
  function charCount88(ta) {
    if (!ta || !ta.maxLength || ta.maxLength < 0) return null;
    if (ta._bwChar88) { ta._bwChar88._sync88(); return ta._bwChar88; }
    var p = document.createElement('p');
    p.className = 'bw-char88';
    p.setAttribute('data-char88', '1');
    p.setAttribute('aria-hidden', 'true'); /* visual gauge; announcing every keystroke would flood a reader */
    var fmt88 = function (n) { return n.toLocaleString(document.documentElement.lang || undefined); };
    p._sync88 = function () {
      var n = ta.value.length, cap = ta.maxLength;
      p.textContent = fmt88(n) + ' / ' + fmt88(cap) +
        (n >= cap ? ' \u00b7 ' + str('charLimitFull', 'Character limit reached') : '');
      p.classList.toggle('is-full88', n >= cap);
      p.classList.toggle('is-near88', n < cap && n >= cap * 0.9);
    };
    ta._bwChar88 = p;
    ta.addEventListener('input', p._sync88);
    if (ta.parentNode) ta.parentNode.insertBefore(p, ta.nextSibling);
    p._sync88();
    return p;
  }

  window.BwUi = {
    charCount88: charCount88,
    inertBackground: inertBackground, announce: announce,
    dialogA11y: dialogA11y, tablistA11y: tablistA11y,
    dateTimeField: dateTimeField,
    state: stateEl,
    pickField: pickField,
    hl: { ensure: hlEnsure, move: hlMove, sync: hlSync },
    toast: toast, receipt: receipt,
    meterInto: meterInto, compareInto: compareInto,
    copyText: copyText, copyFeedback: copyFeedback, manualCopy: manualCopy,
    confirm: confirmDlg, prompt: promptDlg, codeError: codeError, enhanceCode: enhanceCode,
    validateField: validateField, setErr: setErr,
    snapMath: snapMath, snapRange: snapRange,
    wakeInit: wakeInit, stepperInit: stepperInit, wakeField: wakeField,
    wakeMath: wakeMath, stepperMath: stepperMath,
    openCmdk: openCmdk, anchorOrigin: anchorOrigin, toTop: toTop, auto: auto, esc: esc,
    dragClose: attachDragClose, openImage: openImageViewer,
  };
  // Pure math is hung on the global for unit tests (same policy as sheet.js)
  window.BwUiSnap = snapMath;
  window.BwWake = wakeMath;
  window.BwStepper = stepperMath;
  window.BwDrag = { PARAMS: DRAG_PARAMS, takes: dragTakes, velocity: dragVelocity, release: dragRelease };
})();

/* ============ BwEnv — viewport / device environment probe (T-116 batch 0) ============
   Standing rule (user spec 2026-11-17): pages never hard-code a device
   width; they ASK the browser. read() returns a fresh snapshot:
   viewport size, device pixel ratio, orientation, which layout band
   we are in (small / medium / large — band edges live only here, as
   matchMedia queries), whether touch is the interaction style, and
   UA hints kept as a side note only (size wins over UA, always).
   Resize, rotation and band crossings re-read and notify: subscribers
   via onChange(fn), anyone else via a "bw-env-change" window event
   whose detail is the new snapshot. Pages may call it today; batch 0
   forces no page to. */
(function () {
  'use strict';
  if (typeof window === 'undefined') return;
  var BANDS = [
    { name: 'small', mq: window.matchMedia ? window.matchMedia('(max-width: 640px)') : null },
    { name: 'medium', mq: window.matchMedia ? window.matchMedia('(min-width: 641px) and (max-width: 1023px)') : null },
    { name: 'large', mq: window.matchMedia ? window.matchMedia('(min-width: 1024px)') : null },
  ];
  var subs = [];
  var lastKey = '';
  function band() {
    // The band always agrees with the width read() reports (some
    // embedded webviews report stale matchMedia states); the BANDS
    // queries below still serve as change triggers.
    var w = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || 0;
    return w <= 640 ? 'small' : w <= 1023 ? 'medium' : 'large';
  }
  function read() {
    var de = document.documentElement || {};
    var coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
    var uad = navigator.userAgentData || null;
    return {
      width: window.innerWidth || de.clientWidth || 0,
      height: window.innerHeight || de.clientHeight || 0,
      clientWidth: de.clientWidth || window.innerWidth || 0,
      dpr: window.devicePixelRatio || 1,
      band: band(),
      orientation: (window.matchMedia && window.matchMedia('(orientation: portrait)').matches) ? 'portrait'
        : (window.matchMedia && window.matchMedia('(orientation: landscape)').matches) ? 'landscape'
        : ((window.innerHeight || 0) >= (window.innerWidth || 0) ? 'portrait' : 'landscape'),
      touch: ('ontouchstart' in window) || coarse || (navigator.maxTouchPoints || 0) > 0,
      coarsePointer: coarse,
      uaMobile: uad && typeof uad.mobile === 'boolean' ? uad.mobile : null,
      uaPlatform: uad && uad.platform ? String(uad.platform) : null,
    };
  }
  function publish() {
    var s = read();
    var key = [s.band, s.orientation, s.touch, s.width, s.height].join('|');
    if (key === lastKey) return;
    lastKey = key;
    subs.slice().forEach(function (fn) { try { fn(s); } catch (e) { /* one bad listener never blocks the rest */ } });
    try { window.dispatchEvent(new CustomEvent('bw-env-change', { detail: s })); } catch (e) { /* older engines: subscribers still fire */ }
  }
  var timer = null;
  function schedule() { if (timer) return; timer = setTimeout(function () { timer = null; publish(); }, 120); }
  if (typeof window.addEventListener === 'function') {
    window.addEventListener('resize', schedule);
    window.addEventListener('orientationchange', schedule);
  }
  BANDS.forEach(function (b) {
    if (!b.mq) return;
    if (b.mq.addEventListener) b.mq.addEventListener('change', publish);
    else if (b.mq.addListener) b.mq.addListener(publish);
  });
  lastKey = (function () { var s = read(); return [s.band, s.orientation, s.touch, s.width, s.height].join('|'); })();
  window.BwEnv = {
    read: read,
    onChange: function (fn) {
      if (typeof fn !== 'function') return function () {};
      subs.push(fn);
      return function () { var i = subs.indexOf(fn); if (i >= 0) subs.splice(i, 1); };
    },
  };
})();
