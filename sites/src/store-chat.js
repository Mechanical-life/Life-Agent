// Conversational store face (T-173 batch 3; design conversational-
// store-design-2026-12-01 sections 1-3 + 7): the web chat's store
// drawer, the /shop /buy /orders commands' session faces, and the
// `$` product-reference segments pinned at run admission.
//
// Single-source discipline: the product/order VIEWS and the catalog
// SEARCH live here and are shared verbatim with the shop internal
// face (src/shop-internal.js — the Telegram gateway's data source),
// so the web drawer, the AI tool and both TG bots all read one
// catalog with one set of commercial facts. Prices, stock and
// eligibility come only from shop.js functions; order creation runs
// the internal face's exact validation chain (fields -> quantity ->
// live re-quote -> createOrder) and payment advances only through
// shop.js's own paths (payOrderWithBalance / confirmOrderPaid) —
// this module assembles and routes, it computes nothing commercial
// itself and never writes a ledger row.
//
// The conversation store surface is NOT gated by reviewHide (the
// public store pages stay hidden; a signed-in conversation is the
// product surface, the same boundary the internal face and the
// plugin market drawer already observe) and carries NO feature
// switch (the user's standing rule: functions are always on, the
// entry is the command symbol).
import { randomBytes, randomInt, createHash } from 'node:crypto';
import { foldSearch } from './search-fold.js'; /* loopnight63 */
import { audit } from './db.js';
import { pick } from './i18n.js';
import { siteSubject } from './billing.js';
import { walletState, WALLET_SPEND_SINGLE_CAP_CENTS, centsToUsd, usdToCents } from './wallet.js';
import {
  listProducts, getProduct, productCopy, productSources, parseFieldSpec, validateFieldValues,
  createOrder, payOrderWithBalance, livePriceQuote, stockCap, freshStock, fmtPrice, orderAxes,
  getOpenAfterSale, listAfterSales, warrantyDaysOf, parseBuffDetail, paymentInfo, paymentNote,
  setOrderStatus, buffQuantity, afterSaleKinds, BUFF_PRODUCT_FIELDS,
} from './shop.js';
const fmtC99 = (cents) => { if (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim())) return '—'; const n = Number(cents); if (!Number.isFinite(n)) return '—'; const r = Math.round(n); return `${r < 0 ? '-' : ''}$${(Math.abs(r) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }; /* loop103: grouped like shop/plugin (was $1234567.89); unknown != $0.00; -0.4c != -$0.00 */
import { providerName, PROVIDER_DOT_COLORS } from './shop-providers.js';
import { resolveProductImage } from './product-image.js';
import { upstreamConfigured } from './upstream.js';
import { shopQueryTokens, shopSearchScore, shopLangKey } from './shop-search.js';
import { getSearchKeysMap } from './shop-search-keys.js';
import { nowPaymentsEnabled, createNowPaymentsInvoice } from './nowpayments.js';
import { capMap } from './client-ip.js'; /* loopnight17 */
import { waffoStoreCheckoutEnabled, createWaffoStoreCheckout, WAFFO_STORE_MIN_USD, WAFFO_STORE_METHODS, WAFFO_WECHAT_MAX_USD } from './waffo.js';
import { truncateChars } from './name-clean.js'; /* loopnight29 */

export const STORE_BOT_USERNAME = 'storehubapp';
const SEGMENT_TASK_MAX_CHARS = 2000;
/* loop142: bidi/zero-width ride the same strip as composer
   segments (loopnight31/141) — a $ task is shown on confirm
   surfaces too. ZWJ/ZWNJ stay so emoji sequences survive. */
const CONTROL_STRIP = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;
const PRODUCT_SEGMENT_SCAN_MAX = 256; /* loop142: mirror composer scan bound */

/* ---------- shared views (the internal face renders these too) ---------- */

export function shopBadgeOf(db, product, sources) {
  if (product.source !== 'api') return null;
  const primary = sources.find((s) => s.role === 'primary') || sources[0];
  const provider = primary?.provider || product.upstream_provider || 'tunvn';
  const name = providerName(provider);
  if (!name) return null;
  return { provider, name, dot: PROVIDER_DOT_COLORS[provider] || '#888' };
}

export function shopProductView(db, cfg, product, lang, { detail = false } = {}) {
  const copy = productCopy(db, product, lang);
  const sources = productSources(db, product);
  const isBuff = product.fulfillment === 'buff';
  const soldOut = freshStock(product) === 0;
  const blocked = (isBuff && !upstreamConfigured(db, cfg)) || soldOut;
  const spec = isBuff ? BUFF_PRODUCT_FIELDS : parseFieldSpec(product.required_fields);
  const view = {
    id: product.id,
    name: copy.name,
    description: copy.description,
    price: product.price,
    currency: product.currency,
    priceText: fmtPrice(product.price, product.currency),
    category: product.category || '',
    fulfillment: product.fulfillment,
    isBuff,
    stock: freshStock(product),
    soldOut,
    purchasable: !blocked,
    stockCap: stockCap(product),
    warrantyDays: warrantyDaysOf(product),
    badge: shopBadgeOf(db, product, sources),
    sources: sources.map((s) => ({
      provider: s.provider,
      name: providerName(s.provider) || s.provider,
      dot: PROVIDER_DOT_COLORS[s.provider] || '#888',
      role: s.role,
    })),
    fields: spec.map((f) => ({ name: f.name, label: f.label, type: f.type, required: Boolean(f.required) })),
    image: (() => { const im = resolveProductImage(product); return { src: im.src || '', kind: im.kind || '', letter: im.letter || '', brand: im.brand || '' }; })(),
  };
  if (detail) { view.howToUse = copy.howToUse; view.afterSaleNote = copy.afterSaleNote; }
  return view;
}

export function shopOrderView(db, cfg, row, lang) {
  const product = row.product_id ? getProduct(db, row.product_id) : null;
  const c = pick('shop', lang);
  const axes = orderAxes(row.status);
  // Stars-paid orders (mark-paid landed pay_channel='stars') present the payment axis as
  // "Stars 已付" wherever the axis would otherwise say merely "Paid" — the single presentation
  // point for both bots' order cards and the AI order-facts segment (they all read this view).
  const payKey = row.pay_channel === 'stars' && axes.pay === 'axPaid' ? 'axPaidStars' : axes.pay;
  const open = getOpenAfterSale(db, row.id);
  const history = listAfterSales(db, row.id);
  const wDays = warrantyDaysOf({ warranty_info: row.warranty_snapshot });
  const view = {
    orderNo: row.order_no,
    productId: row.product_id,
    productName: row.product_name,
    quantity: row.quantity,
    amount: row.amount,
    currency: row.currency,
    amountText: fmtPrice(row.amount, row.currency),
    status: row.status,
    statusLabel: (c.status && c.status[row.status]) || row.status,
    axes: { pay: c[payKey] || c[axes.pay] || axes.pay, fulfill: c[axes.fulfill] || axes.fulfill },
    isBuff: product?.fulfillment === 'buff',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    badge: product ? shopBadgeOf(db, product, productSources(db, product)) : null,
    deliveryItems: ['shipped', 'completed'].includes(row.status) && row.delivery_items ? String(row.delivery_items) : null,
    buffRows: product?.fulfillment === 'buff'
      ? parseBuffDetail(row.fulfill_detail).map((r) => ({ inviteCode: r.invite_code || '', quantityB: r.quantity_b ?? null, status: r.status || '' }))
      : [],
    warrantyDays: wDays,
    warrantyUntil: wDays && wDays > 0 && ['shipped', 'completed'].includes(row.status)
      ? Number(row.updated_at || row.created_at) + wDays * 86400000 : null,
    pay: row.status === 'pending_payment' ? paymentInfo(db, cfg) : null,
    payNote: row.status === 'pending_payment' ? paymentNote(db, cfg, lang) : null,
    afterSale: {
      open: open ? { id: open.id, kind: open.kind, status: open.status } : null,
      kinds: product ? afterSaleKinds(db, row, product) : [],
      history: history.map((h) => ({ id: h.id, kind: h.kind, status: h.status, createdAt: h.created_at })),
    },
    canCancel: row.status === 'pending_payment' && !row.pay_charge_id && !open, /* loopcont24: claimed-paid offered a cancel that always failed */
  };
  return view;
}

/* ---------- catalog search (one matcher for every surface) ---------- */

// The catalog query the internal face has always run, lifted
// verbatim: category is an exact filter; a needle is matched
// human-style (filler-stripped tokens; full hits demand EVERY token,
// name hits rank above description hits, keyword-corpus hits rank
// last — batch 1's tier discipline; T-203 adds one narrow partial
// tier for CJK compounds whose parts hit, scored in shop-search.js);
// a needle with no searchable character at all is
// BROWSE intent, never a literal substring hunt (T-182). `lang` may
// be null (a lang-less caller): the tokenizer then falls back to the
// union of all filler tables, while copy still renders in `lang`.
export function catalogSearch(db, { q = '', category = '', lang = 'zh', hasLang = true } = {}) {
  let rows = listProducts(db, { onSaleOnly: true });
  if (category) rows = rows.filter((p) => (p.category || '') === category);
  const needle = String(q || '').trim().toLowerCase();
  if (needle) {
    const tokens = shopQueryTokens(needle, hasLang ? lang : null);
    const browseOnly = !tokens.length && !/[\p{L}\p{N}]/u.test(needle);
    if (browseOnly) {
      // rows stay unfiltered (on-sale only, catalog order).
    } else if (tokens.length) {
      // T-203: the corpus is deliberately language-wide. Callers include the
      // framework shop tool, which always passes lang=en — a Chinese question
      // must still see the zh key rows and the zh product name, or whole
      // compounds （学生开发包） can never match. Scoring (shopSearchScore):
      // full AND tiers as before, plus the narrow CJK partial tier beneath.
      const keysMap = getSearchKeysMap(db, rows.map((p) => p.id), [shopLangKey(lang) || 'zh', 'zh', 'en']);
      const scored = [];
      for (const p of rows) {
        const copy = productCopy(db, p, lang);
        const zhCopy = lang === 'zh' ? copy : productCopy(db, p, 'zh');
        const enCopy = lang === 'en' ? copy : productCopy(db, p, 'en');
        const nameText = `${copy.name} ${p.name} ${zhCopy.name} ${enCopy.name}`;
        const descText = `${copy.description} ${zhCopy.description}`;
        const score = shopSearchScore(tokens, nameText, descText, keysMap.get(p.id) || '');
        if (score > 0) scored.push({ p, score });
      }
      scored.sort((a, b) => b.score - a.score); // stable: catalog order kept within a score
      rows = scored.map((s) => s.p);
    } else {
      rows = rows.filter((p) => {
        const copy = productCopy(db, p, lang);
        return foldSearch(`${copy.name} ${p.name} ${copy.description}`).includes(foldSearch(needle)); /* loopnight63 */
      });
    }
  }
  /* loop132: category chips were computed from the whole catalog,
     so under a search query they promised categories with zero
     matches — tapping one landed on an empty list. Facets now
     reflect the query result (before the category filter itself,
     so switching chips still works); no query = whole catalog. */
  const cats132 = new Set();
  const facetBase132 = category ? catalogSearch(db, { q, lang, hasLang }).rows : rows;
  for (const p of facetBase132) if (p.category) cats132.add(p.category);
  return { rows, categoriesPresent: cats132 };
}

/* ---------- drawer faces (session side) ---------- */

// The balance leg exists only where the W2 engine can run it: a
// still-unpaid order in a balance-supported currency. The flag is
// presentation only — payStoreOrderWithBalance re-judges ownership
// and the engine re-judges everything else at payment time.
function withBalanceFlag(view, row) {
  view.canPayBalance = view.status === 'pending_payment' && !row.pay_charge_id && (row.currency === 'USD' || row.currency === 'USDT'); /* loopcont24 */
  return view;
}

// The card leg's visibility (T-195): the Waffo store checkout must be
// configured, the order still unpaid, in a card-supported currency and
// at or above Waffo's $1.00 product floor — under $1 the leg simply
// does not exist on the card (the other legs are unaffected).
// Presentation only: payStoreOrderWithCard re-judges everything.
function withCardFlag(view, row, cfg) {
  const cur = String(row.currency || '').toUpperCase();
  view.cardEnabled = Boolean(cfg) && waffoStoreCheckoutEnabled(cfg);
  view.cardMinUsd = WAFFO_STORE_MIN_USD;
  view.cardBelowMinimum = view.cardEnabled
    && view.status === 'pending_payment' && !row.pay_charge_id
    && (cur === 'USD' || cur === 'USDT')
    && !(Number(row.amount) >= WAFFO_STORE_MIN_USD);
  view.canPayCard = view.cardEnabled
    && view.status === 'pending_payment' && !row.pay_charge_id
    && (cur === 'USD' || cur === 'USDT')
    && Number(row.amount) >= WAFFO_STORE_MIN_USD;
  // WeChat Pay / Alipay ride the SAME Waffo one-time store checkout
  // (includePaymentMethods whitelist) and the SAME signed webhook
  // landing as card — no second channel, no second callback.
  // WeChat hides above its $420 USD channel limit (Waffo would hide
  // it on the hosted page; the entry must not promise it either).
  view.canPayAlipay = view.canPayCard;
  view.canPayWechat = view.canPayCard && Number(row.amount) <= WAFFO_WECHAT_MAX_USD;
  view.wechatMaxUsd = WAFFO_WECHAT_MAX_USD;
  // T-221: the crypto leg's visibility rides the same helper (every
  // order view passes through here). The order card used to print the
  // "crypto payment is not available yet" note UNCONDITIONALLY — a
  // leftover from before T-205 wired the NOWPayments store leg — so a
  // live leg advertised itself as dead. canPayCrypto mirrors the
  // draft leg's gating exactly (configured + unpaid + unclaimed +
  // USD/USDT); cryptoEnabled separates "not configured at all" (the
  // honest off-note) from "configured but this order cannot use it"
  // (no note — the other legs speak for themselves).
  view.cryptoEnabled = Boolean(cfg) && nowPaymentsEnabled(cfg);
  view.canPayCrypto = view.cryptoEnabled
    && view.status === 'pending_payment' && !row.pay_charge_id
    && (cur === 'USD' || cur === 'USDT');
  return view;
}

export function storeCatalogFor(env, { q = '', category = '', page = 1, pageSize = 10 } = {}) {
  const { db, cfg, lang } = env;
  const { rows, categoriesPresent } = catalogSearch(db, { q, category, lang });
  const total = rows.length;
  const size = Math.min(50, Math.max(1, Math.floor(Number(pageSize)) || 10)); /* loopnight13 floor */
  const pg = Math.min(1000000, Math.max(1, Math.floor(Number(page)) || 1)); /* loopnight13 floor/clamp */
  const cats = pick('shop', lang).cats || {};
  return {
    ok: true,
    total, page: pg, pageSize: size,
    categories: [...categoriesPresent].map((id) => ({ id, label: cats[id] || id })),
    items: rows.slice((pg - 1) * size, pg * size).map((p) => shopProductView(db, cfg, p, lang)),
    cryptoEnabled: nowPaymentsEnabled(cfg),
  };
}

export function storeProductFor(env, productId) {
  const product = getProduct(env.db, Number(productId));
  if (!product || product.status !== 'on') return null;
  return shopProductView(env.db, env.cfg, product, env.lang, { detail: true });
}

// Live quote, mirroring the internal face's /quote contract: a live
// quote that cannot be had is an error, never a stale-price sale.
export async function storeQuoteFor(env, productId, quantity) {
  const { db, cfg } = env;
  const product = getProduct(db, Number(productId));
  if (!product || product.status !== 'on') return { ok: false, error: 'not_found' };
  const qty = Math.min(100, Math.max(1, Math.floor(Number(quantity || 1)) || 1)); /* loopnight29 */
  const quote = await livePriceQuote(db, cfg, product, { quantity: qty, fetchImpl: env.fetchImpl });
  if (quote.mode === 'live' && !quote.ok) {
    return { ok: false, error: quote.error === 'quote_no_stock' ? 'live_no_stock' : 'price_unavailable', ...(quote.stock != null ? { stock: quote.stock } : {}) };
  }
  const unitPrice = quote.mode === 'live' ? quote.unitPrice : product.price;
  const total = Math.round(unitPrice * qty * 10000) / 10000;
  return {
    ok: true, mode: quote.mode, productId: product.id, quantity: qty,
    unitPrice, total, currency: product.currency,
    priceText: fmtPrice(unitPrice, product.currency), totalText: fmtPrice(total, product.currency),
    displayUnitPrice: product.price, displayPriceText: fmtPrice(product.price, product.currency),
    changed: Number(unitPrice) !== Number(product.price),
    ...(quote.mode === 'live' ? { stock: quote.stock } : {}),
  };
}

// Web order creation: the internal face's POST /orders chain with
// the session uid as the buyer (no password gate — the signed-in
// account IS the identity; the generated lookup password is still
// returned ONCE so the buyer can use the store/TG lookup faces).
export async function createStoreOrder(env, userId, { productId, quantity, fields, expectedUnitPrice } = {}) {
  const { db, cfg, lang } = env;
  const product = getProduct(db, Number(productId));
  if (!product || product.status !== 'on') return { ok: false, error: 'not_found' };
  const spec = product.fulfillment === 'buff' ? BUFF_PRODUCT_FIELDS : parseFieldSpec(product.required_fields);
  const v = validateFieldValues(spec, fields || {});
  if (!v.ok) return { ok: false, error: v.error, field: v.field };
  let qty;
  if (product.fulfillment === 'buff') {
    qty = buffQuantity(v.values);
    if (!qty) return { ok: false, error: 'buff_quantity' };
  } else {
    qty = Number(quantity || 1);
    if (!Number.isInteger(qty) || qty < 1 || qty > stockCap(product)) {
      return { ok: false, error: 'bad_quantity' };
    }
  }
  let unitPrice = null;
  const quote = await livePriceQuote(db, cfg, product, { quantity: qty, fetchImpl: env.fetchImpl });
  /* loopnight29: expectedUnitPrice was only honoured for live-quoted
     products — a static price that moved between the confirm card
     and the order silently charged the new price. */
  const expected = expectedUnitPrice != null ? Number(expectedUnitPrice) : null;
  if (quote.mode === 'live') {
    if (!quote.ok) {
      return { ok: false, error: quote.error === 'quote_no_stock' ? 'live_no_stock' : 'price_unavailable', ...(quote.stock != null ? { stock: quote.stock } : {}) };
    }
    if (expected != null && (!Number.isFinite(expected) || Math.abs(expected - quote.unitPrice) > 0.001)) {
      return { ok: false, error: 'price_changed', unitPrice: quote.unitPrice, priceText: fmtPrice(quote.unitPrice, product.currency) };
    }
    unitPrice = quote.unitPrice;
  } else if (expected != null && (!Number.isFinite(expected) || Math.abs(expected - Number(product.price)) > 0.001)) {
    return { ok: false, error: 'price_changed', unitPrice: Number(product.price), priceText: fmtPrice(product.price, product.currency) };
  }
  const lookupPassword = String(randomInt(0, 1000000)).padStart(6, '0');
  const order = createOrder(db, cfg, {
    product, quantity: qty, fieldValues: v.values, lookupPassword, userId: Number(userId),
    ...(unitPrice != null ? { unitPrice } : {}),
  });
  audit(db, `user:${userId}`, 'shop_order_create_web', `${order.order_no} product=${product.id} qty=${qty}${unitPrice != null ? ` quoted=${unitPrice}` : ''}`);
  return { ok: true, order: withCardFlag(withBalanceFlag(shopOrderView(db, cfg, order, lang), order), order, cfg), lookupPassword };
}

export function storeOrdersFor(env, userId, { limit = 10, offset = 0 } = {}) {
  const { db, cfg, lang } = env;
  const lim = Math.min(30, Math.max(1, Math.floor(Number(limit)) || 10)); /* loopnight13 floor */
  const off = Math.min(100000, Math.max(0, Math.floor(Number(offset)) || 0)); /* loopnight92 */
  const total = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE user_id = ?').get(Number(userId)).n;
  const rows = db.prepare('SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ? OFFSET ?').all(Number(userId), lim, off);
  return { ok: true, total, items: rows.map((r) => withCardFlag(withBalanceFlag(shopOrderView(db, cfg, r, lang), r), r, cfg)), cryptoEnabled: nowPaymentsEnabled(cfg) };
}

/* simfix1 B5: single-order JSON face (the orders list already
   existed; GET one order fell through to the HTML 404). Ownership
   is judged exactly like the payment legs. */
export function storeOrderFor(env, userId, orderNo) {
  const { db, cfg, lang } = env;
  const row = ownedOrderRow(db, userId, orderNo);
  if (!row) return null;
  return withCardFlag(withBalanceFlag(shopOrderView(db, cfg, row, lang), row), row, cfg);
}

function ownedOrderRow(db, userId, orderNo) {
  const row = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(String(orderNo || '').trim());
  if (!row || Number(row.user_id) !== Number(userId)) return null;
  return row;
}

// Balance payment for one of the caller's own pending orders — the
// W2 engine path (claim -> wallet spend -> confirmOrderPaid), with
// ownership judged here before the engine ever sees the order.
export async function payStoreOrderWithBalance(env, userId, orderNo) {
  const { db, cfg, lang } = env;
  const row = ownedOrderRow(db, userId, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  const paid = await payOrderWithBalance(db, cfg, row, { fetchImpl: env.fetchImpl, actor: `store-chat:user:${userId}` });
  if (!paid.ok) return { ok: false, error: paid.error, order: withCardFlag(withBalanceFlag(shopOrderView(db, cfg, row, lang), row), row, cfg) };
  return { ok: true, order: withCardFlag(withBalanceFlag(shopOrderView(db, cfg, paid.order, lang), paid.order), paid.order, cfg), balanceCents: paid.balanceCents };
}

// Card payment for one of the caller's own pending orders (T-195):
// point-and-go — this creates the Waffo checkout session for the
// order's frozen amount and hands back the hosted checkout URL; the
// client opens it directly (no intermediate payment page, no second
// choice). NOTHING is granted here: the order advances only when the
// signed webhook's order.completed lands (see waffo.js). The success
// URL is display-only, exactly like the subscription leg's.
const WAFFO_LANG = { zh: 'zh-Hans', tw: 'zh-Hant-TW', /* loopcont24: site lang is 'tw', the zh-TW key never matched */ ja: 'ja-JP', ko: 'ko-KR',
  es: 'es-MX', pt: 'pt-BR', id: 'id-ID', vi: 'vi-VN', ru: 'ru-RU' };
export async function payStoreOrderWithCard(env, userId, orderNo, paymentMethod = 'card') {
  const { db, cfg, lang } = env;
  const row = ownedOrderRow(db, userId, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  const view = () => withCardFlag(withBalanceFlag(shopOrderView(db, cfg, row, lang), row), row, cfg);
  if (!waffoStoreCheckoutEnabled(cfg)) return { ok: false, error: 'card_unavailable', order: view() };
  if (row.status !== 'pending_payment' || row.pay_charge_id) return { ok: false, error: 'not_payable', order: view() };
  const cur = String(row.currency || '').toUpperCase();
  if (cur !== 'USD' && cur !== 'USDT') return { ok: false, error: 'currency_unsupported', order: view() };
  if (!(Number(row.amount) >= WAFFO_STORE_MIN_USD)) return { ok: false, error: 'below_card_minimum', order: view() };
  const method = WAFFO_STORE_METHODS.includes(paymentMethod) ? paymentMethod : '';
  if (!method) return { ok: false, error: 'bad_payment_method', order: view() };
  if (method === 'wechat' && Number(row.amount) > WAFFO_WECHAT_MAX_USD) {
    return { ok: false, error: 'wechat_over_limit', order: view() };
  }
  const r = await createWaffoStoreCheckout(cfg, {
    orderNo: row.order_no, amountUsd: Number(row.amount), itemName: row.product_name,
    paymentMethod: method, language: WAFFO_LANG[lang] || '',
    // T-221: the return lands on THIS order's page (the subscription
    // leg's discipline) — status and, once fulfilled, the delivery
    // itself, auto-refreshing while in flight. The old target
    // (app.<root>/agent) 404'd: the Mini App host has no /agent, so a
    // buyer who had just paid was dropped on a 404 page.
    successUrl: `https://auth.${cfg.rootDomain}/account/orders/${row.order_no}`,
  }, env.fetchImpl);
  if (!r.ok) return { ok: false, error: r.error, order: view() };
  /* loopcont7 concurrency: the checkout mint awaited the provider — in
     that window the order may have been paid by balance/Stars/webhook
     (double-tap across pay buttons). Handing back a live checkout URL
     for a paid order invites a second payment; re-judge and withhold. */
  const freshCard = ownedOrderRow(db, userId, orderNo);
  if (!freshCard || freshCard.status !== 'pending_payment' || freshCard.pay_charge_id) {
    audit(db, `store-chat:user:${userId}`, 'order_checkout_withheld_paid_meanwhile', `${row.order_no} method=${method} status=${freshCard?.status || 'gone'}`);
    return { ok: false, error: 'not_payable', order: freshCard ? withCardFlag(withBalanceFlag(shopOrderView(db, cfg, freshCard, lang), freshCard), freshCard, cfg) : view() };
  }
  audit(db, `store-chat:user:${userId}`, 'order_card_checkout_created', `${row.order_no} $${Number(row.amount).toFixed(2)} method=${method}`);
  return {
    ok: true, checkoutUrl: r.checkoutUrl, paymentMethod: method, order: view(),
    productName: row.product_name, amountText: fmtPrice(row.amount, row.currency),
  };
}

