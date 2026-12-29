// api. landing page (T-28): probes the co-located BotWork core at /api/health in real time (shows not-running honestly when unreachable),
// entry points and auth notes, linking to the docs API reference. Copy comes from the dictionary layer's api namespace (taken over in T-27).
import { page, rv, esc } from './chrome.js';
import { bwTs } from './bw-time.js'; /* loopnight88 */
import { pick, htmlLang } from './i18n.js';

// Probe cache: keyed by target URL, results are reused within 10 seconds (this site only probes read-only; never hammer the core at high frequency).
const probeCache = new Map();
const probeInflight = new Map(); /* loopnight31 */
const PROBE_TTL_MS = 10 * 1000;

export async function probeBotwork(baseUrl, fetchImpl) {
  const key = String(baseUrl || '');
  const hit = probeCache.get(key);
  if (hit && Date.now() - hit.at < PROBE_TTL_MS) return hit;
  /* loopnight31: concurrent landing hits each probed the core
     (stampede on cache expiry); share one in-flight probe. */
  if (probeInflight.has(key)) return probeInflight.get(key);
  const run = probeBotworkInner(key, fetchImpl);
  probeInflight.set(key, run);
  try { return await run; } finally { probeInflight.delete(key); }
}
async function probeBotworkInner(key, fetchImpl) {
  let out;
  try {
    const f = fetchImpl || globalThis.fetch.apiProbeStub || globalThis.fetch;
    const res = await f(`${key.replace(/\/+$/, '')}/api/health`, { method: 'GET', signal: AbortSignal.timeout(1500) });
    if (!res.ok) throw new Error(`health_${res.status}`);
    const data = await res.json();
    if (!data || data.status !== 'ok') throw new Error('health_bad_body');
    out = { at: Date.now(), up: true, protocol: data.protocol ?? null, sessions: Number.isFinite(data.sessions) ? data.sessions : null };
  } catch {
    out = { at: Date.now(), up: false, protocol: null, sessions: null };
  }
  probeCache.set(key, out);
  return out;
}

export async function apiLandingPage(ctx) {
  const c = pick('api', ctx.lang);
  const st = await probeBotwork(ctx.cfg.botworkApiUrl);
  const checked = bwTs(st.at) || '—'; /* loopnight88: was server timezone */
  const statusCard = st.up
    ? `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h2 class="card-t" style="margin:0">${esc(c.statusT)}</h2><span class="pill warn">${esc(c.upPill)}</span></div>
       <p class="mut small" style="margin-top:10px">${esc(c.upBody)}</p>
       <table class="tbl" style="margin-top:10px"><tbody>
       <tr><th>${esc(c.protoL)}</th><td>${st.protocol === null ? '—' : esc(String(st.protocol))}</td><th>${esc(c.sessionsL)}</th><td>${st.sessions === null ? '—' : esc(String(st.sessions))}</td></tr>
       <tr><th>${esc(c.checkedL)}</th><td colspan="3">${checked}</td></tr>
       </tbody></table></div>`
    : `<div class="card"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h2 class="card-t" style="margin:0">${esc(c.statusT)}</h2><span class="pill">${esc(c.downPill)}</span></div>
       <p class="mut small" style="margin-top:10px">${esc(c.downBody)}</p>
       <p class="tiny" style="margin-top:8px">${esc(c.checkedL)}：${checked}</p></div>
       <div class="card"><h2 class="card-t">${esc(c.startT)}</h2><p class="mut small">${esc(c.startBody)}</p><pre class="mono" style="white-space:pre-wrap;word-break:break-word;font-size:12.5px;line-height:1.7;margin:10px 0 0">${esc(c.startCmd)}</pre></div>`;
  const body = `<div class="wrap" style="padding-top:56px">
    ${rv(`<p class="kicker">API</p><h1 style="font-size:clamp(30px,5vw,44px);line-height:1.2;margin:0 0 12px">${esc(c.h)}</h1><p class="lede">${esc(c.sub)}</p>`, 0)}
    <div class="grid" style="gap:14px;margin-top:30px">${rv(statusCard, 1)}</div>
    ${rv(`<section class="blk"><h2 class="sec">${esc(c.entryT)}</h2><div class="card" style="margin-top:16px"><ul style="margin:0;padding-left:18px;display:grid;gap:9px">${(ctx.cfg?.reviewHide ? c.entry.filter((_, i) => i !== 1) : c.entry).map(x => `<li class="small" style="line-height:1.65">${esc(x)}</li>`).join('')}</ul></div></section>`, 2)}
    ${rv(`<section class="blk"><h2 class="sec">${esc(c.authT)}</h2><div class="card" style="margin-top:16px"><ul style="margin:0;padding-left:18px;display:grid;gap:9px">${c.auth.map(x => `<li class="small" style="line-height:1.65">${esc(x)}</li>`).join('')}</ul></div>
    <div class="btnrow" style="margin-top:18px"><a class="btn primary" href="${ctx.links.docs}/api">${esc(c.docsBtn)}</a><a class="btn" href="${ctx.links.docs}/guide">${esc(c.guideBtn)}</a></div></section>`, 3)}
  </div>`;
  return page({ ...ctx, site: 'api', title: c.t, desc: c.sub, body });
}
