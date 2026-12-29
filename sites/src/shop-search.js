// Shop catalog search semantics (2026-11-22 fix batch; 15-language filler tables added the
// same day): one matcher for both surfaces that search the catalog — the internal face
// (src/shop-internal.js, used by the Telegram store bot) and the web storefront's
// client-side filter (src/shop.js, which embeds SHOP_SEARCH_CLIENT_JS below so the filler
// tables and the token rules exist exactly once).
//
// Why: the old matcher took the shopper's whole sentence as one literal substring, so
// "Google Gemini" missed "Link Gemini Plus 6M", "ChatGPT" missed "CHAT GPT GPAY", and
// "Google 相关的商品" searched for its own filler words. The matcher now:
//  - folds case and ignores whitespace differences when comparing (ChatGPT ~ CHAT GPT),
//  - strips request filler ("相关的商品", "有没有", "looking for", ...) before tokenizing,
//  - tokenizes on whitespace/punctuation and requires EVERY remaining token to hit
//    (a token may hit the name or the description; name hits rank above description hits).
// A query with no surviving token (pure filler, punctuation only) falls back to the legacy
// whole-string substring behaviour at the call sites — it is NOT silently widened.
//
// Filler tables are per language (the site ships 15 languages and group chats are not
// zh-only). Selection rule, defined here and nowhere else: the query language's own table
// PLUS the zh and en tables always (product names are remembered in English, and zh is the
// house language); an unknown or absent language falls back to the union of ALL tables —
// wider stripping, documented risk: a filler word of one language could in principle eat
// a same-spelled product word of another, which is why callers that know the language
// (the gateway always sends it; the storefront page always renders one) must pass it.
//
// This module only changes HOW products are matched. Product names/descriptions/prices are
// upstream-native content and are never rewritten here.

// Request filler per language, kept deliberately small and precise; every entry is pinned
// by a test. Entries are request/function phrases ("related products", "do you have",
// "I'm looking for", "show me", "product/thing") — never a word that could itself be a
// product name (e.g. pt gets 'você tem', never bare 'tem', which lives inside "item").
// Sorted longest-first at use so a long phrase is stripped before a shorter entry can eat
// half of it ("相关的商品" before "商品", "покажите" before "покажи").
// CJK tables run longer than the others on purpose: Japanese/Korean glue their request
// grammar onto the product word with particles and polite/non-polite verb endings, and a
// stranded particle ("の", "を", "が欲しい"…) becomes a token of its own that AND-kills the
// whole query — so the particle-bound forms are listed explicitly (ja "の商品", "を見せて";
// ko non-polite "보여줘", "있어"). The 2026-11-22 production miss "Google Gemini の商品を見せて"
// (lang=ja → 0 hits) is the case this prevents; every such form is pinned by a full
// natural-sentence regression in the tests, not just by the per-entry strip checks.
import { foldSearch } from './search-fold.js'; /* loopnight63 */

