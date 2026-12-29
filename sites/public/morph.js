/* morph.js — BwMorph: card morph + back parallax (UI wave 2, G-8 discipline).
   Technique: FLIP-style clone hand-off across MPA navigations. The card's
   clone grows into the detail header banner on the list page, real
   navigation follows, the detail header lands from the stored card
   geometry, and on the way back a slab clone restores into the card
   while the under-layer parallaxes at 1/5 speed with an edge shadow.
   Cross-document View Transitions were rejected for the shared element:
   older iOS Safari lacks them and true parallax needs both layers live.
   Page layers only ever animate transform/opacity. Rounds 1–2 allowed
   the single fixed clone WAAPI rect keyframes (it is out of flow, so
   it never reflowed the page); round 3 withdrew that exception too —
   the clones are FLIP transform-only now (see below).
   Fallback (G-8): no-JS / reduced-motion / no-WAAPI → the click is
   never intercepted and the standing 200ms view-transition fade
   carries the navigation, exactly as before this file existed.
   Theme lock: transitions add .bw-motion-lock to <html>; app.js
   ignores theme taps while it is present (no mid-flight re-skin).
   Round 2 (2026-11-21, real-device report): the geometry chain is now
   CONTINUOUS. Wave 2 landed the detail head from the CARD's rect while
   the clone had flown to the banner estimate — across the navigation
   cut the tracked element teleported from the banner back down to the
   card's old spot and slid up a second time, which read as a misaligned
   mid-flight hover plus a jumping landing. Now the forward pass stores
   the clone's END rect (the banner estimate) in the go key, and the
   arrival settles the head FROM that exact rect to its natural one:
   the estimate error becomes a short settle slide instead of a
   teleport. The return pass captures the detail head's REAL rect when
   leaving the detail page (click / pagehide) and flies the slab from
   that measured geometry, falling back to the banner estimate only
   when the head was off-screen. Durations were cut across the family
   (620/480/700 → 420/300/460: sample 03's 720ms is ONE continuous
   in-page morph; the two MPA legs now sum to the same 720ms), and the
   flying clones carry no box-shadow while rects are animating (a
   full-size shadow repaints every frame on mobile GPUs).
   Round 3 (2026-11-23, real-device report: page switches "stall, then
   enter" and the flight judders): two structural changes. (1) The
   forward pass no longer holds the navigation hostage — round 2 ran
   location.href only from the flight's onfinish, so every card tap
   paid the full 420ms flight before the browser even started loading,
   which is exactly the reported stall. The go key is now stored and
   the navigation starts immediately, in parallel with the flight; a
   fast commit cuts the flight short (responsiveness), a slow one lets
   it play out over the wait, and the arrival settle still lands the
   head from the stored end rect either way. (2) Both clones (forward
   flyer, return slab) are FLIP: laid out ONCE at their destination
   rect and transformed back to their start geometry, so the flight
   animates transform only. The round-2 rect keyframes (left/top/
   width/height/borderRadius) re-laid-out and re-rasterized the
   clone's text on every frame — the visible judder on a phone GPU.
   The clone's inner title no longer gets its own scale track: the
   clone's transform carries it, and the arrival title scale still
   provides the growth read on the detail side. Durations cut again
   (420/300/460 → 260/240/380): with navigation parallel, the flight
   is a feedback accent, not a gate. */
