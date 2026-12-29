// Product SEARCH keyword layer (T-173 batch 1, design section 5): widens how products are
// FOUND without touching how they are shown. The upstream original (products.name /
// products.description) is read-only input here — this layer never writes the products
// table or product_i18n; it writes only product_search_keys, an index-only corpus.
//
// Rows are (product_id, lang, origin):
//   'rule'  — deterministic extraction below (category word tables, the pinned alias
//             table, duration/spec normalization). Rebuilt whenever copySrcHash moves.
//   'ai'    — machine-generated shopper terms (src/shop-keys-ai.js), same hash gate.
//   'human' — HQ-pinned terms (future HQ field); rebuilds never touch these rows.
// lang='src' holds the language-neutral keys (alias variants + normalized duration
// forms + name-token joins). A search consults keys[query lang] + keys['src'] on top of
// the name/description corpus; a keys-only hit ranks BELOW any name/description hit
// (internal face tiers 3/2/1 — see shop-internal.js), so widening can never demote a
// product the shopper named outright.
//
// The pinned tables below are maintained exactly like shop-search.js's filler tables:
// every entry is deliberate, and changing a table means changing its pinning test.
import { LANGS } from './i18n.js';
import shopDict from './i18n/shop.js';
import { shopQueryTokens, squashShopText } from './shop-search.js';
import { getProduct, copySrcHash } from './shop-product.js'; /* decouple-d3: leaf, breaks shop<->shop-search-keys cycle */

export const SEARCH_KEYS_SRC_LANG = 'src';
export const SEARCH_KEYS_RULE_ACTOR = 'rule-extract';

// ---- Pinned alias table: colloquial / cross-language names for the brands shoppers
// actually type. When ANY variant is found in a product's name/description tokens, ALL
// variants join that product's 'src' keys (expansion happens at index time; the query
// side never expands). Entries are variants of ONE name — never generic words.
export const SHOP_ALIAS_GROUPS = [
  ['gpt', 'chatgpt'],
  ['gemini', '双子座', '谷歌双子座'],
  ['youtube', '油管', '油管会员', 'yt'],
  ['netflix', '奈飞', '网飞', '奈飞会员'],
  ['Muse', '克劳德'],
  ['deepseek', '深度求索'],
  ['tiktok', '抖音'],
  ['vpn', '梯子', '翻墙'],
  ['qwen', '通义', '千问'],
  ['instagram', 'ins'],
  ['duolingo', '多邻国'],
  ['capcut', '剪映'],
  ['microsoft', '微软'],
  ['apple', '苹果'],
];

// ---- Pinned per-category extra words, per language. The shelf dictionary's own
// category names (src/i18n/shop.js cats.*) are merged in at extraction time; these
// extras are the colloquial layer the dictionary does not carry ("视频会员", "梯子"
// lives in the alias table, "涨粉", ...). Kept small and precise like the filler
// tables: a word that could itself be a product name does not belong here.
export const SHOP_CATEGORY_EXTRA_KEYS = {
  'ai-account': {
    zh: ['账号', '会员', '会员账号'],
    en: ['account', 'membership'],
    ja: ['アカウント', '会員'],
    ko: ['계정', '회원'],
    es: ['cuenta'], fr: ['compte'], de: ['konto'], pt: ['conta'], id: ['akun'], vi: ['tài khoản'],
  },
  'ai-api': {
    zh: ['额度', '接口', '调用额度', '密钥'],
    en: ['credits', 'api credits', 'tokens'],
    ja: ['クレジット'],
    ko: ['크레딧'],
  },
  'media-sub': {
    zh: ['影音', '视频', '视频会员', '音乐', '追剧', '影视', '会员'],
    en: ['video', 'music', 'streaming', 'movies'],
    ja: ['動画', '音楽', '映像'],
    ko: ['동영상', '음악', '영상'],
    es: ['vídeo', 'música'], pt: ['vídeo', 'música'], id: ['video', 'musik'], vi: ['phim', 'nhạc'],
  },
  'vpn-proxy': {
    zh: ['代理', '节点', '科学上网', '网络加速', '机场'],
    tw: ['代理', '節點', '科學上網', '網絡加速', '機場'],
    en: ['proxy', 'vpn service'],
    ja: ['プロキシ'],
    ko: ['프록시'],
  },
  'software': {
    zh: ['软件', '办公', '工具', '效率', '会员'],
    tw: ['軟體', '辦公', '工具', '效率', '會員'],
    en: ['software', 'office', 'tools', 'productivity'],
    ja: ['ソフトウェア', 'オフィス'],
    ko: ['소프트웨어', '오피스'],
  },
  'social': {
    zh: ['社交', '粉丝', '涨粉', '关注'],
    en: ['followers', 'social media', 'likes'],
    ja: ['フォロワー'],
    ko: ['팔로워'],
  },
  'education': {
    zh: ['教育', '学生', '课程', '学习', '学生包'],
    tw: ['教育', '學生', '課程', '學習', '學生包'],
    en: ['education', 'student', 'course', 'learning'],
    ja: ['教育', '学生'],
    ko: ['교육', '학생'],
  },
  'other': { zh: ['其他'], en: ['other'] },
};

