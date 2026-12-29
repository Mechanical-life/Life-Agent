// docs. documentation site (T-28): three sections — user docs / developer docs / API reference.
// All copy comes from the dictionary layer's docs namespace (taken over from the old strings-sites.js string table in T-27); this module only assembles.
import { page, rv, esc } from './chrome.js';
import { pick } from './i18n.js';

const SECTIONS = ['guide', 'dev', 'api', 'quota'];

// T-116 batch 3: D1 left rail replaces the old pill row (the D9 contrast
// piece). Same three section links, same hrefs — the current section is
// the reversed row instead of a warn pill plus a "you are here" suffix.
// Sketch-alignment batch (2026-11-22): under the CURRENT section the rail
// expands that section's per-article anchor list (block / group titles);
// other sections stay section-level links. Anchor ids are assigned by the
// renderers below (doc-sec-<n>) and the nav list is built from the same
// arrays, so the two can never drift apart.
function docsNav(c, here, subs = []) {
  const items = c.cols.map(([name, , path]) => {
    const key = path.slice(1);
    const cur = key === here;
    const sub = cur && subs.length
      ? `<div class="docs-sub">${subs.map(s => `<a href="#${s.id}">${esc(s.t)}</a>`).join('')}</div>`
      : '';
    return `<a class="${cur ? 'is-cur' : ''}" href="${path}"${cur ? ' aria-current="page"' : ''}>${esc(name)}</a>${sub}`;
  }).join('');
  return `<nav class="docs-rail" data-bw2="D1">${items}</nav>`;
}

