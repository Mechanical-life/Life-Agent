// One shop order's own page (T-221): the return surface for hosted
// payments. The user ruling (2026-12-04 20:44): after paying, the
// buyer lands on THIS order's page — never a generic page, never a
// 404 — sees its status, and once fulfillment lands, the delivery
// itself right here. While the order is in flight (payment not yet
// confirmed, or paid and shipping) the page refreshes itself every
// few seconds until the delivery appears. Payment itself lands
// through the signed channels (Waffo webhook / NOWPayments IPN /
// Stars / balance) into confirmOrderPaid, exactly like the
// subscription pay page.
//
// Owner-gated like every account surface: a signed-out visitor is
// sent to sign in (and back here after), and another account's
// order number resolves to the same plain redirect — the page
// never confirms an order exists for anyone but its owner.
// (Guest orders keep using the storefront lookup page with their
// lookup password.)
//
// loopcont24: the page also carries the after-sales block (history
// + apply + unpaid cancel, the lookup page's own block) — before,
// a buyer landing here after paying hit a dead end on
// fulfill_error / bad card and had to rediscover the lookup page
// and its 6-digit password to file anything. The owner routes
// below judge exactly like the lookup routes (afterSaleKinds
// eligibility + refund-address shape), with the session as the
// credential instead of the lookup password.
import { page, esc } from './chrome.js';
import { pick } from './i18n.js';
import { selfGateUrl } from './next-url.js'; /* loopcont24 */
import { audit } from './db.js'; /* loopcont24 */
import {
  getShopOrder, fmtPrice, getProduct, afterSaleBlock, afterSaleKinds,
  openAfterSale, validRefundAddress, getOpenAfterSale, setOrderStatus,
  refreshBuffOrder,
} from './shop.js'; /* loopcont24 */

const IN_FLIGHT = new Set(['pending_payment', 'processing']);

function shopOrderPage(ctx, order) {
  const c = pick('shop', ctx.lang);
  // loopnight34: own-property status lookup ('constructor' resolved to
  // the Object constructor and rendered as function source), and the
  // already-authorized row is passed in instead of re-fetched (a delete
  // between the gate and the render used to crash on order.status).
  const st = (c.status && Object.prototype.hasOwnProperty.call(c.status, order.status) && c.status[order.status]) || order.status;
  const delivered = ['shipped', 'completed'].includes(order.status) && order.delivery_items;
  let note = '';
  if (order.status === 'pending_payment') note = `<div class="alert">${esc(c.ordWaiting)}</div>`;
  else if (order.status === 'processing') note = `<div class="alert">${esc(c.ordShipping)}</div>`;
  else if (order.status === 'refunded') note = `<div class="alert">${esc(c.ordRefunded)}</div>`;
  else if (order.status === 'cancelled') note = `<div class="alert">${esc(c.ordCancelled)}</div>`;
  else if (order.status === 'fulfill_error') note = `<div class="alert err">${esc(c.ordError)}</div>`;
  /* loopcont24: refund-branch states had no note at all. */
  else if (order.status === 'refund_requested') note = `<div class="alert">${esc(c.as.pendingNote)}</div>`;
  else if (order.status === 'refund_approved') note = `<div class="alert">${esc(c.as.approvedNote)}</div>`;
  const msg24 = String(ctx.query?.msg || '');
  const flash24 = msg24 === 'as-submitted' ? `<div class="alert ok">${esc(c.as.submitted)}</div>`
    : msg24 === 'as-cancelled' ? `<div class="alert ok">${esc(c.as.cancelledNote)}</div>`
    : msg24 === 'as-kind' ? `<div class="alert err">${esc(c.as.errKind)}</div>`
    : msg24 === 'as-addr' ? `<div class="alert err">${esc(c.as.errAddr)}</div>`
    : msg24 === 'as-toolong' ? `<div class="alert err">${esc(c.as.errTooLong158)}</div>`
    : msg24 === 'as-cancel-err' ? `<div class="alert err">${esc(c.as.errCancel)}</div>`
    : msg24 === 'badordercancelpage312' ? `<div class="alert err">${esc(pick('auth', ctx.lang).errBadOrderCancelPage312)}</div>` /* loop312 */
    : msg24 === 'badorderaftersalepage313' ? `<div class="alert err">${esc(pick('auth', ctx.lang).errBadOrderAfterSalePage313)}</div>` /* loop313 */ : '';
  // loopnight34: poll only while visible (a background tab reloading
  // every 5s forever burns battery/data and loses scroll/focus), and
  // stop after ~10 minutes — a stuck pending order is not helped by
  // infinite reloads; the status note already says what is happening.
  const refresh = IN_FLIGHT.has(order.status)
    ? '<script>(function(){var n=0;function t(){if(document.hidden){setTimeout(t,5000);return;}if(++n>120)return;location.reload();}setTimeout(t,5000);})();</script>' : '';
  const product24 = order.product_id ? getProduct(ctx.db, order.product_id) : null;
  const body = `<div class="wrap" style="padding-top:56px"><div class="pd-wrap">
    <p class="kicker">${esc(c.t)}</p>
    <h1 style="font-size:clamp(24px,4vw,34px);margin:10px 0 8px">${esc(c.ordTitle)}</h1>
    ${flash24}
    <div class="card"><h2 class="card-t" style="margin:0 0 8px">${esc(order.product_name)}</h2>
      <table class="tbl"><tbody>
      <tr><th>${esc(c.orderNo)}</th><td class="mono" style="word-break:break-all">${esc(order.order_no)}</td></tr>
      <tr><th>${esc(c.fAmount)}</th><td>${esc(fmtPrice(order.amount, order.currency))}${Number.isFinite(order.quantity) && order.quantity > 1 ? ` × ${Math.floor(order.quantity)}` : ''}</td></tr>
      <tr><th>${esc(c.fStatus)}</th><td>${esc(st)}</td></tr>
      </tbody></table>
      <div style="margin-top:12px">${note}</div>
      ${delivered ? `<h2 class="card-t" style="margin:14px 0 8px">${esc(c.delivery)}</h2><pre class="sto-delivery" style="white-space:pre-wrap;word-break:break-all">${esc(String(order.delivery_items))}</pre>` : ''}
      ${afterSaleBlock(ctx, order, product24, {
        formAction: `/account/orders/${order.order_no}/after-sale`,
        cancelAction: `/account/orders/${order.order_no}/cancel`,
        hiddenHtml: '',
      })}
    </div>
    <p style="margin-top:14px"><a class="btn" href="/agent">${esc(c.ordBackChat)}</a></p>
  </div></div>${refresh}`;
  return page({ ...ctx, site: 'auth', title: `${c.ordTitle} · Bot Work`, body });
}

