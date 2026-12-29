// Shop upstream provider registry (multi-upstream batch): the single list of supply providers the store knows.
// A provider is "configured" purely from its HQ settings slots, evaluated per request — filling a key in HQ makes
// the provider appear in the import page and the fulfillment rotation immediately, clearing it removes it; no
// surface hard-codes a single provider. Display names are language-neutral brand literals (the same treatment as
// the HQ provider-overview rows), shown verbatim on the user surface's source badge.
import { upstreamConfigured, fetchUpstreamProducts, fetchUpstreamBalance, buyUpstream } from './upstream.js';
import { bunnyConfigured, fetchBunnyProducts, fetchBunnyProfile, fetchBunnyStock, createBunnyOrder } from './bunny.js';

export const SHOP_PROVIDER_IDS = ['tunvn', 'bunny'];
export const PROVIDER_NAMES = { tunvn: 'Shopbot', bunny: 'Bunny Tools' };
export const PROVIDER_DOT_COLORS = { tunvn: '#2E7CF2', bunny: '#F2762E' };
export const providerName = (id) => PROVIDER_NAMES[String(id || '')] || '';
export const isProviderId = (id) => SHOP_PROVIDER_IDS.includes(String(id || ''));

export function providerConfigured(db, cfg, id) {
  return id === 'bunny' ? bunnyConfigured(db, cfg) : upstreamConfigured(db, cfg);
}
export const configuredProviders = (db, cfg) => SHOP_PROVIDER_IDS.filter((id) => providerConfigured(db, cfg, id));

// Convert a native-currency cost into USDT for binding / fallback comparisons (T-117 design sections 2.4/2.5):
// USD counts 1:1 with USDT; VND converts through the TunVN catalog's own live usdt_vnd rate. Anything else —
// or a VND cost with no rate at hand — is unknown (null), and unknown cost blocks automatic fallback.
export function costToUsdt(cost, currency, usdtVnd) {
  if (cost == null || cost === '') return null;
  const c = Number(cost);
  if (!Number.isFinite(c)) return null;
  const cur = String(currency || 'USDT');
  if (cur === 'USDT' || cur === 'USD') return c;
  if (cur === 'VND') return usdtVnd ? c / usdtVnd : null;
  return null;
}

// Catalog fetch, normalized to the upstream.js shape: { ok, products: [{ id, name, price, currency, stock, description }], usdtVnd }
export async function fetchProviderCatalog(db, cfg, id, fetchImpl) {
  if (id === 'bunny') {
    const r = await fetchBunnyProducts(db, cfg, fetchImpl);
    return r.ok ? { ok: true, products: r.products, usdtVnd: null } : r;
  }
  const r = await fetchUpstreamProducts(db, cfg, fetchImpl);
  return r.ok ? { ok: true, products: r.products, usdtVnd: r.usdtVnd } : r;
}

// Live single-item quote for ONE source binding (realtime-price batch, 2026-11-20): the primary source's
// CURRENT cost for one upstream item, USDT-converted, plus its live stock when the provider reports one.
// Bunny has a single-item endpoint that carries both price and stock; TunVN only exposes the full
// catalog, so the item is located inside one catalog fetch (the response's own usdt_vnd converts VND).
// Result: { ok:true, costUsdt, stock } | { ok:false, error } — a delisted item, an unusable cost and a
// failed fetch are all plain not-ok; the caller decides what not-ok means (order-time: block the order).
export async function fetchProviderLiveQuote(db, cfg, provider, upstreamId, fetchImpl) {
  if (provider === 'bunny') {
    const r = await fetchBunnyStock(db, cfg, upstreamId, fetchImpl);
    if (!r.ok) return { ok: false, error: r.error };
    if (r.price == null || !(r.price > 0)) return { ok: false, error: 'cost_missing' };
    return { ok: true, costUsdt: r.price, stock: r.stock };
  }
  const r = await fetchProviderCatalog(db, cfg, provider, fetchImpl);
  if (!r.ok) return { ok: false, error: r.error };
  const item = (r.products || []).find((p) => String(p.id) === String(upstreamId));
  if (!item) return { ok: false, error: 'upstream_delisted' };
  const costUsdt = costToUsdt(item.price, item.currency, r.usdtVnd);
  if (costUsdt == null || !(costUsdt > 0)) return { ok: false, error: 'cost_unknown' };
  return { ok: true, costUsdt, stock: typeof item.stock === 'number' ? item.stock : null };
}

