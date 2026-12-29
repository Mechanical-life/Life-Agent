/* loopcont31: season & festival effects engine.
   One parameterized particle engine driven by a calendar config —
   four seasons (bounded by the lichun/lixia/liqiu/lidong term
   dates), key solar terms, and festivals (fixed solar dates +
   lunar dates via Intl chinese calendar, with a preset Spring
   Festival table as fallback). loopcont33: solar terms use a
   per-year Beijing term-date table (2025-2035), window = term
   day ±1; outside the table they degrade to fixed approximations
   (still ±1, but the centre day may be off by one). Lunar
   festivals likewise use a preset 2025-2035 solar-date table:
   some runtimes' Intl chinese calendar puts lunar new year a
   day off in 2027 (+1) and 2030 (-1), which would shift the
   whole springfest/lantern window; Intl is only the fallback
   outside the table years.
   Surfaces: chat empty state and login/account pages ONLY; never
   over composer or message text. pointer-events:none, low particle
   count, DPR capped, pauses when hidden, respects
   prefers-reduced-motion (badge only, no canvas), and a device
   switch (bw-feat-seasonfx, default on) removes everything at once.
   Dates use the user's local timezone. */
(function () {
  'use strict';
  if (window.BwSeasonFx) return;
  var KEY = 'bw-feat-seasonfx';
  function enabled() { try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; } }
  function lang() {
    var raw = String((document.documentElement && document.documentElement.lang) || 'en').toLowerCase();
    if (raw === 'zh-tw' || raw === 'zh-hk' || raw === 'zh-hant' || raw === 'zh-mo') return 'tw'; /* loop144 */
    var p = raw.split('-')[0];
    return ['zh','en','tw','ja','ko','es','fr','de','ru','pt','it','ar','hi','id','vi'].indexOf(p) >= 0 ? p : 'en';
  }
  /* Festival/season names, 15 languages. Order: spring summer autumn
     winter dongzhi lichun lixia liqiu lidong springfest lantern
     dragonboat qixi midautumn double9 newyear valentine halloween christmas */
  var NAMES = {
    zh: ['春','夏','秋','冬','冬至','立春','立夏','立秋','立冬','春节','元宵','端午','七夕','中秋','重阳','元旦','情人节','万圣节','圣诞'],
    tw: ['春','夏','秋','冬','冬至','立春','立夏','立秋','立冬','春節','元宵','端午','七夕','中秋','重陽','元旦','情人節','萬聖節','聖誕'],
    en: ['Spring','Summer','Autumn','Winter','Dongzhi (winter solstice)','Lichun (start of spring)','Lixia (start of summer)','Liqiu (start of autumn)','Lidong (start of winter)','Spring Festival','Lantern Festival','Dragon Boat Festival','Qixi','Mid-Autumn Festival','Double Ninth','New Year','Valentine’s Day','Halloween','Christmas'],
    ja: ['春','夏','秋','冬','冬至','立春','立夏','立秋','立冬','春節','元宵節','端午節','七夕','中秋節','重陽','元日','バレンタイン','ハロウィン','クリスマス'],
    ko: ['봄','여름','가을','겨울','동지','입춘','입하','입추','입동','춘절','원소절','단오','칠석','추석','중양절','새해','밸런타인데이','핼러윈','크리스마스'],
    es: ['Primavera','Verano','Otoño','Invierno','Dongzhi (solsticio de invierno)','Lichun (inicio de primavera)','Lixia (inicio de verano)','Liqiu (inicio de otoño)','Lidong (inicio de invierno)','Fiesta de Primavera','Fiesta de los Faroles','Fiesta del Bote Dragón','Qixi','Fiesta de Medio Otoño','Doble Nueve','Año Nuevo','San Valentín','Halloween','Navidad'],
    fr: ['Printemps','Été','Automne','Hiver','Dongzhi (solstice d’hiver)','Lichun (début du printemps)','Lixia (début de l’été)','Liqiu (début de l’automne)','Lidong (début de l’hiver)','Fête du Printemps','Fête des Lanternes','Fête des Bateaux-Dragons','Qixi','Fête de la Mi-Automne','Double Neuf','Nouvel An','Saint-Valentin','Halloween','Noël'],
    de: ['Frühling','Sommer','Herbst','Winter','Dongzhi (Wintersonnenwende)','Lichun (Frühlingsbeginn)','Lixia (Sommerbeginn)','Liqiu (Herbstbeginn)','Lidong (Winterbeginn)','Frühlingsfest','Laternenfest','Drachenbootfest','Qixi','Mittherbstfest','Doppel-Neun','Neujahr','Valentinstag','Halloween','Weihnachten'],
    ru: ['Весна','Лето','Осень','Зима','Дунчжи (зимнее солнцестояние)','Личунь (начало весны)','Лися (начало лета)','Лицю (начало осени)','Лидун (начало зимы)','Праздник весны','Праздник фонарей','Праздник драконьих лодок','Циси','Праздник середины осени','Двойная девятка','Новый год','День святого Валентина','Хэллоуин','Рождество'],
    pt: ['Primavera','Verão','Outono','Inverno','Dongzhi (solstício de inverno)','Lichun (início da primavera)','Lixia (início do verão)','Liqiu (início do outono)','Lidong (início do inverno)','Festival da Primavera','Festival das Lanternas','Festival do Barco-Dragão','Qixi','Festival do Meio Outono','Duplo Nove','Ano Novo','Dia dos Namorados','Halloween','Natal'],
    it: ['Primavera','Estate','Autunno','Inverno','Dongzhi (solstizio d’inverno)','Lichun (inizio primavera)','Lixia (inizio estate)','Liqiu (inizio autunno)','Lidong (inizio inverno)','Festa di Primavera','Festa delle Lanterne','Festa delle Barche Drago','Qixi','Festa di Metà Autunno','Doppio Nove','Capodanno','San Valentino','Halloween','Natale'],
    ar: ['الربيع','الصيف','الخريف','الشتاء','دونغتشي (الانقلاب الشتوي)','ليتشون (بداية الربيع)','ليشيا (بداية الصيف)','ليتشيو (بداية الخريف)','ليدونغ (بداية الشتاء)','عيد الربيع','عيد الفوانيس','عيد قوارب التنين','تشيشي','عيد منتصف الخريف','التسعة المزدوجة','رأس السنة','عيد الحب','الهالوين','عيد الميلاد'],
    hi: ['वसंत','ग्रीष्म','शरद','शीत','दोंगझी (शीत अयनांत)','लीचुन (वसंत आरंभ)','लीशिया (ग्रीष्म आरंभ)','लीचिउ (शरद आरंभ)','लीदोंग (शीत आरंभ)','वसंत त्योहार','लालटेन त्योहार','ड्रैगन बोट त्योहार','चीशी','मध्य-शरद त्योहार','दोहरा नौ','नया साल','वैलेंटाइन दिवस','हैलोवीन','क्रिसमस'],
    id: ['Musim Semi','Musim Panas','Musim Gugur','Musim Dingin','Dongzhi (titik balik matahari musim dingin)','Lichun (awal musim semi)','Lixia (awal musim panas)','Liqiu (awal musim gugur)','Lidong (awal musim dingin)','Festival Musim Semi','Festival Lampion','Festival Perahu Naga','Qixi','Festival Pertengahan Musim Gugur','Sembilan Ganda','Tahun Baru','Hari Valentine','Halloween','Natal'],
    vi: ['Xuân','Hạ','Thu','Đông','Đông chí','Lập xuân','Lập hạ','Lập thu','Lập đông','Tết Nguyên đán','Tết Nguyên tiêu','Tết Đoan ngọ','Thất tịch','Tết Trung thu','Trùng dương','Năm mới','Lễ tình nhân','Halloween','Giáng sinh']
  };
  var KEYS = ['spring','summer','autumn','winter','dongzhi','lichun','lixia','liqiu','lidong','springfest','lantern','dragonboat','qixi','midautumn','double9','newyear','valentine','halloween','christmas'];
  function nameOf(key) { var i = KEYS.indexOf(key); var t = NAMES[lang()] || NAMES.en; return i >= 0 ? t[i] : key; }

  /* Particle presets: shape + colours per theme. Dark = luminous on
     black; light = soft blue-grey / muted tones, never glaring. */
  var PRESETS = {
    spring:    { shape: 'petal',   dark: ['#f6c6d8', '#f9e2ec', '#b7e3c0'], light: ['#e58bb1', '#f2b8cd', '#7fbf8f'], n: 26 },
    summer:    { shape: 'spot',    dark: ['#7fe3d0', '#bfefff', '#ffe9a8'], light: ['#2fa8a0', '#6fc3df', '#e3b94e'], n: 22 },
    autumn:    { shape: 'leaf',    dark: ['#f0a35e', '#d96f4e', '#f6cf8b'], light: ['#c96a2e', '#b84e32', '#d99a3d'], n: 26 },
    winter:    { shape: 'snow',    dark: ['#ffffff', '#e8f2ff', '#cfe4ff'], light: ['#8fb4d9', '#a9c6e4', '#7d9fc4'], n: 34 },
    dongzhi:   { shape: 'snow',    dark: ['#ffffff', '#e8f2ff', '#ffd9a0'], light: ['#8fb4d9', '#a9c6e4', '#d9a05b'], n: 40 },
    springfest:{ shape: 'lantern', dark: ['#ff5a4e', '#ffb84e', '#ffd98a'], light: ['#d93a2e', '#e08a1e', '#c9a227'], n: 30 },
    lantern:   { shape: 'lantern', dark: ['#ffb84e', '#ff7a5c', '#ffe9a8'], light: ['#e08a1e', '#d95f43', '#c9a227'], n: 30 },
    dragonboat:{ shape: 'leaf',    dark: ['#7fe3a0', '#bfe8c8', '#ffe9a8'], light: ['#2e9e5b', '#5cb87a', '#c9a227'], n: 28 },
    qixi:      { shape: 'spark',   dark: ['#f6c6d8', '#cfe4ff', '#ffffff'], light: ['#e58bb1', '#7d9fc4', '#b48ce0'], n: 28 },
    midautumn: { shape: 'moon',    dark: ['#ffe9a8', '#fff6d8', '#f6cf8b'], light: ['#d9a83d', '#e8c46a', '#b8862e'], n: 24 },
    double9:   { shape: 'leaf',    dark: ['#f6cf8b', '#f0a35e', '#e8b4d8'], light: ['#d99a3d', '#c96a2e', '#c97ba8'], n: 26 },
    newyear:   { shape: 'spark',   dark: ['#ffd98a', '#ffffff', '#ffb84e'], light: ['#c9a227', '#8fb4d9', '#e08a1e'], n: 32 },
    valentine: { shape: 'petal',   dark: ['#ff8fab', '#f6c6d8', '#ffffff'], light: ['#e0557a', '#e58bb1', '#c94e6e'], n: 28 },
    halloween: { shape: 'spark',   dark: ['#ff9a3d', '#b48ce0', '#ffd98a'], light: ['#d97a1e', '#8a63c9', '#c96a2e'], n: 26 },
    christmas: { shape: 'snow',    dark: ['#ffffff', '#b7e3c0', '#ffb0a8'], light: ['#8fb4d9', '#4e9e6a', '#d95f5f'], n: 36 }
  };
  /* Preset Spring Festival dates (fallback when Intl chinese
     calendar is unavailable); coverage 2025-2035. Outside that,
     or without Intl, the other lunar festivals do not run at
     all — fixed solar festivals and solar terms still do. */
  var CNY = { 2025:'2025-01-29',2026:'2026-02-17',2027:'2027-02-06',2028:'2028-01-26',2029:'2029-02-13',2030:'2030-02-03',2031:'2031-01-23',2032:'2032-02-11',2033:'2033-01-31',2034:'2034-02-19',2035:'2035-02-08' };
  /* Lunar festival solar dates 2025-2035 (published almanac
     tables, several sources agree on every cell). These win
     over Intl inside the table years — see header. Extend
     together with TERM_DATES before 2036. */
  /* loopcont34: extended to 2035. 2031-2035 derived from the Intl
     chinese calendar and cross-checked: springfest equals the CNY
     preset table every year (Intl is not shifted in those years,
     unlike 2027/2030), so the sibling festivals from the same
     calendar are consistent. */
  var LUNAR_FEST_DATES = {
    springfest: { 2025:'01-29',2026:'02-17',2027:'02-06',2028:'01-26',2029:'02-13',2030:'02-03',2031:'01-23',2032:'02-11',2033:'01-31',2034:'02-19',2035:'02-08' },
    lantern:    { 2025:'02-12',2026:'03-03',2027:'02-20',2028:'02-09',2029:'02-27',2030:'02-17',2031:'02-06',2032:'02-25',2033:'02-14',2034:'03-05',2035:'02-22' },
    dragonboat: { 2025:'05-31',2026:'06-19',2027:'06-09',2028:'05-28',2029:'06-16',2030:'06-05',2031:'06-24',2032:'06-12',2033:'06-01',2034:'06-20',2035:'06-10' },
    qixi:       { 2025:'08-29',2026:'08-19',2027:'08-08',2028:'08-26',2029:'08-16',2030:'08-05',2031:'08-24',2032:'08-12',2033:'08-01',2034:'08-20',2035:'08-10' },
    midautumn:  { 2025:'10-06',2026:'09-25',2027:'09-15',2028:'10-03',2029:'09-22',2030:'09-12',2031:'10-01',2032:'09-19',2033:'09-08',2034:'09-27',2035:'09-16' },
    double9:    { 2025:'10-29',2026:'10-18',2027:'10-08',2028:'10-26',2029:'10-16',2030:'10-05',2031:'10-24',2032:'10-12',2033:'10-01',2034:'10-20',2035:'10-09' }
  };
  /* Solar-term days (Beijing date of the term instant), 2025-2035.
     Values cross-checked against published Beijing almanac tables
     (2025-2028) and a solar-longitude computation (Meeus apparent
     longitude = 315/45/135/225/270 deg; 2029-2030 instants sit
     hours from midnight, so the date cannot flip). Window = term
     day ±1. Outside 2025-2035 TERM_FALLBACK centres apply: the
     window stays 3 days but may sit one day off the real term —
     extend this table before 2036 instead of trusting fallback. */
  /* loopcont34: extended to 2035 by the same Meeus apparent-
     longitude computation; it reproduces all 30 cells of the
     2025-2030 table exactly (unit34). 2035 lixia/liqiu instants
     sit minutes before Beijing midnight — the ±1 window covers
     either centre day. Extend again before 2036. */
  var TERM_DATES = {
    lichun:  { 2025:'02-03',2026:'02-04',2027:'02-04',2028:'02-04',2029:'02-03',2030:'02-04',2031:'02-04',2032:'02-04',2033:'02-03',2034:'02-04',2035:'02-04' },
    lixia:   { 2025:'05-05',2026:'05-05',2027:'05-06',2028:'05-05',2029:'05-05',2030:'05-05',2031:'05-06',2032:'05-05',2033:'05-05',2034:'05-05',2035:'05-05' },
    liqiu:   { 2025:'08-07',2026:'08-07',2027:'08-08',2028:'08-07',2029:'08-07',2030:'08-07',2031:'08-08',2032:'08-07',2033:'08-07',2034:'08-07',2035:'08-07' },
    lidong:  { 2025:'11-07',2026:'11-07',2027:'11-07',2028:'11-07',2029:'11-07',2030:'11-07',2031:'11-07',2032:'11-07',2033:'11-07',2034:'11-07',2035:'11-07' },
    dongzhi: { 2025:'12-21',2026:'12-22',2027:'12-22',2028:'12-21',2029:'12-21',2030:'12-22',2031:'12-22',2032:'12-21',2033:'12-21',2034:'12-22',2035:'12-22' }
  };
  var TERM_FALLBACK = { lichun:'02-04', lixia:'05-05', liqiu:'08-07', lidong:'11-07', dongzhi:'12-21' };
  function mdDate(year, md) {
    return new Date(year, parseInt(md.slice(0, 2), 10) - 1, parseInt(md.slice(3, 5), 10), 12);
  }
  function termDate(year, key) {
    return mdDate(year, (TERM_DATES[key] && TERM_DATES[key][year]) || TERM_FALLBACK[key]);
  }
  function lunarMD(date) {
    try {
      var fmt = new Intl.DateTimeFormat('en-u-ca-chinese', { month: 'numeric', day: 'numeric' });
      /* A runtime without the chinese calendar silently falls back
         to gregorian; that would read solar Jan 1 as lunar 1/1. */
      if (fmt.resolvedOptions().calendar !== 'chinese') return null;
      var parts = fmt.formatToParts(date);
      var m = 0, d = 0, leap = false;
      parts.forEach(function (p) {
        if (p.type === 'month') { m = parseInt(p.value, 10); leap = /bis$/.test(p.value); }
        if (p.type === 'day') d = parseInt(p.value, 10);
      });
      if (m && d) return { m: m, d: d, leap: leap };
    } catch (e) { /* fall through */ }
    return null;
  }
  function dayDiff(a, b) { return Math.round((new Date(a.getFullYear(), a.getMonth(), a.getDate()) - new Date(b.getFullYear(), b.getMonth(), b.getDate())) / 864e5); }
  /* Preset lunar festival within ±1 day, or null. Neighbouring
     years checked so an eve in late December still resolves. */
  function lunarFestTable(date) {
    var keys = ['springfest', 'lantern', 'dragonboat', 'qixi', 'midautumn', 'double9'];
    for (var i = 0; i < keys.length; i++) {
      for (var dy = -1; dy <= 1; dy++) {
        var y = date.getFullYear() + dy;
        var md = LUNAR_FEST_DATES[keys[i]][y];
        if (md && Math.abs(dayDiff(date, mdDate(y, md))) <= 1) return keys[i];
      }
    }
    return null;
  }
  function seasonOf(date) {
    var y = date.getFullYear();
    if (dayDiff(date, termDate(y, 'lidong')) >= 0) return 'winter';
    if (dayDiff(date, termDate(y, 'liqiu')) >= 0) return 'autumn';
    if (dayDiff(date, termDate(y, 'lixia')) >= 0) return 'summer';
    if (dayDiff(date, termDate(y, 'lichun')) >= 0) return 'spring';
    return 'winter';
  }
  /* Resolve what runs today. Window discipline (Liam 2026-12-22):
     festivals run ONLY the day before + the day + the day after
     (3 days); solar terms likewise ±1 day around the term date
     (TERM_DATES). Outside every window NOTHING runs — no
     season-long drifting particles, no badge. One badge only:
     a festival outranks a solar term on overlap days, and a
     lunar festival outranks a fixed solar festival. */
  function current(date) {
    date = date || new Date();
    var m = date.getMonth() + 1, d = date.getDate();
    var fest = lunarFestTable(date);
    /* Inside the preset years the table is authoritative, even
       when it says "no festival" — Intl is not consulted, so its
       2027/2030 new-year shift cannot move a window. */
    var lunar = (!fest && (date.getFullYear() < 2025 || date.getFullYear() > 2035)) ? lunarMD(date) : null; /* loopcont34 */
    if (fest) { /* preset lunar festival, done */ }
    else if (lunar) {
      /* Leap months (Intl "5bis" etc.) carry no festival: without
         this, 2028 leap-5th month would rerun dragonboat a month
         late. Sole exception: springfest eve may fall in a leap
         12th month, recognised by tomorrow being lunar 1/1. */
      if (!lunar.leap && lunar.m === 1 && (lunar.d === 1 || lunar.d === 2)) fest = 'springfest';
      else if (lunar.m === 12 && lunar.d >= 29) {
        var tmr = lunarMD(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, 12));
        if (tmr && !tmr.leap && tmr.m === 1 && tmr.d === 1) fest = 'springfest'; /* eve only */
      }
      else if (!lunar.leap && lunar.m === 1 && lunar.d >= 14 && lunar.d <= 16) fest = 'lantern';
      else if (!lunar.leap && lunar.m === 5 && lunar.d >= 4 && lunar.d <= 6) fest = 'dragonboat';
      else if (!lunar.leap && lunar.m === 7 && lunar.d >= 6 && lunar.d <= 8) fest = 'qixi';
      else if (!lunar.leap && lunar.m === 8 && lunar.d >= 14 && lunar.d <= 16) fest = 'midautumn';
      else if (!lunar.leap && lunar.m === 9 && lunar.d >= 8 && lunar.d <= 10) fest = 'double9';
    } else {
      var cny = CNY[date.getFullYear()];
      if (cny) { var diff = dayDiff(date, new Date(cny + 'T12:00:00')); if (diff >= -1 && diff <= 1) fest = 'springfest'; }
    }
    if (!fest) {
      if ((m === 12 && d === 31) || (m === 1 && d <= 2)) fest = 'newyear';
      else if (m === 2 && d >= 13 && d <= 15) fest = 'valentine';
      else if ((m === 10 && d >= 30) || (m === 11 && d === 1)) fest = 'halloween';
      else if (m === 12 && d >= 24 && d <= 26) fest = 'christmas';
    }
    var term = null;
    var termKeys = ['lichun', 'lixia', 'liqiu', 'lidong', 'dongzhi'];
    for (var ti = 0; ti < termKeys.length && !term; ti++) {
      /* Neighbouring years too, so a window crossing Jan 1 or a
         month end still resolves by day difference, not by
         month/day ranges. */
      for (var dy = -1; dy <= 1; dy++) {
        var diff = dayDiff(date, termDate(date.getFullYear() + dy, termKeys[ti]));
        if (diff >= -1 && diff <= 1) { term = termKeys[ti]; break; }
      }
    }
    var season = seasonOf(date);
    var key = fest || (term === 'dongzhi' ? 'dongzhi' : term ? season : null);
    return { key: key, active: !!key, season: season, festival: fest, term: term, name: nameOf(fest || term || season), preset: PRESETS[key || season] };
  }
  function overrideDate() {
    try {
      var q = new URLSearchParams(location.search).get('seasonfx');
      var v = q || localStorage.getItem('bw-seasonfx-date') || '';
      if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return new Date(v + 'T12:00:00');
    } catch (e) {}
    return null;
  }

  var canvas = null, badge = null, raf = 0, parts = [], cur = null, host = null;
  function isDark() {
    var t = document.documentElement.getAttribute('data-theme');
    if (t === 'ink' || t === 'dark') return true;
    if (t === 'light') return false;
    return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function reduced() { return !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function surface() {
    var empty = document.getElementById('agEmpty');
    if (empty && !empty.hidden) return { kind: 'chat', empty: empty };
    if (document.querySelector('input[type="password"]') || /\/(account|login)/.test(location.pathname)) return { kind: 'auth' };
    return null;
  }
  function teardown() {
    if (raf) cancelAnimationFrame(raf); raf = 0;
    if (canvas && canvas.parentNode) canvas.parentNode.removeChild(canvas);
    if (badge && badge.parentNode) badge.parentNode.removeChild(badge);
    canvas = null; badge = null; parts = []; host = null;
  }
  function spawn(w, h, preset) {
    var colors = isDark() ? preset.dark : preset.light;
    var count = Math.round(preset.n * (w < 480 ? 0.6 : 1));
    parts = [];
    for (var i = 0; i < count; i++) {
      parts.push({
        x: Math.random() * w, y: Math.random() * h,
        r: 1.6 + Math.random() * 3.4, vy: 0.25 + Math.random() * 0.75,
        vx: (Math.random() - 0.5) * 0.35, ph: Math.random() * 6.28,
        rot: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.02,
        c: colors[i % colors.length], a: 0.35 + Math.random() * 0.5
      });
    }
  }
  function drawShape(ctx, p, shape) {
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = p.a; ctx.fillStyle = p.c; ctx.strokeStyle = p.c;
    if (shape === 'petal' || shape === 'leaf') {
      ctx.beginPath(); ctx.ellipse(0, 0, p.r * 1.5, p.r * 0.8, 0, 0, 6.29); ctx.fill();
      if (shape === 'leaf') { ctx.beginPath(); ctx.moveTo(-p.r * 1.5, 0); ctx.lineTo(p.r * 1.7, 0); ctx.lineWidth = 0.8; ctx.stroke(); }
    } else if (shape === 'lantern') {
      var w = p.r * 2.6, h = p.r * 2.1;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(-w / 2, -h / 2, w, h, h / 2); else ctx.rect(-w / 2, -h / 2, w, h);
      ctx.fill();
      ctx.globalAlpha = p.a * 0.22; ctx.beginPath(); ctx.arc(0, 0, p.r * 1.9, 0, 6.29); ctx.fill();
    } else if (shape === 'moon') {
      ctx.beginPath(); ctx.arc(0, 0, p.r * 1.5, 0, 6.29); ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath(); ctx.arc(p.r * 0.9, -p.r * 0.4, p.r * 1.25, 0, 6.29); ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
    } else if (shape === 'spot') {
      var g = ctx.createRadialGradient(0, 0, 0, 0, 0, p.r * 4);
      g.addColorStop(0, p.c); g.addColorStop(1, 'transparent');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, p.r * 4, 0, 6.29); ctx.fill();
    } else if (shape === 'spark') {
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(-p.r * 1.6, 0); ctx.lineTo(p.r * 1.6, 0);
      ctx.moveTo(0, -p.r * 1.6); ctx.lineTo(0, p.r * 1.6);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(0, 0, p.r * 0.55, 0, 6.29); ctx.fill();
    } else { /* snow */
      ctx.beginPath(); ctx.arc(0, 0, p.r * 0.8, 0, 6.29); ctx.fill();
      if (p.r > 3.4) {
        ctx.lineWidth = 0.9; ctx.beginPath();
        for (var k = 0; k < 3; k++) {
          var a = k * Math.PI / 3;
          ctx.moveTo(-Math.cos(a) * p.r * 1.5, -Math.sin(a) * p.r * 1.5);
          ctx.lineTo(Math.cos(a) * p.r * 1.5, Math.sin(a) * p.r * 1.5);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  function frame() {
    raf = 0;
    if (!canvas || document.hidden) return;
    var ctx = canvas.getContext('2d'); if (!ctx) return;
    var w = canvas.width, h = canvas.height, t = Date.now() / 1000;
    ctx.clearRect(0, 0, w, h);
    var rising = cur && (cur.key === 'summer' || cur.key === 'lantern' || cur.key === 'springfest');
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i];
      p.y += rising ? -p.vy * 0.55 : p.vy;
      p.x += p.vx + Math.sin(t * 0.9 + p.ph) * 0.22;
      p.rot += p.vr;
      if (p.y > h + 14) { p.y = -14; p.x = Math.random() * w; }
      if (p.y < -14) { p.y = h + 14; p.x = Math.random() * w; }
      if (p.x > w + 14) p.x = -14; if (p.x < -14) p.x = w + 14;
      drawShape(ctx, p, cur.preset.shape);
    }
    raf = requestAnimationFrame(frame);
  }
  function refresh() {
    if (!enabled()) { teardown(); return; }
    var s = surface();
    if (!s) { teardown(); return; }
    cur = current(overrideDate() || new Date());
    if (!cur.active) { teardown(); return; } /* outside 3-day windows: zero residue */
    var wantHost = s.kind === 'chat' ? (document.querySelector('.ag-main') || document.body) : document.body;
    if (host !== wantHost || !badge) {
      teardown(); host = wantHost;
      badge = document.createElement('div');
      badge.className = 'bw-season-badge'; badge.setAttribute('aria-hidden', 'true');
      badge.style.cssText = 'pointer-events:none;font-size:12px;letter-spacing:.08em;opacity:.75;text-align:center;margin:6px auto 0;color:inherit';
      if (s.kind === 'chat' && s.empty) s.empty.appendChild(badge);
      else { badge.style.cssText += ';position:fixed;top:calc(env(safe-area-inset-top,0px) + 10px);inset-inline-end:14px;z-index:5;margin:0'; document.body.appendChild(badge); }
      if (!reduced()) {
        canvas = document.createElement('canvas');
        canvas.className = 'bw-season-fx'; canvas.setAttribute('aria-hidden', 'true');
        canvas.style.cssText = 'position:' + (s.kind === 'chat' ? 'absolute' : 'fixed') + ';inset:0;width:100%;height:100%;pointer-events:none;z-index:0';
        if (s.kind === 'chat' && getComputedStyle(wantHost).position === 'static') wantHost.style.position = 'relative';
        wantHost.insertBefore(canvas, wantHost.firstChild);
      }
    }
    if (badge) badge.textContent = '· ' + cur.name + ' ·';
    if (canvas) {
      var r = host.getBoundingClientRect();
      var dpr = Math.min(1.5, window.devicePixelRatio || 1);
      var w = Math.max(1, Math.round((s.kind === 'chat' ? r.width : innerWidth) * dpr));
      var h = Math.max(1, Math.round((s.kind === 'chat' ? r.height : innerHeight) * dpr));
      if (canvas.width !== w || canvas.height !== h || !parts.length) { canvas.width = w; canvas.height = h; spawn(w, h, cur.preset); }
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) { if (raf) cancelAnimationFrame(raf); raf = 0; }
    else refresh();
  });
  window.addEventListener('bw-feat', function (e) { if (e && e.detail && e.detail.key === KEY) refresh(); });
  window.addEventListener('storage', function (e) { if (e.key === KEY) refresh(); });
  window.addEventListener('resize', function () { parts = []; refresh(); });
  try {
    new MutationObserver(function () { refresh(); }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    var emptyEl = document.getElementById('agEmpty');
    if (emptyEl) new MutationObserver(function () { refresh(); }).observe(emptyEl, { attributes: true, attributeFilter: ['hidden'] });
  } catch (e) {}
  setInterval(refresh, 4000); /* surface/date rollover, cheap */
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', refresh);
  refresh();
  window.BwSeasonFx = { current: current, refresh: refresh, enabled: enabled, teardown: teardown, terms: TERM_DATES, lunarFest: LUNAR_FEST_DATES };
})();
