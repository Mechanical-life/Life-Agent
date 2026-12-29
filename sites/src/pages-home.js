// home (including the bare domain): T-116 landing batch 1 — the page is
// rebuilt to the approved v2 layout, in order:
//   H3 intro lines (headline + one supporting line)
//   H2 the single "get started" button (the page's only primary action)
//   H1 demo window x2 (first is the live scripted demo; second is a
//      static snapshot of the same flow, server-rendered from the same
//      dictionary steps)
//   H4 site grid (chat / store / messages / docs / help / free modules)
// The old whitepaper long-form sections are retired from this page.
// The grid keeps the free-modules cell on top of the sketch's five:
// /modules has no other entry point anywhere in the site group
// (T-80 pin), so dropping the cell would strand a live page.
// Community has NO cell here (user ruling 2026-11-17: community is out
// of the redesign); the community site itself is untouched.
import { page, rv, esc } from './chrome.js';
import { pick } from './i18n.js';
import { safeNextUrl, nextQuery } from './next-url.js'; /* loop138: guest CTAs keep their destination through sign-in */

function demoWindow(c, second) {
  if (!second) {
    return `<div class="demo-card bw2-card" data-demo data-bw2="H1">
      <div class="demo-head"><span class="demo-dot"></span><strong>${esc(c.demoLive)}</strong><span class="pill warn demo-tag">${esc(c.demoTag)}</span></div>
      <div class="demo-body"></div>
      <form class="demo-input"><input type="text" autocomplete="off" placeholder="${esc(c.demoPlaceholder)}" aria-label="${esc(c.demoPlaceholder)}" maxlength="200"><button type="submit">${esc(c.demoSend)}</button></form>
    </div>
    <p class="tiny" style="margin-top:10px">${esc(c.demoNote)}</p>`;
  }
  const steps = c.demoSteps.map((s) => `<div class="demo-step on done"><span class="st-ic">✓</span><span><strong>${esc(s[0])}</strong> · ${esc(s[1])}</span></div>`).join('');
  return `<div class="demo-card bw2-card" data-demo-static data-bw2="H1">
      <div class="demo-head"><span class="demo-dot"></span><strong>${esc(c.demoLive)}</strong><span class="pill warn demo-tag">${esc(c.demoTag)}</span></div>
      <div class="demo-body"><p class="small" style="margin:0"><strong>${esc(c.demoDefaultTask)}</strong></p>${steps}</div>
      <div class="demo-input" aria-hidden="true"><span class="demo-mock-input">${esc(c.demoPlaceholder)}</span><span class="demo-mock-btn">${esc(c.demoSend)}</span></div>
    </div>`;
}

// Public pricing page (Waffo pre-submission self-check fix, 2026-12-01;
// card face upgraded T-231 B8, 2026-12-09): reachable signed out,
// linked from the site-wide footer. Every number is read from
// src/billing.js TIERS + TIER_BENEFITS at render time through the
// shared tier-cards component — the same benefit rows the upgrade
// layer and the account subscription rows render — so the page can
// never drift from the billing engine or from the purchase face.
// Model names ride the white-label display names in brand.js. No
// annual toggle (no such product — a switch would be a fake entry).
// Payment copy names only the channels that are live today (Telegram
// Stars inside the bot, and the website payment page's own options);
// card checkout is NOT claimed in copy. Card CTAs are real entries:
// signed-in viewers open the in-place upgrade layer preselected on
// the tapped tier (data-upgrade-open + data-upg-tier, wired in
// app.js; the href stays the account subscription fallback), guests
// land on registration, the free card lands on chat/registration.
export function pricingPage(ctx) {
  // hosted-stop1: no hosted models, no subscription plans. This page is
  // BYOK + store only, reusing the existing 15-language bf* copy.
  const bf = pick('chat', ctx.lang);
  const nav = pick('chrome', ctx.lang).nav;
  const chatHref = ctx.user ? ctx.links.chat : `${ctx.links.auth}/register${nextQuery(safeNextUrl(ctx, ctx.links.chat), true)}`;
  /* loop138: the store is login-visible only (anonymous = 404), so a
     guest tapping "buy API" landed on a dead 404; route guests
     through sign-in and return them to the store afterwards. The
     card copy also claimed no-login ordering (matrix[4]) — use the
     store's own current sub instead. */
  const shopHref = ctx.user ? ctx.links.shop : `${ctx.links.auth}/${nextQuery(safeNextUrl(ctx, ctx.links.shop), true)}`;
  const shopSub = pick('shop', ctx.lang).sub;
  const body = `<div class="narrow" style="padding-top:44px">${rv(`<h1 style="font-size:28px;margin:0">${esc(bf.bfTitleNokey)}</h1><p class="mut small">${esc(bf.bfBodyNokey)}</p>`, 0)}<div class="bw-price-grid">${rv(`<div class="card bw-price-card"><h2 class="card-t">${esc(bf.bfStatusNokey)}</h2><p class="mut small">${esc(bf.bfNoFallback)}</p><div class="bw-price-foot"><a class="btn primary bw-price-cta" href="${esc(chatHref)}">${esc(bf.bfPasteKey)}</a></div></div>`, 1)}${rv(`<div class="card bw-price-card"><h2 class="card-t">${esc(nav.shop)}</h2><p class="mut small">${esc(shopSub)}</p><div class="bw-price-foot"><a class="btn bw-price-cta" href="${esc(shopHref)}">${esc(bf.bfStoreBuy)}</a></div></div>`, 2)}</div></div>`;
  return page({ ...ctx, site: 'home', title: `${bf.bfTitleNokey} · Bot Work`, body });
}

