// shop. store: dual product sources (local = added manually by admins / API = bound upstream), product-level required fields,
// and a self-set 6-digit order-lookup password per order (stored as an HMAC hash, same policy as verification codes in codes.js).
// Retail receiving (finalized 2026-11-11 19:06): the receiving address / network label / payment instructions are configured in the HQ console
// (the settings shop group); the pending-payment receipt and the lookup page display them per configuration; unconfigured honestly shows to-be-configured.
// The HQ admin's "confirm payment" remains the state-advance entry (after confirmation: local manual shipping / API automatic fulfillment / Buff async fulfillment).
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { page, rv, esc } from './chrome.js';
import { getSetting } from './settings.js';
import { audit } from './db.js';
import { upstreamConfigured, buffStatus, buffCheck, buffOrder } from './upstream.js';
import { providerName, PROVIDER_DOT_COLORS, buyFromProvider, fetchProviderLiveQuote } from './shop-providers.js';
import { pick, LANGS } from './i18n.js';
import { resolveProductImage } from './product-image.js';
import { SHOP_SEARCH_CLIENT_JS, shopLangKey } from './shop-search.js';
import { getSearchKeysMap } from './shop-search-keys.js';
import { siteSubject } from './billing.js';
import { walletSpend, walletBalance, usdToCents } from './wallet.js';
import { emailOk } from './ident-norm.js'; /* loopcont14 */
import { bwTs } from './bw-time.js'; /* loopcont15 */
import { getProduct, copySrcHash } from './shop-product.js'; /* decouple-d3 */
export { getProduct, copySrcHash }; /* decouple-d3: re-export, existing importers unchanged */

// —— Copy (shop namespace dictionary, T-27): status/Buff row labels are fully exported in 15 languages;
// consumers keep the LABEL[lang] access shape (pick already merges with en fallback) ——
export const STATUS_LABEL = Object.fromEntries(LANGS.map(l => [l, pick('shop', l).status]));
export const BUFF_LINE_LABEL = Object.fromEntries(LANGS.map(l => [l, pick('shop', l).buffLine]));

// —— Receiving information (HQ-configured; the user surface calls it only the "receiving address"; all three empty = unconfigured) ——
export function paymentInfo(db, cfg) {
  const address = (getSetting(db, 'shopPayAddress') || cfg.shopPayAddress || '').trim();
  const network = (getSetting(db, 'shopPayNetwork') || cfg.shopPayNetwork || '').trim();
  const note = (getSetting(db, 'shopPayNote') || cfg.shopPayNote || '').trim();
  if (!address && !network && !note) return null;
  return { address, network, note };
}
export function paymentNote(db, cfg, lang) {
  const s = pick('shop', lang);
  if (paymentInfo(db, cfg)) return s.payNoteOk;
  return s.payUnconfigured;
}

export const ORDER_STATUSES = ['pending_payment', 'processing', 'shipped', 'completed', 'cancelled', 'fulfill_error', 'refund_requested', 'refund_approved', 'refunded'];

// —— Order-lookup password HMAC (same policy as codes.js: stored as an HMAC hash, never plaintext; when the key is unconfigured, random per process) ——
let fallbackKey = null;
function hmacKey(cfg) {
  if (cfg.codeHmacKey) return cfg.codeHmacKey;
  if (!fallbackKey) fallbackKey = randomBytes(32).toString('hex');
  return fallbackKey;
}
export const lookupHmac = (cfg, orderNo, password) =>
  createHmac('sha256', hmacKey(cfg)).update(`lookup|${orderNo}|${password}`).digest('hex');
export function verifyLookup(db, cfg, orderNo, password) {
  const row = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(String(orderNo || '').trim());
  if (!row || !row.lookup_hmac) return null; /* loop111: NULL hmac threw Buffer.from(null) */
  const expected = Buffer.from(String(row.lookup_hmac), 'utf8');
  const actual = Buffer.from(lookupHmac(cfg, row.order_no, String(password || '')), 'utf8');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return row;
}

// —— Order-lookup brute-force guard (T-73 S-2): failures counted per order number; 5 failures lock for 30 minutes (policy aligned with
// codes.js CODE_MAX_ATTEMPTS=5). During the lock everything is rejected (even the correct password; check the lock before
// verifying the password, so the lock cannot be used as a verification oracle). The three lookup entries (lookup / after-sales / cancel) all pass through here.
// Counts are recorded in lookup_guards rows only for orders that really exist; success deletes the row and resets; when a lock triggers the count resets to zero,
// giving a fresh 5 chances after expiry. Returns { row } | { locked:true } | { bad:true }.
export const LOOKUP_MAX_FAILS = 5;
export const LOOKUP_LOCK_MS = 30 * 60 * 1000;
export function verifyLookupGuarded(db, cfg, orderNo, password, now = Date.now()) {
  const no = String(orderNo || '').trim();
  const guard = db.prepare('SELECT * FROM lookup_guards WHERE order_no = ?').get(no);
  if (guard && guard.locked_until > now) return { locked: true };
  const row = verifyLookup(db, cfg, no, password);
  if (row) {
    if (guard) db.prepare('DELETE FROM lookup_guards WHERE order_no = ?').run(no);
    return { row };
  }
  const exists = db.prepare('SELECT id FROM orders WHERE order_no = ?').get(no);
  if (exists) {
    const fails = (guard?.fails || 0) + 1;
    if (fails >= LOOKUP_MAX_FAILS) {
      db.prepare(`INSERT INTO lookup_guards (order_no, fails, locked_until, updated_at) VALUES (?,0,?,?)
        ON CONFLICT(order_no) DO UPDATE SET fails = 0, locked_until = excluded.locked_until, updated_at = excluded.updated_at`)
        .run(no, now + LOOKUP_LOCK_MS, now);
      return { locked: true };
    }
    db.prepare(`INSERT INTO lookup_guards (order_no, fails, locked_until, updated_at) VALUES (?,?,0,?)
      ON CONFLICT(order_no) DO UPDATE SET fails = excluded.fails, updated_at = excluded.updated_at`)
      .run(no, fails, now);
  }
  return { bad: true };
}

// —— Required-field spec: [{ name, label, type: email|text|number, required }] ——
export const FIELD_TYPES = ['email', 'text', 'number'];
export function parseFieldSpec(json) {
  try {
    const arr = JSON.parse(json || '[]');
    if (!Array.isArray(arr)) return [];
    return arr.filter(f => f && /^[a-z][a-z0-9_]{0,31}$/.test(String(f.name || '')) && FIELD_TYPES.includes(f.type))
      .slice(0, 8)
      .map(f => ({ name: String(f.name), label: String(f.label || f.name).slice(0, 40), type: f.type, required: Boolean(f.required) }));
  } catch { return []; }
}
export function buildFieldSpec(rows) {
  const out = [];
  const seen157 = new Set();
  for (const r of rows || []) {
    const name = String(r.name || '').trim().toLowerCase();
    const label157 = String(r.label || '').trim();
    /* loop157: a half-filled row (label/required/non-default type
       stated, name blank) was silently dropped and the product
       created without the field the operator typed. A wholly
       blank row (the rendered default) still skips. */
    if (!name) {
      if (label157 || r.required || (r.type && r.type !== 'text'))
        return { ok: false, error: 'field_partial' };
      continue;
    }
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(name)) return { ok: false, error: 'field_name' };
    if (!FIELD_TYPES.includes(r.type)) return { ok: false, error: 'field_type' };
    /* loop157: duplicate names both landed (the buyer form then
       asks twice / one value overwrites); an over-cap label was
       truncated (the box now states maxlength=40). */
    if (seen157.has(name)) return { ok: false, error: 'field_dup' };
    if (label157.length > 40) return { ok: false, error: 'field_label' };
    seen157.add(name);
    out.push({ name, label: label157 || name, type: r.type, required: Boolean(r.required) });
  }
  /* loop157: a 9th stated row fell off the slice silently. */
  if (out.length > 8) return { ok: false, error: 'field_count' };
  return { ok: true, spec: out };
}
export function validateFieldValues(spec, values) {
  const clean = {};
  for (const f of spec) {
    /* loopcont14: an object/array/bool value String()-ed into
       "[object Object]"/"true" and was stored as the buyer's delivery
       info; an over-long value was silently truncated at 500 (a
       truncated delivery email is a paid order sent nowhere). Refuse
       loudly instead. JSON numbers stay welcome on number fields. */
    const raw = values?.[f.name];
    if (raw !== undefined && raw !== null && typeof raw !== 'string'
      && !(f.type === 'number' && typeof raw === 'number' && Number.isFinite(raw))) {
      return { ok: false, error: 'field_required', field: f.name };
    }
    const v = String(raw ?? '').trim();
    if (v.length > 500) return { ok: false, error: 'field_too_long', field: f.name };
    if (f.required && !v) return { ok: false, error: 'field_required', field: f.name };
    if (v && f.type === 'email' && !emailOk(v)) return { ok: false, error: 'field_email', field: f.name };
    if (v && f.type === 'number' && (v.length > 30 || !/^-?\d+(\.\d+)?$/.test(v))) return { ok: false, error: 'field_number', field: f.name };
    if (v) clean[f.name] = v;
  }
  return { ok: true, values: clean };
}

/* loopcont14: a refund address is one token (chain address / account
   id). Internal whitespace/control or >300 chars was stored verbatim
   (then silently sliced at 300 in openAfterSale) — a garbled address
   on a money-out path. Validate at every door, refuse, never slice. */
export function validRefundAddress(addr) {
  const a = typeof addr === 'string' ? addr.trim() : '';
  return a.length >= 8 && a.length <= 300 && !/[\u0000-\u0020\u007f]/.test(a);
}

// —— Product / order data ——
// Shelf order (store S1, 2026-12-14): the on-sale shelf sorts by stock tier
// (freshStock 12h semantics: fresh>0 or no cache, then stale/unknown, then
// fresh sold-out), SHOP_CATEGORIES order (empty/invalid last), base name
// NOCASE, currency, price, id — a total order, so every surface paging this
// list (storefront, chat catalog, internal/TG catalog) agrees. The HQ full
// list keeps id DESC. SHOP_CATEGORIES/STOCK_FRESH_MS are defined below;
// referencing them here is safe because this runs after module init.
export const listProducts = (db, { onSaleOnly = false, now = Date.now() } = {}) => {
  if (!onSaleOnly) return db.prepare('SELECT * FROM products ORDER BY id DESC').all();
  const freshAfter = now - STOCK_FRESH_MS;
  const catCase = SHOP_CATEGORIES.map((c, i) => `WHEN '${c}' THEN ${i}`).join(' ');
  return db.prepare(`SELECT * FROM products WHERE status = 'on' ORDER BY
    CASE
      WHEN stock_cache IS NOT NULL AND stock_synced_at >= ? AND stock_cache <= 0 THEN 2
      WHEN stock_cache IS NOT NULL AND (stock_synced_at IS NULL OR stock_synced_at < ?) THEN 1
      ELSE 0
    END,
    CASE category ${catCase} ELSE ${SHOP_CATEGORIES.length} END,
    name COLLATE NOCASE ASC, currency ASC, price ASC, id ASC`).all(freshAfter, freshAfter);
};
// getProduct moved verbatim to shop-product.js (decouple-d3), re-exported above.

// —— Shelf categories (T-117 design section 1.2): our own fixed key set; the upstream has no categories.
// Display names live in the shop dictionary (cats.*); a product with category '' is uncategorized (shows under "All" only). ——
export const SHOP_CATEGORIES = ['ai-account', 'ai-api', 'media-sub', 'vpn-proxy', 'software', 'social', 'education', 'other'];
export const isCategory = (v) => SHOP_CATEGORIES.includes(String(v || ''));

// —— Product copy i18n (T-117 design sections 1.1/1.3/1.5): product_i18n rows keyed (product_id, lang);
// the four primary languages are the ones completeness is reported in (the table itself accepts any site lang). ——
export const I18N_PRIMARY_LANGS = ['zh', 'en', 'ru', 'vi'];
export const nameSrcHash = (upstreamName) => {
  const s = String(upstreamName || '');
  return s ? createHash('sha256').update(s).digest('hex').slice(0, 16) : '';
};
// copySrcHash moved verbatim to shop-product.js (decouple-d3), re-exported above.
export const getProductI18n = (db, productId) =>
  db.prepare('SELECT * FROM product_i18n WHERE product_id = ?').all(Number(productId));

// Display-layer repair for Bunny's dead-emoji fallback (T-141, user-approved
// 2026-11-24): in the upstream copy of a few products a custom emoji died in
// Bunny's own storage and what reached us is a lone '?' standing as its own
// token — mid-name ('Full API ? 500 Million Credits') or leading a cleaned
// description ('? Get 500 Million…', the tg-emoji fallback char left after
// cleanBunnyText strips the tags). The stored original is NEVER rewritten
// (upstream-original rule; order snapshots keep it byte-for-byte) — this
// runs only on resolved DISPLAY copy, and if upstream ever fixes its data
// the display follows automatically. A '?' is stripped only when it stands
// alone as a token AND more copy follows it: an attached question mark
// ('What?') and a trailing standalone '?' (a real question's ending, e.g.
// French-style spacing) are left exactly as written.
export function stripDeadEmojiMark(s) {
  const v = String(s || '');
  if (!v.includes('?')) return v;
  return v
    .replace(/(^|\s)\?(?=\s)/g, '$1')
    .replace(/[ ]{2,}/g, ' ')
    .replace(/^ +/, '');
}

// Display-layer decorative-emoji strip (T-145, 2026-11-25): upstream
// (Bunny) copy sprinkles marketing emoji (⭐💎✅⚡…) through product
// names and descriptions. The stored original is NEVER rewritten —
// the upstream-original rule, the verbatim sync comparison and order
// snapshots all read the base columns — so, exactly like
// stripDeadEmojiMark above, this runs only on the resolved DISPLAY
// string inside productCopy, AFTER the translation row has been
// picked (translated rows carry the same emoji, generated from the
// original; cleaning before the pick would leave them untouched).
// copySrcHash hashes the base columns, so translation staleness is
// unaffected. Ranges are the decorative/symbol planes only; semantic
// ranges are deliberately kept: arrows 2190–21FF, math/currency
// signs, CJK punctuation and all letters. One documented trade-off:
// ✦ U+2726 sits inside 2700–27BF and is stripped here as decoration
// (HQ and order snapshots still show the original byte-for-byte).
// ZWJ (U+200D) is stripped with the emoji it joined, so no sequence
// residue survives; variation selector U+FE0F and the keycap
// combiner U+20E3 go with their base symbols.
const DISPLAY_EMOJI_RE = /[\u{1F1E6}-\u{1F1FF}\u{1F300}-\u{1F5FF}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}\u{1F700}-\u{1F77F}\u{1F780}-\u{1F7FF}\u{1F800}-\u{1F8FF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{2B00}-\u{2BFF}\u{231A}-\u{231B}\u{23E9}-\u{23EC}\u{23F0}\u{23F3}\u{25AA}-\u{25AB}\u{25B6}\u{25C0}\u{25FB}-\u{25FE}\u{2934}-\u{2935}\u{3030}\u{303D}\u{3297}\u{3299}\u{200D}\u{20E3}\u{FE0F}]/gu;
export function stripDisplayEmoji(s) {
  const v = String(s || '');
  return v
    .replace(DISPLAY_EMOJI_RE, '')
    .replace(/[ ]{2,}/g, ' ')
    .replace(/^ +/, '')
    .replace(/\n +/g, '\n')
    .replace(/ +(\n|$)/g, '$1');
}

// User-surface copy resolution (design section 1.3): per field, current-language row -> en row -> zh row -> base columns.
// The base products.name/description are the final fallback (for imported products the en row is seeded with the proofread
// name at import time), so resolution always yields a value and untranslated languages never block a listing.
export function productCopy(db, product, lang) {
  const byLang = Object.fromEntries(getProductI18n(db, product.id).map(r => [r.lang, r]));
  const chain = [byLang[lang], byLang.en, byLang.zh];
  const take = (field, base) => {
    for (const r of chain) { const v = r?.[field]; if (v && String(v).trim()) return String(v); }
    return base || '';
  };
  const displayClean = (s) => stripDisplayEmoji(stripDeadEmojiMark(s));
  return {
    name: displayClean(take('name', product.name)),
    description: displayClean(take('description', product.description)),
    howToUse: take('how_to_use', ''),
    afterSaleNote: take('after_sale_note', ''),
  };
}

