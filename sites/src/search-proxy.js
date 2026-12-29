// Search proxy face（2026-11-20 晚「外部主力＋自建兜底」批）：框架
// web_search 工具的 AF_SEARCH_ENDPOINT 落点——把本机回环的自托管
// SearXNG 以「公网 https＋能力路径」的形状递给框架。
//
// 为什么要这层：框架取页器（agent-framework/src/tools/aux-fetch.ts
// 的 checkAuxFetchUrl）对目标 URL 有硬校验——只许 https＋公网字面
// 主机，本机 http://127.0.0.1:8888 的 SearXNG 在装配期就会被拒
// （AF_SEARCH_ENDPOINT refused）。框架侧口径是只改配置不改代码，
// 故唯一可达形态＝一个真公网 https 地址，其路径带不可猜的随机段：
//   GET /bw-search/<segment>/search?q=...&format=json
// 请求实际走 CF→源站 :80→本站进程→回环 SearXNG；框架与本站同机
// 也不例外（取页器只认真公网形状）。
//
// 纪律（与 shop-internal 的 fail-closed 同口径）：
//  - segment 未配（cfg.searchProxySegment 空）＝面不存在（404）。
//  - 只认 GET /bw-search/<segment>/search 一条路；segment 用
//    timingSafeEqual 比对，不对 404（不给试探回声）。
//  - 只透传 q 参数，format 恒 json；上游恒 cfg.searchProxyUpstream
//    （缺省 http://127.0.0.1:8888，本机 SearXNG），超时 10 秒、
//    响应 512KB 封顶、Cache-Control: no-store。
//  - 不落查询日志（搜索词是用户隐私，本面只透传不记账）。
import { timingSafeEqual } from 'node:crypto';

export const SEARCH_PROXY_PREFIX = '/bw-search';
const BODY_CAP = 512 * 1024;

function segEq(a, b) {
  const ba = Buffer.from(String(a || ''), 'utf8');
  const bb = Buffer.from(String(b || ''), 'utf8');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}

export function createSearchProxy({ cfg, fetchImpl = fetch } = {}) {
  return async function handleSearchProxy(req, res) {
    const segment = String(cfg.searchProxySegment || '');
    if (!segment) { sendJson(res, 404, { ok: false, error: 'not_found' }); return true; }
    /* loopnight31: method first — checking the segment first made
       POST an oracle for a valid capability segment (405 vs 404);
       decode defensively (a malformed % escape must 404, not throw
       out of the handler); q is capped like every other query face. */
    if (req.method !== 'GET') { sendJson(res, 405, { ok: false, error: 'method' }); return true; }
    const url = new URL(req.url, 'http://internal');
    const m = /^\/bw-search\/([^/]+)\/search$/.exec(url.pathname);
    let presented = '';
    try { presented = m ? decodeURIComponent(m[1]) : ''; } catch { presented = ''; }
    if (!m || !segEq(presented, segment)) { sendJson(res, 404, { ok: false, error: 'not_found' }); return true; }
    const q = String(url.searchParams.get('q') || '').trim();
    if (!q) { sendJson(res, 400, { ok: false, error: 'q_required' }); return true; }
    if (q.length > 2000) { sendJson(res, 400, { ok: false, error: 'q_too_long' }); return true; }
    const upstream = String(cfg.searchProxyUpstream || 'http://127.0.0.1:8888').replace(/\/+$/, '');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10000);
    try {
      const r = await fetchImpl(`${upstream}/search?q=${encodeURIComponent(q)}&format=json`, {
        redirect: 'manual', /* loop122: upstream Location must not steer this face */
        signal: ctl.signal,
        headers: { accept: 'application/json', 'user-agent': 'BotWork search-proxy (framework web_search)' },
      });
      /* loopnight17: stream with the cap enforced while reading —
         arrayBuffer()-then-slice buffered the whole upstream body
         first, so the 512KB cap bounded nothing but the reply. */
      let body; let overflow = false; /* loopnight38 */
      if (r.body && typeof r.body.getReader === 'function') {
        const reader = r.body.getReader(); const chunks = []; let total = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          const room = BODY_CAP - total;
          if (value.byteLength > room) { overflow = true; try { await reader.cancel(); } catch { /* gone */ } break; }
          chunks.push(Buffer.from(value)); total += value.byteLength;
        }
        body = Buffer.concat(chunks).toString('utf8');
      } else {
        const buf = Buffer.from(await r.arrayBuffer());
        overflow = buf.length > BODY_CAP;
        body = buf.subarray(0, BODY_CAP).toString('utf8');
      }
      /* loopnight38: a body cut at the cap is invalid JSON — the
         framework's parser failed opaquely. Say so honestly with a
         retryable 502 instead of forwarding a truncated document. */
      if (overflow) { sendJson(res, 502, { ok: false, error: 'search_upstream_too_large' }); return true; }
      /* loop122: only a 200 JSON document rides back. Redirects
         (manual above), upstream errors and 200-but-HTML (captcha/
         login wall) used to be forwarded relabelled JSON; 429
         keeps its status so the framework can back off. */
      if (r.status === 429) { sendJson(res, 429, { ok: false, error: 'search_upstream_rate_limited' }); return true; }
      if (r.status !== 200) { sendJson(res, 502, { ok: false, error: 'search_upstream' }); return true; }
      try { JSON.parse(body); } catch { sendJson(res, 502, { ok: false, error: 'search_upstream' }); return true; }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      sendJson(res, 502, { ok: false, error: 'search_upstream' });
    } finally {
      clearTimeout(timer);
    }
    return true;
  };
}