export function homePage(ctx) {
  const c = pick('home', ctx.lang);
  const { links } = ctx;
  const nav = pick('chrome', ctx.lang).nav;
  const dm = pick('community', ctx.lang).dm;
  const docs = pick('docs', ctx.lang);
  // Review-hide: the store cell leaves the site grid (the store face
  // itself 404s in server.js), and the meta description falls back to
  // the lede — the dictionary desc names buying in the official store.
  const hide = Boolean(ctx.cfg?.reviewHide);
  /* loop138: matrix[0] still advertised the retired hosted-model
     beta and matrix[4] no-login ordering; both contradict the
     BYOK-only / login-visible-store reality in all 15 languages.
     Reuse the current chat/store dictionary copy instead. */
  const cells = [
    [nav.chat, pick('chat', ctx.lang).bfBodyNokey, links.chat],
    ...(hide ? [] : [[nav.shop, pick('shop', ctx.lang).sub, links.shop]]),
    [dm.title, dm.sub, links.messages],
    [nav.docs, docs.sub, links.docs],
    [nav.help, c.matrix[3][2], links.help],
    [c.matrix[5][1], c.matrix[5][2], links.modules],
  ];
  const grid = cells.map(([t, d, href], i) => rv(
    `<a class="bw2-card bw2-home-cell" href="${esc(href)}"><h3>${esc(t)}</h3><p>${esc(d)}</p></a>`, i)).join('');
  const body = `
<div class="wrap bw2-home">
  <section class="bw2-home-intro" data-bw2="H3">
    ${rv(`<h1 class="display">${c.h1}</h1><p class="lede">${esc(c.lede)}</p>`, 0)}
  </section>
  ${rv(`<div class="bw2-home-cta-row" data-bw2="H2"><a class="bw2-btn bw2-btn-main bw2-home-cta" href="${esc(ctx.user ? links.chat : `${links.auth}/register${nextQuery(safeNextUrl(ctx, links.chat), true)}`)}">${esc(c.ctaStart)}</a></div>`, 1)}
  <section class="bw2-home-demos">
    ${rv(demoWindow(c, false), 2)}
    ${rv(demoWindow(c, true), 3)}
  </section>
  <section class="blk" id="sites" data-bw2="H4">
    ${rv(`<p class="kicker">${esc(c.matrixK)}</p><h2 class="sec">${esc(c.matrixH)}</h2>`, 4)}
    <div class="bw2-home-grid" style="margin-top:22px">${grid}</div>
  </section>
</div>`;
  // Live-card demo string injection (single source of truth is the home dictionary): app.js reads window.__BW_DEMO; the client does not build its own dictionary.
  const demoScript = `<script>window.__BW_DEMO=${JSON.stringify({ steps: c.demoSteps, fallback: c.demoFallbackTask, def: c.demoDefaultTask }).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')}</script>`;
  return page({ ...ctx, site: 'home', title: c.title, desc: c.lede /* loop138: c.desc still promises the retired hosted beta + whitepaper */, body: body + demoScript });
}
