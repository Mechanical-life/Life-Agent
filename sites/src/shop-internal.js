// Shop internal JSON face (T3, design section 5.3 ruling): the store Telegram gateway's ONLY data
// source for catalog / orders / after-sales. It reuses shop.js's existing functions verbatim — the
// gateway never touches the sites database and Telegram never becomes a second source of truth.
//
// Access discipline:
//  - Mounted before every site layer (region redirect / CSRF / sessions): the face authenticates
//    itself — loopback peer + shared-secret header (x-bw-internal-secret, same convention as the
//    gateway's own internal API).
//  - Fail-closed: with no secret configured the face does not exist (404), mirroring the hosted
//    ticket key policy — unconfigured never pretends to work.
//  - Prices / stock / eligibility come only from shop.js functions; this module computes nothing
//    commercial itself. Order creation mirrors the POST /buy/:id validation chain exactly, with
//    one deliberate difference: the 6-digit lookup password is generated server-side here and
//    returned ONCE in the create response so the gateway can show it to the buyer (the same order
//    stays lookup-able on the store site with that password — one order, one fact source).
//  - Fulfillment is NOT triggered here at creation: exactly like the web flow, an order is born
//    pending_payment. It advances when payment is confirmed — by HQ (manual transfer) or, for the
//    Telegram Stars channel, by POST /orders/mark-paid below; both entries run the SAME paid-advance
//    function (shop.js confirmOrderPaid), so every fulfillment discipline (fallback gate / loss gate /
//    unknown freeze) applies unchanged regardless of which surface confirmed the money.
//  - Password-authenticated actions (lookup / after-sale / cancel) go through
//    verifyLookupGuarded, so the per-order 5-fail / 30-minute lock is shared with the web
//    surface; on top of that, failures are bucketed per Telegram user (10 fails / 10 min → 429),
//    mirroring the shop surface's IP failure-bucket policy.
import { randomInt, timingSafeEqual } from 'node:crypto';
import { audit } from './db.js';
import {
  getProduct, parseFieldSpec, validateFieldValues, createOrder,
  stockCap, fmtPrice, verifyLookupGuarded, afterSaleKinds, openAfterSale, getOpenAfterSale, validRefundAddress, /* loopcont14 */
  refreshBuffOrder, setOrderStatus, buffQuantity, BUFF_PRODUCT_FIELDS,
  SHOP_CATEGORIES, confirmOrderPaid, livePriceQuote, paymentInfo, paymentNote, cartOrdersOf, markCartGroupPaid,
} from './shop.js';
import { pick } from './i18n.js';
import { capMap } from './client-ip.js';
// T-173 batch 3: the product/order views and the catalog matcher
// live in store-chat.js, shared verbatim with the web chat's store
// drawer — one catalog, one set of commercial facts on every
// surface. This face's responses are byte-identical to before (the
// full suite pins them); only the code's home moved.
import { shopProductView, shopOrderView, catalogSearch } from './store-chat.js';

export const SHOP_INTERNAL_PREFIX = '/internal/shop';

const FAIL_WINDOW_MS = 10 * 60 * 1000;
const FAIL_MAX = 10;
const BODY_CAP = 64 * 1024;

const isLoopback = (addr) => {
  const a = String(addr || '');
  return a === '127.0.0.1' || a === '::1' || a === '::ffff:127.0.0.1';
};
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};

