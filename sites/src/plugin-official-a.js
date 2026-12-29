// Tool handlers for three official L0 plugins: text-tools, units, weblink.
// createOfficialA({ssrfFetch}) returns slug->handler map; handlers never throw.

import { createHash, randomUUID } from 'node:crypto';

function err(m) { return { error: m }; }

function safeParseInt(v, min, max, dflt) {
  if (v === undefined || v === null || v === '') return dflt;
  const n = Number(v);
  if (!Number.isInteger(n)) return NaN;
  return Math.max(min, Math.min(max, n));
}

function textTools(args, toolName) {
  switch (toolName) {
    case 'text_stats': {
      const t = args.text;
      if (typeof t !== 'string') return err('text must be a string');
      const chars = Array.from(t).length;
      const noSpaces = Array.from(t.replace(/\s/g, '')).length;
      /* loopnight38: CJK text has no spaces — a 500-char Chinese
         paragraph counted as ONE word. Count CJK chars as words
         (the convention every CJK word counter uses) plus the
         whitespace-separated runs of the rest. Empty text is
         0 lines, and a trailing newline does not invent a line. */
      const cjk = (t.match(/[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g) || []).length;
      const rest = t.replace(/[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/g, ' ');
      const words = cjk + rest.split(/\s+/).filter(Boolean).length;
      const lines = t === '' ? 0 : t.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').length;
      const paras = t.split(/\n\s*\n/).filter(p => p.trim().length > 0).length;
      const out = [
        `Characters: ${chars}`,
        `Characters (no spaces): ${noSpaces}`,
        `Words: ${words}`,
        `Lines: ${lines}`,
        `Paragraphs: ${paras}`,
      ];
      return { text: out.join('\n') };
    }
    case 'case_convert': {
      const t = args.text;
      const m = args.mode;
      if (typeof t !== 'string') return err('text must be a string');
      if (!['upper','lower','title','camel','snake','kebab'].includes(m)) return err('mode must be one of: upper lower title camel snake kebab');
      /* loopnight38: ASCII-only word chars ate accented/CJK letters
         ('café Über' -> 'caf ber', Chinese title -> ''). Unicode
         letters/numbers are word chars; camel humps split on any
         lower->upper transition. */
      const toWords = (s) => s.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().toLowerCase().split(/\s+/).filter(Boolean);
      let out;
      if (m === 'upper') out = t.toUpperCase();
      else if (m === 'lower') out = t.toLowerCase();
      else if (m === 'title') out = toWords(t).map(w => { const c = Array.from(w); return c.length ? c[0].toUpperCase() + c.slice(1).join('') : w; }).join(' ');
      else if (m === 'camel') out = toWords(t).map((w, i) => { if (i === 0) return w; const c = Array.from(w); return c.length ? c[0].toUpperCase() + c.slice(1).join('') : w; }).join('');
      else if (m === 'snake') out = toWords(t).join('_');
      else out = toWords(t).join('-');
      return { text: out };
    }
    case 'encode_decode': {
      const t = args.text;
      const c = args.codec;
      if (typeof t !== 'string') return err('text must be a string');
      if (!['base64-encode','base64-decode','url-encode','url-decode'].includes(c)) return err('codec must be one of: base64-encode base64-decode url-encode url-decode');
      try {
        if (c === 'base64-encode') return { text: Buffer.from(t, 'utf8').toString('base64') };
        if (c === 'base64-decode') {
          /* loopnight38: URL-safe alphabet (JWTs, tokens — the
             base64 users actually paste) was rejected; a length
             % 4 == 1 is never valid base64 yet decoded to garbage;
             non-UTF8 bytes silently became U+FFFD soup. Accept
             both alphabets, validate shape, decode UTF-8 fatally. */
          let s = t.replace(/\s/g, '').replace(/-/g, '+').replace(/_/g, '/');
          if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.replace(/=+$/, '').length % 4 === 1) return err('invalid base64 input');
          while (s.length % 4) s += '=';
          try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(s, 'base64')) }; }
          catch { return err('base64 payload is not valid UTF-8 text'); }
        }
        if (c === 'url-encode') return { text: encodeURIComponent(t) };
        return { text: decodeURIComponent(t) };
      } catch (e) {
        return err('decode/encode failed: ' + e.message);
      }
    }
    case 'hash_text': {
      const t = args.text;
      const a = args.algorithm || 'sha256';
      if (typeof t !== 'string') return err('text must be a string');
      if (!['sha256','sha1','md5'].includes(a)) return err('algorithm must be sha256, sha1, or md5');
      try {
        return { text: createHash(a).update(t, 'utf8').digest('hex') };
      } catch (e) {
        return err('hash failed: ' + e.message);
      }
    }
    case 'json_tool': {
      const t = args.text;
      const m = args.mode;
      if (typeof t !== 'string') return err('text must be a string');
      if (!['format','minify','validate'].includes(m)) return err('mode must be format, minify, or validate');
      try {
        const v = JSON.parse(t);
        if (m === 'validate') return { text: 'Valid JSON' };
        if (m === 'format') return { text: JSON.stringify(v, null, 2) };
        return { text: JSON.stringify(v) };
      } catch (e) {
        return err(e.message);
      }
    }
    case 'uuid_generate': {
      const count = safeParseInt(args.count, 1, 20, 1);
      if (Number.isNaN(count)) return err('count must be an integer 1..20');
      const out = [];
      for (let i = 0; i < count; i++) out.push(randomUUID());
      return { text: out.join('\n') };
    }
    case 'timestamp_convert': {
      /* loopnight38: pasted timestamps carry spaces/fullwidth
         digits; pre-1970 values are negative; decimal seconds and
         micro/nanosecond epochs (logs, Go/Java) were unparseable
         or read as far-future ms. Digit-count decides the unit:
         <=10 s, 11-13 ms, 14-16 us, 17-19 ns. */
      const v = typeof args.value === 'string'
        ? args.value.trim().replace(/[\uFF10-\uFF19]/g, (c) => String(c.charCodeAt(0) - 0xFF10))
        : args.value;
      if (typeof v !== 'string' || v.length === 0) return err('value must be a non-empty string');
      if (/^-?\d+(\.\d+)?$/.test(v)) {
        const n = Number(v);
        const digits = v.replace('-', '').split('.')[0].length;
        const ms = v.includes('.') && digits <= 10 ? Math.round(n * 1000)
          : digits <= 10 ? n * 1000
          : digits <= 13 ? n
          : digits <= 16 ? Math.round(n / 1000)
          : Math.round(n / 1e6);
        const d = new Date(ms);
        if (isNaN(d.getTime())) return err('value out of range for timestamp');
        return { text: `ISO 8601: ${d.toISOString()}\nUnix seconds: ${Math.floor(ms / 1000)}\nUnix ms: ${ms}` };
      }
      const t = Date.parse(v);
      if (isNaN(t)) return err('value is not a parseable timestamp or date');
      const d = new Date(t);
      return { text: `ISO 8601: ${d.toISOString()}\nUnix seconds: ${Math.floor(t / 1000)}\nUnix ms: ${t}` };
    }
    case 'slugify': {
      const t = args.text;
      if (typeof t !== 'string') return err('text must be a string');
      /* loopnight38: ß/æ/ø/đ/ł have no NFKD decomposition and
         vanished ('straße' -> 'strae'); a purely CJK title slugged
         to ''. Map the Latin specials, and when no ASCII survives
         keep the Unicode letters as the slug (valid in URLs)
         rather than returning nothing. */
      const specials = { 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ø': 'o', 'đ': 'd', 'ð': 'd', 'ł': 'l', 'þ': 'th', 'ı': 'i', 'ŋ': 'n', 'ħ': 'h', 'ŧ': 't', 'ƒ': 'f', 'ə': 'e' };
      const folded = t.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[ßæœøđðłþıŋħŧƒə]/g, (c) => specials[c] || c);
      const ascii = folded.replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').replace(/-+$/, '');
      if (ascii) return { text: ascii };
      return { text: folded.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+/, '').replace(/-+$/, '') };
    }
    default:
      return err('unknown tool: ' + toolName);
  }
}

