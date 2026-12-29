// NOWPayments crypto-payment integration (botpay dual-track, 2026-11-30):
// the checkout / IPN client for the 'crypto' channel of
// src/sub-orders.js. The sale is a ONE-TIME 30-day purchase (SKUs
// NP-PLUS-30D / NP-PRO-30D / NP-ULTRA-30D at the tiers' full prices) —
// crypto has no pull billing, so there is NO auto-renewal and the pay
// page says exactly that. The buyer pays on NOWPayments' hosted invoice
// page; entitlement lands ONLY through the signed IPN's `finished` status
// -> markSubOrderPaidHosted -> the single gate confirmSubOrder. The
// success_url return is display-only and grants nothing, exactly like the
// card channels.
//
// IPN authenticity (official docs): header x-nowpayments-sig is the hex
// HMAC-SHA512, keyed with the IPN secret, over the JSON body re-serialized
// with keys sorted recursively. The four documented sender IPs are a
// second, auxiliary check (never a substitute for the signature). IPNs
// repeat and arrive out of order; the (payment_id, payment_status) pair
// is the idempotency unit, and a granted order never un-grants from a
// later regressed status — anomalies go to audit for manual handling.
// No key material lives in this file — keys arrive via config (env >
// config.json, see src/config.js) and are never logged.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readBoundedJson } from './bounded-json.js'; /* today1 */
import { audit } from './db.js';
import { getSubOrder, attachNowPaymentsInvoice, markSubOrderPaidHosted, handleSubOrderRefund, latePaymentClosedOrder, HOSTED_RETIRED_KINDS } from './sub-orders.js'; /* loopcont24 */
import { getShopOrder, markShopOrderPaidNowPayments, applyChannelRefundToShopOrder, cartOrdersOf, markCartGroupPaid } from './shop.js';
import { walletNoteAnomaly } from './wallet.js';
import { pointsNoteAnomaly } from './points.js';

export const NOWPAYMENTS_API_BASE = 'https://api.nowpayments.io/v1';
// Documented IPN sender addresses (official help center, via the
// integration design draft). Auxiliary defense only.
export const NOWPAYMENTS_IPN_IPS = ['51.89.194.21', '51.75.77.69', '138.201.172.58', '65.21.158.36'];

export const NP_SKUS = { plus: 'NP-PLUS-30D', pro: 'NP-PRO-30D', ultra: 'NP-ULTRA-30D' };
export const NP_TIER_LABELS = { plus: 'Plus', pro: 'Pro', ultra: 'Ultra' };

// The hosted invoice page for an invoice id — the shape NOWPayments
// returns as invoice_url at creation time. Surfaces that re-render an
// open order later (the plugin pay page, the buy component) rebuild the
// link from the stored np_invoice_id with this.
export function nowPaymentsInvoiceUrl(invoiceId) {
  const id = String(invoiceId || '').trim();
  return id ? `https://nowpayments.io/payment/?iid=${encodeURIComponent(id)}` : '';
}

export function nowPaymentsSettings(cfg) {
  return {
    apiKey: String(cfg?.nowPaymentsApiKey || ''),
    ipnSecret: String(cfg?.nowPaymentsIpnSecret || ''),
  };
}

// The crypto channel exists only when both keys are configured; pages hide
// it, invoice creation refuses, and the IPN face 404s otherwise
// (fail-closed, same discipline as the card channels).
export function nowPaymentsEnabled(cfg) {
  if (typeof cfg?.nowPaymentsEnabled === 'boolean') return cfg.nowPaymentsEnabled;
  const s = nowPaymentsSettings(cfg);
  return Boolean(s.apiKey && s.ipnSecret);
}

