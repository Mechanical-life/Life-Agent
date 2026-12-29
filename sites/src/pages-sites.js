// bute. / help. rendering for both sites (hq. is in hq.js, chat. in pages-chat.js, shop. in shop.js).
// bute: two lines on one site — "user downloads" (the client, line=client) and "node packages" (volunteer nodes, line=node) kept separate;
//   the manifest shape is finalized here; releases come from configuration; unreleased shows "coming soon"; forced upgrades are only for security issues.
// help: FAQ + the help@ support email + ticket notes (linking to the main site's support system, never faking a ticket system) + a status-page block
//   (reads the data/status.json agreed format — written by this process's own self-check writer, see
//   collectSelfStatus below; with no file, shows "no data yet").
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { page, rv, esc } from './chrome.js';
import { pick } from './i18n.js';
import { bundledManifestReleases } from './downloads.js';

// —— bute. release list (manifest shape finalized) ——
// { name, version, platform, url, sha256, size, releasedAt, notes, line: 'client'|'node', security: bool }
const relStr = (v) => (typeof v === 'string' ? v : '');
export function buildManifest(cfg) {
  const c = cfg && typeof cfg === 'object' ? cfg : {};
  // Emergency retraction (HQ delisting list): delisted versions are hidden from both the manifest and the download page
  const delisted = new Set(Array.isArray(c.buteDelisted) ? c.buteDelisted.filter(v => typeof v === 'string') : []);
  // T-85: releases bundled with the site package (the framework package)
  // come first — they are the live public downloads; configured releases
  // follow. A delisted version hides bundled entries too.
  // loopnight34: shape-guard every row — a malformed config entry (null
  // row, non-array releases, NaN/negative size, javascript: url) must not
  // 500 the manifest/bute/HQ pages or render a live script href.
  const rows = (list) => (Array.isArray(list) ? list : [])
    .filter(r => r && typeof r === 'object' && !Array.isArray(r) && !delisted.has(relStr(r.version)));
  const visible = [...rows(bundledManifestReleases()), ...rows(c.releases)];
  const releases = visible.map(r => ({
    name: relStr(r.name) || 'botwork-node', version: relStr(r.version), platform: relStr(r.platform),
    url: /^https?:\/\//i.test(relStr(r.url)) || relStr(r.url).startsWith('/') ? relStr(r.url) : '',
    sha256: relStr(r.sha256),
    size: Number.isFinite(r.size) && r.size > 0 ? Math.floor(r.size) : 0,
    releasedAt: relStr(r.releasedAt), notes: relStr(r.notes),
    line: r.line === 'client' ? 'client' : 'node',
    security: Boolean(r.security),
  }));
  return {
    product: 'botwork-node',
    generatedAt: new Date().toISOString(),
    latest: releases.length ? releases[0].version : null,
    releases,
  };
}


