// Account wallet face (T-175 W2): the user's own view of the closed
// balance wallet — current balance, top-up entry (Stars presets or a
// custom amount via the bot deep link; NOWPayments crypto when
// configured, honestly disabled when not), the payg auto-settle
// preference, and the recent ledger.
// All money movement runs through src/sub-orders.js + src/wallet.js;
// this module only renders and routes. The conversational face
// (/wallet, @wallet, #wallet) is W3 and lives elsewhere.
import { page, esc } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { pick, htmlLang } from './i18n.js'; /* loop74 */
import { selfGateUrl } from './next-url.js'; /* loopnight101 */
import { siteSubject, resolveSubject } from './billing.js'; /* loopcont24 */
import { fmtPrice } from './shop.js'; /* loopcont24 */
import { walletState, walletLedgerList, walletSetAutosettle, centsToUsd, WALLET_TOPUP_MIN_CENTS } from './wallet.js';
import { pointsState, pointsLedgerList } from './points.js';
import { createWalletTopupOrder, createPointsPackOrder, attachNowPaymentsInvoice, attachWaffoCheckout, cancelSubOrder, expireStaleSubOrder, getSubOrder, POINTS_PACK_KEYS, POINTS_PACKS } from './sub-orders.js'; /* loopcont24 */
import { createNowPaymentsInvoice, nowPaymentsEnabled } from './nowpayments.js';
import { createWaffoPointsCheckout, waffoPointsCheckoutEnabled } from './waffo.js';
import { siteUrl } from './config.js';

