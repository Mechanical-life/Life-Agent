// home. /modules — Free modules page (T-80).
// All optional modules live on this one page, nowhere else: the theme
// popover carries no module controls, and no other site links here.
// Preferences are device-level and stored in the cross-site bw_mods cookie
// (same Domain as bw_theme), so one choice applies on every subdomain.
// T-94 (2026-11-13): the set is four now — the bottom-bar-labels module
// and the chat-timer module retired together with their surfaces (the
// tab bar and the floating timer bar were both removed by user ruling);
// the remaining modules have real site-side implementations since T-83
// (the stepped Sheet drives the chat BYOK setup; the glass module drives
// the chat composer tint + chat background presets).
import { page, rv, esc } from './chrome.js';
import { pick } from './i18n.js';
import { GLASS_TINTS } from './pages-chat.js';

function optBtn(mod, val, label) {
  return `<button type="button" class="mod-opt" data-mod-opt="${mod}" data-val="${val}" role="radio" aria-checked="false"><span class="rd" aria-hidden="true"></span>${esc(label)}</button>`;
}
// loopnight34: initial aria/label must match the module default (step and
// glass default OFF) — every switch used to render checked/on until the
// inline script synced, so no-JS / pre-sync / screen-reader first paint
// lied about the state.
function switchBtn(mod, onLabel, offLabel, defOn) {
  return `<button type="button" class="mod-sw" data-mod-sw="${mod}" role="switch" aria-checked="${defOn ? 'true' : 'false'}" data-on="${esc(onLabel)}" data-off="${esc(offLabel)}"><span class="sw-tr" aria-hidden="true"><span class="sw-kn"></span></span><span class="sw-t">${esc(defOn ? onLabel : offLabel)}</span></button>`;
}

