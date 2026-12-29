// In-place upgrade purchase layer (T-172, user ruling 2026-12-01 23:10:
// "why does tapping upgrade jump to the account page?"). Every upgrade
// entry site-wide — the chat sidebar block, the site drawer's
// subscription block, the chat model picker's locked tiers and the
// in-chat quota/locked failure prompt — opens THIS layer and pays here;
// the account page's subscription section stays the management face
// (current plan, period, records, pay-as-you-go), no longer the only
// place a purchase can start.
//
// T-191 stage 1 (2026-12-02, user ruling 17:13 "make it like Grok's
// subscription page, buttons in black and white, no fuss"): the layer
// is rebuilt to the site-wide black/white rules (report:
// ui-bw-sweep-report-2026-12-02.md) — tier tabs across the top show
// ONE tier at a time (name, price, per-round credits, monochrome
// benefit rows), the payment legs become a radio-row group, and a
// single large black/white CTA at the bottom dispatches to the
// selected leg. PRESENTATION ONLY: every form, action, hidden field
// and availability predicate below is the account card's own, byte
// for byte the same set the pre-T-191 rows carried — the Stars form
// posts to the subscription/stars route, the balance form posts to
// subscription/balance, renew/downgrade keep their forms. (T-197:
// the web leg's form posts straight to the live checkout route —
// see the note further down; it no longer lands on the pay page.)
// (T-193:
// the emitted addresses are the canonical absolute account-segment
// URLs built by acct() below, not the bare relative paths.)
// The client wiring (tabs / radios / CTA dispatch) lives in app.js
// next to window.BwUpgrade; without it the layer still renders every
// tier panel and every form (the forms carry visually-hidden submit
// buttons the wiring clicks; they are never a second visual UI).
//
// T-197 (2026-12-02, user report: "I already picked the payment
// method — why am I asked to pick again after tapping pay?"): the
// web leg no longer lands on the pay page to re-choose. Its radio
// row dispatches a hidden form straight at the live checkout route
// (Waffo first, then Creem, then the NOWPayments invoice — the same
// routes the pay page's own buttons post to), so the tap goes
// directly to the hosted checkout. Only a chains-only configuration
// keeps the pay-page anchor: with several chain addresses the chain
// pick IS the method choice and cannot collapse into one action
// (production carries no chain addresses). Every leg form also
// carries a `back` field the wiring fills with the current page URL:
// a failed checkout returns to THIS layer with the error in place
// (data-upg-err slot) instead of bouncing the user onto the pay
// page to start over.
//
// Honesty rules (unchanged): a payment leg exists only when its
// channel is really live. Stars is always live (the bot collects).
// The web leg is live only while at least one website channel is
// configured (card / Waffo / crypto / chain addresses — the same
// predicates the pay page itself gates on); otherwise it renders
// DISABLED with the "not available yet" label. The balance leg posts
// only when the wallet covers the amount due; short of it, the row
// renders disabled with the shortfall spelled out, never a charge
// that half-lands. The fine print under the CTA states the one-time
// monthly terms (30 days, no automatic renewal — user ruling
// 2026-12-02 17:09, the Waffo one-time switch's copy rule).
import { pick } from './i18n.js';
import { TIERS, TIER_ORDER, billingState, priceForTierChange, siteSubject } from './billing.js';
import { tierBenefitsHtml } from './tier-cards.js';
import { walletState, usdToCents, centsToUsd } from './wallet.js';
// decouple-d3: shell asks the zero-import leaf, never the payment
// modules (waffo/nowpayments/creem import shop.js -> chrome.js, which
// closed the 6-file shell<->payment import cycle).
import { creemCheckoutEnabled, waffoCheckoutEnabled, nowPaymentsEnabled } from './pay-enabled.js';

// Mirrors chrome.js esc() exactly (kept local: chrome.js imports this
// module, so importing esc back would close a cycle).
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICON_CLOSE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
const fmtDay = (ts) => { const d = new Date(ts); return ts && !isNaN(d.getTime()) ? d.toISOString().slice(0, 10) : ''; }; /* loopnight12 */

