// Trends internal JSON face (2026-12-19, framework sync batch):
// the framework trend_hot tool's path to the SAME trend pipeline the
// Life 动态 feed renders (trendItems + scoreTrendItems in
// src/four-surfaces.js). One pipeline, two readers — the model
// answering "现在什么火" reads the identical ranked list the user
// sees in 动态, with the same per-source failure/stale honesty,
// never a second drifting fetcher and never an invented chart.
// Access discipline identical to the facts/shop internal faces:
// loopback peer + shared-secret header (x-bw-internal-secret),
// fail-closed when unconfigured. uid is optional: with it, items
// are ranked/filtered by that account's feed preference profile
// (scoreTrendItems, the feed's own scoring); without it, items keep
// source rank order (all = round-robin by rank across sources).
import { timingSafeEqual } from 'node:crypto';
import { isLoopbackIp } from './client-ip.js'; /* loopnight32 */
import { trendItems, scoreTrendItems, SOURCE_LIST } from './four-surfaces.js';

export const TRENDS_INTERNAL_PREFIX = '/internal/trends';

/* loopnight32: numeric loopback (client-ip) — expanded/mapped forms
   (0:0:…:1, ::ffff:7f00:1) were refused here while the central
   internal gate accepted them; one definition everywhere. */
const isLoopback = isLoopbackIp;
const secretEq = (a, b) => {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
};
// Display priority for the merged (all) list, same order the feed
// scoring boosts: X/Weibo first, then overseas, then domestic.
const SOURCE_ORDER = ['x', 'weibo', 'hn', 'github', 'reddit', 'devto', 'bilibili', 'zhihu'];

export function createTrendsInternal({ db, cfg } = {}) {
  function send(res, code, obj) {
    res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(obj));
    return true;
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://internal');
    const path = url.pathname;
    if (!cfg.shopInternalSecret) { send(res, 404, { ok: false, error: 'not_found' }); return true; }
    if (!isLoopback(req.socket?.remoteAddress)) { send(res, 403, { ok: false, error: 'forbidden' }); return true; }
    if (!secretEq(req.headers['x-bw-internal-secret'], cfg.shopInternalSecret)) { send(res, 401, { ok: false, error: 'unauthorized' }); return true; }
    if (req.method !== 'GET' || path !== TRENDS_INTERNAL_PREFIX) {
      send(res, 404, { ok: false, error: 'not_found' }); return true;
    }
    const q = url.searchParams;
    const source = String(q.get('source') || 'all').trim().toLowerCase().slice(0, 32); /* loopnight32 */
    const known = SOURCE_LIST.map((s) => s.key);
    if (source !== 'all' && !known.includes(source)) {
      send(res, 400, { ok: false, error: 'bad_source', sources: ['all', ...known] }); return true;
    }
    /* loop119: stated limit=abc/0 silently became 20 and uid=1e3
       became uid 1000; the framework caller sends limit 1..60 and
       digit uid, so stated-invalid refuses like bad_source/bad_uid. */
    let limit = 20;
    if (q.get('limit') != null && q.get('limit') !== '') {
      if (!/^\d+$/.test(q.get('limit')) || Number(q.get('limit')) < 1) { send(res, 400, { ok: false, error: 'bad_limit' }); return true; }
      limit = Math.min(60, Number(q.get('limit')));
    }
    let uid = null;
    if (q.get('uid') != null && q.get('uid') !== '') {
      if (!/^\d+$/.test(q.get('uid'))) { send(res, 400, { ok: false, error: 'bad_uid' }); return true; }
      uid = Number(q.get('uid'));
      if (!Number.isInteger(uid) || uid <= 0 || uid > 2147483647) { send(res, 400, { ok: false, error: 'bad_uid' }); return true; }
    }
    try {
      const trend = await trendItems(db);
      const status = trend.status
        .filter((st) => source === 'all' || st.key === source)
        .sort((a, b) => SOURCE_ORDER.indexOf(a.key) - SOURCE_ORDER.indexOf(b.key))
        .map((st) => ({ key: st.key, name: st.name, ok: !!st.ok, fetchedAt: st.fetchedAt || 0,
          ...(st.cached != null ? { cached: !!st.cached } : {}),
          ...(st.stale ? { stale: true } : {}),
          ...(st.error ? { error: st.error } : {}) }));
      // Rank inside each source = position in that source's own list.
      const rankOf = new Map(); const counters = {};
      for (const x of trend.items) {
        counters[x.source] = (counters[x.source] || 0) + 1;
        rankOf.set(x, counters[x.source]);
      }
      let items;
      if (uid) {
        // Personalised: the feed's own preference scoring (profile
        // weights/tags, less-demotion, blocked topics removed).
        items = scoreTrendItems(db, uid, trend.items)
          .filter((x) => source === 'all' || x.source === source)
          .sort((a, b) => (b.score - a.score) || ((b.at || 0) - (a.at || 0)))
          .map((x) => ({ title: x.title, url: x.url, heat: x.heat || 0, cover: x.cover || '',
            source: x.source, sourceName: x.sourceName, fetchedAt: x.fetchedAt || 0, stale: !!x.stale }));
      } else {
        items = trend.items
          .filter((x) => source === 'all' || x.source === source)
          .map((x) => ({ title: x.title, url: x.url, heat: x.heat || 0, cover: x.cover || '',
            source: x.source, sourceName: x.sourceName, fetchedAt: x.fetchedAt || 0, stale: !!x.stale,
            rank: rankOf.get(x) || 0 }))
          .sort((a, b) => (a.rank - b.rank)
            || (SOURCE_ORDER.indexOf(a.source) - SOURCE_ORDER.indexOf(b.source)));
      }
      /* loop119: the internal face never deduped — one duplicated
         story took 13/20 merged slots (15/20 personalized) and
         starved every other source, while the feed dedupes by url
         AND normalized title. Same keys here, after ranking, so
         the best-ranked copy wins and limit counts distinct. */
      const seenUrl119 = new Set(), seenTitle119 = new Set();
      items = items.filter((x) => {
        const tk119 = String(x.title || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
        if ((x.url && seenUrl119.has(x.url)) || (tk119.length >= 8 && seenTitle119.has(tk119))) return false;
        if (x.url) seenUrl119.add(x.url);
        if (tk119.length >= 8) seenTitle119.add(tk119);
        return true;
      }).slice(0, limit);
      const fetchedAt = status.reduce((mx, st) => Math.max(mx, st.fetchedAt || 0), 0);
      // A failed source is a 200 with ok:false in status[] and no
      // (or stale-flagged) items — the caller must say so plainly,
      // never fill the gap. Only assembly failure is a 500.
      return send(res, 200, { ok: true, source, limit, uid, personalized: !!uid,
        fetchedAt, items, status });
    } catch {
      return send(res, 500, { ok: false, error: 'trends_failed' });
    }
  }

  return handle;
}
