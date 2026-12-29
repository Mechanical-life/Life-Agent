// Subscription surfaces on the account site — RETIRED (hosted-stop1,
// cleaned up loopcont1). Hosted tiers/subscriptions/payg/points packs
// are no longer sold: BYOK only, store/wallet untouched. What remains
// here is exactly the honest residue:
//  - the account page's BYOK summary card (subscriptionCardParts),
//  - the retired payment page (old bookmarks / success_url returns
//    land on an explanation, never a checkout),
//  - owner-scoped claim/cancel for HISTORICAL chain orders (a tx
//    claim still lets HQ identify a late payment for refund; cancel
//    still closes a pending historical order).
// The creation legs (stars/order/card/waffo/crypto/balance POSTs,
// ?method= dispatch, downgrade, payg toggle) and their dead render
// code were removed loopcont1: createSubOrder/createPaygOrder have
// refused with hosted_retired since hosted-stop1, so every one of
// those routes was a misleading dead end (orderfail flashes, a
// "downgraded" flash for a tier change that never happened). Old
// form posts to them now redirect to the retired page below.
import { page, esc } from './chrome.js';
import { selfGateUrl } from './next-url.js'; /* loopnight101 */
import { pick } from './i18n.js';
import { billingState, siteSubject } from './billing.js';
import { claimSubOrderTx, cancelSubOrder } from './sub-orders.js';

// Parts form (2026-11-23 account compaction): the account page folds
// every card into a summary head + body, so the subscription card
// exposes its one-line state (current plan line, pre-escaped) and a
// flash flag next to the body HTML. subscriptionCardHtml below keeps
// the historical wrapped shape for any other caller.
export function subscriptionCardParts(ctx) {
  // hosted-stop1: BYOK summary only (bf* 15-language copy). No tier,
  // no credits, no purchase actions.
  const bf = pick('chat', ctx.lang);
  const st = billingState(ctx.db, ctx.cfg, siteSubject(ctx.user.id));
  const status = st && st.hasAccountKey ? bf.bfNoFallback : bf.bfStatusNokey;
  const inner = `<p class="small" style="margin:0 0 4px">${esc(bf.bfTitleNokey)}</p><p class="mut small" style="margin:0">${esc(bf.bfBodyNokey)}</p>`;
  return { status, flash: false, inner };
}

export function subscriptionCardHtml(ctx) {
  const parts = subscriptionCardParts(ctx);
  return parts ? `<div class="card">
    ${parts.inner}
  </div>` : '';
}

function payPage(ctx) {
  // hosted-stop1: subscription payment page retired; historical orders
  // are read-only elsewhere, no new payment can start here.
  const bf = pick('chat', ctx.lang);
  const l = pick('auth', ctx.lang);
  /* loopcont12: claim failures redirect here as ?error=tx and were
     never rendered (plugin payPage mirror, loopcont1) — the retired
     explanation alone read as if nothing had been attempted. */
  const errBlock = ctx.query.error === 'badsubclaimpage314' ? `<div class="alert err">${esc(l.errBadSubClaimPage314)}</div>` /* loop314 */
    : ctx.query.error === 'badsubcancelpage315' ? `<div class="alert err">${esc(l.errBadSubCancelPage315)}</div>` /* loop315 */
    : ctx.query.error ? `<div class="alert err">${esc(l.subClaimFail || '')}</div>` : '';
  return page({ ...ctx, site: 'auth', title: `${bf.bfTitleNokey} · Bot Work`, body: `<div class="narrow acct" style="padding-top:44px"><div class="card"><h1 style="font-size:22px;margin:0 0 8px">${esc(bf.bfTitleNokey)}</h1>${errBlock}<p class="mut small">${esc(bf.bfBodyNokey)}</p><p><a class="btn" href="/account">${esc(l.subBack)}</a></p></div></div>` });
}

// loopcont1: every retired creation leg answers the same way — the
// retired explanation page, not a checkout and not a fake flash.
const retiredPost = (ctx) => {
  if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
  return ctx.redirect('/account/subscription/pay');
};