function blockHtml(b, i) {
  const parts = [`<h2 class="sec" id="doc-sec-${i}" style="margin-top:34px">${esc(b.h)}</h2>`];
  if (b.body) for (const p of b.body) parts.push(`<p class="lede" style="font-size:15.5px">${esc(p)}</p>`);
  if (b.steps) parts.push(`<div class="grid" style="gap:14px;margin-top:16px">${b.steps.map((s, j) => `<div class="card"><p class="kicker" style="margin-bottom:8px">${String(j + 1).padStart(2, '0')}</p><h3 class="card-t">${esc(s[0])}</h3><p class="mut small">${esc(s[1])}</p></div>`).join('')}</div>`);
  if (b.list) parts.push(`<div class="card" style="margin-top:16px"><ul style="margin:0;padding-left:18px;display:grid;gap:9px">${b.list.map(x => `<li class="small" style="line-height:1.65">${esc(x)}</li>`).join('')}</ul></div>`);
  // First-column cells support a sub-note row: split on \n as "main name\nsub-note" (docs vendor table: company main name + AF_VENDOR/status sub-note)
  const headCell = (cell) => {
    const [main, ...sub] = String(cell).split('\n');
    return `<th style="white-space:nowrap">${esc(main)}${sub.length ? `<br><span class="tiny" style="font-weight:400;white-space:normal">${esc(sub.join(' '))}</span>` : ''}</th>`;
  };
  if (b.table) parts.push(`<div class="docs-tblwrap" data-bw2="D3" style="overflow-x:auto;margin-top:16px"><table class="tbl"><thead><tr>${b.table.head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${b.table.rows.map(r => `<tr>${r.map((cell, ci) => ci === 0 ? headCell(cell) : `<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
  if (b.code) parts.push(`<div class="bw2-well docs-code" data-bw2="D2" style="margin-top:16px"><pre class="mono" style="white-space:pre-wrap;word-break:break-word;font-size:12.5px;line-height:1.7;margin:0">${esc(b.code)}</pre></div>`);
  return rv(parts.join(''), i);
}

function sectionPage(ctx, c, sec) {
  const s = sec === 'guide' ? c.guide : sec === 'dev' ? c.dev : sec === 'quota' ? c.quota : null;
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<div data-morph-head="docs:${sec}"><p class="tiny" style="margin:0 0 10px"><a href="/" data-morph-back>← ${esc(c.metaT)}</a></p><p class="kicker">DOCS · ${esc(s.h)}</p><h1 style="font-size:clamp(30px,5vw,44px);margin:0 0 12px">${esc(s.h)}</h1><p class="lede">${esc(s.sub)}</p></div>`, 0)}
    <div class="docs-layout">${docsNav(c, sec, s.blocks.map((b, i) => ({ id: `doc-sec-${i + 1}`, t: b.h })))}<div class="docs-main">
    ${s.blocks.map((b, i) => blockHtml(b, i + 1)).join('')}
    </div></div>
  </div>`;
  return page({ ...ctx, site: 'docs', title: s.t, desc: s.sub, body });
}

function apiPage(ctx, c) { /* loop138: BYOK section had an anchor but no rail entry; listed first in subs */
  const a = c.apiref;
  const groupHtml = (g, gi) => rv(`<h2 class="sec" id="doc-sec-${gi}" style="margin-top:34px">${esc(g.h)}</h2>
    <div class="docs-tblwrap" data-bw2="D3" style="overflow-x:auto;margin-top:14px"><table class="tbl"><tbody>${g.rows.map(r => `<tr><th style="white-space:nowrap"><span class="pill">${esc(r[0])}</span></th><td class="mono" style="white-space:nowrap;font-size:12.5px">${esc(r[1])}</td><td class="small" style="line-height:1.65">${esc(r[2])}</td></tr>`).join('')}</tbody></table></div>`, gi + 1);
  // Optional prose feature section (batch 3: "Use your own API" for the site's hosted mode),
  // rendered between the base paragraphs and the endpoint groups when the dictionary carries it.
  const byokHtml = a.byok ? rv(`<h2 class="sec" id="doc-sec-byok" style="margin-top:34px">${esc(a.byok.h)}</h2>
    ${a.byok.body.map(p => `<p class="lede" style="font-size:15.5px;margin-top:14px">${esc(p)}</p>`).join('')}
    <div class="card" style="margin-top:16px"><ul style="margin:0;padding-left:18px;display:grid;gap:9px">${a.byok.list.map(x => `<li class="small" style="line-height:1.65">${esc(x)}</li>`).join('')}</ul></div>`, 2) : '';
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<div data-morph-head="docs:api"><p class="tiny" style="margin:0 0 10px"><a href="/" data-morph-back>← ${esc(c.metaT)}</a></p><p class="kicker">DOCS · API</p><h1 style="font-size:clamp(30px,5vw,44px);margin:0 0 12px">${esc(a.h)}</h1><p class="lede">${esc(a.sub)}</p></div>`, 0)}
    <div class="docs-layout">${docsNav(c, 'api', [...(a.byok ? [{ id: 'doc-sec-byok', t: a.byok.h }] : []), ...a.groups.map((g, i) => ({ id: `doc-sec-${i}`, t: g.h }))])}<div class="docs-main">
    ${rv(a.base.map(p => `<p class="lede" style="font-size:15.5px;margin-top:22px">${esc(p)}</p>`).join(''), 1)}
    ${byokHtml}
    ${a.groups.map((g, i) => groupHtml(g, i)).join('')}
    ${rv(`<p class="tiny" style="margin-top:22px">${esc(a.note)}</p>`, 8)}
    </div></div>
  </div>`;
  return page({ ...ctx, site: 'docs', title: a.t, desc: a.sub, body });
}

// Review-hide filter (cfg.reviewHide): the passages that present the
// plugin system as a user-facing install surface, the plugin-developer
// chapter, the API reference's catalog & plugins group, and the chat
// tour step that names the (meanwhile hidden) Store go-to row are not
// rendered. The dictionaries are parallel across all 15 languages
// (block/step/list/group counts pinned by test/review-hide.test.mjs),
// so the filter works on indices — the data itself is never touched
// and turning the switch off restores every passage verbatim:
//   guide block 4 step 1  — "The sidebar" (names the Store go-to row)
//   guide block 5 step 3  — "Extend it with plugins"
//   dev   block 0 item 6  — the "Plugins:" architecture bullet
//   dev   block 3         — "Developing plugins" (whole block)
//   api   group 3         — "Catalog & plugins" (whole group)
export function reviewFilterDocs(ctx, c) {
  if (!ctx?.cfg?.reviewHide) return c;
  const trim = (b, dropSteps, dropList) => ({
    ...b,
    ...(b.steps ? { steps: b.steps.filter((_, i) => !dropSteps.has(i)) } : {}),
    ...(b.list ? { list: b.list.filter((_, i) => !dropList.has(i)) } : {}),
  });
  return {
    ...c,
    guide: {
      ...c.guide,
      blocks: c.guide.blocks.map((b, i) => (i === 4 ? trim(b, new Set([1]), new Set())
        : i === 5 ? trim(b, new Set([3]), new Set()) : b)),
    },
    dev: {
      ...c.dev,
      blocks: c.dev.blocks
        .map((b, i) => (i === 0 ? trim(b, new Set(), new Set([6])) : b))
        .filter((_, i) => i !== 3),
    },
    apiref: { ...c.apiref, groups: c.apiref.groups.filter((_, i) => i !== 3) },
  };
}

export function docsPage(ctx, section = 'index') {
  const c = reviewFilterDocs(ctx, pick('docs', ctx.lang));
  if (section === 'guide' || section === 'dev' || section === 'quota') return sectionPage(ctx, c, section);
  if (section === 'api') return apiPage(ctx, c);
  const cols = c.cols.map(([name, desc, path], i) => rv(`<a class="card" style="text-decoration:none;display:block" href="${path}" data-morph="docs:${path.slice(1)}"><h2 class="card-t">${esc(name)}</h2><p class="mut small">${esc(desc)}</p></a>`, i + 1)).join('');
  const quick = c.quick.map((s, i) => rv(`<div class="card"><p class="kicker" style="margin-bottom:8px">${String(i + 1).padStart(2, '0')}</p><h3 class="card-t">${esc(s[0])}</h3><p class="mut small">${esc(s[1])}</p></div>`, i)).join('');
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">DOCS</p><h1 style="font-size:clamp(30px,5vw,44px);line-height:1.2;margin:0 0 12px">${esc(c.h)}</h1><p class="lede">${esc(c.sub)}</p>`, 0)}
    <div class="grid c3" style="gap:14px;margin-top:30px">${cols}</div>
    <section class="blk"><h2 class="sec">${esc(c.quickT)}</h2><div class="arch" style="margin-top:18px">${quick}</div></section>
  </div>`;
  return page({ ...ctx, site: 'docs', title: c.metaT, desc: c.sub, body });
}

export { SECTIONS as DOCS_SECTIONS };