// Crypto payment for one of the caller's own pending orders (T-221:
// the order-card twin of the #商店 draft crypto leg, T-205). Mints the
// NOWPayments invoice for the order's frozen amount; NOTHING is
// granted here — the order advances only when the signed IPN's
// finished event lands in markShopOrderPaidNowPayments, the same
// single gate the draft leg uses. Success/cancel land on the order's
// own page, like the card leg.
export async function payStoreOrderWithCrypto(env, userId, orderNo) {
  const { db, cfg, lang } = env;
  const row = ownedOrderRow(db, userId, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  const view = () => withCardFlag(withBalanceFlag(shopOrderView(db, cfg, row, lang), row), row, cfg);
  if (!nowPaymentsEnabled(cfg)) return { ok: false, error: 'crypto_unavailable', order: view() };
  if (row.status !== 'pending_payment' || row.pay_charge_id) return { ok: false, error: 'not_payable', order: view() };
  const cur = String(row.currency || '').toUpperCase();
  if (cur !== 'USD' && cur !== 'USDT') return { ok: false, error: 'currency_unsupported', order: view() };
  const orderPage = `https://auth.${cfg.rootDomain}/account/orders/${row.order_no}`;
  const inv = await createNowPaymentsInvoice(cfg, {
    orderNo: row.order_no, amountUsd: Number(row.amount),
    callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
    successUrl: orderPage, cancelUrl: orderPage,
    description: `Bot Work store order ${row.order_no}`,
  }, env.fetchImpl);
  if (!inv.ok) return { ok: false, error: 'invoice_failed', order: view() };
  /* loopcont7: same paid-meanwhile withhold as the card leg above. */
  const freshCrypto = ownedOrderRow(db, userId, orderNo);
  if (!freshCrypto || freshCrypto.status !== 'pending_payment' || freshCrypto.pay_charge_id) {
    audit(db, `store-chat:user:${userId}`, 'order_checkout_withheld_paid_meanwhile', `${row.order_no} method=crypto status=${freshCrypto?.status || 'gone'}`);
    return { ok: false, error: 'not_payable', order: freshCrypto ? withCardFlag(withBalanceFlag(shopOrderView(db, cfg, freshCrypto, lang), freshCrypto), freshCrypto, cfg) : view() };
  }
  audit(db, `store-chat:user:${userId}`, 'order_crypto_invoice_created', `${row.order_no} $${Number(row.amount).toFixed(2)}`);
  return { ok: true, invoiceUrl: inv.invoiceUrl, order: view() };
}

// Buyer cancel, mirroring the internal face's uid path: only an
// unpaid order with no open after-sale case cancels.
export function cancelStoreOrder(env, userId, orderNo) {
  const { db, lang } = env;
  const row = ownedOrderRow(db, userId, orderNo);
  if (!row) return { ok: false, error: 'not_found' };
  // loopfix7: pay_charge_id claimed = paid mid-fulfillment, not cancellable.
  if (row.status !== 'pending_payment' || row.pay_charge_id || getOpenAfterSale(db, row.id)) {
    return { ok: false, error: 'not_cancellable', order: withCardFlag(withBalanceFlag(shopOrderView(db, env.cfg, row, lang), row), row, env.cfg) };
  }
  setOrderStatus(db, row.id, 'cancelled');
  audit(db, `user:${userId}`, 'order_cancel_buyer', `${row.order_no} via=web-chat`);
  const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
  return { ok: true, order: withCardFlag(withBalanceFlag(shopOrderView(db, env.cfg, fresh, lang), fresh), fresh, env.cfg) };
}


/* ---------- loopcont2: cart merged checkout ---------- */
// One checkout for the whole miniapp cart: validate EVERY item first
// (on sale, no required fields — those need the per-product form —
// not buff, in stock, one currency), live-quote each, then create
// all orders in ONE transaction sharing cart_group. Idempotency: a
// client key deterministically names the group, so a double-tap /
// retry returns the same group instead of minting duplicate orders;
// reusing the key with different items is a conflict. Payment is one
// action for the group: balance (prechecked total, then per-order
// wallet spends), Waffo card (one checkout session, webhook lands on
// the group), or Stars in the store bot (deep link cart_<group>).
export function cartGroupView(db, cfg, lang, group) {
  const rows = db.prepare('SELECT * FROM orders WHERE cart_group = ? ORDER BY id ASC').all(String(group));
  if (!rows.length) return null;
  const total = Math.round(rows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0) * 10000) / 10000;
  return {
    group: String(group), total, currency: rows[0].currency,
    totalText: fmtPrice(total, rows[0].currency),
    stars: Math.max(1, Math.ceil(total * 50)),
    allPending: rows.every((r) => r.status === 'pending_payment' && !r.pay_charge_id),
    /* loopcont3: crypto leg visibility for the whole group, mirroring
       the per-order canPayCrypto gating (configured + all pending +
       USD/USDT). */
    cryptoEnabled: Boolean(cfg) && nowPaymentsEnabled(cfg),
    canPayCrypto: Boolean(cfg) && nowPaymentsEnabled(cfg)
      && rows.every((r) => r.status === 'pending_payment' && !r.pay_charge_id)
      && ['USD', 'USDT'].includes(String(rows[0].currency || '').toUpperCase()),
    orders: rows.map((r) => withCardFlag(withBalanceFlag(shopOrderView(db, cfg, r, lang), r), r, cfg)),
  };
}