// --- units ---
const UNIT = {
  length: { base: 'm', u: { mm:0.001, cm:0.01, m:1, km:1000, in:0.0254, ft:0.3048, yd:0.9144, mi:1609.344, inch:0.0254, foot:0.3048, feet:0.3048, yard:0.9144, meter:1, meters:1, metre:1, metres:1, millimeter:0.001, millimetre:0.001, centimeter:0.01, centimetre:0.01, kilometer:1000, kilometre:1000, mile:1609.344, miles:1609.344 } },
  mass: { base: 'kg', u: { g:0.001, kg:1, t:1000, oz:0.028349523125, lb:0.45359237, gram:0.001, grams:0.001, kilogram:1, kilograms:1, tonne:1000, metric_ton:1000, ounce:0.028349523125, pound:0.45359237, pounds:0.45359237 } },
  temperature: { base: 'c', temp: true, u: { c:1, f:1, k:1, celsius:1, fahrenheit:1, kelvin:1 } },
  volume: { base: 'l', u: { ml:0.001, l:1, m3:1000, gal:3.785411784, cup:0.2365882365, liter:1, litres:1, litre:1, milliliter:0.001, millilitre:0.001, gallon:3.785411784, gallons:3.785411784, us_gallon:3.785411784, us_gallons:3.785411784, cubic_meter:1000, cubic_metre:1000 } },
  speed: { base: 'mps', u: { mps:1, kmh:1/3.6, mph:0.44704, kn:0.514444, m_s:1, mps_:1, m_s_:1, km_s:1000, kmh_:1/3.6, mph_:0.44704, knot:0.514444, knots:0.514444 } },
  area: { base: 'm2', u: { m2:1, km2:1e6, ha:1e4, acre:4046.8564224, ft2:0.09290304, hectare:1e4, hectares:1e4, square_mile:2.589988110336e6, sq_m:1, sq_m2:1 } },
  data: { base: 'b', u: { b:1, kb:1024, mb:1024*1024, gb:1024*1024*1024, tb:1024*1024*1024*1024, byte:1, bytes:1, kilobyte:1024, kilobytes:1024, megabyte:1024*1024, megabytes:1024*1024, gigabyte:1024**3, gigabytes:1024**3, terabyte:1024**4, terabytes:1024**4 } },
};
const UNIT_ALIASES = {};
for (const cat of Object.values(UNIT)) {
  for (const k of Object.keys(cat.u)) UNIT_ALIASES[k.toLowerCase()] = k.toLowerCase();
}