/* loopcont24: owner resolution shared by the three routes. A
   signed-out visitor goes to sign in and returns here (the payment
   return landing used to drop them on '/'); a non-owner gets the
   same plain redirect as a nonexistent order. */
function ownedOrder24(ctx, orderNo) {
  if (!ctx.user) return { redirect: selfGateUrl(ctx) };
  const order = getShopOrder(ctx.db, orderNo);
  if (!order || !order.user_id || Number(order.user_id) !== Number(ctx.user.id)) return { redirect: '/' };
  return { order };
}

export const shopOrderRoutes = [
  ['GET', /^\/account\/orders\/([A-Za-z0-9_-]{4,40})$/, async (ctx, m) => {
    const r = ownedOrder24(ctx, m[1]);
    if (r.redirect) return ctx.redirect(r.redirect);
    let order = r.order;
    /* loopcont24: Buff orders refresh upstream on open, like the
       lookup page — the auto-reload alone never advanced them. */
    const product = order.product_id ? getProduct(ctx.db, order.product_id) : null;
    if (product?.fulfillment === 'buff') order = await refreshBuffOrder(ctx.db, ctx.cfg, order, ctx.fetch);
    return ctx.html(200, shopOrderPage(ctx, order));
  }],
  ['POST', /^\/account\/orders\/([A-Za-z0-9_-]{4,40})\/after-sale$/, (ctx, m) => {
    /* loop313: this face takes exactly kind/reason/
       refund_address (the account order page's after-sale
       form posts only those plus the injected _csrf --
       afterSaleBlock is rendered with hiddenHtml:'' here, so
       not even the lookup door's order_no/lookup_password
       hidden pair rides along, and no other client in the
       tree posts this face more), but any stated extra field
       was swallowed and an after-sales case was really
       opened (after_sales row + order -> refund_requested +
       after_sale_request audit row) behind msg=as-submitted:
       JSON keep=true/false/"0"/0/null/["yes"]/{}, stated
       dry_run/preview=true, confirm=false, undo=true,
       cancel=true, body userId/email naming another account,
       order_no=/lookup_password= naming another order,
       amount=/status=/origin= the handler never reads, or a
       garbage key all opened anyway; bracket keep[]/keep[x]/
       userId[x] and form confirm=0/keep=1/confirm[]=0 did
       the same. Worst: stated keep/dry_run/preview/
       confirm=false still filed the refund case. Refuse
       whole (303 msg=badorderaftersalepage313 red line on
       the order page + errBadOrderAfterSalePage313, order
       status, after_sales and audit log untouched, no
       as-submitted success flash) after the login gate and
       before ownedOrder24, so a signed-out stated shape
       keeps the CSRF/login gate and leaks nothing and a
       gone/other order number is refused on shape alone
       with no existence oracle; a clean contract request
       submits / as-kind / as-addr / as-toolong / plain
       non-owner bounce exactly as before. Subscription pay
       claim/cancel, the shop guest lookup faces, pages-oauth,
       hq and agent points-buy/subscribe (hosted_retired,
       does not execute) stay registered. Non-object/
       malformed JSON bodies are folded to {} by readBody and
       stay indistinguishable from empty. */
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx));
    const form313 = ctx.form || {};
    if (Object.keys(form313).some((k313) => !['_csrf', 'kind', 'reason', 'refund_address'].includes(k313)))
      return ctx.redirect(`/account/orders/${m[1]}?msg=badorderaftersalepage313`);
    const r = ownedOrder24(ctx, m[1]);
    if (r.redirect) return ctx.redirect(r.redirect);
    const row = r.order;
    const back = `/account/orders/${row.order_no}`;
    const product = row.product_id ? getProduct(ctx.db, row.product_id) : null;
    const kinds = afterSaleKinds(ctx.db, row, product);
    const chosen = kinds.find((k) => k.kind === String(ctx.form.kind || ''));
    if (!chosen) return ctx.redirect(`${back}?msg=as-kind`);
    const addr = String(ctx.form.refund_address || '').trim();
    /* loop158: same stated-field slice as the lookup door. */
    if ((chosen.needsAddress || addr) && !validRefundAddress(addr)) return ctx.redirect(`${back}?msg=as-addr`);
    if (String(ctx.form.reason || '').length > 1000) return ctx.redirect(`${back}?msg=as-toolong`);
    const as = openAfterSale(ctx.db, row, { kind: chosen.kind, origin: 'buyer', reason: String(ctx.form.reason || ''), refundAddress: addr });
    audit(ctx.db, 'buyer', 'after_sale_request', `${row.order_no} kind=${as.kind} as#${as.id} via=account`);
    ctx.clearDraftCookie?.(`aftersale:${row.id}`);
    return ctx.redirect(`${back}?msg=as-submitted`);
  }],
  ['POST', /^\/account\/orders\/([A-Za-z0-9_-]{4,40})\/cancel$/, (ctx, m) => {
    /* loop312: this face takes no fields (the account order
       page's cancel form posts only the injected _csrf --
       afterSaleBlock is rendered with hiddenHtml:'' here, so
       not even the lookup door's order_no/lookup_password
       hidden pair rides along, and no other client in the
       tree posts this face more), but any stated field was
       swallowed and the unpaid order was really cancelled
       (status -> cancelled + order_cancel_buyer audit row)
       behind msg=as-cancelled: JSON keep=true/false/"0"/0/
       null/["yes"]/{}, stated dry_run/preview=true,
       confirm=false, undo=true, body userId/email naming
       another account, order_no=/lookup_password= naming
       another order, amount=/status=/kind=/reason=/
       refund_address= the handler never reads, or a garbage
       key all cancelled anyway; bracket keep[]/keep[x]/
       userId[x] and form confirm=0/keep=1/confirm[]=0 did
       the same. Worst: stated keep/dry_run/preview/
       confirm=false still cancelled the order. Refuse whole
       (303 msg=badordercancelpage312 red line on the order
       page + errBadOrderCancelPage312, order status and
       audit log untouched, no as-cancelled success flash)
       after the login gate and before ownedOrder24, so a
       signed-out stated shape keeps the CSRF/login gate and
       leaks nothing and a gone/other order number is refused
       on shape alone with no existence oracle; a clean
       request (empty, lone _csrf) cancels / as-cancel-err /
       plain non-owner bounce exactly as before. The
       after-sale twin, subscription pay claim/cancel, the
       shop guest lookup faces and agent points-buy/subscribe
       (hosted_retired, does not execute) stay registered.
       Non-object/malformed JSON bodies are folded to {} by
       readBody and stay indistinguishable from empty. */
    if (!ctx.user) return ctx.redirect(selfGateUrl(ctx));
    const form312 = ctx.form || {};
    if (Object.keys(form312).some((k312) => k312 !== '_csrf'))
      return ctx.redirect(`/account/orders/${m[1]}?msg=badordercancelpage312`);
    const r = ownedOrder24(ctx, m[1]);
    if (r.redirect) return ctx.redirect(r.redirect);
    const row = r.order;
    const back = `/account/orders/${row.order_no}`;
    if (row.status !== 'pending_payment' || row.pay_charge_id || getOpenAfterSale(ctx.db, row.id)) {
      return ctx.redirect(`${back}?msg=as-cancel-err`);
    }
    setOrderStatus(ctx.db, row.id, 'cancelled');
    audit(ctx.db, 'buyer', 'order_cancel_buyer', `${row.order_no} via=account`);
    return ctx.redirect(`${back}?msg=as-cancelled`);
  }],
];
