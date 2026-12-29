// Creem card-payment integration (botpay P1, 2026-11-30): the checkout /
// webhook client for the 'card' channel of src/sub-orders.js. Creem is the
// Merchant of Record — this site never sees a card number; it creates a
// hosted checkout (POST /v1/checkouts, our sub_orders order number riding
// as request_id AND as metadata.order_no, which is the reconciliation key),
// sends the buyer there, and lands the money ONLY through the signed
// webhook: subscription.paid -> the single entitlement gate
// confirmSubOrder (via markSubOrderPaidCreem). The success_url return is
// display-only and grants nothing, exactly like the research mandates.
//
// Modes are fully isolated (research §3.1): test is the default and the
// only mode this batch exercises; live requires an explicit config switch
// plus live keys. No key material lives in this file — keys arrive via
// config (env > config.json, see src/config.js) and are never logged.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { readBoundedJson } from './bounded-json.js'; /* today1 */
import { audit } from './db.js';
import { getSubOrder, attachCreemCheckout, markSubOrderPaidCreem, handleSubOrderRefund } from './sub-orders.js';

export function creemSettings(cfg) {
  const mode = cfg?.creemMode === 'live' ? 'live' : 'test';
  return {
    mode,
    apiBase: cfg?.creemApiBase || (mode === 'live' ? 'https://api.creem.io/v1' : 'https://test-api.creem.io/v1'),
    apiKey: String(cfg?.creemApiKey || ''),
    webhookSecret: String(cfg?.creemWebhookSecret || ''),
    products: cfg?.creemProducts || {},
  };
}

// The card channel exists only when every piece is configured; pages hide
// it and checkout creation refuses otherwise (fail-closed, same discipline
// as the quick-login channels).
export function creemCheckoutEnabled(cfg) {
  if (typeof cfg?.creemCheckoutEnabled === 'boolean') return cfg.creemCheckoutEnabled;
  const s = creemSettings(cfg);
  return Boolean(s.apiKey && s.products.plus && s.products.pro && s.products.ultra);
}

// Pure request construction (unit-tested without any network): the exact
// shape POSTed to Creem. request_id is our order number — Creem echoes it
// on the checkout and in webhook metadata, which is how a payment finds
// its order again.
export function buildCheckoutRequest(cfg, { tier, orderNo, subject = '', successUrl, customerEmail = '' } = {}) {
  const s = creemSettings(cfg);
  if (!s.apiKey) return { ok: false, error: 'creem_not_configured' };
  const productId = s.products[tier];
  if (!productId) return { ok: false, error: 'product_not_configured' };
  if (!orderNo || !successUrl) return { ok: false, error: 'bad_request' };
  const body = {
    product_id: productId,
    request_id: String(orderNo),
    success_url: String(successUrl),
    metadata: { order_no: String(orderNo), subject: String(subject || '') },
  };
  if (customerEmail) body.customer = { email: String(customerEmail) };
  return {
    ok: true,
    url: `${s.apiBase}/checkouts`,
    method: 'POST',
    headers: { 'x-api-key': s.apiKey, 'content-type': 'application/json' },
    body,
  };
}

// Create a hosted checkout. fetchImpl is injectable so the whole chain is
// testable offline; production uses the global fetch. The API key travels
// in the header only — it is never written to the DB, the audit log or a
// response body.
export async function createCreemCheckout(cfg, args, fetchImpl = globalThis.fetch) {
  const req = buildCheckoutRequest(cfg, args);
  if (!req.ok) return req;
  let resp;
  try {
    resp = await fetchImpl(req.url, { method: req.method, headers: req.headers, body: JSON.stringify(req.body), redirect: 'error', signal: AbortSignal.timeout(20000) }); /* loopnight17 timeout; loopnight36 x-api-key must not follow a redirect */
  } catch {
    return { ok: false, error: 'creem_unreachable' };
  }
  let data = null;
  data = await readBoundedJson(resp, 2 * 1024 * 1024); /* today1: payment response cap; null = rejected below */
  if (!resp.ok || !/^https:\/\/[^\s]+$/i.test(String(data?.checkout_url || ''))) return { ok: false, error: 'creem_rejected', status: resp.status }; /* loopnight18: https checkout only */
  return { ok: true, checkoutId: String(data.id || ''), checkoutUrl: String(data.checkout_url) };
}