export async function createCartCheckout(env, userId, { productIds, idempotencyKey, expectedTotal } = {}) {
  const { db, cfg, lang } = env;
  const ids = [...new Set((Array.isArray(productIds) ? productIds : []).map(Number))];
  if (!ids.length || ids.length > 20 || ids.some((id) => !Number.isInteger(id) || id <= 0)) {
    return { ok: false, error: 'bad_cart' };
  }
  const key = String(idempotencyKey || '').trim().slice(0, 128);
  const group = key
    ? 'BWCRT' + createHash('sha256').update(`${userId}:${key}`).digest('hex').slice(0, 20).toUpperCase()
    : 'BWCRT' + randomBytes(10).toString('hex').toUpperCase();
  const existing = db.prepare('SELECT * FROM orders WHERE cart_group = ? ORDER BY id ASC').all(group);
  if (existing.length) {
    const same = existing.length === ids.length && existing.every((r, i) => Number(r.product_id) === ids[i])
      && existing.every((r) => Number(r.user_id) === Number(userId));
    if (!same) return { ok: false, error: 'idempotency_conflict' };
    return { ok: true, duplicate: true, cart: cartGroupView(db, cfg, lang, group) };
  }
  const items = [];
  let currency = null;
  for (const id of ids) {
    const product = getProduct(db, id);
    if (!product || product.status !== 'on') return { ok: false, error: 'not_found', productId: id };
    if (product.fulfillment === 'buff' || parseFieldSpec(product.required_fields).some((f) => f.required)) {
      return { ok: false, error: 'needs_fields', productId: id };
    }
    if (stockCap(product) < 1 || freshStock(product) === 0) return { ok: false, error: 'sold_out', productId: id };
    const cur = String(product.currency || 'USDT').toUpperCase();
    if (currency && cur !== currency) return { ok: false, error: 'mixed_currency', productId: id };
    currency = cur;
    const quote = await livePriceQuote(db, cfg, product, { quantity: 1, fetchImpl: env.fetchImpl });
    if (quote.mode === 'live' && !quote.ok) {
      return { ok: false, error: quote.error === 'quote_no_stock' ? 'sold_out' : 'price_unavailable', productId: id };
    }
    items.push({ product, unitPrice: quote.mode === 'live' ? quote.unitPrice : null });
  }
  const total = Math.round(items.reduce((sum, it) => sum + (it.unitPrice ?? Number(it.product.price) ?? 0), 0) * 10000) / 10000;
  if (expectedTotal != null && Math.abs(Number(expectedTotal) - total) > 0.001) {
    return { ok: false, error: 'price_changed', total, totalText: fmtPrice(total, currency) };
  }
  const lookupPasswords = {};
  db.exec('BEGIN IMMEDIATE');
  try {
    // Re-check inside the write lock: a concurrent retry with the
    // same key must not double-create.
    const raced = db.prepare('SELECT COUNT(*) AS n FROM orders WHERE cart_group = ?').get(group).n;
    if (!raced) {
      for (const it of items) {
        const pw = String(randomInt(0, 1000000)).padStart(6, '0');
        const order = createOrder(db, cfg, {
          product: it.product, quantity: 1, fieldValues: {}, lookupPassword: pw,
          userId: Number(userId), cartGroup: group,
          ...(it.unitPrice != null ? { unitPrice: it.unitPrice } : {}),
        });
        lookupPasswords[order.order_no] = pw;
      }
    }
    db.exec('COMMIT');
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch {}
    throw e;
  }
  audit(db, `user:${userId}`, 'shop_cart_checkout_create', `${group} items=${ids.length} total=${total} ${currency}`);
  return { ok: true, cart: cartGroupView(db, cfg, lang, group), lookupPasswords };
}