// Pure request construction (unit-tested without any network): the exact
// shape POSTed to NOWPayments. order_id is our sub_orders order number —
// the reconciliation key the IPN echoes back. Optional parameters are
// OMITTED when unset, never sent as null (the gateway rejects explicit
// nulls). is_fixed_rate locks the quoted rate for the payment window;
// is_fee_paid_by_user=false keeps "the price is the full price" parity
// with the card channels (we absorb the gateway fee).
export function buildInvoiceRequest(cfg, { tier, orderNo, amountUsd, callbackUrl, successUrl = '', cancelUrl = '', description = '' } = {}) {
  const s = nowPaymentsSettings(cfg);
  if (!s.apiKey) return { ok: false, error: 'nowpayments_not_configured' };
  // Tier invoices name a subscription SKU; a wallet top-up (T-175 W2)
  // carries no tier and names itself through `description` instead.
  // Exactly one of the two shapes is accepted.
  if (!orderNo || !callbackUrl || (tier ? !NP_SKUS[tier] : !description)) return { ok: false, error: 'bad_request' };
  const amount = Number(amountUsd);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'bad_request' };
  const body = {
    price_amount: amount,
    price_currency: 'usd',
    order_id: String(orderNo),
    order_description: tier ? `Bot Work ${NP_TIER_LABELS[tier]} — 30 days (one-time, ${NP_SKUS[tier]})` : String(description),
    ipn_callback_url: String(callbackUrl),
    is_fixed_rate: true,
    is_fee_paid_by_user: false,
  };
  if (successUrl) body.success_url = String(successUrl);
  if (cancelUrl) body.cancel_url = String(cancelUrl);
  return {
    ok: true,
    url: `${NOWPAYMENTS_API_BASE}/invoice`,
    method: 'POST',
    headers: { 'x-api-key': s.apiKey, 'content-type': 'application/json' },
    body,
  };
}

// Create a hosted invoice. fetchImpl is injectable so the whole chain is
// testable offline; production uses the global fetch.
export async function createNowPaymentsInvoice(cfg, args, fetchImpl = globalThis.fetch) {
  const req = buildInvoiceRequest(cfg, args);
  if (!req.ok) return req;
  let resp;
  try {
    resp = await fetchImpl(req.url, { method: req.method, headers: req.headers, body: JSON.stringify(req.body), redirect: 'error', signal: AbortSignal.timeout(20000) }); /* loopnight17 timeout; loopnight36 x-api-key must not follow a redirect */
  } catch {
    return { ok: false, error: 'nowpayments_unreachable' };
  }
  let data = null;
  data = await readBoundedJson(resp, 2 * 1024 * 1024); /* today1: payment response cap; null = rejected below */
  if (!resp.ok || !/^https:\/\/[^\s]+$/i.test(String(data?.invoice_url || ''))) return { ok: false, error: 'nowpayments_rejected', status: resp.status }; /* loopnight18: https invoice only */
  return { ok: true, invoiceId: String(data.id || ''), invoiceUrl: String(data.invoice_url) };
}

// Recursively sort object keys (arrays keep their order; their elements
// are sorted if they are objects) — the canonical form the IPN signature
// is computed over.
export function sortKeysDeep(value) {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = sortKeysDeep(value[k]);
    return out;
  }
  return value;
}

export function nowPaymentsSignature(ipnSecret, payload) {
  return createHmac('sha512', String(ipnSecret)).update(JSON.stringify(sortKeysDeep(payload))).digest('hex');
}

// IPN authenticity: hex HMAC-SHA512 over the key-sorted re-serialization
// of the parsed body, constant-time compared (case-insensitively — the
// digest is compared in its canonical lowercase form).
export function verifyNowPaymentsSignature(ipnSecret, payload, signature) {
  if (!ipnSecret || !signature || !payload || typeof payload !== 'object') return false;
  const expected = nowPaymentsSignature(ipnSecret, payload);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature).trim().toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

const str = (...vals) => {
  for (const v of vals) {
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
  }
  return '';
};

export function seenNpEvent(db, eventKey) {
  return Boolean(db.prepare('SELECT id FROM nowpayments_ipn_events WHERE event_key = ?').get(String(eventKey)));
}

// loopfix7 out-of-order guard (the Waffo T-221 discipline): IPNs arrive out
// of order, so a payment's `refunded` can be recorded BEFORE its `finished`.
// The refund handlers only roll back a confirmed order / complete an
// approved case, so a refund-first sequence left no order-side trace and
// the late `finished` granted/fulfilled money already on its way back.
// The (payment_id, status) ledger is the trace: a finished whose own
// payment already refunded grants nothing and is audit-flagged.
function npPriorRefund(db, paymentId) {
  return seenNpEvent(db, `${paymentId}:refunded`);
}

function recordNpEvent(db, key, payload, { orderNo = '', action, detail = '' } = {}, now) {
  db.prepare(`INSERT OR IGNORE INTO nowpayments_ipn_events (event_key, payment_id, payment_status, order_no, action, detail, received_at)
    VALUES (?,?,?,?,?,?,?)`)
    .run(key, str(payload?.payment_id), str(payload?.payment_status), orderNo || '', action, String(detail || '').slice(0, 500), now);
}

