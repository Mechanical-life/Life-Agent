// Bunny Tools reseller API client (T-117 second upstream): one X-API-Key maps to one merchant wallet.
// Base URL and key come from the HQ settings surface (DB settings); config.json/env are only cold-start fallbacks,
// and the public API root (settings.js BUNNY_BASE_URL_DEFAULT) is the last resort for the base URL.
// Endpoint shapes were tightened against a real-key read-only probe on 2026-11-17 (profile / products / stock all 200):
//   profile  -> { success, merchant_id, telegram_id, name, store, balance, wallet_type, total_spent, is_active }
//   products -> { success, count, products: [{ product_id, category, name, base_price, stock_count, stock_type, description }] }
//   stock    -> { success, product_id, product_name, base_price, stock }
//   order/create is documented by the upstream (POST { product_id, quantity, selling_price }) but has never been run
//   against the real service from here: the response parse below is deliberately defensive about field placement.
// There is NO order-query endpoint and no webhook upstream: an order call whose outcome cannot be proven
// (network failure / timeout / unparseable body) is reported as unknown and must never be retried automatically.
import { getSetting, BUNNY_BASE_URL_DEFAULT } from './settings.js';
import { readBoundedJson } from './bounded-json.js'; /* today1 */

const BUNNY_TIMEOUT_MS = 60000;

// Base-URL normalization (multi-upstream batch, 2026-11-23): the production slot once held the bare site
// origin (https://bunnytoolsbot.tech) instead of the API root, so every catalog call landed on the web
// host's 404 and the Bunny catalog silently never reached the shelf — the store ran on one upstream for
// days with both keys filled. The canonical root is BUNNY_BASE_URL_DEFAULT; an operator value that is
// recognizably the same service with a pasted-shape mistake is repaired to it:
//   - host root / empty path            -> append /api/v1
//   - a full endpoint pasted as the base (/api/v1/products, .../profile) -> truncate after /api/v1
//   - the SheerID sub-path (/api/v1/sheerid[/...]) -> truncate to /api/v1 (that is the OTHER key's API)
//   - a bare endpoint tail on the host (/products, /profile, /stock, /order/create) -> host root + /api/v1
// Anything else (a genuine custom mirror root) is left exactly as configured — the operator owns it.
export function normalizeBunnyBaseUrl(raw) {
  const s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return s;
  let u;
  try { u = new URL(s); } catch { return s; }
  const path = u.pathname.replace(/\/+$/, '');
  const apiAt = path.indexOf('/api/v1');
  if (apiAt >= 0) u.pathname = path.slice(0, apiAt + '/api/v1'.length);
  else if (path === '' || /^\/(products|profile|stock|order)(\/.*)?$/.test(path)) u.pathname = '/api/v1';
  else return s;
  return u.toString().replace(/\/+$/, '');
}

export function bunnyConfig(db, cfg) {
  return {
    baseUrl: normalizeBunnyBaseUrl(getSetting(db, 'bunnyBaseUrl') || cfg.bunnyBaseUrl || BUNNY_BASE_URL_DEFAULT),
    apiKey: getSetting(db, 'bunnyApiKey') || cfg.bunnyApiKey || '',
  };
}
export const bunnyConfigured = (db, cfg) => Boolean(bunnyConfig(db, cfg).apiKey);