export function modulesPage(ctx) {
  const c = pick('modules', ctx.lang);
  const body = `
<style>
.mod-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr)); gap:16px; margin-top:22px; } /* loopnight100 */
.mod-card{ background:var(--card); border:1px solid var(--line); border-radius:18px; padding:18px; display:flex; flex-direction:column; gap:10px; position:relative; overflow:hidden; }
.mod-card h2{ margin:0; font-size:17px; }
.mod-card .mut{ margin:0; }
.mod-card .ctl{ display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:2px; }
.mod-opt{ display:inline-flex; align-items:center; gap:7px; max-width:100%; overflow-wrap:anywhere; text-align:left; border:1px solid var(--line2); background:var(--field); color:inherit; border-radius:999px; padding:8px 14px; font:inherit; font-size:13.5px; font-weight:600; cursor:pointer; }
.mod-opt .rd{ width:14px; height:14px; border-radius:50%; border:2px solid var(--mut); flex:none; }
.mod-opt.on{ border-color:var(--accent); }
.mod-opt.on .rd{ border-color:var(--accent); background:var(--accent); box-shadow:inset 0 0 0 2px var(--card); }
.mod-opt:active{ transform:translateY(1px); }
.mod-sw:active{ transform:translateY(1px); }
.mod-sw{ display:inline-flex; align-items:center; gap:9px; border:1px solid var(--line2); background:var(--field); color:inherit; border-radius:999px; padding:7px 13px 7px 8px; font:inherit; font-size:13.5px; font-weight:600; cursor:pointer; }
.mod-sw .sw-tr{ width:38px; height:22px; border-radius:999px; background:var(--line2); position:relative; flex:none; transition:background-color .2s ease; }
.mod-sw .sw-kn{ position:absolute; top:2px; left:2px; width:18px; height:18px; border-radius:50%; background:#fff; box-shadow:0 1px 3px rgba(0,0,0,.25); transition:left var(--dur-2) var(--ease-slide); }
.mod-sw.on .sw-tr{ background:var(--accent); }
.mod-sw.on .sw-kn{ left:18px; }
.mod-sw[disabled]{ opacity:.55; cursor:not-allowed; }
.mod-mini{ margin-top:4px; border:1px solid var(--line); border-radius:12px; padding:12px; background:var(--bg-soft); }
.fx-demo{ position:relative; height:64px; border-radius:10px; background:var(--field); overflow:hidden; }
.fx-demo .fx-wash{ position:absolute; inset:0; background:var(--ink); clip-path:circle(0px at 50% 50%); opacity:.9; }
.fx-demo.run .fx-wash{ transition:clip-path .65s var(--ease-slide); clip-path:circle(150% at 50% 50%); }
.step-mock{ display:flex; gap:6px; flex-wrap:wrap; }
.step-mock span{ display:inline-flex; align-items:center; gap:6px; border:1px solid var(--line2); border-radius:999px; padding:5px 11px 5px 6px; font-size:12px; font-weight:600; color:var(--mut); background:var(--field); }
.step-mock span i{ width:18px; height:18px; border-radius:50%; background:var(--chip); display:grid; place-items:center; font-style:normal; font-size:12px; font-weight:700; }
.step-mock span.on{ color:var(--ink); border-color:var(--accent); }
.step-mock span.on i{ background:var(--accent); color:var(--accent-ink); }
.glass-mock{ display:flex; gap:7px; flex-wrap:wrap; align-items:center; }
.glass-mock i{ width:24px; height:24px; border-radius:50%; border:1px solid var(--line); flex:none; }
.fab-box{ position:relative; height:132px; overflow:auto; border:1px solid var(--line); border-radius:12px; background:var(--bg-soft); }
.fab-box .fab-fill{ height:300px; padding:12px; color:var(--mut); font-size:12.5px; }
.fab-mock{ position:sticky; float:right; bottom:12px; right:12px; display:inline-flex; align-items:center; gap:8px; background:var(--accent); color:var(--accent-ink); border-radius:999px; padding:11px 16px; font-size:13px; font-weight:700; box-shadow:0 8px 20px rgba(28,25,23,.28); transition:padding .2s ease; }
.fab-mock.min{ padding:11px 12px; }
.fab-mock.min .fb-tx{ display:none; }
</style>
<div class="wrap" style="padding-top:44px">
  ${rv(`<p><a class="bw-backlink" href="${ctx.links.home}" style="color:var(--mut);text-decoration:none">← ${esc(c.back)}</a></p><p class="kicker">MODULES</p><h1 style="font-size:clamp(28px,5vw,40px);margin:0 0 10px;font-weight:600">${esc(c.t)}</h1><p class="lede">${esc(c.sub)}</p>`, 0)}
  <div class="mod-grid" data-bw2="U1">
    <section class="mod-card" id="mod-fx">
      <div class="mod-hd"><h2>${esc(c.fxT)}</h2><span class="bw2-modstate" data-bw2="U2" data-mod-state="fx"></span></div>
      <p class="mut small">${esc(c.fxD)}</p>
      <div class="ctl" role="radiogroup">${optBtn('fx', 'instant', c.fxInstant)}${optBtn('fx', 'spread', c.fxSpread)}</div>
      <div class="mod-mini"><div class="fx-demo" id="fxDemo"><div class="fx-wash"></div></div>
      <div class="btnrow" style="margin-top:10px"><button class="btn" type="button" id="fxPrev">${esc(c.preview)}</button></div></div>
    </section>
    <section class="mod-card" id="mod-fab">
      <div class="mod-hd"><h2>${esc(c.fabT)}</h2><span class="bw2-modstate off" data-bw2="U2" data-mod-state="fab"></span></div>
      <p class="mut small">${esc(c.fabD)}</p>
      <div class="ctl">${switchBtn('fab', c.on, c.off, true)}</div>
      <div class="mod-mini"><div class="fab-box" id="fabBox"><div class="fab-fill">···<br>···<br>···<br>···<br>···<br>···<br>···<br>···</div><span class="fab-mock" id="fabMock"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg><span class="fb-tx">Aa</span></span></div></div>
    </section>
    <section class="mod-card" id="mod-step">
      <div class="mod-hd"><h2>${esc(c.stepT)}</h2><span class="bw2-modstate off" data-bw2="U2" data-mod-state="step"></span></div>
      <p class="mut small">${esc(c.stepD)}</p>
      <div class="ctl">${switchBtn('step', c.on, c.off, false)}</div>
      <div class="mod-mini"><div class="step-mock" aria-hidden="true"><span class="on"><i>1</i>${esc(pick('chat', ctx.lang).stepPick)}</span><span><i>2</i>${esc(pick('chat', ctx.lang).stepFill)}</span><span><i>3</i>${esc(pick('chat', ctx.lang).stepTest)}</span></div></div>
    </section>
    <section class="mod-card" id="mod-glass">
      <div class="mod-hd"><h2>${esc(c.glassT)}</h2><span class="bw2-modstate off" data-bw2="U2" data-mod-state="glass"></span></div>
      <p class="mut small">${esc(c.glassD)}</p>
      <div class="ctl">${switchBtn('glass', c.on, c.off, false)}</div>
      <div class="mod-mini"><div class="glass-mock" aria-hidden="true">${GLASS_TINTS.map(t => `<i style="background:linear-gradient(135deg,${t[0]},${t[1]})"></i>`).join('')}</div></div>
    </section>
  </div>
</div>
<script>
(function () {
  // bw_mods: one cross-site cookie (same Domain as bw_theme) holding all
  // module choices, so a choice made here applies on every subdomain.
  var D = document.documentElement.getAttribute('data-cookie-domain') || '';
  var DEF = { fx: 'spread', fab: true, step: false, glass: false }; // T-103: no-value default is spread (handover on by default, user ruling 2026-11-13)
  var SAVED = ${JSON.stringify(c.saved)};
  function readMods() {
    try {
      var m = document.cookie.match(/(?:^|; )bw_mods=([^;]*)/);
      if (m) { var o = JSON.parse(decodeURIComponent(m[1])); if (o && typeof o === 'object' && !Array.isArray(o)) return o; }
    } catch (e) { }
    return {};
  }
  function writeMods(o) {
    var s = 'bw_mods=' + encodeURIComponent(JSON.stringify(o)) + '; path=/; max-age=31536000; SameSite=Lax';
    if (location.protocol === 'https:') s += '; Secure';
    if (D) s += '; domain=' + D;
    document.cookie = s;
  }
  var mods = readMods();
  // loopnight34: one truth for switch state. Chat reads step/glass as
  // === true; this page used !== false, so a poisoned/legacy value
  // ("false", 1, {}) showed ON here while chat kept it OFF, and the
  // first tap appeared to turn it off. Booleans only; fx whitelisted.
  function get(k) {
    var v = mods[k];
    if (k === 'fx') return v === 'instant' || v === 'spread' ? v : DEF.fx;
    return typeof v === 'boolean' ? v : DEF[k];
  }
  function set(k, v) {
    mods[k] = v; writeMods(mods); sync();
    // T-83 interaction visibility: a save gets a visible receipt, not silence.
    if (window.BwUi) BwUi.receipt(SAVED);
  }
  function sync() {
    document.querySelectorAll('[data-mod-opt]').forEach(function (b) {
      var on = String(get(b.getAttribute('data-mod-opt'))) === b.getAttribute('data-val');
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1; /* loopnight62 roving radio */
      b.classList.toggle('on', on);
    });
    document.querySelectorAll('[data-mod-sw]').forEach(function (b) {
      var on = get(b.getAttribute('data-mod-sw')) === true;
      b.setAttribute('aria-checked', String(on));
      b.classList.toggle('on', on);
      var t = b.querySelector('.sw-t'); if (t) t.textContent = on ? b.getAttribute('data-on') : b.getAttribute('data-off');
    });
    // T-116 batch 3 (U2 status badge): the card-corner badge mirrors the
    // control state — solid while on, outline while off. Presentation
    // only; the stored choice still changes solely through set() above.
    document.querySelectorAll('[data-mod-state]').forEach(function (bd) {
      var k = bd.getAttribute('data-mod-state');
      if (k === 'fx') {
        var onOpt = document.querySelector('[data-mod-opt="fx"].on');
        bd.textContent = onOpt ? onOpt.textContent.trim() : '';
        bd.classList.remove('off');
      } else {
        var sw = document.querySelector('[data-mod-sw="' + k + '"]');
        var onSw = get(k) === true;
        bd.textContent = sw ? (onSw ? sw.getAttribute('data-on') : sw.getAttribute('data-off')) : '';
        bd.classList.toggle('off', !onSw);
      }
    });
    var fabMock = document.getElementById('fabMock');
    if (fabMock) fabMock.style.display = get('fab') === false ? 'none' : '';
  }
  document.addEventListener('click', function (ev) {
    var o = ev.target.closest ? ev.target.closest('[data-mod-opt]') : null;
    if (o) { set(o.getAttribute('data-mod-opt'), o.getAttribute('data-val')); return; }
    var sw = ev.target.closest ? ev.target.closest('[data-mod-sw]') : null;
    if (sw && !sw.disabled) { var k = sw.getAttribute('data-mod-sw'); set(k, get(k) !== true); }
  });
  /* loopnight62: radiogroup arrows select like native radios. */
  document.addEventListener('keydown', function (ev) {
    if (['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'].indexOf(ev.key) < 0) return;
    var cur = ev.target.closest ? ev.target.closest('[data-mod-opt]') : null;
    if (!cur) return;
    var grp = cur.closest('[role="radiogroup"]');
    if (!grp) return;
    var items = Array.prototype.slice.call(grp.querySelectorAll('[data-mod-opt]'));
    var i = items.indexOf(cur);
    if (i < 0 || !items.length) return;
    ev.preventDefault();
    var rtl = document.documentElement.dir === 'rtl';
    var fwd = ev.key === 'ArrowDown' || ((ev.key === 'ArrowRight') !== rtl);
    var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
      : (i + (fwd ? 1 : -1) + items.length) % items.length;
    items[next].focus({ preventScroll: true });
    set(items[next].getAttribute('data-mod-opt'), items[next].getAttribute('data-val'));
  });
  // Live preview: spread wash on the fx tile.
  var fxBtn = document.getElementById('fxPrev'), fxDemo = document.getElementById('fxDemo');
  if (fxBtn && fxDemo) fxBtn.addEventListener('click', function () {
    fxDemo.classList.remove('run'); void fxDemo.offsetWidth; fxDemo.classList.add('run');
    setTimeout(function () { fxDemo.classList.remove('run'); }, 800);
  });
  var fabBox = document.getElementById('fabBox'), fabMock = document.getElementById('fabMock');
  if (fabBox && fabMock) fabBox.addEventListener('scroll', function () { fabMock.classList.toggle('min', fabBox.scrollTop > 40); }, { passive: true });
  sync();
})();
</script>`;
  return page({ ...ctx, site: 'home', title: `${c.t} · Bot Work`, desc: c.sub, body });
}