// IPN dispatch (design-draft state machine). Idempotency: the
// (payment_id, payment_status) ledger pair, plus the order-side guards in
// sub-orders.js. Handlers run BEFORE the event is recorded, so a
// processing failure answers 500, NOWPayments retries, and the retry
// really does reprocess.
export function handleNpEvent(db, cfg, payload, now = Date.now()) {
  const paymentId = str(payload?.payment_id);
  const status = str(payload?.payment_status);
  if (!paymentId || !status) return { ok: false, action: 'bad_event', orderNo: null };
  const key = `${paymentId}:${status}`;
  if (seenNpEvent(db, key)) return { ok: true, duplicate: true, action: 'duplicate', orderNo: null };
  const orderNo = str(payload?.order_id);
  const order = orderNo ? getSubOrder(db, orderNo) : null;
  let action = 'recorded';
  let detail = '';
  if (!order) {
    action = 'unmatched';
  } else if (order.channel !== 'crypto') {
    action = 'wrong_channel';
    detail = `channel=${order.channel}`;
  } else if (status === 'finished' && npPriorRefund(db, paymentId)) {
    action = 'recorded';
    detail = 'paid_after_refund';
    audit(db, 'nowpayments:ipn', 'nowpayments_paid_after_refund',
      `${order.order_no} payment=${paymentId} finished arrived after its recorded refund — audited, nothing granted`);
  } else if (status === 'finished') {
    attachNowPaymentsInvoice(db, order.order_no, { invoiceId: str(payload.invoice_id), paymentId, paymentAuthoritative: true }, now);
    if ((order.status === 'expired' && !order.charge_id) || (order.status === 'cancelled' && !HOSTED_RETIRED_KINDS.has(order.kind))) { /* loopcont24: retired kinds / second payments keep their renewal-row booking below */
      // Late payment on a closed order: money arrived after the order
      // closed. Never auto-grant — a human decides grant-or-refund.
      // loopcont24: book it on the order (charge + refund flag, HQ
      // badge counts it), not audit-only; cancelled used to fall
      // through to grant_failed and the IPN retried forever.
      const late24 = latePaymentClosedOrder(db, order, { channel: 'crypto', actor: 'nowpayments:ipn', transactionId: paymentId }, now);
      action = late24?.doublePayment ? 'double_payment' : 'late_payment';
      detail = `actually_paid=${str(payload.actually_paid)} ${str(payload.pay_currency)} after ${order.status}`;
      audit(db, 'nowpayments:ipn', 'nowpayments_late_payment',
        `${order.order_no} payment=${paymentId} ${detail} — manual grant-or-refund decision required`);
    } else if (Number(payload.price_amount) !== Number(order.amount_usd)
      || String(payload.price_currency || '').toLowerCase() !== 'usd') {
      // The IPN's quoted price must match the order to the cent; anything
      // else is not the payment this order was priced for.
      action = 'amount_mismatch';
      detail = `ipn=${payload.price_amount} ${payload.price_currency} order=${order.amount_usd} USD`;
      audit(db, 'nowpayments:ipn', 'nowpayments_amount_mismatch', `${order.order_no} ${detail} — nothing granted`);
      // A wallet top-up that settles off its face value never auto-lands
      // (design 2.2): the account is flagged onto the HQ wallet anomaly
      // list for a human decision.
      if (order.kind === 'wallet_topup') {
        walletNoteAnomaly(db, order.subject, 'topup_amount_mismatch', `${order.order_no} ${detail}`, { actor: 'nowpayments:ipn' });
      }
      // A points pack settles at face value or not at all (T-202): the
      // grant is a fixed denomination, so an off-face payment flags the
      // points account for HQ exactly like a top-up flags the wallet.
      if (order.kind === 'points_pack') {
        pointsNoteAnomaly(db, order.subject, 'pack_amount_mismatch', `${order.order_no} ${detail}`, { actor: 'nowpayments:ipn' });
      }
    } else {
      const r = markSubOrderPaidHosted(db, cfg, {
        orderNo: order.order_no, channel: 'crypto', actor: 'nowpayments:ipn',
        transactionId: paymentId, renewals: false,
      }, now);
      action = r.ok ? (r.doublePayment ? 'double_payment' : r.latePayment ? 'late_payment' : r.alreadyPaid ? 'already_paid' : r.retired ? 'retired_recorded' : 'granted') : 'grant_failed'; // loopcont7 + loopcont24
      detail = r.error || '';
    }
  } else if (status === 'partially_paid') {
    // Underpaid: NEVER grants, no automatic top-up path. The order stays
    // pending until its TTL; HQ settles by hand against actually_paid.
    attachNowPaymentsInvoice(db, order.order_no, { invoiceId: str(payload.invoice_id), paymentId }, now);
    action = 'partially_paid';
    detail = `actually_paid=${str(payload.actually_paid)} ${str(payload.pay_currency)} of ${order.amount_usd} USD`;
    audit(db, 'nowpayments:ipn', 'nowpayments_partially_paid', `${order.order_no} ${detail} — nothing granted, manual settlement`);
    if (order.kind === 'wallet_topup') {
      walletNoteAnomaly(db, order.subject, 'topup_amount_mismatch', `${order.order_no} partially_paid ${detail}`, { actor: 'nowpayments:ipn' });
    }
    if (order.kind === 'points_pack') {
      pointsNoteAnomaly(db, order.subject, 'pack_amount_mismatch', `${order.order_no} partially_paid ${detail}`, { actor: 'nowpayments:ipn' });
    }
  } else if (status === 'expired') {
    if (order.status === 'pending') {
      db.prepare("UPDATE sub_orders SET status = 'expired', updated_at = ? WHERE id = ? AND status = 'pending'").run(now, order.id);
      action = 'expired';
    } else {
      action = 'recorded';
      detail = `order status=${order.status}`;
    }
  } else if (status === 'refunded') {
    if (order.status === 'confirmed' || order.status === 'claimed') {
      const r = handleSubOrderRefund(db, cfg, order.order_no, {
        source: 'refund', actor: 'nowpayments:ipn',
        eventId: key, refundId: paymentId,
        amountUsd: Number(order.amount_usd) || null,
      }, now);
      action = !r.ok ? (r.stage === 'rollback' ? 'rollback_failed' : 'flag_failed')
        : r.notApplicable ? 'recorded'
        : r.alreadyRolledBack ? 'rollback_already_done'
        : r.inProgress ? 'rollback_in_progress'
        : r.deferred ? 'rollback_flagged'
        : r.executed ? 'rollback_executed'
        : r.alreadyFlagged ? 'rollback_already_pending'
        : 'rollback_flagged';
      detail = r.error || (r.deferred ? `deferred:${r.deferred}` : '');
    } else {
      action = 'recorded';
      detail = `order status=${order.status}`;
    }
  } else if (status === 'failed') {
    // The payment attempt failed; the ORDER stays pending (its TTL
    // governs) so the buyer can start a fresh invoice from the pay page.
    action = 'payment_failed';
  } else {
    // waiting / confirming / confirmed / sending: progress states — the
    // order stays pending and the page shows "confirming".
    attachNowPaymentsInvoice(db, order.order_no, { invoiceId: str(payload.invoice_id), paymentId }, now);
    action = 'progress';
    detail = status;
  }
  // A failed grant/flag is NOT recorded and answers non-200 (Fable review
  // 2026-11-30, finding 1): recording it would dedup the retry into a
  // no-op and lose a real payment with the order stranded.
  if (action === 'grant_failed' || action === 'flag_failed' || action === 'rollback_failed') {
    return { ok: false, error: action, action, orderNo: order?.order_no || null };
  }
  recordNpEvent(db, key, payload, { orderNo: order?.order_no || '', action, detail }, now);
  if (action === 'unmatched') audit(db, 'nowpayments:ipn', 'nowpayments_event_unmatched', `${status} payment=${paymentId} order=${orderNo}`);
  return { ok: true, action, orderNo: order?.order_no || null };
}

