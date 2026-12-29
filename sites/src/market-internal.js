// Plugin market directory face for MACHINE consumers (T-176 batch 1,
// 2026-12-02) — the repair for the review-hide directory break.
//
// Background: reviewHide (-62) 404s the whole plugin site, including
// GET /api/plugins — the exact route the framework's market client
// (agent-framework market.ts: catalog/entry/bundle under
// AF_MARKET_BASE_URL, default https://plugin.botswork.me) consumes.
// Hosted plugin_market_browse / plugin_market_install have therefore
// been dead since 2026-11-30 while the human pages were hidden.
//
// This face serves the SAME three routes under a capability path,
// /bw-market/<segment>/api/plugins[/:id[/bundle]], following the
// search-proxy precedent (src/search-proxy.js): the framework only
// accepts a public-https-shaped base URL, and the segment is the
// credential — an unguessable path component, compared in constant
// time, with every miss answered 404 so the face does not exist for
// anyone who does not hold the segment. The framework side needs no
// code change: AF_MARKET_BASE_URL just points at this prefix.
//
// Segment derivation: HMAC-SHA256(cfg.shopInternalSecret, domain)
// rendered as hex. No new config key (the shop internal secret already
// exists in production config and already gates the sibling machine
// faces); when the secret is unconfigured the face does not exist at
// all (fail-closed, same discipline as the internal faces).
//
// Response shapes are byte-identical to the public face BY
// CONSTRUCTION: catalog/entry reuse publicRow() and the bundle reuses
// bundleResponse() from pages-plugin.js — the same functions the
// public routes call. The paid-bundle gates inside bundleResponse
// (one-shot install grant / bundle token / session entitlement) apply
// unchanged; this face adds no caller and widens nothing — the
// framework's entitled=1 grant fetch simply reaches the same code
// through the capability path.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { publishedPlugins, publishedPlugin, publicRow, bundleResponse, PLUGIN_HOST_VERSION } from './pages-plugin.js';

export const MARKET_INTERNAL_PREFIX = '/bw-market';
const SEGMENT_DOMAIN = 'bw-market-segment-v1';

export function marketSegment(cfg) {
  const secret = String(cfg?.shopInternalSecret || '');
  if (!secret) return '';
  return createHmac('sha256', secret).update(SEGMENT_DOMAIN).digest('hex');
}

function segEq(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
  return true;
}

export function createMarketInternal({ db, cfg }) {
  return async function handleMarketInternal(req, res) {
    const segment = marketSegment(cfg);
    if (!segment) return sendJson(res, 404, { error: 'not_found' });
    const url = new URL(req.url, 'http://internal');
    const m = /^\/bw-market\/([^/]+)(\/.*)?$/.exec(url.pathname);
    /* loopnight29: a malformed % escape threw URIError out of the
       handler; every miss on this face is a plain 404. */
    const safeDec = (s) => { try { return decodeURIComponent(s); } catch { return ''; } };
    if (!m || m[1].length > 128 || !segEq(safeDec(m[1]), segment)) return sendJson(res, 404, { error: 'not_found' });
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'method' });
    const rest = m[2] || '';
    if (rest === '/api/plugins') {
      const lang = String(url.searchParams.get('lang') || 'en');
      return sendJson(res, 200, {
        plugins: publishedPlugins(db).map((r) => publicRow(r, lang)),
        hostVersion: PLUGIN_HOST_VERSION,
      });
    }
    const entry = /^\/api\/plugins\/([^/]+)$/.exec(rest);
    if (entry) {
      const r = publishedPlugin(db, safeDec(entry[1]));
      if (!r) return sendJson(res, 404, { error: 'not_found' });
      const lang = String(url.searchParams.get('lang') || 'en');
      return sendJson(res, 200, publicRow(r, lang));
    }
    const bundle = /^\/api\/plugins\/([^/]+)\/bundle$/.exec(rest);
    if (bundle) {
      // bundleResponse speaks the page ctx dialect (ctx.json(status,
      // obj), ctx.query, ctx.user). The shim captures its answer; the
      // anonymous caller here means the session-subject branch stays
      // empty and the grant/token branches decide, exactly as for the
      // framework's anonymous bundle fetches on the public face.
      let captured = null;
      const shim = {
        db, cfg, user: null,
        /* loopnight29: holding the capability segment IS the machine
           credential — only this face may consume an install grant.
           The public face answering ?entitled=1 let anyone who knew a
           plugin id poll-steal a live grant (paid bundle + assertion). */
        grantFetch: true,
        query: Object.fromEntries(url.searchParams.entries()),
        json: (status, obj) => { captured = { status, obj }; return captured; },
      };
      bundleResponse(shim, safeDec(bundle[1]));
      if (!captured) return sendJson(res, 500, { error: 'internal' });
      return sendJson(res, captured.status, captured.obj);
    }
    return sendJson(res, 404, { error: 'not_found' });
  };
}