const AI_BOT_USERNAME = 'botworkai';
const TOPUP_PRESETS_USD = [5, 10, 20, 50];
const fmtC = (cents) => { if (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim())) return '—'; const n = Number(cents); if (!Number.isFinite(n)) return '—'; const r = Math.round(n); return `${r < 0 ? '-' : ''}$${(Math.abs(r) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }; /* loop103: grouped like shop/plugin (was $1234567.89); unknown != $0.00; -0.4c != -$0.00 */
const fmtDay = (ts) => bwTs(ts); /* loopnight88 */

function kindLabel(l, kind) {
  if (kind.startsWith('topup_')) return l.walKTopup;
  return {
    spend_subscribe: l.walKSpendSub, spend_plugin: l.walKSpendPlugin,
    spend_shop: l.walKSpendShop, spend_payg: l.walKSpendPayg,
    gift_spend: l.walKGift, refund_return: l.walKRefund, adjust: l.walKAdjust,
  }[kind] || kind;
}

function pointsKindLabel(l, kind) {
  return {
    grant_pack: l.ptsKGrant, spend_subscribe: l.walKSpendSub, spend_plugin: l.walKSpendPlugin,
    spend_payg: l.walKSpendPayg, refund_return: l.walKRefund,
    grant_reversal: l.ptsKReversal, adjust: l.walKAdjust,
  }[kind] || kind;
}
/* loop74: points grouped en-US on every language page (chart
   numbers were fixed client-side in loop73; this server face was
   not). htmlLang maps the internal tw code to zh-TW — a bare 'tw'
   would format as Twi. */
const fmtPts = (n, lang) => { const v = Number(n); return Number.isFinite(v) ? v.toLocaleString(htmlLang(lang), { maximumFractionDigits: 2 }) : '—'; }; /* loopnight99: was NaN / 4,270.815 */

// The account page's wallet fold (status line + entry), or null when the
// billing subject cannot be resolved. Imported by pages-auth.js.
export function accountWalletFold(ctx) {
  const l = pick('auth', ctx.lang);
  const st = walletState(ctx.db, siteSubject(ctx.user.id));
  if (!st) return null;
  const status = `${esc(l.walBalance)} ${fmtC(st.balanceCents)}`;
  const inner = `
    <p class="small" style="margin:0 0 4px">${esc(l.walBalance)}: <strong>${fmtC(st.balanceCents)}</strong></p>
    <p class="tiny" style="margin:0 0 10px">${esc(l.walNote)}</p>
    ${st.status !== 'active' ? `<p class="small" style="margin:0 0 10px">${esc(st.status === 'frozen' ? l.walStatusFrozen : l.walStatusNoSpend)}</p>` : ''}
    <div class="acct-actions"><a class="btn sm" href="/account/wallet">${esc(l.walViewB)}</a></div>`;
  return { status, inner };
}

function walletPage(ctx) {
  const l = pick('auth', ctx.lang);
  const subject = siteSubject(ctx.user.id);
  const st = walletState(ctx.db, subject);
  const msg = String(ctx.query.msg || '');
  const msgHtml = msg === 'topupfail' ? `<div class="alert err">${esc(l.walTopupFail)}</div>`
    : msg === 'cryptooff' ? `<div class="alert err">${esc(l.walCryptoOff)}</div>`
    : msg === 'topupmin' ? `<div class="alert err">${esc(l.walTopupMinT.replace('{min}', fmtC(Math.min(...Object.values(WALLET_TOPUP_MIN_CENTS).filter((v) => v > 0)))))}</div>` /* loopnight99: query min was tamperable and rendered $NaN/$0.5 */
    : msg === 'topupcap' ? `<div class="alert err">${esc(l.walTopupCapT)}</div>`
    : msg === 'canceldone150' ? `<div class="alert ok">${esc(l.walCancelDone150)}</div>` /* loop150 */
    : msg === 'badwallettopuppage308' ? `<div class="alert err">${esc(l.errBadWalletTopupPage308)}</div>` /* loop308 */
    : msg === 'badwallettopupcancelpage309' ? `<div class="alert err">${esc(l.errBadWalletTopupCancelPage309)}</div>` /* loop309 */
    : msg === 'badwalletautosettlepage310' ? `<div class="alert err">${esc(l.errBadWalletAutosettlePage310)}</div>` /* loop310 */
    : msg === 'badwalletpointspage311' ? `<div class="alert err">${esc(l.errBadWalletPointsPage311)}</div>` /* loop311 */
    : msg === 'notdone150' ? `<div class="alert err">${esc(l.walNotDone150)}</div>` : '';
  const rows = walletLedgerList(ctx.db, subject, { limit: 10 });
  const ledgerHtml = rows.length ? `<table class="tbl"><tbody>${rows.map((r) => `
    <tr><td>${esc(kindLabel(l, r.kind))}</td>
    <td>${Number(r.amount_cents) < 0 ? '-' : '+'}${fmtC(Math.abs(Number(r.amount_cents)))}</td>
    <td class="tiny">${fmtDay(Number(r.created_at))}</td></tr>`).join('')}</tbody></table>`
    : `<p class="mut small" style="margin:0">${esc(l.walEmpty)}</p>`;
  const cryptoLive = nowPaymentsEnabled(ctx.cfg);
  const presetBtns = (channel) => TOPUP_PRESETS_USD.map((a) => `
        <button class="btn sm" type="submit" name="amount" value="${a}">${fmtC(a * 100)}</button>`).join(''); /* loop103: was $5 beside $10.00 packs */
  // Custom amount (T-219): one free-form input per leg form, next to the
  // presets. The clicked preset button submits name="amount"; the custom
  // submit button is nameless, so the route can tell the two apart and
  // the server gate (createWalletTopupOrder) bounds either path.
  const customRow = (channel) => `
        <div class="field" style="margin-top:10px;max-width:240px"><label>${esc(l.walTopupCustom)}</label><input name="custom_amount" type="number" autocomplete="off" step="0.01" min="0" inputmode="decimal" placeholder="USD"></div>
        <button class="btn sm" type="submit" style="margin-top:8px">${esc(l.walTopupCustomB)}</button>`;
  // Points card (T-202): the separate points book — balance, terms, the
  // four packs on up to three legs (card only when its derived flag is
  // on; crypto only when NOWPayments is configured), recent points
  // ledger. Points are spent automatically (points first) on own
  // services; the terms line says what points are and are not.
  const pst = pointsState(ctx.db, subject);
  const cardLive = waffoPointsCheckoutEnabled(ctx.cfg);
  const ptsRows = pointsLedgerList(ctx.db, subject, { limit: 10 });
  const ptsLedgerHtml = ptsRows.length ? `<table class="tbl"><tbody>${ptsRows.map((r) => `
    <tr><td>${esc(pointsKindLabel(l, r.kind))}</td>
    <td>${Math.round(Number(r.amount_points) * 100) < 0 ? '-' : '+'}${fmtPts(Math.abs(Number(r.amount_points)), ctx.lang)}</td> /* loopnight99: -0.001 printed -0 */
    <td class="tiny">${fmtDay(Number(r.created_at))}</td></tr>`).join('')}</tbody></table>`
    : `<p class="mut small" style="margin:0">${esc(l.walEmpty)}</p>`;
  const packBtns = (channel) => POINTS_PACK_KEYS.map((k) => `
        <button class="btn sm" type="submit" name="pack" value="${k}">${fmtC(Math.round(Number(POINTS_PACKS[k].priceUsd) * 100))} · ${fmtPts(POINTS_PACKS[k].points, ctx.lang)} ${esc(l.ptsUnit)}</button> /* loop103: grouped, $10.00 like the drawer packs */`).join('');
  const pointsCard = `<div class="card" style="margin-top:14px">
      <p class="small" style="margin:0 0 4px">${esc(l.ptsBalance)}: <strong>${fmtPts(pst ? pst.balancePoints : 0, ctx.lang)} ${esc(l.ptsUnit)}</strong></p>
      <p class="tiny" style="margin:0 0 10px">${esc(l.ptsTerms)}</p>
      ${pst && pst.status !== 'active' ? `<div class="alert err">${esc(pst.status === 'frozen' ? l.walStatusFrozen : l.walStatusNoSpend)}</div>` : ''}
      <h2 class="card-t" style="margin:16px 0 8px">${esc(l.ptsLedgerT)}</h2>${ptsLedgerHtml}
    </div>`;
  /* loopcont24: recent orders on the wallet face — shop orders link
     to their owner page (status/delivery/after-sales), wallet
     top-up orders show their state with a resume link (Stars) and
     a cancel exit while pending. Before, a pending top-up (incl.
     an invoice-creation failure orphan) was invisible everywhere
     on the account surface and could neither be resumed nor
     cancelled; shop orders had no account-side entry at all.
     Stale pending top-ups expire lazily here like the plugin pay
     page (loopcont1); a late payment on the closed order is now
     booked for grant-or-refund (loopcont24 sub-orders). */
  const shop24 = pick('shop', ctx.lang);
  const subj24 = resolveSubject(ctx.db, subject) || subject;
  const topups24 = ctx.db.prepare(`SELECT * FROM sub_orders WHERE subject = ? AND kind = 'wallet_topup' ORDER BY id DESC LIMIT 5`)
    .all(subj24).map((r) => expireStaleSubOrder(ctx.db, r));
  const shopOrders24 = ctx.db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT 5').all(Number(ctx.user.id));
  const topupStatus24 = (s) => (s === 'pending' ? shop24.status.pending_payment
    : s === 'claimed' ? shop24.status.processing
    : s === 'confirmed' ? shop24.status.completed
    : s === 'cancelled' ? shop24.status.cancelled
    : s === 'expired' ? l.walOrdExpired : s);
  const orderRows24 = [
    ...shopOrders24.map((o) => ({ at: Number(o.created_at) || 0, html: `<tr><td><a href="/account/orders/${esc(o.order_no)}">${esc(o.product_name)}</a></td><td>${esc(fmtPrice(o.amount, o.currency))}</td><td>${esc((shop24.status && shop24.status[o.status]) || o.status)}</td><td class="tiny">${fmtDay(Number(o.created_at))}</td></tr>` })),
    ...topups24.map((o) => ({ at: Number(o.created_at) || 0, html: `<tr><td>${esc(l.walKTopup)} <span class="mono tiny">${esc(o.order_no)}</span></td><td>${fmtC(Math.round(Number(o.amount_usd) * 100))}</td><td>${esc(topupStatus24(o.status))}${o.status === 'pending' && o.channel === 'stars' ? ` <a href="https://t.me/${AI_BOT_USERNAME}?start=sub_${esc(o.order_no)}">${esc(l.walResumePay)}</a>` : ''}${o.status === 'pending' ? ` <form method="post" action="/account/wallet/topup/cancel" style="display:inline"><input type="hidden" name="order_no" value="${esc(o.order_no)}"><button class="btn sm" type="submit">${esc(l.walOrdCancel)}</button></form>` : ''}</td><td class="tiny">${fmtDay(Number(o.created_at))}</td></tr>` })),
  ].sort((a, b) => b.at - a.at).slice(0, 8);
  const ordersCard24 = `<div class="card" style="margin-top:14px"><h2 class="card-t" style="margin:0 0 8px">${esc(l.walOrdersT)}</h2>${orderRows24.length ? `<table class="tbl"><tbody>${orderRows24.map((r) => r.html).join('')}</tbody></table>` : `<p class="mut small" style="margin:0">${esc(l.walOrdersEmpty)}</p>`}</div>`;
  const body = `<div class="narrow acct" style="padding-top:44px"><h1 style="font-size:28px;margin:0 0 14px">${esc(l.walTitle)}</h1>
    ${msgHtml}
    <div class="card">
      <p class="small" style="margin:0 0 4px">${esc(l.walBalance)}: <strong>${fmtC(st.balanceCents)}</strong></p>
      <p class="tiny" style="margin:0 0 10px">${esc(l.walNote)}</p>
      ${st.status !== 'active' ? `<div class="alert err">${esc(st.status === 'frozen' ? l.walStatusFrozen : l.walStatusNoSpend)}</div>` : ''}
      <h2 class="card-t" style="margin:14px 0 6px">${esc(l.walTopupT)}</h2>
      <form method="post" action="/account/wallet/topup">
        <input type="hidden" name="channel" value="stars">
        <p class="small" style="margin:0 0 6px">${esc(l.walTopupStars)}</p>
        <div class="acct-actions">${presetBtns('stars')}</div>
        ${customRow('stars')}
      </form>
      ${cryptoLive ? `<form method="post" action="/account/wallet/topup" style="margin-top:12px">
        <input type="hidden" name="channel" value="crypto">
        <p class="small" style="margin:0 0 6px">${esc(l.walTopupCrypto)}</p>
        <div class="acct-actions">${presetBtns('crypto')}</div>
        ${customRow('crypto')}
      </form>` : `<p class="mut small" style="margin-top:12px">${esc(l.walCryptoOff)}</p>`}
    </div>
    <div class="card" style="margin-top:14px"><h2 class="card-t" style="margin:0 0 8px">${esc(l.walLedgerT)}</h2>${ledgerHtml}</div>
    ${ordersCard24}
    ${pointsCard}
    <p style="margin-top:14px"><a class="bw-backlink" href="/account">${esc(l.subBack)}</a></p></div>`;
  return page({ ...ctx, site: 'auth', title: `${l.walTitle} · Bot Work`, body });
}

export const walletRoutes = [
  ['GET', /^\/account\/wallet$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    return ctx.html(200, walletPage(ctx));
  }],
  ['POST', /^\/account\/wallet\/topup$/, async (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop308: this face takes only channel/amount/
       custom_amount (the wallet-page top-up forms POST
       exactly those plus the injected _csrf, preset amount
       or custom_amount; no other client in the tree sends
       it more; the drawer twin was guarded loop251, this
       page twin was not), yet any other stated field was
       swallowed and a payable wallet_topup sub_order was
       really minted behind the t.me Stars redirect,
       reserving against the $1,000 daily cap -- JSON
       keep=false/"0"/0/null/["yes"]/{}/true, stated
       cancel/dry_run/preview=true, confirm=false, body
       userId/email naming another account, order_no=/
       pack=/tier=/lang=/scope=/role=/admin= the handler
       never reads, or a garbage key beside a valid
       channel/amount minted; bracket keep[]/keep[x]/
       userId[x]/channel[x]/amount[x]/custom_amount[x]
       and form confirm=0/cancel=1/confirm[]=0/
       amount[]=500 did the same, a lone stated field
       fell into generic topupfail, and stated garbage
       on known fields was coerced into a mint
       (channel=["stars"]/null, amount=["5"]/true,
       custom_amount=["5"]). Worst: stated cancel/
       dry_run/preview still created a payable top-up
       order. Refuse whole (303
       msg=badwallettopuppage308 red line on the wallet
       page + errBadWalletTopupPage308, no order row, no
       cap reservation, no t.me redirect) after the login
       gate and before channel/amount are read, so a
       signed-out request leaks nothing; clean preset/
       custom form, clean JSON (amount string or number,
       absent channel = stars default, lone _csrf) and
       every existing verdict (topupfail/topupmin/
       topupcap/cryptooff, signed-out gate, CSRF gate)
       unchanged. Wallet topup/cancel + autosettle page
       twins, points-buy/subscribe (hosted-stop) and
       prefs _csrf stay registered. Non-object/malformed
       JSON bodies are folded to {} by readBody and stay
       indistinguishable from empty. */
    const form308 = ctx.form || {};
    const known308 = ['channel', 'amount', 'custom_amount'];
    if (Object.keys(form308).some((k308) => k308 !== '_csrf' && !known308.includes(k308))
        || (form308.channel !== undefined && typeof form308.channel !== 'string')
        || ['amount', 'custom_amount'].some((fk308) => form308[fk308] !== undefined
            && typeof form308[fk308] !== 'string' && typeof form308[fk308] !== 'number'))
      return ctx.redirect('/account/wallet?msg=badwallettopuppage308');
    const channel = String(ctx.form.channel || 'stars');
    // A clicked preset button submits name="amount"; the nameless custom
    // submit leaves it unset and the typed custom_amount rules (T-219).
    // Either way the amount is only a request: createWalletTopupOrder's
    // gate (per-leg floor, $500 single / $1,000 daily caps) decides, and
    // its specific refusal maps to a specific message below.
    const amountUsd = ctx.form.amount !== undefined && ctx.form.amount !== ''
      ? Number(ctx.form.amount)
      : Number(String(ctx.form.custom_amount || '').trim());
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) return ctx.redirect('/account/wallet?msg=topupfail');
    const subject = siteSubject(ctx.user.id);
    // Fail closed BEFORE the order exists: with no NOWPayments keys the
    // crypto leg does not exist (the -70 HQ assembly state), and the page
    // says so instead of minting an unpayable order.
    if (channel === 'crypto' && !nowPaymentsEnabled(ctx.cfg)) {
      return ctx.redirect('/account/wallet?msg=cryptooff');
    }
    const r = createWalletTopupOrder(ctx.db, ctx.cfg, subject, { amountUsd, channel });
    if (!r.ok) {
      if (r.error === 'topup_below_min') {
        return ctx.redirect(`/account/wallet?msg=topupmin&min=${centsToUsd(WALLET_TOPUP_MIN_CENTS[channel] || 0)}`);
      }
      if (r.error === 'topup_over_single_cap' || r.error === 'topup_over_daily_cap') {
        return ctx.redirect('/account/wallet?msg=topupcap');
      }
      return ctx.redirect('/account/wallet?msg=topupfail');
    }
    if (channel === 'stars') {
      return ctx.redirect(`https://t.me/${AI_BOT_USERNAME}?start=sub_${r.orderNo}`);
    }
    const callbackUrl = `https://${ctx.cfg.rootDomain}/webhooks/nowpayments`;
    const orderPage = `${siteUrl(ctx.cfg, ctx.req, 'auth')}/account/wallet`;
    const inv = await createNowPaymentsInvoice(ctx.cfg, {
      orderNo: r.orderNo, amountUsd: r.amountUsd, callbackUrl,
      successUrl: orderPage, cancelUrl: orderPage,
      description: 'Bot Work wallet top-up',
    });
    if (!inv.ok) return ctx.redirect('/account/wallet?msg=topupfail');
    attachNowPaymentsInvoice(ctx.db, r.orderNo, { invoiceId: inv.invoiceId });
    return ctx.redirect(inv.invoiceUrl);
  }],
  /* loopcont24: cancel a still-pending wallet top-up order (the
     orders card's exit). Owner-scoped inside cancelSubOrder; kind
     pinned here so this face cannot cancel plugin/other orders. */
  ['POST', /^\/account\/wallet\/topup\/cancel$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx));
    /* loop309: this face takes only order_no (the wallet
       orders card's cancel form POSTs exactly that plus the
       injected _csrf; no other client in the tree sends it
       more; the topup mint twin was guarded loop308, this
       cancel twin was not), yet any other stated field was
       swallowed and a still-pending wallet_topup order was
       really cancelled behind the canceldone150 redirect
       (status pending->cancelled, sub_order_cancelled audit
       row, resume-pay deep link dead) -- JSON
       keep=true/false/"0"/0/null/["yes"]/{}, stated
       dry_run/preview=true, confirm=false, undo=true, body
       userId/email naming another account, amount=/
       channel=/pack=/tier=/lang=/scope=/role=/admin= the
       handler never reads, or a garbage key beside a valid
       order_no cancelled; bracket keep[]/keep[x]/userId[x]/
       order_no[x] and form confirm=0/keep=1/confirm[]=0/
       order_no[]=x did the same, a lone stated field fell
       into generic notdone150, and stated garbage on the
       known field was coerced into a cancel
       (order_no=["<valid>"] String()-folded to the order).
       Worst: stated keep/dry_run/preview/confirm=false
       still cancelled the payable top-up order. Refuse
       whole (303 msg=badwallettopupcancelpage309 red line
       on the wallet page + errBadWalletTopupCancelPage309,
       order stays pending, no audit row) after the login
       gate and before order_no is read or looked up, so a
       signed-out request leaks nothing and no order
       existence oracle opens; clean form/JSON order_no
       (incl. lone _csrf, surrounding spaces trimmed as
       before) and every existing verdict (canceldone150,
       notdone150 for empty/unknown/wrong-kind/not-owner/
       already-closed, signed-out gate, CSRF gate)
       unchanged. Autosettle page twin, points-buy/
       subscribe (hosted-stop) and prefs _csrf stay
       registered. Non-object/malformed JSON bodies are
       folded to {} by readBody and stay indistinguishable
       from empty. */
    const form309 = ctx.form || {};
    if (Object.keys(form309).some((k309) => k309 !== '_csrf' && k309 !== 'order_no')
        || (form309.order_no !== undefined && typeof form309.order_no !== 'string'))
      return ctx.redirect('/account/wallet?msg=badwallettopupcancelpage309');
    const orderNo = String(ctx.form.order_no || '').trim();
    const row = orderNo ? getSubOrder(ctx.db, orderNo) : null;
    /* loop150: gone / wrong-kind / already-closed / not-owner all
       bounced to the wallet exactly like a landed cancel. */
    if (!row || row.kind !== 'wallet_topup') return ctx.redirect('/account/wallet?msg=notdone150');
    const r150 = cancelSubOrder(ctx.db, orderNo, { subject: siteSubject(ctx.user.id), actor: `user:${ctx.user.id}` });
    if (!r150.ok) return ctx.redirect('/account/wallet?msg=notdone150');
    return ctx.redirect('/account/wallet?msg=canceldone150');
  }],
  ['POST', /^\/account\/wallet\/points$/, (ctx) => {
    /* loop311: hosted-stop1 retired the points packs, so
       this face mints no order and grants no points -- but
       it still executed for every stated shape, swallowing
       any stated field behind the plain /account/wallet
       redirect, which reads exactly like a landed pack
       purchase (the wallet topup/cancel/autosettle page
       twins were guarded loop308/309/310, this page twin
       was not; the historical form posted only pack, the
       channel leg and the injected _csrf, and no client in
       the tree posts it more). JSON keep=true/false/"0"/0/
       null/["yes"]/{}, stated dry_run/preview=true,
       confirm=false, undo=true, body userId/email naming
       another account, amount=/order_no=/tier=/enabled=/
       lang=/scope=/role=/admin= the handler never reads,
       or a garbage key beside a valid pack/channel all
       took the success-shaped redirect; bracket keep[]/
       keep[x]/userId[x]/pack[x]/channel[x] and form
       confirm=0/keep=1/confirm[]=0/pack[]=x did the same,
       a lone stated field did too, and stated garbage on
       the known fields (pack/channel=true/1/null/["p1"]/
       {}) was folded into the same plain redirect. Worst:
       stated keep/dry_run/preview/confirm=false still
       answered as if the purchase had landed. Refuse whole
       (303 msg=badwalletpointspage311 red line on the
       wallet page + errBadWalletPointsPage311, no order
       row, no points ledger row, no success-shaped plain
       redirect) before the retired redirect, so a
       signed-out stated shape keeps the CSRF/login gate
       and leaks nothing; a clean request (form/JSON pack/
       channel strings, empty, lone _csrf) keeps the plain
       retired redirect exactly
       as before -- packs stay retired, hosted is not
       revived. Agent points-buy/subscribe (hosted-stop,
       hosted_retired) and prefs _csrf stay registered.
       Non-object/malformed JSON bodies are folded to {}
       by readBody and stay indistinguishable from empty. */
    const form311 = ctx.form || {};
    if (Object.keys(form311).some((k311) => k311 !== '_csrf'
          && k311 !== 'pack' && k311 !== 'channel')
        || ['pack', 'channel'].some((fk311) => form311[fk311] !== undefined
            && typeof form311[fk311] !== 'string')) {
      if (!ctx.user) return ctx.redirect(selfGateUrl(ctx));
      return ctx.redirect('/account/wallet?msg=badwalletpointspage311');
    }
    return ctx.redirect('/account/wallet'); // hosted-stop1: points packs retired
  }],
  ['POST', /^\/account\/wallet\/autosettle$/, (ctx) => {
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx)); /* loopnight101 */
    /* loop310: this face takes only enabled ('1'/'0'
       string, loop150) plus the injected _csrf (no client
       in the tree posts it more; the /agent/wallet/
       autosettle twin was guarded loop203/257, this page
       twin was not), yet any other stated field was
       swallowed and payg_autosettle was really rewritten
       behind the plain /account/wallet redirect
       (wallet_autosettle audit row) -- JSON
       keep=true/false/"0"/0/null/["yes"]/{}, stated
       dry_run/preview=true, confirm=false, undo=true, body
       userId/email naming another account, amount=/
       channel=/order_no=/pack=/tier=/lang=/scope=/role=/
       admin= the handler never reads, or a garbage key
       beside a valid enabled flipped the switch either
       way; bracket keep[]/keep[x]/userId[x]/enabled[x]
       and form confirm=0/keep=1/confirm[]=0/
       enabled=0+enabled[]=1 did the same, a lone stated
       field or bracket-only enabled[]=0 fell into generic
       notdone150, and stated garbage on the known field
       (enabled=true/1/false/0/null/["1"]/{}) did too.
       Worst: stated keep/dry_run/preview/confirm=false
       still flipped auto-settlement of pay-as-you-go debt
       from the balance. Refuse whole (303
       msg=badwalletautosettlepage310 red line on the
       wallet page + errBadWalletAutosettlePage310, switch
       untouched, no audit row) after the login gate and
       before enabled is read, so a signed-out request
       leaks nothing; clean form/JSON enabled '1'/'0'
       (incl. lone _csrf) and every existing verdict
       (plain redirect on a landed flip, notdone150 for
       absent/empty/other-string enabled, signed-out gate,
       CSRF gate) unchanged. Points-buy/subscribe
       (hosted-stop) and prefs _csrf stay registered.
       Non-object/malformed JSON bodies are folded to {}
       by readBody and stay indistinguishable from empty. */
    const form310 = ctx.form || {};
    if (Object.keys(form310).some((k310) => k310 !== '_csrf' && k310 !== 'enabled')
        || (form310.enabled !== undefined && typeof form310.enabled !== 'string'))
      return ctx.redirect('/account/wallet?msg=badwalletautosettlepage310');
    /* loop150: any value other than '1' silently turned autosettle
       OFF. Only explicit 1/0 writes; anything else says not done. */
    if (ctx.form.enabled !== '1' && ctx.form.enabled !== '0') return ctx.redirect('/account/wallet?msg=notdone150');
    const r150 = walletSetAutosettle(ctx.db, siteSubject(ctx.user.id), ctx.form.enabled === '1', { actor: `user:${ctx.user.id}` });
    if (!r150.ok) return ctx.redirect('/account/wallet?msg=notdone150');
    return ctx.redirect('/account/wallet');
  }],
];
