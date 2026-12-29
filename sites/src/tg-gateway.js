// Telegram 双机器人网关桥（T4）：站点 ↔ 网关进程（botwork-tg /
// botwork-store-tg）的全部接线收在本模块。
//  - 下发桥：HQ 保存机器人配置后（以及站点启动时），把 cfg.tgBots 写到
//    tgGatewayConfigPath 指向的文件（两网关进程的 BW_CONFIG_FILE），
//    网关监管器据此启停/热换 token。写文件走临时文件＋rename 原子替换，
//    权限 0600（文件含 token 本体——只许本机本用户读）。路径未配＝不写。
//  - 内部 API 客户端：绑定签发/核销/查询/解绑、bot-book 登记、状态读取。
//    绑定行在两进程共享的绑定库里，所以任一进程都能答任一机器人的
//    绑定问题：先问本机器人的进程，网络错误/401/404/5xx 才转移到另一
//    进程；400/409 是确定性业务答复不转移。bot-book 数据只在 AI 进程
//    的库里，只发 AI 进程。密钥未配（tgGatewaySecret 空）＝桥关，全部
//    函数返回 null/false，调用方诚实呈现未启用，绝不假装成功。
//  - 状态轮询：30 秒一轮拉两进程 /internal/status 写旁路行
//    tgAiBotStatus / tgStoreBotStatus（与 tg*BotCheck 同风格，不进
//    SETTING_DEFS），HQ 机器人状态卡读行渲染心跳/绑定数/运行态。
import { writeFileSync, renameSync, chmodSync, openSync, closeSync, unlinkSync } from 'node:fs';

export const TG_BOT_KEYS = ['ai', 'store'];
const STATUS_ROW_KEY = { ai: 'tgAiBotStatus', store: 'tgStoreBotStatus' };

const cfgStr = (v) => (typeof v === 'string' ? v : '');
export function gatewayConfigShape(cfg) {
  const raw = cfg && typeof cfg === 'object' ? cfg.tgBots : null;
  const b = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    tgBots: {
      aiToken: cfgStr(b.aiToken),
      aiEnabled: b.aiEnabled !== false && b.aiEnabled !== 'false' && b.aiEnabled !== 0, /* loop112 */
      aiWebhookSecret: cfgStr(b.aiWebhookSecret),
      storeToken: cfgStr(b.storeToken),
      storeEnabled: b.storeEnabled !== false && b.storeEnabled !== 'false' && b.storeEnabled !== 0, /* loop112 */
      storeWebhookSecret: cfgStr(b.storeWebhookSecret),
      // 搜索带钥 API 的钥（Tavily）：网关监管器把它并入 AI 网关的
      // 重建指纹，HQ 保存即热生效；钥本体只经此文件（0600）下发，
      // 不进日志（本文件与 token 同级保密）。
      searchApiKey: cfgStr(b.searchApiKey),
    },
  };
}

export function writeGatewayConfig(cfg, log = () => {}) {
  const path = cfg && typeof cfg.tgGatewayConfigPath === 'string' ? cfg.tgGatewayConfigPath : '';
  if (!path) return false;
  const tmp = `${path}.tmp-${process.pid}`; /* loop112: cleanup on failure */
  try {
    // loopnight34: exclusive-create the temp file. writeFileSync follows a
    // pre-planted symlink and keeps a pre-existing file's wider mode, so
    // the token file could sit world-readable until the chmod after rename.
    let fd;
    try { fd = openSync(tmp, 'wx', 0o600); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      unlinkSync(tmp);
      fd = openSync(tmp, 'wx', 0o600);
    }
    try { writeFileSync(fd, JSON.stringify(gatewayConfigShape(cfg), null, 2)); }
    finally { closeSync(fd); }
    renameSync(tmp, path);
    try { chmodSync(path, 0o600); } catch { /* 文件系统不支持时不阻断 */ }
    return true;
  } catch (e) {
    // loop112: a failed write (e.g. rename onto a directory) left the
    // 0600 tmp file holding bot tokens behind forever. Remove it.
    try { unlinkSync(tmp); } catch { /* already gone */ }
    log('tg-gateway-config-write-failed', e.message);
    return false;
  }
}

function baseFor(cfg, botKey) {
  return botKey === 'store' ? cfg.tgGatewayStoreUrl : cfg.tgGatewayAiUrl;
}