function ownedCartRows(db, userId, group) {
  const rows = db.prepare('SELECT * FROM orders WHERE cart_group = ? ORDER BY id ASC').all(String(group || ''));
  if (!rows.length || rows.some((r) => Number(r.user_id) !== Number(userId))) return null;
  return rows;
}

export async function payCartWithBalance(env, userId, group) {
  const { db, cfg, lang } = env;
  const rows = ownedCartRows(db, userId, group);
  if (!rows) return { ok: false, error: 'not_found' };
  const pending = rows.filter((r) => r.status === 'pending_payment' && !r.pay_charge_id);
  if (!pending.length) return { ok: false, error: 'not_payable', cart: cartGroupView(db, cfg, lang, group) };
  if (pending.some((r) => !['USD', 'USDT'].includes(String(r.currency || '').toUpperCase()))) {
    return { ok: false, error: 'currency_unsupported' };
  }
  // Precheck the WHOLE total so a short balance never half-pays a cart.
  const totalCents = pending.reduce((sum, r) => sum + (usdToCents(r.amount) || 0), 0);
  const wst = walletState(db, siteSubject(userId));
  if (wst.balanceCents < totalCents) return { ok: false, error: 'insufficient_balance', cart: cartGroupView(db, cfg, lang, group) };
  let balanceCents = wst.balanceCents;
  for (const row of pending) {
    const paid = await payOrderWithBalance(db, cfg, row, { fetchImpl: env.fetchImpl, actor: `store-cart:user:${userId}` });
    if (!paid.ok) return { ok: false, error: paid.error, cart: cartGroupView(db, cfg, lang, group) };
    balanceCents = paid.balanceCents;
  }
  return { ok: true, cart: cartGroupView(db, cfg, lang, group), balanceCents };
}