// Balance / account line for the HQ import page, normalized to display rows: [{ label, value }]
export async function fetchProviderBalanceRows(db, cfg, id, fetchImpl, labels) {
  if (id === 'bunny') {
    const r = await fetchBunnyProfile(db, cfg, fetchImpl);
    if (!r.ok) return r;
    const p = r.profile;
    return {
      ok: true,
      rows: [
        { label: labels.store, value: p.store || p.name || '—' },
        { label: labels.balance, value: p.balance == null ? '—' : `${p.balance} USDT` },
        { label: labels.totalSpent, value: p.totalSpent == null ? '—' : `${p.totalSpent} USDT` },
      ],
    };
  }
  const r = await fetchUpstreamBalance(db, cfg, fetchImpl);
  if (!r.ok) return r;
  const b = r.balance;
  return {
    ok: true,
    rows: [
      { label: labels.store, value: b.username || '—' },
      { label: labels.balance, value: b.balance_usdt == null ? '—' : `${b.balance_usdt} USDT` },
      { label: labels.balanceVnd, value: b.balance_vnd == null ? '—' : `${b.balance_vnd} VND` },
    ],
  };
}

// One fulfillment attempt against one source. Result vocabulary shared by all providers:
//   { ok:true, orderGroup, items, spentBefore, spentAfter }          — delivered; items is the delivery text
//   { ok:false, clear:true, error, status? }                          — the upstream clearly refused (no charge semantics): fallback may proceed
//   { ok:false, unknown:true, error }                                 — the outcome cannot be proven: never fallback, never retry
export async function buyFromProvider(db, cfg, provider, { upstreamId, quantity, currency, unitPrice }, fetchImpl) {
  if (provider === 'bunny') {
    // Stock pre-check (T-117 design section 3.3): only a successful live read below the quantity blocks the
    // create; a failed read proves nothing, so the create itself stays the authority.
    const st = await fetchBunnyStock(db, cfg, upstreamId, fetchImpl);
    if (st.ok && st.stock != null && st.stock < quantity) {
      return { ok: false, clear: true, error: 'bunny_no_stock' };
    }
    const before = await fetchBunnyProfile(db, cfg, fetchImpl);
    const r = await createBunnyOrder(db, cfg, { productId: upstreamId, quantity, sellingPrice: unitPrice }, fetchImpl);
    if (!r.ok) {
      if (r.unknown) return { ok: false, unknown: true, error: r.error };
      return { ok: false, clear: true, status: r.status, error: r.error };
    }
    const after = await fetchBunnyProfile(db, cfg, fetchImpl);
    return {
      ok: true, orderGroup: r.orderCode, items: r.deliveryItems,
      spentBefore: before.ok ? before.profile.totalSpent : null,
      spentAfter: after.ok ? after.profile.totalSpent : null,
    };
  }
  const r = await buyUpstream(db, cfg, { productId: upstreamId, quantity, currency }, fetchImpl);
  if (r.ok) return { ok: true, orderGroup: r.orderGroup, items: r.items.join('\n'), spentBefore: null, spentAfter: null };
  // buyUpstream marks network failures in its error string; those are unproven outcomes, not clear refusals.
  if (String(r.error || '').startsWith('upstream_unreachable')) return { ok: false, unknown: true, error: r.error };
  return { ok: false, clear: true, status: r.status, error: r.error };
}