export const SHOP_QUERY_FILLERS_BY_LANG = {
  zh: ['相关的商品', '相关商品', '有没有卖', '有没有', '帮我找', '想找', '我想买', '有吗', '求推荐', '推荐', '的商品', '商品', '东西'],
  tw: ['相關的商品', '相關商品', '有沒有賣', '有沒有', '幫我找', '想找', '我想買', '有嗎', '求推薦', '推薦', '的商品', '商品', '東西'],
  en: ['related products', 'products about', 'looking for', 'show me', 'products', 'product'],
  ja: ['関連商品', 'はありますか', 'がありますか', 'ありますか', 'を探しています', 'を探してる', '見せてください', '見せて', 'の商品', 'を見せてください', 'を見せて', 'が欲しい', '欲しい', '商品'],
  ko: ['관련 상품', '관련상품', '찾고 있어요', '찾고있어요', '찾고 있어', '찾고있어', '보여주세요', '보여줘', '있나요', '있어요', '있어', '상품'],
  es: ['productos relacionados', 'estoy buscando', 'muéstrame', 'muestrame', 'busco', 'tienes', 'productos', 'producto'],
  fr: ['produits similaires', 'je cherche', 'montrez-moi', 'montre-moi', 'avez-vous', 'avez vous', 'produits', 'produit'],
  de: ['ähnliche produkte', 'ich suche', 'zeigen sie mir', 'zeig mir', 'haben sie', 'produkte', 'produkt'],
  ru: ['похожие товары', 'покажите', 'покажи', 'есть ли', 'ищу', 'товары', 'товар'],
  pt: ['produtos relacionados', 'estou procurando', 'mostre-me', 'você tem', 'voce tem', 'procuro', 'produtos', 'produto'],
  it: ['prodotti correlati', 'sto cercando', 'mostrami', 'avete', 'cerco', 'prodotti', 'prodotto'],
  ar: ['منتجات ذات صلة', 'هل يوجد', 'أبحث عن', 'ابحث عن', 'أرني', 'ارني', 'منتجات', 'منتج'],
  hi: ['संबंधित उत्पाद', 'ढूंढ रहा हूँ', 'मुझे', 'चाहिए', 'दिखाओ', 'है क्या', 'उत्पाद', 'सामान'],
  id: ['produk terkait', 'apakah ada', 'tunjukkan', 'mencari', 'cari', 'saya', 'produk'],
  vi: ['sản phẩm liên quan', 'san pham lien quan', 'cho tôi xem', 'cho toi xem', 'có bán', 'không', 'sản phẩm', 'san pham'],
};

const fillersSorted = (list) => [...new Set(list)].sort((a, b) => b.length - a.length);
const ALL_FILLERS = fillersSorted(Object.values(SHOP_QUERY_FILLERS_BY_LANG).flat());

// Flat union of every language's filler (kept for compatibility); the per-language tables
// above are the single source — this is derived, never edited by hand.
export const SHOP_QUERY_FILLERS = ALL_FILLERS;

// Canonical site-language key for a raw language tag: exact key, else a Traditional
// Chinese tag ('zh-tw', 'zh-hant', …) maps to 'tw', else the base subtag ('pt-br' → 'pt').
// Returns null for anything unknown — callers then get the all-tables union.
export function shopLangKey(lang) {
  if (!lang) return null;
  const l = String(lang).toLowerCase();
  if (SHOP_QUERY_FILLERS_BY_LANG[l]) return l;
  /* loop145: zh-hk/zh-mo fell through to the zh (Simplified)
     filler table while every other resolver maps them to tw —
     a Traditional query's fillers never stripped. */
  if (l.includes('hant') || /(?:^|[-_])(?:tw|hk|mo)(?:[-_]|$)/.test(l) && /^(?:zh|cmn|yue)(?:[-_]|$)/.test(l)) return 'tw';
  const base = l.split(/[-_]/)[0];
  return SHOP_QUERY_FILLERS_BY_LANG[base] ? base : null;
}

// The filler set for one query: the language's own table + zh + en, longest-first;
// unknown/absent language → the union of all 15 tables.
export function shopFillersFor(lang) {
  const key = shopLangKey(lang);
  /* loopnight63: queries fold accents/fullwidth (cafe ~ café, ｇｐｔ ~
     gpt) like every other search surface; fillers fold with them or
     "muéstrame"/"sản phẩm" would stop stripping. */
  if (!key) return fillersSorted(ALL_FILLERS.map(foldSearch));
  return fillersSorted([
    ...SHOP_QUERY_FILLERS_BY_LANG[key],
    ...SHOP_QUERY_FILLERS_BY_LANG.zh,
    ...SHOP_QUERY_FILLERS_BY_LANG.en,
  ].map(foldSearch));
}