export async function payCartWithCard(env, userId, group, paymentMethod = 'card') {
  const { db, cfg, lang } = env;
  const rows = ownedCartRows(db, userId, group);
  if (!rows) return { ok: false, error: 'not_found' };
  const view = cartGroupView(db, cfg, lang, group);
  if (!waffoStoreCheckoutEnabled(cfg)) return { ok: false, error: 'card_unavailable', cart: view };
  if (!view.allPending) return { ok: false, error: 'not_payable', cart: view };
  if (!['USD', 'USDT'].includes(String(view.currency || '').toUpperCase())) return { ok: false, error: 'currency_unsupported', cart: view };
  if (!(view.total >= WAFFO_STORE_MIN_USD)) return { ok: false, error: 'below_card_minimum', cart: view };
  const method = WAFFO_STORE_METHODS.includes(paymentMethod) ? paymentMethod : '';
  if (!method) return { ok: false, error: 'bad_payment_method', cart: view };
  if (method === 'wechat' && view.total > WAFFO_WECHAT_MAX_USD) return { ok: false, error: 'wechat_over_limit', cart: view };
  const r = await createWaffoStoreCheckout(cfg, {
    orderNo: String(group), amountUsd: view.total,
    itemName: rows.map((x) => x.product_name).join(' + ').slice(0, 120),
    paymentMethod: method, language: WAFFO_LANG[lang] || '',
    successUrl: `https://auth.${cfg.rootDomain}/account/orders/${rows[0].order_no}`,
  }, env.fetchImpl);
  if (!r.ok) return { ok: false, error: r.error, cart: view };
  /* loopcont7: paid-meanwhile withhold, cart twin of the order legs. */
  const freshCartCard = cartGroupView(db, cfg, lang, group);
  if (!freshCartCard.allPending) {
    audit(db, `store-cart:user:${userId}`, 'cart_checkout_withheld_paid_meanwhile', `${group} method=${method}`);
    return { ok: false, error: 'not_payable', cart: freshCartCard };
  }
  audit(db, `store-cart:user:${userId}`, 'cart_card_checkout_created', `${group} $${view.total.toFixed(2)} method=${method}`);
  return { ok: true, checkoutUrl: r.checkoutUrl, paymentMethod: method, cart: view };
}

// Crypto payment for a whole cart group (loopcont3): ONE NOWPayments
// invoice for the group total, order_id = the group id (BWCRT…), so
// the signed IPN lands the whole group via markCartGroupPaid (see
// nowpayments.js handleNpCartEvent). Nothing is granted here.
export async function payCartWithCrypto(env, userId, group) {
  const { db, cfg, lang } = env;
  const rows = ownedCartRows(db, userId, group);
  if (!rows) return { ok: false, error: 'not_found' };
  const view = cartGroupView(db, cfg, lang, group);
  if (!nowPaymentsEnabled(cfg)) return { ok: false, error: 'crypto_unavailable', cart: view };
  if (!view.allPending) return { ok: false, error: 'not_payable', cart: view };
  if (!['USD', 'USDT'].includes(String(view.currency || '').toUpperCase())) return { ok: false, error: 'currency_unsupported', cart: view };
  const orderPage = `https://auth.${cfg.rootDomain}/account/orders/${rows[0].order_no}`;
  const inv = await createNowPaymentsInvoice(cfg, {
    orderNo: String(group), amountUsd: view.total,
    callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
    successUrl: orderPage, cancelUrl: orderPage,
    description: `Bot Work store cart ${group} (${rows.length} items)`,
  }, env.fetchImpl);
  if (!inv.ok) return { ok: false, error: 'invoice_failed', cart: view };
  /* loopcont7: paid-meanwhile withhold, cart twin of the order legs. */
  const freshCartCrypto = cartGroupView(db, cfg, lang, group);
  if (!freshCartCrypto.allPending) {
    audit(db, `store-cart:user:${userId}`, 'cart_checkout_withheld_paid_meanwhile', `${group} method=crypto`);
    return { ok: false, error: 'not_payable', cart: freshCartCrypto };
  }
  audit(db, `store-cart:user:${userId}`, 'cart_crypto_invoice_created', `${group} $${view.total.toFixed(2)} items=${rows.length}`);
  return { ok: true, invoiceUrl: inv.invoiceUrl, cart: view };
}

/* ---------- `$` product-reference segments (run admission) ---------- */

// The client sends product references inside composerSegments with
// sigil '$' — a shape the shared @/# sanitizer deliberately does
// not know. The hosted admission layer extracts them HERE, before
// sanitizing, with its own strict validator: targetId must be a
// bare product id, the task is plain text (an empty task is a bare
// reference and stays legal — unlike an @/# order, a reference
// gives context, it does not command anyone).
export function extractProductSegments(raw, opts152) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  /* loop152: opts.max raises the candidate-pool cap for the
     hosted budget allocator (five off-shelf references used to
     crowd an on-shelf sixth out of the pool before the budget
     ever saw it — the loop149 pinned-card principle stopped at
     this slice); opts.indexSink receives source-array indices
     for array-order allocation. Default unchanged: 5. */
  const max152 = opts152 && Number.isFinite(opts152.max)
    ? Math.min(PRODUCT_SEGMENT_SCAN_MAX, Math.max(0, Math.floor(opts152.max)))
    : 5;
  const indexSink152 = opts152 && Array.isArray(opts152.indexSink) ? opts152.indexSink : null;
  /* loop142: bounded scan like the @/# sanitizer (was whole-array);
     targetId must be a canonical product id — a string of digits
     with no leading-zero alias, or an integer number. String()
     coercion used to accept ['123'] / {toString} shapes. Task cap
     counts codepoints (UTF-16 slice halved emoji, could split a
     surrogate pair). */
  const seenProduct149 = new Set(); /* loop149: duplicate reference, see below */
  for (let idx152 = 0; idx152 < Math.min(raw.length, PRODUCT_SEGMENT_SCAN_MAX); idx152++) {
    const item = raw[idx152];
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    if (item.sigil !== '$' && item.sigil !== '＄') continue; /* loop150: fullwidth sigil from a CJK IME, like ＠/＃ */
    const idRaw = item.targetId;
    const id = typeof idRaw === 'string' ? idRaw
      : (typeof idRaw === 'number' && Number.isInteger(idRaw) ? String(idRaw) : '');
    if (!/^(0|[1-9]\d{0,9})$/.test(id)) continue;
    const task = typeof item.task === 'string'
      ? [...item.task.replace(CONTROL_STRIP, '').trim()].slice(0, SEGMENT_TASK_MAX_CHARS).join('')
      : '';
    /* loop149: the same product referenced twice pins byte-identical
       facts and card (the task text already rides the message) —
       five copies crowded a distinct sixth product out of the
       extract cap. Keep the first reference per product. */
    if (seenProduct149.has(id)) continue;
    seenProduct149.add(id);
    out.push({ productId: Number(id), task });
    if (indexSink152) indexSink152.push(idx152); /* loop152 */
    if (out.length >= max152) break;
  }
  return out;
}

/* loop152: budget-allocation effectiveness for a $ reference —
   an off-shelf product pins nothing and spends nothing
   (loop149), so the allocator asks here before cutting. */