// True while at least one website payment channel is configured — the
// exact set the pay page can actually charge through today.
export function webPayLive(cfg) {
  return Boolean(
    creemCheckoutEnabled(cfg) || waffoCheckoutEnabled(cfg) || nowPaymentsEnabled(cfg)
    || (Array.isArray(cfg?.subPayAddresses) && cfg.subPayAddresses.length > 0),
  );
}

// The purchase layer markup, or '' when there is nothing honest to
// render (guest, no billing state, owner exemption renders its note
// only). ctx: { lang, user, db, cfg, links }.
export function upgradeLayerHtml() {
  return ''; // hosted-stop1: no upgrade layer exists
  if (!user || !db || !cfg) return '';
  // T-193: this layer is rendered on EVERY surface (chat, app/Mini App,
  // home, …) but its legs live on the account surface. Root-relative
  // '/account/subscription/…' URLs only resolve on the auth site
  // itself — on the bare domain they fell into the path-style 302 ->
  // 404, on app.* they 404'd outright. Emit the canonical absolute
  // account-segment address (links.auth, the same base the manage
  // link below already uses; sessions/cookies are domain-scoped).
  // Without links (unit contexts) keep the native relative shape.
  const acct = (p) => (links?.auth ? `${links.auth}${p}` : `/account${p}`);
  let st = null;
  try { st = billingState(db, cfg, siteSubject(user.id)); } catch { st = null; }
  if (!st) return '';
  const l = pick('auth', lang);
  const c = pick('chrome', lang);
  const tierName = (t) => ({ free: 'Free', plus: 'Plus', pro: 'Pro', ultra: 'Ultra' }[t] || t);
  const head = `<p class="small bw-upg-cur" style="margin:0 0 4px">${esc(l.subCurPlan.replace('{tier}', tierName(st.tier)))}${st.periodEnd ? ` · ${esc(l.subPeriodEnd.replace('{date}', fmtDay(st.periodEnd)))}` : ''}</p>`;
  if (st.owner) {
    return `<div class="modal-ov" id="bwUpgrade" hidden>
    <div class="modal-card bw-upg-card" role="dialog" aria-modal="true" aria-label="${esc(l.upgTitle)}">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <div class="bw-upg-hd"><div class="card-t">${esc(l.upgTitle)}</div><button class="bw-iconbtn" type="button" data-upgrade-close aria-label="${esc(c.closeB)}">${ICON_CLOSE}</button></div>
      ${head}
      <p class="small" style="margin:0"><span class="pill">${esc(l.subOwnerPill)}</span></p>
      <p class="mut small" style="margin:10px 0 0">${esc(l.subOwner)}</p>
    </div>
  </div>`;
  }
  const webLive = webPayLive(cfg);
  const wst = walletState(db, siteSubject(user.id));
  const fmtC = (cents) => { const n = Number(cents); return Number.isFinite(n) ? `${n < 0 ? '-' : ''}$${(Math.abs(n) / 100).toFixed(2)}` : '—'; }; /* loopnight99: was $-1.23 / $NaN */
  const fmtUsd = (n) => { const v = Number(n); return Number.isFinite(v) ? v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 }) : '—'; }; /* loopnight99 */
  // Benefit rows come from the shared tier-cards component (T-231
  // B8) — the same check list the public /pricing cards render,
  // derived from TIERS + TIER_BENEFITS, delta against the previous
  // tier with the "everything in {prev}, plus:" line.
  const paidTiers = TIER_ORDER.filter((t) => t !== 'free');
  // Default tab: the first tier above the current one (the natural
  // upgrade target); a top-tier user lands on their own tier.
  const curRank = TIER_ORDER.indexOf(st.tier);
  const defaultTier = paidTiers.find((t) => TIER_ORDER.indexOf(t) > curRank) || st.tier;
  const tabs = paidTiers.map((t) => `<button type="button" class="bw-upg-tab${t === defaultTier ? ' is-on' : ''}${t === st.tier ? ' is-cur' : ''}" role="tab" id="bw-upg-tab-${t}" aria-controls="bw-upg-panel-${t}" aria-selected="${t === defaultTier ? 'true' : 'false'}" tabindex="${t === defaultTier ? '0' : '-1'}" data-upg-tab="${t}">${tierName(t)}</button>`).join(''); /* loopnight62: roving tabindex + tab/panel linkage, like ui/v2 tablists */
  const panels = paidTiers.map((t) => {
    const plan = TIERS[t];
    const isCur = st.tier === t;
    const price = priceForTierChange(db, cfg, siteSubject(user.id), t);
    const dueUsd = price ? price.amountUsd : plan.priceUsd;
    const listLine = `${esc(l.subPriceT.replace('{price}', plan.priceUsd))} · ${esc(l.subRoundCreditsT.replace('{n}', plan.roundCredits))}`;
    const priceBlock = `<div class="bw-upg-price"><span class="bw-upg-amt">$${fmtUsd(dueUsd)}</span><span class="bw-upg-per">${esc(l.upgPer30T)}</span></div>
      <p class="tiny bw-upg-list">${listLine}</p>`;
    let body = '';
    if (isCur) {
      body = `<p class="bw-upg-currow"><span class="pill bw-upg-curpill">${esc(l.subCurrent)}</span></p>
      <div class="alert err bw-upg-err" data-upg-err data-upg-err-order="${esc(l.subOrderFail)}" data-upg-err-balance="${esc(l.walPayFail)}" hidden></div>
      <form class="bw-upg-hform" data-upg-form="main" method="post" action="${acct('/subscription/stars')}"><input type="hidden" name="tier" value="${t}"><input type="hidden" name="back" value=""><button type="submit" hidden>ok</button></form>
      <button type="button" class="bw-upg-cta" data-upg-cta>${esc(l.upgRenewT.replace('{tier}', tierName(t)).replace('{price}', fmtUsd(dueUsd)))}</button>
      <p class="bw-upg-fine">${esc(l.upgOnceNote)}</p>`;
    } else if (price && price.kind === 'downgrade') {
      body = `<form class="bw-upg-hform" data-upg-form="main" method="post" action="${acct('/subscription/downgrade')}"><input type="hidden" name="tier" value="${t}"><button type="submit" hidden>ok</button></form>
      <button type="button" class="bw-upg-cta bw-upg-cta-sub" data-upg-cta>${esc(l.subDowngrade)}</button>`;
    } else {
      const needCents = price ? (usdToCents(price.amountUsd) ?? 0) : 0;
      const balOk = Boolean(wst && wst.status === 'active' && needCents > 0 && wst.balanceCents >= needCents);
      const balShort = wst && needCents > wst.balanceCents
        ? `<span class="bw-upg-off">${esc(l.walShort.replace('{amount}', fmtC(needCents - wst.balanceCents)))}</span>` : '';
      // T-197: the web leg's direct checkout target — the first live
      // hosted-checkout route, in the pay page's own precedence
      // (Waffo, then Creem, then the crypto invoice). Null only when
      // chain addresses are the sole web channel; that row keeps the
      // pay-page anchor because the chain pick is itself the choice.
      const webAction = waffoCheckoutEnabled(cfg) ? '/subscription/waffo'
        : creemCheckoutEnabled(cfg) ? '/subscription/card'
        : nowPaymentsEnabled(cfg) ? '/subscription/crypto' : null;
      const webRow = !webLive
        ? `<button type="button" class="bw-upg-pay" data-upg-pay="web" disabled aria-disabled="true"><span class="bw-upg-dot"></span><span class="bw-upg-pay-t">${esc(l.subWebBtn)}</span><span class="bw-upg-off">${esc(l.upgWebOff)}</span></button>`
        : webAction
          ? `<button type="button" class="bw-upg-pay" role="radio" aria-checked="false" tabindex="-1" data-upg-pay="web"><span class="bw-upg-dot"></span><span class="bw-upg-pay-t">${esc(l.subWebBtn)}</span></button>`
          : `<a class="bw-upg-pay" role="radio" aria-checked="false" tabindex="-1" data-upg-pay="web" href="${acct('/subscription/pay')}?tier=${t}"><span class="bw-upg-dot"></span><span class="bw-upg-pay-t">${esc(l.subWebBtn)}</span></a>`;
      const balRow = balOk
        ? `<button type="button" class="bw-upg-pay" role="radio" aria-checked="false" tabindex="-1" data-upg-pay="balance"><span class="bw-upg-dot"></span><span class="bw-upg-pay-t">${esc(l.upgWalletB)} · ${fmtC(wst.balanceCents)}</span></button>`
        : `<button type="button" class="bw-upg-pay" data-upg-pay="balance" disabled aria-disabled="true"><span class="bw-upg-dot"></span><span class="bw-upg-pay-t">${esc(l.upgWalletB)}${wst ? ` · ${fmtC(wst.balanceCents)}` : ''}</span>${balShort}</button>`;
      body = `<div class="bw-upg-paylabel">${esc(l.upgPayLabel)}</div>
      <div class="bw-upg-pays" role="radiogroup" aria-label="${esc(l.upgPayLabel)}">
        <button type="button" class="bw-upg-pay is-on" role="radio" aria-checked="true" tabindex="0" data-upg-pay="stars"><span class="bw-upg-dot"></span><span class="bw-upg-pay-t">${esc(l.subStarsBtn)}</span></button>
        ${webRow}
        ${balRow}
      </div>
      <form class="bw-upg-hform" data-upg-form="stars" method="post" action="${acct('/subscription/stars')}"><input type="hidden" name="tier" value="${t}"><input type="hidden" name="back" value=""><button type="submit" hidden>ok</button></form>
      ${webAction ? `<form class="bw-upg-hform" data-upg-form="web" method="post" action="${acct(webAction)}"><input type="hidden" name="tier" value="${t}"><input type="hidden" name="back" value=""><button type="submit" hidden>ok</button></form>` : ''}
      ${balOk ? `<form class="bw-upg-hform" data-upg-form="balance" method="post" action="${acct('/subscription/balance')}"><input type="hidden" name="kind" value="subscribe"><input type="hidden" name="tier" value="${t}"><input type="hidden" name="back" value=""><button type="submit" hidden>ok</button></form>` : ''}
      <div class="alert err bw-upg-err" data-upg-err data-upg-err-order="${esc(l.subOrderFail)}" data-upg-err-balance="${esc(l.walPayFail)}" hidden></div>
      <button type="button" class="bw-upg-cta" data-upg-cta>${esc(l.upgCtaT.replace('{tier}', tierName(t)).replace('{price}', fmtUsd(dueUsd)))}</button>
      <p class="bw-upg-fine">${esc(l.upgOnceNote)}</p>`;
    }
    return `<section class="bw-upg-panel" role="tabpanel" id="bw-upg-panel-${t}" aria-labelledby="bw-upg-tab-${t}" tabindex="0" data-upg-panel="${t}" data-upg-mode="${isCur ? 'renew' : (price && price.kind === 'downgrade' ? 'downgrade' : 'buy')}" data-upg-sel="stars"${t === defaultTier ? '' : ' hidden'}>
      ${priceBlock}
      ${tierBenefitsHtml(lang, t, { includes: !isCur })}
      ${body}
    </section>`;
  }).join('');
  const manage = links?.sub ? `<p class="tiny bw-upg-manage" style="margin:12px 0 0"><a href="${esc(links.sub)}">${esc(l.upgManage)}</a></p>` : '';
  return `<div class="modal-ov" id="bwUpgrade" hidden>
    <div class="modal-card bw-upg-card" role="dialog" aria-modal="true" aria-label="${esc(l.upgTitle)}">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <div class="bw-upg-hd"><div class="card-t">${esc(l.upgTitle)}</div><button class="bw-iconbtn" type="button" data-upgrade-close aria-label="${esc(c.closeB)}">${ICON_CLOSE}</button></div>
      ${head}
      <div class="bw-upg-tabs" role="tablist">${tabs}</div>
      ${panels}
      ${manage}
    </div>
  </div>`;
}