// Webhook authenticity: header creem-signature is the hex HMAC-SHA256 of
// the RAW body under the endpoint's secret (research §3.2). Constant-time
// comparison; anything missing or malformed is simply false.
export function verifyCreemSignature(secret, rawBody, signature) {
  if (!secret || !signature) return false;
  const expected = createHmac('sha256', String(secret)).update(rawBody).digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature).trim(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

// Normalize a webhook payload into { id, type, object }. Field spellings
// are read defensively (eventType is the documented one; the others cost
// nothing and keep a renamed field from silently dropping payments).
export function normalizeCreemEvent(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const id = String(payload.id || '');
  const type = String(payload.eventType || payload.event_type || payload.type || '');
  if (!id || !type) return null;
  const object = payload.object && typeof payload.object === 'object' ? payload.object : {};
  return { id, type, object };
}

const str = (...vals) => {
  for (const v of vals) {
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
  }
  return '';
};

// Find our order for an event: metadata / request_id first (the values we
// put there at checkout creation), then any provider id we have stored on
// an order (checkout / subscription / Creem order id).
export function resolveCreemOrderNo(db, evt) {
  const o = evt.object || {};
  const meta = o.metadata && typeof o.metadata === 'object' ? o.metadata : {};
  const direct = str(meta.order_no, meta.orderNo, meta.request_id, o.request_id);
  if (direct && getSubOrder(db, direct)) return direct;
  const ids = [...new Set([
    str(o.id), str(o.subscription?.id), str(o.subscription_id), str(o.checkout_id),
    str(o.order?.id), str(o.order_id),
  ].filter(Boolean))];
  if (ids.length) {
    const ph = ids.map(() => '?').join(',');
    const row = db.prepare(
      `SELECT order_no FROM sub_orders WHERE creem_checkout_id IN (${ph}) OR creem_subscription_id IN (${ph}) OR creem_order_id IN (${ph}) LIMIT 1`,
    ).get(...ids, ...ids, ...ids);
    if (row) return row.order_no;
  }
  return null;
}

export function seenCreemEvent(db, eventId) {
  return Boolean(db.prepare('SELECT id FROM creem_webhook_events WHERE event_id = ?').get(String(eventId)));
}

// loopfix7 out-of-order guard (Waffo T-221 discipline): a refund/dispute
// recorded for this order before its subscription.paid means the money is
// already on its way back — the late paid event grants/renews nothing.
function creemPriorRefund(db, orderNo) {
  if (!orderNo) return null;
  return db.prepare(`SELECT event_id FROM creem_webhook_events
    WHERE order_no = ? AND event_type IN ('refund.created', 'dispute.created')
    ORDER BY id ASC LIMIT 1`).get(orderNo) || null;
}

function recordCreemEvent(db, evt, { orderNo = '', action, detail = '' } = {}, now) {
  db.prepare(`INSERT OR IGNORE INTO creem_webhook_events (event_id, event_type, object_id, order_no, action, detail, received_at)
    VALUES (?,?,?,?,?,?,?)`)
    .run(evt.id, evt.type, str(evt.object?.id), orderNo || '', action, String(detail || '').slice(0, 500), now);
}

// Event dispatch (research §3.3 mapping). Idempotency is two-layered: the
// event ledger (same event id delivered twice = no-op) and the order-side
// guards inside sub-orders.js (confirmSubOrder applies an order's effect
// exactly once; renewals key on the transaction id). Handlers run BEFORE
// the event is recorded, so a processing failure answers 500, Creem
// retries, and the retry really does reprocess — every handler here is
// safe to run twice.
export function handleCreemEvent(db, cfg, evt, now = Date.now()) {
  if (seenCreemEvent(db, evt.id)) return { ok: true, duplicate: true, action: 'duplicate', orderNo: null };
  const o = evt.object || {};
  const orderNo = resolveCreemOrderNo(db, evt);
  let action = 'recorded';
  let detail = '';
  if (evt.type === 'checkout.completed') {
    if (orderNo) {
      attachCreemCheckout(db, orderNo, {
        checkoutId: str(o.id),
        subscriptionId: str(o.subscription?.id, o.subscription_id),
        customerId: str(o.customer?.id, o.customer_id),
        orderId: str(o.order?.id, o.order_id),
      }, now);
      action = 'attached';
    } else action = 'unmatched';
  } else if (evt.type === 'subscription.paid') {
    if (!orderNo) {
      action = 'unmatched';
    } else if (creemPriorRefund(db, orderNo)) {
      action = 'recorded';
      detail = 'paid_after_refund';
      audit(db, 'creem:webhook', 'creem_paid_after_refund', `${orderNo} subscription.paid arrived after a recorded refund/dispute — audited, nothing granted`);
    } else {
      const r = markSubOrderPaidCreem(db, cfg, {
        orderNo,
        subscriptionId: str(o.id, o.subscription_id),
        customerId: str(o.customer?.id, o.customer_id),
        transactionId: str(o.last_transaction_id, o.last_transaction?.id, o.transaction_id),
      }, now);
      action = r.ok ? ((r.alreadyPaid || r.alreadyRenewed) ? 'already_paid' : r.retired ? 'retired_recorded' : r.renewed ? 'renewed' : 'granted') : 'grant_failed'; // loopcont7
      detail = r.error || '';
    }
  } else if (evt.type === 'refund.created' || evt.type === 'dispute.created') {
    const source = evt.type === 'dispute.created' ? 'dispute' : 'refund';
    if (!orderNo) {
      action = 'unmatched';
    } else {
      const amt = Number(o.amount);
      const r = handleSubOrderRefund(db, cfg, orderNo, {
        source,
        eventId: evt.id,
        refundId: str(o.id),
        // Creem API amounts are in the smallest currency unit (cents).
        amountUsd: Number.isFinite(amt) && amt > 0 ? amt / 100 : null,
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
    }
  } else if (evt.type.startsWith('subscription.')) {
    // active / past_due / unpaid / expired / canceled / scheduled_cancel /
    // paused / trialing / update: state sync only, never a grant. The
    // entitlement consequences of unpaid/expired ride the billing engine's
    // own period expiry; P1 records and attaches ids, nothing more.
    if (orderNo) {
      attachCreemCheckout(db, orderNo, {
        subscriptionId: str(o.id, o.subscription_id),
        customerId: str(o.customer?.id, o.customer_id),
      }, now);
    }
    action = orderNo ? 'recorded' : 'unmatched';
  } else if (!orderNo) {
    action = 'unmatched';
  }
  // A failed grant/flag is NOT recorded and answers non-200 (Fable review
  // 2026-11-30, finding 1): recording it would make the provider's retry a
  // dedup no-op and the paid money would be lost with the order stranded.
  // The landing rolls its claim back, so the retry really can land.
  if (action === 'grant_failed' || action === 'flag_failed' || action === 'rollback_failed') {
    return { ok: false, error: action, action, orderNo: orderNo || null };
  }
  recordCreemEvent(db, evt, { orderNo: orderNo || '', action, detail }, now);
  if (action === 'unmatched') audit(db, 'creem:webhook', 'creem_event_unmatched', `${evt.type} ${evt.id}`);
  return { ok: true, action, orderNo: orderNo || null };
}