// —— Shop-order IPN landing (T-205: the store crypto leg) ——
// Store orders live in the shop `orders` table, NOT sub_orders — before
// this batch their invoices could be created (store-chat) but a finished
// IPN fell into the 'unmatched' bucket above and nothing ever landed.
// The number namespaces are disjoint (BWSUB-… vs BW<base36><hex>), so
// routing is exact: a sub-order number always takes the sync path, a
// shop-order number takes this async one (confirmOrderPaid talks to
// upstreams), anything else stays 'unmatched'. Event discipline mirrors
// the sub-order machine: the (payment_id, payment_status) ledger pair
// dedups, the quoted price must match the order to the cent, underpayment
// never lands, and a granted order never un-grants from a later event.
async function handleNpShopEvent(db, cfg, payload, { paymentId, status, order }, now, fetchImpl) {
  let action = 'recorded';
  let detail = '';
  if (status === 'finished' && npPriorRefund(db, paymentId)) {
    // loopfix7: refund recorded first — never claim/fulfill (see npPriorRefund).
    action = 'recorded';
    detail = 'paid_after_refund';
    audit(db, 'nowpayments:ipn', 'nowpayments_paid_after_refund',
      `${order.order_no} payment=${paymentId} finished arrived after its recorded refund — audited, nothing fulfilled`);
  } else if (status === 'finished') {
    if (Number(payload.price_amount) !== Number(order.amount)
      || String(payload.price_currency || '').toLowerCase() !== 'usd') {
      action = 'amount_mismatch';
      detail = `ipn=${payload.price_amount} ${payload.price_currency} order=${order.amount} USD`;
      audit(db, 'nowpayments:ipn', 'nowpayments_amount_mismatch', `${order.order_no} ${detail} — nothing granted`);
    } else {
      const r = await markShopOrderPaidNowPayments(db, cfg, order, { paymentId, fetchImpl, actor: 'nowpayments:ipn' });
      if (r.ok) {
        action = r.alreadyPaid ? 'already_paid' : 'granted';
      } else if (r.error === 'already_paid') {
        // A second, different payment for an order already fulfilled
        // once: audit only — confirmOrderPaid never runs twice.
        action = 'double_payment';
        detail = `marked payment=${order.pay_charge_id} ipn payment=${paymentId}`;
        audit(db, 'nowpayments:ipn', 'nowpayments_double_payment', `${order.order_no} ${detail} — fulfilled once, second payment NOT advanced`);
      } else {
        // Paid against an order that can no longer take payment (e.g.
        // cancelled): money arrived, nothing auto-grants — a human
        // decides grant-or-refund, the late-payment discipline.
        action = 'not_payable';
        detail = `order status=${order.status}`;
        audit(db, 'nowpayments:ipn', 'nowpayments_shop_not_payable', `${order.order_no} finished payment=${paymentId} on ${order.status} order — manual grant-or-refund decision required`);
      }
    }
  } else if (status === 'partially_paid') {
    action = 'partially_paid';
    detail = `actually_paid=${str(payload.actually_paid)} ${str(payload.pay_currency)} of ${order.amount} USD`;
    audit(db, 'nowpayments:ipn', 'nowpayments_partially_paid', `${order.order_no} ${detail} — nothing granted, manual settlement`);
  } else if (status === 'expired') {
    // The invoice window closed. A shop order has no TTL of its own —
    // it stays pending_payment and the buyer can start a fresh invoice
    // (or another leg) from the order card, so nothing changes here.
    action = 'invoice_expired';
    detail = `order status=${order.status}`;
  } else if (status === 'refunded') {
    if (!order.pay_charge_id && order.status === 'pending_payment') {
      action = 'recorded';
      detail = 'refund for an unpaid order';
    } else {
      // Same after-sales gate as the card channel (T-195): a channel
      // refund only completes a case HQ already approved; delivered
      // digital goods are never auto-revoked.
      const r = applyChannelRefundToShopOrder(db, order, { refundId: paymentId, actor: 'nowpayments:ipn' });
      action = r.applied ? 'refund_applied' : (r.already ? 'recorded' : 'refund_flagged');
      detail = r.applied ? `case=${r.caseId}` : 'no approved after-sales case';
    }
  } else if (status === 'failed') {
    action = 'payment_failed';
  } else {
    // waiting / confirming / confirmed / sending: progress states.
    action = 'progress';
    detail = status;
  }
  return { ok: true, action, detail };
}

