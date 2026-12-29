// Tool handlers for official L0 plugins: markets, translate, qrlink.
import { randomInt, createHash } from 'node:crypto';

const KRAKEN = 'https://api.kraken.com/0/public/Ticker?pair=';
const FRANK = 'https://api.frankfurter.app/latest';
const GTRANS = 'https://translate.googleapis.com/translate_a/single';
const MYMEM = 'https://api.mymemory.translated.net/get';
const QRSRV = 'https://api.qrserver.com/v1/create-qr-code/?size=240x240&data=';

const LANGS = [
  'en — English', 'es — Spanish', 'fr — French', 'de — German', 'it — Italian',
  'pt — Portuguese', 'ru — Russian', 'ja — Japanese', 'ko — Korean', 'zh-CN — Chinese (Simplified)',
  'zh-TW — Chinese (Traditional)', 'ar — Arabic', 'hi — Hindi', 'bn — Bengali', 'nl — Dutch',
  'pl — Polish', 'tr — Turkish', 'vi — Vietnamese', 'th — Thai', 'id — Indonesian',
  'sv — Swedish', 'da — Danish', 'fi — Finnish', 'no — Norwegian', 'cs — Czech',
  'el — Greek', 'he — Hebrew', 'uk — Ukrainian', 'ro — Romanian', 'hu — Hungarian',
];

const B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

async function fetchT(url, opts, fetchFn, ms = 8000) {
  /* loopnight17: the old finally-clearTimeout disarmed the deadline
     the moment headers arrived; every caller's res.json() /
     arrayBuffer() then had no bound — a body that stalls mid-stream
     hung the tool forever. AbortSignal.timeout covers the body. */
  return fetchFn(url, { ...(opts || {}), signal: AbortSignal.timeout(ms) });
}
// Byte-capped body read (loopnight17): QR PNGs are a few KB; a
// hostile/broken upstream must not buffer unbounded into memory+DB.
async function readCappedBytes(res, cap) {
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader(); const chunks = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) { try { await reader.cancel(); } catch { /* gone */ } return null; }
      chunks.push(Buffer.from(value));
    }
    return Buffer.concat(chunks);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length > cap ? null : buf;
}

function err(msg) { return { error: msg }; }

function parsePair(pair) {
  if (typeof pair !== 'string') return null;
  const s = pair.trim().toUpperCase();
  if (!s) return null;
  if (s.includes('/') || s.includes('-')) {
    const parts = s.split(/[/-]/).filter(Boolean);
    if (parts.length !== 2) return null;
    return [parts[0], parts[1]];
  }
  if (s.length >= 6) {
    /* loopnight38: 3-char split mangled 4-letter bases quoted in
       3-letter fiat ('DOGEUSD' -> DOG/EUSD, a pair that does not
       exist). Prefer a known quote suffix; fall back to 3/3. */
    for (const q of ['USDT', 'USDC', 'USD', 'EUR', 'GBP', 'JPY', 'BTC', 'ETH']) {
      if (s.endsWith(q) && s.length > q.length) return [s.slice(0, -q.length), q];
    }
    return [s.slice(0, 3), s.slice(3)];
  }
  return null;
}

function krakenAsset(a) {
  if (a === 'BTC') return 'XBT';
  return a;
}

function pickResultKey(result, want, baseAsset, quoteAsset) {
  if (!result || typeof result !== 'object') return null;
  const keys = Object.keys(result);
  if (!keys.length) return null;
  if (result[want]) return want;
  const w = want.toUpperCase();
  for (const k of keys) {
    if (k.toUpperCase() === w) return k;
  }
  /* loopnight38: Kraken's canonical keys insert class prefixes —
     XXBTZUSD for XBT/USD, XETHZUSD for ETH/USD — which neither
     equal nor end with the requested pair, so the old keys[0]
     fallback was load-bearing for BTC/ETH yet would happily
     present ANOTHER pair's price under the requested name.
     Match structurally instead: optional X before the base asset,
     optional Z before the quote asset, nothing else. */
  const base = String(baseAsset || '').toUpperCase();
  const quote = String(quoteAsset || '').toUpperCase();
  if (base && quote) {
    const variants = new Set([base + quote, 'X' + base + quote, base + 'Z' + quote, 'X' + base + 'Z' + quote]);
    for (const k of keys) if (variants.has(k.toUpperCase())) return k;
  }
  for (const k of keys) {
    const ku = k.toUpperCase();
    if (ku.endsWith(w) || ku === 'X' + w || ku === 'Z' + w) return k;
  }
  return null;
}