// ---- Pinned concept bridge (T-203): an English product concept in the name/
// description earns its common Chinese surface forms in the zh/tw key rows.
// Shoppers ask for the GitHub pack as 开发包/开发者包; the shelf name only ever
// says "Developer Pack", and the category words cannot carry it (not every
// education product is a dev pack). Patterns match the upstream copy only —
// the bridge never fires on words the product itself does not contain.
export const SHOP_CONCEPT_KEYS = [
  { pattern: /developer\s*(?:pack|bundle)|dev\s*pack/i, keys: { zh: ['开发者包', '开发包'], tw: ['開發者包', '開發包'] } },
  { pattern: /student\s*(?:pack|bundle|developer)/i, keys: { zh: ['学生包'], tw: ['學生包'] } },
  { pattern: /\baccount\b/i, keys: { zh: ['账号'], tw: ['帳號'] } },
  // Name-only: "music" buried in a long description (an asset list) must not
  // turn a design tool into a music membership; in the NAME it is the product.
  { pattern: /\bmusic\b/i, field: 'name', keys: { zh: ['音乐', '音乐会员'], tw: ['音樂', '音樂會員'] } },
];

// ---- Duration / spec normalization: one duration, every surface form a shopper in
// any of the 15 languages might type. "6M" on the shelf must answer "半年", "6个月",
// "6 months", "6ヶ月" alike; "1Y" must also answer "12个月". Numbers are part of the
// form (a 3M product must NOT answer "半年"), with a few true equivalences folded in
// (30d ≈ 1 month, 90d ≈ 3 months, 180d ≈ 6 months, 365d ≈ 1 year, 1y = 12 months).
function monthForms(n) {
  const out = [`${n}m`, `${n}个月`, `${n}月`, `${n} months`, `${n} month`, `${n}ヶ月`, `${n}か月`, `${n}개월`, `${n} meses`, `${n} mois`, `${n} monate`, `${n} месяцев`, `${n} bulan`, `${n} tháng`];
  if (n === 1) out.push('一个月', '月卡', 'monthly');
  if (n === 3) out.push('三个月', '季度');
  if (n === 6) out.push('半年');
  if (n === 12) out.push('一年', '1年', '1y');
  return out;
}
function yearForms(n) {
  const out = [`${n}y`, `${n}年`, `${n} years`, `${n} year`, `${n}年間`, `${n}년`, `${n} años`, `${n} jahre`, `${n} года`, `${n} лет`, `${n} tahun`, `${n} năm`, ...monthForms(n * 12)];
  if (n === 1) out.push('年卡', 'annual', 'yearly');
  return out;
}
function dayForms(n) {
  const out = [`${n}d`, `${n}天`, `${n} days`, `${n} day`, `${n}日`, `${n}일`, `${n} días`, `${n} jours`, `${n} tage`, `${n} дней`, `${n} hari`, `${n} ngày`];
  if (n === 1) out.push('一天');
  if (n === 7) out.push('一周', '1周', '1w', '7天');
  if (n === 30) out.push(...monthForms(1));
  if (n === 90) out.push(...monthForms(3));
  if (n === 180) out.push(...monthForms(6));
  if (n === 365) out.push(...yearForms(1));
  return out;
}