function normUnit(u) {
  if (typeof u !== 'string') return null;
  const k = u.toLowerCase().trim();
  if (!(k in UNIT_ALIASES)) return null;
  return k;
}

function fmtNum(n) {
  if (!isFinite(n)) return String(n);
  if (n === 0) return '0';
  const a = Math.abs(n);
  if (a >= 1e15 || a < 1e-9) return n.toExponential(6).replace(/(\.\d*?)0+e/, '$1e').replace(/\.e/, 'e');
  let s = n.toPrecision(7);
  s = String(parseFloat(s));
  if (s.includes('e')) return n.toExponential(6).replace(/(\.\d*?)0+e/, '$1e').replace(/\.e/, 'e');
  return s;
}

function unitsHandler(args) {
  const v = args.value;
  const from = args.from;
  const to = args.to;
  if (typeof v !== 'number' || !isFinite(v)) return err('value must be a number');
  const f = normUnit(from), t = normUnit(to);
  if (!f || !t) return err('from and to must be known units');
  // find categories
  let cf = null, ct = null;
  for (const [name, cat] of Object.entries(UNIT)) {
    if (f in cat.u) cf = { name, cat };
    if (t in cat.u) ct = { name, cat };
  }
  if (!cf || !ct) return err('unknown unit: ' + (!f ? from : to));
  if (cf.name !== ct.name) return err('cannot convert between ' + f + ' and ' + t + ' (different categories)');
  let result;
  if (cf.cat.temp) {
    // Long-form names must canonicalize before the c/f/k comparisons,
    // otherwise 'celsius' silently falls into the Kelvin branch.
    const canon = (u) => u === 'celsius' ? 'c' : u === 'fahrenheit' ? 'f' : u === 'kelvin' ? 'k' : u;
    const fc = canon(f), tc = canon(t);
    const toC = (val, u) => u === 'c' ? val : u === 'f' ? (val - 32) * 5/9 : (val - 273.15);
    const fromC = (c, u) => u === 'c' ? c : u === 'f' ? c * 9/5 + 32 : c + 273.15;
    const c99 = toC(v, fc);
    if (c99 < -273.15) return err('temperature below absolute zero'); /* loopnight99: -500c became -226.85k */
    result = fromC(c99, tc);
  } else {
    result = v * cf.cat.u[f] / ct.cat.u[t];
  }
  return { text: `${fmtNum(v)} ${f} = ${fmtNum(result)} ${t}` };
}