function makeMarkets({ fetchFn }) {
  return {
    async crypto_price(args) {
      try {
        const pair = parsePair(args && args.pair);
        if (!pair) return err('invalid pair — expected e.g. BTC/USD');
        const [base, quote] = pair;
        const want = krakenAsset(base) + krakenAsset(quote);
        let res;
        try {
          res = await fetchT(KRAKEN + encodeURIComponent(want), null, fetchFn);
        } catch {
          return err('market data source unavailable, please try again later');
        }
        if (!res || !res.ok) return err('market data source unavailable, please try again later');
        let json;
        try { json = await res.json(); } catch { return err('market data source unavailable, please try again later'); }
        if (!json || (Array.isArray(json.error) && json.error.length)) {
          return err('no price available for that pair on Kraken');
        }
        const key = pickResultKey(json.result, want, krakenAsset(base), krakenAsset(quote));
        const row = key && json.result[key];
        if (!row) return err('no price available for that pair on Kraken');
        const last = Number(Array.isArray(row.c) ? row.c[0] : NaN);
        const open = Number(row.o);
        if (!Number.isFinite(last)) return err('no price available for that pair on Kraken');
        let pct = '';
        if (Number.isFinite(open) && open > 0) {
          const ch = (last / open - 1) * 100;
          const sign = ch >= 0 ? '+' : '';
          pct = ` (${sign}${ch.toFixed(2)}% today, Kraken)`;
        } else {
          pct = ' (Kraken)';
        }
        return { text: `${base}/${quote} = ${last} ${quote}${pct}` };
      } catch {
        return err('market data source unavailable, please try again later');
      }
    },

    async fx_rate(args) {
      try {
        const from = String((args && args.from) || '').trim().toUpperCase();
        const to = String((args && args.to) || '').trim().toUpperCase();
        if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return err('invalid currency code');
        if (from === to) return { text: `${from}/${to} = 1 (ECB reference)` };
        let res;
        try {
          res = await fetchT(`${FRANK}?from=${from}&to=${to}`, null, fetchFn);
        } catch {
          return err('market data source unavailable, please try again later');
        }
        if (!res || !res.ok) return err('market data source unavailable, please try again later');
        let json;
        try { json = await res.json(); } catch { return err('market data source unavailable, please try again later'); }
        const rate = json && json.rates && json.rates[to];
        /* loopnight38: a zero/negative/non-numeric upstream rate
           was echoed as fact. */
        if (!Number.isFinite(Number(rate)) || Number(rate) <= 0) return err('rate not available for those currencies');
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(json.date || '')) ? json.date : 'n/a';
        return { text: `${from}/${to} = ${rate} (ECB reference, ${date})` };
      } catch {
        return err('market data source unavailable, please try again later');
      }
    },

    async fx_convert(args) {
      try {
        const from = String((args && args.from) || '').trim().toUpperCase();
        const to = String((args && args.to) || '').trim().toUpperCase();
        const amt = Number(args && args.amount);
        if (!/^[A-Z]{3}$/.test(from) || !/^[A-Z]{3}$/.test(to)) return err('invalid currency code');
        if (!Number.isFinite(amt)) return err('invalid amount');
        if (from === to) return { text: `${amt} ${from} = ${amt} ${to} (rate 1, ECB reference)` };
        let res;
        try {
          res = await fetchT(`${FRANK}?amount=${encodeURIComponent(amt)}&from=${from}&to=${to}`, null, fetchFn);
        } catch {
          return err('market data source unavailable, please try again later');
        }
        if (!res || !res.ok) return err('market data source unavailable, please try again later');
        let json;
        try { json = await res.json(); } catch { return err('market data source unavailable, please try again later'); }
        const conv = json && json.rates && json.rates[to];
        if (!Number.isFinite(Number(conv)) || (amt !== 0 && Number(conv) === 0)) return err('rate not available for those currencies'); /* loopnight38 */
        const rate = amt !== 0 ? conv / amt : conv;
        const rateText = Number.isFinite(rate) ? String(parseFloat(rate.toPrecision(6))) : String(rate);
        const date = /^\d{4}-\d{2}-\d{2}$/.test(String(json.date || '')) ? json.date : 'n/a'; /* loopnight38 */
        return { text: `${amt} ${from} = ${conv} ${to} (rate ${rateText}, ECB reference ${date})` };
      } catch {
        return err('market data source unavailable, please try again later');
      }
    },
  };
}