export function productSegmentOnShelf152(db, productId) {
  const product = getProduct(db, productId);
  return !!product && product.status === 'on';
}

const FACTS_ZH = (v) => [
  '[商品事实 · 由站点商店服务确定性提供，不是模型推测]',
  `用户在消息中引用了商品「${v.name}」（商品编号 ${v.id}）：`,
  `- 现价：${v.priceText}`,
  `- 库存：${v.soldOut ? '已售罄' : (v.stock == null ? '充足' : `剩 ${v.stock} 件`)}`,
  `- 状态：${v.purchasable ? '可购买' : '暂不可购买'}`,
  v.description ? `- 简介：${String(v.description).slice(0, 200)}` : '',
  '请只基于以上事实谈论这件商品，不要编造价格、库存或优惠。你不能代用户下单：要购买请引导用户点商品卡上的购买按钮，或使用 /buy 命令。',
  '[/商品事实]',
].filter(Boolean).join('\n');

const FACTS_EN = (v) => [
  '[Product facts · provided deterministically by the site store service, not model guesses]',
  `The user referenced the product "${v.name}" (product #${v.id}) in their message:`,
  `- Current price: ${v.priceText}`,
  `- Stock: ${v.soldOut ? 'sold out' : (v.stock == null ? 'available' : `${v.stock} left`)}`,
  `- Status: ${v.purchasable ? 'purchasable' : 'not purchasable right now'}`,
  v.description ? `- Summary: ${String(v.description).slice(0, 200)}` : '',
  'Talk about this product from these facts only; never invent prices, stock or discounts. You cannot order for the user: point them to the Buy button on the product card, or to the /buy command.',
  '[/Product facts]',
].filter(Boolean).join('\n');

/* ---------- @商店 / #商店: the store pseudo-executor (batch 4) ---------- */

// The store is a SITE service, not a chain executor (design section
// 4): the picker carries a synthesized candidate with targetId
// 'store' and kind 'store'; the hosted admission layer intercepts
// its segments before anything is forwarded — the framework has no
// store target and never sees one. '@' asks run the ONE catalog
// matcher (catalogSearch above) and pin the hits' deterministic
// facts into the run for the model to answer from — read-only, no
// order, no ledger row, no chain budget. '#' delegations mint a
// confirmation draft (the #wallet discipline): the ONLY execution
// trigger is the owner's own confirm on the draft card, and
// execution runs the batch-3 order chain (createStoreOrder) plus
// the chosen payment leg — Stars via the ord_ deep link (payment
// itself completes in the store bot, its own gate), balance via
// the W2 engine path, crypto via a NOWPayments invoice when the
// channel is configured. Drafts live 30 minutes; an expired draft
// is a REFUSAL (the standing timeout-equals-rejection ruling).

export const STORE_TARGET_ID = 'store';
const STORE_DEEP_LINK_BASE = 'https://t.me/storehubapp';
const STORE_DRAFT_TTL_MS = 30 * 60 * 1000;
const STORE_ASK_MAX = 5;

const STORE_CANDIDATE_NAMES = {
  zh: '商店', tw: '商店', en: 'Store', ja: 'ストア', ko: '스토어',
  es: 'Tienda', fr: 'Boutique', de: 'Shop', ru: 'Магазин', pt: 'Loja',
  it: 'Negozio', ar: 'المتجر', hi: 'स्टोर', id: 'Toko', vi: 'Cửa hàng',
};
const STORE_CANDIDATE_DESCS = {
  zh: '问商品与价格 · 派活下单走确认卡',
  tw: '問商品與價格 · 派活下單走確認卡',
  en: 'Ask about products & prices · ordering goes through a confirmation card',
  ja: '商品と価格を聞く · 注文は確認カード経由',
  ko: '상품 및 가격 문의 · 주문은 확인 카드로 진행',
  es: 'Pregunta por productos y precios · los pedidos pasan por una tarjeta de confirmación',
  fr: 'Produits et prix · les commandes passent par une carte de confirmation',
  de: 'Produkte & Preise fragen · Bestellungen nur per Bestätigungskarte',
  ru: 'Спросить о товарах и ценах · заказы только через карточку подтверждения',
  pt: 'Pergunte sobre produtos e preços · pedidos passam por um cartão de confirmação',
  it: 'Chiedi prodotti e prezzi · gli ordini passano da una scheda di conferma',
  ar: 'اسأل عن المنتجات والأسعار · الطلبات عبر بطاقة تأكيد',
  hi: 'उत्पाद और कीमतें पूछें · ऑर्डर पुष्टि कार्ड से होते हैं',
  id: 'Tanya produk & harga · pesanan lewat kartu konfirmasi',
  vi: 'Hỏi về sản phẩm & giá · đặt hàng qua thẻ xác nhận',
};

export function storeCandidateFor(lang) {
  return {
    id: STORE_TARGET_ID,
    name: STORE_CANDIDATE_NAMES[lang] || STORE_CANDIDATE_NAMES.en,
    kind: 'store',
    status: 'active',
    description: STORE_CANDIDATE_DESCS[lang] || STORE_CANDIDATE_DESCS.en,
  };
}

/* ----- @商店: catalog facts pinned into the run (read-only) ----- */

function stockPhraseZh(v) {
  if (v.soldOut) return '已售罄';
  return v.stock == null ? '库存充足' : `剩 ${v.stock} 件`;
}
function stockPhraseEn(v) {
  if (v.soldOut) return 'sold out';
  return v.stock == null ? 'in stock' : `${v.stock} left`;
}

const ASK_FACTS_ZH = ({ q, total, views, cats }) => [
  '[商店事实 · 由站点商店服务确定性提供，不是模型推测]',
  `用户向商店服务咨询：「${q}」`,
  total
    ? `命中商品 ${total} 件${total > views.length ? `，以下为前 ${views.length} 件` : ''}：`
    : '命中商品 0 件：目录里没有与这个需求匹配的在售商品。',
  ...views.map((v) => `- 「${v.name}」${v.priceText} · ${stockPhraseZh(v)} · ${v.purchasable ? '可购买' : '暂不可购买'}`),
  total ? '' : `现有类目：${cats.join('、') || '（暂无）'}。`,
  total
    ? '请只基于以上事实回答用户关于这些商品的问题，不要编造价格、库存或优惠。商店服务本身不下单、不动账：要购买请引导用户点商品卡上的购买按钮、用 /buy 命令，或用 #商店 派活并在确认卡上确认。'
    : '请如实告诉用户没找到匹配的商品，不要编造商品或价格；可以建议换个说法，或看看上面列出的现有类目。',
  '[/商店事实]',
].filter(Boolean).join('\n');

const ASK_FACTS_EN = ({ q, total, views, cats }) => [
  '[Store facts · provided deterministically by the site store service, not model guesses]',
  `The user asked the store service: "${q}"`,
  total
    ? `${total} matching product(s)${total > views.length ? `, the first ${views.length}:` : ':'}`
    : '0 matching products: nothing on sale in the catalog matches this request.',
  ...views.map((v) => `- "${v.name}" ${v.priceText} · ${stockPhraseEn(v)} · ${v.purchasable ? 'purchasable' : 'not purchasable right now'}`),
  total ? '' : `Current categories: ${cats.join(', ') || '(none)'}.`,
  total
    ? 'Answer the user\'s questions about these products from these facts only; never invent prices, stock or discounts. The store service itself never places orders or moves money: for a purchase, point the user to the Buy button on the product card, the /buy command, or a #store delegation confirmed on its card.'
    : 'Tell the user honestly that nothing matched; never invent products or prices. Suggest rephrasing, or browsing the categories listed above.',
  '[/Store facts]',
].filter(Boolean).join('\n');

