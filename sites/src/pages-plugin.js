// plugin.botswork.me — the plugin market + web components surface (plugin
// market batch 1, design: plugin-market-design-2026-11-21.md).
//
// Two faces on one subdomain:
//  - /market (+ /market/:id, /api/plugins): the public catalogue. Only
//    review_status='published' rows show, latest version per plugin id.
//    Detail pages carry the permission declaration section (network /
//    secrets / tools in plain words) — the third of the three listing gates.
//  - /c/<token>: the approval-card web component. First-party server-rendered,
//    zero scripts, strict enforcing CSP on top of the site-wide report-only
//    policy. The token is a bearer view credential; deciding additionally
//    needs the per-decision confirm value rendered into the page, and the
//    link row (component_links) is consumed before the decision is relayed
//    to the gateway, whose resume chain stays the verdict's only source of
//    truth.
import { createHash, randomUUID } from 'node:crypto';
import { page, esc, ASSET_V } from './chrome.js';
import { bwUtcText } from './bw-time.js'; /* loopnight88 */
import { pick, langDir, htmlLang } from './i18n.js';
import { verifyComponentToken, verifyComponentConfirm, componentConfirmValue, componentLinkUrl, signComponentToken, COMPONENT_KIND_PLUGIN_BUY, COMPONENT_KIND_PLUGIN_MARKET } from './component-links.js';
import { gatewayCall } from './tg-gateway.js';
import { OFFICIAL_BY_SLUG, OFFICIAL_BY_ID } from './official-plugins.js';
import { createOfficialA } from './plugin-official-a.js';
import { createOfficialB } from './plugin-official-b.js';
import { ssrfFetch, assertPublicHttpUrl, resolvePublicAddresses, pinnedFetch, readResponseText } from './plugin-ssrf.js';
import { screenBundle } from './plugin-screen.js';
import { triggerAiReview } from './plugin-ai-review.js';
import { signBundleToken, verifyBundleToken } from './plugin-bundle-links.js';
import { createPluginOrder, getSubOrder, claimSubOrderTx, cancelSubOrder, expireStaleSubOrder, activeEntitlement, entitlementByKey, attachNowPaymentsInvoice } from './sub-orders.js';
import { nowPaymentsEnabled, createNowPaymentsInvoice, nowPaymentsInvoiceUrl } from './nowpayments.js';
import {
  signPluginEntitlement, fwHostedCall, fwLocalPluginList, listUserBots, userOwnsBot,
  ledgerRow, ledgerForUser, ledgerForPlugin, ledgerPut, ledgerDelete,
  createInstallGrant, dropInstallGrant, consumeInstallGrant, endpointEntitlementVerdict,
} from './plugin-hosted.js';
import { siteSubject, resolveSubject } from './billing.js';
import { audit } from './db.js';
import { cmpSemver, parseSemverParts } from './semver.js';
import { capMap } from './client-ip.js';
import { cleanDisplayName, stripBidiControls, truncateChars } from './name-clean.js'; /* loopnight29 */

// Display-side mirror of the framework's PLUGIN_HOST_VERSION (the hard gate
// lives in the framework's install pipeline; this only drives the grey-out
// presentation, design section 2.3c).
export const PLUGIN_HOST_VERSION = '1.0.0';

// Minimal display-side range check for the framework's range grammar
// (space-separated comparators >=, <=, >, <, =, bare exact). Display only.
export function hostRangeSatisfied(range, version = PLUGIN_HOST_VERSION) {
  const v = parseSemverParts(version);
  if (!v) return false;
  const text = String(range || '').trim();
  if (!text) return false;
  for (const part of text.split(/\s+/)) {
    const m = /^(>=|<=|>|<|=)?(\d+)\.(\d+)\.(\d+)$/.exec(part);
    if (!m) return false;
    const t = [Number(m[2]), Number(m[3]), Number(m[4])];
    let c = 0;
    for (let i = 0; i < 3; i++) { if (v[i] !== t[i]) { c = v[i] - t[i]; break; } }
    const op = m[1] || '=';
    if (op === '>=' && c < 0) return false;
    if (op === '<=' && c > 0) return false;
    if (op === '>' && c <= 0) return false;
    if (op === '<' && c >= 0) return false;
    if (op === '=' && c !== 0) return false;
  }
  return true;
}

export function publishedPlugins(db) {
  const rows = db.prepare(`SELECT * FROM market_plugins WHERE review_status='published'`).all();
  const byId = new Map();
  for (const row of rows) {
    const cur = byId.get(row.id);
    if (!cur || cmpSemver(row.version, cur.version) > 0) byId.set(row.id, row);
  }
  /* loopnight29: a legacy row with a NULL name crashed every catalog
     surface at the sort; the catalog itself is bounded. */
  return [...byId.values()].sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'en', { numeric: true }) /* loopnight58 */).slice(0, 500);
}
export function publishedPlugin(db, id) {
  return publishedPlugins(db).find((r) => r.id === id) || null;
}

function jsonField(text, fallback) {
  try { const v = JSON.parse(text || ''); return v ?? fallback; } catch { return fallback; }
}

// ---------- Localized plugin copy: ONE fallback chain (i18n batch) ----------
//
// Every human-facing plugin string on every surface (market list/detail,
// /api/plugins, the /use trial page, the 'pb' buy component, the 'ap'
// approval card when it carries plugin context) resolves through this
// chain and no other:
//   localized field at the current language
//   -> the same field at en
//   -> a human-readable fallback.
// A field may be a plain string (the historical shape, read as en) or a
// dictionary { en, zh, ... }. A TOOL's last-resort fallback is its own
// description text — the snake_case machine name (tool.name) is an ID
// for forms and dispatch and is NEVER rendered as a title. A PARAMETER's
// last resort is its dictionary title below, else a humanized form of
// the property name (underscores to spaces, first letter uppercased).
export function localizedText(value, lang) {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    if (typeof value[lang] === 'string' && value[lang]) return value[lang];
    if (typeof value.en === 'string' && value.en) return value.en;
    // Dual-review round (2026-11-22): the dictionary tail no longer
    // falls back to an arbitrary language's first value — an
    // untranslated field resolves to '' here and the CALLER falls back
    // to its own source-string field (manifest name, row column, …),
    // never to a random other language's copy.
  }
  return '';
}

// The manifest a row's display copy comes from: for official rows the
// in-code registry (by id) is authoritative — the DB row only carries
// the en source strings; third-party rows fall back to their stored
// manifest_json, then to the row's own name/description columns.
function manifestOfRow(r) {
  if (!r) return null;
  const entry = OFFICIAL_BY_ID.get(r.id);
  if (entry) return entry.manifest;
  return jsonField(r.manifest_json, null);
}

export function pluginDisplayName(r, lang) {
  const m = manifestOfRow(r);
  /* loopnight29: publisher-controlled names ride every surface
     (market, cards, facts pinned into runs) — bidi/newline hygiene at
     the one chain exit. */
  return cleanDisplayName(localizedText(m?.nameI18n, lang) || localizedText(m?.name, lang) || localizedText(r?.name, lang) || '', 120);
}

export function pluginDisplayDesc(r, lang) {
  const m = manifestOfRow(r);
  return stripBidiControls(localizedText(m?.descriptionI18n, lang) || localizedText(m?.description, lang) || localizedText(r?.description, lang) || '', 1000);
}

export function toolDisplayDesc(tool, lang) {
  return localizedText(tool?.descriptionI18n, lang) || localizedText(tool?.description, lang) || '';
}

export function toolDisplayTitle(tool, lang) {
  return localizedText(tool?.title, lang) || toolDisplayDesc(tool, lang);
}

// A machine identifier (snake_case / lowercase underscore id) is a
// dispatch key, never a display title. When a tool reference cannot be
// resolved to a human title, surfaces show the dictionary's generic
// human label (use.toolGeneric) instead of the raw id — and never an
// empty title.
export const MACHINE_ID_RE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;
export function isMachineId(s) {
  return typeof s === 'string' && MACHINE_ID_RE.test(s);
}
export function toolTitleOrGeneric(tool, lang, t) {
  return toolDisplayTitle(tool, lang) || (t && t.use && t.use.toolGeneric) || 'Plugin tool';
}

/* i18n50c: generic parameter names in all 15 languages (was en/zh only). */
const PARAM_TITLES = {
  text: { en: 'Text', zh: '文本', tw: '文本', ja: 'テキスト', ko: '텍스트', es: 'Texto', fr: 'Texte', de: 'Text', ru: 'Текст', pt: 'Texto', it: 'Testo', ar: 'النص', hi: 'टेक्स्ट', id: 'Teks', vi: 'Văn bản' },
  mode: { en: 'Mode', zh: '模式', tw: '模式', ja: 'モード', ko: '모드', es: 'Modo', fr: 'Mode', de: 'Modus', ru: 'Режим', pt: 'Modo', it: 'Modalità', ar: 'الوضع', hi: 'मोड', id: 'Mode', vi: 'Chế độ' },
  codec: { en: 'Codec', zh: '编码方式', tw: '編碼方式', ja: 'コーデック', ko: '코덱', es: 'Códec', fr: 'Codec', de: 'Codec', ru: 'Кодек', pt: 'Codec', it: 'Codec', ar: 'الترميز', hi: 'कोडेक', id: 'Codec', vi: 'Bộ mã hóa' },
  algorithm: { en: 'Algorithm', zh: '算法', tw: '算法', ja: 'アルゴリズム', ko: '알고리즘', es: 'Algoritmo', fr: 'Algorithme', de: 'Algorithmus', ru: 'Алгоритм', pt: 'Algoritmo', it: 'Algoritmo', ar: 'الخوارزمية', hi: 'एल्गोरिदम', id: 'Algoritma', vi: 'Thuật toán' },
  count: { en: 'Count', zh: '数量', tw: '數量', ja: '個数', ko: '개수', es: 'Cantidad', fr: 'Nombre', de: 'Anzahl', ru: 'Количество', pt: 'Quantidade', it: 'Conteggio', ar: 'العدد', hi: 'गिनती', id: 'Jumlah', vi: 'Số lượng' },
  value: { en: 'Value', zh: '值', tw: '值', ja: '値', ko: '값', es: 'Valor', fr: 'Valeur', de: 'Wert', ru: 'Значение', pt: 'Valor', it: 'Valore', ar: 'القيمة', hi: 'मान', id: 'Nilai', vi: 'Giá trị' },
  from: { en: 'From', zh: '从', tw: '從', ja: 'から', ko: '부터', es: 'Desde', fr: 'De', de: 'Von', ru: 'От', pt: 'De', it: 'Da', ar: 'من', hi: 'से', id: 'Dari', vi: 'Từ' },
  to: { en: 'To', zh: '到', tw: '到', ja: 'へ', ko: '까지', es: 'Hasta', fr: 'Vers', de: 'Zu', ru: 'До', pt: 'Para', it: 'A', ar: 'إلى', hi: 'तक', id: 'Ke', vi: 'Đến' },
  url: { en: 'URL', zh: '网址', tw: '網址', ja: 'URL', ko: 'URL', es: 'URL', fr: 'URL', de: 'URL', ru: 'URL', pt: 'URL', it: 'URL', ar: 'URL', hi: 'URL', id: 'URL', vi: 'URL' },
  code: { en: 'Code', zh: '码', tw: '碼', ja: 'コード', ko: '코드', es: 'Código', fr: 'Code', de: 'Code', ru: 'Код', pt: 'Código', it: 'Codice', ar: 'الرمز', hi: 'कोड', id: 'Kode', vi: 'Mã' },
  content: { en: 'Content', zh: '内容', tw: '內容', ja: '内容', ko: '내용', es: 'Contenido', fr: 'Contenu', de: 'Inhalt', ru: 'Содержимое', pt: 'Conteúdo', it: 'Contenuto', ar: 'المحتوى', hi: 'सामग्री', id: 'Konten', vi: 'Nội dung' },
  pair: { en: 'Pair', zh: '交易对', tw: '交易對', ja: 'ペア', ko: '쌍', es: 'Par', fr: 'Paire', de: 'Paar', ru: 'Пара', pt: 'Par', it: 'Coppia', ar: 'الزوج', hi: 'जोड़ी', id: 'Pasangan', vi: 'Cặp' },
  amount: { en: 'Amount', zh: '金额', tw: '金額', ja: '金額', ko: '금액', es: 'Cantidad', fr: 'Montant', de: 'Betrag', ru: 'Сумма', pt: 'Valor', it: 'Importo', ar: 'المبلغ', hi: 'राशि', id: 'Jumlah', vi: 'Số tiền' },
  target: { en: 'Target', zh: '目标', tw: '目標', ja: '対象', ko: '대상', es: 'Destino', fr: 'Cible', de: 'Ziel', ru: 'Цель', pt: 'Destino', it: 'Destinazione', ar: 'الهدف', hi: 'लक्ष्य', id: 'Target', vi: 'Đích' },
  source: { en: 'Source', zh: '来源', tw: '來源', ja: 'ソース', ko: '출처', es: 'Origen', fr: 'Source', de: 'Quelle', ru: 'Источник', pt: 'Origem', it: 'Origine', ar: 'المصدر', hi: 'स्रोत', id: 'Sumber', vi: 'Nguồn' },
};

