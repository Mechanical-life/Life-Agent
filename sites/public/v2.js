/* V2 entry convergence (2026-12-17): capability four tabs
   (tools/connectors/skills/plugins) in one sheet language, skills
   workbench (home/detail/editor step-cards/install preview/run log),
   composer @skill picker, and one honest link row to the existing
   wallet/orders/memory/knowledge/schedules/space/files/settings
   surfaces. Real data only: tool-prefs, mcp-connections, skills,
   market catalog. Dry-run / permission-scan / signature / run-log /
   version-history backends are NOT connected and say so in place —
   nothing here fakes a run, a scan, a log or a version. */
(function () {
  'use strict';
  var S = window.BW_CHAT || {};
  function t(k, fb) { return S[k] || fb || k; }
  function tpl(s, m) { return String(s).replace(/\{(\w+)\}/g, function (_, k) { return m[k] == null ? '' : m[k]; }); }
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
      x106.setAttribute('aria-label', t('closeB', 'Close'));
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
  /* loop160: failure toast with the working retry — replays the
     captured intent; a failed retry re-offers itself, never bare. */
  function errRetry160(msg, retryFn) {
    toast(msg, { err: true, timeout: 8000, actionLabel: t('aoRetry', 'Retry'), onAction: function () {
      Promise.resolve().then(retryFn).catch(function () { errRetry160(msg, retryFn); });
    } });
  }
  /* loopnight57: slice() cuts UTF-16 units — an emoji straddling the
     cap left a lone high surrogate (rendered as a replacement glyph,
     persisted in titles, and encodeURIComponent throws on it).
     bwCut keeps the same cap, drops the split half; bwInitial takes
     the first code point whole. Filename stems already used
     Array.from; visible/persisted truncations had not caught up. */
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
  /* loopnight12: tool/skill search folds accents like chat. */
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
  function el(tag, cls, text) { var e = document.createElement(tag); if (tag === 'button') e.type = 'button'; /* loopnight86 */ if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function bridge() { return window.BwV2Bridge || null; }
  function botId() { var b = bridge(); return (b && b.botId && b.botId()) || ''; }
  function hj(path, opts) { var b = bridge(); if (!b) return Promise.reject(new Error('no bridge')); return b.hostedJson(path, opts); }
  function hp(path, body) { var b = bridge(); if (!b) return Promise.reject(new Error('no bridge')); return b.hostedPost(path, body); }


  /* preload1 (2026-12-18): capability data is cache-first.
     Liam: panels sat on 加载中… because every open fetched cold.
     Now: sanitised snapshot in localStorage (whitelist fields only,
     never endpoints/keys/hosts), shown instantly with its saved
     time, refreshed in background; all four tabs also preload on
     idle after app start so first open is usually already warm.
     A mutation during a refresh discards that refresh instead of
     reverting the user's toggle. */
  var capMem = {}, capAt = {}, capFlight = {}, capMutateAt = 0, capLastBot = null;
  var toolBusy134 = {}; /* loop134: in-flight tool switch; repaint must not resurrect it enabled */
  /* loop305: v2 tools+connectors faces get the loop304 governance
     the agent-chat faces already have. Intake sanitize (all-corrupt
     = load failure keeping last good rows + stale-fail note, seed
     re-sanitized on read, tools cap past the 328 catalogue), row
     closures capture their bot at paint time (stale rows inert,
     landings paint/msg only for their own bot+tab while cache/SWR
     always settle for the owning bot, closed-sheet success stays
     success), per-bot write serialization + busy latch on both
     faces, in-flight optimistic wants overlay refresh/seed/cache
     intake, corrupt success = failure with rollback + cache
     correction. Zero new i18n keys. */
  var capWant305 = {}; /* t:/c: bot:id -> {want, fw, at} optimistic in flight */
  var capQ305 = {}; /* t:/c: bot -> promise chain serializing PUTs */
  var connBusy305 = {}; /* bot:connId -> token, connectors busy latch */
  /* loop307: Figma PAT card (connectors tab) gets the same
     governance. The credential is per-user (vault key is the
     user, bot is only request context), so the busy latch, the
     in-flight want and the last confirmed state are module-wide:
     a repaint/reopen mid-write resurrects no enabled control,
     a status read started before a write cannot repaint the old
     state over its landing, and the landing paints the CURRENT
     card, not only the captured one. Card closures capture
     their bot at paint (stale card after a bot switch is inert,
     never sends the credential under the new bot); corrupt
     success/status bodies are failures, never a saved/cleared/
     configured face. Zero new i18n keys. */
  var figBusy307 = null; /* {bot, want} write in flight */
  var figKnown307 = null; /* last confirmed configured, null = unknown */
  var figGen307 = 0; /* bumped at write start/settle; status reads capture it */
  var figCards307 = []; /* live card painters, pruned when disconnected */
  function figValid307(j, want) {
    return !!capObj305(j) && j.ok === true && typeof j.configured === 'boolean'
      && (want == null || j.configured === want);
  }
  function figPrune307() {
    figCards307 = figCards307.filter(function (c) { return c.card.isConnected; });
  }
  function figBusyPaint307() {
    figPrune307();
    figCards307.forEach(function (c) { c.setBusy(!!figBusy307); });
  }
  function figPaintAll307(configured) {
    figPrune307();
    figCards307.forEach(function (c) { c.settle(configured); });
  }
  function figRollback307() { /* write failed: face back to last confirmed */
    figPrune307();
    figCards307.forEach(function (c) {
      if (figKnown307 == null) c.failFace(); else c.settle(figKnown307, true); /* draft kept */
    });
  }
  function capObj305(v) { return (v && typeof v === 'object' && !Array.isArray(v)) ? v : null; }
  function capStr305(v) { return typeof v === 'string' ? v : ''; }
  function capStrs305(v) { return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'string'; }) : []; }
  function capId305(v) { return (typeof v === 'string' && v) ? v : (typeof v === 'number' && isFinite(v) ? String(v) : ''); }
  function capTool305(x) {
    if (!capObj305(x) || typeof x.name !== 'string' || !x.name) return null;
    var r = { name: x.name, availability: capStr305(x.availability),
      enabled: !!x.enabled, locked: !!x.locked, costClass: capStr305(x.costClass),
      subcategory: capStr305(x.subcategory), category: capStr305(x.category),
      tags: capStrs305(x.tags), inputFormats: capStrs305(x.inputFormats),
      outputFormats: capStrs305(x.outputFormats), note: capStr305(x.note),
      stale: !!x.stale };
    if (typeof x.checkedAt === 'number' || typeof x.checkedAt === 'string') r.checkedAt = x.checkedAt;
    return r;
  }
  function capTools305(data) {
    var rows = null, voice = null;
    if (Array.isArray(data)) rows = data;
    else if (capObj305(data) && Array.isArray(data.tools)) {
      rows = data.tools;
      if (capObj305(data.voice) && (data.voice.tts === 'ready' || data.voice.tts === 'not_configured'))
        voice = { tts: data.voice.tts, stt: data.voice.stt === 'ready' ? 'ready' : 'not_configured' };
    } else return null;
    var out = [];
    rows.forEach(function (x) { var r = capTool305(x); if (r) out.push(r); });
    if (rows.length && !out.length) return null; /* all-corrupt is not an empty catalogue */
    return { tools: out.slice(0, 1000), voice: voice }; /* loop305: 200 sliced the 328 catalogue unreachable */
  }
  function capConns305(data, forCache) {
    if (!capObj305(data) || !Array.isArray(data.connections)) return null;
    var out = [];
    data.connections.forEach(function (c) {
      if (!capObj305(c)) return;
      var r = { id: capId305(c.id), name: capStr305(c.name), enabled: !!c.enabled,
        lastStatus: capStr305(c.lastStatus),
        toolCount: (typeof c.toolCount === 'number' && isFinite(c.toolCount) && c.toolCount > 0) ? c.toolCount : 0,
        botEnables: {} };
      if (typeof c.hostedUsable === 'boolean') r.hostedUsable = c.hostedUsable;
      if (capObj305(c.botEnables)) Object.keys(c.botEnables).forEach(function (k) {
        r.botEnables[k] = !!c.botEnables[k]; });
      if (!forCache) { /* host/origin/tool names paint+search in memory only, never cached (preload1 whitelist) */
        r.host = capStr305(c.host); r.origin = capStr305(c.origin);
        r.tools = Array.isArray(c.tools) ? c.tools.filter(capObj305).map(function (x) {
          return { name: capStr305(x.name), description: capStr305(x.description) }; }) : [];
      }
      out.push(r);
    });
    if (data.connections.length && !out.length) return null;
    var bots = Array.isArray(data.bots) ? data.bots.filter(capObj305).map(function (b) {
      return { localBotId: capId305(b.localBotId), fwBotId: capId305(b.fwBotId) };
    }).filter(function (b) { return b.localBotId && b.fwBotId; }) : [];
    return { connections: out.slice(0, 200), bots: bots.slice(0, 200) };
  }
  function capKeyFor305(bot, tab) { return 'bw-cap-v1:' + (window.BW_USER || 'anon') + ':' + bot + ':' + tab; }
  function capBotFromKey305(k, tab) {
    var mid = String(k || '').slice('bw-cap-v1:'.length);
    var suffix = ':' + tab;
    if (mid.slice(-suffix.length) === suffix) mid = mid.slice(0, -suffix.length);
    var i = mid.lastIndexOf(':');
    return i >= 0 ? mid.slice(i + 1) : '';
  }
  function capOverlay305(tab, bot, data) {
    if (!data || !bot) return data;
    if (tab === 'tools') {
      var rows = Array.isArray(data) ? data : data.tools;
      if (Array.isArray(rows)) rows.forEach(function (r) {
        var w = capWant305['t:' + bot + ':' + r.name];
        if (w) r.enabled = w.want;
      });
    } else if (tab === 'skills' && Array.isArray(data)) { /* loop306 */
      data.forEach(function (r) {
        var w = capWant305['s:' + bot + ':' + r.id];
        if (w) r.enabled = w.want;
      });
    } else if (tab === 'connectors' && Array.isArray(data.connections)) {
      data.connections.forEach(function (c) {
        var w = capWant305['c:' + bot + ':' + c.id];
        if (w && w.fw) { c.botEnables = c.botEnables || {}; c.botEnables[w.fw] = w.want; }
      });
    }
    return data;
  }
  function capEnqueue305(key, fn) {
    var prev = capQ305[key] || Promise.resolve();
    var run = prev.then(fn, fn);
    capQ305[key] = run.then(function () {}, function () {});
    return run;
  }
  function capWantSet305(key, want, fw, at) {
    var cur = capWant305[key];
    if (cur && cur.at > at) return; /* a later click owns the overlay */
    capWant305[key] = { want: want, fw: fw || null, at: at };
  }
  function capWantClear305(key, want, at) {
    var cur = capWant305[key];
    if (cur && cur.want === want && cur.at <= at) delete capWant305[key];
  }
  function capCacheReadBot305(bot, tab) {
    var k = capKeyFor305(bot, tab);
    if (capMem[k]) return capMem[k].data;
    try {
      var j = JSON.parse(localStorage.getItem(k) || 'null');
      if (j && j.data != null && typeof j.at === 'number' && j.at <= Date.now() + 60000
          && Date.now() - j.at < 7 * 864e5) return capSanitize(tab, j.data);
    } catch (e) {}
    return null;
  }
  function capCacheTool305(bot, name, enabled, disabled) {
    var data = capCacheReadBot305(bot, 'tools');
    if (!data) return; /* never seed a one-row false catalogue */
    var rows = Array.isArray(data) ? data : data.tools;
    if (!Array.isArray(rows)) return;
    rows.forEach(function (r) {
      if (disabled) {
        var w = capWant305['t:' + bot + ':' + r.name];
        r.enabled = w ? w.want : disabled.indexOf(r.name) < 0;
      } else if (r.name === name) r.enabled = enabled;
    });
    capWrite('tools', data, capKeyFor305(bot, 'tools'));
  }
  function capCacheConn305(bot, id, fw, enabled) {
    var data = capCacheReadBot305(bot, 'connectors');
    if (!data || !Array.isArray(data.connections)) return;
    data.connections.forEach(function (c) {
      if (c.id === id) { c.botEnables = c.botEnables || {}; c.botEnables[fw] = enabled; }
    });
    capWrite('connectors', data, capKeyFor305(bot, 'connectors'));
  }
  function capStateTools305(bot) {
    if (!state || botId() !== bot || !state.tools || typeof state.tools !== 'object') return null;
    var rows = Array.isArray(state.tools) ? state.tools : state.tools.tools;
    return Array.isArray(rows) ? rows : null;
  }
  function capLatestTool305(bot, name, fallback) {
    var rows = capStateTools305(bot);
    if (!rows) { var d = capCacheReadBot305(bot, 'tools');
      rows = d ? (Array.isArray(d) ? d : d.tools) : null; }
    if (Array.isArray(rows)) {
      var hit = rows.filter(function (r) { return r.name === name; })[0];
      if (hit) return !!hit.enabled;
    }
    return fallback;
  }
  function capLatestConn305(bot, id, fw, fallback) {
    var data = (state && botId() === bot && state.conns && typeof state.conns === 'object')
      ? state.conns : capCacheReadBot305(bot, 'connectors');
    if (data && Array.isArray(data.connections)) {
      var hit = data.connections.filter(function (c) { return c.id === id; })[0];
      if (hit) return !(hit.botEnables && hit.botEnables[fw] === false);
    }
    return fallback;
  }
  /* loop306: skills tab gets the loop305 governance its sibling
     tools/connectors faces already have (loop305 registered
     residual). Intake sanitize for nested skill shapes, row/editor
     closures capture their bot at paint time, assign/auto-apply/
     check serialize per bot on the capQ305 queue (all three land
     a full skills list, so concurrent landings overwrote each
     other), busy latch + optimistic want overlay, corrupt
     success = failure with rollback + retry for the owning bot.
     Zero new i18n keys. */
  var skillBusy306 = {}; /* bot:skillId -> {want, at, op} in-flight write */
  function capSkillTools306(v) {
    if (!Array.isArray(v)) return [];
    var out = [];
    v.forEach(function (x) {
      if (typeof x === 'string' && x) out.push({ name: x });
      else if (capObj305(x) && typeof x.name === 'string' && x.name) out.push({ name: x.name });
    });
    return out.slice(0, 200);
  }
  function capSkill306(x) {
    if (!capObj305(x)) return null;
    var id = capId305(x.id); if (!id) return null; /* no identity = no row */
    var auto = capObj305(x.autoApply) || {};
    var r = { id: id, name: capStr305(x.name), description: capStr305(x.description),
      enabled: !!x.enabled, canEnable: !!x.canEnable, needsConfirm: !!x.needsConfirm,
      category: capStr305(x.category), tags: capStrs305(x.tags),
      tools: capSkillTools306(x.tools), boundTools: capSkillTools306(x.boundTools),
      mcp: capSkillTools306(x.mcp), references: capSkillTools306(x.references),
      autoApply: { enabled: !!auto.enabled, keywords: capStrs305(auto.keywords),
        urlPatterns: capStrs305(auto.urlPatterns),
        matchMode: capStr305(auto.matchMode) || 'any' },
      formInvalid: !!x.formInvalid, formError: capStr305(x.formError),
      permsMissing: capStrs305(x.permsMissing), contentHash: capStr305(x.contentHash),
      declaredVersion: capStr305(x.declaredVersion),
      disableModelInvocation: !!x.disableModelInvocation,
      contextFork: !!x.contextFork, hasScripts: !!x.hasScripts,
      sourceType: capStr305(x.sourceType), functionalGate: !!x.functionalGate };
    if (capObj305(x.form) && Array.isArray(x.form.fields))
      /* loop306: template/key/type/options survive — the drawer
         seeds from this same cache and launches the form from it */
      r.form = { template: capStr305(x.form.template),
        fields: x.form.fields.filter(capObj305).map(function (f) {
          var fr = { key: capStr305(f.key), label: capStr305(f.label),
            type: capStr305(f.type), required: !!f.required };
          if (Array.isArray(f.options)) fr.options = capStrs305(f.options);
          return fr; }).slice(0, 100) };
    if (capObj305(x.scan)) r.scan = { level: capStr305(x.scan.level),
      findings: (typeof x.scan.findings === 'number' && isFinite(x.scan.findings)) ? x.scan.findings : 0 };
    if (capObj305(x.perms)) r.perms = { declared: !!x.perms.declared,
      tools: capStrs305(x.perms.tools), network: capStr305(x.perms.network),
      files: capStr305(x.perms.files) };
    if (capObj305(x.testRun)) r.testRun = { passed: !!x.testRun.passed };
    if (capObj305(x.triggerEval)) r.triggerEval = { passed: !!x.triggerEval.passed };
    if ((typeof x.version === 'number' && isFinite(x.version)) || typeof x.version === 'string')
      r.version = x.version;
    return r;
  }
  function capSkills306(data) {
    if (!Array.isArray(data)) return null;
    var out = [];
    data.forEach(function (x) { var r = capSkill306(x); if (r) out.push(r); });
    if (data.length && !out.length) return null; /* all-corrupt is not an empty catalogue */
    return out.slice(0, 1000); /* loop306: 200 sliced larger catalogues unreachable */
  }
  /* loop323: bot 编辑器（v2 技能页）已批准草稿段（补 loop322
     登记边界：段只在技能抽屉，编辑器里批准件仍不可见）。
     数据与抽屉同源同响应（GET /skills 的 approvedDrafts，
     网关只投影本人 task-draft 未指派当前 bot 件），启用走
     同一网关编排 POST /skills/approved-draft-enable（风险
     确认→激活→指派，批准≠启用口径不变）。主列表数据形
     （数组）不动：已批准段按 capKey（账号+bot）旁路登记，
     不进 localStorage 缓存（冷开随技能刷新落地，预载先行
     时开页即见）；腐败段保留旧行+段内错误，不拖垮主列表，
     也不假装没有；字段缺席（旧网关）无段。文案全复用
     loop322 td322 键（15 语已齐），零新键。 */
  var ap323ByKey = {}; /* capKey -> {rows, failed, err, busyId, settledAt323} */
  var apChanged323 = {}; /* capKey -> 1：poll 主列表未变但段变了也要重绘 */
  /* loop359 approved-draft 六回执严格证明（抽屉+v2 双面
     同口径）：服务端六腿根恰键——enable {ok,enabled,skills,
     approvedDrafts}、check {ok,stage,skills,approvedDrafts}、
     content {ok,skillId,content,version}、edit {ok,edited,
     version,skills,approvedDrafts}、delete {ok,deleted,skills,
     approvedDrafts}、return {ok,returned,disabledAssignments,
     skills,approvedDrafts}；异腿字段（deleted 带进 enable
     等）/extra/error 键一律未证明。段行恰投影九键（id≤128/
     name≤200/desc≤2000/version null|整数≥1/contentHash≤12/
     两关结论布尔|null）、主列表行恰投影廿九键且嵌套形状/
     上限同 projectSkills，两表重复 id 全拒（首行冒充掩盖
     第二行矛盾态不成立）。身份钉：enable 主列表本件 active
     且 enabled、段内无本件；check/edit/return 段内本件
     （edit/return 须 draft、edit 两关已失效且段行 version
     与回执 version 等值并大于发送 expectedVersion）、
     delete 双表无本件；check/edit/delete/return 本件未指派
     当前 bot 故主列表无本件。content version 只认 null|
     整数≥1（v2 旧查 finite 浮点/负数也放行）。失败只认已
     证明形：needs_confirm 409 {error[,message]}、gate_failed
     409 恰 {error,stage∈test-run|trigger-eval}、scan_confirm
     409 恰 {ok:false,error,contentHash 1..128}、scan_blocked
     422 {error[,message]}，其余走既有通用失败文案、不触发
     确认重试/带指纹重发。未知不装成功：保行/保编辑文本，
     以服务端刷新结算。读面旧网关容忍（approvedClean322/
     apClean323）不动，本证明只管写回执。零新文案键。 */
  function bwApKeys359(j, keys359) {
    if (!j || typeof j !== 'object' || Array.isArray(j)) return false;
    var ks359 = Object.keys(j);
    if (ks359.length !== keys359.length) return false;
    for (var i359 = 0; i359 < ks359.length; i359++)
      if (keys359.indexOf(ks359[i359]) < 0) return false;
    return true;
  }
  function bwApStr359(v, max359) {
    return typeof v === 'string' && v.length <= max359;
  }
  function bwApStrs359(v, cap359, max359) {
    if (!Array.isArray(v) || v.length > cap359) return false;
    for (var i359 = 0; i359 < v.length; i359++)
      if (!bwApStr359(v[i359], max359)) return false;
    return true;
  }
  function bwApVer359(v) {
    return v === null || (Number.isInteger(v) && v >= 1);
  }
  function bwApId359(v) {
    return typeof v === 'string' && v.length >= 1 && v.length <= 128
      && !/[\u0000-\u001f\u007f]/.test(v);
  }
  function bwApRow359(d) {
    return bwApKeys359(d, ['id', 'name', 'description', 'status',
      'needsConfirm', 'version', 'contentHash', 'testRunPassed',
      'triggerEvalPassed'])
      && bwApId359(d.id) && bwApStr359(d.name, 200)
      && bwApStr359(d.description, 2000)
      && (d.status === 'draft' || d.status === 'active')
      && typeof d.needsConfirm === 'boolean' && bwApVer359(d.version)
      && bwApStr359(d.contentHash, 12)
      && (d.testRunPassed === null || typeof d.testRunPassed === 'boolean')
      && (d.triggerEvalPassed === null
        || typeof d.triggerEvalPassed === 'boolean');
  }
  function bwApSeg359(j) {
    if (!Array.isArray(j.approvedDrafts) || j.approvedDrafts.length > 500)
      return null;
    var seen359 = Object.create(null);
    for (var i359 = 0; i359 < j.approvedDrafts.length; i359++) {
      var d359 = j.approvedDrafts[i359];
      if (!bwApRow359(d359) || seen359[d359.id]) return null;
      seen359[d359.id] = 1;
    }
    return j.approvedDrafts;
  }
  function bwApForm359(f) {
    if (f === null) return true;
    if (!bwApKeys359(f, ['version', 'template', 'fields'])
        || f.version !== 1 || !bwApStr359(f.template, 2000)
        || !f.template.trim() || !Array.isArray(f.fields)
        || f.fields.length < 1 || f.fields.length > 8) return false;
    for (var i359 = 0; i359 < f.fields.length; i359++) {
      var fd359 = f.fields[i359];
      if (!fd359 || typeof fd359 !== 'object' || Array.isArray(fd359))
        return false;
      var ks359 = Object.keys(fd359);
      for (var k359 = 0; k359 < ks359.length; k359++)
        if (['key', 'label', 'type', 'required', 'options',
          'placeholder', 'maxLength', 'min', 'max']
          .indexOf(ks359[k359]) < 0) return false;
      if (!/^[a-z][a-z0-9_]{0,31}$/.test(fd359.key || '')
          || !bwApStr359(fd359.label, 60) || !fd359.label.trim()
          || !bwApStr359(fd359.type, 32) || !fd359.type
          || typeof fd359.required !== 'boolean') return false;
      if (fd359.options !== undefined
          && !bwApStrs359(fd359.options, 8, 40)) return false;
      if (fd359.placeholder !== undefined
          && !bwApStr359(fd359.placeholder, 80)) return false;
      if (fd359.maxLength !== undefined
          && !(Number.isInteger(fd359.maxLength)
            && fd359.maxLength >= 1 && fd359.maxLength <= 2000))
        return false;
      if (fd359.min !== undefined && !Number.isFinite(fd359.min))
        return false;
      if (fd359.max !== undefined && !Number.isFinite(fd359.max))
        return false;
    }
    return true;
  }
  function bwApSkillRow359(sk) {
    if (!bwApKeys359(sk, ['id', 'name', 'description', 'status',
      'enabled', 'canEnable', 'needsConfirm', 'version',
      'contentHash', 'scanLevel', 'functionalGate', 'scan', 'perms',
      'permsMissing', 'testRun', 'triggerEval', 'sourceType',
      'disableModelInvocation', 'contextFork', 'hasScripts', 'tags',
      'category', 'declaredVersion', 'owner', 'pinned', 'references',
      'autoApply', 'form', 'formInvalid', 'formError'])) return false;
    if (!bwApId359(sk.id) || !bwApStr359(sk.name, 200)
        || !bwApStr359(sk.description, 2000)
        || (sk.status !== 'draft' && sk.status !== 'active')
        || typeof sk.enabled !== 'boolean'
        || typeof sk.canEnable !== 'boolean'
        || typeof sk.needsConfirm !== 'boolean'
        || !bwApVer359(sk.version) || !bwApStr359(sk.contentHash, 12)
        || !bwApStr359(sk.scanLevel, 16)
        || typeof sk.functionalGate !== 'boolean'
        || typeof sk.permsMissing !== 'boolean'
        || !bwApStr359(sk.sourceType, 32)
        || typeof sk.disableModelInvocation !== 'boolean'
        || typeof sk.contextFork !== 'boolean'
        || typeof sk.hasScripts !== 'boolean'
        || !bwApStrs359(sk.tags, 12, 40)
        || !bwApStr359(sk.category, 60)
        || !bwApStr359(sk.declaredVersion, 40)
        || (sk.owner !== 'platform' && sk.owner !== 'assigned')
        || typeof sk.pinned !== 'boolean'
        || typeof sk.formInvalid !== 'boolean'
        || !(sk.formError === null || bwApStr359(sk.formError, 200))
        || (sk.form !== null && sk.formError !== null)
        || !bwApForm359(sk.form)) return false;
    if (!(sk.scan === null || (bwApKeys359(sk.scan,
        ['level', 'findings', 'externalRefs'])
        && bwApStr359(sk.scan.level, 16)
        && Number.isInteger(sk.scan.findings)
        && sk.scan.findings >= 0 && sk.scan.findings <= 999
        && Number.isInteger(sk.scan.externalRefs)
        && sk.scan.externalRefs >= 0 && sk.scan.externalRefs <= 999)))
      return false;
    if (!(sk.perms === null || (bwApKeys359(sk.perms,
        ['declared', 'tools', 'network', 'files'])
        && typeof sk.perms.declared === 'boolean'
        && bwApStrs359(sk.perms.tools, 20, 80)
        && bwApStr359(sk.perms.network, 300)
        && bwApStr359(sk.perms.files, 300)))) return false;
    if (!(sk.testRun === null || (bwApKeys359(sk.testRun,
        ['passed', 'mode', 'ranAt'])
        && typeof sk.testRun.passed === 'boolean'
        && bwApStr359(sk.testRun.mode, 32)
        && (sk.testRun.ranAt === null
          || Number.isFinite(sk.testRun.ranAt))))) return false;
    if (!(sk.triggerEval === null || (bwApKeys359(sk.triggerEval,
        ['passed', 'ranAt'])
        && typeof sk.triggerEval.passed === 'boolean'
        && (sk.triggerEval.ranAt === null
          || Number.isFinite(sk.triggerEval.ranAt))))) return false;
    if (!Array.isArray(sk.references) || sk.references.length > 20)
      return false;
    for (var i359 = 0; i359 < sk.references.length; i359++) {
      var rf359 = sk.references[i359];
      if (!bwApKeys359(rf359, ['name', 'sizeBytes', 'kind'])
          || !bwApStr359(rf359.name, 160)
          || !Number.isFinite(rf359.sizeBytes)
          || !bwApStr359(rf359.kind, 16)) return false;
    }
    var aa359 = sk.autoApply;
    return bwApKeys359(aa359, ['enabled', 'urlPatterns', 'keywords',
      'matchMode']) && typeof aa359.enabled === 'boolean'
      && bwApStrs359(aa359.urlPatterns, 20, 300)
      && bwApStrs359(aa359.keywords, 20, 80)
      && (aa359.matchMode === 'any' || aa359.matchMode === 'all');
  }
  function bwApSkills359(j) {
    if (!Array.isArray(j.skills) || j.skills.length > 500) return null;
    var seen359 = Object.create(null);
    for (var i359 = 0; i359 < j.skills.length; i359++) {
      var sk359 = j.skills[i359];
      if (!bwApSkillRow359(sk359) || seen359[sk359.id]) return null;
      seen359[sk359.id] = 1;
    }
    return j.skills;
  }
  function bwApReceipt359(j, leg359, rowId359, expect359) {
    if (!j || typeof j !== 'object' || Array.isArray(j)) return false;
    if (leg359 === 'content')
      return bwApKeys359(j, ['ok', 'skillId', 'content', 'version'])
        && j.ok === true && j.skillId === rowId359
        && typeof j.content === 'string' && !!j.content
        && j.content.length <= 60000 && bwApVer359(j.version);
    var seg359 = bwApSeg359(j), skills359 = bwApSkills359(j);
    if (!seg359 || !skills359) return false;
    var mine359 = null, target359 = null, i359;
    for (i359 = 0; i359 < seg359.length; i359++)
      if (seg359[i359].id === rowId359) mine359 = seg359[i359];
    for (i359 = 0; i359 < skills359.length; i359++)
      if (skills359[i359].id === rowId359) target359 = skills359[i359];
    if (leg359 === 'enable')
      return bwApKeys359(j, ['ok', 'enabled', 'skills',
        'approvedDrafts']) && j.ok === true && j.enabled === true
        && !mine359 && !!target359 && target359.enabled === true
        && target359.status === 'active';
    if (leg359 === 'check')
      return bwApKeys359(j, ['ok', 'stage', 'skills',
        'approvedDrafts']) && typeof j.ok === 'boolean'
        && (j.stage === 'passed' || j.stage === 'test-run'
          || j.stage === 'trigger-eval')
        && (j.ok === (j.stage === 'passed')) && !!mine359 && !target359
        && (j.ok
          ? (mine359.testRunPassed === true
            && mine359.triggerEvalPassed === true)
          : j.stage === 'test-run'
            ? mine359.testRunPassed === false
            : (mine359.testRunPassed === true
              && mine359.triggerEvalPassed === false));
    if (leg359 === 'edit')
      return bwApKeys359(j, ['ok', 'edited', 'version', 'skills',
        'approvedDrafts']) && j.ok === true && j.edited === true
        && Number.isInteger(j.version) && j.version >= 1
        && (!Number.isInteger(expect359) || j.version > expect359)
        && !!mine359 && !target359 && mine359.status === 'draft'
        && mine359.testRunPassed === null
        && mine359.triggerEvalPassed === null
        && mine359.version === j.version;
    if (leg359 === 'delete')
      return bwApKeys359(j, ['ok', 'deleted', 'skills',
        'approvedDrafts']) && j.ok === true && j.deleted === true
        && !mine359 && !target359;
    if (leg359 === 'return')
      return bwApKeys359(j, ['ok', 'returned',
        'disabledAssignments', 'skills', 'approvedDrafts'])
        && j.ok === true && j.returned === true
        && Number.isInteger(j.disabledAssignments)
        && j.disabledAssignments >= 0 && !!mine359 && !target359
        && mine359.status === 'draft';
    return false;
  }
  function bwApErr359(e, code359) {
    var p359 = e && e.payload;
    if (!p359 || typeof p359 !== 'object' || Array.isArray(p359)
        || p359.error !== code359) return null;
    if (code359 === 'skill_scan_confirm')
      return e.status === 409
        && bwApKeys359(p359, ['ok', 'error', 'contentHash'])
        && p359.ok === false && typeof p359.contentHash === 'string'
        && p359.contentHash.length >= 1
        && p359.contentHash.length <= 128 ? p359 : null;
    if (code359 === 'skill_gate_failed')
      return e.status === 409 && bwApKeys359(p359, ['error', 'stage'])
        && (p359.stage === 'test-run' || p359.stage === 'trigger-eval')
        ? p359 : null;
    var want359 = code359 === 'skill_needs_confirm' ? 409
      : code359 === 'skill_scan_blocked' ? 422 : 0;
    if (!want359 || e.status !== want359) return null;
    var ks359 = Object.keys(p359);
    for (var i359 = 0; i359 < ks359.length; i359++)
      if (ks359[i359] !== 'error' && ks359[i359] !== 'message')
        return null;
    if (p359.message !== undefined && !bwApStr359(p359.message, 500))
      return null;
    return p359;
  }
  function apClean323(j) {
    if (!capObj305(j)) return null;
    if (!('approvedDrafts' in j)) return undefined; /* 旧网关无此段 */
    if (!Array.isArray(j.approvedDrafts)) return null;
    var out = [], seen323 = Object.create(null);
    for (var i = 0; i < j.approvedDrafts.length; i++) {
      var d = j.approvedDrafts[i];
      if (!capObj305(d) || typeof d.id !== 'string' || !d.id || seen323[d.id]
          || typeof d.name !== 'string' || typeof d.description !== 'string'
          || (d.status !== 'draft' && d.status !== 'active')
          || typeof d.needsConfirm !== 'boolean'
          /* loop324 检查结论三态：缺席=旧网关按未跑，null=未跑，
             布尔=结论；其他形状腐败不猜敏感/通过。 */
          || (d.testRunPassed !== undefined && d.testRunPassed !== null && typeof d.testRunPassed !== 'boolean')
          || (d.triggerEvalPassed !== undefined && d.triggerEvalPassed !== null && typeof d.triggerEvalPassed !== 'boolean')) return null;
      seen323[d.id] = 1;
      out.push({ id: d.id, name: d.name, description: d.description,
        status: d.status, needsConfirm: d.needsConfirm,
        testRunPassed: typeof d.testRunPassed === 'boolean' ? d.testRunPassed : null,
        triggerEvalPassed: typeof d.triggerEvalPassed === 'boolean' ? d.triggerEvalPassed : null });
    }
    return out;
  }
  function apEntry323(bot) {
    return ap323ByKey[capKeyFor305(bot, 'skills')] || null;
  }
  function apLand323(bot, j, startedAt323) {
    var key323 = capKeyFor305(bot, 'skills');
    var prev323 = ap323ByKey[key323] || null;
    /* 启用落定后才回来的旧 GET 不许把已启用件复活回段内
       （主列表有 want overlay 守，段面靠落定时戳守）。 */
    if (prev323 && startedAt323 && prev323.settledAt323 > startedAt323)
      return undefined;
    var prevSig323 = prev323
      ? JSON.stringify([prev323.rows || null, !!prev323.failed]) : '';
    var clean323 = apClean323(j);
    if (clean323 === undefined) delete ap323ByKey[key323];
    else if (clean323 === null) {
      var bad323 = prev323 || { rows: null, err: '', busyId: null };
      bad323.failed = true; ap323ByKey[key323] = bad323;
    } else {
      var good323 = prev323 || { err: '', busyId: null };
      good323.rows = clean323; good323.failed = false;
      ap323ByKey[key323] = good323;
    }
    var now323 = ap323ByKey[key323] || null;
    var nowSig323 = now323
      ? JSON.stringify([now323.rows || null, !!now323.failed]) : '';
    if (nowSig323 !== prevSig323) apChanged323[key323] = 1;
    return clean323;
  }
  /* loop309: plugins tab (capability sheet's last tab, residual
     registered loop305-308) gets the same intake governance.
     pick() copied fields verbatim: object name/description/
     priceText painted "[object Object]", installed:"false" painted
     Installed, id-less/object-id rows stayed clickable and opened
     the market with a corrupt pluginId, duplicates counted twice,
     and the 120 slice made later catalogue rows unreachable by
     search/chips (tools/skills already cap at 1000). The market
     drawer (agent-chat) reads state:'installed'|'disabled' and
     derives price from priceCents, ignoring priceText; v2 dropped
     state and priceCents, so an installed plugin could paint its
     price and a priceCents-only row painted no price at all.
     Identity is required (no id = no row, loop306 skills rule),
     duplicates keep the first, all-corrupt is not an empty
     catalogue. Zero new i18n keys (mkTabFree already exists). */
  function capPlugin309(x) {
    if (!capObj305(x)) return null;
    var id = capId305(x.id).trim(); if (!id) return null;
    var r = { id: id, name: capStr305(x.name).trim(),
      title: capStr305(x.title).trim(),
      description: capStr305(x.description).trim(),
      category: capStr305(x.category).trim(),
      installed: x.installed === true || x.state === 'installed' || x.state === 'disabled',
      disabled: x.state === 'disabled',
      priceText: capStr305(x.priceText).trim() };
    if (typeof x.priceCents === 'number' && isFinite(x.priceCents) && x.priceCents >= 0)
      r.priceCents = Math.round(x.priceCents);
    return r;
  }
  function capPlugins309(data) {
    if (!Array.isArray(data)) return null;
    var out = [], seen309 = Object.create(null); /* id 'constructor' is a row, not a dupe */
    data.forEach(function (x) { var r = capPlugin309(x);
      if (r && !seen309[r.id]) { seen309[r.id] = 1; out.push(r); } });
    if (data.length && !out.length) return null; /* all-corrupt is not an empty catalogue */
    return out.slice(0, 1000); /* loop309: 120 sliced the catalogue unreachable */
  }
  function skillPaint306(bot) {
    if (state && botId() === bot && state.tab === 'skills') render(true);
  }
  function skillLand306(bot, j, skillId) {
    /* loop306: a full-list success body is validated before it
       touches state/cache; corrupt or target-less = failure. */
    if (!capObj305(j) || !Array.isArray(j.skills)) throw new Error('skills');
    var clean = capSkills306(j.skills);
    if (!clean || !clean.some(function (r) { return r.id === skillId; }))
      throw new Error('skills');
    capWrite('skills', clean, capKeyFor305(bot, 'skills'));
    if (state && botId() === bot) {
      state.skills = capOverlay305('skills', bot, clean);
      if (state.skill && state.skill.id === skillId && state.view !== 'editor') {
        var fresh306 = clean.filter(function (r) { return r.id === skillId; })[0];
        if (fresh306) state.skill = fresh306;
      }
    }
    return clean;
  }
  /* loop325 已批准段回执的主列表落定：段内件不在主列表里，
     skillLand306 要求目标在主列表会把检查/编辑/删除的成功
     回执误判腐败（loop324 检查流即此形：成功也报检查失败
     再靠刷新兜底）。本落定只核主列表形状本身，目标件的
     段内口径由调用方按 approvedDrafts 核。 */
  function apLandSkills325(bot, j) {
    if (!capObj305(j) || !Array.isArray(j.skills))
      throw new Error('skills');
    var clean325 = capSkills306(j.skills);
    if (!clean325) throw new Error('skills');
    capWrite('skills', clean325, capKeyFor305(bot, 'skills'));
    if (state && botId() === bot)
      state.skills = capOverlay305('skills', bot, clean325);
    return clean325;
  }
  function skillCacheSet306(bot, id, enabled) {
    var data = capCacheReadBot305(bot, 'skills');
    if (!Array.isArray(data)) return; /* never seed a one-row false catalogue */
    data.forEach(function (r) { if (r.id === id) r.enabled = enabled; });
    capWrite('skills', data, capKeyFor305(bot, 'skills'));
  }
  function skillLatest306(bot, id, fallback) {
    var rows = (state && botId() === bot && Array.isArray(state.skills))
      ? state.skills : capCacheReadBot305(bot, 'skills');
    if (Array.isArray(rows)) {
      var hit = rows.filter(function (r) { return r.id === id; })[0];
      if (hit) return !!hit.enabled;
    }
    return fallback;
  }
  function capKey(tab) { return 'bw-cap-v1:' + (window.BW_USER || 'anon') + ':' + botId() + ':' + tab; }
  function capSanitize(tab, data) {
    try {
      if (tab === 'tools') { var ct305 = capTools305(data);
        return ct305 ? (Array.isArray(data) ? ct305.tools : ct305) : null; }
      if (tab === 'skills') return capSkills306(data); /* loop306 nested sanitize */
      if (tab === 'plugins') return capPlugins309(data); /* loop309 structural sanitize */
      if (tab === 'connectors') return capConns305(data, true);
    } catch (e) { return null; }
    return null;
  }
  /* loop305: state form keeps connector host/tool names in memory;
     cache form (capSanitize) never persists them. */
  function capState305(tab, data) {
    if (tab === 'tools') return capTools305(data);
    if (tab === 'connectors') return capConns305(data, false);
    return capSanitize(tab, data);
  }
  function capRead(tab) {
    var k = capKey(tab);
    /* loopcont44: last good availability stays on cold open with
       the stale/refreshing note explaining it — downgrading 109
       rows to "unconfirmed" after 5 min read as "almost nothing
       works" and flipped counts a minute later with no word. */
    var downgrade134 = function (rec) { return rec; };
    /* loop305: stored JSON was trusted verbatim — a corrupt seed
       crashed render/header counts. Re-sanitize on read (all-junk
       = no seed) and overlay in-flight wants. */
    if (capMem[k]) { capOverlay305(tab, capBotFromKey305(k, tab), capMem[k].data); return downgrade134(capMem[k]); }
    try {
      var j = JSON.parse(localStorage.getItem(k) || 'null');
      if (j && j.data != null && typeof j.at === 'number' && j.at <= Date.now() + 60000 && Date.now() - j.at < 7 * 864e5) {
        var clean305 = capSanitize(tab, j.data);
        if (clean305 == null) return null;
        capOverlay305(tab, capBotFromKey305(k, tab), clean305);
        var rec305 = { at: j.at, data: clean305 };
        capMem[k] = rec305; capAt[tab] = j.at; return downgrade134(rec305);
      } /* loopnight49 future-at */
    } catch (e) { /* private mode / quota: memory only */ }
    return null;
  }
  function capWrite(tab, data, keyOverride) {
    var clean = capSanitize(tab, data); if (clean == null) return;
    /* loopnight48: the key was recomputed at write time — switching
       bot mid-refresh filed the old bot's snapshot under the new
       bot's key (cross-bot cache poisoning). Callers pass the key
       captured when the fetch started. */
    var rec = { at: Date.now(), data: clean }, k = keyOverride || capKey(tab);
    capOverlay305(tab, capBotFromKey305(k, tab), clean); /* loop305: cache must not resurrect a pre-toggle face */
    capMem[k] = rec; capAt[tab] = rec.at;
    try { localStorage.setItem(k, JSON.stringify(rec)); } catch (e) { try { localStorage.removeItem(k); } catch (e2) {} }
  }
  function capSwr(path) {
    var b = bridge();
    return (b && b.swrJson) ? b.swrJson(path, { ttl: 60000 }) : hj(path);
  }
  function capFetch(tab) {
    if (tab === 'tools') {
      // busyfix1: connectors refresh rides along but never gates
      // the tool rows (it was the slowest leg and held 正在读取).
      // track1: both legs ride the shared SWR cache/flight.
      var connKey = capKey('connectors');
      capSwr('/agent/hosted/mcp-connections').then(function (j) {
        if (capConns305(j, true)) capWrite('connectors', j, connKey); /* loop305 */
      }).catch(function () {});
      return capSwr(toolPrefsPath()).then(function (j) {
        var clean305 = capTools305(j); /* loop305: all-junk = load failure, seed kept */
        if (!clean305) throw new Error('tools');
        return clean305;
      });
    }
    if (tab === 'connectors') return capSwr('/agent/hosted/mcp-connections').then(function (j) {
      var clean305 = capConns305(j, false); /* loop305 */
      if (!clean305) throw new Error('conns'); return clean305;
    });
    if (tab === 'skills') {
      /* loadfix1: shared ensure flight + SWR cache with the drawer/
         editor/summary instead of a fresh ensure POST per refresh. */
      var b = bridge();
      /* loopnight80: botId() was recomputed after ensure — switching
         bot mid-refresh fetched the NEW bot's skills and filed them
         under the OLD bot's cache key (capWrite k). Capture once. */
      var skillsBot = botId();
      var skillsStart323 = Date.now(); /* loop323: 段面旧 GET 守卫 */
      var ensureP = (b && b.ensureBot) ? b.ensureBot(skillsBot, '', '').catch(function () { return null; })
        : hp('/agent/hosted/bots/ensure', { localBotId: skillsBot }).catch(function () { return null; });
      return ensureP.then(function () {
        var path = '/agent/hosted/skills?bot=' + encodeURIComponent(skillsBot);
        return (b && b.swrJson) ? b.swrJson(path, { ttl: 60000 }) : hj(path);
      }).then(function (j) { var clean306 = capSkills306(j && j.skills); if (!clean306) throw new Error('skills'); apLand323(skillsBot, j, skillsStart323); return clean306; }); /* loop306 all-junk = load failure, seed kept; loop323 已批准段同响应旁路落地，腐败段不拖垮主列表 */
    }
    /* track1: same SWR entry as the market drawer (whitelist
       sanitised there), no private cold fetch. */
    var plugBot309 = botId(); /* loop309: capture once, like skills */
    return capSwr('/agent/market/catalog?bot=' + encodeURIComponent(plugBot309))
      .then(function (j) { var clean309 = capPlugins309(j && j.rows);
        if (!clean309) throw new Error('plugins'); return clean309; }); /* loop309 all-junk = load failure, seed kept */
  }
  var capField = { tools: 'tools', connectors: 'conns', skills: 'skills', plugins: 'plugins' };
  /* loop134s: connector rows as rendered (raw payload compare
     would repaint on fields the tab never shows). */
  function sigConn134s(data) {
    data = data || {};
    return JSON.stringify([
      (data.connections || []).map(function (c) { c = c || {};
        return [c.id || '', c.name || '', c.host || '', c.origin || '',
          c.enabled ? 1 : 0, c.hostedUsable === false ? 0 : 1,
          c.lastStatus || '', c.toolCount || 0,
          Object.keys(capObj305(c.botEnables) || {}).sort().map(function (k) { /* loop305 */
            return [k, c.botEnables[k] ? 1 : 0]; }),
          (c.tools || []).map(function (x) { x = x || {};
            return [x.name || '', x.description || '']; })]; }),
      (data.bots || []).map(function (b) { b = b || {};
        return [b.localBotId || '', b.fwBotId || '']; })]);
  }
  function capRefresh(tab, poll134s) {
    var k = capKey(tab);
    var refreshBot305 = botId(); /* loop305: overlay wants for the owning bot */
    if (capFlight[k]) return capFlight[k];
    capFlight[k] = capFetch(tab).then(function (data) {
      delete capFlight[k];
      var apCh323 = tab === 'skills' && !!apChanged323[k]; /* loop323 */
      if (apCh323) delete apChanged323[k];
      /* loop309: no tab discards a refresh for a raced toggle any
         more -- tools/connectors/skills overlay in-flight wants
         (loop305/306) and plugins has no toggle, so discarding its
         landing only stranded the tab on loading/stale rows. */
      capWrite(tab, data, k);
      if (state && botId() && k === capKey(tab)) {
        var clean134s = capOverlay305(tab, refreshBot305, capState305(tab, data)); /* loop119 + loop305 sanitize/overlay */
        /* loop134s: a poll that finds the painted data unchanged
           keeps the paint (focus/scroll/search node untouched);
           a stale note or a connectors side-leg change still
           repaints. */
        if (poll134s && state.tab === tab && (!state.view || state.view === 'home')
            && state[capField[tab]] && state[capField[tab]] !== 'loading'
            && state[capField[tab]] !== 'fail'
            && !(state.stale && state.stale[tab])
            && (tab === 'connectors'
              ? sigConn134s(clean134s) === sigConn134s(state.conns)
              : JSON.stringify(clean134s) === JSON.stringify(state[capField[tab]]))
            && (tab !== 'tools'
              || sigConn134s((capRead('connectors') || {}).data) === sigConn134s(state.conns))
            && !apCh323) { /* loop323: 主列表未变但已批准段变了（抽屉刚批准）也要重绘 */
          return data;
        }
        /* loop135s: skill detail/editor/test/log froze while open
           (enabled/scan/test verdict/version/auto-apply changed
           elsewhere never landed; Use/Edit/toggle stayed live on
           the stale copy). Poll repaints the current view only
           when THIS skill's sanitised copy changed, scroll kept;
           a skill deleted elsewhere returns to the list instead
           of leaving live buttons on a dead row. Draft/focus that
           arrived mid-flight defers: list data lands, the painted
           skill and its signature stay for the next tick. */
        if (poll134s && tab === 'skills' && state.tab === 'skills'
            && state.view && state.view !== 'home' && state.skill
            && Array.isArray(clean134s)) {
          var fresh135 = clean134s.filter(function (x) { return x.id === state.skill.id; })[0];
          state.skills = clean134s;
          if (state.stale) delete state.stale[tab];
          if (!fresh135) {
            if (blocked134s()) return data;
            state.view = 'home'; state.skill = null; state._edDraft = null;
            render(true);
            return data;
          }
          if (JSON.stringify(fresh135) === JSON.stringify(state.skill)) return data;
          if (blocked134s()) return data;
          /* loop135s: an undiverged editor draft follows the new
             server copy instead of saving the old values over it */
          if (state.view === 'editor') state._edDraft = null;
          state.skill = fresh135;
          render(true);
          return data;
        }
        state[capField[tab]] = clean134s;
        if (tab === 'tools') { var c = capRead('connectors'); if (c) state.conns = c.data; }
        if (state.stale) delete state.stale[tab];
        /* loop-continue B: a background refresh repainted the whole
           sheet while the skill editor was open and wiped the
           unsaved auto-apply fields (they lived only in the DOM).
           Data still lands in state; only the home list repaints.
           Detail/editor/test/log keep their surface — the fresh
           skill copy is picked up on the next render. */
        if (tab === 'skills' && state.skill && Array.isArray(state.skills)) {
          var freshSk = state.skills.filter(function (x) { return x.id === state.skill.id; })[0];
          if (freshSk && state.view !== 'editor') state.skill = freshSk;
        }
        if (state.tab === tab && (!state.view || state.view === 'home')) render(true);
      }
      return data;
    }).catch(function (e) {
      delete capFlight[k];
      /* loopnight80: success path checked the bot key, failure did
         not — the old bot's failed refresh painted fail/stale over
         the new bot's tab. */
      if (k !== capKey(tab)) throw e;
      if (state && state.tab === tab && state[capField[tab]] && state[capField[tab]] !== 'loading') {
        var wasFail134s = !!(state.stale && state.stale[tab] === 'fail'); /* loop134s */
        state.stale = state.stale || {}; state.stale[tab] = 'fail';
        if ((!state.view || state.view === 'home') && !(poll134s && wasFail134s)) render(true); /* loop-continue B: never repaint over the editor */
      } else if (state && state.tab === tab) { state[capField[tab]] = 'fail'; if (!state.view || state.view === 'home') render(); }
      throw e;
    });
    return capFlight[k];
  }
  function capStaleNote(tab) {
    if (!state || !state.stale || !state.stale[tab]) return null;
    var when = '';
    try { /* loopcont45: date + time — a days-old cache read as today */
      var d45 = new Date(capAt[tab] || Date.now());
      var o80 = { month: 'short', day: 'numeric' }; /* loop80: last-year cache read as this year */
      if (d45.getFullYear() !== new Date().getFullYear()) o80.year = 'numeric';
      when = d45.toLocaleDateString(document.documentElement.lang || undefined, o80)
        + ' ' + d45.toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });
    } catch (e) {}
    var fail = state.stale[tab] === 'fail';
    var p = el('p', 'v2-stale', tpl(t(fail ? 'v2CachedFail' : 'v2CachedAt', fail ? 'Saved data from {time} · refresh failed' : 'Saved data from {time} · refreshing…'), { time: when }));
    if (fail) {
      var b = el('button', 'v2-stale-retry', t('aoRetry', 'Retry')); b.type = 'button';
      var staleState309 = state, staleBot309 = botId(); /* loop309: stale retry inert */
      b.addEventListener('click', function () {
        if (state === staleState309 && state.tab === tab && botId() === staleBot309) loadTab(tab, true);
      });
      p.appendChild(b);
    }
    return p;
  }
  function capPreload() {
    if (!bridge() || !botId() || document.hidden) return;
    var conn = navigator.connection || {};
    var tabs = conn.saveData || /2g/.test(conn.effectiveType || '') ? ['tools'] : ['tools', 'skills', 'plugins'];
    /* track1: preload tabs in parallel — the serial chain made
       plugins wait for tools+skills round trips; each refresh is
       flight-deduped and idle-scheduled, save-data stays 1 tab. */
    tabs.forEach(function (tab) {
      var rec = capRead(tab);
      if (rec && rec.at <= Date.now() + 60000 && Date.now() - rec.at < 5 * 6e4) return; /* loopnight49 */
      capRefresh(tab).catch(function () {});
    });
  }
  function capSchedule() {
    var run = function () { capPreload(); };
    if (window.requestIdleCallback) requestIdleCallback(run, { timeout: 4000 });
    else setTimeout(run, 1800);
  }

  var root = null, state = null, lastTrigger = null, closeTimer = 0, releaseInert = null;
  function ensureRoot() {
    if (root) return root;
    root = el('div', 'v2-ov'); root.hidden = true;
    root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', t('v2Cap', 'Capability'));
    root.addEventListener('click', function (ev) { if (ev.target === root) close(); });
    root.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Tab' || root.hidden) return;
      var f = Array.prototype.filter.call(root.querySelectorAll('button,input,textarea,select,a[href],[tabindex]'), function (e) {
        return !e.disabled && e.getAttribute('tabindex') !== '-1' && e.getClientRects().length && getComputedStyle(e).visibility === 'visible' && (!e.closest || !e.closest('[inert],[aria-hidden="true"]')); /* loop101 */
      });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    });
    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape' && root && !root.hidden && !ev.isComposing) { ev.preventDefault(); close(); }
    });
    root.addEventListener('change', function (ev) { if (ev.target && ev.target.closest && ev.target.closest('.v2-switch')) capMutateAt = Date.now(); });
    document.body.appendChild(root);
    return root;
  }
  /* loopnight96: search/filter state is per-tab and survives tab
     switches and close/reopen (market/store drawers already kept
     the query across tab/bot switches; this sheet cleared q+filter
     on every tab tap and every open, so checking connectors and
     coming back lost the tools search). The box/chips show the
     retained state; Clear filter still clears it. */
  var tabMem96 = {};
  function saveTabMem96() {
    if (state) tabMem96[state.tab] = { q: state.q, filter: state.filter, skillCat41: state.skillCat41 || 'all', pluginCat42: state.pluginCat42 || 'all', filtersOpen: !!state.filtersOpen };
  }
  function close() {
    if (searchTimer) { clearTimeout(searchTimer); searchTimer = 0; }
    if (!root || root.hidden || root.classList.contains('is-leaving')) return;
    saveTabMem96(); /* loopnight96 */
    root.classList.remove('is-open'); root.classList.add('is-leaving'); state = null;
    if (releaseInert) { releaseInert(); releaseInert = null; }
    var trig = lastTrigger; lastTrigger = null;
    closeTimer = setTimeout(function () {
      root.hidden = true; root.innerHTML = ''; root.classList.remove('is-leaving');
    }, 200);
    var back = (trig && document.contains(trig) && trig.offsetParent !== null) ? trig : document.getElementById('agInput');
    if (back && back.focus) back.focus({ preventScroll: true });
  }
  /* loopfix4: the grabber really drags now (was decoration).
     Follow finger down 1:1, release past 90px or a fast flick
     closes, otherwise snap back. Pointer-only enhancement; X,
     scrim and Esc remain the labelled exits. */
  function bindGrabber(grab, sheet) {
    var d = null;
    grab.addEventListener('pointerdown', function (e) {
      if (d) return; /* loopnight84: second finger guard (sheet.js mirror) */
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      d = { id: e.pointerId, y0: e.clientY, t0: performance.now(), dy: 0 };
      sheet.style.transition = 'none';
      if (grab.setPointerCapture) { try { grab.setPointerCapture(e.pointerId); } catch (err) {} }
    });
    grab.addEventListener('pointermove', function (e) {
      if (!d || e.pointerId !== d.id) return;
      d.dy = Math.max(0, e.clientY - d.y0);
      sheet.style.transform = 'translateY(' + d.dy + 'px)';
      if (e.cancelable) e.preventDefault();
    });
    function end(e) {
      if (!d || (e && e.pointerId !== d.id)) return;
      var dy = d.dy, dt = Math.max(1, performance.now() - d.t0);
      d = null;
      sheet.style.transition = ''; sheet.style.transform = '';
      if (dy > 90 || (dy > 32 && dy / dt > 0.5)) close();
    }
    grab.addEventListener('pointerup', end);
    /* loopnight84: cancel aborts (snap back), never commits close. */
    grab.addEventListener('pointercancel', function (e) {
      if (!d || e.pointerId !== d.id) return;
      d = null; sheet.style.transition = ''; sheet.style.transform = '';
    });
  }
  function open(tab, trigger) {
    ensureRoot();
    if (closeTimer) { clearTimeout(closeTimer); closeTimer = 0; }
    root.classList.remove('is-leaving');
    lastTrigger = trigger || (document.activeElement && document.activeElement !== document.body ? document.activeElement : null);
    var b = bridge(); if (b && b.closeAttach) b.closeAttach();
    var mem96 = tabMem96[tab || 'tools'] || {}; /* loopnight96: reopen restores this tab's search/filter */
    state = { tab: tab || 'tools', view: 'home', skill: null, tools: null, conns: null, skills: null, plugins: null, q: mem96.q || '', filter: mem96.filter || 'all', skillCat41: mem96.skillCat41 || 'all', pluginCat42: mem96.pluginCat42 || 'all', msg: '', filtersOpen: !!mem96.filtersOpen };
    root.hidden = false;
    render(); loadTab(state.tab);
    if (window.BwUi && window.BwUi.inertBackground && !releaseInert)
      releaseInert = window.BwUi.inertBackground(root);
    requestAnimationFrame(function () {
      root.classList.add('is-open');
      var x = root.querySelector('.v2-x'); if (x) x.focus({ preventScroll: true });
    });
  }
  /* Same device-local image overlay the settings entry and the
     old tool centre send (enum + boolean only, never endpoint/
     key/model). Without it this sheet counted generate/edit_image
     from the catalog while settings counted them from the device
     config — the two surfaces disagreed. */
  function toolPrefsPath() { return toolPrefsPathFor305(botId()); }
  function toolPrefsPathFor305(bot305) { /* loop305: landing drops its own bot's SWR entry */
    var q = '/agent/hosted/tool-prefs?bot=' + encodeURIComponent(bot305);
    try {
      var c = JSON.parse(localStorage.getItem((window.BwAcct && BwAcct.imgKey) ? BwAcct.imgKey() : 'bw-image-v1@anon') || '{}') || {}; /* loopnight21 per-account shard */
      var on = localStorage.getItem('bw-feat-image') !== '0';
      if (!c.model || !((c.endpoint && c.key) || c.accountRef || c.localRef)) q += '&img=none&imgOn=' + (on ? '1' : '0'); /* loop69 ref-shaped config is configured */
      else {
        q += '&img=' + (c.status === 'ready' ? 'verified' : 'configured') + '&imgOn=' + (on ? '1' : '0');
        if (c.status === 'ready' && Number(c.verifiedAt) > 0) q += '&imgAt=' + Number(c.verifiedAt);
      }
    } catch (e) { /* server degrades image rows honestly */ }
    return q;
  }
  function loadTab(tab, force) {
    if (!state) return;
    var field = capField[tab];
    var cur = state[field];
    var rec = capRead(tab);
    if (!cur || cur === 'fail') {
      if (rec) {
        state[field] = rec.data;
        if (tab === 'tools') { var c = capRead('connectors'); if (c && !state.conns) state.conns = c.data; }
        state.stale = state.stale || {}; state.stale[tab] = 'refreshing';
        render();
      } else { state[field] = 'loading'; render(); }
    } else if (force) {
      state.stale = state.stale || {}; state.stale[tab] = 'refreshing'; render(true);
    }
    if (!force && rec && rec.at <= Date.now() + 60000 && Date.now() - rec.at < 6e4 && cur && cur !== 'loading' && cur !== 'fail') return; /* loopnight49 */
    capRefresh(tab).catch(function () { /* stale/fail state already rendered */ });
  }
  function stateCard(kind, text, retry, actionLabel) {
    var c = el('div', 'v2-state is-' + kind);
    c.setAttribute('role', kind === 'error' ? 'alert' : 'status');
    if (kind === 'loading') { c.setAttribute('aria-busy', 'true'); var sk = el('div', 'v2-skel'); sk.setAttribute('aria-hidden', 'true'); sk.appendChild(el('i')); sk.appendChild(el('i')); sk.appendChild(el('i')); c.appendChild(sk); }
    c.appendChild(el('p', 'v2-state-t', text));
    if (retry) {
      var b = el('button', 'v2-btn v2-clear', actionLabel || t('aoRetry', 'Retry')); b.type = 'button'; b.setAttribute('data-key', 'state-action');
      /* loopnight90: BwUi.state parity — loading retry stays
         hidden until the 15s slow line (callers passed no retry
         at all, so a hung load spun forever with no exit), and
         the button is double-tap guarded while its action runs. */
      if (kind === 'loading') {
        b.hidden = true;
        var slow = el('p', 'v2-state-t', t('stateTimeout', 'This is taking a while — you can retry'));
        slow.hidden = true; c.appendChild(slow);
        setTimeout(function () { slow.hidden = false; b.hidden = false; }, 15000);
      }
      b.addEventListener('click', function () {
        if (b.disabled) return; b.disabled = true;
        Promise.resolve().then(retry).catch(function () {}).then(function () { b.disabled = false; });
      });
      c.appendChild(b);
    }
    return c;
  }
  function filterEmptyCard() {
    var myState309 = state, myTab309 = state && state.tab; /* loop309: stale clear inert */
    return stateCard('empty', t('v2NoMatch', 'Nothing matches this filter.'), function () {
      if (!state || state !== myState309 || state.tab !== myTab309) return;
      state.q = ''; state.filter = 'all'; state.skillCat41 = 'all'; state.pluginCat42 = 'all'; state.filtersOpen = false; render(true);
      var s = root.querySelector('.v2-search'); if (s) s.focus({ preventScroll: true });
    }, t('v2ClearFilter', 'Clear filter'));
  }
  /* loopfix2 search: IME composition must not re-render mid-
     composition (Chinese/Japanese/Korean input lost its candidate
     window when every keystroke rebuilt the sheet), typing is
     debounced 120ms, and the paint is list-only — the search node
     itself is never rebuilt, so cursor/selection survive untouched.
     Fallback full render(true) still restores selection range. */
  var searchTimer = 0;
  function bindSearch(search) {
    /* loopnight53: tools/skills searches missed the loopnight46
       keyboard attrs every other search carries. */
    search.setAttribute('enterkeyhint', 'search'); search.setAttribute('autocapitalize', 'off'); search.setAttribute('spellcheck', 'false');
    var composing = false, myState = state, myTab = state && state.tab;
    function schedule() {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        searchTimer = 0;
        if (!state || state !== myState || state.tab !== myTab || root.hidden) return;
        state._toolsCap51 = 0; /* loop115: new query, cap resets (comment claimed it, code never did) */
        if (state._paintList && document.contains(search)) state._paintList();
        else render(true);
      }, 120);
    }
    search.addEventListener('compositionstart', function () { composing = true; });
    search.addEventListener('compositionend', function () { composing = false; state.q = search.value; schedule(); });
    search.addEventListener('input', function (ev) {
      state.q = search.value;
      if (composing || ev.isComposing) return;
      schedule();
    });
    search.addEventListener('search', function () { if (!composing) { state.q = search.value; schedule(); } }); /* loopnight53: Safari clear-x */
  }
  /* loopfix2 tabs/fade: active tab is scrolled into the rail by
     rect delta (works LTR and RTL, no page scroll jump), and the
     end fade shows only when the rail can actually scroll further
     — a fitted rail or one already at its end must not fade its
     last item as if more were hidden. */
  function scrollTabIntoView(tabs) {
    var on = tabs.querySelector('.v2-tab.is-on'); if (!on) return;
    var tr = tabs.getBoundingClientRect(), or = on.getBoundingClientRect();
    if (or.left < tr.left + 4) tabs.scrollLeft += or.left - tr.left - 8;
    else if (or.right > tr.right - 4) tabs.scrollLeft += or.right - tr.right + 8;
  }
  function paintScrollFades() {
    /* occlfix1: tabs/chips/hubbar wrap instead of scrolling, so the
       end fade (which read as "cut off") is retired; clear any
       stale class from an older shell render. */
    if (!root) return;
    root.querySelectorAll('.is-fade-end').forEach(function (rail) { rail.classList.remove('is-fade-end'); });
  }
  function humanToolName(name) {
    var map = S.toolLabels || {};
    if (map[name]) return map[name];
    return S.toolStepGeneric || 'Using a tool';
  }

  /* sweepfix2: one self-drawn line-icon set (20px, stroke 1.9,
     currentColor, monochrome) for tabs and row categories. */
  var ICONS = {
    tools: '<path d="M14.7 6.3a4.6 4.6 0 0 0-6.1 6.1L3 18l3 3 5.6-5.6a4.6 4.6 0 0 0 6.1-6.1L14 13l-3-3 3.7-3.7z"/>',
    connectors: '<path d="M10 14a5 5 0 0 0 7.1 0l2.8-2.8a5 5 0 0 0-7-7.1L11.4 5.6"/><path d="M14 10a5 5 0 0 0-7.1 0L4.1 12.8a5 5 0 0 0 7 7.1l1.5-1.5"/>',
    skills: '<path d="M12 3.5l1.9 5.1 5.1 1.9-5.1 1.9L12 17.5l-1.9-5.1L5 10.5l5.1-1.9z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    plugins: '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>',
    chev: '<path d="M9 5l7 7-7 7"/>',
    back: '<path d="M15 5l-7 7 7 7"/>',
    x: '<path d="M5 5l14 14M19 5L5 19"/>',
    code: '<path d="M8 7l-5 5 5 5M16 7l5 5-5 5"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    image: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><circle cx="9" cy="10" r="1.8"/><path d="M4 17l5-4.5 3.5 3L16 12l4 3.5"/>',
    file: '<path d="M7 3.5h6L18 8.5v12H7z"/><path d="M13 3.5v5h5"/>',
    globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5S9.6 5.8 12 3.5z"/>',
    terminal: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15H17"/>',
    data: '<ellipse cx="12" cy="5.5" rx="7.5" ry="2.8"/><path d="M4.5 5.5v13c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8v-13"/><path d="M4.5 12c0 1.6 3.4 2.8 7.5 2.8s7.5-1.2 7.5-2.8"/>',
    chat: '<path d="M4 5.5h16v11H9l-5 4z"/>',
    calendar: '<rect x="3.5" y="5.5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3.5v4M16 3.5v4"/>',
    wallet: '<rect x="3.5" y="6" width="17" height="13" rx="2.5"/><path d="M3.5 10h17M16.5 15h.01"/>',
    box: '<path d="M12 3.5l8 4.5v8l-8 4.5-8-4.5V8z"/><path d="M4 8l8 4.5L20 8M12 12.5v8"/>',
    github: '<circle cx="6" cy="5" r="2.4"/><circle cx="6" cy="19" r="2.4"/><circle cx="18" cy="7" r="2.4"/><path d="M6 7.4v9.2M18 9.4c0 4.6-5.5 4.2-9 5.6"/>',
    phone: '<rect x="7" y="2.8" width="10" height="18.4" rx="2.6"/><path d="M10.5 18.6h3"/>',
    eye: '<path d="M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="3"/>',
    filter: '<path d="M4 5h16M7 12h10M10 19h4"/>'
  };
  function icon(name, cls) {
    var sp = el('span', cls || 'v2-ic');
    sp.setAttribute('aria-hidden', 'true');
    sp.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' + (ICONS[name] || ICONS.box) + '</svg>';
    return sp;
  }
  function toolIconName(tool) {
    var hay = ((tool.name || '') + ' ' + (tool.subcategory || '') + ' ' + capStrs305(tool.tags).join(' ')).toLowerCase(); /* loop305 */
    if (/github|git\b|pull-request/.test(hay)) return 'github';
    if (/phone|device|mobile/.test(hay)) return 'phone';
    if (/eye|screen|camera|watch/.test(hay)) return 'eye';
    if (/search|web|browser|fetch|url|http/.test(hay)) return 'globe';
    if (/image|photo|video|media|draw|vision/.test(hay)) return 'image';
    if (/code|shell|terminal|exec|git|dev/.test(hay)) return 'terminal';
    if (/file|doc|pdf|read|write|note/.test(hay)) return 'file';
    if (/data|db|sql|memory|knowledge|embed/.test(hay)) return 'data';
    if (/mail|message|chat|telegram|notify/.test(hay)) return 'chat';
    if (/calendar|schedule|time|remind/.test(hay)) return 'calendar';
    if (/pay|wallet|shop|order|price/.test(hay)) return 'wallet';
    return 'tools';
  }

  /* sweepfix4: capability header 6 layers -> 3 (title+count / tabs /
     search+filter). Filter chips collapsed by default; toggle shows
     the active filter word so a non-all filter is never hidden. */
  function searchFilterRow(search, chips, activeLabel) {
    var row = el('div', 'v2-sfrow');
    row.appendChild(search);
    var open = state.filtersOpen || state.filter !== 'all' || (state.skillCat41 && state.skillCat41 !== 'all') || (state.pluginCat42 && state.pluginCat42 !== 'all'); /* loopcont41/42 */
    var btn = el('button', 'v2-chip v2-filterbtn' + ((state.filter !== 'all' || (state.skillCat41 && state.skillCat41 !== 'all') || (state.pluginCat42 && state.pluginCat42 !== 'all')) ? ' is-on' : '')); /* loopcont41/42 */
    btn.type = 'button'; btn.setAttribute('data-key', 'filter-toggle');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.setAttribute('aria-label', t('v2Filter', 'Filter'));
    btn.appendChild(icon('filter', 'v2-filter-ic'));
    /* loopfix3: visible short word always (icon-only was not
       discoverable); same row, search flex shrinks — header stays
       3 layers, de/ar words are short (Filter/تصفية). */
    btn.appendChild(el('span', 'v2-filter-t', (state.filter !== 'all' && activeLabel) ? activeLabel : t('v2Filter', 'Filter')));
    btn.addEventListener('click', function () { state.filtersOpen = !open; render(true); });
    row.appendChild(btn);
    var wrap = el('div', 'v2-sfwrap');
    wrap.appendChild(row);
    if (open) wrap.appendChild(chips);
    return wrap;
  }
  /* loopfix3: one keyword+initial-disc row icon for skills,
     connectors and plugins — rows were uniform per tab and
     indistinguishable. Keyword hit = self-drawn icon, miss =
     initial disc; never an invented brand asset. */
  function rowIcon(name, extra) {
    var hay = ((name || '') + ' ' + (extra || '')).toLowerCase();
    var ic = null;
    if (/github|git\b|pull-request/.test(hay)) ic = 'github';
    else if (/research|search|竞品|研究|搜索|对照|调研/.test(hay)) ic = 'search';
    else if (/mail|gmail|inbox|邮件|邮箱/.test(hay)) ic = 'chat';
    else if (/calendar|schedule|日程|定时|提醒/.test(hay)) ic = 'calendar';
    else if (/shop|store|price|pay|wallet|商店|价格|订单|购物/.test(hay)) ic = 'wallet';
    else if (/code|dev|shell|terminal|代码|编程|开发/.test(hay)) ic = 'code';
    else if (/image|photo|video|图片|视频|绘画/.test(hay)) ic = 'image';
    else if (/file|doc|drive|文件|文档|笔记/.test(hay)) ic = 'file';
    else if (/chat|message|telegram|消息|对话/.test(hay)) ic = 'chat';
    else if (/data|db|sql|memory|knowledge|数据|记忆|知识/.test(hay)) ic = 'data';
    else if (/phone|device|mobile|手机|设备/.test(hay)) ic = 'phone';
    else if (/web|browser|globe|网页|浏览/.test(hay)) ic = 'globe';
    if (ic) return icon(ic);
    var sp = el('span', 'v2-ic v2-ic-initial', bwInitial(name));
    sp.setAttribute('aria-hidden', 'true');
    return sp;
  }
  function skillIcon(sk) {
    return rowIcon(sk.name, (sk.description || '') + ' ' + (sk.category || '') + ' ' + capStrs305(sk.tags).join(' ')); /* loop306 */
  }
  function badge(text, cls) { return el('span', 'v2-badge' + (cls ? ' ' + cls : ''), text); }
  function switchEl(on, label, onChange, disabled, key) {
    var lab = el('label', 'bw-switch v2-switch');
    var inp = document.createElement('input'); inp.type = 'checkbox'; inp.checked = !!on; inp.disabled = !!disabled;
    if (key) inp.setAttribute('data-key', key);
    inp.setAttribute('role', 'switch'); inp.setAttribute('aria-checked', on ? 'true' : 'false'); inp.setAttribute('aria-label', label);
    var tr = el('span', 'tr'); tr.appendChild(el('span', 'kn'));
    lab.appendChild(inp); lab.appendChild(tr);
    /* loopnight77: aria-checked was only set at build, so a
       toggled switch announced its old state until the rerender
       landed (and forever on the staged auto-apply switch). */
    inp.addEventListener('change', function () { inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false'); onChange(inp); });
    return lab;
  }
  function section(title) { return el('p', 'v2-sec', title); }
  /* loop-continue B: close-then-hope left a dead entry when the
     destination module/bridge method was absent — the sheet closed
     and nothing opened, silently. Check first; unavailable stays
     open with a reason. */
  function goOrStay(avail, fn) {
    if (!avail) { toast(t('v2Unavailable', 'Not available yet'), { err: true }); return; }
    close();
    setTimeout(function () {
      try { fn(); } catch (e) { toast(t('v2Unavailable', 'Not available yet'), { err: true }); }
    }, 30);
  }
  function linkRow(label, fn, avail) {
    var b = el('button', 'v2-linkrow'); b.type = 'button';
    b.appendChild(el('span', 'v2-linkrow-t', label));
    b.appendChild(icon('chev', 'v2-chev'));
    b.addEventListener('click', function () { goOrStay(avail !== false, fn); });
    return b;
  }
  function hubLinks(parent) {
    var b = bridge(); if (!b) return;
    var grid = el('div', 'v2-hubbar'); grid.setAttribute('aria-label', t('v2CapSub', ''));
    var items = [
      [t('panelWallet', 'Wallet'), function () { b.openWallet(); }, !!b.openWallet],
      [t('v2Orders', 'Orders'), function () { b.orders(); }, !!b.orders],
      /* loopfix1: Memory and Knowledge chips both opened the same
         memory sheet (documents live inside it) — two labels, one
         destination reads as a broken link. One merged chip. */
      [t('v2Memory', 'Memory') + ' · ' + t('v2Knowledge', 'Knowledge'), function () { BwPhase1.open('memory'); }, !!(window.BwPhase1 && BwPhase1.open)],
      [t('panelSched', 'Schedules'), function () { b.openSched(); }, !!b.openSched],
      [t('v2Space', 'My space'), function () { BwSpaces.open(); }, !!(window.BwSpaces && BwSpaces.open)],
      [t('v2Files', 'Files'), function () { b.openFiles(); }, !!b.openFiles],
      [t('panelSettings', 'Settings'), function () { BwP0.openSettings(); }, !!(window.BwP0 && BwP0.openSettings)],
    ];
    items.forEach(function (it, i) {
      var chip = el('button', 'v2-hubchip', it[0]); chip.type = 'button';
      chip.setAttribute('data-key', 'hub-' + i);
      chip.addEventListener('click', function () { goOrStay(it[2] !== false, it[1]); }); /* loop-continue B */
      grid.appendChild(chip);
    });
    parent.appendChild(grid);
  }

  /* ---------- tools tab ---------- */
  /* sweepfix3 badge budget: ONE badge per row, highest priority wins
     (needs setup > not connected > experimental > unconfirmed >
     locked > uses-your-API > ready). Secondary facts (locked why,
     cost class, form, auto-apply) live in detail/switch state, not
     as a badge wall. Same priority + same status words as the tool
     centre in agent-chat.js, so a state reads identically per surface. */
  /* loopcont51: same per-subcategory description table as the
     tool centre (tcD51* in i18n/chat.js, 15 langs). */
  function toolDesc51(tool) {
    /* loop56: per-tool description override, same table as the
       tool centre (tcDesc56_<tool>, 15 langs). */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc297_' + tool.name]) return S['tcDesc297_' + tool.name]; /* loop297 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc296_' + tool.name]) return S['tcDesc296_' + tool.name]; /* loop296 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc295_' + tool.name]) return S['tcDesc295_' + tool.name]; /* loop295 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc294_' + tool.name]) return S['tcDesc294_' + tool.name]; /* loop294 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc293_' + tool.name]) return S['tcDesc293_' + tool.name]; /* loop293 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc292_' + tool.name]) return S['tcDesc292_' + tool.name]; /* loop292 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc291_' + tool.name]) return S['tcDesc291_' + tool.name]; /* loop291 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc290_' + tool.name]) return S['tcDesc290_' + tool.name]; /* loop290 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc289_' + tool.name]) return S['tcDesc289_' + tool.name]; /* loop289 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc288_' + tool.name]) return S['tcDesc288_' + tool.name]; /* loop288 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc287_' + tool.name]) return S['tcDesc287_' + tool.name]; /* loop287 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc286_' + tool.name]) return S['tcDesc286_' + tool.name]; /* loop286 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc285_' + tool.name]) return S['tcDesc285_' + tool.name]; /* loop285 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc284_' + tool.name]) return S['tcDesc284_' + tool.name]; /* loop284 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc283_' + tool.name]) return S['tcDesc283_' + tool.name]; /* loop283 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc282_' + tool.name]) return S['tcDesc282_' + tool.name]; /* loop282 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc281_' + tool.name]) return S['tcDesc281_' + tool.name]; /* loop281 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc280_' + tool.name]) return S['tcDesc280_' + tool.name]; /* loop280 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc279_' + tool.name]) return S['tcDesc279_' + tool.name]; /* loop279 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc278_' + tool.name]) return S['tcDesc278_' + tool.name]; /* loop278 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc277_' + tool.name]) return S['tcDesc277_' + tool.name]; /* loop277 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc276_' + tool.name]) return S['tcDesc276_' + tool.name]; /* loop276 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc275_' + tool.name]) return S['tcDesc275_' + tool.name]; /* loop275 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc274_' + tool.name]) return S['tcDesc274_' + tool.name]; /* loop274 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc273_' + tool.name]) return S['tcDesc273_' + tool.name]; /* loop273 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc272_' + tool.name]) return S['tcDesc272_' + tool.name]; /* loop272 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc271_' + tool.name]) return S['tcDesc271_' + tool.name]; /* loop271 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc270_' + tool.name]) return S['tcDesc270_' + tool.name]; /* loop270 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc269_' + tool.name]) return S['tcDesc269_' + tool.name]; /* loop269 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc268_' + tool.name]) return S['tcDesc268_' + tool.name]; /* loop268 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc267_' + tool.name]) return S['tcDesc267_' + tool.name]; /* loop267 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc266_' + tool.name]) return S['tcDesc266_' + tool.name]; /* loop266 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc265_' + tool.name]) return S['tcDesc265_' + tool.name]; /* loop265 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc264_' + tool.name]) return S['tcDesc264_' + tool.name]; /* loop264 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc263_' + tool.name]) return S['tcDesc263_' + tool.name]; /* loop263 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc262_' + tool.name]) return S['tcDesc262_' + tool.name]; /* loop262 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc261_' + tool.name]) return S['tcDesc261_' + tool.name]; /* loop261 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc260_' + tool.name]) return S['tcDesc260_' + tool.name]; /* loop260 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc259_' + tool.name]) return S['tcDesc259_' + tool.name]; /* loop259 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc258_' + tool.name]) return S['tcDesc258_' + tool.name]; /* loop258 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc257_' + tool.name]) return S['tcDesc257_' + tool.name]; /* loop257 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc256_' + tool.name]) return S['tcDesc256_' + tool.name]; /* loop256 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc255_' + tool.name]) return S['tcDesc255_' + tool.name]; /* loop255 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc254_' + tool.name]) return S['tcDesc254_' + tool.name]; /* loop254 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc253_' + tool.name]) return S['tcDesc253_' + tool.name]; /* loop253 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc252_' + tool.name]) return S['tcDesc252_' + tool.name]; /* loop252 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc251_' + tool.name]) return S['tcDesc251_' + tool.name]; /* loop251 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc250_' + tool.name]) return S['tcDesc250_' + tool.name]; /* loop250 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc249_' + tool.name]) return S['tcDesc249_' + tool.name]; /* loop249 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc248_' + tool.name]) return S['tcDesc248_' + tool.name]; /* loop248 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc247_' + tool.name]) return S['tcDesc247_' + tool.name]; /* loop247 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc246_' + tool.name]) return S['tcDesc246_' + tool.name]; /* loop246 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc245_' + tool.name]) return S['tcDesc245_' + tool.name]; /* loop245 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc244_' + tool.name]) return S['tcDesc244_' + tool.name]; /* loop244 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc243_' + tool.name]) return S['tcDesc243_' + tool.name]; /* loop243 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc242_' + tool.name]) return S['tcDesc242_' + tool.name]; /* loop242 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc241_' + tool.name]) return S['tcDesc241_' + tool.name]; /* loop241 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc240_' + tool.name]) return S['tcDesc240_' + tool.name]; /* loop240 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc239_' + tool.name]) return S['tcDesc239_' + tool.name]; /* loop239 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc238_' + tool.name]) return S['tcDesc238_' + tool.name]; /* loop238 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc237_' + tool.name]) return S['tcDesc237_' + tool.name]; /* loop237 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc236_' + tool.name]) return S['tcDesc236_' + tool.name]; /* loop236 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc235_' + tool.name]) return S['tcDesc235_' + tool.name]; /* loop235 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc234_' + tool.name]) return S['tcDesc234_' + tool.name]; /* loop234 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc233_' + tool.name]) return S['tcDesc233_' + tool.name]; /* loop233 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc232_' + tool.name]) return S['tcDesc232_' + tool.name]; /* loop232 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc231_' + tool.name]) return S['tcDesc231_' + tool.name]; /* loop231 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc230_' + tool.name]) return S['tcDesc230_' + tool.name]; /* loop230 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc229_' + tool.name]) return S['tcDesc229_' + tool.name]; /* loop229 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc228_' + tool.name]) return S['tcDesc228_' + tool.name]; /* loop228 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc227_' + tool.name]) return S['tcDesc227_' + tool.name]; /* loop227 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc226_' + tool.name]) return S['tcDesc226_' + tool.name]; /* loop226 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc225_' + tool.name]) return S['tcDesc225_' + tool.name]; /* loop225 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc224_' + tool.name]) return S['tcDesc224_' + tool.name]; /* loop224 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc223_' + tool.name]) return S['tcDesc223_' + tool.name]; /* loop223 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc222_' + tool.name]) return S['tcDesc222_' + tool.name]; /* loop222 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc221_' + tool.name]) return S['tcDesc221_' + tool.name]; /* loop221 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc220_' + tool.name]) return S['tcDesc220_' + tool.name]; /* loop220 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc219_' + tool.name]) return S['tcDesc219_' + tool.name]; /* loop219 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc218_' + tool.name]) return S['tcDesc218_' + tool.name]; /* loop218 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc217_' + tool.name]) return S['tcDesc217_' + tool.name]; /* loop217 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc216_' + tool.name]) return S['tcDesc216_' + tool.name]; /* loop216 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc215_' + tool.name]) return S['tcDesc215_' + tool.name]; /* loop215 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc214_' + tool.name]) return S['tcDesc214_' + tool.name]; /* loop214 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc213_' + tool.name]) return S['tcDesc213_' + tool.name]; /* loop213 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc212_' + tool.name]) return S['tcDesc212_' + tool.name]; /* loop212 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc211_' + tool.name]) return S['tcDesc211_' + tool.name]; /* loop211 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc210_' + tool.name]) return S['tcDesc210_' + tool.name]; /* loop210 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc209_' + tool.name]) return S['tcDesc209_' + tool.name]; /* loop209 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc208_' + tool.name]) return S['tcDesc208_' + tool.name]; /* loop208 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc207_' + tool.name]) return S['tcDesc207_' + tool.name]; /* loop207 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc206_' + tool.name]) return S['tcDesc206_' + tool.name]; /* loop206 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc205_' + tool.name]) return S['tcDesc205_' + tool.name]; /* loop205 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc204_' + tool.name]) return S['tcDesc204_' + tool.name]; /* loop204 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc203_' + tool.name]) return S['tcDesc203_' + tool.name]; /* loop203 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc202_' + tool.name]) return S['tcDesc202_' + tool.name]; /* loop202 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc201_' + tool.name]) return S['tcDesc201_' + tool.name]; /* loop201 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc200_' + tool.name]) return S['tcDesc200_' + tool.name]; /* loop200 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc199_' + tool.name]) return S['tcDesc199_' + tool.name]; /* loop199 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc198_' + tool.name]) return S['tcDesc198_' + tool.name]; /* loop198 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc197_' + tool.name]) return S['tcDesc197_' + tool.name]; /* loop197 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc196_' + tool.name]) return S['tcDesc196_' + tool.name]; /* loop196 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc195_' + tool.name]) return S['tcDesc195_' + tool.name]; /* loop195 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc194_' + tool.name]) return S['tcDesc194_' + tool.name]; /* loop194 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc193_' + tool.name]) return S['tcDesc193_' + tool.name]; /* loop193 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc192_' + tool.name]) return S['tcDesc192_' + tool.name]; /* loop192 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc191_' + tool.name]) return S['tcDesc191_' + tool.name]; /* loop191 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc190_' + tool.name]) return S['tcDesc190_' + tool.name]; /* loop190 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc189_' + tool.name]) return S['tcDesc189_' + tool.name]; /* loop189 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc188_' + tool.name]) return S['tcDesc188_' + tool.name]; /* loop188 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc187_' + tool.name]) return S['tcDesc187_' + tool.name]; /* loop187 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc186_' + tool.name]) return S['tcDesc186_' + tool.name]; /* loop186 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc185_' + tool.name]) return S['tcDesc185_' + tool.name]; /* loop185 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc184_' + tool.name]) return S['tcDesc184_' + tool.name]; /* loop184 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc183_' + tool.name]) return S['tcDesc183_' + tool.name]; /* loop183 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc182_' + tool.name]) return S['tcDesc182_' + tool.name]; /* loop182 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc181_' + tool.name]) return S['tcDesc181_' + tool.name]; /* loop181 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc180_' + tool.name]) return S['tcDesc180_' + tool.name]; /* loop180 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc179_' + tool.name]) return S['tcDesc179_' + tool.name]; /* loop179 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc178_' + tool.name]) return S['tcDesc178_' + tool.name]; /* loop178 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc177_' + tool.name]) return S['tcDesc177_' + tool.name]; /* loop177 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc176_' + tool.name]) return S['tcDesc176_' + tool.name]; /* loop176 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc175_' + tool.name]) return S['tcDesc175_' + tool.name]; /* loop175 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc174_' + tool.name]) return S['tcDesc174_' + tool.name]; /* loop174 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc173_' + tool.name]) return S['tcDesc173_' + tool.name]; /* loop173 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc172_' + tool.name]) return S['tcDesc172_' + tool.name]; /* loop172 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc171_' + tool.name]) return S['tcDesc171_' + tool.name]; /* loop171 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc170_' + tool.name]) return S['tcDesc170_' + tool.name]; /* loop170 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc169_' + tool.name]) return S['tcDesc169_' + tool.name]; /* loop169 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc168_' + tool.name]) return S['tcDesc168_' + tool.name]; /* loop168 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc167_' + tool.name]) return S['tcDesc167_' + tool.name]; /* loop167 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc166_' + tool.name]) return S['tcDesc166_' + tool.name]; /* loop166 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc165_' + tool.name]) return S['tcDesc165_' + tool.name]; /* loop165 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc164_' + tool.name]) return S['tcDesc164_' + tool.name]; /* loop164 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc163_' + tool.name]) return S['tcDesc163_' + tool.name]; /* loop163 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc162_' + tool.name]) return S['tcDesc162_' + tool.name]; /* loop162 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc161_' + tool.name]) return S['tcDesc161_' + tool.name]; /* loop161 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc160_' + tool.name]) return S['tcDesc160_' + tool.name]; /* loop160 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc159_' + tool.name]) return S['tcDesc159_' + tool.name]; /* loop159 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc158_' + tool.name]) return S['tcDesc158_' + tool.name]; /* loop158 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc157_' + tool.name]) return S['tcDesc157_' + tool.name]; /* loop157 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc156_' + tool.name]) return S['tcDesc156_' + tool.name]; /* loop156 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc155_' + tool.name]) return S['tcDesc155_' + tool.name]; /* loop155 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc154_' + tool.name]) return S['tcDesc154_' + tool.name]; /* loop154 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc153_' + tool.name]) return S['tcDesc153_' + tool.name]; /* loop153 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc152_' + tool.name]) return S['tcDesc152_' + tool.name]; /* loop152 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc151_' + tool.name]) return S['tcDesc151_' + tool.name]; /* loop151 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc150_' + tool.name]) return S['tcDesc150_' + tool.name]; /* loop150 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc149_' + tool.name]) return S['tcDesc149_' + tool.name]; /* loop149 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc148_' + tool.name]) return S['tcDesc148_' + tool.name]; /* loop148 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc147_' + tool.name]) return S['tcDesc147_' + tool.name]; /* loop147 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc146_' + tool.name]) return S['tcDesc146_' + tool.name]; /* loop146 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc145_' + tool.name]) return S['tcDesc145_' + tool.name]; /* loop145 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc144_' + tool.name]) return S['tcDesc144_' + tool.name]; /* loop144 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc143_' + tool.name]) return S['tcDesc143_' + tool.name]; /* loop143 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc142_' + tool.name]) return S['tcDesc142_' + tool.name]; /* loop142 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc141_' + tool.name]) return S['tcDesc141_' + tool.name]; /* loop141 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc140_' + tool.name]) return S['tcDesc140_' + tool.name]; /* loop140 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc139_' + tool.name]) return S['tcDesc139_' + tool.name]; /* loop139 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc138_' + tool.name]) return S['tcDesc138_' + tool.name]; /* loop138 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc137_' + tool.name]) return S['tcDesc137_' + tool.name]; /* loop137 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc136_' + tool.name]) return S['tcDesc136_' + tool.name]; /* loop136 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc135_' + tool.name]) return S['tcDesc135_' + tool.name]; /* loop135 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc134_' + tool.name]) return S['tcDesc134_' + tool.name]; /* loop134 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc133_' + tool.name]) return S['tcDesc133_' + tool.name]; /* loop133 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc132_' + tool.name]) return S['tcDesc132_' + tool.name]; /* loop132 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc131_' + tool.name]) return S['tcDesc131_' + tool.name]; /* loop131 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc130_' + tool.name]) return S['tcDesc130_' + tool.name]; /* loop130 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc129_' + tool.name]) return S['tcDesc129_' + tool.name]; /* loop129 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc128_' + tool.name]) return S['tcDesc128_' + tool.name]; /* loop128 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc127_' + tool.name]) return S['tcDesc127_' + tool.name]; /* loop127 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc126_' + tool.name]) return S['tcDesc126_' + tool.name]; /* loop126 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc125_' + tool.name]) return S['tcDesc125_' + tool.name]; /* loop125 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc124_' + tool.name]) return S['tcDesc124_' + tool.name]; /* loop124 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc123_' + tool.name]) return S['tcDesc123_' + tool.name]; /* loop123 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc122_' + tool.name]) return S['tcDesc122_' + tool.name]; /* loop122 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc121_' + tool.name]) return S['tcDesc121_' + tool.name]; /* loop121 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc120_' + tool.name]) return S['tcDesc120_' + tool.name]; /* loop120 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc119_' + tool.name]) return S['tcDesc119_' + tool.name]; /* loop119 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc118_' + tool.name]) return S['tcDesc118_' + tool.name]; /* loop118 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc117_' + tool.name]) return S['tcDesc117_' + tool.name]; /* loop117 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc116_' + tool.name]) return S['tcDesc116_' + tool.name]; /* loop116 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc115_' + tool.name]) return S['tcDesc115_' + tool.name]; /* loop115 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc114_' + tool.name]) return S['tcDesc114_' + tool.name]; /* loop114 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc113_' + tool.name]) return S['tcDesc113_' + tool.name]; /* loop113 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc112_' + tool.name]) return S['tcDesc112_' + tool.name]; /* loop112 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc111_' + tool.name]) return S['tcDesc111_' + tool.name]; /* loop111 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc110_' + tool.name]) return S['tcDesc110_' + tool.name]; /* loop110 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc109_' + tool.name]) return S['tcDesc109_' + tool.name]; /* loop109 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc108_' + tool.name]) return S['tcDesc108_' + tool.name]; /* loop108 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc107_' + tool.name]) return S['tcDesc107_' + tool.name]; /* loop107 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc67_' + tool.name]) return S['tcDesc67_' + tool.name]; /* loop67 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc66_' + tool.name]) return S['tcDesc66_' + tool.name]; /* loop66 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc65_' + tool.name]) return S['tcDesc65_' + tool.name]; /* loop65: was missing here, v2 rows fell back to family text */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc62_' + tool.name]) return S['tcDesc62_' + tool.name]; /* loop62 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc61_' + tool.name]) return S['tcDesc61_' + tool.name]; /* loop61 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc59_' + tool.name]) return S['tcDesc59_' + tool.name]; /* loop59 */
    if (tool && tool.name && typeof S !== 'undefined' && S['tcDesc56_' + tool.name]) return S['tcDesc56_' + tool.name];
    var sub = String((tool && tool.subcategory) || '');
    if (!sub) return '';
    var key = 'tcD51' + sub.split('.').map(function (p) {
      return p ? p.charAt(0).toUpperCase() + p.slice(1) : '';
    }).join('');
    return (typeof S !== 'undefined' && S[key]) || ''; /* t() falls back to the key itself */
  }
  function toolBadge(tool) {
    var a = tool.availability;
    if (a === 'needs_config') return badge(t('tcNeedsConfig', a), 'is-warn');
    if (a === 'not_connected') return badge(t('tcNotConnected', a), 'is-warn');
    if (a === 'experimental') return badge(t('tcExperimental', a), 'is-exp');
    if (a !== 'ready' && a !== 'configured') return badge(t('tcNeedsProbe', 'Unconfirmed'), 'is-mut');
    if (tool.locked) return badge(t('tcLocked', 'Locked'), 'is-mut');
    if (tool.costClass === 'byok') return badge(t('tcByok', 'Uses your API'), 'is-cost');
    return badge(t(a === 'ready' ? 'tcReady' : 'tcConfigured', a), 'is-ok');
  }
  function renderTools(body) {
    if (state.tools === 'loading' || !state.tools) { body.appendChild(stateCard('loading', t('v2Loading', 'Loading…'), function () { loadTab('tools', true); })); return; }
    if (state.tools === 'fail') { body.appendChild(stateCard('error', t('v2LoadFail', 'Could not load'), function () { loadTab('tools', true); })); return; }
    var tools = Array.isArray(state.tools) ? state.tools : (Array.isArray(state.tools.tools) ? state.tools.tools : []); /* loopcont38 + loop305 */
    var sn = capStaleNote('tools'); if (sn) body.appendChild(sn);
    if (state.msg) body.appendChild(el('p', 'v2-msg', state.msg));
    var voice38 = (!Array.isArray(state.tools) && state.tools.voice) || null; /* loopcont38 capability report */
    if (voice38) {
      var vrow38 = el('div', 'v2-card');
      var vr38 = el('div', 'v2-row');
      vr38.appendChild(icon('chat'));
      var vm38 = el('div', 'v2-row-main');
      vm38.appendChild(el('b', 'v2-row-t', t('speakBtn', 'Read aloud') + ' · ' + t('voiceBtn', 'Voice input')));
      var vn38 = el('span', 'v2-row-nm');
      vn38.appendChild(badge(t('speakBtn', 'Read aloud') + ': ' + t(voice38.tts === 'ready' ? 'tcReady' : 'tcNeedsConfig', voice38.tts), voice38.tts === 'ready' ? 'is-ok' : 'is-warn'));
      vn38.appendChild(badge(t('voiceBtn', 'Voice input') + ': ' + t(voice38.stt === 'ready' ? 'tcReady' : 'tcNeedsConfig', voice38.stt), voice38.stt === 'ready' ? 'is-ok' : 'is-warn'));
      vm38.appendChild(vn38);
      vr38.appendChild(vm38);
      vrow38.appendChild(vr38);
      body.appendChild(vrow38);
    }
    var search = document.createElement('input');
    search.className = 'v2-search'; search.type = 'search'; search.value = state.q;
    search.placeholder = t('tcSearchPh', 'Search tools…'); search.setAttribute('aria-label', search.placeholder); search.setAttribute('data-key', 'search'); search.setAttribute('enterkeyhint', 'search'); search.setAttribute('autocapitalize', 'off'); search.spellcheck = false; search.autocomplete = 'off'; /* loopnight61: loopnight46 keyboard mirror missed v2 */
    bindSearch(search);
    var chips = el('div', 'v2-chips');
    var toolFilters = [['all', t('v2All', 'All')], ['ready', t('tcReady', 'Ready')], ['needs_config', t('tcNeedsConfig', '')], ['not_connected', t('tcNotConnected', '')], ['off', t('foOff', 'Off')]];
    toolFilters.forEach(function (c) {
      var b = el('button', 'v2-chip' + (state.filter === c[0] ? ' is-on' : ''), c[1]); b.type = 'button';
      b.setAttribute('data-key', 'filter-' + c[0]);
      b.setAttribute('aria-pressed', state.filter === c[0] ? 'true' : 'false');
      b.addEventListener('click', function () { state.filter = c[0]; state._toolsCap51 = 0; render(true); }); /* loop115 */
      chips.appendChild(b);
    });
    var activeToolFilter = toolFilters.filter(function (c) { return c[0] === state.filter; })[0];
    body.appendChild(searchFilterRow(search, chips, activeToolFilter && activeToolFilter[1]));
    /* loopcont43: local-models section sits right under search, not
       12 screens below the tool list; searching "ollama" finds it
       first instead of an empty card. */
    body.appendChild(ollamaSection42());
    var host = el('div', 'v2-listhost'); body.appendChild(host);
    state._paintList = function () { paintToolsList(host, tools); };
    state._paintList();
  }
  function paintToolsList(host, tools) {
    var rowBot305 = botId(); /* loop305: rows belong to the bot painted for */
    host.innerHTML = '';
    var q = foldSearch(state.q.trim());
    /* loopcont44: the Ollama section yields to search/filter — it
       only shows with no query, or when the query names it (then
       it is the result, and no "nothing matches" card under it). */
    var ollamaQ44 = /ollama|本地模型|bge|local model/.test(state.q.trim().toLowerCase());
    var ollamaEl44 = host.parentNode && host.parentNode.querySelector('.v2-ollama44');
    if (ollamaEl44) ollamaEl44.style.display = (!q && state.filter === 'all') || ollamaQ44 ? '' : 'none';
    var shown = tools.filter(function (tool) {
      if (state.filter === 'off' && (tool.enabled || tool.locked)) return false;
      if (state.filter === 'ready' && tool.availability !== 'ready' && tool.availability !== 'configured') return false;
      if ((state.filter === 'needs_config' || state.filter === 'not_connected') && tool.availability !== state.filter) return false;
      return !q || searchHit(tool.name + ' ' + humanToolName(tool.name) + ' ' + toolDesc51(tool) + ' ' + (tool.subcategory || '') + ' ' + (tool.category || '') + ' ' + capStrs305(tool.tags).join(' '), q); /* loop134 + loopcont51 + loop305 */
    });
    if (!shown.length) {
      if (ollamaQ44) return; /* the section above is the hit */
      host.appendChild((q || state.filter !== 'all') ? filterEmptyCard() : stateCard('empty', t('v2Empty', 'Nothing here yet.'))); /* loop108: truly empty is not a failure to retry */
      return;
    }
    /* loopcont51: stale rows say so once at the top, not only
       per-badge. */
    var staleN51 = shown.filter(function (tool) { return tool.stale; }).length;
    if (staleN51) host.appendChild(el('p', 'v2-note', tpl(t('tcStaleNote51', '{n} tools show their last checked status, which may have changed — rechecking now.'), { n: staleN51 })));
    var list = el('div', 'v2-card');
    /* loopcont51: the cap was 120 while the catalog is 125 — the
       last tools were unreachable by scrolling. Show-all expands
       in place; search/filter resets the cap via state. */
    var cap51 = state._toolsCap51 || 120;
    shown.slice(0, cap51).forEach(function (tool) {
      var needsCfg = tool.availability === 'needs_config';
      /* loop134: needs-setup is availability, not switch state —
         row/switch showed off+disabled while the tool was on and
         could not be opted out here (tool centre disagreed). */
      var row = el('div', 'v2-row' + (tool.enabled ? '' : ' is-off') + (needsCfg ? ' is-needs-config' : ''));
      row.title = tool.name;
      row.appendChild(icon(toolIconName(tool)));
      var main = el('div', 'v2-row-main');
      var human = humanToolName(tool.name);
      main.appendChild(el('b', 'v2-row-t', human));
      var desc51 = toolDesc51(tool);
      if (desc51) main.appendChild(el('small', 'v2-row-sub', desc51)); /* loopcont51 */
      var nm = el('span', 'v2-row-nm'); nm.appendChild(toolBadge(tool));
      /* loopcont51: render the server stale mark (loopcont50) —
         a stale verdict must not read as freshly checked. */
      if (tool.stale) nm.appendChild(badge(t('tcStale51', 'May be outdated'), 'is-warn'));
      main.appendChild(nm);
      /* sweepfix2: internal id/tags/subcategory stay queryable (row
         title + search), never visible copy; icon+badge carry it. */
      row.appendChild(main);
      if (!tool.locked) row.appendChild(switchEl(tool.enabled, human, function (inp) {
        /* loop305: row captures its bot at paint time (paintToolsList
           closure rowBot305); a detached row from another bot is
           inert, landings settle cache/SWR for the owning bot and
           paint/msg only on that bot's tools tab. */
        var want = inp.checked;
        if (rowBot305 !== botId()) { inp.checked = !!tool.enabled; inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false'); return; }
        var busyKey305 = rowBot305 + ':' + tool.name;
        if (toolBusy134[busyKey305]) { inp.checked = !!tool.enabled; return; }
        inp.disabled = true; tool.enabled = want; capMutateAt = Date.now();
        var attempt305 = function (isRetry305) {
          var at305 = Date.now(), token305 = {};
          var wantKey305 = 't:' + rowBot305 + ':' + tool.name;
          if (!isRetry305) { toolBusy134[busyKey305] = token305; capWantSet305(wantKey305, want, null, at305); }
          return capEnqueue305('t:' + rowBot305, function () {
            /* loop160 + loop305: a stale retry already at target
               (manual re-toggle landed meanwhile) must not flip back */
            if (isRetry305 && capLatestTool305(rowBot305, tool.name, !!tool.enabled) === want) {
              if (state && botId() === rowBot305 && state.tab === 'tools') render(true);
              return null;
            }
            toolBusy134[busyKey305] = token305;
            capWantSet305(wantKey305, want, null, at305);
            capMutateAt = Date.now(); tool.enabled = want;
            var rows305 = capStateTools305(rowBot305);
            if (rows305) rows305.forEach(function (r) { if (r.name === tool.name) r.enabled = want; });
            return hj('/agent/hosted/tool-prefs', { method: 'PUT', body: { bot: rowBot305, tool: tool.name, enabled: want } })
              .then(function (j) {
                if (!capObj305(j) || (j.disabled !== undefined && !Array.isArray(j.disabled)))
                  throw new Error('tool-prefs corrupt response'); /* loop305: corrupt success is failure */
                var disabled305 = Array.isArray(j.disabled) ? capStrs305(j.disabled) : null;
                if (toolBusy134[busyKey305] === token305) delete toolBusy134[busyKey305];
                capWantClear305(wantKey305, want, at305);
                tool.enabled = disabled305 ? disabled305.indexOf(tool.name) < 0 : want;
                var rows2_305 = capStateTools305(rowBot305);
                if (rows2_305) {
                  rows2_305.forEach(function (r) {
                    if (disabled305) { var w305 = capWant305['t:' + rowBot305 + ':' + r.name];
                      r.enabled = w305 ? w305.want : disabled305.indexOf(r.name) < 0; }
                    else if (r.name === tool.name) r.enabled = want;
                  });
                  capWrite('tools', state.tools, capKeyFor305(rowBot305, 'tools'));
                } else capCacheTool305(rowBot305, tool.name, tool.enabled, disabled305);
                var b = bridge(); if (b && b.swrDrop) b.swrDrop(toolPrefsPathFor305(rowBot305)); /* track1 + loop305 own bot */
                try { localStorage.removeItem('bw-ov-v1:' + (window.BW_USER || 'anon') + ':tool-counts:' + rowBot305); } catch (e) {}
                if (state && botId() === rowBot305 && state.tab === 'tools') {
                  state.msg = t('tcNextRun', 'Saved; next chat.'); render(true);
                }
              })
              .catch(function (e) {
                if (toolBusy134[busyKey305] === token305) delete toolBusy134[busyKey305];
                capWantClear305(wantKey305, want, at305);
                if (!capWant305[wantKey305]) { /* no newer click owns the face */
                  tool.enabled = !want;
                  var rows3_305 = capStateTools305(rowBot305);
                  if (rows3_305) {
                    rows3_305.forEach(function (r) { if (r.name === tool.name) r.enabled = !want; });
                    capWrite('tools', state.tools, capKeyFor305(rowBot305, 'tools'));
                  } else capCacheTool305(rowBot305, tool.name, !want, null);
                }
                if (state && botId() === rowBot305 && state.tab === 'tools') render(true);
                throw e;
              });
          });
        };
        attempt305(false).catch(function () { errRetry160(t('tcSwitchFail', 'Could not change it.'), function () { return attempt305(true); }); });
      }, !!toolBusy134[rowBot305 + ':' + tool.name], 'tool-' + tool.name));
      list.appendChild(row);
    });
    host.appendChild(list);
    if (shown.length > cap51) {
      host.appendChild(el('p', 'v2-note', tpl(t('v2TruncSearch', 'Showing first {n} of {m}. Search or filter to see the rest.'), { n: cap51, m: shown.length })));
      var all51 = el('button', 'v2-btn', tpl(t('tcShowAll51', 'Show all {n}'), { n: shown.length }));
      all51.type = 'button';
      all51.addEventListener('click', function () { state._toolsCap51 = shown.length; render(true); });
      host.appendChild(all51);
    }
    host.appendChild(el('p', 'v2-note', t('tcTgNote', '')));
  }

  /* ---------- connectors tab ---------- */
  /* loop119: connectors list paint (search-filtered). */
  function paintConnectorsList119(host, conns, me) {
    var rowBot305 = botId(); /* loop305 */
    host.innerHTML = '';
    var q119 = foldSearch(state.q.trim());
    var shown119 = conns.filter(function (c) {
      return !q119 || searchHit((c.name || '') + ' ' + (c.host || '') + ' ' + (c.origin || '') + ' '
        + (Array.isArray(c.tools) ? c.tools : []).map(function (x) { return ((x && x.name) || '') + ' ' + ((x && x.description) || ''); }).join(' '), q119); /* loop305 */
    });
    if (!shown119.length) { host.appendChild(filterEmptyCard()); return; }
    var list = el('div', 'v2-card');
    shown119.forEach(function (c) {
      var perOn = !(me && c.botEnables && c.botEnables[me.fwBotId] === false);
      var row = el('div', 'v2-row' + (c.enabled && perOn ? '' : ' is-off'));
      row.appendChild(rowIcon(c.name, (c.host || '') + ' ' + (Array.isArray(c.tools) ? c.tools : []).map(function (x) { return (x && x.name) || ''; }).join(' '))); /* loop305 */
      var main = el('div', 'v2-row-main');
      main.appendChild(el('b', 'v2-row-t', String(c.name || 'MCP')));
      var word, cls;
      if (!c.enabled) { word = t('tcConnDisabled', 'Disabled'); cls = 'is-mut'; }
      else if (!perOn) { word = t('tcConnOffAssistant', 'Connected · off for this assistant'); cls = 'is-mut'; }
      else if (c.hostedUsable === false) { word = t('tcConnHttp', 'Not dispatched (https only)'); cls = 'is-warn'; }
      else if (c.lastStatus === 'failed') { word = t('tcConnFailed', 'Connection failed'); cls = 'is-bad'; }
      else if (c.lastStatus !== 'connected') { word = t('tcConnUntested', 'Not tested yet'); cls = 'is-warn'; }
      else if (!(Number(c.toolCount) > 0)) { word = t('tcConnNoTools', 'Connected · no tools'); cls = 'is-warn'; }
      else { word = t('tcConnOn', 'Connected · usable by this assistant'); cls = 'is-ok'; }
      if (Number(c.toolCount) > 0) main.appendChild(el('small', 'v2-row-sub', tpl(t('v2ConnTools', '{n} tools'), { n: c.toolCount })));
      /* loopfix3: badge under the name (probe screenshot: badge +
         switch side-by-side squeezed the name to one char). */
      var nm = el('span', 'v2-row-nm'); nm.appendChild(badge(word, cls)); main.appendChild(nm);
      row.appendChild(main);
      if (me) row.appendChild(switchEl(perOn, String(c.name || 'MCP'), function (inp) {
        /* loop305: same governance as the tools face — captured bot,
           busy latch (was none: re-render resurrected an enabled
           switch and concurrent PUTs raced), per-bot serialization,
           want overlay, corrupt success = failure, cache corrected
           on failure, landings paint only own bot+tab. */
        var want = inp.checked;
        var connId160 = c.id, fw160 = me.fwBotId; /* loop160: captured identity for retry */
        if (rowBot305 !== botId() || !connId160) {
          inp.checked = !(c.botEnables && c.botEnables[fw160] === false);
          inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false'); return;
        }
        var busyKey305 = rowBot305 + ':' + connId160;
        if (connBusy305[busyKey305]) { inp.checked = !(c.botEnables && c.botEnables[fw160] === false); return; }
        inp.disabled = true; capMutateAt = Date.now();
        c.botEnables = c.botEnables || {}; c.botEnables[fw160] = want;
        var attempt305 = function (isRetry305) {
          var at305 = Date.now(), token305 = {};
          var wantKey305 = 'c:' + rowBot305 + ':' + connId160;
          if (!isRetry305) { connBusy305[busyKey305] = token305; capWantSet305(wantKey305, want, fw160, at305); }
          return capEnqueue305('c:' + rowBot305, function () {
            if (isRetry305 && capLatestConn305(rowBot305, connId160, fw160,
                !(c.botEnables && c.botEnables[fw160] === false)) === want) {
              if (state && botId() === rowBot305 && state.tab === 'connectors') render(true);
              return null;
            }
            connBusy305[busyKey305] = token305;
            capWantSet305(wantKey305, want, fw160, at305);
            capMutateAt = Date.now();
            c.botEnables = c.botEnables || {}; c.botEnables[fw160] = want;
            if (state && botId() === rowBot305 && state.conns && Array.isArray(state.conns.connections))
              state.conns.connections.forEach(function (x) {
                if (x.id === connId160) { x.botEnables = x.botEnables || {}; x.botEnables[fw160] = want; } });
            return hj('/agent/hosted/mcp-connections/' + encodeURIComponent(connId160) + '/bot-enable', { method: 'PUT', body: { fwBotId: fw160, enabled: want } })
              .then(function (j) {
                if (!capObj305(j) || (j.enabled !== undefined && typeof j.enabled !== 'boolean'))
                  throw new Error('bot-enable corrupt response'); /* loop305 */
                if (connBusy305[busyKey305] === token305) delete connBusy305[busyKey305];
                capWantClear305(wantKey305, want, at305);
                c.botEnables = c.botEnables || {}; c.botEnables[fw160] = want;
                if (state && botId() === rowBot305 && state.conns && Array.isArray(state.conns.connections)) {
                  state.conns.connections.forEach(function (x) {
                    if (x.id === connId160) { x.botEnables = x.botEnables || {}; x.botEnables[fw160] = want; } });
                  capWrite('connectors', state.conns, capKeyFor305(rowBot305, 'connectors'));
                } else capCacheConn305(rowBot305, connId160, fw160, want);
                var b = bridge(); if (b && b.swrDrop) b.swrDrop('/agent/hosted/mcp-connections'); /* track1 */
                if (state && botId() === rowBot305 && state.tab === 'connectors') {
                  state.msg = t('tcNextRun', 'Saved; next chat.'); render(true);
                }
              })
              .catch(function (e) {
                if (connBusy305[busyKey305] === token305) delete connBusy305[busyKey305];
                capWantClear305(wantKey305, want, at305);
                if (!capWant305[wantKey305]) {
                  c.botEnables = c.botEnables || {}; c.botEnables[fw160] = !want;
                  if (state && botId() === rowBot305 && state.conns && Array.isArray(state.conns.connections)) {
                    state.conns.connections.forEach(function (x) {
                      if (x.id === connId160) { x.botEnables = x.botEnables || {}; x.botEnables[fw160] = !want; } });
                    capWrite('connectors', state.conns, capKeyFor305(rowBot305, 'connectors'));
                  } else capCacheConn305(rowBot305, connId160, fw160, !want);
                }
                if (state && botId() === rowBot305 && state.tab === 'connectors') render(true);
                throw e;
              });
          });
        };
        attempt305(false).catch(function () { errRetry160(t('tcSwitchFail', 'Could not change it.'), function () { return attempt305(true); }); });
      }, !c.enabled || !c.id || !!connBusy305[rowBot305 + ':' + c.id], 'conn-' + c.id));
      list.appendChild(row);
    });
    host.appendChild(list);
  }
  function renderConnectors(body) {
    if (state.conns === 'loading' || !state.conns) { body.appendChild(stateCard('loading', t('v2Loading', 'Loading…'), function () { loadTab('connectors', true); })); return; }
    if (state.conns === 'fail') { body.appendChild(stateCard('error', t('v2LoadFail', 'Could not load'), function () { loadTab('connectors', true); })); return; }
    var conns = Array.isArray(state.conns.connections) ? state.conns.connections : []; /* loop305 */
    var sn = capStaleNote('connectors'); if (sn) body.appendChild(sn);
    if (state.msg) body.appendChild(el('p', 'v2-msg', state.msg));
    /* loopfix3: per-assistant switch inline, reusing the existing
       bot-enable endpoint; current assistant resolved through the
       payload bots map (localBotId -> fwBotId). No mapping (e.g.
       unhosted bot) = no switch, badge only — never a fake one. */
    var me = (Array.isArray(state.conns.bots) ? state.conns.bots : []).filter(function (b) { return b && b.localBotId === botId(); })[0] || null; /* loop305 */
    if (conns.length) { /* loop119: connectors search, same shape as tools/skills/plugins */
      var search119 = document.createElement('input');
      search119.className = 'v2-search'; search119.type = 'search'; search119.value = state.q;
      search119.placeholder = t('bwBrSearch', 'Search') + '…'; search119.setAttribute('aria-label', search119.placeholder);
      search119.setAttribute('data-key', 'search'); search119.setAttribute('enterkeyhint', 'search');
      search119.setAttribute('autocapitalize', 'off'); search119.spellcheck = false; search119.autocomplete = 'off';
      bindSearch(search119);
      body.appendChild(search119);
    }
    if (!conns.length) {
      /* loopcont43: empty state names what can be connected instead
         of a dead end with a meaningless retry. */
      var empty43 = el('div', 'v2-card v2-pad');
      empty43.appendChild(el('p', 'v2-note', t('tcConnNone', 'No connections yet.')));
      empty43.appendChild(el('p', 'v2-note', 'GitHub · Notion · Figma · Linear · Slack · ' + t('v2ManageConn', 'Manage in connectors')));
      body.appendChild(empty43);
    }
    else {
      var host119 = el('div', 'v2-listhost'); body.appendChild(host119);
      state._paintList = function () { paintConnectorsList119(host119, conns, me); };
      state._paintList();
    }
    /* loopcont44: Figma PAT save entry (figma_read credential).
       The token goes request -> vault only; status is a boolean,
       the value is never read back or shown. */
    var figCard44 = el('div', 'v2-card v2-pad');
    figCard44.appendChild(el('b', 'v2-row-t', t('figmaPatT44', 'Figma personal access token')));
    var figNote44 = el('p', 'v2-note', t('figmaPatOff44', 'Not saved. After saving, the assistant can read your Figma files.')); /* loopcont45 fallback: never leak the i18n key */
    figCard44.appendChild(figNote44);
    var figIn44 = document.createElement('input');
    figIn44.className = 'v2-search'; figIn44.type = 'password';
    figIn44.placeholder = t('figmaPatPh47', 'Paste Figma PAT'); /* loopcont47: short, not truncated */
    figIn44.setAttribute('aria-label', t('figmaPatT44', 'Figma personal access token'));
    figIn44.autocomplete = 'off'; figIn44.spellcheck = false;
    figIn44.setAttribute('autocapitalize', 'off'); figIn44.setAttribute('enterkeyhint', 'done'); /* loop74 */
    figCard44.appendChild(figIn44);
    var figRow44 = el('div', 'v2-chips');
    var figSave44 = el('button', 'v2-btn is-primary', t('figmaPatSave44', 'Save token')); figSave44.type = 'button';
    var figClear44 = el('button', 'v2-btn', t('figmaPatClear44', 'Clear token')); figClear44.type = 'button';
    /* loop78: a saved token hides the paste form behind Replace
       (A2A credential precedent) instead of inviting a refill;
       until the status lands the form stays hidden too, so a
       configured token never flashes a paste box. */
    var figReplace78 = el('button', 'v2-btn', t('figmaPatReplace78', 'Replace token')); figReplace78.type = 'button';
    figReplace78.setAttribute('data-figma-replace78', '');
    var figEditing78 = false;
    figRow44.appendChild(figReplace78); figRow44.appendChild(figSave44); figRow44.appendChild(figClear44);
    figCard44.appendChild(figRow44);
    var figBot307 = botId(); /* loop307: captured at paint, not click */
    var figPaint44 = function (configured) {
      figNote44.textContent = configured ? t('figmaPatOn47', 'Saved — the assistant can read your Figma files') : t('figmaPatOff44', 'Not saved. After saving, the assistant can read your Figma files.');
      figClear44.style.display = configured ? '' : 'none';
      var showForm78 = !configured || figEditing78;
      figIn44.style.display = showForm78 ? '' : 'none';
      figSave44.style.display = showForm78 ? '' : 'none';
      figReplace78.style.display = configured && !figEditing78 ? '' : 'none';
      figReplace78.setAttribute('aria-expanded', figEditing78 ? 'true' : 'false');
      figSetBusy307(!!figBusy307); /* loop307: repaint keeps the latch */
    };
    var figSetBusy307 = function (busy) {
      figIn44.disabled = busy; figSave44.disabled = busy;
      figClear44.disabled = busy; figReplace78.disabled = busy;
    };
    var figFailFace307 = function () { /* loopcont45 unknown state */
      figNote44.textContent = t('figmaPatFail45', 'Could not read the saved-token state (vault unavailable?). You can still try saving or clearing.');
      figClear44.style.display = '';
      figIn44.style.display = ''; figSave44.style.display = ''; figReplace78.style.display = 'none';
      figSetBusy307(!!figBusy307);
    };
    figPrune307(); /* loop307 */
    figCards307.push({ card: figCard44, setBusy: figSetBusy307, failFace: figFailFace307,
      settle: function (configured, keepDraft307) { figEditing78 = false; if (!keepDraft307) figIn44.value = ''; figPaint44(configured); } });
    figReplace78.addEventListener('click', function () {
      if (figBusy307 || botId() !== figBot307) return; /* loop307 */
      figEditing78 = true; figPaint44(true); figIn44.focus();
    });
    /* loop109: status read was a bare Loading line with the form
       hidden and no slow exit (loop108 registered). 15s slow line
       + retry re-running the status read; settle hides both. */
    var figSlow109 = el('button', 'v2-btn', t('aoRetry', 'Retry')); figSlow109.type = 'button';
    figSlow109.setAttribute('data-figma-slow109', ''); figSlow109.hidden = true;
    figCard44.appendChild(figSlow109);
    var figSlowT109 = 0, figStatusGen109 = 0;
    var figStatus109 = function () {
      var myGen109 = ++figStatusGen109;
      var myGen307 = figGen307; /* loop307: stale vs writes */
      if (figBusy307) figPaint44(figBusy307.want); /* loop307 want overlay */
      else figNote44.textContent = t('v2Loading', 'Loading…');
      figSlow109.hidden = true;
      clearTimeout(figSlowT109);
      figSlowT109 = setTimeout(function () {
        if (myGen109 !== figStatusGen109 || !figCard44.isConnected) return;
        figNote44.textContent = t('stateTimeout', 'This is taking a while — you can retry');
        figSlow109.hidden = false;
      }, 15000);
      hp('/agent/hosted/personal/figma-pat', { bot: figBot307, action: 'status' })
        .then(function (j) {
          if (myGen109 !== figStatusGen109) return;
          clearTimeout(figSlowT109); figSlow109.hidden = true;
          if (!figCard44.isConnected) return;
          /* loop307: a read started before a write (or landing
             mid-write) must not repaint the pre-write state;
             overlay the want / last confirmed instead. A corrupt
             body is the fail face, never a posed state. */
          if (figBusy307) { figPaint44(figBusy307.want); return; }
          if (myGen307 !== figGen307) {
            if (figKnown307 == null) figFailFace307(); else figPaint44(figKnown307);
            return;
          }
          if (!figValid307(j, null)) { figFailFace307(); return; }
          figKnown307 = j.configured;
          figPaint44(j.configured);
        })
        .catch(function () { /* loopcont45: status failure must not pose as "not configured" */
          if (myGen109 !== figStatusGen109) return;
          clearTimeout(figSlowT109); figSlow109.hidden = true;
          if (!figCard44.isConnected) return;
          if (figBusy307) { figPaint44(figBusy307.want); return; } /* loop307 */
          if (myGen307 !== figGen307 && figKnown307 != null) { figPaint44(figKnown307); return; }
          figFailFace307(); /* loop78: unknown state keeps the working form */
        });
    };
    figSlow109.addEventListener('click', function () {
      if (figBusy307 || botId() !== figBot307) return; /* loop307 */
      figStatus109();
    });
    figIn44.style.display = 'none'; figSave44.style.display = 'none';
    figClear44.style.display = 'none'; figReplace78.style.display = 'none';
    figStatus109();
    figSave44.addEventListener('click', function () {
      /* loop307: stale card (bot switched / sheet replaced) or a
         write already in flight — inert, never send under the
         new bot or race set against clear. */
      if (figBusy307 || botId() !== figBot307 || !figCard44.isConnected) return;
      /* loop77: PAT pasted quoted / Bearer … / NAME=… / <…> folds
         like every other credential face (was trim-only, stored
         with its wrapping and silently never worked). */
      var v44 = figIn44.value.replace(/[​-‍⁠﻿]/g, '').trim().replace(/^export\s+/i, '').replace(/^["']?(?:x-api-key|api[_-]?key|access[_-]?token|auth[_-]?token|token|secret|key)["']?\s*[:=]\s*/i, '').replace(/^authorization\s*:\s*/i, '').replace(/^[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]*\s*=\s*/, '').replace(/^\s*Bearer\s+/i, '').replace(/\s+/g, '').replace(/^["'`]+|["'`,;]+$/g, '');
      if (/^<[^<>]+>$/.test(v44) || /^\([^()]+\)$/.test(v44)) v44 = v44.slice(1, -1).replace(/^["'`]+|["'`,;]+$/g, '');
      if (!v44) { toast(t('figmaPatEmpty45', 'Paste a Figma PAT first'), { err: true }); figIn44.focus(); return; } /* loopcont45 */
      figBusy307 = { bot: figBot307, want: true }; figGen307++; figBusyPaint307();
      hp('/agent/hosted/personal/figma-pat', { bot: figBot307, action: 'set', credential: v44 })
        .then(function (j) {
          /* loop307: corrupt success is a failure — draft and
             face stay, never a saved face on an unconfirmed body. */
          if (!figValid307(j, true)) throw new Error(t('v2LoadFail', 'Could not load'));
          figBusy307 = null; figGen307++; figKnown307 = true;
          figPaintAll307(true); figBusyPaint307(); /* loop78: back to saved, form hidden */
          /* loopcont47: shape warning localized via warningCode;
             the server English string is only a fallback. */
          if (j.warningCode === 'figma_pat_shape' || typeof j.warning === 'string' && j.warning)
            toast(t('figmaPatWarn47', typeof j.warning === 'string' && j.warning ? j.warning : 'Saved'), { err: true, timeout: 8000, key: 'figma-pat48' });
          else toast(t('figmaPatOn47', 'Saved'), { key: 'figma-pat48' });
          if (botId() === figBot307) capRefresh('tools').catch(function () {}); /* loop307: never file under the new bot */
        })
        .catch(function (e) {
          figBusy307 = null; figGen307++; figRollback307(); figBusyPaint307();
          toast((e && e.message) || t('v2LoadFail', 'Could not load'), { err: true });
        });
    });
    /* loop74: paste token + Enter did nothing (not a form). */
    figIn44.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); figSave44.click(); }
    });
    figClear44.addEventListener('click', function () {
      if (figBusy307 || botId() !== figBot307 || !figCard44.isConnected) return; /* loop307 */
      figBusy307 = { bot: figBot307, want: false }; figGen307++; figBusyPaint307();
      hp('/agent/hosted/personal/figma-pat', { bot: figBot307, action: 'clear' })
        .then(function (j) {
          if (!figValid307(j, false)) throw new Error(t('v2LoadFail', 'Could not load')); /* loop307 */
          figBusy307 = null; figGen307++; figKnown307 = false;
          figPaintAll307(false); figBusyPaint307();
          toast(t('figmaPatCleared47', 'Figma token cleared'), { key: 'figma-pat48' }); /* loopcont47: clear confirms + replaces stale toast */
          if (botId() === figBot307) capRefresh('tools').catch(function () {}); /* loop307 */
        })
        .catch(function (e) { /* loopcont45: clear failure says why */
          figBusy307 = null; figGen307++; figRollback307(); figBusyPaint307();
          toast((e && e.message) || t('v2LoadFail', 'Could not load'), { err: true });
        });
    });
    body.appendChild(figCard44);
    if (window.BW_LINKER) {
      var go = el('button', 'v2-btn is-primary', t('v2ManageConn', 'Manage in connectors')); go.type = 'button';
      go.addEventListener('click', function () { window.location.href = window.BW_LINKER; });
      body.appendChild(go);
    }
  }

  /* ---------- skills workbench ---------- */
  function skillToggle(sk, inp, rowBot306) {
    var want = inp.checked;
    var skillBot160 = rowBot306 || botId(), skillId160 = sk.id; /* loop306: bot captured at paint, not click */
    var busyKey306 = skillBot160 + ':' + skillId160;
    var wantKey306 = 's:' + skillBot160 + ':' + skillId160;
    if (!skillId160 || botId() !== skillBot160) { /* loop306 detached row inert */
      inp.checked = !!sk.enabled;
      inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false');
      return;
    }
    if (skillBusy306[busyKey306]) { /* loop306 busy latch */
      inp.checked = skillBusy306[busyKey306].want;
      inp.setAttribute('aria-checked', inp.checked ? 'true' : 'false');
      return;
    }
    var prev306 = skillLatest306(skillBot160, skillId160, !!sk.enabled);
    var token306 = { want: want, at: Date.now(), op: 'assign' };
    skillBusy306[busyKey306] = token306;
    capWantSet305(wantKey306, want, null, token306.at);
    capMutateAt = token306.at;
    inp.disabled = true;
    var apply306 = function (val) {
      if (state && botId() === skillBot160 && Array.isArray(state.skills))
        state.skills.forEach(function (r) { if (r.id === skillId160) r.enabled = val; });
      if (state && botId() === skillBot160 && state.skill && state.skill.id === skillId160)
        state.skill.enabled = val;
    };
    apply306(want); /* loop306 optimistic face survives repaint */
    var release306 = function () {
      if (skillBusy306[busyKey306] === token306) delete skillBusy306[busyKey306];
      capWantClear305(wantKey306, want, token306.at);
    };
    /* loop160: failure was silent (switch flipped back, no word) and
       the risk confirm was consumed. Retry replays with the confirm
       already given; already-at-target is a no-op. loop306: the
       retry checks the OWNING bot's latest face, re-acquires the
       latch, and a newer click owns the row. */
    var attempt160 = function (confirm, isRetry306) {
      return capEnqueue305('s:' + skillBot160, function () {
        if (isRetry306) {
          if (skillBusy306[busyKey306] && skillBusy306[busyKey306] !== token306)
            return Promise.resolve(); /* a newer write owns this skill */
          if (skillLatest306(skillBot160, skillId160, prev306) === want) {
            release306(); skillPaint306(skillBot160); return Promise.resolve();
          }
          token306.at = Date.now();
          skillBusy306[busyKey306] = token306;
          capWantSet305(wantKey306, want, null, token306.at);
          capMutateAt = token306.at;
          apply306(want);
        }
        return hp('/agent/hosted/skills/assign', { bot: skillBot160, skillId: skillId160, enabled: want, confirm: !!confirm })
          .then(function (j) {
            var b = bridge(); if (b && b.swrDrop) b.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(skillBot160)); // loadfix1
            release306(); /* server truth lands without our overlay */
            skillLand306(skillBot160, j, skillId160); /* loop306 corrupt = failure */
            skillPaint306(skillBot160);
          });
      }).catch(function (e) {
        release306();
        if (!capWant305[wantKey306]) { /* no newer click owns the face */
          apply306(prev306);
          skillCacheSet306(skillBot160, skillId160, prev306);
        }
        skillPaint306(skillBot160);
        throw e;
      });
    };
    var fail160 = function (confirm) {
      errRetry160(t('tcSwitchFail', 'Could not change it.'), function () { return attempt160(confirm, true); });
    };
    if (want && sk.needsConfirm) { /* loopnight91: ui.js absent skipped the risk confirm */
      (window.BwUi && BwUi.confirm ? BwUi.confirm({ title: t('skillConfirmTitle', 'Enable this skill?'), body: tpl(t('skillConfirmBody', '{name}'), { name: sk.name }), confirmLabel: t('skillConfirmBtn', 'Enable') })
        : Promise.resolve(window.confirm(t('skillConfirmTitle', 'Enable this skill?') + '\n\n' + tpl(t('skillConfirmBody', '{name}'), { name: sk.name }))))
        .then(function (ok) {
          if (!ok) { /* loop306 cancel releases latch + optimistic face */
            release306(); apply306(prev306);
            inp.checked = prev306; inp.setAttribute('aria-checked', prev306 ? 'true' : 'false'); inp.disabled = false;
            skillPaint306(skillBot160);
            return;
          }
          attempt160(true, false).catch(function () { fail160(true); });
        });
    } else attempt160(false, false).catch(function () { fail160(false); });
  }
  /* loopcont41: same category rules + badges as the /skills drawer
     (agent-chat skillCategory40/skillRowEl) — the capability tab was
     the odd face out: no category chips, no badges, and its cache
     pick dropped the badge fields. Copy is single-source in
     i18n/chat.js (skCat/skBadge keys, 15 languages). Keep the category
     rules in step with the drawer. */
  function skillCategory41(sk) {
    var cats = ['document', 'code', 'web', 'media', 'productivity', 'other'];
    if (cats.indexOf(sk.category) >= 0) return sk.category;
    var hay = ((sk.name || '') + ' ' + (sk.description || '') + ' ' + capStrs305(sk.tags).join(' ')).toLowerCase(); /* loop306 */
    var rules = [
      ['document', /docx|pdf|pptx|xlsx|word|excel|document|文档|表格|幻灯/],
      ['code', /code|debug|frontend|github|编程|代码|开发/],
      ['web', /web|browser|search|weather|flight|express|place|网页|浏览|搜索|天气|航班|快递/],
      ['media', /image|video|audio|design|图片|视频|音频|设计/],
      ['productivity', /note|task|remind|calendar|笔记|任务|提醒|日历/],
    ];
    for (var i = 0; i < rules.length; i++) if (rules[i][1].test(hay)) return rules[i][0];
    return 'other';
  }
  function skillBadges41(sk) {
    var out = [];
    if (sk.disableModelInvocation) out.push(t('skBadgeUserOnly', 'Manual only'));
    if (sk.contextFork) out.push(t('skBadgeIsolated', 'Isolated'));
    if (sk.hasScripts) out.push(t('skBadgeScripts', 'Scripts · not run'));
    if (sk.sourceType === 'official-pack') out.push(t('skBadgeOfficial', 'Official'));
    return out;
  }
  /* loop118 facet predicates: one match definition for list + chips */
  function skillQueryHit118(s, q) {
    if (!q) return true;
    var plain118 = plainSkill(s);
    return searchHit(s.name + ' ' + (s.description || '') + ' ' + plain118.name + ' ' + plain118.desc, q);
  }
  function skillStateHit118(s, f) {
    if (f === 'on') return !!s.enabled;
    if (f === 'can') return !s.enabled && !!s.canEnable;
    if (f === 'form') return !!s.form;
    return true;
  }
  /* loop323 已批准草稿段（编辑器面）：卡面复用抽屉 td320/
     td322 类（纯 token、双主题同源），启用按钮 v2-btn
     48px。无件整段不渲染；腐败保留旧行+段内错误重试；
     控件捕获 state 代次+bot，关/切 bot 后旧控件全惰性。
     段独立于主列表搜索/筛选（批准件不在主列表里，藏进
     筛选等于再次消失），标题/计数/说明与主列表区分。 */
  function renderApproved323(bot) {
    var entry323 = apEntry323(bot);
    if (!entry323) return null;
    var rows323 = entry323.rows;
    if (!entry323.failed && (!rows323 || !rows323.length)) return null;
    var myState323 = state;
    var sec323 = el('div', 'td320-sec td322-sec v2-ap323');
    var hd323 = el('div', 'td320-hd');
    hd323.appendChild(el('b', 'td320-title',
      t('td322Title', 'Approved draft skills')));
    if (rows323 && rows323.length) hd323.appendChild(el('small', 'mut',
      tpl(t('td322Count', '{n} not enabled yet'), { n: rows323.length })));
    sec323.appendChild(hd323);
    sec323.appendChild(el('p', 'small mut td320-note',
      t('td322Note', 'You approved these draft skills, but they are not enabled for the current assistant yet. Once enabled, this assistant will follow their instructions in your chats; you can switch them off in the list above at any time.')));
    if (rows323) rows323.slice(0, 80).forEach(function (row323) {
      var card323 = el('div', 'td320-card');
      var top323 = el('div', 'td320-top');
      top323.appendChild(el('span', 'td320-kind', row323.name || row323.id));
      top323.appendChild(el('span', 'td320-badge td322-badge',
        t('td322Badge', 'Approved · not enabled')));
      if (row323.needsConfirm) top323.appendChild(el('span', 'td320-badge is-warn',
        t('td320Sensitive', 'Sensitive actions')));
      card323.appendChild(top323);
      if (row323.description)
        card323.appendChild(el('p', 'td320-goal', row323.description));
      /* loop324 检查结论徽标（复用 skillTest/skillTrig 键，
         纯 token 类）：未跑/通过/未通过如实呈现。 */
      var chkRow324 = el('div', 'td320-top');
      chkRow324.appendChild(el('span', 'td320-badge'
        + (row323.testRunPassed === false ? ' is-bad' : ''),
        row323.testRunPassed === true ? t('skillTestPassed', 'Test run passed')
          : row323.testRunPassed === false ? t('skillTestFailed', 'Test run failed')
          : t('skillTestNotRun', 'Test run not run yet')));
      chkRow324.appendChild(el('span', 'td320-badge'
        + (row323.triggerEvalPassed === false ? ' is-bad' : ''),
        row323.triggerEvalPassed === true ? t('skillTrigPassed', 'Trigger evaluation passed')
          : row323.triggerEvalPassed === false ? t('skillTrigFailed', 'Trigger evaluation failed')
          : t('skillTrigNotRun', 'Trigger evaluation not run yet')));
      card323.appendChild(chkRow324);
      var bar323 = el('div', 'td320-bar');
      var chkBtn324 = el('button', 'v2-btn td322-enable',
        t('skillCheckRun', 'Run checks (dry run)'));
      chkBtn324.disabled = !!entry323.busyId;
      chkBtn324.setAttribute('data-key', 'ap324-check-' + row323.id);
      chkBtn324.addEventListener('click', function () {
        if (state !== myState323 || botId() !== bot || chkBtn324.disabled) return;
        checkApproved324(bot, row323, myState323);
      });
      bar323.appendChild(chkBtn324);
      var btn323 = el('button', 'v2-btn td322-enable',
        t('td322Enable', 'Enable for this assistant'));
      btn323.disabled = !!entry323.busyId;
      btn323.setAttribute('data-key', 'ap323-' + row323.id);
      btn323.addEventListener('click', function () {
        if (state !== myState323 || botId() !== bot || btn323.disabled) return;
        enableApproved323(bot, row323, myState323);
      });
      bar323.appendChild(btn323);
      /* loop326 退回草稿钮：仅 active 残态件（draft 件走
         编辑/删除），48px 同 td322-enable。 */
      if (row323.status === 'active') {
        var retBtn326 = el('button', 'v2-btn td322-enable',
          t('td326Return', 'Return to draft'));
        retBtn326.disabled = !!entry323.busyId;
        retBtn326.setAttribute('data-key', 'ap326-ret-' + row323.id);
        retBtn326.addEventListener('click', function () {
          if (state !== myState323 || botId() !== bot || retBtn326.disabled) return;
          returnApproved326(bot, row323, myState323);
        });
        bar323.appendChild(retBtn326);
      }
      /* loop325 编辑/删除钮：仅 draft 件（active 残态不出，
         网关同口径），48px 同 td322-enable。 */
      if (row323.status === 'draft') {
        var editBtn325 = el('button', 'v2-btn td322-enable',
          entry323.editId325 === row323.id
            ? t('cancelB', 'Cancel') : t('editB', 'Edit'));
        editBtn325.disabled = !!entry323.busyId;
        editBtn325.setAttribute('data-key', 'ap325-edit-' + row323.id);
        editBtn325.addEventListener('click', function () {
          if (state !== myState323 || botId() !== bot || editBtn325.disabled) return;
          openEditApproved325(bot, row323, myState323);
        });
        bar323.appendChild(editBtn325);
        var delBtn325 = el('button', 'v2-btn td322-enable',
          t('td320Delete', 'Delete draft'));
        delBtn325.disabled = !!entry323.busyId;
        delBtn325.setAttribute('data-key', 'ap325-del-' + row323.id);
        delBtn325.addEventListener('click', function () {
          if (state !== myState323 || botId() !== bot || delBtn325.disabled) return;
          deleteApproved325(bot, row323, myState323);
        });
        bar323.appendChild(delBtn325);
      }
      card323.appendChild(bar323);
      /* loop325 编辑器：正文经 textarea.value 出入，输入即
         同步 entry 状态、重绘不丢文本。 */
      if (row323.status === 'draft' && entry323.editId325 === row323.id) {
        var ta325 = document.createElement('textarea');
        ta325.className = 'skill-auto-in td325-edit';
        ta325.value = entry323.editText325 || '';
        ta325.disabled = !!entry323.busyId;
        ta325.setAttribute('aria-label', t('editB', 'Edit'));
        ta325.setAttribute('data-key', 'ap325-ta-' + row323.id);
        ta325.addEventListener('input', function () {
          entry323.editText325 = ta325.value;
        });
        card323.appendChild(ta325);
        var saveBar325 = el('div', 'td320-bar');
        var saveBtn325 = el('button', 'v2-btn td322-enable',
          t('saveB', 'Save'));
        saveBtn325.disabled = !!entry323.busyId;
        saveBtn325.setAttribute('data-key', 'ap325-save-' + row323.id);
        saveBtn325.addEventListener('click', function () {
          if (state !== myState323 || botId() !== bot || saveBtn325.disabled) return;
          entry323.editText325 = ta325.value;
          saveEditApproved325(bot, row323, myState323);
        });
        saveBar325.appendChild(saveBtn325);
        card323.appendChild(saveBar325);
      }
      sec323.appendChild(card323);
    });
    if (rows323 && rows323.length > 80)
      sec323.appendChild(el('p', 'v2-note',
        tpl(t('v2TruncSearch', 'Showing first {n} of {m}. Search or filter to see the rest.'),
          { n: 80, m: rows323.length })));
    if (entry323.failed) sec323.appendChild(stateCard('error',
      t('td322LoadFailed', 'Could not load approved draft skills.'),
      function () {
        if (state === myState323 && botId() === bot) loadTab('skills', true);
      }));
    if (entry323.err) {
      var err323 = el('p', 'small td320-err', entry323.err);
      err323.setAttribute('role', 'alert');
      sec323.appendChild(err323);
    }
    return sec323;
  }
  /* loop324 启用前检查流（编辑器面）：只跑试跑+触发评测
     不启用；回执须 ok/stage/段内本件结论三态口径一致才
     采信，腐败回执不假过、行保留。治理同启用流（忙闩+
     按 bot 串行+代次/bot 捕获）。 */
  function checkApproved324(bot, row324, myState324) {
    var entry324 = apEntry323(bot);
    if (!entry324 || entry324.busyId) return;
    var busyKey324 = bot + ':' + row324.id;
    if (skillBusy306[busyKey324]) return;
    var token324 = { want: false, at: Date.now(), op: 'approved-check324' };
    entry324.busyId = row324.id; entry324.err = '';
    skillBusy306[busyKey324] = token324;
    capMutateAt = token324.at;
    var release324 = function () {
      if (skillBusy306[busyKey324] === token324) delete skillBusy306[busyKey324];
      if (entry324.busyId === row324.id) entry324.busyId = null;
    };
    var paint324 = function () {
      if (state === myState324 && botId() === bot && state.tab === 'skills'
          && (!state.view || state.view === 'home')) render(true);
    };
    paint324();
    capEnqueue305('s:' + bot, function () {
      return hp('/agent/hosted/skills/approved-draft-check',
        { bot: bot, skillId: row324.id }).then(function (j) {
        var freshSkills324 = capSkills306(j && j.skills);
        var freshAp324 = apClean323(j);
        var mine324 = Array.isArray(freshAp324)
          ? freshAp324.filter(function (d) { return d.id === row324.id; })[0] : null;
        var good324 = bwApReceipt359(j, 'check', row324.id)
          && !!freshSkills324 && !!mine324; /* loop359 */
        if (!good324) throw new Error('approved324-check-corrupt');
        var b324 = bridge();
        if (b324 && b324.swrDrop)
          b324.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(bot));
        entry324.rows = freshAp324; entry324.failed = false;
        release324();
        apLandSkills325(bot, j); /* loop325 段内件不在主列表 */
        if (j.ok) {
          entry324.err = '';
          if (botId() === bot)
            toast(t('skillTestPassed', 'Test run passed') + ' · '
              + t('skillTrigPassed', 'Trigger evaluation passed'));
        } else {
          entry324.err = t('skillGateFailed',
            "This skill didn't pass its checks, so it stays off.");
        }
        paint324();
      });
    }).catch(function () {
      release324();
      entry324.err = t('skillCheckFailed', 'Checks could not run. Please try again.');
      paint324();
      if (state === myState324 && botId() === bot && state.tab === 'skills')
        loadTab('skills', true); /* 状态以服务端为准 */
    });
  }
  /* loop323 启用流：与抽屉同口径——needsConfirm 先确认
     （取消不发请求）、服务端 409 需确认时确认后重试一次、
     腐败成功回执不假成功（须 ok+enabled 真值、新主列表真
     含本件已启用、段内不再含本件）、失败行保留+段内错误
     +刷新以服务端为准。写面治理同 loop306：skillBusy306
     忙闩（poll/开关同闩）、capEnqueue305 按 bot 串行、
     落定经 skillLand306 进主列表开关面。 */
  function enableApproved323(bot, row323, myState323) {
    var entry323 = apEntry323(bot);
    if (!entry323 || entry323.busyId) return;
    var busyKey323 = bot + ':' + row323.id;
    if (skillBusy306[busyKey323]) return;
    var token323 = { want: true, at: Date.now(), op: 'approved323' };
    var confirm323 = false;
    entry323.busyId = row323.id; entry323.err = '';
    skillBusy306[busyKey323] = token323;
    capMutateAt = token323.at;
    var release323 = function (settled323) {
      if (skillBusy306[busyKey323] === token323) delete skillBusy306[busyKey323];
      if (entry323.busyId === row323.id) entry323.busyId = null;
      if (settled323) entry323.settledAt323 = Date.now();
    };
    var paint323 = function () {
      if (state === myState323 && botId() === bot && state.tab === 'skills'
          && (!state.view || state.view === 'home')) render(true);
    };
    var ask323 = function () {
      var body323 = tpl(t('td322ConfirmBody',
        '{name} is a draft skill you approved and it includes actions that need your confirmation. Confirming enables it for the current assistant, which will then follow its instructions in your chats.'),
        { name: row323.name || row323.id });
      return (window.BwUi && BwUi.confirm
        ? BwUi.confirm({ title: t('skillConfirmTitle', 'Enable this skill?'),
            body: body323,
            confirmLabel: t('td322Enable', 'Enable for this assistant') })
        : Promise.resolve(window.confirm(
            t('skillConfirmTitle', 'Enable this skill?') + '\n\n' + body323)));
    };
    var post323 = function () {
      return capEnqueue305('s:' + bot, function () {
        var req323 = { bot: bot, skillId: row323.id };
        if (confirm323) req323.confirm = true;
        return hp('/agent/hosted/skills/approved-draft-enable', req323)
          .then(function (j) {
            var freshSkills323 = capSkills306(j && j.skills);
            var freshAp323 = apClean323(j);
            var good323 = bwApReceipt359(j, 'enable', row323.id)
              && !!freshSkills323 && Array.isArray(freshAp323); /* loop359 */
            if (!good323) throw new Error('approved323-corrupt');
            var b323 = bridge();
            if (b323 && b323.swrDrop)
              b323.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(bot));
            entry323.rows = freshAp323; entry323.failed = false; entry323.err = '';
            release323(true);
            skillLand306(bot, j, row323.id);
            if (botId() === bot)
              toast(t('td322Enabled', 'Enabled for this assistant.'));
            paint323();
          });
      });
    };
    paint323(); /* 忙面先行，确认弹窗期间按钮已禁用 */
    /* 确认面同步抛错也走失败面释放忙闩，不卡死段面。 */
    var pre323 = row323.needsConfirm
      ? Promise.resolve().then(ask323) : Promise.resolve(true);
    pre323.then(function (ok323) {
      if (!ok323) { release323(false); paint323(); return null; }
      if (row323.needsConfirm) confirm323 = true;
      return post323().catch(function (e323) {
        if (confirm323 || !bwApErr359(e323, 'skill_needs_confirm'))
          throw e323; /* loop359 */
        /* 行面 needsConfirm 过期（服务端 409）：确认后重试一次，
           不把确认缺失报成启用失败。 */
        return ask323().then(function (ok2_323) {
          if (!ok2_323) { release323(false); paint323(); return null; }
          confirm323 = true;
          return post323();
        });
      });
    }).catch(function (e323) {
      release323(true);
      /* loop324 检查不过明示 gate 失败，不与普通失败混报。 */
      entry323.err = bwApErr359(e323, 'skill_gate_failed') /* loop359 */
        ? t('skillGateFailed', "This skill didn't pass its checks, so it stays off.")
        : t('td322EnableFailed',
          'Enabling failed — it is still not enabled. You can try again.');
      paint323();
      if (state === myState323 && botId() === bot && state.tab === 'skills')
        loadTab('skills', true); /* 状态以服务端为准（中途残态如实呈现） */
    });
  }
  /* loop325 检查失败件编辑/删除流（编辑器面）：口径与抽屉
     同源——仅 draft 件、保存新版本重扫描旧结论失效、扫描
     warn 确认带指纹重发、block 明示、回执段内/主列表一致
     才采信。治理同检查流（忙闩+按 bot 串行+代次/bot 捕
     获），落定走 apLandSkills325（段内件不在主列表）。 */
  function apConfirm325(title325, body325, label325) {
    return (window.BwUi && window.BwUi.confirm
      ? window.BwUi.confirm({ title: title325, body: body325,
          confirmLabel: label325, danger: true })
      : Promise.resolve(window.confirm(title325 + '\n\n' + body325)));
  }
  function apFlow325(bot, row325, myState325, run325, failMsg325) {
    var entry325 = apEntry323(bot);
    if (!entry325 || entry325.busyId) return;
    var busyKey325 = bot + ':' + row325.id;
    if (skillBusy306[busyKey325]) return;
    var token325 = { want: false, at: Date.now(), op: 'approved325' };
    entry325.busyId = row325.id; entry325.err = '';
    skillBusy306[busyKey325] = token325;
    capMutateAt = token325.at;
    var release325 = function (settled325) {
      if (skillBusy306[busyKey325] === token325) delete skillBusy306[busyKey325];
      if (entry325.busyId === row325.id) entry325.busyId = null;
      if (settled325) entry325.settledAt323 = Date.now();
    };
    var paint325 = function () {
      if (state === myState325 && botId() === bot && state.tab === 'skills'
          && (!state.view || state.view === 'home')) render(true);
    };
    paint325();
    Promise.resolve().then(function () {
      return run325(entry325, release325, paint325);
    }).catch(function (e325) {
      release325(false);
      entry325.err = bwApErr359(e325, 'skill_scan_blocked') /* loop359 */
        ? t('td325SaveBlocked',
          'This text cannot be saved because the safety scan blocked it. Remove the blocked content and try again.')
        : (failMsg325 || t('extSaveFailed', "Couldn't save. Please try again."));
      paint325();
      if (state === myState325 && botId() === bot && state.tab === 'skills')
        loadTab('skills', true); /* 状态以服务端为准 */
    });
  }
  function openEditApproved325(bot, row325, myState325) {
    var entry325 = apEntry323(bot);
    if (!entry325 || row325.status !== 'draft') return;
    if (entry325.editId325 === row325.id) {
      entry325.editId325 = null; entry325.editText325 = '';
      entry325.editVersion325 = null;
      if (state === myState325 && botId() === bot) render(true);
      return;
    }
    apFlow325(bot, row325, myState325, function (entry, release, paint) {
      return capEnqueue305('s:' + bot, function () {
        return hp('/agent/hosted/skills/approved-draft-content',
          { bot: bot, skillId: row325.id }).then(function (j) {
          var good325 = bwApReceipt359(j, 'content', row325.id);
          /* loop359 */
          if (!good325) throw new Error('approved325-content-corrupt');
          entry.editId325 = row325.id;
          entry.editText325 = j.content;
          entry.editVersion325 = j.version;
          release(false);
          paint();
        });
      });
    }, t('td320LoadFailed', 'Could not load the draft.'));
  }
  function saveEditApproved325(bot, row325, myState325) {
    var entry325 = apEntry323(bot);
    if (!entry325 || entry325.editId325 !== row325.id) return;
    var text325 = entry325.editText325;
    if (typeof text325 !== 'string' || !text325.trim()
        || text325.length > 60000) {
      entry325.err = t('extSaveFailed', "Couldn't save. Please try again.");
      if (state === myState325 && botId() === bot) render(true);
      return;
    }
    apFlow325(bot, row325, myState325, function (entry, release, paint) {
      var post325 = function (scanHash325) {
        return capEnqueue305('s:' + bot, function () {
          var req325 = { bot: bot, skillId: row325.id, content: text325 };
          if (Number.isInteger(entry.editVersion325))
            req325.expectedVersion = entry.editVersion325; /* loop359 */
          if (scanHash325)
            req325.scanConfirm = { confirmed: true, contentHash: scanHash325 };
          return hp('/agent/hosted/skills/approved-draft-edit', req325)
            .then(function (j) {
              var freshAp325 = apClean323(j);
              var mine325 = Array.isArray(freshAp325)
                ? freshAp325.filter(function (d) { return d.id === row325.id; })[0]
                : null;
              var good325 = bwApReceipt359(j, 'edit', row325.id,
                  entry.editVersion325) && !!mine325; /* loop359 */
              if (!good325) throw new Error('approved325-edit-corrupt');
              var b325 = bridge();
              if (b325 && b325.swrDrop)
                b325.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(bot));
              entry.rows = freshAp325; entry.failed = false; entry.err = '';
              entry.editId325 = null; entry.editText325 = '';
              entry.editVersion325 = null;
              release(true);
              apLandSkills325(bot, j);
              if (botId() === bot) toast(t('extSaved', 'Saved.'));
              paint();
            });
        });
      };
      return post325(null).catch(function (e325) {
        var scanErr359 = bwApErr359(e325, 'skill_scan_confirm');
        if (!scanErr359) throw e325; /* loop359 */
        var hash325 = scanErr359.contentHash;
        return apConfirm325(
          t('td320Sensitive', 'Sensitive actions'),
          t('td325ScanConfirmBody',
            'The edited text includes actions that need your confirmation. Save it as a draft anyway? It will not be enabled, and its checks must be run again.'),
          t('saveB', 'Save')).then(function (ok325) {
          if (!ok325) { release(false); paint(); return null; }
          return post325(hash325);
        });
      });
    });
  }
  function deleteApproved325(bot, row325, myState325) {
    if (row325.status !== 'draft') return;
    apConfirm325(
      t('td320Delete', 'Delete draft'),
      tpl(t('td325DeleteBody',
        '{name} will be deleted. This cannot be undone.'),
        { name: row325.name || row325.id }),
      t('td320Delete', 'Delete draft')).then(function (ok325) {
      if (!ok325 || state !== myState325 || botId() !== bot) return;
      apFlow325(bot, row325, myState325, function (entry, release, paint) {
        return capEnqueue305('s:' + bot, function () {
          return hp('/agent/hosted/skills/approved-draft-delete',
            { bot: bot, skillId: row325.id }).then(function (j) {
            var freshAp325 = apClean323(j);
            var freshSkills325 = capSkills306(j && j.skills);
            var good325 = bwApReceipt359(j, 'delete', row325.id)
              && Array.isArray(freshAp325) && !!freshSkills325;
            /* loop359 */
            if (!good325) throw new Error('approved325-delete-corrupt');
            var b325 = bridge();
            if (b325 && b325.swrDrop)
              b325.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(bot));
            entry.rows = freshAp325; entry.failed = false; entry.err = '';
            if (entry.editId325 === row325.id) {
              entry.editId325 = null; entry.editText325 = '';
              entry.editVersion325 = null;
            }
            release(true);
            apLandSkills325(bot, j);
            if (botId() === bot) toast(t('td320Discarded', 'Draft discarded.'));
            paint();
          });
        });
      });
    });
  }
  /* loop326 active 残态退回草稿流（编辑器面）：口径与抽屉
     同源——确认明示全停、网关退回连带停用全部指派、回执
     段内本件已 draft 才采信。治理同编辑/删除流（忙闩+按
     bot 串行+代次/bot 捕获），落定走 apLandSkills325。 */
  function returnApproved326(bot, row326, myState326) {
    if (row326.status !== 'active') return;
    apConfirm325(
      t('td326Return', 'Return to draft'),
      tpl(t('td326ReturnBody',
        '{name} will go back to being a draft and will stop being used by every assistant. You can then edit or delete it, and it must pass its checks again before it can be enabled.'),
        { name: row326.name || row326.id }),
      t('td326Return', 'Return to draft')).then(function (ok326) {
      if (!ok326 || state !== myState326 || botId() !== bot) return;
      apFlow325(bot, row326, myState326, function (entry, release, paint) {
        return capEnqueue305('s:' + bot, function () {
          return hp('/agent/hosted/skills/approved-draft-return',
            { bot: bot, skillId: row326.id, confirm: true })
            .then(function (j) {
            var freshAp326 = apClean323(j);
            var freshSkills326 = capSkills306(j && j.skills);
            var mine326 = Array.isArray(freshAp326)
              ? freshAp326.filter(function (d) { return d.id === row326.id; })[0]
              : null;
            var good326 = bwApReceipt359(j, 'return', row326.id)
              && Array.isArray(freshAp326) && !!freshSkills326
              && !!mine326; /* loop359 */
            if (!good326) throw new Error('approved326-return-corrupt');
            var b326 = bridge();
            if (b326 && b326.swrDrop)
              b326.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(bot));
            entry.rows = freshAp326; entry.failed = false; entry.err = '';
            release(true);
            apLandSkills325(bot, j);
            if (botId() === bot)
              toast(t('td326Returned',
                'Returned to draft. It is no longer in use.'));
            paint();
          });
        });
      }, t('td326ReturnFailed',
        'Returning it to a draft failed. Please try again.'));
    });
  }
  function renderSkillsHome(body) {
    if (state.skills === 'loading' || !state.skills) { body.appendChild(stateCard('loading', t('skillsLoading', t('v2Loading', 'Loading…')), function () { loadTab('skills', true); })); return; }
    if (state.skills === 'fail') { body.appendChild(stateCard('error', t('skillsLoadFailed', t('v2LoadFail', '')), function () { loadTab('skills', true); })); return; }
    var sn = capStaleNote('skills'); if (sn) body.appendChild(sn);
    var skills = state.skills;
    var tabs = el('div', 'v2-chips');
    var q118s = foldSearch(state.q.trim());
    var stateFacet118 = skills.filter(function (s) { /* loop118: state chips follow query+category */
      return skillQueryHit118(s, q118s)
        && (!(state.skillCat41 && state.skillCat41 !== 'all') || skillCategory41(s) === state.skillCat41);
    });
    [['all', t('v2All', 'All') + ' ' + stateFacet118.length],
     ['on', t('v2On', 'On') + ' ' + stateFacet118.filter(function (s) { return s.enabled; }).length],
     ['can', t('v2CanOn', 'Can enable') + ' ' + stateFacet118.filter(function (s) { return !s.enabled && s.canEnable; }).length],
     ['form', t('v2WithForm', 'With form') + ' ' + stateFacet118.filter(function (s) { return s.form; }).length]].forEach(function (c) {
      var b = el('button', 'v2-chip' + (state.filter === c[0] ? ' is-on' : ''), c[1]); b.type = 'button';
      b.setAttribute('data-key', 'filter-' + c[0]);
      b.setAttribute('aria-pressed', state.filter === c[0] ? 'true' : 'false');
      b.addEventListener('click', function () { state.filter = c[0]; render(true); });
      tabs.appendChild(b);
    });
    var search = document.createElement('input');
    search.className = 'v2-search'; search.type = 'search'; search.value = state.q;
    search.placeholder = t('v2SearchSkills', 'Search skills…'); search.setAttribute('aria-label', search.placeholder); search.setAttribute('data-key', 'search'); search.setAttribute('enterkeyhint', 'search'); search.setAttribute('autocapitalize', 'off'); search.spellcheck = false; search.autocomplete = 'off'; /* loopnight61 */
    bindSearch(search);
    var catTabs41 = el('div', 'v2-chips');
    catTabs41.setAttribute('role', 'group');
    [['all', 'skCatAll', 'All'], ['document', 'skCatDocument', 'Documents'], ['code', 'skCatCode', 'Code'],
     ['web', 'skCatWeb', 'Web'], ['media', 'skCatMedia', 'Media'], ['productivity', 'skCatProductivity', 'Productivity'],
       ['other', 'skCatOther', 'Other']].forEach(function (c) {
      var catFacet118 = skills.filter(function (sk) { /* loop118: category chips follow query+state */
        return skillQueryHit118(sk, q118s) && skillStateHit118(sk, state.filter);
      });
      var n41 = c[0] === 'all' ? catFacet118.length
        : catFacet118.filter(function (sk) { return skillCategory41(sk) === c[0]; }).length;
      var b = el('button', 'v2-chip' + ((state.skillCat41 || 'all') === c[0] ? ' is-on' : ''), t(c[1], c[2]) + ' ' + n41);
      b.type = 'button';
      b.setAttribute('data-key', 'skill-cat-' + c[0]);
      b.setAttribute('aria-pressed', (state.skillCat41 || 'all') === c[0] ? 'true' : 'false');
      b.addEventListener('click', function () { state.skillCat41 = c[0]; render(true); });
      catTabs41.appendChild(b);
    });
    var chipsWrap41 = el('div', 'v2-chips-wrap41');
    chipsWrap41.appendChild(tabs); chipsWrap41.appendChild(catTabs41);
    var activeSkillFilter = tabs.querySelector('.v2-chip.is-on');
    body.appendChild(searchFilterRow(search, chipsWrap41, activeSkillFilter && activeSkillFilter.textContent));
    var host = el('div', 'v2-listhost'); body.appendChild(host);
    state._paintList = function () { paintSkillsList(host, skills); };
    state._paintList();
    /* loop323: 已批准草稿段在主列表下方（td322Note「上方
       列表」口径），导入卡上方；无件不添空段。 */
    var apSec323 = renderApproved323(botId());
    if (apSec323) body.appendChild(apSec323);
    /* install: real agent-package preview; scan/signature honest NA.
       sweepfix4: one card (title+note+button), not loose text. */
    var impCard = el('div', 'v2-card v2-pad v2-import');
    impCard.appendChild(el('b', 'v2-row-t', t('v2InstallScan', 'Import permission preview')));
    impCard.appendChild(el('p', 'v2-note', t('v2ScanSignNA', '')));
    var imp = el('button', 'v2-btn', t('agentPkgImport', 'Import agent package')); imp.type = 'button';
    var impBot308 = botId(); /* loop308: entry captures its bot; a stale card after a bot switch must not start an upload for the new bot */
    if (pkgUpBusy) imp.disabled = true; /* loop308: busy latch visible -- reopening mid-upload used to show an enabled entry whose file pick was silently eaten */
    var fileIn = document.createElement('input'); fileIn.type = 'file'; fileIn.accept = '.zip,application/zip'; fileIn.hidden = true;
    imp.addEventListener('click', function () { if (pkgUpBusy || botId() !== impBot308 || !imp.isConnected) return; fileIn.click(); }); /* loop308 */
    fileIn.addEventListener('change', function () { if (fileIn.files && fileIn.files[0] && botId() === impBot308) installPreview(fileIn.files[0], impBot308); fileIn.value = ''; }); /* loop308 */
    impCard.appendChild(imp); impCard.appendChild(fileIn);
    body.appendChild(impCard);
    if (pkgPending308 && pkgPending308.bot === botId()) body.appendChild(pkgPending308.card); /* loop308: pending upload/preview/error card waits for its own bot, never paints into another bot's sheet */
  }

  /* skillfix1: plain names — what it does + how to use, no jargon.
     Unknown skills: humanised name + first sentence only. */
  function plainSkill(sk) {
    var key = String(sk.id || sk.name || '').toLowerCase();
    var map = [
      [/weather/, 'skPlainWeatherT', 'Check weather', 'skPlainWeatherD', 'Turn it on, then just ask, e.g. "Will it rain in Beijing tomorrow?"'],
      [/flight/, 'skPlainFlightsT', 'Check flights', 'skPlainFlightsD', 'Turn it on, then ask, e.g. "Where is flight CA1234 now?"'],
      [/express|parcel|courier/, 'skPlainExpressT', 'Track parcels', 'skPlainExpressD', 'Turn it on, then send a tracking number, e.g. "Track SF123456".'],
      [/place/, 'skPlainPlacesT', 'Find places', 'skPlainPlacesD', 'Turn it on, then ask, e.g. "Good food near me?"'],
      [/osint|investigat|username/, 'skPlainLookT', 'Look up public info', 'skPlainLookD', 'Turn it on, then give a name, account or link to look into.'],
    ];
    for (var i = 0; i < map.length; i++) {
      if (map[i][0].test(key)) return { name: S[map[i][1]] || map[i][2], desc: S[map[i][3]] || map[i][4] };
    }
    var desc = String(sk.description || '').split(/(?<=[.!?。！？])\s/)[0];
    if (desc.length > 110) desc = bwCut(desc, 110) + '…';
    return { name: String(sk.name || '').replace(/^life[-_]/i, '').replace(/[-_]+/g, ' '), desc: desc };
  }
  function paintSkillsList(host, skills) {
    host.innerHTML = '';
    var q = foldSearch(state.q.trim());
    /* loop118: typing repaints only this host -- rewrite both chip
       rows here or their counts keep promising the unfiltered set. */
    if (root) {
      var stBase118 = skills.filter(function (s) {
        return skillQueryHit118(s, q)
          && (!(state.skillCat41 && state.skillCat41 !== 'all') || skillCategory41(s) === state.skillCat41);
      });
      [['all', t('v2All', 'All'), stBase118.length],
       ['on', t('v2On', 'On'), stBase118.filter(function (s) { return s.enabled; }).length],
       ['can', t('v2CanOn', 'Can enable'), stBase118.filter(function (s) { return !s.enabled && s.canEnable; }).length],
       ['form', t('v2WithForm', 'With form'), stBase118.filter(function (s) { return s.form; }).length]
      ].forEach(function (c) {
        var b118 = root.querySelector('[data-key="filter-' + c[0] + '"]');
        if (b118) b118.textContent = c[1] + ' ' + c[2];
      });
      var catBase118 = skills.filter(function (s) {
        return skillQueryHit118(s, q) && skillStateHit118(s, state.filter);
      });
      [['all', 'skCatAll', 'All'], ['document', 'skCatDocument', 'Documents'], ['code', 'skCatCode', 'Code'],
       ['web', 'skCatWeb', 'Web'], ['media', 'skCatMedia', 'Media'], ['productivity', 'skCatProductivity', 'Productivity'],
       ['other', 'skCatOther', 'Other']].forEach(function (c) {
        var b118 = root.querySelector('[data-key="skill-cat-' + c[0] + '"]');
        if (b118) b118.textContent = t(c[1], c[2]) + ' ' + (c[0] === 'all' ? catBase118.length
          : catBase118.filter(function (s) { return skillCategory41(s) === c[0]; }).length);
      });
    }
    var shown = skills.filter(function (s) {
      if (!skillStateHit118(s, state.filter)) return false;
      if (state.skillCat41 && state.skillCat41 !== 'all' && skillCategory41(s) !== state.skillCat41) return false; /* loopcont41 */
      return skillQueryHit118(s, q); /* loop132 visible-words search, loop118 shared predicate */
    });
    if (!shown.length) host.appendChild(skills.length && (q || state.filter !== 'all' || (state.skillCat41 && state.skillCat41 !== 'all')) ? filterEmptyCard() : stateCard('empty', skills.length ? t('v2Empty', '') : t('skillsEmpty', 'No skills yet.')) /* loop108 */);
    else {
      var list = el('div', 'v2-card');
      shown.slice(0, 80).forEach(function (sk) {
        var row = el('div', 'v2-row v2-skill-row' + (sk.enabled ? ' is-on' : ' is-off'));
        row.appendChild(skillIcon(sk));
        var main = el('button', 'v2-row-main v2-row-btn'); main.type = 'button';
        var plain = plainSkill(sk);
        main.appendChild(el('b', 'v2-row-t', plain.name));
        if (plain.desc) main.appendChild(el('small', 'v2-row-sub v2-skill-desc', plain.desc));
        var tags = el('span', 'v2-row-nm');
        if (sk.enabled) tags.appendChild(badge(t('v2On', 'On'), 'is-ok'));
        else if (sk.canEnable) tags.appendChild(badge(t('v2CanOn', 'Can enable'), 'is-mut'));
        else tags.appendChild(badge(t('skillNotReady', 'Not available yet'), 'is-warn'));
        skillBadges41(sk).forEach(function (x) { tags.appendChild(badge(x, 'is-mut')); }); /* loopcont41: drawer badges, same face */
        /* sweepfix3: form/auto-apply are detail facts (form fields +
           trigger card in skill detail), not extra row badges. */
        main.appendChild(tags);
        main.setAttribute('data-key', 'skill-row-' + sk.id);
        main.addEventListener('click', function () { state.view = 'skill'; state.skill = sk; render(); });
        row.appendChild(main);
        if (sk.enabled || sk.canEnable) { var rowBot306 = botId(), busy306 = skillBusy306[rowBot306 + ':' + sk.id];
          row.appendChild(switchEl(busy306 ? busy306.want : sk.enabled, sk.name, function (inp) { skillToggle(sk, inp, rowBot306); }, !!busy306, 'skill-' + sk.id)); } /* loop306 */
        list.appendChild(row);
      });
      host.appendChild(list);
      if (shown.length > 80) host.appendChild(el('p', 'v2-note', tpl(t('v2TruncSearch', 'Showing first {n} of {m}. Search or filter to see the rest.'), { n: 80, m: shown.length })));
    }
  }
  function pkgCall(file, action, strategy, planHash, opts, bot308) { /* loop308: captured bot, never recomputed at call time */
    /* loopcont35: preview only computes a plan — one retry on channel
       loss (empty body / network) instead of failing the whole import
       flow. Import mutates and is never auto-retried. Cancel never. */
    return pkgCallOnce35(file, action, strategy, planHash, opts, bot308).catch(function (e) {
      if (action !== 'preview' || (e && e.cancelled) || (opts && opts._try35)) throw e;
      return pkgCall(file, action, strategy, planHash, Object.assign({}, opts, { _try35: 1 }), bot308); /* loop308 */
    });
  }
  function pkgCallOnce35(file, action, strategy, planHash, opts, bot308) {
    var qs = '?bot=' + encodeURIComponent(bot308 == null ? botId() : bot308) + '&strategy=' + encodeURIComponent(strategy) + (planHash ? '&planHash=' + encodeURIComponent(planHash) : ''); /* loop308 */
    /* loopnight103: progress + cancel via the shared XHR engine */
    if (window.BwUpload && BwUpload.send) {
      return BwUpload.send({ url: '/agent/hosted/agent-packages/' + action + qs, body: file, timeoutMs: 300000,
        headers: { 'Content-Type': 'application/zip' },
        onProgress: opts && opts.onProgress, registerAbort: opts && opts.registerAbort })
        .then(function (r) { var j = r.json; if (!r.ok || !j || j.ok === false) throw new Error((j && j.error) || 'failed'); return j; });
    }
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    if (ctl) setTimeout(function () { try { ctl.abort(); } catch (e) {} }, 300000);
    return fetch('/agent/hosted/agent-packages/' + action + qs, { method: 'POST', headers: { 'Content-Type': 'application/zip' }, body: file, credentials: 'same-origin', signal: ctl ? ctl.signal : undefined })
      .then(function (r) { return r.json().catch(function () { return null; }).then(function (j) { if (!r.ok || !j || j.ok === false) throw new Error((j && j.error) || 'failed'); return j; }); });
  }
  var pkgUpBusy = false; /* loopnight103 */
  /* loop308: agent-packages upload governance (residual loop305-307).
     Was: pkgCall recomputed botId() per call (preview botA -> switch
     -> import botB under botA's planHash; skip re-preview + error
     retry likewise), landings wrote the global state.install +
     render(true) (close mid-flight: state null, landing threw and
     import success painted failure with a re-import retry; reopen:
     card painted into the new sheet/bot and the upload card+cancel
     vanished while the busy latch silently ate the next file pick),
     corrupt preview ({}/no planHash) offered Import on unpreviewed
     bytes, corrupt import success toasted Done, double-tap opened
     two confirms, a stale cancel aborted the NEXT upload via the
     global abort slot, a stale failure-retry re-imported after a
     newer flow. Now: one flow {bot, gen, abort} captured at entry,
     pending card survives close/reopen for its own bot only,
     landings paint the current same-bot skills home or wait (never
     throw, failure never silent), corrupt success = failure. */
  var pkgPending308 = null; /* {card, bot, gen} */
  var pkgGen308 = 0, pkgFlow308 = null;
  function pkgStr308(v) { return typeof v === 'string' ? v : null; }
  function pkgPreviewValid308(j) {
    if (!j || typeof j !== 'object' || Array.isArray(j) || j.ok !== true) return false;
    var m = j.manifest, p = j.plan;
    if (!m || typeof m !== 'object' || !pkgStr308(m.name) || pkgStr308(m.version) == null) return false;
    if (!p || typeof p !== 'object' || typeof p.blocked !== 'boolean'
        || !pkgStr308(p.planHash) || !Array.isArray(p.items) || !Array.isArray(p.approvalReasons)) return false;
    for (var i = 0; i < p.items.length; i++) { var it = p.items[i];
      if (!it || typeof it !== 'object' || pkgStr308(it.kind) == null
          || pkgStr308(it.key) == null || pkgStr308(it.action) == null) return false; }
    for (var k = 0; k < p.approvalReasons.length; k++)
      if (pkgStr308(p.approvalReasons[k]) == null) return false;
    return true;
  }
  function pkgPaint308(card, flow) {
    pkgPending308 = { card: card, bot: flow.bot, gen: flow.gen };
    if (state && botId() === flow.bot && state.tab === 'skills'
        && (!state.view || state.view === 'home')) { render(true); return true; }
    return false;
  }
  function pkgClear308(flow) {
    var cleared308 = !!(pkgPending308 && pkgPending308.gen === flow.gen);
    if (cleared308) pkgPending308 = null;
    if (cleared308 && state && botId() === flow.bot && state.tab === 'skills'
        && (!state.view || state.view === 'home')) render(true);
  }
  function pkgPct308(pct) { var n = Number(pct); if (!isFinite(n)) n = 0; return Math.max(0, Math.min(100, n)); } /* loop308: corrupt progress never paints NaN */
  function installPreview(file, bot308) {
    if (pkgUpBusy) return;
    var flow = { bot: bot308 == null ? botId() : bot308, gen: ++pkgGen308, abort: null }; /* loop308 */
    pkgFlow308 = flow; pkgUpBusy = true;
    var upCard = el('div', 'v2-card v2-pad');
    var upTx = el('p', 'v2-note', t('attUploading', 'Uploading\u2026') + ' ' + (file.name || ''));
    upCard.appendChild(upTx);
    var cancelB = el('button', 'v2-btn', t('cancelB', 'Cancel')); cancelB.type = 'button';
    cancelB.addEventListener('click', function () { /* loop308: only this flow's abort -- a stale cancel must not kill the next upload */
      if (pkgFlow308 === flow && flow.abort) { var a = flow.abort; flow.abort = null; a(); } });
    upCard.appendChild(cancelB);
    var upOpts = {
      onProgress: function (pct) { if (upTx.isConnected) upTx.textContent = t('attUploading', 'Uploading\u2026') + ' ' + (file.name || '') + ' \u00b7 ' + (pkgPct308(pct) / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 }); }, /* loop81 percent shape, loop308 clamped */
      registerAbort: function (fn) { flow.abort = fn; }, /* loop308 */
    };
    var settle103 = function () { if (pkgFlow308 === flow) pkgFlow308 = null; pkgUpBusy = false; }; /* loop308 */
    var failCard308 = function () { /* loop308: error card waits for its bot; unpainted failure still toasts, never silent */
      var card = stateCard('error', t('agentPkgFailed', 'Failed'), function () {
        if (botId() !== flow.bot || pkgUpBusy) return; installPreview(file, flow.bot); });
      if (!pkgPaint308(card, flow)) toast(t('agentPkgFailed', 'Failed'), { err: true });
    };
    pkgPaint308(upCard, flow); /* loop308 */
    pkgCall(file, 'preview', 'fail', null, upOpts, flow.bot).then(function (preview) {
      var strategy = 'fail';
      var show = function (pv) {
        settle103(); /* loopnight103: preview landed; abandoning this card must not wedge the next import */
        if (!pkgPreviewValid308(pv)) { failCard308(); return; } /* loop308: corrupt preview never offers Import */
        var card = el('div', 'v2-card v2-pad');
        card.appendChild(el('b', 'v2-row-t', pv.manifest.name + ' ' + pv.manifest.version));
        pv.plan.items.forEach(function (it) { card.appendChild(el('p', 'v2-note', humanToolName(it.kind) + ' · ' + it.key + ' · ' + humanToolName(it.action))); });
        pv.plan.approvalReasons.forEach(function (r) { card.appendChild(el('p', 'v2-note is-warn-t', r)); });
        card.appendChild(el('p', 'v2-note', t('v2ScanSignNA', '')));
        var ok = el('button', 'v2-btn is-primary', t('agentPkgImport', 'Import')); ok.type = 'button';
        var imported160 = false, confirm308 = false; /* loop308: one confirm at a time */
        ok.addEventListener('click', function () {
          if (ok.disabled || confirm308) return; /* loopnight103 double-tap, loop308 double confirm */
          if (botId() !== flow.bot || !ok.isConnected) return; /* loop308: stale card inert */
          var go = function () {
            if (imported160 || pkgUpBusy || flow.gen !== pkgGen308) return Promise.resolve(); /* loop160 + loop308: stale retry after a newer flow must not re-import */
            pkgFlow308 = flow; pkgUpBusy = true; /* loop308 */
            ok.disabled = true;
            return pkgCall(file, 'import', strategy, pv.plan.planHash, {
              onProgress: function (pct) { if (ok.isConnected) ok.textContent = t('attUploading', 'Uploading\u2026') + ' ' + (pkgPct308(pct) / 100).toLocaleString(document.documentElement.lang || undefined, { style: 'percent', maximumFractionDigits: 0 }); }, /* loop81 percent shape, loop308 clamped */
              registerAbort: function (fn) { flow.abort = fn; }, /* loop308 */
            }, flow.bot).then(function (j) {
              if (!j || typeof j !== 'object' || Array.isArray(j) || j.ok !== true)
                throw new Error('agent_package_failed'); /* loop308: corrupt success is failure, never Done */
              imported160 = true;
              settle103();
              pkgClear308(flow); /* loop308: closed/other-bot landing cannot throw or paint cross-context */
              if (state && botId() === flow.bot) loadTab('skills', true); /* loop308: refresh only its own bot */
              toast(t('agentPkgDone', 'Done'));
            }).catch(function (e) {
              settle103();
              ok.disabled = false; ok.textContent = t('agentPkgImport', 'Import'); /* loop308: re-enable even while the card waits unpainted */
              /* loop160: confirm already given — retry imports directly */
              if (!(e && e.cancelled)) errRetry160(t('agentPkgFailed', 'Failed'), go);
              throw e;
            });
          };
          /* loopnight91: else go() imported a package with approval
             reasons unconfirmed when ui.js was absent. */
          confirm308 = true; ok.disabled = true; /* loop308 */
          var done308 = function (y) { confirm308 = false;
            if (!y) { ok.disabled = false; return; } go().catch(function () {}); };
          if (window.BwUi && BwUi.confirm) BwUi.confirm({ title: t('agentPkgImport', 'Import'), body: pv.plan.approvalReasons.join('\n'), confirmLabel: t('agentPkgImport', 'Import') }).then(done308, function () { confirm308 = false; ok.disabled = false; }); /* loop308: confirm rejection re-enables, never unhandled */
          else done308(window.confirm(t('agentPkgImport', 'Import') + (pv.plan.approvalReasons.length ? '\n\n' + pv.plan.approvalReasons.join('\n') : '')));
        });
        card.appendChild(ok);
        pkgPaint308(card, flow); /* loop308 */
      };
      if (pkgPreviewValid308(preview) && preview.plan.blocked) { /* loop308: validate before trusting blocked */
        strategy = 'skip';
        /* loopnight103: the skip re-preview had no catch — a failure
           left the loading card spinning forever */
        pkgCall(file, 'preview', 'skip', null, upOpts, flow.bot).then(show).catch(function (e) {
          settle103();
          if (e && e.cancelled) { pkgClear308(flow); return; } /* loop308 */
          failCard308(); /* loop308 */
        });
      } else show(preview);
    }).catch(function (e) {
      settle103();
      if (e && e.cancelled) { pkgClear308(flow); return; } /* loopnight103 silent, loop308 cross-context safe */
      failCard308(); /* loop308 */
    });
  }
  /* loopfix2: not-yet-available items collapse to ONE honest line
     (badge + the item names), instead of a wall of per-item NA
     rows each repeating that it is not connected. */
  function naLine(items) {
    var c = el('div', 'v2-card v2-pad v2-na-group');
    var hd = el('div', 'v2-row-nm'); hd.appendChild(badge(t('v2Unavailable', 'Not available yet'), 'is-warn'));
    c.appendChild(hd);
    c.appendChild(el('p', 'v2-note', items.map(function (it) { return it[0]; }).join(' · ')));
    return c;
  }
  function naNote(text) {
    var c = el('div', 'v2-card v2-pad');
    var hd = el('div', 'v2-row-nm'); hd.appendChild(badge(t('v2Unavailable', 'Not available yet'), 'is-warn'));
    c.appendChild(hd); c.appendChild(el('p', 'v2-note', text));
    return c;
  }
  function renderSkillDetail(body) {
    var sk = state.skill; if (!sk) { state.view = 'home'; renderSkillsHome(body); return; }
    var back = el('button', 'v2-back'); back.type = 'button'; back.appendChild(icon('back', 'v2-back-ic')); back.appendChild(el('span', '', t('v2Back', 'Back')));
    back.addEventListener('click', function () { state.view = 'home'; state.skill = null; render(); });
    body.appendChild(back);
    body.appendChild(el('h3', 'v2-h', sk.name));
    if (sk.description) body.appendChild(el('p', 'v2-note', sk.description));
    var detailBadges41 = skillBadges41(sk); /* loopcont41 */
    if (detailBadges41.length) {
      var dbRow41 = el('div', 'v2-row-nm');
      detailBadges41.forEach(function (x) { dbRow41.appendChild(badge(x, 'is-mut')); });
      body.appendChild(dbRow41);
    }
    var card = el('div', 'v2-card');
    var row = el('div', 'v2-row');
    row.appendChild(el('span', 'v2-row-main v2-row-t', t('v2On', 'On')));
    if (sk.enabled || sk.canEnable) { var detBot306 = botId(), detBusy306 = skillBusy306[detBot306 + ':' + sk.id];
      row.appendChild(switchEl(detBusy306 ? detBusy306.want : sk.enabled, sk.name, function (inp) { skillToggle(sk, inp, detBot306); }, !!detBusy306, 'skill-' + sk.id)); } /* loop306 */
    else row.appendChild(badge(t('skillNotReady', 'Not available yet'), 'is-warn'));
    card.appendChild(row); body.appendChild(card);

    var unavailable = [];
    var tools = sk.tools || sk.boundTools || sk.mcp || null;
    if (Array.isArray(tools) && tools.length) {
      body.appendChild(section(t('v2WhatItDoes', 'What it can do')));
      var tc = el('div', 'v2-card v2-pad');
      tools.forEach(function (x) { tc.appendChild(el('p', 'v2-note', humanToolName(String(x && x.name ? x.name : x)))); });
      body.appendChild(tc);
    } else unavailable.push([t('v2WhatItDoes', 'What it can do'), t('v2ToolsNA', '')]);
    if (sk.references && sk.references.length) {
      body.appendChild(section(t('skillReferences', 'Reference files')));
      var rc = el('div', 'v2-card v2-pad');
      sk.references.forEach(function (r) { rc.appendChild(el('p', 'v2-note', r.name)); });
      body.appendChild(rc);
    }
    body.appendChild(section(t('v2Triggers', 'How it triggers')));
    var auto = sk.autoApply || {};
    var trg = el('div', 'v2-card v2-pad');
    trg.appendChild(el('p', 'v2-note', '@ ' + sk.name));
    trg.appendChild(el('p', 'v2-note', t('skillAutoApply', 'Auto-apply') + ': ' + (auto.enabled ? t('v2On', 'On') : t('foOff', 'Off'))
      + ((auto.keywords || []).length ? ' · ' + auto.keywords.join(', ') : '')
      + ((auto.urlPatterns || []).length ? ' · ' + auto.urlPatterns.join(', ') : '')));
    body.appendChild(trg);

    if (sk.form && sk.form.fields) {
      body.appendChild(section(t('v2IO', 'Inputs and outputs')));
      var io = el('div', 'v2-card v2-pad');
      sk.form.fields.forEach(function (f) { io.appendChild(el('p', 'v2-note', f.label + (f.required ? ' *' : ''))); });
      body.appendChild(io);
    } else unavailable.push([t('v2IO', 'Inputs and outputs'), sk.formInvalid ? t('skillFormInvalid', 'Launch form unavailable.') : t('v2ToolsNA', '')]);
    /* loopcont23: scan/perms/version/check verdicts are real
       framework facts now — render them; only signature + run log
       (no framework field) and cost stay honestly unavailable. */
    if (sk.scan || sk.perms) {
      body.appendChild(section(t('v2Perms', 'Permissions')));
      var pc = el('div', 'v2-card v2-pad');
      if (sk.scan) {
        var lvl23 = sk.scan.level === 'ok' ? t('skillScanOk', 'no issues found')
          : sk.scan.level === 'warn' ? t('skillScanWarn', 'warnings present') : String(sk.scan.level || '');
        pc.appendChild(el('p', 'v2-note', tpl(t('skillScanLine', 'Safety scan: {level} · {n} findings'), { level: lvl23, n: sk.scan.findings || 0 })));
      }
      if (sk.perms && (sk.perms.declared || (sk.perms.tools || []).length || sk.perms.network || sk.perms.files)) {
        if ((sk.perms.tools || []).length) pc.appendChild(el('p', 'v2-note', t('skillPermTools', 'Tools it may call') + ': ' + sk.perms.tools.join(', ')));
        if (sk.perms.network) pc.appendChild(el('p', 'v2-note', t('skillPermNetwork', 'Network') + ': ' + sk.perms.network));
        if (sk.perms.files) pc.appendChild(el('p', 'v2-note', t('skillPermFiles', 'Files') + ': ' + sk.perms.files));
      } else pc.appendChild(el('p', 'v2-note', t('skillPermNone', 'No permissions declared.')));
      pc.appendChild(el('p', 'v2-note', t('skillSignNA', '')));
      body.appendChild(pc);
    } else unavailable.push([t('v2Perms', 'Permissions'), t('v2ScanSignNA', '')]);
    if (sk.functionalGate || sk.testRun || sk.triggerEval) {
      body.appendChild(section(t('v2Test', 'Try it')));
      var tc23 = el('div', 'v2-card v2-pad');
      tc23.appendChild(el('p', 'v2-note', sk.testRun ? t(sk.testRun.passed ? 'skillTestPassed' : 'skillTestFailed', '') : t('skillTestNotRun', '')));
      tc23.appendChild(el('p', 'v2-note', sk.triggerEval ? t(sk.triggerEval.passed ? 'skillTrigPassed' : 'skillTrigFailed', '') : t('skillTrigNotRun', '')));
      body.appendChild(tc23);
    } else unavailable.push([t('v2Test', 'Try it'), t('v2DryRunNA', '')]);
    if (sk.version != null || sk.contentHash || sk.declaredVersion) {
      body.appendChild(section(t('v2Versions', 'Versions')));
      var vc23 = el('div', 'v2-card v2-pad');
      vc23.appendChild(el('p', 'v2-note', tpl(t('skillVersionLine', 'Version {v} · content {hash}'),
        { v: sk.declaredVersion || (sk.version != null ? sk.version : '—'), hash: sk.contentHash || '—' })));
      body.appendChild(vc23);
    } else unavailable.push([t('v2Versions', 'Versions'), t('v2VerNA', '')]);
    unavailable.push([t('v2Cost', 'Cost'), t('v2CostNA', '')]);
    unavailable.push([t('v2RunLog', 'Run log'), t('v2LogNA', '')]);

    var acts = el('div', 'v2-acts');
    var use = el('button', 'v2-btn is-primary', t('v2UseInChat', 'Use in chat')); use.type = 'button';
    use.addEventListener('click', function () { close(); insertSkillToken(sk); });
    /* loopcont23: gated skills get a real dry-run button (framework
       test-run + trigger eval via /skills/check); run log stays NA. */
    if (sk.functionalGate) {
      var chkBot23 = botId(), chkId23 = sk.id; /* loop306 captured at paint */
      var chkBusy306 = skillBusy306[chkBot23 + ':' + chkId23];
      var chk23 = el('button', 'v2-btn', chkBusy306 && chkBusy306.op === 'check'
        ? t('skillsLoading', 'Loading…') : t('skillCheckRun', 'Run checks (dry run)')); chk23.type = 'button';
      if (chkBusy306 && chkBusy306.op === 'check') chk23.disabled = true;
      chk23.addEventListener('click', function () {
        if (botId() !== chkBot23) return; /* loop306 detached detail inert */
        var busyKey306 = chkBot23 + ':' + chkId23;
        if (skillBusy306[busyKey306] && skillBusy306[busyKey306].op === 'check') return;
        var token306 = { want: !!sk.enabled, at: Date.now(), op: 'check' };
        if (!skillBusy306[busyKey306]) skillBusy306[busyKey306] = token306;
        capMutateAt = token306.at;
        chk23.disabled = true; chk23.textContent = t('skillsLoading', 'Loading…');
        var release306 = function () {
          if (skillBusy306[busyKey306] === token306) delete skillBusy306[busyKey306];
        };
        var run23 = function (isRetry306) {
          return capEnqueue305('s:' + chkBot23, function () { /* loop306 serialize vs assign/auto */
            if (isRetry306 && skillBusy306[busyKey306] && skillBusy306[busyKey306] !== token306
                && skillBusy306[busyKey306].op === 'check') return Promise.resolve();
            if (!skillBusy306[busyKey306]) skillBusy306[busyKey306] = token306;
            return hp('/agent/hosted/skills/check', { bot: chkBot23, skillId: chkId23 }).then(function (j) {
              var b = bridge(); if (b && b.swrDrop) b.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(chkBot23));
              release306();
              skillLand306(chkBot23, j, chkId23); /* loop306 corrupt = failure */
              skillPaint306(chkBot23);
            });
          }).catch(function (e) { release306(); skillPaint306(chkBot23); throw e; });
        };
        run23(false).catch(function () { errRetry160(t('skillCheckFailed', 'Checks could not run.'), function () { return run23(true); }); });
      });
      acts.appendChild(chk23);
    }
    var edit = el('button', 'v2-btn', t('v2Editor', 'Edit skill')); edit.type = 'button';
    edit.addEventListener('click', function () { state.view = 'editor'; render(); });
    acts.appendChild(use); acts.appendChild(edit);
    body.appendChild(acts);
    body.appendChild(naLine(unavailable));
  }
  function renderSkillTest(body) {
    var sk = state.skill;
    var back = el('button', 'v2-back'); back.type = 'button'; back.appendChild(icon('back', 'v2-back-ic')); back.appendChild(el('span', '', t('v2Back', 'Back')));
    back.addEventListener('click', function () { state.view = 'skill'; render(); });
    body.appendChild(back);
    body.appendChild(el('h3', 'v2-h', t('v2Test', 'Try it') + ' · ' + (sk ? sk.name : '')));
    body.appendChild(naNote(t('v2DryRunNA', '')));
    var use = el('button', 'v2-btn is-primary', t('v2UseInChat', 'Use in chat')); use.type = 'button';
    use.addEventListener('click', function () { close(); if (sk) insertSkillToken(sk); });
    body.appendChild(use);
  }
  function renderSkillLog(body) {
    var back = el('button', 'v2-back'); back.type = 'button'; back.appendChild(icon('back', 'v2-back-ic')); back.appendChild(el('span', '', t('v2Back', 'Back')));
    back.addEventListener('click', function () { state.view = 'skill'; render(); });
    body.appendChild(back);
    body.appendChild(el('h3', 'v2-h', t('v2RunLog', 'Run log')));
    body.appendChild(naNote(t('v2LogNA', '')));
  }
  function renderSkillEditor(body) {
    var sk = state.skill; if (!sk) { state.view = 'home'; renderSkillsHome(body); return; }
    var editorBot306 = botId(); /* loop306 captured at paint */
    var back = el('button', 'v2-back'); back.type = 'button'; back.appendChild(icon('back', 'v2-back-ic')); back.appendChild(el('span', '', t('v2Back', 'Back')));
    back.addEventListener('click', function () { state.view = 'skill'; render(); });
    body.appendChild(back);
    body.appendChild(el('h3', 'v2-h', t('v2Editor', 'Edit skill') + ' · ' + sk.name));
    function step(n, title, fill) {
      var c = el('div', 'v2-card v2-pad v2-step');
      var hd = el('div', 'v2-row-nm'); hd.appendChild(el('span', 'v2-step-n', String(n))); hd.appendChild(el('b', 'v2-row-t', title));
      c.appendChild(hd); fill(c); body.appendChild(c);
    }
    step(1, t('v2StepIdentity', 'Identity'), function (c) {
      c.appendChild(el('p', 'v2-note', sk.name));
      if (sk.description) c.appendChild(el('p', 'v2-note', sk.description));
      c.appendChild(el('p', 'v2-note', t('v2ReadOnlyStep', '')));
    });
    step(2, t('v2StepTrigger', 'Trigger'), function (c) {
      var auto = sk.autoApply || { enabled: false, urlPatterns: [], keywords: [], matchMode: 'any' };
      /* loop-continue B: unsaved editor fields live in state, not
         only in the DOM — any repaint (refresh landing, toggle
         settle, tab return) rebuilt them from the server copy and
         silently discarded what was typed. The draft wins until a
         save succeeds; data-keys let render() restore focus+caret. */
      if (!state._edDraft || state._edDraft.id !== sk.id) {
        state._edDraft = { id: sk.id, enabled: !!auto.enabled,
          kw: (auto.keywords || []).join(', '), pat: (auto.urlPatterns || []).join('\n') };
      }
      var draft = state._edDraft;
      var row = el('div', 'v2-row');
      row.appendChild(el('span', 'v2-row-main v2-row-t', t('skillAutoApply', 'Auto-apply')));
      var sw = switchEl(draft.enabled, t('skillAutoApply', ''), function (inp) { draft.enabled = !!inp.checked; }, false, 'skill-auto-sw');
      row.appendChild(sw); c.appendChild(row);
      var kwLab = el('label', 'v2-field-label', t('skillAutoKeywords', 'Keywords')); kwLab.htmlFor = 'skill-kw'; c.appendChild(kwLab);
      var kw = document.createElement('input'); kw.className = 'v2-search'; kw.id = 'skill-kw'; kw.value = draft.kw;
      kw.setAttribute('data-key', 'skill-kw');
      kw.addEventListener('input', function () { draft.kw = kw.value; });
      kw.placeholder = t('skillAutoKeywords', 'Keywords'); kw.setAttribute('autocapitalize', 'off'); kw.spellcheck = false; kw.autocomplete = 'off'; /* loopnight61 */ c.appendChild(kw);
      var patLab = el('label', 'v2-field-label', t('skillAutoPatterns', 'URL patterns')); patLab.htmlFor = 'skill-pat'; c.appendChild(patLab);
      var pat = document.createElement('textarea'); pat.className = 'v2-search v2-area'; pat.id = 'skill-pat'; pat.rows = 2; pat.dir = 'ltr'; pat.value = draft.pat; /* loop82 patterns */
      pat.setAttribute('data-key', 'skill-pat');
      pat.addEventListener('input', function () { draft.pat = pat.value; });
      pat.placeholder = t('skillAutoPatterns', 'URL patterns'); pat.setAttribute('autocapitalize', 'off'); pat.spellcheck = false; pat.autocomplete = 'off'; /* loopnight61 */ c.appendChild(pat);
      var save = el('button', 'v2-btn is-primary', t('skillAutoSave', 'Save')); save.type = 'button';
      var saveBusy306 = skillBusy306[editorBot306 + ':' + sk.id];
      if (saveBusy306 && saveBusy306.op === 'auto') save.disabled = true; /* loop306 repaint latch */
      var saveGen160 = 0, saveDone160 = 0;
      var saveToken306 = null;
      var doSave160 = function (isRetry306) { /* loop160: retry saves the fields as they stand now */
        if (!isRetry306 && (botId() !== editorBot306 || !state || state.view !== 'editor'
            || !state.skill || state.skill.id !== sk.id)) return Promise.resolve(); /* loop306 detached editor inert */
        var busyKey306 = editorBot306 + ':' + sk.id;
        if (saveToken306 && skillBusy306[busyKey306] === saveToken306)
          return Promise.resolve(); /* loop306 double-tap */
        var token306 = { want: !!draft.enabled, at: Date.now(), op: 'auto' };
        saveToken306 = token306;
        if (!skillBusy306[busyKey306]) skillBusy306[busyKey306] = token306;
        capMutateAt = token306.at;
        save.disabled = true;
        var gen160 = ++saveGen160;
        var release306 = function () {
          if (skillBusy306[busyKey306] === token306) delete skillBusy306[busyKey306];
          if (saveToken306 === token306) saveToken306 = null;
        };
        return capEnqueue305('s:' + editorBot306, function () { /* loop306 serialize vs assign/check */
          if (!skillBusy306[busyKey306]) skillBusy306[busyKey306] = token306;
          return hp('/agent/hosted/skills/auto-apply', { bot: editorBot306, skillId: sk.id, config: {
            enabled: !!draft.enabled,
            urlPatterns: draft.pat.split('\n').map(function (x) { return x.trim(); }).filter(Boolean),
            keywords: draft.kw.split(',').map(function (x) { return x.trim(); }).filter(Boolean),
            matchMode: auto.matchMode || 'any',
          } }).then(function (j) {
            var b = bridge(); if (b && b.swrDrop) b.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(editorBot306)); /* track1 */
            release306();
            var clean306 = skillLand306(editorBot306, j, sk.id); /* loop306 corrupt = failure, draft kept */
            saveDone160 = gen160;
            if (state && botId() === editorBot306 && state._edDraft === draft)
              state._edDraft = null; /* loop-continue B: saved — draft served its purpose */
            if (state && botId() === editorBot306 && state.tab === 'skills'
                && state.view === 'editor' && state.skill && state.skill.id === sk.id) {
              state.skill = clean306.filter(function (r) { return r.id === sk.id; })[0] || sk;
              state.view = 'skill'; render();
            } else skillPaint306(editorBot306);
          });
        }).catch(function (e) { release306(); if (save.isConnected) save.disabled = false; throw e; });
      };
      save.addEventListener('click', function () {
        doSave160(false).catch(function () {
          errRetry160(t('skillUpdateFailed', 'Failed'), function () {
            if (saveDone160 >= saveGen160) return Promise.resolve(); /* already saved manually */
            return doSave160(true);
          });
        });
      });
      c.appendChild(save);
    });
    step(3, t('v2StepIO', 'Inputs/outputs'), function (c) {
      if (sk.form && sk.form.fields) sk.form.fields.forEach(function (f) { c.appendChild(el('p', 'v2-note', f.label)); });
      else c.appendChild(el('p', 'v2-note', t('v2ToolsNA', '')));
      c.appendChild(el('p', 'v2-note', t('v2ReadOnlyStep', '')));
    });
    step(4, t('v2StepReview', 'Review'), function (c) {
      c.appendChild(el('p', 'v2-note', t('v2ScanSignNA', '')));
      c.appendChild(el('p', 'v2-note', t('v2DryRunNA', '')));
    });
  }

  /* ---------- plugins tab ---------- */
  /* loopcont42 B: plugin tab gets the SAME taxonomy as skills
     (skillCategory41 rules + skCat labels, single source) plus
     search — proto41 B landed for skills in loopcont40/41, plugins
     were the remaining uncategorised face (REPORT41-prep B-table).
     Counts conserve: chips sum to the catalogue size. */
  function renderPlugins(body) {
    /* loop309: rows/chips/go/retry capture their bot+state at paint
       (loop305 row contract) -- a stale face after a bot switch,
       close or reopen must not open the market under the new bot,
       rewrite the new sheet's category, or refetch into it. The
       state-identity guard also makes a double-tap on a row/go
       inert: the first tap closes the sheet (state = null). */
    var myState309 = state, plugBot309 = botId();
    var live309 = function () {
      return !!state && state === myState309 && state.tab === 'plugins' && botId() === plugBot309;
    };
    var retry309 = function () { if (live309()) loadTab('plugins', true); };
    if (state.plugins === 'loading' || !state.plugins) { body.appendChild(stateCard('loading', t('v2Loading', 'Loading…'), retry309)); return; }
    if (state.plugins === 'fail' || !Array.isArray(state.plugins)) { body.appendChild(stateCard('error', t('v2LoadFail', ''), retry309)); return; }
    var sn = capStaleNote('plugins'); if (sn) body.appendChild(sn);
    var rows = state.plugins;
    if (!rows.length) {
      body.appendChild(stateCard('empty', t('v2Empty', 'Nothing here yet.'))); /* loop108 */
    } else {
      var search = document.createElement('input');
      search.className = 'v2-search'; search.type = 'search'; search.value = state.q;
      search.placeholder = t('mkSearchPh', 'Search plugins…'); search.setAttribute('aria-label', search.placeholder);
      search.setAttribute('data-key', 'search'); search.setAttribute('enterkeyhint', 'search');
      search.setAttribute('autocapitalize', 'off'); search.spellcheck = false; search.autocomplete = 'off';
      bindSearch(search);
      var catTabs = el('div', 'v2-chips');
      catTabs.setAttribute('role', 'group');
      [['all', 'skCatAll', 'All'], ['document', 'skCatDocument', 'Documents'], ['code', 'skCatCode', 'Code'],
       ['web', 'skCatWeb', 'Web'], ['media', 'skCatMedia', 'Media'], ['productivity', 'skCatProductivity', 'Productivity'],
       ['other', 'skCatOther', 'Other']].forEach(function (c) {
        var q118p = foldSearch(state.q.trim());
        var facet118p = rows.filter(function (r) { /* loop118: chips follow the search */
          return !q118p || searchHit((r.name || '') + ' ' + (r.title || '') + ' ' + (r.description || '') + ' ' + (r.category || ''), q118p);
        });
        var n = c[0] === 'all' ? facet118p.length
          : facet118p.filter(function (r) { return skillCategory41(r) === c[0]; }).length;
        var b = el('button', 'v2-chip' + ((state.pluginCat42 || 'all') === c[0] ? ' is-on' : ''), t(c[1], c[2]) + ' ' + n);
        b.type = 'button';
        b.setAttribute('data-key', 'plugin-cat-' + c[0]);
        b.setAttribute('aria-pressed', (state.pluginCat42 || 'all') === c[0] ? 'true' : 'false');
        b.addEventListener('click', function () { if (!live309()) return; state.pluginCat42 = c[0]; render(true); }); /* loop309 */
        catTabs.appendChild(b);
      });
      body.appendChild(searchFilterRow(search, catTabs, null));
      var host = el('div', 'v2-listhost'); body.appendChild(host);
      state._paintList = function () { paintPluginsList42(host, rows, myState309, plugBot309); }; /* loop309 */
      state._paintList();
    }
    var go = el('button', 'v2-btn is-primary', t('v2OpenMarket', 'Open plugin market')); go.type = 'button';
    go.addEventListener('click', function () { if (!live309()) return; var b = bridge(); goOrStay(!!(b && b.openMarket), function () { b.openMarket({}); }); }); /* loop-continue B + loop309 */
    body.appendChild(go);
  }
  function paintPluginsList42(host, rows, myState309, plugBot309) {
    /* loop309: a late paint (search debounce, stale closure) must
       not paint the old bot's rows or rewrite the new sheet's
       chip counts; rows identity drops superseded refreshes. */
    if (!myState309 || state !== myState309 || state.tab !== 'plugins'
        || botId() !== plugBot309 || state.plugins !== rows) return;
    host.innerHTML = '';
    var q = foldSearch(state.q.trim());
    if (root) { /* loop118: typing repaints only the host -- chip counts follow here */
      var facet118p = rows.filter(function (r) {
        return !q || searchHit((r.name || '') + ' ' + (r.title || '') + ' ' + (r.description || '') + ' ' + (r.category || ''), q);
      });
      [['all', 'skCatAll', 'All'], ['document', 'skCatDocument', 'Documents'], ['code', 'skCatCode', 'Code'],
       ['web', 'skCatWeb', 'Web'], ['media', 'skCatMedia', 'Media'], ['productivity', 'skCatProductivity', 'Productivity'],
       ['other', 'skCatOther', 'Other']].forEach(function (c) {
        var b118 = root.querySelector('[data-key="plugin-cat-' + c[0] + '"]');
        if (b118) b118.textContent = t(c[1], c[2]) + ' ' + (c[0] === 'all' ? facet118p.length
          : facet118p.filter(function (r) { return skillCategory41(r) === c[0]; }).length);
      });
    }
    var shown = rows.filter(function (r) {
      if (state.pluginCat42 && state.pluginCat42 !== 'all' && skillCategory41(r) !== state.pluginCat42) return false;
      return !q || searchHit((r.name || '') + ' ' + (r.title || '') + ' ' + (r.description || '') + ' ' + (r.category || ''), q);
    });
    if (!shown.length) { host.appendChild(filterEmptyCard()); return; }
    var list = el('div', 'v2-card');
    shown.slice(0, 80).forEach(function (r) {
      var row = el('button', 'v2-row v2-row-btn'); row.type = 'button';
      row.appendChild(rowIcon(r.name || r.title || r.id, (r.description || '') + ' ' + (r.category || '')));
      var main = el('span', 'v2-row-main');
      main.appendChild(el('b', 'v2-row-t', String(r.name || r.title || r.id || '')));
      if (r.description) main.appendChild(el('small', 'v2-row-sub', String(r.description)));
      row.appendChild(main);
      if (r.installed) row.appendChild(badge(r.disabled ? t('mkStateDisabled', 'Disabled') : t('v2Installed', 'Installed'), 'is-ok')); /* loop309 */
      else if (r.priceText) row.appendChild(badge(r.priceText, 'is-cost'));
      else if (typeof r.priceCents === 'number') /* loop309: drawer price contract */
        row.appendChild(badge(r.priceCents > 0
          ? '$' + (r.priceCents / 100).toLocaleString(document.documentElement.lang || undefined,
              { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : t('mkTabFree', 'Free'), 'is-cost'));
      row.addEventListener('click', function () {
        if (state !== myState309 || !state || state.tab !== 'plugins' || botId() !== plugBot309) return; /* loop309 */
        var b = bridge(); goOrStay(!!(b && b.openMarket), function () { b.openMarket({ pluginId: r.id }); });
      }); /* loop-continue B + loop309 */
      list.appendChild(row);
    });
    host.appendChild(list);
    if (shown.length > 80) host.appendChild(el('p', 'v2-note', tpl(t('v2TruncMarket', 'Showing first {n} of {m}. Open the plugin market to see all.'), { n: 80, m: shown.length })));
  }
  /* loopcont42 C: Ollama local models, read-only section in the
     tools tab. No download/delete controls exist (permission tier
     undecided) — the note says so in place instead of dead buttons.
     Unreachable is an honest retry card, never an empty list. */
  var ollama42Cache = null, ollama42Flight = null;
  function fmtBytes42(n) {
    if (n == null || n === '') return ''; /* loop100 */
    /* loop81: this copy missed the loopnight39 ladder every other
       size face has — 1048575 read "1024.0 KB", Infinity "Infinity
       TB", a negative "-5 B"; decimal point localized too. */
    n = Number(n);
    if (!isFinite(n) || n < 0) return ''; /* loop100: unknown model size claimed '0 B' */
    if (n < 1024) return Math.floor(n) + ' B';
    var u = ['KB', 'MB', 'GB', 'TB'], v = n / 1024, i = 0;
    while (v >= 1023.95 && i < 3) { v /= 1024; i++; }
    return v.toLocaleString(document.documentElement.lang || undefined,
      { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' ' + u[i];
  }
  function ollamaSection42() {
    var card = el('div', 'v2-card v2-pad v2-ollama44'); /* loopcont44 search yield hook */
    card.appendChild(el('b', 'v2-row-t', t('ollamaTitle', 'Local models (Ollama)')));
    card.appendChild(el('p', 'v2-note', t('ollamaNote', '')));
    var host = el('div', ''); card.appendChild(host);
    var paint = function (data, failed) {
      host.innerHTML = '';
      if (failed) {
        /* loopcont43: an expired session is not a dead local service —
           say login expired, no retry button that can never succeed. */
        if (failed === 'auth') {
          host.appendChild(el('p', 'v2-note', t('p39SessionExpired', 'Login expired. Sign in again.')));
          return;
        }
        host.appendChild(el('p', 'v2-note', t('ollamaUnreachable', 'Local model service did not respond')));
        var rb = el('button', 'v2-btn', t('aoRetry', 'Retry')); rb.type = 'button';
        rb.addEventListener('click', function () { ollama42Cache = null; load(true); });
        host.appendChild(rb);
        return;
      }
      /* loop109: bare Loading line, no skeleton/slow retry
         (loop108 registered) — the tab stateCard already carries
         both; retry re-runs load(true) (flight re-attach, the
         hosted deadline still lands the honest error card). */
      if (!data) { host.appendChild(stateCard('loading', t('v2Loading', 'Loading…'), function () { ollama42Cache = null; load(true); })); return; }
      var models = data.models || [];
      if (!models.length) { host.appendChild(el('p', 'v2-note', t('ollamaEmpty', 'No local models yet'))); return; }
      host.appendChild(el('p', 'v2-note', tpl(t('ollamaTotal', '{n} models · {size}'),
        { n: models.length, size: fmtBytes42(data.totalBytes) || '—' }))); /* loop100 */
      models.forEach(function (m) {
        var row = el('div', 'v2-row');
        row.appendChild(icon('data'));
        var main = el('div', 'v2-row-main');
        main.appendChild(el('b', 'v2-row-t', String(m.name || '')));
        var sub = [fmtBytes42(m.sizeBytes), m.parameterSize, m.quantization, m.family]
          .filter(Boolean).join(' · ');
        if (sub) main.appendChild(el('small', 'v2-row-sub', sub));
        var tags = el('span', 'v2-row-nm');
        if (m.running) tags.appendChild(badge(t('ollamaRunning', 'Running'), 'is-ok'));
        if (m.protected) tags.appendChild(badge(t('ollamaProtected', 'In use by knowledge base'), 'is-mut'));
        if (tags.children.length) main.appendChild(tags);
        row.appendChild(main);
        host.appendChild(row);
      });
    };
    var load = function (force) {
      if (!force && ollama42Cache && Date.now() - ollama42Cache.at < 60000) { paint(ollama42Cache.data); return; }
      paint(null);
      if (!ollama42Flight) {
        ollama42Flight = hj('/agent/hosted/ollama/models').then(function (j) {
          if (!(j && Array.isArray(j.models))) throw new Error('ollama');
          ollama42Cache = { at: Date.now(), data: j };
          return j;
        }).finally(function () { ollama42Flight = null; });
      }
      ollama42Flight.then(function (j) { if (host.isConnected) paint(j); })
        .catch(function (e) {
          if (!host.isConnected) return;
          var auth43 = e && (e.status === 401 || e.code === 401
            || /\b401\b|unauthor|login|session/i.test(String((e && (e.message || e.code)) || '')));
          paint(null, auth43 ? 'auth' : true);
        });
    };
    load(false);
    return card;
  }
  function render(keepScroll) {
    if (!root || !state) return;
    state._paintList = null;
    var oldBody = root.querySelector('.v2-body');
    var scroll = keepScroll && oldBody ? oldBody.scrollTop : 0;
    var ae = document.activeElement;
    var focusKey = (ae && root.contains(ae) && ae.getAttribute) ? ae.getAttribute('data-key') : null;
    var selStart = null, selEnd = null;
    if (focusKey && ae && typeof ae.selectionStart === 'number') { selStart = ae.selectionStart; selEnd = ae.selectionEnd; }
    root.innerHTML = '';
    var sheet = el('section', 'v2-sheet');
    var grab = el('div', 'v2-grabber'); grab.setAttribute('aria-hidden', 'true'); sheet.appendChild(grab);
    bindGrabber(grab, sheet);
    var hd = el('div', 'v2-hd');
    var titles = el('div', 'v2-hd-tx');
    var titleRow = el('div', 'v2-title-row');
    titleRow.appendChild(el('h2', 'v2-title', t('v2Cap', 'Capability')));
    /* sweepfix4: count merged into the title line, same words as
       badges + filter chips (tcReady/tcNeedsConfig/tcNotConnected);
       subtitle layer removed. */
    if (state.tab === 'tools' && state.tools && typeof state.tools === 'object') {
      var tt = Array.isArray(state.tools) ? state.tools : (Array.isArray(state.tools.tools) ? state.tools.tools : []); /* loopcont38 + loop305 */
      var cnt = tpl(t('tcCounts', '{n} ready · {m} needs setup · {k} not connected · {u} unconfirmed'), {
        n: tt.filter(function (x) { return x.availability === 'ready' || x.availability === 'configured'; }).length,
        m: tt.filter(function (x) { return x.availability === 'needs_config'; }).length,
        k: tt.filter(function (x) { return x.availability === 'not_connected'; }).length,
        u: tt.filter(function (x) { return x.availability !== 'ready' && x.availability !== 'configured' && x.availability !== 'needs_config' && x.availability !== 'not_connected'; }).length,
      });
      var cntEl = el('span', 'v2-count');
      cnt.split(' · ').forEach(function (seg) { cntEl.appendChild(el('span', 'v2-count-seg', seg)); });
      titleRow.appendChild(cntEl);
    }
    titles.appendChild(titleRow);
    hd.appendChild(titles);
    var x = el('button', 'v2-x'); x.type = 'button'; x.appendChild(icon('x', 'v2-x-ic')); x.setAttribute('aria-label', t('closeB', 'Close')); x.setAttribute('data-key', 'close');
    x.addEventListener('click', close); hd.appendChild(x);
    sheet.appendChild(hd);
    var tabs = el('div', 'v2-tabs'); tabs.setAttribute('role', 'tablist');
    [['tools', t('modelCapTools', 'Tools')], ['connectors', t('panelLinker', 'Connectors').replace(/\s*[\(（]MCP[\)）]\s*$/, '')], ['skills', t('panelSkills', 'Skills')], ['plugins', t('panelPlugins', 'Plugins')]].forEach(function (c) {
      var b = el('button', 'v2-tab' + (state.tab === c[0] ? ' is-on' : '')); b.type = 'button'; b.setAttribute('data-key', 'tab-' + c[0]);
      b.appendChild(icon(c[0], 'v2-tab-ic')); b.appendChild(el('span', 'v2-tab-t', c[1]));
      b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', state.tab === c[0] ? 'true' : 'false');
      b.tabIndex = state.tab === c[0] ? 0 : -1;
      b.addEventListener('click', function () { saveTabMem96(); var m96 = tabMem96[c[0]] || {}; state.msg = ''; /* loop160: stale saved/failed line leaked across tabs */ state.tab = c[0]; state.view = 'home'; state.skill = null; state.filter = m96.filter || 'all'; state.skillCat41 = m96.skillCat41 || 'all'; state.pluginCat42 = m96.pluginCat42 || 'all'; state.q = m96.q || ''; state.filtersOpen = !!m96.filtersOpen; render(); loadTab(c[0]); }); /* loopnight96: per-tab retention, not clear-on-switch */
      tabs.appendChild(b);
    });
    /* loopfix4 tablist arrows: manual activation (arrows move
       focus only, Enter/Space picks — no fetch per arrow), RTL
       mirrored, Home/End jump. */
    tabs.addEventListener('keydown', function (ev) {
      if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].indexOf(ev.key) < 0) return;
      var items = Array.prototype.slice.call(tabs.querySelectorAll('.v2-tab'));
      var i = items.indexOf(document.activeElement);
      if (i < 0) return;
      ev.preventDefault();
      var rtl = document.documentElement.dir === 'rtl';
      var next = ev.key === 'Home' ? 0 : ev.key === 'End' ? items.length - 1
        : (i + ((ev.key === 'ArrowRight') !== rtl ? 1 : -1) + items.length) % items.length;
      items.forEach(function (x, j) { x.tabIndex = j === next ? 0 : -1; });
      items[next].focus({ preventScroll: true });
    });
    sheet.appendChild(tabs);
    var body = el('div', 'v2-body');
    if (state.tab === 'tools') renderTools(body);
    else if (state.tab === 'connectors') renderConnectors(body);
    else if (state.tab === 'plugins') renderPlugins(body);
    else if (state.view === 'skill') renderSkillDetail(body);
    else if (state.view === 'editor') renderSkillEditor(body);
    else if (state.view === 'test') renderSkillTest(body);
    else if (state.view === 'log') renderSkillLog(body);
    else renderSkillsHome(body);
    sheet.appendChild(body);
    hubLinks(sheet);
    root.appendChild(sheet);
    paint134s(); /* loop134s: painted field baseline for the poll guard */
    scrollTabIntoView(tabs);
    root.querySelectorAll('.v2-tabs,.v2-chips,.v2-hubbar').forEach(function (rail) {
      rail.addEventListener('scroll', paintScrollFades, { passive: true });
    });
    paintScrollFades();
    requestAnimationFrame(paintScrollFades);
    if (keepScroll) body.scrollTop = scroll;
    if (focusKey) {
      var nf = root.querySelector('[data-key="' + focusKey.replace(/"/g, '') + '"]');
      if (nf) {
        nf.focus({ preventScroll: true });
        if (selStart != null && nf.setSelectionRange) { try { nf.setSelectionRange(selStart, selEnd); } catch (e) { /* noop */ } }
      }
    }
  }

  /* ---------- composer @skill picker ---------- */
  function insertSkillToken(sk) {
    var inp = document.getElementById('agInput'); if (!inp) return;
    var token = '@' + sk.name + ' ';
    var v = inp.value || '';
    /* loopnight110: the token was appended at the END, leaving the
       half-typed trigger in place ('请@Ali @Skill ') — and the
       synthetic input event then reopened the mention panel on
       the fresh '@Skill ' query. Replace the trigger token the
       owner actually typed (same splice as pickMentionCandidate)
       and close the panel the input event reopens. */
    var caret = inp.selectionStart == null ? v.length : inp.selectionStart;
    var upto = v.slice(0, caret);
    var at = Math.max(upto.lastIndexOf('@'), upto.lastIndexOf('＠'));
    var head, tail;
    if (at >= 0 && !/\n/.test(upto.slice(at + 1))) {
      head = upto.slice(0, at); tail = v.slice(caret).replace(/^\s+/, '');
    } else {
      head = v && !/\s$/.test(v) ? v + ' ' : v; tail = '';
    }
    inp.value = head + token + tail;
    inp.focus();
    var pos = (head + token).length;
    try { inp.setSelectionRange(pos, pos); } catch (e) { /* noop */ }
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  }
  function openSkillPicker() {
    open('skills');
  }
  function watchMentionPop() {
    var pop = document.getElementById('agMentionPop'); if (!pop || pop._v2Watched) return;
    pop._v2Watched = true;
    new MutationObserver(function () {
      if (pop.hidden || pop.querySelector('.v2-mention-skill')) return;
      var row = el('button', 'mention-row v2-mention-skill'); row.type = 'button';
      row.setAttribute('role', 'option'); row.setAttribute('aria-selected', 'false'); /* loop90: listbox child with no option role; never the keyboard-active row */
      row.appendChild(el('span', 'mention-name', '@ ' + t('v2PickSkill', 'Pick a skill')));
      row.addEventListener('mousedown', function (ev) { ev.preventDefault(); openSkillPicker(); });
      pop.appendChild(row);
    }).observe(pop, { childList: true, attributes: true, attributeFilter: ['hidden'] });
  }
  /* loop134s: the capability sheet froze while open -- tool
     availability/enabled, connector status, skill enabled/scan
     and plugin installed/price fetched once per open (preload
     only warmed the cache behind a closed sheet), so a change
     made elsewhere never landed and switches stayed live on
     stale rows. Same contract as loop133: 30s visible-only
     while the sheet is open on a home view (closed/detail/
     editor/test/log = zero requests), the current tab re-read
     through capRefresh with its SWR entry dropped first (SWR
     inside its ttl would serve the cached copy), repaint only
     when the sanitised data actually changed. Defers while a
     search debounce is pending, focus is in a field, a
     confirm/pick sheet is open, a tool switch is in flight, or
     any field differs from its painted baseline (search text is
     compared to state.q, its live value). A failed tab self-
     heals on the next good poll; a repeated failure does not
     repaint the same stale note. */
  var poll134sBusy = false;
  function fields134s() {
    if (!root) return [];
    return Array.prototype.slice.call(root.querySelectorAll('input,textarea,select'));
  }
  function fieldVal134s(x) {
    if (x.type === 'file') return 'f:' + ((x.files && x.files.length) || 0);
    if (x.type === 'checkbox' || x.type === 'radio') return 'c:' + (x.checked ? 1 : 0);
    return 'v:' + (x.value == null ? '' : x.value);
  }
  function paint134s() {
    fields134s().forEach(function (x) {
      if (x._base134s === undefined) x._base134s = fieldVal134s(x);
    });
  }
  function blocked134s() {
    if (document.querySelector('.bw-confirm-ov:not(.bw-closing),.bw-pick-ov:not([hidden])')) return true; /* loop135s */
    var ae = document.activeElement;
    if (ae && root && root.contains(ae)
      && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName || '')) return true;
    if (state && state.view && state.view !== 'home') { /* loop135s */
      /* a disabled detail button is an in-flight toggle/check */
      if (root && root.querySelector('.v2-body button[disabled]')) return true;
      if (state.view === 'editor' && state._edDraft && state.skill) {
        var auto135 = state.skill.autoApply || {};
        var d135 = state._edDraft;
        if (!!d135.enabled !== !!auto135.enabled
          || String(d135.kw || '') !== capStrs305(auto135.keywords).join(', ') /* loop306 */
          || String(d135.pat || '') !== capStrs305(auto135.urlPatterns).join('\n')) return true;
      }
    }
    return fields134s().some(function (x) {
      if (x.getAttribute && x.getAttribute('data-key') === 'search') {
        return (x.value || '') !== (state ? (state.q || '') : '');
      }
      if (x._base134s === undefined) {
        if (x.type === 'checkbox' || x.type === 'radio' || x.type === 'file') {
          x._base134s = fieldVal134s(x); return false;
        }
        return true;
      }
      return x._base134s !== fieldVal134s(x);
    });
  }
  function poll134sTick() {
    if (document.hidden || poll134sBusy || !root || root.hidden || !state) return;
    /* loop135s: skill detail/editor/test/log poll the skills leg;
       any other non-home view (none today) stays zero-request. */
    if (state.view && state.view !== 'home'
      && !(state.tab === 'skills' && state.skill)) return;
    if (searchTimer || blocked134s()) return;
    if (Object.keys(toolBusy134).some(function (k) { return toolBusy134[k]; })) return;
    if (Object.keys(connBusy305).some(function (k) { return connBusy305[k]; })) return; /* loop305 */
    if (Object.keys(skillBusy306).some(function (k) { return skillBusy306[k]; })) return; /* loop306 */
    var tab = state.tab;
    if (capFlight[capKey(tab)]) return;
    var b = bridge();
    if (b && b.swrDrop) {
      if (tab === 'tools') { b.swrDrop(toolPrefsPath()); b.swrDrop('/agent/hosted/mcp-connections'); }
      else if (tab === 'connectors') b.swrDrop('/agent/hosted/mcp-connections');
      else if (tab === 'skills') b.swrDrop('/agent/hosted/skills?bot=' + encodeURIComponent(botId()));
      else if (tab === 'plugins') b.swrDrop('/agent/market/catalog?bot=' + encodeURIComponent(botId()));
    }
    poll134sBusy = true;
    capRefresh(tab, true).catch(function () { /* stale/fail state already rendered */ })
      .then(function () { poll134sBusy = false; });
  }
  setInterval(poll134sTick, 30000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) poll134sTick();
  });
  window.addEventListener('online', poll134sTick);
  function bind() {
    capLastBot = botId(); capSchedule();
    setInterval(function () {
      if (document.hidden) return;
      var b = botId();
      if (b && b !== capLastBot) { capLastBot = b; capSchedule(); }
    }, 5000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) capSchedule(); });
    /* loopnight70: capability data frozen into bfcache restored
       stale with no visibility signal to refresh it. */
    window.addEventListener('pageshow', function (ev) { if (ev.persisted) capSchedule(); });
    var cap = document.getElementById('agPanelCap');
    if (cap && !cap._v2Bound) { cap._v2Bound = true; cap.addEventListener('click', function () { cap.setAttribute('aria-busy', 'true'); cap.classList.add('is-loading39'); open('tools', cap); requestAnimationFrame(function () { cap.removeAttribute('aria-busy'); cap.classList.remove('is-loading39'); }); }); /* loopcont39 instant feedback */ }
    watchMentionPop();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind); else bind();
  window.BwV2 = { open: open, close: close, openSkillPicker: openSkillPicker, _state: function () { return state; } };
})();