// One @商店 ask: search the catalog with the segment's task text
// and pin the top hits. Returns the facts block, the deterministic
// summary card for the client, and the shopCardsEl payload (null
// on zero hits — an honest empty, never a fabricated card).
export function storeAskFor(env, task) {
  const { db, cfg, lang } = env;
  const q = String(task || '').trim();
  let usedQ = q;
  let { rows, categoriesPresent } = catalogSearch(db, { q, lang });
  if (!rows.length) {
    // Ask-layer relaxation: an @商店 task is a natural question
    // ("gemini 多少钱", "how much is the widget"), not a search-box
    // query — the shared matcher's every-token-must-hit rule
    // AND-kills it on the question words. The matcher itself stays
    // untouched (the drawer, the storefront and the TG faces keep
    // the strict semantics); only this read-only ask retries with
    // one token dropped at a time (trailing tokens first — the
    // question tail usually sits at the end), then with the first
    // token alone. The facts and the card name the query that
    // actually ran, never the unrelaxed original.
    const tokens = shopQueryTokens(q.toLowerCase(), lang);
    for (let drop = tokens.length - 1; drop >= 0 && !rows.length; drop--) {
      const sub = tokens.filter((_, i) => i !== drop).join(' ');
      if (!sub || sub === q.toLowerCase()) continue;
      const r = catalogSearch(db, { q: sub, lang });
      if (r.rows.length) { rows = r.rows; categoriesPresent = r.categoriesPresent; usedQ = sub; }
    }
    if (!rows.length && tokens.length > 1) {
      const r = catalogSearch(db, { q: tokens[0], lang });
      if (r.rows.length) { rows = r.rows; categoriesPresent = r.categoriesPresent; usedQ = tokens[0]; }
    }
  }
  const total = rows.length;
  const views = rows.slice(0, STORE_ASK_MAX).map((p) => shopProductView(db, cfg, p, lang));
  const catsMap = pick('shop', lang).cats || {};
  const cats = [...categoriesPresent].map((id) => catsMap[id] || id);
  const zh = lang === 'zh' || lang === 'tw';
  const factsText = (zh ? ASK_FACTS_ZH : ASK_FACTS_EN)({ q: usedQ, total, views, cats });
  const products = views.map((v) => ({
    id: v.id, name: v.name, price: v.priceText,
    stock: v.stock, soldOut: v.soldOut, purchasable: v.purchasable,
  }));
  return {
    factsText,
    card: { query: usedQ, total, shown: views.length },
    productsCard: products.length ? { products, shown: products.length, total } : null,
  };
}

/* ----- #商店: intent parsing (deterministic, conservative) ----- */