export function humanParamName(prop, lang) {
  const known = PARAM_TITLES[prop];
  if (known) return localizedText(known, lang) || known.en;
  const words = String(prop || '').replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

export function paramDisplayTitle(prop, spec, lang) {
  return localizedText(spec?.title, lang) || humanParamName(prop, lang);
}

export function paramDisplayHelp(spec, lang) {
  return localizedText(spec?.help, lang);
}

export function enumDisplayLabel(spec, value, lang) {
  const labels = spec?.enumLabels;
  if (labels && typeof labels === 'object') {
    if (typeof labels[lang]?.[value] === 'string' && labels[lang][value]) return labels[lang][value];
    if (typeof labels.en?.[value] === 'string' && labels.en[value]) return labels.en[value];
  }
  return String(value);
}

// Handler error display (fix item 5): the official handlers in
// plugin-official-a/b.js keep returning English (that is the framework
// API surface); the two web surfaces that SHOW a handler error map the
// known static strings through t.use.errs. Anything unmapped — a
// dynamic sentence with user data in it, an upstream message — is a
// human-readable sentence already and is shown as-is.
const HANDLER_ERROR_EXACT = new Map([
  ['text must be a string', 'textString'],
  ['mode must be one of: upper lower title camel snake kebab', 'modeCase'],
  ['codec must be one of: base64-encode base64-decode url-encode url-decode', 'codec'],
  ['invalid base64 input', 'invalidBase64'],
  ['algorithm must be sha256, sha1, or md5', 'algorithm'],
  ['mode must be format, minify, or validate', 'modeJson'],
  ['count must be an integer 1..20', 'countRange'],
  ['value must be a non-empty string', 'valueEmpty'],
  ['value out of range for timestamp', 'valueRange'],
  ['value is not a parseable timestamp or date', 'valueParse'],
  ['value must be a number', 'valueNumber'],
  ['from and to must be known units', 'unitsKnown'],
  ['url must be a non-empty string', 'urlEmpty'],
  ['no preview metadata found', 'noPreview'],
  ['invalid pair — expected e.g. BTC/USD', 'pairInvalid'],
  ['market data source unavailable, please try again later', 'marketDown'],
  ['no price available for that pair on Kraken', 'noPrice'],
  ['invalid currency code', 'currencyCode'],
  ['rate not available for those currencies', 'rateMissing'],
  ['invalid amount', 'amountInvalid'],
  ['text is required', 'textRequired'],
  ['text too long (max 5000 characters)', 'textTooLong'],
  ['invalid target language code', 'targetLang'],
  ['invalid source language code', 'sourceLang'],
  ['translation services are unavailable right now, please try again later', 'translateDown'],
  ['unable to list languages', 'langList'],
  ['url is required', 'urlRequired'],
  ['invalid URL', 'urlInvalid'],
  ['only http(s) URLs are allowed', 'urlScheme'],
  ['could not create short link', 'shortCreate'],
  ['could not allocate a short code, try again', 'shortAlloc'],
  ['short link not found', 'shortMissing'],
  ['content must be 1..1000 characters', 'contentRange'],
  ['QR service unavailable, please try again later', 'qrDown'],
  ['could not store QR code', 'qrStore'],
  ['internal error', 'internal'],
  ['unavailable', 'unavailable'],
]);
const HANDLER_ERROR_PREFIX = [
  ['unknown tool: ', 'unknownToolP'],
  ['unknown unit: ', 'unknownUnitP'],
  ['cannot convert between ', 'cannotConvertP'],
];

export function localizeHandlerError(t, text) {
  const s = String(text ?? '');
  const errs = t?.use?.errs || {};
  const exact = HANDLER_ERROR_EXACT.get(s);
  if (exact && errs[exact]) return errs[exact];
  for (const [prefix, key] of HANDLER_ERROR_PREFIX) {
    if (s.startsWith(prefix) && errs[key]) return errs[key] + s.slice(prefix.length);
  }
  return s;
}

// The chat-first deep link (fix item 3): the website conversation page
// (ctx.links.chat is the path-style chat segment root; /agent is its
// conversation inner path) with a ?prefill= carrying a human intent
// sentence in the page's language.
export function chatUseHref(ctx, displayName, lang = ctx.lang) {
  const t = pick('plugin', lang);
  const intent = t.use.chatPrefill.replace('{name}', () => displayName);
  const base = ctx.links && ctx.links.chat ? `${ctx.links.chat}/agent` : '/agent';
  return `${base}?prefill=${encodeURIComponent(intent)}`;
}

// The primary block of the /use page and the owned state of the 'pb'
// component: use the plugin in the chat, with the honest handover note
// (the hosted chat's one-click install is not open yet).
function chatCtaSection(ctx, r) {
  const t = pick('plugin', ctx.lang);
  const name = pluginDisplayName(r, ctx.lang);
  return `<section class="mk-perm rv" style="--rv-i:1"><h3>${esc(t.use.chatCtaTitle)}</h3>
    <p class="mut">${esc(t.use.chatCtaNote)}</p>
    <p style="margin:12px 0 0"><a class="btn primary mk-cta" href="${esc(chatUseHref(ctx, name))}">${esc(t.use.chatCtaBtn.replace('{name}', () => name))}</a></p></section>`;
}

function screenKeyLabel(t, key) {
  const mapped = t.submit.screenKeys?.[key];
  if (mapped) return mapped;
  const words = String(key || '').replace(/_/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

function categoryLabel(t, cat) {
  return t.market.categories[cat] || pick('plugin', 'en').market.categories[cat] || '';
}

const MARKET_CSS = `
<style>
.mk-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(min(300px,100%),1fr)); gap:16px; margin-top:22px; }
.mk-grid>.rv{ display:flex; min-width:0; }
.mk-grid>.rv>.mk-card{ flex:1; }
.mk-card{ background:var(--card); border:1px solid var(--line); border-radius:var(--radius); padding:18px; display:flex; flex-direction:column; gap:8px; transition:transform var(--dur-2) var(--spring),border-color var(--dur-2) var(--ease-effect),box-shadow var(--dur-2) var(--ease-effect); }
.mk-card h2{ margin:0; font-size:17px; }
.mk-card .mut{ margin:0; }
.mk-card a{ color:inherit; text-decoration:none; }
.mk-card:hover{ box-shadow:var(--shadow); transform:translateY(-2px); }
.mk-card:active{ transform:translateY(1px); box-shadow:var(--sh-press); }
.mk-meta{ display:flex; flex-wrap:wrap; gap:6px; margin-top:2px; }
.mk-tag{ display:inline-flex; align-items:center; border:1px solid var(--line2); border-radius:999px; padding:3px 10px; font-size:12px; font-weight:600; color:var(--mut); background:var(--field); }
.mk-tag.ok{ background:var(--accent-soft); color:var(--accent-d); border-color:transparent; }
.mk-off{ opacity:.55; }
.mk-perm{ border:1px solid var(--line); border-radius:14px; padding:14px 16px; margin-top:12px; background:var(--bg-soft); }
.mk-perm h3{ margin:0 0 6px; font-size:15px; }
.mk-perm ul{ margin:6px 0; padding-left:20px; }
.mk-perm li{ overflow-wrap:anywhere; }
.mk-cats{ position:sticky; top:76px; z-index:40; margin:16px -2px 0; isolation:isolate; }
.mk-cats-in{ display:flex; gap:8px; overflow-x:auto; padding:10px 2px; scrollbar-width:none; -webkit-mask-image:linear-gradient(90deg,#000 92%,transparent); mask-image:linear-gradient(90deg,#000 92%,transparent); }
.mk-cats-in::-webkit-scrollbar{ display:none; }
.mk-cats::before{ content:""; position:absolute; top:-14px; left:0; right:0; bottom:0; z-index:-1; background:var(--bg); opacity:1; border-bottom:1px solid var(--line-2); }
/* UX fix (2026-11-21, real-device report): the stuck backing is FULLY
   opaque. At .94 the list scrolling underneath stayed faintly visible
   through the bar (and showed through the collapse gaps entirely),
   which read as list and bar text printed on top of each other; the
   translucent layer also forced the strip to repaint every scroll
   frame. Opaque, the bar is a cacheable layer and nothing shows
   through. The count-collapse animation above is untouched.
   T-145 (2026-11-25): the backing is now opaque from the start,
   not only once stuck — the pre-stick transparent window let card
   text ghost through the bar while the sticky sentinel had not
   fired yet (same recording). The is-stuck rule below is kept as
   the (now redundant) explicit state. */
.mk-cats.is-stuck::before{ opacity:1; }
.mk-cat{ display:inline-flex; align-items:center; gap:7px; padding:8px 14px; border:1px solid var(--line); border-radius:999px; background:var(--card); color:var(--ink); text-decoration:none; font-size:14px; font-weight:600; white-space:nowrap; flex:none; transition:transform var(--dur-press) var(--ease-spatial), box-shadow var(--dur-press) var(--ease-effect); }
.mk-cat:hover{ transform:translateY(-1px); }
.mk-cat:active{ transform:translateY(1px); box-shadow:var(--sh-press); }
.mk-cat-n{ font-size:12px; font-weight:700; color:var(--accent-d); background:var(--accent-soft); border-radius:999px; padding:1px 7px; transition:opacity var(--dur-2) var(--ease-effect), transform var(--dur-2) var(--ease-slide); }
.mk-cats.is-stuck .mk-cat-n{ opacity:0; transform:scale(.5); }
/* scroll-margin 136 = 76 header + ~50 tab bar (10+10 padding + ~30 chip) + 10 slack */
.mk-cat-h{ scroll-margin-top:136px; }
/* UX fix (2026-11-21): detail-page main action + web trial page.
   .mk-cta is the one state-aware primary action of the detail page
   (log in / use now / buy $X); the trial page renders manifest tool
   schemas with a self-built dropdown (.mk-dd — the native select
   element is banned site-wide) and switch (.mk-sw). All motion here
   is transform/opacity only. */
.mk-cta{ display:inline-flex; align-items:center; justify-content:center; min-height:48px; padding:12px 26px; font-size:16px; font-weight:700; border-radius:14px; text-decoration:none; transition:transform var(--dur-press) var(--ease-spatial), box-shadow var(--dur-press) var(--ease-effect), opacity var(--dur-1) var(--ease-effect); }
.mk-cta:hover{ transform:translateY(-1px); box-shadow:var(--sh-press); }
.mk-cta:active{ transform:translateY(1px); box-shadow:var(--sh-press); }
.mk-cta:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; }
.mk-cta:disabled{ opacity:.55; box-shadow:none; transform:none; }
.mk-useform{ display:grid; gap:12px; }
.mk-useform textarea{ width:100%; font:inherit; color:var(--ink); background:var(--card); border:1px solid var(--line); border-radius:12px; padding:10px 12px; }
.mk-result pre{ white-space:pre-wrap; word-break:break-word; background:var(--bg-soft); border:1px solid var(--line-2); border-radius:12px; padding:12px 14px; margin:8px 0 0; font-size:13.5px; max-height:420px; overflow:auto; }
.mk-dd{ position:relative; }
.mk-dd-btn{ display:flex; align-items:center; justify-content:space-between; gap:10px; width:100%; font:inherit; color:var(--ink); background:var(--card); border:1px solid var(--line); border-radius:12px; padding:10px 12px; cursor:pointer; text-align:left; transition:transform var(--dur-press) var(--ease-spatial), border-color var(--dur-1) var(--ease-effect); }
.mk-dd-btn:active{ transform:scale(.99); }
.mk-dd-btn:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; }
.mk-dd-btn .mk-dd-car{ flex:none; opacity:.6; transition:transform var(--dur-2) var(--ease-effect); }
.mk-dd.open .mk-dd-btn .mk-dd-car{ transform:rotate(180deg); }
.mk-dd-list{ position:absolute; left:0; right:0; top:calc(100% + 6px); z-index:60; background:var(--card); border:1px solid var(--line); border-radius:12px; box-shadow:var(--shadow); padding:6px; max-height:240px; overflow:auto; }
.mk-dd-list[hidden]{ display:none; }
.mk-dd-it{ display:block; width:100%; font:inherit; color:var(--ink); background:transparent; border:0; border-radius:8px; padding:9px 10px; cursor:pointer; text-align:left; transition:background var(--dur-1) var(--ease-effect), transform var(--dur-press) var(--ease-spatial); }
.mk-dd-it:hover{ background:var(--bg-soft); }
.mk-dd-it:active{ transform:scale(.99); background:var(--bg-soft); }
.mk-dd-it:focus-visible{ outline:2px solid var(--accent); outline-offset:-2px; }
.mk-dd-it[aria-selected="true"]{ font-weight:700; }
/* Narrow screens: the same .mk-dd opens as a bottom sheet (2026-12-13,
   no system dropdowns anywhere) — frosted, rounded top, grab handle,
   52px rows, checkmark on the selected row, scrim via shadow spread.
   Markup, hidden-input value and app.js wiring are unchanged; the
   outside-tap / Esc close in initMkControls already covers the scrim. */
@media (max-width:719px){
  .mk-dd-btn{ min-height:48px; border-radius:14px; }
  .mk-dd-list{ position:fixed; left:0; right:0; top:auto; bottom:0; z-index:120; max-height:82vh; max-height:82dvh; border-radius:26px 26px 0 0; border-bottom:0; padding:26px 14px calc(14px + env(safe-area-inset-bottom)); background:var(--card); background:var(--glass-bg); backdrop-filter:blur(24px) saturate(1.4); -webkit-backdrop-filter:blur(24px) saturate(1.4); box-shadow:0 0 0 100vmax rgba(20,16,12,.45); animation:mk-dd-up .3s cubic-bezier(.32,.72,.24,1); }
  .mk-dd-list::before{ content:""; position:absolute; top:10px; left:50%; transform:translateX(-50%); width:42px; height:5px; border-radius:99px; background:var(--ink-3); opacity:.55; }
  .mk-dd-it{ display:flex; align-items:center; gap:10px; min-height:52px; border-radius:14px; padding:10px 12px; font-size:15.5px; text-align:start; }
  .mk-dd-it[aria-selected="true"]::after{ content:""; flex:none; margin-inline-start:auto; width:20px; height:20px; background:currentColor; -webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.5 12.5 9.5 17.5 19.5 6.5'/%3E%3C/svg%3E") center/contain no-repeat; mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.4' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M4.5 12.5 9.5 17.5 19.5 6.5'/%3E%3C/svg%3E") center/contain no-repeat; }
  @keyframes mk-dd-up{ from{ transform:translateY(48px); opacity:.4; } to{ transform:none; opacity:1; } }
}
@media (prefers-reduced-motion: reduce){ .mk-dd-list{ animation:none; } }
.mk-sw{ position:relative; flex:none; width:48px; height:28px; border-radius:999px; border:1px solid var(--line); background:var(--bg-soft); cursor:pointer; padding:0; transition:background var(--dur-2) var(--ease-effect), transform var(--dur-press) var(--ease-spatial); }
.mk-sw::after{ content:""; position:absolute; top:2px; left:2px; width:22px; height:22px; border-radius:50%; background:var(--card); box-shadow:var(--sh-press); transition:transform var(--dur-2) var(--ease-spatial); }
.mk-sw[aria-checked="true"]{ background:var(--accent); }
.mk-sw[aria-checked="true"]::after{ transform:translateX(20px); }
.mk-sw:active{ transform:scale(.96); }
.mk-sw:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; }
.mk-swrow{ display:flex; align-items:center; justify-content:space-between; gap:12px; }
@media (pointer:coarse){ .mk-cats-in{ -webkit-mask-image:none; mask-image:none; } }
/* B3 market upgrade (2026-12-09): search box, compact rows, hot/new
   sections, inline install. Rows replace the card grid on the market
   list (the card stays on /market/mine); every interactive piece
   carries hover/active/focus states (ui-states registry). */
.mk-psearch{ margin-top:18px; }
.mk-psearch input{ width:100%; font:inherit; font-size:16px; color:var(--ink); background:var(--field); border:1px solid var(--line); border-radius:12px; padding:12px 14px; outline:none; transition:border-color var(--dur-1) var(--ease-effect), box-shadow var(--dur-1) var(--ease-effect); }
.mk-psearch input:focus{ border-color:var(--accent); box-shadow:0 0 0 3px var(--accent-soft); }
.mk-noresult{ margin-top:22px; }
.mk-sec-h{ font-size:20px; margin:30px 0 0; }
.mk-prows{ margin-top:14px; border:1px solid var(--line); border-radius:var(--radius); background:var(--card); overflow:hidden; }
.mk-prow{ position:relative; display:flex; gap:14px; align-items:center; padding:14px 16px; transition:background var(--dur-1) var(--ease-effect); }
.mk-prow + .mk-prow{ border-top:1px solid var(--line); }
.mk-prow:hover{ background:var(--bg-soft); }
.mk-prow[hidden]{ display:none; }
.mk-ic{ flex:none; width:44px; height:44px; border-radius:12px; border:1px solid var(--line); background:var(--field); color:var(--ink); display:flex; align-items:center; justify-content:center; font-size:18px; font-weight:700; }
.mk-prow-main{ flex:1; min-width:0; }
.mk-prow-main h3{ margin:0; font-size:16px; display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.mk-prow-main h3 a{ color:inherit; text-decoration:none; }
.mk-prow-main h3 a:hover{ text-decoration:underline; }
.mk-prow-desc{ margin:3px 0 0; color:var(--mut); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.mk-prow-meta{ margin:4px 0 0; color:var(--mut); font-size:13px; }
.mk-prow-act{ flex:none; display:flex; align-items:center; gap:12px; }
.mk-price{ font-weight:700; white-space:nowrap; }
.mk-receipt{ margin:6px 0 0; font-size:13.5px; font-weight:600; }
.mk-receipt.ok{ color:var(--accent-d); }
.mk-receipt.bad{ color:var(--bad); }
.mk-pick{ position:relative; }
.mk-pick summary{ list-style:none; cursor:pointer; }
.mk-pick summary::-webkit-details-marker{ display:none; }
.mk-pick summary:hover{ transform:translateY(-1px); }
.mk-pick summary:active{ transform:translateY(1px); box-shadow:var(--sh-press); }
.mk-pick summary:focus-visible{ outline:2px solid var(--accent); outline-offset:2px; }
.mk-pick-menu{ position:absolute; right:0; top:calc(100% + 6px); z-index:60; min-width:220px; background:var(--card); border:1px solid var(--line); border-radius:12px; box-shadow:var(--shadow); padding:6px; }
.mk-pick-it{ display:block; width:100%; font:inherit; font-size:14.5px; color:var(--ink); background:transparent; border:0; border-radius:8px; padding:9px 10px; cursor:pointer; text-align:left; transition:background var(--dur-1) var(--ease-effect), transform var(--dur-press) var(--ease-spatial); }
.mk-pick-it:hover{ background:var(--bg-soft); }
.mk-pick-it:active{ transform:scale(.99); background:var(--bg-soft); }
.mk-pick-it:focus-visible{ outline:2px solid var(--accent); outline-offset:-2px; }
@media (max-width:560px){ .mk-prow{ flex-wrap:wrap; } .mk-prow-main{ flex:1 1 calc(100% - 58px); } .mk-prow-act{ margin-left:58px; } }
@media (prefers-reduced-motion: reduce){ .mk-prow,.mk-psearch input,.mk-pick-it{ transition:none; } }
@media (prefers-reduced-motion: reduce){ .mk-cat,.mk-cat-n,.mk-cats::before{ transition:none; } .mk-cta,.mk-dd-btn,.mk-dd-it,.mk-sw,.mk-sw::after,.mk-dd-btn .mk-dd-car{ transition:none; } }
</style>`;

const MARKET_CATEGORY_ORDER = ['tools', 'data', 'content'];

// ---------- B3 market upgrade (2026-12-09): search, compact rows,
// hot/new sections, inline install ----------
//
// The list face borrows the ChatGPT/Claude market shape (T-231 B3):
// a search box filtering rows in the DOM, "Popular" and "Newly
// listed" sections above the category chips, and compact rows whose
// install button drives the SAME bot-action chain as the detail page
// (runMarketBotAction — compat gate, entitlement gate and ledger all
// shared; nothing here widens a gate). Popularity is a real aggregate
// (distinct people with a hosted install or an active licence —
// hosted_plugin_installs ∪ plugin_entitlements); with no installs at
// all the section simply does not render, never a fabricated ranking.
// Newly listed orders by each plugin's first published row. Rows for
// plugins that cannot point-install (third-party / L1 / incompatible)
// carry the honest next step instead of a dead install button.

export function marketInstallCounts(db) {
  const counts = new Map();
  const rows = db.prepare(`SELECT plugin_id, COUNT(DISTINCT who) AS n FROM (
      SELECT plugin_id, 'u:' || user_id AS who FROM hosted_plugin_installs
      UNION
      SELECT plugin_id, subject AS who FROM plugin_entitlements WHERE status = 'active'
    ) GROUP BY plugin_id`).all();
  for (const row of rows) counts.set(row.plugin_id, Number(row.n) || 0);
  return counts;
}

function marketFirstListed(db) {
  const first = new Map();
  const rows = db.prepare(`SELECT id, MIN(created_at) AS at FROM market_plugins WHERE review_status = 'published' GROUP BY id`).all();
  for (const row of rows) first.set(row.id, Number(row.at) || 0);
  return first;
}

// The viewer's row-action state, read once per market render: their
// bots (names from the framework, presentation only), the install
// ledger folded per plugin, and their active entitlements. Signed
// out (or ticket key unconfigured) the hosted-install states simply
// do not exist and rows fall back to login/buy/view actions.
async function marketViewer(ctx) {
  const view = { bots: [], ledger: new Map(), entitled: new Set(), canHosted: false };
  if (!ctx.user) return view;
  const subject = siteSubject(ctx.user.id);
  for (const row of ctx.db.prepare(`SELECT plugin_id FROM plugin_entitlements WHERE subject = ? AND status = 'active'`).all(subject)) {
    view.entitled.add(row.plugin_id);
  }
  if (!ctx.cfg.hostedTicketKey) return view;
  view.canHosted = true;
  view.bots = await listUserBots(ctx.db, ctx.cfg, ctx.user.id);
  for (const row of ledgerForUser(ctx.db, ctx.user.id)) {
    if (!view.ledger.has(row.plugin_id)) view.ledger.set(row.plugin_id, new Map());
    view.ledger.get(row.plugin_id).set(row.fw_bot_id, row.state);
  }
  return view;
}

function rowInstallForm(r, fwBotId, action, label, cls = 'btn primary sm') {
  return `<form method="post" action="/market/${encodeURIComponent(r.id)}/bot-action" style="display:inline-block;margin:0">
    <input type="hidden" name="bot" value="${esc(fwBotId)}">
    <input type="hidden" name="action" value="${esc(action)}">
    <input type="hidden" name="back" value="market">
    <button class="${cls}" type="submit">${esc(label)}</button></form>`;
}

// One row's action cell. Every state is a real next step on an
// existing chain: install/enable forms post to bot-action, buy goes
// to the existing payment layer, login returns to the market, and
// anything that cannot point-install gets a plain View link.
function marketRowAction(ctx, t, r, view) {
  const cents = Number(r.price_cents) || 0;
  const idEnc = encodeURIComponent(r.id);
  const viewBtn = `<a class="btn sm" href="/market/${idEnc}">${esc(t.market.viewDetails)}</a>`;
  if (!hostRangeSatisfied(r.host_range)) return viewBtn; // reason line renders in the row; detail stays one tap away
  const hostedInstallable = isOfficialRow(ctx.cfg, r) && r.runtime_tier === 'L0';
  if (!hostedInstallable) {
    const cta = pluginCta(ctx, r);
    return cta ? `<a class="btn sm" href="${esc(cta.href)}">${esc(cta.label)}</a>` : viewBtn;
  }
  if (!ctx.user) {
    const root = String(ctx.cfg?.rootDomain || 'botswork.me').toLowerCase();
    const next = `${publicBase(ctx.cfg)}/market`;
    return `<a class="btn primary sm" href="https://auth.${root}/?next=${encodeURIComponent(next)}">${esc(t.market.loginToInstall)}</a>`;
  }
  if (cents > 0 && !view.entitled.has(r.id)) {
    const open = openPluginOrder(ctx.db, siteSubject(ctx.user.id), r.id);
    return open
      ? `<a class="btn primary sm" href="/market/${idEnc}/pay?no=${encodeURIComponent(open.order_no)}">${esc(t.buy.continuePay)}</a>`
      : `<a class="btn primary sm" href="/market/${idEnc}/buy">${esc(t.use.buyNow.replace('{price}', priceText(t, cents)))}</a>`;
  }
  if (!view.canHosted) return viewBtn;
  if (!view.bots.length) {
    const chatHref = ctx.links && ctx.links.chat ? ctx.links.chat : '/';
    return `<a class="btn primary sm" href="${esc(chatHref)}">${esc(t.market.createBotFirst)}</a>`;
  }
  const states = view.ledger.get(r.id) || new Map();
  const targets = view.bots.filter((b) => states.get(b.fwBotId) !== 'installed');
  if (!targets.length) return `<span class="mk-tag ok">${esc(t.hosted.stateInstalled)}</span>`;
  const actionOf = (b) => (states.get(b.fwBotId) === 'disabled' ? 'enable' : 'install');
  const labelOf = (b) => (actionOf(b) === 'enable' ? t.hosted.enableBtn : t.hosted.installBtn);
  if (targets.length === 1) {
    const b = targets[0];
    const form = rowInstallForm(r, b.fwBotId, actionOf(b), labelOf(b));
    return view.bots.length > 1
      ? `<span style="display:inline-flex;flex-direction:column;align-items:flex-end;gap:3px">${form}<span class="mut" style="font-size:12.5px">${esc(b.name || t.hosted.botFallback)}</span></span>`
      : form;
  }
  const items = targets.map((b) => rowInstallForm(r, b.fwBotId, actionOf(b),
    t.market.installOn.replace('{bot}', () => b.name || t.hosted.botFallback), 'mk-pick-it')).join('');
  return `<details class="mk-pick"><summary class="btn primary sm">${esc(t.hosted.installBtn)}</summary><div class="mk-pick-menu">${items}</div></details>`;
}

function marketRow(ctx, t, r, view, counts, { canonical = false, i = 0 } = {}) {
  const compat = hostRangeSatisfied(r.host_range);
  const name = pluginDisplayName(r, ctx.lang);
  const desc = pluginDisplayDesc(r, ctx.lang);
  const searchText = [
    name, pluginDisplayName(r, 'en'), desc, pluginDisplayDesc(r, 'en'),
    r.publisher, categoryLabel(t, r.category), categoryLabel(pick('plugin', 'en'), r.category),
  ].join(' ').toLowerCase();
  const inUse = counts.get(r.id) || 0;
  const meta = [
    esc(t.market.by.replace('{publisher}', () => r.publisher)),
    esc(t.market.version.replace('{v}', () => r.version)),
    esc(r.runtime_tier === 'L0' ? t.market.tierL0 : t.market.tierL1),
    ...(inUse > 0 ? [esc(t.market.inUseCount.replace('{n}', String(inUse)))] : []),
  ].join(' · ');
  // Inline receipt: the bot-action redirect lands back on the market
  // with ?botmsg=&for= (+ whitelisted compat reason); the canonical
  // (category-section) row carries the verdict in place, in plain
  // words — failure is red, success is not a page jump away.
  let receipt = '';
  if (canonical && String(ctx.query.for || '') === r.id && BOTMSG_CODES.has(String(ctx.query.botmsg || ''))) {
    const code = String(ctx.query.botmsg);
    const bad = code === 'failed' || code === 'notEntitled' || code === 'unavailable' || code === 'badbotact186'; /* loop186 */
    const reason = t.market.compatReasons?.[String(ctx.query.reason || '')] || '';
    receipt = `<p class="mk-receipt ${bad ? 'bad' : 'ok'}">${esc(code === 'badbotact186' ? t.hosted.errBadBotAct186 : t.hosted.msg[code])}${reason ? ` ${esc(reason)}` : ''}</p>`; /* loop186 */
  }
  const incompat = compat ? '' : `<p class="mk-receipt bad">${esc(t.market.needsHost.replace('{range}', () => r.host_range))}</p>`;
  return `<article class="mk-prow rv${compat ? '' : ' mk-off'}" style="--rv-i:${Math.min(i + 1, 3)}" data-mk-prow data-search="${esc(searchText)}"${canonical ? ` id="mk-prow-${esc(r.id)}" data-morph="plugin:${encodeURIComponent(r.id)}"` : ''}>
      <span class="mk-ic" aria-hidden="true">${esc([...name][0] || '?')}</span>
      <div class="mk-prow-main">
        <h3><a href="/market/${encodeURIComponent(r.id)}"${canonical ? ' data-morph-link' : ''}>${esc(name)}</a>${isOfficialRow(ctx.cfg, r) ? `<span class="mk-tag ok">${esc(t.market.official)}</span>` : ''}</h3>
        <p class="mk-prow-desc">${esc(desc)}</p>
        <p class="mk-prow-meta">${meta}</p>
        ${incompat}${receipt}
      </div>
      <div class="mk-prow-act"><span class="mk-price">${esc(priceText(t, Number(r.price_cents) || 0))}</span>${marketRowAction(ctx, t, r, view)}</div>
    </article>`;
}

async function marketPage(ctx) {
  const t = pick('plugin', ctx.lang);
  const rows = publishedPlugins(ctx.db);
  const counts = marketInstallCounts(ctx.db);
  const view = await marketViewer(ctx);
  const groups = new Map();
  for (const r of rows) {
    const cat = MARKET_CATEGORY_ORDER.includes(r.category) ? r.category : '';
    if (!groups.has(cat)) groups.set(cat, []);
    groups.get(cat).push(r);
  }
  // Grid-to-tabs collapse (sample 03-4, UI wave 3): with two or more
  // named categories the page gains a category tab row that sticks
  // under the header and compacts (app.js toggles .is-stuck from a
  // sentinel; the compaction itself is transform/opacity only). The
  // market has no icon grid — the tabs ARE the collapsed form of the
  // category sections below, so there is no separate grid state.
  const namedCats = MARKET_CATEGORY_ORDER.filter((c) => groups.has(c));
  const catsNav = namedCats.length >= 2
    ? `<nav class="mk-cats" data-sticky-collapse><span class="mk-cats-in">${namedCats.map((cat) => `<a class="mk-cat" href="#mk-cat-${cat}">${esc(categoryLabel(t, cat))}<span class="mk-cat-n">${groups.get(cat).length}</span></a>`).join('')}</span></nav>`
    : '';
  const section = (headingHtml, list, opts) => `<section data-mk-section>${headingHtml}<div class="mk-prows">${list.map((r, i) => marketRow(ctx, t, r, view, counts, { ...opts, i })).join('')}</div></section>`;
  // Popular: real aggregate only — no installs anywhere, no section.
  const hot = rows.filter((r) => (counts.get(r.id) || 0) > 0)
    .sort((a, b) => (counts.get(b.id) - counts.get(a.id)) || a.name.localeCompare(b.name, 'en', { numeric: true }) /* loopnight58 */).slice(0, 6);
  const hotSection = hot.length
    ? section(`<h2 class="mk-sec-h">${esc(t.market.hotTitle)}</h2>`, hot, {})
    : '';
  // Newly listed: first-published order; only once the catalogue is
  // big enough for the ordering to say something the category list
  // does not already say.
  const first = marketFirstListed(ctx.db);
  const fresh = [...rows].sort((a, b) => ((first.get(b.id) || 0) - (first.get(a.id) || 0)) || a.name.localeCompare(b.name, 'en', { numeric: true }) /* loopnight58 */).slice(0, 6);
  const freshSection = rows.length >= 4
    ? section(`<h2 class="mk-sec-h">${esc(t.market.newTitle)}</h2>`, fresh, {})
    : '';
  const sections = [...MARKET_CATEGORY_ORDER, ''].filter((c) => groups.has(c)).map((cat) => {
    const heading = cat ? `<h2 class="mk-cat-h mk-sec-h" id="mk-cat-${cat}">${esc(categoryLabel(t, cat))}</h2>` : '';
    return section(heading, groups.get(cat), { canonical: true });
  }).join('');
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <h1 style="font-size:30px;margin:0 0 8px">${esc(t.market.title)}</h1>
    <p class="mut" style="margin:0">${esc(t.market.sub)}</p>
    <p style="margin:12px 0 0"><a href="/submit">${esc(t.market.submitCta)}</a></p>
    ${ctx.user ? `<p style="margin:8px 0 0"><a href="/market/mine">${esc(t.hosted.mineLink)}</a></p>` : ''}
    ${rows.length ? `<div class="mk-psearch"><input id="mkSearch" type="search" placeholder="${esc(t.market.searchPh)}" aria-label="${esc(t.market.searchPh)}" autocomplete="off" enterkeyhint="search" autocapitalize="off" spellcheck="false"></div>
    <p class="mut mk-noresult" id="mkNoResult" hidden>${esc(t.market.searchNoResults)} <button type="button" class="btn sm" id="mkClearSearch">${esc(t.market.clearSearch)}</button></p>
    ${hotSection}${freshSection}${catsNav}${sections}
    <script src="/market.js?v=${ASSET_V}" defer></script>` : `<p class="mut" style="margin-top:26px">${esc(t.market.empty)}</p>`}
  </div>`;
  return page({ ...ctx, title: `${t.market.title} · Bot Work`, body });
}

async function pluginDetailPage(ctx, id) {
  const t = pick('plugin', ctx.lang);
  const r = publishedPlugin(ctx.db, id);
  if (!r) {
    return { status: 404, html: page({ ...ctx, title: `404 · Bot Work`, body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1 style="font-size:30px">404</h1><p class="mut">${esc(t.detail.notFound)}</p><p><a href="/market">${esc(t.market.backToMarket)}</a></p></div>` }) };
  }
  const perms = jsonField(r.permissions, {});
  const network = Array.isArray(perms.network) ? perms.network : [];
  const secrets = Array.isArray(perms.secrets) ? perms.secrets : [];
  const tools = Array.isArray(perms.tools) ? perms.tools : [];
  const compat = hostRangeSatisfied(r.host_range);
  const permList = (items, emptyText) => items.length
    ? `<ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`
    : `<p class="mut">${esc(emptyText)}</p>`;
  const secretItems = secrets.map((s) => `${s.name} — ${s.via === 'host-call' ? t.detail.viaHost : t.detail.viaProvider}`);
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <div data-morph-head="plugin:${encodeURIComponent(r.id)}">
    <p class="mut" style="margin:0 0 10px"><a href="/market" data-morph-back>${esc(t.market.backToMarket)}</a></p>
    <h1 style="font-size:30px;margin:0 0 8px">${esc(pluginDisplayName(r, ctx.lang))}</h1>
    <p class="mut" style="margin:0">${esc(t.market.by.replace('{publisher}', () => r.publisher))} · ${esc(t.market.version.replace('{v}', () => r.version))} · ${esc(t.market.license.replace('{x}', () => r.license))}</p>
    <p style="margin:14px 0 0">${esc(pluginDisplayDesc(r, ctx.lang))}</p>
    <div class="mk-meta" style="margin-top:12px">
      ${isOfficialRow(ctx.cfg, r) ? `<span class="mk-tag ok">${esc(t.market.official)}</span>` : ''}
      <span class="mk-tag">${esc(priceText(t, Number(r.price_cents) || 0))}</span>
      <span class="mk-tag">${esc(r.runtime_tier === 'L0' ? t.market.tierL0 : t.market.tierL1)}</span>
      <span class="mk-tag">${esc(t.detail.hostRange)} ${esc(r.host_range)}</span>
      ${compat ? `<span class="mk-tag ok">${esc(t.market.compatible)}</span>` : `<span class="mk-tag">${esc(t.market.needsHost.replace('{range}', () => r.host_range))}</span>`}
      ${r.signer ? `<span class="mk-tag">${esc(t.detail.signer)}: ${esc(r.signer)}</span>` : ''}
      ${safeSourceUrl(r.source_url) ? `<span class="mk-tag"><a href="${esc(safeSourceUrl(r.source_url))}" rel="noopener noreferrer">${esc(t.detail.source)}</a></span>` : ''}
    </div>
    </div>
    ${purchaseSection(ctx, r)}
    ${await hostedInstallSection(ctx, r)}
    <h2 style="font-size:20px;margin:28px 0 4px">${esc(t.detail.permissions)}</h2>
    <p class="mut" style="margin:0">${esc(t.detail.permIntro)}</p>
    <section class="mk-perm rv" style="--rv-i:2"><h3>${esc(t.detail.network)}</h3>${permList(network, t.detail.networkEmpty)}<p class="mut">${esc(t.detail.networkNote)}</p>${OFFICIAL_BY_ID.has(r.id) && r.id.endsWith('.weblink') ? `<p class="mut">${esc(t.detail.weblinkFetchNote)}</p>` : ''}</section>
    <section class="mk-perm rv" style="--rv-i:3"><h3>${esc(t.detail.secrets)}</h3>${permList(secretItems, t.detail.secretsEmpty)}<p class="mut">${esc(t.detail.secretsNote)}</p></section>
    <section class="mk-perm rv" style="--rv-i:4"><h3>${esc(t.detail.tools)}</h3>${permList(tools, t.detail.toolsEmpty)}<p class="mut">${esc(t.detail.toolsNote)}</p></section>
    <p class="mut" style="margin-top:18px">${esc(t.detail.installNote)}</p>
  </div>`;
  // Mobile sticky action bar (UX fix 2026-11-21): the same state-aware
  // action as the section CTA, pinned to the bottom on narrow screens.
  // .sticky-buy + body.has-stickybuy is the shop's existing pattern —
  // the body class reserves equal-height bottom padding, so the bar
  // never covers content (zero-occlusion rule).
  const cta = pluginCta(ctx, r);
  const bar = cta ? `<div class="sticky-buy"><span class="pr">${esc(priceText(t, Number(r.price_cents) || 0))}</span><a class="btn primary" href="${esc(cta.href)}">${esc(cta.label)}</a></div>` : '';
  return { status: 200, html: page({ ...ctx, title: `${pluginDisplayName(r, ctx.lang)} · Bot Work`, body: body + bar, bodyClass: cta ? 'has-stickybuy' : '' }) };
}

/* loopnight29: source_url is a stored string rendered as href —
   only a credential-free https URL may ride it (javascript:/data:
   shapes never reach a click). */
export function safeSourceUrl(v) {
  const s = String(v || '').trim();
  if (!s || s.length > 500) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'https:' && u.hostname && !u.username && !u.password ? u.href : '';
  } catch { return ''; }
}
export function publicRow(r, lang = 'en') {
  return {
    id: r.id, kind: r.kind, name: pluginDisplayName(r, lang),
    publisher: cleanDisplayName(String(r.publisher || ''), 120), version: truncateChars(String(r.version || ''), 64),
    description: pluginDisplayDesc(r, lang), manifestVersion: r.manifest_version, hostRange: r.host_range,
    runtimeTier: r.runtime_tier, license: truncateChars(String(r.license || ''), 64),
    permissions: jsonField(r.permissions, {}), contributions: jsonField(r.contributions, {}),
    signer: truncateChars(String(r.signer || ''), 120), sourceUrl: safeSourceUrl(r.source_url),
    priceCents: Math.max(0, Math.floor(Number(r.price_cents) || 0)), category: r.category || '',
    hasBundle: Boolean(r.manifest_json),
    compatibleWithThisHost: hostRangeSatisfied(r.host_range),
  };
}

// ---------- Batch 2: official badge, pricing, purchase, bundles ----------

const AI_BOT_USERNAME = 'botworkai';

export function isOfficialRow(cfg, r) {
  const fp = String(cfg?.pluginOfficialSignerFingerprint || '');
  return Boolean(fp) && r.signer === 'botswork-official' && Number(r.signature_verified) === 1 && r.signer_fingerprint === fp;
}

function priceText(t, cents) {
  if (cents == null || typeof cents === 'boolean' || (typeof cents === 'string' && !cents.trim())) return '—'; /* loop103: unknown price read free */
  const c99 = Math.round(Number(cents));
  return Number.isFinite(c99) && c99 > 0 ? `$${(c99 / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : (c99 === 0 ? t.market.free : '—'); /* loop76 grouped */
}
/* loop103: dollar faces grouped + unknown dash (was $1234.56 /
   $0.00 for null); the chain pay-amount stays ungrouped exact
   (copy-and-pay value) but never a fake 0.00. */
const fmtUsd103 = (dollars) => { if (dollars == null || typeof dollars === 'boolean' || (typeof dollars === 'string' && !dollars.trim())) return '—'; const v = Number(dollars); if (!Number.isFinite(v)) return '—'; const r = Math.round(v * 100); return `${r < 0 ? '-' : ''}$${(Math.abs(r) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`; };
const fmtExact103 = (dollars) => { if (dollars == null || typeof dollars === 'boolean' || (typeof dollars === 'string' && !dollars.trim())) return '—'; const v = Number(dollars); return Number.isFinite(v) ? v.toFixed(2) : '—'; };

function publicBase(cfg) {
  const root = String(cfg?.rootDomain || 'botswork.me').toLowerCase();
  return `https://plugin.${root}`;
}

function loginRedirect(ctx, nextAbs = '') {
  const root = String(ctx.cfg?.rootDomain || 'botswork.me').toLowerCase();
  // The auth subdomain root is the login surface (it 301s to the
  // path-style account root, query preserved). The former '/login'
  // path 301s to /account/<seg>/login, which has no GET route and
  // answers 404 — probed 2026-11-21; the buy guard below shared the
  // same dead end. A validated absolute return target rides along as
  // ?next= and is honoured by the login POST (pages-auth safeNextUrl).
  const q = nextAbs ? `?next=${encodeURIComponent(nextAbs)}` : '';
  return ctx.redirect(`https://auth.${root}/${q}`);
}

// The buyer's open plugin order (pending/claimed), if any.
function openPluginOrder(db, subject, pluginId) {
  const row = db.prepare(`SELECT * FROM sub_orders WHERE subject = ? AND plugin_id = ? AND kind = 'plugin' AND status IN ('pending','claimed') ORDER BY id DESC`)
    .get(resolveSubject(db, subject), pluginId) || null;
  /* loopcont1: a stale pending order is not THE open order forever —
     expire it (24h TTL) so the buyer can start fresh at the current
     price instead of being funnelled back to a dead payment page. */
  const live = expireStaleSubOrder(db, row);
  return live && (live.status === 'pending' || live.status === 'claimed') ? live : null;
}

// The detail page's one state-aware main action (UX fix 2026-11-21:
// the page previously showed a price and prose but no button at all).
// Returns { href, label } or null when the state has no main action
// (a free third-party plugin: its bundle/install block is the whole
// story; third-party plugins get no web trial page this phase).
//   signed out            → "Log in to use", back to this detail page
//   free + official       → "Use now" (web trial page)
//   paid + not owned      → "Buy $X" (existing order flow) / continue pay
//   paid + owned          → "Use now" + the licence block below
function pluginCta(ctx, r) {
  const t = pick('plugin', ctx.lang);
  const cents = Number(r.price_cents) || 0;
  const idEnc = encodeURIComponent(r.id);
  const official = OFFICIAL_BY_ID.has(r.id);
  if (!ctx.user) {
    const root = String(ctx.cfg?.rootDomain || 'botswork.me').toLowerCase();
    const next = `${publicBase(ctx.cfg)}/market/${idEnc}`;
    return { href: `https://auth.${root}/?next=${encodeURIComponent(next)}`, label: t.use.loginToUse };
  }
  if (cents <= 0) {
    return official ? { href: `/market/${idEnc}/use`, label: t.use.useNow } : null;
  }
  const subject = siteSubject(ctx.user.id);
  if (activeEntitlement(ctx.db, subject, r.id)) {
    return official ? { href: `/market/${idEnc}/use`, label: t.use.useNow } : null;
  }
  const open = openPluginOrder(ctx.db, subject, r.id);
  if (open) return { href: `/market/${idEnc}/pay?no=${encodeURIComponent(open.order_no)}`, label: t.buy.continuePay };
  return { href: `/market/${idEnc}/buy`, label: t.use.buyNow.replace('{price}', priceText(t, cents)) };
}

function ctaButton(cta) {
  return cta ? `<p style="margin:4px 0 14px"><a class="btn primary mk-cta" href="${esc(cta.href)}">${esc(cta.label)}</a></p>` : '';
}

// Purchase/entitlement section of the detail page (batch 2, design 4.3;
// UX fix 2026-11-21 adds the state-aware main action on top of it).
function purchaseSection(ctx, r) {
  const t = pick('plugin', ctx.lang);
  const cents = Number(r.price_cents) || 0;
  const bundleUrl = `/api/plugins/${encodeURIComponent(r.id)}/bundle`;
  const cta = ctaButton(pluginCta(ctx, r));
  if (cents <= 0) {
    if (!r.manifest_json) return '';
    return `<section class="mk-perm rv" style="--rv-i:1"><h3>${esc(t.buy.getTitle)}</h3>
      ${cta}
      <p class="mut">${esc(t.buy.getFree)}</p>
      <p><code style="word-break:break-all">${esc(publicBase(ctx.cfg) + bundleUrl)}</code></p>
      <p class="mut">${esc(t.buy.installSteps)}</p></section>`;
  }
  if (!ctx.user) {
    return `<section class="mk-perm rv" style="--rv-i:1"><h3>${esc(priceText(t, cents))}</h3>
      ${cta}
      <p class="mut">${esc(t.buy.loginToBuy)}</p>
      <p class="mut">${esc(t.buy.hostedNote)}</p></section>`;
  }
  const subject = siteSubject(ctx.user.id);
  const ent = activeEntitlement(ctx.db, subject, r.id);
  if (ent) {
    return `<section class="mk-perm rv" style="--rv-i:1"><h3>${esc(t.buy.ownedTitle)}</h3>
      ${cta}
      <p class="mut">${esc(t.buy.licenseLabel)}</p>
      <p><code id="mk-lic-key" style="word-break:break-all">${esc(ent.license_key)}</code> <button class="copy-b" type="button" data-copy-target="#mk-lic-key">${esc(t.use.copyKey)}</button></p>
      <form method="post" action="/market/${encodeURIComponent(r.id)}/bundle-link"><button class="btn" type="submit">${esc(t.buy.bundleLinkBtn)}</button></form>
      <p class="mut">${esc(t.buy.installSteps)}</p>
      <p class="mut">${esc(t.buy.hostedNote)}</p></section>`;
  }
  const open = openPluginOrder(ctx.db, subject, r.id);
  if (open) {
    return `<section class="mk-perm rv" style="--rv-i:1"><h3>${esc(priceText(t, cents))}</h3>
      ${cta}
      <p class="mut">${esc(t.buy.pendingOrder.replace('{no}', open.order_no))}</p>
      <p class="mut">${esc(t.buy.hostedNote)}</p></section>`;
  }
  return `<section class="mk-perm rv" style="--rv-i:1"><h3>${esc(priceText(t, cents))}</h3>
    ${cta}
    <p class="mut">${esc(t.buy.hostedNote)}</p></section>`;
}

// ---------- Narrow gate batch B: hosted point-install (2026-11-22) ----------
//
// The market face of the narrow gate: a signed-in owner installs an
// official L0 plugin onto one of their hosted bots right here. The
// gateway drives the framework's hosted-ticket plugin face
// (plugin-hosted.js); the framework re-checks ownership and runs the
// full install gate itself, and this surface keeps the ledger of what
// it drove. Presentation rules (design sections 3/6):
//   - official L0 rows only (third-party / L1 keep the phase-1
//     catalogue + signed-package story, untouched);
//   - a paid plugin shows install actions ONLY to a user holding an
//     active entitlement — without one this section renders nothing
//     and the purchase section above is the only path (red line);
//   - with the hosted ticket key unconfigured the section says so
//     honestly instead of rendering dead buttons.

const BOTMSG_CODES = new Set(['installed', 'uninstalled', 'disabled', 'enabled', 'failed', 'notEntitled', 'unavailable', 'badbotact186']); /* loop186 */

// Framework compat-gate reason codes that may ride the redirect back
// to a page and render as plain words (t.market.compatReasons, B3).
// The seven compat codes come from the framework's compat evaluator;
// the last two are the hosted install gate's catalogue refusals.
// Anything else the framework returns stays a generic failure — raw
// codes and messages never reach the page.
export const COMPAT_REASON_CODES = new Set([
  'manifest-version-unsupported', 'host-range-invalid', 'host-version-mismatch',
  'runtime-tier-unsupported', 'capability-unsupported', 'manifest-invalid',
  'grant-exceeds-declaration', 'plugin-not-in-catalog', 'no-signed-bundle',
]);

function botmsgBanner(ctx) {
  const code = String(ctx.query.botmsg || '');
  if (!BOTMSG_CODES.has(code)) return '';
  const t = pick('plugin', ctx.lang);
  if (code === 'badbotact186') return `<p class="alert err" style="margin:0 0 10px">${esc(t.hosted.errBadBotAct186)}</p>`; /* loop186 */
  const reason = t.market.compatReasons?.[String(ctx.query.reason || '')] || '';
  return `<p class="alert" style="margin:0 0 10px">${esc(t.hosted.msg[code])}${reason ? ` ${esc(reason)}` : ''}</p>`;
}

function botActionForm(ctx, r, fwBotId, action, label, back, primary = false) {
  return `<form method="post" action="/market/${encodeURIComponent(r.id)}/bot-action" style="display:inline-block;margin:4px 6px 0 0">
    <input type="hidden" name="bot" value="${esc(fwBotId)}">
    <input type="hidden" name="action" value="${esc(action)}">
    <input type="hidden" name="back" value="${esc(back)}">
    <button class="btn${primary ? ' primary' : ''}" type="submit">${esc(label)}</button></form>`;
}

function botStateForms(ctx, t, r, fwBotId, state, back) {
  if (state === 'installed') {
    return botActionForm(ctx, r, fwBotId, 'disable', t.hosted.disableBtn, back)
      + botActionForm(ctx, r, fwBotId, 'uninstall', t.hosted.uninstallBtn, back);
  }
  if (state === 'disabled') {
    return botActionForm(ctx, r, fwBotId, 'enable', t.hosted.enableBtn, back, true)
      + botActionForm(ctx, r, fwBotId, 'uninstall', t.hosted.uninstallBtn, back);
  }
  return botActionForm(ctx, r, fwBotId, 'install', t.hosted.installBtn, back, true);
}

async function hostedInstallSection(ctx, r) {
  const t = pick('plugin', ctx.lang);
  const H = t.hosted;
  if (!ctx.user || !isOfficialRow(ctx.cfg, r) || r.runtime_tier !== 'L0' || !hostRangeSatisfied(r.host_range)) return '';
  const cents = Number(r.price_cents) || 0;
  if (cents > 0 && !activeEntitlement(ctx.db, siteSubject(ctx.user.id), r.id)) return '';
  const head = `<h3>${esc(H.title)}</h3>${botmsgBanner(ctx)}`;
  const mineLink = `<p style="margin:10px 0 0"><a href="/market/mine">${esc(H.mineLink)}</a></p>`;
  if (!ctx.cfg.hostedTicketKey) {
    return `<section class="mk-perm rv" style="--rv-i:1">${head}<p class="mut">${esc(H.notOpen)}</p>${mineLink}</section>`;
  }
  const bots = await listUserBots(ctx.db, ctx.cfg, ctx.user.id);
  if (!bots.length) {
    const chatHref = ctx.links && ctx.links.chat ? ctx.links.chat : '/';
    return `<section class="mk-perm rv" style="--rv-i:1">${head}<p class="mut">${esc(H.noBot)}</p><p style="margin:10px 0 0"><a class="btn" href="${esc(chatHref)}">${esc(H.createBot)}</a></p>${mineLink}</section>`;
  }
  const mine = ledgerForPlugin(ctx.db, ctx.user.id, r.id);
  const byBot = new Map(mine.map((row) => [row.fw_bot_id, row]));
  const nameOf = (fwBotId) => (bots.find((b) => b.fwBotId === fwBotId)?.name || H.botFallback);
  const blocks = bots.map((b) => {
    const row = byBot.get(b.fwBotId);
    const state = row ? row.state : '';
    const stateText = state === 'installed' ? H.stateInstalled : state === 'disabled' ? H.stateDisabled : H.stateNone;
    const other = !row ? mine.find((x) => x.fw_bot_id !== b.fwBotId) : null;
    const warn = other ? `<p class="mut" style="margin:6px 0 0">${esc(H.transferWarn.replace('{bot}', () => nameOf(other.fw_bot_id)))}</p>` : '';
    return `<div style="margin-top:10px"><div><b>${esc(b.name || H.botFallback)}</b> <span class="mut">${esc(stateText)}${row && row.version ? ` · v${esc(row.version)}` : ''}</span></div>${warn}<div>${botStateForms(ctx, t, r, b.fwBotId, state, 'detail')}</div></div>`;
  }).join('');
  return `<section class="mk-perm rv" style="--rv-i:1">${head}<p class="mut">${esc(H.intro)}</p>${blocks}${mineLink}</section>`;
}

// The deterministic hosted-action core (T-176 refactor, 2026-12-02):
// ONE body for both transports — the market page's form POST (redirect +
// result code) and the in-conversation drawer's JSON face. Every refusal
// path returns a result code and never reaches the framework: wrong
// owner, unpaid-without-entitlement, and non-official / non-L0 rows all
// stop here (the framework re-checks everything anyway — two layers by
// design). Returns { code } with code in BOTMSG_CODES' vocabulary.
// user = { id } of the signed-in account.
export async function runMarketBotAction(db, cfg, user, id, { fwBotId = '', action = '' } = {}) {
  const r = publishedPlugin(db, id);
  if (!r || !isOfficialRow(cfg, r) || r.runtime_tier !== 'L0' || !hostRangeSatisfied(r.host_range)) return { code: 'unavailable' };
  if (!['install', 'uninstall', 'disable', 'enable'].includes(action)) return { code: 'failed' };
  if (!userOwnsBot(db, user.id, fwBotId)) return { code: 'failed' };
  const cents = Number(r.price_cents) || 0;
  let grantId = null;
  let assertion;
  /* loopnight29: enable is activation — a paid plugin disabled before
     a refund/revocation could be re-enabled with no entitlement (only
     install was gated). Disable/uninstall stay ungated: removal must
     always work. */
  if ((action === 'install' || action === 'enable') && cents > 0) {
    if (!activeEntitlement(db, siteSubject(user.id), r.id)) return { code: 'notEntitled' };
  }
  if (action === 'install' && cents > 0) {
    grantId = createInstallGrant(db, { pluginId: r.id, fwBotId, userId: user.id });
    assertion = signPluginEntitlement(cfg, fwBotId, r.id) || undefined;
  }
  let res = null;
  try {
    if (action === 'install') {
      res = await fwHostedCall(cfg, user.id, fwBotId, '/api/plugins/install', {
        method: 'POST',
        body: { pluginId: r.id, ...(assertion ? { entitlement: assertion } : {}) },
      });
    } else if (action === 'uninstall') {
      res = await fwHostedCall(cfg, user.id, fwBotId, `/api/plugins/${encodeURIComponent(r.id)}`, { method: 'DELETE' });
    } else {
      res = await fwHostedCall(cfg, user.id, fwBotId, `/api/plugins/${encodeURIComponent(r.id)}/${action}`, { method: 'POST' });
    }
  } catch { res = null; }
  const ok = Boolean(res && res.status === 200 && res.json && res.json.ok);
  if (!ok && grantId !== null) dropInstallGrant(db, grantId);
  // B3: a compat-gate refusal carries its reason code back so the
  // page can say WHY in plain words (whitelist only — the framework's
  // raw message never leaves this process).
  const reason = !ok && COMPAT_REASON_CODES.has(String(res?.json?.error || '')) ? String(res.json.error) : '';
  audit(db, `user:${user.id}`, 'plugin_hosted_action', `${r.id} ${action} bot=${fwBotId} -> ${ok ? 'ok' : `fw_${res ? res.status : 'unreachable'}${reason ? `:${reason}` : ''}`}`);
  if (!ok) return reason ? { code: 'failed', reason } : { code: 'failed' };
  if (action === 'install') ledgerPut(db, user.id, fwBotId, r.id, 'installed', res.json.version || r.version);
  else if (action === 'disable') ledgerPut(db, user.id, fwBotId, r.id, 'disabled', ledgerRow(db, user.id, fwBotId, r.id)?.version || r.version);
  else if (action === 'enable') ledgerPut(db, user.id, fwBotId, r.id, 'installed', ledgerRow(db, user.id, fwBotId, r.id)?.version || r.version);
  else ledgerDelete(db, user.id, fwBotId, r.id);
  return { code: action === 'install' ? 'installed' : action === 'uninstall' ? 'uninstalled' : action === 'disable' ? 'disabled' : 'enabled' };
}

// POST /market/:id/bot-action — the page transport of the core above:
// form fields in, redirect + ?botmsg= code out. back=market (B3 row
// install) lands on the market list with the receipt anchored to the
// plugin's row; detail/mine keep their pages and gain the reason.
async function marketBotAction(ctx, id) {
  /* loop186: a stated non-string bot/action/back was still
     String()-coerced and really wrote -- JSON action
     ["install"] / bot ["fw.."] installed behind
     botmsg=installed (framework call + ledger row),
     action ["uninstall"] deleted a seeded ledger row,
     back ["market"] rode along, stated null/true/{}/123
     fell into generic botmsg=failed, and bracket keys
     (action[]=x / bot[]=x / back[]=x) beside valid values
     were ignored while the action went through. Refuse
     whole (badbotact186, framework never called, ledger
     untouched); valid form strings, garbage strings
     (failed), unknown bot and signed-out are unchanged.
     The client always sends form strings bot/action/back.
     A garbage back is never honoured for the landing page. */
  const form186 = ctx.form || {};
  const backField = typeof form186.back === 'string' ? form186.back : '';
  if (['bot', 'action', 'back'].some((fk186) =>
        Object.keys(form186).some((k186) => k186.startsWith(fk186 + '['))
        || (form186[fk186] !== undefined && typeof form186[fk186] !== 'string'))) {
    if (backField === 'market')
      return ctx.redirect(`/market?botmsg=badbotact186&for=${encodeURIComponent(id)}#mk-prow-${encodeURIComponent(id)}`);
    const back186 = backField === 'mine' ? '/market/mine' : `/market/${encodeURIComponent(id)}`;
    return ctx.redirect(`${back186}?botmsg=badbotact186`);
  }
  const { code, reason } = await runMarketBotAction(ctx.db, ctx.cfg, ctx.user, id, {
    fwBotId: String(ctx.form.bot || ''),
    action: String(ctx.form.action || ''),
  });
  const reasonQ = reason ? `&reason=${encodeURIComponent(reason)}` : '';
  if (backField === 'market') {
    return ctx.redirect(`/market?botmsg=${code}&for=${encodeURIComponent(id)}${reasonQ}#mk-prow-${encodeURIComponent(id)}`);
  }
  const back = backField === 'mine' ? '/market/mine' : `/market/${encodeURIComponent(id)}`;
  return ctx.redirect(`${back}?botmsg=${code}${reasonQ}`);
}

// GET /market/mine — the plugins this user manages from the web,
// grouped by bot. The framework owns the install records and the
// ownership fold but exposes no per-user read face, so this list is
// the gateway's own ledger, reconciled for EXISTENCE against the
// framework's process-wide plugin list: a ledger row the framework no
// longer has (uninstalled in the chat, say) is flagged, never hidden.
async function hostedMinePage(ctx) {
  const t = pick('plugin', ctx.lang);
  const H = t.hosted;
  const rows = ledgerForUser(ctx.db, ctx.user.id);
  const bots = await listUserBots(ctx.db, ctx.cfg, ctx.user.id);
  const nameOf = new Map(bots.map((b) => [b.fwBotId, b.name || H.botFallback]));
  const fwList = await fwLocalPluginList(ctx.cfg);
  // Reconciliation runs whenever the framework answered with a list —
  // including an empty one (nothing installed process-wide means every
  // ledger row is stale). Only a non-empty list whose entries carry no
  // recognizable id at all (a shape this build does not understand)
  // suspends reconciliation, rather than flagging the whole ledger.
  const fwIds = (() => {
    if (!fwList) return null;
    const ids = new Set(fwList.map((p) => p && (p.id || p.pluginId)).filter(Boolean));
    return fwList.length && !ids.size ? null : ids;
  })();
  const subject = siteSubject(ctx.user.id);
  const byBot = new Map();
  for (const row of rows) {
    if (!byBot.has(row.fw_bot_id)) byBot.set(row.fw_bot_id, []);
    byBot.get(row.fw_bot_id).push(row);
  }
  const catalog = new Map(publishedPlugins(ctx.db).map((r) => [r.id, r])); /* loopnight29: was a full catalog scan per ledger row */
  const groups = [...byBot.entries()].map(([fwBotId, items]) => {
    const cards = items.map((row) => {
      const r = catalog.get(row.plugin_id) || null;
      const name = r ? pluginDisplayName(r, ctx.lang) : row.plugin_id;
      const paid = r ? Number(r.price_cents) > 0 : false;
      const entitled = !paid || Boolean(activeEntitlement(ctx.db, subject, row.plugin_id));
      const missing = fwIds ? !fwIds.has(row.plugin_id) : false;
      return `<article class="mk-card">
        <h2>${r ? `<a href="/market/${encodeURIComponent(r.id)}">${esc(name)}</a>` : esc(name)}</h2>
        <p class="mut">${esc(row.state === 'disabled' ? H.stateDisabled : H.stateInstalled)}${row.version ? ` · v${esc(row.version)}` : ''}</p>
        ${paid ? `<p class="mut">${esc(entitled ? H.entitled : H.notEntitled)}</p>` : ''}
        ${missing ? `<p class="mut">${esc(H.missingNote)}</p>` : ''}
        <div>${r ? botStateForms(ctx, t, r, fwBotId, row.state, 'mine') : ''}</div>
      </article>`;
    }).join('');
    return `<h2 style="font-size:20px;margin:26px 0 0">${esc(nameOf.get(fwBotId) || H.botFallback)}</h2><div class="mk-grid">${cards}</div>`;
  }).join('');
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <p class="mut" style="margin:0 0 10px"><a href="/market">${esc(t.market.backToMarket)}</a></p>
    <h1 style="font-size:28px;margin:0 0 8px">${esc(H.mineTitle)}</h1>
    ${botmsgBanner(ctx)}
    <p class="mut">${esc(H.mineNote)}</p>
    ${rows.length ? groups : `<p class="mut" style="margin-top:20px">${esc(H.mineEmpty)}</p>`}
  </div>`;
  return page({ ...ctx, title: `${H.mineTitle} · Bot Work`, body });
}

// ---------- Web trial page (UX fix 2026-11-21) ----------
//
// /market/<id>/use runs an OFFICIAL plugin's tools in the browser:
// the manifest's tool input schemas render as a generic form (string
// → input/textarea, number → number input, boolean → switch, enum →
// the self-built .mk-dd dropdown; native <select> is banned), and the
// submit dispatches in-process to the same official handlers the L0
// endpoint serves. Gates, all server-side, checked identically on
// GET and POST so no URL trick or direct post can slip past them:
//   - the plugin must be a published official row (the same kill
//     switch the endpoint honours); third-party plugins have no
//     trial page this phase and 404 here;
//   - the visitor must be signed in (no-account isolation rule);
//   - a PAID plugin (weblink $2.99, translate $1.99 — deliberately
//     priced, not free) additionally requires an active entitlement;
//     without one the answer is a 403 buy page on GET and a flat 403
//     on POST, with no form and no dispatch, ever;
//   - a light per-user rate limit protects the free upstreams.

const trialWindows = new Map();
const TRIAL_LIMIT = 30; // runs per user per plugin per minute

function trialNotFound(ctx) {
  const t = pick('plugin', ctx.lang);
  return { status: 404, html: page({ ...ctx, title: '404 · Bot Work', body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1 style="font-size:30px">404</h1><p class="mut">${esc(t.detail.notFound)}</p><p><a href="/market">${esc(t.market.backToMarket)}</a></p></div>` }) };
}

