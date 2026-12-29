// Waffo Pancake card-payment integration (botpay dual-track, 2026-11-30):
// the checkout / webhook client for the 'waffo' channel of
// src/sub-orders.js — the second card rail beside Creem, built to the same
// shape: hosted checkout, entitlement ONLY through the signed webhook's
// paid event -> markSubOrderPaidHosted -> the single gate confirmSubOrder.
// The success_url return is display-only and grants nothing.
//
// Waffo's mechanics differ from Creem's in three ways, all verified
// against the official docs (docs.waffo.ai, llms-full.txt, 2026-11-30):
//  - API calls are signed, not keyed: every request carries
//    X-Merchant-Id / X-Timestamp / X-Signature, where the signature is
//    RSA-SHA256 (PKCS#1 v1.5) over the canonical string
//    "METHOD\nPATH\nTIMESTAMP\nBASE64(SHA256(body))" under the merchant
//    RSA private key the dashboard issues. The key is bound to one
//    environment (test/prod) at creation; mode here only labels which
//    environment we BELIEVE the configured key belongs to.
//  - Webhooks have NO signing secret: header X-Waffo-Signature is
//    "t=<ms>,v1=<base64 RSA-SHA256>" over `${t}.${rawBody}`, verified with
//    the platform's per-environment Webhook Public Key (Dashboard ->
//    API & Development -> Webhook Public Key, PEM). Retries replay the
//    ORIGINAL header, so the documented freshness tolerance is 45
//    minutes, not 5. After verification the signed envelope's storeId and
//    mode must match the endpoint's own — a mismatch is a 403.
//  - The paid event is subscription.payment_succeeded (a pure payment
//    event carrying paymentId + periodNumber); a first payment ALSO emits
//    subscription.activated and a renewal ALSO subscription.renewed —
//    neither of those two moves money here. Since the 2026-12-02 switch
//    to one-time monthly purchases (user ruling: no auto-renewal), the
//    tiers are sold as ONE-TIME products and the paid event is
//    order.completed instead (eventId = the Payment ID; data carries
//    orderStatus "completed", paymentStatus, amount/chargedAmount and
//    NO periodNumber). It lands through the same gate with renewals
//    DISABLED — each purchase is its own order here, so a second,
//    different payment on a confirmed order is a double payment, never
//    a renewal (the NOWPayments discipline). The subscription branch
//    stays for any legacy event. Refunds settle as refund.succeeded /
//    refund.failed; disputes arrive as chargeback.filed / .updated.
// No key material lives in this file — keys arrive via config (env >
// config.json, see src/config.js) and are never logged.
import { createHash, createSign, createVerify, createPrivateKey, createPublicKey } from 'node:crypto';
import { readBoundedJson } from './bounded-json.js'; /* today1 */
import { audit } from './db.js';
import { getSubOrder, attachWaffoCheckout, markSubOrderPaidHosted, handleSubOrderRefund } from './sub-orders.js';
import { markShopOrderPaidWaffo, applyChannelRefundToShopOrder, cartOrdersOf, markCartGroupPaid } from './shop.js';

// Map the shared flag+rollback result onto this channel's action names:
// a rollback execution failure joins grant/flag failures in answering
// non-200 (the event is not recorded, so the retry re-runs the pair).
function refundAction(r) {
  if (!r.ok) return r.stage === 'rollback' ? 'rollback_failed' : 'flag_failed';
  if (r.notApplicable) return 'recorded';
  if (r.alreadyRolledBack) return 'rollback_already_done';
  if (r.inProgress) return 'rollback_in_progress';
  if (r.deferred) return 'rollback_flagged';
  if (r.executed) return 'rollback_executed';
  if (r.alreadyFlagged) return 'rollback_already_pending';
  return 'rollback_flagged';
}

export const WAFFO_API_BASE = 'https://api.waffo.ai';
const CREATE_SESSION_PATH = '/v1/actions/checkout/create-session';
// Documented retry behaviour: the final retry lands 31+ minutes after the
// first delivery with the ORIGINAL signature header — 45 minutes is the
// tolerance the official manual-verification example uses.
export const WAFFO_SIG_TOLERANCE_MS = 45 * 60 * 1000;

export function waffoSettings(cfg) {
  const mode = cfg?.waffoMode === 'prod' ? 'prod' : 'test';
  const webhookPublicKey = normalizePem(cfg?.waffoWebhookPublicKey || '');
  return {
    mode,
    merchantId: String(cfg?.waffoMerchantId || ''),
    privateKey: normalizePem(cfg?.waffoPrivateKey || ''),
    storeId: String(cfg?.waffoStoreId || ''),
    webhookPublicKey,
    // T-224: ordered verify candidates (configured, then the builtin
    // key for this environment) — see waffoWebhookKeyCandidates.
    webhookPublicKeys: waffoWebhookKeyCandidates(webhookPublicKey, mode),
    products: cfg?.waffoProducts || {},
  };
}

