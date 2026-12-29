// Upstream supply API client (Shop Bot API, wholesale side): one X-API-Key maps to one upstream wallet account.
// The key and Base URL come from the HQ settings surface (DB settings); config.json/env are only fallbacks.
// Response shapes were tightened against a real-key read-only probe on 2026-11-11 (all four GETs returned 200):
//   products -> { success, products: [...], usdt_vnd } (products is a wrapper key)
//   balance  → { success, user_id, username, balance_vnd, balance_usdt, usdt_vnd }
//   orders   -> { success, orders: [...] } (the list view has no order_group, unlike the buy response)
//   rate     -> { success, usdt_vnd, description } (public endpoint; measured usdt_vnd=25633)
// Upstream responses are slow (about 30s per call from this machine via proxy): the timeout is 60s; direct-connection latency in production is yet to be measured.
import { getSetting } from './settings.js';
import { readBoundedJson } from './bounded-json.js'; /* today1 */

const UPSTREAM_TIMEOUT_MS = 60000;

export function upstreamConfig(db, cfg) {
  return {
    baseUrl: (getSetting(db, 'shopUpstreamBaseUrl') || cfg.shopUpstreamBaseUrl || '').replace(/\/+$/, ''),
    apiKey: getSetting(db, 'shopUpstreamApiKey') || cfg.shopUpstreamApiKey || '',
  };
}
export const upstreamConfigured = (db, cfg) => {
  const u = upstreamConfig(db, cfg);
  return Boolean(u.baseUrl && u.apiKey);
};

