/* T-149 batch 36: navigation follow effects for the collapsed side rails.
 *
 * Two effects, two interaction modes (user ruling 2026-11-27 22:43-22:45,
 * video lesson §四):
 *
 *   HOVER (desktop fine pointer only) — "Neon Wave" (video type 4, picked
 *   by the user): as the pointer slides over the collapsed icon rail, the
 *   items nearest the pointer bulge in a wave profile (Dock-style
 *   magnification running down a vertical rail) with a neon rim in the
 *   site blue. Weights come from the pure waveWeight() below so the
 *   profile is unit-tested, not eyeballed.
 *
 *   DRAG (mouse press-drag + touch scrub) — "Liquid Glass" lens (video
 *   type 1, picked by the main session under the user's delegation): a
 *   single glass pill that appears on press, snaps to the item under the
 *   pointer while dragging, and on release settles onto the target with
 *   a light Bounce overshoot (video type 3) before the item activates.
 *   Releasing outside the item range springs the lens back to the item
 *   the press started on and activates nothing.
 *
 * Touch never gets hover (there is none) and touch drags must first win
 * an intent contest against scrolling (see createIntent): a press that
 * moves early becomes a scroll (emulated on the list, which carries
 * touch-action:none while follow is live), a press that dwells elects
 * scrub. Horizontal-dominant presses pass to the drawer's own
 * drag-to-close gesture untouched.
 *
 * Reset discipline mirrors the -34 morph hard deadlines: every engaged
 * scrub arms an unconditional deadline that force-resets the surface,
 * and mode exits (pointerup/cancel/leave, breakpoint flips, blur,
 * pagehide) all land in the same resetFollow(), so no lens, wave weight
 * or inline transform can be left behind as a ghost.
 *
 * prefers-reduced-motion disables both effects (live-checked, like
 * app.js); CSS gives the rail rows a plain instant highlight instead.
 *
 * The pure core is exposed as globalThis.BwNavFollow (sheet.js pattern)
 * so node:vm tests can drive the math and the intent machine directly.
 */