// The official SDK auto-normalizes key material (PEM, base64-of-PEM,
// literal "\n" escapes); mirror that so whichever form ops pastes into the
// env works the same.
export function normalizePem(v) {
  let s = String(v || '').trim();
  if (!s) return '';
  if (!s.includes('-----BEGIN') && /^[A-Za-z0-9+/=\s]+$/.test(s)) {
    const b64 = s.replace(/\s+/g, '');
    const decoded = Buffer.from(b64, 'base64');
    const asText = decoded.toString('utf8').trim();
    if (asText.includes('-----BEGIN')) {
      s = asText; // base64-of-PEM
    } else if (b64.length > 100) {
      // Waffo's "copy key" shape (seen live 2026-12-02): the bare base64
      // of the DER bytes — the UTF-8 reading is binary garbage, not a
      // PEM. Re-armor through the key parser so a key pasted in this
      // shape works in place instead of failing every signature.
      try {
        return createPrivateKey({ key: decoded, format: 'der', type: 'pkcs8' }).export({ format: 'pem', type: 'pkcs8' }).trim();
      } catch { /* not a private key — try the public shape below */ }
      try {
        return createPublicKey({ key: decoded, format: 'der', type: 'spki' }).export({ format: 'pem', type: 'spki' }).trim();
      } catch { /* not a key at all — keep the raw value, callers fail as before */ }
    }
  }
  if (s.includes('\\n')) s = s.replace(/\\n/g, '\n');
  if (s.includes('-----BEGIN')) {
    // T-221: a PEM pasted through a form can lose its line breaks
    // ENTIRELY — the 2026-12-03 HQ save stored the Waffo webhook
    // public key as one 442-char line with zero newlines, and Node's
    // decoder rejects that shape, so verifyWaffoSignature failed for
    // every real event (the first production payment's order.completed
    // and its refund both 401'd). The base64 body was intact (DER
    // fingerprint matched the originally pasted key), so re-wrap the
    // body at 64 columns whenever the armor is present: formatting can
    // never silently kill verification again, whichever way a key gets
    // pasted. Well-formed PEMs re-wrap to themselves.
    const m = s.match(/-----BEGIN ([A-Z ]+)-----([\s\S]*?)-----END \1-----/);
    if (m) {
      const body = m[2].replace(/\s+/g, '');
      if (body.length > 40 && /^[A-Za-z0-9+/=]+$/.test(body)) {
        const label = m[1].trim();
        return `-----BEGIN ${label}-----\n${(body.match(/.{1,64}/g) || []).join('\n')}\n-----END ${label}-----`;
      }
    }
  }
  return s;
}

// The checkout channel exists only when every piece is configured; pages
// hide it and checkout creation refuses otherwise (fail-closed, same
// discipline as the Creem channel). The webhook face keys off the public
// key alone (waffoWebhookEnabled in config.js), like Creem's secret.
export function waffoCheckoutEnabled(cfg) {
  if (typeof cfg?.waffoCheckoutEnabled === 'boolean') return cfg.waffoCheckoutEnabled;
  const s = waffoSettings(cfg);
  return Boolean(s.merchantId && s.privateKey && s.products.plus && s.products.pro && s.products.ultra);
}

// T-195: the store card leg's own gate — merchant credentials plus the
// generic store product. Independent of the subscription tiers on
// purpose: either leg must be able to live (or be pulled) alone.
export function waffoStoreCheckoutEnabled(cfg) {
  if (typeof cfg?.waffoStoreCheckoutEnabled === 'boolean') return cfg.waffoStoreCheckoutEnabled;
  const s = waffoSettings(cfg);
  return Boolean(s.merchantId && s.privateKey && s.products.store);
}

// T-202: the points-pack card leg's own gate — same derivation shape as
// the store leg (merchant credentials plus ITS generic product). The
// pack denominations all sit far above Waffo's $1 product floor, so no
// minimum check exists on this leg.
export function waffoPointsCheckoutEnabled(cfg) {
  if (typeof cfg?.waffoPointsCheckoutEnabled === 'boolean') return cfg.waffoPointsCheckoutEnabled;
  const s = waffoSettings(cfg);
  return Boolean(s.merchantId && s.privateKey && s.products.points);
}

// RSA-SHA256 request signature (official manual-signing algorithm):
// canonical = METHOD\nPATH\nTIMESTAMP\nBASE64(SHA256(body)).
export function signWaffoRequest(privateKeyPem, method, path, bodyStr, timestampSec) {
  const bodyHash = createHash('sha256').update(String(bodyStr)).digest('base64');
  const canonical = `${method}\n${path}\n${timestampSec}\n${bodyHash}`;
  const signer = createSign('RSA-SHA256');
  signer.update(canonical);
  return signer.sign(privateKeyPem).toString('base64');
}

// Pure request construction (unit-tested without any network): the exact
// signed shape POSTed to Waffo. Our order number rides as
// orderMerchantExternalId (Waffo's own merchant-reference field, echoed on
// every webhook event) AND as metadata.order_no — the reconciliation keys.
export function buildWaffoCheckoutRequest(cfg, { tier, orderNo, subject = '', successUrl, customerEmail = '', nowMs = Date.now() } = {}) {
  const s = waffoSettings(cfg);
  if (!s.merchantId || !s.privateKey) return { ok: false, error: 'waffo_not_configured' };
  const productId = s.products[tier];
  if (!productId) return { ok: false, error: 'product_not_configured' };
  if (!orderNo || !successUrl) return { ok: false, error: 'bad_request' };
  const body = {
    productId: String(productId),
    currency: 'USD',
    successUrl: String(successUrl),
    orderMerchantExternalId: String(orderNo),
    metadata: { order_no: String(orderNo), subject: String(subject || '') },
  };
  if (customerEmail) body.buyerEmail = String(customerEmail);
  const bodyStr = JSON.stringify(body);
  const timestamp = String(Math.floor(nowMs / 1000));
  let signature;
  try {
    signature = signWaffoRequest(s.privateKey, 'POST', CREATE_SESSION_PATH, bodyStr, timestamp);
  } catch {
    return { ok: false, error: 'waffo_key_invalid' };
  }
  return {
    ok: true,
    url: `${WAFFO_API_BASE}${CREATE_SESSION_PATH}`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-merchant-id': s.merchantId,
      'x-timestamp': timestamp,
      'x-signature': signature,
    },
    body,
    bodyStr,
  };
}

// Create a hosted checkout session. fetchImpl is injectable so the whole
// chain is testable offline. The private key only ever signs locally — it
// never leaves this process.
export async function createWaffoCheckout(cfg, args, fetchImpl = globalThis.fetch) {
  const req = buildWaffoCheckoutRequest(cfg, args);
  if (!req.ok) return req;
  let resp;
  try {
    resp = await fetchImpl(req.url, { method: req.method, headers: req.headers, body: req.bodyStr, redirect: 'error', signal: AbortSignal.timeout(20000) }); /* loopnight17 timeout; loopnight36 signed headers must not follow a redirect */
  } catch {
    return { ok: false, error: 'waffo_unreachable' };
  }
  let data = null;
  data = await readBoundedJson(resp, 2 * 1024 * 1024); /* today1: payment response cap; null = rejected below */
  const payload = data?.data && typeof data.data === 'object' ? data.data : data;
  if (!resp.ok || !/^https:\/\/[^\s]+$/i.test(String(payload?.checkoutUrl || ''))) return { ok: false, error: 'waffo_rejected', status: resp.status }; /* loopnight18: https checkout only */
  return { ok: true, sessionId: String(payload.sessionId || ''), checkoutUrl: String(payload.checkoutUrl) };
}

