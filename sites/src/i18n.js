// 全站多语言词典层（T-27）：中央注册表＋按站命名空间词典（src/i18n/<ns>.js）。
// 取词口径（定版）：pick(ns, lang) ＝ en 全集打底、目标语按键覆盖（浅合并，嵌套结构由
// 形状对齐测试保证每语完整）。en 必须全集；zh 与 en 互为双基准。
// 语言集与框架 D-2 清单一致（15 语）。判定链在 server.js：?lang= → cookie →
// Accept-Language 协商（F-4，T-72 补：此前只产地区缺省 zh/en，被用户实测指出）→ 地区缺省。
// negotiateLang 只做协商本身：按 q 值顺序取首个命中 15 语的条目，主标签匹配
// （zh-Hans→zh、en-US→en、pt-BR→pt；zh-Hant/zh-TW→tw；in→id 为旧代码兼容）。
// 定版例外：OG 固定英文（chrome.js 常量，不经词典）；邮件中英双语合一封（mailer.js）；
// 未登记子域预告页 soon* 键 loop58 起 15 语齐全（旧 __enOnly 豁免已移除），按请求语言渲染。
import chromeDict from './i18n/chrome.js';
import homeDict from './i18n/home.js';
import chatDict from './i18n/chat.js';
import buteDict from './i18n/bute.js';
import helpDict from './i18n/help.js';
import authDict from './i18n/auth.js';
import legalDict from './i18n/legal.js';
import shopDict from './i18n/shop.js';
import hqDict from './i18n/hq.js';
import docsDict from './i18n/docs.js';
import apiDict from './i18n/api.js';
import communityDict from './i18n/community.js';
import miniappDict from './i18n/miniapp.js';
import modulesDict from './i18n/modules.js';
import pluginDict from './i18n/plugin.js';
import oauthDict from './i18n/oauth.js';
import connectorsDict from './i18n/connectors.js'; /* loopcont23 */

export const LANGS = ['zh', 'en', 'tw', 'ja', 'ko', 'es', 'fr', 'de', 'ru', 'pt', 'it', 'ar', 'hi', 'id', 'vi'];

/* loop120: one tag resolver for every language face. Subtag-aware
   Chinese: script wins (zh-Hans-TW is Simplified), then region
   (zh-TW-u-nu-latn / zh-HK-x-foo are Traditional — the old exact /
   prefix checks read them as zh while the URL segment said tw);
   cmn/yue are Chinese (cmn-Hans-CN fell to English); in -> id. */
function resolveTag120(tag) {
  const parts = String(tag || '').split('-').filter(Boolean);
  if (!parts.length) return null;
  const primary = parts[0];
  if (primary === 'zh' || primary === 'cmn' || primary === 'yue') {
    if (parts.includes('hans')) return 'zh';
    if (parts.includes('hant') || parts.includes('tw') || parts.includes('hk') || parts.includes('mo')) return 'tw';
    return 'zh';
  }
  if (primary === 'in') return 'id';
  return LANGS.includes(primary) ? primary : null;
}

// Accept-Language 协商（F-4）：返回 15 语代码或 null。纯函数，可单测。
export function negotiateLang(header) {
  if (!header || typeof header !== 'string') return null;
  /* loopnight33: q values above 1 (or malformed 1.2.3) outranked every
     honest entry; underscore tags (zh_TW from some WebViews) never
     matched; the header scan was unbounded. */
  const parts = header.slice(0, 2048).split(',').slice(0, 64).map((p, i) => {
    const [tag, ...params] = p.trim().split(';');
    let q = 1, qSeen120 = false;
    for (const prm of params) {
      if (qSeen120) break; /* loop120: first q wins, a second q= must not resurrect/refuse */
      const m = /^\s*q\s*=\s*(0(?:\.\d{1,4})?|1(?:\.0{1,4})?)\s*$/.exec(prm);
      if (m) { q = parseFloat(m[1]); qSeen120 = true; }
      else if (/^\s*q\s*=/.test(prm)) { q = 0; qSeen120 = true; } /* malformed q drops the entry */
    }
    return { tag: tag.trim().toLowerCase().replace(/_/g, '-'), q, i };
  }).filter(p => p.tag && p.tag !== '*');
  /* loop120: q=0 is a refusal of that language — a duplicate positive
     entry for the same resolved language must not override it
     (de;q=0, de;q=0.5 served German). Specific q=0 beats *;q>0 too. */
  const refused120 = new Set(parts.filter(p => p.q <= 0).map(p => resolveTag120(p.tag)).filter(Boolean));
  const cand120 = parts.filter(p => p.q > 0);
  cand120.sort((a, b) => (b.q - a.q) || (a.i - b.i));
  for (const { tag } of cand120) {
    const code120 = resolveTag120(tag);
    if (code120 && !refused120.has(code120)) return code120;
  }
  return null;
}