// Extract every duration mentioned in the text and return the union of its surface
// forms. Compact codes are range-capped so lookalikes stay out: "500M" (million
// credits) is not 500 months, "W1D" is a 1-day warranty code, not a week.
export function durationKeyForms(text) {
  const s = String(text || '').toLowerCase();
  const out = new Set();
  const addMonths = (n) => { if (Number.isFinite(n) && n >= 1 && n <= 120) for (const f of monthForms(n)) out.add(f); };
  const addYears = (n) => { if (Number.isFinite(n) && n >= 1 && n <= 20) for (const f of yearForms(n)) out.add(f); };
  const addDays = (n) => { if (Number.isFinite(n) && n >= 1 && n <= 3660) for (const f of dayForms(n)) out.add(f); };
  for (const m of s.matchAll(/(\d+)\s*(?:months?|monate|meses|mois|개월|ヶ月|か月|bulan|tháng)/g)) addMonths(Number(m[1]));
  for (const m of s.matchAll(/(\d+)\s*m(?![a-z])/g)) { const n = Number(m[1]); if (n <= 24) addMonths(n); }
  for (const m of s.matchAll(/(\d+)\s*(?:个月|月(?![0-9]))/g)) addMonths(Number(m[1]));
  for (const m of s.matchAll(/(\d+)\s*(?:years?|yrs?|jahre|años|anos|年間|년|tahun|năm|года|лет)/g)) addYears(Number(m[1]));
  for (const m of s.matchAll(/(\d+)\s*y(?![a-z])/g)) { const n = Number(m[1]); if (n <= 10) addYears(n); }
  for (const m of s.matchAll(/(\d+)\s*年(?![0-9级])/g)) addYears(Number(m[1]));
  for (const m of s.matchAll(/w(\d+)d(?![a-z0-9])/g)) addDays(Number(m[1]));
  for (const m of s.matchAll(/(\d+)\s*(?:weeks?|周)/g)) addDays(7 * Number(m[1]));
  for (const m of s.matchAll(/(\d+)\s*(?:days?|tage|días|dias|jours|дней|дня|день|hari|ngày)/g)) addDays(Number(m[1]));
  for (const m of s.matchAll(/(\d+)\s*d(?![a-z])/g)) { const n = Number(m[1]); if (n <= 366) addDays(n); }
  for (const m of s.matchAll(/(\d+)\s*(?:天|日|일)/g)) addDays(Number(m[1]));
  if (s.includes('半年')) addMonths(6);
  if (/(?:^|[^0-9])一年(?!级)/.test(s)) addYears(1);
  return [...out];
}

// Rule extraction for one product: Map lang -> array of key strings (lowercased,
// deduped). 'src' carries aliases + duration forms + joined name-token pairs; each
// site language carries that language's category words for the product's category.
export function extractRuleKeys(product) {
  const name = String(product?.name || '');
  const desc = String(product?.description || '');
  const text = `${name}\n${desc}`;
  const src = new Set();
  for (const f of durationKeyForms(text)) src.add(f);
  const tokenSet = new Set(shopQueryTokens(text, null));
  const textSq = squashShopText(text);
  for (const group of SHOP_ALIAS_GROUPS) {
    const hit = group.some((v) => {
      const vt = shopQueryTokens(v, null);
      if (vt.length === 1) return tokenSet.has(vt[0]);
      return textSq.includes(squashShopText(v));
    });
    if (hit) for (const v of group) src.add(String(v).toLowerCase());
  }
  // Separator-free joins of adjacent name tokens ("Chat GPT" -> "chatgpt",
  // "GPT 5" -> "gpt5"): shoppers type both spellings; the squash in the matcher
  // already covers most of this, the joins close the rest.
  const nameTokens = shopQueryTokens(name, null);
  for (let i = 0; i + 1 < nameTokens.length; i++) {
    const a = nameTokens[i]; const b = nameTokens[i + 1];
    if (/^[a-z0-9]+$/.test(a) && /^[a-z0-9]+$/.test(b)) src.add(a + b);
  }
  const byLang = new Map();
  if (src.size) byLang.set(SEARCH_KEYS_SRC_LANG, [...src]);
  // Concept bridge: language rows for concepts the product's own copy names.
  for (const { pattern, field, keys } of SHOP_CONCEPT_KEYS) {
    if (!pattern.test(field === 'name' ? name : text)) continue;
    for (const [lang, words] of Object.entries(keys)) {
      const row = new Set(byLang.get(lang) || []);
      for (const w of words) row.add(w);
      byLang.set(lang, [...row]);
    }
  }
  const cat = String(product?.category || '');
  if (cat) {
    for (const lang of LANGS) {
      const words = new Set(byLang.get(lang) || []);
      const dictName = shopDict[lang]?.cats?.[cat] || shopDict.en?.cats?.[cat] || '';
      for (const t of shopQueryTokens(dictName, null)) words.add(t);
      for (const w of SHOP_CATEGORY_EXTRA_KEYS[cat]?.[lang] || []) words.add(String(w).toLowerCase());
      if (words.size) byLang.set(lang, [...words]);
    }
  }
  return byLang;
}

