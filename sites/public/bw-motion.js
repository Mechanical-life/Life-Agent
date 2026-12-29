/* bw-motion.js -- smooth displayed numbers/values (BotWork).
 *
 * Vendored: ola v1.2.2 (ola.min.js, UMD) by Francisco Presencia,
 * embedded verbatim between the BEGIN/END markers below.
 * Source: https://github.com/franciscop/ola (tag v1.2.2,
 * commit 45ba94d52bdd352ddf37eb723ed64d44bf7b8350)
 * ola.min.js: 1974 bytes, sha256 745a8a68fa57eb9efc1d2f784c30bc9e587f3b3674e88d9cc25abd1ada8e1766
 * Do not edit the vendored section. To upgrade: replace it with the
 * new release file verbatim, update version/commit/bytes/sha256
 * here, and re-run the BwMotion simulation tests.
 * Everything after the END marker (window.BwMotion) is original
 * BotWork code, not part of ola.
 *
 * MIT License
 * 
 * Copyright (c) 2019 Francisco Presencia
 * 
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 * 
 * The above copyright notice and this permission notice shall be included in all
 * copies or substantial portions of the Software.
 * 
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 */
/* --- BEGIN vendored ola.min.js v1.2.2 (verbatim) --- */
(function(global,factory){typeof exports==="object"&&typeof module!=="undefined"?module.exports=factory():typeof define==="function"&&define.amd?define(factory):(global=global||self,global.Ola=factory())})(this,function(){"use strict";const position=(x0,v0,t1,t)=>{const a=(v0*t1+2*x0)/t1**3;const b=-(2*v0*t1+3*x0)/t1**2;const c=v0;const d=x0;return a*t**3+b*t**2+c*t+d};const speed=(x0,v0,t1,t)=>{const a=(v0*t1+2*x0)/t1**3;const b=-(2*v0*t1+3*x0)/t1**2;const c=v0;return 3*a*t**2+2*b*t+c};const each=function(values,cb){const multi=typeof values==="number"?{value:values}:values;Object.entries(multi).map(([key,value])=>cb(value,key))};function Single(init,time){this.start=new Date/1e3;this.time=time;this.from=init;this.current=init;this.to=init;this.speed=0}Single.prototype.get=function(now){const t=now/1e3-this.start;if(t<0){throw new Error("Cannot read in the past")}if(t>=this.time){return this.to}return this.to-position(this.to-this.from,this.speed,this.time,t)};Single.prototype.getSpeed=function(now){const t=now/1e3-this.start;if(t>=this.time){return 0}return speed(this.to-this.from,this.speed,this.time,t)};Single.prototype.set=function(value,time){const now=new Date;const current=this.get(now);this.speed=this.getSpeed(now);this.start=now/1e3;this.from=current;this.to=value;if(time){this.time=time}return current};function Ola(values,time=300){if(typeof values==="number"){values={value:values}}each(values,(init,key)=>{const value=new Single(init,time/1e3);Object.defineProperty(values,"_"+key,{value:value});Object.defineProperty(values,"$"+key,{get:()=>value.to});Object.defineProperty(values,key,{get:()=>value.get(new Date),set:val=>{value.set(val)},enumerable:true})});Object.defineProperty(values,"get",{get:()=>(function(name="value",now=new Date){return this["_"+name].get(now)})});Object.defineProperty(values,"set",{get:()=>(function(values,time=0){each(values,(value,key)=>{this["_"+key].set(value,time/1e3)})})});return values}return Ola});
/* --- END vendored ola.min.js v1.2.2 --- */

/* ------------------------------------------------------------------
   BotWork original helper (not part of ola): BwMotion.
   Smooths a displayed number/value toward its latest real target
   with ola's velocity-preserving interpolation, driven by rAF.

   API
     BwMotion.smoothNumber(el, { to, format, duration, from })
       el: element whose textContent shows the number.
       to: finite target number (required; non-finite is a no-op).
       format(value) -> string. Default: String(Math.round(value)).
       duration: ms, default 500, clamped to 0..5000; 0 = instant.
       from: start value. Honoured only when the element has no live
         animation (first call / after stop / after finishing), so a
         caller can replay a count-up; ignored mid-flight so an
         interrupt never jumps. Without `from`, a first call starts
         at `to` (no fake count-up on first paint) unless the element
         carries a plain-number text or data-bw-value to start from.
     BwMotion.smoothValue(key, to, render, { duration, from })
       key: stable identity (string or object) for one value stream,
         e.g. 'ctx-ring:seg-a'. Reuse the same key for updates.
       render(value): called with the interpolated value each frame
         and once with the exact target at the end. If the render
         function identity changes (rebuilt DOM), the current value
         is painted immediately through the new function.
     BwMotion.stop(elOrKey)
       Cancels and forgets that stream. Next call starts fresh.
     BwMotion.reducedMotion() -> boolean
     Both smooth* return a handle { cancel(), value() } or null on
     invalid input. Repeating a call for the same el/key reuses the
     one entry and its single rAF chain; it only retargets.

   Behaviour
     - Interruptible: retargeting mid-flight keeps ola's velocity,
       so frequent updates (streaming usage) trail smoothly instead
       of restarting. Retargeting to the same value is a no-op and
       does not extend the deadline.
     - prefers-reduced-motion, document.hidden, duration 0, or no
       rAF available: the exact target is rendered immediately.
       Checked on every call and every frame.
     - An element that was connected and then removed stops its
       animation silently (no writes to detached nodes) and is
       forgotten. An element not yet inserted keeps animating, so
       create-then-append callers still work; the run is bounded by
       duration either way.
     - The final render is always the exact target, never an
       interpolated approximation. Intermediate values are display
       only; never feed them back into data.
     - smoothValue keys are retained after finishing (so the next
       update animates from the last value). Use a bounded set of
       stable keys, and stop() transient keys (e.g. per-download).
     - A throwing format/render stops that stream and warns; it
       never breaks the caller's render path.
   ES2019 / Chrome 101 safe: no optional chaining, no nullish
   coalescing, no logical assignment.
   ------------------------------------------------------------------ */