// --- weblink (regex HTML only) ---
const STOPWORDS = new Set(`
a an and are as at be by for from has have he in is it its me my of on or that the their they this to was we were will with you your
`.trim().toLowerCase().split(/\s+/));

function extractMeta(html, propRe, attrRe) {
  // find first meta tag matching either property= or name=
  const re = new RegExp(`<meta\\s+(?:(?:property|name)\\s*=\\s*([\\"])(${propRe.source})\\2\\s+content\\s*=\\s*([\\"])(${attrRe.source})\\3|content\\s*=\\s*([\\"])(${attrRe.source})\\4\\s+(?:property|name)\\s*=\\s*([\\"])(${propRe.source})\\5)\\s*/?>`, 'i');
  const m = re.exec(html);
  if (!m) return null;
  const content = m[2] !== undefined ? m[3] : m[4];
  return content || null;
}

function decodeEntities(s) {
  /* loopnight38: single pass — chained replaces double-decoded
     ('&amp;lt;' -> '<' instead of literal '&lt;'). loopnight13's
     out-of-range/surrogate guard rides along. */
  const named = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return s.replace(/&(amp|lt|gt|quot|apos|nbsp);|&#0?39;|&#(\d+);|&#x([0-9a-fA-F]+);/gi,
    (m, name, dec, hex) => {
      if (name) return named[name.toLowerCase()];
      if (dec === undefined && hex === undefined) return "'";
      const n = dec !== undefined ? Number(dec) : parseInt(hex, 16);
      return n > 0 && n <= 0x10FFFF && !(n >= 0xD800 && n <= 0xDFFF) ? String.fromCodePoint(n) : '';
    });
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ');
}

function splitSentences(s) {
  /* loopnight38: CJK sentence punctuation 。！？； — without it a
     Chinese article was one giant 'sentence'. */
  return s.match(/[^.!?。！？；;]+[.!?。！？；;]+(?:\s|$)|[^.!?。！？；;]+$/g) || [];
}