// Cart-group IPN landing (loopcont3): a miniapp cart crypto invoice
// carries order_id = the cart group (BWCRT…), one invoice for the
// group total. Same discipline as the single shop order: quoted price
// must match the group total, underpayment never lands, a refund only
// completes HQ-approved after-sales cases (per order), and the group
// advance runs through markCartGroupPaid exactly like Waffo/Stars.
async function handleNpCartEvent(db, cfg, payload, { paymentId, status, group, rows }, now, fetchImpl) {
  let action = 'recorded';
  let detail = '';
  const total = Math.round(rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 10000) / 10000;
  if (status === 'finished' && npPriorRefund(db, paymentId)) {
    action = 'recorded';
    detail = 'paid_after_refund';
    audit(db, 'nowpayments:ipn', 'nowpayments_paid_after_refund',
      `${group} payment=${paymentId} finished arrived after its recorded refund — audited, nothing fulfilled`);
  } else if (status === 'finished') {
    if (Math.abs(Number(payload.price_amount) - total) > 0.001
      || String(payload.price_currency || '').toLowerCase() !== 'usd') {
      action = 'amount_mismatch';
      detail = `ipn=${payload.price_amount} ${payload.price_currency} cart=${total} USD`;
      audit(db, 'nowpayments:ipn', 'nowpayments_amount_mismatch', `${group} ${detail} — nothing granted`);
    } else {
      const r = await markCartGroupPaid(db, cfg, group, { channel: 'nowpayments', paymentId, fetchImpl, actor: 'nowpayments:ipn' });
      if (r.ok && r.granted) action = 'granted';
      else if (r.ok && r.alreadyPaid && !r.conflicts.length && !r.notPayable.length) action = 'already_paid';
      else if (r.ok) {
        action = 'recorded';
        detail = `cart_conflicts=${r.conflicts.join(',')} not_payable=${r.notPayable.join(',')}`;
        audit(db, 'nowpayments:ipn', 'nowpayments_cart_paid_partial', `${group} payment=${paymentId} ${detail} — manual review`);
      } else {
        action = 'not_payable';
        detail = r.error || '';
        audit(db, 'nowpayments:ipn', 'nowpayments_cart_not_payable', `${group} finished payment=${paymentId} — manual grant-or-refund decision required`);
      }
    }
  } else if (status === 'partially_paid') {
    action = 'partially_paid';
    detail = `actually_paid=${str(payload.actually_paid)} ${str(payload.pay_currency)} of ${total} USD`;
    audit(db, 'nowpayments:ipn', 'nowpayments_partially_paid', `${group} ${detail} — nothing granted, manual settlement`);
  } else if (status === 'expired') {
    action = 'invoice_expired';
    detail = `cart items=${rows.length}`;
  } else if (status === 'refunded') {
    let applied = 0;
    for (const row of rows) {
      if (!row.pay_charge_id && row.status === 'pending_payment') continue;
      const r = applyChannelRefundToShopOrder(db, row, { refundId: paymentId, actor: 'nowpayments:ipn' });
      if (r.applied) applied += 1;
    }
    action = applied ? 'refund_applied' : 'refund_flagged';
    detail = `applied=${applied}/${rows.length}`;
  } else if (status === 'failed') {
    action = 'payment_failed';
  } else {
    action = 'progress';
    detail = status;
  }
  return { ok: true, action, detail };
}