(function () {
  'use strict';
  var root = typeof window !== 'undefined' ? window
    : (typeof globalThis !== 'undefined' ? globalThis : this);
  var OlaLib = typeof Ola !== 'undefined' ? Ola
    : (typeof module !== 'undefined' && module && module.exports ? module.exports : null);

  var byEl = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var byKey = typeof Map !== 'undefined' ? new Map() : null;
  var DEFAULT_DURATION = 500;

  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function clampDuration(d) {
    if (!isNum(d)) return DEFAULT_DURATION;
    if (d < 0) return 0;
    if (d > 5000) return 5000;
    return d;
  }
  function reducedMotion() {
    try {
      return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { return false; }
  }
  function docHidden() {
    try {
      var d = root.document || (typeof document !== 'undefined' ? document : null);
      return !!(d && d.hidden);
    } catch (e) { return false; }
  }
  function rafFn() {
    return typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame : null;
  }
  function cancelRaf(id) {
    try {
      if (typeof root.cancelAnimationFrame === 'function') root.cancelAnimationFrame(id);
    } catch (e) { /* already gone */ }
  }
  function warn(e) {
    try { if (root.console && root.console.warn) root.console.warn('[BwMotion]', e); } catch (x) { /* noop */ }
  }

  function currentValue(entry) {
    try { return entry.ola.value; } catch (e) { return entry.to; }
  }
  function renderValue(entry, value, force) {
    try {
      if (entry.el) {
        var text = entry.format ? String(entry.format(value)) : String(Math.round(value));
        if (force || text !== entry.lastText) {
          entry.el.textContent = text;
          entry.lastText = text;
        }
      } else if (force || value !== entry.lastValue) {
        entry.render(value);
        entry.lastValue = value;
      }
      return true;
    } catch (e) {
      entry.active = false;
      cancelScheduled(entry);
      forget(entry);
      warn(e);
      return false;
    }
  }
  function cancelScheduled(entry) {
    if (entry.scheduled) {
      entry.scheduled = false;
      cancelRaf(entry.rafId);
      entry.rafId = 0;
    }
  }
  function forget(entry) {
    if (entry.el && byEl && byEl.get(entry.el) === entry) byEl.delete(entry.el);
    if (entry.key !== undefined && byKey && byKey.get(entry.key) === entry) byKey.delete(entry.key);
  }
  function removedAfterSeen(entry) {
    if (!entry.el) return false;
    var connected = typeof entry.el.isConnected === 'boolean' ? entry.el.isConnected : true;
    if (connected) { entry.seenConnected = true; return false; }
    return !!entry.seenConnected;
  }
  function finish(entry) {
    entry.active = false;
    cancelScheduled(entry);
    if (OlaLib) entry.ola = OlaLib({ value: entry.to }, entry.duration || DEFAULT_DURATION);
    renderValue(entry, entry.to, true);
  }
  function schedule(entry) {
    if (!entry.active || entry.scheduled) return;
    var raf = rafFn();
    if (!raf) { finish(entry); return; }
    entry.scheduled = true;
    entry.rafId = raf(function () { frame(entry); });
  }
  function frame(entry) {
    entry.scheduled = false;
    entry.rafId = 0;
    if (!entry.active) return;
    if (removedAfterSeen(entry)) {
      entry.active = false;
      forget(entry);
      return;
    }
    if (reducedMotion() || docHidden() || Date.now() >= entry.deadline) {
      finish(entry);
      return;
    }
    if (renderValue(entry, currentValue(entry), false)) schedule(entry);
  }
  function drive(entry, to, duration, from) {
    if (removedAfterSeen(entry)) {
      entry.active = false;
      cancelScheduled(entry);
      forget(entry);
      return entry.handle;
    }
    var wasActive = entry.active;
    if (isNum(from) && !wasActive && OlaLib) {
      entry.ola = OlaLib({ value: from }, duration || DEFAULT_DURATION);
      entry.lastText = null;
      entry.lastValue = null;
    }
    var sameTarget = wasActive && entry.to === to;
    entry.to = to;
    entry.duration = duration;
    if (entry.el) {
      try { entry.el.setAttribute('data-bw-value', String(to)); } catch (e) { /* text-only node */ }
    }
    if (!OlaLib || duration === 0 || reducedMotion() || docHidden()) {
      finish(entry);
      return entry.handle;
    }
    if (sameTarget) {
      renderValue(entry, currentValue(entry), false);
      schedule(entry);
      return entry.handle;
    }
    if (!wasActive && currentValue(entry) === to) {
      finish(entry);
      return entry.handle;
    }
    entry.active = true;
    entry.deadline = Date.now() + duration;
    try {
      entry.ola.set({ value: to }, duration);
    } catch (e) {
      entry.ola = OlaLib({ value: to }, duration);
      finish(entry);
      return entry.handle;
    }
    renderValue(entry, currentValue(entry), false);
    schedule(entry);
    return entry.handle;
  }
  function makeEntry(el, key, initial, duration) {
    var entry = {
      el: el || null,
      key: key,
      ola: OlaLib ? OlaLib({ value: initial }, duration || DEFAULT_DURATION) : null,
      to: initial,
      duration: duration,
      deadline: 0,
      active: false,
      scheduled: false,
      rafId: 0,
      format: null,
      render: null,
      lastText: null,
      lastValue: null,
      seenConnected: !!(el && el.isConnected),
      handle: null
    };
    entry.handle = {
      cancel: function () { stopEntry(entry); },
      value: function () { return entry.active ? currentValue(entry) : entry.to; }
    };
    return entry;
  }
  function stopEntry(entry) {
    entry.active = false;
    cancelScheduled(entry);
    forget(entry);
  }
  function initialFromEl(el, to) {
    try {
      var attr = el.getAttribute ? el.getAttribute('data-bw-value') : null;
      if (attr !== null && attr !== '' && isFinite(Number(attr)) && Math.abs(Number(attr)) <= 1e15) return Number(attr);
      var text = String(el.textContent || '').trim();
      /* Plain numbers only: compact forms like 12.3k must not parse
         as 12.3. Callers with compact text pass `from` or set
         data-bw-value to the previous real value. */
      if (/^-?[\d,]+(\.\d+)?%?$/.test(text)) {
        var n = Number(text.replace(/[,%]/g, ''));
        if (isFinite(n)) return n;
      }
    } catch (e) { /* fall through to target */ }
    return to;
  }

  function smoothNumber(el, opts) {
    if (!el || (typeof el !== 'object' && typeof el !== 'function') || !opts || !isNum(opts.to)) return null;
    var duration = clampDuration(opts.duration);
    var entry = byEl ? byEl.get(el) : null;
    if (!entry) {
      var initial = isNum(opts.from) ? opts.from : initialFromEl(el, opts.to);
      entry = makeEntry(el, undefined, initial, duration);
      if (byEl) byEl.set(el, entry);
    }
    if (typeof opts.format === 'function' && opts.format !== entry.format) {
      entry.format = opts.format;
      entry.lastText = null;
    }
    return drive(entry, opts.to, duration, opts.from);
  }

  function smoothValue(key, to, render, opts) {
    if (key === undefined || key === null || !isNum(to) || typeof render !== 'function') return null;
    opts = opts || {};
    var duration = clampDuration(opts.duration);
    var entry = byKey ? byKey.get(key) : null;
    if (!entry) {
      var initial = isNum(opts.from) ? opts.from : to;
      entry = makeEntry(null, key, initial, duration);
      if (byKey) byKey.set(key, entry);
    }
    if (render !== entry.render) {
      entry.render = render;
      entry.lastValue = null;
    }
    return drive(entry, to, duration, opts.from);
  }

  function stop(target) {
    var entry = null;
    if (target && (typeof target === 'object' || typeof target === 'function')) {
      if (byEl) entry = byEl.get(target) || null;
      if (!entry && byKey) entry = byKey.get(target) || null;
    } else if (byKey) {
      entry = byKey.get(target) || null;
    }
    if (entry) stopEntry(entry);
    return !!entry;
  }

  var BwMotion = {
    smoothNumber: smoothNumber,
    smoothValue: smoothValue,
    stop: stop,
    reducedMotion: reducedMotion,
    version: '1.0.0',
    olaVersion: '1.2.2',
    Ola: OlaLib
  };
  root.BwMotion = BwMotion;
  if (typeof module !== 'undefined' && module && module.exports) module.exports = BwMotion;
})();