function trialBlockedPage(ctx, r) {
  const t = pick('plugin', ctx.lang);
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <p class="mut" style="margin:0 0 10px"><a href="/market/${encodeURIComponent(r.id)}">${esc(t.buy.backToPlugin)}</a></p>
    <h1 style="font-size:26px;margin:0 0 8px">${esc(t.use.needBuyT)}</h1>
    <p class="mut">${esc(t.use.needBuy)}</p>
    <p style="margin:18px 0"><a class="btn primary mk-cta" href="/market/${encodeURIComponent(r.id)}/buy">${esc(t.use.buyNow.replace('{price}', priceText(t, Number(r.price_cents) || 0)))}</a></p>
    <p class="mut">${esc(t.buy.hostedNote)}</p>
  </div>`;
  return page({ ...ctx, title: `${pluginDisplayName(r, ctx.lang)} · Bot Work`, body });
}

// Shared gate for both verbs. Returns { r, entry } when the trial may
// proceed; otherwise it has ALREADY answered the request (ctx.html /
// ctx.redirect write the response themselves) and returns null — the
// caller must simply stop.
function trialAccess(ctx, id) {
  const r = publishedPlugin(ctx.db, id);
  const entry = r ? OFFICIAL_BY_ID.get(r.id) : null;
  if (!r || !entry) { const nf = trialNotFound(ctx); ctx.html(nf.status, nf.html); return null; }
  if (!ctx.user) {
    loginRedirect(ctx, `${publicBase(ctx.cfg)}/market/${encodeURIComponent(r.id)}/use`);
    return null;
  }
  if ((Number(r.price_cents) || 0) > 0 && !activeEntitlement(ctx.db, siteSubject(ctx.user.id), r.id)) {
    ctx.html(403, trialBlockedPage(ctx, r));
    return null;
  }
  return { r, entry };
}

function trialField(t, lang, prop, spec, value) {
  const name = `f_${prop}`;
  const req = spec.required ? ' *' : '';
  const title = paramDisplayTitle(prop, spec, lang);
  const label = `${esc(title)}${req}`;
  const help = paramDisplayHelp(spec, lang);
  const helpHtml = help ? `<small class="mut" style="display:block;margin-top:4px">${esc(help)}</small>` : '';
  if (Array.isArray(spec.enum) && spec.enum.length) {
    const cur = spec.enum.includes(value) ? value : (spec.enum.includes(spec.default) ? spec.default : spec.enum[0]);
    const items = spec.enum.map((v) => `<button class="mk-dd-it" type="button" role="option" data-mk-dd-val="${esc(v)}" aria-selected="${v === cur}">${esc(enumDisplayLabel(spec, v, lang))}</button>`).join('');
    return `<div class="field"><span>${label}</span><div class="mk-dd" data-mk-dd>
      <input type="hidden" name="${name}" value="${esc(cur)}">
      <button class="mk-dd-btn" type="button" aria-haspopup="listbox" aria-expanded="false"><span data-mk-dd-label>${esc(enumDisplayLabel(spec, cur, lang))}</span><svg class="mk-dd-car" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <div class="mk-dd-list" role="listbox" hidden>${items}</div>
    </div>${helpHtml}</div>`;
  }
  if (spec.type === 'boolean') {
    const on = value === 'true' || value === true;
    return `<div class="field"><div class="mk-swrow"><span>${label}</span><button class="mk-sw" type="button" role="switch" aria-checked="${on}" data-mk-sw aria-label="${esc(title)}"></button><input type="hidden" name="${name}" value="${on ? 'true' : 'false'}"></div>${helpHtml}</div>`;
  }
  if (spec.type === 'number' || spec.type === 'integer') {
    return `<label class="field"><span>${label}</span><input name="${name}" type="number" inputmode="${spec.type === 'integer' ? 'numeric' : 'decimal'}" step="${spec.type === 'integer' ? '1' : 'any'}" autocomplete="off" value="${esc(value ?? '')}"${spec.required ? ' required' : ''}>${helpHtml}</label>`;
  }
  if (prop === 'text' || (spec.maxLength || 0) > 200) {
    return `<label class="field"><span>${label}</span><textarea name="${name}" rows="4"${spec.required ? ' required' : ''}>${esc(value ?? '')}</textarea>${helpHtml}</label>`;
  }
  return `<label class="field"><span>${label}</span><input name="${name}" type="${spec.format === 'email' ? 'email' : (spec.format === 'uri' || spec.format === 'url') ? 'url' : 'text'}" autocomplete="${spec.format === 'email' ? 'email' : 'off'}" autocapitalize="off" spellcheck="false" value="${esc(value ?? '')}"${spec.required ? ' required' : ''}>${helpHtml}</label>`;
}

function trialPageHtml(ctx, r, entry, state = {}) {
  const t = pick('plugin', ctx.lang);
  const lang = ctx.lang;
  const name = pluginDisplayName(r, lang);
  const tools = (Array.isArray(entry.manifest?.contributions?.tools) ? entry.manifest.contributions.tools : [])
    .filter((x) => x && typeof x.name === 'string');
  const values = state.values || {};
  const sections = tools.map((tool, i) => {
    const props = tool.parameters?.properties || {};
    const required = new Set(Array.isArray(tool.parameters?.required) ? tool.parameters.required : []);
    const fields = Object.entries(props).map(([prop, spec]) => trialField(t, lang, prop, { ...(spec || {}), required: required.has(prop) }, values[`${tool.name}.${prop}`])).join('');
    let result = '';
    if (state.result && state.result.tool === tool.name) {
      result = state.result.error
        ? `<div class="mk-result"><div class="alert err">${esc(localizeHandlerError(t, state.result.error))}</div></div>`
        : `<div class="mk-result" id="use-result"><h4 style="margin:14px 0 0">${esc(t.use.resultT)}</h4><pre>${esc(state.result.text)}</pre></div>`;
    }
    const desc = toolDisplayDesc(tool, lang);
    return `<section class="mk-perm rv" style="--rv-i:${i + 1}"><h3>${esc(toolTitleOrGeneric(tool, lang, t))}</h3>
      ${desc ? `<p class="mut">${esc(desc)}</p>` : ''}
      <form method="post" action="/market/${encodeURIComponent(r.id)}/use" class="mk-useform">
        <input type="hidden" name="tool" value="${esc(tool.name)}">
        ${fields}
        <p style="margin:0"><button class="btn primary" type="submit">${esc(t.use.runBtn)}</button></p>
      </form>${result}</section>`;
  }).join('');
  // Chat-first layout (i18n batch, fix item 3): the primary area is
  // the "use it in the chat" deep link; the manual tool forms move
  // into a collapsed <details> (opened automatically when a run just
  // came back, so its result is never hidden).
  const manualOpen = state.result || state.error ? ' open' : '';
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <p class="mut" style="margin:0 0 10px"><a href="/market/${encodeURIComponent(r.id)}">${esc(t.buy.backToPlugin)}</a></p>
    <h1 style="font-size:26px;margin:0 0 8px">${esc(t.use.useTitle.replace('{name}', () => name))}</h1>
    <p class="mut" style="margin:0">${esc(t.use.useIntro)}</p>
    ${chatCtaSection(ctx, r)}
    ${state.error ? `<div class="alert err" style="margin-top:16px">${esc(state.error)}</div>` : ''}
    <details${manualOpen}><summary style="cursor:pointer;font-weight:700;font-size:17px;margin:22px 0 2px">${esc(t.use.manualTitle)}</summary>
    ${sections}
    </details>
  </div>`;
  return page({ ...ctx, title: `${t.use.useTitle.replace('{name}', () => name)} · Bot Work`, body });
}