// The IPN face's single entry: routes between the sub-order machine
// (sync handleNpEvent, unchanged) and the shop-order landing above.
// Synchronous callers of handleNpEvent keep their exact behaviour; only
// the webhook face uses this routed form.
export async function handleNpEventRouted(db, cfg, payload, now = Date.now(), fetchImpl) {
  const paymentId = str(payload?.payment_id);
  const status = str(payload?.payment_status);
  const orderNo = str(payload?.order_id);
  if (!paymentId || !status || !orderNo) return handleNpEvent(db, cfg, payload, now);
  if (getSubOrder(db, orderNo)) return handleNpEvent(db, cfg, payload, now);
  /* loopcont3: cart-group invoices (order_id = BWCRT… group). */
  if (orderNo.startsWith('BWCRT')) {
    const rows = cartOrdersOf(db, orderNo);
    if (!rows.length) return handleNpEvent(db, cfg, payload, now);
    const key = `${paymentId}:${status}`;
    if (seenNpEvent(db, key)) return { ok: true, duplicate: true, action: 'duplicate', orderNo: null };
    const r = await handleNpCartEvent(db, cfg, payload, { paymentId, status, group: orderNo, rows }, now, fetchImpl);
    if (!r.ok) return { ok: false, error: r.error, action: r.action, orderNo };
    recordNpEvent(db, key, payload, { orderNo, action: r.action, detail: r.detail || '' }, now);
    return { ok: true, action: r.action, orderNo };
  }
  const shopOrder = getShopOrder(db, orderNo);
  if (!shopOrder) return handleNpEvent(db, cfg, payload, now);
  const key = `${paymentId}:${status}`;
  if (seenNpEvent(db, key)) return { ok: true, duplicate: true, action: 'duplicate', orderNo: null };
  const r = await handleNpShopEvent(db, cfg, payload, { paymentId, status, order: shopOrder }, now, fetchImpl);
  if (!r.ok) return { ok: false, error: r.error, action: r.action, orderNo };
  recordNpEvent(db, key, payload, { orderNo, action: r.action, detail: r.detail || '' }, now);
  return { ok: true, action: r.action, orderNo };
}