function summarize(text, title) {
  const t = text.trim();
  if (t.length < 200) {
    const out = t.slice(0, 600);
    return (title ? title + ': ' : '') + out;
  }
  const stop = STOPWORDS;
  /* loopnight38: word frequency was [a-z0-9] only, so CJK text
     scored 0 everywhere and the summary came back EMPTY (title +
     ': '). CJK bigrams are the standard frequency unit. */
  const terms = (x) => {
    const out = x.toLowerCase().match(/[a-z0-9]{4,}/g) || [];
    const cjk = x.match(/[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF]+/g) || [];
    for (const run of cjk) { const c = Array.from(run); for (let i = 0; i + 1 < c.length; i++) out.push(c[i] + c[i + 1]); }
    return out;
  };
  const words = terms(t);
  const freq = {};
  for (const w of words) if (!stop.has(w)) freq[w] = (freq[w] || 0) + 1;
  const sents = splitSentences(t);
  const scored = sents.map((s, i) => {
    const ws = terms(s);
    let sc = 0;
    for (const w of ws) sc += freq[w] || 0;
    return { i, s, sc };
  });
  const n = Math.min(scored.length, scored.length <= 4 ? scored.length : 4);
  const top = scored.filter(x => x.sc > 0).sort((a, b) => b.sc - a.sc || a.i - b.i).slice(0, n);
  /* loopnight39: trimmed sentences are usually NOT in sents
     (trailing space), so indexOf was -1 for most and the summary
     stayed in score order, not document order. Sort by index. */
  const chosen = top.slice().sort((a, b) => a.i - b.i).map(x => x.s.trim());
  /* loopnight38: never an empty body for non-empty text — fall
     back to the opening sentences. */
  const body = chosen.join(' ') || sents.slice(0, 3).map((s) => s.trim()).join(' ') || t.slice(0, 600);
  return (title ? title + ': ' : '') + body;
}

// Parse all <meta> tags into a name/property -> content map (attribute order
// and quote style vary in the wild; a small attribute scanner beats one
// mega-regex per field).
function metaMap(html) {
  const map = new Map();
  const tagRe = /<meta\b[^>]*>/gi;
  let tag;
  while ((tag = tagRe.exec(html))) {
    const attrs = {};
    const attrRe = /([a-zA-Z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let a;
    while ((a = attrRe.exec(tag[0]))) attrs[a[1].toLowerCase()] = a[2] !== undefined ? a[2] : a[3];
    const key = (attrs.property || attrs.name || '').toLowerCase();
    if (key && attrs.content !== undefined && !map.has(key)) map.set(key, decodeEntities(attrs.content.trim()));
  }
  return map;
}

async function weblinkHandler(args, toolName, ssrfFetch) {
  const url = args.url;
  if (typeof url !== 'string' || !url) return err('url must be a non-empty string');
  let res;
  try {
    res = await ssrfFetch(url, { timeoutMs: 10000, maxBytes: 2 * 1024 * 1024 });
  } catch (e) {
    return err(e.message || 'fetch failed');
  }
  const html = res.text;
  const titleM = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleM ? decodeEntities(titleM[1].trim()) : null;

  const meta = metaMap(html);
  const ogTitle = meta.get('og:title') || null;
  const ogDesc = meta.get('og:description') || null;
  const ogImage = meta.get('og:image') || null;
  const ogSite = meta.get('og:site_name') || null;
  const metaDesc = meta.get('description') || null;

  const desc = ogDesc || metaDesc;
  const fTitle = ogTitle || title;

  if (toolName === 'web_preview') {
    const lines = [];
    if (fTitle) lines.push('Title: ' + fTitle);
    if (desc) lines.push('Description: ' + desc);
    if (ogImage) lines.push('Image: ' + ogImage);
    if (ogSite) lines.push('Site: ' + ogSite);
    lines.push('URL: ' + res.finalUrl);
    if (!fTitle && !desc) return err('no preview metadata found');
    return { text: lines.join('\n') };
  }
  // web_summary
  const plain = decodeEntities(stripTags(html)).replace(/\s+/g, ' ').trim();
  const out = summarize(plain, fTitle || title);
  return { text: out };
}

export function createOfficialA({ ssrfFetch }) {
  return {
    'text-tools': async (toolName, args) => {
      try {
        args = args || {};
        return textTools(args, toolName);
      } catch (e) {
        return err(e.message || 'internal error');
      }
    },
    'units': async (_t, args) => {
      try {
        args = args || {};
        return unitsHandler(args);
      } catch (e) {
        return err(e.message || 'internal error');
      }
    },
    'weblink': async (toolName, args) => {
      try {
        args = args || {};
        return await weblinkHandler(args, toolName, ssrfFetch);
      } catch (e) {
        return err(e.message || 'internal error');
      }
    },
  };
}