function validLang(s) {
  /* loopnight38: script subtags (zh-Hans/zh-Hant) and numeric
     regions (es-419) were rejected although both upstreams take
     them. */
  return typeof s === 'string' && /^[a-zA-Z]{2,3}(-[a-zA-Z]{4})?(-([a-zA-Z]{2}|\d{3}))?$/.test(s);
}

async function gTranslate(text, source, target, fetchFn) {
  const url = `${GTRANS}?client=gtx&sl=${encodeURIComponent(source || 'auto')}&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
  const res = await fetchT(url, null, fetchFn);
  if (!res || !res.ok) throw new Error('gtx http');
  const json = await res.json();
  const segs = Array.isArray(json) && Array.isArray(json[0]) ? json[0] : null;
  if (!segs) throw new Error('gtx shape');
  let out = '';
  for (const seg of segs) {
    if (Array.isArray(seg) && typeof seg[0] === 'string') out += seg[0];
  }
  if (!out.trim()) throw new Error('gtx empty');
  return out;
}

async function myMemoryTranslate(text, source, target, fetchFn) {
  let src = source && source !== 'auto' ? source : (target.toLowerCase() !== 'en' ? 'en' : null);
  if (!src) throw new Error('nomem');
  const url = `${MYMEM}?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(src)}%7C${encodeURIComponent(target)}`;
  const res = await fetchT(url, null, fetchFn);
  if (!res || !res.ok) throw new Error('mymem http');
  const json = await res.json();
  const tt = json && json.responseData && json.responseData.translatedText;
  if (typeof tt !== 'string') throw new Error('mymem shape');
  if (tt === text) throw new Error('mymem same');
  if (/MYMEMORY WARNING|INVALID/i.test(tt)) throw new Error('mymem warn');
  return tt;
}

function makeTranslate({ fetchFn }) {
  return {
    async translate_text(args) {
      try {
        const text = args && typeof args.text === 'string' ? args.text : '';
        const target = String((args && args.target) || '').trim();
        const source = args && args.source ? String(args.source).trim() : null;
        if (!text) return err('text is required');
        if (text.length > 5000) return err('text too long (max 5000 characters)');
        if (!validLang(target)) return err('invalid target language code');
        /* loopnight38: explicit source 'auto' (the documented
           default) was rejected as an invalid language. */
        if (source && source.toLowerCase() !== 'auto' && !validLang(source)) return err('invalid source language code');
        try {
          const out = await gTranslate(text, source, target, fetchFn);
          return { text: out };
        } catch {
          // fallback
        }
        try {
          const out = await myMemoryTranslate(text, source, target, fetchFn);
          return { text: out };
        } catch {
          // both failed
        }
        return err('translation services are unavailable right now, please try again later');
      } catch {
        return err('translation services are unavailable right now, please try again later');
      }
    },

    async translate_languages() {
      try {
        return { text: LANGS.join('\n') };
      } catch {
        return err('unable to list languages');
      }
    },
  };
}

function makeQr({ db, fetchFn, publicBase }) {
  const base = String(publicBase || '').replace(/\/+$/, '');

  return {
    async link_shorten(args) {
      try {
        const raw = args && args.url;
        if (typeof raw !== 'string' || raw.trim().length > 2048) return err('url is required'); /* loopnight38: cap */
        let u;
        try { u = new URL(raw.trim()); } catch { return err('invalid URL'); }
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return err('only http(s) URLs are allowed');
        /* loopnight38: store the normalized href with embedded
           credentials stripped — the raw paste (spaces, user:pass@)
           used to be stored and later redirected to verbatim. */
        u.username = ''; u.password = '';
        const target = u.href;
        const insert = db.prepare('INSERT INTO short_links (code, target, created_by, created_at, hits) VALUES (?, ?, ?, ?, 0)');
        for (let i = 0; i < 5; i++) {
          let code = '';
          for (let j = 0; j < 7; j++) code += B62[randomInt(B62.length)];
          try {
            insert.run(code, target, 'plugin:me.botswork.official.qrlink', Date.now());
            return { text: `${base}/s/${code}` };
          } catch (e) {
            const msg = String(e && e.message || '');
            if (/UNIQUE|PRIMARY/i.test(msg)) continue;
            return err('could not create short link');
          }
        }
        return err('could not allocate a short code, try again');
      } catch {
        return err('could not create short link');
      }
    },

    async link_expand(args) {
      try {
        let code = args && args.code;
        if (typeof code !== 'string') return err('short link not found');
        code = code.trim();
        const prefix = `${base}/s/`;
        if (code.startsWith(prefix)) code = code.slice(prefix.length);
        /* loopnight38: pasted short links carry trailing slash,
           query or fragment (share sheets add them). */
        const m = code.match(/\/s\/([0-9A-Za-z]+)(?:[/?#].*)?$/);
        if (m) code = m[1];
        else code = code.replace(/[/?#].*$/, '');
        if (!code) return err('short link not found');
        let row;
        try {
          row = db.prepare('SELECT target FROM short_links WHERE code = ?').get(code);
        } catch {
          return err('short link not found');
        }
        if (!row || !row.target) return err('short link not found');
        return { text: row.target };
      } catch {
        return err('short link not found');
      }
    },

    async qr_link(args) {
      try {
        const content = args && typeof args.content === 'string' ? args.content : '';
        if (!content || content.length > 1000) return err('content must be 1..1000 characters');
        const hash = createHash('sha256').update(content, 'utf8').digest('hex');
        let cached;
        try {
          cached = db.prepare('SELECT hash FROM qr_cache WHERE hash = ?').get(hash);
        } catch {
          cached = null;
        }
        if (!cached) {
          let res;
          try {
            res = await fetchT(QRSRV + encodeURIComponent(content), null, fetchFn);
          } catch {
            return err('QR service unavailable, please try again later');
          }
          if (!res || !res.ok) return err('QR service unavailable, please try again later');
          const ct = String((res.headers && res.headers.get && res.headers.get('content-type')) || '');
          if (!/^image\//i.test(ct)) return err('QR service unavailable, please try again later');
          let buf;
          try {
            buf = await readCappedBytes(res, 2 * 1024 * 1024); /* loopnight17 */
          } catch {
            return err('QR service unavailable, please try again later');
          }
          if (!buf || buf.length === 0) return err('QR service unavailable, please try again later');
          try {
            db.prepare('INSERT OR IGNORE INTO qr_cache (hash, content, png, created_at) VALUES (?, ?, ?, ?)')
              .run(hash, content, buf, Date.now());
          } catch {
            return err('could not store QR code');
          }
        }
        return { text: `${base}/qr/${hash}.png` };
      } catch {
        return err('QR service unavailable, please try again later');
      }
    },
  };
}

export function createOfficialB({ db, fetchFn, publicBase } = {}) {
  const ff = typeof fetchFn === 'function' ? fetchFn : globalThis.fetch;
  // Adapt the per-tool maps to the dispatcher's slug -> (toolName, args)
  // handler contract (same shape as plugin-official-a).
  const wrap = (tools) => async (toolName, args) => {
    const fn = tools[toolName];
    if (!fn) return err('unknown tool: ' + toolName);
    try {
      return await fn(args || {});
    } catch {
      return err('internal error');
    }
  };
  return {
    markets: wrap(makeMarkets({ fetchFn: ff })),
    translate: wrap(makeTranslate({ fetchFn: ff })),
    qrlink: wrap(makeQr({ db, fetchFn: ff, publicBase })),
  };
}