async function callBunny(db, cfg, method, path, body, fetchImpl) {
  const u = bunnyConfig(db, cfg);
  if (!u.apiKey) return { ok: false, error: 'bunny_not_configured' };
  // fetchImpl takes precedence; tests may inject a stub via globalThis.fetch.bunnyStub (production always uses real fetch)
  const f = fetchImpl || globalThis.fetch.bunnyStub || globalThis.fetch;
  try {
    const res = await f(`${u.baseUrl}${path}`, {
      method,
      headers: { 'X-API-Key': u.apiKey, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(BUNNY_TIMEOUT_MS),
    });
    const data = await readBoundedJson(res, 8 * 1024 * 1024); /* today1: catalog response cap */
    if (!res.ok || !data || data.success === false) {
      // `path` rides along (never the key) so a bare-HTTP failure is diagnosable at a glance —
      // the 2026-11-19 bunny 404 took a separate investigation to localize to the request path.
      return { ok: false, status: res.status, error: String(data?.error || data?.message || `bunny_http_${res.status}`).slice(0, 200), data, method, path };
    }
    return { ok: true, status: res.status, data };
  } catch (e) {
    // The request may or may not have arrived: callers that spend money must treat this as unknown, never as a clean failure.
    return { ok: false, network: true, error: `bunny_unreachable: ${String(e?.cause?.code || e?.name || 'error')}`, method, path };
  }
}

// Merchant profile: the wallet behind the key (balance / total_spent also serve as the fulfillment evidence pair).
export async function fetchBunnyProfile(db, cfg, fetchImpl) {
  const r = await callBunny(db, cfg, 'GET', '/profile', null, fetchImpl);
  if (!r.ok) return r;
  const d = r.data || {};
  return {
    ok: true,
    profile: {
      merchantId: d.merchant_id ?? null,
      name: String(d.name || ''),
      store: String(d.store || ''),
      balance: typeof d.balance === 'number' ? d.balance : null,
      walletType: String(d.wallet_type || ''),
      totalSpent: typeof d.total_spent === 'number' ? d.total_spent : null,
      isActive: d.is_active !== false,
    },
  };
}

// Bunny catalog descriptions are written for Telegram (tg-emoji tags, raw line breaks): strip markup down to plain
// text for our own catalog. The string is display copy only — it is never parsed for structure.
export function cleanBunnyText(s) {
  /* today1: strip is bounded — a megabyte description ran the tag
     regexes over the whole string and rode into the catalog whole.
     Display copy only; 50k in / 20k out never touches a real blurb. */
  return String(s || '').slice(0, 50000)
    .replace(/<tg-emoji[^>]*>([^<]*)<\/tg-emoji>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 20000); /* today1 */
}

// Catalog normalization mirrors upstream.js: prices are wholesale floor prices in USD (accounted 1 USD = 1 USDT,
// T-117 design section 2.5), stock_count is the live shelf count at fetch time.
export async function fetchBunnyProducts(db, cfg, fetchImpl) {
  const r = await callBunny(db, cfg, 'GET', '/products', null, fetchImpl);
  if (!r.ok) return r;
  const list = Array.isArray(r.data?.products) ? r.data.products : (Array.isArray(r.data) ? r.data : []);
  const out = [];
  for (const p of list) {
    if (!p || typeof p !== 'object') continue;
    if (p.product_id === undefined || p.product_id === null || p.product_id === '') continue;
    out.push({
      id: String(p.product_id),
      name: String(p.name || `Product #${p.product_id}`),
      price: typeof p.base_price === 'number' && p.base_price > 0 ? p.base_price : null, /* today1: negative/zero wholesale price is missing, never a shelf price */
      currency: 'USD',
      stock: typeof p.stock_count === 'number' ? p.stock_count : null,
      stockType: String(p.stock_type || ''),
      category: String(p.category || ''),
      description: cleanBunnyText(p.description || ''),
    });
  }
  return { ok: true, products: out };
}

// Live stock for one product (the fulfillment pre-check; the shelf cache is never a fulfillment basis).
export async function fetchBunnyStock(db, cfg, productId, fetchImpl) {
  const r = await callBunny(db, cfg, 'GET', `/stock/${encodeURIComponent(String(productId))}`, null, fetchImpl);
  if (!r.ok) return r;
  const d = r.data || {};
  return {
    ok: true,
    stock: typeof d.stock === 'number' ? d.stock : null,
    price: typeof d.base_price === 'number' && d.base_price > 0 ? d.base_price : null, /* today1 */
  };
}

// Create an order: spends real wallet balance. selling_price is OUR retail unit price (the upstream rejects
// orders priced below the floor). Success must be proven by a delivered item in the response; a 2xx without
// one is unknown, not success — the wallet may have been charged and there is no way to ask afterwards.
export async function createBunnyOrder(db, cfg, { productId, quantity, sellingPrice }, fetchImpl) {
  const r = await callBunny(db, cfg, 'POST', '/order/create', {
    product_id: /^\d+$/.test(String(productId)) ? Number(productId) : String(productId),
    quantity,
    selling_price: sellingPrice,
  }, fetchImpl);
  if (!r.ok) {
    if (r.network) return { ok: false, unknown: true, error: r.error };
    return { ok: false, status: r.status, error: r.error };
  }
  const d = r.data || {};
  const o = d.order && typeof d.order === 'object' ? d.order : {};
  const orderCode = String(d.order_code || o.order_code || d.code || o.code || '');
  const itemsRaw = d.delivered_item ?? d.delivery_item ?? d.delivered ?? o.delivered_item ?? o.delivery_item;
  const items = Array.isArray(d.items) ? d.items.map(String).join('\n')
    : (itemsRaw != null ? String(itemsRaw) : '');
  if (!items) return { ok: false, unknown: true, status: r.status, error: 'bunny_no_delivery_in_response' };
  return { ok: true, orderCode, deliveryItems: items };
}