export function butePage(ctx) {
  const c = pick('bute', ctx.lang);
  const rels = buildManifest(ctx.cfg).releases;
  const steps = c.steps.map((s, i) => rv(`<div class="card"><p class="kicker" style="margin-bottom:8px">${String(i + 1).padStart(2, '0')}</p><h2 class="card-t">${s[0]}</h2><p class="mut small">${s[1]}</p></div>`, i)).join('');
  const humanSize = (n) => { /* loopnight39: boundary promotion + GB (was 1024.0 KB / 1024.00 MB) */
  if (!Number.isFinite(n) || n < 0) return '—'; /* loop100: real 0 is '0 B' */
  if (n < 1024) return `${Math.floor(n)} B`;
  const u = ['KB', 'MB', 'GB', 'TB']; let v = n / 1024, i = 0;
  while (v >= 1023.95 && i < 3) { v /= 1024; i++; }
  /* loop100: one decimal at every tier (MB alone kept 2, so the
     download page read '25.00 MB' where chat read '25.0 MB'). */
  return `${v.toLocaleString(ctx.lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ${u[i]}`;
};
  // T-162 compaction: two lines instead of title + meta table + big
  // button row — name and the "latest" badge share line one (platform
  // and security ride it as pills when present), and one compact meta
  // line (platform · size · date) carries the small download button at
  // its right edge. Same facts as before, roughly half the height.
  /* loop81: releasedAt painted raw (ISO shape) in every language;
     date-only values pin UTC so the day never shifts by server zone,
     unparseable manifest text stays as written. */
  const relDate81 = (s) => {
    const raw = String(s || '').trim();
    if (!raw) return '—';
    const d = new Date(raw);
    if (isNaN(d.getTime())) return raw;
    const o = { year: 'numeric', month: 'short', day: 'numeric' };
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) o.timeZone = 'UTC';
    return d.toLocaleDateString(ctx.lang, o);
  };
  const card = (r, i, isLatest) => rv(`<div class="card dl-card">
      <div class="dl-hd"><strong class="dl-name">${esc(r.name || 'botwork-node')} ${esc(r.version || '')}</strong>${isLatest ? `<span class="pill warn">${c.cur}</span>` : ''}${r.security ? `<span class="pill warn">${c.forcePill}</span>` : ''}</div>
      <div class="dl-ft"><span class="dl-meta">${esc(r.platform || '')} · ${r.size ? esc(humanSize(r.size)) : '—'} · ${esc(relDate81(r.releasedAt))}</span>${r.url ? `<a class="btn sm primary" href="${esc(r.url)}" data-fly>${c.dl}</a>` : ''}</div>
      ${r.sha256 ? `<p class="dl-notes mono" style="word-break:break-all">${esc(c.sum || 'SHA-256')} ${esc(r.sha256)}</p>` : ''}<!-- loopcont24: step 2 tells users to verify the SHA-256, but the card never showed it (dict key c.sum existed unused) -->
      ${r.notes ? `<p class="dl-notes">${esc(r.notes)}</p>` : ''}
    </div>`, i);
  // No release on a line: the "coming soon" card must respect the session
  // (T-85) — a signed-in visitor is never told to register; they get
  // their account state instead. Signed-out visitors get the register CTA.
  const soonCard = (offset) => ctx.user
    ? rv(`<div class="card" style="text-align:center;padding:34px 26px"><h2 class="card-t">${c.soon}</h2><p class="mut small">${c.soonP}</p><p class="small" style="margin-top:10px">${esc((c.signedInAs || '').replace('{name}', () => ctx.user.display_name || ctx.user.email || ''))}</p><div class="btnrow" style="justify-content:center"><a class="btn" href="${ctx.links.auth}/account">${c.acctCta}</a></div></div>`, offset)
    : rv(`<div class="card" style="text-align:center;padding:34px 26px"><h2 class="card-t">${c.soon}</h2><p class="mut small">${c.soonP}</p><div class="btnrow" style="justify-content:center"><a class="btn primary" href="${ctx.links.auth}/register">${c.soonCta}</a></div></div>`, offset);
  const lineSection = (title, desc, list, offset, id) => `
    <section class="blk" id="${id}"><h2 class="sec">${title}</h2><p class="lede">${desc}</p>
    <div class="grid" style="gap:14px;margin-top:18px">${list.length
      ? list.map((r, i) => card(r, offset + i, i === 0)).join('')
      : soonCard(offset)}
    </div></section>`;
  const client = rels.filter(r => r.line === 'client');
  const node = rels.filter(r => r.line !== 'client');
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">BUTE · Distribution</p><h1 style="font-size:clamp(30px,5vw,44px);line-height:1.2;margin:0 0 12px">${c.h}</h1><p class="lede">${c.sub}</p>`, 0)}
    <div class="arch" style="margin-top:30px">${steps}</div>
    ${lineSection(c.clientT, c.clientP, client, 1, 'client')}
    ${lineSection(c.nodeT, c.nodeP, node, 2, 'node')}</div>`;
  return page({ ...ctx, site: 'bute', title: c.t, desc: c.sub, body });
}


// Status page data: data/status.json agreed format { updatedAt, services: [{ name, status, note }] }.
// No file / corrupt file -> null (the page shows "no data yet" and does not error).
export function loadStatus(cfg) {
  try {
    const data = JSON.parse(readFileSync(cfg.statusPath, 'utf8'));
    if (!data || !Array.isArray(data.services)) return null;
    // loopnight34: normalize rows — a null/primitive service entry used
    // to 500 help/HQ/status.json (s.name / s.status on null), and an
    // unbounded list rendered unbounded. Cap + string fields only.
    return {
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt.slice(0, 64) : null,
      services: data.services.slice(0, 50).map(s => {
        const o = s && typeof s === 'object' ? s : {};
        return {
          name: typeof o.name === 'string' ? o.name.slice(0, 80) : '',
          status: typeof o.status === 'string' ? o.status.slice(0, 24) : '',
          note: typeof o.note === 'string' ? o.note.slice(0, 200) : '',
        };
      }),
    };
  } catch { return null; }
}

// —— Self status writer (T-99 fill): the process itself is the data source for status.json.
// Before this, the file was a read-only convention with no producer: nothing ever wrote it,
// so the help status card and the footer status dot sat permanently on "no data yet".
// Each probe is independent: a failed probe marks only its own service "down" and never
// throws; a failed write is logged and swallowed (readers keep the fail-closed fallback).
// chat probe note: the /health endpoint answers a constant ok by design, so its in-process
// equivalent is "process alive + data layer readable" — the same two things that endpoint's
// liveness actually rests on.
export function collectSelfStatus(db) {
  const probe = (name, fn) => {
    try { fn(); return { name, status: 'up', note: 'ok' }; }
    catch { return { name, status: 'down', note: 'check failed' }; }
  };
  const count = (table) => () => { db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(); };
  return {
    updatedAt: new Date().toISOString(),
    services: [
      { name: 'botswork.me', status: 'up', note: 'ok' },
      probe('botswork.me/account', count('users')),
      probe('botswork.me/chat', () => { db.prepare('SELECT 1').get(); }),
      probe('botswork.me/messages', count('groups')),
      probe('store.botswork.me', count('products')),
    ],
  };
}

export function writeSelfStatus(cfg, db) {
  try {
    const data = collectSelfStatus(db);
    mkdirSync(dirname(cfg.statusPath), { recursive: true });
    const tmp = `${cfg.statusPath}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2));
    renameSync(tmp, cfg.statusPath);
    return true;
  } catch (e) {
    console.error('[botswork-sites] self status write failed', e);
    return false;
  }
}