// The payment leg is read off the owner's own words: crypto words
// win over card words, card over balance, the default leg is Stars (the store's
// primary checkout — the order is created at confirm and paid in
// Telegram through the ord_ deep link). The leg words themselves
// are stripped from the search query, as is a leading buy verb and
// a quantity phrase (the wallet parser's shapes).
export function parseStoreTask(task) {
  const t = String(task || '').trim();
  if (!t) return { query: '', quantity: 1, leg: 'stars' };
  /* loopnight29: "不要买X" drafted a purchase of X. */
  if (/(不要|勿|禁止|取消|不用|无需|别(?!忘)|do not|don't|never)/i.test(t)) return { query: '', quantity: 1, leg: 'stars' };
  let leg = 'stars';
  if (/(加密|crypto|nowpayments|usdt)/i.test(t)) leg = 'crypto';
  else if (/(银行卡|刷卡|信用卡|\bcard\b)/i.test(t)) leg = 'card';
  else if (/(余额|balance)/i.test(t)) leg = 'balance';
  let quantity = 1;
  let query = t;
  const qtyM = /(\d{1,2})\s*(?:个|件|份|台|本|套|瓶|盒)/.exec(query) || /[x×]\s*(\d{1,2})\b/i.exec(query);
  if (qtyM) { quantity = Math.min(10, Math.max(1, Number(qtyM[1]))); query = query.replace(qtyM[0], ' '); }
  query = query
    .replace(/(?:用|使用)?\s*(?:加密|crypto|nowpayments|usdt)\s*(?:支付|付款|付)?/gi, ' ')
    .replace(/(?:用|使用)?\s*(?:银行卡|刷卡|信用卡|card)\s*(?:支付|付款|付)?/gi, ' ')
    .replace(/(?:用|使用)?\s*(?:余额|balance)\s*(?:支付|付款|付)?/gi, ' ')
    .replace(/^(?:帮我|请|麻烦)?\s*(?:买|购买|下单|订购|buy|order|purchase)\s*/i, '');
  query = truncateChars(query.replace(/\s+/g, ' ').trim(), 80); /* loopnight29 */
  return { query, quantity, leg };
}

/* ----- #商店 drafts: mint, view, confirm, cancel ----- */

const storeDrafts = new Map(); // `${userId}:${id}` -> draft record
const storeDraftKey = (userId, id) => `${userId}:${id}`;

function sweepStoreDrafts(now = Date.now()) {
  for (const [k, d] of storeDrafts) {
    if (d.status === 'pending' && now - d.createdAt > STORE_DRAFT_TTL_MS) d.status = 'expired';
    if (d.status !== 'confirming' && now - d.createdAt > STORE_DRAFT_TTL_MS * 4) storeDrafts.delete(k); /* loopnight29 */
  }
}

function storeDraftView(d) {
  return {
    id: d.id, kind: 'store_buy', status: d.status,
    productId: d.productId, productName: d.productName, quantity: d.quantity,
    leg: d.leg, amountText: d.amountText, currency: d.currency,
    ...(d.balanceText ? { balanceText: d.balanceText } : {}),
    ...(d.balanceAfterText ? { balanceAfterText: d.balanceAfterText } : {}),
    cryptoEnabled: d.cryptoEnabled,
    blocked: d.blocked || null,
    ...(d.result ? { result: d.result } : {}),
  };
}

// Mint a draft (or a blocked, button-less info view) from one #商店
// segment's task text. The product is the catalog matcher's top hit
// (the same ranking every store surface reads). Anything the
// deterministic card cannot carry — a product needing order
// details, a sold-out or unpurchasable hit, an over-cap or
// under-funded balance leg, an unconfigured crypto leg — is
// blocked AT MINT with the reason on the card; confirm re-judges
// everything authoritatively through the order chain regardless.
export function createStoreDraft(env, userId, task) {
  sweepStoreDrafts();
  const { db, cfg, lang } = env;
  const intent = parseStoreTask(task);
  const base = {
    id: null, userId, status: 'pending', createdAt: Date.now(),
    blocked: null, result: null, orderNo: null, lookupPassword: null,
    productId: null, productName: null, quantity: intent.quantity, leg: intent.leg,
    amountText: '', currency: '', balanceText: null, balanceAfterText: null,
    cryptoEnabled: nowPaymentsEnabled(cfg), payload: null,
  };
  const mint = (d) => {
    if (!d.blocked) {
      d.id = randomBytes(8).toString('hex');
      storeDrafts.set(storeDraftKey(userId, d.id), d);
      capMap(storeDrafts, 5000); /* loopnight17: TTL sweep alone left mint-rate unbounded (market/wallet capped in loopnight14) */
    }
    return storeDraftView(d);
  };

  if (!intent.query) return mint({ ...base, blocked: { code: 'not_found' } });
  const { rows } = catalogSearch(db, { q: intent.query, lang });
  const product = rows[0] || null;
  if (!product) return mint({ ...base, blocked: { code: 'not_found' } });
  const view = shopProductView(db, cfg, product, lang);
  const d = { ...base, productId: product.id, productName: view.name, currency: String(product.currency || '') };
  const total = Math.round(Number(product.price) * intent.quantity * 10000) / 10000;
  d.amountText = fmtPrice(total, product.currency);
  if (view.soldOut) { d.blocked = { code: 'sold_out' }; return mint(d); }
  if (!view.purchasable) { d.blocked = { code: 'not_purchasable' }; return mint(d); }
  if (intent.quantity > stockCap(product)) { d.blocked = { code: 'bad_quantity' }; return mint(d); }
  const spec = product.fulfillment === 'buff' ? BUFF_PRODUCT_FIELDS : parseFieldSpec(product.required_fields);
  if (Array.isArray(spec) && spec.some((f) => f && f.required)) { d.blocked = { code: 'needs_details' }; return mint(d); }
  const cur = String(product.currency || '').toUpperCase();
  if (intent.leg === 'crypto') {
    if (cur !== 'USD' && cur !== 'USDT') { d.blocked = { code: 'currency_unsupported' }; return mint(d); }
    else if (!nowPaymentsEnabled(cfg)) { d.blocked = { code: 'crypto_unavailable' }; return mint(d); }
  }
  if (intent.leg === 'card') {
    if (cur !== 'USD' && cur !== 'USDT') { d.blocked = { code: 'currency_unsupported' }; return mint(d); }
    else if (!waffoStoreCheckoutEnabled(cfg)) { d.blocked = { code: 'card_unavailable' }; return mint(d); }
    else if (!(total >= WAFFO_STORE_MIN_USD)) { d.blocked = { code: 'card_min' }; return mint(d); }
  }
  if (intent.leg === 'balance') {
    if (cur !== 'USD' && cur !== 'USDT') { d.blocked = { code: 'currency_unsupported' }; return mint(d); }
    const wst = walletState(db, siteSubject(userId));
    if (!wst) { d.blocked = { code: 'bad_subject' }; return mint(d); }
    const amountCents = usdToCents(total);
    d.balanceText = fmtC99(wst.balanceCents); /* loopnight99 */
    if (wst.status === 'frozen') d.blocked = { code: 'wallet_frozen' };
    else if (wst.status !== 'active') d.blocked = { code: 'wallet_no_spend' };
    else if (amountCents === null || amountCents > WALLET_SPEND_SINGLE_CAP_CENTS) {
      d.blocked = { code: 'over_cap', capText: fmtC99(WALLET_SPEND_SINGLE_CAP_CENTS) }; /* loopnight99 */
    } else if (wst.balanceCents < amountCents) {
      d.blocked = { code: 'insufficient', shortfallText: fmtC99(amountCents - wst.balanceCents) }; /* loopnight99 */
    }
    if (!d.blocked) d.balanceAfterText = fmtC99(wst.balanceCents - amountCents); /* loopnight99 */
  }
  /* loopnight29: anchor the confirmed unit price; confirm re-quotes
     against it instead of silently taking a moved price. */
  d.payload = { productId: product.id, quantity: intent.quantity, unitPrice: Number(product.price) };
  return mint(d);
}

export function getStoreDraft(userId, id) {
  sweepStoreDrafts();
  return storeDrafts.get(storeDraftKey(userId, String(id || ''))) || null;
}

export function cancelStoreDraft(userId, id) {
  const d = getStoreDraft(userId, id);
  if (!d) return { ok: false, error: 'not_found' };
  if (d.status === 'pending') d.status = 'cancelled';
  return { ok: true, draft: storeDraftView(d) };
}

export async function confirmStoreDraft(env, userId, id) {
  const d = getStoreDraft(userId, id);
  if (!d) return { ok: false, error: 'not_found' };
  if (d.status === 'expired') return { ok: false, error: 'expired', draft: storeDraftView(d) };
  if (d.status !== 'pending') return { ok: false, error: 'not_pending', draft: storeDraftView(d) };
  // Flip synchronously before any await: a double-tap can never run
  // the execution twice (the order chain is idempotent per order as
  // a second line of defence).
  d.status = 'confirming';
  const { db, cfg } = env;
  const orderView = () => {
    const row = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(d.orderNo);
    return row ? withCardFlag(withBalanceFlag(shopOrderView(db, cfg, row, env.lang), row), row, cfg) : null;
  };
  try {
    // Create the order ONCE through the batch-3 chain (fields ->
    // quantity -> live re-quote -> createOrder). The order number
    // stays on the draft, so a retry after a payment-leg failure
    // reuses the same order instead of minting a second one.
    if (!d.orderNo) {
      const made = await createStoreOrder(env, userId, {
        productId: d.payload.productId, quantity: d.payload.quantity, fields: {},
        expectedUnitPrice: d.payload.unitPrice, /* loopnight29 */
      });
      if (!made.ok) { d.status = 'pending'; return { ok: false, error: made.error, draft: storeDraftView(d) }; }
      d.orderNo = made.order.orderNo;
      d.lookupPassword = made.lookupPassword;
    }
    if (d.leg === 'balance') {
      const paid = await payStoreOrderWithBalance(env, userId, d.orderNo);
      if (!paid.ok) { d.status = 'pending'; return { ok: false, error: paid.error, draft: storeDraftView(d) }; }
      d.result = {
        orderNo: d.orderNo, order: paid.order, lookupPassword: d.lookupPassword,
        balanceText: fmtC99(paid.balanceCents), /* loopnight99 */
      };
    } else if (d.leg === 'card') {
      // Point-and-go: the draft result carries the hosted checkout URL
      // and the client opens it directly — no second payment page.
      const paid = await payStoreOrderWithCard(env, userId, d.orderNo);
      if (!paid.ok) { d.status = 'pending'; return { ok: false, error: paid.error, draft: storeDraftView(d) }; }
      d.result = {
        orderNo: d.orderNo, order: paid.order, checkoutUrl: paid.checkoutUrl,
        productName: paid.productName, amountText: paid.amountText, lookupPassword: d.lookupPassword,
      };
    } else if (d.leg === 'crypto') {
      const row = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(d.orderNo);
      const inv = await createNowPaymentsInvoice(cfg, {
        orderNo: d.orderNo, amountUsd: Number(row?.amount || 0),
        callbackUrl: `https://${cfg.rootDomain}/webhooks/nowpayments`,
        description: `Bot Work store order ${d.orderNo}`,
      }, env.fetchImpl);
      if (!inv.ok) { d.status = 'pending'; return { ok: false, error: 'invoice_failed', draft: storeDraftView(d) }; }
      d.result = { orderNo: d.orderNo, order: orderView(), invoiceUrl: inv.invoiceUrl, lookupPassword: d.lookupPassword };
    } else {
      d.result = {
        orderNo: d.orderNo, order: orderView(), lookupPassword: d.lookupPassword,
        deepLink: `${STORE_DEEP_LINK_BASE}?start=ord_${d.orderNo}`,
      };
    }
  } catch (e) {
    d.status = 'pending';
    throw e;
  }
  d.status = 'confirmed';
  return { ok: true, draft: storeDraftView(d) };
}

/* ---------- segment handling at run admission (hosted.js) ---------- */

// Split the store segments out of one run's composer segments:
// '@' asks produce the pinned facts + deterministic cards; '#'
// delegations mint confirmation drafts. Returns { ask, drafts,
// taskPrefix, cards } — the caller strips the segments from what
// the framework receives and prepends taskPrefix to the task text.
export function handleStoreSegments(env, userId, segs) {
  let ask = null;
  let taskPrefix = '';
  const cards = [];
  const draftViews = [];
  let mintedDrafts = 0;
  const seenAsk149 = new Set(); /* loop149: identical ask dedup, wallet loop147 precedent */
  for (const seg of segs) {
    if (seg.sigil === '@') {
      /* loop149: the identical @商店 question twice pinned the same
         facts twice and the summary card summed its total/shown
         twice (query "x / x") — dedup like @钱包 questions. */
      const askKey149 = String(seg.task || '').trim().replace(/\s+/g, ' ');
      if (seenAsk149.has(askKey149)) continue;
      seenAsk149.add(askKey149);
      /* loop143: every @商店 ask is query-shaped — keeping only the
         first silently dropped the second query's facts and card.
         Facts/cards accumulate per ask; the single summary card
         aggregates query/total/shown (client shape unchanged). */
      const a = storeAskFor(env, seg.task);
      if (a) {
        taskPrefix += `${a.factsText}\n\n`;
        if (a.productsCard) cards.push(a.productsCard);
        if (!ask) ask = a;
        else {
          ask = {
            ...ask,
            card: {
              query: [ask.card.query, a.card.query].filter(Boolean).join(' / '),
              total: ask.card.total + a.card.total,
              shown: ask.card.shown + a.card.shown,
            },
          };
        }
      }
    } else if (seg.sigil === '#' && mintedDrafts < 4) {
      /* loop143: the cap bounds MINTED drafts (loopnight29); a
         blocked info view mints nothing, so it must not crowd out
         a later valid #商店 segment. */
      const view = createStoreDraft(env, userId, seg.task);
      if (view) {
        draftViews.push(view);
        if (!view.blocked) mintedDrafts++;
      }
    }
  }
  return { ask, drafts: draftViews, taskPrefix, cards };
}

// Pin each referenced product's CURRENT view into the run: the
// facts block rides at the head of the task (the wallet qa-facts
// precedent) and the deterministic card payload rides the run
// response so the client renders the same card under the bubble.
// A product that left the shelf pins nothing (no stale facts).
export function handleProductSegments(env, segs, limit149) {
  const zh = env.lang === 'zh' || env.lang === 'tw';
  let taskPrefix = '';
  const cards = [];
  /* loop143: cap counts PINNED cards (loopnight29 bound kept) —
     slicing first let an off-shelf reference waste a slot and the
     5th on-shelf reference was never even considered.
     loop149: the caller's shared segment budget is the same kind
     of cap — it bounds pinned cards here instead of slicing the
     references first (an off-shelf reference inside the slice
     starved an on-shelf one past it). Duplicate product ids pin
     once even if extract was bypassed.
     loop152: the pinned-card cap is the segment budget itself
     (5), not 4 — the client budget (loop150) lets five product
     references bind and shows all five on the confirm bar, but
     the fifth silently pinned no card and no facts. The budget
     is the token bound now: five segments total, each facts
     block already description-capped. */
  const cap149 = Math.min(5, Number.isFinite(limit149) ? Math.max(0, Math.floor(limit149)) : 5);
  const seenPinned149 = new Set();
  for (const seg of segs || []) {
    if (cards.length >= cap149) break;
    if (seenPinned149.has(seg.productId)) continue;
    seenPinned149.add(seg.productId);
    const product = getProduct(env.db, seg.productId);
    if (!product || product.status !== 'on') continue;
    const v = shopProductView(env.db, env.cfg, product, env.lang);
    taskPrefix += `${(zh ? FACTS_ZH : FACTS_EN)(v)}\n\n`;
    cards.push({
      products: [{
        id: v.id, name: v.name, price: v.priceText,
        stock: v.stock, soldOut: v.soldOut, purchasable: v.purchasable,
      }],
      shown: 1, total: 1,
    });
  }
  return { taskPrefix, cards };
}