// —— Store card leg (T-195) ——
// All 93 store products ride ONE generic one-time Waffo product; the
// order's real amount (upstream cost × 1.075, frozen on the order row at
// order time) overrides the product's placeholder price through
// priceSnapshot — the documented Dynamic Pricing shape, proven live
// 2026-12-02 (probe session with a $2.50 snapshot returned 200 +
// checkoutUrl). Waffo's product price floor is $1.00, so an order under
// $1 can never take this leg: the builder refuses it and the order views
// hide the leg (the Stars / balance / crypto legs are unaffected).
export const WAFFO_STORE_MIN_USD = 1;
// Waffo Pancake one-time USD checkout offers card / WeChat Pay /
// Alipay (docs.waffo.ai payments/methods, checked 2026-12-19;
// subscriptions cannot use WeChat/Alipay — hosted subs are stopped
// and this leg is store one-time only). includePaymentMethods is
// the documented server-side whitelist (API-key sessions only);
// omitting it offers everything, which is why the old generic
// "card" button silently also carried WeChat/Alipay on the hosted
// page. Explicit entries now whitelist exactly the tapped method.
// WeChat Pay channel rule: USD-priced orders up to $420.
export const WAFFO_STORE_METHODS = ['card', 'wechat', 'alipay'];
export const WAFFO_WECHAT_MAX_USD = 420;
export const WAFFO_STORE_TAX_CATEGORY = 'digital_goods';

export function buildWaffoStoreCheckoutRequest(cfg, { orderNo, amountUsd, itemName = '', successUrl, customerEmail = '', paymentMethod = '', language = '', nowMs = Date.now() } = {}) {
  const s = waffoSettings(cfg);
  if (!s.merchantId || !s.privateKey) return { ok: false, error: 'waffo_not_configured' };
  const productId = s.products.store;
  if (!productId) return { ok: false, error: 'product_not_configured' };
  if (!orderNo || !successUrl) return { ok: false, error: 'bad_request' };
  const amount = Number(amountUsd);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'bad_amount' };
  if (amount < WAFFO_STORE_MIN_USD) return { ok: false, error: 'below_card_minimum' };
  const method = WAFFO_STORE_METHODS.includes(paymentMethod) ? paymentMethod : '';
  if (paymentMethod && !method) return { ok: false, error: 'bad_payment_method' };
  if (method === 'wechat' && amount > WAFFO_WECHAT_MAX_USD) return { ok: false, error: 'wechat_over_limit' };
  const body = {
    productId: String(productId),
    currency: 'USD',
    successUrl: String(successUrl),
    orderMerchantExternalId: String(orderNo),
    ...(method ? { includePaymentMethods: [method] } : {}),
    ...(language ? { language: String(language) } : {}),
    // kind:'store' is the webhook's routing key back to the shop order
    // book (subscription sessions carry no kind); item rides along for
    // reconciliation/debugging — the buyer-facing item line is rendered
    // on OUR order layer before the jump, since the hosted page can only
    // show the generic product's name.
    metadata: { order_no: String(orderNo), kind: 'store', item: String(itemName || '').slice(0, 120),
      ...(method ? { payment_method: method } : {}) },
    priceSnapshot: {
      amount: amount.toFixed(2),
      taxIncluded: false,
      taxCategory: WAFFO_STORE_TAX_CATEGORY,
    },
  };
  if (customerEmail) body.buyerEmail = String(customerEmail);
  const bodyStr = JSON.stringify(body);
  const timestamp = String(Math.floor(nowMs / 1000));
  let signature;
  try {
    signature = signWaffoRequest(s.privateKey, 'POST', CREATE_SESSION_PATH, bodyStr, timestamp);
  } catch {
    return { ok: false, error: 'waffo_key_invalid' };
  }
  return {
    ok: true,
    url: `${WAFFO_API_BASE}${CREATE_SESSION_PATH}`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-merchant-id': s.merchantId,
      'x-timestamp': timestamp,
      'x-signature': signature,
    },
    body,
    bodyStr,
  };
}

export async function createWaffoStoreCheckout(cfg, args, fetchImpl = globalThis.fetch) {
  const req = buildWaffoStoreCheckoutRequest(cfg, args);
  if (!req.ok) return req;
  let resp;
  try {
    resp = await fetchImpl(req.url, { method: req.method, headers: req.headers, body: req.bodyStr, redirect: 'error', signal: AbortSignal.timeout(20000) }); /* loopnight17 timeout; loopnight36 signed headers must not follow a redirect */
  } catch {
    return { ok: false, error: 'waffo_unreachable' };
  }
  let data = null;
  data = await readBoundedJson(resp, 2 * 1024 * 1024); /* today1: payment response cap; null = rejected below */
  const payload = data?.data && typeof data.data === 'object' ? data.data : data;
  if (!resp.ok || !/^https:\/\/[^\s]+$/i.test(String(payload?.checkoutUrl || ''))) return { ok: false, error: 'waffo_rejected', status: resp.status }; /* loopnight18: https checkout only */
  return { ok: true, sessionId: String(payload.sessionId || ''), checkoutUrl: String(payload.checkoutUrl) };
}