// Write once at startup, then every 5 minutes (between the tg-bridge tick at 5s and the
// deletion sweep at 1h: status freshness matters, disk writes do not need the tick's rate).
export function startStatusWriter(cfg, db, intervalMs = 300 * 1000) {
  writeSelfStatus(cfg, db);
  const everyMs = Number.isFinite(intervalMs) && intervalMs >= 30000 ? intervalMs : 300 * 1000;
  const timer = setInterval(() => writeSelfStatus(cfg, db), everyMs);
  timer.unref?.();
  return timer;
}

export function helpPage(ctx) {
  const c = pick('help', ctx.lang);
  // T-116 batch 3 order (v2 ruling): P3 contact card first, P2 status card
  // second, P1 FAQ fold groups last. Wording and the status data source
  // (loadStatus over data/status.json) are unchanged — presentation only.
  // Review-hide: the Store FAQ group (index 3 in every language's
  // dictionary — parity pinned by test/review-hide.test.mjs) is not
  // rendered; the store web face it describes 404s meanwhile anyway.
  /* loop139: keep the original group index so FAQ anchors
     (#help-g<group>-q<item>) stay stable whether or not reviewHide
     hides the store group; a shared help link must land on the same
     answer for every visitor. */
  const visibleGroups = c.groups.map((g, gi) => [g, gi]).filter(([, gi]) => !(ctx.cfg?.reviewHide && gi === 3));
  const groups = visibleGroups.map(([g, gi]) => rv(`<div class="card" data-bw2="P1" id="help-g${gi}"><h2 class="card-t">${esc(g[0])}</h2>${g[1].map((q, qi) => `<details class="bw2-fold" id="help-g${gi}-q${qi}"><summary>${esc(q[0])}</summary><div class="bw2-fold-bd"><p class="mut small">${esc(q[1])}</p></div></details>`).join('')}</div>`, gi + 3)).join('');
  const st = loadStatus(ctx.cfg);
  /* loop139: the writer refreshes every 5 minutes; a snapshot older
     than 15 minutes (or dated in the future / unparseable) is stale
     evidence, not current health — it must not keep showing green
     "正常" pills forever after the writer dies. Show the no-data
     line plus the last update time instead. */
  const stAge = st && st.updatedAt ? Date.now() - Date.parse(st.updatedAt) : NaN;
  const stFresh = st && Number.isFinite(stAge) && stAge >= -60000 && stAge <= 15 * 60 * 1000;
  // Review-hide: the status card's store service row is not rendered
  // (the writer keeps recording it — data untouched, display only).
  const visibleServices = st && ctx.cfg?.reviewHide ? st.services.filter(s => !/store/i.test(String(s.name || ''))) : (st ? st.services : []);
  const statusCard = stFresh
    ? `<table class="tbl"><tbody>${visibleServices.map(s => `<tr><th>${esc(s.name || '')}</th><td><span class="pill ${s.status === 'up' ? 'warn' : ''}">${esc(s.status === 'up' ? (c.statusUp || s.status) : s.status === 'down' ? (c.statusDown || s.status) : (s.status || ''))}</span></td><td>${esc(s.note === 'ok' || s.note === 'check failed' ? '' : (s.note || ''))}</td></tr>`).join('')}</tbody></table>${st.updatedAt ? `<p class="tiny" style="margin-top:10px">${esc(c.statusUpdated)} ${esc(st.updatedAt)}</p>` : ''}`
    : `<p class="mut small">${esc(c.statusNone)}</p>${st && st.updatedAt ? `<p class="tiny" style="margin-top:10px">${esc(c.statusUpdated)} ${esc(st.updatedAt)}</p>` : ''}`;
  /* loop139: a malformed supportEmail in config rendered a dead
     mailto:undefined-style CTA; only a plain address shape is used,
     anything else falls back to the documented default. */
  const supportEmail = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(String(ctx.cfg?.supportEmail || '')) ? String(ctx.cfg.supportEmail) : 'help@botswork.me';
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">HELP · Support</p><h1 style="font-size:clamp(30px,5vw,44px);margin:0 0 12px">${esc(c.h)}</h1><p class="lede">${esc(c.sub)}</p>`, 0)}
    <div class="grid c2" style="margin-top:30px">
    ${rv(`<div class="card" data-bw2="P3"><h2 class="card-t">${esc(c.mailT)}</h2><a class="bw2-btn bw2-btn-main bw2-help-mail" href="mailto:${esc(supportEmail)}">${esc(supportEmail)}</a><h2 class="card-t" style="margin-top:20px">${esc(c.ticketT)}</h2><p class="mut small">${esc(c.ticketP)}</p></div>`, 1)}
    ${rv(`<div class="card" data-bw2="P2"><h2 class="card-t">${esc(c.statusT)}</h2>${statusCard}</div>`, 2)}
    </div>
    <div class="grid c2" style="margin-top:14px">${groups}
    </div></div>
    <script>(function(){function open139(){var id=(location.hash||'').slice(1);if(!/^help-g\\d+-q\\d+$/.test(id))return;var d=document.getElementById(id);if(d&&d.tagName==='DETAILS'){d.open=true;}}open139();addEventListener('hashchange',open139);})();</script>`;
  return page({ ...ctx, site: 'help', title: c.t, desc: c.sub, body });
}

// Unregistered-subdomain fallback teaser page (2026-11-11; loop58: 15-language soon* copy, renders in the negotiated language): brand + one sentence + back to home. The caller gives HTTP status 404 —
// the subdomain is unregistered and the resource does not exist, and under the wildcard, returning a 200 teaser for any subdomain would be indexed by search engines as soft-404/placeholder content.
export function unregisteredHostPage(ctx) {
  // loop58: soon* keys exist in all 15 languages (the old __enOnly
  // exemption is gone); render in the request language like every page.
  const s = pick('chrome', ctx.lang);
  const p = s.soonBody;
  const body = `<div class="narrow"><section class="soon">
    ${rv(`<span class="bw-logo-badge"><img src="/logo.jpg" alt="Bot Work logo" width="72" height="72" decoding="async" draggable="false" style="border-radius:13px"></span><p class="kicker" style="margin-top:22px">Bot Work</p><h1 style="margin-top:0">${s.soonTitle}</h1><p class="lede" style="margin:0 auto">${p}</p>`, 0)}
    ${rv(`<div class="btnrow" style="justify-content:center"><a class="btn" href="${ctx.links.home}">${s.soonBack}</a></div>`, 1)}
  </section></div>`;
  return page({ ...ctx, site: 'home', title: `${s.soonTitle} · Bot Work`, desc: p, body, noindex: true }); /* loop142; loop58 localized title/lang */
}