// ---- Storage ----
export const getProductSearchKeys = (db, productId) =>
  db.prepare('SELECT * FROM product_search_keys WHERE product_id = ? ORDER BY lang, origin').all(Number(productId));

export function upsertSearchKeys(db, productId, lang, origin, keysText, srcHash, updatedBy = '') {
  db.prepare(`INSERT INTO product_search_keys (product_id, lang, origin, keys_text, src_hash, updated_at, updated_by)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(product_id, lang, origin) DO UPDATE SET keys_text = excluded.keys_text,
      src_hash = excluded.src_hash, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
    .run(Number(productId), String(lang), String(origin), String(keysText || ''), String(srcHash || ''), Date.now(), String(updatedBy || ''));
}

// Rebuild the 'rule' rows of one product from its CURRENT name/description. A row is
// rewritten only when the source hash moved or the extracted text differs — an
// unchanged source costs zero writes (the translation layer's discipline). 'ai' and
// 'human' rows are never touched here.
export function rebuildProductRuleKeys(db, product) {
  const fresh = getProduct(db, Number(product?.id)) || product;
  if (!fresh || fresh.id == null) return { changed: 0, hash: '' };
  const hash = copySrcHash(fresh);
  const extracted = extractRuleKeys(fresh);
  const existing = new Map(
    getProductSearchKeys(db, fresh.id).filter((r) => r.origin === 'rule').map((r) => [r.lang, r]),
  );
  let changed = 0;
  for (const [lang, keys] of extracted) {
    const text = keys.join(' ');
    const row = existing.get(lang);
    if (!row || row.src_hash !== hash || row.keys_text !== text) {
      upsertSearchKeys(db, fresh.id, lang, 'rule', text, hash, SEARCH_KEYS_RULE_ACTOR);
      changed++;
    }
    existing.delete(lang);
  }
  // Rule rows for languages the extraction no longer produces (e.g. the product's
  // category was cleared) are stale by definition — the rule origin is fully owned
  // by the extractor, so they go.
  for (const lang of existing.keys()) {
    db.prepare("DELETE FROM product_search_keys WHERE product_id = ? AND lang = ? AND origin = 'rule'").run(fresh.id, lang);
    changed++;
  }
  return { changed, hash };
}

// Combined keyword corpus for a set of products: the union of every origin's
// keys_text for the requested language(s) plus the 'src' row, space-joined.
// `lang` may be one language or an array (T-203: the conversational face is
// called with lang=en by the framework even for Chinese questions, so callers
// pass the house languages alongside — a keys hit ranks lowest either way,
// extra corpus can only widen, never demote). Returns Map productId -> corpus
// string (absent id = no keys).
export function getSearchKeysMap(db, productIds, lang) {
  const out = new Map();
  const ids = [...new Set((productIds || []).map(Number).filter((n) => Number.isFinite(n) && n > 0))];
  if (!ids.length) return out;
  const langs = [...new Set([].concat(lang || 'en').map((l) => String(l || 'en')))];
  if (!langs.includes(SEARCH_KEYS_SRC_LANG)) langs.push(SEARCH_KEYS_SRC_LANG);
  const rows = db.prepare(
    `SELECT product_id, keys_text FROM product_search_keys WHERE lang IN (${langs.map(() => '?').join(',')}) AND product_id IN (${ids.map(() => '?').join(',')})`,
  ).all(...langs, ...ids);
  for (const r of rows) {
    const prev = out.get(r.product_id);
    out.set(r.product_id, prev ? `${prev} ${r.keys_text}` : r.keys_text);
  }
  return out;
}