// —— Points-pack card leg (T-202) ——
// Points packs ride ONE generic one-time product exactly like store
// goods (T-195 shape): the pack's price is stamped per session through
// priceSnapshot, and metadata.kind='points' documents the purchase for
// reconciliation. Routing needs no webhook change: the order lives in
// sub_orders, so the generic order.completed / refund / chargeback
// branches own it (resolveWaffoShopOrder deliberately loses to the
// subscription book), and confirmSubOrder's points_pack branch lands
// the grant. The user-facing copy never names the provider — the leg is
// presented as "card payment" everywhere (de-branding rule).
export function buildWaffoPointsCheckoutRequest(cfg, { orderNo, amountUsd, successUrl, customerEmail = '', nowMs = Date.now() } = {}) {
  const s = waffoSettings(cfg);
  if (!s.merchantId || !s.privateKey) return { ok: false, error: 'waffo_not_configured' };
  const productId = s.products.points;
  if (!productId) return { ok: false, error: 'product_not_configured' };
  if (!orderNo || !successUrl) return { ok: false, error: 'bad_request' };
  const amount = Number(amountUsd);
  if (!Number.isFinite(amount) || amount <= 0) return { ok: false, error: 'bad_amount' };
  const body = {
    productId: String(productId),
    currency: 'USD',
    successUrl: String(successUrl),
    orderMerchantExternalId: String(orderNo),
    metadata: { order_no: String(orderNo), kind: 'points' },
    priceSnapshot: {
      amount: amount.toFixed(2),
      taxIncluded: false,
      taxCategory: WAFFO_STORE_TAX_CATEGORY,
    },
  };
  if (customerEmail) body.buyerEmail = String(customerEmail);
  const bodyStr = JSON.stringify(body);
  const timestamp = String(Math.floor(nowMs / 1000));
  let signature;
  try {
    signature = signWaffoRequest(s.privateKey, 'POST', CREATE_SESSION_PATH, bodyStr, timestamp);
  } catch {
    return { ok: false, error: 'waffo_key_invalid' };
  }
  return {
    ok: true,
    url: `${WAFFO_API_BASE}${CREATE_SESSION_PATH}`,
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-merchant-id': s.merchantId,
      'x-timestamp': timestamp,
      'x-signature': signature,
    },
    body,
    bodyStr,
  };
}

export async function createWaffoPointsCheckout(cfg, args, fetchImpl = globalThis.fetch) {
  const req = buildWaffoPointsCheckoutRequest(cfg, args);
  if (!req.ok) return req;
  let resp;
  try {
    resp = await fetchImpl(req.url, { method: req.method, headers: req.headers, body: req.bodyStr, redirect: 'error', signal: AbortSignal.timeout(20000) }); /* loopnight17 timeout; loopnight36 signed headers must not follow a redirect */
  } catch {
    return { ok: false, error: 'waffo_unreachable' };
  }
  let data = null;
  data = await readBoundedJson(resp, 2 * 1024 * 1024); /* today1: payment response cap; null = rejected below */
  const payload = data?.data && typeof data.data === 'object' ? data.data : data;
  if (!resp.ok || !/^https:\/\/[^\s]+$/i.test(String(payload?.checkoutUrl || ''))) return { ok: false, error: 'waffo_rejected', status: resp.status }; /* loopnight18: https checkout only */
  return { ok: true, sessionId: String(payload.sessionId || ''), checkoutUrl: String(payload.checkoutUrl) };
}

export function parseWaffoSignatureHeader(header) {
  const parts = {};
  for (const pair of String(header || '').split(',')) {
    const eq = pair.indexOf('=');
    if (eq < 0) continue;
    parts[pair.slice(0, eq).trim()] = pair.slice(eq + 1).trim();
  }
  return parts;
}

// Webhook authenticity (official manual verification): v1 is the base64
// RSA-SHA256 signature over `${t}.${rawBody}` under the environment's
// platform public key; t must sit within the documented 45-minute
// tolerance (retries replay the original header).
//
// T-224: diagnoseWaffoSignature is the diagnostic twin — same verdict,
// but it reports WHY a delivery was rejected (a category + the key's
// DER fingerprint; never key material, never the signature itself).
// T-221's format repair made every SYNTHETIC event pass while real
// QStash deliveries still 401'd, so the webhook face logs this reason
// on every rejection and captures the raw delivery for byte-level
// forensics (src/waffo-capture.js) instead of guessing again.
export function diagnoseWaffoSignature(publicKeyPem, rawBody, signatureHeader, nowMs = Date.now()) {
  const key = normalizePem(publicKeyPem);
  if (!signatureHeader) return { ok: false, reason: 'missing_header' };
  if (!key) return { ok: false, reason: 'key_parse_fail', detail: 'empty_key' };
  let keyFp;
  try {
    const ko = createPublicKey(key);
    keyFp = createHash('sha256').update(ko.export({ type: 'spki', format: 'der' })).digest('hex').slice(0, 16);
  } catch {
    // Fingerprint the unparseable value itself (a hash prefix, not key
    // material) so ops can still tell WHICH bad value the process held.
    keyFp = 'bad:' + createHash('sha256').update(key).digest('hex').slice(0, 12);
    return { ok: false, reason: 'key_parse_fail', keyFp };
  }
  const { t, v1 } = parseWaffoSignatureHeader(signatureHeader);
  if (!t || !v1) return { ok: false, reason: 'other', detail: 'bad_header_format', keyFp };
  const ts = Number(t);
  if (!Number.isFinite(ts)) return { ok: false, reason: 'other', detail: 'bad_timestamp', keyFp };
  const tDeltaMs = nowMs - ts;
  if (Math.abs(tDeltaMs) > WAFFO_SIG_TOLERANCE_MS) {
    // tDeltaIfSecondsMs rides along so a seconds-vs-ms unit mismatch in
    // the real header is provable from the log line alone.
    return { ok: false, reason: 'other', detail: 'stale_timestamp', keyFp, tDeltaMs, tDeltaIfSecondsMs: nowMs - ts * 1000 };
  }
  try {
    const verifier = createVerify('RSA-SHA256');
    verifier.update(`${t}.${Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody)}`);
    const ok = verifier.verify(key, v1, 'base64');
    return ok
      ? { ok: true, reason: 'ok', keyFp, tDeltaMs }
      : { ok: false, reason: 'sig_mismatch', keyFp, tDeltaMs };
  } catch {
    return { ok: false, reason: 'sig_mismatch', keyFp, tDeltaMs };
  }
}

export function verifyWaffoSignature(publicKeyPem, rawBody, signatureHeader, nowMs = Date.now()) {
  return diagnoseWaffoSignature(publicKeyPem, rawBody, signatureHeader, nowMs).ok;
}