async function callUpstream(db, cfg, method, path, body, fetchImpl) {
  const u = upstreamConfig(db, cfg);
  if (!u.baseUrl || !u.apiKey) return { ok: false, error: 'upstream_not_configured' };
  // fetchImpl takes precedence; tests may inject a stub via globalThis.fetch.upstreamStub (production always uses real fetch)
  const f = fetchImpl || globalThis.fetch.upstreamStub || globalThis.fetch;
  try {
    const res = await f(`${u.baseUrl}${path}`, {
      method,
      headers: { 'X-API-Key': u.apiKey, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    const data = await readBoundedJson(res, 8 * 1024 * 1024); /* today1 */
    if (!res.ok || !data || data.success === false) {
      return { ok: false, status: res.status, error: String(data?.error || data?.message || `upstream_http_${res.status}`).slice(0, 200), data };
    }
    return { ok: true, status: res.status, data };
  } catch (e) {
    return { ok: false, error: `upstream_unreachable: ${String(e?.cause?.code || e?.name || 'error')}` };
  }
}

// Upstream catalog normalization (measured fields): id, name, price_vnd, price_usdt, stock, description,
// plus the four tiered-discount fields (discount_threshold[_usdt], discount_price_vnd/usdt) carried along.
// Prices prefer USDT (price_usdt) and fall back to VND (price_vnd) only when missing.
export async function fetchUpstreamProducts(db, cfg, fetchImpl) {
  const r = await callUpstream(db, cfg, 'GET', '/api/products', null, fetchImpl);
  if (!r.ok) return r;
  return { ok: true, products: normalizeList(r.data), usdtVnd: typeof r.data?.usdt_vnd === 'number' ? r.data.usdt_vnd : null };
}

function normalizeList(raw) {
  // Measured response: { success, products: [...], usdt_vnd } — products is a wrapper key, not a bare array
  const list = Array.isArray(raw?.products) ? raw.products : (Array.isArray(raw) ? raw : []);
  const out = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    if (p.id === undefined || p.id === null || p.id === '') continue;
    let price = null, currency = '';
    /* today1: negative/zero price is missing (fall through to the
       other currency), never a shelf/quote price. */
    if (typeof p.price_usdt === 'number' && p.price_usdt > 0) { price = p.price_usdt; currency = 'USDT'; }
    else if (typeof p.price_vnd === 'number' && p.price_vnd > 0) { price = p.price_vnd; currency = 'VND'; }
    const discount = {};
    if (typeof p.discount_price_usdt === 'number' && p.discount_price_usdt > 0) discount.priceUsdt = p.discount_price_usdt; /* today1 */
    if (typeof p.discount_price_vnd === 'number' && p.discount_price_vnd > 0) discount.priceVnd = p.discount_price_vnd; /* today1 */
    if (typeof p.discount_threshold_usdt === 'number') discount.thresholdUsdt = p.discount_threshold_usdt;
    if (typeof p.discount_threshold === 'number') discount.threshold = p.discount_threshold;
    out.push({
      id: String(p.id),
      name: String(p.name || `Product #${p.id}`),
      price, currency,
      stock: typeof p.stock === 'number' ? p.stock : null,
      description: String(p.description || ''),
      ...(Object.keys(discount).length ? { discount } : {}),
    });
  }
  return out;
}

// Buy: synchronously returns items[] (account/card-secret strings). A 409 stock grab is safe to retry (the caller decides);
// the Buff zone is not on this path (async polling, a separate project) — this handles only ordinary-product buy.
export async function buyUpstream(db, cfg, { productId, quantity, currency }, fetchImpl) {
  const r = await callUpstream(db, cfg, 'POST', '/api/buy', {
    product_id: /^\d+$/.test(String(productId)) ? Number(productId) : String(productId),
    quantity, currency: String(currency || 'usdt').toLowerCase(),
  }, fetchImpl);
  if (!r.ok) return r;
  const o = r.data?.order || {};
  const items = Array.isArray(r.data?.items) ? r.data.items.map(String) : [];
  return { ok: true, orderGroup: String(o.order_group || ''), items, raw: r.data };
}

// Balance (measured fields): balance_vnd / balance_usdt dual currencies + the usdt_vnd rate + account username/user_id.
export async function fetchUpstreamBalance(db, cfg, fetchImpl) {
  const r = await callUpstream(db, cfg, 'GET', '/api/balance', null, fetchImpl);
  if (!r.ok) return r;
  const d = r.data || {};
  return {
    ok: true,
    balance: {
      user_id: d.user_id ?? null,
      username: String(d.username || ''),
      balance_vnd: typeof d.balance_vnd === 'number' ? d.balance_vnd : null,
      balance_usdt: typeof d.balance_usdt === 'number' ? d.balance_usdt : null,
      usdt_vnd: typeof d.usdt_vnd === 'number' ? d.usdt_vnd : null,
    },
  };
}

// Upstream order history (measured fields): id, product (name string), items (string array),
// price (VND number), quantity, created_at. Note the list view has no order_group (unlike the buy response);
// reconciliation follows the order_group stored at buy time, and this list serves only operations cross-checks. No UI consumer yet; parsing lands first.
export async function fetchUpstreamOrders(db, cfg, fetchImpl) {
  const r = await callUpstream(db, cfg, 'GET', '/api/orders', null, fetchImpl);
  if (!r.ok) return r;
  const list = Array.isArray(r.data?.orders) ? r.data.orders : [];
  return {
    ok: true,
    orders: list.map(o => ({
      id: String(o?.id ?? ''),
      product: String(o?.product || ''),
      items: Array.isArray(o?.items) ? o.items.map(String) : [],
      price: typeof o?.price === 'number' ? o.price : null,
      currency: 'VND',
      quantity: Number(o?.quantity) || 0,
      created_at: o?.created_at ?? null,
    })),
  };
}

// Exchange rate (public endpoint, no key needed; measured { success, usdt_vnd, description }). Used as a pricing reference.
export async function fetchUpstreamRate(db, cfg, fetchImpl) {
  const { baseUrl } = upstreamConfig(db, cfg);
  if (!baseUrl) return { ok: false, error: 'upstream_not_configured' };
  const f = fetchImpl || globalThis.fetch.upstreamStub || globalThis.fetch;
  try {
    const res = await f(`${baseUrl}/api/rate`, { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
    const data = await readBoundedJson(res, 8 * 1024 * 1024); /* today1 */
    if (!res.ok || !data || data.success === false) {
      return { ok: false, status: res.status, error: String(data?.error || data?.message || `upstream_http_${res.status}`).slice(0, 200) };
    }
    return { ok: true, usdtVnd: typeof data.usdt_vnd === 'number' ? data.usdt_vnd : null, description: String(data.description || '') };
  } catch (e) {
    return { ok: false, error: `upstream_unreachable: ${String(e?.cause?.code || e?.name || 'error')}` };
  }
}

// —— Buff zone (Claude AI invite-code token top-up, async line): check quote -> order charge -> status polling ——
// Each orders_text line is "INVITE_CODE QUANTITY"; quantity is in billions of tokens, 1-30 per code (validated by the caller).
// Iron rule: an order returning 202 = charged but unconfirmed — never retry the order; only poll status with the batch_id;
// a wrong key erring 5 times within 60 seconds gets temporarily banned upstream, so no path may probe with a wrong key.
export async function buffCheck(db, cfg, ordersText, fetchImpl) {
  const r = await callUpstream(db, cfg, 'POST', '/api/buff/check', { orders_text: ordersText }, fetchImpl);
  if (!r.ok) return { ok: false, error: r.error, status: r.status };
  return { ok: true, fundable: r.data?.fundable !== false, data: r.data };
}

export async function buffOrder(db, cfg, { ordersText, currency }, fetchImpl) {
  const r = await callUpstream(db, cfg, 'POST', '/api/buff/order', {
    orders_text: ordersText, currency: String(currency || 'usdt').toLowerCase(),
  }, fetchImpl);
  const batchId = String(r.data?.batch_id || '');
  // 202 (or any non-standard success carrying a batch) = charged: honor only the batch, only poll status, never re-order.
  if (r.status === 202) return { ok: false, ambiguous: true, batchId, error: 'buff_order_unconfirmed_202' };
  if (r.ok && batchId) return { ok: true, batchId, data: r.data };
  if (r.ok && !batchId) return { ok: false, ambiguous: true, batchId: '', error: 'buff_order_no_batch' };
  return { ok: false, ambiguous: false, batchId: '', error: r.error, status: r.status };
}

// Status polling: row states pending/done/failed/needs_check/needs_check_alerted are normalized and returned as-is.
export async function buffStatus(db, cfg, batchId, fetchImpl) {
  const r = await callUpstream(db, cfg, 'GET', `/api/buff/status?batch_id=${encodeURIComponent(batchId)}`, null, fetchImpl);
  if (!r.ok) return { ok: false, error: r.error, status: r.status };
  const rows = (Array.isArray(r.data?.orders) ? r.data.orders : []).map(o => ({
    invite_code: String(o?.invite_code || ''),
    quantity_b: Number(o?.quantity_b) || 0,
    status: String(o?.status || 'pending'),
    order_code: String(o?.order_code || ''),
  }));
  return { ok: true, isDone: r.data?.is_done === true, rows, data: r.data };
}