(function () {
  'use strict';

  var GO_KEY = 'bwMorphGo';
  var BACK_KEY = 'bwMorphBack';
  var TTL = 15000;
  var BANNER_TOP = 84;
  var BANNER_H = 208;
  /* Duration set: round 2 (2026-11-21) ran 420/300/460 — the forward
     flight and the arrival settle as ONE perceived morph split by the
     navigation, summing to sample 03's 720ms. Round 3 (2026-11-23)
     cuts them to 260/240/380: navigation no longer waits for the
     flight, so the legs are accents over the load, not a toll before
     it, and each stays short enough to track. */
  var FLY_MS = 260;
  var ARRIVE_MS = 240;
  var BACK_MS = 380;
  /* Motion language v2 (2026-11-23): the WAAPI mirror of the app.css
     curve family (DESIGN.md §7). WAAPI cannot read CSS variables, so
     the values live here as named constants; tests pin them equal to
     the --ease-* tokens so the two sides cannot drift apart. */
  var EASE = {
    settle: 'cubic-bezier(.22,1,.36,1)',  // == --ease-settle (landings)
    slide: 'cubic-bezier(.33,1,.68,1)',   // == --ease-slide (follow)
    inOut: 'cubic-bezier(.65,0,.35,1)',   // symmetric (return leg)
    exit: 'cubic-bezier(.42,0,1,1)',      // == --ease-exit
  };
  var lockTimer = null;

  function clamp(n, a, b) { return n < a ? a : (n > b ? b : n); }

  function reduced() {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  }

  function lockTheme(ms) {
    try {
      var de = document.documentElement;
      de.classList.add('bw-motion-lock');
      if (lockTimer) clearTimeout(lockTimer);
      lockTimer = setTimeout(function () {
        try { de.classList.remove('bw-motion-lock'); } catch (e) {}
        lockTimer = null;
      }, ms || 900);
    } catch (e) {}
  }

  function themeLocked() {
    try { return document.documentElement.classList.contains('bw-motion-lock'); } catch (e) { return false; }
  }

  function coarsePointer() {
    try { return window.matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
  }

  /* T-145/T-146 (2026-11-25): coarse pointers disable the morph
     flights entirely — same tier as reduced motion. On phone
     WebViews the WAAPI clocks and timers are exactly what stalls
     while a page is hidden or backgrounded, so a fill:'both' clone
     or container drift can freeze mid-flight and leave the page
     shifted sideways with a card hanging in the air (user
     recording). CSS carries the matching backstop
     (@media (pointer:coarse) .bw-morph-fly{display:none}). Fine
     pointers (desktop) keep the full card morph. */
  function canAnimate() {
    return !reduced() && !coarsePointer() && typeof Element !== 'undefined' && Element.prototype && typeof Element.prototype.animate === 'function';
  }

  function ssGet(k) {
    try { var v = sessionStorage.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function ssSet(k, v) {
    try { sessionStorage.setItem(k, JSON.stringify(v)); } catch (e) {}
  }
  function ssDel(k) {
    try { sessionStorage.removeItem(k); } catch (e) {}
  }

  var yieldedCard = null;

  /* Pending arrival landing (round 2, dual review): if the detail
     page is frozen into bfcache before this frame fires, the rAF
     must not survive to play a stale settle on restore — bindBackOut's
     pagehide cancels it. */
  var arrivalRaf = 0;

  function restoreYield() {
    if (yieldedCard) {
      try { yieldedCard.style.visibility = ''; } catch (e) {}
      yieldedCard = null;
    }
  }

  /* End-of-transition state reset (UX fix 2026-11-21, real-device
     report): a finished WAAPI animation with fill:'both' stays in the
     effect stack — after a bfcache restore, the return parallax
     (fill:'none') ends and the stale forward drift re-asserts, leaving
     the page shifted sideways with its left edge cut. The flying clone
     also used to leave the source card fully painted beneath it, so
     the same card printed twice mid-flight. Every morph entry point
     therefore starts from a zeroed state: stray clones removed, the
     yielded source card restored, container animations cancelled,
     inline transform and any stray horizontal scroll cleared.
     Scoping note (dual review, 2026-11-21): cancelling ALL animations
     on the .narrow/.wrap containers is safe because those containers
     carry no CSS animation of their own and, on every surface where
     morph runs, the only WAAPI animations ever attached to them are
     morph's own (grep-verified: other .animate() calls target chat
     internals, dots and clones, never these containers). If a future
     feature animates a page container directly, tag morph's
     animations and filter here instead. */
  function resetMorphState() {
    restoreYield();
    try {
      var flies = document.querySelectorAll('.bw-morph-fly');
      for (var i = 0; i < flies.length; i++) {
        if (flies[i].parentNode) flies[i].parentNode.removeChild(flies[i]);
      }
    } catch (e) {}
    try {
      var wraps = document.querySelectorAll('.narrow,.wrap');
      for (var j = 0; j < wraps.length; j++) {
        var el = wraps[j];
        try {
          var anims = el.getAnimations ? el.getAnimations() : [];
          for (var k = 0; k < anims.length; k++) { try { anims[k].cancel(); } catch (e2) {} }
        } catch (e) {}
        if (el.style && el.style.transform) el.style.transform = '';
      }
    } catch (e) {}
    try { if (window.scrollX) window.scrollTo(0, window.scrollY || 0); } catch (e) {}
  }

  /* T-148 batch 34: hard deadlines, independent of every callback.
     The reset paths above all hang off WAAPI callbacks, timers the
     WebView may stall, or page lifecycle events; a stalled chain left
     a clone parked as a double print / ghost (T-148 forensics §二.2).
     Each flight therefore also arms a plain deadline at duration +
     margin: when it fires, cleanup runs UNCONDITIONALLY — no
     visibility gate, no questions. cleanup()/resetMorphState() are
     idempotent, so a deadline that lands after a healthy finish is a
     no-op. */
  function hardDeadline(ms, fn) {
    try { return setTimeout(function () { try { fn(); } catch (e) {} }, ms); } catch (e) { return 0; }
  }
  function watchFinished(anim, fn) {
    try {
      if (anim && anim.finished && typeof anim.finished.catch === 'function') {
        anim.finished.catch(function () { try { fn(); } catch (e) {} });
      }
    } catch (e) {}
  }

  function mainContainer(card) {
    try { return card.closest('.narrow,.wrap') || document.body; } catch (e) { return document.body; }
  }

  function bannerRect(card) {
    var el = mainContainer(card);
    var r = el.getBoundingClientRect();
    return { left: r.left, top: BANNER_TOP, width: r.width, height: BANNER_H };
  }

  function findLink(card) {
    try {
      var l = card.querySelector('a[data-morph-link]');
      if (l) return l;
      l = card.querySelector('a[href]');
      if (l) return l;
      /* the fan card IS the link (a.fcard): querySelector never matches self */
      if (card.tagName === 'A' && card.getAttribute('href')) return card;
      return null;
    } catch (e) { return null; }
  }

  function driftFor(width) { return clamp(width / 5, 24, 80); }

  function isModifier(ev) {
    return ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0;
  }

  /* ---------- forward: list page ---------- */
  function startForward(card, link) {
    resetMorphState();
    var rect = card.getBoundingClientRect();
    if (!rect.width || !rect.height) return false;

    var b = bannerRect(card);
    if (!b.width) return false;

    var clone = card.cloneNode(true);
    clone.classList.add('bw-morph-fly');
    clone.removeAttribute('id');
    clone.setAttribute('aria-hidden', 'true');
    // loopnight34: the flying clone must not duplicate ids or offer
    // tabbable controls inside an aria-hidden subtree.
    try {
      clone.setAttribute('inert', '');
      var dup = clone.querySelectorAll('[id]');
      for (var di = 0; di < dup.length; di++) dup[di].removeAttribute('id');
    } catch (e) {}
    /* Round 3 FLIP: the clone is laid out ONCE at its destination
       rect (the banner estimate) and transformed back to the card's
       geometry; the flight animates that transform to none. Round 2
       keyframed left/top/width/height instead, which re-laid-out and
       re-rasterized the clone's text on every frame. The corner
       radius is set to the destination's 18px outright rather than
       keyframed — a paint-property track on the one moving element
       is not worth a radius blend nobody can see at 260ms. */
    clone.style.left = b.left + 'px';
    clone.style.top = b.top + 'px';
    clone.style.width = b.width + 'px';
    clone.style.height = b.height + 'px';
    clone.style.borderRadius = '18px';
    clone.style.transformOrigin = '0 0';
    var flyTransform = 'translate(' + (rect.left - b.left) + 'px,' + (rect.top - b.top) + 'px) scale(' + (rect.width / b.width) + ',' + (rect.height / b.height) + ')';
    clone.style.transform = flyTransform;
    /* No shadow while the flight runs: the .bw-morph-fly class shadow
       is a large soft blur that the compositor repaints on every
       frame of a full-card move — the single most expensive paint in
       the flight on a phone GPU. The clone dies with the page at
       navigation, so it never needs restoring here. */
    clone.style.boxShadow = 'none';

    document.body.appendChild(clone);

    /* The source card yields while its clone flies: without this the
       list paints the same card twice (original + clone) for the whole
       flight, which reads as smeared double-print on a real device. The
       layout box stays (visibility, not display), so nothing reflows. */
    yieldedCard = card;
    try { card.style.visibility = 'hidden'; } catch (e) {}

    var drift = driftFor(b.width);
    var el = mainContainer(card);
    var href = link.getAttribute('href');
    var key = card.getAttribute('data-morph') || '';

    /* Round 3: the navigation starts NOW, in parallel with the flight
       below — round 2 held location.href until the flight's onfinish,
       so every card tap paid the full flight before the browser even
       began loading, which read on a real device as a dead tap that
       "stalls, then enters". The go key is stored first
       (sessionStorage writes are synchronous), so the arrival side
       can still settle the head from the clone's END rect — exactly
       where the clone was headed — whenever the new page commits:
       a fast commit cuts the flight short (responsiveness), a slow
       one lets it play out over the wait. */
    lockTheme(550);
    ssSet(GO_KEY, {
      key: key,
      href: href,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      /* the clone's END rect: the arrival side settles the detail
         head from exactly where the clone stopped, so the tracked
         element never teleports across the navigation cut (round 2) */
      end: { left: b.left, top: b.top, width: b.width, height: b.height },
      ts: Date.now()
    });
    try { location.href = href; } catch (e) {}
    /* If the navigation never takes (blocked, offline, a
       beforeunload veto), the page must not be left in the morph
       state — restore everything while the page is still alive.
       T-132 (2026-11-24): 4000 -> 1200ms. The flight itself is 260ms
       and its onfinish already resets; this timer is only the net for
       a vetoed/crawling navigation, and a phone recording caught the
       drifted under-layer still displaced seconds after a tap whose
       navigation never carried — 4s of displaced page is the bug
       being fixed, not a safety margin. */
    setTimeout(function () {
      try {
        if (document.visibilityState === 'visible') resetMorphState();
      } catch (e) {}
    }, 1200);

    try {
      /* fill both: the under-layer must HOLD its 1/5 drift until the
         page unloads — without it the layer snaps back ~80ms before
         navigation while the clone is still mid-flight (cross-review). */
      el.animate(
        [{ transform: 'translateX(0)' }, { transform: 'translateX(' + (-drift) + 'px)' }],
        { duration: FLY_MS, easing: EASE.slide, fill: 'both' }
      );
    } catch (e) {}

    try {
      var a = clone.animate(
        [{ transform: flyTransform }, { transform: 'none' }],
        { duration: FLY_MS, easing: EASE.settle, fill: 'both' }
      );

      /* The flight is a feedback accent now, not a gate: if it ends
         and this page is somehow still the live one (the navigation
         is crawling), hand the page its rest state back instead of
         leaving a finished clone parked over the list. If the page
         was frozen into bfcache mid-flight this fires on restore,
         where the reset is equally correct. */
      try {
        a.onfinish = function () {
          try { if (document.visibilityState === 'visible') resetMorphState(); } catch (e) {}
        };
      } catch (e) {}
      // Batch 34 hard path: a rejected finished promise, or a flight
      // whose callbacks never fire at all, still ends in a reset.
      watchFinished(a, function () { resetMorphState(); });
      hardDeadline(FLY_MS + 350, function () { resetMorphState(); });
    } catch (e) {
      /* animation failed: zero the morph state (clone out, source card
         restored); the navigation above is already under way */
      resetMorphState();
      return true;
    }

    return true;
  }

  function bindCard(card) {
    var link = findLink(card);
    if (!link) return;

    card.addEventListener('click', function (ev) {
      if (isModifier(ev)) return;
      // loopnight34: only plain same-page navigations morph. A
      // target=_blank / download / mailto / javascript: link must keep
      // its native behaviour instead of being preventDefault-ed into
      // location.href.
      try {
        var href = link.getAttribute('href') || '';
        if (link.target && link.target !== '_self') return;
        if (link.hasAttribute && link.hasAttribute('download')) return;
        var u = new URL(href, location.href);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
        if (u.origin !== location.origin) return;
      } catch (e) { return; }
      try {
        var t = ev.target;
        if (t && t.closest && t.closest('button, [data-buy], input, select, textarea')) {
          if (t !== link && !link.contains(t)) return;
        }
      } catch (e) {}

      if (!canAnimate()) return;

      var handled = false;
      try { handled = startForward(card, link); } catch (e) { handled = false; }
      if (handled) {
        ev.preventDefault();
        try { ev.stopPropagation(); } catch (e) {}
      }
    }, true);
  }

  function validRect(r) {
    if (!r) return null;
    var n = [r.left, r.top, r.width, r.height];
    for (var i = 0; i < n.length; i++) {
      // loopnight34: bound the geometry — a poisoned session rect
      // (1e308) produced Infinity transforms.
      if (typeof n[i] !== 'number' || !isFinite(n[i]) || Math.abs(n[i]) > 100000) return null;
    }
    if (!(r.width > 0) || !(r.height > 0)) return null;
    return r;
  }
  function freshTs(ts) {
    return typeof ts === 'number' && isFinite(ts) && ts <= Date.now() + 5000 && Date.now() - ts <= TTL;
  }

  /* ---------- arrival: detail page ---------- */
  function runArrival() {
    var head = document.querySelector('[data-morph-head]');
    if (!head) return;

    var go = ssGet(GO_KEY);
    if (!go) return;

    var key = head.getAttribute('data-morph-head');
    if (!go.key || go.key !== key) return;
    if (!go.href || go.href !== location.pathname) return;
    if (!freshTs(go.ts)) { ssDel(GO_KEY); return; }

    ssDel(GO_KEY);
    lockTheme(350);
    if (!canAnimate()) return;

    /* Round 2: the head starts where the forward clone STOPPED (the
       go key's end rect), not where the card used to sit — the wave-2
       chain restarted the head at the card rect, so across the cut
       the tracked element jumped from the banner back down to the
       card's old spot and slid up a second time. Go keys written
       before round 2 carry no end rect; fall back to the card rect
       (the old behaviour) for those. */
    var from = validRect(go.end) || validRect(go.rect);
    if (!from) return;

    /* Settle a reveal-wrapped head BEFORE measuring it: .rv starts
       at opacity 0 / translateY(12px) and transitions when its
       observer lights it, which poisons the natural rect (+12px of
       phantom offset) and then fights the WAAPI landing. The morph
       landing IS this head's entrance, so pin the head to its final
       reveal state and measure after one frame. The inline pin
       outranks the class transition (no !important on .rv.in) and
       the observer only ever adds this same class, so nothing can
       re-arm the phantom between the pin and the measurement. */
    try {
      if (head.classList && head.classList.contains('rv')) {
        head.classList.add('in');
        head.style.transition = 'none';
        /* The pin covers the measure + landing window only; hand the
           head its transitions back afterwards (dual review: a
           permanent inline 'none' would silently kill any later
           transition the head grows). Fires on a detached node
           harmlessly if the page navigated away meanwhile. */
        setTimeout(function () { try { head.style.transition = ''; } catch (e) {} }, ARRIVE_MS + 80);
      }
    } catch (e) {}

    var start = function () { landHead(head, go, from); };
    try {
      if (typeof window.requestAnimationFrame === 'function') arrivalRaf = window.requestAnimationFrame(start);
      else start();
    } catch (e) { start(); }
  }

  function landHead(head, go, from) {
    arrivalRaf = 0;
    var natural;
    try { natural = head.getBoundingClientRect(); } catch (e) { return; }
    if (!natural.width || !natural.height) return;

    var dx = from.left - natural.left;
    var dy = from.top - natural.top;

    try {
      /* Landing = translate + fade only. A FLIP scale(sx,sy) from the
         card rect visibly crushes the header text when the card and
         the header differ a lot in size (wave-2 cross-review); the
         growth read is carried by the title's own scale below. The
         fade starts higher than wave 2's 0.25: with the start point
         now coincident with the clone's end, the fade only has to
         cover the content swap, not a positional jump. */
      head.animate(
        [
          { transform: 'translate(' + dx + 'px,' + dy + 'px)', opacity: 0.5 },
          { transform: 'none', opacity: 1 }
        ],
        { duration: ARRIVE_MS, easing: EASE.settle }
      );
    } catch (e) {}

    try {
      var title = head.querySelector('h1,h2');
      if (title) {
        var tw = title.getBoundingClientRect().width;
        var cardW = (validRect(go.rect) || from).width;
        var ts = tw ? clamp(cardW / tw, 0.5, 1.6) : 1;
        title.style.transformOrigin = 'left top';
        title.animate(
          [
            { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + ts + ')' },
            { transform: 'none' }
          ],
          { duration: ARRIVE_MS, easing: EASE.settle }
        );
      }
    } catch (e) {}

    try {
      /* content swap: everything in the head except the title fades in
         (the .rv sections below stagger themselves via their observer) */
      var kids = head.children;
      for (var i = 0; i < kids.length; i++) {
        var kid = kids[i];
        if (/^H[1-6]$/.test(kid.tagName)) continue;
        if (title && kid.contains && kid.contains(title)) continue;
        try { kid.animate([{ opacity: 0 }, { opacity: 1 }], { duration: ARRIVE_MS, easing: EASE.settle }); } catch (e) {}
      }
    } catch (e) {}
    // Batch 34 hard path: whatever the landing animations do, the
    // morph state is zeroed unconditionally shortly after they end.
    hardDeadline(ARRIVE_MS + 350, function () { resetMorphState(); });
  }

  /* ---------- back: detail page ---------- */
  function bindBackOut() {
    var head = document.querySelector('[data-morph-head]');
    if (!head) return;
    var key = head.getAttribute('data-morph-head') || '';

    /* Round 2: capture the head's REAL rect on the way out, so the
       return slab starts from measured detail geometry instead of
       the banner estimate. Only a head at least partly on screen is
       a trustworthy start point (a head scrolled far off means the
       user left from deep in the page; the estimate is the better
       start there), so off-screen captures store null and runReturn
       falls back. The viewport is the same device in the same
       orientation across the back navigation, so viewport coords
       carry over directly. */
    function capture() {
      if (!key) return;
      var hr = null;
      try {
        var r = head.getBoundingClientRect();
        var vh = window.innerHeight || 0;
        if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh) {
          hr = { left: r.left, top: r.top, width: r.width, height: r.height };
        }
      } catch (e) {}
      ssSet(BACK_KEY, { key: key, ts: Date.now(), head: hr });
    }

    var backLinks = document.querySelectorAll('[data-morph-back]');
    for (var i = 0; i < backLinks.length; i++) {
      (function (a) {
        a.addEventListener('click', function () { capture(); });
      })(backLinks[i]);
    }

    /* T-145/T-146 (2026-11-25): capture is deliberately NOT wired
       to visibilitychange → hidden anymore. The round-2 wiring did
       that so the rect was taken while layout was live, but a bare
       tab/app switch also armed the return key — and any arrival on
       the list page within the TTL then replayed a phantom fly-in
       on a plain page open (user recording: a card sailing in
       sideways, whole page drifted left). A background switch is
       not a back navigation and must not write the key. The
       legitimate captures are the back-link clicks above and
       pagehide below; this supersedes the round-2 wiring, whose
       pin in market-motion-round2.test.mjs is updated in place. */

    /* Browser back: pagehide is the only signal. It also fires when
       leaving for another detail page — runReturn therefore only
       consumes the key on a page that actually holds the card, so a
       detour through a sibling detail page cannot eat it. It also
       cancels a still-pending arrival landing: a page frozen into
       bfcache mid-arrival must not play a stale settle on restore. */
    window.addEventListener('pagehide', function () {
      try { if (arrivalRaf) { window.cancelAnimationFrame(arrivalRaf); arrivalRaf = 0; } } catch (e) {}
      try { capture(); } catch (e) {}
    });
  }

  /* ---------- return: list page pageshow ---------- */
  function buildSlabClone(card) {
    var c = card.cloneNode(true);
    c.classList.add('bw-morph-fly');
    c.classList.add('bw-morph-slab');
    c.removeAttribute('id');
    c.setAttribute('aria-hidden', 'true');
    try {
      c.setAttribute('inert', '');
      var dup2 = c.querySelectorAll('[id]');
      for (var dj = 0; dj < dup2.length; dj++) dup2[dj].removeAttribute('id');
    } catch (e) {}
    c.style.margin = '0';
    c.style.transform = 'none';
    return c;
  }

  function runReturn() {
    var back = ssGet(BACK_KEY);
    if (!back || !back.key) return;
    if (!freshTs(back.ts)) { ssDel(BACK_KEY); return; }

    var card = null;
    try { card = document.querySelector('[data-morph="' + cssEscape(back.key) + '"]'); } catch (e) { card = null; }
    /* Not our page (e.g. a sibling detail restored from bfcache):
       leave the key for the list page that owns the card. */
    if (!card) return;

    ssDel(BACK_KEY);
    if (!canAnimate()) return;

    /* Zero any stale morph state first (notably the forward drift's
       fill:'both', which a bfcache restore revives): the parallax home
       below must be the only animation on the container, and when it
       ends nothing may remain in the stack to re-assert an offset. */
    resetMorphState();

    var cardRect;
    try { cardRect = card.getBoundingClientRect(); } catch (e) { return; }
    if (!cardRect.width || !cardRect.height) return;

    /* Slab start = the detail head's real rect, captured on the
       detail page on the way out (round 2); the banner estimate is
       only the fallback for keys without one. */
    var b = validRect(back.head) || bannerRect(card);
    var drift = driftFor(b.width);
    var el = mainContainer(card);

    /* the under-layer always parallaxes home at 1/5, slab or not */
    try {
      var home = el.animate(
        [{ transform: 'translateX(' + (-drift) + 'px)' }, { transform: 'translateX(0)' }],
        { duration: BACK_MS, easing: EASE.inOut }
      );
      /* self-cancel on finish: the container's effect stack ends
         empty, so no finished animation can hold or revive an offset */
      try { home.onfinish = function () { try { home.cancel(); } catch (e) {} }; } catch (e) {}
      watchFinished(home, function () { try { home.cancel(); } catch (e) {} });
    } catch (e) {}

    /* slab only when the card is substantially in view (its rect is
       the landing target; a mostly-offscreen target reads as a miss) */
    var vh = window.innerHeight || 0;
    var visibleH = Math.min(cardRect.bottom, vh) - Math.max(cardRect.top, 0);
    if (visibleH < cardRect.height * 0.4) return;

    var radiusTo = '0px';
    try { radiusTo = getComputedStyle(card).borderTopLeftRadius || '0px'; } catch (e) {}

    var clone;
    try { clone = buildSlabClone(card); } catch (e) { return; }
    /* Round 3 FLIP, same discipline as the forward clone: the slab is
       laid out ONCE at its destination (the card rect, final radius)
       and transformed back to the head's geometry; only the transform
       animates. Round 2 keyframed the rect, re-laying-out the slab's
       visible head text on every frame. */
    clone.style.left = cardRect.left + 'px';
    clone.style.top = cardRect.top + 'px';
    clone.style.width = cardRect.width + 'px';
    clone.style.height = cardRect.height + 'px';
    clone.style.borderRadius = radiusTo;
    clone.style.transformOrigin = '0 0';
    var slabTransform = 'translate(' + (b.left - cardRect.left) + 'px,' + (b.top - cardRect.top) + 'px) scale(' + (b.width / cardRect.width) + ',' + (b.height / cardRect.height) + ')';
    clone.style.transform = slabTransform;
    /* The slab's edge shadow (sample 03-3) is a 46px blur — the same
       per-frame repaint cost as the forward clone's shadow, so it is
       suppressed while the transform animates and restored for the
       short fade-out at rest, where it no longer moves. */
    clone.style.boxShadow = 'none';
    document.body.appendChild(clone);

    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      try { clone.style.boxShadow = ''; } catch (e) {}
      try {
        var f = clone.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 120, easing: EASE.exit });
        f.onfinish = function () { try { clone.parentNode && clone.parentNode.removeChild(clone); } catch (e) {} };
        setTimeout(function () { try { clone.parentNode && clone.parentNode.removeChild(clone); } catch (e) {} }, 200);
      } catch (e) {
        try { clone.parentNode && clone.parentNode.removeChild(clone); } catch (e2) {}
      }
    }

    lockTheme(480);
    try {
      var a = clone.animate(
        [{ transform: slabTransform }, { transform: 'none' }],
        { duration: BACK_MS, easing: EASE.inOut, fill: 'both' }
      );
      a.onfinish = cleanup;
      setTimeout(cleanup, BACK_MS + 80);
      // Batch 34 hard path: a rejected finished promise lands in the
      // same cleanup, and a hard deadline after the flight removes
      // the slab + zeroes the morph state unconditionally — the
      // BACK_MS+80 timer above is a callback too, and this batch does
      // not trust callbacks alone anymore.
      watchFinished(a, cleanup);
      hardDeadline(BACK_MS + 350, function () { cleanup(); resetMorphState(); });
    } catch (e) {
      try { clone.parentNode && clone.parentNode.removeChild(clone); } catch (e2) {}
    }
  }

  function cssEscape(s) {
    try { if (window.CSS && CSS.escape) return CSS.escape(s); } catch (e) {}
    return String(s).replace(/["\\]/g, '\\$&');
  }

  /* ---------- init ---------- */
  var morphInited = false;
  function initCardMorph() {
    if (morphInited) return;
    morphInited = true;
    try {
      var cards = document.querySelectorAll('[data-morph]');
      for (var i = 0; i < cards.length; i++) bindCard(cards[i]);
    } catch (e) {}

    try {
      if (document.querySelector('[data-morph-head]')) {
        runArrival();
        bindBackOut();
      }
    } catch (e) {}

    try {
      window.addEventListener('pageshow', function () {
        /* A bfcache restore revives the frozen page exactly as it was
           left — including any morph residue. Zero it first; the
           return sequence below then runs from a clean state. */
        try { resetMorphState(); } catch (e) {}
        try { runReturn(); } catch (e) {}
      });
    } catch (e) {}

    /* T-132 (2026-11-24): freeze/thaw without bfcache. WAAPI clocks
       stall while a WebView page is hidden (app switch, browser-sheet
       drag), so a forward flight can freeze mid-drift with its
       onfinish and the safety timer both stalled; when the page
       becomes visible again the user was shown the still-displaced
       page until the stalled clocks caught up — the recording's
       "shifted for seconds, then slowly settles". On becoming visible
       the morph state is zeroed immediately. This is reset only, NOT
       runReturn: a thaw is not a back-navigation and must not replay
       the return parallax. */
    try {
      document.addEventListener('visibilitychange', function () {
        try { if (!document.hidden) resetMorphState(); } catch (e) {}
      });
    } catch (e) {}
  }

  window.BwMorph = {
    reduced: reduced,
    lockTheme: lockTheme,
    themeLocked: themeLocked,
    initCardMorph: initCardMorph,
    resetMorphState: resetMorphState
  };

  try {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initCardMorph);
    } else {
      initCardMorph();
    }
  } catch (e) {}
})();