// Lowercase, strip the selected filler phrases, split on anything that is not a letter,
// number or combining mark (whitespace and punctuation are separators; marks stay attached
// so Devanagari words — whose vowel signs are \p{M}, not \p{L} — and Arabic vocalisation
// are never cut in half), dedupe. CJK queries have no spaces: after filler stripping the
// remaining run stays a single token, as before. Returns [] when nothing searchable
// survives — callers treat that as "fall back to legacy substring", never as "match all".
export function shopQueryTokens(raw, lang) {
  let s = foldSearch(raw); /* loopnight63 */
  for (const f of shopFillersFor(lang)) s = s.split(f).join(' ');
  return [...new Set(s.split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean))];
}

// Whitespace-insensitive comparison form: "CHAT GPT" and "ChatGPT" squash to the same string.
export const squashShopText = (s) => foldSearch(s).replace(/\s+/g, ''); /* loopnight63 */

// 2 = every token hits the name, 1 = every token hits name-or-description (at least one
// only via the description), 0 = no match. Tokens carry no whitespace (the tokenizer split
// on it), so they can be looked up in the squashed texts directly.
export function shopSearchTier(tokens, nameText, descText) {
  if (!tokens.length) return 0;
  const nameSq = squashShopText(nameText);
  const descSq = squashShopText(descText);
  let allName = true;
  for (const t of tokens) {
    if (nameSq.includes(t)) continue;
    allName = false;
    if (!descSq.includes(t)) return 0;
  }
  return allName ? 2 : 1;
}

// Keyword-corpus hit test (T-173 batch 1): true when EVERY token appears in the squashed
// corpus text. Used for the product_search_keys layer — the caller decides what a hit is
// worth (internal face: the lowest search tier); name/description tiers stay with
// shopSearchTier above so ranking semantics live in exactly one module.
export function shopCorpusHit(tokens, corpusText) {
  if (!tokens.length) return false;
  const sq = squashShopText(corpusText);
  if (!sq) return false;
  for (const t of tokens) if (!sq.includes(t)) return false;
  return true;
}

// ---- Partial matching (T-203, 2026-12-03) ----
// Production miss: "Github 的学生开发包" found nothing although the pack is on the
// shelf. Two structural reasons: (1) a spaceless CJK query glues its words into ONE
// token ("学生开发包") that appears verbatim in no corpus — the corpora carry the
// parts (学生 in the keys, 学生开发者包 in the zh product name), never the shopper's
// exact compound; (2) a token that hits only the keyword corpus and a token that
// hits only the name could never combine (the old tiers each demanded ALL tokens).
// The scorer below keeps the AND discipline for full hits (a token with NO overlap
// anywhere still kills the match — "Gemini Zzzqqq" stays empty, pinned) and adds
// one narrow partial tier underneath:
//   - a CJK-bearing token of length >= 3 that does not hit whole may still count
//     as a SUB-hit when one of its contiguous 2–3 char parts hits (学生 inside
//     学生开发包). Latin tokens never sub-hit: a misspelt brand is a miss.
//   - a partial match needs an anchor: >= 1 token fully hitting the NAME, or
//     >= 2 tokens fully hitting anywhere, or a lone token with >= 2 distinct
//     sub-parts that are themselves standalone words of the product's key
//     corpus （音乐+会员 inside 音乐会员 — curated category words, not random
//     fragments; a single generic part like 会员 alone never anchors), or a
//     sub-part landing in the name.
//   - EVERY token must at least sub-hit; one fully-dead token returns 0.
// Scores: 3000 all-in-name / 2000 all-in-name+desc / 1000 all-full-anywhere /
// 100+ partial (below every full tier, ordered by name hits). Callers sort desc.
const CJK_CHAR = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
export function shopSubtokens(token) {
  const t = String(token || '');
  if (t.length < 3 || !CJK_CHAR.test(t)) return [];
  const out = new Set();
  for (const n of [2, 3]) {
    for (let i = 0; i + n <= t.length; i++) out.add(t.slice(i, i + n));
  }
  out.delete(t);
  return [...out];
}