function usePage(ctx, id) {
  const acc = trialAccess(ctx, id);
  if (!acc) return; // the gate already answered (404 / login / 403)
  return ctx.html(200, trialPageHtml(ctx, acc.r, acc.entry));
}

// Shared trial plumbing (in-chat paid component design section 4.7):
// the argument shaping/validation and the official-handler dispatch
// live here ONCE; the /market/<id>/use page and the zero-script buy
// component page both call them, so the gate and the dispatch can
// never drift apart between the two surfaces.

// The per-(user, plugin) trial rate limit, with the opportunistic
// window cleanup the /use page has always done.
function hitTrialWindow(userId, pluginId) {
  const ok = hitWindow(trialWindows, `u:${userId}|${pluginId}`, TRIAL_LIMIT, Date.now());
  // The window map is keyed per (user, plugin) and would otherwise
  // grow without bound; expired windows are dropped opportunistically
  // (dual-review note, 2026-11-21).
  if (trialWindows.size > 500) {
    const cutoff = Date.now() - 60000;
    for (const [k, w] of trialWindows) if (w.start <= cutoff) trialWindows.delete(k);
  }
  return ok;
}

// Shape + validate one submitted trial form against the tool schema.
// Returns { args, values } on success, or { error, field, values }
// where error is an i18n key suffix under t.use ('fieldInvalid' /
// 'fieldRequired') for the caller to localize. `values` echoes the raw
// inputs keyed `${tool.name}.${prop}` for form re-rendering.
/* loop200: loop198/199 refused stated garbage on the pb act and
   ap decide faces, but the trial argument face (POST
   /market/<id>/use and the pb buy component action=use, sharing
   parseTrialArgs) still coerced it -- String() folded f_text
   ["hi"]/123/null/true/{} into a dispatched text run, f_mode
   ["upper"] into a dispatched case_convert, f_count ["2"]/2
   into a dispatched uuid_generate and tool ["slugify"] on /use
   into a dispatched run; bracket keys (f_text[]=x / f_mode[x]=y
   / tool[]=x) beside valid values and stated garbage in f_*
   fields the chosen tool ignores were swallowed while the tool
   really ran, and other stated null/true/{}/123 shapes fell
   into the generic fieldInvalid card unnamed. Refuse whole
   (badtrial200 red card, tool not dispatched, trial window not
   consumed) after each surface's access/entitlement gate and
   before tool resolution (/use) or the rate window (pb);
   valid form/JSON strings, absent optional fields, garbage
   strings (fieldInvalid/fieldRequired/errTool), signed-out
   (CSRF/login), unknown plugin, no entitlement and pb bad
   confirm/invalid token are unchanged. Both clients always
   send form strings tool + f_<prop>. */
function badTrialForm200(form, includeTool200) {
  const f200 = form || {};
  if (includeTool200 && (Object.keys(f200).some((k200) => k200.startsWith('tool['))
      || (f200.tool !== undefined && typeof f200.tool !== 'string'))) return true;
  return Object.keys(f200).some((k200) => k200.startsWith('f_')
    && (k200.includes('[') || typeof f200[k200] !== 'string'));
}

function parseTrialArgs(tool, form) {
  const props = tool.parameters?.properties || {};
  const required = new Set(Array.isArray(tool.parameters?.required) ? tool.parameters.required : []);
  const args = {};
  const values = {};
  for (const [prop, rawSpec] of Object.entries(props)) {
    const spec = rawSpec || {};
    const raw = form[`f_${prop}`];
    values[`${tool.name}.${prop}`] = raw ?? '';
    if (spec.type === 'boolean') {
      /* loop154: the switch posts true/false, the plain checkbox
         posts true/absent; a stated garbage value silently
         dispatched as false. */
      if (raw !== undefined && raw !== 'true' && raw !== 'false')
        return { error: 'fieldInvalid', field: prop, values };
      args[prop] = raw === 'true'; continue;
    }
    const s = raw === undefined ? '' : String(raw).slice(0, 8000);
    if (Array.isArray(spec.enum) && spec.enum.length) {
      if (!spec.enum.includes(s)) return { error: 'fieldInvalid', field: prop, values };
      args[prop] = s; continue;
    }
    if (spec.type === 'number' || spec.type === 'integer') {
      if (s === '') { if (required.has(prop)) return { error: 'fieldRequired', field: prop, values }; continue; }
      const n = Number(s);
      if (!Number.isFinite(n)) return { error: 'fieldInvalid', field: prop, values };
      if (spec.type === 'integer' && !Number.isInteger(n)) return { error: 'fieldInvalid', field: prop, values }; /* loopnight99: 1.9 silently became 1 */
      args[prop] = n; continue;
    }
    if (s === '' && required.has(prop)) {
      return { error: 'fieldRequired', field: prop, values };
    }
    if (s !== '') args[prop] = s;
  }
  return { args, values };
}

// Dispatch one shaped call to the plugin's official handler.
async function dispatchTrial(ctx, entry, toolName, args) {
  try {
    const handler = officialHandlers(ctx)[entry.slug];
    return handler ? await handler(toolName, args) : { error: 'unavailable' };
  } catch (e) {
    // Handlers are built to return { error } rather than throw; if one
    // ever does, the user still gets the generic outcome — but the
    // failure is logged, not swallowed (dual-review note, 2026-11-21).
    console.error('[botswork-sites] trial dispatch failed', entry.slug, toolName, e);
    return { error: 'unavailable' };
  }
}

function trialResultOf(toolName, out) {
  return out && typeof out === 'object' && out.error
    ? { tool: toolName, error: String(out.error) }
    : { tool: toolName, text: out && typeof out.text === 'string' ? out.text : JSON.stringify(out ?? {}, null, 2) };
}

async function useSubmit(ctx, id) {
  const acc = trialAccess(ctx, id);
  if (!acc) return; // the gate already answered (404 / login / 403)
  const { r, entry } = acc;
  const t = pick('plugin', ctx.lang);
  /* loop266: the trial page face (loop200 guarded stated
     garbage on tool/f_* itself below) -- this face takes only
     tool plus the chosen tool's f_<prop> fields (each
     trialPageHtml form POSTs exactly a hidden tool and that
     tool's schema fields, plus the injected _csrf transport
     field, and no other client in the tree sends this face
     more), but any other stated field was swallowed and the
     tool really ran -- JSON silent=false/"0"/0/null/["yes"]/
     {}/true, a stated publish=/notify=, a body userId naming
     another account, a stated amount/status, an f_<prop> the
     chosen tool does not take (f_mode beside slugify) or an
     unknown f_zzz string, or bracket silent[]=false /
     silent[x]="0" beside a valid tool+f_<prop> really
     dispatched the official handler and rendered the result
     with the stated part dropped; form silent=0 / silent[]=0
     beside the same fields went through the same way, and a
     lone stated field or one beside a garbage tool fell into
     the generic errTool card with no stated answer. Refuse
     whole (400 red page badusepage266, tool not dispatched,
     trial window not consumed, no audit, nobody notified)
     after the trialAccess gate and before the loop200 guard,
     so an unknown plugin, a signed-out visitor and a viewer
     without entitlement leak nothing and keep their
     404/login/403 answers; known-field bracket keys and
     stated garbage values on tool/f_* stay errBadTrial200,
     the pipeline errTool/fieldInvalid/fieldRequired verdicts
     (a garbage tool beside only f_<prop> fields some tool of
     this plugin takes keeps errTool) and a clean run with a
     lone _csrf transport field are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. The pb buy component
     action=use twin and the /c/:token/act faces keep their
     own stated-field exposure, registered for a later round. */
  const form266 = ctx.form || {};
  const tools266 = (Array.isArray(entry.manifest?.contributions?.tools) ? entry.manifest.contributions.tools : [])
    .filter((x266) => x266 && typeof x266.name === 'string');
  const chosen266 = typeof form266.tool === 'string'
    ? tools266.find((x266) => x266.name === form266.tool) : null;
  const props266 = new Set();
  for (const tool266 of (chosen266 ? [chosen266] : tools266))
    for (const prop266 of Object.keys(tool266.parameters?.properties || {}))
      props266.add(`f_${prop266}`);
  if (Object.keys(form266).some((k266) => k266 !== '_csrf'
      && k266 !== 'tool' && !k266.startsWith('tool[')
      && !props266.has(k266)
      && !(k266.startsWith('f_') && (k266.includes('[')
        || typeof form266[k266] !== 'string')))) {
    return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadUsePage266)}</p><p class="mut small">badusepage266</p><p><a href="/market/${encodeURIComponent(r.id)}/use">${esc(t.use.useNow)}</a></p></div>` }));
  }
  if (badTrialForm200(ctx.form, true)) { /* loop200 */
    return ctx.html(400, trialPageHtml(ctx, r, entry, { error: pick('chat', ctx.lang).errBadTrial200 }));
  }
  const tools = (Array.isArray(entry.manifest?.contributions?.tools) ? entry.manifest.contributions.tools : [])
    .filter((x) => x && typeof x.name === 'string');
  const tool = tools.find((x) => x.name === String(ctx.form.tool || ''));
  if (!tool) return ctx.html(200, trialPageHtml(ctx, r, entry, { error: t.use.errTool }));
  if (!hitTrialWindow(ctx.user.id, r.id)) {
    return ctx.html(200, trialPageHtml(ctx, r, entry, { error: t.use.rateLimited }));
  }
  const parsed = parseTrialArgs(tool, ctx.form);
  if (parsed.error) {
    const fieldTitle = paramDisplayTitle(parsed.field, tool.parameters?.properties?.[parsed.field] || {}, ctx.lang);
    return ctx.html(200, trialPageHtml(ctx, r, entry, { error: t.use[parsed.error].replace('{field}', () => fieldTitle), values: parsed.values }));
  }
  const out = await dispatchTrial(ctx, entry, tool.name, parsed.args);
  return ctx.html(200, trialPageHtml(ctx, r, entry, { result: trialResultOf(tool.name, out), values: parsed.values }));
}

// NOWPayments leg for a plugin order (T-205): create the crypto order,
// then its hosted invoice. The buyer pays on the invoice page and the
// entitlement lands through the signed IPN -> markSubOrderPaidHosted ->
// the same confirmSubOrder gate as every other leg (plugin branch ->
// grantPluginEntitlement) — the in-chat purchase card's exact rail
// (market-purchase.js), now shared by the web pay page and the buy
// component. Callers gate on nowPaymentsEnabled BEFORE calling, and an
// invoice failure cancels the newborn order: no unpayable husks.
async function createPluginCryptoOrder(ctx, subject, pluginId) {
  const r = createPluginOrder(ctx.db, ctx.cfg, subject, { pluginId, channel: 'crypto' });
  if (!r.ok) return r;
  const inv = await createNowPaymentsInvoice(ctx.cfg, {
    orderNo: r.orderNo, amountUsd: r.amountUsd,
    callbackUrl: `https://${ctx.cfg.rootDomain}/webhooks/nowpayments`,
    description: `Bot Work plugin ${pluginId}`,
  }, ctx.fetchImpl);
  if (!inv.ok) {
    cancelSubOrder(ctx.db, r.orderNo, { actor: 'billing:crypto:web' });
    return { ok: false, error: 'invoice_failed' };
  }
  attachNowPaymentsInvoice(ctx.db, r.orderNo, { invoiceId: inv.invoiceId });
  return { ok: true, orderNo: r.orderNo, invoiceUrl: inv.invoiceUrl, invoiceId: inv.invoiceId };
}