// html: <html lang> 取值；name: 切换器里的原生名；short: 头部按钮短标；dir: 文本方向
export const LANG_META = {
  zh: { html: 'zh-CN', name: '中文', short: '中文', dir: 'ltr' },
  en: { html: 'en', name: 'English', short: 'EN', dir: 'ltr' },
  tw: { html: 'zh-TW', name: '繁體中文', short: '繁體', dir: 'ltr' },
  ja: { html: 'ja', name: '日本語', short: '日本語', dir: 'ltr' },
  ko: { html: 'ko', name: '한국어', short: '한국어', dir: 'ltr' },
  es: { html: 'es', name: 'Español', short: 'ES', dir: 'ltr' },
  fr: { html: 'fr', name: 'Français', short: 'FR', dir: 'ltr' },
  de: { html: 'de', name: 'Deutsch', short: 'DE', dir: 'ltr' },
  ru: { html: 'ru', name: 'Русский', short: 'RU', dir: 'ltr' },
  pt: { html: 'pt', name: 'Português', short: 'PT', dir: 'ltr' },
  it: { html: 'it', name: 'Italiano', short: 'IT', dir: 'ltr' },
  ar: { html: 'ar', name: 'العربية', short: 'عربي', dir: 'rtl' },
  hi: { html: 'hi', name: 'हिन्दी', short: 'हिन्दी', dir: 'ltr' },
  id: { html: 'id', name: 'Bahasa Indonesia', short: 'ID', dir: 'ltr' },
  vi: { html: 'vi', name: 'Tiếng Việt', short: 'VI', dir: 'ltr' },
};
export const isLang = (v) => LANGS.includes(v);
/* loop59 P1: full locale tags (zh-CN/zh_CN/zh-Hans/de-DE) written
   into bw_lang / ?lang= / body.language by some clients fell through
   isLang to English. One normalizer for every language face:
   primary subtag, zh-Hant/TW/HK/MO -> tw, in -> id. Returns a
   canonical 15-language code or null. */
export function normalizeLang(v) {
  if (typeof v !== 'string') return null;
  const tag = v.trim().toLowerCase().replace(/_/g, '-').slice(0, 128); /* loop120 */
  if (!tag) return null;
  return resolveTag120(tag); /* loop120: same resolver as negotiation/segment */
}
/* loopnight33: LANG_META['constructor'] is the inherited constructor —
   htmlLang returned undefined (<html lang="undefined">). Own keys only. */
const metaOf = (lang) => (Object.prototype.hasOwnProperty.call(LANG_META, lang) ? LANG_META[lang] : LANG_META.en);
export const htmlLang = (lang) => metaOf(lang).html;
export const langDir = (lang) => metaOf(lang).dir;

const REG = new Map();
export function register(ns, dict) { REG.set(ns, dict); return dict; }
register('chrome', chromeDict);
register('home', homeDict);
register('chat', chatDict);
register('bute', buteDict);
register('help', helpDict);
register('auth', authDict);
register('legal', legalDict);
register('shop', shopDict);
register('hq', hqDict);
register('docs', docsDict);
register('api', apiDict);
register('community', communityDict);
register('miniapp', miniappDict);
register('modules', modulesDict);
register('plugin', pluginDict);
register('oauth', oauthDict);
register('connectors', connectorsDict); /* loopcont23 */

export const namespaces = () => [...REG.keys()];
export const dictOf = (ns) => REG.get(ns);

// 取词视图：en 打底＋目标语覆盖。页面正文沿用 c.xxx 访问形，零改动。
export function pick(ns, lang) {
  const d = REG.get(ns);
  if (!d) return {};
  const base = d.en || {};
  const norm59 = normalizeLang(lang);
  if (!norm59 || norm59 === 'en') return { ...base }; /* loopnight33: prototype lang keys */
  return { ...base, ...(d[norm59] || {}) };
}

// 递归形状指纹：键集/数组长度/叶子类型，供形状对齐测试与缺失统计共用。
export function shapeOf(v) {
  if (typeof v === 'string') return 's';
  if (Array.isArray(v)) return `[${v.map(shapeOf).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${k}:${shapeOf(v[k])}`).join(',')}}`;
  return typeof v;
}

function walkLeaves(v, prefix, out) {
  if (typeof v === 'string') { out.push(prefix); return; }
  if (Array.isArray(v)) { v.forEach((x, i) => walkLeaves(x, prefix ? `${prefix}.${i}` : `${i}`, out)); return; }
  if (v && typeof v === 'object') { for (const k of Object.keys(v)) walkLeaves(v[k], prefix ? `${prefix}.${k}` : k, out); return; }
  out.push(prefix);
}
function getPath(v, path) {
  let cur = v;
  for (const part of path.split('.')) {
    if (cur == null) return undefined;
    cur = cur[part];
  }
  return cur;
}

// 缺失报告：按「命名空间 × 语言」统计相对 en 基准缺失/多余/类型不符的叶子键。
// loop58: __enOnly 豁免机制已随 soon* 补译移除——任何键缺失都计数，无豁免。
export function missingReport() {
  const report = {};
  for (const [ns, d] of REG) {
    const enPaths = [];
    walkLeaves(d.en || {}, '', enPaths);
    const per = {};
    for (const lang of LANGS) {
      if (lang === 'en') { per[lang] = { missing: 0, extra: 0, keys: [] }; continue; }
      const target = d[lang] || {};
      const tPaths = [];
      walkLeaves(target, '', tPaths);
      const tSet = new Set(tPaths);
      const missing = enPaths.filter(p => !tSet.has(p) || typeof getPath(target, p) !== 'string'); /* loop58: no exemptions */
      const extra = tPaths.filter(p => !enPaths.includes(p));
      per[lang] = { missing: missing.length, extra: extra.length, keys: [...missing, ...extra.map(k => `+${k}`)] };
    }
    report[ns] = per;
  }
  return report;
}
export function totalMissing(report = missingReport()) {
  let n = 0;
  for (const per of Object.values(report)) for (const v of Object.values(per)) n += v.missing + v.extra;
  return n;
}