export function shopSearchScore(tokens, nameText, descText, corpusText) {
  if (!tokens.length) return 0;
  const nameSq = squashShopText(nameText);
  const descSq = squashShopText(descText);
  const corpusSq = squashShopText(corpusText);
  let allName = true;
  let allNameDesc = true;
  let nameFull = 0;
  let fullHits = 0;
  let subOnly = 0;
  let nameSub = false;
  const keyWordSubs = new Set();
  let corpusWords = null;
  for (const t of tokens) {
    if (nameSq.includes(t)) { nameFull++; fullHits++; continue; }
    allName = false;
    if (descSq.includes(t)) { fullHits++; continue; }
    if (corpusSq.includes(t)) { fullHits++; allNameDesc = false; continue; }
    const subs = shopSubtokens(t);
    const subInName = subs.some((s) => nameSq.includes(s));
    const subHit = subInName || subs.some((s) => descSq.includes(s) || corpusSq.includes(s));
    if (!subHit) return 0; // one fully-dead token kills the match — AND discipline kept
    subOnly++;
    if (subInName) nameSub = true;
    if (subs.length) {
      if (!corpusWords) corpusWords = new Set(foldSearch(corpusText).split(/\s+/).filter(Boolean)); /* loopnight63 */
      for (const s of subs) if (corpusWords.has(s)) keyWordSubs.add(s);
    }
    allNameDesc = false;
  }
  if (!subOnly) {
    if (allName) return 3000;
    if (allNameDesc) return 2000;
    return 1000;
  }
  const anchor = nameFull >= 1 || fullHits >= 2 || (tokens.length === 1 && (nameSub || keyWordSubs.size >= 2));
  if (!anchor) return 0;
  return 100 + nameFull * 20 + fullHits * 5 + (nameSub ? 10 : 0) + keyWordSubs.size * 3;
}