(function () {
  'use strict';

  var PARAMS = {
    waveRadiusPx: 96,      // pointer distance at which the bulge dies out
    waveMaxScale: 1.22,    // magnification of the item under the pointer
    mouseSlopPx: 6,        // mouse: movement that turns a press into a drag
    touchSlopPx: 10,       // touch: movement tolerated during the dwell
    touchDwellMs: 180,     // touch: still-press time that elects scrub
    pickSlackPx: 14,       // release this far past the end items still counts as on the rail
    scrubDeadlineMs: 15000 // hard reset deadline for an engaged scrub
  };

  /* Wave profile: 1 at the pointer, cosine-squared falloff to 0 at the
     radius — smooth at both ends, no kink where the bulge starts. */
  function waveWeight(distPx, radiusPx) {
    var d = Math.abs(distPx);
    if (!isFinite(d) || !(radiusPx > 0) || !isFinite(radiusPx) || d >= radiusPx) return 0;
    var c = Math.cos((d / radiusPx) * Math.PI * 0.5);
    return c * c;
  }
  function waveScale(distPx, radiusPx, maxScale) {
    var m = isFinite(maxScale) && maxScale >= 1 ? maxScale : 1;
    return 1 + (m - 1) * waveWeight(distPx, radiusPx);
  }

  /* Which item a content-space Y belongs to: inside a box wins; in a gap
     or just past the ends, the nearest box within pickSlackPx; anything
     further out is -1 (the release-there-rebounds signal). Boxes are
     { top, height } in the list's content coordinates. */
  function pickIndex(boxes, y, slackPx) {
    if (!boxes || !boxes.length || typeof y !== 'number' || !isFinite(y)) return -1;
    var slack = typeof slackPx === 'number' && isFinite(slackPx) && slackPx >= 0 ? slackPx : PARAMS.pickSlackPx;
    var best = -1, bestDist = Infinity;
    for (var i = 0; i < boxes.length; i++) {
      var b = boxes[i];
      if (!b || !isFinite(b.top) || !isFinite(b.height) || b.height < 0) continue;
      if (y >= b.top && y <= b.top + b.height) return i;
      var dist = y < b.top ? b.top - y : y - (b.top + b.height);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    return bestDist <= slack ? best : -1;
  }

  /* Press-intent machine. States: idle → pending → scrub | scroll | pass.
     - scrub: the follow drag owns the pointer (lens live).
     - scroll: the press was a scroll from the start (touch, moved before
       the dwell) — the caller emulates the list scroll and never shows
       the lens.
     - pass: horizontal-dominant — other gestures (drag-to-close) own it;
       the caller stands down completely.
     Mouse presses skip the dwell: past the slop, direction decides. */
  function createIntent(opts) {
    var touch = !!(opts && opts.touch);
    var pos = function (v, dflt) { return typeof v === 'number' && isFinite(v) && v >= 0 ? v : dflt; };
    var dwellMs = pos(opts && opts.dwellMs, PARAMS.touchDwellMs);
    var touchSlop = pos(opts && opts.touchSlopPx, PARAMS.touchSlopPx);
    var mouseSlop = pos(opts && opts.mouseSlopPx, PARAMS.mouseSlopPx);
    var state = 'idle', x0 = 0, y0 = 0, t0 = 0;
    function decide(dx, dy) {
      var adx = Math.abs(dx), ady = Math.abs(dy);
      if (!touch) return ady >= adx ? 'scrub' : 'pass';
      return adx > ady ? 'pass' : 'scroll';
    }
    return {
      state: function () { return state; },
      down: function (x, y, t) { state = 'pending'; x0 = x; y0 = y; t0 = t; return state; },
      move: function (x, y, t) {
        if (state !== 'pending') return state;
        var dx = x - x0, dy = y - y0;
        var maxMove = Math.max(Math.abs(dx), Math.abs(dy));
        if (touch) {
          if (maxMove > touchSlop) state = decide(dx, dy);
          else if (t - t0 >= dwellMs) state = 'scrub';
        } else if (maxMove > mouseSlop) {
          state = decide(dx, dy);
        }
        return state;
      },
      tick: function (t) {
        if (state === 'pending' && touch && t - t0 >= dwellMs) state = 'scrub';
        return state;
      },
      finish: function () { var s = state; state = 'idle'; return s; },
      reset: function () { state = 'idle'; }
    };
  }

  var core = {
    PARAMS: PARAMS,
    waveWeight: waveWeight,
    waveScale: waveScale,
    pickIndex: pickIndex,
    createIntent: createIntent
  };
  if (typeof globalThis !== 'undefined') globalThis.BwNavFollow = core;
  if (typeof window === 'undefined' || typeof document === 'undefined') return;

  /* ---------------- browser wiring ---------------- */

  var reduceMq = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  var fineMq = window.matchMedia ? window.matchMedia('(pointer: fine) and (hover: hover)') : { matches: false };
  var railWideMq = window.matchMedia ? window.matchMedia('(min-width: 901px), (min-width: 700px) and (max-width: 900px) and (orientation: landscape) and (max-height: 540px), (min-width: 720px) and (max-width: 900px) and (orientation: portrait)') : { matches: false };
  var agWideMq = window.matchMedia ? window.matchMedia('(min-width: 901px), (min-width: 720px) and (max-width: 900px) and (orientation: portrait)') : { matches: false };

  function reduced() { return !!(reduceMq && reduceMq.matches); }
  var allResets = [];

  function attachSurface(surface) {
    var list = surface.list;
    if (!list) return;
    // Idempotent: a surface already carrying the host class was wired
    // by an earlier pass (a duplicated include must never double the
    // handlers — that double-fires the settle click).
    if (list.classList.contains('bw-follow-host')) return;
    var items = Array.prototype.slice.call(list.querySelectorAll(surface.itemSelector));
    if (!items.length) return;
    list.classList.add('bw-follow-host');

    var lens = document.createElement('span');
    lens.className = 'bw-lens';
    lens.setAttribute('aria-hidden', 'true');
    list.insertBefore(lens, list.firstChild);

    var rafId = 0, waveY = null;
    var settleGen = 0; // generation guard for the post-settle reset timer
    var drag = null; // { intent, pointerId, origin, current, boxes, startScrollTop, lastY, deadline, dwellTimer, engaged }

    function boxes() {
      return items.map(function (el) { return { top: el.offsetTop, height: el.offsetHeight }; });
    }
    function contentY(ev) {
      var r = list.getBoundingClientRect();
      return ev.clientY - r.top + (list.scrollTop || 0);
    }

    /* The one reset every exit path lands in (-34 hard-deadline
       discipline): lens hidden and unpinned, wave weights zeroed,
       inline transforms gone, timers dead, machine idle. */
    function resetFollow() {
      settleGen++; // any pending settle activation/reset is stale now
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
      waveY = null;
      items.forEach(function (el) {
        el.style.removeProperty('--bw-wave');
        el.style.transform = '';
      });
      lens.classList.remove('on', 'settle');
      lens.style.opacity = '';
      if (drag) {
        if (drag.deadline) clearTimeout(drag.deadline);
        if (drag.dwellTimer) clearTimeout(drag.dwellTimer);
        if (drag.intent) drag.intent.reset();
        drag = null;
      }
    }
    surface.reset = resetFollow;
    allResets.push(resetFollow);

    /* ---- hover wave (fine pointer, rail form only) ---- */
    function applyWave() {
      rafId = 0;
      if (waveY === null) return;
      var bs = boxes();
      for (var i = 0; i < items.length; i++) {
        var center = bs[i].top + bs[i].height / 2;
        var d = waveY - center;
        var w = waveWeight(d, PARAMS.waveRadiusPx);
        items[i].style.setProperty('--bw-wave', w.toFixed(3));
        items[i].style.transform = w > 0.001 ? 'scale(' + waveScale(d, PARAMS.waveRadiusPx, PARAMS.waveMaxScale).toFixed(3) + ')' : '';
      }
    }
    list.addEventListener('pointermove', function (ev) {
      if (ev.pointerType !== 'mouse' || ev.buttons !== 0) return;
      if (reduced() || !fineMq.matches || !surface.waveActive()) return;
      waveY = contentY(ev);
      if (!rafId) rafId = requestAnimationFrame(applyWave);
    });
    list.addEventListener('pointerleave', function (ev) {
      if (ev.pointerType === 'mouse') resetFollow();
    });

    /* ---- press-drag lens (mouse + touch scrub) ---- */
    function placeLens(idx, settle) {
      var bs = boxes();
      var b = bs[idx];
      if (!b) return;
      var el = items[idx];
      lens.style.left = el.offsetLeft + 'px';
      lens.style.width = el.offsetWidth + 'px';
      lens.style.height = b.height + 'px';
      lens.classList.toggle('settle', !!settle);
      lens.style.transform = 'translateY(' + b.top + 'px)';
      lens.classList.add('on');
    }
    function engage() {
      drag.engaged = true;
      /* loop57-exp: capture only now — capturing on pointerdown
         retargeted the plain-tap click to the list, killing row
         buttons (My Space quick tap dead, exp57f/g). */
      try { list.setPointerCapture(drag.pointerId); } catch (e) {}
      placeLens(drag.current, false);
      // Hard deadline: an engaged scrub that never resolves still
      // force-resets, exactly like the morph flights (-34).
      drag.deadline = setTimeout(function () { resetFollow(); }, PARAMS.scrubDeadlineMs);
    }
    function suppressNextClick() {
      // loopnight34: only eat the synthetic click that immediately
      // follows this pointerup. If the browser never fires it (touch
      // scrub), a lingering killer used to swallow the user's next
      // legitimate tap within the window.
      var armedAt = Date.now();
      var killer = function (ev) {
        list.removeEventListener('click', killer, true);
        if (Date.now() - armedAt > 80) return;
        ev.stopPropagation();
        ev.preventDefault();
      };
      list.addEventListener('click', killer, true);
      setTimeout(function () { list.removeEventListener('click', killer, true); }, 400);
    }

    list.addEventListener('pointerdown', function (ev) {
      if (reduced() || !surface.dragActive()) return;
      if (ev.pointerType === 'mouse' && ev.button !== 0) return;
      var item = ev.target && ev.target.closest ? ev.target.closest(surface.itemSelector) : null;
      var startIdx = item ? items.indexOf(item) : -1;
      // A press that starts on a gap or a group head still runs the
      // machine: with touch-action:none on the list, its scroll intent
      // must be emulated here or the gap would be a dead zone. It just
      // has no origin item yet — the first picked item becomes it.
      resetFollow();
      settleGen++; // a new press invalidates any pending post-settle reset
      var touch = ev.pointerType !== 'mouse';
      drag = {
        intent: createIntent({ touch: touch }),
        pointerId: ev.pointerId,
        origin: startIdx,
        current: startIdx,
        startScrollTop: list.scrollTop || 0,
        startClientY: ev.clientY,
        engaged: false,
        deadline: 0,
        dwellTimer: 0
      };
      drag.intent.down(ev.clientX, ev.clientY, ev.timeStamp || Date.now());
      /* loop57-exp: no pointer capture yet (see engage) */
      if (touch) {
        drag.dwellTimer = setTimeout(function () {
          if (drag && drag.intent.tick(Date.now()) === 'scrub' && drag.origin >= 0) engage();
        }, PARAMS.touchDwellMs + 20);
      }
    });

    list.addEventListener('pointermove', function (ev) {
      if (!drag || ev.pointerId !== drag.pointerId) return;
      var st = drag.intent.move(ev.clientX, ev.clientY, ev.timeStamp || Date.now());
      if (st === 'pass') { resetFollow(); return; }
      if (st === 'scroll') {
        // The list carries touch-action:none while follow is live, so a
        // scroll-electing press is emulated here, 1:1 with the finger:
        // total finger travel from the press point drives scrollTop.
        if (surface.scrolls) list.scrollTop = drag.startScrollTop - (ev.clientY - drag.startClientY);
        return;
      }
      if (st === 'scrub') {
        if (!drag.engaged) {
          if (drag.origin < 0) {
            // Gap-born press that elected scrub: adopt the item under
            // the pointer as origin; if there is none, it was a scroll
            // after all — emulate and stay unengaged.
            var oi = pickIndex(boxes(), contentY(ev), PARAMS.pickSlackPx);
            if (oi < 0) {
              if (surface.scrolls) list.scrollTop = drag.startScrollTop - (ev.clientY - drag.startClientY);
              return;
            }
            drag.origin = oi;
            drag.current = oi;
          }
          engage();
        }
        if (ev.cancelable) ev.preventDefault();
        var idx = pickIndex(boxes(), contentY(ev), PARAMS.pickSlackPx);
        if (idx >= 0 && idx !== drag.current) {
          drag.current = idx;
          placeLens(idx, false);
        }
      }
    });

    function endDrag(ev, cancelled) {
      if (!drag || (ev && ev.pointerId !== drag.pointerId)) return;
      var was = drag;
      var finalState = was.intent.finish();
      if (drag.dwellTimer) clearTimeout(drag.dwellTimer);
      if (drag.deadline) clearTimeout(drag.deadline);
      if (finalState === 'scrub' && was.engaged && !cancelled) {
        var idx = pickIndex(boxes(), contentY(ev), PARAMS.pickSlackPx);
        suppressNextClick();
        // The settle reset is generation-guarded: a fresh press inside
        // the settle window must not be killed by the old timer.
        var g = settleGen;
        var settleReset = function () { if (settleGen === g) resetFollow(); };
        if (idx >= 0) {
          var target = items[idx];
          placeLens(idx, true); // Bounce settle onto the target
          drag = null;
          // loopnight34: the delayed activation must not fire after the
          // surface was reset/closed (Escape, blur, new press) or the
          // row left the DOM / became disabled during the settle.
          setTimeout(function () {
            if (settleGen === g && target.isConnected && !target.disabled) target.click();
          }, 140);
          setTimeout(settleReset, 480);
          return;
        }
        // Released off the rail: spring back to the origin, fire nothing.
        placeLens(was.origin, true);
        drag = null;
        setTimeout(settleReset, 480);
        return;
      }
      // pending (a plain tap — the natural click proceeds), scroll and
      // pass all end with a plain reset.
      resetFollow();
    }
    list.addEventListener('pointerup', function (ev) { endDrag(ev, false); });
    list.addEventListener('pointercancel', function (ev) { endDrag(ev, true); });

    if (surface.onModeChange) surface.onModeChange(resetFollow);
    window.addEventListener('blur', resetFollow);
    window.addEventListener('pagehide', resetFollow);
  }

  // A mid-session switch to reduced motion clears any painted wave or
  // lens at once, not on the next pointer event (.matches itself is
  // live, so the per-event gates already honour the new value).
  if (reduceMq && reduceMq.addEventListener) {
    reduceMq.addEventListener('change', function () { allResets.forEach(function (fn) { fn(); }); });
  }

  function drawerRailForm() {
    return railWideMq.matches && document.body.classList.contains('bw-rail') && document.body.classList.contains('bw-rail-closed');
  }
  function drawerOverlayOpen() {
    var d = document.querySelector('[data-drawer]');
    return !railWideMq.matches && !!(d && d.classList.contains('open'));
  }
  function agRailForm() {
    return agWideMq.matches && document.body.classList.contains('ag-side-closed');
  }
  function agOverlayOpen() {
    var s = document.getElementById('agSide');
    return !agWideMq.matches && !!(s && s.classList.contains('open'));
  }

  function init() {
    var drawerList = document.querySelector('.bw-drawer .bw-dscroll');
    if (drawerList) {
      attachSurface({
        list: drawerList,
        itemSelector: '.bw-drow',
        scrolls: true,
        waveActive: drawerRailForm,
        dragActive: function () { return drawerRailForm() || drawerOverlayOpen(); },
        onModeChange: function (reset) { if (railWideMq.addEventListener) railWideMq.addEventListener('change', reset); }
      });
    }
    var agList = document.querySelector('#agSide .ag-goto');
    if (agList) {
      attachSurface({
        list: agList,
        itemSelector: '.ag-goto-row',
        scrolls: false,
        waveActive: agRailForm,
        dragActive: function () { return agRailForm() || agOverlayOpen(); },
        onModeChange: function (reset) { if (agWideMq.addEventListener) agWideMq.addEventListener('change', reset); }
      });
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