export function createShopInternal({ db, cfg, fetchImpl } = {}) {
  const buckets = new Map(); // `${tgUserId}|${cls}` -> { fails, resetAt }
  const bucket = (tgUserId, cls) => {
    const key = `${tgUserId || 'anon'}|${cls}`;
    let b = buckets.get(key);
    if (!b || b.resetAt <= Date.now()) { b = { fails: 0, resetAt: Date.now() + FAIL_WINDOW_MS }; buckets.delete(key); buckets.set(key, b); capMap(buckets, 10000, (x) => x.resetAt <= Date.now()); } // loopnight14
    return b;
  };
  const limited = (tgUserId, cls) => bucket(tgUserId, cls).fails >= FAIL_MAX;
  const fail = (tgUserId, cls) => { bucket(tgUserId, cls).fails += 1; };

  const userExists = (uid) => {
    const n = Number(uid);
    if (!Number.isInteger(n) || n <= 0) return false;
    return Boolean(db.prepare('SELECT id FROM users WHERE id = ?').get(n));
  };
  const orderByNo = (orderNo) => db.prepare('SELECT * FROM orders WHERE order_no = ?').get(String(orderNo || '').trim());

  const productView = (product, lang, opts) => shopProductView(db, cfg, product, lang, opts);
  const orderView = (row, lang) => shopOrderView(db, cfg, row, lang);

  // Shared password gate for lookup / after-sale / cancel: verifyLookupGuarded semantics
  // (per-order lock shared with the web surface) + the per-Telegram-user failure bucket.
  function passwordGate(res, { orderNo, password, tgUserId }) {
    if (limited(tgUserId, 'pw')) { send(res, 429, { ok: false, error: 'rate_limited' }); return null; }
    const v = verifyLookupGuarded(db, cfg, orderNo, password);
    if (v.locked) { fail(tgUserId, 'pw'); send(res, 423, { ok: false, error: 'lookup_locked' }); return null; }
    if (!v.row) { fail(tgUserId, 'pw'); send(res, 404, { ok: false, error: 'not_found' }); return null; }
    return v.row;
  }

  // Ownership gate for bound-account actions: the order must belong to the bound site uid.
  function ownedOrder(res, { orderNo, uid }) {
    if (!userExists(uid)) { send(res, 403, { ok: false, error: 'user_invalid' }); return null; }
    const row = orderByNo(orderNo);
    if (!row || Number(row.user_id) !== Number(uid)) { send(res, 404, { ok: false, error: 'not_found' }); return null; }
    return row;
  }

  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true; // so handlers can `return send(...)` to mark the request handled
  }

  async function readBody(req) {
    const chunks = [];
    let size = 0;
    for await (const c of req) { size += c.length; if (size > BODY_CAP) return null; chunks.push(c); }
    /* loopnight13: non-object JSON = bad body (null), same as parse failure. */ try { const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }
    const q = url.searchParams;
    const lang = String(q.get('lang') || 'zh').slice(0, 5);

    if (req.method === 'GET' && path === `${SHOP_INTERNAL_PREFIX}/catalog`) {
      const category = String(q.get('category') || '');
      const needle = String(q.get('q') || '').trim().toLowerCase();
      const pageSize = Math.min(50, Math.max(1, Math.floor(Number(q.get('pageSize'))) || 8)); /* loopnight13 floor */
      const page = Math.min(1000000, Math.max(1, Math.floor(Number(q.get('page'))) || 1)); /* loopnight13 floor/clamp */
      // The matcher itself lives in store-chat.js catalogSearch
      // (shared with the web chat store drawer); hasLang preserves
      // this face's contract: a lang-less call tokenizes against
      // the union of all filler tables, `lang` governs copy only.
      const { rows, categoriesPresent } = catalogSearch(db, { q: needle, category, lang, hasLang: q.has('lang') });
      const total = rows.length;
      const items = rows.slice((page - 1) * pageSize, page * pageSize).map((p) => productView(p, lang));
      return send(res, 200, {
        ok: true, total, page, pageSize,
        categories: SHOP_CATEGORIES.filter((cat) => categoriesPresent.has(cat)),
        items,
      });
    }

    const prodMatch = path.match(new RegExp(`^${SHOP_INTERNAL_PREFIX}/product/(\\d+)$`));
    if (req.method === 'GET' && prodMatch) {
      const product = getProduct(db, Number(prodMatch[1]));
      if (!product || product.status !== 'on') { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      return send(res, 200, { ok: true, product: productView(product, lang, { detail: true }) });
    }

    // Realtime price quote (2026-11-20): the gateway asks BEFORE showing its confirm screen, and
    // the create-order handler below re-quotes authoritatively. Pull-priced products answer with
    // the fresh upstream-derived price; manual/local products answer mode:'manual' with the shelf
    // price and never touch an upstream. A live quote that cannot be had is a 409 — the caller's
    // contract is to block the order honestly rather than sell from the stale snapshot.
    if (req.method === 'GET' && path === `${SHOP_INTERNAL_PREFIX}/quote`) {
      const product = getProduct(db, Number(q.get('productId')));
      if (!product || product.status !== 'on') { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      const quantity = Math.min(100, Math.max(1, Number(q.get('quantity') || 1) || 1));
      const quote = await livePriceQuote(db, cfg, product, { quantity, fetchImpl });
      if (quote.mode === 'live' && !quote.ok) {
        send(res, 409, { ok: false, error: quote.error === 'quote_no_stock' ? 'live_no_stock' : 'price_unavailable', ...(quote.stock != null ? { stock: quote.stock } : {}) });
        return true;
      }
      const unitPrice = quote.mode === 'live' ? quote.unitPrice : product.price;
      const total = Math.round(unitPrice * quantity * 10000) / 10000;
      return send(res, 200, {
        ok: true, mode: quote.mode, productId: product.id, quantity,
        unitPrice, total, currency: product.currency,
        priceText: fmtPrice(unitPrice, product.currency), totalText: fmtPrice(total, product.currency),
        displayUnitPrice: product.price, displayPriceText: fmtPrice(product.price, product.currency),
        changed: Number(unitPrice) !== Number(product.price),
        ...(quote.mode === 'live' ? { stock: quote.stock } : {}),
      });
    }

    if (req.method === 'GET' && path === `${SHOP_INTERNAL_PREFIX}/orders/by-user`) {
      const uid = q.get('uid');
      if (!userExists(uid)) { send(res, 403, { ok: false, error: 'user_invalid' }); return true; }
      const limit = Math.min(30, Math.max(1, Math.floor(Number(q.get('limit'))) || 10)); /* loopnight13 floor */
      const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(Number(uid), limit);
      const items = [];
      for (const r of rows) items.push(orderView(r, lang));
      return send(res, 200, { ok: true, items });
    }

    if (req.method === 'GET' && path === `${SHOP_INTERNAL_PREFIX}/order`) {
      // uid 缺省时只放行客人单（user_id NULL）；绑定单仍走归属门。
      const qUid = q.get('uid');
      let row;
      if (qUid == null || qUid === '') {
        row = orderByNo(q.get('orderNo'));
        if (!row || row.user_id != null) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      } else {
        row = ownedOrder(res, { orderNo: q.get('orderNo'), uid: qUid });
        if (!row) return true;
      }
      let fresh = row;
      const product = row.product_id ? getProduct(db, row.product_id) : null;
      if (product?.fulfillment === 'buff') fresh = await refreshBuffOrder(db, cfg, row, fetchImpl);
      return send(res, 200, { ok: true, order: orderView(fresh, lang) });
    }

    if (req.method === 'POST' && path === `${SHOP_INTERNAL_PREFIX}/orders`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      // TG 独立购买（2026-12-11）：uid 缺省＝客人单（user_id NULL；查单
      // 密码＋Stars 付款＋站内发货流与绑定单一致）。uid 给出时仍须是
      // 真实站点用户。网页余额支付仍要求登录/归属（shop.js pay-balance），
      // 本面只放行 TG 网关的客人建单。
      if (body.uid != null && body.uid !== '' && !userExists(body.uid)) { send(res, 403, { ok: false, error: 'user_invalid' }); return true; }
      if (body.tgUserId == null || String(body.tgUserId).trim() === '') { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      // Mirror of POST /buy/:id (shop.js shopRoutes): same checks, same order of failure.
      const product = getProduct(db, body.productId);
      if (!product || product.status !== 'on') { send(res, 400, { ok: false, error: 'not_found' }); return true; }
      const spec = product.fulfillment === 'buff' ? BUFF_PRODUCT_FIELDS : parseFieldSpec(product.required_fields);
      const v = validateFieldValues(spec, body.fields || {});
      if (!v.ok) { send(res, 400, { ok: false, error: v.error, field: v.field }); return true; }
      let quantity;
      if (product.fulfillment === 'buff') {
        quantity = buffQuantity(v.values);
        if (!quantity) { send(res, 400, { ok: false, error: 'buff_quantity' }); return true; }
      } else {
        quantity = Number(body.quantity || 1);
        if (!Number.isInteger(quantity) || quantity < 1 || quantity > stockCap(product)) {
          send(res, 400, { ok: false, error: 'bad_quantity' }); return true;
        }
      }
      // Realtime price enforcement (2026-11-20): a pull-priced product is re-quoted at THIS
      // moment, not from the shelf snapshot. Quote unobtainable → 409, no order is born (never
      // sell through a risen cost on a stale price). The gateway passes the unit price its
      // confirm screen showed as expectedUnitPrice; if the fresh price has moved again since,
      // the create is refused with 409 price_changed + the newest price, so a buyer only ever
      // pays a price they actually saw confirmed. Manual-priced products skip quoting entirely.
      let unitPrice = null;
      const quote = await livePriceQuote(db, cfg, product, { quantity, fetchImpl });
      if (quote.mode === 'live') {
        if (!quote.ok) {
          send(res, 409, { ok: false, error: quote.error === 'quote_no_stock' ? 'live_no_stock' : 'price_unavailable', ...(quote.stock != null ? { stock: quote.stock } : {}) });
          return true;
        }
        const expected = body.expectedUnitPrice != null ? Number(body.expectedUnitPrice) : null;
        if (expected != null && (!Number.isFinite(expected) || Math.abs(expected - quote.unitPrice) > 0.001)) {
          send(res, 409, { ok: false, error: 'price_changed', unitPrice: quote.unitPrice, priceText: fmtPrice(quote.unitPrice, product.currency) });
          return true;
        }
        unitPrice = quote.unitPrice;
      }
      const lookupPassword = String(randomInt(0, 1000000)).padStart(6, '0');
      const order = createOrder(db, cfg, {
        product, quantity, fieldValues: v.values, lookupPassword, userId: (body.uid != null && body.uid !== '' ? Number(body.uid) : null),
        ...(unitPrice != null ? { unitPrice } : {}),
      });
      audit(db, `tg:${body.tgUserId || ''}`, 'shop_order_create_tg', `${order.order_no} product=${product.id} qty=${quantity}${unitPrice != null ? ` quoted=${unitPrice}` : ''}`);
      const viewLang = String(body.lang || lang);
      return send(res, 200, {
        ok: true,
        order: orderView(order, viewLang),
        lookupPassword,
        pay: paymentInfo(db, cfg),
        note: paymentNote(db, cfg, viewLang),
      });
    }

    // Stars payment landing (contract: store-stars-payment-report-2026-11-19 section 3). The gateway
    // calls this after a verified successful_payment. The payment facts are claimed onto the order
    // with ONE conditional update (still pending_payment + never marked) so the advance below can
    // run at most once per order: a replay with the same Telegram charge id is a 200 alreadyPaid
    // no-op, a different charge id on a marked order is a 409, and an order that left pending_payment
    // unmarked (cancelled, or HQ confirmed it first) is a 409 not_payable — HQ's manual confirm and
    // this endpoint race on the same single transition, whoever lands first owns the advance.
    if (req.method === 'POST' && path === `${SHOP_INTERNAL_PREFIX}/orders/mark-paid`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_request' }); return true; }
      const orderNo = String(body.orderNo || '').trim();
      const chargeId = String(body.telegramChargeId || '').trim();
      const amountStars = body.amountStars;
      if (!orderNo || body.channel !== 'stars' || !chargeId
        || !Number.isInteger(amountStars) || amountStars <= 0) {
        send(res, 400, { ok: false, error: 'bad_request' }); return true;
      }
      const viewLang = String(body.lang || lang);
      const row = orderByNo(orderNo);
      if (!row) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      if (row.pay_charge_id) {
        if (row.pay_charge_id === chargeId) {
          /* loop111: claimed-but-pending = first delivery died before
             the advance; replay resumes it (amount must still match
             the claimed Stars figure). */
          if (row.pay_amount_stars != null && Number(row.pay_amount_stars) !== amountStars) {
            send(res, 409, { ok: false, error: 'amount_mismatch' }); return true;
          }
          if (row.status === 'pending_payment') {
            const advanced = await confirmOrderPaid(db, cfg, row, { fetchImpl, actor: 'internal:stars' });
            return send(res, 200, { ok: true, order: orderView(advanced, viewLang), resumed: true });
          }
          return send(res, 200, { ok: true, order: orderView(row, viewLang), alreadyPaid: true });
        }
        send(res, 409, { ok: false, error: 'already_paid' }); return true;
      }
      if (row.status !== 'pending_payment') { send(res, 409, { ok: false, error: 'not_payable' }); return true; }
      const claim = db.prepare(`UPDATE orders SET pay_channel = 'stars', pay_charge_id = ?, pay_amount_stars = ?, updated_at = ?
        WHERE id = ? AND pay_charge_id IS NULL AND status = 'pending_payment'`)
        .run(chargeId, amountStars, Date.now(), row.id);
      if (!claim.changes) {
        // Lost a concurrent race: re-read and answer from the winner's facts.
        const fresh = orderByNo(orderNo);
        if (fresh?.pay_charge_id === chargeId) {
          return send(res, 200, { ok: true, order: orderView(fresh, viewLang), alreadyPaid: true });
        }
        if (fresh?.pay_charge_id) { send(res, 409, { ok: false, error: 'already_paid' }); return true; }
        send(res, 409, { ok: false, error: 'not_payable' }); return true;
      }
      audit(db, 'internal:stars', 'order_mark_paid_stars', `${orderNo} charge=${chargeId} stars=${amountStars}`);
      const marked = orderByNo(orderNo);
      const advanced = await confirmOrderPaid(db, cfg, marked, { fetchImpl, actor: 'internal:stars' });
      return send(res, 200, { ok: true, order: orderView(advanced, viewLang) });
    }

    // loopcont2: cart group view + Stars group landing (store bot).
    if (req.method === 'GET' && path === `${SHOP_INTERNAL_PREFIX}/cart`) {
      const group = String(q.get('group') || '');
      const rows = cartOrdersOf(db, group);
      if (!rows.length) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
      const uid = q.get('uid');
      if (uid == null || uid === '' || rows.some((r) => Number(r.user_id) !== Number(uid))) {
        send(res, 404, { ok: false, error: 'not_found' }); return true;
      }
      const total = Math.round(rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 10000) / 10000;
      return send(res, 200, {
        ok: true, group, total, currency: rows[0].currency, totalText: fmtPrice(total, rows[0].currency),
        allPending: rows.every((r) => r.status === 'pending_payment' && !r.pay_charge_id),
        items: rows.map((r) => orderView(r, lang)),
      });
    }

    if (req.method === 'POST' && path === `${SHOP_INTERNAL_PREFIX}/cart/mark-paid`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_request' }); return true; }
      const group = String(body.group || '').trim();
      const chargeId = String(body.telegramChargeId || '').trim();
      const amountStars = body.amountStars;
      if (!group || body.channel !== 'stars' || !chargeId || !Number.isInteger(amountStars) || amountStars <= 0) {
        send(res, 400, { ok: false, error: 'bad_request' }); return true;
      }
      const r = await markCartGroupPaid(db, cfg, group, {
        channel: 'stars', paymentId: chargeId, amountStars, fetchImpl, actor: 'internal:stars-cart',
      });
      if (!r.ok) { send(res, 404, { ok: false, error: r.error }); return true; }
      if (r.conflicts.length) audit(db, 'internal:stars-cart', 'cart_paid_conflicts', `${group} charge=${chargeId} conflicts=${r.conflicts.join(',')}`);
      return send(res, 200, {
        ok: true, group, granted: r.granted, alreadyPaid: r.alreadyPaid,
        conflicts: r.conflicts, notPayable: r.notPayable,
        items: r.orders.map((o) => orderView(o, String(body.lang || lang))),
      });
    }

    if (req.method === 'POST' && path === `${SHOP_INTERNAL_PREFIX}/lookup`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      const row = passwordGate(res, { orderNo: body.orderNo, password: body.password, tgUserId: body.tgUserId });
      if (!row) return true;
      let fresh = row;
      const product = row.product_id ? getProduct(db, row.product_id) : null;
      if (product?.fulfillment === 'buff') fresh = await refreshBuffOrder(db, cfg, row, fetchImpl);
      return send(res, 200, { ok: true, order: orderView(fresh, String(body.lang || lang)) });
    }

    if (req.method === 'POST' && path === `${SHOP_INTERNAL_PREFIX}/after-sale`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      let row = null;
      if (body.uid) row = ownedOrder(res, { orderNo: body.orderNo, uid: body.uid });
      else row = passwordGate(res, { orderNo: body.orderNo, password: body.password, tgUserId: body.tgUserId });
      if (!row) return true;
      // Mirror of POST /order/after-sale: eligibility re-judged server-side by afterSaleKinds.
      const product = row.product_id ? getProduct(db, row.product_id) : null;
      const kinds = afterSaleKinds(db, row, product);
      const chosen = kinds.find((k) => k.kind === String(body.kind || ''));
      if (!chosen) { send(res, 400, { ok: false, error: 'kind_ineligible' }); return true; }
      const addr = String(body.refundAddress || '').trim();
      /* loop158: TG reason has no maxlength; over 1000 it was
         sliced in openAfterSale and answered ok. Refuse. */
      if ((chosen.needsAddress || addr) && !validRefundAddress(addr)) { send(res, 400, { ok: false, error: 'address_required' }); return true; } /* loopcont14 */
      if (String(body.reason || '').length > 1000) { send(res, 400, { ok: false, error: 'reason_too_long' }); return true; }
      const as = openAfterSale(db, row, {
        kind: chosen.kind, origin: 'buyer',
        reason: String(body.reason || ''), refundAddress: addr,
      });
      audit(db, `tg:${body.tgUserId || ''}`, 'after_sale_request', `${row.order_no} kind=${as.kind} as#${as.id} via=tg`);
      const fresh = orderByNo(row.order_no);
      return send(res, 200, { ok: true, order: orderView(fresh, String(body.lang || lang)), afterSaleId: as.id });
    }

    if (req.method === 'POST' && path === `${SHOP_INTERNAL_PREFIX}/cancel`) {
      const body = await readBody(req);
      if (!body) { send(res, 400, { ok: false, error: 'bad_body' }); return true; }
      let row = null;
      if (body.uid) row = ownedOrder(res, { orderNo: body.orderNo, uid: body.uid });
      else row = passwordGate(res, { orderNo: body.orderNo, password: body.password, tgUserId: body.tgUserId });
      if (!row) return true;
      // Mirror of POST /order/cancel-order: only an unpaid order with no open case cancels.
      // loopfix7: pay_charge_id claimed = paid mid-fulfillment, not cancellable.
      if (row.status !== 'pending_payment' || row.pay_charge_id || getOpenAfterSale(db, row.id)) {
        send(res, 400, { ok: false, error: 'not_cancellable' }); return true;
      }
      setOrderStatus(db, row.id, 'cancelled');
      audit(db, `tg:${body.tgUserId || ''}`, 'order_cancel_buyer', `${row.order_no} via=tg`);
      const fresh = orderByNo(row.order_no);
      return send(res, 200, { ok: true, order: orderView(fresh, String(body.lang || lang)) });
    }

    send(res, 404, { ok: false, error: 'not_found' });
    return true;
  }

  return handle;
}