function buyPage(ctx, id) {
  const t = pick('plugin', ctx.lang);
  const r = publishedPlugin(ctx.db, id);
  if (!r || !(Number(r.price_cents) > 0)) return { status: 404, html: page({ ...ctx, title: '404 · Bot Work', body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1>404</h1></div>` }) };
  const chains = Array.isArray(ctx.cfg.subPayAddresses) ? ctx.cfg.subPayAddresses : [];
  const chainBtns = chains.map((a) => `<form method="post" action="/market/${encodeURIComponent(r.id)}/order" style="margin-top:8px">
      <input type="hidden" name="channel" value="chain"><input type="hidden" name="chain" value="${esc(a.chain)}">
      <button class="btn" type="submit">${esc(a.chain)}${a.asset ? ` · ${esc(a.asset)}` : ''}</button></form>`).join('');
  /* loopcont1: the order route redirects failures here as ?error=…
     but this page never rendered it — a failed order looked exactly
     like a fresh buy page. One localized line, no internal codes. */
  const errBlock = ctx.query.error ? `<p style="color:#B3261E">${esc(ctx.query.error === 'badorder201' ? pick('chat', ctx.lang).errBadOrder201 : t.component.orderFailed)}</p>` : ''; /* loop201 */
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <p class="mut" style="margin:0 0 10px"><a href="/market/${encodeURIComponent(r.id)}">${esc(t.market.backToMarket)}</a></p>
    ${errBlock}
    <h1 style="font-size:26px;margin:0 0 8px">${esc(t.buy.buyTitle.replace('{name}', () => pluginDisplayName(r, ctx.lang)))}</h1>
    <p class="mut">${esc(t.buy.buyPrice.replace('{price}', priceText(t, Number(r.price_cents))))}</p>
    <p class="mut">${esc(t.buy.hostedNote)}</p>
    <form method="post" action="/market/${encodeURIComponent(r.id)}/order">
      <input type="hidden" name="channel" value="stars">
      <p><button class="btn primary" type="submit">${esc(t.buy.payStars)}</button></p>
    </form>
    ${nowPaymentsEnabled(ctx.cfg) ? `<form method="post" action="/market/${encodeURIComponent(r.id)}/order">
      <input type="hidden" name="channel" value="crypto">
      <p><button class="btn" type="submit">${esc(t.buy.payCrypto)}</button></p>
    </form>` : ''}
    ${chainBtns || `<p class="mut">${esc(t.buy.noChain)}</p>`}
  </div>`;
  return { status: 200, html: page({ ...ctx, title: `${t.buy.buyTitle.replace('{name}', () => pluginDisplayName(r, ctx.lang))} · Bot Work`, body }) };
}

function payPage(ctx, id) {
  const t = pick('plugin', ctx.lang);
  const r = publishedPlugin(ctx.db, id);
  const orderNo = String(ctx.query.no || '');
  const order = expireStaleSubOrder(ctx.db, getSubOrder(ctx.db, orderNo)); /* loopcont1 */
  const mine = order && ctx.user && resolveSubject(ctx.db, order.subject) === resolveSubject(ctx.db, siteSubject(ctx.user.id));
  if (!r || !order || !mine || order.kind !== 'plugin' || order.plugin_id !== r.id) {
    return { status: 404, html: page({ ...ctx, title: '404 · Bot Work', body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1>404</h1></div>` }) };
  }
  let inner = '';
  /* loopcont1: claim failures redirect here as ?error=tx and were
     never rendered — the buyer saw the same form, no reason. */
  const errBlock = ctx.query.error ? `<p style="color:#B3261E">${esc(ctx.query.error === 'badorder201' ? pick('chat', ctx.lang).errBadOrder201 : ctx.query.error === 'cancel150' ? t.buy.cancelNotDone150 : t.component.txFailed)}</p>` : ''; /* loop150, loop201 */
  if (order.status === 'cancelled' || order.status === 'expired') {
    /* loopcont1: a closed order still rendered its channel's pay
       link/address — a dead end that invited paying a dead order. */
    inner = `<p class="mut">${esc(t.buy.orderClosed)}</p>
      <p><a class="btn primary" href="/market/${encodeURIComponent(r.id)}/buy">${esc(t.buy.buyBtn)}</a></p>`;
  } else if (order.status === 'confirmed') {
    inner = `<p>${esc(t.buy.paidDone)}</p><p><a class="btn primary" href="/market/${encodeURIComponent(r.id)}">${esc(t.buy.backToPlugin)}</a></p>`;
  } else if (order.channel === 'stars') {
    /* loopcont1: Stars was the only leg with no cancel exit (crypto
       and chain both had one) — a mistaken Stars order blocked every
       other channel via the open-order dedupe, forever. */
    inner = `<p class="mut">${esc(t.buy.payStarsHint.replace('{stars}', String(order.amount_stars || '')))}</p>
      <p><a class="btn primary" href="https://t.me/${AI_BOT_USERNAME}?start=sub_${esc(order.order_no)}">${esc(t.buy.openBot)}</a></p>
      <p class="mut">${esc(t.buy.payWaiting)}</p>
      ${order.status === 'pending' ? `<form method="post" action="/market/${encodeURIComponent(r.id)}/pay/${esc(order.order_no)}/cancel" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.buy.cancelOrder)}" data-confirm-ok="${esc(t.buy.cancelOrder)}"><button class="btn" type="submit">${esc(t.buy.cancelOrder)}</button></form>` : ''}`;
  } else if (order.channel === 'crypto') {
    const invUrl = nowPaymentsInvoiceUrl(order.np_invoice_id);
    inner = `<p class="mut">${esc(t.buy.payCryptoHint)}</p>
      ${invUrl ? `<p><a class="btn primary" href="${esc(invUrl)}">${esc(t.buy.payCrypto)}</a></p>` : ''}
      <p class="mut">${esc(t.buy.payWaiting)}</p>
      <form method="post" action="/market/${encodeURIComponent(r.id)}/pay/${esc(order.order_no)}/cancel" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.buy.cancelOrder)}" data-confirm-ok="${esc(t.buy.cancelOrder)}"><button class="btn" type="submit">${esc(t.buy.cancelOrder)}</button></form>`;
  } else {
    inner = `<p class="mut">${esc(t.buy.payChainHint)}</p>
      <p>${esc(t.buy.payAddress)}: <code style="word-break:break-all">${esc(order.pay_address)}</code></p>
      <p>${esc(t.buy.payAmount)}: <code>${esc(fmtExact103(order.unique_amount_usd))}</code> · ${esc(t.buy.payMemo)}: <code>${esc(order.memo_code)}</code></p>
      ${order.status === 'claimed'
        ? `<p class="mut">${esc(t.buy.payClaimed)}</p>`
        : `<form method="post" action="/market/${encodeURIComponent(r.id)}/pay/${esc(order.order_no)}/claim">
            <div class="field"><label>${esc(t.buy.txLabel)}</label><input name="tx_hash" required maxlength="128" autocapitalize="off" spellcheck="false" autocomplete="off" style="width:100%"></div>
            <p><button class="btn primary" type="submit">${esc(t.buy.txSubmit)}</button></p></form>`}
      <form method="post" action="/market/${encodeURIComponent(r.id)}/pay/${esc(order.order_no)}/cancel" data-bw-confirm data-confirm-danger="1" data-confirm-title="${esc(t.buy.cancelOrder)}" data-confirm-ok="${esc(t.buy.cancelOrder)}"><button class="btn" type="submit">${esc(t.buy.cancelOrder)}</button></form>`;
  }
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <h1 style="font-size:26px;margin:0 0 8px">${esc(t.buy.payTitle)}</h1>
    <p class="mut">${esc(order.order_no)} · ${esc(pluginDisplayName(r, ctx.lang))} · ${esc(fmtUsd103(order.amount_usd))}</p>
    ${errBlock}
    ${inner}
  </div>`;
  return { status: 200, html: page({ ...ctx, title: `${t.buy.payTitle} · Bot Work`, body }) };
}

// Bundle distribution (design 4.3): free bundles are public; paid bundles
// need a live entitlement — either the buyer's session or a signed token
// whose subject still holds one.
export function bundleResponse(ctx, id) {
  const r = publishedPlugin(ctx.db, id);
  if (!r) return ctx.json(404, { error: 'not_found' });
  if (!r.manifest_json || !r.signature_json || Number(r.signature_verified) !== 1) {
    return ctx.json(503, { error: 'not_signed' });
  }
  const bundle = { manifest: jsonField(r.manifest_json, null), signature: jsonField(r.signature_json, null) };
  if (!bundle.manifest || !bundle.signature) return ctx.json(503, { error: 'not_signed' });
  if (!(Number(r.price_cents) > 0)) return ctx.json(200, bundle);
  // Narrow gate batch B (2026-11-22): the framework's hosted point-install
  // fetches a paid bundle as {bundleUrl}?entitled=1 — anonymously, seconds
  // after the signed-in owner started the install from the detail page.
  // That fetch is served ONLY while a live one-shot install grant exists
  // for this plugin (plugin-hosted.js), and serving consumes the grant;
  // the served bundle additionally carries the signed entitlement
  // assertion for the grant's bot, which is how the paid proof reaches
  // the framework's install record. No live grant -> fall through to the
  // ordinary session/token checks below (an anonymous caller gets the
  // same 403 as always; nothing here widens the anonymous surface).
  /* loopnight29: the grant is a machine credential — only the
     capability-path face (ctx.grantFetch, market-internal.js) or a
     loopback peer may consume it. On the public face anyone who knew
     a plugin id could poll ?entitled=1 during the 2-minute window
     and steal the paid bundle + entitlement assertion, also burning
     the owner's install. */
  const peer = String(ctx.req?.socket?.remoteAddress || '');
  const grantCaller = ctx.grantFetch === true || peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1';
  if (ctx.query.entitled === '1' && grantCaller) {
    const grant = consumeInstallGrant(ctx.db, r.id);
    if (grant) {
      const signed = signPluginEntitlement(ctx.cfg, grant.fw_bot_id, r.id);
      return ctx.json(200, signed ? { ...bundle, entitlement: signed } : bundle);
    }
  }
  let subject = null;
  if (ctx.user) subject = siteSubject(ctx.user.id);
  const tok = ctx.query.t;
  if (tok) {
    const v = verifyBundleToken(ctx.cfg, tok);
    if (!v.ok) return ctx.json(v.error === 'expired' ? 410 : 403, { error: v.error });
    if (v.payload.p !== r.id) return ctx.json(403, { error: 'invalid' });
    subject = v.payload.s;
  }
  if (!subject || !activeEntitlement(ctx.db, subject, r.id)) {
    return ctx.json(403, { error: 'not_entitled' });
  }
  return ctx.json(200, bundle);
}

// ---------- Batch 2: official L0 endpoints ----------

// Process-local abuse gates (design 2.3): fixed-window counters per IP and
// per license key, plus a bad-key lockout. In-process by design (single
// process deployment); restarts reset them, which the design states openly.
const ipWindows = new Map();
const keyWindows = new Map();
const badKeyLog = new Map();
function hitWindow(map, key, limit, now) {
  const w = map.get(key);
  if (!w || now - w.start >= 60000) {
    map.delete(key); map.set(key, { start: now, count: 1 });
    capMap(map, 10000, (x) => now - x.start >= 60000); // loopnight14: IP/key-keyed, was unbounded
    return true;
  }
  w.count += 1;
  return w.count <= limit;
}

const handlersByDb = new WeakMap();
function officialHandlers(ctx) {
  let h = handlersByDb.get(ctx.db);
  if (!h) {
    h = { ...createOfficialA({ ssrfFetch }), ...createOfficialB({ db: ctx.db, publicBase: publicBase(ctx.cfg) }) };
    handlersByDb.set(ctx.db, h);
  }
  return h;
}

const LICENSE_ERRORS = {
  missing: 'This plugin requires a license key. Buy it in the Bot Work plugin market, then paste the key into the plugin settings (license_key).',
  unknown: 'That license key was not recognized. Check the key from your market purchase and try again.',
  inactive: 'That license key is no longer active. If you believe this is a mistake, contact Bot Work support.',
  rate: 'Rate limit exceeded for this license key. Please slow down and try again shortly.',
};

async function officialToolCall(ctx, slug, tool) {
  const entry = OFFICIAL_BY_SLUG.get(slug);
  if (!entry) return ctx.json(404, { error: 'not_found' });
  // Official kill switch (design 4.4): a delisted official plugin's endpoint
  // stops serving even though the code still ships.
  const row = publishedPlugin(ctx.db, entry.manifest.id);
  if (!row) return ctx.json(404, { error: 'not_found' });
  const body = ctx.form && typeof ctx.form === 'object' ? ctx.form : {};
  if (body.hostCallResults !== undefined) {
    return ctx.json(200, { error: 'This plugin does not use host calls; hostCallResults are not accepted.' });
  }
  /* loop268: the official tool API face (loop267 registered
     it unguarded) -- this machine JSON face takes only
     arguments/settings/context at the top level (the handler
     reads body.arguments and body.settings below,
     endpointEntitlementVerdict reads body.context for the
     signed entitlement assertion, hostCallResults is refused
     just above, and no client in the tree sends this face
     more: the framework L0 call is {arguments, settings,
     context} in, {text}/{error} out, the route is CSRF-exempt
     in csrf.js as a server-to-server surface no browser form
     posts to, so not even a _csrf transport field belongs
     here), but any other stated field was swallowed and the
     tool really dispatched -- JSON silent=false/"0"/0/null/
     ["yes"]/{}/true, a stated publish=/notify=, a body userId
     naming another account, a stated amount/status, a
     garbage key, or bracket silent[]=false / silent[x]="0" /
     arguments[x]=... beside valid arguments ran the handler
     with the stated part dropped (free leg), and beside a
     valid license key / entitlement context on the paid leg
     the same; form silent=0 / silent[]=0 beside the same
     went through the same way, and a lone stated field or
     one beside a missing license key fell into the generic
     pipeline verdict with no stated answer. Refuse whole
     (400 badofficialpage268 + errBadOfficialPage268, handler
     never dispatched, no IP/key rate window or bad-key
     lockout budget consumed, no audit, nobody notified)
     after the slug/published-row gate and the
     hostCallResults verdict and before the rate windows, so
     an unknown/delisted slug keeps its 404 and leaks
     nothing; stated garbage values on arguments/settings/
     context themselves, the license/entitlement/rate
     verdicts for clean posts, and a clean
     {arguments, settings, context} call are unchanged.
     Non-object/malformed JSON bodies are folded to {} by
     readBody in server.js (outside this tree) and stay
     indistinguishable from empty. */
  if (Object.keys(body).some((k268) => k268 !== 'arguments'
      && k268 !== 'settings' && k268 !== 'context')) {
    return ctx.json(400, { error: 'badofficialpage268',
      message: pick('chat', ctx.lang).errBadOfficialPage268 });
  }
  const args = body.arguments && typeof body.arguments === 'object' && !Array.isArray(body.arguments) ? body.arguments : {}; /* loopnight29 */
  const settings = body.settings && typeof body.settings === 'object' && !Array.isArray(body.settings) ? body.settings : {};
  const ip = ctx.ip || ctx.req?.socket?.remoteAddress || 'unknown';
  const now = Date.now();
  if (!hitWindow(ipWindows, `${ip}|${entry.manifest.id}`, 60, now)) {
    return ctx.json(200, { error: 'Rate limit exceeded. Please slow down and try again shortly.' });
  }
  const paid = entry.priceCents > 0;
  if (paid) {
    // Narrow gate batch B (2026-11-22): a hosted call may carry a signed
    // entitlement assertion in its context (the framework attaches it to
    // paid L0 calls). A PRESENTED assertion decides alone — verified
    // against this plugin, this bot, and the bot owner's CURRENT
    // entitlement (a refund/revocation refuses here, not just at install
    // time); a broken or expired one is refused with no fall-back to the
    // license-key path. No assertion -> the license-key path below, byte
    // for byte as before.
    const verdict = endpointEntitlementVerdict(ctx.db, ctx.cfg, body, entry.manifest.id);
    if (verdict) {
      if (!verdict.ok) return ctx.json(200, { error: verdict.error });
      if (!hitWindow(keyWindows, verdict.rateKey, 120, now)) return ctx.json(200, { error: LICENSE_ERRORS.rate });
      const handler = officialHandlers(ctx)[slug];
      if (!handler) return ctx.json(404, { error: 'not_found' });
      const out = await handler(tool, args);
      return ctx.json(200, out && typeof out === 'object' ? out : { error: 'internal error' });
    }
    const lockKey = `${ip}|${entry.manifest.id}`;
    const lock = badKeyLog.get(lockKey);
    if (lock && lock.until > now) return ctx.json(200, { error: LICENSE_ERRORS.unknown });
    const key = typeof settings.license_key === 'string' ? settings.license_key.trim().slice(0, 512) : ''; /* loopnight29 */
    if (!key) return ctx.json(200, { error: LICENSE_ERRORS.missing });
    const ent = entitlementByKey(ctx.db, key);
    if (!ent || ent.plugin_id !== entry.manifest.id) {
      const rec = badKeyLog.get(lockKey) || { fails: 0, until: 0 };
      rec.fails += 1;
      if (rec.fails >= 10) { rec.until = now + 10 * 60000; rec.fails = 0; }
      badKeyLog.delete(lockKey); badKeyLog.set(lockKey, rec);
      capMap(badKeyLog, 10000, (r) => r.until <= now && r.fails === 0);
      return ctx.json(200, { error: LICENSE_ERRORS.unknown });
    }
    if (ent.status !== 'active') return ctx.json(200, { error: LICENSE_ERRORS.inactive });
    if (!hitWindow(keyWindows, key, 120, now)) return ctx.json(200, { error: LICENSE_ERRORS.rate });
  }
  const handler = officialHandlers(ctx)[slug];
  if (!handler) return ctx.json(404, { error: 'not_found' });
  const out = await handler(tool, args);
  return ctx.json(200, out && typeof out === 'object' ? out : { error: 'internal error' });
}

// ---------- Batch 2: developer submissions ----------

const SUBMIT_LIMITS = { pendingMax: 5, dailyMax: 10, intervalMs: 60000, bundleMax: 256 * 1024 };

async function fetchBundleText(urlText) {
  // Same rebinding discipline as ssrfFetch (audit fix 2026-11-22): every hop
  // is re-validated and re-resolved, the connection is pinned to the
  // validated addresses, and the size cap is enforced while streaming.
  // (Previously: one validation, then a bare fetch with silent redirect
  // following — the redirect targets were never re-checked at all.)
  let current = urlText;
  for (let hop = 0; ; hop++) {
    const u = await assertPublicHttpUrl(current);
    if (u.protocol !== 'https:') throw Object.assign(new Error('bundle URL must be https'), { code: 'bad_scheme' });
    const addresses = await resolvePublicAddresses(u.hostname);
    const res = await pinnedFetch(u, addresses, {
      timeoutMs: 5000,
      headers: {
        'user-agent': 'BotWork-PluginSubmit/1.0',
        'accept': 'application/json,text/plain,*/*',
        'accept-encoding': 'gzip, deflate, br',
      },
    });
    const loc = res.headers.location;
    if (res.statusCode >= 300 && res.statusCode < 400 && loc) {
      res.destroy();
      if (hop >= 5) throw Object.assign(new Error('too many redirects'), { code: 'too_many_redirects' });
      current = new URL(loc, u.href).href;
      continue;
    }
    return readResponseText(res, SUBMIT_LIMITS.bundleMax);
  }
}

// Shared submit/resubmit pipeline: parse + limits + screening + AI trigger.
// Returns { ok, submission } or { ok:false, error } with a user-facing code.
// Exported (T-176 batch 3): the conversation submit face in
// market-purchase.js runs THIS pipeline — one gate, one screening,
// one queue; the drawer never grows a second submission path.
/* loopcont22: submission attempts per user (all faces share this
   pipeline): bundle_url fetch + screening + AI-review trigger are
   platform-cost work, and the resubmit leg had no interval at all —
   a screening_failed row could loop fetch/screen/AI forever. */
const submitHits22 = new Map();
function submitRateOk22(userId, now = Date.now()) {
  const hits = (submitHits22.get(userId) || []).filter((t) => now - t < 60000);
  if (hits.length >= 10) { submitHits22.set(userId, hits); return false; }
  hits.push(now); submitHits22.set(userId, hits);
  if (submitHits22.size > 5000) {
    for (const [k, v] of submitHits22) if (!v.length || now - v[v.length - 1] >= 60000) submitHits22.delete(k);
  }
  return true;
}
export async function processSubmission(ctx, fields, existing) {
  const db = ctx.db;
  const userId = ctx.user.id;
  /* loop168: the submit form states publisher_name maxlength=120,
     contact 200 and bundle_url 500 (bundle JSON "…or" URL), but
     stated garbage was silently rewritten behind a created
     submission: publisher/contact were String()-coerced and
     truncated to the stated caps (an over-cap publisher whose
     first 120 chars matched the manifest passed the match check,
     JSON 123/true/["x"]/{} became stored text), a stated
     bundle_url beside bundle_json was dropped, an over-cap
     bundle_url was ignored or fetched past its stated cap, and
     bracket keys (publisher_name[]=x) were ignored. Stated
     garbage is now refused whole (bad_fields168, nothing
     submitted, no rate budget or bundle fetch spent on it);
     absent/empty/exact-cap fields and the required/mismatch/
     rate/limit paths are unchanged. Raw length is judged, as
     maxlength counts it. */
  /* loop169: stated bundle_json/pubkey_pem were String()-rewritten
     below ([bundleText]/[pem] unwrapped into a created submission,
     {} stored as "[object Object]" on the way to a vaguer error,
     bracket keys ignored). Stated non-string/bracket values for
     these two fields are refused whole (bad_fields169, nothing
     submitted); absent/empty strings keep the existing
     bundle_missing/bundle_not_json/pubkey_required paths. */
  const badFields169 = ['bundle_json', 'pubkey_pem'].some((fk) =>
    Object.keys(fields).some((k) => k.startsWith(fk + '['))
    || (fields[fk] !== undefined && typeof fields[fk] !== 'string'));
  if (badFields169) return { ok: false, error: 'bad_fields169' };
  const FIELDS168 = [['publisher_name', 120], ['contact', 200], ['bundle_url', 500]];
  const badFields168 = Object.keys(fields).some((k) => FIELDS168.some(([fk]) => k.startsWith(fk + '[')))
    || FIELDS168.some(([fk, cap]) => {
      const v = fields[fk];
      return v !== undefined && (typeof v !== 'string' || v.length > cap);
    })
    || (fields.bundle_json !== undefined && fields.bundle_json !== null
      && String(fields.bundle_json).trim() !== ''
      && typeof fields.bundle_url === 'string' && fields.bundle_url.trim() !== '');
  if (badFields168) return { ok: false, error: 'bad_fields168' };
  if (!submitRateOk22(userId)) return { ok: false, error: 'too_fast' }; /* loopcont22 */
  /* loopcont22: new-submission limits ran AFTER the bundle_url fetch
     — a capped-out account could still make the server fetch an
     arbitrary https URL on every attempt. Limits first. */
  if (!existing) {
    const now0 = Date.now();
    const pending0 = db.prepare(`SELECT COUNT(*) AS n FROM plugin_submissions WHERE user_id = ? AND status = 'pending_review'`).get(userId).n;
    if (pending0 >= SUBMIT_LIMITS.pendingMax) return { ok: false, error: 'too_many_pending' };
    const daily0 = db.prepare('SELECT COUNT(*) AS n FROM plugin_submissions WHERE user_id = ? AND created_at > ?').get(userId, now0 - 24 * 3600 * 1000).n;
    if (daily0 >= SUBMIT_LIMITS.dailyMax) return { ok: false, error: 'daily_limit' };
    const last0 = db.prepare('SELECT created_at FROM plugin_submissions WHERE user_id = ? ORDER BY id DESC').get(userId);
    if (last0 && now0 - Number(last0.created_at) < SUBMIT_LIMITS.intervalMs) return { ok: false, error: 'too_fast' };
  }
  let bundleText = String(fields.bundle_json || '');
  if (!bundleText && fields.bundle_url) {
    try { bundleText = await fetchBundleText(String(fields.bundle_url)); }
    catch (e) { return { ok: false, error: `bundle_fetch_failed:${e.code || 'unreachable'}` }; }
  }
  if (!bundleText || bundleText.length > SUBMIT_LIMITS.bundleMax) return { ok: false, error: 'bundle_missing_or_too_large' };
  let bundle;
  try { bundle = JSON.parse(bundleText); } catch { return { ok: false, error: 'bundle_not_json' }; }
  const manifest = bundle?.manifest;
  if (!manifest || typeof manifest !== 'object') return { ok: false, error: 'bundle_no_manifest' };
  const publisherName = fields.publisher_name || ''; /* loop168: stated value kept whole or refused above */
  const contact = fields.contact || '';
  if (!publisherName || !contact) return { ok: false, error: 'publisher_and_contact_required' };
  if (String(manifest.publisher || '') !== publisherName) return { ok: false, error: 'publisher_mismatch' };
  const pubkeyPem = String(fields.pubkey_pem || '');
  if (pubkeyPem.length > 8192) return { ok: false, error: 'pubkey_required' }; /* loopnight29 */
  if (!pubkeyPem.includes('BEGIN PUBLIC KEY')) return { ok: false, error: 'pubkey_required' };
  /* loopcont22: limits moved above the bundle fetch. */
  const screen = await screenBundle({ bundle, pubkeyPem },
    String(ctx.cfg?.pluginScreenProbeStub || '') === '1' ? { fetchFn: async () => ({ status: 200 }) } : {}); /* loopcont8 test stub only */
  // Ownership: a published row or another user's live submission for the same
  // (id, version) flags a conflict for the human (design 5.1) — a warning,
  // not a screening failure; the human decides.
  const items = [...screen.items];
  const publishedRow = db.prepare('SELECT signer_fingerprint FROM market_plugins WHERE id = ? AND version = ? AND review_status = \'published\'').get(String(manifest.id), String(manifest.version));
  const otherPending = db.prepare(`SELECT id FROM plugin_submissions WHERE plugin_id = ? AND version = ? AND status = 'pending_review' AND user_id != ? ${existing ? 'AND id != ?' : ''} ORDER BY id`)
    .get(...(existing ? [String(manifest.id), String(manifest.version), userId, existing.id] : [String(manifest.id), String(manifest.version), userId]));
  if ((publishedRow && publishedRow.signer_fingerprint !== screen.signerFingerprint) || otherPending) {
    items.push({ key: 'ownership', ok: false, level: 'warn', detail: 'ownership_conflict: this plugin id+version is already published or was submitted earlier by someone else; first claim wins, a human decides' });
  }
  const screeningJson = JSON.stringify({ verdict: screen.verdict, items, compatReasons: screen.compatReasons, screenedAt: Date.now() });
  const status = screen.verdict === 'pass' ? 'pending_review' : 'screening_failed';
  const now = Date.now();
  let row;
  if (existing) {
    db.prepare(`UPDATE plugin_submissions SET bundle_json = ?, signer_pubkey_pem = ?, signer_fingerprint = ?, publisher_name = ?, contact = ?,
      plugin_id = ?, version = ?, status = ?, screening_json = ?, ai_status = 'not_started', ai_opinion_json = '', human_note = '', revision = revision + 1, updated_at = ? WHERE id = ? AND user_id = ?`)
      .run(bundleText, pubkeyPem, screen.signerFingerprint, publisherName, contact, String(manifest.id), String(manifest.version), status, screeningJson, now, existing.id, userId);
    row = db.prepare('SELECT * FROM plugin_submissions WHERE id = ?').get(existing.id);
  } else {
    const info = db.prepare(`INSERT INTO plugin_submissions (user_id, plugin_id, version, bundle_json, signer_pubkey_pem, signer_fingerprint, publisher_name, contact, status, screening_json, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(userId, String(manifest.id), String(manifest.version), bundleText, pubkeyPem, screen.signerFingerprint, publisherName, contact, status, screeningJson, now, now);
    row = db.prepare('SELECT * FROM plugin_submissions WHERE id = ?').get(Number(info.lastInsertRowid));
  }
  audit(db, `user:${userId}`, existing ? 'plugin_submission_resubmitted' : 'plugin_submission_created', `${row.plugin_id}@${row.version} -> ${status} rev=${row.revision}`);
  if (status === 'pending_review') triggerAiReview(db, ctx.cfg, row);
  return { ok: true, submission: row };
}

function submitPage(ctx, errorCode = '') {
  const t = pick('plugin', ctx.lang);
  const errText = errorCode ? (t.submit.errors[errorCode.split(':')[0]] || t.submit.errors.unknown) : '';
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <p class="mut" style="margin:0 0 10px"><a href="/market">${esc(t.market.backToMarket)}</a> · <a href="/submit/mine">${esc(t.submit.mineLink)}</a></p>
    <h1 style="font-size:28px;margin:0 0 8px">${esc(t.submit.title)}</h1>
    <p class="mut">${esc(t.submit.intro)}</p>
    ${errText ? `<p class="alert err">${esc(errText)}</p>` : ''}
    <form method="post" action="/submit" data-bw-enter="next" data-bw-draft="plugin-submit@u${ctx.user.id}">
      <div class="field"><label>${esc(t.submit.bundleLabel)}</label><textarea name="bundle_json" rows="8" style="width:100%" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder='{"manifest": {...}, "signature": {...}}'></textarea></div>
      <div class="field"><label>${esc(t.submit.bundleUrlLabel)}</label><input name="bundle_url" maxlength="500" style="width:100%" inputmode="url" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="https://…/plugin.json"></div>
      <div class="field"><label>${esc(t.submit.pubkeyLabel)}</label><textarea name="pubkey_pem" rows="4" style="width:100%" autocapitalize="off" spellcheck="false" autocomplete="off" placeholder="-----BEGIN PUBLIC KEY-----"></textarea></div>
      <div class="field"><label>${esc(t.submit.publisherLabel)}</label><input name="publisher_name" required maxlength="120" style="width:100%"></div>
      <div class="field"><label>${esc(t.submit.contactLabel)}</label><input name="contact" required maxlength="200" style="width:100%" autocapitalize="off" spellcheck="false" autocomplete="off"></div>
      <p><button class="btn primary" type="submit">${esc(t.submit.submitBtn)}</button></p>
    </form>
  </div>`;
  return page({ ...ctx, title: `${t.submit.title} · Bot Work`, body });
}

function minePage(ctx) {
  const t = pick('plugin', ctx.lang);
  const rows = ctx.db.prepare('SELECT * FROM plugin_submissions WHERE user_id = ? ORDER BY id DESC LIMIT 100').all(ctx.user.id); /* loopnight29 */
  const cards = rows.map((s) => {
    const screening = jsonField(s.screening_json, {});
    const fails = Array.isArray(screening.items) ? screening.items.filter((i) => !i.ok) : [];
    const ai = jsonField(s.ai_opinion_json, null);
    return `<article class="mk-card">
      <h2>${esc(s.plugin_id)}@${esc(s.version)}</h2>
      <p class="mut">${esc(t.submit.statusLabel)}: ${esc(t.submit.status[s.status] || t.submit.statusUnknown)} · rev ${s.revision}</p>
      ${fails.length ? `<ul>${fails.map((i) => `<li>${esc(screenKeyLabel(t, i.key))} — ${esc(i.detail)}</li>`).join('')}</ul>` : ''}
      ${ai ? `<p class="mut">${esc(t.submit.aiLabel)}: ${esc(ai.recommendation || '')} — ${esc(ai.summary || '')}</p>` : ''}
      ${s.human_note ? `<p class="mut">${esc(t.submit.humanNoteLabel)}: ${esc(s.human_note)}</p>` : ''}
      ${(s.status === 'screening_failed' || s.status === 'changes_requested') ? `<form method="post" action="/submit/${s.id}/resubmit" data-bw-draft="plugin-submit@u${ctx.user.id}">
        <div class="field"><label>${esc(t.submit.bundleLabel)}</label><textarea name="bundle_json" rows="6" style="width:100%" autocapitalize="off" spellcheck="false" autocomplete="off"></textarea></div>
        <div class="field"><label>${esc(t.submit.pubkeyLabel)}</label><textarea name="pubkey_pem" rows="3" style="width:100%" autocapitalize="off" spellcheck="false" autocomplete="off">${esc(s.signer_pubkey_pem)}</textarea></div>
        <input type="hidden" name="publisher_name" value="${esc(s.publisher_name)}">
        <input type="hidden" name="contact" value="${esc(s.contact)}">
        <p><button class="btn" type="submit">${esc(t.submit.resubmitBtn)}</button></p></form>` : ''}
    </article>`;
  }).join('');
  const body = `${MARKET_CSS}
  <div class="narrow" style="padding:34px 20px 60px">
    <p class="mut" style="margin:0 0 10px"><a href="/market">${esc(t.market.backToMarket)}</a> · <a href="/submit">${esc(t.submit.title)}</a></p>
    <h1 style="font-size:28px;margin:0 0 8px">${esc(t.submit.mineTitle)}</h1>
    ${ctx.query.error === 'resubmit150' ? `<div class="alert err">${esc(t.submit.resubmitNotDone150)}</div>` : ''}
    ${rows.length ? `<div class="mk-grid">${cards}</div>` : `<p class="mut">${esc(t.submit.mineEmpty)}</p>`}
  </div>`;
  return page({ ...ctx, title: `${t.submit.mineTitle} · Bot Work`, body });
}

// ---------- Web component: approval card ----------

const COMPONENT_CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

function componentShell(ctx, lang, inner) {
  ctx.res.setHeader('Content-Security-Policy', COMPONENT_CSP);
  /* loopnight82: approval/buy component guessed from the OS alone
     and stamped the internal lang code (tw/zh) as <html lang>.
     Explicit bw_theme cookie wins, system only when absent;
     htmlLang maps to zh-TW/zh-CN like every chrome page. */
  const pref82 = ctx.cookies && ctx.cookies.bw_theme;
  const theme82 = pref82 === 'ink' ? 'dark' : pref82 === 'light' ? 'light' : 'system';
  const tc82 = theme82 === 'dark' ? '<meta name="theme-color" content="#101010">'
    : theme82 === 'light' ? '<meta name="theme-color" content="#F3F3F3">'
    : '<meta name="theme-color" media="(prefers-color-scheme: light)" content="#F3F3F3"><meta name="theme-color" media="(prefers-color-scheme: dark)" content="#101010">';
  return `<!DOCTYPE html>
<html lang="${htmlLang(lang)}"${langDir(lang) === 'rtl' ? ' dir="rtl"' : ''} data-theme="${theme82}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="format-detection" content="telephone=no, date=no, address=no, email=no">
${tc82}
<title>Bot Work</title>
<style>
  html{ -webkit-text-size-adjust:100%; text-size-adjust:100%; } /* loopnight83 */
  :root{ color-scheme:light; --bg:#F3F3F3; --card:#FFFFFF; --ink:#181818; --mut:#565656; --rowb:#676767; --summary:#FCFCFC; --line:#DCDCDC; --focus:#1C1C1C; --prim-bg:#1C1C1C; --prim-ink:#FFFFFF; }
  html[data-theme="dark"]{ color-scheme:dark; --bg:#101010; --card:#1D1D1D; --ink:#EEEEEE; --mut:#C2C2C2; --rowb:#A8A8A8; --summary:#121212; --line:#2C2C2C; --focus:#EFEFEF; --prim-bg:#EFEFEF; --prim-ink:#101010; }
  @media (prefers-color-scheme: dark){
    html[data-theme="system"]{ color-scheme:dark; --bg:#101010; --card:#1D1D1D; --ink:#EEEEEE; --mut:#C2C2C2; --rowb:#A8A8A8; --summary:#121212; --line:#2C2C2C; --focus:#EFEFEF; --prim-bg:#EFEFEF; --prim-ink:#101010; }
  }
  body{ font-family:"Avenir Next","Segoe UI",system-ui,-apple-system,"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif; margin:0; background:var(--bg); color:var(--ink); }
  main{ max-width:520px; margin:0 auto; padding:28px calc(18px + env(safe-area-inset-right,0px)) calc(48px + env(safe-area-inset-bottom,0px)) calc(18px + env(safe-area-inset-left,0px)); }
  .card{ background:var(--card); border:1px solid var(--line); border-radius:20px; padding:20px; }
  h1{ font-size:20px; margin:0 0 6px; }
  .mut{ color:var(--mut); font-size:14px; }
  .row{ margin:12px 0; }
  .row b{ display:block; font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:var(--rowb); margin-bottom:3px; }
  .summary{ white-space:pre-wrap; word-break:break-word; background:var(--summary); border-radius:12px; padding:12px; font-size:14.5px; }
  .actions{ display:flex; gap:10px; margin-top:18px; }
  .actions form{ flex:1; display:flex; }
  button{ flex:1; font:inherit; font-size:15.5px; font-weight:650; border-radius:999px; padding:12px 10px; cursor:pointer; border:1px solid var(--line); background:var(--card); color:var(--ink); transition:background-color 200ms ease,transform 120ms ease; }
  button:active{ transform:translateY(1px); }
  button:focus-visible{ outline:2px solid var(--focus); outline-offset:2px; }
  button.primary{ background:var(--prim-bg); border-color:var(--prim-bg); color:var(--prim-ink); }
  @media print{ html[data-theme]{ color-scheme:light; --bg:#FFFFFF; --card:#FFFFFF; --ink:#181818; --mut:#565656; --rowb:#676767; --summary:#FCFCFC; --line:#DCDCDC; --prim-bg:#1C1C1C; --prim-ink:#FFFFFF; } .actions{ display:none; } }
</style>
</head>
<body><main>${inner}</main></body>
</html>`;
}

function componentTerminal(ctx, lang, text) {
  const inner = `<div class="card"><p style="font-size:16px;margin:4px 0">${esc(text)}</p></div>`;
  return componentShell(ctx, lang, inner);
}

function loadComponentRow(db, jti) {
  return db.prepare('SELECT * FROM component_links WHERE jti=?').get(jti) || null;
}

// loop130: row lifecycle shapes fail closed. Minted rows always carry
// expires_at = the token exp and used_at NULL, but legacy/default rows
// (expires_at 0 = token-exp-only, preserved) and any malformed stored
// shape must not fail open: a non-numeric expires_at (text/blob that
// INTEGER affinity could not convert) previously compared false
// against Date.now() and the row lived on the token alone, and a
// used_at of 0/'' rendered a live approval form whose decide could
// never consume (the UPDATE gates on used_at IS NULL) — a dead-end
// form. Any non-NULL used_at is used; garbage expiry is expired.
function componentRowExpired130(row, nowMs = Date.now()) {
  const exp = row?.expires_at;
  if (exp == null || exp === 0) return false; // legacy: token exp only
  if (typeof exp !== 'number' || !Number.isFinite(exp)) return true;
  return nowMs > exp;
}

// The page must never promise a later expiry than the token enforces.
function componentRowExpiryDisplay130(row, tokenExp) {
  const exp = row?.expires_at;
  return (typeof exp === 'number' && Number.isFinite(exp) && exp > 0)
    ? Math.min(exp, tokenExp) : tokenExp;
}

async function componentPage(ctx, token) {
  const v = verifyComponentToken(ctx.cfg, token);
  if (!v.ok) {
    const lang = 'en';
    const t = pick('plugin', lang);
    return { status: v.error === 'expired' ? 410 : 404, html: componentTerminal(ctx, lang, v.error === 'expired' ? t.component.expired : t.component.invalid) };
  }
  // Kind dispatch (design section 3): each page asserts the kind it
  // serves — a 'pb' token never renders the approval card and an 'ap'
  // token never renders the buy page.
  if (v.payload.k === COMPONENT_KIND_PLUGIN_BUY) return buyComponentPage(ctx, token, v.payload);
  if (v.payload.k === COMPONENT_KIND_PLUGIN_MARKET) return marketComponentPage(ctx, token, v.payload);
  const row = loadComponentRow(ctx.db, v.payload.j);
  if (!row || row.kind !== 'ap') {
    const t = pick('plugin', 'en');
    return { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) };
  }
  const lang = row.lang || 'en';
  const t = pick('plugin', lang);
  if (row.used_at != null) return { status: 410, html: componentTerminal(ctx, lang, t.component.used) }; /* loop130 */
  if (componentRowExpired130(row)) return { status: 410, html: componentTerminal(ctx, lang, t.component.expired) }; /* loop130 */
  const expDate = new Date(componentRowExpiryDisplay130(row, v.payload.exp)); /* loop130 */
  const expText = bwUtcText(expDate.getTime()); /* loopnight88: labelled UTC, was bare ISO+Z */
  // When the row carries plugin context (plugin_id set and the named
  // tool belongs to that official plugin), the action line shows the
  // tool's localized human title through the shared fallback chain;
  // anything else keeps the stored string (it is the gateway's own
  // human summary context, not a market surface).
  let toolLabel = row.tool || '';
  const apEntry = row.plugin_id ? OFFICIAL_BY_ID.get(row.plugin_id) : null;
  if (apEntry) {
    const apTools = Array.isArray(apEntry.manifest?.contributions?.tools) ? apEntry.manifest.contributions.tools : [];
    const apTool = apTools.find((x) => x && x.name === row.tool);
    if (apTool) toolLabel = toolTitleOrGeneric(apTool, lang, t);
  }
  // Machine-id fallback (dual-review round, 2026-11-22): an unresolved
  // tool reference whose stored form is a snake_case machine id shows
  // the generic human label, never the raw id and never an empty cell.
  if (!toolLabel || isMachineId(toolLabel)) toolLabel = t.use.toolGeneric;
  toolLabel = cleanDisplayName(toolLabel, 200); /* loopnight29 */
  const inner = `<div class="card">
    <h1>${esc(t.component.title)}</h1>
    <p class="mut">${esc(t.component.intro)}</p>
    <div class="row"><b>${esc(t.component.tool)}</b><span>${esc(toolLabel)}</span></div>
    <div class="row"><div class="summary">${esc(stripBidiControls(String(row.summary || ''), 4000))}</div></div>
    ${row.effect ? `<div class="row"><b>${esc(t.component.effect)}</b><span>${esc(stripBidiControls(String(row.effect), 1000))}</span></div>` : ''}
    <p class="mut">${esc(t.component.expires.replace('{time}', expText))}</p>
    <div class="actions">
      <form method="post" action="/c/${encodeURIComponent(token)}/decide">
        <input type="hidden" name="decision" value="reject">
        <input type="hidden" name="confirm" value="${esc(componentConfirmValue(ctx.cfg, row.jti, 'reject'))}">
        <button type="submit">${esc(t.component.reject)}</button>
      </form>
      <form method="post" action="/c/${encodeURIComponent(token)}/decide">
        <input type="hidden" name="decision" value="approve">
        <input type="hidden" name="confirm" value="${esc(componentConfirmValue(ctx.cfg, row.jti, 'approve'))}">
        <button type="submit" class="primary">${esc(t.component.approve)}</button>
      </form>
    </div>
  </div>`;
  return { status: 200, html: componentShell(ctx, lang, inner) };
}

async function componentDecide(ctx, token) {
  const v = verifyComponentToken(ctx.cfg, token);
  if (!v.ok) {
    const t = pick('plugin', 'en');
    return { status: v.error === 'expired' ? 410 : 404, html: componentTerminal(ctx, 'en', v.error === 'expired' ? t.component.expired : t.component.invalid) };
  }
  // The decide face serves approval components only: a 'pb' token
  // presented here is a kind mix-up and is refused outright.
  if (v.payload.k !== 'ap') {
    const t = pick('plugin', 'en');
    return { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) };
  }
  const row = loadComponentRow(ctx.db, v.payload.j);
  if (!row || row.kind !== 'ap') {
    const t = pick('plugin', 'en');
    return { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) };
  }
  const lang = row.lang || 'en';
  const t = pick('plugin', lang);
  if (row.used_at != null) return { status: 410, html: componentTerminal(ctx, lang, t.component.used) }; /* loop130 */
  if (componentRowExpired130(row)) return { status: 410, html: componentTerminal(ctx, lang, t.component.expired) }; /* loop130 */
  /* loop265: the approval decide page face (loop199 guarded
     stated garbage on decision/confirm itself below) -- this
     face takes only decision/confirm (the componentPage
     approve/reject forms POST exactly those two hidden inputs
     plus the injected _csrf transport field, and no other
     client in the tree sends this face more), but any other
     stated field was swallowed and the decision really went
     through -- JSON silent=false/"0"/0/null/["yes"]/{}/true,
     a stated publish=/notify=, a body userId naming another
     account, a stated amount/status, or bracket
     silent[]=false / silent[x]="0" beside a valid
     decision+confirm really consumed the single-use link
     (used_at written) and relayed the approve/reject to the
     gateway with the stated part dropped; form silent=0 /
     silent[]=0 beside the same fields went through the same
     way, and a lone stated field or one beside a garbage
     decision / bad confirm fell into the generic invalid
     card with no stated answer. Refuse whole (400 red page
     baddecidepage265, link not consumed, nothing relayed,
     no audit, nobody notified) after the token/kind/row/
     lifecycle gate and before the loop199 guard, so an
     invalid/wrong-kind/used/expired link leaks nothing and
     keeps its terminal card; known-field bracket keys and
     stated garbage values stay baddecide199, the pipeline
     invalid verdicts and a clean decision with a lone
     _csrf transport field are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form265 = ctx.form || {};
  if (Object.keys(form265).some((k265) => k265 !== '_csrf'
      && k265 !== 'decision' && k265 !== 'confirm'
      && !k265.startsWith('decision[')
      && !k265.startsWith('confirm['))) {
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(pick('chat', lang).errBadDecidePage265)}</p><p class="mut small">baddecidepage265</p><p><a href="/c/${encodeURIComponent(token)}">${esc(t.component.title)}</a></p></div>`) };
  }
  /* loop199: loop198 refused stated garbage on the pb buy act
     face, but the ap decide face still swallowed it -- bracket
     keys (decision[]=x / confirm[]=x / decision[x]=y) beside a
     valid approve/reject were ignored while the link was really
     consumed (used_at written) and the decision really relayed
     to the gateway, and stated non-string decision/confirm
     (["approve"], null, 123, {}, true) fell into the generic
     invalid card unnamed. Refuse whole (baddecide199 red card,
     link not consumed, nothing relayed) after the token/kind/
     row/lifecycle gate and before the decision/confirm check;
     valid form/JSON strings, garbage strings, absent fields,
     used/expired links and wrong-kind/invalid tokens are
     unchanged. The client always sends form strings
     decision+confirm. */
  const form199 = ctx.form || {};
  if (['decision', 'confirm'].some((fk199) =>
        Object.keys(form199).some((k199) => k199.startsWith(fk199 + '['))
        || (form199[fk199] !== undefined && typeof form199[fk199] !== 'string'))) {
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(pick('chat', lang).errBadDecide199)}</p></div>`) };
  }
  const decision = ctx.form.decision === 'approve' ? 'approve' : (ctx.form.decision === 'reject' ? 'reject' : null);
  if (!decision || !verifyComponentConfirm(ctx.cfg, row.jti, decision, ctx.form.confirm)) {
    return { status: 400, html: componentTerminal(ctx, lang, t.component.invalid) };
  }
  // Single-use: consume the link row first; only the consumer relays a
  // decision, and a failed relay never revives the link. loop130: the
  // consume UPDATE rechecks kind and expiry atomically (the checks
  // above are classification only — a row expiring or changing kind
  // between check and consume must not relay), with the same legacy
  // expires_at 0/null token-only carve-out and the same boundary
  // (expires_at == now still decides, matching the pre-check).
  // typeof() guards the text/blob shapes SQLite would otherwise sort
  // above every integer. The digest is computed before consuming, of
  // the same string form the page displayed.
  const summaryDigest130 = createHash('sha256').update(String(row.summary ?? ''), 'utf8').digest('hex');
  const now130 = Date.now();
  const upd = ctx.db.prepare(`UPDATE component_links SET used_at=? WHERE jti=? AND kind='ap' AND used_at IS NULL
    AND (expires_at IS NULL OR expires_at=0 OR (typeof(expires_at) IN ('integer','real') AND expires_at>=?))`)
    .run(now130, row.jti, now130);
  if (!upd.changes) {
    const again = loadComponentRow(ctx.db, row.jti);
    if (!again || again.kind !== 'ap') return { status: 404, html: componentTerminal(ctx, lang, t.component.invalid) };
    if (again.used_at == null && componentRowExpired130(again)) return { status: 410, html: componentTerminal(ctx, lang, t.component.expired) };
    return { status: 410, html: componentTerminal(ctx, lang, t.component.used) };
  }
  const res = await gatewayCall(ctx.cfg, 'ai', 'POST', '/internal/component-decision', {
    uid: row.uid, interruptId: row.interrupt_id, sessionId: row.session_id, decision, jti: row.jti,
    // The gateway re-checks this digest against the live pending item before
    // resuming: the summary the user saw must be the summary that gets
    // decided (design section 4.4, Fable review F1).
    summaryDigest: summaryDigest130,
  });
  if (res && res.status === 200) {
    return { status: 200, html: componentTerminal(ctx, lang, decision === 'approve' ? t.component.doneApproved : t.component.doneRejected) };
  }
  if (res && res.status === 409) {
    return { status: 200, html: componentTerminal(ctx, lang, t.component.already) };
  }
  if (res && (res.status === 403 || res.status === 404)) {
    return { status: 200, html: componentTerminal(ctx, lang, t.component.invalid) };
  }
  return { status: 502, html: componentTerminal(ctx, lang, t.component.failed) };
}

// ---------- Web component: plugin buy page (kind='pb') ----------
//
// The in-chat paid component (design sections 4.6/4.7): one zero-script
// page under the same componentShell + COMPONENT_CSP that walks the
// viewer through login -> order -> payment -> use. Deliberate
// asymmetries with the 'ap' card: the row is NOT single-use (used_at
// never gates; the lifecycle is expires_at only), there is no receipt
// back to the gateway (orders/entitlements in this DB are the only
// facts), and the entitlement subject is always the CURRENT VIEWER's
// site subject — never the uid the link was minted for, so a forwarded
// link shows the opener their own purchase state. Every state-changing
// POST additionally needs the per-action confirm value that only the
// rendered page carries (HMAC over jti+action).

const PLAIN_INPUT_STYLE = 'width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:9px 11px;border:1px solid #DCDCDC;border-radius:10px;background:#FCFCFC;color:inherit';

// Zero-script variant of trialField: enums become a radio group and
// booleans a checkbox (the .mk-dd dropdown and .mk-sw switch need
// scripts this shell forbids; a native <select> stays banned). Field
// names and submitted values match trialField exactly, so the shared
// parseTrialArgs consumes both variants unchanged — an unchecked
// checkbox submits nothing, which the shaping already reads as false.
function trialFieldPlain(prop, spec, value, lang = 'en') {
  const name = `f_${prop}`;
  const req = spec.required ? ' *' : '';
  const title = paramDisplayTitle(prop, spec, lang);
  const label = `${esc(title)}${req}`;
  const help = paramDisplayHelp(spec, lang);
  const helpHtml = help ? `<p class="mut" style="margin:2px 0 6px;font-size:13px">${esc(help)}</p>` : '';
  if (Array.isArray(spec.enum) && spec.enum.length) {
    const cur = spec.enum.includes(value) ? value : (spec.enum.includes(spec.default) ? spec.default : spec.enum[0]);
    const opts = spec.enum.map((v) => `<label style="display:block;margin:5px 0"><input type="radio" name="${name}" value="${esc(v)}"${v === cur ? ' checked' : ''}> ${esc(enumDisplayLabel(spec, v, lang))}</label>`).join('');
    return `<div class="row"><b>${label}</b>${opts}${helpHtml}</div>`;
  }
  if (spec.type === 'boolean') {
    const on = value === 'true' || value === true;
    return `<div class="row"><label><input type="checkbox" name="${name}" value="true"${on ? ' checked' : ''}> ${label}</label>${helpHtml}</div>`;
  }
  if (spec.type === 'number' || spec.type === 'integer') {
    return `<div class="row"><b>${label}</b><input name="${name}" type="number" inputmode="${spec.type === 'integer' ? 'numeric' : 'decimal'}" step="${spec.type === 'integer' ? '1' : 'any'}" autocomplete="off" value="${esc(value ?? '')}" style="${PLAIN_INPUT_STYLE}"${spec.required ? ' required' : ''}>${helpHtml}</div>`;
  }
  if (prop === 'text' || (spec.maxLength || 0) > 200) {
    return `<div class="row"><b>${label}</b><textarea name="${name}" rows="4" style="${PLAIN_INPUT_STYLE}"${spec.required ? ' required' : ''}>${esc(value ?? '')}</textarea>${helpHtml}</div>`;
  }
  return `<div class="row"><b>${label}</b><input name="${name}" type="${spec.format === 'email' ? 'email' : (spec.format === 'uri' || spec.format === 'url') ? 'url' : 'text'}" autocomplete="${spec.format === 'email' ? 'email' : 'off'}" autocapitalize="off" spellcheck="false" value="${esc(value ?? '')}" style="${PLAIN_INPUT_STYLE}"${spec.required ? ' required' : ''}>${helpHtml}</div>`;
}

// Load + lifecycle-check a 'pb' row. Returns { row, lang, t } or
// { terminal: { status, html } } when the link itself is dead.
function loadBuyComponent(ctx, payload) {
  const row = loadComponentRow(ctx.db, payload.j);
  if (!row || row.kind !== COMPONENT_KIND_PLUGIN_BUY) {
    const t = pick('plugin', 'en');
    return { terminal: { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) } };
  }
  const lang = row.lang || 'en';
  const t = pick('plugin', lang);
  if (componentRowExpired130(row)) { /* loop130 */
    return { terminal: { status: 410, html: componentTerminal(ctx, lang, t.component.expired) } };
  }
  return { row, lang, t };
}

function buyActForm(ctx, token, jti, action, inner, extra = '') {
  return `<form method="post" action="/c/${encodeURIComponent(token)}/act">
    <input type="hidden" name="action" value="${esc(action)}">
    <input type="hidden" name="confirm" value="${esc(componentConfirmValue(ctx.cfg, jti, action))}">
    ${extra}${inner}</form>`;
}

function buyComponentPage(ctx, token, payload, state = {}) {
  const got = loadBuyComponent(ctx, payload);
  if (got.terminal) return got.terminal;
  const { row, lang, t } = got;
  const pluginId = row.plugin_id || '';
  const r = publishedPlugin(ctx.db, pluginId);
  // Terminal content states: delisted, or turned free since the link
  // was minted (a free plugin needs no purchase; its trial page is
  // one click away).
  if (!r) return { status: 200, html: componentTerminal(ctx, lang, t.component.notAvailable) };
  if (!(Number(r.price_cents) > 0)) {
    const inner = `<div class="card"><h1>${esc(pluginDisplayName(r, lang))}</h1>
      <p>${esc(t.component.goneFree)}</p>
      <p><a href="/market/${encodeURIComponent(r.id)}/use">${esc(t.use.useNow)}</a></p></div>`;
    return { status: 200, html: componentShell(ctx, lang, inner) };
  }
  const head = `<h1>${esc(pluginDisplayName(r, lang))}</h1>
    <p class="mut">${esc(priceText(t, Number(r.price_cents) || 0))} · ${esc(t.market.by.replace('{publisher}', () => r.publisher))}</p>
    <p>${esc(pluginDisplayDesc(r, lang))}</p>`;
  const errBlock = state.error ? `<p style="color:#B3261E">${esc(state.error)}</p>` : '';
  if (!ctx.user) {
    const root = String(ctx.cfg?.rootDomain || 'botswork.me').toLowerCase();
    const loginUrl = `https://auth.${root}/?next=${encodeURIComponent(componentLinkUrl(ctx.cfg, token))}`;
    const inner = `<div class="card">${head}
      <p class="mut">${esc(t.component.buyIntro)}</p>
      <p class="mut">${esc(t.buy.loginToBuy)}</p>
      <div class="actions"><a href="${esc(loginUrl)}" style="flex:1;text-align:center;font-size:15.5px;font-weight:650;border-radius:999px;padding:12px 10px;border:1px solid #1C1C1C;background:#1C1C1C;color:#FFFFFF;text-decoration:none">${esc(t.component.loginBtn)}</a></div>
    </div>`;
    return { status: 200, html: componentShell(ctx, lang, inner) };
  }
  const subject = siteSubject(ctx.user.id);
  const ent = activeEntitlement(ctx.db, subject, r.id);
  if (ent) return { status: 200, html: componentShell(ctx, lang, buyUseHtml(ctx, token, row, r, ent, state)) };
  const open = openPluginOrder(ctx.db, subject, r.id);
  let inner;
  if (open) {
    inner = `<div class="card">${head}${errBlock}${buyPayHtml(ctx, token, row, r, open)}</div>`;
  } else {
    const chains = Array.isArray(ctx.cfg.subPayAddresses) ? ctx.cfg.subPayAddresses : [];
    const chainForms = chains.map((a) => buyActForm(ctx, token, row.jti, 'order',
      `<button type="submit">${esc(a.chain)}${a.asset ? ` · ${esc(a.asset)}` : ''}</button>`,
      `<input type="hidden" name="channel" value="chain"><input type="hidden" name="chain" value="${esc(a.chain)}">`)).join('');
    inner = `<div class="card">${head}${errBlock}
      <p class="mut">${esc(t.component.buyIntro)}</p>
      <div class="actions">${buyActForm(ctx, token, row.jti, 'order',
        `<button type="submit" class="primary">${esc(t.buy.payStars)}</button>`,
        `<input type="hidden" name="channel" value="stars">`)}</div>
      ${nowPaymentsEnabled(ctx.cfg) ? `<div class="actions">${buyActForm(ctx, token, row.jti, 'order',
        `<button type="submit">${esc(t.buy.payCrypto)}</button>`,
        `<input type="hidden" name="channel" value="crypto">`)}</div>` : ''}
      ${chainForms ? `<div class="actions">${chainForms}</div>` : `<p class="mut">${esc(t.buy.noChain)}</p>`}
    </div>`;
  }
  return { status: 200, html: componentShell(ctx, lang, inner) };
}

// Payment state: the viewer's own open order, same fields and rails
// as payPage (Stars deep link, or chain address/amount/memo + the tx
// claim form + cancel).
function buyPayHtml(ctx, token, row, r, order) {
  const t = pick('plugin', row.lang || 'en');
  const checkForm = `<div class="actions"><form method="get" action="/c/${encodeURIComponent(token)}"><button type="submit">${esc(t.component.checkStatus)}</button></form></div>`;
  if (order.channel === 'stars') {
    /* loopcont1: same missing cancel exit as payPage's Stars leg. */
    return `<p class="mut">${esc(t.buy.payStarsHint.replace('{stars}', String(order.amount_stars || '')))}</p>
      <p class="mut">${esc(order.order_no)}</p>
      <div class="actions"><a href="https://t.me/${AI_BOT_USERNAME}?start=sub_${esc(order.order_no)}" style="flex:1;text-align:center;font-size:15.5px;font-weight:650;border-radius:999px;padding:12px 10px;border:1px solid #1C1C1C;background:#1C1C1C;color:#FFFFFF;text-decoration:none">${esc(t.buy.openBot)}</a></div>
      <p class="mut">${esc(t.buy.payWaiting)}</p>
      ${order.status === 'pending' ? `<div class="actions">${buyActForm(ctx, token, row.jti, 'cancel',
        `<button type="submit">${esc(t.buy.cancelOrder)}</button>`,
        `<input type="hidden" name="order_no" value="${esc(order.order_no)}">`)}</div>` : ''}
      ${checkForm}`;
  }
  if (order.channel === 'crypto') {
    const invUrl = nowPaymentsInvoiceUrl(order.np_invoice_id);
    return `<p class="mut">${esc(t.buy.payCryptoHint)}</p>
      <p class="mut">${esc(order.order_no)}</p>
      ${invUrl ? `<div class="actions"><a href="${esc(invUrl)}" style="flex:1;text-align:center;font-size:15.5px;font-weight:650;border-radius:999px;padding:12px 10px;border:1px solid #1C1C1C;background:#1C1C1C;color:#FFFFFF;text-decoration:none">${esc(t.buy.payCrypto)}</a></div>` : ''}
      <p class="mut">${esc(t.buy.payWaiting)}</p>
      <div class="actions">${buyActForm(ctx, token, row.jti, 'cancel',
        `<button type="submit">${esc(t.buy.cancelOrder)}</button>`,
        `<input type="hidden" name="order_no" value="${esc(order.order_no)}">`)}</div>
      ${checkForm}`;
  }
  const claimed = order.status === 'claimed';
  return `<p class="mut">${esc(t.buy.payChainHint)}</p>
    <p class="mut">${esc(order.order_no)}</p>
    <div class="row"><b>${esc(t.buy.payAddress)}</b><span style="word-break:break-all">${esc(order.pay_address)}</span></div>
    <div class="row"><b>${esc(t.buy.payAmount)}</b><span>${esc(fmtExact103(order.unique_amount_usd))}</span></div>
    <div class="row"><b>${esc(t.buy.payMemo)}</b><span>${esc(order.memo_code)}</span></div>
    ${claimed ? `<p class="mut">${esc(t.buy.payClaimed)}</p>` : `
    <div class="actions">${buyActForm(ctx, token, row.jti, 'claim',
      `<button type="submit" class="primary">${esc(t.buy.txSubmit)}</button>`,
      `<input type="hidden" name="order_no" value="${esc(order.order_no)}"><div class="row"><b>${esc(t.buy.txLabel)}</b><input name="tx_hash" required maxlength="128" autocapitalize="off" spellcheck="false" autocomplete="off" style="${PLAIN_INPUT_STYLE}"></div>`)}</div>
    <div class="actions">${buyActForm(ctx, token, row.jti, 'cancel',
      `<button type="submit">${esc(t.buy.cancelOrder)}</button>`,
      `<input type="hidden" name="order_no" value="${esc(order.order_no)}">`)}</div>`}
    ${checkForm}`;
}

// Use state: the viewer owns the plugin. Web trial form (official
// plugins only — the same surface /market/<id>/use serves), the
// license key for the in-bot settings, and the entitled bundle link
// the user can hand back to the assistant to finish installing.
function buyUseHtml(ctx, token, row, r, ent, state = {}) {
  const lang = row.lang || 'en';
  const t = pick('plugin', lang);
  const entry = OFFICIAL_BY_ID.get(r.id);
  let trial = '';
  if (entry) {
    const tools = (Array.isArray(entry.manifest?.contributions?.tools) ? entry.manifest.contributions.tools : [])
      .filter((x) => x && typeof x.name === 'string');
    const values = state.values || {};
    trial = tools.map((tool) => {
      const props = tool.parameters?.properties || {};
      const required = new Set(Array.isArray(tool.parameters?.required) ? tool.parameters.required : []);
      const fields = Object.entries(props).map(([prop, spec]) => trialFieldPlain(prop, { ...(spec || {}), required: required.has(prop) }, values[`${tool.name}.${prop}`], lang)).join('');
      let result = '';
      if (state.result && state.result.tool === tool.name) {
        result = state.result.error
          ? `<p style="color:#B3261E">${esc(localizeHandlerError(t, state.result.error))}</p>`
          : `<div class="row"><b>${esc(t.use.resultT)}</b><div class="summary">${esc(state.result.text)}</div></div>`;
      }
      const desc = toolDisplayDesc(tool, lang);
      return `<div class="row"><b>${esc(toolTitleOrGeneric(tool, lang, t))}</b>${desc ? `<p class="mut" style="margin:2px 0 8px">${esc(desc)}</p>` : ''}
        ${buyActForm(ctx, token, row.jti, 'use', `<button type="submit" class="primary">${esc(t.use.runBtn)}</button>`,
          `<input type="hidden" name="tool" value="${esc(tool.name)}">${fields}`)}${result}</div>`;
    }).join('');
  }
  const minted = signBundleToken(ctx.cfg, { pluginId: r.id, subject: siteSubject(ctx.user.id) });
  const bundleBlock = minted
    ? `<div class="row"><b>${esc(t.component.giveAiLink)}</b><span style="word-break:break-all">${esc(`${publicBase(ctx.cfg)}/api/plugins/${encodeURIComponent(r.id)}/bundle?t=${minted.token}`)}</span></div>`
    : '';
  // Chat-first layout (i18n batch, fix item 3): the owned state's
  // primary area is the same "use it in the chat" deep link as the
  // /use page; the manual forms drop into a collapsed <details>
  // (opened when a run just came back, so its result stays visible).
  const name = pluginDisplayName(r, lang);
  const chatBlock = `<div class="row"><b>${esc(t.use.chatCtaTitle)}</b>
    <p class="mut" style="margin:2px 0 8px">${esc(t.use.chatCtaNote)}</p>
    <div class="actions"><a href="${esc(chatUseHref(ctx, name, lang))}" style="flex:1;text-align:center;font-size:15.5px;font-weight:650;border-radius:999px;padding:12px 10px;border:1px solid #1C1C1C;background:#1C1C1C;color:#FFFFFF;text-decoration:none">${esc(t.use.chatCtaBtn.replace('{name}', () => name))}</a></div></div>`;
  const manual = trial
    ? `<details${state.result || state.error ? ' open' : ''}><summary style="cursor:pointer;font-weight:700;margin:14px 0 4px">${esc(t.use.manualTitle)}</summary>${trial}</details>`
    : '';
  return `<div class="card">
    <h1>${esc(name)}</h1>
    <p class="mut">${esc(t.buy.ownedTitle)}</p>
    <p>${esc(t.component.useHereNote)}</p>
    ${chatBlock}
    ${state.error ? `<p style="color:#B3261E">${esc(state.error)}</p>` : ''}
    ${manual}
    <div class="row"><b>${esc(t.buy.licenseLabel)}</b><span style="word-break:break-all">${esc(ent.license_key)}</span></div>
    <p class="mut">${esc(t.component.botKeyNote)}</p>
    ${bundleBlock}
  </div>`;
}

async function buyComponentAct(ctx, token) {
  const v = verifyComponentToken(ctx.cfg, token);
  if (!v.ok) {
    const t = pick('plugin', 'en');
    return { status: v.error === 'expired' ? 410 : 404, html: componentTerminal(ctx, 'en', v.error === 'expired' ? t.component.expired : t.component.invalid) };
  }
  // The act face serves buy components only: an 'ap' token here is a
  // kind mix-up and is refused outright.
  if (v.payload.k !== COMPONENT_KIND_PLUGIN_BUY) {
    const t = pick('plugin', 'en');
    return { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) };
  }
  const got = loadBuyComponent(ctx, v.payload);
  if (got.terminal) return got.terminal;
  const { row, lang, t } = got;
  /* loop267: the component act page face (loop198 guarded
     stated garbage on the known pb fields below, loop200 on
     the use leg's f_* itself) -- per action this face takes
     only order: action/confirm/channel (+chain on the chain
     leg), claim: action/confirm/order_no/tx_hash, cancel:
     action/confirm/order_no, use: action/confirm/tool plus
     the chosen tool's f_<prop> fields (each buyActForm POSTs
     exactly those hidden inputs, plus the injected _csrf
     transport field, and no other client in the tree sends
     this face more), but any other stated field was
     swallowed and the action really went through -- JSON
     silent=false/"0"/0/null/["yes"]/{}/true, a stated
     publish=/notify=, a body userId naming another account,
     a stated amount/status, a string field of another
     action (tool/tx_hash/order_no beside order, channel
     beside claim/cancel/use, tx_hash beside cancel, chain
     beside a stars/crypto/absent-channel order), an
     f_<prop> the chosen tool does not take or an unknown
     f_zzz string beside use, or bracket silent[]=false /
     silent[x]="0" beside a valid action+confirm really
     minted/cancelled/claimed an order or dispatched the
     trial handler with the stated part dropped; form
     silent=0 / silent[]=0 beside the same fields went
     through the same way, and a lone stated field or one
     beside a garbage action fell into the generic invalid
     card with no stated answer. Refuse whole (400 red page
     badactpage267, no order minted/cancelled/claimed, no
     trial dispatched or window consumed, link row not
     consumed, no audit, nobody notified) after the token/
     kind/row/lifecycle gate and before the loop198 guard,
     so an invalid/wrong-kind/expired link leaks nothing
     and keeps its terminal card; known-field bracket keys
     and stated garbage values stay errBadBuyAct198 (and
     errBadTrial200 on the use leg's f_*), the pipeline
     invalid/orderFailed/txFailed/errTool verdicts (a
     garbage action beside only fields some action takes,
     a garbage tool beside only f_<prop> fields some tool
     of this plugin takes), signed-out and no-entitlement
     answers for clean posts, and a clean action with a
     lone _csrf transport field are unchanged. Non-object/
     malformed JSON bodies are folded to {} by readBody in
     server.js (outside this tree) and stay
     indistinguishable from empty. */
  const form267 = ctx.form || {};
  const act267 = typeof form267.action === 'string' ? form267.action : '';
  const allow267 = new Set(['_csrf', 'action', 'confirm']);
  const entry267 = OFFICIAL_BY_ID.get(row.plugin_id || '');
  const tools267 = (Array.isArray(entry267?.manifest?.contributions?.tools)
    ? entry267.manifest.contributions.tools : [])
    .filter((x267) => x267 && typeof x267.name === 'string');
  const addUse267 = () => {
    allow267.add('tool');
    const chosen267 = typeof form267.tool === 'string'
      ? tools267.find((x267) => x267.name === form267.tool) : null;
    for (const tool267 of (chosen267 ? [chosen267] : tools267))
      for (const prop267 of Object.keys(tool267.parameters?.properties || {}))
        allow267.add(`f_${prop267}`);
  };
  if (act267 === 'order') {
    allow267.add('channel');
    if (form267.channel === 'chain') allow267.add('chain');
  } else if (act267 === 'claim') {
    allow267.add('order_no'); allow267.add('tx_hash');
  } else if (act267 === 'cancel') {
    allow267.add('order_no');
  } else if (act267 === 'use') {
    addUse267();
  } else {
    allow267.add('channel'); allow267.add('chain');
    allow267.add('order_no'); allow267.add('tx_hash');
    addUse267();
  }
  const known267 = ['action', 'confirm', 'channel', 'chain', 'order_no', 'tx_hash', 'tool'];
  if (Object.keys(form267).some((k267) => !allow267.has(k267)
      && !known267.some((fk267) => k267.startsWith(fk267 + '[')
        || (k267 === fk267 && typeof form267[k267] !== 'string'))
      && !(act267 === 'use' && k267.startsWith('f_')
        && (k267.includes('[') || typeof form267[k267] !== 'string')))) {
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(pick('chat', lang).errBadActPage267)}</p><p class="mut small">badactpage267</p><p><a href="/c/${encodeURIComponent(token)}">${esc(t.component.title)}</a></p></div>`) };
  }
  /* loop198: loop187 refused stated garbage on the pm market act
     face, but the pb buy act face still coerced it -- action
     ["order"], channel ["stars"] and chain ["TRC20"] were
     String()-folded and really minted pending plugin orders,
     channel null/false/0 defaulted to stars and minted, order_no
     ["<no>"] really cancelled/claimed the named order and tx_hash
     ["<hash>"] / a 16-digit number really claimed it; bracket
     keys (action[]=x / channel[]=x / confirm[]=x / chain[]=x /
     order_no[]=x / tx_hash[]=x / tool[]=x) beside valid values
     and stated garbage in fields the chosen action ignores
     (tool/tx_hash/order_no beside a valid order) were swallowed
     while the write went through, and other stated
     null/true/{}/123 shapes fell into the generic invalid /
     order-failed cards. Refuse whole (badbuyact198 red card, no
     order minted, cancelled or claimed, no trial dispatched)
     after the token/row gate and before any coercion or confirm
     check; valid form/JSON strings, absent channel (stars),
     garbage strings (invalid/orderFailed), unknown order (404),
     use without entitlement (403) and signed-out valid posts
     (login state) are unchanged. The client always sends form
     strings action/confirm plus channel/chain, order_no/tx_hash
     or tool per action. */
  const form198 = ctx.form || {};
  if (['action', 'confirm', 'channel', 'chain', 'order_no', 'tx_hash', 'tool'].some((fk198) =>
        Object.keys(form198).some((k198) => k198.startsWith(fk198 + '['))
        || (form198[fk198] !== undefined && typeof form198[fk198] !== 'string'))) {
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(pick('chat', lang).errBadBuyAct198)}</p></div>`) };
  }
  const action = String(ctx.form.action || '');
  if (!['order', 'claim', 'cancel', 'use'].includes(action)
    || !verifyComponentConfirm(ctx.cfg, row.jti, action, ctx.form.confirm)) {
    return { status: 400, html: componentTerminal(ctx, lang, t.component.invalid) };
  }
  // Every action needs the viewer's own signed-in session; signed-out
  // posts just get the login state back.
  if (!ctx.user) return buyComponentPage(ctx, token, v.payload);
  const pluginId = row.plugin_id || '';
  const r = publishedPlugin(ctx.db, pluginId);
  if (!r || !(Number(r.price_cents) > 0)) return buyComponentPage(ctx, token, v.payload);
  const subject = siteSubject(ctx.user.id);
  const render = (state) => buyComponentPage(ctx, token, v.payload, state);

  if (action === 'order') {
    if (activeEntitlement(ctx.db, subject, r.id)) return render({});
    // Idempotent short-circuit (dual-review, 2026-11-21): the confirm
    // value is static for the token's lifetime, so a replayed /
    // double-clicked / back-resubmitted order form must NOT mint a
    // second order — an existing open order just re-renders the
    // payment state, exactly as the GET state machine presents it.
    // (Two live orders would let the user pay twice for what lands as
    // one idempotent entitlement.)
    if (openPluginOrder(ctx.db, subject, r.id)) return render({});
    const channel = String(ctx.form.channel || 'stars');
    if (channel === 'crypto') {
      // NOWPayments leg (T-205): same rail as the pay page — order +
      // invoice now, entitlement when the signed IPN lands.
      if (!nowPaymentsEnabled(ctx.cfg)) return render({ error: t.component.orderFailed });
      const res = await createPluginCryptoOrder(ctx, subject, r.id);
      if (!res.ok) return render({ error: t.component.orderFailed });
      return render({});
    }
    const res = createPluginOrder(ctx.db, ctx.cfg, subject, {
      pluginId: r.id,
      channel,
      chain: String(ctx.form.chain || ''),
    });
    if (!res.ok) return render({ error: t.component.orderFailed });
    return render({});
  }
  if (action === 'claim' || action === 'cancel') {
    const orderNo = String(ctx.form.order_no || '');
    const order = getSubOrder(ctx.db, orderNo);
    // Ownership, payPage's `mine` discipline: the order must belong to
    // the viewer's resolved subject and to THIS component's plugin —
    // anything else is answered like a nonexistent order.
    const mine = order && order.kind === 'plugin' && order.plugin_id === r.id
      && resolveSubject(ctx.db, order.subject) === resolveSubject(ctx.db, subject);
    if (!mine) return { status: 404, html: componentTerminal(ctx, lang, t.component.invalid) };
    if (action === 'claim') {
      const res = claimSubOrderTx(ctx.db, orderNo, { txHash: String(ctx.form.tx_hash || ''), subject });
      if (!res.ok) return render({ error: t.component.txFailed });
    } else {
      /* loop151: component cancel discarded cancelSubOrder's verdict
         (loop150 fixed the pay-page twin) — a closed/paid order
         re-rendered exactly like a cancelled one. Say it did not
         cancel; success path unchanged. */
      const res151 = cancelSubOrder(ctx.db, orderNo, { subject, actor: `user:${ctx.user.id}` });
      if (!res151.ok) return render({ error: t.buy.cancelNotDone150 });
    }
    return render({});
  }
  // action === 'use': the trial gate, equivalent to trialAccess on the
  // /use page — published official row, signed in (checked above), and
  // an active entitlement for the VIEWER's subject. No entitlement is
  // a flat 403: no form, no dispatch, whatever the request claims.
  const entry = OFFICIAL_BY_ID.get(r.id);
  if (!entry) return { status: 403, html: componentTerminal(ctx, lang, t.component.notAvailable) };
  if (!activeEntitlement(ctx.db, subject, r.id)) {
    return { status: 403, html: componentTerminal(ctx, lang, t.use.needBuy) };
  }
  // Tool resolution BEFORE the rate-limit window, in useSubmit's
  // exact order (dual-review, 2026-11-21): a bogus tool name answers
  // errTool without consuming the viewer's trial window.
  const tools = (Array.isArray(entry.manifest?.contributions?.tools) ? entry.manifest.contributions.tools : [])
    .filter((x) => x && typeof x.name === 'string');
  const tool = tools.find((x) => x.name === String(ctx.form.tool || ''));
  if (!tool) return render({ error: t.use.errTool });
  if (badTrialForm200(ctx.form, false)) { /* loop200 */
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(pick('chat', lang).errBadTrial200)}</p></div>`) };
  }
  if (!hitTrialWindow(ctx.user.id, r.id)) return render({ error: t.use.rateLimited });
  const parsed = parseTrialArgs(tool, ctx.form);
  if (parsed.error) {
    const fieldTitle = paramDisplayTitle(parsed.field, tool.parameters?.properties?.[parsed.field] || {}, lang);
    return render({ error: t.use[parsed.error].replace('{field}', () => fieldTitle), values: parsed.values });
  }
  const out = await dispatchTrial(ctx, entry, tool.name, parsed.args);
  return render({ result: trialResultOf(tool.name, out), values: parsed.values });
}

// ---------- Web component: plugin market page (kind='pm') ----------
//
// T-176 batch 3: the TG AI bot's /plugins command opens this page —
// the rich market surface Telegram cannot render natively (the TG
// message itself carries only the open button). Zero-script, same
// componentShell + COMPONENT_CSP as the 'ap'/'pb' pages. The page
// acts as the CURRENT VIEWER (the 'pb' precedent: a forwarded link
// shows the opener their own bots and install state — the row's uid
// is provenance from minting, never an identity the page trusts).
// Rows and the install gate split mirror the chat drawer's
// (marketDrawerRow's refusal order: official, tier, host, paid);
// every action still runs through runMarketBotAction, so nothing
// here can widen a gate. Like 'pb' rows, a 'pm' row is not
// single-use — browsing is multi-step, the lifecycle is expires_at
// only, and each state-changing POST needs the per-action confirm
// value bound to jti + action + plugin + bot.

function loadMarketComponent(ctx, payload) {
  const row = loadComponentRow(ctx.db, payload.j);
  if (!row || row.kind !== COMPONENT_KIND_PLUGIN_MARKET) {
    const t = pick('plugin', 'en');
    return { terminal: { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) } };
  }
  const lang = row.lang || 'en';
  const t = pick('plugin', lang);
  if (componentRowExpired130(row)) { /* loop130 */
    return { terminal: { status: 410, html: componentTerminal(ctx, lang, t.component.expired) } };
  }
  return { row, lang, t };
}

function marketActForm(ctx, token, jti, action, pluginId, botLocalId, label, primary = false) {
  return `<form method="post" action="/c/${encodeURIComponent(token)}/act" style="display:inline">
    <input type="hidden" name="action" value="${esc(action)}">
    <input type="hidden" name="pluginId" value="${esc(pluginId)}">
    <input type="hidden" name="bot" value="${esc(botLocalId)}">
    <input type="hidden" name="confirm" value="${esc(componentConfirmValue(ctx.cfg, jti, `${action}:${pluginId}:${botLocalId}`))}">
    <button type="submit"${primary ? ' class="primary"' : ''}>${esc(label)}</button></form>`;
}

async function marketComponentPage(ctx, token, payload, state = {}) {
  const got = loadMarketComponent(ctx, payload);
  if (got.terminal) return got.terminal;
  const { row, lang, t } = got;
  const H = t.hosted;
  if (!ctx.user) {
    const root = String(ctx.cfg?.rootDomain || 'botswork.me').toLowerCase();
    const loginUrl = `https://auth.${root}/?next=${encodeURIComponent(componentLinkUrl(ctx.cfg, token))}`;
    const inner = `<div class="card">
      <h1>${esc(t.market.title)}</h1>
      <p class="mut">${esc(t.component.marketIntro)}</p>
      <p class="mut">${esc(t.component.loginToManage)}</p>
      <div class="actions"><a href="${esc(loginUrl)}" style="flex:1;text-align:center;font-size:15.5px;font-weight:650;border-radius:999px;padding:12px 10px;border:1px solid #1C1C1C;background:#1C1C1C;color:#FFFFFF;text-decoration:none">${esc(t.component.loginBtn)}</a></div>
    </div>`;
    return { status: 200, html: componentShell(ctx, lang, inner) };
  }
  const bots = await listUserBots(ctx.db, ctx.cfg, ctx.user.id);
  const chosen = bots.find((b) => b.localBotId === String(ctx.query.bot || '')) || bots[0] || null;
  const flash = state.flash ? (H.msg[state.flash] || H.msg.failed) : '';
  const flashHtml = flash ? `<p style="color:#1B7A43">${esc(flash)}</p>` : '';
  if (!chosen) {
    const chatHref = ctx.links && ctx.links.chat ? ctx.links.chat : '/';
    const inner = `<div class="card">
      <h1>${esc(t.market.title)}</h1>
      ${flashHtml}
      <p class="mut">${esc(H.noBot)}</p>
      <p><a href="${esc(chatHref)}">${esc(H.createBot)}</a></p>
    </div>`;
    return { status: 200, html: componentShell(ctx, lang, inner) };
  }
  const botLinks = bots.length > 1
    ? `<p class="mut">${bots.map((b) => b.localBotId === chosen.localBotId
      ? `<b>${esc(b.name || H.botFallback)}</b>`
      : `<a href="/c/${encodeURIComponent(token)}?bot=${encodeURIComponent(b.localBotId)}">${esc(b.name || H.botFallback)}</a>`).join(' · ')}</p>`
    : '';
  const cards = publishedPlugins(ctx.db).map((r) => {
    const name = pluginDisplayName(r, lang);
    const cents = Number(r.price_cents) || 0;
    const led = ledgerRow(ctx.db, ctx.user.id, chosen.fwBotId, r.id);
    const st = led ? String(led.state || '') : '';
    // The drawer's gate split, same refusal order (official, tier,
    // host range, entitlement): display only — the action core
    // re-judges everything when a form is actually posted.
    let block = null;
    if (!isOfficialRow(ctx.cfg, r)) block = 'blockOfficial';
    else if (String(r.runtime_tier || '') !== 'L0') block = 'blockTier';
    else if (!hostRangeSatisfied(r.host_range)) block = 'blockHost';
    else if (cents > 0 && !activeEntitlement(ctx.db, siteSubject(ctx.user.id), r.id)) block = 'paid';
    const stateLine = st === 'installed' ? H.stateInstalled : st === 'disabled' ? H.stateDisabled : H.stateNone;
    let actions = '';
    if (st === 'installed') {
      actions = marketActForm(ctx, token, row.jti, 'disable', r.id, chosen.localBotId, H.disableBtn)
        + marketActForm(ctx, token, row.jti, 'uninstall', r.id, chosen.localBotId, H.uninstallBtn);
    } else if (st === 'disabled') {
      actions = marketActForm(ctx, token, row.jti, 'enable', r.id, chosen.localBotId, H.enableBtn, true)
        + marketActForm(ctx, token, row.jti, 'uninstall', r.id, chosen.localBotId, H.uninstallBtn);
    } else if (block === 'paid') {
      actions = marketActForm(ctx, token, row.jti, 'buy', r.id, chosen.localBotId, t.buy.buyBtn, true);
    } else if (block) {
      actions = `<p class="mut">${esc(t.component[block])}</p>`;
    } else {
      actions = marketActForm(ctx, token, row.jti, 'install', r.id, chosen.localBotId, H.installBtn, true);
    }
    return `<div class="card" style="margin-top:14px">
      <h1 style="font-size:17px">${esc(name)}</h1>
      <p class="mut">${esc(priceText(t, cents))} · ${esc(t.market.by.replace('{publisher}', () => r.publisher || ''))} · ${esc(stateLine)}</p>
      <div class="actions">${actions}</div>
    </div>`;
  }).join('');
  const expDate = new Date(componentRowExpiryDisplay130(row, payload.exp)); /* loop130 */
  const expText = bwUtcText(expDate.getTime()); /* loopnight88 */
  const inner = `<div class="card">
      <h1>${esc(t.market.title)}</h1>
      <p class="mut">${esc(t.component.marketIntro)}</p>
      ${botLinks}
      ${flashHtml}
      <p class="mut">${esc(t.component.expires.replace('{time}', expText))}</p>
    </div>${cards}`;
  return { status: 200, html: componentShell(ctx, lang, inner) };
}

async function marketComponentAct(ctx, token) {
  const v = verifyComponentToken(ctx.cfg, token);
  if (!v.ok) {
    const t = pick('plugin', 'en');
    return { status: v.error === 'expired' ? 410 : 404, html: componentTerminal(ctx, 'en', v.error === 'expired' ? t.component.expired : t.component.invalid) };
  }
  if (v.payload.k !== COMPONENT_KIND_PLUGIN_MARKET) {
    const t = pick('plugin', 'en');
    return { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) };
  }
  const got = loadMarketComponent(ctx, v.payload);
  if (got.terminal) return got.terminal;
  const { row, lang, t } = got;
  /* loop267: the pm leg of the component act page face
     (loop187 guarded stated garbage on action/pluginId/
     bot/confirm itself below) -- every pm action (install/
     uninstall/disable/enable/buy) takes only action/
     pluginId/bot/confirm (each marketActForm POSTs exactly
     those four hidden inputs, plus the injected _csrf
     transport field, and no other client in the tree sends
     this face more), but any other stated field was
     swallowed and the action really went through -- JSON
     silent=false/"0"/0/null/["yes"]/{}/true, a stated
     publish=/notify=, a body userId naming another account,
     a stated amount/status, a pb-leg field (channel/chain/
     order_no/tx_hash/tool/f_<prop>) or bracket
     silent[]=false / silent[x]="0" beside a valid
     action+pluginId+bot+confirm really installed/
     uninstalled/disabled/enabled through the framework or
     minted the pb buy link with the stated part dropped;
     form silent=0 / silent[]=0 beside the same fields went
     through the same way, and a lone stated field or one
     beside a garbage action fell into the generic invalid
     card with no stated answer. Refuse whole (400 red page
     badactpage267, framework never called, ledger
     untouched, no buy link minted, link row not consumed,
     no audit, nobody notified) after the token/kind/row/
     lifecycle gate and before the loop187 guard, so an
     invalid/wrong-kind/expired link leaks nothing and
     keeps its terminal card; known-field bracket keys and
     stated garbage values stay errBadMarketAct187, the
     pipeline invalid/failed verdicts, signed-out answers
     for clean posts, and a clean action with a lone _csrf
     transport field are unchanged. Non-object/malformed
     JSON bodies are folded to {} by readBody in server.js
     (outside this tree) and stay indistinguishable from
     empty. */
  const form267pm = ctx.form || {};
  if (Object.keys(form267pm).some((k267pm) => k267pm !== '_csrf'
      && k267pm !== 'action' && k267pm !== 'pluginId'
      && k267pm !== 'bot' && k267pm !== 'confirm'
      && !k267pm.startsWith('action[')
      && !k267pm.startsWith('pluginId[')
      && !k267pm.startsWith('bot[')
      && !k267pm.startsWith('confirm['))) {
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(pick('chat', lang).errBadActPage267)}</p><p class="mut small">badactpage267</p><p><a href="/c/${encodeURIComponent(token)}">${esc(t.component.title)}</a></p></div>`) };
  }
  /* loop187: stated non-string action/pluginId/bot were String()-
     coerced (JSON ["install"]/["p"]/["b"] folded to the real values,
     confirm bound to the coerced string) and really installed /
     uninstalled behind the success flash; bracket keys (action[]=x
     beside a valid action, confirm[]=x beside a valid confirm) were
     ignored while the write went through, and stated null/true/{}/123
     fell into the generic invalid card. Refuse whole before any
     coercion, confirm check, framework call or ledger write
     (errBadMarketAct187 red card); valid form strings, garbage
     strings (invalid), unknown bot and signed-out are unchanged.
     The client always sends form strings action/pluginId/bot/confirm. */
  const form187 = ctx.form || {};
  if (['action', 'pluginId', 'bot', 'confirm'].some((fk187) =>
        Object.keys(form187).some((k187) => k187.startsWith(fk187 + '['))
        || (form187[fk187] !== undefined && typeof form187[fk187] !== 'string'))) {
    return { status: 400, html: componentShell(ctx, lang,
      `<div class="card"><p style="color:#B3261E;font-size:16px;margin:4px 0">${esc(t.component.errBadMarketAct187)}</p></div>`) };
  }
  const action = String(ctx.form.action || '');
  const pluginId = String(ctx.form.pluginId || '');
  const botLocalId = String(ctx.form.bot || '');
  if (!['install', 'uninstall', 'disable', 'enable', 'buy'].includes(action)
    || !verifyComponentConfirm(ctx.cfg, row.jti, `${action}:${pluginId}:${botLocalId}`, ctx.form.confirm)) {
    return { status: 400, html: componentTerminal(ctx, lang, t.component.invalid) };
  }
  // Every action needs the viewer's own signed-in session; a
  // signed-out post just gets the login state back (the 'pb' shape).
  if (!ctx.user) return marketComponentPage(ctx, token, v.payload);
  if (action === 'buy') {
    // Hand over to the one buy page (kind 'pb'): it re-reads the
    // price from the row itself and walks login -> order -> pay.
    // The market page never takes money directly.
    const r = publishedPlugin(ctx.db, pluginId);
    if (!r || !(Number(r.price_cents) > 0)) return marketComponentPage(ctx, token, v.payload);
    const jti = randomUUID();
    const signed = signComponentToken(ctx.cfg, { jti, kind: COMPONENT_KIND_PLUGIN_BUY });
    if (!signed) return { status: 503, html: componentTerminal(ctx, lang, t.component.invalid) };
    ctx.db.prepare(`INSERT INTO component_links (jti, kind, uid, interrupt_id, session_id, chat_id, tool, summary, effect, tier, lang, expires_at, used_at, created_at, plugin_id)
      VALUES (?, 'pb', ?, '', ?, ?, '', '', '', '', ?, ?, NULL, ?, ?)`)
      .run(jti, String(ctx.user.id),
        String(row.session_id || ''), String(row.chat_id || ''),
        lang, signed.expiresAt, Date.now(), r.id);
    const buyUrl = componentLinkUrl(ctx.cfg, signed.token);
    const inner = `<div class="card">
      <h1>${esc(t.buy.buyTitle.replace('{name}', () => pluginDisplayName(r, lang)))}</h1>
      <p class="mut">${esc(t.component.buyIntro)}</p>
      <div class="actions"><a href="${esc(buyUrl)}" style="flex:1;text-align:center;font-size:15.5px;font-weight:650;border-radius:999px;padding:12px 10px;border:1px solid #1C1C1C;background:#1C1C1C;color:#FFFFFF;text-decoration:none">${esc(t.buy.continuePay)}</a></div>
    </div>`;
    return { status: 200, html: componentShell(ctx, lang, inner) };
  }
  const botRow = ctx.db.prepare('SELECT fw_bot_id FROM hosted_bots WHERE user_id = ? AND local_bot_id = ?')
    .get(ctx.user.id, botLocalId);
  if (!botRow) return marketComponentPage(ctx, token, v.payload, { flash: 'failed' });
  const { code } = await runMarketBotAction(ctx.db, ctx.cfg, ctx.user, pluginId, { fwBotId: botRow.fw_bot_id, action });
  return marketComponentPage(ctx, token, v.payload, { flash: code });
}

// The /act dispatcher: one route, per-kind assertion (the decide
// face's discipline) — a token only ever reaches its own kind's act.
async function componentAct(ctx, token) {
  const v = verifyComponentToken(ctx.cfg, token);
  if (!v.ok) {
    const t = pick('plugin', 'en');
    return { status: v.error === 'expired' ? 410 : 404, html: componentTerminal(ctx, 'en', v.error === 'expired' ? t.component.expired : t.component.invalid) };
  }
  if (v.payload.k === COMPONENT_KIND_PLUGIN_BUY) return buyComponentAct(ctx, token);
  if (v.payload.k === COMPONENT_KIND_PLUGIN_MARKET) return marketComponentAct(ctx, token);
  const t = pick('plugin', 'en');
  return { status: 404, html: componentTerminal(ctx, 'en', t.component.invalid) };
}

export const pluginRoutes = [
  ['GET', /^\/$/, async (ctx) => ctx.html(200, await marketPage(ctx))],
  ['GET', /^\/market$/, async (ctx) => ctx.html(200, await marketPage(ctx))],
  ['GET', /^\/market\/mine$/, async (ctx) => {
    if (!ctx.user) return loginRedirect(ctx);
    return ctx.html(200, await hostedMinePage(ctx));
  }],
  ['GET', /^\/market\/([A-Za-z0-9._-]+)$/, async (ctx, m) => {
    const { status, html } = await pluginDetailPage(ctx, decodeURIComponent(m[1]));
    return ctx.html(status, html);
  }],
  ['POST', /^\/market\/([A-Za-z0-9._-]+)\/bot-action$/, async (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    /* loop264: the market bot-action page twin (loop254
       guarded the drawer JSON twin /agent/market/bot-action;
       loop186 guarded stated garbage on bot/action/back
       itself in marketBotAction below) -- this face takes
       only bot/action/back (the rowInstallForm and
       botActionForm forms POST exactly those three hidden
       inputs plus the injected _csrf, and no other client
       in the tree sends this face more), but any other
       stated field was swallowed and the action really
       went through behind the success redirect -- JSON
       confirm=false/"0"/0/null/["yes"]/{}/true, a stated
       publish=/silent=/notify=, a body userId naming
       another account, a stated amount/status, or bracket
       confirm[]=false / confirm[x]="0" beside valid
       bot/action/back really installed (framework call +
       ledger write + plugin_hosted_action audit row), and
       beside action=uninstall/disable/enable really
       removed/flipped the ledger row, with the stated part
       dropped; form confirm=0 / confirm[]=0 beside the
       same fields went through the same way, and a lone
       stated field or one beside a garbage action /
       unknown bot / unknown plugin fell into the generic
       botmsg=failed/unavailable redirect with no stated
       answer. Refuse whole (400 red page badbotactpage264,
       framework never called, ledger untouched, no audit,
       nobody notified) after the login gate and before
       marketBotAction (loop186), so a signed-out request
       leaks nothing and an unknown bot/plugin is refused
       on shape alone; known-field bracket keys and stated
       garbage values stay badbotact186, the pipeline
       botmsg verdicts and a clean action with a lone
       _csrf transport field are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody
       in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form264 = ctx.form || {};
    if (Object.keys(form264).some((k264) => k264 !== '_csrf'
        && k264 !== 'bot' && k264 !== 'action' && k264 !== 'back'
        && !k264.startsWith('bot[') && !k264.startsWith('action[')
        && !k264.startsWith('back['))) {
      const t264 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadBotActPage264)}</p><p class="mut small">badbotactpage264</p><p><a href="/market/${encodeURIComponent(decodeURIComponent(m[1]))}">${esc(t264.market.backToMarket)}</a></p></div>` }));
    }
    return marketBotAction(ctx, decodeURIComponent(m[1]));
  }],
  ['GET', /^\/market\/([A-Za-z0-9._-]+)\/use$/, (ctx, m) => usePage(ctx, decodeURIComponent(m[1]))],
  ['POST', /^\/market\/([A-Za-z0-9._-]+)\/use$/, async (ctx, m) => useSubmit(ctx, decodeURIComponent(m[1]))],
  ['GET', /^\/market\/([A-Za-z0-9._-]+)\/buy$/, (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    const { status, html } = buyPage(ctx, decodeURIComponent(m[1]));
    return ctx.html(status, html);
  }],
  ['POST', /^\/market\/([A-Za-z0-9._-]+)\/order$/, async (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    const id = decodeURIComponent(m[1]);
    /* loop262: the buy-page twin of the loop253 drawer
       purchase face -- this face takes only channel/chain
       (the buyPage forms POST exactly a hidden channel,
       plus a hidden chain on the chain leg, and the
       injected _csrf; no other client in the tree sends
       this face more; loop201 guarded stated garbage on
       channel/chain themselves below), but any other
       stated field was swallowed and the order really
       minted behind the pay-page redirect -- JSON
       confirm=false/"0"/0/null/["yes"]/{}/true, a stated
       publish=/silent=/notify=, a body userId naming
       another account, a stated amount/status, or bracket
       confirm[]=false / confirm[x]="0" beside a valid
       channel really inserted a pending sub_orders row
       with the stated part dropped; form confirm=0 /
       confirm[]=0 beside the same fields went through
       the same way, a lone stated field minted the stars
       default, an open order masked the stated field
       behind the dedupe redirect, and a stated field
       beside a garbage channel or an unknown/free plugin
       fell into the generic buy-page verdict with no
       stated answer. Refuse whole (400 red page
       badorderpage262, no order minted, no audit, nobody
       notified) after the login gate and before the
       loop201 guard and the open-order dedupe, so a
       signed-out request leaks nothing and an unknown/
       free plugin is refused on shape alone; known-field
       bracket keys and stated garbage values stay
       badorder201, the pipeline verdicts (bad_channel/
       not_found/not_purchasable/already_owned/
       crypto_unavailable/chain_not_configured), the
       open-order dedupe redirect and a clean order with
       a lone _csrf transport field are unchanged.
       Non-object/malformed JSON bodies are folded to {}
       by readBody in server.js (outside this tree) and
       stay indistinguishable from empty. */
    const form262 = ctx.form || {};
    if (Object.keys(form262).some((k262) => k262 !== '_csrf'
        && k262 !== 'channel' && k262 !== 'chain'
        && !k262.startsWith('channel[')
        && !k262.startsWith('chain['))) {
      const t262 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadOrderPage262)}</p><p class="mut small">badorderpage262</p><p><a href="/market/${encodeURIComponent(id)}">${esc(t262.market.backToMarket)}</a></p></div>` }));
    }
    /* loop201: loop198 refused stated garbage on the pb buy act
       face and loop192 on the drawer purchase face, but the web
       buy-page twin (POST /market/<id>/order) still coerced it --
       channel ["stars"]/[["stars"]] and chain ["TRC20"] were
       String()-folded and really minted pending plugin orders,
       stated channel null/false/0/'' (and a lone channel[]=x
       bracket key) defaulted to stars and minted, bracket keys
       (channel[]=x / chain[]=x) beside valid values and stated
       garbage in chain beside a stars order were swallowed while
       the order minted, an open order masked garbage behind the
       pay-page redirect, and stated 123/true/{} channel fell
       into the generic order-failed line. Refuse whole
       (badorder201 red line on the buy page, no order minted)
       after the login gate and before the open-order dedupe;
       absent channel (stars default, loop198 parity), valid
       stars/crypto/chain strings, garbage-string channel
       (bad_channel), crypto-unavailable, unknown plugin (buy
       page 404, no new copy) and signed-out are unchanged. The
       buy page always sends a string channel (plus chain on the
       chain leg). */
    const form201 = ctx.form || {};
    if (['channel', 'chain'].some((fk201) =>
          Object.keys(form201).some((k201) => k201.startsWith(fk201 + '['))
          || (form201[fk201] !== undefined && typeof form201[fk201] !== 'string'))
        || form201.channel === '')
      return ctx.redirect(`/market/${encodeURIComponent(id)}/buy?error=badorder201`);
    /* loopnight29: double-submit minted a second payable order (the
       buy component already deduped; this page route did not). An
       open order for this plugin is the order — go pay that one. */
    const open = openPluginOrder(ctx.db, siteSubject(ctx.user.id), id);
    if (open) return ctx.redirect(`/market/${encodeURIComponent(id)}/pay?no=${encodeURIComponent(open.order_no)}`);
    const channel = String(ctx.form.channel || 'stars');
    if (channel === 'crypto') {
      // NOWPayments leg (T-205): refuse before any order exists when the
      // channel is off; otherwise mint order + invoice and send the
      // buyer straight to the hosted invoice page.
      if (!nowPaymentsEnabled(ctx.cfg)) return ctx.redirect(`/market/${encodeURIComponent(id)}/buy?error=crypto_unavailable`);
      const r = await createPluginCryptoOrder(ctx, siteSubject(ctx.user.id), id);
      if (!r.ok) return ctx.redirect(`/market/${encodeURIComponent(id)}/buy?error=${encodeURIComponent(r.error)}`);
      return ctx.redirect(r.invoiceUrl);
    }
    const r = createPluginOrder(ctx.db, ctx.cfg, siteSubject(ctx.user.id), {
      pluginId: id, channel, chain: String(ctx.form.chain || ''),
    });
    if (!r.ok) return ctx.redirect(`/market/${encodeURIComponent(id)}/buy?error=${encodeURIComponent(r.error)}`);
    return ctx.redirect(`/market/${encodeURIComponent(id)}/pay?no=${encodeURIComponent(r.orderNo)}`);
  }],
  ['GET', /^\/market\/([A-Za-z0-9._-]+)\/pay$/, (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    const { status, html } = payPage(ctx, decodeURIComponent(m[1]));
    return ctx.html(status, html);
  }],
  ['POST', /^\/market\/([A-Za-z0-9._-]+)\/pay\/([A-Za-z0-9-]+)\/claim$/, (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    /* loop263: the pay-page claim twin completing the
       market pay-page set (loop262 guarded the order page
       face, loop222 the pay-page cancel twin; loop201
       guarded stated garbage on tx_hash itself below) --
       this face takes only tx_hash (the payPage claim form
       POSTs exactly the tx_hash input plus the injected
       _csrf; the pb component claim is a separate /c act
       face carrying order_no, and no other client in the
       tree sends this face more), but any other stated
       field was swallowed and the chain order was really
       claimed behind the success redirect -- JSON
       confirm=false/"0"/0/null/["yes"]/{}/true, a stated
       publish=/silent=/notify=, a body userId naming
       another account, a stated amount/status, or bracket
       confirm[]=false / confirm[x]="0" beside a valid
       tx_hash really flipped the order pending->claimed,
       wrote tx_hash and filed the sub_order_tx_claimed
       audit row with the stated part dropped; form
       confirm=0 / confirm[]=0 beside the same fields went
       through the same way, and a lone stated field or
       one beside a garbage hash / unknown / other /
       non-chain / already-claimed order fell into the
       generic tx redirect with no stated answer. Refuse
       whole (400 red page badclaimpage263, order still
       pending, tx_hash unwritten, no audit, nobody
       notified) after the login gate and before the
       loop201 guard and claimSubOrderTx, so a signed-out
       request leaks nothing and an unknown/other order is
       refused on shape alone; known-field bracket keys
       and stated garbage values stay badorder201, the
       pipeline tx verdict and a clean claim with a lone
       _csrf transport field are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody
       in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form263 = ctx.form || {};
    if (Object.keys(form263).some((k263) => k263 !== '_csrf'
        && k263 !== 'tx_hash'
        && !k263.startsWith('tx_hash['))) {
      const t263 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadClaimPage263)}</p><p class="mut small">badclaimpage263</p><p><a href="/market/${encodeURIComponent(decodeURIComponent(m[1]))}/pay?no=${encodeURIComponent(decodeURIComponent(m[2]))}">${esc(t263.buy.payTitle)}</a></p></div>` }));
    }
    /* loop201: the pay-page claim twin of the order guard above
       (loop198 guarded the pb claim) -- tx_hash ["<hash>"] /
       [["<hash>"]] and a 16-digit number were String()-folded
       and really claimed the chain order, a bracket key
       (tx_hash[]=x) beside a valid hash was ignored while the
       claim landed, and stated null/true/{}/123 fell into the
       generic tx-failed line. Refuse whole (badorder201 red
       line on the pay page, order stays pending) after the
       login gate and before claimSubOrderTx; absent/empty and
       garbage-string hashes (tx), non-owner/unknown order (pay
       page 404, no new copy) and signed-out are unchanged. The
       pay page always sends a string tx_hash. */
    const form201 = ctx.form || {};
    if (Object.keys(form201).some((k201) => k201.startsWith('tx_hash['))
        || (form201.tx_hash !== undefined && typeof form201.tx_hash !== 'string'))
      return ctx.redirect(`/market/${encodeURIComponent(decodeURIComponent(m[1]))}/pay?no=${encodeURIComponent(decodeURIComponent(m[2]))}&error=badorder201`);
    const r = claimSubOrderTx(ctx.db, decodeURIComponent(m[2]), { txHash: String(ctx.form.tx_hash || ''), subject: siteSubject(ctx.user.id) });
    if (!r.ok) return ctx.redirect(`/market/${encodeURIComponent(decodeURIComponent(m[1]))}/pay?no=${encodeURIComponent(decodeURIComponent(m[2]))}&error=tx`);
    return ctx.redirect(`/market/${encodeURIComponent(decodeURIComponent(m[1]))}`);
  }],
  ['POST', /^\/market\/([A-Za-z0-9._-]+)\/pay\/([A-Za-z0-9-]+)\/cancel$/, (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    /* loop222: this face takes no fields (the pay-page cancel
       forms for the stars/crypto/chain legs POST only the
       injected _csrf), but any stated field was swallowed and
       the pending plugin order was really cancelled -- JSON
       cancel:false/"0"/0/null/["yes"]/{}/true, confirm:false,
       bracket keys cancel[]=false / cancel[x]="0" and form
       cancel=0 / cancel[]=0 all flipped the order to
       cancelled (updated_at advanced, sub_order_cancelled
       audit row filed) behind the success redirect with the
       stated negation/garbage dropped, so a stated "do not
       cancel" still killed the payable order (the claim and
       order twins above were guarded in loop201; this
       completes the market pay-page set). Refuse whole (400
       red page badmarketpaycancel222, order still pending,
       no audit row) after the login gate and before
       cancelSubOrder, so an unknown/other order is refused on
       shape alone; the empty body, JSON {}, an empty form, a
       lone _csrf transport field, unknown/other and
       not-cancellable orders on a valid empty body
       (cancel150) and signed-out are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody in
       server.js (outside this tree) and stay indistinguishable
       from empty. */
    const form222 = ctx.form || {};
    if (Object.keys(form222).some((k222) => k222 !== '_csrf')) {
      const t222 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadMarketPayCancel222)}</p><p class="mut small">badmarketpaycancel222</p><p><a href="/market/${encodeURIComponent(decodeURIComponent(m[1]))}/pay?no=${encodeURIComponent(decodeURIComponent(m[2]))}">${esc(t222.buy.payTitle)}</a></p></div>` }));
    }
    /* loop150: gone/closed/not-owner cancel bounced to the plugin
       page exactly like a landed cancel. */
    const r150 = cancelSubOrder(ctx.db, decodeURIComponent(m[2]), { subject: siteSubject(ctx.user.id), actor: `user:${ctx.user.id}` });
    if (!r150.ok) return ctx.redirect(`/market/${encodeURIComponent(decodeURIComponent(m[1]))}/pay?no=${encodeURIComponent(decodeURIComponent(m[2]))}&error=cancel150`);
    return ctx.redirect(`/market/${encodeURIComponent(decodeURIComponent(m[1]))}`);
  }],
  ['POST', /^\/market\/([A-Za-z0-9._-]+)\/bundle-link$/, (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    /* loop223: this face takes no fields (the entitled-buyer
       bundle-link form on the plugin page POSTs only the
       injected _csrf; no other client in the tree sends it
       fields), but any stated field was swallowed and a 72h
       bearer bundle-download token was really minted -- JSON
       bundle:false/"0"/0/null/["yes"]/{}/true, confirm:false,
       bracket keys bundle[]=false / bundle[x]="0" and form
       bundle=0 / bundle[]=0 all returned the signed link
       behind the success page with the stated negation/
       garbage dropped, so a stated "do not mint" still
       handed out the bearer link. Refuse whole (400 red page
       badmarketbundlelink223, no token minted) after the
       login gate and before the entitlement/404 check, so an
       unknown/unentitled plugin is refused on shape alone
       without leaking entitlement state; the empty body,
       JSON {}, an empty form, a lone _csrf transport field,
       unknown/unentitled/free plugins on a valid empty body
       (404) and signed-out are unchanged. Non-object/
       malformed JSON bodies are folded to {} by readBody in
       server.js (outside this tree) and stay indistinguishable
       from empty. */
    const form223 = ctx.form || {};
    if (Object.keys(form223).some((k223) => k223 !== '_csrf')) {
      const t223 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadMarketBundleLink223)}</p><p class="mut small">badmarketbundlelink223</p><p><a href="/market/${encodeURIComponent(decodeURIComponent(m[1]))}">${esc(t223.market.backToMarket)}</a></p></div>` }));
    }
    const id = decodeURIComponent(m[1]);
    /* loopnight29: the form only renders for an entitled buyer of a
       paid plugin, but the route minted a 72h bearer token for any
       id anyone named. Gate the mint on the same facts. */
    const r = publishedPlugin(ctx.db, id);
    if (!r || !(Number(r.price_cents) > 0)
      || !activeEntitlement(ctx.db, siteSubject(ctx.user.id), r.id)) {
      const s404 = pick('chrome', ctx.lang); return ctx.html(404, page({ ...ctx, title: '404 · Bot Work', body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1 style="font-size:34px">404</h1><p class="mut">${esc(s404.notFound)}</p><div class="btnrow" style="justify-content:center;margin-top:18px"><a class="btn primary" href="${ctx.links?.home || '/'}">${esc(s404.nav?.home || 'Home')}</a></div></div>` })); /* loop143 */
    }
    const minted = signBundleToken(ctx.cfg, { pluginId: id, subject: siteSubject(ctx.user.id) });
    if (!minted) return ctx.html(503, page({ ...ctx, title: 'Bot Work', body: `<div class="narrow" style="padding:60px 20px;text-align:center"><p class="mut">${esc(pick('plugin', ctx.lang)?.use?.errs?.unavailable || 'Unavailable right now.')}</p></div>` })); /* loop143 */
    const t = pick('plugin', ctx.lang);
    const url = `${publicBase(ctx.cfg)}/api/plugins/${encodeURIComponent(id)}/bundle?t=${minted.token}`;
    return ctx.html(200, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:34px 20px 60px"><h1 style="font-size:24px">${esc(t.buy.bundleLinkTitle)}</h1><p class="mut">${esc(t.buy.bundleLinkHint)}</p><p><code style="word-break:break-all">${esc(url)}</code></p><p><a href="/market/${encodeURIComponent(id)}">${esc(t.market.backToMarket)}</a></p></div>` }));
  }],
  ['GET', /^\/api\/plugins$/, (ctx) => ctx.json(200, { plugins: publishedPlugins(ctx.db).map((r) => publicRow(r, ctx.lang)), hostVersion: PLUGIN_HOST_VERSION })],
  ['GET', /^\/api\/plugins\/([A-Za-z0-9._-]+)$/, (ctx, m) => {
    const r = publishedPlugin(ctx.db, decodeURIComponent(m[1]));
    return r ? ctx.json(200, publicRow(r, ctx.lang)) : ctx.json(404, { error: 'not_found' });
  }],
  ['GET', /^\/api\/plugins\/([A-Za-z0-9._-]+)\/bundle$/, (ctx, m) => bundleResponse(ctx, decodeURIComponent(m[1]))],
  ['POST', /^\/official\/([a-z0-9-]+)\/tools\/([a-z][a-z0-9_]*)$/, async (ctx, m) => officialToolCall(ctx, m[1], m[2])],
  ['GET', /^\/s\/([0-9A-Za-z]{4,16})$/, (ctx, m) => {
    const row = ctx.db.prepare('SELECT * FROM short_links WHERE code = ?').get(m[1]);
    if (!row) { const s404 = pick('chrome', ctx.lang); return ctx.html(404, page({ ...ctx, title: '404 · Bot Work', body: `<div class="narrow" style="padding:70px 20px;text-align:center"><h1 style="font-size:34px">404</h1><p class="mut">${esc(s404.notFound)}</p><div class="btnrow" style="justify-content:center;margin-top:18px"><a class="btn primary" href="${ctx.links?.home || '/'}">${esc(s404.nav?.home || 'Home')}</a></div></div>` })); } /* loop143 */
    ctx.db.prepare('UPDATE short_links SET hits = hits + 1 WHERE code = ?').run(m[1]);
    return ctx.redirect(row.target);
  }],
  ['GET', /^\/qr\/([0-9a-f]{64})\.png$/, (ctx, m) => {
    const row = ctx.db.prepare('SELECT png FROM qr_cache WHERE hash = ?').get(m[1]);
    if (!row || !row.png) return ctx.text(404, 'not found');
    ctx.res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
    ctx.res.end(Buffer.from(row.png));
    return undefined;
  }],
  ['GET', /^\/submit$/, (ctx) => {
    if (!ctx.user) return loginRedirect(ctx);
    return ctx.html(200, submitPage(ctx));
  }],
  ['POST', /^\/submit$/, async (ctx) => {
    if (!ctx.user) return loginRedirect(ctx);
    /* loop260: the /submit page twin of the loop258 drawer
       submit face -- this face takes only bundle_json/
       bundle_url/pubkey_pem/publisher_name/contact (the
       submitPage form POSTs exactly those five plus the
       injected _csrf; no other client in the tree sends it
       more; loop168/169 guarded stated garbage on the five
       themselves inside processSubmission), but any other
       stated field was swallowed by processSubmission and
       the submission really ran behind the success redirect
       -- JSON confirm=false/"0"/0/null/["yes"]/{}/true, a
       stated publish=/silent=/notify=, a body userId naming
       another account or a stated status, or bracket
       confirm[]=false / confirm[x]="0" beside a valid
       bundle really inserted a plugin_submissions row
       (screening rerun, plugin_submission_created audit
       row) with the stated part dropped; form confirm=0 /
       confirm[]=0 beside the same fields went through the
       same way, and a lone stated field or one beside a
       garbage bundle fell into the pipeline's generic
       verdict on the submit page with no stated answer.
       Refuse whole (400 red page badsubmitpage260, no row,
       no audit, nobody notified) after the login gate and
       before processSubmission, so a signed-out request
       leaks nothing; known-field bracket keys and stated
       garbage values stay bad_fields168/169, the pipeline
       verdicts (not-json/pubkey/required/mismatch/limits)
       and a clean submit with a lone _csrf transport field
       are unchanged. Non-object/malformed JSON bodies are
       folded to {} by readBody in server.js (outside this
       tree) and stay indistinguishable from empty. The
       /submit/:id/resubmit page face below is a separate
       face, untouched. */
    const form260 = ctx.form || {};
    if (Object.keys(form260).some((k260) => k260 !== '_csrf'
        && k260 !== 'bundle_json' && k260 !== 'bundle_url'
        && k260 !== 'pubkey_pem' && k260 !== 'publisher_name'
        && k260 !== 'contact'
        && !k260.startsWith('bundle_json[')
        && !k260.startsWith('bundle_url[')
        && !k260.startsWith('pubkey_pem[')
        && !k260.startsWith('publisher_name[')
        && !k260.startsWith('contact['))) {
      const t260 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadSubmitPage260)}</p><p class="mut small">badsubmitpage260</p><p><a href="/submit">${esc(t260.submit.title)}</a></p></div>` }));
    }
    const r = await processSubmission(ctx, ctx.form, null);
    if (!r.ok) return ctx.html(400, submitPage(ctx, r.error));
    ctx.clearDraftCookie(`plugin-submit@u${ctx.user.id}`); /* loopnight102 */
    return ctx.redirect('/submit/mine');
  }],
  ['GET', /^\/submit\/mine$/, (ctx) => {
    if (!ctx.user) return loginRedirect(ctx);
    return ctx.html(200, minePage(ctx));
  }],
  ['POST', /^\/submit\/(\d+)\/resubmit$/, async (ctx, m) => {
    if (!ctx.user) return loginRedirect(ctx);
    /* loop261: the /submit/:id/resubmit page twin registered
       unexpanded in loop260 (loop259 guarded the drawer
       resubmit face, loop260 the /submit page face) -- this
       face takes only bundle_json/bundle_url/pubkey_pem/
       publisher_name/contact (the minePage resubmit form
       POSTs bundle_json/pubkey_pem plus hidden
       publisher_name/contact and the injected _csrf;
       bundle_url is the fifth pipeline field, stated here
       it is honoured by processSubmission exactly as on
       the loop259 drawer twin, so it stays legal; no other
       client in the tree sends this face more; loop168/169
       guarded stated garbage on the five themselves inside
       processSubmission), but any other stated field was
       swallowed by processSubmission and the resubmission
       really ran behind the success redirect -- JSON
       confirm=false/"0"/0/null/["yes"]/{}/true, a stated
       publish=/silent=/notify=, a body userId naming
       another account or a stated status, or bracket
       confirm[]=false / confirm[x]="0" beside a valid
       bundle really updated the plugin_submissions row
       (revision+1, screening rerun,
       plugin_submission_resubmitted audit row) with the
       stated part dropped; form confirm=0 / confirm[]=0
       beside the same fields went through the same way,
       and a lone stated field or one beside a garbage
       bundle fell into the pipeline's generic verdict on
       the submit page (or the resubmit150 redirect on an
       unknown/other/ineligible id) with no stated answer.
       Refuse whole (400 red page badresubmitpage261, row
       untouched, no audit, nobody notified) after the
       login gate and before the existing-row lookup, so a
       signed-out request leaks nothing and an unknown/
       other/ineligible id is refused on shape alone;
       known-field bracket keys and stated garbage values
       stay bad_fields168/169, the pipeline verdicts
       (not-json/pubkey/required/mismatch/limits), the
       clean resubmit150 redirect and a clean resubmit
       with a lone _csrf transport field are unchanged.
       Non-object/malformed JSON bodies are folded to {} by
       readBody in server.js (outside this tree) and stay
       indistinguishable from empty. */
    const form261 = ctx.form || {};
    if (Object.keys(form261).some((k261) => k261 !== '_csrf'
        && k261 !== 'bundle_json' && k261 !== 'bundle_url'
        && k261 !== 'pubkey_pem' && k261 !== 'publisher_name'
        && k261 !== 'contact'
        && !k261.startsWith('bundle_json[')
        && !k261.startsWith('bundle_url[')
        && !k261.startsWith('pubkey_pem[')
        && !k261.startsWith('publisher_name[')
        && !k261.startsWith('contact['))) {
      const t261 = pick('plugin', ctx.lang);
      return ctx.html(400, page({ ...ctx, title: 'Bot Work', body: `${MARKET_CSS}<div class="narrow" style="padding:60px 20px;text-align:center"><p style="color:#B3261E;font-size:16px">${esc(pick('chat', ctx.lang).errBadResubmitPage261)}</p><p class="mut small">badresubmitpage261</p><p><a href="/submit/mine">${esc(t261.submit.mineTitle)}</a></p></div>` }));
    }
    const existing = ctx.db.prepare('SELECT * FROM plugin_submissions WHERE id = ? AND user_id = ?').get(Number(m[1]), ctx.user.id);
    if (!existing || (existing.status !== 'screening_failed' && existing.status !== 'changes_requested')) {
      return ctx.redirect('/submit/mine?error=resubmit150'); /* loop150: ineligible resubmit read as success */
    }
    const r = await processSubmission(ctx, ctx.form, existing);
    if (!r.ok) return ctx.html(400, submitPage(ctx, r.error));
    ctx.clearDraftCookie(`plugin-submit@u${ctx.user.id}`); /* loopnight102 */
    return ctx.redirect('/submit/mine');
  }],
  ['GET', /^\/c\/([A-Za-z0-9._-]+)$/, async (ctx, m) => {
    // Awaited: the 'pm' market page is async (bot list + ledger);
    // the 'ap'/'pb' pages are sync and pass through unchanged.
    const { status, html } = await componentPage(ctx, decodeURIComponent(m[1]));
    return ctx.html(status, html);
  }],
  ['POST', /^\/c\/([A-Za-z0-9._-]+)\/decide$/, async (ctx, m) => {
    const { status, html } = await componentDecide(ctx, decodeURIComponent(m[1]));
    return ctx.html(status, html);
  }],
  ['POST', /^\/c\/([A-Za-z0-9._-]+)\/act$/, async (ctx, m) => {
    const { status, html } = await componentAct(ctx, decodeURIComponent(m[1]));
    return ctx.html(status, html);
  }],
];
