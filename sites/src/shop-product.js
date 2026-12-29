// Product-row leaf helpers (decouple-d3, 2026-12-23): moved verbatim
// from shop.js so shop-search-keys.js no longer imports shop.js while
// shop.js imports shop-search-keys.js (the shop<->shop-search-keys
// 2-cycle inside the 6-file payment/shell SCC). shop.js re-exports both
// names, so every existing importer is unchanged. Only node:crypto is
// imported here — this module must stay a leaf.
import { createHash } from 'node:crypto';

export const getProduct = (db, id) => db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id));

// Hash of the full source copy a translation is made from (shelf name + description, the products base
// columns — the upstream original). AI translation rows stamp it (product_i18n.src_hash); a source edit
// changes it and marks those rows stale for re-translation (shop-i18n-ai.js). Name-only changes are also
// caught here, unlike name_src_hash which tracks the internal upstream_name snapshot alone.
export const copySrcHash = (product) => {
  const s = `${String(product?.name || '')}\n${String(product?.description || '')}`;
  return createHash('sha256').update(s).digest('hex').slice(0, 16);
};