export const subRoutes = [
  // T-236: '/account/subscription' is the hand-scattered direct address
  // for the subscription face, but it named no route — the bare domain
  // 302'd it to the canonical /account/<seg>/subscription, which then
  // 404'd. The subscription face IS the account page's #subscription
  // section (links.sub, where every in-site upgrade entry lands), so
  // this address redirects there — the absolute links.sub form, so the
  // fragment survives the redirect exit untouched on every surface.
  ['GET', /^\/account\/subscription$/, (ctx) => ctx.redirectTo(ctx.links.sub, 302)],
  ['GET', /^\/account\/subscription\/pay$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    return ctx.html(200, payPage(ctx));
  }],
  // Retired creation legs (loopcont1): kept as routes so an old form,
  // bookmark or upgrade-layer post lands on the explanation instead
  // of a 404 — but they mint nothing and charge nothing.
  ['POST', /^\/account\/subscription\/(?:stars|order|card|waffo|crypto|balance|downgrade|payg)$/, retiredPost],
  // Historical-order handling stays live (owner-scoped in sub-orders):
  // claiming a chain tx lets HQ match a late payment for refund, and
  // cancelling closes a still-pending historical order.
  ['POST', /^\/account\/subscription\/pay\/([^/]+)\/claim$/, (ctx, m) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop314: this face takes only tx_hash (the historical
       chain-order claim leg; no client in the tree posts this
       face more than tx_hash plus the injected _csrf, and the
       plugin twin was guarded loop263), but any stated extra
       field was swallowed and the order was really claimed
       (pending -> claimed, tx_hash written,
       sub_order_tx_claimed audit row) behind
       subflash=claimed: JSON keep=true/false/"0"/0/null/
       ["yes"]/{}, stated dry_run/preview=true,
       confirm=false, undo=true, cancel=true, body
       userId/email naming another account, order_no= naming
       another order, amount=/status=/channel= the handler
       never reads, or a garbage key all claimed anyway;
       bracket keep[]/keep[x]/userId[x]/tx_hash[] and form
       confirm=0/keep=1/confirm[]=0 did the same, and a
       stated non-string tx_hash (["<hash>"], a 16-digit
       number) was String()-coerced and claimed. Worst:
       stated keep/dry_run/preview/confirm=false still filed
       the claim. Refuse whole (303
       error=badsubclaimpage314 red line on the subscription
       pay page + errBadSubClaimPage314, order status,
       tx_hash and audit log untouched, no subflash=claimed
       success flash) after the login gate and before
       claimSubOrderTx, so a signed-out stated shape keeps
       the CSRF/login gate and leaks nothing and a gone/other
       order number is refused on shape alone with no
       existence oracle; a clean contract request claims /
       error=tx exactly as before. Subscription pay cancel,
       the shop guest lookup faces, pages-oauth, hq and agent
       points-buy/subscribe (hosted_retired, does not
       execute) stay registered. Non-object/malformed JSON
       bodies are folded to {} by readBody and stay
       indistinguishable from empty. */
    const form314 = ctx.form || {};
    if (Object.keys(form314).some((k314) => k314 !== '_csrf' && k314 !== 'tx_hash')
        || (form314.tx_hash !== undefined && typeof form314.tx_hash !== 'string'))
      return ctx.redirect('/account/subscription/pay?error=badsubclaimpage314');
    const r = claimSubOrderTx(ctx.db, m[1], { txHash: String(ctx.form.tx_hash || ''), subject: siteSubject(ctx.user.id) });
    if (!r.ok) return ctx.redirect(`/account/subscription/pay?order=${encodeURIComponent(m[1])}&error=tx`);
    return ctx.redirect('/account?subflash=claimed');
  }],
  ['POST', /^\/account\/subscription\/pay\/([^/]+)\/cancel$/, (ctx, m) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop315: this face takes no field at all (the historical
       order cancel leg; no client in the tree posts this face
       more than the injected _csrf, and the claim twin was
       guarded loop314), but any stated extra field was
       swallowed and the order was really cancelled
       (pending -> cancelled, sub_order_cancelled audit row)
       behind the plain /account success redirect: JSON
       keep=true/false/"0"/0/null/["yes"]/{}, stated
       dry_run/preview=true, confirm=false, undo=true,
       cancel=false, tx_hash= the handler never reads, body
       userId/email naming another account, order_no= naming
       another order, amount=/status=/channel=, or a garbage
       key all cancelled anyway; bracket keep[]/keep[x]/
       userId[x] and form confirm=0/keep=1/confirm[]=0 did
       the same. Worst: stated keep/dry_run/preview/
       confirm=false still cancelled the order. Refuse whole
       (303 error=badsubcancelpage315 red line on the
       subscription pay page + errBadSubCancelPage315, order
       status and audit log untouched, no success redirect)
       after the login gate and before cancelSubOrder, so a
       signed-out stated shape keeps the CSRF/login gate and
       leaks nothing and a gone/other order number is refused
       on shape alone with no existence oracle; a clean
       contract request cancels / error=notdone150 exactly as
       before. The shop guest lookup faces, pages-oauth, hq
       and agent points-buy/subscribe (hosted_retired, does
       not execute) stay registered. Non-object/malformed
       JSON bodies are folded to {} by readBody and stay
       indistinguishable from empty. */
    const form315 = ctx.form || {};
    if (Object.keys(form315).some((k315) => k315 !== '_csrf'))
      return ctx.redirect('/account/subscription/pay?error=badsubcancelpage315');
    /* loop150: gone/closed/not-owner cancel bounced like success. */
    const r150 = cancelSubOrder(ctx.db, m[1], { subject: siteSubject(ctx.user.id), actor: `user:${ctx.user.id}` });
    if (!r150.ok) return ctx.redirect('/account?error=notdone150');
    return ctx.redirect('/account');
  }],
];
