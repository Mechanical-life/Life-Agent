// Bot Work shared bottom Sheet engine (T-72 fidelity sample: sketch F7 set 1, "follow-the-finger drag type").
// Purpose: on narrow screens, turn bottom-shaped overlays (the first surface = the shop purchase dialog) into a true follow-the-finger Sheet —
// dragging follows 1:1, release velocity hands off to a JS spring, projection selects the snap point, out-of-bounds rubber-banding, scroll lock.
// Discipline: only transform / opacity are animated; with prefers-reduced-motion it lands instantly with no spring.
// The pure math functions and the parameter table hang on globalThis.BwSheet (unit-testable); DOM binding happens only when present/dismiss
// is called by page code; evaluating this file outside a browser touches no DOM.
(function () {
  'use strict';

  /* —— Linkage parameter table (centralized in one place, each value sourced) ——
        Source: sketch F7 set 1's parameter box; motion research section 7 (hidden_files/research/
        competitor-motion-linkage-2026-11-12.md), matched to the F7 row. */
  var PARAMS = {
    velWindowMs: 100,   // velocity sampling window about 100ms (sketch F7-1; research section 2: velocity from roughly the most recent 100ms window)
    projectionMs: 175,  // snap projection: pos + v x 0.175s (sketch F7-1; research section 3 projection method)
    springK: 438,       // Sheet spring stiffness: zeta 0.8 / response 0.3 -> k=(2pi/0.3)^2 about 438 (sketch F7-1; research section 3 Apple-system conversion)
    springC: 33.5,      // Sheet spring damping: c=2*zeta*sqrt(k) about 33.5 (same as above, zeta=0.8)
    rubber: 0.35,       // out-of-bounds rubber-band coefficient x0.35 (sketch F7-1; Motion vanilla drag elastic default 0.35)
    scrollLockMs: 400,  // drag ban duration after content scrolling (sketch F7-1 takes 400; Vaul scrollLockTimeout range 300-500ms)
    closeRatio: 0.30,   // close decision: projection passes 30% of the panel height (sketch F7-1 range 25-35%, midpoint taken)
    closeVelocity: 0.4, // close decision: downward velocity >= 0.4 px/ms (Vaul VELOCITY_THRESHOLD; research section 7 F7 row 0.4-0.5)
    dragThresholdPx: 5, // threshold for the drag state to count (research section 2 range 4-6px, 5 taken; before this it is treated as a click)
    bgMaxOpacity: 0.45, // the backdrop's deepest opacity, matching .modal-ov's current background rgba(20,16,12,.45);
                        // opacity is computed directly from position (effect family, never overshoots), see paint()
    closedSlackPx: 24,  // closed position = panel height + 24 (same policy as the sketch engine, preventing the panel shadow from peeking out)
    growPullPx: 18,     // sheet-to-screen (sample 03-2, UI wave 3): a growable sheet grows to full screen when the release offset
                        // is at most -18px (rubberized; about a 51px raw pull past the top edge at rubber 0.35) or on an up-flick from above 0
    tapMs: 350,
    closeWatchdogMs: 600, // loopfix10: rAF can stall (background WebView / renderer reclaim) mid close-spring; the watchdog finishes the close so inert/scroll-lock never strand         // a grab-handle press shorter than this with no drag activation counts as a tap (the grow/shrink toggle)
    mq: '(max-width: 719px)' // Sheet-shape breakpoint, same boundary as .modal-ov's existing 720px layout breakpoint (<720 is the bottom shape)
  };

  /* ================= Pure math (no DOM) ================= */

  // Out-of-bounds damping: inside [0, closed] unchanged; outside, compressed by the rubber coefficient.
  function rubberize(raw, closed) {
    if (raw < 0) return raw * PARAMS.rubber;
    if (raw > closed) return closed + (raw - closed) * PARAMS.rubber;
    return raw;
  }

  // Velocity: from the first and last samples within the most recent velWindowMs window, in px/ms. samples=[[tMs, yPx], ...] (time ascending).
  function velocityFromSamples(samples, nowMs) {
    if (!samples || samples.length < 2) return 0;
    var clean = samples.filter(function (s) {
      return s && isFinite(s[0]) && isFinite(s[1]);
    });
    if (clean.length < 2) return 0;
    var last = clean[clean.length - 1];
    var first = last;
    for (var i = clean.length - 1; i >= 0; i--) {
      if (last[0] - clean[i][0] <= PARAMS.velWindowMs) first = clean[i];
      else break;
    }
    var dt = last[0] - first[0];
    if (dt <= 0) return 0;
    // loopnight34: clamp — a 1ms sample pair used to hand the spring an
    // unbounded velocity (NaN/huge offset, rAF loop that never settles).
    var v = (last[1] - first[1]) / dt;
    return Math.max(-3, Math.min(3, v));
  }

  // Snap projection point: current position + velocity extrapolated 0.175s.
  function projectOffset(offset, vPxPerMs) {
    return offset + vPxPerMs * PARAMS.projectionMs;
  }

  // Release landing decision: velocity wins when it qualifies (fast downward flick closes, fast upward flick opens); otherwise look at whether the projection crosses the close line.
  // Returns the target offset: 0 = fully open, closed = closed.
  function decideTarget(offset, vPxPerMs, height, closed) {
    if (vPxPerMs >= PARAMS.closeVelocity) return closed;
    if (vPxPerMs <= -PARAMS.closeVelocity) return 0;
    return projectOffset(offset, vPxPerMs) > height * PARAMS.closeRatio ? closed : 0;
  }

  // Sheet-to-screen grow intent (sample 03-2, UI wave 3): the release
  // happened above the fully-open position — pulled past the grow line,
  // or flicked upward while above 0. Pure; unit-tested.
  function growIntent(offset, vPxPerMs) {
    return offset <= -PARAMS.growPullPx || (vPxPerMs <= -PARAMS.closeVelocity && offset < 0);
  }

  // Release decision while the sheet is in the full state: a
  // close-strength target only shrinks back to the normal sheet height
  // ('shrink'); anything else stays full ('stay'). Closing a full
  // sheet always takes a second gesture. Pure; unit-tested.
  function releaseInFull(target, closed) {
    return target >= closed ? 'shrink' : 'stay';
  }

  // One spring step (semi-implicit Euler; x in px, v in px/s). Returns [x, v].
  function springStep(x, v, target, dtSec) {
    if (!isFinite(x) || !isFinite(v) || !isFinite(target)) return [isFinite(target) ? target : 0, 0];
    dtSec = Math.max(0, Math.min(0.05, isFinite(dtSec) ? dtSec : 0));
    var a = -PARAMS.springK * (x - target) - PARAMS.springC * v;
    v += a * dtSec;
    x += v * dtSec;
    return [x, v];
  }

  function springSettled(x, v, target) {
    return Math.abs(x - target) <= 0.5 && Math.abs(v) <= 12;
  }

  /* ================= DOM engine (browser) ================= */

  var states = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  function getState(overlay) {
    var st = states.get(overlay);
    if (!st) {
      st = {
        overlay: overlay,
        pane: overlay.querySelector('.modal-card, .sheetpane'),
        grab: overlay.querySelector('[data-sheet-grab]'),
        mode: 'plain',       // 'plain' (desktop centered modal) | 'sheet' (narrow-screen Sheet)
        open: false,
        full: false,         // sheet-to-screen state (growable panes only, sheet mode only)
        releaseInert: null,  // loopfix4: inert-background release fn
        closeToken: 0,       // loopfix10: binds watchdog/spring callbacks to one close; present() invalidates stale ones
        closing: false,
        closeKind: 'sheet',
        watchdog: 0,
        lastFocus: null,     // T-144 B3 (§4.3): element focused before present(); focus returns here on close
        offset: 0,           // current drawn displacement (px; 0 = fully open)
        raf: 0,
        drag: null,
        lastScrollAt: 0,
        bound: false,
        bodyOverflow: null,
        htmlOverflow: null
      };
      states.set(overlay, st);
    }
    return st;
  }

  function sheetMq() {
    return typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia(PARAMS.mq) : { matches: false };
  }
  function reducedMotion() {
    return typeof window !== 'undefined' && window.matchMedia
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
  function closedOffset(st) {
    return (st.pane ? st.pane.offsetHeight : 280) + PARAMS.closedSlackPx;
  }

  // A pane opts into sheet-to-screen by carrying data-sheet-grow
  // (tall functional panels: provider picker, bot editor, file list).
  function growable(st) {
    return !!(st.pane && st.pane.hasAttribute && st.pane.hasAttribute('data-sheet-grow'));
  }

  function setFull(st, on) {
    st.full = !!on;
    try { st.overlay.classList.toggle('bw-sheet-full', st.full); } catch (e) {}
  }

  // Full change WITHOUT the CSS height transition: used whenever a JS
  // spring runs concurrently (drag release), so the height change and
  // the transform spring never fight over the same top edge (cross-
  // review finding, Fable wave-3: parallel CSS/spring = visible
  // desync). Non-drag paths (tap toggle, dismiss) keep the animated
  // setFull — no spring runs there.
  function setFullSnap(st, on) {
    try { st.overlay.classList.add('bw-sheet-notrans'); } catch (e) {}
    setFull(st, on);
    try { void st.pane.offsetHeight; } catch (e) {}
    try { st.overlay.classList.remove('bw-sheet-notrans'); } catch (e) {}
  }

  // Draw: panel displacement + backdrop opacity linked to position (opacity ties directly to position with the same value every frame, no transition — the effect family never overshoots).
  function paint(st) {
    if (!st.pane) return;
    if (!isFinite(st.offset)) st.offset = 0;
    st.pane.style.transform = 'translateY(' + st.offset.toFixed(2) + 'px)';
    var closed = closedOffset(st);
    var ratio = closed > 0 ? Math.min(1, Math.max(0, st.offset / closed)) : 0;
    st.overlay.style.backgroundColor = 'rgba(20,16,12,' + (PARAMS.bgMaxOpacity * (1 - ratio)).toFixed(3) + ')';
  }

  /* liveturn1 audit: reference-counted scroll lock — stacked sheets
     closing out of LIFO order restored 'hidden' forever. */
  var scrollLockCount = 0, scrollLockSaved = null;
  function lockScroll(st) {
    if (st._scrollLocked) return;
    st._scrollLocked = true;
    if (scrollLockCount++ === 0) {
      scrollLockSaved = { body: document.body.style.overflow || '', html: document.documentElement.style.overflow || '' };
      document.body.style.overflow = 'hidden';
      document.documentElement.style.overflow = 'hidden';
    }
  }
  function unlockScroll(st) {
    if (!st._scrollLocked) return;
    st._scrollLocked = false;
    if (--scrollLockCount <= 0) {
      scrollLockCount = 0;
      if (scrollLockSaved) {
        document.body.style.overflow = scrollLockSaved.body;
        document.documentElement.style.overflow = scrollLockSaved.html;
        scrollLockSaved = null;
      }
    }
  }

  function cancelSpring(st) {
    if (st.raf) { cancelAnimationFrame(st.raf); st.raf = 0; }
  }

  // JS spring integrator: from the current offset, with v0 (px/s) as the initial velocity (velocity hand-off), converge to the target.
  function springTo(st, target, v0, onDone) {
    if (!isFinite(target)) target = 0;
    if (!isFinite(v0)) v0 = 0;
    v0 = Math.max(-4000, Math.min(4000, v0));
    if (!isFinite(st.offset)) st.offset = target;
    cancelSpring(st);
    if (reducedMotion()) {
      st.offset = target;
      paint(st);
      if (onDone) onDone();
      return;
    }
    var x = st.offset, v = v0 || 0, last = performance.now();
    function frame(now) {
      var dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      if (dt > 0) {
        // substepping keeps the integration stable at stiffness 438 (each step <= 4ms)
        var steps = Math.max(1, Math.ceil(dt / 0.004));
        var h = dt / steps;
        for (var i = 0; i < steps; i++) {
          var r = springStep(x, v, target, h);
          x = r[0]; v = r[1];
        }
      }
      st.offset = x;
      paint(st);
      if (springSettled(x, v, target)) {
        st.offset = target;
        paint(st);
        st.raf = 0;
        if (onDone) onDone();
        return;
      }
      st.raf = requestAnimationFrame(frame);
    }
    st.raf = requestAnimationFrame(frame);
  }

  // Focus returns to the element that opened the overlay — but only
  // when focus is currently inside the overlay (otherwise the user
  // already moved on and must not be yanked back). T-144 B3 (§4.3).
  function restoreFocus(st) {
    try {
      var lf = st.lastFocus;
      st.lastFocus = null;
      if (lf && lf.focus && st.overlay.contains(document.activeElement)) lf.focus({ preventScroll: true });
    } catch (e) {}
  }

  /* loopfix10 close watchdog: a close is a state, not just a spring.
     If rAF stalls the spring callback never lands and the overlay
     would strand visible with inert background + scroll lock. The
     watchdog (and a visibility flush) finish the same close; the
     token makes a reopen immune to the previous close's timers. */
  var closingStates = typeof Set !== 'undefined' ? new Set() : null;
  function clearWatchdog(st) {
    if (st.watchdog) { clearTimeout(st.watchdog); st.watchdog = 0; }
    if (closingStates) closingStates.delete(st);
  }
  function flushClose(st, token) {
    if (!st.closing || token !== st.closeToken) return;
    st.closing = false;
    clearWatchdog(st);
    cancelSpring(st);
    if (st.closeKind === 'plain') {
      unlockScroll(st); /* liveturn1 audit: breakpoint-switched plain close leaked the lock */
      try { st.overlay.classList.remove('bw-closing'); } catch (e) {}
      st.overlay.hidden = true;
      st.open = false;
      restoreFocus(st);
      return;
    }
    finishClose(st);
  }
  function armClose(st, kind) {
    var token = ++st.closeToken;
    st.closing = true;
    st.closeKind = kind;
    if (closingStates) closingStates.add(st);
    if (st.watchdog) clearTimeout(st.watchdog);
    st.watchdog = setTimeout(function () { flushClose(st, token); }, PARAMS.closeWatchdogMs);
    return token;
  }
  function cancelClose(st) {
    st.closeToken++;
    st.closing = false;
    clearWatchdog(st);
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden || !closingStates) return;
      Array.prototype.slice.call(Array.from(closingStates)).forEach(function (st) { flushClose(st, st.closeToken); });
    });
  }

  function finishClose(st) {
    st.closing = false;
    clearWatchdog(st);
    if (st.releaseInert) { st.releaseInert(); st.releaseInert = null; }
    st.open = false;
    setFull(st, false);
    st.overlay.hidden = true;
    try { st.overlay.setAttribute('data-state', 'closed'); } catch (e) {}
    restoreFocus(st);
    unlockScroll(st);
    // Clean up inline styles so the desktop shape and the next open both start clean (present resets the closed position in the same frame; no flicker)
    if (st.pane) { st.pane.style.transform = ''; st.pane.style.willChange = ''; }
    st.overlay.style.backgroundColor = '';
  }

  /* —— Dragging (handle pointer events) —— */
  function bindOnce(st) {
    if (st.bound || !st.grab || !st.pane) return;
    st.bound = true;
    st.pane.addEventListener('scroll', function () { st.lastScrollAt = Date.now(); }, { passive: true });
    st.grab.addEventListener('pointerdown', function (e) { dragStart(st, e); });
    st.grab.addEventListener('pointermove', function (e) { dragMove(st, e); });
    st.grab.addEventListener('pointerup', function (e) { dragEnd(st, e); });
    st.grab.addEventListener('pointercancel', function (e) { dragEnd(st, e); });
  }

  function dragStart(st, e) {
    if (st.mode !== 'sheet' || !st.open) return;
    if (st.drag) return; // second finger must not steal the gesture
    // Scroll lock: content that just scrolled (within scrollLockMs) must not drag the Sheet away (same anti-mistake-drag measure as Vaul)
    if (Date.now() - st.lastScrollAt < PARAMS.scrollLockMs) return;
    cancelClose(st);
    cancelSpring(st);
    st.drag = {
      id: e.pointerId,
      y0: e.clientY,
      t0: performance.now(),
      offset0: st.offset,
      active: false,
      samples: [[performance.now(), e.clientY]]
    };
    if (st.grab.setPointerCapture) {
      try { st.grab.setPointerCapture(e.pointerId); } catch (err) { /* if capture fails, fall back to ordinary listeners */ }
    }
  }

  function dragMove(st, e) {
    var d = st.drag;
    if (!d || e.pointerId !== d.id) return;
    d.samples.push([performance.now(), e.clientY]);
    if (d.samples.length > 32) d.samples.shift();
    var dy = e.clientY - d.y0;
    if (!d.active && Math.abs(dy) < PARAMS.dragThresholdPx) return;
    d.active = true;
    if (e.cancelable) e.preventDefault();
    // Direct-write drawing (zero transition while dragging; 1:1 following while keeping the grab offset offset0); out-of-bounds uses the rubber band
    st.offset = rubberize(d.offset0 + dy, closedOffset(st));
    paint(st);
  }

  function dragEnd(st, e) {
    var d = st.drag;
    if (!d || (e && e.pointerId !== d.id)) return;
    st.drag = null;
    /* loopnight84: pointercancel is the system taking the gesture
       (call, notification shade, edge swipe) — spring back to the
       pre-drag offset instead of committing a close/grow the user
       never released into. */
    if (e && e.type === 'pointercancel') {
      if (d.active) springTo(st, d.offset0 || 0, 0, null);
      return;
    }
    if (!d.active) {
      // Threshold not passed = a tap. On a growable sheet the grab
      // handle doubles as the sheet-to-screen toggle (sample 03-2):
      // tap grows to full screen, tap again shrinks back. Pointer-only
      // enhancement — the pane scrolls, so no content depends on it.
      if (e && e.type === 'pointerup' && st.mode === 'sheet' && st.open && growable(st)
        && performance.now() - d.t0 < PARAMS.tapMs) {
        setFull(st, !st.full);
      }
      return;
    }
    d.samples.push([performance.now(), e.clientY]);
    var v = velocityFromSamples(d.samples, performance.now()); // px/ms
    var height = st.pane ? st.pane.offsetHeight : 280;
    var closed = closedOffset(st);
    var target = decideTarget(st.offset, v, height, closed);
    if (st.full) {
      // Full state: a close-strength release only steps back to the
      // normal sheet height; the sheet stays open (second gesture closes).
      // Snap (no CSS height transition): the spring below owns the
      // motion; the two must never run in parallel (Fable wave-3 F1).
      if (releaseInFull(target, closed) === 'shrink') setFullSnap(st, false);
      springTo(st, 0, v * 1000, null);
      return;
    }
    if (target === 0 && growable(st) && growIntent(st.offset, v)) {
      // Released above the open position (pulled past the top edge or
      // flicked up): grow to full screen instead of springing back.
      setFullSnap(st, true);
      springTo(st, 0, v * 1000, null);
      return;
    }
    // Velocity hand-off: the release velocity (px/ms -> px/s) becomes the spring's initial velocity as-is
    if (target >= closed) {
      var closeToken = armClose(st, 'sheet');
      springTo(st, target, v * 1000, function () { flushClose(st, closeToken); });
    } else {
      springTo(st, target, v * 1000, null);
    }
  }

  /* —— Public API —— */

  // Open: page code first removes the overlay's hidden, then calls present to decide the shape and opening.
  function present(overlay) {
    if (!overlay || typeof document === 'undefined') return;
    var st = getState(overlay);
    if (!st.pane) return;
    cancelClose(st); // loopfix10: reopen invalidates the previous close's watchdog/spring callbacks
    overlay.classList.remove('bw-closing'); // a reopen during the plain-mode fade-out cancels the close
    setFull(st, false); // every (re)open starts at the normal sheet height
    st.open = true;
    // T-144 B3 (§4.3 float state machine): data-state is the open/
    // closed contract; focus lands on the pane itself on open (T-92
    // pattern — the pane takes tabindex=-1 on the fly, never a button,
    // so no focus-visible outline paints on touch-open).
    try {
      overlay.setAttribute('data-state', 'open');
      // Re-present while open must not record the pane itself as the
      // focus-restore target (focus would return into a hidden sheet).
      if (!overlay.contains(document.activeElement)) st.lastFocus = document.activeElement;
      if (st.pane && !st.pane.hasAttribute('tabindex')) st.pane.setAttribute('tabindex', '-1');
      if (st.pane) st.pane.focus({ preventScroll: true });
      if (window.BwUi && window.BwUi.inertBackground && !st.releaseInert)
        st.releaseInert = window.BwUi.inertBackground(overlay);
    } catch (e) {}
    if (!sheetMq().matches) {
      st.mode = 'plain';
      unlockScroll(st); // a prior sheet-mode open may still hold the lock
      if (st.pane) { st.pane.style.transform = ''; st.pane.style.willChange = ''; }
      st.overlay.style.backgroundColor = '';
      return;
    }
    st.mode = 'sheet';
    bindOnce(st);
    lockScroll(st);
    st.pane.style.willChange = 'transform';
    // Start from the closed position, draw in the same frame, then spring in — no flicker, no teleport (position is continuous)
    st.offset = closedOffset(st);
    paint(st);
    springTo(st, 0, 0, null);
  }

  // Close: the Sheet shape springs shut (hidden only once in place). The desktop (plain) shape fades out
  // briefly instead of vanishing instantly (T-83 interaction visibility); this branch never touches the
  // spring / velocity model above. Unintegrated cases keep the direct hiding.
  function dismiss(overlay) {
    if (!overlay || typeof document === 'undefined') { if (overlay) overlay.hidden = true; return; }
    var st = states.get(overlay);
    if (!st || !st.open) { overlay.hidden = true; try { overlay.setAttribute('data-state', 'closed'); } catch (e) {} return; }
    if (st.mode !== 'sheet' && st.releaseInert) { st.releaseInert(); st.releaseInert = null; }
    if (st.mode === 'sheet') {
      // loopfix2: dismiss is the X / scrim / Esc path — it closes
      // directly even from full. The two-stage shrink belongs to
      // the drag gesture only (releaseInFull in dragEnd); making
      // an explicit close tap shrink first read as "close is
      // broken". closedOffset reads the full height, so the
      // spring still travels the whole way out. */
      try { overlay.setAttribute('data-state', 'closed'); } catch (e) {}
      st.drag = null;
      var sheetToken = armClose(st, 'sheet');
      springTo(st, closedOffset(st), 0, function () { flushClose(st, sheetToken); });
      return;
    }
    // T-144 B3 (§4.3): the state flips to closed when the dismiss
    // starts; focus returns once the overlay is hidden.
    try { overlay.setAttribute('data-state', 'closed'); } catch (e) {}
    if (reducedMotion() || overlay.hidden || overlay.classList.contains('bw-closing')) {
      if (!overlay.classList.contains('bw-closing')) { overlay.hidden = true; st.open = false; restoreFocus(st); }
      return;
    }
    overlay.classList.add('bw-closing');
    var plainToken = armClose(st, 'plain');
    setTimeout(function () { flushClose(st, plainToken); }, 170);
  }

  // When the viewport crosses the breakpoint, an open overlay corrects its shape instantly (entering Sheet: stop at the fully open position; leaving Sheet: clear inline styles back to desktop CSS)
  if (typeof window !== 'undefined' && window.matchMedia) {
    var mqObj = window.matchMedia(PARAMS.mq);
    var onMqChange = function () {
      if (!states) return;
      // WeakMap is not enumerable: the cross-breakpoint correction acts only on the topmost presented overlay
      var topSt = topPresent();
      if (topSt) {
        var st = topSt;
        cancelSpring(st);
        st.drag = null;
        if (mqObj.matches) {
          st.mode = 'sheet';
          bindOnce(st);
          lockScroll(st);
          st.offset = 0;
          paint(st);
        } else {
          st.mode = 'plain';
          setFull(st, false); // sheet-to-screen exists only in the sheet shape
          unlockScroll(st);
          if (st.pane) { st.pane.style.transform = ''; st.pane.style.willChange = ''; }
          st.overlay.style.backgroundColor = '';
        }
      }
    };
    if (mqObj.addEventListener) mqObj.addEventListener('change', onMqChange);
    else if (mqObj.addListener) mqObj.addListener(onMqChange);
  }
  /* loopfix4: Tab trap for modal overlays (inert covers modern
     engines; this covers old WebView and focus starting outside). */
  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Tab' || ev.isComposing) return;
      var topSt = topPresent(); /* loopnight75: stacked sheets */
      if (!topSt) return;
      var ov = topSt.overlay;
      /* loopnight67: a confirm/palette/voice/browser stacked above
         the sheet owns Tab — this trap used to yank focus from the
         top dialog back into the sheet underneath it. */
      var above = document.querySelector('.bw-confirm-ov:not(.bw-closing),.cmdk-ov:not(.bw-closing),.vc-ov:not([hidden]),.fs-sheet-ov,.ag-browser-ov:not([hidden]),.bw-imgview,.bw-filereader-ov,.bw-html-sheet,.bw-sess-ov,.bw-share-ov,#bwExp42Ov,#bwImgFb150'); /* loop137s */
      if (above && !ov.contains(above)) return;
      var f = Array.prototype.filter.call(
        ov.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'),
        function (e) { return !e.disabled && e.getClientRects().length && getComputedStyle(e).visibility === 'visible' && (!e.closest || !e.closest('[inert],[aria-hidden="true"]')); } /* loop101 */);
      if (!f.length) { ev.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1], cur = document.activeElement;
      if (ev.shiftKey && (cur === first || !ov.contains(cur))) { ev.preventDefault(); last.focus({ preventScroll: true }); }
      else if (!ev.shiftKey && (cur === last || !ov.contains(cur))) { ev.preventDefault(); first.focus({ preventScroll: true }); }
    });
  }
  /* loopnight75: present() stacks (picker/dateTime over a modal
     sheet), but a single lastPresent pointer meant closing the top
     sheet left the still-open sheet underneath with no Tab trap
     and no breakpoint correction — lastPresent pointed at the
     closed top forever. Keep the present order; the topmost OPEN
     state owns trap/mq, closing the top hands both back down. */
  var presentStack = [];
  function topPresent() {
    for (var i = presentStack.length - 1; i >= 0; i--) {
      var st = presentStack[i];
      if (st && st.open && !st.overlay.hidden) return st;
      presentStack.splice(i, 1);
    }
    return null;
  }
  var presentTracked = function (overlay) {
    present(overlay);
    if (overlay && states) {
      var st = states.get(overlay);
      if (st) {
        var i = presentStack.indexOf(st);
        if (i >= 0) presentStack.splice(i, 1);
        presentStack.push(st);
      }
    }
  };

  /* simfix1: hardware/browser Back closes the topmost sheet/drawer
     first instead of leaving the page (exhaustive sim P1-1: back
     with +/model/settings/sidebar open jumped to the login page).
     One sentinel history entry is armed while any known overlay is
     open; popstate closes the topmost overlay through its own
     Escape path (fallback: its close control / scrim), then re-arms
     if another overlay is still open underneath. Closing by X /
     scrim / Escape consumes the sentinel with a suppressed
     history.back(), so the next real Back still leaves the page.
     Overlay discovery is a filtered MutationObserver (only
     mutations touching a known overlay shape rescan), so chat
     streaming never pays for this. */
  (function backStack() {
    if (typeof window === 'undefined' || typeof document === 'undefined'
      || !window.history || !window.history.pushState || typeof MutationObserver === 'undefined') return;
    /* loopnight65: the back stack only knew the sheet/drawer family —
       Back with the feed/ideas/goals/library surface, a feed detail,
       the command palette, voice sheet, share/session/group-create
       dialogs, file reader, HTML sheet, in-app browser, workbench /
       space drawers or the group pane open left the page (or the app)
       instead of closing the top surface, unlike every modal above.
       First-seen order still stacks sheet-over-surface and
       drawer-over-pane correctly. */
    /* loopcont17: slash/mention pops and bot/session menus were
       missing — Back left the page with them open, unlike the
       effort/meter pops already listed. */
    /* loop83: header theme/lang pops, mk-dd/hq-dd lists, four-surface
       menus, skill-form menu, connectors add-menu, camera picker and
       the welcome overlay were never registered — Back left the page
       with them open, unlike every panel above. */
    var SEL = '.modal-ov,.p0-ov,.v2-ov,.bw-confirm-ov,.p1-drawer,.xa-sheet,.sp-drawer,.ag-menu,'
      + '#agSide.open,[data-drawer].open,#agAttachPanel,#agMarketPanel,#agSchedPanel,#agSlash,#agMentionPop,'
      + '#agSkillsPanel,#agStorePanel,#agWalletPanel,#agTour,#agBotStrip,#agMeterPop,#agEffortPop,'
      + '.fs-surface,.fs-sheet-ov,.cmdk-ov,.vc-ov,.bw-share-ov,.bw-sess-ov,.bwg-create-ov,'
      + '.bw-filereader-ov,.bw-html-sheet,.ag-browser-ov,.p45-drawer,.p69-drawer,'
      + '#bwGroupPane,#bwGroupDrawer,[data-pop-panel],.mk-dd-list,[data-dd-list],'
      + '.fs-menu,.fs-catmenu,.skform-menu,.lk-addmenu,.cap-pick,#agWelcome,'
      + '.mw-pick-ov,.mw-manualcopy-ov,.bw-imgview,#bwExp42Ov,#bwImgFb150'; /* loop137s */
    var stack = [];
    var armed = false;      // our sentinel entry is the current history entry
    var suppress = false;   // the next popstate is our own sentinel consumption
    var closingViaBack = null;
    function isOpen(el) {
      if (!el || !el.isConnected || el.hidden) return false;
      if (el.classList && (el.classList.contains('is-leaving') || el.classList.contains('bw-closing')
        || el.classList.contains('is-closing') || el.classList.contains('bw-pop-out')
        || el.classList.contains('bye'))) return false; /* loopnight65 + loop83 pop/welcome exit */
      if (el.getAttribute && el.getAttribute('data-state') === 'closed'
        && (el.classList.contains('modal-ov') || el.id === 'agSide')) return false;
      /* The + panel animates shut for ~220ms before hidden lands;
         aria-expanded flips first. Without this, the fallback
         below clicked the + button and reopened it. */
      if (el.id === 'agAttachPanel') {
        var at = document.getElementById('agAttach');
        if (at && at.getAttribute('aria-expanded') !== 'true') return false;
      }
      var r = el.getClientRects && el.getClientRects();
      return !!(r && r.length);
    }
    function scan() {
      var found = [];
      try {
        Array.prototype.forEach.call(document.querySelectorAll(SEL), function (el) {
          if (isOpen(el)) found.push(el);
        });
      } catch (e) { return; }
      // Keep first-seen order (opening order = stacking order for
      // the surfaces here); drop closed, append newly opened.
      var next = stack.filter(function (el) { return found.indexOf(el) >= 0; });
      found.forEach(function (el) { if (next.indexOf(el) < 0) next.push(el); });
      var had = stack.length;
      stack = next;
      if (stack.length && !armed && !suppress) arm();
      else if (!stack.length && had && armed && !closingViaBack) consume();
    }
    function arm() {
      try {
        window.history.pushState({ bwBack: 1 }, '', window.location.href);
        armed = true;
      } catch (e) { /* file:// or sandboxed frame: back stays native */ }
    }
    function consume() {
      armed = false;
      suppress = true;
      try { window.history.back(); } catch (e) { suppress = false; }
      // If the browser never delivers popstate (entry already
      // gone), do not let a stale suppress eat a real Back later.
      setTimeout(function () { suppress = false; }, 600);
    }
    function closeTop(el) {
      closingViaBack = el;
      try {
        /* loopcont17: slash/mention Escape lives on the composer
           input handler, not document — dispatch there too or the
           sentinel re-arms and Back traps on an unclosable pop. */
        var escTarget = (el.id === 'agSlash' || el.id === 'agMentionPop')
          ? (document.getElementById('agInput') || el) : el;
        escTarget.dispatchEvent(new window.KeyboardEvent('keydown', {
          key: 'Escape', bubbles: true, cancelable: true,
        }));
      } catch (e) { /* fallback below still runs */ }
      setTimeout(function () {
        closingViaBack = null;
        scan();
        if (!isOpen(el)) { if (stack.length && !armed) arm(); return; }
        // Escape was swallowed (focus in an input, no handler):
        // use the surface's own close control, then its scrim.
        var btn = el.querySelector('.p0-x,.v2-x,[data-drawer-close],#agSideClose,'
          + '.p1-hd .p1-btn:last-child,[data-upgrade-close],.vc-x,.bw-filereader-iconbtn,'
          + '.bw-html-back,[data-bw-nav="close"],#bwGroupBack,.bwg-drawer-hd .icon-b,'
          + '.p45-hd .p45-btn:last-child,.p69-hd .p69-btn:last-child,.fs-sheet-hd .fs-iconbtn,'
          + '.fs-head .fs-back,.bw-imgview-close'); /* loopnight65 close controls + loop137s */
        if (btn) btn.click();
        else if (el.id === 'agSide') { var sc = document.getElementById('agScrim'); if (sc) sc.click(); }
        else if (el.id === 'agAttachPanel') { var at = document.getElementById('agAttach'); if (at) at.click(); }
        else if (el.classList.contains('lk-addmenu')) { var lk = document.getElementById('lkAddMenuBtn'); if (lk) lk.click(); } /* loop83 */
        else if (el.classList.contains('modal-ov') || el.classList.contains('v2-ov')
          || el.classList.contains('p0-ov') || el.classList.contains('bw-share-ov')
          || el.classList.contains('bw-sess-ov') || el.classList.contains('bwg-create-ov')
          || el.classList.contains('fs-sheet-ov')
          || el.classList.contains('bw-filereader-ov')) el.click(); /* loopnight65 scrim-close dialogs */
        setTimeout(function () {
          scan();
          // Still open (close spring in flight counts as closed
          // via data-state/is-leaving in isOpen): re-arm so the
          // next Back retries here instead of leaving the page.
          if (stack.length && !armed) arm();
        }, 120);
      }, 340);
    }
    /* loopnight70: consume() arms suppress with a 600ms self-clear
       timer — frozen into bfcache, the timer froze too and the
       first real Back after restore was eaten as our own sentinel
       consumption. A restore starts clean and rescans. */
    window.addEventListener('pageshow', function (ev) {
      if (!ev.persisted) return;
      suppress = false;
      scan();
    });
    window.addEventListener('popstate', function () {
      if (suppress) {
        suppress = false;
        armed = false;
        scan();
        if (stack.length && !armed) arm();
        return;
      }
      if (!armed) return;
      armed = false;
      scan();
      var top = stack[stack.length - 1];
      if (top) closeTop(top);
    });
    function touchesOverlay(node) {
      if (!node || node.nodeType !== 1) return false;
      try {
        return node.matches(SEL) || !!node.querySelector(SEL)
          || (node.closest && !!node.closest(SEL));
      } catch (e) { return false; }
    }
    var scanQueued = false;
    function queueScan() {
      if (scanQueued) return;
      scanQueued = true;
      setTimeout(function () { scanQueued = false; scan(); }, 0);
    }
    var mo = new MutationObserver(function (muts) {
      for (var i = 0; i < muts.length; i++) {
        var m = muts[i];
        if (m.type === 'attributes') {
          if (touchesOverlay(m.target)) { queueScan(); return; }
        } else {
          var j;
          for (j = 0; j < m.addedNodes.length; j++) if (touchesOverlay(m.addedNodes[j])) { queueScan(); return; }
          for (j = 0; j < m.removedNodes.length; j++) if (touchesOverlay(m.removedNodes[j])) { queueScan(); return; }
        }
      }
    });
    function start() {
      if (!document.body) return;
      mo.observe(document.body, {
        subtree: true, childList: true, attributes: true,
        attributeFilter: ['hidden', 'class', 'data-state'],
      });
      // Reload / bfcache restore onto our sentinel with no overlay
      // open: clean the marker so state never lies about a sheet.
      try {
        if (window.history.state && window.history.state.bwBack) {
          scan();
          if (!stack.length) window.history.replaceState(null, '', window.location.href);
          else armed = true;
        }
      } catch (e) { /* state unreadable: leave history alone */ }
      scan();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
    else start();
  })();

  var api = {
    PARAMS: PARAMS,
    rubberize: rubberize,
    velocityFromSamples: velocityFromSamples,
    projectOffset: projectOffset,
    decideTarget: decideTarget,
    growIntent: growIntent,
    releaseInFull: releaseInFull,
    springStep: springStep,
    springSettled: springSettled,
    present: presentTracked,
    dismiss: dismiss
  };
  if (typeof globalThis !== 'undefined') globalThis.BwSheet = api;
})();