// Write one language row; saving re-stamps name_src_hash from the product's current upstream_name (the stale-clearing
// action of design section 1.5 — an upstream rename alone never touches existing rows).
// Name/description are NOT length-capped here (owner native-content ruling 2026-11-19): they mirror upstream copy
// verbatim, the columns are TEXT (no storage limit) and no surface truncates them, so a writer-side cap would
// silently rewrite upstream content. The caps on how_to_use / after_sale_note stay — those are HQ-authored fields.
export function upsertProductI18n(db, product, lang, fields, updatedBy = '', extra = null) {
  db.prepare(`INSERT INTO product_i18n (product_id, lang, name, description, how_to_use, after_sale_note, name_src_hash, updated_at, updated_by)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(product_id, lang) DO UPDATE SET name = excluded.name, description = excluded.description,
      how_to_use = excluded.how_to_use, after_sale_note = excluded.after_sale_note,
      name_src_hash = excluded.name_src_hash, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(product.id, String(lang), String(fields.name || ''), String(fields.description || ''),
      String(fields.howToUse ?? fields.how_to_use ?? '').slice(0, 4000), String(fields.afterSaleNote ?? fields.after_sale_note ?? '').slice(0, 2000),
      nameSrcHash(product.upstream_name), Date.now(), String(updatedBy || ''));
  // Provenance stamp (shop i18n batch): only machine-translation writes pass `extra`; human/seed writes
  // leave origin/src_hash exactly as they were (defaults 'human' / ''), so authorship is never rewritten.
  if (extra && (extra.origin || extra.srcHash != null)) {
    db.prepare('UPDATE product_i18n SET origin = ?, src_hash = ? WHERE product_id = ? AND lang = ?')
      .run(String(extra.origin || 'human'), String(extra.srcHash || ''), product.id, String(lang));
  }
  return db.prepare('SELECT * FROM product_i18n WHERE product_id = ? AND lang = ?').get(product.id, String(lang));
}

// Per-primary-language state for the HQ translation matrix: 'ok' | 'stale' (written against an older upstream name) | 'missing'
export function productI18nState(db, product) {
  const byLang = Object.fromEntries(getProductI18n(db, product.id).map(r => [r.lang, r]));
  const cur = nameSrcHash(product.upstream_name);
  const state = {};
  for (const lang of I18N_PRIMARY_LANGS) {
    const r = byLang[lang];
    if (!r || !String(r.name || '').trim()) state[lang] = 'missing';
    else if (cur && r.name_src_hash !== cur) state[lang] = 'stale';
    else state[lang] = 'ok';
  }
  return state;
}

// Warranty days from the upstream warranty_info snapshot (design sections 1.1/3.5): a positive number of days,
// 0 = info recorded but no warranty days found (shown honestly as "no warranty"), null = nothing recorded (legacy products: no badge).
// Accepts a bare number, a "30 days / 30天" style string, or an object carrying the days under a common key;
// anything unparseable yields 0 so HQ can mark the real days by hand (design section 3.5 fallback).
export function warrantyDaysOf(product) {
  const raw = product?.warranty_info;
  if (raw == null || raw === '') return null;
  let v = raw;
  try { v = JSON.parse(raw); } catch { /* keep the raw string */ }
  if (typeof v === 'number') return Number.isFinite(v) ? Math.max(0, Math.floor(v)) : null;
  if (typeof v === 'string') {
    const m = v.match(/(\d+)\s*(?:days?|天)/i);
    return m ? Number(m[1]) : 0;
  }
  if (v && typeof v === 'object') {
    for (const k of ['days', 'warranty_days', 'warrantyDays', 'duration_days', 'period_days', 'warranty']) {
      if (v[k] != null) { const n = Number(v[k]); if (Number.isFinite(n)) return Math.max(0, Math.floor(n)); }
    }
    return 0;
  }
  return null;
}

// —— Tiered retail pricing RETIRED 2026-11-23 (owner ruling: 一并退场) ——
// The T-117 tiered formula chain that once lived here (a settings-driven tier table plus an
// uplift-points reader) was deleted together with its last consumer, the deprecated onsale
// uplift tool. Pricing has exactly one rule now: pullPriceFor (cost x 1.075, below).

// Category suggestion at import time (design section 1.2: keyword default, human confirms): a name-keyword
// heuristic only — the HQ operator can always override with the radio group on the import form.
export function suggestCategory(name) {
  const s = String(name || '').toLowerCase();
  if (/vpn|proxy|nord|surfshark|expressvpn|proton\s*vpn/.test(s)) return 'vpn-proxy';
  if (/netflix|spotify|youtube|disney|hulu|hbo|prime video|apple tv|crunchyroll/.test(s)) return 'media-sub';
  if (/\bapi\b|api key|token pack|credits? pack/.test(s)) return 'ai-api';
  if (/chatgpt|claude|gemini|gpt|openai|midjourney|deepseek|perplexity/.test(s)) return 'ai-account';
  if (/office|microsoft|ms365|windows|adobe|notion|canva/.test(s)) return 'software';
  if (/linkedin|twitter|instagram|telegram|facebook|tiktok|discord/.test(s)) return 'social';
  if (/student|edu\b|coursera|udemy|duolingo/.test(s)) return 'education';
  if (/hotmail|outlook|gmail|email|mail account/.test(s)) return 'other';
  return 'other';
}

// —— Product sources (T-117 design section 2.4): one shelf row, one or more supply sources ——
// The map table is authoritative; products.upstream_provider / upstream_id mirror the primary row for the
// pre-existing read surfaces. Legacy api products without map rows resolve through the mirror alone.
export const listProductSources = (db, productId) =>
  db.prepare(`SELECT * FROM product_source_map WHERE product_id = ? ORDER BY CASE role WHEN 'primary' THEN 0 ELSE 1 END, provider ASC`).all(Number(productId));

export function productSources(db, product) {
  const rows = listProductSources(db, product.id);
  if (rows.length) {
    return rows.map(r => ({
      provider: r.provider, upstreamId: r.upstream_id, upstreamName: r.upstream_name || '',
      role: r.role, costUsdt: r.cost_snapshot, costNative: r.cost_native, costCurrency: r.cost_currency || '',
    }));
  }
  if (product.source === 'api' && product.upstream_id) {
    const cur = String(product.cost_currency || 'USDT');
    return [{
      provider: product.upstream_provider || 'tunvn', upstreamId: product.upstream_id, upstreamName: product.upstream_name || '',
      role: 'primary', costUsdt: (cur === 'USDT' || cur === 'USD') ? product.cost_price : null, costCurrency: cur,
    }];
  }
  return [];
}

// Insert or replace one source binding; making a source primary demotes the others and re-mirrors the
// products row (binding, upstream name and native cost snapshot all follow the primary source).
export function upsertProductSource(db, productId, { provider, upstreamId, upstreamName = '', role = 'secondary', costUsdt = null, costNative = null, costCurrency = '' }) {
  const now = Date.now();
  if (role === 'primary') db.prepare(`UPDATE product_source_map SET role = 'secondary', updated_at = ? WHERE product_id = ? AND provider != ?`).run(now, Number(productId), String(provider));
  db.prepare(`INSERT INTO product_source_map (product_id, provider, upstream_id, upstream_name, role, cost_snapshot, cost_native, cost_currency, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(product_id, provider) DO UPDATE SET upstream_id = excluded.upstream_id, upstream_name = excluded.upstream_name,
      role = excluded.role, cost_snapshot = excluded.cost_snapshot, cost_native = excluded.cost_native, cost_currency = excluded.cost_currency, updated_at = excluded.updated_at`)
    .run(Number(productId), String(provider), String(upstreamId), String(upstreamName || ''), role, costUsdt, costNative, String(costCurrency || ''), now, now);
  syncProductSourceMirror(db, productId);
  return listProductSources(db, productId);
}

export function syncProductSourceMirror(db, productId) {
  const rows = listProductSources(db, productId);
  const primary = rows.find(r => r.role === 'primary') || rows[0] || null;
  if (!primary) {
    db.prepare('UPDATE products SET upstream_provider = NULL, upstream_id = NULL, updated_at = ? WHERE id = ?').run(Date.now(), Number(productId));
    return;
  }
  if (primary.role !== 'primary') {
    db.prepare(`UPDATE product_source_map SET role = 'primary', updated_at = ? WHERE product_id = ? AND provider = ?`).run(Date.now(), Number(productId), primary.provider);
  }
  // The products-row cost columns are the primary source's native-currency snapshot (HQ cost column);
  // cost_snapshot on the map row is the USDT-converted value and never overwrites the native columns.
  if (primary.cost_native != null) {
    db.prepare('UPDATE products SET upstream_provider = ?, upstream_id = ?, upstream_name = ?, cost_price = ?, cost_currency = ?, updated_at = ? WHERE id = ?')
      .run(primary.provider, primary.upstream_id, primary.upstream_name || null, primary.cost_native, primary.cost_currency || 'USDT', Date.now(), Number(productId));
    return;
  }
  db.prepare('UPDATE products SET upstream_provider = ?, upstream_id = ?, upstream_name = ?, updated_at = ? WHERE id = ?')
    .run(primary.provider, primary.upstream_id, primary.upstream_name || null, Date.now(), Number(productId));
}

export function removeProductSource(db, productId, provider) {
  db.prepare('DELETE FROM product_source_map WHERE product_id = ? AND provider = ?').run(Number(productId), String(provider));
  syncProductSourceMirror(db, productId);
  return listProductSources(db, productId);
}

// Upstream call evidence (design section 3.2): request summaries only — delivery plaintext never lands here.
export function logUpstreamCall(db, { orderId = null, provider = '', endpoint = '', summary = '', status = null, orderCode = '', spentBefore = null, spentAfter = null, ms = 0 }) {
  db.prepare(`INSERT INTO upstream_calls (order_id, provider, endpoint, request_summary, response_status, order_code, total_spent_before, total_spent_after, ms, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .run(orderId, String(provider), String(endpoint), String(summary || '').slice(0, 500), status, String(orderCode || ''), spentBefore, spentAfter, Math.max(0, Math.round(ms) || 0), Date.now());
}
export const listUpstreamCalls = (db, orderId) =>
  db.prepare('SELECT * FROM upstream_calls WHERE order_id = ? ORDER BY id ASC').all(Number(orderId));

// Purchase quantity cap (design section 4.4): min(100, stock_cache) once a stock cache exists; the legacy flat 100 otherwise.
// The cache is a display value — fulfillment re-checks live stock — but the cap keeps the shelf honest between syncs.
export const stockCap = (product) =>
  product?.stock_cache == null ? 100 : Math.max(0, Math.min(100, Number(product.stock_cache) || 0));

// Display-stock freshness (T-218): the stock cache is refreshed by the 6-hourly stock sync
// (systemd botwork-stock-refresh). A cache older than two sync periods (12h) — or one with no
// sync timestamp at all — is NOT a fact the shelf may state: every surface that prints a
// precise "N left" or a sold-out claim must go through freshStock and treat a stale cache
// exactly like no cache (null). The 2026-12-01..04 incident is the reason: the sync died
// silently for three days and the shelf kept quoting a frozen "897 left" for a product the
// upstream had delisted, while checkout (live quote) correctly refused. stockCap above is
// deliberately NOT freshness-gated: it is only a pre-check bound, the live quote at order
// time is authoritative, and a stale-high cap can never sell an item that is not there.
export const STOCK_FRESH_MS = 12 * 3600 * 1000;
export function freshStock(product, now = Date.now()) {
  if (product?.stock_cache == null) return null;
  const at = Number(product.stock_synced_at) || 0;
  if (!at || now - at > STOCK_FRESH_MS) return null;
  return Number(product.stock_cache) || 0;
}

export function newOrderNo() {
  // T-73 S-2: random segment widened from 2 bytes to 6 bytes (48 bits); a guessable timestamp no longer makes the order number guessable
  return `BW${Date.now().toString(36).toUpperCase()}${randomBytes(6).toString('hex').toUpperCase()}`;
}

// —— Pull pricing rule (owner ruling 2026-11-19; single source of truth, the catalog pull tool
// imports this from here): a pull-priced row's retail price is derived from its USDT cost at
// ceil-cent(cost x 1.075) — the median of the owner's 5-10% band, rounded UP to the cent, never
// below cost. Hand-set prices (price_mode='manual') never pass through here.
export const PULL_MARKUP = 1.075;
const ceilCent = (v) => Math.ceil((v - 1e-9) * 100) / 100;
export function pullPriceFor(costUsdt) {
  const c = Number(costUsdt);
  if (!Number.isFinite(c) || c <= 0) return null;
  return Math.max(ceilCent(c * PULL_MARKUP), c);
}

// —— Realtime price quote (2026-11-20, owner-spotted float risk): the shelf price of a pull-priced
// product is a snapshot from the last catalog pull, while upstream costs float between pulls and
// fulfillment buys at the upstream's CURRENT price — selling from the snapshot can book a loss.
// A pull-priced product (source='api' + price_mode='auto' + a primary source binding) is therefore
// re-quoted against its primary source at order time; the fresh retail price follows the very same
// pull rule above. Manual-priced and local products never quote ({ mode:'manual' }) — a hand-set
// price is final. Quote outcomes:
//   { mode:'live', ok:true, provider, unitPrice, costUsdt, stock }  stock may be null (unknown)
//   { mode:'live', ok:false, error:'quote_unavailable' }            fetch failed / delisted / cost unusable
//   { mode:'live', ok:false, error:'quote_no_stock', stock }        live stock known and below quantity
// The TunVN catalog's quantity-discount tiers are deliberately NOT applied: the non-discount cost
// is the conservative basis (if the upstream charges less at buy time, the margin only grows).
export async function livePriceQuote(db, cfg, product, { quantity = 1, fetchImpl } = {}) {
  if (!product || product.source !== 'api' || product.price_mode !== 'auto') return { mode: 'manual' };
  const sources = productSources(db, product);
  const primary = sources.find((s) => s.role === 'primary') || sources[0] || null;
  if (!primary) return { mode: 'manual' };
  const cur = String(product.currency || 'USDT');
  if (cur !== 'USDT' && cur !== 'USD') return { mode: 'live', ok: false, error: 'quote_unavailable' };
  const q = await fetchProviderLiveQuote(db, cfg, primary.provider, primary.upstreamId, fetchImpl);
  if (!q.ok) return { mode: 'live', ok: false, error: 'quote_unavailable' };
  if (q.stock != null && q.stock < quantity) return { mode: 'live', ok: false, error: 'quote_no_stock', stock: q.stock };
  const unitPrice = pullPriceFor(q.costUsdt);
  if (unitPrice == null) return { mode: 'live', ok: false, error: 'quote_unavailable' };
  return { mode: 'live', ok: true, provider: primary.provider, unitPrice, costUsdt: q.costUsdt, stock: q.stock };
}

export function createOrder(db, cfg, { product, quantity, fieldValues, lookupPassword, userId = null, unitPrice = null, cartGroup = null, buyIdem = null }) { /* loopcont20 */
  const orderNo = newOrderNo();
  const now = Date.now();
  const unit = unitPrice != null && Number.isFinite(Number(unitPrice)) ? Number(unitPrice) : product.price;
  const amount = Math.round(unit * quantity * 10000) / 10000;
  // Warranty snapshot (T-117 design section 3.5): the product's warranty_info is frozen onto the order, so a
  // later product edit, re-price or delisting never rewrites the warranty a sold order was promised.
  const info = db.prepare(`INSERT INTO orders (order_no, product_id, product_name, quantity, amount, currency, field_values, lookup_hmac, user_id, status, warranty_snapshot, cart_group, buy_idem, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,'pending_payment',?,?,?,?,?)`)
    .run(orderNo, product.id, product.name, quantity, amount, product.currency, JSON.stringify(fieldValues), lookupHmac(cfg, orderNo, lookupPassword), userId, product.warranty_info ?? null, cartGroup || null, buyIdem || null, now, now); /* loopcont20 */
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(info.lastInsertRowid);
}

export function setOrderStatus(db, id, status, extra = {}) {
  const sets = ['status = ?', 'updated_at = ?'];
  const vals = [status, Date.now()];
  for (const k of ['upstream_order_group', 'upstream_batch_id', 'fulfill_detail', 'delivery_items', 'error', 'upstream_provider', 'upstream_cost']) {
    if (extra[k] !== undefined) { sets.push(`${k} = ?`); vals.push(extra[k] === null ? null : String(extra[k])); } /* loop111: null cost stored as text 'null' */
  }
  vals.push(Number(id));
  db.prepare(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(Number(id));
}

// Balance payment for a shop order (T-175 W2; design 3.2: a new mark-paid
// source, the fulfillment discipline untouched). Only an order owned by a
// signed-in account can be balance-paid (guest orders have no wallet).
// Claim discipline mirrors the Stars mark-paid exactly: ONE conditional
// update stamps pay_channel='balance' + a synthetic single-use charge id;
// the wallet spend follows, and a refused spend (insufficient / frozen /
// over the $200 single-payment cap) rolls the claim back so the order is
// payable again by any other leg — nothing is ever half-charged. The
// order amount is the frozen order-time figure, converted with the
// wallet engine's pinned rounding rule.
export async function payOrderWithBalance(db, cfg, order, { fetchImpl, actor = 'internal:balance' } = {}) {
  if (!order) return { ok: false, error: 'not_found' };
  /* loop111: claim stamped + spend landed, then a crash before
     confirmOrderPaid left the order pending_payment forever — every
     retry answered not_payable with the money already taken. Our own
     synthetic charge id on a still-pending order is a RESUME: the
     spend below is idempotent per order, so re-running converges
     whether the crash was before or after it. */
  const chargeId = `wallet:${order.order_no}`;
  const resuming = order.status === 'pending_payment' && order.pay_charge_id === chargeId;
  if (order.status !== 'pending_payment' || (order.pay_charge_id && !resuming)) return { ok: false, error: 'not_payable' };
  if (!order.user_id) return { ok: false, error: 'no_wallet_owner' };
  const cur = String(order.currency || '').toUpperCase();
  if (cur !== 'USD' && cur !== 'USDT') return { ok: false, error: 'currency_unsupported' };
  const amountCents = usdToCents(order.amount);
  /* loop111: a sub-cent amount (10.9949) was silently rounded to
     1099c — under/over-charging the frozen order figure. The wallet
     book is integer cents; refuse, never re-price (loopnight99 twin). */
  if (amountCents === null || amountCents <= 0
    || Math.abs(Number(order.amount) * 100 - amountCents) > 1e-6) return { ok: false, error: 'bad_amount' };
  const subject = siteSubject(order.user_id);
  if (!resuming) {
    const claim = db.prepare(`UPDATE orders SET pay_channel = 'balance', pay_charge_id = ?, updated_at = ?
      WHERE id = ? AND pay_charge_id IS NULL AND status = 'pending_payment'`).run(chargeId, Date.now(), order.id);
    if (!claim.changes) return { ok: false, error: 'not_payable' };
  }
  const spend = walletSpend(db, {
    subject, amountCents, kind: 'spend_shop',
    refType: 'shop_order', refId: order.order_no,
    idempotencyKey: `shoporder:${order.order_no}`, actor,
  });
  if (!spend.ok) {
    db.prepare(`UPDATE orders SET pay_channel = NULL, pay_charge_id = NULL, updated_at = ?
      WHERE id = ? AND pay_charge_id = ?`).run(Date.now(), order.id, chargeId);
    return { ok: false, error: spend.error };
  }
  audit(db, actor, 'order_mark_paid_balance', `${order.order_no} $${(amountCents / 100).toFixed(2)} from wallet of ${subject}${resuming ? ' (resumed)' : ''}`);
  const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
  const advanced = await confirmOrderPaid(db, cfg, fresh, { fetchImpl, actor });
  return { ok: true, order: advanced, balanceCents: spend.balanceCents, resumed: resuming };
}

// Card payment landing for a shop order (T-195: the Waffo card leg). The
// webhook calls this after a verified order.completed. Claim discipline
// mirrors the Stars mark-paid exactly: ONE conditional update stamps
// pay_channel='waffo' + the Waffo payment id while the order is still
// pending_payment and unmarked, so the paid advance runs at most once
// per order. A replay carrying the SAME payment id is an alreadyPaid
// no-op; a DIFFERENT payment id on a marked order is a double payment —
// the caller audits it and nothing is ever fulfilled twice.
export async function markShopOrderPaidWaffo(db, cfg, order, { paymentId, fetchImpl, actor = 'waffo:webhook' } = {}) {
  if (!order) return { ok: false, error: 'not_found' };
  const pid = String(paymentId || '').trim();
  if (!pid) return { ok: false, error: 'bad_payment_id' };
  if (order.pay_charge_id) {
    if (order.pay_charge_id === pid) {
      /* loop111: same payment, order still pending = the first
         delivery claimed then died before the advance. Replay must
         RESUME confirmOrderPaid, not alreadyPaid-strand it. */
      if (order.status === 'pending_payment') {
        const advanced = await confirmOrderPaid(db, cfg, order, { fetchImpl, actor });
        return { ok: true, resumed: true, order: advanced };
      }
      return { ok: true, alreadyPaid: true, order };
    }
    return { ok: false, error: 'already_paid', order };
  }
  if (order.status !== 'pending_payment') return { ok: false, error: 'not_payable', order };
  const claim = db.prepare(`UPDATE orders SET pay_channel = 'waffo', pay_charge_id = ?, updated_at = ?
    WHERE id = ? AND pay_charge_id IS NULL AND status = 'pending_payment'`).run(pid, Date.now(), order.id);
  if (!claim.changes) {
    // Lost a concurrent race: re-read and answer from the winner's facts.
    const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    if (fresh?.pay_charge_id === pid) return { ok: true, alreadyPaid: true, order: fresh };
    if (fresh?.pay_charge_id) return { ok: false, error: 'already_paid', order: fresh };
    return { ok: false, error: 'not_payable', order: fresh };
  }
  audit(db, actor, 'order_mark_paid_waffo', `${order.order_no} payment=${pid}`);
  const marked = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
  const advanced = await confirmOrderPaid(db, cfg, marked, { fetchImpl, actor });
  return { ok: true, order: advanced };
}

// Fetch a shop order by its public order number (null when absent). The
// sub-order and shop-order number namespaces are disjoint by construction
// (BWSUB-… vs BW<base36><hex>), so a lookup here never shadows a
// subscription-family order.
export function getShopOrder(db, orderNo) {
  return db.prepare('SELECT * FROM orders WHERE order_no = ?').get(String(orderNo || '').trim()) || null;
}

// loopcont2 cart merged checkout: all orders of one cart group.
export function cartOrdersOf(db, group) {
  if (!group) return [];
  try { return db.prepare('SELECT * FROM orders WHERE cart_group = ? ORDER BY id ASC').all(String(group)); }
  catch { return []; }
}

// One payment lands on a whole cart group (Waffo card / Stars): each
// still-pending order is claimed with the SAME payment id (the group
// payment fact) and advanced through confirmOrderPaid exactly like a
// single order. Replay with the same id is alreadyPaid; an order
// already claimed by a different payment is reported as a conflict
// (audited by caller) but never blocks the rest of the group — the
// group money did arrive. Cancelled orders are skipped as notPayable.
export async function markCartGroupPaid(db, cfg, group, { channel, paymentId, amountStars = null, fetchImpl, actor }) {
  const pid = String(paymentId || '').trim();
  const rows = cartOrdersOf(db, group);
  if (!rows.length) return { ok: false, error: 'not_found', orders: [] };
  if (!pid) return { ok: false, error: 'bad_payment_id', orders: rows };
  let granted = 0, alreadyPaid = 0, resumed = 0; const conflicts = [], notPayable = [];
  for (const row of rows) {
    if (row.pay_charge_id) {
      if (row.pay_charge_id === pid) {
        /* loop111: claimed-but-pending group member resumes its
           advance on replay instead of counting alreadyPaid. */
        if (row.status === 'pending_payment') { await confirmOrderPaid(db, cfg, row, { fetchImpl, actor }); resumed += 1; }
        else alreadyPaid += 1;
      } else conflicts.push(row.order_no);
      continue;
    }
    if (row.status !== 'pending_payment') { notPayable.push(row.order_no); continue; }
    const claim = db.prepare(`UPDATE orders SET pay_channel = ?, pay_charge_id = ?, pay_amount_stars = ?, updated_at = ?
      WHERE id = ? AND pay_charge_id IS NULL AND status = 'pending_payment'`)
      .run(channel, pid, amountStars, Date.now(), row.id);
    if (!claim.changes) {
      const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
      if (fresh?.pay_charge_id === pid) alreadyPaid += 1; else conflicts.push(row.order_no);
      continue;
    }
    audit(db, actor, 'order_mark_paid_cart', `${row.order_no} group=${group} channel=${channel} payment=${pid}`);
    const marked = db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
    await confirmOrderPaid(db, cfg, marked, { fetchImpl, actor });
    granted += 1;
  }
  return { ok: true, granted, alreadyPaid, resumed, conflicts, notPayable, orders: cartOrdersOf(db, group) };
}

// NOWPayments payment landing for a shop order (T-205: the store crypto
// leg). The IPN face calls this on a verified `finished` event. Claim
// discipline mirrors the Waffo mark-paid exactly: ONE conditional update
// stamps pay_channel='nowpayments' + the NOWPayments payment id while
// the order is still pending_payment and unmarked, so the paid advance
// (confirmOrderPaid — the single gate) runs at most once per order. A
// replay carrying the SAME payment id is an alreadyPaid no-op; a
// DIFFERENT payment id on a marked order is a double payment — the
// caller audits it and nothing is ever fulfilled twice.
export async function markShopOrderPaidNowPayments(db, cfg, order, { paymentId, fetchImpl, actor = 'nowpayments:ipn' } = {}) {
  if (!order) return { ok: false, error: 'not_found' };
  const pid = String(paymentId || '').trim();
  if (!pid) return { ok: false, error: 'bad_payment_id' };
  if (order.pay_charge_id) {
    if (order.pay_charge_id === pid) {
      /* loop111: claimed-but-pending replay resumes the advance. */
      if (order.status === 'pending_payment') {
        const advanced = await confirmOrderPaid(db, cfg, order, { fetchImpl, actor });
        return { ok: true, resumed: true, order: advanced };
      }
      return { ok: true, alreadyPaid: true, order };
    }
    return { ok: false, error: 'already_paid', order };
  }
  if (order.status !== 'pending_payment') return { ok: false, error: 'not_payable', order };
  const claim = db.prepare(`UPDATE orders SET pay_channel = 'nowpayments', pay_charge_id = ?, updated_at = ?
    WHERE id = ? AND pay_charge_id IS NULL AND status = 'pending_payment'`).run(pid, Date.now(), order.id);
  if (!claim.changes) {
    // Lost a concurrent race: re-read and answer from the winner's facts.
    const fresh = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    if (fresh?.pay_charge_id === pid) return { ok: true, alreadyPaid: true, order: fresh };
    if (fresh?.pay_charge_id) return { ok: false, error: 'already_paid', order: fresh };
    return { ok: false, error: 'not_payable', order: fresh };
  }
  audit(db, actor, 'order_mark_paid_nowpayments', `${order.order_no} payment=${pid}`);
  const marked = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
  const advanced = await confirmOrderPaid(db, cfg, marked, { fetchImpl, actor });
  return { ok: true, order: advanced };
}

// Channel-refund landing for a shop order (T-195: Waffo refund.succeeded /
// chargeback.filed). Shop refunds run through the after-sales machine, so
// a channel refund can only COMPLETE a case HQ already approved (the
// payout route's own end state: case -> refunded with the refund id as
// refund_tx, order -> refunded). With no approved case the money event is
// audit-flagged for HQ to work by hand — delivered digital goods are
// never auto-revoked here, exactly the shop's standing after-sales rule.
export function applyChannelRefundToShopOrder(db, order, { refundId, actor = 'waffo:webhook' } = {}) {
  if (!order) return { ok: false, error: 'not_found' };
  if (order.status === 'refunded') return { ok: true, applied: false, already: true };
  const tx = String(refundId || '').trim();
  /* loop111: an empty refund id completed an approved case with
     refund_tx='' — no evidence money ever went back. Refuse loudly. */
  if (!tx) return { ok: false, error: 'bad_refund_id' };
  const kase = db.prepare(`SELECT * FROM after_sales WHERE order_id = ? AND status = 'approved' ORDER BY id DESC LIMIT 1`).get(order.id);
  if (!kase) {
    audit(db, actor, 'shop_refund_needs_review', `${order.order_no} refund=${tx} no approved after-sales case`);
    return { ok: true, applied: false };
  }
  const now = Date.now();
  const cas = db.prepare(`UPDATE after_sales SET status = 'refunded', refund_tx = ?, decided_by = ?, decided_at = ?, updated_at = ? WHERE id = ? AND status = 'approved'`)
    .run(tx.slice(0, 200), actor, now, now, kase.id);
  if (!cas.changes) return { ok: true, applied: false, already: true };
  db.prepare(`UPDATE orders SET status = 'refunded', updated_at = ? WHERE id = ?`).run(now, order.id);
  audit(db, actor, 'after_sale_refunded_channel', `${order.order_no} refund=${tx} as#${kase.id}`);
  return { ok: true, applied: true, caseId: kase.id };
}

// —— The ONE paid-advance path (extracted verbatim from the HQ confirm-paid route, 2026-11-19): every
// surface that learns "this order is paid" advances the order through here and nowhere else — the HQ
// console's manual confirm (an admin saw the transfer land) and the shop internal face's mark-paid
// (Telegram Stars successful_payment). Eligibility (which statuses may enter) is the caller's check;
// this function assumes the order may advance and performs the per-fulfillment orchestration:
//   Buff product  → fundability check, then place the upstream batch (an existing batch_id is only
//                   ever refreshed, never re-placed);
//   API product   → atomic fulfillment claim, then the source rotation (fallback gate / loss gate /
//                   unknown-outcome freeze) ending shipped / fulfill_error / processing (no sources);
//   anything else → processing (the manual shipping queue).
// `actor` is written into every audit row (HQ passes the admin email; mark-paid passes 'internal:stars'),
// so the origin of a paid advance is always reconstructible. Returns the fresh order row.
// fetchImpl is passed through untouched: the upstream clients treat a falsy fetchImpl as "the
// stub-or-real fallback", exactly as when HQ passed its (unset) ctx.fetch before the extraction.
export async function confirmOrderPaid(db, cfg, order, { fetchImpl, actor = 'hq', allowUnknownRetry = false } = {}) {
  /* loop111: eligibility was caller-only, and the replay-resume paths
     above now re-enter here — a cancelled/refunded/refund-branch or
     already-delivered order must never be resurrected into
     processing or re-bought upstream. Re-read fresh (the caller's row
     may be stale) and refuse terminal states in the gate itself. */
  const fresh0 = order?.id ? db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id) : null;
  const o = fresh0 || order;
  if (['cancelled', 'refunded', 'refund_requested', 'refund_approved', 'shipped', 'completed'].includes(o.status)) {
    audit(db, actor, 'order_confirm_paid_terminal_blocked', `${o.order_no} status=${o.status}`);
    return o;
  }
  const product = o.product_id ? getProduct(db, o.product_id) : null;
  if (product && product.fulfillment === 'buff') {
    // Buff orchestration: an existing batch_id = the order was already placed upstream (even if 202 is unconfirmed); never place it again, only refresh status
    if (o.upstream_batch_id) {
      const fresh = await refreshBuffOrder(db, cfg, o, fetchImpl);
      audit(db, actor, 'order_buff_refresh', o.order_no);
      return fresh;
    }
    // Fulfillment claim (loopfix6): the Buff leg had none — two concurrent
    // confirm-paid attempts (HQ double-click, HQ racing a payment leg) both
    // saw no batch_id, both passed buffCheck and both placed an upstream
    // order (double charge). Same atomic claim + 10-minute expiry as the
    // API leg below; cleared once the outcome is recorded (batch stored =
    // refresh-only from then on; clear failure = retryable as before).
    const claimNow = Date.now();
    const buffClaim = db.prepare('UPDATE orders SET fulfill_claimed_at = ?, updated_at = ? WHERE id = ? AND (fulfill_claimed_at IS NULL OR fulfill_claimed_at < ?)')
      .run(claimNow, claimNow, o.id, claimNow - 10 * 60 * 1000);
    if (!buffClaim.changes) {
      audit(db, actor, 'order_fulfill_claimed', o.order_no);
      return db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    }
    const clearBuffClaim = () => db.prepare('UPDATE orders SET fulfill_claimed_at = NULL WHERE id = ?').run(o.id);
    const fv = (() => { try { return JSON.parse(o.field_values || '{}'); } catch { return {}; } })();
    const ordersText = `${String(fv.invite_code || '').trim()} ${Number(fv.tokens_b) || 0}`;
    const chk = await buffCheck(db, cfg, ordersText, fetchImpl);
    if (!chk.ok) {
      clearBuffClaim();
      setOrderStatus(db, o.id, 'fulfill_error', { error: chk.error });
      audit(db, actor, 'order_buff_check_error', o.order_no);
    } else if (!chk.fundable) {
      // The quote says it temporarily cannot be handled: do not order, do not charge; record an anomaly for retry
      clearBuffClaim();
      setOrderStatus(db, o.id, 'fulfill_error', { error: 'buff_not_fundable' });
      audit(db, actor, 'order_buff_not_fundable', o.order_no);
    } else {
      const ord = await buffOrder(db, cfg, { ordersText, currency: o.currency }, fetchImpl);
      if (ord.ok) {
        setOrderStatus(db, o.id, 'processing', { upstream_batch_id: ord.batchId, error: '' });
        clearBuffClaim();
        audit(db, actor, 'order_buff_placed', o.order_no);
      } else if (ord.ambiguous && ord.batchId) {
        // 202 charged but unconfirmed: store the batch, move to processing, then only poll status and never re-order
        setOrderStatus(db, o.id, 'processing', { upstream_batch_id: ord.batchId, error: 'buff_order_unconfirmed_202' });
        clearBuffClaim();
        audit(db, actor, 'order_buff_ambiguous', o.order_no);
      } else {
        // A clear failure (not-charged semantics) or an ambiguity with no batch: record an anomaly, retryable / for manual reconciliation
        clearBuffClaim();
        setOrderStatus(db, o.id, 'fulfill_error', { error: ord.error });
        audit(db, actor, 'order_buff_error', o.order_no);
      }
    }
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  }
  if (product && product.source === 'api') {
    // Unknown-outcome guard (loopfix7): a *_unknown fulfill_error means the
    // upstream buy may have charged — the frozen claim only bought 10
    // minutes, after which a plain HQ retry re-drove the buy (double
    // charge if the first actually landed). Re-driving now requires the
    // explicit allowUnknownRetry confirm (HQ checkbox after checking
    // upstream_calls on the order detail); every other caller is refused
    // with the honest *_unknown error left in place, audited on hit.
    const freshRow = db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id) || o;
    if (!allowUnknownRetry && freshRow.status === 'fulfill_error'
      && /_unknown$/.test(String(freshRow.error || '')) && freshRow.error !== 'cost_unknown') {
      audit(db, actor, 'order_fulfill_unknown_retry_blocked', `${o.order_no} error=${freshRow.error} — explicit confirm after upstream_calls check required`);
      return freshRow;
    }
    // Fulfillment claim (T-117 design section 3.2): an atomic conditional update lets exactly one
    // confirm-paid attempt talk to an upstream — a double-click, two admins at once, or a retry racing
    // an unknown outcome never issues a second buy. Claims expire after 10 minutes so a frozen
    // unknown-outcome order can be reconciled and re-driven by hand.
    const now = Date.now();
    const claim = db.prepare('UPDATE orders SET fulfill_claimed_at = ?, updated_at = ? WHERE id = ? AND (fulfill_claimed_at IS NULL OR fulfill_claimed_at < ?)')
      .run(now, now, o.id, now - 10 * 60 * 1000);
    if (!claim.changes) {
      audit(db, actor, 'order_fulfill_claimed', o.order_no);
      return db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    }
    const clearClaim = () => db.prepare('UPDATE orders SET fulfill_claimed_at = NULL WHERE id = ?').run(o.id);
    const sources = productSources(db, product);
    if (!sources.length) {
      // Bound once, unbound since: nothing can auto-fulfill — fall back to the manual shipping queue.
      clearClaim();
      setOrderStatus(db, o.id, 'processing', { error: '' });
      audit(db, actor, 'order_confirm_paid', o.order_no);
      return db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
    }
    let done = null, unknown = null, lastClear = null;
    for (const src of sources) {
      // Fallback gate (design section 2.4): a non-primary source is tried only after a clear failure of
      // the sources before it, and only when its converted cost is provably below the retail price —
      // an automatic switch must never book a loss or guess at an unknown cost.
      if (src.role !== 'primary' && (src.costUsdt == null || src.costUsdt >= product.price)) { lastClear = { error: 'fallback_blocked_cost' }; continue; }
      const started = Date.now();
      const r = await buyFromProvider(db, cfg, src.provider, { upstreamId: src.upstreamId, quantity: o.quantity, currency: o.currency, unitPrice: product.price }, fetchImpl);
      logUpstreamCall(db, {
        orderId: o.id, provider: src.provider, endpoint: src.provider === 'bunny' ? 'POST /order/create' : 'POST /api/buy',
        summary: JSON.stringify({ upstream_id: src.upstreamId, quantity: o.quantity, unit_price: product.price }),
        status: r.status ?? (r.ok ? 200 : null), orderCode: r.ok ? r.orderGroup : '', spentBefore: r.spentBefore, spentAfter: r.spentAfter, ms: Date.now() - started,
      });
      if (r.ok) { done = { src, r }; break; }
      if (r.unknown) { unknown = { src, r }; break; }
      lastClear = r;
      // A Bunny item the upstream has delisted (404) or repriced above our selling price (422) leaves
      // the shelf at once (design section 3.5) — leaving it on sale would fail the same way per order.
      if (src.provider === 'bunny' && (r.status === 404 || r.status === 422)) {
        db.prepare("UPDATE products SET status = 'off', updated_at = ? WHERE id = ?").run(Date.now(), product.id);
      }
    }
    if (done) {
      setOrderStatus(db, o.id, 'shipped', {
        upstream_order_group: done.r.orderGroup, delivery_items: done.r.items, error: '',
        upstream_provider: done.src.provider,
        upstream_cost: done.src.costUsdt != null ? Math.round(done.src.costUsdt * o.quantity * 10000) / 10000 : null,
      });
      clearClaim();
      audit(db, actor, 'order_autofulfill', `${o.order_no} via ${done.src.provider}`);
    } else if (unknown) {
      // Outcome unproven (timeout / unreachable / unreadable response): freeze with the claim in place.
      // No automatic retry and no fallback — reconciliation reads upstream_calls first (design section 9.2).
      setOrderStatus(db, o.id, 'fulfill_error', { error: `${unknown.src.provider}_unknown` });
      audit(db, actor, 'order_fulfill_unknown', o.order_no);
    } else {
      setOrderStatus(db, o.id, 'fulfill_error', { error: lastClear?.error || 'fulfill_failed' });
      clearClaim();
      audit(db, actor, 'order_fulfill_error', o.order_no);
    }
    return db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
  }
  setOrderStatus(db, o.id, 'processing', { error: '' });
  audit(db, actor, 'order_confirm_paid', o.order_no);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(o.id);
}

// —— After-sales / refunds (T-31 S1; policy source of truth = t31-decisions section 6; parameters live in the settings shop group) ——
// The order state machine gains a refund branch: refund_requested -> refund_approved -> refunded (rejection returns to prev_status;
// a bad card is exchanged before refunding — after an exchange the order returns to shipped and the after-sales case closes as exchanged). The after-sales detail source of truth is
// the after_sales table (db.js); orders.status is its projection. This section is the branch's only case-creation / advance entry.
export const AS_OPEN = ['requested', 'processing', 'approved'];
export const AS_KINDS = ['refund_unpaid', 'refund_unshipped', 'fulfill_failed', 'bad_card', 'buff_failed', 'buff_check', 'other'];
// After-sales policy parameters (HQ-configurable, settings shop group; defaults = the ruled values)
// Note: getSetting returns '' when unconfigured and Number('')===0 would fake a legal 0 — always check for empty before converting
export const afterSaleDays = (db) => { const raw = getSetting(db, 'shopAfterSaleDays'); if (raw === '') return 7; const n = Number(raw); return Number.isFinite(n) && n > 0 ? Math.floor(n) : 7; };
export const refundFreeChanges = (db) => { const raw = getSetting(db, 'shopRefundFreeChanges'); if (raw === '') return 2; const n = Number(raw); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 2; };

export const getOpenAfterSale = (db, orderId) =>
  db.prepare(`SELECT * FROM after_sales WHERE order_id = ? AND status IN ('requested','processing','approved') ORDER BY id DESC LIMIT 1`).get(Number(orderId));
export const listAfterSales = (db, orderId) =>
  db.prepare('SELECT * FROM after_sales WHERE order_id = ? ORDER BY id DESC').all(Number(orderId));
export const getAfterSale = (db, id) => db.prepare('SELECT * FROM after_sales WHERE id = ?').get(Number(id));

// The after-sales kinds a buyer may currently apply for (one shared decision for the lookup-page form and server validation, so the two policies can never drift):
// returns [{ kind, needsAddress }]. Policy landing points: Buff processing/delivered orders are non-refundable; bad-card cases open only for delivered non-Buff orders,
// and only within the acceptance days from delivery (approximated by the order's updated_at); shipped local/API orders take the bad-card path only.
export function afterSaleKinds(db, order, product, now = Date.now()) {
  if (!order || getOpenAfterSale(db, order.id)) return [];
  const isBuff = product?.fulfillment === 'buff';
  const s = order.status;
  // loopfix7: pending_payment alone is not "unpaid" — a claimed payment
  // (pay_charge_id set) is mid-fulfillment; refund_unpaid must not open.
  // Once fulfillment lands the order leaves pending_payment and the
  // processing/shipped kinds below govern.
  if (s === 'pending_payment') return order.pay_charge_id ? [] : [{ kind: 'refund_unpaid', needsAddress: true }];
  if (s === 'processing') return isBuff ? [] : [{ kind: 'refund_unshipped', needsAddress: true }];
  if (s === 'fulfill_error') {
    if (isBuff && order.upstream_batch_id) {
      const rows = parseBuffDetail(order.fulfill_detail);
      if (rows.some(r => ['needs_check', 'needs_check_alerted'].includes(r.status))) return [{ kind: 'buff_check', needsAddress: false }];
      if (rows.length && rows.every(r => r.status === 'failed')) return [{ kind: 'buff_failed', needsAddress: true }];
      return [{ kind: 'fulfill_failed', needsAddress: true }];
    }
    return [{ kind: 'fulfill_failed', needsAddress: true }];
  }
  if (s === 'shipped' || s === 'completed') {
    if (isBuff) return [];
    // Acceptance window (T-117 design section 3.5): the wider of the global window and the order's own
    // warranty snapshot — the product row's current warranty is never consulted for a sold order.
    const wDays = Math.max(afterSaleDays(db), warrantyDaysOf({ warranty_info: order.warranty_snapshot }) || 0);
    if (now - Number(order.updated_at || order.created_at) > wDays * 86400000) return [];
    return [{ kind: 'bad_card', needsAddress: false }];
  }
  return [];
}

// Create a case: write after_sales + move the order to refund_requested (prev_status snapshot) in one transaction so states cannot fight;
// if an open case already exists, return it (idempotent; automatic creation racing a buyer application never double-opens).
export function openAfterSale(db, order, { kind, origin = 'buyer', reason = '', refundAddress = '' }) {
  const open = getOpenAfterSale(db, order.id);
  if (open) return open;
  const now = Date.now();
  db.exec('BEGIN');
  try {
    const info = db.prepare(`INSERT INTO after_sales (order_id, order_no, kind, origin, reason, refund_address, prev_status, status, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,'requested',?,?)`)
      .run(order.id, order.order_no, kind, origin, String(reason || '').slice(0, 1000), String(refundAddress || '').slice(0, 300), order.status, now, now);
    db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run('refund_requested', now, order.id);
    db.exec('COMMIT');
    return db.prepare('SELECT * FROM after_sales WHERE id = ?').get(info.lastInsertRowid);
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Change-of-mind refund abuse-gate counting (ruling section 6-5): completed "unshipped change-of-mind refunds" (kind=refund_unshipped and already refunded) within 30 days
// for the same account (order user_id) or the same refund receiving address (normalized).
export function changeRefundCount(db, order, refundAddress, now = Date.now()) {
  const since = now - 30 * 86400000;
  const addr = String(refundAddress || '').trim().toLowerCase();
  /* loopcont24: one case matching BOTH the account and the address
     counted twice, so the fee gate fired after half the free
     changes. One OR query counts each case once. */
  const conds = [];
  const vals = [since];
  if (order.user_id) { conds.push('o.user_id = ?'); vals.push(order.user_id); }
  if (addr) { conds.push('LOWER(TRIM(a.refund_address)) = ?'); vals.push(addr); }
  if (!conds.length) return 0;
  return db.prepare(`SELECT COUNT(*) AS n FROM after_sales a JOIN orders o ON o.id = a.order_id
    WHERE a.kind = 'refund_unshipped' AND a.status = 'refunded' AND a.decided_at >= ?
      AND (${conds.join(' OR ')})`).get(...vals).n;
}
// If this order's refund were approved, would it trigger the fee gate (change-of-mind kind and historical count already at the free cap).
export const changeFeeApplies = (db, asRow, order) =>
  asRow.kind === 'refund_unshipped' && changeRefundCount(db, order, asRow.refund_address) >= refundFreeChanges(db);

// —— Buff top-up (special product type; user finalized it for sale 2026-11-11 19:06): topping up tokens for Claude AI invite codes ——
// Required fields are fixed: invite code + quantity (billions of tokens, integer 1-30); unit price = the product row's price, priced linearly by quantity
// (the order's quantity is tokens_b and amount = unit price x quantity, reusing ordinary order pricing). Fulfillment is async:
// after HQ confirms payment, check -> order obtains a batch_id and places the order; delivery comes from status polling write-backs (see refreshBuffOrder).
export const BUFF_PRODUCT_FIELDS = [
  { name: 'invite_code', label: 'Claude AI invite code', type: 'text', required: true },
  { name: 'tokens_b', label: 'Amount in billions of tokens (1–30)', type: 'number', required: true },
];
export function buffQuantity(values) {
  const n = Number(values?.tokens_b);
  return Number.isInteger(n) && n >= 1 && n <= 30 ? n : null;
}
export const parseBuffDetail = (json) => {
  try { const a = JSON.parse(json || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
};

// Buff status refresh: only processing/fulfill_error orders with a batch_id are polled; when no data can be fetched, keep the status quo and fabricate nothing.
// All rows done -> shipped (the delivery copy lists each row); any row failed/needs_check* -> shipping anomaly awaiting manual intervention, details written back as-is.
export async function refreshBuffOrder(db, cfg, order, fetchImpl) {
  if (!order || !order.upstream_batch_id || !['processing', 'fulfill_error'].includes(order.status)) return order;
  const st = await buffStatus(db, cfg, order.upstream_batch_id, fetchImpl);
  if (!st.ok) return order;
  const detail = JSON.stringify(st.rows);
  if (st.isDone && st.rows.length) {
    if (st.rows.every(r => r.status === 'done')) {
      return setOrderStatus(db, order.id, 'shipped', {
        fulfill_detail: detail, error: '',
        delivery_items: st.rows.map(r => `${r.invite_code}: +${r.quantity_b}B tokens${r.order_code ? ` (${r.order_code})` : ''}`).join('\n'),
      });
    }
    // Buff terminal state all failed = ruling section 6-4 "terminal failed -> full refund": enter the after-sales flow automatically without waiting for the buyer
    // (openAfterSale is idempotent: an existing open case is not double-opened; once the order moves to refund_requested, polling stops naturally).
    if (st.rows.every(r => r.status === 'failed')) {
      const cur = setOrderStatus(db, order.id, 'fulfill_error', { fulfill_detail: detail, error: 'buff_line_attention' });
      openAfterSale(db, cur, { kind: 'buff_failed', origin: 'auto' });
      return db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
    }
    if (st.rows.some(r => ['failed', 'needs_check', 'needs_check_alerted'].includes(r.status))) {
      return setOrderStatus(db, order.id, 'fulfill_error', { fulfill_detail: detail, error: 'buff_line_attention' });
    }
  }
  db.prepare('UPDATE orders SET fulfill_detail = ?, updated_at = ? WHERE id = ?').run(detail, Date.now(), order.id);
  return db.prepare('SELECT * FROM orders WHERE id = ?').get(order.id);
}

export const fmtPrice = (n, cur) => {
  if (n == null || typeof n === 'boolean' || (typeof n === 'string' && !n.trim())) return '—'; /* loop103: unknown price read 0 USDT */
  const v = Number(n);
  /* loop76: NaN read as a free "0 USDT" (Number(n)||0); negative
     already refused. USDT groups like VND (was bare 1234.5),
     decimal point kept, up to 4dp, no forced trailing zeros. */
  if (!Number.isFinite(v) || v < 0) return '—';
  return cur === 'VND' ? `${Math.round(v).toLocaleString('vi-VN')} VND`
    : `${v.toLocaleString('en-US', { maximumFractionDigits: 4 })} USDT`;
};

// —— User-side copy ——

// —— F23 order dual-axis labels: payment axis x fulfillment axis (a pure mapping from status to the two axes, shared by the lookup page / HQ order rows) ——
export function orderAxes(status) {
  switch (status) {
    case 'pending_payment': return { pay: 'axUnpaid', fulfill: 'axWaitShip' };
    case 'processing': return { pay: 'axPaid', fulfill: 'axProcessing' };
    case 'shipped': return { pay: 'axPaid', fulfill: 'axShipped' };
    case 'completed': return { pay: 'axPaid', fulfill: 'axDone' };
    case 'fulfill_error': return { pay: 'axPaid', fulfill: 'axError' };
    case 'cancelled': return { pay: 'axUnpaid', fulfill: 'axCancelled' };
    case 'refund_requested': return { pay: 'axRefunding', fulfill: 'axProcessing' };
    case 'refund_approved': return { pay: 'axRefunding', fulfill: 'axProcessing' };
    case 'refunded': return { pay: 'axRefunded', fulfill: 'axDone' };
    default: return { pay: 'axUnpaid', fulfill: 'axWaitShip' };
  }
}
export const axesHtml = (c, status) => {
  const ax = orderAxes(status);
  return `<span class="axp"><span class="ax"><b>${c.payAxis}</b>${esc(c[ax.pay] || ax.pay)}</span><span class="ax"><b>${c.fulfillAxis}</b>${esc(c[ax.fulfill] || ax.fulfill)}</span></span>`;
};

// —— Badges: user cards carry the Buff fulfillment marker plus, once the data exists, the stock badge
// ("only N left" at N<=5, sold-out at 0) and the warranty badge (days, or an explicit "no warranty").
// Source badge (Botswork upgrade batch 4, user ruling 2026-11-18 — supersedes T-117 section 4.2's HQ-only
// source visibility): api products name their supplying upstream verbatim (Shopbot / Bunny Tools) with a
// per-provider color dot; a dual-source product shows its primary binding; local products carry no badge. ——
const badgesHtml = (c, p) => {
  const parts = [];
  if (p.source === 'api') {
    const prov = p.upstream_provider || 'tunvn';
    const nm = providerName(prov);
    if (nm) parts.push(`<span class="bdg" style="background:#EDEDED;color:#3F3F3F"><i style="display:inline-block;width:7px;height:7px;border-radius:50%;background:${PROVIDER_DOT_COLORS[prov] || '#888'};margin-right:5px;vertical-align:1px"></i>${esc(nm)}</span>`);
  }
  if (p.fulfillment === 'buff') parts.push('<span class="bdg bdg-off">Buff</span>');
  const fs = freshStock(p);
  if (fs != null) {
    if (fs <= 0) parts.push(`<span class="bdg bdg-off">${esc(c.stockOut)}</span>`);
    else if (fs <= 5) parts.push(`<span class="bdg">${esc(c.stockLeft.replace('{n}', String(fs)))}</span>`);
  }
  const wd = warrantyDaysOf(p);
  if (wd != null) parts.push(`<span class="bdg">${esc(wd > 0 ? c.warrantyDays.replace('{days}', String(wd)) : c.warrantyNone)}</span>`);
  return parts.length ? `<div class="bdgs">${parts.join('')}</div>` : '';
};

// Product image slot (T-116 batch 2, user ruling 2026-11-17): three-level fallback resolved by
// product-image.js — own image (image_path, T-117 section 1.1) -> brand icon by name match ->
// cached official-site OG image -> site placeholder. data-pimg names the level that fired so
// tests and support can see it; list/grid/detail surfaces all share this one slot.
const pimgHtml = (p) => {
  const img = resolveProductImage(p);
  const brandAttr = img.brand ? ` data-brand="${esc(img.brand)}"` : '';
  const pairAttr = img.pair ? ` style="--pimg-lg:${img.pair.lg};--pimg-lb:${img.pair.lb};--pimg-dg:${img.pair.dg};--pimg-db:${img.pair.db}"` : '';
  // Glyph levels render inline (store icon fix 2026-11-19): through <img> the glyph's
  // currentColor never picked up the tile colour on iOS Safari and fell back to black —
  // invisible on the dark tiles. Inline, the tile span carries the pair colours itself.
  if (img.kind === 'brand' && img.glyph) {
    return `<span class="pimg" data-pimg="brand"${brandAttr}${pairAttr}><span class="pimg-tile" aria-hidden="true">${img.glyph}</span></span>`;
  }
  if (img.kind === 'fallback' && img.letter) {
    // T-132: initial-letter tile — a neutral tile carrying the product
    // name's first letter. Never the picture-frame glyph (reads as a
    // broken image on a phone) and never blank.
    return `<span class="pimg" data-pimg="fallback"${brandAttr}><span class="pimg-letter" aria-hidden="true">${esc(img.letter)}</span></span>`;
  }
  if (img.kind === 'fallback' && img.glyph) {
    return `<span class="pimg" data-pimg="fallback"${brandAttr}><span class="pimg-ph" aria-hidden="true">${img.glyph}</span></span>`;
  }
  return `<span class="pimg" data-pimg="${img.kind}"${brandAttr}${pairAttr}><img src="${esc(img.src)}" alt="" loading="lazy" decoding="async" draggable="false"></span>`;
};

function productCard(ctx, p, i) {
  const c = pick('shop', ctx.lang);
  const copy = p.copy || { name: p.name, description: p.description };
  const isBuff = p.fulfillment === 'buff';
  const soldOut = freshStock(p) === 0;
  const blocked = (isBuff && !upstreamConfigured(ctx.db, ctx.cfg)) || soldOut;
  // data-src (sketch frame 11 source filter): the supplying provider key for api products
  // (same derivation as the source badge in badgesHtml); local products carry 'local'.
  const srcKey = p.source === 'api' ? (p.upstream_provider || 'tunvn') : 'local';
  return rv(`<article class="prod${soldOut ? ' is-out' : ''}" data-bw2="S1" data-morph="shop:${p.id}" data-cat="${esc(p.category || '')}" data-src="${esc(srcKey)}" data-q="${esc(p.searchText || copy.name.toLowerCase())}">
    ${soldOut ? `<span class="out-tag">${esc(c.stockOut)}</span>` : ''}
    <a href="/p/${p.id}" aria-label="${esc(copy.name)}">${pimgHtml(p)}</a>
    <div class="pbody">
      ${badgesHtml(c, p)}
      <h2 class="pname"><a href="/p/${p.id}" data-morph-link>${esc(copy.name)}</a></h2>
      ${copy.description ? `<p class="mut small pdesc" style="margin:0">${esc(copy.description)}</p>` : ''}
      ${p.spec.length ? `<p class="tiny" style="margin:0">${c.fieldsNeeded.replace('{fields}', p.spec.map(f => esc(f.label)).join(' / '))}</p>` : ''}
      <p style="margin:2px 0 0"><span class="pprice">${esc(fmtPrice(p.price, p.currency))}</span>${isBuff ? ` <span class="tiny">${c.buffPer}</span>` : ''}</p>
      ${blocked ? `<p class="tiny" style="margin:4px 0 0">${soldOut ? esc(c.stockOut) : esc(c.buffOff)}</p>` : `<div class="btnrow" style="margin-top:8px"><button class="btn primary" type="button" data-buy="${p.id}">${c.buy}</button><a class="btn" href="/p/${p.id}">${c.detailLink}</a></div>`}
    </div>
  </article>`, i + 1);
}

// Purchase dialog (F7 template Sheet container) + script: shared by the storefront page and the detail page, behavior maintained in one place.
function buyModalHtml(c) {
  return `<div class="modal-ov" id="buyModal" hidden>
    <div class="modal-card" role="dialog" aria-modal="true">
      <div class="sheet-grab" data-sheet-grab aria-hidden="true"><span></span></div>
      <h2 class="card-t" id="bmName"></h2>
      <p class="mut small" id="bmPrice" style="margin:0 0 6px"></p>
      <form id="bmForm" novalidate>
        <div id="bmFields"></div>
        <div class="field float" id="bmQtyWrap"><input id="bmQty" type="number" inputmode="numeric" autocomplete="off" min="1" max="100" value="1" required placeholder=" "><label for="bmQty">${c.qty}</label></div>
        <div class="field float"><input id="bmPw" type="text" inputmode="numeric" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="6" required placeholder=" "><label for="bmPw">${c.pw}</label></div>
        <p class="tiny" style="margin:4px 0 0">${c.pwHint}</p>
        <div class="alert err" id="bmErr" hidden></div>
        <div class="alert" id="bmOk" hidden></div>
        <div class="btnrow" style="margin-top:18px">
          <button class="btn primary" type="submit" id="bmSubmit">${c.submit}</button>
          <button class="btn" type="button" id="bmClose">${c.cancel}</button>
        </div>
      </form>
    </div>
  </div>`;
}

function buyScript(c, products, lang) {
  const copyLabel = pick('chrome', lang).copy;
  const data = products.map(p => ({ id: p.id, name: p.copy?.name ?? p.name, price: p.price, currency: p.currency, spec: p.spec, fulfillment: p.fulfillment, maxQty: stockCap(p) }));
  return `<script>
  (function () {
    var PRODUCTS = ${JSON.stringify(data).replace(/</g, '\\u003c')};
    var modal = document.getElementById('buyModal'), form = document.getElementById('bmForm');
    var cur = null;
    function open(p) {
      cur = p;
      var qtyEl0 = document.getElementById('bmQty');
      qtyEl0.max = String(p.maxQty || 100);
      if (Number(qtyEl0.value || 1) > (p.maxQty || 100)) qtyEl0.value = String(p.maxQty || 100);
      document.getElementById('bmName').textContent = p.name;
      document.getElementById('bmPrice').textContent = ${JSON.stringify('')} + p.price + ' ' + p.currency;
      var box = document.getElementById('bmFields'); box.innerHTML = '';
      p.spec.forEach(function (f) {
        var wrap = document.createElement('div'); wrap.className = 'field float';
        var inp = document.createElement('input'); inp.name = f.name;
        inp.type = f.type === 'email' ? 'email' : (f.type === 'number' ? 'number' : 'text');
        inp.placeholder = ' '; inp.id = 'bmF_' + f.name;
        /* loop145: exact-field attrs (invite code / account email) */
        inp.autocomplete = f.type === 'email' ? 'email' : 'off';
        inp.setAttribute('autocapitalize', 'off'); inp.spellcheck = false;
        if (f.type === 'number') inp.inputMode = f.name === 'tokens_b' ? 'numeric' : 'decimal';
        if (f.name === 'tokens_b') { inp.min = '1'; inp.max = '30'; inp.step = '1'; }
        if (f.required) inp.required = true;
        var lab = document.createElement('label'); lab.setAttribute('for', inp.id); lab.textContent = f.label + (f.required ? ' *' : '');
        wrap.appendChild(inp); wrap.appendChild(lab); box.appendChild(wrap);
      });
      // For Buff products the quantity is the tokens_b field; hide the generic quantity row (the server likewise takes the field value as authoritative)
      document.getElementById('bmQtyWrap').style.display = p.fulfillment === 'buff' ? 'none' : '';
      document.getElementById('bmErr').hidden = true; document.getElementById('bmOk').hidden = true;
      var sb = document.getElementById('bmSubmit'); sb.hidden = false; sb.style.display = '';
      /* loopcont20: a successful order left sending=true and the
         submit disabled forever — reopening the dialog for a second
         purchase silently swallowed every submit until reload.
         Each dialog open is also one purchase intent: mint its
         idempotency key here, reuse it across retries of this
         intent, never across intents (repeat buys stay legal). */
      sending = false; sb.disabled = false;
      buyKey20 = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : 'k' + Date.now().toString(36) + Math.random().toString(36).slice(2, 14);
      modal.hidden = false;
      // Container behavior (T-72 template): on narrow screens it opens with the shared Sheet engine's follow-the-finger motion; on desktop it is a no-op (still a centered modal)
      if (window.BwSheet) BwSheet.present(modal);
    }
    document.querySelectorAll('[data-buy]').forEach(function (b) {
      b.addEventListener('click', function () { var p = PRODUCTS.find(function (x) { return x.id === Number(b.getAttribute('data-buy')); }); if (p) open(p); });
    });
    // Purchase deep link from in-chat product cards: ?buy=<id> opens the purchase dialog on landing (F17 policy)
    var want = new URLSearchParams(location.search).get('buy');
    if (want) {
      var wp = PRODUCTS.find(function (x) { return x.id === Number(want); });
      /* loopnight101: consume ?buy= like every other deep link —
         refresh after closing re-opened the purchase dialog. */
      try { var bq = new URLSearchParams(location.search); bq.delete('buy'); var brest = bq.toString(); window.history.replaceState(null, '', location.pathname + (brest ? '?' + brest : '') + location.hash); } catch (e) {}
      if (wp) open(wp);
    }
    // Closing is also container behavior: in Sheet shape it springs shut before hidden; on desktop / without the engine it hides directly (original behavior)
    function closeModal() { if (window.BwSheet) BwSheet.dismiss(modal); else modal.hidden = true; }
    document.getElementById('bmClose').addEventListener('click', closeModal);
    modal.addEventListener('click', function (ev) { if (ev.target === modal) closeModal(); });
    // T-85 census: Esc is a required close path for every overlay.
    document.addEventListener('keydown', function (ev) { if (!ev.isComposing && ev.keyCode !== 229 && ev.key === 'Escape' && !modal.hidden) closeModal(); }); /* loop170: Esc cancelling pinyin in a spec field must not close the buy dialog and discard filled fields */
    var sending = false; var buyKey20 = ''; /* loopcont20 */
    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      // T-85 persona round (impatient double-tap): one in-flight order POST
      // at a time — a second submit while sending is ignored, so a double
      // tap can never create two orders.
      if (sending) return;
      var pw = document.getElementById('bmPw').value.trim();
      var err = document.getElementById('bmErr');
      // T-85: the form is novalidate — every check is in-house with
      // dictionary messages (the native validation bubble never fires).
      if (!/^\\d{6}$/.test(pw)) { err.textContent = ${JSON.stringify(c.err.bad_password)}; err.hidden = false; return; }
      var fields = {};
      var badField = null, badKind = '';
      cur.spec.forEach(function (f) {
        var el = form.querySelector('[name="' + f.name + '"]'); if (!el) return;
        var v = el.value.trim(); fields[f.name] = v;
        if (badField) return;
        if (f.required && !v) { badField = el; badKind = 'required'; }
        else if (v && f.type === 'email' && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(v)) { badField = el; badKind = 'email'; }
        else if (v && f.name === 'tokens_b') { /* loop123: buff quantity is integer 1-30; 2.5/31 used to pass here and die at the server, 1e1 was called not-a-number */
          var tn123 = Number(v);
          if (!Number.isInteger(tn123) || tn123 < 1 || tn123 > 30) { badField = el; badKind = 'buff'; }
          else fields[f.name] = String(tn123);
        }
        else if (v && f.type === 'number' && !/^\\d+(\\.\\d+)?$/.test(v)) { badField = el; badKind = 'number'; }
      });
      if (badField) {
        err.textContent = badKind === 'email' ? ${JSON.stringify(c.err.field_email)} : badKind === 'buff' ? ${JSON.stringify(c.err.buff_quantity)} : badKind === 'number' ? ${JSON.stringify(c.err.field_number)} : ${JSON.stringify(c.err.field_required)}; /* loop123 */
        err.hidden = false; badField.focus(); return;
      }
      var qtyEl = document.getElementById('bmQty');
      if (document.getElementById('bmQtyWrap').style.display !== 'none') {
        var qv = Number(qtyEl.value || 1);
        if (!Number.isInteger(qv) || qv < 1 || qv > (cur.maxQty || 100)) { err.textContent = ${JSON.stringify(c.err.bad_quantity)}; err.hidden = false; qtyEl.focus(); return; }
      }
      sending = true;
      var sbSend = document.getElementById('bmSubmit'); sbSend.disabled = true;
      /* loopcont8: this POST had no deadline — on a hung weak-network
         uplink the sending latch + disabled button never settled and
         the buyer could neither retry nor tell whether an order
         existed. 30s deadline; a timeout is AMBIGUOUS (the order may
         exist), so it gets its own honest copy pointing at lookup,
         never netErr's "not submitted". */
      var buyCtl8 = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var buyTimer8 = buyCtl8 ? setTimeout(function () { try { buyCtl8.abort(); } catch (e) {} }, 30000) : null;
      fetch('/buy/' + cur.id, { method: 'POST', signal: buyCtl8 ? buyCtl8.signal : undefined, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': (document.querySelector('meta[name="bw-csrf"]') || {}).content || '' }, body: JSON.stringify({ quantity: Number(document.getElementById('bmQty').value || 1), fields: fields, lookup_password: pw, idempotency_key: buyKey20 }) })
        /* loopcont20: a 5xx / non-JSON answer is ambiguous like a
           timeout (the order may exist) — it used to fall into
           netErr's "not submitted", inviting a duplicate order.
           Retrying is safe now: same intent key, same order. */
        .then(function (r) { return r.json().catch(function () { throw Object.assign(new Error('ambiguous'), { name: 'AbortError' }); })
          .then(function (j) { if (r.status >= 500) throw Object.assign(new Error('ambiguous'), { name: 'AbortError' }); return j; }); })
        .then(function (j) {
          if (!j.ok) { sending = false; sbSend.disabled = false; err.textContent = j.message || j.error || 'error'; err.hidden = false; return; }
          err.hidden = true;
          // D-17: order creation success is not payment success. The panel uses the pending-payment style (not green success) and states the status + receiving address + a go-to-lookup action;
          // green success belongs only to the state advance after an admin confirms payment; this dialog never shows it.
          var ok = document.getElementById('bmOk');
          ok.className = 'alert warn';
          ok.innerHTML = '';
          var strong = document.createElement('strong'); strong.textContent = ${JSON.stringify(c.status.pending_payment)} + '：' + j.order_no;
          ok.appendChild(strong); ok.appendChild(document.createElement('br'));
          // The exact amount payable (the order may have been re-quoted live at creation): shown
          // before any transfer, so the buyer never pays from the shelf snapshot by mistake.
          if (j.amount != null) {
            var amt = document.createElement('p'); amt.style.cssText = 'margin:6px 0 0';
            var ab = document.createElement('strong'); ab.textContent = ${JSON.stringify(c.fAmount)} + '：' + j.amount + ' ' + (j.currency || '');
            amt.appendChild(ab); ok.appendChild(amt);
          }
          if (j.pay && j.pay.address) {
            var payLines = [[${JSON.stringify(c.payAddr)}, j.pay.address, true]];
            if (j.pay.network) payLines.push([${JSON.stringify(c.payNet)}, j.pay.network, false]);
            if (j.pay.note) payLines.push([${JSON.stringify(c.fNote)}, j.pay.note, false]);
            payLines.forEach(function (pl) {
              var p = document.createElement('p'); p.style.cssText = 'margin:6px 0 0;word-break:break-all;display:flex;gap:8px;align-items:flex-start;flex-wrap:wrap';
              var b = document.createElement('strong'); b.textContent = pl[0] + '：';
              p.appendChild(b); p.appendChild(document.createTextNode(pl[1]));
              // F21 copy feedback: the copy button beside the receiving address (flips to a check + a small "copied" bubble + restores after about 1 second, via the ui.js shared piece)
              if (pl[2]) { /* loop151: payment-address copy button not rendered without ui.js */
                var cb = document.createElement('button');
                cb.type = 'button'; cb.className = 'copy-b'; cb.textContent = ${JSON.stringify(copyLabel)};
                cb.addEventListener('click', function () { if (window.BwUi && BwUi.copyFeedback) BwUi.copyFeedback(cb, pl[1]); else if (window.BwCopyFallback151) BwCopyFallback151(cb, pl[1]); });
                p.appendChild(cb);
              }
              ok.appendChild(p);
            });
            var fee = document.createElement('p'); fee.className = 'tiny'; fee.style.cssText = 'margin:8px 0 0';
            fee.textContent = ${JSON.stringify(c.payFeeNote)}; ok.appendChild(fee);
          } else {
            ok.appendChild(document.createTextNode(j.note || ''));
          }
          var go = document.createElement('a'); go.className = 'btn primary'; go.href = '/order';
          go.textContent = ${JSON.stringify(c.lookupT)}; go.style.cssText = 'margin-top:12px';
          ok.appendChild(document.createElement('br')); ok.appendChild(go);
          ok.hidden = false;
          // .btn's display:inline-flex overrides the hidden attribute's UA hiding — style.display must be written too,
          // or the submit button stays visible and clickable and a duplicate order follows.
          var sb2 = document.getElementById('bmSubmit'); sb2.hidden = true; sb2.style.display = 'none';
          document.getElementById('bmClose').textContent = ${JSON.stringify(c.close)};
        })
        .then(function () { if (buyTimer8) clearTimeout(buyTimer8); }, function (e8) {
          if (buyTimer8) clearTimeout(buyTimer8);
          sending = false; sbSend.disabled = false;
          err.textContent = (e8 && e8.name === 'AbortError') ? ${JSON.stringify(c.timeoutErr)} : ${JSON.stringify(c.netErr)};
          err.hidden = false;
        });
    });
    // Category chips + source chips (sketch frame 11) + search box: the three filters combine —
    // a card shows only when its category matches the category chip AND its source (data-src)
    // matches the source chip AND its search text (current-language name/description,
    // the en name and the base name, all pre-lowered server-side into data-q) matches the
    // query under the shared shop-search semantics (filler-stripped tokens, all must hit,
    // whitespace-insensitive — same rules as the internal catalog face, shop-search.js).
    ${SHOP_SEARCH_CLIENT_JS}
    var BW_SHOP_LANG = ${JSON.stringify(lang)};
    var chips = document.querySelectorAll('[data-shop-filter]');
    var srcChips = document.querySelectorAll('[data-shop-src]');
    var list = document.getElementById('prodList');
    var curCat = 'all', curSrc = 'all', curQ = '';
    /* loopcont12: filter-empty state — cat+src+search could hide
       every card into a silent void (every other filtered surface
       carries an empty line + clear; the storefront did not). */
    var filterEmpty = document.createElement('div');
    filterEmpty.className = 'shop-filter-empty';
    filterEmpty.hidden = true;
    var feText = document.createElement('p'); feText.textContent = ${JSON.stringify(c.filterNoMatch)};
    var feBtn = document.createElement('button');
    feBtn.type = 'button'; feBtn.className = 'btn'; feBtn.textContent = ${JSON.stringify(c.filterClear)};
    feBtn.addEventListener('click', function () {
      curCat = 'all'; curSrc = 'all'; curQ = '';
      chips.forEach(function (x) { x.classList.toggle('is-cur', x.getAttribute('data-shop-filter') === 'all'); });
      srcChips.forEach(function (x) { x.classList.toggle('is-cur', x.getAttribute('data-shop-src') === 'all'); });
      var se = document.getElementById('shopSearch'); if (se) se.value = '';
      applyFilters();
    });
    filterEmpty.appendChild(feText); filterEmpty.appendChild(feBtn);
    if (list && list.parentNode) list.parentNode.insertBefore(filterEmpty, list.nextSibling);
    function applyFilters() {
      if (!list) return;
      var shown12 = 0;
      // T-145: hide the .rv WRAPPER, not the inner article. #prodList
      // is a CSS grid whose cells are the wrappers (rv() wraps every
      // card); display:none on the article left the wrapper standing
      // as a 0-height cell that still ate its 12px row gap, so a
      // filtered list kept ~88 empty rows of gaps and the matches
      // stayed at their unfiltered row positions (category picks
      // rendered as a blank page / matches sunk to the bottom).
      list.querySelectorAll('.prod').forEach(function (el) {
        var okCat = curCat === 'all' || el.getAttribute('data-cat') === curCat;
        var okSrc = curSrc === 'all' || el.getAttribute('data-src') === curSrc;
        var okQ = bwShopMatch(curQ, el.getAttribute('data-q') || '');
        var cell = el.closest('.rv') || el;
        var show12 = okCat && okSrc && okQ;
        if (show12) shown12++;
        cell.style.display = show12 ? '' : 'none';
      });
      filterEmpty.hidden = shown12 > 0;
    }
    // T-132 (2026-11-24): chip switches go through a skeleton frame.
    // Toggling display on ~93 cards is one long main-thread task; on a
    // weak WebView the repaint lands seconds late and the shopper
    // stares at a black void (phone recording, ~33-40s). The skeleton
    // is painted FIRST (double rAF), the heavy toggle runs after that
    // frame, and the skeleton is removed once the filtered layout is
    // in — the void can never be what gets painted. On a fast device
    // the whole detour costs two frames and the skeleton never
    // visibly flashes.
    var skel = document.createElement('div');
    skel.className = 'shop-skel'; skel.hidden = true; skel.setAttribute('aria-hidden', 'true');
    skel.innerHTML = '<i></i><i></i><i></i><i></i>';
    if (list && list.parentNode) list.parentNode.insertBefore(skel, list);
    var filterQueued = false;
    function applyFiltersDeferred() {
      if (!list) { applyFilters(); return; }
      if (filterQueued) return;
      filterQueued = true;
      skel.className = 'shop-skel' + (list.classList.contains('prod-grid') ? ' is-grid' : '');
      skel.hidden = false;
      list.style.display = 'none';
      list.setAttribute('aria-busy', 'true');
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          applyFilters();
          list.style.display = '';
          list.removeAttribute('aria-busy');
          skel.hidden = true;
          filterQueued = false;
        });
      });
    }
    chips.forEach(function (ch) {
      ch.addEventListener('click', function () {
        chips.forEach(function (x) { x.classList.toggle('is-cur', x === ch); });
        if (window.BwUi) BwUi.hl.move(ch.parentElement, ch, true);
        curCat = ch.getAttribute('data-shop-filter');
        applyFiltersDeferred();
      });
    });
    srcChips.forEach(function (ch) {
      ch.addEventListener('click', function () {
        srcChips.forEach(function (x) { x.classList.toggle('is-cur', x === ch); });
        if (window.BwUi) BwUi.hl.move(ch.parentElement, ch, true);
        curSrc = ch.getAttribute('data-shop-src');
        applyFiltersDeferred();
      });
    });
    var searchEl = document.getElementById('shopSearch');
    /* loop170: storefront search joins the search family
       (loopnight46/53) — pinyin mid-composition filtered on the
       partial latin, and Safari's clear-x fires 'search', not
       'input', so clearing left the list filtered. */
    if (searchEl) {
      var shopComposing = false;
      var shopSearchApply = function () { curQ = searchEl.value.trim().toLowerCase(); applyFilters(); };
      searchEl.addEventListener('compositionstart', function () { shopComposing = true; });
      searchEl.addEventListener('compositionend', function () { shopComposing = false; shopSearchApply(); });
      searchEl.addEventListener('input', function (e) { if (shopComposing || e.isComposing) return; shopSearchApply(); });
      searchEl.addEventListener('search', function () { if (!shopComposing) shopSearchApply(); });
    }
    var vt = document.querySelectorAll('[data-shop-view]');
    function applyView(v) {
      if (!list) return;
      list.classList.toggle('prod-grid', v === 'grid');
      list.classList.toggle('prod-list', v !== 'grid');
      vt.forEach(function (b) { b.classList.toggle('is-cur', b.getAttribute('data-shop-view') === v); });
      try { localStorage.setItem('bw-shop-view', v); } catch (e) {}
    }
    vt.forEach(function (b) { b.addEventListener('click', function () { applyView(b.getAttribute('data-shop-view')); }); });
    // T-116 batch 2: the S1 grid card is the storefront's default unit; a saved visitor preference still wins.
    var savedView = 'grid';
    try { savedView = localStorage.getItem('bw-shop-view') || 'grid'; } catch (e) {}
    if (list) applyView(savedView === 'list' ? 'list' : 'grid');
    var chipHost = document.querySelector('.chips[data-hl-host]');
    if (chipHost && window.BwUi) BwUi.hl.sync(chipHost, '.chip');
    // occlfix2: chips end-fade only while more rail is hidden past
    // the end edge (scroll-end / fits = no mask, last chip unfaded).
    // RTL scrollLeft models differ: Chrome/Firefox go negative from
    // 0, Safari counts down from the max; both give the remaining
    // distance to the end edge below.
    var chipRails = document.querySelectorAll('.chips');
    function syncChipFade(rail) {
      var max = rail.scrollWidth - rail.clientWidth, remain;
      if (getComputedStyle(rail).direction === 'rtl') remain = rail.scrollLeft < 0 ? max + rail.scrollLeft : rail.scrollLeft;
      else remain = max - rail.scrollLeft;
      rail.classList.toggle('is-fade-end', remain > 2);
    }
    function syncAllChipFades() { chipRails.forEach(syncChipFade); }
    chipRails.forEach(function (rail) {
      rail.addEventListener('scroll', function () { syncChipFade(rail); }, { passive: true });
    });
    window.addEventListener('resize', syncAllChipFades);
    requestAnimationFrame(syncAllChipFades);
  })();
  </script>`;
}

export function shopStorefrontPage(ctx) {
  const c = pick('shop', ctx.lang);
  const nav = pick('chrome', ctx.lang).nav;
  const shelf = listProducts(ctx.db, { onSaleOnly: true });
  // Keyword corpus (T-173 batch 1): the same product_search_keys text the internal face
  // searches, appended as its own ' | ' field so the client filter widens identically.
  const keysMap = getSearchKeysMap(ctx.db, shelf.map((p) => p.id), [shopLangKey(ctx.lang) || 'en', 'zh', 'en']);
  const products = shelf.map(p => {
    const copy = productCopy(ctx.db, p, ctx.lang);
    const enName = ctx.lang === 'en' ? copy.name : productCopy(ctx.db, p, 'en').name;
    const zhName = ctx.lang === 'zh' ? copy.name : productCopy(ctx.db, p, 'zh').name;
    return {
      ...p, spec: parseFieldSpec(p.required_fields), copy,
      // Search corpus (design section 4.2): current-language copy + the en name (shoppers remember English names) + base fields
      // Fields joined with ' | ': the separator survives the matcher's whitespace squash,
      // so a query token can never span two fields — the web filter then mirrors the
      // internal face's per-field checks (shop-search.js), no cross-field widening.
      // T-203: the zh name joins as a name field too (Chinese shoppers on an en
      // page), and the keys field carries the zh+en rows alongside the page
      // language's, mirroring the internal face's language-wide corpus.
      searchText: [copy.name, enName, zhName, p.name, copy.description, p.description || '', keysMap.get(p.id) || ''].join(' | ').toLowerCase(),
    };
  });
  const cards = products.map((p, i) => productCard(ctx, p, i)).join('');
  // —— S2 fan shelf (T-116 batch 2): the featured head of the storefront. Picks are purchasable products
  // in shelf order (sold-out and channel-blocked items never headline); the fan needs at least 3 picks or
  // it does not render at all. The middle pick is the center card (tag + price shown, per the approved sketch).
  const fanPool = products.filter(p => freshStock(p) !== 0
    && !(p.fulfillment === 'buff' && !upstreamConfigured(ctx.db, ctx.cfg)));
  const fanPicks = fanPool.slice(0, 5);
  let fanHtml = '';
  if (fanPicks.length >= 3) {
    // Symmetric fan (dual-review round, 2026-11-22): offsets are
    // measured from the true center (n-1)/2, half-steps allowed — an
    // even pick count (n=4) fans -1.5/-0.5/+0.5/+1.5 instead of the old
    // rounded-center -2/-1/0/+1 left bias. Only an exact center card
    // (odd counts) carries the featured tag + price; --fz is the
    // integer z-rank of the fractional --fa so z-index stays integral.
    const fanCenter = (fanPicks.length - 1) / 2;
    const fcards = fanPicks.map((p, i) => {
      const off = i - fanCenter;
      const center = off === 0;
      const fa = Math.abs(off);
      return `<a class="fcard${center ? ' is-center' : ''}" href="/p/${p.id}" data-morph="shop:${p.id}" style="--fo:${off};--fa:${fa};--fz:${Math.ceil(fa)}">${pimgHtml(p)}<span class="fname">${center ? `<span class="ftag">${esc(c.fanHot)}</span>` : ''}${esc(p.copy?.name ?? p.name)}</span>${center ? `<span class="fprice">${esc(fmtPrice(p.price, p.currency))}</span>` : ''}</a>`;
    }).join('');
    fanHtml = rv(`<section class="fan-sec"><h2 class="fan-t">${esc(c.fanT)}</h2><div class="fan" data-bw2="S2">${fcards}</div></section>`, 1);
  }
  const catCounts = {};
  for (const p of products) if (p.category) catCounts[p.category] = (catCounts[p.category] || 0) + 1;
  const catChips = SHOP_CATEGORIES.filter(k => catCounts[k])
    .map(k => `<button type="button" class="chip" data-shop-filter="${k}">${esc(c.cats[k] || k)}<span class="cnt">${catCounts[k]}</span></button>`).join('');
  // Source filter row (sketch frame 11): one chip per supplying provider with its on-sale
  // count; provider names are brand proper nouns shown verbatim (providerName). The row
  // renders only when at least two distinct sources are actually on sale — a single-source
  // catalogue gets no empty filter scaffolding.
  const srcCounts = {};
  for (const p of products) {
    if (p.source !== 'api') continue;
    const key = p.upstream_provider || 'tunvn';
    if (providerName(key)) srcCounts[key] = (srcCounts[key] || 0) + 1;
  }
  const srcKeys = Object.keys(srcCounts);
  // Count discipline (dual-review round, 2026-11-22): the "all" chip's
  // count must equal the result set a click actually shows — the
  // source filter's "all" passes every card (local products included),
  // so the count is the full on-sale catalogue, not the sourced-only
  // subtotal. Per-source counts stay as they are.
  const srcRow = srcKeys.length >= 2 ? `<div class="chips chips-src" data-bw2="S3-src" data-hl-host data-hl-items=".chip" role="group" aria-label="${esc(c.filterSrc)}" style="margin-top:8px">
        <button type="button" class="chip is-cur" data-shop-src="all">${c.filterAll}<span class="cnt">${products.length}</span></button>
        ${srcKeys.map(k => `<button type="button" class="chip" data-shop-src="${k}">${esc(providerName(k))}<span class="cnt">${srcCounts[k]}</span></button>`).join('')}
      </div>` : '';
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">SHOP · ${c.storeTag}</p><h1 style="font-size:clamp(30px,5vw,44px);margin:0 0 12px">${c.h}</h1><p class="lede">${c.sub}</p>
    <div class="btnrow"><a class="btn" href="/order">${c.lookupT}</a></div>
    ${fanHtml}
    <div class="shop-tools">
      <div class="chips" data-bw2="S3" data-hl-host data-hl-items=".chip" role="group" aria-label="${esc(c.filterAll)}">
        <button type="button" class="chip is-cur" data-shop-filter="all">${c.filterAll}<span class="cnt">${products.length}</span></button>
        ${catChips}
      </div>
      ${srcRow}
      <div class="field" style="margin-top:10px;max-width:420px"><input id="shopSearch" type="search" placeholder="${esc(c.searchPh)}" aria-label="${esc(c.searchPh)}" autocomplete="off" enterkeyhint="search" autocapitalize="off" spellcheck="false"></div>
      <div class="view-tgl" role="group">
        <button type="button" data-shop-view="list">${c.viewList}</button>
        <button type="button" data-shop-view="grid">${c.viewGrid}</button>
      </div>
      <p class="tiny" style="margin:8px 0 0">${esc(c.srcNote)}</p>
    </div>`, 0)}
    <div id="prodList" class="prod-list">${cards || rv(`<div class="bw-empty"><p class="mut">${c.empty}</p><div class="btnrow" style="justify-content:center;margin-top:14px"><a class="btn" href="${ctx.links.home}">${nav.home}</a><a class="btn" href="${ctx.links.help}">${nav.help}</a></div></div>`, 1)}</div>
    ${rv(`<div class="card" style="margin-top:18px"><h2 class="card-t">${c.as.policyT}</h2><ul style="margin:0;padding-left:18px;display:grid;gap:6px">${c.as.policy.map(x => `<li class="small" style="line-height:1.6">${esc(x.replace('{days}', String(afterSaleDays(ctx.db))))}</li>`).join('')}</ul></div>`, 2)}
  </div>
  ${buyModalHtml(c)}
  ${buyScript(c, products, ctx.lang)}`;
  return page({ ...ctx, site: 'shop', title: c.t, desc: c.sub, body });
}

// —— F19 product detail: large image slot + badges + required-field preview + shipping policy + sticky purchase bar (narrow screens) ——
export function shopProductPage(ctx, product) {
  const c = pick('shop', ctx.lang);
  const copy = productCopy(ctx.db, product, ctx.lang);
  const p = { ...product, spec: parseFieldSpec(product.required_fields), copy };
  const isBuff = p.fulfillment === 'buff';
  const soldOut = freshStock(p) === 0;
  const blocked = (isBuff && !upstreamConfigured(ctx.db, ctx.cfg)) || soldOut;
  const shipNote = isBuff ? c.buffOff : (p.fulfillment === 'auto' ? c.badgeAuto : c.badgeManual);
  const body = `<div class="wrap" style="padding-top:56px"><div class="pd-wrap">
    ${rv(`<div data-morph-head="shop:${p.id}"><p class="kicker">SHOP · ${c.storeTag}</p>
    <div class="pd-img">${pimgHtml(p)}${soldOut ? `<span class="out-tag">${esc(c.stockOut)}</span>` : ''}</div>
    <div style="margin-top:16px">${badgesHtml(c, p)}</div>
    <h1 style="font-size:clamp(26px,4.4vw,38px);margin:10px 0 8px">${esc(copy.name)}</h1>
    ${copy.description ? `<p class="lede">${esc(copy.description)}</p>` : ''}
    <p style="margin:10px 0"><span style="font-size:24px;font-weight:800">${esc(fmtPrice(p.price, p.currency))}</span>${isBuff ? ` <span class="tiny">${c.buffPer}</span>` : ''}</p></div>`, 0)}
    ${p.spec.length ? rv(`<div class="card"><h2 class="card-t">${c.needFields}</h2><ul style="margin:0;padding-left:18px;display:grid;gap:6px">${p.spec.map(f => `<li class="small">${esc(f.label)}${f.required ? ' *' : ''}</li>`).join('')}</ul></div>`, 1) : ''}
    ${copy.howToUse ? rv(`<div class="card" style="margin-top:14px"><h2 class="card-t">${c.howToUseT}</h2><p class="small" style="margin:0;line-height:1.7;white-space:pre-wrap">${esc(copy.howToUse)}</p></div>`, 2) : ''}
    ${rv(`<div class="card" style="margin-top:14px"><h2 class="card-t">${c.shipPolicyT}</h2><p class="small" style="margin:0;line-height:1.7">${esc(shipNote)} · ${esc(c.payFeeNote)}</p></div>
    <div class="card" style="margin-top:14px"><h2 class="card-t">${c.as.policyT}</h2><ul style="margin:0;padding-left:18px;display:grid;gap:6px">${c.as.policy.map(x => `<li class="small" style="line-height:1.6">${esc(x.replace('{days}', String(afterSaleDays(ctx.db))))}</li>`).join('')}</ul></div>
    ${copy.afterSaleNote ? `<div class="card" style="margin-top:14px"><h2 class="card-t">${c.saleNoteT}</h2><p class="small" style="margin:0;line-height:1.7;white-space:pre-wrap">${esc(copy.afterSaleNote)}</p></div>` : ''}
    <div class="btnrow" style="margin-top:18px"><a class="btn" href="/" data-morph-back>← ${c.t}</a>${soldOut ? `<span class="tiny">${esc(c.stockOut)}</span>` : blocked ? '' : `<button class="btn primary" type="button" data-buy="${p.id}">${c.buyNow}</button>`}</div>`, 3)}
  </div></div>
  ${blocked ? '' : `<div class="sticky-buy" data-bw2="S5"><span class="pr">${esc(fmtPrice(p.price, p.currency))}</span><button class="btn primary bw2-buybtn" type="button" data-buy="${p.id}">${c.buyNow}</button></div>`}
  ${buyModalHtml(c)}
  ${buyScript(c, [p], ctx.lang)}`;
  return page({ ...ctx, site: 'shop', title: `${copy.name} · Bot Work Shop`, desc: copy.description || c.sub, body, bodyClass: 'has-stickybuy' });
}

// After-sales block (inside the lookup page): explicit policy + this order's after-sales progress/conclusion + application entry (kinds computed server-side from the order status;
// the frontend only renders what it is given; the Buff processing/delivered non-refundable policy is pinned in afterSaleKinds, so the form simply never appears).
/* loopcont24: exported with form targets so the signed-in owner's
   order page renders the SAME block (history + apply + cancel);
   before, only the lookup-password page had it and the payment
   return page was an after-sales dead end. Default targets keep
   the lookup page byte-identical. */
export function afterSaleBlock(ctx, order, product, { formAction = '/order/after-sale', cancelAction = '/order/cancel-order', hiddenHtml = null } = {}) {
  const hidden24 = hiddenHtml ?? `<input type="hidden" name="order_no" value="${esc(order.order_no)}">
      <input type="hidden" name="lookup_password" value="${esc(ctx.form.lookup_password || '')}">`;
  const c = pick('shop', ctx.lang);
  const a = c.as;
  const rows = listAfterSales(ctx.db, order.id);
  const open = rows.find(r => AS_OPEN.includes(r.status));
  const kindLabel = (k) => a.kinds[k] || k;
  const stLabel = (s) => a.status[s] || s;
  const hist = rows.map(r => {
    const net = r.status === 'refunded' ? Math.round(((r.refund_amount ?? order.amount) - (r.fee_deducted || 0)) * 10000) / 10000 : null;
    return `<div style="border-top:1px solid var(--line-2);padding:10px 0">
      <p class="small" style="margin:0"><span class="pill ${r.status === 'rejected' ? 'warn' : ''}">${esc(stLabel(r.status))}</span> ${esc(kindLabel(r.kind))} · ${bwTs(r.created_at, 'date') /* loopcont15: local date; invalid never throws the lookup page */}</p>
      ${r.status === 'rejected' && r.reject_reason ? `<p class="small" style="margin:6px 0 0">${a.rejectReason}：${esc(r.reject_reason)}</p>` : ''}
      ${r.status === 'refunded' ? `<p class="small" style="margin:6px 0 0">${a.refundedTo} ${esc(fmtPrice(net, order.currency))}${r.refund_tx ? ` · tx <span class="mono" style="word-break:break-all">${esc(r.refund_tx)}</span>` : ''}</p>` : ''}
      ${r.status === 'approved' ? `<p class="small" style="margin:6px 0 0">${a.approvedNote}</p>` : ''}
      ${AS_OPEN.includes(r.status) && r.status !== 'approved' ? `<p class="small" style="margin:6px 0 0">${a.pendingNote}</p>` : ''}
    </div>`;
  }).join('');
  let form = '';
  const kinds = afterSaleKinds(ctx.db, order, product);
  if (!open && kinds.length) {
    const radios = kinds.map((k, i) => `<label class="small" style="display:block;margin:6px 0"><input type="radio" name="kind" value="${k.kind}" ${i === 0 ? 'checked' : ''} data-addr="${k.needsAddress ? '1' : ''}"> ${esc(kindLabel(k.kind))}</label>`).join('');
    form = `<form method="post" action="${esc(formAction)}" style="margin-top:12px" novalidate data-bw-draft="aftersale:${order.id}">
      ${hidden24}
      <div class="field"><label>${a.kindLabel}</label>${radios}</div>
      <div class="field" id="asAddrWrap"><label>${a.addrLabel}</label><input name="refund_address" autocomplete="off" maxlength="300" autocapitalize="off" spellcheck="false" data-bw-draft-skip><p class="tiny" style="margin:4px 0 0">${a.addrHint}</p></div>
      <div class="field"><label>${a.reasonLabel}</label><textarea name="reason" rows="2" style="width:100%" maxlength="1000"></textarea></div>
      <button class="btn primary" type="submit">${a.submit}</button>
    </form>
    <script>(function(){var w=document.getElementById('asAddrWrap');function sync(){var r=document.querySelector('input[name="kind"]:checked');var need=r&&r.getAttribute('data-addr')==='1';w.style.display=need?'':'none';w.querySelector('input').required=!!need;}document.querySelectorAll('input[name="kind"]').forEach(function(r){r.addEventListener('change',sync);});sync();})();</script>`;
  }
  let cancelForm = '';
  if (!open && order.status === 'pending_payment' && !order.pay_charge_id) {
    cancelForm = `<form method="post" action="${esc(cancelAction)}" style="margin-top:14px" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(a.cancelOrder)}" data-confirm-ok="${esc(a.cancelOrder)}">
      ${hidden24}
      <button class="btn" type="submit">${a.cancelOrder}</button>
      <p class="tiny" style="margin:6px 0 0">${a.cancelOrderHint}</p>
    </form>`;
  }
  return `<div style="margin-top:16px;border-top:1px solid var(--line);padding-top:14px">
    <h2 class="card-t" style="margin:0 0 6px">${a.title}</h2>
    ${hist}
    ${form}
    ${cancelForm}
  </div>`;
}

export function shopLookupPage(ctx, result = null, error = '', notice = '') {
  const c = pick('shop', ctx.lang);
  // The notice bar and the order card are assembled separately: they previously shared one resultHtml variable, and a card render would overwrite and lose notice/error
  let alertHtml = '';
  if (error) alertHtml = `<div class="alert err">${esc(error)}</div>`;
  if (notice) alertHtml = `<div class="alert ok">${esc(notice)}</div>`;
  let resultHtml = '';
  if (result) {
    const st = (STATUS_LABEL[ctx.lang] || STATUS_LABEL.zh)[result.status] || result.status;
    const showDelivery = ['shipped', 'completed'].includes(result.status) && result.delivery_items;
    const buffRows = parseBuffDetail(result.fulfill_detail);
    const lineLabel = BUFF_LINE_LABEL[ctx.lang] || BUFF_LINE_LABEL.zh;
    let payHtml = '';
    if (result.status === 'pending_payment') {
      // Balance payment (T-175 W2): offered only to the signed-in owner of
      // the order — the button names the price and the current balance;
      // short of the price it renders disabled with the exact shortfall
      // (the purchase layer's honesty rule: no silent partial charges).
      if (ctx.user && result.user_id && Number(result.user_id) === Number(ctx.user.id)) {
        const balCents = walletBalance(ctx.db, siteSubject(ctx.user.id));
        const needCents = usdToCents(result.amount);
        const fmtUsd = (cents) => { if (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim())) return '—'; const n = Number(cents); if (!Number.isFinite(n)) return '—'; const r = Math.round(n); return `${r < 0 ? '-' : ''}$${(Math.abs(r) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; }; /* loop76 grouped; loop103 unknown != $0.00, no -$0.00 */
        if (needCents !== null && needCents > 0) {
          payHtml += balCents >= needCents
            ? `<form method="post" action="/order/pay-balance" style="margin-top:12px">
                <input type="hidden" name="order_no" value="${esc(result.order_no)}">
                <input type="hidden" name="lookup_password" value="${esc(ctx.form.lookup_password || '')}">
                <button class="btn primary" type="submit">${esc(c.payBalanceB.replace('{amount}', fmtUsd(needCents)))}</button>
                <p class="tiny" style="margin:6px 0 0">${esc(c.payBalanceNote.replace('{balance}', fmtUsd(balCents)))}</p>
              </form>`
            : `<div style="margin-top:12px"><button class="btn" type="button" disabled aria-disabled="true">${esc(c.payBalanceB.replace('{amount}', fmtUsd(needCents)))}</button>
                <p class="tiny" style="margin:6px 0 0">${esc(c.payBalanceShort.replace('{amount}', fmtUsd(needCents - balCents)))}</p></div>`;
        }
      }
      const info = paymentInfo(ctx.db, ctx.cfg);
      // Append, never assign: the balance-pay block above already wrote
      // into payHtml (T-175 W2) — assigning here would silently erase it.
      payHtml += info
        ? `<div style="margin-top:12px"><p class="tiny" style="margin:0 0 6px"><strong>${c.payTo}</strong></p>
          <table class="tbl"><tbody>
          ${info.address ? `<tr><th>${c.payAddr}</th><td class="mono" style="word-break:break-all">${esc(info.address)} <button type="button" class="copy-b" data-copy-btn data-copy="${esc(info.address)}">${esc(pick('chrome', ctx.lang).copy)}</button></td></tr>` : ''}
          ${info.network ? `<tr><th>${c.payNet}</th><td>${esc(info.network)}</td></tr>` : ''}
          ${info.note ? `<tr><th>${c.fNote}</th><td><pre style="white-space:pre-wrap;margin:0">${esc(info.note)}</pre></td></tr>` : ''}
          </tbody></table></div>`
        : `<p class="tiny" style="margin-top:10px">${esc(c.payUnconfigured)}</p>`;
      if (info) payHtml += `<p class="tiny" style="margin-top:8px">${esc(c.payFeeNote)}</p>`;
    }
    resultHtml = `<div class="card" style="margin-top:18px">
      <table class="tbl"><tbody>
      <tr><th>${c.orderNo}</th><td class="mono">${esc(result.order_no)}</td></tr>
      <tr><th>${c.fProduct}</th><td>${esc(result.product_name)} × ${result.quantity}</td></tr>
      <tr><th>${c.fAmount}</th><td>${esc(fmtPrice(result.amount, result.currency))}</td></tr>
      <tr><th>${c.fStatus}</th><td>${esc(st)}<div style="margin-top:6px">${axesHtml(c, result.status)}</div></td></tr>
      ${buffRows.length ? `<tr><th>${c.buffLines}</th><td>${buffRows.map(r => `${esc(r.invite_code)} · +${r.quantity_b}B · ${esc(lineLabel[r.status] || r.status)}`).join('<br>')}</td></tr>` : ''}
      ${showDelivery ? `<tr><th>${c.delivery}</th><td><pre style="white-space:pre-wrap;margin:0">${esc(result.delivery_items)}</pre></td></tr>` : ''}
      </tbody></table>
      ${payHtml}
      ${afterSaleBlock(ctx, result, result.product_id ? getProduct(ctx.db, result.product_id) : null)}
    </div>`;
  }
  const body = `<div class="narrow" style="padding-top:56px">
    ${rv(`<p class="kicker">SHOP · ${c.storeTag}</p><h1 style="font-size:32px;margin:0 0 10px">${c.lookupT}</h1><p class="lede">${c.lookupSub}</p>`, 0)}
    ${rv(`<div class="form-card" style="margin:26px auto 0;max-width:430px">
      <form method="post" action="/order" data-bw-validate novalidate>
        <div class="field float"><input name="order_no" required autocomplete="off" placeholder=" " data-val="" data-err-required="${esc(c.lookupNeedNo)}"><label>${c.orderNo}</label></div>
        <div class="field"><label>${c.pw}</label><input autocapitalize="off" spellcheck="false" name="lookup_password" data-code-input inputmode="numeric" maxlength="6" required autocomplete="off" data-val="code" data-err-required="${esc(c.lookupNeedPw)}" data-err-code="${esc(c.err.bad_password)}"></div>
        <button class="submit" type="submit">${c.go}</button>
      </form>${alertHtml}${resultHtml}</div>`, 1)}
    ${rv(`<div class="card" id="refund-policy" style="margin:18px auto 0;max-width:430px"><h2 class="card-t">${c.as.policyT}</h2><ul style="margin:0;padding-left:18px;display:grid;gap:6px">${c.as.policy.map(x => `<li class="small" style="line-height:1.6">${esc(x.replace('{days}', String(afterSaleDays(ctx.db))))}</li>`).join('')}</ul></div>`, 2)}
  </div>`;
  return page({ ...ctx, site: 'shop', title: `${c.lookupT} · Bot Work`, desc: c.lookupSub, body });
}


export const shopRoutes = [
  ['GET', /^\/$/, (ctx) => ctx.html(200, shopStorefrontPage(ctx))],
  ['GET', /^\/p\/(\d+)$/, (ctx, m) => {
    const product = getProduct(ctx.db, m[1]);
    if (!product || product.status !== 'on') return ctx.html(404, shopLookupPage(ctx, null, pick('shop', ctx.lang).err.not_found));
    return ctx.html(200, shopProductPage(ctx, product));
  }],
  ['GET', /^\/order$/, (ctx) => ctx.html(200, shopLookupPage(ctx))],
  ['POST', /^\/order$/, async (ctx) => {
    const c = pick('shop', ctx.lang);
    const v = verifyLookupGuarded(ctx.db, ctx.cfg, ctx.form.order_no, ctx.form.lookup_password);
    if (v.locked) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.lookupLocked)); }
    if (!v.row) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.notFound)); }
    let row = v.row;
    // A Buff order opening the lookup refreshes upstream status on demand and writes it back (one of two polling points; the other is the HQ order detail)
    const product = row.product_id ? getProduct(ctx.db, row.product_id) : null;
    if (product?.fulfillment === 'buff') row = await refreshBuffOrder(ctx.db, ctx.cfg, row, ctx.fetch);
    return ctx.html(200, shopLookupPage(ctx, row));
  }],
  // After-sales application (the buyer files it with the lookup password; kind eligibility is re-checked server-side by afterSaleKinds — whatever the form sends does not count)
  ['POST', /^\/order\/after-sale$/, (ctx) => {
    const c = pick('shop', ctx.lang);
    const v = verifyLookupGuarded(ctx.db, ctx.cfg, ctx.form.order_no, ctx.form.lookup_password);
    if (v.locked) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.lookupLocked)); }
    if (!v.row) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.notFound)); }
    let row = v.row;
    const product = row.product_id ? getProduct(ctx.db, row.product_id) : null;
    const kinds = afterSaleKinds(ctx.db, row, product);
    const chosen = kinds.find(k => k.kind === String(ctx.form.kind || ''));
    if (!chosen) return ctx.html(200, shopLookupPage(ctx, row, c.as.errKind));
    const addr = String(ctx.form.refund_address || '').trim();
    /* loop158: stated accompanying fields were silently sliced in
       openAfterSale (reason over 1000, a stated address on a
       no-address kind) and the case opened as success. Refuse. */
    if ((chosen.needsAddress || addr) && !validRefundAddress(addr)) return ctx.html(200, shopLookupPage(ctx, row, c.as.errAddr)); /* loopcont14 */
    if (String(ctx.form.reason || '').length > 1000) return ctx.html(200, shopLookupPage(ctx, row, c.as.errTooLong158));
    const as = openAfterSale(ctx.db, row, { kind: chosen.kind, origin: 'buyer', reason: String(ctx.form.reason || ''), refundAddress: addr });
    audit(ctx.db, 'buyer', 'after_sale_request', `${row.order_no} kind=${as.kind} as#${as.id}`);
    row = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
    ctx.clearDraftCookie(`aftersale:${row.id}`); /* loopnight102 */
    return ctx.html(200, shopLookupPage(ctx, row, '', c.as.submitted));
  }],
  // Balance payment (T-175 W2): the lookup password proves order access as
  // on every /order/* face, and the session must OWN the order — the
  // wallet being charged is the account's, so anyone else is answered
  // exactly like a wrong password (nothing about the wallet leaks).
  ['POST', /^\/order\/pay-balance$/, async (ctx) => {
    const c = pick('shop', ctx.lang);
    const v = verifyLookupGuarded(ctx.db, ctx.cfg, ctx.form.order_no, ctx.form.lookup_password);
    if (v.locked) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.lookupLocked)); }
    if (!v.row) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.notFound)); }
    let row = v.row;
    if (!ctx.user || !row.user_id || Number(row.user_id) !== Number(ctx.user.id)) {
      return ctx.html(200, shopLookupPage(ctx, row, c.payBalanceLogin));
    }
    const r = await payOrderWithBalance(ctx.db, ctx.cfg, row, { fetchImpl: ctx.fetch, actor: `user:${ctx.user.id}` });
    if (!r.ok) {
      const fresh = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
      return ctx.html(200, shopLookupPage(ctx, fresh, c.payBalanceFail));
    }
    return ctx.html(200, shopLookupPage(ctx, r.order, '', c.payBalanceDone));
  }],
  // A buyer cancels an order whose payment is unconfirmed directly (ruling section 6-1: cancellable at any time, the order closes; already-transferred funds take the after-sales refund path)
  ['POST', /^\/order\/cancel-order$/, (ctx) => {
    const c = pick('shop', ctx.lang);
    const v = verifyLookupGuarded(ctx.db, ctx.cfg, ctx.form.order_no, ctx.form.lookup_password);
    if (v.locked) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.lookupLocked)); }
    if (!v.row) { ctx.rateFail = true; return ctx.html(200, shopLookupPage(ctx, null, c.notFound)); }
    let row = v.row;
    // loopfix7: a paid order mid-fulfillment (pay_charge_id claimed, status
    // still pending_payment) must not cancel — see afterSaleKinds.
    if (row.status !== 'pending_payment' || row.pay_charge_id || getOpenAfterSale(ctx.db, row.id)) {
      return ctx.html(200, shopLookupPage(ctx, row, c.as.errCancel));
    }
    setOrderStatus(ctx.db, row.id, 'cancelled');
    audit(ctx.db, 'buyer', 'order_cancel_buyer', row.order_no);
    row = ctx.db.prepare('SELECT * FROM orders WHERE id = ?').get(row.id);
    return ctx.html(200, shopLookupPage(ctx, row, '', c.as.cancelledNote));
  }],
  ['POST', /^\/buy\/(\d+)$/, async (ctx, m) => {
    const msgs = pick('shop', ctx.lang).err;
    const fail = (error, code = 400) => ctx.json(code, { ok: false, error, message: msgs[error] || error }); /* loopcont20 */
    const product = getProduct(ctx.db, m[1]);
    if (!product || product.status !== 'on') return fail('not_found');
    const pw = String(ctx.form.lookup_password || '');
    if (!/^\d{6}$/.test(pw)) return fail('bad_password');
    const spec = parseFieldSpec(product.required_fields);
    const v = validateFieldValues(spec, ctx.form.fields || {});
    if (!v.ok) return fail(v.error);
    let quantity;
    if (product.fulfillment === 'buff') {
      // Buff: quantity = the tokens_b field (integer 1-30); the generic quantity parameter is ignored; unit price x quantity linear pricing
      quantity = buffQuantity(v.values);
      if (!quantity) return fail('buff_quantity');
    } else {
      quantity = Number(ctx.form.quantity || 1);
      // T-117 section 4.4: the cap is min(100, stock_cache) once a stock cache exists, re-checked server-side;
      // a sold-out cached product (cap 0) rejects every quantity here even if a stale page still shows a buy button.
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > stockCap(product)) return fail('bad_quantity');
    }
    /* loopcont20: client idempotency key = one purchase intent
       (the cart checkout's discipline, loopcont2). Same key + same
       payload returns the first order instead of minting a second
       unpaid one on a weak-net retry; same key + different payload
       is a conflict; no key = the old semantics untouched, and a
       fresh intent (new key) is always a legal repeat purchase.
       Checked before the live re-quote so a retry neither pays a
       quote nor fails on a price that moved after creation. */
    const idemRaw20 = String(ctx.form.idempotency_key || '').trim();
    const buyIdem20 = /^[A-Za-z0-9_-]{8,128}$/.test(idemRaw20)
      ? createHash('sha256').update(`buy:${ctx.user?.id ?? 'guest'}:${idemRaw20}`).digest('hex') : null;
    const dupReply20 = (row) => {
      const same20 = Number(row.product_id) === Number(product.id) && Number(row.quantity) === Number(quantity)
        && String(row.field_values || '{}') === JSON.stringify(v.values)
        && (row.user_id ?? null) === (ctx.user?.id ?? null)
        && lookupHmac(ctx.cfg, row.order_no, pw) === row.lookup_hmac;
      if (!same20) return fail('idempotency_conflict', 409);
      return ctx.json(200, {
        ok: true, duplicate: true, order_no: row.order_no, status: row.status,
        amount: row.amount, currency: row.currency,
        note: paymentNote(ctx.db, ctx.cfg, ctx.lang), pay: paymentInfo(ctx.db, ctx.cfg),
      });
    };
    if (buyIdem20) {
      const existing20 = ctx.db.prepare('SELECT * FROM orders WHERE buy_idem = ?').get(buyIdem20);
      if (existing20) return dupReply20(existing20);
    }
    // Realtime price enforcement (multi-upstream batch, 2026-11-23): the SAME order-time re-quote the
    // Telegram face has enforced since 2026-11-20 now guards the web door too — a pull-priced product
    // is re-quoted against its primary source at this moment, and a quote that cannot be had (or live
    // stock below the quantity) refuses the order instead of selling from the stale shelf snapshot.
    // The order is born at the fresh price and the response carries the exact amount payable, which
    // the dialog shows before the buyer transfers anything (payment here is a manual transfer made
    // AFTER this response, so the buyer always sees the real amount first). Manual-priced and local
    // products never quote, exactly as on the internal face.
    let unitPrice = null;
    const quote = await livePriceQuote(ctx.db, ctx.cfg, product, { quantity, fetchImpl: ctx.fetch });
    if (quote.mode === 'live') {
      if (!quote.ok) return fail(quote.error === 'quote_no_stock' ? 'live_no_stock' : 'price_unavailable');
      unitPrice = quote.unitPrice;
    }
    let order;
    try {
      order = createOrder(ctx.db, ctx.cfg, {
        product, quantity, fieldValues: v.values, lookupPassword: pw, userId: ctx.user?.id ?? null,
        ...(unitPrice != null ? { unitPrice } : {}), buyIdem: buyIdem20, /* loopcont20 */
      });
    } catch (e) {
      /* loopcont20: two concurrent retries raced past the check —
         the unique index kept exactly one; answer with it. */
      if (buyIdem20 && /UNIQUE constraint failed/.test(String(e && e.message))) {
        const raced20 = ctx.db.prepare('SELECT * FROM orders WHERE buy_idem = ?').get(buyIdem20);
        if (raced20) return dupReply20(raced20);
      }
      throw e;
    }
    // D-17: an order is pending_payment (awaiting payment) from creation; the response carries receiving information for the dialog to show on the same page,
    // and never implies payment success at this step — success is shown only by the state advance after an admin confirms payment.
    return ctx.json(200, {
      ok: true, order_no: order.order_no, status: order.status,
      amount: order.amount, currency: order.currency,
      ...(unitPrice != null ? { unit_price: unitPrice, price_changed: Number(unitPrice) !== Number(product.price) } : {}),
      note: paymentNote(ctx.db, ctx.cfg, ctx.lang), pay: paymentInfo(ctx.db, ctx.cfg),
    });
  }],
];