// Browser twin of the logic above, embedded verbatim into the storefront page by shop.js.
// The filler tables are injected from the same constant (zero drift); the selection rule
// and tokenizer are mirrored function-for-function. shop.js also emits BW_SHOP_LANG (the
// page's language) right after this block; bwShopTokens uses it when no lang is passed.
// Plain functions over the pre-lowered data-q corpus each card already carries. The corpus
// joins its fields with ' | ' and the squash below removes only whitespace, so the '|'
// barriers survive and a token can never span two fields — mirroring the server's
// per-field checks (within one field, spanning spaces is intended on both sides).
// Written without template literals / backticks so it can live inside shop.js's page template.
export const SHOP_SEARCH_CLIENT_JS = [
  'var BW_SHOP_FILLERS_BY_LANG = ' + JSON.stringify(SHOP_QUERY_FILLERS_BY_LANG) + ';',
  'function bwShopFold(s) { return String(s || "").toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1-\u05c2\u05c4-\u05c7\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7-\u06e8\u06ea-\u06ed]/g, "").replace(/ß/g, "ss").replace(/æ/g, "ae").replace(/œ/g, "oe").replace(/ø/g, "o").replace(/đ/g, "d").replace(/ł/g, "l").replace(/þ/g, "th").replace(/ı/g, "i").replace(/ŋ/g, "n").replace(/ħ/g, "h").replace(/ŧ/g, "t").replace(/ƒ/g, "f").replace(/ə/g, "e"); }', /* loopnight63: twin of search-fold.js */
  'function bwShopLangKey(lang) {',
  '  if (!lang) return null;',
  '  var l = String(lang).toLowerCase();',
  '  if (BW_SHOP_FILLERS_BY_LANG[l]) return l;',
  '  if (l.indexOf("hant") !== -1 || l.slice(-3) === "-tw" || l.slice(-3) === "_tw") return "tw";',
  '  var base = l.split(/[-_]/)[0];',
  '  return BW_SHOP_FILLERS_BY_LANG[base] ? base : null;',
  '}',
  'function bwShopFillersFor(lang) {',
  '  var key = bwShopLangKey(lang);',
  '  var lists = [];',
  '  if (key) lists = [BW_SHOP_FILLERS_BY_LANG[key], BW_SHOP_FILLERS_BY_LANG.zh, BW_SHOP_FILLERS_BY_LANG.en];',
  '  else { for (var k in BW_SHOP_FILLERS_BY_LANG) lists.push(BW_SHOP_FILLERS_BY_LANG[k]); }',
  '  var seen = {}; var out = [];',
  '  for (var i = 0; i < lists.length; i++) for (var j = 0; j < lists[i].length; j++) {',
  '    var f = bwShopFold(lists[i][j]); if (!seen[f]) { seen[f] = 1; out.push(f); }', /* loopnight63 */
  '  }',
  '  out.sort(function (a, b) { return b.length - a.length; });',
  '  return out;',
  '}',
  'function bwShopTokens(raw, lang) {',
  '  var s = bwShopFold(raw);', /* loopnight63 */
  '  var useLang = lang || (typeof BW_SHOP_LANG !== "undefined" ? BW_SHOP_LANG : null);',
  '  var fillers = bwShopFillersFor(useLang);',
  '  for (var i = 0; i < fillers.length; i++) s = s.split(fillers[i]).join(" ");',
  '  var parts = s.split(/[^\\p{L}\\p{N}\\p{M}]+/u);',
  '  var out = [];',
  '  for (var j = 0; j < parts.length; j++) if (parts[j] && out.indexOf(parts[j]) === -1) out.push(parts[j]);',
  '  return out;',
  '}',
  'function bwShopSubtokens(t) {',
  '  if (!t || t.length < 3 || !/[\\u3400-\\u9fff\\u3040-\\u30ff\\uac00-\\ud7af]/.test(t)) return [];',
  '  var out = [];',
  '  var sizes = [2, 3];',
  '  for (var n = 0; n < sizes.length; n++) for (var i = 0; i + sizes[n] <= t.length; i++) {',
  '    var s = t.slice(i, i + sizes[n]); if (s !== t && out.indexOf(s) === -1) out.push(s);',
  '  }',
  '  return out;',
  '}',
  'function bwShopMatch(rawQ, corpus, lang) {',
  '  var q = bwShopFold(String(rawQ || "").trim());', /* loopnight63 */
  '  if (!q) return true;',
  '  var text = bwShopFold(corpus);', /* loopnight63 */
  '  var tokens = bwShopTokens(q, lang);',
  '  if (!tokens.length) return text.indexOf(q) !== -1;',
  '  var sq = text.replace(/\\s+/g, "");',
  '  var fields = text.split("|");',
  '  var nameSq = fields.slice(0, 4).join(" ").replace(/\\s+/g, "");',
  '  var nameFull = 0; var fullHits = 0; var subOnly = 0; var nameSub = false; var keyWordSubs = {}; var keyWordCount = 0;',
  '  var corpusWords = null;',
  '  for (var i = 0; i < tokens.length; i++) {',
  '    var t = tokens[i];',
  '    if (sq.indexOf(t) !== -1) { fullHits++; if (nameSq.indexOf(t) !== -1) nameFull++; continue; }',
  '    var subs = bwShopSubtokens(t); var subHit = false; var subInName = false;',
  '    for (var j = 0; j < subs.length; j++) {',
  '      if (sq.indexOf(subs[j]) !== -1) subHit = true;',
  '      if (nameSq.indexOf(subs[j]) !== -1) { subHit = true; subInName = true; }',
  '    }',
  '    if (!subHit) return false;',
  '    subOnly++; if (subInName) nameSub = true;',
  '    if (subs.length) {',
  '      if (!corpusWords) { corpusWords = {}; var ws = text.split(/[\\s|]+/); for (var w = 0; w < ws.length; w++) if (ws[w]) corpusWords[ws[w]] = 1; }', /* loopnight63: text already folded */
  '      for (var k = 0; k < subs.length; k++) if (corpusWords[subs[k]] && !keyWordSubs[subs[k]]) { keyWordSubs[subs[k]] = 1; keyWordCount++; }',
  '    }',
  '  }',
  '  if (!subOnly) return true;',
  '  return nameFull >= 1 || fullHits >= 2 || (tokens.length === 1 && (nameSub || keyWordCount >= 2));',
  '}',
].join('\n');