const GATEWAY_JSON_CAP = 1024 * 1024;
// loop112: streaming bounded text read; null when the body exceeds cap.
async function readBoundedText112(res, cap) {
  if (!res.body) {
    const text = await res.text();
    return text.length <= cap ? text : null;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > cap) { try { await res.body.cancel(); } catch { /* noop */ } return null; }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}
// loop112: gateway replies are machine input too — ids/errors/links get
// shape-checked before callers redirect to them or write them to the DB.
const tgId112 = (v) => (typeof v === 'string' && /^\d{1,20}$/.test(v) ? v
  : (Number.isSafeInteger(v) && v > 0 ? String(v) : null));
const errStr112 = (v) => (typeof v === 'string' && v ? v.slice(0, 64) : 'invalid');
function deepLink112(v) {
  if (typeof v !== 'string' || v.length > 512) return null;
  try {
    const u = new URL(v);
    if (u.protocol === 'https:' && (u.hostname === 't.me' || u.hostname === 'telegram.me')) return v;
    if (u.protocol === 'tg:' && u.hostname === 'resolve') return v;
  } catch { /* not a URL */ }
  return null;
}
async function callOne(base, cfg, method, path, body) {
  if (typeof base !== 'string' || !/^https?:\/\//.test(base)) return null;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 5000);
  try {
    const res = await fetch(`${base.replace(/\/+$/, '')}${path}`, {
      method,
      // loopnight34: never follow a redirect with the internal secret
      // header attached — fetch only strips Authorization cross-origin,
      // custom headers ride along.
      redirect: 'error',
      headers: { 'x-bw-internal-secret': cfg.tgGatewaySecret, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    // Bounded read: a wedged/compromised gateway must not stream an
    // unbounded JSON body into this process's memory. loop112: the old
    // res.text() buffered the WHOLE body before the cap check, so the
    // cap bounded nothing. Stream and stop at the cap.
    let json = null;
    try {
      const text = await readBoundedText112(res, GATEWAY_JSON_CAP);
      if (text != null) json = JSON.parse(text);
    } catch { json = null; }
    return { status: res.status, json };
  } catch {
    return null; // 网络不可达
  } finally {
    clearTimeout(timer);
  }
}

// 带故障转移的内部 API 调用。返回 {status, json} 或 null（桥关/两进程都不可达）。
// loopnight34: failover replays the request on the other process. That is
// only safe for reads and idempotent writes — a redeem-code that consumed
// the code and then 500'd would replay as "invalid" and mask the success,
// and a bind-token mint would issue a second token. Non-idempotent POSTs
// get exactly one attempt; the caller hears the honest failure.
const IDEMPOTENT_POSTS = new Set(['/internal/bind/direct', '/internal/unbind', '/internal/biz/stop', '/internal/component-decision']);
export async function gatewayCall(cfg, botKey, method, path, body) {
  if (!cfg.tgGatewaySecret) return null;
  const replayable = method === 'GET' || IDEMPOTENT_POSTS.has(path);
  const order = replayable
    ? (botKey === 'store' ? ['store', 'ai'] : ['ai', 'store'])
    : [botKey === 'store' ? 'store' : 'ai'];
  for (const k of order) {
    const r = await callOne(baseFor(cfg, k), cfg, method, path, body);
    if (!r) continue;
    if (r.status === 401 || r.status === 404 || r.status >= 500) continue;
    return r;
  }
  return null;
}

// 未送达文件登记（app. 联动面，2026-11-20）：AI 网关在 run 收口时按
// uid 登记没发进聊天的文件（归属凭证），站点文件页经本桥读取/取件。
// 只问 ai 进程（登记在它的 store 里），不走双进程故障转移。
export async function gatewayDeliveries(cfg, uid) {
  if (!cfg.tgGatewaySecret) return null;
  const r = await callOne(baseFor(cfg, 'ai'), cfg, 'GET', `/internal/deliveries?uid=${encodeURIComponent(String(uid))}`);
  if (!r || r.status !== 200 || !r.json) return null;
  // loop112: only well-shaped file rows reach the files page.
  const files = Array.isArray(r.json.files)
    ? r.json.files.filter((f) => f && typeof f === 'object' && typeof f.path === 'string' && f.path.length <= 1024)
    : [];
  return { ...r.json, files };
}

export async function gatewayDeliveryDownload(cfg, uid, path) {
  if (!cfg.tgGatewaySecret) return null;
  const base = baseFor(cfg, 'ai');
  if (!base) return null;
  try {
    const res = await fetch(`${String(base).replace(/\/+$/, '')}/internal/deliveries/download?uid=${encodeURIComponent(String(uid))}&path=${encodeURIComponent(String(path))}`, {
      headers: { 'x-bw-internal-secret': cfg.tgGatewaySecret },
      redirect: 'error',
      signal: AbortSignal.timeout(60000),
    });
    if (res.status !== 200) return { status: res.status };
    // loopnight34: stream with a hard cap instead of buffering an
    // unbounded body (one huge delivery file must not OOM the site).
    const CAP = 128 * 1024 * 1024;
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      total += chunk.length;
      if (total > CAP) { try { await res.body.cancel(); } catch { /* noop */ } return null; }
      chunks.push(chunk);
    }
    const buf = Buffer.concat(chunks);
    return {
      status: 200, buf,
      contentType: res.headers.get('content-type') || 'application/octet-stream',
      contentDisposition: res.headers.get('content-disposition') || '',
    };
  } catch { return null; }
}

export async function fetchBotStatus(cfg, botKey) {
  if (!cfg.tgGatewaySecret) return null;
  const r = await callOne(baseFor(cfg, botKey), cfg, 'GET', '/internal/status');
  if (!r || r.status !== 200 || !r.json) return null;
  return r.json;
}

export async function getBindingStatus(cfg, uid) {
  const r = await gatewayCall(cfg, 'ai', 'GET', `/internal/binding?uid=${encodeURIComponent(String(uid))}`);
  if (!r || r.status !== 200 || !r.json) return null;
  return r.json;
}

export async function issueBindLink(cfg, uid, botKey) {
  const r = await gatewayCall(cfg, botKey, 'POST', '/internal/bind-tokens', { uid: String(uid), botKey });
  // loop112: the caller redirects the browser to deepLink verbatim —
  // only a Telegram link may come back (no javascript:/open redirect).
  const deepLink = r && r.status === 200 ? deepLink112(r.json?.deepLink) : null;
  if (!deepLink) return null;
  return { ...r.json, deepLink };
}

export async function redeemBindCode(cfg, code, botKey, uid) {
  const r = await gatewayCall(cfg, botKey, 'POST', '/internal/bind/redeem-code', { code, botKey, uid: String(uid) });
  if (!r) return { error: 'down' };
  // loop112: externalId lands in identities — digit shape or null.
  if (r.status === 200) return { ok: true, externalId: tgId112(r.json?.externalId) };
  return { error: errStr112(r.json?.error) };
}

// app. 绑定完成后把绑定直写网关共享绑定库（2026-11-20）：app 侧只写了
// identities，机器人认的是网关绑定库，这一步让两边同刻一致。返回
// {ok:true} / {error}（409 冲突，确定性答复不转移后仍以 AI 进程答复为准）
// / null（桥关或不可达——调用方保留本地绑定，靠 app 登录自愈再同步）。
export async function bindDirectToGateway(cfg, uid, externalId) {
  const r = await gatewayCall(cfg, 'ai', 'POST', '/internal/bind/direct', { uid: String(uid), externalId: String(externalId) });
  if (!r) return null;
  if (r.status === 200 && r.json?.ok) return { ok: true, already: !!r.json.already };
  return { error: errStr112(r.json?.error) }; /* loop112 */
}

export async function unbindByUid(cfg, uid) {
  const r = await gatewayCall(cfg, 'ai', 'POST', '/internal/unbind', { uid: String(uid) });
  return !!(r && r.status === 200 && r.json?.ok);
}

// 秘书模式聚合（产品化批）：AI 网关 /internal/biz/stats（连接四态计数、
// 今日代回、平台总闸、守卫命中）。HQ 秘书卡数据源，经状态轮询旁路行。
export async function fetchBizStats(cfg) {
  const r = await gatewayCall(cfg, 'ai', 'GET', '/internal/biz/stats');
  if (!r || r.status !== 200 || !r.json?.ok) return null;
  return r.json;
}

export async function bizStopUser(cfg, uid, stopped) {
  const r = await gatewayCall(cfg, 'ai', 'POST', '/internal/biz/stop', { uid: String(uid), stopped: !!stopped });
  return !!(r && r.status === 200 && r.json?.ok);
}

export function readBizStatsRow(db) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get('tgBizStats');
    return row ? JSON.parse(String(row.value || 'null')) : null;
  } catch { return null; }
}

// bot-book：只发 AI 进程（account_bots 在 AI 网关库）。不等待结果、
// 失败静默（下一次 /bots 拉取或 ensure 会再推，upsert 幂等）。
export async function pushBotBook(cfg, uid, bots) {
  if (!cfg.tgGatewaySecret || !Array.isArray(bots) || !bots.length) return false;
  // loop112: cap + shape the book (a runaway caller pushed 5MB+ of
  // unshaped rows through the internal face).
  const shaped = bots.slice(0, 200)
    .filter((b) => b && typeof b === 'object' && typeof b.fwBotId === 'string' && b.fwBotId && b.fwBotId.length <= 128)
    .map((b) => ({
      fwBotId: b.fwBotId,
      name: typeof b.name === 'string' ? b.name.slice(0, 200) : '',
      model: typeof b.model === 'string' ? b.model.slice(0, 200) : '',
    }));
  if (!shaped.length) return false;
  const r = await callOne(baseFor(cfg, 'ai'), cfg, 'POST', '/internal/bot-book', { uid: String(uid), bots: shaped });
  return !!(r && r.status === 200);
}

function writeStatusRow(db, key, rec) {
  db.prepare('INSERT INTO settings (key, value, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_by=excluded.updated_by, updated_at=excluded.updated_at')
    .run(key, JSON.stringify(rec), 'tg-gateway-poll', Date.now());
}

export function readBotStatusRow(db, botKey) {
  try {
    const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(Object.prototype.hasOwnProperty.call(STATUS_ROW_KEY, botKey) ? STATUS_ROW_KEY[botKey] : '');
    return row ? JSON.parse(String(row.value || 'null')) : null;
  } catch { return null; }
}

// 状态轮询器：只在密钥已配时工作；拉不到就写 ok:false 行（HQ 卡显
// 「连不上」而不是旧数据冒充新鲜）。pollOnce 暴露给测试与手动触发。
export function createTgGatewayStatusPoller({ cfg, db, intervalMs = 30000, log = () => {} }) {
  let timer = null;
  let polling = false;
  const everyMs = Number.isFinite(intervalMs) && intervalMs >= 5000 ? intervalMs : 30000;
  async function pollOnce() {
    if (!cfg.tgGatewaySecret || polling) return;
    polling = true;
    try { await pollInner(); } finally { polling = false; }
  }
  async function pollInner() {
    for (const botKey of TG_BOT_KEYS) {
      try {
        const st = await fetchBotStatus(cfg, botKey);
        if (st) {
          writeStatusRow(db, STATUS_ROW_KEY[botKey], {
            at: Date.now(), ok: true,
            // loop112: clamp gateway-reported counters to sane ranges.
            bindings: Number.isFinite(st.bindings) ? Math.min(1e9, Math.max(0, Math.floor(st.bindings))) : null,
            uptimeSec: Number.isFinite(st.uptimeSec) ? Math.min(315576000, Math.max(0, Math.floor(st.uptimeSec))) : null,
            enabled: st.enabled !== false, running: st.running === true,
            botUsername: typeof st.botUsername === 'string' ? st.botUsername.slice(0, 64) : null,
          });
        } else {
          writeStatusRow(db, STATUS_ROW_KEY[botKey], { at: Date.now(), ok: false });
        }
      } catch (e) {
        log('tg-gateway-status-poll-failed', botKey, e.message);
      }
    }
    // 秘书聚合旁路行（HQ 秘书卡读）：拉不到写 ok:false，不拿旧数冒充。
    try {
      const biz = await fetchBizStats(cfg);
      if (biz) writeStatusRow(db, 'tgBizStats', { ...biz, at: Date.now(), ok: true });
      else writeStatusRow(db, 'tgBizStats', { at: Date.now(), ok: false });
    } catch (e) {
      log('tg-biz-stats-poll-failed', e.message);
    }
  }
  return {
    pollOnce,
    start() {
      if (!cfg.tgGatewaySecret || timer) return;
      pollOnce().catch(() => {});
      timer = setInterval(() => { pollOnce().catch(() => {}); }, everyMs);
      timer.unref?.();
    },
    stop() { if (timer) { clearInterval(timer); timer = null; } },
  };
}