// The platform's per-environment webhook verification keys, mirrored
// byte-for-byte from the official SDK (waffo-com/waffo-pancake-sdk-go
// webhooks.go, itself mirrored from @waffo/pancake-ts webhooks.ts; the
// SDKs embed these PUBLIC keys as the last step of their key
// resolution chain). Public verification material, not secrets.
//
// T-224 ROOT CAUSE (proven against a real captured delivery, see
// t224 report): the key pasted into settings on 2026-12-01 was the
// TEST environment's platform key — its DER fingerprint is the test
// builtin's — while every real event is prod and signed with the prod
// key. Verification code, header name, timestamp unit and payload
// construction were all correct; the configured key material was from
// the wrong environment. (T-221 repaired the same value's flattened
// format and proved it matched the paste — but the paste itself was
// the test key, so the environment question was never actually
// settled.)
export const WAFFO_BUILTIN_WEBHOOK_PUBLIC_KEYS = {
  prod: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAz+xApdTIb4ua+DgZKQ54
iBsD82ybyhGCLRETONW4Jgbb3A8DUM1LqBk6r/CmTOCHqLalTQHNigvP3R5zkDNX
iRJz6gA4MJ/+8K0+mnEE2RISQzN+Qu65TNd6svb+INm/kMaftY4uIXr6y6kchtTJ
dwnQhcKdAL2v7h7IFnkVelQsKxDdb2PqX8xX/qwd01iXvMcpCCaXovUwZsxH2QN5
ZKBTseJivbhUeyJCco4fdUyxOMHe2ybCVhyvim2uxAl1nkvL5L8RCWMCAV55LLo0
9OhmLahz/DYNu13YLVP6dvIT09ZFBYU6Owj1NxdinTynlJCFS9VYwBgmftosSE1U
dwIDAQAB
-----END PUBLIC KEY-----`,
  test: `-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAxnmRY6yMMA3lVqmAU6ZG
b1sjL/+r/z6E+ZjkXaDAKiqOhk9rpazni0bNsGXwmftTPk9jy2wn+j6JHODD/WH/
SCnSfvKkLIjy4Hk7BuCgB174C0ydan7J+KgXLkOwgCAxxB68t2tezldwo74ZpXgn
F49opzMvQ9prEwIAWOE+kV9iK6gx/AckSMtHIHpUesoPDkldpmFHlB2qpf1vsFTZ
5kD6DmGl+2GIVK01aChy2lk8pLv0yUMu18v44sLkO5M44TkGPJD9qG09wrvVG2wp
OTVCn1n5pP8P+HRLcgzbUB3OlZVfdFurn6EZwtyL4ZD9kdkQ4EZE/9inKcp3c1h4
xwIDAQAB
-----END PUBLIC KEY-----`,
};

// Ordered verification candidates for the webhook face: the configured
// key first (a platform key rotation is absorbed by re-pasting), then
// the builtin key for THIS endpoint's configured environment. The
// fallback never crosses environments — a prod face gains no ability
// to accept test-key signatures from this list — it only self-heals a
// wrong or stale paste of the same environment's key. The handler
// logs whenever the fallback is the key that verified, so a bad
// configured value still surfaces instead of being silently papered
// over.
export function waffoWebhookKeyCandidates(configuredPem, mode) {
  const out = [];
  const seen = new Set();
  const push = (pem) => {
    const k = normalizePem(pem || '');
    if (!k) return;
    let id = k;
    try { id = createHash('sha256').update(createPublicKey(k).export({ type: 'spki', format: 'der' })).digest('hex'); } catch { /* unparseable: dedupe by string */ }
    if (seen.has(id)) return;
    seen.add(id);
    out.push(k);
  };
  push(configuredPem);
  push(WAFFO_BUILTIN_WEBHOOK_PUBLIC_KEYS[mode === 'prod' ? 'prod' : 'test']);
  return out;
}

// Multi-key diagnosis: ok if ANY candidate verifies; the result names
// the key that matched (fingerprint) and whether it was the fallback.
// When none match, the FIRST candidate's diagnosis is reported — the
// configured key's failure is the operationally interesting one.
export function diagnoseWaffoSignatureAny(publicKeyPems, rawBody, signatureHeader, nowMs = Date.now()) {
  const keys = Array.isArray(publicKeyPems) ? publicKeyPems : [publicKeyPems];
  let first = null;
  for (let i = 0; i < keys.length; i++) {
    const d = diagnoseWaffoSignature(keys[i], rawBody, signatureHeader, nowMs);
    if (!first) first = d;
    if (d.ok) return { ...d, matchedKeyFp: d.keyFp, viaFallback: i > 0 };
  }
  return { ...(first || { ok: false, reason: 'key_parse_fail', detail: 'no_keys' }), matchedKeyFp: '', viaFallback: false };
}

// Normalize the signed envelope { id, timestamp, eventType, eventId,
// storeId, mode, data }. The idempotency key is the (eventType, eventId)
// pair the docs prescribe — several event types reuse a bare entity id as
// eventId, so the type must ride in the key.
export function normalizeWaffoEvent(payload) {
  if (!payload || typeof payload !== 'object') return null;
  const type = String(payload.eventType || '');
  const eventId = String(payload.eventId || payload.id || '');
  if (!type || !eventId) return null;
  const data = payload.data && typeof payload.data === 'object' ? payload.data : {};
  return {
    key: `${type}:${eventId}`,
    type,
    eventId,
    objectId: String(data.orderId || ''),
    storeId: String(payload.storeId || ''),
    mode: String(payload.mode || ''),
    data,
  };
}

const str = (...vals) => {
  for (const v of vals) {
    if (v !== undefined && v !== null && String(v).trim()) return String(v).trim();
  }
  return '';
};

// Find our order for an event: the merchant reference we set at session
// creation first (orderMerchantExternalId, then metadata), then the stored
// Waffo order id.
export function resolveWaffoOrderNo(db, evt) {
  const d = evt.data || {};
  const meta = d.orderMetadata && typeof d.orderMetadata === 'object' ? d.orderMetadata : {};
  const direct = str(d.orderMerchantExternalId, meta.order_no, meta.orderNo);
  if (direct && getSubOrder(db, direct)) return direct;
  const oid = str(d.orderId);
  if (oid) {
    const row = db.prepare('SELECT order_no FROM sub_orders WHERE waffo_order_id = ? LIMIT 1').get(oid);
    if (row) return row.order_no;
  }
  return null;
}

// T-195: does this event belong to a SHOP order rather than a
// subscription order? Store sessions stamp metadata.kind='store'; the
// number-based fallback resolves by book — a candidate that exists in
// orders but NOT in sub_orders is a shop order (the subscription book
// wins any tie, so a subscription event can never be stolen by this).
export function resolveWaffoShopOrder(db, evt) {
  const d = evt.data || {};
  const meta = d.orderMetadata && typeof d.orderMetadata === 'object' ? d.orderMetadata : {};
  const candidate = str(d.orderMerchantExternalId, meta.order_no, meta.orderNo);
  if (!candidate || getSubOrder(db, candidate)) return null;
  return db.prepare('SELECT * FROM orders WHERE order_no = ?').get(candidate) || null;
}

export function seenWaffoEvent(db, eventKey) {
  return Boolean(db.prepare('SELECT id FROM waffo_webhook_events WHERE event_key = ?').get(String(eventKey)));
}

function recordWaffoEvent(db, evt, { orderNo = '', action, detail = '' } = {}, now) {
  db.prepare(`INSERT OR IGNORE INTO waffo_webhook_events (event_key, event_type, event_id, object_id, order_no, action, detail, received_at)
    VALUES (?,?,?,?,?,?,?,?)`)
    .run(evt.key, evt.type, evt.eventId, evt.objectId || '', orderNo || '', action, String(detail || '').slice(0, 500), now);
}

// Waffo amounts are display strings ("20.00"); parse defensively.
function amountOf(v) {
  const n = Number(String(v ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

// T-221 out-of-order guard: has a refund/chargeback event already been
// RECORDED for this order? Waffo retries each delivery independently,
// so a one-time order's refund.succeeded can land BEFORE its
// order.completed (the exact 2026-12-04 BWMX8YY8VJ45D06AEDE6FD
// sequence: paid, the user refunded at Waffo, both events queued
// behind the broken verifier). A payment event arriving after its own
// refund must never grant or fulfill — the money is already on its
// way back to the buyer. The check reads the event ledger (every
// processed event lands there with its order number), so it holds no
// matter which face recorded the refund first.
function waffoPriorRefund(db, orderNo) {
  if (!orderNo) return null;
  return db.prepare(`SELECT event_id FROM waffo_webhook_events
    WHERE order_no = ? AND event_type IN ('refund.succeeded', 'chargeback.filed')
    ORDER BY id ASC LIMIT 1`).get(orderNo) || null;
}

// Event dispatch (official lifecycle mapping). Idempotency is two-layered
// like Creem's: the (eventType, eventId) ledger, and the order-side guards
// in sub-orders.js. Handlers run BEFORE the event is recorded, so a
// processing failure answers 500, Waffo retries, and the retry really does
// reprocess — every handler here is safe to run twice.
export async function handleWaffoEvent(db, cfg, evt, now = Date.now()) {
  if (seenWaffoEvent(db, evt.key)) return { ok: true, duplicate: true, action: 'duplicate', orderNo: null };
  const s = waffoSettings(cfg);
  // The signed envelope must belong to OUR store in OUR environment (the
  // webhook face also pre-checks this and answers 403; the handler repeats
  // it so a direct call can never skip the check).
  if (evt.storeId !== s.storeId || evt.mode !== s.mode) { /* loopnight20: fail closed on absent storeId/mode, same as the face */
    recordWaffoEvent(db, evt, { action: 'foreign_store', detail: `store=${evt.storeId} mode=${evt.mode}` }, now);
    return { ok: true, action: 'foreign_store', orderNo: null };
  }
  const d = evt.data || {};
  const meta = d.orderMetadata && typeof d.orderMetadata === 'object' ? d.orderMetadata : {};
  const shopOrder = resolveWaffoShopOrder(db, evt);
  const isStore = meta.kind === 'store' || Boolean(shopOrder);
  const orderNo = isStore
    ? (shopOrder?.order_no || str(d.orderMerchantExternalId, meta.order_no, meta.orderNo) || null)
    : resolveWaffoOrderNo(db, evt);
  // loopcont2: cart merged checkout rides the store session with the
  // group id as merchant reference; resolve its orders as one unit.
  const cartGroup = isStore && !shopOrder && orderNo && orderNo.startsWith('BWCRT') ? orderNo : null;
  const cartRows = cartGroup ? cartOrdersOf(db, cartGroup) : [];
  let action = 'recorded';
  let detail = '';
  if (evt.type === 'order.completed' && isStore) {
    // T-195: a store order's paid event. Same guards as the subscription
    // branch below (payment/order status, USD-only settlement, amounts
    // NOT equality-checked — MoR tax-inclusive figures; the binding is
    // the session's product + metadata map). Fulfillment runs through
    // the shop's ONE paid-advance path (confirmOrderPaid) via the claim
    // in markShopOrderPaidWaffo — never the subscription gate: shop
    // orders grant no plan and no credits.
    if (!shopOrder && !cartRows.length) {
      action = 'unmatched';
    } else if (d.paymentStatus && String(d.paymentStatus) !== 'succeeded') {
      action = 'recorded';
      detail = `paymentStatus=${d.paymentStatus}`;
    } else if (d.orderStatus && String(d.orderStatus) !== 'completed') {
      action = 'recorded';
      detail = `orderStatus=${d.orderStatus}`;
    } else if (d.currency && String(d.currency).toUpperCase() !== 'USD') {
      action = 'amount_mismatch';
      detail = `currency=${d.currency}`;
      audit(db, 'waffo:webhook', 'waffo_amount_mismatch', `${orderNo} currency=${d.currency} — nothing granted, manual review`);
    } else if (waffoPriorRefund(db, orderNo)) {
      // T-221: the refund landed first — audit the late payment, never
      // claim or fulfill (see waffoPriorRefund).
      action = 'recorded';
      detail = 'paid_after_refund';
      audit(db, 'waffo:webhook', 'waffo_paid_after_refund', `${orderNo} payment ${str(d.paymentId, evt.eventId)} arrived after a recorded refund/chargeback — audited, nothing fulfilled`);
    } else if (cartRows.length) {
      const pid = str(d.paymentId, evt.eventId);
      const r = await markCartGroupPaid(db, cfg, cartGroup, { channel: 'waffo', paymentId: pid, actor: 'waffo:webhook' });
      if (r.ok && r.granted) action = 'granted';
      else if (r.ok && r.alreadyPaid && !r.conflicts.length && !r.notPayable.length) action = 'already_paid';
      else if (r.ok) {
        action = 'recorded'; detail = `cart_conflicts=${r.conflicts.join(',')} not_payable=${r.notPayable.join(',')}`;
        audit(db, 'waffo:webhook', 'waffo_cart_paid_partial', `${cartGroup} payment ${pid} ${detail} — manual review`);
      } else { action = 'grant_failed'; detail = r.error || ''; }
    } else {
      const pid = str(d.paymentId, evt.eventId);
      const r = await markShopOrderPaidWaffo(db, cfg, shopOrder, { paymentId: pid, actor: 'waffo:webhook' });
      if (r.ok) {
        action = r.alreadyPaid ? 'already_paid' : 'granted';
      } else if (r.error === 'already_paid') {
        // A second, different payment on a claimed order: audited,
        // never re-fulfilled (the one-time discipline).
        action = 'already_paid';
        detail = 'double_payment';
        audit(db, 'waffo:webhook', 'waffo_double_payment', `${orderNo} second payment ${pid} — audited, nothing re-granted`);
      } else if (r.error === 'not_payable') {
        // Paid after the order left pending_payment (cancelled, or HQ
        // confirmed it first): money moved but nothing may advance —
        // record + flag for a human, do not make Waffo retry forever.
        action = 'recorded';
        detail = 'paid_not_payable';
        audit(db, 'waffo:webhook', 'waffo_shop_paid_not_payable', `${orderNo} payment ${pid} arrived with order status ${shopOrder.status} — manual review`);
      } else {
        action = 'grant_failed';
        detail = r.error || '';
      }
    }
  } else if (evt.type === 'order.completed') {
    // THE paid event for one-time orders (the tiers are one-time monthly
    // purchases since 2026-12-02). Fires exactly once per order; the
    // payload is a pure payment record like subscription.payment_succeeded
    // plus orderStatus. Same guards as the subscription branch: a
    // non-succeeded payment status grants nothing, and a foreign-currency
    // settlement never grants. The event DOES carry amounts, but they are
    // buyer-country tax-inclusive channel figures (Waffo is MoR), so —
    // exactly as on the subscription branch — the binding is the product
    // map the session was created from, not an amount equality check.
    // renewals:false — one-time truth: a second, different transaction
    // on a confirmed order is a double payment (audited, grants nothing).
    if (!orderNo) {
      action = 'unmatched';
    } else if (d.paymentStatus && String(d.paymentStatus) !== 'succeeded') {
      action = 'recorded';
      detail = `paymentStatus=${d.paymentStatus}`;
    } else if (d.orderStatus && String(d.orderStatus) !== 'completed') {
      action = 'recorded';
      detail = `orderStatus=${d.orderStatus}`;
    } else if (d.currency && String(d.currency).toUpperCase() !== 'USD') {
      action = 'amount_mismatch';
      detail = `currency=${d.currency}`;
      audit(db, 'waffo:webhook', 'waffo_amount_mismatch', `${orderNo} currency=${d.currency} — nothing granted, manual review`);
    } else if (waffoPriorRefund(db, orderNo)) {
      // T-221: same out-of-order guard as the store branch — a one-time
      // order refunded before its payment event lands grants nothing.
      action = 'recorded';
      detail = 'paid_after_refund';
      audit(db, 'waffo:webhook', 'waffo_paid_after_refund', `${orderNo} payment ${str(d.paymentId, evt.eventId)} arrived after a recorded refund/chargeback — audited, nothing granted`);
    } else {
      attachWaffoCheckout(db, orderNo, { waffoOrderId: str(d.orderId) }, now);
      const r = markSubOrderPaidHosted(db, cfg, {
        orderNo, channel: 'waffo', actor: 'waffo:webhook',
        transactionId: str(d.paymentId), renewals: false,
      }, now);
      action = r.ok ? ((r.alreadyPaid || r.alreadyRenewed) ? 'already_paid' : r.retired ? 'retired_recorded' : 'granted') : 'grant_failed'; // loopcont7
      detail = r.error || (r.doublePayment ? 'double_payment' : '');
    }
  } else if (evt.type === 'subscription.payment_succeeded') {
    // THE paid event — the only Waffo event that moves money into
    // entitlements (Creem's subscription.paid equivalent).
    if (!orderNo) {
      action = 'unmatched';
    } else if (d.paymentStatus && String(d.paymentStatus) !== 'succeeded') {
      action = 'recorded';
      detail = `paymentStatus=${d.paymentStatus}`;
    } else if (waffoPriorRefund(db, orderNo)) {
      // loopfix7: same T-221 out-of-order guard the one-time branches
      // already had — a subscription refund/chargeback recorded before
      // its payment_succeeded grants/renews nothing (audit only; a
      // legitimate later renewal after a refund is HQ's manual call).
      action = 'recorded';
      detail = 'paid_after_refund';
      audit(db, 'waffo:webhook', 'waffo_paid_after_refund', `${orderNo} payment ${str(d.paymentId, evt.eventId)} arrived after a recorded refund/chargeback — audited, nothing granted`);
    } else if (d.currency && String(d.currency).toUpperCase() !== 'USD') {
      // The payment event carries NO amount field (official docs payload),
      // so the NOWPayments-style amount equality check has nothing to
      // compare — the price is bound server-side to the product when the
      // session is created from OUR product map. The currency the event
      // DOES carry is checked; a foreign-currency settlement never grants
      // (Fable review 2026-11-30, finding 2 — partial adoption, see the
      // batch report's integration-confirmation list).
      action = 'amount_mismatch';
      detail = `currency=${d.currency}`;
      audit(db, 'waffo:webhook', 'waffo_amount_mismatch', `${orderNo} currency=${d.currency} — nothing granted, manual review`);
    } else {
      attachWaffoCheckout(db, orderNo, { waffoOrderId: str(d.orderId) }, now);
      const r = markSubOrderPaidHosted(db, cfg, {
        orderNo, channel: 'waffo', actor: 'waffo:webhook',
        transactionId: str(d.paymentId), renewals: true,
      }, now);
      action = r.ok ? ((r.alreadyPaid || r.alreadyRenewed) ? 'already_paid' : r.retired ? 'retired_recorded' : r.renewed ? 'renewed' : 'granted') : 'grant_failed'; // loopcont7
      detail = r.error || '';
    }
  } else if (evt.type === 'refund.succeeded' && isStore) {
    // T-195: a store refund completes an HQ-approved after-sales case
    // when one exists; otherwise it is audit-flagged for HQ (shop rule:
    // delivered goods are never auto-revoked). See shop.js.
    if (!shopOrder && !cartRows.length) {
      action = 'unmatched';
    } else if (cartRows.length) {
      let applied = 0;
      for (const row of cartRows) { if (applyChannelRefundToShopOrder(db, row, { refundId: evt.eventId, actor: 'waffo:webhook' }).applied) applied += 1; }
      action = applied ? 'shop_refund_applied' : 'shop_refund_flagged';
      detail = `cart=${cartGroup} applied=${applied}/${cartRows.length}`;
    } else {
      const r = applyChannelRefundToShopOrder(db, shopOrder, { refundId: evt.eventId, actor: 'waffo:webhook' });
      action = r.applied ? 'shop_refund_applied' : 'shop_refund_flagged';
      detail = r.already ? 'already_refunded' : (r.applied ? '' : 'no_approved_case');
    }
  } else if (evt.type === 'refund.succeeded') {
    if (!orderNo) {
      action = 'unmatched';
    } else {
      const r = handleSubOrderRefund(db, cfg, orderNo, {
        source: 'refund', actor: 'waffo:webhook',
        eventId: evt.key, refundId: evt.eventId,
        amountUsd: amountOf(d.refundedAmount ?? d.amount),
      }, now);
      action = refundAction(r);
      detail = r.error || (r.deferred ? `deferred:${r.deferred}` : '');
    }
  } else if (evt.type === 'chargeback.filed' && isStore) {
    // T-195: a store dispute lands exactly like a store refund (the
    // after-sales machine owns the outcome; nothing auto-revokes).
    if (!shopOrder && !cartRows.length) {
      action = 'unmatched';
    } else if (cartRows.length) {
      const cb = d.chargeback && typeof d.chargeback === 'object' ? d.chargeback : {};
      let applied = 0;
      for (const row of cartRows) { if (applyChannelRefundToShopOrder(db, row, { refundId: str(cb.chargebackId, evt.eventId), actor: 'waffo:webhook' }).applied) applied += 1; }
      action = applied ? 'shop_refund_applied' : 'shop_refund_flagged';
      detail = `cart=${cartGroup} applied=${applied}/${cartRows.length}`;
    } else {
      const cb = d.chargeback && typeof d.chargeback === 'object' ? d.chargeback : {};
      const r = applyChannelRefundToShopOrder(db, shopOrder, { refundId: str(cb.chargebackId, evt.eventId), actor: 'waffo:webhook' });
      action = r.applied ? 'shop_refund_applied' : 'shop_refund_flagged';
      detail = r.already ? 'already_refunded' : (r.applied ? '' : 'no_approved_case');
    }
  } else if (evt.type === 'chargeback.filed') {
    // Dispute opened: same rollback-pending flag as a refund (Creem's
    // dispute.created equivalent). The chargeback payload nests its facts
    // under data.chargeback; resolution rides the order ids when present.
    if (!orderNo) {
      action = 'unmatched';
    } else {
      const cb = d.chargeback && typeof d.chargeback === 'object' ? d.chargeback : {};
      const r = handleSubOrderRefund(db, cfg, orderNo, {
        source: 'dispute', actor: 'waffo:webhook',
        eventId: evt.key, refundId: str(cb.chargebackId),
        amountUsd: amountOf(cb.disputedAmount),
      }, now);
      action = refundAction(r);
      detail = r.error || (r.deferred ? `deferred:${r.deferred}` : '');
    }
  } else if (evt.type.startsWith('subscription.') || evt.type.startsWith('chargeback.') || evt.type === 'refund.failed') {
    // State sync only, never a grant: activated/renewed/recovered/
    // canceling/canceled/past_due/plan_* (the money already moved via
    // payment_succeeded; entitlement consequences of unpaid/canceled ride
    // the billing engine's own period expiry), chargeback.updated,
    // refund.failed (no money returned — log for manual review only).
    if (orderNo) attachWaffoCheckout(db, orderNo, { waffoOrderId: str(d.orderId) }, now);
    action = orderNo ? 'recorded' : 'unmatched';
  } else if (!orderNo) {
    action = 'unmatched';
  }
  // A failed grant/flag/rollback is NOT recorded and answers non-200
  // (Fable review 2026-11-30, finding 1): recording it would dedup the
  // provider's retry into a no-op and lose a real payment with the order
  // stranded.
  if (action === 'grant_failed' || action === 'flag_failed' || action === 'rollback_failed') {
    return { ok: false, error: action, action, orderNo: orderNo || null };
  }
  recordWaffoEvent(db, evt, { orderNo: orderNo || '', action, detail }, now);
  if (action === 'unmatched') audit(db, 'waffo:webhook', 'waffo_event_unmatched', `${evt.type} ${evt.eventId}`);
  return { ok: true, action, orderNo: orderNo || null };
}
